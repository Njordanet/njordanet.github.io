import { Marked, type RendererObject, type Tokens } from 'marked';
import hljs from 'highlight.js';

export interface WordStats {
  wordCount: number;
  readingTimeMin: number;
}

export interface DateParts {
  pub_year: string;
  pub_month: string;
  pub_day: string;
}

interface FootnoteEntry {
  id: string;
  safeId: string;
  rawText: string;
}

interface RenderOptions {
  email?: boolean;
  siteOrigin?: string;
}

const YOUTUBE_HOST_RE = /^(?:www\.|m\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)$/i;
const SAFE_URL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeUrl(rawUrl: string, allowRelative = true): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';

  // Reject control characters and whitespace obfuscation in protocols
  const normalized = trimmed.replace(/[\u0000-\u0020]+/g, '');
  if (/^(?:javascript|vbscript|data):/i.test(normalized)) {
    return '';
  }

  if (allowRelative && (trimmed.startsWith('/') || trimmed.startsWith('#') || trimmed.startsWith('./') || trimmed.startsWith('../'))) {
    if (trimmed.startsWith('//')) {
      return `https:${trimmed}`;
    }
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (SAFE_URL_PROTOCOLS.has(parsed.protocol)) {
      return trimmed;
    }
    return '';
  } catch {
    // Relative path without leading slash (e.g. "photos/foo.jpg")
    if (allowRelative && !trimmed.includes(':')) {
      return trimmed;
    }
    return '';
  }
}

function resolveAbsoluteUrl(url: string, siteOrigin?: string): string {
  const safe = sanitizeUrl(url, true);
  if (!safe) return '';
  if (!siteOrigin) return safe;
  const origin = siteOrigin.replace(/\/+$/, '');
  if (safe.startsWith('/')) {
    return `${origin}${safe}`;
  }
  return safe;
}

function extractYouTubeId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (!YOUTUBE_HOST_RE.test(parsed.hostname)) return null;
    if (parsed.hostname.toLowerCase().includes('youtu.be')) {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : null;
    }
    const vParam = parsed.searchParams.get('v');
    if (vParam && /^[a-zA-Z0-9_-]{6,20}$/.test(vParam)) {
      return vParam;
    }
    const match = parsed.pathname.match(/^\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{6,20})/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function parseDirectiveAttrs(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  if (!rawAttrs) return attrs;
  const re = /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s}]+))/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(rawAttrs)) !== null) {
    attrs[match[1]] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  return attrs;
}

