import { describe, expect, it } from 'vitest';
import { computeArtistProfileCompleteness, evaluateArtworkUploadQuality } from './artistHelpers.js';

describe('evaluateArtworkUploadQuality', () => {
  it('returns no warnings for high-resolution image matching physical aspect ratio', () => {
    const result = evaluateArtworkUploadQuality({
      widthPx: 2400,
      heightPx: 1800,
      widthCm: 80,
      heightCm: 60,
    });
    expect(result.warnings).toEqual([]);
    expect(result.effectiveDpi).toBeGreaterThanOrEqual(70);
    expect(result.aspectRatioDiffPercent).toBe(0);
  });

  it('warns on low resolution for large physical dimensions', () => {
    const result = evaluateArtworkUploadQuality({
      widthPx: 600,
      heightPx: 450,
      widthCm: 120,
      heightCm: 90,
    });
    expect(result.warnings).toContain('low_resolution');
    expect(result.warnings).not.toContain('aspect_ratio_mismatch');
  });

  it('warns on aspect ratio mismatch between photo and cm dimensions', () => {
    const result = evaluateArtworkUploadQuality({
      widthPx: 2400,
      heightPx: 1800,
      widthCm: 100,
      heightCm: 100,
    });
    expect(result.warnings).toContain('aspect_ratio_mismatch');
    expect(result.aspectRatioDiffPercent).toBeGreaterThanOrEqual(20);
  });
});

describe('computeArtistProfileCompleteness', () => {
  it('computes 0% when all fields are empty and no artworks exist', () => {
    const res = computeArtistProfileCompleteness({ artworkCount: 0 });
    expect(res.percent).toBe(0);
    expect(res.completedCount).toBe(0);
    expect(res.totalCount).toBe(5);
  });

  it('computes 100% when all profile items and at least one artwork are present', () => {
    const res = computeArtistProfileCompleteness({
      avatarAssetId: '00000000-0000-0000-0000-000000000001',
      shortBio: 'Contemporary painter based in Berlin.',
      bio: 'Born in 1985, studied fine arts in Leipzig and exhibits internationally.',
      website: 'https://artist.example.com',
      artworkCount: 3,
    });
    expect(res.percent).toBe(100);
    expect(res.completedCount).toBe(5);
  });

  it('measures visible plain text length when shortBio and bio contain HTML markup', () => {
    const tooShortHtml = computeArtistProfileCompleteness({
      shortBio: '<p><strong>Hi</strong></p>',
      bio: '<p><em>Short statement</em></p>',
      artworkCount: 0,
    });
    expect(tooShortHtml.items.find((i) => i.key === 'shortBio')?.completed).toBe(false);
    expect(tooShortHtml.items.find((i) => i.key === 'bio')?.completed).toBe(false);

    const richHtml = computeArtistProfileCompleteness({
      shortBio: '<p>Painter based in <strong>Vienna</strong>.</p>',
      bio: '<p>Born in 1985, studied fine arts in <em>Leipzig</em> and exhibits internationally.</p>',
      artworkCount: 0,
    });
    expect(richHtml.items.find((i) => i.key === 'shortBio')?.completed).toBe(true);
    expect(richHtml.items.find((i) => i.key === 'bio')?.completed).toBe(true);
  });
});
