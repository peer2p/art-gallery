import { describe, expect, it } from 'vitest';
import {
  ARTIST_PORTAL_WINDOW_NAME,
  EXHIBITION_VISIT_WINDOW_NAME,
  GALLERY_WINDOW_NAME,
  getArtistPortalUrl,
  getExhibitionVisitUrl,
  getGalleryUrl,
} from './urls.js';

describe('@art-gallery/backoffice urls', () => {
  it('points to viewer port 5173 when backoffice runs directly on dev port 5174', () => {
    expect(getGalleryUrl({ protocol: 'http:', hostname: 'localhost', port: '5174' })).toBe(
      'http://localhost:5173/',
    );
  });

  it('uses root path "/" when served via proxy or production host', () => {
    expect(getGalleryUrl({ protocol: 'http:', hostname: 'localhost', port: '5173' })).toBe('/');
    expect(getGalleryUrl({ protocol: 'https:', hostname: 'gallery.example.com', port: '' })).toBe('/');
  });

  it('resolves Artist Portal URL for standalone dev port 5174 and proxied/prod hosts', () => {
    expect(getArtistPortalUrl({ protocol: 'http:', hostname: 'localhost', port: '5174' })).toBe(
      'http://localhost:5175/artist/',
    );
    expect(getArtistPortalUrl({ protocol: 'http:', hostname: 'localhost', port: '5173' })).toBe('/artist/');
    expect(getArtistPortalUrl({ protocol: 'https:', hostname: 'gallery.example.com', port: '' })).toBe('/artist/');
  });

  it('resolves public exhibition visit URLs from slugs across dev and prod hosts', () => {
    expect(
      getExhibitionVisitUrl({ protocol: 'http:', hostname: 'localhost', port: '5174' }, 'summer-show'),
    ).toBe('http://localhost:5173/summer-show');
    expect(
      getExhibitionVisitUrl({ protocol: 'https:', hostname: 'gallery.example.com', port: '' }, 'summer-show'),
    ).toBe('/summer-show');
    expect(
      getExhibitionVisitUrl({ protocol: 'https:', hostname: 'gallery.example.com', port: '' }, '  '),
    ).toBe('/');
    expect(EXHIBITION_VISIT_WINDOW_NAME).toBe('art-gallery-exhibition');
    expect(ARTIST_PORTAL_WINDOW_NAME).toBe('art-gallery-artist-portal');
    expect(GALLERY_WINDOW_NAME).toBe('art-gallery-viewer');
  });
});
