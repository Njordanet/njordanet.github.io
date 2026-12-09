#!/usr/bin/env node
/**
 * scripts/import-substack.mjs
 * Imports essays & media from njordanet.substack.com into D1 + R2.
 *
 * Usage:
 *   node scripts/import-substack.mjs [--local | --remote]
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const ARCHIVE_URL = 'https://njordanet.substack.com/api/v1/archive?sort=new';
const FEED_URL = 'https://njordanet.substack.com/feed';
const DB_NAME = 'njorda-notebook-db';
const R2_BUCKET = 'njorda-notebook-media';

const TAG_MAP = {
  'that-run-didnt-feel-right': 'running',
  'the-lost-art-of-boredom': 'writing',
  'why-early-web-design-still-feels': 'development',
  'apple-reminders': 'systems',
  'pocket-notebook-system': 'systems',
  'about-me': 'writing',
  'notebooks-and-digital-systems': 'systems',
};

const CONTENT_TYPE_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
};

const isRemote = process.argv.includes('--remote');
const targetFlag = isRemote ? '--remote' : '--local';

const CACHE_DIR = path.join(REPO_ROOT, '.import-cache');
const MEDIA_CACHE_DIR = path.join(CACHE_DIR, 'media', 'substack');
fs.mkdirSync(MEDIA_CACHE_DIR, { recursive: true });

function curlText(url) {
  return execFileSync('curl', ['-fsSL', '--compressed', url], {
    encoding: 'utf8',
    maxBuffer: 25 * 1024 * 1024,
  });
}

function curlDownloadWithHeaders(url, destTmpPath) {
  const headerFile = `${destTmpPath}.headers`;
  execFileSync(
    'curl',
    ['-fsSL', '-D', headerFile, '-o', destTmpPath, url],
    { encoding: 'utf8' }
  );
  const rawHeaders = fs.readFileSync(headerFile, 'utf8');
  fs.unlinkSync(headerFile);

  // Use last HTTP response block (in case of redirects)
  const blocks = rawHeaders.trim().split(/\r?\n\r?\n/);
  const lastBlock = blocks[blocks.length - 1] || '';
  let contentType = '';
  for (const line of lastBlock.split(/\r?\n/)) {
    const m = line.match(/^content-type:\s*([^;\r\n]+)/i);
    if (m) {
      contentType = m[1].trim().toLowerCase();
    }
  }
  return contentType;
}

function decodeHtmlEntities(str) {
  return (str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function canonicalImageKey(rawUrl) {
  const decoded = decodeHtmlEntities(rawUrl).trim();
  const fetchMatch = decoded.match(/\/image\/fetch\/[^/]+\/(https?(?::|%3A)[\s\S]+)$/i);
  if (fetchMatch) {
    try {
      return decodeURIComponent(fetchMatch[1]);
    } catch {
      return fetchMatch[1];
    }
  }
  return decoded;
}

function parseRssItems(xml) {
  const map = new Map();
  const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/g);
  for (const match of itemMatches) {
    const block = match[1];
    const link = (block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || '').trim();
    const cdataMatch = block.match(/<content:encoded><!\[CDATA\[([\s\S]*?)\]\]><\/content:encoded>/);
    const encodedHtml = cdataMatch ? cdataMatch[1] : '';
    const slugMatch = link.match(/\/p\/([^/?#]+)/);
    if (slugMatch) {
      map.set(slugMatch[1], { link, encodedHtml });
    }
  }
  return map;
}

function renderMarkdownToPlainText(markdown) {
  if (!markdown) return '';
  let text = markdown;
  text = text.replace(/^\[\^[a-zA-Z0-9_-]+\]:.*$/gm, '');
  text = text.replace(/\[\^([a-zA-Z0-9_-]+)\]/g, '');
  text = text.replace(/^\s*:::[a-zA-Z0-9_-]*(?:\{[^}]*\})?\s*(?::::)?\s*$/gm, '');
  text = text.replace(/^\s*(?:```|~~~)[^\n]*$/gm, '');
  text = text.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1');
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  text = text.replace(/<[^>]+>/g, ' ');
  text = text.replace(/^[ \t]*#{1,6}[ \t]+/gm, '');
  text = text.replace(/^[ \t]*>[ \t]?/gm, '');
  text = text.replace(/^[ \t]*(?:[-*+]|\d+\.)[ \t]+/gm, '');
  text = text.replace(/[*_~`]+/g, '');
  return text.replace(/\s+/g, ' ').trim();
}

function computeWordStats(markdown) {
  const plain = renderMarkdownToPlainText(markdown);
  const words = plain ? plain.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const readingTimeMin = Math.max(1, Math.ceil(wordCount / 225));
  return { wordCount, readingTimeMin };
}

function extractExcerpt(markdown, subtitle, maxLen = 180) {
  const source = subtitle && subtitle.trim() ? subtitle.trim() : renderMarkdownToPlainText(markdown);
  if (!source) return '';
  if (source.length <= maxLen) return source;
  const sliced = source.slice(0, maxLen).replace(/\s+\S*$/, '').trim();
  return `${sliced || source.slice(0, maxLen).trim()}…`;
}

function formatDateParts(isoDate) {
  const date = new Date(isoDate);
  return {
    pub_year: String(date.getUTCFullYear()),
    pub_month: String(date.getUTCMonth() + 1).padStart(2, '0'),
    pub_day: String(date.getUTCDate()).padStart(2, '0'),
  };
}

function createTurndown() {
  const td = new TurndownService({
    headingStyle: 'atx',
    hr: '---',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
    strongDelimiter: '**',
  });
  td.use(gfm);

  // Strip Substack UI cruft
  td.addRule('stripSubstackCruft', {
    filter(node) {
      const name = node.nodeName;
      if (name === 'BUTTON' || name === 'SVG') return true;
      if (name === 'DIV') {
        const cls = node.getAttribute?.('class') || '';
        if (/\bimage-link-expand\b/.test(cls)) return true;
      }
      return false;
    },
    replacement() {
      return '';
    },
  });

  // YouTube embed wrapper
  td.addRule('substackYoutubeWrap', {
    filter(node) {
      if (node.nodeName !== 'DIV') return false;
      const cls = node.getAttribute?.('class') || '';
      return /\byoutube-wrap\b/.test(cls);
    },
    replacement(_content, node) {
      const iframe = node.querySelector?.('iframe');
      const src = iframe?.getAttribute?.('src') || '';
      const idMatch = src.match(/youtube(?:-nocookie)?\.com\/embed\/([a-zA-Z0-9_-]+)/);
      if (idMatch) {
        return `\n\n:::embed{url="https://www.youtube.com/watch?v=${idMatch[1]}"}\n:::\n\n`;
      }
      const attrsRaw = node.getAttribute?.('data-attrs') || '';
      const attrMatch = attrsRaw.match(/"videoId"\s*:\s*"([a-zA-Z0-9_-]+)"/);
      if (attrMatch) {
        return `\n\n:::embed{url="https://www.youtube.com/watch?v=${attrMatch[1]}"}\n:::\n\n`;
      }
      return '';
    },
  });

  // Subscription widgets
  td.addRule('substackSubscriptionWidget', {
    filter(node) {
      if (node.nodeName !== 'DIV') return false;
      const cls = node.getAttribute?.('class') || '';
      return /\bsubscription-widget(?:-wrap(?:-editor)?)?\b/.test(cls);
    },
    replacement() {
      return '\n\n:::subscribe{heading="Enjoying Njorda\'s Notebook?" body="Get new essays on writing, running, systems, and builds straight to your inbox."}\n:::\n\n';
    },
  });

  // Captioned image containers and figures
  td.addRule('substackCaptionedFigure', {
    filter(node) {
      const name = node.nodeName;
      const cls = node.getAttribute?.('class') || '';
      if (name === 'DIV' && /\bcaptioned-image-container\b/.test(cls)) {
        return true;
      }
      if (name === 'FIGURE') {
        const parentCls = node.parentNode?.getAttribute?.('class') || '';
        return !/\bcaptioned-image-container\b/.test(parentCls);
      }
      return false;
    },
    replacement(_content, node) {
      const img = node.querySelector?.('img');
      if (!img) return '';
      const src = (img.getAttribute?.('src') || '').trim();
      if (!src) return '';
      const alt = (img.getAttribute?.('alt') || '')
        .replace(/[\r\n]+/g, ' ')
        .replace(/\[/g, '\\[')
        .replace(/\]/g, '\\]')
        .trim();
      const figcaption = node.querySelector?.('figcaption');
      const caption = (figcaption?.textContent || '')
        .replace(/[\r\n]+/g, ' ')
        .replace(/"/g, '\\"')
        .trim();
      if (caption) {
        return `\n\n![${alt}](${src} "${caption}")\n\n`;
      }
      return `\n\n![${alt}](${src})\n\n`;
    },
  });

  return td;
}

function sqlString(value) {
  if (value === null || value === undefined) return 'NULL';
  return `'${String(value).replace(/'/g, "''")}'`;
}

async function main() {
  console.log(`Fetching Substack archive & RSS (${targetFlag})...`);
  const archiveJson = JSON.parse(curlText(ARCHIVE_URL));
  const archivePosts = Array.isArray(archiveJson) ? archiveJson : archiveJson.posts || [];
  const rssXml = curlText(FEED_URL);
  const rssMap = parseRssItems(rssXml);

  if (archivePosts.length === 0) {
    throw new Error('No posts found in Substack archive API response.');
  }

  const turndown = createTurndown();
  const importedPosts = [];
  const mediaAssets = [];

  for (const post of archivePosts) {
    const slug = post.slug;
    const tagSlug = TAG_MAP[slug];
    if (!tagSlug) {
      console.warn(`Skipping unmapped post slug: ${slug}`);
      continue;
    }

    const rssItem = rssMap.get(slug);
    if (!rssItem) {
      throw new Error(`Missing RSS <item> for slug: ${slug}`);
    }

    let html = rssItem.encodedHtml;
    const urlMap = new Map(); // canonicalKey -> { url, r2Key, localPath, contentType, byteSize }
    let imgCounter = 0;

    const ensureMediaAsset = (rawSrc) => {
      if (!rawSrc) return '';
      const cleanSrc = decodeHtmlEntities(rawSrc).trim();
      const canonical = canonicalImageKey(cleanSrc);
      if (urlMap.has(canonical)) {
        return urlMap.get(canonical).url;
      }

      imgCounter += 1;
      const tmpPath = path.join(MEDIA_CACHE_DIR, `${slug}-${imgCounter}.tmp`);
      const contentType = curlDownloadWithHeaders(cleanSrc, tmpPath);
      const ext = CONTENT_TYPE_TO_EXT[contentType];
      if (!ext) {
        fs.unlinkSync(tmpPath);
        throw new Error(`Unsupported Content-Type '${contentType}' for image: ${cleanSrc}`);
      }

      const stat = fs.statSync(tmpPath);
      if (stat.size <= 1000) {
        fs.unlinkSync(tmpPath);
        throw new Error(`Downloaded image too small (${stat.size} bytes): ${cleanSrc}`);
      }

      const filename = `${slug}-${imgCounter}${ext}`;
      const localPath = path.join(MEDIA_CACHE_DIR, filename);
      fs.renameSync(tmpPath, localPath);

      const r2Key = `substack/${filename}`;
      const publicUrl = `/media/${r2Key}`;

      console.log(`  Uploading R2 ${r2Key} (${contentType}, ${stat.size} bytes)...`);
      execFileSync(
        'npx',
        [
          'wrangler',
          'r2',
          'object',
          'put',
          `${R2_BUCKET}/${r2Key}`,
          `--file=${localPath}`,
          `--content-type=${contentType}`,
          targetFlag,
        ],
        { cwd: REPO_ROOT, stdio: 'pipe' }
      );

      const assetRecord = {
        id: `media-${slug}-${imgCounter}`,
        r2Key,
        url: publicUrl,
        contentType,
        byteSize: stat.size,
      };
      urlMap.set(canonical, assetRecord);
      mediaAssets.push(assetRecord);
      return publicUrl;
    };

    // Rewrite <img> src attributes in HTML body first
    html = html.replace(/(<img\b[^>]*?\bsrc=)(["'])([^"']+)\2/gi, (_m, prefix, quote, src) => {
      const rewritten = ensureMediaAsset(src);
      return `${prefix}${quote}${rewritten}${quote}`;
    });

    // Also process cover_image (deduplicating against body images)
    const coverImageUrl = post.cover_image ? ensureMediaAsset(post.cover_image) : '';

    // Convert rewritten HTML -> Markdown
    let markdown = turndown.turndown(html);
    markdown = markdown.replace(/\n{3,}/g, '\n\n').trim();

    // Verify no Substack CDN URLs remain
    if (/substackcdn\.com|substack-post-media/i.test(markdown) || /substackcdn\.com|substack-post-media/i.test(coverImageUrl)) {
      throw new Error(`Found leftover Substack media URL in post '${slug}'`);
    }

    const { wordCount, readingTimeMin } = computeWordStats(markdown);
    const excerpt = extractExcerpt(markdown, post.subtitle || '', 180);
    const publishedAt = new Date(post.post_date).toISOString();
    const { pub_year, pub_month, pub_day } = formatDateParts(publishedAt);

    importedPosts.push({
      id: `substack-${post.id}`,
      slug,
      title: post.title || slug,
      subtitle: post.subtitle || '',
      excerpt,
      markdown,
      cover_image_url: coverImageUrl,
      cover_image_alt: '',
      tag_slug: tagSlug,
      status: 'published',
      published_at: publishedAt,
      pub_year,
      pub_month,
      pub_day,
      word_count: wordCount,
      reading_time_min: readingTimeMin,
      created_at: publishedAt,
      updated_at: publishedAt,
    });
  }

  // Generate idempotent SQL seed file
  const sqlLines = ['-- Generated by scripts/import-substack.mjs'];
  for (const a of mediaAssets) {
    sqlLines.push(
      `INSERT OR REPLACE INTO media_assets (id, r2_key, url, content_type, byte_size, alt_text, created_at) VALUES (${sqlString(a.id)}, ${sqlString(a.r2Key)}, ${sqlString(a.url)}, ${sqlString(a.contentType)}, ${a.byteSize}, '', '2026-12-09T00:00:00Z');`
    );
  }
  for (const p of importedPosts) {
    sqlLines.push(
      `INSERT OR REPLACE INTO posts (id, slug, title, subtitle, excerpt, markdown, cover_image_url, cover_image_alt, tag_slug, status, published_at, pub_year, pub_month, pub_day, word_count, reading_time_min, created_at, updated_at) VALUES (${sqlString(p.id)}, ${sqlString(p.slug)}, ${sqlString(p.title)}, ${sqlString(p.subtitle)}, ${sqlString(p.excerpt)}, ${sqlString(p.markdown)}, ${sqlString(p.cover_image_url)}, ${sqlString(p.cover_image_alt)}, ${sqlString(p.tag_slug)}, ${sqlString(p.status)}, ${sqlString(p.published_at)}, ${sqlString(p.pub_year)}, ${sqlString(p.pub_month)}, ${sqlString(p.pub_day)}, ${p.word_count}, ${p.reading_time_min}, ${sqlString(p.created_at)}, ${sqlString(p.updated_at)});`
    );
  }

  const sqlPath = path.join(CACHE_DIR, 'seed-substack.sql');
  fs.writeFileSync(sqlPath, `${sqlLines.join('\n')}\n`, 'utf8');
  console.log(`Generated ${sqlPath} (${importedPosts.length} posts, ${mediaAssets.length} media assets).`);

  console.log(`Executing D1 seed (${targetFlag})...`);
  execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', DB_NAME, targetFlag, `--file=${sqlPath}`],
    { cwd: REPO_ROOT, stdio: 'inherit' }
  );

  // Verification queries
  console.log('Verifying D1 records...');
  const postsCheck = execFileSync(
    'npx',
    [
      'wrangler',
      'd1',
      'execute',
      DB_NAME,
      targetFlag,
      '--json',
      '--command=SELECT slug, tag_slug, status, pub_year || "/" || pub_month || "/" || pub_day AS date_path, word_count, reading_time_min, cover_image_url FROM posts ORDER BY published_at DESC;',
    ],
    { cwd: REPO_ROOT, encoding: 'utf8' }
  );
  const mediaCheck = execFileSync(
    'npx',
    [
      'wrangler',
      'd1',
      'execute',
      DB_NAME,
      targetFlag,
      '--json',
      '--command=SELECT r2_key, url, content_type, byte_size FROM media_assets ORDER BY r2_key;',
    ],
    { cwd: REPO_ROOT, encoding: 'utf8' }
  );
  const leakCheck = execFileSync(
    'npx',
    [
      'wrangler',
      'd1',
      'execute',
      DB_NAME,
      targetFlag,
      '--json',
      "--command=SELECT COUNT(*) AS leftover_substack_urls FROM posts WHERE markdown LIKE '%substackcdn.com%' OR markdown LIKE '%substack-post-media%' OR cover_image_url LIKE '%substackcdn.com%' OR cover_image_url LIKE '%substack-post-media%';",
    ],
    { cwd: REPO_ROOT, encoding: 'utf8' }
  );

  console.log('POSTS VERIFICATION:', postsCheck);
  console.log('MEDIA VERIFICATION:', mediaCheck);
  console.log('LEAK VERIFICATION:', leakCheck);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
