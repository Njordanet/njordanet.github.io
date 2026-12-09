-- Migration 0001: Initial schema for Njorda's Notebook

CREATE TABLE IF NOT EXISTS tags (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  excerpt TEXT NOT NULL DEFAULT '',
  markdown TEXT NOT NULL,
  cover_image_url TEXT NOT NULL DEFAULT '',
  cover_image_alt TEXT NOT NULL DEFAULT '',
  tag_slug TEXT NOT NULL REFERENCES tags(slug),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at TEXT,
  pub_year TEXT NOT NULL DEFAULT '',
  pub_month TEXT NOT NULL DEFAULT '',
  pub_day TEXT NOT NULL DEFAULT '',
  word_count INTEGER NOT NULL DEFAULT 0,
  reading_time_min INTEGER NOT NULL DEFAULT 1,
  newsletter_sent_at TEXT,
  bluesky_uri TEXT,
  bluesky_url TEXT,
  threads_id TEXT,
  threads_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(pub_year, pub_month, pub_day, slug)
);

CREATE TABLE IF NOT EXISTS post_redirects (
  old_path TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscribers (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'unsubscribed')),
  confirm_token TEXT NOT NULL,
  unsubscribe_token TEXT NOT NULL,
  resend_contact_id TEXT,
  created_at TEXT NOT NULL,
  confirmed_at TEXT,
  unsubscribed_at TEXT
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  r2_key TEXT NOT NULL UNIQUE,
  url TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  alt_text TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_posts_status_pub ON posts(status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_posts_tag_status_pub ON posts(tag_slug, status, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscribers_status ON subscribers(status);
CREATE INDEX IF NOT EXISTS idx_subscribers_confirm ON subscribers(confirm_token);
CREATE INDEX IF NOT EXISTS idx_subscribers_unsub ON subscribers(unsubscribe_token);

INSERT OR IGNORE INTO tags (slug, name, description, created_at) VALUES
  ('writing', 'Writing', 'Essays, reflections, and long-form prose.', '2026-12-09T00:00:00Z'),
  ('hobbies', 'Hobbies', 'Photography, coffee, craft, and weekend projects.', '2026-12-09T00:00:00Z'),
  ('running', 'Running', 'Training logs, races, and miles on the road.', '2026-12-09T00:00:00Z'),
  ('lumendelve', 'Lumendelve', 'Devlogs, mechanics, and art direction for Lumendelve.', '2026-12-09T00:00:00Z'),
  ('zuscast', 'Zuscast', 'Building Züs weather forecasts and storm models.', '2026-12-09T00:00:00Z'),
  ('ai', 'AI', 'Agents, tooling, and applied machine learning notes.', '2026-12-09T00:00:00Z'),
  ('development', 'Development', 'Software engineering, web architecture, and shipping.', '2026-12-09T00:00:00Z'),
  ('systems', 'Systems', 'Homelab, Linux, networking, and infrastructure.', '2026-12-09T00:00:00Z');

INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES
  ('notebook_title', 'Njorda''s Notebook', '2026-12-09T00:00:00Z'),
  ('notebook_tagline', 'notebook.open // essays, field notes & builds', '2026-12-09T00:00:00Z'),
  ('reply_email', 'nick@njorda.net', '2026-12-09T00:00:00Z'),
  ('giscus_repo', 'Njordanet/njordanet.github.io', '2026-12-09T00:00:00Z'),
  ('giscus_repo_id', 'R_kgDOQTBY7Q', '2026-12-09T00:00:00Z'),
  ('giscus_category', 'General', '2026-12-09T00:00:00Z'),
  ('giscus_category_id', 'DIC_kwDOQTBY7c4DNDxy', '2026-12-09T00:00:00Z');
