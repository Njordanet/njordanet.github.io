import { describe, expect, it } from 'vitest';
import {
  computeWordStats,
  extractExcerpt,
  formatDateParts,
  renderMarkdownForEmail,
  renderMarkdownToHtml,
  renderMarkdownToPlainText,
  slugify,
} from '../src/shared/markdown';

describe('markdown engine', () => {
  it('renders GFM tables, lists, and fenced code blocks with copy button and highlight.js', () => {
    const md = [
      '## Code & Table',
      '',
      '| Name | Value |',
      '| --- | ---: |',
      '| alpha | 42 |',
      '',
      '```ts',
      'const greeting: string = "hello";',
      '```',
    ].join('\n');

    const html = renderMarkdownToHtml(md);
    expect(html).toContain('<div class="nb-table-wrap"><table>');
    expect(html).toContain('<td>alpha</td>');
    expect(html).toContain('<div class="nb-code-wrap">');
    expect(html).toContain('<div class="nb-code-header"><span>ts</span><button class="nb-copy-code" type="button">Copy</button></div>');
    expect(html).toContain('<code class="hljs language-ts">');
    expect(html).toContain('hljs-keyword');
  });

  it('renders bidirectional footnotes and ignores [^id] inside code blocks', () => {
    const md = [
      'A claim with a footnote[^1] and code `[^ignored]`.',
      '',
      '[^1]: The supporting *source*.',
    ].join('\n');

    const html = renderMarkdownToHtml(md);
    expect(html).toContain('<sup id="fnref-1" class="nb-fnref"><a href="#fn-1">[1]</a></sup>');
    expect(html).toContain('<code>[^ignored]</code>');
    expect(html).toContain('<section class="nb-footnotes"><ol>');
    expect(html).toContain('<li id="fn-1">The supporting <em>source</em>. <a href="#fnref-1" class="nb-fn-back"');
  });

  it('renders custom directives: pullquote, callout, subscribe, gallery, and embed', () => {
    const md = [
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
      ':::embed{url="https://bsky.app/profile/njorda.net" title="Bluesky Profile"}',
      ':::',
    ].join('\n');

    const html = renderMarkdownToHtml(md);
    expect(html).toContain('<blockquote class="nb-pullquote"><p>Keep writing until the idea is clear.</p>');
    expect(html).toContain('<aside class="nb-callout nb-callout--warning"><div class="nb-callout-title">Heads up</div>');
    expect(html).toContain('<strong>backups</strong>');
    expect(html).toContain('<div class="nb-inline-subscribe" data-subscribe-widget data-heading="Join the list" data-body="Weekly notes">');
    expect(html).toContain('<div class="nb-gallery nb-gallery--cols-3">');
    expect(html).toContain('<figure class="nb-figure"><img src="/media/a.jpg" alt="First" loading="lazy"><figcaption>Caption A</figcaption></figure>');
    expect(html).toContain('src="https://www.youtube-nocookie.com/embed/tDmjz6HB-yw"');
    expect(html).toContain('<div class="nb-embed-card"><a href="https://bsky.app/profile/njorda.net"');
  });

  it('wraps standalone markdown images into figure.nb-figure without wrapping p', () => {
    const html = renderMarkdownToHtml('![Desk setup](/media/desk.jpg "Morning light")');
    expect(html).toBe(
      '<figure class="nb-figure"><img src="/media/desk.jpg" alt="Desk setup" loading="lazy"><figcaption>Morning light</figcaption></figure>'
    );
  });

  it('sanitizes XSS payloads (<script>, onerror=, javascript: URLs, raw <iframe>)', () => {
    const md = [
      '<script>alert("xss")</script>',
      '<img src="https://example.com/a.jpg" onerror="alert(1)">',
      '<iframe src="https://evil.example/frame"></iframe>',
      '[bad link](javascript:alert(1))',
      '![bad img](data:text/html,<script>alert(1)</script>)',
    ].join('\n\n');

    const html = renderMarkdownToHtml(md);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('<iframe');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('data:text/html');
    expect(html).toContain('bad link');
  });

  it('renders email-safe HTML with absolute URLs, YouTube card, no subscribe widget, and footnotes', () => {
    const md = [
      'Look at this photo[^1]:',
      '',
      '![Desk](/media/desk.jpg "Desk caption")',
      '',
      ':::subscribe{heading="Ignored in email"}',
      ':::',
      '',
      ':::embed{url="https://youtu.be/tDmjz6HB-yw" title="Pocket Notebook"}',
      ':::',
      '',
      '[^1]: Shot on Fuji.',
    ].join('\n');

    const html = renderMarkdownForEmail(md, 'https://njorda.net');
    expect(html).toContain('src="https://njorda.net/media/desk.jpg"');
    expect(html).not.toContain('data-subscribe-widget');
    expect(html).not.toContain('<iframe');
    expect(html).toContain('https://i.ytimg.com/vi/tDmjz6HB-yw/hqdefault.jpg');
    expect(html).toContain('https://www.youtube.com/watch?v=tDmjz6HB-yw');
    expect(html).toContain('id="fn-1"');
    expect(html).toContain('Shot on Fuji.');
  });

  it('extracts plain text, word stats, excerpts, slugs, and UTC date parts', () => {
    const md = '# Heading\n\nThis is a [link](https://example.com) with **bold** words.';
    expect(renderMarkdownToPlainText(md)).toBe('Heading This is a link with bold words.');

    const words = Array.from({ length: 450 }, () => 'word').join(' ');
    expect(computeWordStats(words)).toEqual({ wordCount: 450, readingTimeMin: 2 });
    expect(computeWordStats('')).toEqual({ wordCount: 0, readingTimeMin: 1 });

    expect(extractExcerpt(md, 'Custom subtitle', 100)).toBe('Custom subtitle');
    expect(extractExcerpt(md, '', 25)).toBe('Heading This is a link…');

    expect(slugify('Café & Code: Part 2!')).toBe('cafe-code-part-2');
    expect(slugify('   ')).toBe('post');

    expect(formatDateParts('2026-02-27T01:24:52.645Z')).toEqual({
      pub_year: '2026',
      pub_month: '02',
      pub_day: '27',
    });
  });
});
