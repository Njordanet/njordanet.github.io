import type { JSONContent } from '@tiptap/core';
import { Marked, type Token, type Tokens } from 'marked';
import type { GalleryItem } from '../types';

const markedLexerInstance = new Marked({ gfm: true, breaks: false });

function escapeDirectiveAttr(val: string): string {
  return (val || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ').trim();
}

function unescapeDirectiveAttr(val: string): string {
  return (val || '').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
}

function parseDirectiveAttrs(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  if (!rawAttrs) return attrs;
  const re = /([a-zA-Z0-9_-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^\s}]+))/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(rawAttrs)) !== null) {
    const rawVal = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[match[1]] = unescapeDirectiveAttr(rawVal);
  }
  return attrs;
}

function decodeBasicHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

interface ExtractedDirective {
  name: string;
  attrs: Record<string, string>;
  body: string;
}

interface ExtractedFootnoteDef {
  id: string;
  rawText: string;
}

function preprocessCustomBlocks(markdown: string): {
  body: string;
  directives: Map<string, ExtractedDirective>;
  footnotes: Map<string, ExtractedFootnoteDef>;
} {
  const lines = (markdown || '').replace(/\r\n/g, '\n').split('\n');
  const directives = new Map<string, ExtractedDirective>();
  const footnotes = new Map<string, ExtractedFootnoteDef>();

  // Pass 1: Extract directives outside fenced code blocks
  const afterDirectives: string[] = [];
  let inCodeFence = false;
  let fenceChar = '';
  let activeDir: { name: string; attrsRaw: string; body: string[] } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (activeDir) {
      if (/^\s*:::\s*$/.test(line)) {
        const token = `NBDIRTOKEN_${directives.size}_END`;
        directives.set(token, {
          name: activeDir.name,
          attrs: parseDirectiveAttrs(activeDir.attrsRaw),
          body: activeDir.body.join('\n'),
        });
        afterDirectives.push('', token, '');
        activeDir = null;
        continue;
      }
      activeDir.body.push(line);
      continue;
    }

    const fenceMatch = line.match(/^\s*(```+|~~~+)/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inCodeFence) {
        inCodeFence = true;
        fenceChar = marker;
      } else if (marker === fenceChar) {
        inCodeFence = false;
        fenceChar = '';
      }
      afterDirectives.push(line);
      continue;
    }

    if (inCodeFence) {
      afterDirectives.push(line);
      continue;
    }

    const singleMatch = line.match(/^\s*:::([a-zA-Z0-9_-]+)(?:\{([^}]*)\})?\s*:::\s*$/);
    if (singleMatch) {
      const token = `NBDIRTOKEN_${directives.size}_END`;
      directives.set(token, {
        name: singleMatch[1].toLowerCase(),
        attrs: parseDirectiveAttrs(singleMatch[2] || ''),
        body: '',
      });
      afterDirectives.push('', token, '');
      continue;
    }

    const openMatch = line.match(/^\s*:::([a-zA-Z0-9_-]+)(?:\{([^}]*)\})?\s*$/);
    if (openMatch) {
      activeDir = {
        name: openMatch[1].toLowerCase(),
        attrsRaw: openMatch[2] || '',
        body: [],
      };
      continue;
    }

    afterDirectives.push(line);
  }

  if (activeDir) {
    const token = `NBDIRTOKEN_${directives.size}_END`;
    directives.set(token, {
      name: activeDir.name,
      attrs: parseDirectiveAttrs(activeDir.attrsRaw),
      body: activeDir.body.join('\n'),
    });
    afterDirectives.push('', token, '');
  }

  // Pass 2: Extract [^id]: footnote definitions outside code fences
  const finalLines: string[] = [];
  inCodeFence = false;
  fenceChar = '';
  let currentFn: { id: string; lines: string[] } | null = null;

  const flushFn = () => {
    if (currentFn) {
      const token = `NBFNDEFTOKEN_${footnotes.size}_END`;
      footnotes.set(token, {
        id: currentFn.id,
        rawText: currentFn.lines.join(' ').replace(/\s+/g, ' ').trim(),
      });
      finalLines.push('', token, '');
      currentFn = null;
    }
  };

  for (let i = 0; i < afterDirectives.length; i++) {
    const line = afterDirectives[i];
    const fenceMatch = line.match(/^\s*(```+|~~~+)/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inCodeFence) {
        flushFn();
        inCodeFence = true;
        fenceChar = marker;
      } else if (marker === fenceChar) {
        inCodeFence = false;
        fenceChar = '';
      }
      finalLines.push(line);
      continue;
    }

    if (inCodeFence) {
      finalLines.push(line);
      continue;
    }

    const defMatch = line.match(/^\[\^([a-zA-Z0-9_-]+)\]:\s*(.*)$/);
    if (defMatch) {
      flushFn();
      currentFn = { id: defMatch[1], lines: [defMatch[2]] };
      continue;
    }

    if (currentFn) {
      if (/^(?: {2,}|\t)/.test(line)) {
        currentFn.lines.push(line.replace(/^(?: {2,4}|\t)/, ''));
        continue;
      }
      if (
        line.trim() === '' &&
        i + 1 < afterDirectives.length &&
        /^(?: {2,}|\t)/.test(afterDirectives[i + 1])
      ) {
        continue;
      }
      flushFn();
    }

    finalLines.push(line);
  }

  flushFn();

  return {
    body: finalLines.join('\n'),
    directives,
    footnotes,
  };
}

