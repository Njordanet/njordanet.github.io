import type { AdminSession } from '../../shared/types';
import { parseCookies } from '../env';

const SESSION_COOKIE_NAME = 'njorda_session';
const SESSION_TTL_SECONDS = 2592000; // 30 days
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function base64UrlEncode(data: Uint8Array | ArrayBuffer): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

async function deriveAesKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(secret));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

function constantTimeXorEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', textEncoder.encode(a)),
    crypto.subtle.digest('SHA-256', textEncoder.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (
      a: ArrayBufferView | ArrayBuffer,
      b: ArrayBufferView | ArrayBuffer
    ) => boolean;
  };
  const equalDigest =
    typeof subtle.timingSafeEqual === 'function'
      ? subtle.timingSafeEqual(bytesA, bytesB)
      : constantTimeXorEqual(bytesA, bytesB);
  return equalDigest && a.length === b.length;
}

export async function signValue(data: string, secret: string): Promise<string> {
  const key = await importHmacKey(secret);
  const encodedData = base64UrlEncode(textEncoder.encode(data));
  const sig = await crypto.subtle.sign('HMAC', key, textEncoder.encode(encodedData));
  return `${encodedData}.${base64UrlEncode(sig)}`;
}

export async function verifySignedValue(token: string, secret: string): Promise<string | null> {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedData, sigB64] = parts;
  try {
    const key = await importHmacKey(secret);
    const sigBytes = base64UrlDecode(sigB64);
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, textEncoder.encode(encodedData));
    if (!valid) return null;
    return textDecoder.decode(base64UrlDecode(encodedData));
  } catch {
    return null;
  }
}

export async function signSessionToken(payload: AdminSession, secret: string): Promise<string> {
  const header = base64UrlEncode(textEncoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = base64UrlEncode(textEncoder.encode(JSON.stringify(payload)));
  const signingInput = `${header}.${body}`;
  const key = await importHmacKey(secret);
  const signature = await crypto.subtle.sign('HMAC', key, textEncoder.encode(signingInput));
  return `${signingInput}.${base64UrlEncode(signature)}`;
}

export async function verifySessionToken(token: string, secret: string): Promise<AdminSession | null> {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, bodyB64, sigB64] = parts;
  try {
    const key = await importHmacKey(secret);
    const signingInput = textEncoder.encode(`${headerB64}.${bodyB64}`);
    const sigBytes = base64UrlDecode(sigB64);
    const valid = await crypto.subtle.verify('HMAC', key, sigBytes, signingInput);
    if (!valid) return null;

    const payload = JSON.parse(textDecoder.decode(base64UrlDecode(bodyB64))) as AdminSession;
    const now = Math.floor(Date.now() / 1000);
    if (!payload || typeof payload.sub !== 'string' || typeof payload.exp !== 'number' || payload.exp <= now) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function getAdminSession(request: Request, env: Env): Promise<AdminSession | null> {
  if (!env.SESSION_SECRET) return null;
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;
  return verifySessionToken(token, env.SESSION_SECRET);
}

export function buildSessionCookie(token: string, isHttps: boolean): string {
  const secure = isHttps ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_SECONDS}${secure}`;
}

export function clearSessionCookie(isHttps: boolean): string {
  const secure = isHttps ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`;
}

export async function encryptSecret(plaintext: string, secret: string): Promise<string> {
  const key = await deriveAesKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    textEncoder.encode(plaintext)
  );
  return `${base64UrlEncode(iv)}.${base64UrlEncode(encrypted)}`;
}

export async function decryptSecret(ciphertext: string, secret: string): Promise<string> {
  const parts = ciphertext.split('.');
  if (parts.length !== 2) {
    throw new Error('Invalid encrypted secret format');
  }
  const [ivB64, dataB64] = parts;
  const key = await deriveAesKey(secret);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64UrlDecode(ivB64) },
    key,
    base64UrlDecode(dataB64)
  );
  return textDecoder.decode(decrypted);
}
