import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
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
    const normalized = values.map((v) => (v === undefined ? null : (v as SqlParam)));
    return new MockD1PreparedStatement(this.db, this.sql, normalized);
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    const plain = { ...row };
    if (colName) return (plain[colName] as T) ?? null;
    return plain as T;
  }

  async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean; meta: Record<string, unknown> }> {
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.all(...this.params) as Record<string, unknown>[];
    return {
      results: rows.map((r) => ({ ...r }) as T),
      success: true,
      meta: { duration: 0 },
    };
  }

  async run(): Promise<{ success: boolean; meta: { changes: number } }> {
    const stmt = this.db.prepare(this.sql);
    const info = stmt.run(...this.params);
    return {
      success: true,
      meta: { changes: Number(info.changes ?? 0) },
    };
  }
}

function createSqliteD1(): { d1: D1Database; rawDb: DatabaseSync } {
  const rawDb = new DatabaseSync(':memory:');
  rawDb.exec('PRAGMA foreign_keys = ON;');
  rawDb.exec(MIGRATION_SQL);

  const d1 = {
    prepare(sql: string) {
      return new MockD1PreparedStatement(rawDb, sql);
    },
    async batch(statements: MockD1PreparedStatement[]) {
      rawDb.exec('BEGIN');
      try {
        const results = [];
        for (const s of statements) {
          results.push(await s.run());
        }
        rawDb.exec('COMMIT');
        return results;
      } catch (err) {
        rawDb.exec('ROLLBACK');
        throw err;
      }
    },
    async exec(sql: string) {
      rawDb.exec(sql);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;

  return { d1, rawDb };
}

function createMockR2(): R2Bucket {
  const store = new Map<string, { body: Uint8Array; contentType: string }>();
  return {
    async put(key: string, value: ReadableStream | ArrayBuffer | ArrayBufferView | string) {
      let bytes: Uint8Array;
      if (typeof value === 'string') {
        bytes = new TextEncoder().encode(value);
      } else if (value instanceof ArrayBuffer) {
        bytes = new Uint8Array(value);
      } else if (ArrayBuffer.isView(value)) {
        bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      } else {
        bytes = new Uint8Array(await new Response(value).arrayBuffer());
      }
      store.set(key, { body: bytes, contentType: 'application/octet-stream' });
      return null;
    },
    async get(key: string) {
      const item = store.get(key);
      if (!item) return null;
      return {
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(item.body);
            controller.close();
          },
        }),
        size: item.body.byteLength,
        httpEtag: '"mock-etag"',
        httpMetadata: { contentType: item.contentType },
        writeHttpMetadata(headers: Headers) {
          headers.set('Content-Type', item.contentType);
        },
        async arrayBuffer() {
          return item.body.buffer.slice(item.body.byteOffset, item.body.byteOffset + item.body.byteLength);
        },
      };
    },
  } as unknown as R2Bucket;
}

const mockCtx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
} as unknown as ExecutionContext;

function seedSamplePosts(rawDb: DatabaseSync) {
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
      'Apple Reminders',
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
      'post-boredom',
      'the-lost-art-of-boredom',
      'The Lost Art of Boredom',
      'Slowing down is now an act of rebellion',
      'Making room for quiet thinking.',
      '## Quiet Afternoons\n\nLeave the phone in another room.',
      '',
      '',
      'writing',
      'published',
      '2025-11-18T17:51:27.534Z',
      '2025',
      '11',
      '18',
      1732,
      8,
      '2025-11-18T17:51:27.534Z',
      '2025-11-18T17:51:27.534Z'
    );
}