type MarkDef = NonNullable<JSONContent['marks']>[number];

function cloneMarks(marks: MarkDef[]): MarkDef[] {
  return marks.map((m) => (m.attrs ? { type: m.type, attrs: { ...m.attrs } } : { type: m.type }));
}

function pushTextWithHighlightAndFootnotes(
  rawText: string,
  activeMarks: MarkDef[],
  out: JSONContent[]
): void {
  if (!rawText) return;
  const pattern = /==([^=\n]+?)==|\[\^([a-zA-Z0-9_-]+)\]/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(rawText)) !== null) {
    if (match.index > lastIndex) {
      const slice = rawText.slice(lastIndex, match.index);
      if (slice) {
        out.push({
          type: 'text',
          text: slice,
          ...(activeMarks.length > 0 ? { marks: cloneMarks(activeMarks) } : {}),
        });
      }
    }

    if (match[1] !== undefined) {
      const nextMarks = [...cloneMarks(activeMarks), { type: 'highlight' }];
      out.push({
        type: 'text',
        text: match[1],
        marks: nextMarks,
      });
    } else if (match[2] !== undefined) {
      out.push({
        type: 'footnoteRef',
        attrs: { id: match[2] },
      });
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < rawText.length) {
    const rest = rawText.slice(lastIndex);
    if (rest) {
      out.push({
        type: 'text',
        text: rest,
        ...(activeMarks.length > 0 ? { marks: cloneMarks(activeMarks) } : {}),
      });
    }
  }
}

function findLastMarkIndex(stack: MarkDef[], type: string): number {
  for (let i = stack.length - 1; i >= 0; i--) {
    if (stack[i].type === type) return i;
  }
  return -1;
}

