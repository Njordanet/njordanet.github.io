import { Hono, type Context } from 'hono';
import { renderMarkdownToHtml } from '../../shared/markdown';
import { isAppleAuthConfigured } from '../auth/apple';
import { getAdminSession, timingSafeEqualStrings, verifySignedValue } from '../auth/session';
import {
  getPublishedPostByPath,
  getRedirectTargetByPath,
  getRelatedPublishedPosts,
  getSettings,
  getTagBySlug,
  listPublishedPosts,
  listTags,
} from '../db';
import { getAnalyticsConfig, getSiteOrigin, isHttpsRequest, logEvent, parseCookies } from '../env';
import { confirmSubscription, unsubscribeToken } from '../services/newsletter';
import { exchangeThreadsCallback } from '../services/threads';
import {
  type PageAnalyticsConfig,
  renderAdminAppShell,
  renderAdminLoginPage,
  renderBlogIndexPage,
  renderNewsletterStatusPage,
  renderPostPage,
  renderRssFeed,
} from '../views/templates';

async function resolvePublicAnalytics(c: Context<{ Bindings: Env }>): Promise<PageAnalyticsConfig | null> {
  const cfg = getAnalyticsConfig(c.env);
  if (!cfg.measurementId) return null;
  const session = await getAdminSession(c.req.raw, c.env);
  return {
    measurementId: cfg.measurementId,
    gatewayPath: cfg.gatewayPath,
    internalTraffic: Boolean(session),
  };
}

interface ViteManifestEntry {
  file: string;
  css?: string[];
  isEntry?: boolean;
}

async function resolveAdminAssets(
  request: Request,
  env: Env
): Promise<{ jsSrc: string; cssHref?: string }> {
  try {
    const manifestUrl = new URL('/assets/admin/.vite/manifest.json', request.url);
    const res = await env.ASSETS.fetch(new Request(manifestUrl.toString()));
    if (res.ok) {
      const manifest = (await res.json()) as Record<string, ViteManifestEntry>;
      const entry =
        manifest['index.html'] ||
        manifest['src/main.tsx'] ||
        Object.values(manifest).find((v) => v.isEntry);
      if (entry?.file) {
        const jsSrc = entry.file.startsWith('/')
          ? entry.file
          : `/assets/admin/${entry.file}`;
        const firstCss = entry.css?.[0];
        const cssHref = firstCss
          ? firstCss.startsWith('/')
            ? firstCss
            : `/assets/admin/${firstCss}`
          : undefined;
        return { jsSrc, cssHref };
      }
    }
  } catch {
    // Fall back to default built paths
  }
  return { jsSrc: '/assets/admin/main.js', cssHref: '/assets/admin/main.css' };
}

export const blogRoutes = new Hono<{ Bindings: Env }>();

// Threads OAuth callback
blogRoutes.get('/api/auth/threads/callback', async (c) => {
  const code = c.req.query('code') || '';
  const state = c.req.query('state') || '';
  const errParam = c.req.query('error') || '';
  const isHttps = isHttpsRequest(c.req.raw);
  const clearCookie = `threads_oauth_state=; HttpOnly; SameSite=Lax; Path=/api/auth/threads; Max-Age=0${isHttps ? '; Secure' : ''}`;

  if (errParam) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: `/blog/admin?tab=settings&threads_error=${encodeURIComponent(errParam)}`,
        'Set-Cookie': clearCookie,
      },
    });
  }

  const cookies = parseCookies(c.req.raw);
  const signedCookie = cookies.threads_oauth_state;
  const verified = signedCookie ? await verifySignedValue(signedCookie, c.env.SESSION_SECRET) : null;
  if (!verified || !code) {
    return c.text('Invalid Threads OAuth callback state', 400);
  }

  let payload: { state: string; exp: number };
  try {
    payload = JSON.parse(verified) as { state: string; exp: number };
  } catch {
    return c.text('Malformed Threads OAuth state', 400);
  }

  const now = Math.floor(Date.now() / 1000);
  if (payload.exp <= now || !(await timingSafeEqualStrings(payload.state, state))) {
    return c.text('Threads OAuth state expired or mismatched', 400);
  }

  const origin = getSiteOrigin(c.req.raw, c.env);
  try {
    await exchangeThreadsCallback(c.env, code, origin);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logEvent('error', 'threads.oauth.callback_failed', { error: msg });
    return new Response(null, {
      status: 302,
      headers: {
        Location: `/blog/admin?tab=settings&threads_error=${encodeURIComponent(msg)}`,
        'Set-Cookie': clearCookie,
      },
    });
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: '/blog/admin?tab=settings&threads=connected',
      'Set-Cookie': clearCookie,
    },
  });
});

