import { Hono } from 'hono';
import type { AdminSession } from '../../shared/types';
import { getSecret, getSiteOrigin, isHttpsRequest, logEvent, parseCookies } from '../env';
import {
  base64UrlDecode,
  base64UrlEncode,
  buildSessionCookie,
  clearSessionCookie,
  getAdminSession,
  signSessionToken,
  signValue,
  timingSafeEqualStrings,
  verifySignedValue,
} from './session';

const APPLE_AUTH_URL = 'https://appleid.apple.com/auth/authorize';
const APPLE_TOKEN_URL = 'https://appleid.apple.com/auth/token';
const APPLE_JWKS_URL = 'https://appleid.apple.com/auth/keys';
const OAUTH_STATE_COOKIE = 'apple_oauth_state';
const SESSION_TTL_SECONDS = 2592000;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

interface AppleJwk extends JsonWebKey {
  kid: string;
  alg?: string;
  use?: string;
}

interface AppleOAuthStatePayload {
  state: string;
  nonce: string;
  exp: number;
}

interface AppleIdClaims {
  iss: string;
  aud: string;
  sub: string;
  exp: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean | string;
}

let cachedJwks: { keys: AppleJwk[]; fetchedAt: number } | null = null;

function randomHex(byteCount = 24): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteCount));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function isAuthorizedAppleIdentity(
  claims: { sub: string; email?: string; email_verified?: boolean | string },
  config: { allowedSub?: string; allowedEmails?: string }
): Promise<{ allowed: boolean; reason?: string }> {
  const allowedSub = (config.allowedSub ?? '').trim();
  const allowedEmails = (config.allowedEmails ?? '').trim();

  if (!allowedSub && !allowedEmails) {
    return { allowed: false, reason: 'Owner allowlist is not configured.' };
  }

  if (allowedSub) {
    const subMatches = await timingSafeEqualStrings(claims.sub, allowedSub);
    if (subMatches) {
      return { allowed: true };
    }
    return { allowed: false, reason: 'Apple account is not the site owner.' };
  }

  const isVerified = claims.email_verified === true || claims.email_verified === 'true';
  if (!isVerified) {
    return { allowed: false, reason: 'Apple email address is not verified.' };
  }

  const email = (claims.email ?? '').trim().toLowerCase();
  const parts = email.split('@');
  if (parts.length !== 2 || parts[0].length === 0 || parts[1].length === 0) {
    return { allowed: false, reason: 'Apple email address is missing or invalid.' };
  }

  if (parts[1] === 'privaterelay.appleid.com') {
    return {
      allowed: false,
      reason: 'Please choose "Share My Email" when signing in with Apple (or pin APPLE_ALLOWED_SUB).',
    };
  }

  const entries = allowedEmails
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  for (const entry of entries) {
    if (entry.startsWith('*@')) {
      const domain = entry.slice(2);
      if (domain.length > 0 && parts[1] === domain) {
        return { allowed: true };
      }
    } else if (await timingSafeEqualStrings(email, entry)) {
      return { allowed: true };
    }
  }

  return {
    allowed: false,
    reason: "This Apple account is not authorized to access Njorda's Notebook.",
  };
}

