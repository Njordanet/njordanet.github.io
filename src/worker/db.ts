import type {
  NotebookSettings,
  PostRecord,
  SubscriberRecord,
  TagRecord,
} from '../shared/types';

const DEFAULT_SETTINGS: NotebookSettings = {
  notebook_title: "Njorda's Notebook",
  notebook_tagline: 'notebook.open // essays, field notes & builds',
  reply_email: 'nick@njorda.net',
  giscus_repo: 'Njordanet/njordanet.github.io',
  giscus_repo_id: 'R_kgDOQTBY7Q',
  giscus_category: 'General',
  giscus_category_id: 'DIC_kwDOQTBY7c4DNDxy',
};

export async function getSettingValue(db: D1Database, key: string): Promise<string | null> {
  const row = await db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .bind(key)
    .first<{ value: string }>();
  return row ? row.value : null;
}

export async function getSettings(db: D1Database): Promise<NotebookSettings> {
  const { results } = await db
    .prepare('SELECT key, value FROM settings')
    .all<{ key: string; value: string }>();

  const map = new Map<string, string>();
  for (const row of results) {
    map.set(row.key, row.value);
  }

  return {
    notebook_title: map.get('notebook_title') ?? DEFAULT_SETTINGS.notebook_title,
    notebook_tagline: map.get('notebook_tagline') ?? DEFAULT_SETTINGS.notebook_tagline,
    reply_email: map.get('reply_email') ?? DEFAULT_SETTINGS.reply_email,
    giscus_repo: map.get('giscus_repo') ?? DEFAULT_SETTINGS.giscus_repo,
    giscus_repo_id: map.get('giscus_repo_id') ?? DEFAULT_SETTINGS.giscus_repo_id,
    giscus_category: map.get('giscus_category') ?? DEFAULT_SETTINGS.giscus_category,
    giscus_category_id: map.get('giscus_category_id') ?? DEFAULT_SETTINGS.giscus_category_id,
    threads_user_id: map.get('threads_user_id'),
    threads_username: map.get('threads_username'),
    threads_token_expires_at: map.get('threads_token_expires_at'),
  };
}

