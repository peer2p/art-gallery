import { describe, expect, it } from 'vitest';
import {
  createArtworkSchema,
  createExhibitionSchema,
  createFrameSchema,
  createGallerySchema,
  proceduralGalleryConfigSchema,
} from './schemas.js';
import { GALLERY_ARCHITECTURAL_PRESETS, getGalleryArchitecturalPreset } from './galleryPresets.js';

describe('@art-gallery/shared schemas', () => {
  it('validates a procedural gallery with defaults', () => {
    const parsed = createGallerySchema.parse({
      name: 'White Cube',
      slug: 'white-cube',
    });

    expect(parsed.modelType).toBe('procedural');
    expect(parsed.modelMetadata.wallMeshPrefix).toBe('wall_');
  });

  it('rejects invalid slugs', () => {
    expect(() =>
      createGallerySchema.parse({
        name: 'Bad Slug',
        slug: 'Has Spaces!',
      }),
    ).toThrow();
  });

  it('validates a 3D frame with procedural profile defaults', () => {
    const parsed = createFrameSchema.parse({
      name: 'Oak 3cm',
    });

    expect(parsed.type).toBe('procedural');
    expect(parsed.profileWidthCm).toBe(3);
    expect(parsed.matboardWidthCm).toBe(0);
  });

  it('validates an artwork with physical dimensions and sale status', () => {
    const parsed = createArtworkSchema.parse({
      artistId: '11111111-1111-4111-8111-111111111111',
      title: 'Sunset Study',
      slug: 'sunset-study',
      widthCm: 80,
      heightCm: 120,
      primaryAssetId: '22222222-2222-4222-8222-222222222222',
      saleStatus: 'for_sale',
      priceCents: 145000,
    });

    expect(parsed.depthCm).toBe(3);
    expect(parsed.cornerRadiusMm).toBe(3);
    expect(parsed.canvasColor).toBe('#e6e2d8');
    expect(parsed.currency).toBe('EUR');
    expect(parsed.showPrice).toBe(true);
    expect(parsed.editionSize).toBe(1);
  });

  it('validates custom medium and multi-edition artworks (e.g. etching of 100)', () => {
    const parsed = createArtworkSchema.parse({
      artistId: '11111111-1111-4111-8111-111111111111',
      title: 'Copper Plate Study',
      slug: 'copper-plate-study',
      workNumber: 'WVZ-2026-042',
      medium: 'Copperplate Etching on Rag Paper',
      editionSize: 100,
      widthCm: 40,
      heightCm: 50,
      primaryAssetId: '22222222-2222-4222-8222-222222222222',
    });

    expect(parsed.workNumber).toBe('WVZ-2026-042');
    expect(parsed.medium).toBe('Copperplate Etching on Rag Paper');
    expect(parsed.editionSize).toBe(100);

    expect(() =>
      createArtworkSchema.parse({
        artistId: '11111111-1111-4111-8111-111111111111',
        title: 'Invalid Edition',
        slug: 'invalid-edition',
        editionSize: 0,
        widthCm: 40,
        heightCm: 50,
        primaryAssetId: '22222222-2222-4222-8222-222222222222',
      }),
    ).toThrow();
  });

  it('validates an exhibition with default theme config', () => {
    const parsed = createExhibitionSchema.parse({
      galleryId: '33333333-3333-4333-8333-333333333333',
      slug: 'summer-2026',
      title: 'Summer 2026',
    });

    expect(parsed.status).toBe('draft');
    expect(parsed.themeConfig.primaryColor).toBe('#111111');
  });

  it('validates all curated architectural gallery presets against proceduralGalleryConfigSchema', () => {
    expect(GALLERY_ARCHITECTURAL_PRESETS.length).toBeGreaterThanOrEqual(8);
    for (const preset of GALLERY_ARCHITECTURAL_PRESETS) {
      const parsed = proceduralGalleryConfigSchema.parse(preset.config);
      expect(parsed.widthMeters).toBeGreaterThanOrEqual(3);
      expect(getGalleryArchitecturalPreset(preset.id)?.id).toBe(preset.id);
    }
    expect(getGalleryArchitecturalPreset('nonexistent')).toBeUndefined();
  });
});
