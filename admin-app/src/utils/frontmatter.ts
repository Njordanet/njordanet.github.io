import type { CreatePostInput, PostRecord, TagRecord } from '../types';
import { slugify } from './format';

function stripYamlQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed
      .slice(1, -1)
      .replace(/\\"/g, '"')
      .replace(/\\'/g, "'")
      .replace(/\\n/g, '\n');
  }
  return trimmed;
}

function escapeYamlString(value: string): string {
  const clean = (value || '').replace(/\r?\n/g, ' ').trim();
  return `"${clean.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export interface ParsedMarkdownImport {
  draft: CreatePostInput;
  frontmatterDate?: string;
}

export function parseMarkdownImport(
  rawText: string,
  filename: string,
  tags: TagRecord[]
): ParsedMarkdownImport {
  const normalized = (rawText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const meta: Record<string, string> = {};
  let body = normalized;

  const fmMatch = normalized.match(/^---\n([\s\S]*?)\n---(?:\n+|$)/);
  if (fmMatch) {
    const rawMeta = fmMatch[1];
    body = normalized.slice(fmMatch[0].length);
    for (const line of rawMeta.split('\n')) {
      const m = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
      if (m) {
        meta[m[1].toLowerCase()] = stripYamlQuotes(m[2]);
      }
    }
  }

  let title = meta.title?.trim() || '';
  if (!title) {
    const h1Match = body.match(/^\s*#\s+(.+?)\s*(?:\n+|$)/);
    if (h1Match) {
      title = h1Match[1].trim();
      body = body.slice(h1Match[0].length);
    }
  }

  if (!title) {
    const base = filename.replace(/\.(md|markdown|txt)$/i, '').replace(/[-_]+/g, ' ').trim();
    title = base || 'Untitled Entry';
  }

  const rawTag = (meta.tag_slug || meta.tag || meta.category || '').trim().toLowerCase();
  const matchedTag =
    tags.find((t) => t.slug.toLowerCase() === rawTag || t.name.toLowerCase() === rawTag) ||
    tags.find((t) => t.slug === 'writing') ||
    tags[0];

  const subtitle = (meta.subtitle || meta.description || '').trim();
  const excerpt = (meta.excerpt || '').trim();
  const coverUrl = (meta.cover_image_url || meta.cover || meta.image || '').trim();
  const coverAlt = (meta.cover_image_alt || meta.cover_alt || '').trim();
  const slug = meta.slug ? slugify(meta.slug) : slugify(title);
  const frontmatterDate = (meta.published_at || meta.date || '').trim() || undefined;

  return {
    draft: {
      title: title.slice(0, 200),
      slug: slug.slice(0, 160),
      subtitle: subtitle.slice(0, 400),
      excerpt: excerpt.slice(0, 500),
      markdown: body.trim(),
      cover_image_url: coverUrl.slice(0, 500),
      cover_image_alt: coverAlt.slice(0, 300),
      tag_slug: matchedTag?.slug || 'writing',
    },
    frontmatterDate,
  };
}

export function buildMarkdownExport(post: {
  title: string;
  subtitle?: string;
  slug?: string;
  tag_slug?: string;
  excerpt?: string;
  cover_image_url?: string;
  cover_image_alt?: string;
  status?: string;
  published_at?: string | null;
  markdown: string;
}): string {
  const lines = [
    '---',
    `title: ${escapeYamlString(post.title || 'Untitled Entry')}`,
  ];
  if (post.subtitle) lines.push(`subtitle: ${escapeYamlString(post.subtitle)}`);
  if (post.slug) lines.push(`slug: ${escapeYamlString(post.slug)}`);
  if (post.tag_slug) lines.push(`tag: ${escapeYamlString(post.tag_slug)}`);
  if (post.status) lines.push(`status: ${escapeYamlString(post.status)}`);
  if (post.published_at) lines.push(`published_at: ${escapeYamlString(post.published_at)}`);
  if (post.excerpt) lines.push(`excerpt: ${escapeYamlString(post.excerpt)}`);
  if (post.cover_image_url) lines.push(`cover_image_url: ${escapeYamlString(post.cover_image_url)}`);
  if (post.cover_image_alt) lines.push(`cover_image_alt: ${escapeYamlString(post.cover_image_alt)}`);
  lines.push('---', '');

  const cleanBody = (post.markdown || '').trim();
  return `${lines.join('\n')}${cleanBody}\n`;
}

export function triggerFileDownload(filename: string, content: string, mimeType = 'text/markdown;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
