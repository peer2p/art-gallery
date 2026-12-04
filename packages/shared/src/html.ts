/**
 * Sanitizes authored HTML fragments (e.g. artwork descriptions, gallerist introduction, imprint,
 * and artist biographies) by removing dangerous tags, inline event handlers, and scriptable URLs.
 */
export function sanitizeHtml(input: string): string {
  if (!input) return '';
  return input
    .replace(/<\s*(script|style|iframe|object|embed|form|link|meta|base)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|style|iframe|object|embed|form|link|meta|base)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^"']*\2/gi, '$1="#"');
}

const HTML_TAG_PATTERN = /<\/?[a-z][a-z0-9-]*(?:\s[^>]*)?>/i;

function escapePlainText(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

/**
 * Normalizes an authored description or rich-text value into sanitized HTML.
 * Preserves existing HTML markup while gracefully wrapping legacy plain-text paragraphs in `<p>` tags.
 */
export function formatRichTextHtml(input: string): string {
  const trimmed = (input || '').trim();
  if (!trimmed) return '';
  if (HTML_TAG_PATTERN.test(trimmed)) {
    return sanitizeHtml(trimmed).trim();
  }
  const paragraphs = trimmed
    .split(/\r?\n\s*\r?\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return paragraphs
    .map((p) => `<p>${escapePlainText(p).replace(/\r?\n/g, '<br>')}</p>`)
    .join('');
}

/**
 * Extracts normalized plain text from an HTML fragment (e.g. for measuring visible text length).
 */
export function stripHtmlTags(input: string): string {
  if (!input) return '';
  return input
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|\u00a0/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
