import { describe, expect, it } from 'vitest';
import { buildArtworkDeepLink, buildShareUrls } from './ShareDialog.js';

describe('ShareDialog helpers', () => {
  it('builds encoded social share URLs', () => {
    const urls = buildShareUrls('https://gallery.example/summer-2026', 'Summer 2026');
    expect(urls.email).toContain('mailto:?subject=Summer%202026');
    expect(urls.whatsapp).toContain('https://wa.me/?text=');
    expect(urls.linkedin).toContain('https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fgallery.example%2Fsummer-2026');
    expect(urls.x).toContain('https://twitter.com/intent/tweet?text=Summer%202026');
  });

  it('builds artwork deep link with trimmed origin', () => {
    expect(buildArtworkDeepLink('https://gallery.example/', 'summer-2026', 'blue-horizon')).toBe(
      'https://gallery.example/summer-2026?artwork=blue-horizon',
    );
  });
});
