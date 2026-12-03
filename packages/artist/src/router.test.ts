import { describe, expect, it } from 'vitest';
import {
  artistRoutesEqual,
  buildArtistUrl,
  DEFAULT_ARTIST_SECTION,
  isArtistSectionId,
  isModifiedNavigationClick,
  normalizeBasePath,
  parseArtistRoute,
} from './router.js';

describe('artist portal router', () => {
  it('normalizes base paths', () => {
    expect(normalizeBasePath('/artist/')).toBe('/artist');
    expect(normalizeBasePath('artist/')).toBe('/artist');
    expect(normalizeBasePath('/')).toBe('');
    expect(normalizeBasePath('')).toBe('');
  });

  it('validates known artist section ids', () => {
    expect(isArtistSectionId('dashboard')).toBe(true);
    expect(isArtistSectionId('artworks')).toBe(true);
    expect(isArtistSectionId('sales')).toBe(true);
    expect(isArtistSectionId('profile')).toBe(true);
    expect(isArtistSectionId('unknown')).toBe(false);
  });

  it('builds canonical artist portal URLs', () => {
    expect(buildArtistUrl({ section: 'dashboard', artworkId: null })).toBe('/artist/dashboard');
    expect(buildArtistUrl({ section: 'profile', artworkId: null })).toBe('/artist/profile');
    expect(buildArtistUrl({ section: 'artworks', artworkId: null })).toBe('/artist/artworks');
    expect(buildArtistUrl({ section: 'artworks', artworkId: 'art-123' })).toBe('/artist/artworks/art-123');
    // Non-artwork sections ignore artworkId
    expect(buildArtistUrl({ section: 'profile', artworkId: 'ignored' })).toBe('/artist/profile');
  });

  it('parses canonical routes', () => {
    expect(parseArtistRoute('/artist/dashboard')).toEqual({
      route: { section: 'dashboard', artworkId: null },
      canonical: true,
    });
    expect(parseArtistRoute('/artist/sales')).toEqual({
      route: { section: 'sales', artworkId: null },
      canonical: true,
    });
    expect(parseArtistRoute('/artist/profile')).toEqual({
      route: { section: 'profile', artworkId: null },
      canonical: true,
    });
    expect(parseArtistRoute('/artist/artworks')).toEqual({
      route: { section: 'artworks', artworkId: null },
      canonical: true,
    });
    expect(parseArtistRoute('/artist/artworks/uuid-42')).toEqual({
      route: { section: 'artworks', artworkId: 'uuid-42' },
      canonical: true,
    });
  });

  it('marks root, trailing-slash, and unknown paths as non-canonical with dashboard fallback', () => {
    expect(parseArtistRoute('/artist')).toEqual({
      route: { section: DEFAULT_ARTIST_SECTION, artworkId: null },
      canonical: false,
    });
    expect(parseArtistRoute('/artist/')).toEqual({
      route: { section: DEFAULT_ARTIST_SECTION, artworkId: null },
      canonical: false,
    });
    expect(parseArtistRoute('/artist/profile/')).toEqual({
      route: { section: 'profile', artworkId: null },
      canonical: false,
    });
    expect(parseArtistRoute('/artist/nonexistent')).toEqual({
      route: { section: DEFAULT_ARTIST_SECTION, artworkId: null },
      canonical: false,
    });
    expect(parseArtistRoute('/other/path')).toEqual({
      route: { section: DEFAULT_ARTIST_SECTION, artworkId: null },
      canonical: false,
    });
  });

  it('compares routes for equality', () => {
    expect(
      artistRoutesEqual(
        { section: 'artworks', artworkId: 'a1' },
        { section: 'artworks', artworkId: 'a1' },
      ),
    ).toBe(true);
    expect(
      artistRoutesEqual(
        { section: 'artworks', artworkId: 'a1' },
        { section: 'artworks', artworkId: 'a2' },
      ),
    ).toBe(false);
    expect(
      artistRoutesEqual(
        { section: 'dashboard', artworkId: null },
        { section: 'profile', artworkId: null },
      ),
    ).toBe(false);
  });

  it('detects modified clicks for opening links in new tabs', () => {
    expect(
      isModifiedNavigationClick({ metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, button: 0 }),
    ).toBe(false);
    expect(
      isModifiedNavigationClick({ metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, button: 0 }),
    ).toBe(true);
    expect(
      isModifiedNavigationClick({ metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, button: 1 }),
    ).toBe(true);
  });
});
