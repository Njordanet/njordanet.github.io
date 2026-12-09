import { Hono } from 'hono';
import { z } from 'zod';
import {
  computeWordStats,
  extractExcerpt,
  formatDateParts,
  renderMarkdownToHtml,
  slugify,
} from '../../shared/markdown';
import type { PostRecord } from '../../shared/types';
import { isAppleAuthConfigured } from '../auth/apple';
import { getAdminSession, signValue } from '../auth/session';
import {
  createPost,
  createTag,
  deletePost,
  deleteSubscriber,
  deleteTag,
  getPostById,
  getSettings,
  getSettingValue,
  getTagBySlug,
  listAllPosts,
  listPublishedPosts,
  listSubscribers,
  listTags,
  updatePost,
  updateTag,
  upsertSettings,
} from '../db';
import { getAnalyticsConfig, getSecret, getSiteOrigin, isHttpsRequest, logEvent } from '../env';
import { testBlueskyConnection, postToBluesky } from '../services/bluesky';
import {
  sendPostBroadcast,
  sendTestNewsletter,
  subscribeEmail,
} from '../services/newsletter';
import {
  getThreadsAuthUrl,
  isThreadsConfigured,
  postToThreads,
} from '../services/threads';
import { renderPostPage } from '../views/templates';

const subscribeSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
  website: z.string().optional(),
});

const createPostSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  slug: z.string().trim().max(160).optional(),
  subtitle: z.string().trim().max(400).optional(),
  excerpt: z.string().trim().max(500).optional(),
  markdown: z.string().default(''),
  cover_image_url: z.string().trim().max(500).optional(),
  cover_image_alt: z.string().trim().max(300).optional(),
  tag_slug: z.string().trim().min(1, 'Category tag is required'),
});

const updatePostSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  slug: z.string().trim().min(1).max(160).optional(),
  subtitle: z.string().trim().max(400).optional(),
  excerpt: z.string().trim().max(500).optional(),
  markdown: z.string().optional(),
  cover_image_url: z.string().trim().max(500).optional(),
  cover_image_alt: z.string().trim().max(300).optional(),
  tag_slug: z.string().trim().min(1).optional(),
  published_at: z.string().trim().optional(),
});

const publishPostSchema = z.object({
  publishedAt: z.string().trim().optional(),
  sendNewsletter: z.enum(['none', 'full', 'excerpt']).optional().default('none'),
  postToBluesky: z.boolean().optional().default(false),
  blueskyText: z.string().trim().max(300).optional(),
  postToThreads: z.boolean().optional().default(false),
  threadsText: z.string().trim().max(500).optional(),
});

const newsletterTestSchema = z.object({
  email: z.string().trim().email().optional(),
});

const previewSchema = z.object({
  title: z.string().default('Untitled Preview'),
  subtitle: z.string().optional().default(''),
  markdown: z.string().default(''),
  cover_image_url: z.string().optional().default(''),
  cover_image_alt: z.string().optional().default(''),
  tag_slug: z.string().optional().default('writing'),
  published_at: z.string().optional(),
});

const createTagSchema = z.object({
  slug: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).optional().default(''),
});

const updateTagSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(300).optional(),
});

const updateSettingsSchema = z.object({
  notebook_title: z.string().trim().min(1).max(120).optional(),
  notebook_tagline: z.string().trim().max(200).optional(),
  reply_email: z.string().trim().email().optional(),
  giscus_repo: z.string().trim().max(160).optional(),
  giscus_repo_id: z.string().trim().max(120).optional(),
  giscus_category: z.string().trim().max(120).optional(),
  giscus_category_id: z.string().trim().max(120).optional(),
});

function escapeCsvCell(raw: string | null | undefined): string {
  const val = String(raw ?? '');
  const safe = /^[=+\-@]/.test(val) ? `'${val}` : val;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export const apiRoutes = new Hono<{ Bindings: Env }>();

// --- Public API ---

apiRoutes.get('/posts/recent', async (c) => {
  const rawLimit = Number.parseInt(c.req.query('limit') || '3', 10);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 20) : 3;
  const posts = await listPublishedPosts(c.env.DB, { limit });
  return c.json({
    posts: posts.map((p) => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      subtitle: p.subtitle,
      excerpt: p.excerpt,
      cover_image_url: p.cover_image_url,
      tag_slug: p.tag_slug,
      tag_name: p.tag_name,
      published_at: p.published_at,
      pub_year: p.pub_year,
      pub_month: p.pub_month,
      pub_day: p.pub_day,
      reading_time_min: p.reading_time_min,
      url: `/blog/${p.pub_year}/${p.pub_month}/${p.pub_day}/${p.slug}`,
    })),
  });
});

