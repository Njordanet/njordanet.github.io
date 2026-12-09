export function slugify(input: string): string {
  const slug = (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'post';
}

export function markdownToPlainText(markdown: string): string {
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
  text = text.replace(/[*_~=`]+/g, '');
  return text.replace(/\s+/g, ' ').trim();
}

export function computeWordStats(markdown: string): { wordCount: number; readingTimeMin: number } {
  const plain = markdownToPlainText(markdown);
  const words = plain ? plain.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const readingTimeMin = Math.max(1, Math.ceil(wordCount / 225));
  return { wordCount, readingTimeMin };
}

export function extractExcerpt(markdown: string, subtitle?: string, maxLen = 180): string {
  const source = subtitle && subtitle.trim() ? subtitle.trim() : markdownToPlainText(markdown);
  if (!source) return '';
  if (source.length <= maxLen) return source;
  const sliced = source.slice(0, maxLen).replace(/\s+\S*$/, '').trim();
  return `${sliced || source.slice(0, maxLen).trim()}…`;
}

export function countGraphemes(text: string): number {
  if (!text) return 0;
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
    let count = 0;
    for (const _ of segmenter.segment(text)) {
      count += 1;
    }
    return count;
  }
  return Array.from(text).length;
}

export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatDateTimeReadable(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatDatePartsUtc(isoDate: string): {
  pub_year: string;
  pub_month: string;
  pub_day: string;
} {
  const date = new Date(isoDate);
  const valid = Number.isNaN(date.getTime()) ? new Date() : date;
  return {
    pub_year: String(valid.getUTCFullYear()),
    pub_month: String(valid.getUTCMonth() + 1).padStart(2, '0'),
    pub_day: String(valid.getUTCDate()).padStart(2, '0'),
  };
}

export function toDatetimeLocalValue(iso: string | null | undefined): string {
  const dt = iso ? new Date(iso) : new Date();
  const valid = Number.isNaN(dt.getTime()) ? new Date() : dt;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${valid.getFullYear()}-${pad(valid.getMonth() + 1)}-${pad(valid.getDate())}T${pad(valid.getHours())}:${pad(valid.getMinutes())}`;
}

export function fromDatetimeLocalValue(value: string): string | undefined {
  if (!value.trim()) return undefined;
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return undefined;
  return dt.toISOString();
}

const YOUTUBE_HOST_RE = /^(?:www\.|m\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)$/i;

export function extractYouTubeId(rawUrl: string): string | null {
  try {
    const parsed = new URL((rawUrl || '').trim());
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

export function getPostPermalinkPath(post: {
  status: string;
  pub_year: string;
  pub_month: string;
  pub_day: string;
  slug: string;
  id: string;
}): string {
  if (post.status === 'published' && post.pub_year && post.pub_month && post.pub_day && post.slug) {
    return `/blog/${post.pub_year}/${post.pub_month}/${post.pub_day}/${post.slug}`;
  }
  return `/blog/preview/${post.id}`;
}