export function isAppleAuthConfigured(env: Env): boolean {
  const hasAllowlist = Boolean(
    getSecret(env, 'APPLE_ALLOWED_SUB') || getSecret(env, 'APPLE_ALLOWED_EMAILS')
  );
  return Boolean(
    getSecret(env, 'APPLE_TEAM_ID') &&
      getSecret(env, 'APPLE_KEY_ID') &&
      getSecret(env, 'APPLE_WEB_CLIENT_ID') &&
      getSecret(env, 'APPLE_PRIVATE_KEY') &&
      hasAllowlist
  );
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const normalized = pem
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function generateAppleClientSecret(env: Env): Promise<string> {
  const teamId = getSecret(env, 'APPLE_TEAM_ID')!;
  const keyId = getSecret(env, 'APPLE_KEY_ID')!;
  const clientId = getSecret(env, 'APPLE_WEB_CLIENT_ID')!;
  const privateKeyPem = getSecret(env, 'APPLE_PRIVATE_KEY')!;

  const pkcs8 = pemToArrayBuffer(privateKeyPem);
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pkcs8,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(textEncoder.encode(JSON.stringify({ alg: 'ES256', kid: keyId })));
  const payload = base64UrlEncode(
    textEncoder.encode(
      JSON.stringify({
        iss: teamId,
        iat: now,
        exp: now + 300,
        aud: 'https://appleid.apple.com',
        sub: clientId,
      })
    )
  );
  const signingInput = `${header}.${payload}`;
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    textEncoder.encode(signingInput)
  );
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

async function fetchAppleJwks(forceRefresh = false): Promise<AppleJwk[]> {
  const now = Date.now();
  if (!forceRefresh && cachedJwks && now - cachedJwks.fetchedAt < 3600_000) {
    return cachedJwks.keys;
  }
  const res = await fetch(APPLE_JWKS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Apple JWKS (${res.status})`);
  }
  const data = (await res.json()) as { keys?: AppleJwk[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  cachedJwks = { keys, fetchedAt: now };
  return keys;
}

async function verifyAppleIdToken(
  idToken: string,
  expectedClientId: string,
  expectedNonce: string
): Promise<AppleIdClaims> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Apple id_token');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(textDecoder.decode(base64UrlDecode(headerB64))) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Apple id_token algorithm');
  }

  let keys = await fetchAppleJwks(false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await fetchAppleJwks(true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error('Matching Apple JWKS key not found');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const verified = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    base64UrlDecode(sigB64),
    textEncoder.encode(`${headerB64}.${payloadB64}`)
  );
  if (!verified) {
    throw new Error('Invalid Apple id_token signature');
  }

  const claims = JSON.parse(textDecoder.decode(base64UrlDecode(payloadB64))) as AppleIdClaims;
  const now = Math.floor(Date.now() / 1000);

  if (claims.iss !== 'https://appleid.apple.com') {
    throw new Error('Invalid Apple id_token issuer');
  }
  if (claims.aud !== expectedClientId) {
    throw new Error('Invalid Apple id_token audience');
  }
  if (typeof claims.exp !== 'number' || claims.exp <= now) {
    throw new Error('Expired Apple id_token');
  }
  if (!claims.nonce || !(await timingSafeEqualStrings(claims.nonce, expectedNonce))) {
    throw new Error('Apple id_token nonce mismatch');
  }

  return claims;
}

function buildStateCookie(signedState: string, isHttps: boolean): string {
  if (isHttps) {
    return `${OAUTH_STATE_COOKIE}=${encodeURIComponent(signedState)}; HttpOnly; Secure; SameSite=None; Path=/api/auth/apple; Max-Age=600`;
  }
  return `${OAUTH_STATE_COOKIE}=${encodeURIComponent(signedState)}; HttpOnly; SameSite=Lax; Path=/api/auth/apple; Max-Age=600`;
}

function clearStateCookie(isHttps: boolean): string {
  if (isHttps) {
    return `${OAUTH_STATE_COOKIE}=; HttpOnly; Secure; SameSite=None; Path=/api/auth/apple; Max-Age=0`;
  }
  return `${OAUTH_STATE_COOKIE}=; HttpOnly; SameSite=Lax; Path=/api/auth/apple; Max-Age=0`;
}

export const authRoutes = new Hono<{ Bindings: Env }>();

authRoutes.get('/apple/start', async (c) => {
  if (!isAppleAuthConfigured(c.env)) {
    return c.json({ error: 'Sign in with Apple is not configured.' }, 503);
  }
  const clientId = getSecret(c.env, 'APPLE_WEB_CLIENT_ID')!;
  const origin = getSiteOrigin(c.req.raw, c.env);
  const isHttps = isHttpsRequest(c.req.raw);

  const state = randomHex(24);
  const nonce = randomHex(24);
  const exp = Math.floor(Date.now() / 1000) + 600;
  const signedState = await signValue(JSON.stringify({ state, nonce, exp }), c.env.SESSION_SECRET);

  const redirectUri = `${origin}/api/auth/apple/callback`;
  const authUrl = new URL(APPLE_AUTH_URL);
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('response_type', 'code id_token');
  authUrl.searchParams.set('response_mode', 'form_post');
  authUrl.searchParams.set('scope', 'name email');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('nonce', nonce);

  return new Response(null, {
    status: 302,
    headers: {
      Location: authUrl.toString(),
      'Set-Cookie': buildStateCookie(signedState, isHttps),
    },
  });
});

authRoutes.post('/apple/callback', async (c) => {
  if (!isAppleAuthConfigured(c.env)) {
    return c.json({ error: 'Sign in with Apple is not configured.' }, 503);
  }
  const isHttps = isHttpsRequest(c.req.raw);
  const origin = getSiteOrigin(c.req.raw, c.env);
  const form = await c.req.parseBody();

  const errParam = typeof form.error === 'string' ? form.error : '';
  if (errParam) {
    logEvent('warn', 'auth.apple.callback_error', { error: errParam });
    const headers = new Headers({ Location: `/blog/admin?error=${encodeURIComponent(errParam)}` });
    headers.append('Set-Cookie', clearStateCookie(isHttps));
    return new Response(null, { status: 302, headers });
  }

  const formState = typeof form.state === 'string' ? form.state : '';
  const code = typeof form.code === 'string' ? form.code : '';
  const formIdToken = typeof form.id_token === 'string' ? form.id_token : '';
  const userRaw = typeof form.user === 'string' ? form.user : '';

  const cookies = parseCookies(c.req.raw);
  const signedCookie = cookies[OAUTH_STATE_COOKIE];
  if (!signedCookie) {
    return c.json({ error: 'Missing OAuth state cookie' }, 400);
  }

  const verifiedJson = await verifySignedValue(signedCookie, c.env.SESSION_SECRET);
  if (!verifiedJson) {
    return c.json({ error: 'Invalid OAuth state signature' }, 400);
  }

  let statePayload: AppleOAuthStatePayload;
  try {
    statePayload = JSON.parse(verifiedJson) as AppleOAuthStatePayload;
  } catch {
    return c.json({ error: 'Malformed OAuth state payload' }, 400);
  }

  const now = Math.floor(Date.now() / 1000);
  if (statePayload.exp <= now || !(await timingSafeEqualStrings(statePayload.state, formState))) {
    return c.json({ error: 'OAuth state expired or mismatched' }, 400);
  }

  const clientId = getSecret(c.env, 'APPLE_WEB_CLIENT_ID')!;

  let exchangedIdToken = '';
  if (code) {
    const clientSecret = await generateAppleClientSecret(c.env);
    const tokenParams = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: `${origin}/api/auth/apple/callback`,
    });
    const tokenRes = await fetch(APPLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenParams.toString(),
    });
    if (!tokenRes.ok) {
      const errText = await tokenRes.text();
      logEvent('error', 'auth.apple.token_exchange_failed', { status: tokenRes.status, errText });
      return c.json({ error: 'Apple token exchange failed' }, 401);
    }
    const tokenJson = (await tokenRes.json()) as { id_token?: string };
    exchangedIdToken = tokenJson.id_token || '';
  }

  const idToken = exchangedIdToken || formIdToken;
  if (!idToken) {
    return c.json({ error: 'Missing id_token from Apple' }, 400);
  }

  let claims: AppleIdClaims;
  try {
    claims = await verifyAppleIdToken(idToken, clientId, statePayload.nonce);
  } catch (err) {
    logEvent('warn', 'auth.apple.id_token_invalid', {
      message: err instanceof Error ? err.message : String(err),
    });
    return c.json({ error: 'Invalid Apple identity token' }, 401);
  }

  const authCheck = await isAuthorizedAppleIdentity(
    {
      sub: claims.sub,
      email: claims.email,
      email_verified: claims.email_verified,
    },
    {
      allowedSub: getSecret(c.env, 'APPLE_ALLOWED_SUB'),
      allowedEmails: getSecret(c.env, 'APPLE_ALLOWED_EMAILS'),
    }
  );
  if (!authCheck.allowed) {
    logEvent('warn', 'auth.apple.forbidden', {
      subPrefix: claims.sub.slice(0, 8),
      reason: authCheck.reason,
    });
    return c.json(
      { error: authCheck.reason || 'Account is not authorized as Notebook owner' },
      403
    );
  }

  let displayName: string | undefined;
  if (userRaw) {
    try {
      const parsedUser = JSON.parse(userRaw) as { name?: { firstName?: string; lastName?: string } };
      const fullName = [parsedUser.name?.firstName, parsedUser.name?.lastName].filter(Boolean).join(' ').trim();
      if (fullName) displayName = fullName;
    } catch {
      // Ignore malformed optional user JSON
    }
  }

  const session: AdminSession = {
    sub: claims.sub,
    email: claims.email,
    name: displayName || 'Nick Jordan',
    isDev: false,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };

  const token = await signSessionToken(session, c.env.SESSION_SECRET);
  logEvent('info', 'auth.apple.login_success', { sub: claims.sub });

  const headers = new Headers({ Location: '/blog/admin' });
  headers.append('Set-Cookie', buildSessionCookie(token, isHttps));
  headers.append('Set-Cookie', clearStateCookie(isHttps));
  return new Response(null, { status: 302, headers });
});

authRoutes.post('/dev-login', async (c) => {
  const reqUrl = new URL(c.req.url);
  const isLocalhost = reqUrl.hostname === 'localhost' || reqUrl.hostname === '127.0.0.1';
  if (c.env.DEV_AUTH_BYPASS !== 'true' || !isLocalhost) {
    return c.json({ error: 'Not found' }, 404);
  }

  const now = Math.floor(Date.now() / 1000);
  const session: AdminSession = {
    sub: 'dev-local-owner',
    email: 'dev@localhost',
    name: 'Local Dev Owner',
    isDev: true,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };

  const token = await signSessionToken(session, c.env.SESSION_SECRET);
  const isHttps = isHttpsRequest(c.req.raw);
  logEvent('info', 'auth.dev_login_success', { hostname: reqUrl.hostname });

  return c.json(
    { ok: true, session },
    200,
    { 'Set-Cookie': buildSessionCookie(token, isHttps) }
  );
});

authRoutes.post('/logout', (c) => {
  const isHttps = isHttpsRequest(c.req.raw);
  return c.json(
    { ok: true },
    200,
    { 'Set-Cookie': clearSessionCookie(isHttps) }
  );
});

authRoutes.get('/me', async (c) => {
  const session = await getAdminSession(c.req.raw, c.env);
  return c.json({
    authenticated: Boolean(session),
    session,
  });
});