function convertInlineTokens(tokens: Token[], baseMarks: MarkDef[] = []): JSONContent[] {
  const out: JSONContent[] = [];
  const htmlMarkStack: MarkDef[] = [];

  const currentMarks = () => [...baseMarks, ...htmlMarkStack];

  for (const token of tokens) {
    switch (token.type) {
      case 'text': {
        const t = token as Tokens.Text;
        if (t.tokens && t.tokens.length > 0) {
          out.push(...convertInlineTokens(t.tokens, currentMarks()));
        } else {
          const decoded = decodeBasicHtmlEntities(t.text);
          pushTextWithHighlightAndFootnotes(decoded, currentMarks(), out);
        }
        break;
      }

      case 'escape': {
        const e = token as Tokens.Escape;
        pushTextWithHighlightAndFootnotes(e.text, currentMarks(), out);
        break;
      }

      case 'strong': {
        const s = token as Tokens.Strong;
        out.push(
          ...convertInlineTokens(s.tokens || [], [...currentMarks(), { type: 'bold' }])
        );
        break;
      }

      case 'em': {
        const em = token as Tokens.Em;
        out.push(
          ...convertInlineTokens(em.tokens || [], [...currentMarks(), { type: 'italic' }])
        );
        break;
      }

      case 'del': {
        const del = token as Tokens.Del;
        out.push(
          ...convertInlineTokens(del.tokens || [], [...currentMarks(), { type: 'strike' }])
        );
        break;
      }

      case 'codespan': {
        const c = token as Tokens.Codespan;
        const text = decodeBasicHtmlEntities(c.text);
        if (text) {
          out.push({
            type: 'text',
            text,
            marks: [...cloneMarks(currentMarks()), { type: 'code' }],
          });
        }
        break;
      }

      case 'link': {
        const link = token as Tokens.Link;
        const linkMark: MarkDef = {
          type: 'link',
          attrs: {
            href: link.href,
            ...(link.title ? { title: link.title } : {}),
          },
        };
        if (link.tokens && link.tokens.length > 0) {
          out.push(...convertInlineTokens(link.tokens, [...currentMarks(), linkMark]));
        } else if (link.text) {
          pushTextWithHighlightAndFootnotes(link.text, [...currentMarks(), linkMark], out);
        }
        break;
      }

      case 'image': {
        const img = token as Tokens.Image;
        out.push({
          type: 'image',
          attrs: {
            src: img.href,
            alt: img.text || '',
            title: img.title || '',
          },
        });
        break;
      }

      case 'br': {
        out.push({ type: 'hardBreak' });
        break;
      }

      case 'html': {
        const htmlTok = token as Tokens.HTML | Tokens.Tag;
        const raw = (htmlTok.raw || htmlTok.text || '').trim();
        if (/^<u>$/i.test(raw)) {
          htmlMarkStack.push({ type: 'underline' });
        } else if (/^<\/u>$/i.test(raw)) {
          const idx = findLastMarkIndex(htmlMarkStack, 'underline');
          if (idx >= 0) htmlMarkStack.splice(idx, 1);
        } else if (/^<mark>$/i.test(raw)) {
          htmlMarkStack.push({ type: 'highlight' });
        } else if (/^<\/mark>$/i.test(raw)) {
          const idx = findLastMarkIndex(htmlMarkStack, 'highlight');
          if (idx >= 0) htmlMarkStack.splice(idx, 1);
        } else if (/^<br\s*\/?>$/i.test(raw)) {
          out.push({ type: 'hardBreak' });
        } else {
          const uInline = raw.match(/^<u>([\s\S]*?)<\/u>$/i);
          const markInline = raw.match(/^<mark>([\s\S]*?)<\/mark>$/i);
          if (uInline) {
            const inner = markedLexerInstance.Lexer.lexInline(uInline[1]);
            out.push(...convertInlineTokens(inner, [...currentMarks(), { type: 'underline' }]));
          } else if (markInline) {
            const inner = markedLexerInstance.Lexer.lexInline(markInline[1]);
            out.push(...convertInlineTokens(inner, [...currentMarks(), { type: 'highlight' }]));
          } else {
            const stripped = raw.replace(/<[^>]+>/g, '');
            if (stripped) {
              pushTextWithHighlightAndFootnotes(stripped, currentMarks(), out);
            }
          }
        }
        break;
      }

      default: {
        const generic = token as Tokens.Generic;
        if (generic.tokens && Array.isArray(generic.tokens)) {
          out.push(...convertInlineTokens(generic.tokens, currentMarks()));
        } else if (typeof generic.raw === 'string' && generic.raw) {
          pushTextWithHighlightAndFootnotes(generic.raw, currentMarks(), out);
        }
      }
    }
  }

  return out;
}

function parseInlineMarkdown(text: string): JSONContent[] {
  if (!text || !text.trim()) return [];
  const tokens = markedLexerInstance.Lexer.lexInline(text);
  return convertInlineTokens(tokens);
}

