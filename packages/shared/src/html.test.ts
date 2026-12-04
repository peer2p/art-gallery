import { describe, expect, it } from 'vitest';
import { formatRichTextHtml, sanitizeHtml, stripHtmlTags } from './html.js';

describe('sanitizeHtml', () => {
  it('preserves safe formatting markup', () => {
    const html = '<p>Welcome to <strong>Gallery</strong>. <a href="https://example.com">Visit</a></p>';
    expect(sanitizeHtml(html)).toBe(html);
  });

  it('strips script tags, iframe tags, inline event handlers, and javascript URLs', () => {
    const dirty =
      '<p onclick="alert(1)">Hello</p><script>alert(2)</script><iframe src="https://evil.test"></iframe><a href="javascript:alert(3)">Click</a>';
    const clean = sanitizeHtml(dirty);
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('<iframe');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('javascript:');
    expect(clean).toContain('<p>Hello</p>');
  });
});

describe('stripHtmlTags', () => {
  it('extracts normalized plain text from rich HTML', () => {
    expect(stripHtmlTags('<p>Hello&nbsp;<strong>World</strong>!</p><p><br></p>')).toBe('Hello World !');
  });

  it('returns empty string for empty or tag-only HTML', () => {
    expect(stripHtmlTags('')).toBe('');
    expect(stripHtmlTags('<p><br></p>')).toBe('');
  });
});

describe('formatRichTextHtml', () => {
  it('sanitizes existing HTML markup without altering safe tags', () => {
    expect(formatRichTextHtml('<p>Warm <strong>ochre</strong> tones.</p><script>alert(1)</script>')).toBe(
      '<p>Warm <strong>ochre</strong> tones.</p>',
    );
  });

  it('wraps legacy plain-text paragraphs into <p> elements', () => {
    expect(formatRichTextHtml('First paragraph.\nLine two.\n\nSecond paragraph & notes.')).toBe(
      '<p>First paragraph.<br>Line two.</p><p>Second paragraph &amp; notes.</p>',
    );
  });

  it('returns empty string for blank input', () => {
    expect(formatRichTextHtml('   ')).toBe('');
  });
});
