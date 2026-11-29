/**
 * Strips any directory prefix and the final file extension from a filename.
 * Preserves dotfiles (e.g. `.gitignore`) and names without an extension.
 */
export function stripFileExtension(filename: string): string {
  const base = filename.split(/[\\/]/).pop()?.trim() ?? '';
  const lastDot = base.lastIndexOf('.');
  if (lastDot <= 0) return base;
  return base.slice(0, lastDot).trim();
}

/**
 * Derives a URL-safe lowercase slug (matching `slugSchema`) from an artwork title.
 */
export function toArtworkSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}