function parseGalleryItems(innerBody: string): GalleryItem[] {
  const lines = (innerBody || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const items: GalleryItem[] = [];

  for (const line of lines) {
    const m = line.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"((?:[^"\\]|\\.)*)")?\)$/);
    if (m) {
      items.push({
        alt: m[1] || '',
        src: m[2] || '',
        caption: m[3] ? m[3].replace(/\\"/g, '"') : '',
      });
    }
  }
  return items;
}

function buildDirectiveNode(directive: ExtractedDirective): JSONContent {
  const { name, attrs, body } = directive;

  switch (name) {
    case 'pullquote': {
      const inner = parseMarkdownBlocks(body);
      return {
        type: 'pullquote',
        content: inner.length > 0 ? inner : [{ type: 'paragraph' }],
      };
    }

    case 'callout': {
      const rawType = (attrs.type || 'note').toLowerCase();
      const type = rawType === 'tip' || rawType === 'warning' ? rawType : 'note';
      const title = attrs.title || '';
      const inner = parseMarkdownBlocks(body);
      return {
        type: 'callout',
        attrs: { type, title },
        content: inner.length > 0 ? inner : [{ type: 'paragraph' }],
      };
    }

    case 'subscribe': {
      return {
        type: 'subscribeBlock',
        attrs: {
          heading: attrs.heading || "Subscribe to Njorda's Notebook",
          body: attrs.body || 'New essays, field notes, and devlogs delivered by email.',
        },
      };
    }

    case 'gallery': {
      const columns = attrs.columns === '3' ? '3' : '2';
      const items = parseGalleryItems(body);
      return {
        type: 'gallery',
        attrs: { columns, items },
      };
    }

    case 'embed': {
      const url = (attrs.url || body || '').trim();
      const title = (attrs.title || '').trim();
      return {
        type: 'embed',
        attrs: { url, title },
      };
    }

    default: {
      const fallback = parseMarkdownBlocks(body);
      return fallback[0] || { type: 'paragraph' };
    }
  }
}

function convertListItem(item: Tokens.ListItem): JSONContent {
  const content: JSONContent[] = [];
  let inlineAcc: Token[] = [];

  const flushInline = () => {
    if (inlineAcc.length > 0) {
      const inlineNodes = convertInlineTokens(inlineAcc);
      content.push({
        type: 'paragraph',
        ...(inlineNodes.length > 0 ? { content: inlineNodes } : {}),
      });
      inlineAcc = [];
    }
  };

  for (const tok of item.tokens || []) {
    if (tok.type === 'list') {
      flushInline();
      content.push(convertListToken(tok as Tokens.List));
    } else if (tok.type === 'paragraph') {
      flushInline();
      const p = tok as Tokens.Paragraph;
      const inlineNodes = convertInlineTokens(p.tokens || []);
      content.push({
        type: 'paragraph',
        ...(inlineNodes.length > 0 ? { content: inlineNodes } : {}),
      });
    } else if (tok.type === 'blockquote') {
      flushInline();
      const bq = tok as Tokens.Blockquote;
      const inner = convertBlockTokens(bq.tokens || [], new Map(), new Map());
      content.push({
        type: 'blockquote',
        content: inner.length > 0 ? inner : [{ type: 'paragraph' }],
      });
    } else if (tok.type === 'code') {
      flushInline();
      const code = tok as Tokens.Code;
      content.push({
        type: 'codeBlock',
        attrs: { language: code.lang || null },
        content: code.text ? [{ type: 'text', text: code.text }] : undefined,
      });
    } else if (tok.type === 'space') {
      continue;
    } else if (tok.type === 'text') {
      const t = tok as Tokens.Text;
      if (t.tokens && t.tokens.length > 0) {
        inlineAcc.push(...t.tokens);
      } else {
        inlineAcc.push(t);
      }
    } else {
      inlineAcc.push(tok);
    }
  }

  flushInline();

  if (content.length === 0) {
    content.push({ type: 'paragraph' });
  } else if (content[0].type !== 'paragraph') {
    content.unshift({ type: 'paragraph' });
  }

  return {
    type: 'listItem',
    content,
  };
}

