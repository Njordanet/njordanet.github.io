# Changelog

## v2.0.0 — 2026-12-09

### Highlights
- **Njorda's Notebook (`/blog`)**: Launched a native Field Notebook Editorial blog integrated directly into `njorda.net`, preserving the site's warm linen/olive light and dark themes, paper grain, and typography while adding optical serif prose for long-form essays.
- **WordPress-Style Permalinks & Archives**: Added `/blog/YYYY/MM/DD/post-slug` URLs, `/blog/YYYY/` and `/blog/YYYY/MM/` date archives, automatic `301` redirects when a published post's slug or date changes, and `/blog/rss.xml`.
- **Single-Tag Category Filtering & Search**: Added top-of-page category filter tabs (`Writing`, `Hobbies`, `Running`, `Lumendelve`, `Zuscast`, `AI`, `Development`, `Systems`, plus custom categories) and instant search (`/` shortcut).
- **Rich Markdown CMS (`/blog/admin`)**: Added a three-mode (`Write`, `Markdown`, `Preview`) rich block editor with `/` slash commands, floating formatting toolbar, drag-and-drop image uploads, pull quotes, callouts, syntax-highlighted code blocks, footnotes, photo galleries, embeds, and `.md` frontmatter import/export.
- **Newsletter & Social Syndication**: Added double opt-in email subscriptions, test emails, one-click newsletter broadcasts, and optional Bluesky and Threads cross-posting on publish, plus Giscus comments synced to the site theme.
- **Owner-Only Sign in with Apple**: Protected `/blog/admin` with Sign in with Apple restricted strictly to the site owner's verified account.
- **Fresh Content Delivery**: Added `no-cache` / `no-store` edge and browser headers across pages, API responses, and feeds so updates appear immediately without manual refreshes.
