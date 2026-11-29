import { Color3, NullEngine, PBRMaterial, Scene, VertexBuffer } from '@babylonjs/core';
import { createTranslator } from '@art-gallery/shared';
import { describe, expect, it } from 'vitest';
import type { FrameSpec, PedestalSpec, ResolvedPlacement } from '../types.js';
import { formatPrice } from '../ui/dialogUtils.js';
import { renderPlacementInScene } from './ArtworkRenderer.js';
import { buildProceduralFrame } from './FrameBuilder.js';
import { buildProceduralPedestal } from './PedestalBuilder.js';

const TEST_FRAME: FrameSpec = {
  id: 'frame-1',
  name: 'Natural Oak 4cm',
  type: 'procedural',
  profileShape: 'shadow_gap',
  profileWidthCm: 4,
  profileDepthCm: 4.5,
  rabbetDepthCm: 0.8,
  matboardWidthCm: 5,
  matboardColor: '#f7f5ef',
  hasGlass: true,
  materialConfig: { albedoColor: '#7a5938', roughness: 0.55, metallic: 0, uvScale: 1 },
};

const TEST_PEDESTAL: PedestalSpec = {
  id: 'pedestal-1',
  name: 'Museum Pedestal White 95cm',
  type: 'procedural',
  shape: 'box',
  widthCm: 60,
  depthCm: 60,
  heightCm: 95,
  materialConfig: { albedoColor: '#f2f0ec', roughness: 0.78, metallic: 0, uvScale: 1 },
};

const TEST_PAINTING_PLACEMENT: ResolvedPlacement = {
  id: 'placement-1',
  exhibitionId: 'ex-1',
  artworkId: 'art-1',
  placementType: 'wall',
  position: { x: 0, y: 1.85, z: -5 },
  rotation: { x: 0, y: 0, z: 0 },
  scaleOverride: 1,
  surfaceMeshName: 'wall_north',
  spotlightConfig: null,
  tourOrder: 1,
  curatorialNote: null,
  artwork: {
    id: 'art-1',
    artistId: 'artist-1',
    title: 'Horizon IV',
    slug: 'horizon-iv',
    kind: 'painting',
    description: 'Oil study.',
    year: '2026',
    medium: 'Oil on Canvas',
    edition: 'Unique',
    editionSize: 1,
    tags: [],
    widthCm: 140,
    heightCm: 100,
    depthCm: 3.5,
    primaryAssetUrl: 'https://example.com/painting.jpg',
    galleryAssetUrls: [],
    saleStatus: 'for_sale',
    priceCents: 380000,
    currency: 'EUR',
    showPrice: true,
    externalBuyUrl: null,
    inquiryEnabled: true,
    likesCount: 0,
  },
  artist: null,
  frame: TEST_FRAME,
  pedestal: null,
};

describe('@art-gallery/viewer 3D builders & UI utils', () => {
  it('builds a procedural 3D frame with 4 bars, matboard, and museum glass', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const frameNode = buildProceduralFrame('test_frame', 1.4, 1.0, TEST_FRAME, scene);
    const childNames = frameNode.getChildMeshes().map((m) => m.name);

    expect(childNames).toContain('test_frame_top');
    expect(childNames).toContain('test_frame_bottom');
    expect(childNames).toContain('test_frame_left');
    expect(childNames).toContain('test_frame_right');
    expect(childNames).toContain('test_frame_matboard');
    expect(childNames).toContain('test_frame_glass');

    scene.dispose();
    engine.dispose();
  });

  it('builds a procedural pedestal with exact vertical centering', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const mesh = buildProceduralPedestal('test_ped', TEST_PEDESTAL, scene);
    expect(mesh.position.y).toBeCloseTo(TEST_PEDESTAL.heightCm / 200, 4);
    expect(mesh.checkCollisions).toBe(true);

    scene.dispose();
    engine.dispose();
  });

  it('formats prices according to locale and falls back to localized price-on-request', () => {
    const tEn = createTranslator('en');
    const tDe = createTranslator('de');

    expect(formatPrice(null, 'EUR', true, 'en', tEn)).toBe('Price on request');
    expect(formatPrice(250000, 'EUR', false, 'de', tDe)).toBe('Preis auf Anfrage');
    expect(formatPrice(250000, 'EUR', true, 'en', tEn)).toContain('2,500');
  });

  it('renders painting front plane upright (top vertices have v=1, bottom vertices have v=0)', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const root = await renderPlacementInScene(TEST_PAINTING_PLACEMENT, scene);
    const frontMesh = root.getChildMeshes().find((m) => m.name === `artwork_${TEST_PAINTING_PLACEMENT.artwork.id}`);
    expect(frontMesh).toBeDefined();
    expect(frontMesh!.rotation.y).toBeCloseTo(Math.PI, 4);

    const positions = frontMesh!.getVerticesData(VertexBuffer.PositionKind)!;
    const uvs = frontMesh!.getVerticesData(VertexBuffer.UVKind)!;
    for (let i = 0; i < positions.length / 3; i++) {
      const y = positions[i * 3 + 1];
      const v = uvs[i * 2 + 1];
      if (y > 0) expect(v).toBe(1);
      if (y < 0) expect(v).toBe(0);
    }

    const shadowMesh = root.getChildMeshes().find((m) => m.name === `artwork_shadow_${TEST_PAINTING_PLACEMENT.artwork.id}`);
    expect(shadowMesh).toBeDefined();
    expect(shadowMesh!.isPickable).toBe(false);
    expect(shadowMesh!.checkCollisions).toBe(false);

    const physicalMeshes = root
      .getChildMeshes()
      .filter(
        (m) =>
          !m.name.includes('_glass') &&
          !m.name.startsWith('sold_dot_') &&
          !m.name.startsWith('artwork_shadow_'),
      );
    expect(physicalMeshes.length).toBeGreaterThanOrEqual(6);
    for (const mesh of physicalMeshes) {
      expect(mesh.checkCollisions).toBe(true);
      expect(mesh.isPickable).toBe(true);
      expect((mesh.metadata as { placementId?: string })?.placementId).toBe(TEST_PAINTING_PLACEMENT.id);
    }

    scene.dispose();
    engine.dispose();
  });

  it('applies custom canvasColor to painting backing and omits wall shadow when disabled', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const customPlacement: ResolvedPlacement = {
      ...TEST_PAINTING_PLACEMENT,
      frame: null,
      artwork: {
        ...TEST_PAINTING_PLACEMENT.artwork,
        canvasColor: '#1f2937',
      },
    };

    const root = await renderPlacementInScene(customPlacement, scene, undefined, { renderWallShadow: false });
    const backing = root.getChildMeshes().find((m) => m.name === `artwork_backing_${customPlacement.artwork.id}`);
    expect(backing).toBeDefined();
    const mat = backing!.material as PBRMaterial;
    const expected = Color3.FromHexString('#1f2937');
    expect(mat.albedoColor.r).toBeCloseTo(expected.r, 3);
    expect(mat.albedoColor.g).toBeCloseTo(expected.g, 3);
    expect(mat.albedoColor.b).toBeCloseTo(expected.b, 3);
    expect(root.getChildMeshes().some((m) => m.name.startsWith('artwork_shadow_'))).toBe(false);

    scene.dispose();
    engine.dispose();
  });
});
