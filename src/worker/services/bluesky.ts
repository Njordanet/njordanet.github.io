import type { PostRecord } from '../../shared/types';
import { getSecret, logEvent } from '../env';

const BSKY_API_BASE = 'https://bsky.social/xrpc';
const MAX_BSKY_THUMB_BYTES = 950_000;
const textEncoder = new TextEncoder();

interface BskyFacet {
  index: { byteStart: number; byteEnd: number };
  features: Array<
    | { $type: 'app.bsky.richtext.facet#link'; uri: string }
    | { $type: 'app.bsky.richtext.facet#tag'; tag: string }
  >;
}

function computeUtf8Facets(text: string): BskyFacet[] {
  const facets: BskyFacet[] = [];

  const byteOffsetOf = (charIdx: number) =>
    textEncoder.encode(text.slice(0, charIdx)).byteLength;

  // URL facets
  const urlRe = /https?:\/\/[^\s<>"')]+/g;
  let match: RegExpExecArray | null;
  while ((match = urlRe.exec(text)) !== null) {
    const cleanUrl = match[0].replace(/[.,!?;:]+$/, '');
    const byteStart = byteOffsetOf(match.index);
    const byteEnd = byteStart + textEncoder.encode(cleanUrl).byteLength;
    facets.push({
      index: { byteStart, byteEnd },
      features: [{ $type: 'app.bsky.richtext.facet#link', uri: cleanUrl }],
    });
  }

  // Hashtag facets
  const tagRe = /(^|\s)#([a-zA-Z0-9_]+)/g;
  while ((match = tagRe.exec(text)) !== null) {
    const hashCharIdx = match.index + match[1].length;
    const rawTag = match[2];
    const byteStart = byteOffsetOf(hashCharIdx);
    const byteEnd = byteStart + textEncoder.encode(`#${rawTag}`).byteLength;
    facets.push({
      index: { byteStart, byteEnd },
      features: [{ $type: 'app.bsky.richtext.facet#tag', tag: rawTag }],
    });
  }

  return facets;
}

async function createBskySession(env: Env): Promise<{ accessJwt: string; did: string; handle: string }> {
  const handle = getSecret(env, 'BLUESKY_HANDLE');
  const password = getSecret(env, 'BLUESKY_APP_PASSWORD');
  if (!handle || !password) {
    throw new Error('Bluesky credentials (BLUESKY_HANDLE, BLUESKY_APP_PASSWORD) are not configured.');
  }

  const res = await fetch(`${BSKY_API_BASE}/com.atproto.server.createSession`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: handle, password }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Bluesky authentication failed (${res.status}): ${errText}`);
  }

  return (await res.json()) as { accessJwt: string; did: string; handle: string };
}

export async function testBlueskyConnection(env: Env): Promise<{ handle: string; did: string }> {
  const session = await createBskySession(env);
  return { handle: session.handle, did: session.did };
}

export async function postToBluesky(
  env: Env,
  post: PostRecord,
  customText: string,
  origin: string
): Promise<{ uri: string; url: string }> {
  const session = await createBskySession(env);
  const postUrl = `${origin.replace(/\/+$/, '')}/blog/${post.pub_year}/${post.pub_month}/${post.pub_day}/${post.slug}`;
  const text = customText.trim() || `${post.title}\n\n${postUrl}`;
  const facets = computeUtf8Facets(text);

  let thumbBlob: unknown | undefined;
  if (post.cover_image_url && post.cover_image_url.startsWith('/media/')) {
    const key = post.cover_image_url.replace(/^\/media\//, '');
    const obj = await env.MEDIA.get(key);
    if (obj && obj.size <= MAX_BSKY_THUMB_BYTES) {
      const contentType = obj.httpMetadata?.contentType || 'image/jpeg';
      const bytes = await obj.arrayBuffer();
      const uploadRes = await fetch(`${BSKY_API_BASE}/com.atproto.repo.uploadBlob`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.accessJwt}`,
          'Content-Type': contentType,
        },
        body: bytes,
      });
      if (uploadRes.ok) {
        const uploaded = (await uploadRes.json()) as { blob?: unknown };
        thumbBlob = uploaded.blob;
      } else {
        logEvent('warn', 'bluesky.upload_blob_failed', { status: uploadRes.status, key });
      }
    }
  }

  const record = {
    $type: 'app.bsky.feed.post',
    text,
    facets: facets.length > 0 ? facets : undefined,
    createdAt: new Date().toISOString(),
    embed: {
      $type: 'app.bsky.embed.external',
      external: {
        uri: postUrl,
        title: post.title,
        description: post.subtitle || post.excerpt || '',
        ...(thumbBlob ? { thumb: thumbBlob } : {}),
      },
    },
  };

  const createRes = await fetch(`${BSKY_API_BASE}/com.atproto.repo.createRecord`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.accessJwt}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      repo: session.did,
      collection: 'app.bsky.feed.post',
      record,
    }),
  });

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Bluesky createRecord failed (${createRes.status}): ${errText}`);
  }

  const created = (await createRes.json()) as { uri: string };
  const rkey = created.uri.split('/').pop() || '';
  const url = `https://bsky.app/profile/${session.handle}/post/${rkey}`;

  await env.DB.prepare('UPDATE posts SET bluesky_uri = ?, bluesky_url = ? WHERE id = ?')
    .bind(created.uri, url, post.id)
    .run();

  logEvent('info', 'bluesky.posted', { postId: post.id, uri: created.uri, url });
  return { uri: created.uri, url };
}
