import { describe, expect, it } from 'vitest';
import { getGalleryUrl } from './urls.js';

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
});
