import { describe, expect, it } from 'vitest';
import type { ResolvedPlacement } from '../types.js';
import {
  clampArtworkPosition,
  computeArtworkPixelMetrics,
  computeWallWidthFromReference,
  ROOM_PRESETS,
} from './RoomStagingCanvas.js';

function makePlacement(withFrame = true): ResolvedPlacement {
  return {
    id: 'pl-1',
    exhibitionId: 'ex-1',
    artworkId: 'art-1',
    placementType: 'wall',
    position: { x: 0, y: 1.5, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scaleOverride: 1,
    surfaceMeshName: null,
    spotlightConfig: null,
    tourOrder: 1,
    curatorialNote: null,
    artwork: {
      id: 'art-1',
      artistId: 'artist-1',
      title: 'Composition IV',
      slug: 'composition-iv',
      kind: 'painting',
      description: '',
      year: '2026',
      medium: 'Acrylic',
      edition: null,
      tags: [],
      widthCm: 100,
      heightCm: 50,
      depthCm: 3,
      primaryAssetUrl: null,
      galleryAssetUrls: [],
      saleStatus: 'for_sale',
      priceCents: 150000,
      currency: 'EUR',
      showPrice: true,
      externalBuyUrl: null,
      inquiryEnabled: true,
      likesCount: 0,
    },
    artist: null,
    frame: withFrame
      ? {
          id: 'fr-1',
          name: 'Black Frame',
          type: 'procedural',
          profileShape: 'flat',
          profileWidthCm: 5,
          profileDepthCm: 4,
          rabbetDepthCm: 1,
          matboardWidthCm: 10,
          matboardColor: '#ffffff',
          hasGlass: false,
          materialConfig: {
            albedoColor: '#111111',
            roughness: 0.5,
            metallic: 0,
            uvScale: 1,
          },
        }
      : null,
    pedestal: null,
  };
}

describe('RoomStagingCanvas math helpers', () => {
  it('computes true-to-scale pixel metrics including matboard and frame', () => {
    const metrics = computeArtworkPixelMetrics(makePlacement(true), 1500, 300);
    // 1500 px / 300 cm = 5 px/cm
    expect(metrics.pixelsPerCm).toBe(5);
    expect(metrics.artWidthPx).toBe(500);
    expect(metrics.artHeightPx).toBe(250);
    expect(metrics.matWidthPx).toBe(50);
    expect(metrics.frameWidthPx).toBe(25);
    // Outer = 500 + (50 + 25) * 2 = 650
    expect(metrics.outerWidthPx).toBe(650);
    // Outer height = 250 + 150 = 400
    expect(metrics.outerHeightPx).toBe(400);
  });

  it('computes wall width from 2-point ruler calibration', () => {
    // A 200 cm sofa spanning 750 px on a 1500 px wide photo => 400 cm total wall width
    const wallWidth = computeWallWidthFromReference(1500, { x: 100, y: 500 }, { x: 850, y: 500 }, 200);
    expect(wallWidth).toBe(400);

    // Rejects degenerate / invalid calibration inputs
    expect(computeWallWidthFromReference(1500, { x: 100, y: 100 }, { x: 101, y: 100 }, 200)).toBeNull();
    expect(computeWallWidthFromReference(1500, { x: 100, y: 100 }, { x: 500, y: 100 }, 0)).toBeNull();
  });

  it('clamps artwork center coordinates inside canvas bounds', () => {
    const clamped = clampArtworkPosition(-0.5, 1.8, 300, 200, 1500, 1000);
    expect(clamped.x).toBeGreaterThanOrEqual(0.1);
    expect(clamped.y).toBeLessThanOrEqual(0.9);
  });

  it('exposes all 4 interior room presets with positive wall widths', () => {
    expect(ROOM_PRESETS.map((p) => p.id)).toEqual(['living', 'loft', 'office', 'gallery']);
    for (const preset of ROOM_PRESETS) {
      expect(preset.wallWidthCm).toBeGreaterThan(200);
    }
  });
});
