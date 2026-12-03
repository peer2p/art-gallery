export const ARTIST_SECTION_IDS = ['dashboard', 'artworks', 'sales', 'profile'] as const;

export type ArtistSectionId = (typeof ARTIST_SECTION_IDS)[number];

export const DEFAULT_ARTIST_SECTION: ArtistSectionId = 'dashboard';

export interface ArtistRoute {
  section: ArtistSectionId;
  artworkId: string | null;
}

export interface ParsedArtistRoute {
  route: ArtistRoute;
  canonical: boolean;
}

const SECTION_SET: ReadonlySet<string> = new Set(ARTIST_SECTION_IDS);

export function isArtistSectionId(value: string): value is ArtistSectionId {
  return SECTION_SET.has(value);
}

export function normalizeBasePath(basePath: string): string {
  const trimmed = basePath.trim();
  if (!trimmed || trimmed === '/') return '';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.replace(/\/+$/, '');
}

function safeDecodeSegment(segment: string): string | null {
  try {
    const decoded = decodeURIComponent(segment).trim();
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}

export function buildArtistUrl(route: ArtistRoute, basePath = '/artist'): string {
  const base = normalizeBasePath(basePath);
  let path = `${base}/${route.section}`;

  if (route.section === 'artworks' && route.artworkId) {
    path += `/${encodeURIComponent(route.artworkId)}`;
  }

  return path;
}

export function parseArtistRoute(pathname: string, basePath = '/artist'): ParsedArtistRoute {
  const base = normalizeBasePath(basePath);
  let relativePath = pathname;

  if (base) {
    if (pathname === base || pathname === `${base}/`) {
      relativePath = '';
    } else if (pathname.startsWith(`${base}/`)) {
      relativePath = pathname.slice(base.length + 1);
    } else {
      return {
        route: { section: DEFAULT_ARTIST_SECTION, artworkId: null },
        canonical: false,
      };
    }
  } else {
    relativePath = pathname.replace(/^\/+/, '');
  }

  const rawSegments = relativePath.split('/').filter((segment) => segment.length > 0);
  let section: ArtistSectionId = DEFAULT_ARTIST_SECTION;
  let artworkId: string | null = null;
  let recognized = false;

  if (rawSegments.length === 0) {
    recognized = false;
  } else if (isArtistSectionId(rawSegments[0])) {
    section = rawSegments[0];
    if (rawSegments.length === 1) {
      recognized = true;
    } else if (rawSegments.length === 2 && section === 'artworks') {
      const decodedId = safeDecodeSegment(rawSegments[1]);
      if (decodedId) {
        artworkId = decodedId;
        recognized = true;
      }
    }
  }

  const route: ArtistRoute = { section, artworkId };
  const canonicalUrl = buildArtistUrl(route, basePath);
  const canonical = recognized && pathname === canonicalUrl;

  return { route, canonical };
}

export function artistRoutesEqual(a: ArtistRoute, b: ArtistRoute): boolean {
  return a.section === b.section && a.artworkId === b.artworkId;
}

export function isModifiedNavigationClick(
  event: Pick<MouseEvent, 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'button'>,
): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0;
}