describe('worker routes integration', () => {
  let env: Env;
  let rawDb: DatabaseSync;

  beforeEach(() => {
    const created = createSqliteD1();
    rawDb = created.rawDb;
    seedSamplePosts(rawDb);
    env = {
      DB: created.d1,
      MEDIA: createMockR2(),
      ASSETS: { fetch: async () => new Response('static', { status: 200 }) } as unknown as Fetcher,
      NEWSLETTER_FROM: "Njorda's Notebook <notebook@njorda.net>",
      DEV_AUTH_BYPASS: 'true',
      SESSION_SECRET: TEST_SECRET,
      SITE_ORIGIN: 'http://localhost:8787',
      APPLE_ALLOWED_EMAILS: 'nearofseven@gmail.com,nick@njorda.net,email@njorda.net,*@njorda.net',
      GA_MEASUREMENT_ID: 'G-LTY5BEN81W',
      GA_GATEWAY_PATH: '/metrics',
    };
  });

  async function loginCookie(): Promise<string> {
    const res = await worker.fetch(
      new Request('http://localhost:8787/api/auth/dev-login', { method: 'POST' }),
      env,
      mockCtx
    );
    const setCookie = res.headers.get('set-cookie') || '';
    const match = setCookie.match(/njorda_session=[^;]+/);
    if (!match) throw new Error('Expected session cookie');
    return match[0];
  }

  it('serves /blog, /blog/tag/systems, and /blog/2025/11/09/apple-reminders', async () => {
    const indexRes = await worker.fetch(new Request('http://localhost:8787/blog'), env, mockCtx);
    expect(indexRes.status).toBe(200);
    const indexHtml = await indexRes.text();
    expect(indexHtml).toContain('Apple Reminders');
    expect(indexHtml).toContain('The Lost Art of Boredom');

    const tagRes = await worker.fetch(
      new Request('http://localhost:8787/blog/tag/systems'),
      env,
      mockCtx
    );
    expect(tagRes.status).toBe(200);
    const tagHtml = await tagRes.text();
    expect(tagHtml).toContain('Apple Reminders');
    expect(tagHtml).not.toContain('The Lost Art of Boredom');

    const postRes = await worker.fetch(
      new Request('http://localhost:8787/blog/2025/11/09/apple-reminders'),
      env,
      mockCtx
    );
    expect(postRes.status).toBe(200);
    const postHtml = await postRes.text();
    expect(postHtml).toContain('Apple Reminders');
    expect(postHtml).toContain('Tasks belong where you actually look at them.');
  });

  it('records 301 redirect in post_redirects when a published post slug changes', async () => {
    const cookie = await loginCookie();

    const updateRes = await worker.fetch(
      new Request('http://localhost:8787/api/admin/posts/post-apple-reminders', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
        },
        body: JSON.stringify({ slug: 'apple-reminders-v2' }),
      }),
      env,
      mockCtx
    );
    expect(updateRes.status).toBe(200);

    const oldRes = await worker.fetch(
      new Request('http://localhost:8787/blog/2025/11/09/apple-reminders'),
      env,
      mockCtx
    );
    expect(oldRes.status).toBe(301);
    expect(oldRes.headers.get('location')).toBe('/blog/2025/11/09/apple-reminders-v2');

    const newRes = await worker.fetch(
      new Request('http://localhost:8787/blog/2025/11/09/apple-reminders-v2'),
      env,
      mockCtx
    );
    expect(newRes.status).toBe(200);
  });

  it('enforces 1-tag-per-post on DELETE /api/admin/tags/:slug and supports ?reassignTo', async () => {
    const cookie = await loginCookie();

    // Deleting a tag with posts without reassignTo fails 400
    const failRes = await worker.fetch(
      new Request('http://localhost:8787/api/admin/tags/systems', {
        method: 'DELETE',
        headers: { Cookie: cookie },
      }),
      env,
      mockCtx
    );
    expect(failRes.status).toBe(400);

    // Deleting with ?reassignTo=writing succeeds and updates the post
    const okRes = await worker.fetch(
      new Request('http://localhost:8787/api/admin/tags/systems?reassignTo=writing', {
        method: 'DELETE',
        headers: { Cookie: cookie },
      }),
      env,
      mockCtx
    );
    expect(okRes.status).toBe(200);

    const row = rawDb
      .prepare('SELECT tag_slug FROM posts WHERE id = ?')
      .get('post-apple-reminders') as { tag_slug: string };
    expect(row.tag_slug).toBe('writing');
  });

  it('returns RSS 2.0 XML at /blog/rss.xml', async () => {
    const res = await worker.fetch(
      new Request('http://localhost:8787/blog/rss.xml'),
      env,
      mockCtx
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/rss+xml');
    const xml = await res.text();
    expect(xml).toContain('<rss version="2.0"');
    expect(xml).toContain('<item>');
    expect(xml).toContain('http://localhost:8787/blog/2025/11/09/apple-reminders');
  });

  it('handles newsletter honeypot, double opt-in confirm, and unsubscribe', async () => {
    // 1. Honeypot drop
    const botRes = await worker.fetch(
      new Request('http://localhost:8787/api/newsletter/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'bot@spam.example', website: 'http://spam.example' }),
      }),
      env,
      mockCtx
    );
    expect(botRes.status).toBe(200);
    const botCount = rawDb.prepare('SELECT COUNT(*) AS cnt FROM subscribers').get() as {
      cnt: number;
    };
    expect(botCount.cnt).toBe(0);

    // 2. Real subscribe creates pending subscriber with tokens
    const subRes = await worker.fetch(
      new Request('http://localhost:8787/api/newsletter/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'Reader@Example.com' }),
      }),
      env,
      mockCtx
    );
    expect(subRes.status).toBe(200);

    const sub = rawDb
      .prepare('SELECT email, status, confirm_token, unsubscribe_token FROM subscribers WHERE email = ?')
      .get('reader@example.com') as {
      email: string;
      status: string;
      confirm_token: string;
      unsubscribe_token: string;
    };
    expect(sub.status).toBe('pending');
    expect(sub.confirm_token.length).toBeGreaterThan(10);
    expect(sub.unsubscribe_token.length).toBeGreaterThan(10);

    // 3. Confirm
    const confirmRes = await worker.fetch(
      new Request(
        `http://localhost:8787/blog/newsletter/confirm?token=${encodeURIComponent(sub.confirm_token)}`
      ),
      env,
      mockCtx
    );
    expect(confirmRes.status).toBe(200);
    const afterConfirm = rawDb
      .prepare('SELECT status FROM subscribers WHERE email = ?')
      .get('reader@example.com') as { status: string };
    expect(afterConfirm.status).toBe('confirmed');

    // 4. Unsubscribe
    const unsubRes = await worker.fetch(
      new Request(
        `http://localhost:8787/blog/newsletter/unsubscribe?token=${encodeURIComponent(sub.unsubscribe_token)}`
      ),
      env,
      mockCtx
    );
    expect(unsubRes.status).toBe(200);
    const afterUnsub = rawDb
      .prepare('SELECT status FROM subscribers WHERE email = ?')
      .get('reader@example.com') as { status: string };
    expect(afterUnsub.status).toBe('unsubscribed');
  });

  it('sets no-store cache headers on /blog, /api/posts/recent, and /blog/rss.xml while keeping /media/* immutable', async () => {
    const blogRes = await worker.fetch(new Request('http://localhost:8787/blog'), env, mockCtx);
    expect(blogRes.headers.get('cache-control')).toBe('no-cache, no-store, must-revalidate');
    expect(blogRes.headers.get('pragma')).toBe('no-cache');
    expect(blogRes.headers.get('cdn-cache-control')).toBe('no-store');

    const apiRes = await worker.fetch(
      new Request('http://localhost:8787/api/posts/recent?limit=3'),
      env,
      mockCtx
    );
    expect(apiRes.headers.get('cache-control')).toBe('no-cache, no-store, must-revalidate');
    expect(apiRes.headers.get('pragma')).toBe('no-cache');
    expect(apiRes.headers.get('cdn-cache-control')).toBe('no-store');

    const rssRes = await worker.fetch(
      new Request('http://localhost:8787/blog/rss.xml'),
      env,
      mockCtx
    );
    expect(rssRes.headers.get('cache-control')).toBe('no-cache, no-store, must-revalidate');
    expect(rssRes.headers.get('pragma')).toBe('no-cache');
    expect(rssRes.headers.get('cdn-cache-control')).toBe('no-store');

    await env.MEDIA.put('substack/test-cache.png', new Uint8Array([1, 2, 3, 4]));
    const mediaRes = await worker.fetch(
      new Request('http://localhost:8787/media/substack/test-cache.png'),
      env,
      mockCtx
    );
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  });

  it('redirects www.njorda.net to apex https://njorda.net with 301 preserving path and query', async () => {
    const res = await worker.fetch(
      new Request('https://www.njorda.net/blog?tag=systems'),
      env,
      mockCtx
    );
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('https://njorda.net/blog?tag=systems');
  });
});
