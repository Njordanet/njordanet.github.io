import { describe, expect, it } from 'vitest';
import {
  parseMarkdownToTiptap,
  serializeTiptapToMarkdown,
} from '../admin-app/src/editor/markdownCodec';
import {
  buildMarkdownExport,
  parseMarkdownImport,
} from '../admin-app/src/utils/frontmatter';

describe('admin markdown codec roundtrip', () => {
  it('roundtrips headings, inline marks, lists, blockquotes, code blocks, and images', () => {
    const md = [
      '## Field Notes',
      '',
      'Writing with **bold**, *italic*, <u>underline</u>, ~~strike~~, `code`, ==highlight==, and a [link](https://njorda.net).',
      '',
      '- First bullet',
      '- Second bullet with **emphasis**',
      '  - Nested item',
      '',
      '1. Step one',
      '2. Step two',
      '',
      '> A quiet blockquote.',
      '',
      '```ts',
      'const x = 42;',
      '```',
      '',
      '![Desk setup](/media/desk.jpg "Morning coffee")',
      '',
      '---',
    ].join('\n');

    const json = parseMarkdownToTiptap(md);
    const out = serializeTiptapToMarkdown(json);
    expect(out).toBe(md);
  });

  it('roundtrips pullquote, callout, subscribe, gallery, embed, and footnotes', () => {
    const md = [
      'An essay claim[^1] worth testing.',
      '',
      ':::pullquote',
      'Keep writing until the idea is clear.',
      ':::',
      '',
      ':::callout{type="warning" title="Heads up"}',
      'Check **backups** before migrating.',
      ':::',
      '',
      ':::subscribe{heading="Join the list" body="Weekly notes"}',
      ':::',
      '',
      ':::gallery{columns="3"}',
      '![First](/media/a.jpg "Caption A")',
      '![Second](/media/b.jpg)',
      ':::',
      '',
      ':::embed{url="https://www.youtube.com/watch?v=tDmjz6HB-yw" title="Notebook Tour"}',
      ':::',
      '',
      '[^1]: The supporting *source*.',
    ].join('\n');

    const json = parseMarkdownToTiptap(md);
    const out = serializeTiptapToMarkdown(json);
    expect(out).toBe(md);

    // Re-parse serialized output to verify idempotence
    const reparsed = parseMarkdownToTiptap(out);
    expect(reparsed).toEqual(json);
  });

  it('ignores [^id] and :::directives inside code spans and fenced code blocks', () => {
    const md = [
      'Literal `[^not-fn]` in inline code.',
      '',
      '```markdown',
      ':::pullquote',
      'Not parsed as directive',
      ':::',
      '[^9]: Not a footnote',
      '```',
    ].join('\n');

    const json = parseMarkdownToTiptap(md);
    expect(json.content?.[0].type).toBe('paragraph');
    expect(json.content?.[1].type).toBe('codeBlock');
    expect(serializeTiptapToMarkdown(json)).toBe(md);
  });

  it('parses YAML frontmatter on import and rebuilds clean frontmatter on export', () => {
    const raw = [
      '---',
      'title: "Pocket Notebook System"',
      'subtitle: "Analog capture, digital archive"',
      'tag: systems',
      'slug: pocket-notebook-system',
      'cover_image_url: "/media/substack/pocket-notebook-system-1.jpg"',
      '---',
      '',
      'Body paragraph here.',
    ].join('\n');

    const imported = parseMarkdownImport(raw, 'fallback.md', [
      { slug: 'writing', name: 'Writing', description: '', created_at: '' },
      { slug: 'systems', name: 'Systems', description: '', created_at: '' },
    ]);

    expect(imported.draft.title).toBe('Pocket Notebook System');
    expect(imported.draft.subtitle).toBe('Analog capture, digital archive');
    expect(imported.draft.tag_slug).toBe('systems');
    expect(imported.draft.slug).toBe('pocket-notebook-system');
    expect(imported.draft.cover_image_url).toBe('/media/substack/pocket-notebook-system-1.jpg');
    expect(imported.draft.markdown).toBe('Body paragraph here.');

    const exported = buildMarkdownExport({
      title: imported.draft.title,
      subtitle: imported.draft.subtitle,
      slug: imported.draft.slug,
      tag_slug: imported.draft.tag_slug,
      status: 'draft',
      markdown: imported.draft.markdown,
    });
    expect(exported).toContain('title: "Pocket Notebook System"');
    expect(exported).toContain('tag: "systems"');
    expect(exported).toContain('Body paragraph here.');
  });

  it('handles trailing slash drafts and empty or unclosed directives without hanging', () => {
    const slashDraft = 'First paragraph of our field note playtest.\n\n/';
    const slashDoc = parseMarkdownToTiptap(slashDraft);
    expect(serializeTiptapToMarkdown(slashDoc)).toBe(slashDraft);

    const emptyDirectives = [
      ':::pullquote',
      ':::',
      '',
      ':::callout{type="tip"}',
      ':::',
    ].join('\n');
    const emptyDoc = parseMarkdownToTiptap(emptyDirectives);
    expect(emptyDoc.content?.[0].type).toBe('pullquote');
    expect(emptyDoc.content?.[1].type).toBe('callout');

    const unclosed = ':::pullquote\nUnclosed quote text';
    const unclosedDoc = parseMarkdownToTiptap(unclosed);
    expect(unclosedDoc.content?.[0].type).toBe('pullquote');
    expect(serializeTiptapToMarkdown(unclosedDoc)).toBe(
      ':::pullquote\nUnclosed quote text\n:::'
    );
  });
});