function sanitizeInlineHtml(html: string): string {
  let out = html;

  // Strip dangerous block tags with their inner contents
  out = out.replace(/<\s*(script|style|iframe|object|embed|form|svg|math)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  // Strip self-closing or unclosed dangerous tags
  out = out.replace(/<\s*\/?\s*(script|style|iframe|object|embed|form|input|textarea|select|button|meta|link|base)\b[^>]*>/gi, '');

  // Strip on* event handlers (quoted and unquoted)
  out = out.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Neutralize javascript:/vbscript:/data: in href/src/xlink:href/action/formaction attributes
  out = out.replace(
    /\b(href|src|xlink:href|action|formaction|poster)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (_m, attr: string, dq?: string, sq?: string, uq?: string) => {
      const val = dq ?? sq ?? uq ?? '';
      const safe = sanitizeUrl(val, true);
      if (!safe) return `${attr}=""`;
      return `${attr}="${escapeHtml(safe)}"`;
    }
  );

  return out;
}

function createMarkedInstance(options: RenderOptions = {}): Marked {
  const { email = false, siteOrigin } = options;

  const renderer: RendererObject = {
    code({ text, lang }: Tokens.Code): string {
      const rawLang = (lang || '').trim().split(/\s+/)[0].toLowerCase();
      let highlighted = '';
      let displayLang = rawLang || 'text';

      if (rawLang && hljs.getLanguage(rawLang)) {
        highlighted = hljs.highlight(text, { language: rawLang, ignoreIllegals: true }).value;
      } else if (rawLang) {
        highlighted = escapeHtml(text);
      } else {
        const auto = hljs.highlightAuto(text);
        highlighted = auto.value || escapeHtml(text);
        if (auto.language) displayLang = auto.language;
      }

      const safeLangClass = rawLang
        ? `hljs language-${escapeHtml(rawLang.replace(/[^a-z0-9_-]/g, ''))}`
        : 'hljs';

      if (email) {
        return `<div style="margin:20px 0;border:1px solid #d7d0c3;border-radius:8px;overflow:hidden;background:#1f2328;">
  <div style="padding:6px 12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:#b8c0cc;background:#272c33;border-bottom:1px solid #353b44;text-transform:uppercase;letter-spacing:0.05em;">${escapeHtml(displayLang)}</div>
  <pre style="margin:0;padding:14px 16px;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;line-height:1.55;color:#e6edf3;"><code>${escapeHtml(text)}</code></pre>
</div>\n`;
      }

      return `<div class="nb-code-wrap"><div class="nb-code-header"><span>${escapeHtml(displayLang)}</span><button class="nb-copy-code" type="button">Copy</button></div><pre><code class="${safeLangClass}">${highlighted}</code></pre></div>\n`;
    },

    link({ href, title, tokens }: Tokens.Link): string {
      const text = this.parser.parseInline(tokens);
      const safeHref = email ? resolveAbsoluteUrl(href, siteOrigin) : sanitizeUrl(href, true);
      if (!safeHref) {
        return text;
      }
      const titleAttr = title ? ` title="${escapeHtml(title)}"` : '';
      const isExternal = /^https?:\/\//i.test(safeHref) && (!siteOrigin || !safeHref.startsWith(siteOrigin));
      const relAttr = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
      const styleAttr = email ? ' style="color:#4e6339;text-decoration:underline;"' : '';
      return `<a href="${escapeHtml(safeHref)}"${titleAttr}${relAttr}${styleAttr}>${text}</a>`;
    },

    image({ href, title, text }: Tokens.Image): string {
      const safeSrc = email ? resolveAbsoluteUrl(href, siteOrigin) : sanitizeUrl(href, true);
      if (!safeSrc) {
        return text ? `<span>${escapeHtml(text)}</span>` : '';
      }
      const altAttr = escapeHtml(text || '');
      if (email) {
        const caption = title
          ? `<figcaption style="margin-top:8px;font-size:13px;line-height:1.45;color:#626b5c;font-style:italic;text-align:center;">${escapeHtml(title)}</figcaption>`
          : '';
        return `<figure style="margin:22px 0;padding:0;text-align:center;"><img src="${escapeHtml(safeSrc)}" alt="${altAttr}" style="max-width:100%;height:auto;border-radius:8px;display:block;margin:0 auto;">${caption}</figure>`;
      }

      const caption = title ? `<figcaption>${escapeHtml(title)}</figcaption>` : '';
      return `<figure class="nb-figure"><img src="${escapeHtml(safeSrc)}" alt="${altAttr}" loading="lazy">${caption}</figure>`;
    },

    html({ text }: Tokens.HTML | Tokens.Tag): string {
      return sanitizeInlineHtml(text);
    },

    blockquote({ tokens }: Tokens.Blockquote): string {
      const inner = this.parser.parse(tokens);
      if (email) {
        return `<blockquote style="margin:20px 0;padding:10px 18px;border-left:3px solid #4e6339;background:#f7f5ef;color:#3d4437;font-style:italic;">${inner}</blockquote>\n`;
      }
      return `<blockquote>${inner}</blockquote>\n`;
    },

    heading({ tokens, depth }: Tokens.Heading): string {
      const inner = this.parser.parseInline(tokens);
      if (email) {
        const size = depth === 1 ? 26 : depth === 2 ? 21 : depth === 3 ? 18 : 16;
        return `<h${depth} style="margin:24px 0 10px;font-size:${size}px;line-height:1.3;color:#1f241c;">${inner}</h${depth}>\n`;
      }
      const id = slugify(renderMarkdownToPlainText(tokens.map((t) => ('raw' in t ? t.raw : '')).join('')));
      return `<h${depth} id="${escapeHtml(id)}">${inner}</h${depth}>\n`;
    },

    paragraph({ tokens }: Tokens.Paragraph): string {
      const inner = this.parser.parseInline(tokens);
      // Avoid wrapping standalone <figure class="nb-figure"> inside <p>
      if (/^\s*<figure[\s>]/i.test(inner) && /<\/figure>\s*$/i.test(inner)) {
        return `${inner}\n`;
      }
      if (email) {
        return `<p style="margin:0 0 16px;font-size:16px;line-height:1.7;color:#272d22;">${inner}</p>\n`;
      }
      return `<p>${inner}</p>\n`;
    },

    table(token: Tokens.Table): string {
      const headerCells = token.header
        .map((cell) => {
          const align = cell.align ? ` style="text-align:${cell.align};${email ? 'padding:8px 10px;border-bottom:2px solid #d7d0c3;background:#f5f2ea;' : ''}"` : email ? ' style="padding:8px 10px;border-bottom:2px solid #d7d0c3;background:#f5f2ea;text-align:left;"' : '';
          return `<th${align}>${this.parser.parseInline(cell.tokens)}</th>`;
        })
        .join('');
      const bodyRows = token.rows
        .map((row) => {
          const cells = row
            .map((cell) => {
              const align = cell.align ? ` style="text-align:${cell.align};${email ? 'padding:8px 10px;border-bottom:1px solid #e7e1d5;' : ''}"` : email ? ' style="padding:8px 10px;border-bottom:1px solid #e7e1d5;"' : '';
              return `<td${align}>${this.parser.parseInline(cell.tokens)}</td>`;
            })
            .join('');
          return `<tr>${cells}</tr>`;
        })
        .join('');

      if (email) {
        return `<table style="width:100%;border-collapse:collapse;margin:18px 0;font-size:14px;"><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table>\n`;
      }
      return `<div class="nb-table-wrap"><table><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table></div>\n`;
    },
  };

  const instance = new Marked({
    gfm: true,
    breaks: false,
  });
  instance.use({ renderer });
  return instance;
}

function preprocessFootnotes(markdown: string): {
  body: string;
  definitions: Map<string, FootnoteEntry>;
} {
  const lines = markdown.split(/\r?\n/);
  const keptLines: string[] = [];
  const definitions = new Map<string, FootnoteEntry>();

  let inFence = false;
  let fenceChar = '';
  let currentDefId: string | null = null;
  let currentDefLines: string[] = [];

  const flushDef = () => {
    if (currentDefId !== null) {
      const safeId = currentDefId.replace(/[^a-zA-Z0-9_-]/g, '-');
      definitions.set(currentDefId, {
        id: currentDefId,
        safeId,
        rawText: currentDefLines.join('\n').trim(),
      });
      currentDefId = null;
      currentDefLines = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s*(```+|~~~+)/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inFence) {
        flushDef();
        inFence = true;
        fenceChar = marker;
      } else if (marker === fenceChar) {
        inFence = false;
        fenceChar = '';
      }
      keptLines.push(line);
      continue;
    }

    if (inFence) {
      keptLines.push(line);
      continue;
    }

    const defMatch = line.match(/^\[\^([a-zA-Z0-9_-]+)\]:\s*(.*)$/);
    if (defMatch) {
      flushDef();
      currentDefId = defMatch[1];
      currentDefLines = [defMatch[2]];
      continue;
    }

    if (currentDefId !== null) {
      if (/^(?: {2,}|\t)/.test(line)) {
        currentDefLines.push(line.replace(/^(?: {2,4}|\t)/, ''));
        continue;
      }
      if (line.trim() === '' && i + 1 < lines.length && /^(?: {2,}|\t)/.test(lines[i + 1])) {
        currentDefLines.push('');
        continue;
      }
      flushDef();
    }

    keptLines.push(line);
  }

  flushDef();

  return { body: keptLines.join('\n'), definitions };
}

function replaceFootnoteRefsOutsideCode(
  markdown: string,
  definitions: Map<string, FootnoteEntry>,
  orderedUsedIds: string[],
  placeholders: Map<string, string>
): string {
  if (definitions.size === 0) return markdown;

  // Protect fenced code blocks and inline code spans while replacing [^id]
  const segments = markdown.split(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]+`)/g);
  return segments
    .map((segment, idx) => {
      if (idx % 2 === 1) return segment;
      return segment.replace(/\[\^([a-zA-Z0-9_-]+)\]/g, (full, id: string) => {
        const entry = definitions.get(id);
        if (!entry) return full;
        let num = orderedUsedIds.indexOf(id) + 1;
        if (num === 0) {
          orderedUsedIds.push(id);
          num = orderedUsedIds.length;
        }
        const token = `NBPLACEHOLDERFNREF${placeholders.size}END`;
        placeholders.set(
          token,
          `<sup id="fnref-${escapeHtml(entry.safeId)}" class="nb-fnref"><a href="#fn-${escapeHtml(entry.safeId)}">[${num}]</a></sup>`
        );
        return token;
      });
    })
    .join('');
}

function renderDirectiveBlock(
  name: string,
  rawAttrs: string,
  innerMarkdown: string,
  markedInstance: Marked,
  options: RenderOptions,
  trustedEmbeds: Map<string, string>
): string {
  const attrs = parseDirectiveAttrs(rawAttrs);
  const { email = false, siteOrigin } = options;

  switch (name) {
    case 'pullquote': {
      const innerHtml = markedInstance.parse(innerMarkdown.trim(), { async: false }) as string;
      if (email) {
        return `\n<blockquote style="margin:24px 0;padding:16px 20px;border-left:4px solid #4e6339;background:#f5f2ea;font-size:19px;line-height:1.5;font-style:italic;color:#1f241c;">${innerHtml}</blockquote>\n`;
      }
      return `\n<blockquote class="nb-pullquote">${innerHtml}</blockquote>\n`;
    }

    case 'callout': {
      const rawType = (attrs.type || 'note').toLowerCase();
      const type = rawType === 'tip' || rawType === 'warning' ? rawType : 'note';
      const title = attrs.title ? attrs.title.trim() : '';
      const innerHtml = markedInstance.parse(innerMarkdown.trim(), { async: false }) as string;
      if (email) {
        const borderColor = type === 'warning' ? '#b45309' : type === 'tip' ? '#2f6f44' : '#4e6339';
        const bgColor = type === 'warning' ? '#fef7ec' : type === 'tip' ? '#eef7f0' : '#f4f6f0';
        const titleHtml = title
          ? `<div style="font-weight:700;margin-bottom:6px;color:${borderColor};">${escapeHtml(title)}</div>`
          : '';
        return `\n<aside style="margin:20px 0;padding:14px 16px;border-left:4px solid ${borderColor};background:${bgColor};border-radius:6px;">${titleHtml}${innerHtml}</aside>\n`;
      }
      const titleHtml = title ? `<div class="nb-callout-title">${escapeHtml(title)}</div>` : '';
      return `\n<aside class="nb-callout nb-callout--${type}">${titleHtml}<div class="nb-callout-body">${innerHtml}</div></aside>\n`;
    }

    case 'subscribe': {
      if (email) {
        return '\n';
      }
      const heading = (attrs.heading || 'Subscribe to Njorda\'s Notebook').trim();
      const body = (attrs.body || 'New essays, field notes, and devlogs delivered by email.').trim();
      const placeholder = `NBTRUSTEDBLOCK${trustedEmbeds.size}END`;
      trustedEmbeds.set(
        placeholder,
        `<div class="nb-inline-subscribe" data-subscribe-widget data-heading="${escapeHtml(heading)}" data-body="${escapeHtml(body)}"><div class="nb-inline-subscribe-copy"><strong>${escapeHtml(heading)}</strong><p>${escapeHtml(body)}</p></div></div>`
      );
      return `\n${placeholder}\n`;
    }

    case 'gallery': {
      const cols = attrs.columns === '3' ? '3' : '2';
      const imgLines = innerMarkdown
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const itemsHtml = imgLines
        .map((line) => {
          const m = line.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)$/);
          if (!m) {
            return markedInstance.parseInline(line, { async: false }) as string;
          }
          const [, alt, rawHref, title] = m;
          const safeSrc = email ? resolveAbsoluteUrl(rawHref, siteOrigin) : sanitizeUrl(rawHref, true);
          if (!safeSrc) return '';
          if (email) {
            const caption = title
              ? `<figcaption style="margin-top:6px;font-size:12px;color:#626b5c;">${escapeHtml(title)}</figcaption>`
              : '';
            return `<figure style="margin:0 0 12px;"><img src="${escapeHtml(safeSrc)}" alt="${escapeHtml(alt)}" style="max-width:100%;height:auto;border-radius:6px;display:block;">${caption}</figure>`;
          }
          const caption = title ? `<figcaption>${escapeHtml(title)}</figcaption>` : '';
          return `<figure class="nb-figure"><img src="${escapeHtml(safeSrc)}" alt="${escapeHtml(alt)}" loading="lazy">${caption}</figure>`;
        })
        .filter(Boolean)
        .join('');

      if (email) {
        return `\n<div style="margin:20px 0;">${itemsHtml}</div>\n`;
      }
      return `\n<div class="nb-gallery nb-gallery--cols-${cols}">${itemsHtml}</div>\n`;
    }

    case 'embed': {
      const rawUrl = (attrs.url || innerMarkdown || '').trim();
      const title = (attrs.title || 'Embedded media').trim();
      const safeUrl = sanitizeUrl(rawUrl, false);
      if (!safeUrl) return '\n';

      const ytId = extractYouTubeId(safeUrl);
      if (ytId) {
        if (email) {
          const watchUrl = `https://www.youtube.com/watch?v=${ytId}`;
          const thumbUrl = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
          return `\n<div style="margin:20px 0;border:1px solid #d7d0c3;border-radius:8px;overflow:hidden;background:#faf8f3;">
  <a href="${escapeHtml(watchUrl)}" target="_blank" rel="noopener noreferrer" style="display:block;text-decoration:none;color:#1f241c;">
    <img src="${thumbUrl}" alt="${escapeHtml(title)}" style="width:100%;height:auto;display:block;">
    <div style="padding:12px 14px;font-weight:700;font-size:14px;">&#9654; Watch on YouTube: ${escapeHtml(title)}</div>
  </a>
</div>\n`;
        }

        const placeholder = `NBTRUSTEDBLOCK${trustedEmbeds.size}END`;
        trustedEmbeds.set(
          placeholder,
          `<div class="nb-embed nb-embed--video"><iframe src="https://www.youtube-nocookie.com/embed/${ytId}" title="${escapeHtml(title)}" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`
        );
        return `\n${placeholder}\n`;
      }

      if (email) {
        return `\n<div style="margin:18px 0;padding:12px 14px;border:1px solid #d7d0c3;border-radius:8px;background:#faf8f3;"><a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" style="color:#4e6339;font-weight:700;text-decoration:none;">${escapeHtml(title)} &rarr;</a></div>\n`;
      }
      return `\n<div class="nb-embed-card"><a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(title)}</a></div>\n`;
    }

    default:
      return innerMarkdown;
  }
}

