import type { AdminSession, NotebookSettings, PostRecord, TagRecord } from '../../shared/types';
import { escapeHtml, renderMarkdownToHtml, sanitizeUrl } from '../../shared/markdown';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const DEFAULT_NOTEBOOK_SETTINGS: NotebookSettings = {
  notebook_title: "Njorda's Notebook",
  notebook_tagline: 'notebook.open // essays, field notes & builds',
  reply_email: 'nick@njorda.net',
  giscus_repo: '',
  giscus_repo_id: '',
  giscus_category: 'General',
  giscus_category_id: '',
};

const THEME_INIT_SCRIPT =
  `<script>(function(){try{var t=localStorage.getItem('njorda_theme');if(t)document.documentElement.setAttribute('data-theme',t);}catch(e){}})();</script>`;

export interface PageAnalyticsConfig {
  measurementId: string;
  gatewayPath: string;
  internalTraffic?: boolean;
}

function safeJsonForScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

function normalizeOrigin(siteOrigin: string): string {
  return (siteOrigin || 'https://njorda.net').replace(/\/+$/, '');
}

function getPostPath(post: PostRecord): string {
  if (post.pub_year && post.pub_month && post.pub_day) {
    return `/blog/${encodeURIComponent(post.pub_year)}/${encodeURIComponent(post.pub_month)}/${encodeURIComponent(post.pub_day)}/${encodeURIComponent(post.slug)}`;
  }
  return `/blog/preview/${encodeURIComponent(post.id)}`;
}

