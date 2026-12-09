import { Hono } from 'hono';
import { getAdminSession } from '../auth/session';
import { logEvent } from '../env';

const ALLOWED_MIME_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export const mediaPublicRoutes = new Hono<{ Bindings: Env }>();

mediaPublicRoutes.get('/media/*', async (c) => {
  const key = c.req.path.replace(/^\/media\//, '');
  if (!key || key.includes('..')) {
    return c.text('Not found', 404);
  }

  const object = await c.env.MEDIA.get(key);
  if (!object || !object.body) {
    return c.text('Not found', 404);
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  if (!headers.get('Content-Type')) {
    headers.set('Content-Type', 'application/octet-stream');
  }
  if (object.httpEtag) {
    headers.set('ETag', object.httpEtag);
  }
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');

  return new Response(object.body, { status: 200, headers });
});

export const mediaAdminRoutes = new Hono<{ Bindings: Env }>();

mediaAdminRoutes.post('/upload', async (c) => {
  const session = await getAdminSession(c.req.raw, c.env);
  if (!session) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const form = await c.req.parseBody();
  const file = form.file;
  const altText = typeof form.alt === 'string' ? form.alt.trim() : '';

  if (!(file instanceof File)) {
    return c.json({ error: 'Missing multipart file field "file"' }, 400);
  }

  const ext = ALLOWED_MIME_TYPES[file.type];
  if (!ext) {
    return c.json(
      { error: `Unsupported image type '${file.type}'. Allowed: jpeg, png, webp, gif.` },
      400
    );
  }

  if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
    return c.json({ error: 'File size must be between 1 byte and 10 MB.' }, 400);
  }

  const now = new Date();
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const id = crypto.randomUUID();
  const key = `blog/${yyyy}/${mm}/${id}.${ext}`;
  const url = `/media/${key}`;

  await c.env.MEDIA.put(key, file.stream(), {
    httpMetadata: {
      contentType: file.type,
      cacheControl: 'public, max-age=31536000, immutable',
    },
  });

  const createdAt = now.toISOString();
  await c.env.DB.prepare(
    `INSERT INTO media_assets (id, r2_key, url, content_type, byte_size, alt_text, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(id, key, url, file.type, file.size, altText, createdAt)
    .run();

  logEvent('info', 'media.upload', { key, contentType: file.type, byteSize: file.size });

  return c.json({
    id,
    key,
    url,
    contentType: file.type,
    byteSize: file.size,
  });
});