function convertListToken(list: Tokens.List): JSONContent {
  const items = list.items.map(convertListItem);
  if (list.ordered) {
    return {
      type: 'orderedList',
      attrs: { start: typeof list.start === 'number' && list.start > 0 ? list.start : 1 },
      content: items,
    };
  }
  return {
    type: 'bulletList',
    content: items,
  };
}

function convertBlockTokens(
  tokens: Token[],
  directives: Map<string, ExtractedDirective>,
  footnotes: Map<string, ExtractedFootnoteDef>
): JSONContent[] {
  const blocks: JSONContent[] = [];

  for (const token of tokens) {
    switch (token.type) {
      case 'space':
        break;

      case 'heading': {
        const h = token as Tokens.Heading;
        const level = Math.min(4, Math.max(1, h.depth));
        const inline = convertInlineTokens(h.tokens || []);
        blocks.push({
          type: 'heading',
          attrs: { level },
          ...(inline.length > 0 ? { content: inline } : {}),
        });
        break;
      }

      case 'paragraph': {
        const p = token as Tokens.Paragraph;
        const trimmed = (p.raw || p.text || '').trim();

        const dir = directives.get(trimmed);
        if (dir) {
          blocks.push(buildDirectiveNode(dir));
          break;
        }

        const fn = footnotes.get(trimmed);
        if (fn) {
          const fnInline = parseInlineMarkdown(fn.rawText);
          blocks.push({
            type: 'footnoteDef',
            attrs: { id: fn.id },
            ...(fnInline.length > 0 ? { content: fnInline } : {}),
          });
          break;
        }

        const inline = convertInlineTokens(p.tokens || []);
        // Standalone image paragraph -> block-level image node
        if (inline.length === 1 && inline[0].type === 'image') {
          blocks.push(inline[0]);
        } else {
          blocks.push({
            type: 'paragraph',
            ...(inline.length > 0 ? { content: inline } : {}),
          });
        }
        break;
      }

      case 'blockquote': {
        const bq = token as Tokens.Blockquote;
        const inner = convertBlockTokens(bq.tokens || [], directives, footnotes);
        blocks.push({
          type: 'blockquote',
          content: inner.length > 0 ? inner : [{ type: 'paragraph' }],
        });
        break;
      }

      case 'list': {
        blocks.push(convertListToken(token as Tokens.List));
        break;
      }

      case 'code': {
        const c = token as Tokens.Code;
        blocks.push({
          type: 'codeBlock',
          attrs: { language: c.lang ? c.lang.trim().split(/\s+/)[0] : null },
          ...(c.text ? { content: [{ type: 'text', text: c.text }] } : {}),
        });
        break;
      }

      case 'hr': {
        blocks.push({ type: 'horizontalRule' });
        break;
      }

      case 'text': {
        const t = token as Tokens.Text;
        const inline = t.tokens ? convertInlineTokens(t.tokens) : parseInlineMarkdown(t.text);
        if (inline.length > 0) {
          blocks.push({ type: 'paragraph', content: inline });
        }
        break;
      }

      case 'html': {
        const html = token as Tokens.HTML;
        const raw = (html.raw || '').trim();
        if (/^<hr\s*\/?>$/i.test(raw)) {
          blocks.push({ type: 'horizontalRule' });
        } else if (raw) {
          const stripped = raw.replace(/<[^>]+>/g, '').trim();
          if (stripped) {
            blocks.push({
              type: 'paragraph',
              content: [{ type: 'text', text: stripped }],
            });
          }
        }
        break;
      }

      case 'table': {
        const tbl = token as Tokens.Table;
        const lines: string[] = [];
        lines.push(`| ${tbl.header.map((c) => c.text).join(' | ')} |`);
        lines.push(`| ${tbl.align.map((a) => (a === 'center' ? ':---:' : a === 'right' ? '---:' : a === 'left' ? ':---' : '---')).join(' | ')} |`);
        for (const row of tbl.rows) {
          lines.push(`| ${row.map((c) => c.text).join(' | ')} |`);
        }
        blocks.push({
          type: 'codeBlock',
          attrs: { language: 'markdown' },
          content: [{ type: 'text', text: lines.join('\n') }],
        });
        break;
      }

      default:
        break;
    }
  }

  return blocks;
}