// Blog index
async function handleBlogIndex(c: Context<{ Bindings: Env }>) {
  const tagParam = c.req.query('tag')?.trim() || undefined;
  const searchQuery = c.req.query('q')?.trim() || undefined;
  const siteOrigin = getSiteOrigin(c.req.raw, c.env);

  const [posts, tags, settings, activeTag, analyticsConfig] = await Promise.all([
    listPublishedPosts(c.env.DB, { tag: tagParam, q: searchQuery }),
    listTags(c.env.DB, true),
    getSettings(c.env.DB),
    tagParam ? getTagBySlug(c.env.DB, tagParam) : Promise.resolve(null),
    resolvePublicAnalytics(c),
  ]);

  const html = renderBlogIndexPage({
    posts,
    tags,
    settings,
    siteOrigin,
    activeTag,
    searchQuery,
    archiveFilter: null,
    analyticsConfig,
  });
  return c.html(html, 200);
}

blogRoutes.get('/blog', (c) => handleBlogIndex(c));
blogRoutes.get('/blog/', (c) => handleBlogIndex(c));

// RSS 2.0 Feed
blogRoutes.get('/blog/rss.xml', async (c) => {
  const siteOrigin = getSiteOrigin(c.req.raw, c.env);
  const [posts, settings] = await Promise.all([
    listPublishedPosts(c.env.DB, { limit: 20 }),
    getSettings(c.env.DB),
  ]);

  const xml = renderRssFeed({ posts, settings, siteOrigin });
  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  });
});

// Tag archive
blogRoutes.get('/blog/tag/:slug', async (c) => {
  const slug = c.req.param('slug');
  const siteOrigin = getSiteOrigin(c.req.raw, c.env);
  const activeTag = await getTagBySlug(c.env.DB, slug);
  if (!activeTag) {
    return c.text('Category not found', 404);
  }

  const [posts, tags, settings, analyticsConfig] = await Promise.all([
    listPublishedPosts(c.env.DB, { tag: slug }),
    listTags(c.env.DB, true),
    getSettings(c.env.DB),
    resolvePublicAnalytics(c),
  ]);

  return c.html(
    renderBlogIndexPage({
      posts,
      tags,
      settings,
      siteOrigin,
      activeTag,
      archiveFilter: null,
      analyticsConfig,
    })
  );
});

// Newsletter confirm & unsubscribe
blogRoutes.get('/blog/newsletter/confirm', async (c) => {
  const token = c.req.query('token')?.trim() || '';
  const [settings, analyticsConfig] = await Promise.all([
    getSettings(c.env.DB),
    resolvePublicAnalytics(c),
  ]);
  const result = token
    ? await confirmSubscription(c.env, token)
    : { ok: false, message: 'Missing confirmation token.' };

  return c.html(
    renderNewsletterStatusPage({
      title: result.ok ? 'Subscription Confirmed' : 'Confirmation Error',
      message: result.message,
      ok: result.ok,
      settings,
      newsletterAction: 'confirm',
      analyticsConfig,
    }),
    result.ok ? 200 : 400
  );
});

blogRoutes.get('/blog/newsletter/unsubscribe', async (c) => {
  const token = c.req.query('token')?.trim() || '';
  const [settings, analyticsConfig] = await Promise.all([
    getSettings(c.env.DB),
    resolvePublicAnalytics(c),
  ]);
  const result = token
    ? await unsubscribeToken(c.env, token)
    : { ok: false, message: 'Missing unsubscribe token.' };

  return c.html(
    renderNewsletterStatusPage({
      title: result.ok ? 'Unsubscribed' : 'Unsubscribe Error',
      message: result.message,
      ok: result.ok,
      settings,
      newsletterAction: 'unsubscribe',
      analyticsConfig,
    }),
    result.ok ? 200 : 400
  );
});