apiRoutes.get('/posts', async (c) => {
  const tag = c.req.query('tag')?.trim() || undefined;
  const q = c.req.query('q')?.trim() || undefined;
  const [posts, tags] = await Promise.all([
    listPublishedPosts(c.env.DB, { tag, q }),
    listTags(c.env.DB, true),
  ]);
  return c.json({ posts, tags });
});

apiRoutes.post('/newsletter/subscribe', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = subscribeSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message || 'Invalid email address.' },
      400
    );
  }

  // Silent honeypot drop for bots
  if (parsed.data.website && parsed.data.website.trim().length > 0) {
    return c.json({
      ok: true,
      status: 'pending',
      message: 'Almost done — check your email to confirm your subscription.',
    });
  }

  const origin = getSiteOrigin(c.req.raw, c.env);
  const result = await subscribeEmail(c.env, parsed.data.email, origin);
  return c.json({ ok: true, ...result });
});

// --- Admin Auth Guard ---

const adminRoutes = new Hono<{ Bindings: Env }>();

adminRoutes.use('*', async (c, next) => {
  const session = await getAdminSession(c.req.raw, c.env);
  if (!session) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  await next();
});

// --- Admin Posts CRUD ---

adminRoutes.get('/posts', async (c) => {
  const status = c.req.query('status')?.trim() || undefined;
  const tag = c.req.query('tag')?.trim() || undefined;
  const q = c.req.query('q')?.trim() || undefined;
  const posts = await listAllPosts(c.env.DB, { status, tag, q });
  return c.json({ posts });
});

adminRoutes.get('/posts/:id', async (c) => {
  const post = await getPostById(c.env.DB, c.req.param('id'));
  if (!post) {
    return c.json({ error: 'Post not found' }, 404);
  }
  return c.json({ post });
});

adminRoutes.post('/posts', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = createPostSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid post payload' }, 400);
  }

  const data = parsed.data;
  const tag = await getTagBySlug(c.env.DB, data.tag_slug);
  if (!tag) {
    return c.json({ error: `Unknown category tag '${data.tag_slug}'` }, 400);
  }

  const now = new Date().toISOString();
  const { wordCount, readingTimeMin } = computeWordStats(data.markdown);
  const excerpt = data.excerpt?.trim() || extractExcerpt(data.markdown, data.subtitle, 180);
  const slug = slugify(data.slug || data.title);

  const post: PostRecord = {
    id: crypto.randomUUID(),
    slug,
    title: data.title,
    subtitle: data.subtitle ?? '',
    excerpt,
    markdown: data.markdown,
    cover_image_url: data.cover_image_url ?? '',
    cover_image_alt: data.cover_image_alt ?? '',
    tag_slug: tag.slug,
    status: 'draft',
    published_at: null,
    pub_year: '',
    pub_month: '',
    pub_day: '',
    word_count: wordCount,
    reading_time_min: readingTimeMin,
    newsletter_sent_at: null,
    bluesky_uri: null,
    bluesky_url: null,
    threads_id: null,
    threads_url: null,
    created_at: now,
    updated_at: now,
  };

  try {
    const created = await createPost(c.env.DB, post);
    return c.json({ post: created }, 201);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('UNIQUE')) {
      return c.json({ error: 'A post with that slug and date already exists.' }, 409);
    }
    throw err;
  }
});

