/**
 * Sanitizes authored HTML fragments (e.g. gallerist introduction, imprint, and artist biographies)
 * by removing dangerous tags, inline event handlers, and scriptable URLs.
 */
export function sanitizeHtml(input: string): string {
  if (!input) return '';
  return input
    .replace(/<\s*(script|style|iframe|object|embed|form|link|meta|base)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|style|iframe|object|embed|form|link|meta|base)\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript|data\s*:\s*text\/html)[^"']*\2/gi, '$1="#"');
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
