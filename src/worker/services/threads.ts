import type { PostRecord } from '../../shared/types';
import { decryptSecret, encryptSecret } from '../auth/session';
import { getSettingValue, upsertSettings } from '../db';
import { getSecret, logEvent } from '../env';

const THREADS_AUTH_BASE = 'https://threads.net/oauth/authorize';
const THREADS_GRAPH_BASE = 'https://graph.threads.net';

export function isThreadsConfigured(env: Env): boolean {
  return Boolean(getSecret(env, 'THREADS_APP_ID') && getSecret(env, 'THREADS_APP_SECRET'));
}

export function getThreadsAuthUrl(env: Env, origin: string, state: string): string {
  const appId = getSecret(env, 'THREADS_APP_ID');
  if (!appId) {
    throw new Error('THREADS_APP_ID is not configured.');
  }
  const url = new URL(THREADS_AUTH_BASE);
  url.searchParams.set('client_id', appId);
  url.searchParams.set('redirect_uri', `${origin.replace(/\/+$/, '')}/api/auth/threads/callback`);
  url.searchParams.set('scope', 'threads_basic,threads_content_publish');
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  return url.toString();
}

export async function exchangeThreadsCallback(
  env: Env,
  code: string,
  origin: string
): Promise<{ userId: string; username: string; expiresAt: string }> {
  const appId = getSecret(env, 'THREADS_APP_ID');
  const appSecret = getSecret(env, 'THREADS_APP_SECRET');
  if (!appId || !appSecret) {
    throw new Error('THREADS_APP_ID and THREADS_APP_SECRET are required.');
  }

  const redirectUri = `${origin.replace(/\/+$/, '')}/api/auth/threads/callback`;
  const shortRes = await fetch(`${THREADS_GRAPH_BASE}/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: appId,
      client_secret: appSecret,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      code,
    }).toString(),
  });

  if (!shortRes.ok) {
    const errText = await shortRes.text();
    throw new Error(`Threads short-lived token exchange failed (${shortRes.status}): ${errText}`);
  }

  const shortJson = (await shortRes.json()) as { access_token: string; user_id?: string | number };

  const longUrl = new URL(`${THREADS_GRAPH_BASE}/access_token`);
  longUrl.searchParams.set('grant_type', 'th_exchange_token');
  longUrl.searchParams.set('client_secret', appSecret);
  longUrl.searchParams.set('access_token', shortJson.access_token);

  const longRes = await fetch(longUrl.toString());
  if (!longRes.ok) {
    const errText = await longRes.text();
    throw new Error(`Threads long-lived token exchange failed (${longRes.status}): ${errText}`);
  }
  const longJson = (await longRes.json()) as { access_token: string; expires_in?: number };

  const meUrl = new URL(`${THREADS_GRAPH_BASE}/v1.0/me`);
  meUrl.searchParams.set('fields', 'id,username');
  meUrl.searchParams.set('access_token', longJson.access_token);
  const meRes = await fetch(meUrl.toString());
  if (!meRes.ok) {
    const errText = await meRes.text();
    throw new Error(`Threads profile lookup failed (${meRes.status}): ${errText}`);
  }
  const meJson = (await meRes.json()) as { id: string; username: string };

  const expiresInSec = longJson.expires_in ?? 60 * 86400;
  const expiresAt = new Date(Date.now() + expiresInSec * 1000).toISOString();
  const encryptedToken = await encryptSecret(longJson.access_token, env.SESSION_SECRET);

  await upsertSettings(env.DB, {
    threads_access_token_enc: encryptedToken,
    threads_user_id: String(meJson.id || shortJson.user_id || ''),
    threads_username: meJson.username || '',
    threads_token_expires_at: expiresAt,
  });

  logEvent('info', 'threads.oauth.connected', {
    userId: meJson.id,
    username: meJson.username,
    expiresAt,
  });

  return {
    userId: meJson.id,
    username: meJson.username,
    expiresAt,
  };
}

export async function postToThreads(
  env: Env,
  post: PostRecord,
  customText: string,
  origin: string
): Promise<{ id: string; url: string }> {
  const [encryptedToken, userId] = await Promise.all([
    getSettingValue(env.DB, 'threads_access_token_enc'),
    getSettingValue(env.DB, 'threads_user_id'),
  ]);

  if (!encryptedToken || !userId) {
    throw new Error('Threads account is not connected.');
  }

  const accessToken = await decryptSecret(encryptedToken, env.SESSION_SECRET);
  const postUrl = `${origin.replace(/\/+$/, '')}/blog/${post.pub_year}/${post.pub_month}/${post.pub_day}/${post.slug}`;
  const text = customText.trim() || `${post.title}\n\n${postUrl}`;

  // Step 1: Create container
  const createRes = await fetch(`${THREADS_GRAPH_BASE}/v1.0/${userId}/threads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      media_type: 'TEXT',
      text,
      link_attachment: postUrl,
      access_token: accessToken,
    }).toString(),
  });
  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Threads container creation failed (${createRes.status}): ${errText}`);
  }
  const createJson = (await createRes.json()) as { id: string };

  // Step 2: Publish container
  const publishRes = await fetch(`${THREADS_GRAPH_BASE}/v1.0/${userId}/threads_publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      creation_id: createJson.id,
      access_token: accessToken,
    }).toString(),
  });
  if (!publishRes.ok) {
    const errText = await publishRes.text();
    throw new Error(`Threads publish failed (${publishRes.status}): ${errText}`);
  }
  const publishJson = (await publishRes.json()) as { id: string };

  // Step 3: Permalink lookup
  let permalink = '';
  try {
    const permUrl = new URL(`${THREADS_GRAPH_BASE}/v1.0/${publishJson.id}`);
    permUrl.searchParams.set('fields', 'id,permalink');
    permUrl.searchParams.set('access_token', accessToken);
    const permRes = await fetch(permUrl.toString());
    if (permRes.ok) {
      const permJson = (await permRes.json()) as { permalink?: string };
      permalink = permJson.permalink || '';
    }
  } catch (err) {
    logEvent('warn', 'threads.permalink_lookup_failed', {
      id: publishJson.id,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  await env.DB.prepare('UPDATE posts SET threads_id = ?, threads_url = ? WHERE id = ?')
    .bind(publishJson.id, permalink, post.id)
    .run();

  logEvent('info', 'threads.posted', { postId: post.id, id: publishJson.id, url: permalink });
  return { id: publishJson.id, url: permalink };
}

export async function refreshThreadsTokenIfNeeded(env: Env): Promise<void> {
  const [encryptedToken, expiresAtRaw] = await Promise.all([
    getSettingValue(env.DB, 'threads_access_token_enc'),
    getSettingValue(env.DB, 'threads_token_expires_at'),
  ]);

  if (!encryptedToken || !expiresAtRaw) return;

  const expiresAtMs = Date.parse(expiresAtRaw);
  if (Number.isNaN(expiresAtMs)) return;

  const thirtyDaysMs = 30 * 86400 * 1000;
  if (expiresAtMs - Date.now() > thirtyDaysMs) {
    return;
  }

  try {
    const currentToken = await decryptSecret(encryptedToken, env.SESSION_SECRET);
    const refreshUrl = new URL(`${THREADS_GRAPH_BASE}/refresh_access_token`);
    refreshUrl.searchParams.set('grant_type', 'th_refresh_token');
    refreshUrl.searchParams.set('access_token', currentToken);

    const res = await fetch(refreshUrl.toString());
    if (!res.ok) {
      const errText = await res.text();
      logEvent('error', 'threads.token_refresh_failed', { status: res.status, errText });
      return;
    }

    const json = (await res.json()) as { access_token: string; expires_in?: number };
    const nextExpiresAt = new Date(Date.now() + (json.expires_in ?? 60 * 86400) * 1000).toISOString();
    const nextEncrypted = await encryptSecret(json.access_token, env.SESSION_SECRET);

    await upsertSettings(env.DB, {
      threads_access_token_enc: nextEncrypted,
      threads_token_expires_at: nextExpiresAt,
    });

    logEvent('info', 'threads.token_refreshed', { expiresAt: nextExpiresAt });
  } catch (err) {
    logEvent('error', 'threads.token_refresh_exception', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