function preprocessDirectives(
  markdown: string,
  markedInstance: Marked,
  options: RenderOptions,
  trustedBlocks: Map<string, string>
): string {
  const lines = markdown.split(/\r?\n/);
  const output: string[] = [];

  let inCodeFence = false;
  let codeFenceChar = '';
  let activeDirective: { name: string; attrs: string; body: string[] } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Inside directive, track code fences inside directive? Handle closing `:::` cleanly
    if (activeDirective) {
      if (/^\s*:::\s*$/.test(line)) {
        const rendered = renderDirectiveBlock(
          activeDirective.name,
          activeDirective.attrs,
          activeDirective.body.join('\n'),
          markedInstance,
          options,
          trustedBlocks
        );
        const token = `NBTRUSTEDBLOCK${trustedBlocks.size}END`;
        trustedBlocks.set(token, rendered);
        output.push(token);
        activeDirective = null;
        continue;
      }
      activeDirective.body.push(line);
      continue;
    }

    const fenceMatch = line.match(/^\s*(```+|~~~+)/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inCodeFence) {
        inCodeFence = true;
        codeFenceChar = marker;
      } else if (marker === codeFenceChar) {
        inCodeFence = false;
        codeFenceChar = '';
      }
      output.push(line);
      continue;
    }

    if (inCodeFence) {
      output.push(line);
      continue;
    }

    // Single-line directive like `:::subscribe{...} :::`
    const singleLineMatch = line.match(/^\s*:::([a-zA-Z0-9_-]+)(?:\{([^}]*)\})?\s*:::\s*$/);
    if (singleLineMatch) {
      const rendered = renderDirectiveBlock(
        singleLineMatch[1].toLowerCase(),
        singleLineMatch[2] || '',
        '',
        markedInstance,
        options,
        trustedBlocks
      );
      const token = `NBTRUSTEDBLOCK${trustedBlocks.size}END`;
      trustedBlocks.set(token, rendered);
      output.push(token);
      continue;
    }

    // Multi-line directive open `:::name{attrs}`
    const openMatch = line.match(/^\s*:::([a-zA-Z0-9_-]+)(?:\{([^}]*)\})?\s*$/);
    if (openMatch) {
      activeDirective = {
        name: openMatch[1].toLowerCase(),
        attrs: openMatch[2] || '',
        body: [],
      };
      continue;
    }

    output.push(line);
  }

  // If unclosed directive, flush gracefully
  if (activeDirective) {
    const rendered = renderDirectiveBlock(
      activeDirective.name,
      activeDirective.attrs,
      activeDirective.body.join('\n'),
      markedInstance,
      options,
      trustedBlocks
    );
    const token = `NBTRUSTEDBLOCK${trustedBlocks.size}END`;
    trustedBlocks.set(token, rendered);
    output.push(token);
  }

  return output.join('\n');
}

function renderMarkdownInternal(markdown: string, options: RenderOptions = {}): string {
  if (!markdown || !markdown.trim()) return '';

  const markedInstance = createMarkedInstance(options);
  const trustedBlocks = new Map<string, string>();
  const fnRefPlaceholders = new Map<string, string>();
  const orderedUsedIds: string[] = [];

  const { body: withoutFootnoteDefs, definitions } = preprocessFootnotes(markdown);
  const withDirectives = preprocessDirectives(withoutFootnoteDefs, markedInstance, options, trustedBlocks);
  const withFnPlaceholders = replaceFootnoteRefsOutsideCode(
    withDirectives,
    definitions,
    orderedUsedIds,
    fnRefPlaceholders
  );

  let html = markedInstance.parse(withFnPlaceholders, { async: false }) as string;

  // Restore footnote ref placeholders
  for (const [token, replacement] of fnRefPlaceholders.entries()) {
    html = html.split(token).join(replacement);
  }

  // Restore trusted directive blocks (reverse order so nested placeholders unwrap properly)
  for (const [token, replacement] of Array.from(trustedBlocks.entries()).reverse()) {
    const wrappedRe = new RegExp(`<p(?:\\s+[^>]*)?>\\s*${token}\\s*</p>`, 'g');
    html = html.replace(wrappedRe, replacement);
    html = html.split(token).join(replacement);
  }

  // Render footnotes section if any footnotes were referenced
  if (orderedUsedIds.length > 0) {
    const items = orderedUsedIds
      .map((id) => {
        const entry = definitions.get(id)!;
        const inner = (markedInstance.parseInline(entry.rawText, { async: false }) as string).trim();
        if (options.email) {
          return `<li id="fn-${escapeHtml(entry.safeId)}" style="margin-bottom:8px;">${inner} <a href="#fnref-${escapeHtml(entry.safeId)}" style="color:#4e6339;text-decoration:none;">&#8617;</a></li>`;
        }
        return `<li id="fn-${escapeHtml(entry.safeId)}">${inner} <a href="#fnref-${escapeHtml(entry.safeId)}" class="nb-fn-back" aria-label="Back to reference">&uarr;</a></li>`;
      })
      .join('\n');

    if (options.email) {
      html += `\n<section style="margin-top:32px;padding-top:16px;border-top:1px solid #d7d0c3;font-size:13px;line-height:1.6;color:#555d4f;"><ol style="padding-left:20px;margin:0;">\n${items}\n</ol></section>\n`;
    } else {
      html += `\n<section class="nb-footnotes"><ol>\n${items}\n</ol></section>\n`;
    }
  }

  return html.trim();
}