export async function upsertSettings(
  db: D1Database,
  updates: Record<string, string>
): Promise<void> {
  const now = new Date().toISOString();
  const stmts = Object.entries(updates).map(([key, value]) =>
    db
      .prepare(
        `INSERT INTO settings (key, value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .bind(key, value, now)
  );
  if (stmts.length > 0) {
    await db.batch(stmts);
  }
}

export async function listTags(db: D1Database, publishedOnly = false): Promise<TagRecord[]> {
  const joinFilter = publishedOnly ? "AND p.status = 'published'" : '';
  const { results } = await db
    .prepare(
      `SELECT t.slug, t.name, t.description, t.created_at, COUNT(p.id) AS post_count
       FROM tags t
       LEFT JOIN posts p ON p.tag_slug = t.slug ${joinFilter}
       GROUP BY t.slug
       ORDER BY t.name ASC`
    )
    .all<TagRecord>();
  return results;
}

export async function getTagBySlug(db: D1Database, slug: string): Promise<TagRecord | null> {
  const row = await db
    .prepare('SELECT slug, name, description, created_at FROM tags WHERE slug = ?')
    .bind(slug)
    .first<TagRecord>();
  return row ?? null;
}

export async function createTag(
  db: D1Database,
  input: { slug: string; name: string; description: string }
): Promise<TagRecord> {
  const now = new Date().toISOString();
  await db
    .prepare('INSERT INTO tags (slug, name, description, created_at) VALUES (?, ?, ?, ?)')
    .bind(input.slug, input.name, input.description, now)
    .run();
  return {
    slug: input.slug,
    name: input.name,
    description: input.description,
    created_at: now,
    post_count: 0,
  };
}

export async function updateTag(
  db: D1Database,
  slug: string,
  input: { name?: string; description?: string }
): Promise<TagRecord | null> {
  const existing = await getTagBySlug(db, slug);
  if (!existing) return null;
  const name = input.name ?? existing.name;
  const description = input.description ?? existing.description;
  await db
    .prepare('UPDATE tags SET name = ?, description = ? WHERE slug = ?')
    .bind(name, description, slug)
    .run();
  return { ...existing, name, description };
}

export async function deleteTag(
  db: D1Database,
  slug: string,
  reassignTo?: string
): Promise<{ deleted: boolean; status: number; error?: string }> {
  const existing = await getTagBySlug(db, slug);
  if (!existing) {
    return { deleted: false, status: 404, error: 'Tag not found' };
  }

  const countRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM posts WHERE tag_slug = ?')
    .bind(slug)
    .first<{ cnt: number }>();
  const postCount = countRow?.cnt ?? 0;

  if (postCount > 0) {
    if (!reassignTo || reassignTo === slug) {
      return {
        deleted: false,
        status: 400,
        error: `Tag is used by ${postCount} post(s). Provide ?reassignTo=<other_tag_slug>.`,
      };
    }
    const target = await getTagBySlug(db, reassignTo);
    if (!target) {
      return {
        deleted: false,
        status: 400,
        error: `Target tag '${reassignTo}' does not exist.`,
      };
    }
    await db
      .prepare('UPDATE posts SET tag_slug = ? WHERE tag_slug = ?')
      .bind(reassignTo, slug)
      .run();
  }

  await db.prepare('DELETE FROM tags WHERE slug = ?').bind(slug).run();
  return { deleted: true, status: 200 };
}

export async function listPublishedPosts(
  db: D1Database,
  filters: { tag?: string; q?: string; year?: string; month?: string; limit?: number } = {}
): Promise<PostRecord[]> {
  const clauses: string[] = ["p.status = 'published'"];
  const binds: unknown[] = [];

  if (filters.tag) {
    clauses.push('p.tag_slug = ?');
    binds.push(filters.tag);
  }
  if (filters.year) {
    clauses.push('p.pub_year = ?');
    binds.push(filters.year);
  }
  if (filters.month) {
    clauses.push('p.pub_month = ?');
    binds.push(filters.month);
  }
  if (filters.q) {
    const like = `%${filters.q.trim()}%`;
    clauses.push('(p.title LIKE ? OR p.subtitle LIKE ? OR p.excerpt LIKE ? OR p.markdown LIKE ?)');
    binds.push(like, like, like, like);
  }

  const limitClause = filters.limit && filters.limit > 0 ? `LIMIT ${Math.min(100, filters.limit)}` : '';
  const sql = `SELECT p.*, t.name AS tag_name
               FROM posts p
               LEFT JOIN tags t ON t.slug = p.tag_slug
               WHERE ${clauses.join(' AND ')}
               ORDER BY p.published_at DESC, p.created_at DESC
               ${limitClause}`;

  const { results } = await db.prepare(sql).bind(...binds).all<PostRecord>();
  return results;
}

export async function listAllPosts(
  db: D1Database,
  filters: { status?: string; tag?: string; q?: string } = {}
): Promise<PostRecord[]> {
  const clauses: string[] = ['1=1'];
  const binds: unknown[] = [];

  if (filters.status && (filters.status === 'draft' || filters.status === 'published')) {
    clauses.push('p.status = ?');
    binds.push(filters.status);
  }
  if (filters.tag) {
    clauses.push('p.tag_slug = ?');
    binds.push(filters.tag);
  }
  if (filters.q) {
    const like = `%${filters.q.trim()}%`;
    clauses.push('(p.title LIKE ? OR p.subtitle LIKE ? OR p.slug LIKE ?)');
    binds.push(like, like, like);
  }

  const sql = `SELECT p.*, t.name AS tag_name
               FROM posts p
               LEFT JOIN tags t ON t.slug = p.tag_slug
               WHERE ${clauses.join(' AND ')}
               ORDER BY CASE WHEN p.status = 'draft' THEN 0 ELSE 1 END,
                        COALESCE(p.published_at, p.updated_at) DESC`;

  const { results } = await db.prepare(sql).bind(...binds).all<PostRecord>();
  return results;
}

export async function getPostById(db: D1Database, id: string): Promise<PostRecord | null> {
  const row = await db
    .prepare(
      `SELECT p.*, t.name AS tag_name
       FROM posts p
       LEFT JOIN tags t ON t.slug = p.tag_slug
       WHERE p.id = ?`
    )
    .bind(id)
    .first<PostRecord>();
  return row ?? null;
}

export async function getPublishedPostByPath(
  db: D1Database,
  year: string,
  month: string,
  day: string,
  slug: string
): Promise<PostRecord | null> {
  const row = await db
    .prepare(
      `SELECT p.*, t.name AS tag_name
       FROM posts p
       LEFT JOIN tags t ON t.slug = p.tag_slug
       WHERE p.status = 'published'
         AND p.pub_year = ?
         AND p.pub_month = ?
         AND p.pub_day = ?
         AND p.slug = ?`
    )
    .bind(year, month, day, slug)
    .first<PostRecord>();
  return row ?? null;
}

export async function getRedirectTargetByPath(
  db: D1Database,
  oldPath: string
): Promise<PostRecord | null> {
  const row = await db
    .prepare(
      `SELECT p.*, t.name AS tag_name
       FROM post_redirects r
       JOIN posts p ON p.id = r.post_id
       LEFT JOIN tags t ON t.slug = p.tag_slug
       WHERE r.old_path = ? AND p.status = 'published'`
    )
    .bind(oldPath)
    .first<PostRecord>();
  return row ?? null;
}

export async function getRelatedPublishedPosts(
  db: D1Database,
  postId: string,
  tagSlug: string,
  limit = 3
): Promise<PostRecord[]> {
  const { results } = await db
    .prepare(
      `SELECT p.*, t.name AS tag_name
       FROM posts p
       LEFT JOIN tags t ON t.slug = p.tag_slug
       WHERE p.status = 'published' AND p.id != ?
       ORDER BY CASE WHEN p.tag_slug = ? THEN 0 ELSE 1 END, p.published_at DESC
       LIMIT ?`
    )
    .bind(postId, tagSlug, limit)
    .all<PostRecord>();
  return results;
}

export async function createPost(db: D1Database, post: PostRecord): Promise<PostRecord> {
  await db
    .prepare(
      `INSERT INTO posts (
         id, slug, title, subtitle, excerpt, markdown,
         cover_image_url, cover_image_alt, tag_slug, status,
         published_at, pub_year, pub_month, pub_day,
         word_count, reading_time_min,
         newsletter_sent_at, bluesky_uri, bluesky_url, threads_id, threads_url,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      post.id,
      post.slug,
      post.title,
      post.subtitle,
      post.excerpt,
      post.markdown,
      post.cover_image_url,
      post.cover_image_alt,
      post.tag_slug,
      post.status,
      post.published_at,
      post.pub_year,
      post.pub_month,
      post.pub_day,
      post.word_count,
      post.reading_time_min,
      post.newsletter_sent_at,
      post.bluesky_uri,
      post.bluesky_url,
      post.threads_id,
      post.threads_url,
      post.created_at,
      post.updated_at
    )
    .run();
  return (await getPostById(db, post.id)) ?? post;
}

export async function updatePost(
  db: D1Database,
  id: string,
  updates: Partial<PostRecord>,
  recordRedirectOldPath?: string
): Promise<PostRecord | null> {
  const existing = await getPostById(db, id);
  if (!existing) return null;

  const merged: PostRecord = {
    ...existing,
    ...updates,
    updated_at: updates.updated_at ?? new Date().toISOString(),
  };

  await db
    .prepare(
      `UPDATE posts SET
         slug = ?, title = ?, subtitle = ?, excerpt = ?, markdown = ?,
         cover_image_url = ?, cover_image_alt = ?, tag_slug = ?, status = ?,
         published_at = ?, pub_year = ?, pub_month = ?, pub_day = ?,
         word_count = ?, reading_time_min = ?,
         newsletter_sent_at = ?, bluesky_uri = ?, bluesky_url = ?,
         threads_id = ?, threads_url = ?, updated_at = ?
       WHERE id = ?`
    )
    .bind(
      merged.slug,
      merged.title,
      merged.subtitle,
      merged.excerpt,
      merged.markdown,
      merged.cover_image_url,
      merged.cover_image_alt,
      merged.tag_slug,
      merged.status,
      merged.published_at,
      merged.pub_year,
      merged.pub_month,
      merged.pub_day,
      merged.word_count,
      merged.reading_time_min,
      merged.newsletter_sent_at,
      merged.bluesky_uri,
      merged.bluesky_url,
      merged.threads_id,
      merged.threads_url,
      merged.updated_at,
      id
    )
    .run();

  if (recordRedirectOldPath) {
    const newPath = `/blog/${merged.pub_year}/${merged.pub_month}/${merged.pub_day}/${merged.slug}`;
    if (recordRedirectOldPath !== newPath) {
      await db
        .prepare(
          `INSERT OR REPLACE INTO post_redirects (old_path, post_id, created_at)
           VALUES (?, ?, ?)`
        )
        .bind(recordRedirectOldPath, id, new Date().toISOString())
        .run();
    }
  }

  return getPostById(db, id);
}

export async function deletePost(db: D1Database, id: string): Promise<boolean> {
  const res = await db.prepare('DELETE FROM posts WHERE id = ?').bind(id).run();
  return (res.meta?.changes ?? 0) > 0;
}

export async function listSubscribers(db: D1Database): Promise<SubscriberRecord[]> {
  const { results } = await db
    .prepare('SELECT * FROM subscribers ORDER BY created_at DESC')
    .all<SubscriberRecord>();
  return results;
}

export async function deleteSubscriber(db: D1Database, id: string): Promise<boolean> {
  const res = await db.prepare('DELETE FROM subscribers WHERE id = ?').bind(id).run();
  return (res.meta?.changes ?? 0) > 0;
}
