import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { buildSessionCookie, signSessionToken } from '../src/worker/auth/session';
import worker from '../src/worker/index';

const TEST_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
const MIGRATION_SQL = fs.readFileSync(
  path.resolve(process.cwd(), 'migrations/0001_initial.sql'),
  'utf8'
);

type SqlParam = string | number | bigint | Uint8Array | null;

class MockD1PreparedStatement {
  private readonly db: DatabaseSync;
  private readonly sql: string;
  private readonly params: SqlParam[];

  constructor(db: DatabaseSync, sql: string, params: SqlParam[] = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }

  bind(...values: unknown[]): MockD1PreparedStatement {
    return new MockD1PreparedStatement(
      this.db,
      this.sql,
      values.map((v) => (v === undefined ? null : (v as SqlParam)))
    );
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    const plain = { ...row };
    if (colName) return (plain[colName] as T) ?? null;
    return plain as T;
  }

  async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean; meta: Record<string, unknown> }> {
    const rows = this.db.prepare(this.sql).all(...this.params) as Record<string, unknown>[];
    return { results: rows.map((r) => ({ ...r }) as T), success: true, meta: { duration: 0 } };
  }

  async run(): Promise<{ success: boolean; meta: { changes: number } }> {
    const info = this.db.prepare(this.sql).run(...this.params);
    return { success: true, meta: { changes: Number(info.changes ?? 0) } };
  }
}

