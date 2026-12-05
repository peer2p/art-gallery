import { describe, expect, it } from 'vitest';
import type { ResolvedPlacement } from '../types.js';
import {
  buildArtworkUsda,
  buildUsdzArchive,
  computeCrc32,
  exportPlacementToUsdzBlob,
} from './usdzExporter.js';

function makePlacement(withFrame = true): ResolvedPlacement {
  return {
    id: 'pl-ar-1',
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
      title: 'Blue Horizon',
      slug: 'blue-horizon',
      kind: 'painting',
      description: '',
      year: '2025',
      medium: 'Oil on canvas',
      edition: null,
      tags: [],
      widthCm: 120,
      heightCm: 80,
      depthCm: 4,
      canvasColor: '#f0ece4',
      primaryAssetUrl: null,
      galleryAssetUrls: [],
      saleStatus: 'for_sale',
      priceCents: 240000,
      currency: 'EUR',
      showPrice: true,
      externalBuyUrl: null,
      inquiryEnabled: true,
      likesCount: 3,
      demoPalette: ['#1e3a5f', '#4a90e2', '#e8c547'],
    },
    artist: null,
    frame: withFrame
      ? {
          id: 'fr-1',
          name: 'Gallery Oak',
          type: 'procedural',
          profileShape: 'beveled',
          profileWidthCm: 4,
          profileDepthCm: 5,
          rabbetDepthCm: 1,
          matboardWidthCm: 6,
          matboardColor: '#faf8f2',
          hasGlass: true,
          materialConfig: {
            albedoColor: '#4c3828',
            roughness: 0.55,
            metallic: 0.05,
            uvScale: 1,
          },
        }
      : null,
    pedestal: null,
  };
}

describe('usdzExporter', () => {
  it('computes standard IEEE CRC-32 checksums', () => {
    const bytes = new TextEncoder().encode('123456789');
    expect(computeCrc32(bytes)).toBe(0xcbf43926);
  });

  it('packs USDZ entries with 64-byte aligned payload offsets and uncompressed STORE method', () => {
    const usdaBytes = new TextEncoder().encode('#usda 1.0\n');
    const texBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const archive = buildUsdzArchive([
      { name: 'artwork.usda', data: usdaBytes },
      { name: '0/artwork.png', data: texBytes },
    ]);

    const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
    // First local header at offset 0
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(8, true)).toBe(0); // STORE
    const nameLen1 = view.getUint16(26, true);
    const extraLen1 = view.getUint16(28, true);
    const dataOffset1 = 30 + nameLen1 + extraLen1;
    expect(dataOffset1 % 64).toBe(0);

    // Second local header right after first payload
    const headerOffset2 = dataOffset1 + usdaBytes.length;
    expect(view.getUint32(headerOffset2, true)).toBe(0x04034b50);
    const nameLen2 = view.getUint16(headerOffset2 + 26, true);
    const extraLen2 = view.getUint16(headerOffset2 + 28, true);
    const dataOffset2 = headerOffset2 + 30 + nameLen2 + extraLen2;
    expect(dataOffset2 % 64).toBe(0);
  });

  it('generates true-to-scale USDA geometry with exact metersPerUnit = 1, matboard, and 4 frame bars', () => {
    const usda = buildArtworkUsda(makePlacement(true), '0/artwork.png');
    expect(usda).toContain('metersPerUnit = 1');
    // 120cm x 80cm => half-extents 0.60000 and 0.40000
    expect(usda).toContain('(-0.60000, -0.40000,');
    expect(usda).toContain('(0.60000, 0.40000,');
    expect(usda).toContain('@0/artwork.png@');
    expect(usda).toContain('def Mesh "Matboard"');
    expect(usda).toContain('def Mesh "FrameTop"');
    expect(usda).toContain('def Mesh "FrameBottom"');
    expect(usda).toContain('def Mesh "FrameLeft"');
    expect(usda).toContain('def Mesh "FrameRight"');
  });

  it('omits frame meshes when placement has no frame', () => {
    const usda = buildArtworkUsda(makePlacement(false), '0/artwork.png');
    expect(usda).toContain('def Mesh "ArtworkFront"');
    expect(usda).not.toContain('def Mesh "FrameTop"');
  });

  it('exports a valid model/vnd.usdz+zip Blob', async () => {
    const blob = await exportPlacementToUsdzBlob(makePlacement(true), '');
    expect(blob.type).toBe('model/vnd.usdz+zip');
    expect(blob.size).toBeGreaterThan(256);
  });
});