export function renderMarkdownToHtml(markdown: string): string {
  return renderMarkdownInternal(markdown, { email: false });
}

export function renderMarkdownForEmail(markdown: string, siteOrigin: string): string {
  return renderMarkdownInternal(markdown, { email: true, siteOrigin });
}

export function renderMarkdownToPlainText(markdown: string): string {
  if (!markdown) return '';

  let text = markdown;
  // Remove footnote definitions
  text = text.replace(/^\[\^[a-zA-Z0-9_-]+\]:.*$/gm, '');
  // Remove footnote references
  text = text.replace(/\[\^([a-zA-Z0-9_-]+)\]/g, '');
  // Remove directive fences
  text = text.replace(/^\s*:::[a-zA-Z0-9_-]*(?:\{[^}]*\})?\s*(?::::)?\s*$/gm, '');
  // Remove fenced code block markers while keeping code content
  text = text.replace(/^\s*(?:```|~~~)[^\n]*$/gm, '');
  // Remove images ![alt](url "title") -> alt
  text = text.replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1');
  // Replace links [label](url) -> label
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  // Remove HTML tags
  text = text.replace(/<[^>]+>/g, ' ');
  // Strip heading, blockquote, list, emphasis markers
  text = text.replace(/^[ \t]*#{1,6}[ \t]+/gm, '');
  text = text.replace(/^[ \t]*>[ \t]?/gm, '');
  text = text.replace(/^[ \t]*(?:[-*+]|\d+\.)[ \t]+/gm, '');
  text = text.replace(/[*_~`]+/g, '');
  // Collapse whitespace
  return text.replace(/\s+/g, ' ').trim();
}