function createTestEnv(): { env: Env; rawDb: DatabaseSync } {
  const rawDb = new DatabaseSync(':memory:');
  rawDb.exec(MIGRATION_SQL);
  rawDb
    .prepare(
      `INSERT INTO posts (
        id, slug, title, subtitle, excerpt, markdown,
        cover_image_url, cover_image_alt, tag_slug, status,
        published_at, pub_year, pub_month, pub_day,
        word_count, reading_time_min, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      'post-apple-reminders',
      'apple-reminders',
      'Apple Reminders </script>',
      'Tasks done simply',
      'How I organize recurring tasks in Apple Reminders.',
      '## Simple Lists\n\nTasks belong where you actually look at them.',
      '/media/substack/apple-reminders-1.jpg',
      '',
      'systems',
      'published',
      '2025-11-09T14:08:33.332Z',
      '2025',
      '11',
      '09',
      992,
      5,
      '2025-11-09T14:08:33.332Z',
      '2025-11-09T14:08:33.332Z'
    );

  const d1 = {
    prepare(sql: string) {
      return new MockD1PreparedStatement(rawDb, sql);
    },
    async batch(statements: MockD1PreparedStatement[]) {
      return Promise.all(statements.map((s) => s.run()));
    },
    async exec(sql: string) {
      rawDb.exec(sql);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;

  const env = {
    DB: d1,
    MEDIA: {} as unknown as R2Bucket,
    ASSETS: {
      fetch: async () => new Response('Not found', { status: 404 }),
    } as unknown as Fetcher,
    SESSION_SECRET: TEST_SECRET,
    SITE_ORIGIN: 'https://njorda.net',
    NEWSLETTER_FROM: "Njorda's Notebook <notebook@njorda.net>",
    APPLE_ALLOWED_EMAILS: 'nick@njorda.net',
    GA_MEASUREMENT_ID: 'G-LTY5BEN81W',
    GA_GATEWAY_PATH: '/metrics',
    DEV_AUTH_BYPASS: 'false',
  } as unknown as Env;

  return { env, rawDb };
}

const mockCtx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

function extractPageContext(html: string): Record<string, unknown> {
  const m = html.match(/<script id="njorda-page-context" type="application\/json">([\s\S]*?)<\/script>/);
  expect(m).not.toBeNull();
  return JSON.parse(m![1]);
}

describe('GA4 Analytics & Privacy Exclusions', () => {
  it('includes analytics.js and G-LTY5BEN81W on public static pages, and excludes plex.html', () => {
    const publicDir = path.resolve(process.cwd(), 'public');
    for (const file of ['index.html', 'about.html', 'tech.html', 'gallery.html']) {
      const html = fs.readFileSync(path.join(publicDir, file), 'utf8');
      expect(html).toContain('<meta name="njorda-ga-id" content="G-LTY5BEN81W">');
      expect(html).toContain('<meta name="njorda-ga-gateway" content="/metrics">');
      expect(html).toContain('/analytics.js?v=1');
      expect(html).toContain('/site.js?v=8');
    }

    const plexHtml = fs.readFileSync(path.join(publicDir, 'plex.html'), 'utf8');
    expect(plexHtml).not.toContain('njorda-ga-id');
    expect(plexHtml).not.toContain('analytics.js');
    expect(plexHtml).not.toContain('G-LTY5BEN81W');
  });

  it('injects GA4 metadata and XSS-safe page context on public blog routes', async () => {
    const { env } = createTestEnv();

    const indexRes = await worker.fetch(new Request('https://njorda.net/blog'), env, mockCtx);
    expect(indexRes.status).toBe(200);
    const indexHtml = await indexRes.text();
    expect(indexHtml).toContain('<meta name="njorda-ga-id" content="G-LTY5BEN81W">');
    expect(indexHtml).toContain('/analytics.js?v=1');
    const indexCtx = extractPageContext(indexHtml);
    expect(indexCtx.pageType).toBe('blog_index');
    expect(indexCtx.contentGroup).toBe('Blog Index');
    expect(indexCtx.internalTraffic).toBe(false);

    const postRes = await worker.fetch(
      new Request('https://njorda.net/blog/2025/11/09/apple-reminders'),
      env,
      mockCtx
    );
    expect(postRes.status).toBe(200);
    const postHtml = await postRes.text();
    // Ensure </script> in title was safely escaped and didn't break out of JSON script tag
    expect(postHtml).toContain('\\u003c/script\\u003e');
    const postCtx = extractPageContext(postHtml);
    expect(postCtx.pageType).toBe('blog_post');
    expect(postCtx.post_slug).toBe('apple-reminders');
    expect(postCtx.post_tag).toBe('Systems');
    expect(postCtx.word_count).toBe(992);
    expect(postCtx.reading_time_min).toBe(5);
    expect(postCtx.published_date).toBe('2025-11-09');
  });

  it('marks authenticated admin visits on public blog routes as internalTraffic without leaking admin UI', async () => {
    const { env } = createTestEnv();
    const now = Math.floor(Date.now() / 1000);
    const token = await signSessionToken(
      { sub: 'admin-sub', email: 'nick@njorda.net', name: 'Nick', iat: now, exp: now + 3600 },
      TEST_SECRET
    );
    const cookieVal = buildSessionCookie(token, true).split(';')[0];

    const res = await worker.fetch(
      new Request('https://njorda.net/blog', { headers: { Cookie: cookieVal } }),
      env,
      mockCtx
    );
    const html = await res.text();
    const ctx = extractPageContext(html);
    expect(ctx.internalTraffic).toBe(true);
  });

  it('strictly excludes /blog/admin and POST /api/admin/preview from GA4 tracking', async () => {
    const { env } = createTestEnv();
    const loginRes = await worker.fetch(new Request('https://njorda.net/blog/admin'), env, mockCtx);
    expect(loginRes.status).toBe(200);
    const loginHtml = await loginRes.text();
    expect(loginHtml).not.toContain('analytics.js');
    expect(loginHtml).not.toContain('njorda-ga-id');
    expect(loginHtml).not.toContain('G-LTY5BEN81W');

    const now = Math.floor(Date.now() / 1000);
    const token = await signSessionToken(
      { sub: 'admin-sub', email: 'nick@njorda.net', name: 'Nick', iat: now, exp: now + 3600 },
      TEST_SECRET
    );
    const cookieVal = buildSessionCookie(token, true).split(';')[0];

    const adminRes = await worker.fetch(
      new Request('https://njorda.net/blog/admin', { headers: { Cookie: cookieVal } }),
      env,
      mockCtx
    );
    expect(adminRes.status).toBe(200);
    const adminHtml = await adminRes.text();
    expect(adminHtml).not.toContain('analytics.js');
    expect(adminHtml).not.toContain('njorda-ga-id');
    expect(adminHtml).toContain("localStorage.setItem('njorda_internal_traffic','1')");

    const previewRes = await worker.fetch(
      new Request('https://njorda.net/api/admin/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieVal },
        body: JSON.stringify({
          title: 'Draft Preview',
          subtitle: '',
          markdown: 'Hello world',
          tag_slug: 'systems',
          cover_image_url: '',
          cover_image_alt: '',
        }),
      }),
      env,
      mockCtx
    );
    expect(previewRes.status).toBe(200);
    const previewJson = (await previewRes.json()) as { html: string };
    expect(previewJson.html).not.toContain('analytics.js');
    expect(previewJson.html).not.toContain('njorda-ga-id');
  });

  it('sanitizes PII/emails and clamps long strings in public/analytics.js', () => {
    const scriptCode = fs.readFileSync(path.resolve(process.cwd(), 'public/analytics.js'), 'utf8');
    const dataLayer: unknown[] = [];
    const windowObj: Record<string, unknown> = {
      location: {
        pathname: '/about.html',
        hostname: 'localhost',
        search: '',
        origin: 'http://localhost:8787',
        href: 'http://localhost:8787/about.html',
      },
      localStorage: { getItem: () => null },
      dataLayer,
      addEventListener: () => {},
      setTimeout: () => 0,
      clearTimeout: () => {},
      setInterval: () => 0,
      clearInterval: () => {},
      requestAnimationFrame: () => 0,
    };
    const documentObj = {
      documentElement: { getAttribute: () => 'light', clientHeight: 800 },
      head: { appendChild: () => {} },
      getElementById: () => null,
      querySelector: (sel: string) => {
        if (sel === 'meta[name="njorda-ga-id"]') return { getAttribute: () => 'G-LTY5BEN81W' };
        if (sel === 'meta[name="njorda-ga-gateway"]') return { getAttribute: () => '/metrics' };
        return null;
      },
      addEventListener: () => {},
      visibilityState: 'visible',
    };
    windowObj.window = windowObj;
    windowObj.document = documentObj;

    vm.runInNewContext(scriptCode, {
      window: windowObj,
      document: documentObj,
      URLSearchParams,
      URL,
      Date,
      Math,
    });

    const track = windowObj.njordaTrack as (name: string, params: Record<string, unknown>) => void;
    expect(typeof track).toBe('function');
    expect(windowObj['ga-disable-G-LTY5BEN81W']).toBe(true);

    track('search', {
      search_term: 'contact user@example.com ' + 'a'.repeat(150),
      results_count: 3,
    });

    const tracked = windowObj.__njordaTrackedEvents as Array<{ event: string; params: Record<string, unknown> }>;
    const last = tracked[tracked.length - 1];
    expect(last.event).toBe('search');
    expect(String(last.params.search_term)).not.toContain('user@example.com');
    expect(String(last.params.search_term)).toContain('[redacted]');
    expect(String(last.params.search_term).length).toBeLessThanOrEqual(100);
  });
});
