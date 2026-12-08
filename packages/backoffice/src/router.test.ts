import { describe, expect, it } from 'vitest';
import { createTranslator, type TranslationKey } from '@art-gallery/shared';
import {
  buildBackofficeUrl,
  DEFAULT_SECTION,
  DEFAULT_SORT_BY,
  DEFAULT_SORT_DIR,
  isModifiedNavigationClick,
  normalizeBasePath,
  parseBackofficeRoute,
  resolveEditorBackRoute,
  routesEqual,
  SECTION_IDS,
} from './router.js';

describe('@art-gallery/backoffice HTML5 router', () => {
  it('normalizes base paths consistently', () => {
    expect(normalizeBasePath('/backoffice/')).toBe('/backoffice');
    expect(normalizeBasePath('backoffice///')).toBe('/backoffice');
    expect(normalizeBasePath('/')).toBe('');
    expect(normalizeBasePath('')).toBe('');
  });

  it('defaults root /backoffice and /backoffice/ to exhibitions as non-canonical', () => {
    for (const path of ['/backoffice', '/backoffice/', '/unknown']) {
      const parsed = parseBackofficeRoute(path);
      expect(parsed.route).toEqual({
        section: DEFAULT_SECTION,
        entityId: null,
        view: 'list',
      });
      expect(parsed.canonical).toBe(false);
    }
  });

  it('parses and builds canonical URLs for every navigation section', () => {
    for (const section of SECTION_IDS) {
      const url = buildBackofficeUrl({ section, entityId: null, view: 'list' });
      expect(url).toBe(`/backoffice/${section}`);

      const parsed = parseBackofficeRoute(url);
      expect(parsed.canonical).toBe(true);
      expect(parsed.route).toEqual({ section, entityId: null, view: 'list' });
    }
  });

  it('parses and builds entity detail routes', () => {
    const id = '11111111-2222-4333-8444-555555555555';
    const url = buildBackofficeUrl({ section: 'artworks', entityId: id, view: 'list' });
    expect(url).toBe(`/backoffice/artworks/${id}`);

    const parsed = parseBackofficeRoute(url);
    expect(parsed.canonical).toBe(true);
    expect(parsed.route).toEqual({
      section: 'artworks',
      entityId: id,
      view: 'list',
    });
  });

  it('marks trailing slash on valid route as non-canonical while preserving route target', () => {
    const parsed = parseBackofficeRoute('/backoffice/artists/');
    expect(parsed.canonical).toBe(false);
    expect(parsed.route).toEqual({
      section: 'artists',
      entityId: null,
      view: 'list',
    });
  });

  it('parses and builds exhibition 3D editor routes', () => {
    const id = 'ex-42';
    const url = buildBackofficeUrl({ section: 'exhibitions', entityId: id, view: 'editor3d' });
    expect(url).toBe('/backoffice/exhibitions/ex-42/editor');

    const parsed = parseBackofficeRoute(url);
    expect(parsed.canonical).toBe(true);
    expect(parsed.route).toEqual({
      section: 'exhibitions',
      entityId: id,
      view: 'editor3d',
    });
  });

  it('parses and builds gallery 3D decoration editor routes', () => {
    const id = 'gal-99';
    const url = buildBackofficeUrl({ section: 'galleries', entityId: id, view: 'editor3d' });
    expect(url).toBe('/backoffice/galleries/gal-99/editor');

    const parsed = parseBackofficeRoute(url);
    expect(parsed.canonical).toBe(true);
    expect(parsed.route).toEqual({
      section: 'galleries',
      entityId: id,
      view: 'editor3d',
    });
  });

  it('parses and builds gallery and exhibition 3D editor routes with returnToForm flag', () => {
    for (const [section, id] of [
      ['galleries', 'gal-99'],
      ['exhibitions', 'ex-42'],
    ] as const) {
      const url = buildBackofficeUrl({
        section,
        entityId: id,
        view: 'editor3d',
        returnToForm: true,
      });
      expect(url).toBe(`/backoffice/${section}/${id}/editor?returnTo=form`);

      const [pathname, query] = url.split('?');
      const parsed = parseBackofficeRoute(pathname, `?${query}`);
      expect(parsed.canonical).toBe(true);
      expect(parsed.route).toEqual({
        section,
        entityId: id,
        view: 'editor3d',
        returnToForm: true,
      });
    }

    // Ignores returnTo=form on list routes
    const listParsed = parseBackofficeRoute('/backoffice/galleries/gal-99', '?returnTo=form');
    expect(listParsed.canonical).toBe(false);
    expect(listParsed.route).toEqual({
      section: 'galleries',
      entityId: 'gal-99',
      view: 'list',
    });
  });

  it('resolves editor back route to the entity form when returnToForm is true and list otherwise', () => {
    expect(resolveEditorBackRoute('galleries', 'gal-42', true)).toEqual({
      section: 'galleries',
      entityId: 'gal-42',
      view: 'list',
    });
    expect(resolveEditorBackRoute('galleries', 'gal-42', false)).toEqual({
      section: 'galleries',
      entityId: null,
      view: 'list',
    });
    expect(resolveEditorBackRoute('exhibitions', 'ex-7', true)).toEqual({
      section: 'exhibitions',
      entityId: 'ex-7',
      view: 'list',
    });
    expect(resolveEditorBackRoute('exhibitions', 'ex-7', false)).toEqual({
      section: 'exhibitions',
      entityId: null,
      view: 'list',
    });
  });

  it('rejects /editor subroute on unsupported sections and falls back cleanly', () => {
    const parsed = parseBackofficeRoute('/backoffice/artworks/art-1/editor');
    expect(parsed.canonical).toBe(false);
    expect(parsed.route).toEqual({
      section: 'artworks',
      entityId: null,
      view: 'list',
    });
  });

  it('preserves artistId filter on artworks and non-default sort query params', () => {
    const route = {
      section: 'artworks' as const,
      entityId: 'art-9',
      view: 'list' as const,
      artistId: 'artist-7',
      sortBy: 'title',
      sortDir: 'asc' as const,
    };

    const url = buildBackofficeUrl(route);
    expect(url).toBe('/backoffice/artworks/art-9?artistId=artist-7&sortBy=title&sortDir=asc');

    const [pathname, query] = url.split('?');
    const parsed = parseBackofficeRoute(pathname, `?${query}`);
    expect(parsed.canonical).toBe(true);
    expect(parsed.route).toEqual(route);
  });

  it('omits default sort params and ignores artistId outside artworks', () => {
    const built = buildBackofficeUrl({
      section: 'galleries',
      entityId: null,
      view: 'list',
      artistId: 'should-be-ignored',
      sortBy: DEFAULT_SORT_BY,
      sortDir: DEFAULT_SORT_DIR,
    });
    expect(built).toBe('/backoffice/galleries');

    const parsed = parseBackofficeRoute('/backoffice/galleries', '?artistId=ignored&sortBy=createdAt&sortDir=desc');
    expect(parsed.canonical).toBe(false);
    expect(parsed.route).toEqual({
      section: 'galleries',
      entityId: null,
      view: 'list',
    });
  });

  it('compares routes accurately with routesEqual', () => {
    expect(
      routesEqual(
        { section: 'exhibitions', entityId: null, view: 'list' },
        { section: 'exhibitions', entityId: null, view: 'list', sortBy: 'createdAt', sortDir: 'desc' },
      ),
    ).toBe(true);
    expect(
      routesEqual(
        { section: 'exhibitions', entityId: '1', view: 'list' },
        { section: 'exhibitions', entityId: '1', view: 'editor3d' },
      ),
    ).toBe(false);
    expect(
      routesEqual(
        { section: 'galleries', entityId: 'gal-1', view: 'editor3d' },
        { section: 'galleries', entityId: 'gal-1', view: 'editor3d', returnToForm: true },
      ),
    ).toBe(false);
    expect(
      routesEqual(
        { section: 'galleries', entityId: 'gal-1', view: 'editor3d', returnToForm: false },
        { section: 'galleries', entityId: 'gal-1', view: 'editor3d' },
      ),
    ).toBe(true);
  });

  it('detects modified clicks so opening links in a new tab works natively', () => {
    expect(isModifiedNavigationClick({ metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, button: 0 })).toBe(false);
    expect(isModifiedNavigationClick({ metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, button: 0 })).toBe(true);
    expect(isModifiedNavigationClick({ metaKey: false, ctrlKey: true, shiftKey: false, altKey: false, button: 0 })).toBe(true);
    expect(isModifiedNavigationClick({ metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, button: 1 })).toBe(true);
  });

  it('has a descriptive tooltip translation for every backoffice navigation section in en and de', () => {
    for (const locale of ['en', 'de'] as const) {
      const t = createTranslator(locale);
      for (const section of SECTION_IDS) {
        const label = t(`backoffice.nav.${section}` as TranslationKey);
        const tooltip = t(`backoffice.navTooltip.${section}` as TranslationKey);
        expect(tooltip.length).toBeGreaterThan(label.length);
        expect(tooltip).not.toBe(label);
      }
    }
  });
});
