# Changelog

## v2.1.0 — 2026-12-09

### Highlights
- **Google Analytics 4 via First-Party Cloudflare Gateway**: Added GA4 (`G-LTY5BEN81W`) served through Cloudflare Google Tag Gateway (`/metrics`) for resilient, first-party measurement without third-party script requests.
- **Full Blog Engagement Tracking**: Added post-level tracking (`blog_post_view`, article-scoped `blog_read_progress` at 25/50/75/100%, engaged `blog_read_complete`, `share` for Bluesky/Threads/email/copy link, `code_copy`, `blog_image_open`, `blog_footnote_click`, `blog_related_click`, and Giscus comments visibility/interaction).
- **Discovery, Newsletter & Site-Wide Actions**: Added debounced blog `search`, `blog_tag_filter`, `blog_post_click` (index & homepage recent posts), `sign_up` / `newsletter_confirm` / `newsletter_unsubscribe`, `rss_click`, `gallery_photo_view`, `theme_toggle`, `nav_click`, and `outbound_click`.
- **Privacy Exclusions & Owner Traffic Filtering**: Strictly excluded `/blog/admin`, post previews, and `/plex.html` from analytics, stripped emails/PII from event parameters, and added automatic owner internal-traffic tagging (`traffic_type: "internal"`) with a browser toggle in `/blog/admin` Settings.

## v2.0.0 — 2026-12-09

### Highlights
- **Njorda's Notebook (`/blog`)**: Launched a native Field Notebook Editorial blog integrated directly into `njorda.net`, preserving the site's warm linen/olive light and dark themes, paper grain, and typography while adding optical serif prose for long-form essays.
- **WordPress-Style Permalinks & Archives**: Added `/blog/YYYY/MM/DD/post-slug` URLs, `/blog/YYYY/` and `/blog/YYYY/MM/` date archives, automatic `301` redirects when a published post's slug or date changes, and `/blog/rss.xml`.
- **Single-Tag Category Filtering & Search**: Added top-of-page category filter tabs (`Writing`, `Hobbies`, `Running`, `Lumendelve`, `Zuscast`, `AI`, `Development`, `Systems`, plus custom categories) and instant search (`/` shortcut).
- **Rich Markdown CMS (`/blog/admin`)**: Added a three-mode (`Write`, `Markdown`, `Preview`) rich block editor with `/` slash commands, floating formatting toolbar, drag-and-drop image uploads, pull quotes, callouts, syntax-highlighted code blocks, footnotes, photo galleries, embeds, and `.md` frontmatter import/export.
- **Newsletter & Social Syndication**: Added double opt-in email subscriptions, test emails, one-click newsletter broadcasts, and optional Bluesky and Threads cross-posting on publish, plus Giscus comments synced to the site theme.
- **Owner-Only Sign in with Apple**: Protected `/blog/admin` with Sign in with Apple restricted strictly to the site owner's verified account.
- **Fresh Content Delivery**: Added `no-cache` / `no-store` edge and browser headers across pages, API responses, and feeds so updates appear immediately without manual refreshes.