// Admin SPA & login gate
async function handleAdminRoute(c: Context<{ Bindings: Env }>) {
  const session = await getAdminSession(c.req.raw, c.env);
  const reqUrl = new URL(c.req.url);
  const isLocalhost = reqUrl.hostname === 'localhost' || reqUrl.hostname === '127.0.0.1';
  const devBypass = c.env.DEV_AUTH_BYPASS === 'true' && isLocalhost;

  if (!session) {
    const html = renderAdminLoginPage({
      devBypass,
      appleConfigured: isAppleAuthConfigured(c.env),
      error: c.req.query('error'),
    });
    return new Response(html, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  const assets = await resolveAdminAssets(c.req.raw, c.env);
  const html = renderAdminAppShell({
    jsSrc: assets.jsSrc,
    cssHref: assets.cssHref,
    session,
  });

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

blogRoutes.get('/blog/admin', (c) => handleAdminRoute(c));
blogRoutes.get('/blog/admin/*', (c) => handleAdminRoute(c));

// Date archives: /blog/YYYY and /blog/YYYY/MM
blogRoutes.get('/blog/:year{[0-9]{4}}', async (c) => {
  const year = c.req.param('year');
  const siteOrigin = getSiteOrigin(c.req.raw, c.env);
  const [posts, tags, settings, analyticsConfig] = await Promise.all([
    listPublishedPosts(c.env.DB, { year }),
    listTags(c.env.DB, true),
    getSettings(c.env.DB),
    resolvePublicAnalytics(c),
  ]);

  return c.html(
    renderBlogIndexPage({
      posts,
      tags,
      settings,
      siteOrigin,
      archiveFilter: { year },
      analyticsConfig,
    })
  );
});

blogRoutes.get('/blog/:year{[0-9]{4}}/:month{[0-9]{2}}', async (c) => {
  const year = c.req.param('year');
  const month = c.req.param('month');
  const siteOrigin = getSiteOrigin(c.req.raw, c.env);
  const [posts, tags, settings, analyticsConfig] = await Promise.all([
    listPublishedPosts(c.env.DB, { year, month }),
    listTags(c.env.DB, true),
    getSettings(c.env.DB),
    resolvePublicAnalytics(c),
  ]);

  return c.html(
    renderBlogIndexPage({
      posts,
      tags,
      settings,
      siteOrigin,
      archiveFilter: { year, month },
      analyticsConfig,
    })
  );
});

// Post permalink: /blog/YYYY/MM/DD/slug
blogRoutes.get('/blog/:year{[0-9]{4}}/:month{[0-9]{2}}/:day{[0-9]{2}}/:slug', async (c) => {
  const year = c.req.param('year');
  const month = c.req.param('month');
  const day = c.req.param('day');
  const slug = c.req.param('slug');
  const siteOrigin = getSiteOrigin(c.req.raw, c.env);

  const post = await getPublishedPostByPath(c.env.DB, year, month, day, slug);
  if (!post) {
    const oldPath = `/blog/${year}/${month}/${day}/${slug}`;
    const redirectTarget = await getRedirectTargetByPath(c.env.DB, oldPath);
    if (redirectTarget) {
      const targetUrl = `/blog/${redirectTarget.pub_year}/${redirectTarget.pub_month}/${redirectTarget.pub_day}/${redirectTarget.slug}`;
      return c.redirect(targetUrl, 301);
    }
    const [settings, analyticsConfig] = await Promise.all([
      getSettings(c.env.DB),
      resolvePublicAnalytics(c),
    ]);
    return c.html(
      renderNewsletterStatusPage({
        title: 'Entry Not Found',
        message: 'That notebook entry could not be found.',
        ok: false,
        settings,
        newsletterAction: 'not_found',
        analyticsConfig,
      }),
      404
    );
  }

  const [settings, relatedPosts, analyticsConfig] = await Promise.all([
    getSettings(c.env.DB),
    getRelatedPublishedPosts(c.env.DB, post.id, post.tag_slug, 3),
    resolvePublicAnalytics(c),
  ]);

  const htmlBody = renderMarkdownToHtml(post.markdown);
  const html = renderPostPage({
    post,
    htmlBody,
    settings,
    siteOrigin,
    relatedPosts,
    isPreview: false,
    analyticsConfig,
  });

  return c.html(html, 200);
});