adminRoutes.put('/posts/:id', async (c) => {
  const id = c.req.param('id');
  const existing = await getPostById(c.env.DB, id);
  if (!existing) {
    return c.json({ error: 'Post not found' }, 404);
  }

  const raw = await c.req.json().catch(() => null);
  const parsed = updatePostSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid post payload' }, 400);
  }

  const data = parsed.data;
  if (data.tag_slug) {
    const tag = await getTagBySlug(c.env.DB, data.tag_slug);
    if (!tag) {
      return c.json({ error: `Unknown category tag '${data.tag_slug}'` }, 400);
    }
  }

  const nextMarkdown = data.markdown ?? existing.markdown;
  const nextSubtitle = data.subtitle ?? existing.subtitle;
  const { wordCount, readingTimeMin } = computeWordStats(nextMarkdown);
  const nextExcerpt =
    data.excerpt !== undefined
      ? data.excerpt.trim() || extractExcerpt(nextMarkdown, nextSubtitle, 180)
      : existing.excerpt || extractExcerpt(nextMarkdown, nextSubtitle, 180);

  const nextSlug = data.slug ? slugify(data.slug) : existing.slug;
  let nextPublishedAt = existing.published_at;
  let pubYear = existing.pub_year;
  let pubMonth = existing.pub_month;
  let pubDay = existing.pub_day;

  if (existing.status === 'published') {
    const targetIso = data.published_at
      ? new Date(data.published_at).toISOString()
      : existing.published_at || new Date().toISOString();
    nextPublishedAt = targetIso;
    const parts = formatDateParts(targetIso);
    pubYear = parts.pub_year;
    pubMonth = parts.pub_month;
    pubDay = parts.pub_day;
  } else if (data.published_at) {
    nextPublishedAt = new Date(data.published_at).toISOString();
  }

  const oldPath =
    existing.status === 'published' && existing.pub_year
      ? `/blog/${existing.pub_year}/${existing.pub_month}/${existing.pub_day}/${existing.slug}`
      : undefined;

  try {
    const updated = await updatePost(
      c.env.DB,
      id,
      {
        title: data.title ?? existing.title,
        slug: nextSlug,
        subtitle: nextSubtitle,
        excerpt: nextExcerpt,
        markdown: nextMarkdown,
        cover_image_url: data.cover_image_url ?? existing.cover_image_url,
        cover_image_alt: data.cover_image_alt ?? existing.cover_image_alt,
        tag_slug: data.tag_slug ?? existing.tag_slug,
        published_at: nextPublishedAt,
        pub_year: pubYear,
        pub_month: pubMonth,
        pub_day: pubDay,
        word_count: wordCount,
        reading_time_min: readingTimeMin,
        updated_at: new Date().toISOString(),
      },
      oldPath
    );
    return c.json({ post: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('UNIQUE')) {
      return c.json({ error: 'A published post with that date and slug already exists.' }, 409);
    }
    throw err;
  }
});

adminRoutes.delete('/posts/:id', async (c) => {
  const deleted = await deletePost(c.env.DB, c.req.param('id'));
  if (!deleted) {
    return c.json({ error: 'Post not found' }, 404);
  }
  return c.json({ ok: true });
});

// --- Publish + Multi-Channel Distribution ---

adminRoutes.post('/posts/:id/publish', async (c) => {
  const id = c.req.param('id');
  const existing = await getPostById(c.env.DB, id);
  if (!existing) {
    return c.json({ error: 'Post not found' }, 404);
  }

  const raw = await c.req.json().catch(() => ({}));
  const parsed = publishPostSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid publish options' }, 400);
  }

  const opts = parsed.data;
  const now = new Date().toISOString();
  const targetIso = opts.publishedAt
    ? new Date(opts.publishedAt).toISOString()
    : existing.published_at || now;
  const { pub_year, pub_month, pub_day } = formatDateParts(targetIso);
  const { wordCount, readingTimeMin } = computeWordStats(existing.markdown);

  const oldPath =
    existing.status === 'published' && existing.pub_year
      ? `/blog/${existing.pub_year}/${existing.pub_month}/${existing.pub_day}/${existing.slug}`
      : undefined;

  const publishedPost = await updatePost(
    c.env.DB,
    id,
    {
      status: 'published',
      published_at: targetIso,
      pub_year,
      pub_month,
      pub_day,
      word_count: wordCount,
      reading_time_min: readingTimeMin,
      updated_at: now,
    },
    oldPath
  );

  if (!publishedPost) {
    return c.json({ error: 'Failed to update post status' }, 500);
  }

  const origin = getSiteOrigin(c.req.raw, c.env);
  const results: {
    newsletter: { status: string; broadcastId?: string; error?: string };
    bluesky: { status: string; uri?: string; url?: string; error?: string };
    threads: { status: string; id?: string; url?: string; error?: string };
  } = {
    newsletter: { status: 'skipped' },
    bluesky: { status: 'skipped' },
    threads: { status: 'skipped' },
  };

  if (opts.sendNewsletter !== 'none') {
    try {
      const sent = await sendPostBroadcast(c.env, publishedPost, opts.sendNewsletter, origin);
      results.newsletter = { status: 'sent', broadcastId: sent.broadcastId };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logEvent('error', 'publish.newsletter_failed', { postId: id, error: msg });
      results.newsletter = { status: 'failed', error: msg };
    }
  }

  if (opts.postToBluesky) {
    try {
      const bsky = await postToBluesky(c.env, publishedPost, opts.blueskyText || '', origin);
      results.bluesky = { status: 'sent', uri: bsky.uri, url: bsky.url };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logEvent('error', 'publish.bluesky_failed', { postId: id, error: msg });
      results.bluesky = { status: 'failed', error: msg };
    }
  }

  if (opts.postToThreads) {
    try {
      const th = await postToThreads(c.env, publishedPost, opts.threadsText || '', origin);
      results.threads = { status: 'sent', id: th.id, url: th.url };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logEvent('error', 'publish.threads_failed', { postId: id, error: msg });
      results.threads = { status: 'failed', error: msg };
    }
  }

  const refreshed = (await getPostById(c.env.DB, id)) ?? publishedPost;
  return c.json({ post: refreshed, results });
});

