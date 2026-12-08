import type { SortDirection } from './api.js';

export const SECTION_IDS = [
  'dashboard',
  'gallerists',
  'exhibitions',
  'galleries',
  'artists',
  'artworks',
  'frames',
  'pedestals',
  'decorations',
  'textures',
  'inquiries',
  'sales',
  'subscribers',
  'users',
  'emailTemplates',
  'settings',
] as const;

export type SectionId = (typeof SECTION_IDS)[number];

export const DEFAULT_SECTION: SectionId = 'exhibitions';
export const DEFAULT_SORT_BY = 'createdAt';
export const DEFAULT_SORT_DIR: SortDirection = 'desc';

export interface BackofficeRoute {
  section: SectionId;
  entityId: string | null;
  view: 'list' | 'editor3d';
  returnToForm?: boolean;
  artistId?: string;
  sortBy?: string;
  sortDir?: SortDirection;
}

export interface ParsedBackofficeRoute {
  route: BackofficeRoute;
  canonical: boolean;
}

const SECTION_SET: ReadonlySet<string> = new Set(SECTION_IDS);

export function isSectionId(value: string): value is SectionId {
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

export function buildBackofficeUrl(route: BackofficeRoute, basePath = '/backoffice'): string {
  const base = normalizeBasePath(basePath);
  let path = `${base}/${route.section}`;

  if (route.entityId) {
    path += `/${encodeURIComponent(route.entityId)}`;
    if ((route.section === 'exhibitions' || route.section === 'galleries') && route.view === 'editor3d') {
      path += '/editor';
    }
  }

  const params = new URLSearchParams();
  if (route.view === 'list') {
    if (route.section === 'artworks' && route.artistId) {
      params.set('artistId', route.artistId);
    }
    const sortBy = route.sortBy;
    const sortDir = route.sortDir;
    if (sortBy && sortDir && !(sortBy === DEFAULT_SORT_BY && sortDir === DEFAULT_SORT_DIR)) {
      params.set('sortBy', sortBy);
      params.set('sortDir', sortDir);
    }
  } else if (
    (route.section === 'galleries' || route.section === 'exhibitions') &&
    route.entityId &&
    route.returnToForm
  ) {
    params.set('returnTo', 'form');
  }

  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

export function parseBackofficeRoute(
  pathname: string,
  search = '',
  basePath = '/backoffice',
): ParsedBackofficeRoute {
  const base = normalizeBasePath(basePath);
  let relativePath = pathname;

  if (base) {
    if (pathname === base || pathname === `${base}/`) {
      relativePath = '';
    } else if (pathname.startsWith(`${base}/`)) {
      relativePath = pathname.slice(base.length + 1);
    } else {
      const fallback: BackofficeRoute = {
        section: DEFAULT_SECTION,
        entityId: null,
        view: 'list',
      };
      return { route: fallback, canonical: false };
    }
  } else {
    relativePath = pathname.replace(/^\/+/, '');
  }

  const rawSegments = relativePath.split('/').filter((segment) => segment.length > 0);
  let section: SectionId = DEFAULT_SECTION;
  let entityId: string | null = null;
  let view: 'list' | 'editor3d' = 'list';
  let recognized = false;

  if (rawSegments.length === 0) {
    recognized = false;
  } else if (isSectionId(rawSegments[0])) {
    section = rawSegments[0];
    if (rawSegments.length === 1) {
      recognized = true;
    } else if (rawSegments.length === 2) {
      const decodedId = safeDecodeSegment(rawSegments[1]);
      if (decodedId) {
        entityId = decodedId;
        recognized = true;
      }
    } else if (
      rawSegments.length === 3 &&
      (section === 'exhibitions' || section === 'galleries') &&
      rawSegments[2] === 'editor'
    ) {
      const decodedId = safeDecodeSegment(rawSegments[1]);
      if (decodedId) {
        entityId = decodedId;
        view = 'editor3d';
        recognized = true;
      }
    }
  }

  const route: BackofficeRoute = { section, entityId, view };

  if (view === 'list' && search) {
    const params = new URLSearchParams(search);
    if (section === 'artworks') {
      const artistId = params.get('artistId')?.trim();
      if (artistId) route.artistId = artistId;
    }
    const sortBy = params.get('sortBy')?.trim();
    const sortDir = params.get('sortDir')?.trim();
    if (sortBy && (sortDir === 'asc' || sortDir === 'desc')) {
      if (!(sortBy === DEFAULT_SORT_BY && sortDir === DEFAULT_SORT_DIR)) {
        route.sortBy = sortBy;
        route.sortDir = sortDir;
      }
    }
  } else if (
    view === 'editor3d' &&
    (section === 'galleries' || section === 'exhibitions') &&
    entityId &&
    search
  ) {
    const params = new URLSearchParams(search);
    if (params.get('returnTo')?.trim() === 'form') {
      route.returnToForm = true;
    }
  }

  const normalizedSearch = search && search !== '?' ? (search.startsWith('?') ? search : `?${search}`) : '';
  const canonicalUrl = buildBackofficeUrl(route, basePath);
  const canonical = recognized && `${pathname}${normalizedSearch}` === canonicalUrl;

  return { route, canonical };
}

export function routesEqual(a: BackofficeRoute, b: BackofficeRoute): boolean {
  return (
    a.section === b.section &&
    a.entityId === b.entityId &&
    a.view === b.view &&
    Boolean(a.returnToForm) === Boolean(b.returnToForm) &&
    (a.artistId ?? '') === (b.artistId ?? '') &&
    (a.sortBy ?? DEFAULT_SORT_BY) === (b.sortBy ?? DEFAULT_SORT_BY) &&
    (a.sortDir ?? DEFAULT_SORT_DIR) === (b.sortDir ?? DEFAULT_SORT_DIR)
  );
}

/**
 * Resolves the backoffice route navigated to when leaving the 3D editor.
 * Returns directly to the entity edit form when opened via "Save & Decorate" / "Save & Hang",
 * otherwise returns to the section list.
 */
export function resolveEditorBackRoute(
  section: 'galleries' | 'exhibitions',
  entityId: string,
  returnToForm: boolean,
): BackofficeRoute {
  return {
    section,
    entityId: returnToForm ? entityId : null,
    view: 'list',
  };
}

export function isModifiedNavigationClick(
  event: Pick<MouseEvent, 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'button'>,
): boolean {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0;
}