function parseMarkdownBlocks(markdown: string): JSONContent[] {
  if (!markdown || !markdown.trim()) return [];
  const { body, directives, footnotes } = preprocessCustomBlocks(markdown);
  const tokens = markedLexerInstance.lexer(body);
  return convertBlockTokens(tokens, directives, footnotes);
}

export function parseMarkdownToTiptap(markdown: string): JSONContent {
  const blocks = parseMarkdownBlocks(markdown);
  return {
    type: 'doc',
    content: blocks.length > 0 ? blocks : [{ type: 'paragraph' }],
  };
}

// ==========================================================================
// Serialization: Tiptap JSONContent -> Canonical Markdown
// ==========================================================================

function wrapWithDelimiter(text: string, prefix: string, suffix = prefix): string {
  if (!text) return '';
  const leadMatch = text.match(/^(\s*)/);
  const tailMatch = text.match(/(\s*)$/);
  const lead = leadMatch ? leadMatch[1] : '';
  const tail = tailMatch ? tailMatch[1] : '';
  const coreStart = lead.length;
  const coreEnd = text.length - tail.length;
  if (coreStart >= coreEnd) return text;
  const core = text.slice(coreStart, coreEnd);
  return `${lead}${prefix}${core}${suffix}${tail}`;
}

function wrapCodeSpan(text: string): string {
  if (!text) return '';
  let longest = 0;
  const matches = text.match(/`+/g);
  if (matches) {
    for (const m of matches) {
      if (m.length > longest) longest = m.length;
    }
  }
  const fence = '`'.repeat(longest + 1);
  const needsPad = text.startsWith('`') || text.endsWith('`') || (longest > 0 && text.trim() === '');
  return needsPad ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}

function serializeStyledRun(text: string, marks: MarkDef[]): string {
  const hasCode = marks.some((m) => m.type === 'code');
  const hasUnderline = marks.some((m) => m.type === 'underline');
  const hasHighlight = marks.some((m) => m.type === 'highlight');
  const hasStrike = marks.some((m) => m.type === 'strike');
  const hasItalic = marks.some((m) => m.type === 'italic');
  const hasBold = marks.some((m) => m.type === 'bold');

  let out = hasCode ? wrapCodeSpan(text) : text;
  if (hasUnderline) out = wrapWithDelimiter(out, '<u>', '</u>');
  if (hasHighlight) out = wrapWithDelimiter(out, '==');
  if (hasStrike) out = wrapWithDelimiter(out, '~~');
  if (hasItalic) out = wrapWithDelimiter(out, '*');
  if (hasBold) out = wrapWithDelimiter(out, '**');
  return out;
}

function serializeImageInline(node: JSONContent): string {
  const src = String(node.attrs?.src || '').trim();
  const alt = String(node.attrs?.alt || '').replace(/\]/g, '\\]');
  const title = String(node.attrs?.title || '').trim();
  if (!src) return '';
  const titlePart = title ? ` "${escapeDirectiveAttr(title)}"` : '';
  return `![${alt}](${src}${titlePart})`;
}