adminRoutes.post('/posts/:id/newsletter-test', async (c) => {
  const id = c.req.param('id');
  const post = await getPostById(c.env.DB, id);
  if (!post) {
    return c.json({ error: 'Post not found' }, 404);
  }

  const raw = await c.req.json().catch(() => ({}));
  const parsed = newsletterTestSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: 'Invalid test email address' }, 400);
  }

  const settings = await getSettings(c.env.DB);
  const toEmail = parsed.data.email || settings.reply_email;
  const origin = getSiteOrigin(c.req.raw, c.env);

  const res = await sendTestNewsletter(c.env, post, toEmail, origin);
  return c.json({ ...res, toEmail });
});

adminRoutes.post('/preview', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = previewSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: 'Invalid preview payload' }, 400);
  }

  const d = parsed.data;
  const now = d.published_at || new Date().toISOString();
  const { pub_year, pub_month, pub_day } = formatDateParts(now);
  const { wordCount, readingTimeMin } = computeWordStats(d.markdown);
  const tag = await getTagBySlug(c.env.DB, d.tag_slug);
  const settings = await getSettings(c.env.DB);
  const origin = getSiteOrigin(c.req.raw, c.env);

  const previewPost: PostRecord = {
    id: 'preview',
    slug: slugify(d.title),
    title: d.title,
    subtitle: d.subtitle,
    excerpt: extractExcerpt(d.markdown, d.subtitle, 180),
    markdown: d.markdown,
    cover_image_url: d.cover_image_url,
    cover_image_alt: d.cover_image_alt,
    tag_slug: tag?.slug ?? d.tag_slug,
    tag_name: tag?.name ?? d.tag_slug,
    status: 'draft',
    published_at: now,
    pub_year,
    pub_month,
    pub_day,
    word_count: wordCount,
    reading_time_min: readingTimeMin,
    newsletter_sent_at: null,
    bluesky_uri: null,
    bluesky_url: null,
    threads_id: null,
    threads_url: null,
    created_at: now,
    updated_at: now,
  };

  const renderedBody = renderMarkdownToHtml(d.markdown);
  const html = renderPostPage({
    post: previewPost,
    htmlBody: renderedBody,
    settings,
    siteOrigin: origin,
    relatedPosts: [],
    isPreview: true,
  });

  return c.json({ html, renderedBody, wordCount, readingTimeMin });
});

// --- Tags CRUD ---

adminRoutes.get('/tags', async (c) => {
  const tags = await listTags(c.env.DB, false);
  return c.json({ tags });
});

adminRoutes.post('/tags', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = createTagSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid tag payload' }, 400);
  }
  const slug = slugify(parsed.data.slug);
  const existing = await getTagBySlug(c.env.DB, slug);
  if (existing) {
    return c.json({ error: `Tag '${slug}' already exists.` }, 409);
  }
  const tag = await createTag(c.env.DB, {
    slug,
    name: parsed.data.name,
    description: parsed.data.description,
  });
  return c.json({ tag }, 201);
});

adminRoutes.put('/tags/:slug', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = updateTagSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid tag update' }, 400);
  }
  const updated = await updateTag(c.env.DB, c.req.param('slug'), parsed.data);
  if (!updated) {
    return c.json({ error: 'Tag not found' }, 404);
  }
  return c.json({ tag: updated });
});

adminRoutes.delete('/tags/:slug', async (c) => {
  const reassignTo = c.req.query('reassignTo')?.trim() || undefined;
  const result = await deleteTag(c.env.DB, c.req.param('slug'), reassignTo);
  if (!result.deleted) {
    return c.json({ error: result.error }, result.status as 400 | 404);
  }
  return c.json({ ok: true });
});

// --- Subscribers ---

adminRoutes.get('/subscribers', async (c) => {
  const subscribers = await listSubscribers(c.env.DB);
  return c.json({ subscribers });
});

