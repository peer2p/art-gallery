export interface LocationLike {
  protocol: string;
  hostname: string;
  port: string;
}

/**
 * Resolves the Gallery root URL.
 * When Backoffice runs standalone on Vite dev port 5174, link directly to Viewer port 5173;
 * when served behind the same host/proxy (e.g. :5173/backoffice/ or production), use "/".
 */
export function getGalleryUrl(loc: LocationLike): string {
  if (loc.port === '5174') {
    return `${loc.protocol}//${loc.hostname}:5173/`;
  }
  return '/';
}

/**
 * Resolves the Artist Portal root URL.
 * When Backoffice runs standalone on Vite dev port 5174, link directly to Artist Portal port 5175;
 * when served behind the same host/proxy (e.g. :5173/backoffice/ or production), use "/artist/".
 */
export function getArtistPortalUrl(loc: LocationLike): string {
  if (loc.port === '5174') {
    return `${loc.protocol}//${loc.hostname}:5175/artist/`;
  }
  return '/artist/';
}

export const ARTIST_PORTAL_WINDOW_NAME = 'art-gallery-artist-portal';
export const GALLERY_WINDOW_NAME = 'art-gallery-viewer';
export const EXHIBITION_VISIT_WINDOW_NAME = 'art-gallery-exhibition';

/**
 * Resolves the public Viewer URL for an exhibition by its slug.
 */
export function getExhibitionVisitUrl(loc: LocationLike, slug: string): string {
  const base = getGalleryUrl(loc);
  const trimmed = slug.trim();
  return trimmed ? `${base}${encodeURIComponent(trimmed)}` : base;
}