function serializeInlineNodes(nodes: JSONContent[] | undefined): string {
  if (!nodes || nodes.length === 0) return '';

  // Group consecutive nodes that share the exact same link mark so links don't fragment
  type Segment = {
    linkAttr: { href: string; title?: string } | null;
    items: Array<{ node: JSONContent; nonLinkMarks: MarkDef[] }>;
  };

  const segments: Segment[] = [];

  for (const node of nodes) {
    const marks = (node.marks || []) as MarkDef[];
    const linkMark = marks.find((m) => m.type === 'link');
    const linkAttr = linkMark?.attrs?.href
      ? {
          href: String(linkMark.attrs.href),
          ...(linkMark.attrs.title ? { title: String(linkMark.attrs.title) } : {}),
        }
      : null;
    const nonLinkMarks = marks.filter((m) => m.type !== 'link');

    const prev = segments[segments.length - 1];
    const sameLink =
      prev &&
      ((!prev.linkAttr && !linkAttr) ||
        (prev.linkAttr &&
          linkAttr &&
          prev.linkAttr.href === linkAttr.href &&
          prev.linkAttr.title === linkAttr.title));

    if (sameLink) {
      prev.items.push({ node, nonLinkMarks });
    } else {
      segments.push({ linkAttr, items: [{ node, nonLinkMarks }] });
    }
  }

  return segments
    .map((seg) => {
      // Coalesce adjacent text items with identical non-link marks
      const mergedItems: Array<{ node: JSONContent; nonLinkMarks: MarkDef[] }> = [];
      for (const item of seg.items) {
        const last = mergedItems[mergedItems.length - 1];
        if (
          last &&
          last.node.type === 'text' &&
          item.node.type === 'text' &&
          JSON.stringify(last.nonLinkMarks) === JSON.stringify(item.nonLinkMarks)
        ) {
          last.node = {
            ...last.node,
            text: `${last.node.text || ''}${item.node.text || ''}`,
          };
        } else {
          mergedItems.push(item);
        }
      }

      const inner = mergedItems
        .map(({ node, nonLinkMarks }) => {
          if (node.type === 'text') {
            return serializeStyledRun(node.text || '', nonLinkMarks);
          }
          if (node.type === 'hardBreak') {
            return '  \n';
          }
          if (node.type === 'footnoteRef') {
            const id = String(node.attrs?.id || '1');
            return `[^${id}]`;
          }
          if (node.type === 'image') {
            return serializeImageInline(node);
          }
          return '';
        })
        .join('');

      if (!seg.linkAttr) return inner;
      const titlePart = seg.linkAttr.title
        ? ` "${escapeDirectiveAttr(seg.linkAttr.title)}"`
        : '';
      return `[${inner}](${seg.linkAttr.href}${titlePart})`;
    })
    .join('');
}

function serializeBlocksList(nodes: JSONContent[] | undefined): string {
  if (!nodes || nodes.length === 0) return '';
  const rendered: string[] = [];

  for (const node of nodes) {
    const md = serializeBlockNode(node);
    if (md !== null) {
      rendered.push(md);
    }
  }

  return rendered.join('\n\n').trim();
}

function serializeListItemContent(nodes: JSONContent[] | undefined): string {
  if (!nodes || nodes.length === 0) return '';
  const parts: Array<{ type: string; text: string }> = [];

  for (const node of nodes) {
    const text = serializeBlockNode(node);
    if (text !== null) {
      parts.push({ type: node.type || 'paragraph', text });
    }
  }

  let out = '';
  for (let i = 0; i < parts.length; i++) {
    if (i === 0) {
      out = parts[i].text;
      continue;
    }
    const prevType = parts[i - 1].type;
    const currType = parts[i].type;
    const sep =
      prevType === 'paragraph' && (currType === 'bulletList' || currType === 'orderedList')
        ? '\n'
        : '\n\n';
    out += `${sep}${parts[i].text}`;
  }
  return out.trim();
}