function resolveAbsoluteUrl(pathOrUrl: string, siteOrigin: string): string {
  const safe = sanitizeUrl(pathOrUrl, true);
  if (!safe) return '';
  if (/^https?:\/\//i.test(safe)) return safe;
  const origin = normalizeOrigin(siteOrigin);
  return safe.startsWith('/') ? `${origin}${safe}` : `${origin}/${safe}`;
}

function formatPostDate(post: PostRecord): string {
  if (post.pub_year && post.pub_month && post.pub_day) {
    const monthIdx = Number.parseInt(post.pub_month, 10) - 1;
    const dayNum = Number.parseInt(post.pub_day, 10);
    if (monthIdx >= 0 && monthIdx < 12 && !Number.isNaN(dayNum)) {
      return `${MONTHS_SHORT[monthIdx]} ${dayNum}, ${post.pub_year}`;
    }
  }
  const iso = post.published_at || post.created_at;
  const dt = new Date(iso);
  if (!Number.isNaN(dt.getTime())) {
    return `${MONTHS_SHORT[dt.getUTCMonth()]} ${dt.getUTCDate()}, ${dt.getUTCFullYear()}`;
  }
  return '';
}

function formatArchiveFilter(filter?: { year: string; month?: string } | null): string {
  if (!filter || !filter.year) return '';
  if (filter.month) {
    const monthIdx = Number.parseInt(filter.month, 10) - 1;
    if (monthIdx >= 0 && monthIdx < 12) {
      return `${MONTHS_LONG[monthIdx]} ${filter.year}`;
    }
    return `${filter.year}-${filter.month}`;
  }
  return filter.year;
}

function toRfc822(isoDate: string | null | undefined): string {
  const dt = isoDate ? new Date(isoDate) : new Date();
  return Number.isNaN(dt.getTime()) ? new Date().toUTCString() : dt.toUTCString();
}

function escapeXml(input: string): string {
  return (input || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapCdata(content: string): string {
  return `<![CDATA[${(content || '').replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
}

function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function resolveTagName(post: PostRecord, tags: TagRecord[] = []): string {
  if (post.tag_name && post.tag_name.trim()) return post.tag_name.trim();
  const found = tags.find((t) => t.slug === post.tag_slug);
  return found ? found.name : post.tag_slug;
}

function renderSiteNav(): string {
  return `    <!-- Navigation -->
    <nav>
      <a href="/index.html">home</a>
      <a href="/about.html">about</a>
      <a href="/tech.html">tech</a>
      <a href="/gallery.html">gallery</a>
      <a href="/plex.html">plex</a>
      <a href="/blog" class="active">blog</a>
      <a href="https://bsky.app/profile/njorda.net" target="_blank" rel="noopener noreferrer">bluesky ↗</a>
      <a href="https://www.linkedin.com/in/jordannicholas" target="_blank" rel="noopener noreferrer">linkedin ↗</a>
    </nav>`;
}

function renderMasthead(settings: NotebookSettings): string {
  const title = settings.notebook_title || "Njorda's Notebook";
  const tagline = settings.notebook_tagline || 'notebook.open // essays, field notes & builds';
  return `    <!-- Header -->
    <div class="box">
      <div class="box-header box-header--dotgrid">
        <button id="themeToggle" class="theme-toggle-btn" aria-label="Toggle theme" title="Toggle theme">🌙</button>
        <div class="header-title flicker"><a href="/blog" class="nb-masthead-link">${escapeHtml(title)}</a></div>
        <div class="tagline">
          <i>${escapeHtml(tagline)}</i>
        </div>
      </div>
    </div>`;
}

function renderSiteFooter(settings: NotebookSettings): string {
  const title = (settings.notebook_title || "Njorda's Notebook").toLowerCase();
  const year = new Date().getUTCFullYear();
  return `    <!-- Footer -->
    <div class="footer">
      &copy; ${year} njorda.net &bull; ${escapeHtml(title)} &bull; <a href="/blog/rss.xml">rss</a>
      <a href="/blog/admin" class="footer-admin-link" title="Author sign in" aria-label="Author sign in">✎</a>
    </div>`;
}

function renderAdminBar(editPostId?: string, postStatus?: string): string {
  const editLink = editPostId
    ? `<a href="/blog/admin#/edit/${encodeURIComponent(editPostId)}" class="nb-admin-link">Edit Entry</a>`
    : '';
  const statusChip = postStatus ? `<span>Status: <strong>${escapeHtml(postStatus)}</strong></span>` : '';
  return `    <div class="nb-admin-bar" role="region" aria-label="Author controls">
      <div class="nb-admin-bar-status">
        <span class="nb-admin-badge">Author</span>
        ${statusChip || '<span>Signed in to Njorda&rsquo;s Notebook</span>'}
      </div>
      <div class="nb-admin-actions">
        ${editLink}
        <a href="/blog/admin#/new" class="nb-admin-link">+ New Entry</a>
        <a href="/blog/admin" class="nb-admin-link">Dashboard</a>
      </div>
    </div>`;
}

function renderSubscribeCard(): string {
  return `    <section class="box nb-subscribe-card" aria-labelledby="subscribeHeading">
      <div class="box-header">
        <h2 id="subscribeHeading">subscribe by email</h2>
      </div>
      <div class="box-body nb-subscribe-copy">
        <p>New essays, field notes, and build logs delivered quietly to your inbox. No noise, no tracking pixels, unsubscribe anytime.</p>
        <form class="nb-subscribe-form" data-subscribe-form>
          <input type="email" name="email" required placeholder="you@example.com" aria-label="Email address" class="nb-subscribe-input">
          <button type="submit" class="nb-subscribe-btn">Subscribe</button>
        </form>
        <div class="nb-subscribe-status" aria-live="polite"></div>
        <p class="nb-subscribe-rss">Prefer a feed reader? <a href="/blog/rss.xml">Subscribe via RSS</a>.</p>
      </div>
    </section>`;
}

function renderPageShell(options: {
  title: string;
  description: string;
  canonicalUrl: string;
  headExtra?: string;
  settings: NotebookSettings;
  bodyHtml: string;
  statusLine?: string;
  includeBlogClient?: boolean;
  analytics?: {
    measurementId: string;
    gatewayPath: string;
    pageContext: Record<string, unknown>;
  } | null;
}): string {
  const notebookTitle = options.settings.notebook_title || "Njorda's Notebook";
  const statusBar = options.statusLine
    ? `    <div class="under-construction">${options.statusLine}</div>\n`
    : '';
  const clientScript = options.includeBlogClient !== false
    ? `  <script src="/blog-client.js?v=2" defer></script>\n`
    : '';
  const analyticsTags = options.analytics && options.analytics.measurementId
    ? `  <meta name="njorda-ga-id" content="${escapeHtml(options.analytics.measurementId)}">\n` +
      `  <meta name="njorda-ga-gateway" content="${escapeHtml(options.analytics.gatewayPath)}">\n` +
      `  <script id="njorda-page-context" type="application/json">${safeJsonForScript(options.analytics.pageContext)}</script>\n` +
      `  <script src="/analytics.js?v=1" defer></script>\n`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(options.title)}</title>
  <meta name="description" content="${escapeHtml(options.description)}">
  <link rel="canonical" href="${escapeHtml(options.canonicalUrl)}">
  <link rel="alternate" type="application/rss+xml" title="${escapeHtml(notebookTitle)} RSS" href="/blog/rss.xml">
  ${THEME_INIT_SCRIPT}
  <link rel="stylesheet" href="/njorda.css?v=8">
  <link rel="stylesheet" href="/blog.css?v=1">
  <script src="/site.js?v=8" defer></script>
${clientScript}${analyticsTags}${options.headExtra || ''}</head>
<body>
  <div class="page">
${renderMasthead(options.settings)}

${renderSiteNav()}

${options.bodyHtml}

${statusBar}${renderSiteFooter(options.settings)}
  </div>
</body>
</html>`;
}

export function renderBlogIndexPage(params: {
  settings: NotebookSettings;
  posts: PostRecord[];
  tags: TagRecord[];
  activeTag?: TagRecord | null;
  archiveLabel?: string;
  archiveFilter?: { year: string; month?: string } | null;
  query?: string;
  searchQuery?: string;
  isAdmin?: boolean;
  siteOrigin: string;
  analyticsConfig?: PageAnalyticsConfig | null;
}): string {
  const {
    settings,
    posts,
    tags,
    activeTag,
    archiveLabel,
    archiveFilter,
    query,
    searchQuery,
    isAdmin = false,
    siteOrigin,
    analyticsConfig = null,
  } = params;
  const origin = normalizeOrigin(siteOrigin);
  const notebookTitle = settings.notebook_title || "Njorda's Notebook";
  const resolvedArchiveLabel = archiveLabel || formatArchiveFilter(archiveFilter);
  const resolvedQuery = query ?? searchQuery;

  const heading = activeTag
    ? activeTag.name
    : resolvedArchiveLabel
      ? resolvedArchiveLabel
      : 'Field Notes & Essays';

  const pageTitle = activeTag
    ? `${activeTag.name} – ${notebookTitle}`
    : resolvedArchiveLabel
      ? `${resolvedArchiveLabel} – ${notebookTitle}`
      : `${notebookTitle} – njorda.net`;

  const description = activeTag?.description || settings.notebook_tagline || 'Essays, field notes, and devlogs by Nick Jordan.';
  const canonicalPath = activeTag
    ? `/blog/tag/${encodeURIComponent(activeTag.slug)}`
    : archiveFilter?.year && archiveFilter?.month
      ? `/blog/${encodeURIComponent(archiveFilter.year)}/${encodeURIComponent(archiveFilter.month)}`
      : archiveFilter?.year
        ? `/blog/${encodeURIComponent(archiveFilter.year)}`
        : '/blog';
  const canonicalUrl = `${origin}${canonicalPath}`;

  const headExtra = `  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${escapeHtml(notebookTitle)}">
  <meta property="og:title" content="${escapeHtml(pageTitle)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${escapeHtml(pageTitle)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">\n`;

  const allTabClass = !activeTag && !resolvedArchiveLabel ? 'nb-tag-tab active' : 'nb-tag-tab';
  const totalPublished = tags.reduce((acc, t) => acc + (typeof t.post_count === 'number' ? t.post_count : 0), 0);
  const allCountBadge = totalPublished > 0 ? `<span class="nb-tag-count">${totalPublished}</span>` : '';

  const tagTabsHtml = [
    `<a href="/blog" class="${allTabClass}">All ${allCountBadge}</a>`,
    ...tags.map((tag) => {
      const isCurrent = activeTag?.slug === tag.slug;
      const countHtml = typeof tag.post_count === 'number'
        ? `<span class="nb-tag-count">${tag.post_count}</span>`
        : '';
      return `<a href="/blog/tag/${encodeURIComponent(tag.slug)}" class="nb-tag-tab${isCurrent ? ' active' : ''}">${escapeHtml(tag.name)} ${countHtml}</a>`;
    }),
  ].join('\n          ');

  const bannerParts: string[] = [];
  if (activeTag) {
    bannerParts.push(
      `<strong>${escapeHtml(activeTag.name)}</strong>${activeTag.description ? ` — ${escapeHtml(activeTag.description)}` : ''}`
    );
  } else if (resolvedArchiveLabel) {
    bannerParts.push(`Archive: <strong>${escapeHtml(resolvedArchiveLabel)}</strong>`);
  }
  if (resolvedQuery && resolvedQuery.trim()) {
    bannerParts.push(`Search: &ldquo;<strong>${escapeHtml(resolvedQuery.trim())}</strong>&rdquo;`);
  }

  const archiveBannerHtml = bannerParts.length > 0
    ? `        <div class="nb-archive-banner">
          <p>${bannerParts.join(' &bull; ')}</p>
          <a href="/blog" class="nb-archive-clear">Clear filter &rarr;</a>
        </div>\n`
    : '';

  const postsHtml = posts.length === 0
    ? `    <div class="nb-empty-state">No entries match this view yet. <a href="/blog">Browse all entries &rarr;</a></div>`
    : posts
        .map((post, idx) => {
          const postUrl = getPostPath(post);
          const dateLabel = formatPostDate(post);
          const tagName = resolveTagName(post, tags);
          const excerpt = post.excerpt || post.subtitle || '';
          const safeCover = sanitizeUrl(post.cover_image_url, true);
          const searchHaystack = `${post.title} ${post.subtitle} ${post.excerpt} ${tagName} ${post.tag_slug}`.toLowerCase();

          const thumbHtml = safeCover
            ? `<a href="${escapeHtml(postUrl)}" class="nb-post-thumb-link" tabindex="-1" aria-hidden="true"><img src="${escapeHtml(safeCover)}" alt="${escapeHtml(post.cover_image_alt || post.title)}" class="nb-post-thumb" loading="lazy"></a>`
            : '';

          const draftBadge = post.status === 'draft'
            ? `<span class="nb-draft-badge">draft</span>`
            : '';

          return `      <article class="nb-post-card" data-post-card data-search="${escapeHtml(searchHaystack)}">
        <div class="nb-post-card-body">
          <div class="nb-post-meta">
            <time datetime="${escapeHtml(post.published_at || post.created_at)}">${escapeHtml(dateLabel)}</time>
            <a href="/blog/tag/${encodeURIComponent(post.tag_slug)}" class="nb-category-pill">${escapeHtml(tagName)}</a>
            <span>${post.reading_time_min || 1} min read</span>
            ${draftBadge}
          </div>
          <h3 class="nb-post-title"><a href="${escapeHtml(postUrl)}" data-post-slug="${escapeHtml(post.slug)}" data-post-tag="${escapeHtml(tagName)}" data-position="${idx + 1}">${escapeHtml(post.title)}</a></h3>
          ${excerpt ? `<p class="nb-post-excerpt">${escapeHtml(excerpt)}</p>` : ''}
        </div>
        ${thumbHtml}
      </article>`;
        })
        .join('\n');

  const bodyHtml = `${isAdmin ? `${renderAdminBar()}\n\n` : ''}    <!-- Notebook Index Controls -->
    <div class="box">
      <div class="box-header nb-index-header">
        <h2>${escapeHtml(heading)}</h2>
        <a href="/blog/rss.xml" class="nb-rss-link" title="RSS Feed">RSS &nearr;</a>
      </div>
      <div class="box-body nb-controls-body">
        <div class="nb-tag-tabs" role="navigation" aria-label="Filter by category">
          ${tagTabsHtml}
        </div>
        <form action="${escapeHtml(canonicalPath)}" method="get" class="nb-search-form" role="search">
          <div class="nb-search-wrap">
            <input id="blogSearchInput" type="search" name="q" value="${escapeHtml(resolvedQuery || '')}" class="nb-search-input" placeholder="Search essays, topics, notes…" aria-label="Search notebook entries">
            <span class="nb-search-kbd" aria-hidden="true">/</span>
          </div>
        </form>
${archiveBannerHtml}      </div>
    </div>

    <!-- Entries Feed -->
    <div id="blogPostList" class="nb-post-list">
${postsHtml}
      <div id="blogEmptyFilter" class="nb-empty-state" hidden>No entries match your search.</div>
    </div>

${renderSubscribeCard()}`;

  const countWord = posts.length === 1 ? 'entry' : 'entries';
  const statusLine = `[ FIELD NOTEBOOK ] <span id="blogVisibleCount">${posts.length}</span> ${countWord} &bull; Ann Arbor, MI &bull; Maintained by Nick`;

  return renderPageShell({
    title: pageTitle,
    description,
    canonicalUrl,
    headExtra,
    settings,
    bodyHtml,
    statusLine,
    includeBlogClient: true,
    analytics: analyticsConfig?.measurementId
      ? {
          measurementId: analyticsConfig.measurementId,
          gatewayPath: analyticsConfig.gatewayPath,
          pageContext: {
            pageType: activeTag ? 'blog_tag' : archiveFilter ? 'blog_archive' : 'blog_index',
            contentGroup: 'Blog Index',
            tagSlug: activeTag?.slug || undefined,
            tagName: activeTag?.name || undefined,
            internalTraffic: Boolean(analyticsConfig.internalTraffic),
          },
        }
      : null,
  });
}

export function renderPostPage(params: {
  settings: NotebookSettings;
  post: PostRecord;
  tag?: TagRecord | null;
  prevPost?: PostRecord | null;
  nextPost?: PostRecord | null;
  relatedPosts: PostRecord[];
  isAdmin?: boolean;
  isPreview?: boolean;
  htmlBody?: string;
  siteOrigin: string;
  analyticsConfig?: PageAnalyticsConfig | null;
}): string {
  const {
    settings,
    post,
    tag,
    prevPost = null,
    nextPost = null,
    relatedPosts,
    isAdmin = false,
    isPreview = false,
    htmlBody,
    siteOrigin,
    analyticsConfig = null,
  } = params;
  const origin = normalizeOrigin(siteOrigin);
  const notebookTitle = settings.notebook_title || "Njorda's Notebook";
  const postPath = getPostPath(post);
  const canonicalUrl = `${origin}${postPath}`;
  const metaDesc = post.subtitle || post.excerpt || settings.notebook_tagline;
  const absCover = post.cover_image_url ? resolveAbsoluteUrl(post.cover_image_url, origin) : '';
  const safeCover = sanitizeUrl(post.cover_image_url, true);
  const dateLabel = formatPostDate(post);
  const tagName = tag?.name || post.tag_name || post.tag_slug;
  const tagSlug = tag?.slug || post.tag_slug;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: metaDesc,
    url: canonicalUrl,
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': canonicalUrl,
    },
    datePublished: post.published_at || post.created_at,
    dateModified: post.updated_at || post.published_at || post.created_at,
    wordCount: post.word_count,
    articleSection: tagName,
    author: {
      '@type': 'Person',
      name: 'Nick Jordan',
      url: origin,
    },
    publisher: {
      '@type': 'Organization',
      name: notebookTitle,
      url: `${origin}/blog`,
    },
    ...(absCover ? { image: [absCover] } : {}),
  };

  const headExtra = `${isPreview ? '  <meta name="robots" content="noindex, nofollow">\n' : ''}  <meta property="og:type" content="article">
  <meta property="og:site_name" content="${escapeHtml(notebookTitle)}">
  <meta property="og:title" content="${escapeHtml(post.title)}">
  <meta property="og:description" content="${escapeHtml(metaDesc)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
${absCover ? `  <meta property="og:image" content="${escapeHtml(absCover)}">\n  <meta property="og:image:alt" content="${escapeHtml(post.cover_image_alt || post.title)}">\n` : ''}${post.published_at ? `  <meta property="article:published_time" content="${escapeHtml(post.published_at)}">\n` : ''}  <meta property="article:modified_time" content="${escapeHtml(post.updated_at || post.created_at)}">
  <meta property="article:section" content="${escapeHtml(tagName)}">
  <meta name="twitter:card" content="${absCover ? 'summary_large_image' : 'summary'}">
  <meta name="twitter:title" content="${escapeHtml(post.title)}">
  <meta name="twitter:description" content="${escapeHtml(metaDesc)}">
${absCover ? `  <meta name="twitter:image" content="${escapeHtml(absCover)}">\n` : ''}  <script type="application/ld+json">${serializeJsonLd(jsonLd)}</script>\n`;

  const coverHtml = safeCover
    ? `        <figure class="nb-article-cover">
          <img src="${escapeHtml(safeCover)}" alt="${escapeHtml(post.cover_image_alt || post.title)}">
          ${post.cover_image_alt ? `<figcaption>${escapeHtml(post.cover_image_alt)}</figcaption>` : ''}
        </figure>\n`
    : '';

  const renderedMarkdown = htmlBody ?? renderMarkdownToHtml(post.markdown);

  const safeBsky = post.bluesky_url ? sanitizeUrl(post.bluesky_url, false) : '';
  const safeThreads = post.threads_url ? sanitizeUrl(post.threads_url, false) : '';
  const replyEmail = (settings.reply_email || '').trim();
  const mailtoSubject = encodeURIComponent(`Re: ${post.title}`);

  const replyButtons: string[] = [];
  if (safeBsky) {
    replyButtons.push(
      `<a href="${escapeHtml(safeBsky)}" target="_blank" rel="noopener noreferrer" class="nb-reply-btn">Discuss on Bluesky &nearr;</a>`
    );
  } else {
    replyButtons.push(
      `<a href="https://bsky.app/profile/njorda.net" target="_blank" rel="noopener noreferrer" class="nb-reply-btn">Bluesky &nearr;</a>`
    );
  }
  if (safeThreads) {
    replyButtons.push(
      `<a href="${escapeHtml(safeThreads)}" target="_blank" rel="noopener noreferrer" class="nb-reply-btn">Threads &nearr;</a>`
    );
  }
  if (replyEmail) {
    replyButtons.push(
      `<a href="mailto:${escapeHtml(replyEmail)}?subject=${mailtoSubject}" class="nb-reply-btn">Reply by Email</a>`
    );
  }
  replyButtons.push(
    `<button type="button" class="nb-reply-btn" data-copy-link="${escapeHtml(canonicalUrl)}">Copy Link</button>`
  );

  const adjacentHtml = prevPost || nextPost
    ? `    <nav class="nb-adjacent-nav" aria-label="Adjacent entries">
      ${prevPost
        ? `<a href="${escapeHtml(getPostPath(prevPost))}" class="nb-adjacent-card nb-adjacent-card--prev">
        <span class="nb-adjacent-label">&larr; Previous Entry</span>
        <span class="nb-adjacent-title">${escapeHtml(prevPost.title)}</span>
        <span class="nb-adjacent-meta">${escapeHtml(formatPostDate(prevPost))}</span>
      </a>`
        : ''}
      ${nextPost
        ? `<a href="${escapeHtml(getPostPath(nextPost))}" class="nb-adjacent-card nb-adjacent-card--next">
        <span class="nb-adjacent-label">Next Entry &rarr;</span>
        <span class="nb-adjacent-title">${escapeHtml(nextPost.title)}</span>
        <span class="nb-adjacent-meta">${escapeHtml(formatPostDate(nextPost))}</span>
      </a>`
        : ''}
    </nav>\n\n`
    : '';

  const relatedHtml = relatedPosts.length > 0
    ? `    <section class="box nb-related-box" aria-labelledby="relatedHeading">
      <div class="box-header">
        <h2 id="relatedHeading">more from the notebook</h2>
      </div>
      <div class="box-body">
        <div class="nb-related-grid">
          ${relatedPosts
            .map((rel) => {
              const relUrl = getPostPath(rel);
              const relTag = rel.tag_name || rel.tag_slug;
              return `<a href="${escapeHtml(relUrl)}" class="nb-related-card">
            <span class="nb-related-meta">${escapeHtml(formatPostDate(rel))} &bull; ${escapeHtml(relTag)}</span>
            <span class="nb-related-title">${escapeHtml(rel.title)}</span>
          </a>`;
            })
            .join('\n          ')}
        </div>
      </div>
    </section>\n\n`
    : '';

  const giscusHtml = !isPreview && settings.giscus_repo && settings.giscus_repo_id && settings.giscus_category_id
    ? `    <section class="box nb-giscus-wrap" id="comments" aria-labelledby="commentsHeading">
      <div class="box-header">
        <h2 id="commentsHeading">marginalia &amp; comments</h2>
      </div>
      <div class="box-body">
        <div class="giscus"></div>
        <script
          src="https://giscus.app/client.js"
          data-repo="${escapeHtml(settings.giscus_repo)}"
          data-repo-id="${escapeHtml(settings.giscus_repo_id)}"
          data-category="${escapeHtml(settings.giscus_category || 'General')}"
          data-category-id="${escapeHtml(settings.giscus_category_id)}"
          data-mapping="pathname"
          data-strict="0"
          data-reactions-enabled="1"
          data-emit-metadata="1"
          data-input-position="top"
          data-theme="light"
          data-lang="en"
          crossorigin="anonymous"
          async>
        </script>
      </div>
    </section>`
    : '';

  const yearBreadcrumb = post.pub_year
    ? ` &middot; <a href="/blog/${encodeURIComponent(post.pub_year)}">${escapeHtml(post.pub_year)}</a>`
    : '';

  const statusBadge = post.status === 'draft' || isPreview
    ? `<span class="nb-draft-badge">${isPreview ? 'preview' : 'draft'}</span>`
    : '';

  const bodyHtml = `${isAdmin ? `${renderAdminBar(post.id, post.status)}\n\n` : ''}    <!-- Essay Article -->
    <article class="box nb-article">
      <header class="box-header nb-article-header">
        <div class="nb-breadcrumb">
          <a href="/blog">&larr; all notes</a> &middot; <a href="/blog/tag/${encodeURIComponent(tagSlug)}">${escapeHtml(tagName)}</a>${yearBreadcrumb}
        </div>
        <div class="nb-article-meta">
          <time datetime="${escapeHtml(post.published_at || post.created_at)}">${escapeHtml(dateLabel)}</time>
          <a href="/blog/tag/${encodeURIComponent(tagSlug)}" class="nb-category-pill">${escapeHtml(tagName)}</a>
          <span>${post.reading_time_min || 1} min read</span>
          <span>&bull; ${post.word_count || 0} words</span>
          ${statusBadge}
        </div>
        <h1 class="nb-article-title">${escapeHtml(post.title)}</h1>
        ${post.subtitle ? `<p class="nb-article-subtitle">${escapeHtml(post.subtitle)}</p>` : ''}
      </header>
      <div class="box-body nb-article-body">
${coverHtml}        <div class="nb-prose">
${renderedMarkdown}
        </div>
      </div>
    </article>

    <!-- Reply & Share -->
    <div class="box nb-reply-card">
      <div class="box-body">
        <div class="nb-reply-bar">
          <span class="nb-reply-label">reply &amp; share:</span>
          ${replyButtons.join('\n          ')}
        </div>
      </div>
    </div>

${renderSubscribeCard()}

${adjacentHtml}${relatedHtml}${giscusHtml}`;

  const publishedDate = post.pub_year && post.pub_month && post.pub_day
    ? `${post.pub_year}-${post.pub_month}-${post.pub_day}`
    : (post.published_at || post.created_at || '').slice(0, 10);

  return renderPageShell({
    title: `${post.title} – ${notebookTitle}`,
    description: metaDesc,
    canonicalUrl,
    headExtra,
    settings,
    bodyHtml,
    includeBlogClient: true,
    analytics: !isPreview && analyticsConfig?.measurementId
      ? {
          measurementId: analyticsConfig.measurementId,
          gatewayPath: analyticsConfig.gatewayPath,
          pageContext: {
            pageType: 'blog_post',
            contentGroup: 'Blog Post',
            post_slug: post.slug,
            post_title: post.title,
            post_tag: tagName,
            post_tag_slug: tagSlug,
            published_date: publishedDate,
            word_count: post.word_count,
            reading_time_min: post.reading_time_min || 1,
            has_cover_image: Boolean(post.cover_image_url),
            internalTraffic: Boolean(analyticsConfig.internalTraffic),
          },
        }
      : null,
  });
}

export function renderRssFeed(params: {
  settings: NotebookSettings;
  posts: PostRecord[];
  siteOrigin: string;
}): string {
  const { settings, posts, siteOrigin } = params;
  const origin = normalizeOrigin(siteOrigin);
  const title = settings.notebook_title || "Njorda's Notebook";
  const description = settings.notebook_tagline || 'Essays, field notes, and builds by Nick Jordan.';
  const blogUrl = `${origin}/blog`;
  const rssUrl = `${origin}/blog/rss.xml`;
  const lastBuildDate = posts.length > 0
    ? toRfc822(posts[0].published_at || posts[0].updated_at || posts[0].created_at)
    : toRfc822(new Date().toISOString());

  const itemsXml = posts
    .map((post) => {
      const postUrl = `${origin}${getPostPath(post)}`;
      const summary = post.subtitle || post.excerpt || '';
      const htmlBody = renderMarkdownToHtml(post.markdown);
      const tagLabel = post.tag_name || post.tag_slug;
      const pubDate = toRfc822(post.published_at || post.created_at);

      return `    <item>
      <title>${escapeXml(post.title)}</title>
      <link>${escapeXml(postUrl)}</link>
      <guid isPermaLink="true">${escapeXml(postUrl)}</guid>
      <pubDate>${escapeXml(pubDate)}</pubDate>
      <category>${escapeXml(tagLabel)}</category>
      <description>${escapeXml(summary)}</description>
      <content:encoded>${wrapCdata(htmlBody)}</content:encoded>
    </item>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>${escapeXml(title)}</title>
    <link>${escapeXml(blogUrl)}</link>
    <description>${escapeXml(description)}</description>
    <language>en-us</language>
    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>
    <atom:link href="${escapeXml(rssUrl)}" rel="self" type="application/rss+xml" />
${itemsXml}
  </channel>
</rss>`;
}

export function renderNewsletterStatusPage(params: {
  settings: NotebookSettings;
  title: string;
  heading?: string;
  message: string;
  isError?: boolean;
  ok?: boolean;
  newsletterAction?: 'confirm' | 'unsubscribe' | 'not_found';
  analyticsConfig?: PageAnalyticsConfig | null;
}): string {
  const {
    settings,
    title,
    heading,
    message,
    isError,
    ok,
    newsletterAction = 'not_found',
    analyticsConfig = null,
  } = params;
  const notebookTitle = settings.notebook_title || "Njorda's Notebook";
  const resolvedError = isError ?? (ok !== undefined ? !ok : false);
  const resolvedHeading = heading || title;

  const bodyHtml = `    <div class="box nb-status-card${resolvedError ? ' nb-status-card--error' : ''}">
      <div class="box-header box-header--dotgrid">
        <h2>${escapeHtml(resolvedHeading)}</h2>
      </div>
      <div class="box-body">
        <span class="nb-status-badge">${resolvedError ? 'notice' : 'newsletter'}</span>
        <p class="nb-status-message">${escapeHtml(message)}</p>
        <div class="nb-status-actions">
          <a href="/blog" class="nb-btn-primary">Back to ${escapeHtml(notebookTitle)}</a>
          <a href="/" class="nb-btn-secondary">Home</a>
        </div>
      </div>
    </div>`;

  const pageType =
    newsletterAction === 'confirm'
      ? 'newsletter_confirm'
      : newsletterAction === 'unsubscribe'
        ? 'newsletter_unsubscribe'
        : 'not_found';

  return renderPageShell({
    title: `${title} – ${notebookTitle}`,
    description: message,
    canonicalUrl: '/blog',
    headExtra: `  <meta name="robots" content="noindex, nofollow">\n`,
    settings,
    bodyHtml,
    includeBlogClient: false,
    analytics: analyticsConfig?.measurementId
      ? {
          measurementId: analyticsConfig.measurementId,
          gatewayPath: analyticsConfig.gatewayPath,
          pageContext: {
            pageType,
            contentGroup: newsletterAction === 'not_found' ? 'Blog' : 'Newsletter',
            newsletterOk: Boolean(ok),
            internalTraffic: Boolean(analyticsConfig.internalTraffic),
          },
        }
      : null,
  });
}

export function renderAdminLoginPage(params: {
  settings?: NotebookSettings;
  appleConfigured: boolean;
  devBypassEnabled?: boolean;
  devBypass?: boolean;
  error?: string;
}): string {
  const {
    settings = DEFAULT_NOTEBOOK_SETTINGS,
    appleConfigured,
    devBypassEnabled,
    devBypass,
    error,
  } = params;
  const notebookTitle = settings.notebook_title || "Njorda's Notebook";
  const allowDevBypass = Boolean(devBypassEnabled ?? devBypass);

  const errorHtml = error
    ? `<div id="loginErrorBox" class="nb-alert-error" role="alert">${escapeHtml(error)}</div>`
    : `<div id="loginErrorBox" class="nb-alert-error" role="alert" hidden></div>`;

  const appleButtonHtml = appleConfigured
    ? `<a href="/api/auth/apple/start" class="nb-apple-btn">
        <svg width="16" height="19" viewBox="0 0 170 170" fill="currentColor" aria-hidden="true">
          <path d="M150.37 130.25c-2.45 5.66-5.35 10.87-8.71 15.66-4.58 6.53-8.33 11.05-11.22 13.56-4.48 4.12-9.28 6.23-14.42 6.35-3.69 0-8.14-1.05-13.32-3.18-5.19-2.12-9.97-3.17-14.34-3.17-4.58 0-9.49 1.05-14.75 3.17-5.26 2.13-9.5 3.24-12.74 3.35-4.35.13-9.13-1.9-14.34-6.08-3.69-3.03-7.61-7.8-11.77-14.31-4.88-7.6-8.89-16.41-12.03-26.44-3.14-10.02-4.71-19.68-4.71-28.98 0-10.7 2.31-19.93 6.94-27.69 4.63-7.76 10.79-13.84 18.48-18.23 7.69-4.39 15.96-6.64 24.81-6.76 4.91 0 10.59 1.38 17.04 4.13 6.44 2.75 10.58 4.18 12.41 4.29 1.36 0 5.95-1.66 13.78-4.96 7.83-3.3 14.42-4.71 19.77-4.23 14.59 1.18 25.56 6.93 32.91 17.26-13.06 7.91-19.47 19.01-19.25 33.29.22 11.12 4.24 20.38 12.06 27.77 5.31 5.05 11.49 8.21 18.54 9.48-1.49 4.53-3.13 8.92-4.91 13.18zM119.22 31.01c0 8.67-3.17 16.77-9.51 24.3-7.66 8.95-16.92 14.12-26.97 13.3-.13-1.08-.2-2.22-.2-3.42 0-8.32 3.63-17.22 10.09-24.51 3.21-3.68 7.29-6.75 12.24-9.19 4.94-2.44 9.63-3.79 14.06-4.05.19 1.21.29 2.4.29 3.57z"/>
        </svg>
        <span>Sign in with Apple</span>
      </a>`
    : `<p class="nb-login-note">Sign in with Apple is not configured in this environment.</p>`;

  const devBypassHtml = allowDevBypass
    ? `<form id="devLoginForm" method="post" action="/api/auth/dev-login" class="nb-dev-login-form">
        <button type="submit" class="nb-dev-login-btn">Local Dev Preview Sign-In</button>
      </form>`
    : '';

  const bodyHtml = `    <div class="box nb-login-card">
      <div class="box-header box-header--dotgrid">
        <h2>author sign in</h2>
      </div>
      <div class="box-body">
        <p class="nb-login-subtitle">Sign in to write, edit, and publish entries in ${escapeHtml(notebookTitle)}.</p>
        ${errorHtml}
        <div class="nb-login-actions">
          ${appleButtonHtml}
          ${devBypassHtml}
        </div>
        <p class="nb-login-note">Owner access only &bull; <a href="/blog">Return to notebook</a></p>
      </div>
    </div>`;

  return renderPageShell({
    title: `Sign In – ${notebookTitle}`,
    description: `Author sign in for ${notebookTitle}.`,
    canonicalUrl: '/blog/admin',
    headExtra: `  <meta name="robots" content="noindex, nofollow">\n`,
    settings,
    bodyHtml,
    includeBlogClient: true,
    analytics: null,
  });
}

export function renderAdminAppShell(params: {
  settings?: NotebookSettings;
  adminAssets?: { js: string; css?: string };
  jsSrc?: string;
  cssHref?: string;
  session?: AdminSession;
}): string {
  const {
    settings = DEFAULT_NOTEBOOK_SETTINGS,
    adminAssets,
    jsSrc,
    cssHref,
  } = params;
  const notebookTitle = settings.notebook_title || "Njorda's Notebook";
  const resolvedJs = adminAssets?.js ?? jsSrc ?? '';
  const resolvedCss = adminAssets?.css ?? cssHref;
  const safeJs = resolvedJs ? sanitizeUrl(resolvedJs, true) : '';
  const safeCss = resolvedCss ? sanitizeUrl(resolvedCss, true) : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow">
  <title>Studio – ${escapeHtml(notebookTitle)}</title>
  ${THEME_INIT_SCRIPT}
  <script>(function(){try{localStorage.setItem('njorda_internal_traffic','1');}catch(e){}})();</script>
  <link rel="stylesheet" href="/njorda.css?v=8">
  <link rel="stylesheet" href="/blog.css?v=1">
${safeCss ? `  <link rel="stylesheet" href="${escapeHtml(safeCss)}">\n` : ''}</head>
<body class="nb-admin-body">
  <div id="root"></div>
${safeJs ? `  <script type="module" src="${escapeHtml(safeJs)}"></script>\n` : ''}</body>
</html>`;
}
