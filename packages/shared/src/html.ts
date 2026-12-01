/**
 * Sanitizes admin-authored HTML fragments (e.g. gallerist introduction and imprint)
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