function serializeBlockNode(node: JSONContent): string | null {
  switch (node.type) {
    case 'paragraph': {
      const text = serializeInlineNodes(node.content);
      return text.trim() === '' ? null : text;
    }

    case 'heading': {
      const level = Math.min(4, Math.max(1, Number(node.attrs?.level || 2)));
      const text = serializeInlineNodes(node.content).trim();
      return `${'#'.repeat(level)} ${text}`;
    }

    case 'blockquote': {
      const inner = serializeBlocksList(node.content);
      if (!inner) return '>';
      return inner
        .split('\n')
        .map((line) => (line.trim() === '' ? '>' : `> ${line}`))
        .join('\n');
    }

    case 'bulletList':
    case 'orderedList': {
      const isOrdered = node.type === 'orderedList';
      const start = isOrdered ? Number(node.attrs?.start || 1) : 1;
      const items = node.content || [];
      return items
        .map((item, idx) => {
          const marker = isOrdered ? `${start + idx}. ` : '- ';
          const indent = ' '.repeat(marker.length);
          const itemMd = serializeListItemContent(item.content);
          if (!itemMd) return marker.trimEnd();
          const lines = itemMd.split('\n');
          return lines
            .map((line, lineIdx) => {
              if (lineIdx === 0) return `${marker}${line}`;
              if (line.trim() === '') return '';
              return `${indent}${line}`;
            })
            .join('\n');
        })
        .join('\n');
    }

    case 'codeBlock': {
      const lang = String(node.attrs?.language || '').trim();
      const rawText = (node.content || [])
        .map((c) => (c.type === 'text' ? c.text || '' : ''))
        .join('');
      let longestFence = 2;
      const fenceMatches = rawText.match(/`{3,}/g);
      if (fenceMatches) {
        for (const m of fenceMatches) {
          if (m.length > longestFence) longestFence = m.length;
        }
      }
      const fence = '`'.repeat(Math.max(3, longestFence + 1));
      return `${fence}${lang}\n${rawText}\n${fence}`;
    }

    case 'horizontalRule': {
      return '---';
    }

    case 'image': {
      const imgMd = serializeImageInline(node);
      return imgMd || null;
    }

    case 'pullquote': {
      const inner = serializeBlocksList(node.content);
      return `:::pullquote\n${inner}\n:::`;
    }

    case 'callout': {
      const rawType = String(node.attrs?.type || 'note').toLowerCase();
      const type = rawType === 'tip' || rawType === 'warning' ? rawType : 'note';
      const title = String(node.attrs?.title || '').trim();
      const titleAttr = title ? ` title="${escapeDirectiveAttr(title)}"` : '';
      const inner = serializeBlocksList(node.content);
      return `:::callout{type="${type}"${titleAttr}}\n${inner}\n:::`;
    }

    case 'subscribeBlock': {
      const heading = String(node.attrs?.heading || "Subscribe to Njorda's Notebook");
      const body = String(
        node.attrs?.body || 'New essays, field notes, and devlogs delivered by email.'
      );
      return `:::subscribe{heading="${escapeDirectiveAttr(heading)}" body="${escapeDirectiveAttr(body)}"}\n:::`;
    }

    case 'gallery': {
      const columns = node.attrs?.columns === '3' ? '3' : '2';
      const items = Array.isArray(node.attrs?.items) ? (node.attrs.items as GalleryItem[]) : [];
      const lines = items
        .filter((item) => item && item.src)
        .map((item) => {
          const alt = (item.alt || '').replace(/\]/g, '\\]');
          const cap = item.caption ? ` "${escapeDirectiveAttr(item.caption)}"` : '';
          return `![${alt}](${item.src}${cap})`;
        });
      return `:::gallery{columns="${columns}"}\n${lines.join('\n')}\n:::`;
    }

    case 'embed': {
      const url = String(node.attrs?.url || '').trim();
      const title = String(node.attrs?.title || '').trim();
      const titleAttr = title ? ` title="${escapeDirectiveAttr(title)}"` : '';
      return `:::embed{url="${escapeDirectiveAttr(url)}"${titleAttr}}\n:::`;
    }

    case 'footnoteDef': {
      const id = String(node.attrs?.id || '1').replace(/[^a-zA-Z0-9_-]/g, '');
      const text = serializeInlineNodes(node.content).trim();
      return `[^${id}]: ${text}`;
    }

    default:
      return null;
  }
}

export function serializeTiptapToMarkdown(doc: JSONContent | null | undefined): string {
  if (!doc || !doc.content) return '';
  return serializeBlocksList(doc.content);
}