adminRoutes.delete('/subscribers/:id', async (c) => {
  const deleted = await deleteSubscriber(c.env.DB, c.req.param('id'));
  if (!deleted) {
    return c.json({ error: 'Subscriber not found' }, 404);
  }
  return c.json({ ok: true });
});

adminRoutes.get('/subscribers/export.csv', async (c) => {
  const subscribers = await listSubscribers(c.env.DB);
  const lines = ['id,email,status,created_at,confirmed_at,unsubscribed_at'];
  for (const s of subscribers) {
    lines.push(
      [
        escapeCsvCell(s.id),
        escapeCsvCell(s.email),
        escapeCsvCell(s.status),
        escapeCsvCell(s.created_at),
        escapeCsvCell(s.confirmed_at),
        escapeCsvCell(s.unsubscribed_at),
      ].join(',')
    );
  }
  return new Response(`${lines.join('\n')}\n`, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="subscribers.csv"',
    },
  });
});

// --- Settings & Integrations ---

adminRoutes.get('/settings', async (c) => {
  const settings = await getSettings(c.env.DB);
  return c.json({ settings });
});

adminRoutes.put('/settings', async (c) => {
  const raw = await c.req.json().catch(() => null);
  const parsed = updateSettingsSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json({ error: parsed.error.issues[0]?.message || 'Invalid settings' }, 400);
  }

  const updates: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed.data)) {
    if (v !== undefined) {
      updates[k] = v;
    }
  }
  await upsertSettings(c.env.DB, updates);
  const settings = await getSettings(c.env.DB);
  return c.json({ settings });
});

adminRoutes.get('/integrations/status', async (c) => {
  const [threadsEnc, threadsUserId, threadsUsername, threadsExpiresAt] = await Promise.all([
    getSettingValue(c.env.DB, 'threads_access_token_enc'),
    getSettingValue(c.env.DB, 'threads_user_id'),
    getSettingValue(c.env.DB, 'threads_username'),
    getSettingValue(c.env.DB, 'threads_token_expires_at'),
  ]);

  const blueskyHandle = getSecret(c.env, 'BLUESKY_HANDLE') || null;
  const blueskyConfigured = Boolean(blueskyHandle && getSecret(c.env, 'BLUESKY_APP_PASSWORD'));
  const resendConfigured = Boolean(getSecret(c.env, 'RESEND_API_KEY'));
  const resendAudienceConfigured = Boolean(
    resendConfigured && getSecret(c.env, 'RESEND_AUDIENCE_ID')
  );

  const analytics = getAnalyticsConfig(c.env);

  return c.json({
    appleConfigured: isAppleAuthConfigured(c.env),
    devAuthBypass: c.env.DEV_AUTH_BYPASS === 'true',
    resendConfigured,
    resendAudienceConfigured,
    blueskyConfigured,
    blueskyHandle,
    threadsAppConfigured: isThreadsConfigured(c.env),
    threadsConnected: Boolean(threadsEnc && threadsUserId),
    threadsUsername,
    threadsTokenExpiresAt: threadsExpiresAt,
    analytics: {
      configured: Boolean(analytics.measurementId),
      measurementId: analytics.measurementId || null,
      gatewayPath: analytics.gatewayPath,
    },
  });
});

adminRoutes.post('/integrations/bluesky/test', async (c) => {
  try {
    const res = await testBlueskyConnection(c.env);
    return c.json({ ok: true, ...res });
  } catch (err) {
    return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 400);
  }
});

adminRoutes.get('/integrations/threads/start', async (c) => {
  if (!isThreadsConfigured(c.env)) {
    return c.json({ error: 'THREADS_APP_ID and THREADS_APP_SECRET are not configured.' }, 503);
  }

  const origin = getSiteOrigin(c.req.raw, c.env);
  const isHttps = isHttpsRequest(c.req.raw);
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  const state = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const signedState = await signValue(
    JSON.stringify({ state, exp: Math.floor(Date.now() / 1000) + 600 }),
    c.env.SESSION_SECRET
  );
  const authUrl = getThreadsAuthUrl(c.env, origin, state);

  const cookie = `threads_oauth_state=${encodeURIComponent(signedState)}; HttpOnly; SameSite=Lax; Path=/api/auth/threads; Max-Age=600${isHttps ? '; Secure' : ''}`;

  if (c.req.query('format') === 'json') {
    return c.json({ url: authUrl }, 200, { 'Set-Cookie': cookie });
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: authUrl,
      'Set-Cookie': cookie,
    },
  });
});

apiRoutes.route('/admin', adminRoutes);
