import { describe, expect, it } from 'vitest';
import worker from '../src/worker/index';
import { isAuthorizedAppleIdentity } from '../src/worker/auth/apple';
import {
  decryptSecret,
  encryptSecret,
  signSessionToken,
  timingSafeEqualStrings,
  verifySessionToken,
} from '../src/worker/auth/session';
import type { AdminSession } from '../src/shared/types';

const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function makeMockEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: {} as D1Database,
    MEDIA: {} as R2Bucket,
    ASSETS: { fetch: async () => new Response('ok') } as unknown as Fetcher,
    NEWSLETTER_FROM: "Njorda's Notebook <notebook@njorda.net>",
    DEV_AUTH_BYPASS: 'false',
    SESSION_SECRET: TEST_SECRET,
    SITE_ORIGIN: 'https://njorda.net',
    APPLE_ALLOWED_EMAILS: 'nearofseven@gmail.com,nick@njorda.net,email@njorda.net,*@njorda.net',
    GA_MEASUREMENT_ID: 'G-LTY5BEN81W',
    GA_GATEWAY_PATH: '/metrics',
    ...overrides,
  };
}

const mockCtx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

describe('session crypto & auth', () => {
  it('signs and verifies valid session tokens and rejects tampered or expired tokens', async () => {
    const now = Math.floor(Date.now() / 1000);
    const payload: AdminSession = {
      sub: 'owner-123',
      email: 'nick@njorda.net',
      name: 'Nick',
      iat: now,
      exp: now + 3600,
    };

    const token = await signSessionToken(payload, TEST_SECRET);
    const verified = await verifySessionToken(token, TEST_SECRET);
    expect(verified).toEqual(payload);

    // Tampered payload
    const parts = token.split('.');
    const tampered = `${parts[0]}.${parts[1]}x.${parts[2]}`;
    expect(await verifySessionToken(tampered, TEST_SECRET)).toBeNull();

    // Wrong secret
    expect(await verifySessionToken(token, 'wrong-secret')).toBeNull();

    // Expired token
    const expiredToken = await signSessionToken(
      { ...payload, exp: now - 10 },
      TEST_SECRET
    );
    expect(await verifySessionToken(expiredToken, TEST_SECRET)).toBeNull();
  });

  it('encrypts and decrypts secrets with AES-GCM and rejects wrong key', async () => {
    const plaintext = 'THQWERTY1234567890_secret_token';
    const ciphertext = await encryptSecret(plaintext, TEST_SECRET);
    expect(ciphertext).not.toContain(plaintext);

    const decrypted = await decryptSecret(ciphertext, TEST_SECRET);
    expect(decrypted).toBe(plaintext);

    await expect(decryptSecret(ciphertext, 'wrong-secret-key')).rejects.toThrow();
  });

  it('compares strings via timingSafeEqualStrings', async () => {
    expect(await timingSafeEqualStrings('abc-123', 'abc-123')).toBe(true);
    expect(await timingSafeEqualStrings('abc-123', 'abc-124')).toBe(false);
    expect(await timingSafeEqualStrings('abc-123', 'abc-1234')).toBe(false);
  });

  it('strictly gates POST /api/auth/dev-login on DEV_AUTH_BYPASS=true and localhost', async () => {
    // 1. DEV_AUTH_BYPASS false on localhost -> 404
    const res1 = await worker.fetch(
      new Request('http://localhost:8787/api/auth/dev-login', { method: 'POST' }),
      makeMockEnv({ DEV_AUTH_BYPASS: 'false' }),
      mockCtx
    );
    expect(res1.status).toBe(404);

    // 2. DEV_AUTH_BYPASS true on production host njorda.net -> 404
    const res2 = await worker.fetch(
      new Request('https://njorda.net/api/auth/dev-login', { method: 'POST' }),
      makeMockEnv({ DEV_AUTH_BYPASS: 'true' }),
      mockCtx
    );
    expect(res2.status).toBe(404);

    // 3. DEV_AUTH_BYPASS true on localhost -> 200 + valid njorda_session cookie
    const res3 = await worker.fetch(
      new Request('http://localhost:8787/api/auth/dev-login', { method: 'POST' }),
      makeMockEnv({ DEV_AUTH_BYPASS: 'true' }),
      mockCtx
    );
    expect(res3.status).toBe(200);
    const setCookie = res3.headers.get('set-cookie') || '';
    expect(setCookie).toContain('njorda_session=');
    expect(setCookie).toContain('HttpOnly');

    const cookieMatch = setCookie.match(/njorda_session=([^;]+)/);
    expect(cookieMatch).not.toBeNull();
    const session = await verifySessionToken(
      decodeURIComponent(cookieMatch![1]),
      TEST_SECRET
    );
    expect(session?.sub).toBe('dev-local-owner');
    expect(session?.isDev).toBe(true);
  });

  it('authorizes Apple identities against allowlisted emails, wildcard domain, and pinned sub', async () => {
    const allowedEmails = 'nearofseven@gmail.com,nick@njorda.net,email@njorda.net,*@njorda.net';

    // Exact & wildcard domain matches with verified boolean or string 'true'
    expect(
      await isAuthorizedAppleIdentity(
        { sub: 'sub-1', email: 'nearofseven@gmail.com', email_verified: true },
        { allowedEmails }
      )
    ).toEqual({ allowed: true });

    expect(
      await isAuthorizedAppleIdentity(
        { sub: 'sub-2', email: 'nick@njorda.net', email_verified: true },
        { allowedEmails }
      )
    ).toEqual({ allowed: true });

    expect(
      await isAuthorizedAppleIdentity(
        { sub: 'sub-3', email: 'email@njorda.net', email_verified: 'true' },
        { allowedEmails }
      )
    ).toEqual({ allowed: true });

    expect(
      await isAuthorizedAppleIdentity(
        { sub: 'sub-4', email: 'anything@njorda.net', email_verified: 'true' },
        { allowedEmails }
      )
    ).toEqual({ allowed: true });

    // Unverified email rejected
    const unverified = await isAuthorizedAppleIdentity(
      { sub: 'sub-1', email: 'nearofseven@gmail.com', email_verified: false },
      { allowedEmails }
    );
    expect(unverified.allowed).toBe(false);

    // Non-allowlisted, lookalike domain, and private relay rejected when only email allowlist is configured
    const stranger = await isAuthorizedAppleIdentity(
      { sub: 'sub-x', email: 'stranger@gmail.com', email_verified: true },
      { allowedEmails }
    );
    expect(stranger.allowed).toBe(false);

    const lookalike = await isAuthorizedAppleIdentity(
      { sub: 'sub-x', email: 'evil@njorda.net.attacker.com', email_verified: true },
      { allowedEmails }
    );
    expect(lookalike.allowed).toBe(false);

    const relay = await isAuthorizedAppleIdentity(
      { sub: 'sub-x', email: 'xyz@privaterelay.appleid.com', email_verified: true },
      { allowedEmails }
    );
    expect(relay.allowed).toBe(false);
    expect(relay.reason).toContain('Share My Email');

    // Exact pinned APPLE_ALLOWED_SUB allows even with private relay; mismatched sub rejects
    expect(
      await isAuthorizedAppleIdentity(
        { sub: '001234.owner.sub', email: 'xyz@privaterelay.appleid.com', email_verified: true },
        { allowedSub: '001234.owner.sub', allowedEmails }
      )
    ).toEqual({ allowed: true });

    const wrongSub = await isAuthorizedAppleIdentity(
      { sub: '009999.other.sub', email: 'nearofseven@gmail.com', email_verified: true },
      { allowedSub: '001234.owner.sub', allowedEmails }
    );
    expect(wrongSub.allowed).toBe(false);

    // Empty allowlist fails closed
    const emptyConfig = await isAuthorizedAppleIdentity(
      { sub: 'sub-1', email: 'nearofseven@gmail.com', email_verified: true },
      {}
    );
    expect(emptyConfig.allowed).toBe(false);
  });
});
