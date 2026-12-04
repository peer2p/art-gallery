import { describe, expect, it } from 'vitest';
import {
  createArtworkSchema,
  createExhibitionSchema,
  createFrameSchema,
  createGalleryDecorationPlacementSchema,
  createGalleristSchema,
  createGallerySchema,
  proceduralGalleryConfigSchema,
  updateGalleryDecorationPlacementSchema,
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

  it('validates gallery decoration placement creation and partial updates', () => {
    const parsed = createGalleryDecorationPlacementSchema.parse({
      galleryId: '11111111-1111-4111-8111-111111111111',
      decorationId: '22222222-2222-4222-8222-222222222222',
      position: { x: 1.5, y: 0, z: -2.25 },
    });

    expect(parsed.rotation).toEqual({ x: 0, y: 0, z: 0 });
    expect(parsed.scaleOverride).toBe(1);

    const patch = updateGalleryDecorationPlacementSchema.parse({
      rotation: { x: 0, y: 1.5708, z: 0 },
    });
    expect(patch.rotation).toEqual({ x: 0, y: 1.5708, z: 0 });
    expect(patch.galleryId).toBeUndefined();

    expect(() =>
      createGalleryDecorationPlacementSchema.parse({
        galleryId: 'not-a-uuid',
        decorationId: '22222222-2222-4222-8222-222222222222',
        position: { x: 0, y: 0, z: 0 },
      }),
    ).toThrow();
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

  it('validates an exhibition with default theme and guided tour scene config', () => {
    const parsed = createExhibitionSchema.parse({
      galleryId: '33333333-3333-4333-8333-333333333333',
      slug: 'summer-2026',
      title: 'Summer 2026',
    });

    expect(parsed.status).toBe('draft');
    expect(parsed.themeConfig.primaryColor).toBe('#111111');
    expect(parsed.themeConfig.surfaceColor).toBe('#ffffff');
    expect(parsed.themeConfig.buttonColor).toBe('#e4e4e7');
    expect(parsed.themeConfig.buttonTextColor).toBe('#18181b');
    expect(parsed.sceneConfig.guidedTourEnabled).toBe(true);
    expect(parsed.sceneConfig.autostartTour).toBe(false);
    expect(parsed.sceneConfig.guidedTourSpeed).toBe(1.2);
    expect(parsed.sceneConfig.guidedTourDwellSeconds).toBe(5);
    expect(parsed.sceneConfig.tourOrderMode).toBe('room_clockwise');
  });

  it('accepts all valid tourOrderMode strategies and rejects unknown modes', () => {
    for (const mode of ['room_clockwise', 'room_counterclockwise', 'nearest_neighbor', 'manual'] as const) {
      const parsed = createExhibitionSchema.parse({
        galleryId: '33333333-3333-4333-8333-333333333333',
        slug: `mode-${mode.replace(/_/g, '-')}`,
        title: `Mode ${mode}`,
        sceneConfig: { tourOrderMode: mode },
      });
      expect(parsed.sceneConfig.tourOrderMode).toBe(mode);
    }

    expect(() =>
      createExhibitionSchema.parse({
        galleryId: '33333333-3333-4333-8333-333333333333',
        slug: 'bad-order-mode',
        title: 'Bad Order Mode',
        sceneConfig: { tourOrderMode: 'random_walk' },
      }),
    ).toThrow();
  });

  it('accepts custom guided tour speed (including 0 to disable) and dwell time, rejecting out-of-range values', () => {
    const disabled = createExhibitionSchema.parse({
      galleryId: '33333333-3333-4333-8333-333333333333',
      slug: 'no-tour',
      title: 'No Tour',
      sceneConfig: { guidedTourSpeed: 0, guidedTourDwellSeconds: 8.5 },
    });
    expect(disabled.sceneConfig.guidedTourSpeed).toBe(0);
    expect(disabled.sceneConfig.guidedTourDwellSeconds).toBe(8.5);

    const autostart = createExhibitionSchema.parse({
      galleryId: '33333333-3333-4333-8333-333333333333',
      slug: 'autostart-tour',
      title: 'Autostart Tour',
      sceneConfig: { autostartTour: true },
    });
    expect(autostart.sceneConfig.autostartTour).toBe(true);

    expect(() =>
      createExhibitionSchema.parse({
        galleryId: '33333333-3333-4333-8333-333333333333',
        slug: 'bad-autostart',
        title: 'Bad Autostart',
        sceneConfig: { autostartTour: 'yes' },
      }),
    ).toThrow();

    expect(() =>
      createExhibitionSchema.parse({
        galleryId: '33333333-3333-4333-8333-333333333333',
        slug: 'bad-speed',
        title: 'Bad Speed',
        sceneConfig: { guidedTourSpeed: -1 },
      }),
    ).toThrow();

    expect(() =>
      createExhibitionSchema.parse({
        galleryId: '33333333-3333-4333-8333-333333333333',
        slug: 'bad-dwell',
        title: 'Bad Dwell',
        sceneConfig: { guidedTourDwellSeconds: 999 },
      }),
    ).toThrow();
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

  it('validates a gallerist profile with HTML content and homepage theme defaults', () => {
    const parsed = createGalleristSchema.parse({
      title: 'Galerie Nord',
      introHtml: '<p>Welcome</p>',
      imprintHtml: '<p>Imprint</p>',
      contactEmail: 'info@example.com',
    });

    expect(parsed.title).toBe('Galerie Nord');
    expect(parsed.isActive).toBe(true);
    expect(parsed.themeConfig.backgroundColor).toBe('#faf9f6');
    expect(parsed.themeConfig.surfaceColor).toBe('#ffffff');
    expect(parsed.seoConfig.indexingEnabled).toBe(true);
    expect(parsed.seoConfig.socialLinks).toEqual([]);
  });

  it('validates gallerist and exhibition SEO configurations', () => {
    const gallerist = createGalleristSchema.parse({
      title: 'Atelier Nord',
      seoConfig: {
        metaTitle: 'Atelier Nord — Contemporary Art',
        metaDescription: 'Virtual 3D exhibitions in Hamburg.',
        titleTemplate: '%s | Atelier Nord',
        ogImageAssetId: '44444444-4444-4444-8444-444444444444',
        indexingEnabled: false,
        socialLinks: ['https://instagram.com/ateliernord'],
        twitterHandle: '@ateliernord',
      },
    });
    expect(gallerist.seoConfig.indexingEnabled).toBe(false);
    expect(gallerist.seoConfig.titleTemplate).toBe('%s | Atelier Nord');
    expect(gallerist.seoConfig.socialLinks).toEqual(['https://instagram.com/ateliernord']);

    const exhibition = createExhibitionSchema.parse({
      galleryId: '33333333-3333-4333-8333-333333333333',
      slug: 'light-and-form',
      title: 'Light & Form',
      seoConfig: {
        metaTitle: 'Light & Form 3D Show',
        metaDescription: 'Curated group show.',
        noIndex: true,
      },
    });
    expect(exhibition.seoConfig.noIndex).toBe(true);
    expect(exhibition.seoConfig.metaTitle).toBe('Light & Form 3D Show');
  });

  it('validates exhibition ambient audio playlist and volume bounds', () => {
    const parsed = createExhibitionSchema.parse({
      galleryId: '33333333-3333-4333-8333-333333333333',
      slug: 'sound-show',
      title: 'Sound Show',
      sceneConfig: {
        ambientAudioVolume: 0.65,
        ambientAudioPlaylist: [
          { assetId: '44444444-4444-4444-8444-444444444444', title: 'Opening Theme' },
          { assetId: '55555555-5555-4555-8555-555555555555', title: 'Ambient Loop' },
        ],
      },
    });

    expect(parsed.sceneConfig.ambientAudioVolume).toBe(0.65);
    expect(parsed.sceneConfig.ambientAudioPlaylist).toHaveLength(2);
    expect(parsed.sceneConfig.ambientAudioPlaylist[0].title).toBe('Opening Theme');

    const withDefaults = createExhibitionSchema.parse({
      galleryId: '33333333-3333-4333-8333-333333333333',
      slug: 'quiet-show',
      title: 'Quiet Show',
    });
    expect(withDefaults.sceneConfig.ambientAudioPlaylist).toEqual([]);
    expect(withDefaults.sceneConfig.ambientAudioVolume).toBe(0.35);

    expect(() =>
      createExhibitionSchema.parse({
        galleryId: '33333333-3333-4333-8333-333333333333',
        slug: 'too-loud',
        title: 'Too Loud',
        sceneConfig: { ambientAudioVolume: 1.5 },
      }),
    ).toThrow();

    expect(() =>
      createExhibitionSchema.parse({
        galleryId: '33333333-3333-4333-8333-333333333333',
        slug: 'empty-track-title',
        title: 'Empty Track Title',
        sceneConfig: {
          ambientAudioPlaylist: [
            { assetId: '44444444-4444-4444-8444-444444444444', title: '   ' },
          ],
        },
      }),
    ).toThrow();
  });
});