export function computeWordStats(markdown: string): WordStats {
  const plain = renderMarkdownToPlainText(markdown);
  const words = plain ? plain.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const readingTimeMin = Math.max(1, Math.ceil(wordCount / 225));
  return { wordCount, readingTimeMin };
}

export function extractExcerpt(markdown: string, subtitle?: string, maxLen = 180): string {
  const source = subtitle && subtitle.trim() ? subtitle.trim() : renderMarkdownToPlainText(markdown);
  if (!source) return '';
  if (source.length <= maxLen) return source;
  const sliced = source.slice(0, maxLen).replace(/\s+\S*$/, '').trim();
  return `${sliced || source.slice(0, maxLen).trim()}…`;
}

export function slugify(input: string): string {
  const slug = (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'post';
}

export function formatDateParts(isoDate: string): DateParts {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    const now = new Date();
    return {
      pub_year: String(now.getUTCFullYear()),
      pub_month: String(now.getUTCMonth() + 1).padStart(2, '0'),
      pub_day: String(now.getUTCDate()).padStart(2, '0'),
    };
  }
  return {
    pub_year: String(date.getUTCFullYear()),
    pub_month: String(date.getUTCMonth() + 1).padStart(2, '0'),
    pub_day: String(date.getUTCDate()).padStart(2, '0'),
  };
}
