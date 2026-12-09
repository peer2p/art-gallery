import { Color3, MeshBuilder, NullEngine, PBRMaterial, Scene, SceneLoader, VertexBuffer, VertexData } from '@babylonjs/core';
import { createTranslator } from '@art-gallery/shared';
import { describe, expect, it, vi } from 'vitest';
import type { FrameSpec, PedestalSpec, ResolvedPlacement } from '../types.js';
import { formatPrice } from '../ui/dialogUtils.js';
import { computeSculptureNormalization, renderPlacementInScene } from './ArtworkRenderer.js';
import { buildProceduralFrame, getFrameProfilePoints } from './FrameBuilder.js';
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
  it('builds a procedural 3D frame with merged bars, matboard, and museum glass, sharing materials across frames', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const frameNode = buildProceduralFrame('test_frame', 1.4, 1.0, TEST_FRAME, scene);
    const childNames = frameNode.getChildMeshes().map((m) => m.name);

    // All 4 mitered bars are merged into 1 single draw call
    expect(childNames).toContain('test_frame_bars');
    expect(childNames).toContain('test_frame_matboard');
    expect(childNames).toContain('test_frame_glass');
    // Default paddingCm = 0 sits flush with no shadow backing
    expect(childNames).not.toContain('test_frame_shadow_backing');

    // Second frame with identical spec reuses cached PBR materials
    const frameNode2 = buildProceduralFrame('test_frame_2', 0.9, 0.7, TEST_FRAME, scene);
    const bars1 = frameNode.getChildMeshes().find((m) => m.name === 'test_frame_bars');
    const bars2 = frameNode2.getChildMeshes().find((m) => m.name === 'test_frame_2_bars');
    expect(bars1?.material).toBe(bars2?.material);

    const paddedFrame = buildProceduralFrame(
      'padded_frame',
      1.4,
      1.0,
      { ...TEST_FRAME, paddingCm: 1.5, matboardWidthCm: 0 },
      scene,
    );
    expect(paddedFrame.getChildMeshes().map((m) => m.name)).toContain('padded_frame_shadow_backing');

    scene.dispose();
    engine.dispose();
  });

  it('builds sculpted 45-degree mitered geometry and full PBR materials for ornate and other frame profiles', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const flatProfile = getFrameProfilePoints('flat');
    const ornateProfile = getFrameProfilePoints('ornate');
    expect(ornateProfile.length).toBeGreaterThan(flatProfile.length * 2);

    const goldOrnateFrame: FrameSpec = {
      ...TEST_FRAME,
      id: 'frame-ornate-gold',
      name: 'Antique Baroque Gold',
      profileShape: 'ornate',
      profileWidthCm: 6.5,
      profileDepthCm: 4.2,
      matboardWidthCm: 0,
      hasGlass: false,
      materialConfig: {
        albedoColor: '#c99b3b',
        roughness: 0.32,
        metallic: 0.88,
        clearCoatIntensity: 0.25,
        clearCoatRoughness: 0.2,
        uvScale: 1,
      },
    };

    const ornateNode = buildProceduralFrame('ornate_gold', 0.8, 1.0, goldOrnateFrame, scene);
    const flatNode = buildProceduralFrame(
      'flat_frame',
      0.8,
      1.0,
      { ...goldOrnateFrame, profileShape: 'flat' },
      scene,
    );

    const ornateBars = ornateNode.getChildMeshes().find((m) => m.name === 'ornate_gold_bars');
    const flatBars = flatNode.getChildMeshes().find((m) => m.name === 'flat_frame_bars');
    expect(ornateBars).toBeDefined();
    expect(flatBars).toBeDefined();
    expect(ornateBars!.getTotalVertices()).toBeGreaterThan(flatBars!.getTotalVertices());

    // Verify full PBR material properties are propagated via createPbrMaterial
    const mat = ornateBars!.material as PBRMaterial;
    expect(mat).toBeInstanceOf(PBRMaterial);
    expect(mat.metallic).toBeCloseTo(0.88, 3);
    expect(mat.roughness).toBeCloseTo(0.32, 3);
    expect(mat.clearCoat.isEnabled).toBe(true);
    expect(mat.clearCoat.intensity).toBeCloseTo(0.25, 3);

    // Verify outward-facing +Z normals on front sculpted faces in the merged frame mesh
    const normals = ornateBars!.getVerticesData(VertexBuffer.NormalKind);
    expect(normals).toBeTruthy();
    let positiveZCount = 0;
    for (let i = 2; i < normals!.length; i += 3) {
      if (normals![i] > 0.5) {
        positiveZCount += 1;
      }
    }
    expect(positiveZCount).toBeGreaterThan(16);

    // Verify beveled profile also builds cleanly into 1 merged bars mesh
    const beveledNode = buildProceduralFrame(
      'beveled_frame',
      0.8,
      1.0,
      { ...goldOrnateFrame, profileShape: 'beveled' },
      scene,
    );
    expect(beveledNode.getChildMeshes().length).toBe(1);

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

    const h = TEST_PAINTING_PLACEMENT.artwork.heightCm / 100;
    const w = TEST_PAINTING_PLACEMENT.artwork.widthCm / 100;
    const positions = frontMesh!.getVerticesData(VertexBuffer.PositionKind)!;
    const uvs = frontMesh!.getVerticesData(VertexBuffer.UVKind)!;
    const indices = frontMesh!.getIndices()!;
    // Verify triangle winding faces -Z in local space (matching CreatePlane so rotation.y=PI faces +Z into the room)
    const computedNormals: number[] = [];
    VertexData.ComputeNormals(positions, indices, computedNormals);
    expect(computedNormals[2]).toBeCloseTo(-1, 3);
    // Default 3mm rounded canvas has smooth corner vertices (> 4) and exact upright planar UVs
    expect(positions.length / 3).toBeGreaterThan(4);
    for (let i = 0; i < positions.length / 3; i++) {
      const x = positions[i * 3];
      const y = positions[i * 3 + 1];
      const u = uvs[i * 2];
      const v = uvs[i * 2 + 1];
      expect(u).toBeCloseTo((x + w / 2) / w, 4);
      expect(v).toBeCloseTo((y + h / 2) / h, 4);
      // No sharp corner vertex at exact (±w/2, ±h/2)
      expect(Math.abs(x) === w / 2 && Math.abs(y) === h / 2).toBe(false);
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
    expect(physicalMeshes.length).toBeGreaterThanOrEqual(4);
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
        cornerRadiusMm: 0,
        canvasColor: '#1f2937',
      },
    };

    const root = await renderPlacementInScene(customPlacement, scene, undefined, { renderWallShadow: false });
    const front = root.getChildMeshes().find((m) => m.name === `artwork_${customPlacement.artwork.id}`);
    expect(front!.getTotalVertices()).toBe(4);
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

  it('positions the sold indicator dot outside the outer frame border for wide frames', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const unframedSold: ResolvedPlacement = {
      ...TEST_PAINTING_PLACEMENT,
      id: 'placement-sold-unframed',
      frame: null,
      artwork: {
        ...TEST_PAINTING_PLACEMENT.artwork,
        id: 'art-sold-unframed',
        saleStatus: 'sold',
      },
    };

    const unframedRoot = await renderPlacementInScene(unframedSold, scene);
    const unframedDot = unframedRoot.getChildMeshes().find((m) => m.name === 'sold_dot_art-sold-unframed');
    expect(unframedDot).toBeDefined();
    expect(unframedDot!.position.x).toBeCloseTo(1.4 / 2 + 0.08, 4);
    expect(unframedDot!.position.y).toBeCloseTo(-1.0 / 2 + 0.04, 4);

    const wideFrameSold: ResolvedPlacement = {
      ...TEST_PAINTING_PLACEMENT,
      id: 'placement-sold-framed',
      frame: {
        ...TEST_FRAME,
        profileWidthCm: 12,
        matboardWidthCm: 8,
        paddingCm: 2,
      },
      artwork: {
        ...TEST_PAINTING_PLACEMENT.artwork,
        id: 'art-sold-framed',
        saleStatus: 'sold',
      },
    };

    const framedRoot = await renderPlacementInScene(wideFrameSold, scene);
    const framedDot = framedRoot.getChildMeshes().find((m) => m.name === 'sold_dot_art-sold-framed');
    expect(framedDot).toBeDefined();

    // Outer frame border = (12 + 8 + 2) cm = 0.22 m
    const frameBorderM = 0.22;
    expect(framedDot!.position.x).toBeCloseTo(1.4 / 2 + frameBorderM + 0.08, 4);
    expect(framedDot!.position.y).toBeCloseTo(-(1.0 / 2 + frameBorderM) + 0.04, 4);

    // Ensure the dot sits strictly to the right of the merged frame's outer edge
    const frameBars = framedRoot.getChildMeshes().find((m) => m.name === 'frame_placement-sold-framed_bars');
    expect(frameBars).toBeDefined();
    const framePositions = frameBars!.getVerticesData(VertexBuffer.PositionKind)!;
    let maxFrameX = -Infinity;
    for (let i = 0; i < framePositions.length; i += 3) {
      if (framePositions[i] > maxFrameX) maxFrameX = framePositions[i];
    }
    expect(framedDot!.position.x - 0.018).toBeGreaterThan(maxFrameX);

    scene.dispose();
    engine.dispose();
  });

  it('omits the +Z front cap on canvas backing for both rounded and sharp corners to prevent z-fighting', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    for (const cornerRadiusMm of [3, 0]) {
      const placement: ResolvedPlacement = {
        ...TEST_PAINTING_PLACEMENT,
        id: `placement-zf-${cornerRadiusMm}`,
        frame: null,
        artwork: {
          ...TEST_PAINTING_PLACEMENT.artwork,
          id: `art-zf-${cornerRadiusMm}`,
          cornerRadiusMm,
        },
      };

      const root = await renderPlacementInScene(placement, scene);
      const backing = root.getChildMeshes().find((m) => m.name === `artwork_backing_${placement.artwork.id}`);
      const front = root.getChildMeshes().find((m) => m.name === `artwork_${placement.artwork.id}`);
      const shadow = root.getChildMeshes().find((m) => m.name === `artwork_shadow_${placement.artwork.id}`);
      expect(backing).toBeDefined();
      expect(front).toBeDefined();
      expect(shadow).toBeDefined();

      // Verify neither stored nor computed triangle normals face +Z (no front cap behind canvasFront)
      const storedNormals = backing!.getVerticesData(VertexBuffer.NormalKind)!;
      const positions = backing!.getVerticesData(VertexBuffer.PositionKind)!;
      const indices = backing!.getIndices()!;
      const computedNormals: number[] = [];
      VertexData.ComputeNormals(positions, indices, computedNormals);

      let hasSideNormal = false;
      let hasBackNormal = false;
      for (let i = 0; i < storedNormals.length; i += 3) {
        const nx = storedNormals[i];
        const ny = storedNormals[i + 1];
        const nz = storedNormals[i + 2];
        expect(nz).toBeLessThanOrEqual(0.001);
        expect(computedNormals[i + 2]).toBeLessThanOrEqual(0.001);
        if (Math.hypot(nx, ny) > 0.5) hasSideNormal = true;
        if (nz < -0.5) hasBackNormal = true;
      }
      expect(hasSideNormal).toBe(true);
      expect(hasBackNormal).toBe(true);

      // Front artwork plane sits flush with the front rim of the open-front backing
      const d = Math.max(placement.artwork.depthCm / 100, 0.015);
      expect(front!.position.z).toBeCloseTo(backing!.position.z + d / 2, 5);

      // Wall contact shadow uses negative zOffset so it never z-fights with the wall at distance
      expect((shadow!.material as PBRMaterial).zOffset).toBeLessThan(0);
    }

    scene.dispose();
    engine.dispose();
  });

  it('normalizes imported sculpture bounds uniformly to target height and grounds on floor or pedestal', () => {
    const norm = computeSculptureNormalization(
      { minX: 1, minY: -0.5, minZ: -1, maxX: 3, maxY: 1.5, maxZ: 1 },
      { width: 1.0, height: 1.0, depth: 1.0 },
      0.95,
    );
    expect(norm.scale).toBeCloseTo(0.5, 5);
    expect(norm.offsetX).toBeCloseTo(-1.0, 5);
    expect(norm.offsetY).toBeCloseTo(1.2, 5);
    expect(norm.offsetZ).toBeCloseTo(0, 5);

    // Falls back to width when height is flat
    const flatNorm = computeSculptureNormalization(
      { minX: -2, minY: 0, minZ: -1, maxX: 2, maxY: 0, maxZ: 1 },
      { width: 0.8, height: 0.5, depth: 0.4 },
      0,
    );
    expect(flatNorm.scale).toBeCloseTo(0.2, 5);
  });

  it('scales and grounds imported GLB sculptures using artwork heightCm and placement scaleOverride', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    // Simulate a GLB whose raw height is 4m (y in [-1, 3], x in [0, 2], z in [-1, 1])
    const importedBox = MeshBuilder.CreateBox('imported_sculpture_mesh', { width: 2, height: 4, depth: 2 }, scene);
    importedBox.position.set(1, 1, 0);

    const importSpy = vi.spyOn(SceneLoader, 'ImportMeshAsync').mockResolvedValueOnce({
      meshes: [importedBox],
      particleSystems: [],
      skeletons: [],
      animationGroups: [],
      transformNodes: [],
      geometries: [],
      lights: [],
      spriteManagers: [],
    });

    const sculpturePlacement: ResolvedPlacement = {
      ...TEST_PAINTING_PLACEMENT,
      id: 'placement-sculpture-1',
      placementType: 'pedestal',
      position: { x: 2, y: 0, z: -3 },
      scaleOverride: 1.5,
      frame: null,
      pedestal: TEST_PEDESTAL, // heightCm = 95 -> 0.95m
      artwork: {
        ...TEST_PAINTING_PLACEMENT.artwork,
        id: 'art-sculpture-1',
        kind: 'sculpture',
        widthCm: 60,
        heightCm: 120, // targetHeight = 1.2m -> uniform scale = 1.2 / 4 = 0.3
        depthCm: 50,
        primaryAssetUrl: '/api/assets/sculpture-1/file',
      },
    };

    try {
      const root = await renderPlacementInScene(sculpturePlacement, scene);
      expect(importSpy).toHaveBeenCalledTimes(1);
      // Root and pedestal remain unscaled so scaleOverride never resizes the pedestal
      expect(root.scaling.x).toBeCloseTo(1, 4);
      expect(root.scaling.y).toBeCloseTo(1, 4);
      expect(root.scaling.z).toBeCloseTo(1, 4);
      const pedestal = root.getChildMeshes().find((m) => m.name === 'pedestal_placement-sculpture-1');
      expect(pedestal).toBeDefined();
      expect(pedestal!.scaling.x).toBeCloseTo(1, 4);

      // Dedicated sculpture pivot sits on top of the pedestal (y = 0.95m) and carries scaleOverride
      const pivot = root.getChildTransformNodes().find((n) => n.name === 'sculpture_pivot_placement-sculpture-1');
      expect(pivot).toBeDefined();
      expect(pivot!.position.y).toBeCloseTo(0.95, 4);
      expect(pivot!.scaling.x).toBeCloseTo(1.5, 4);
      expect(pivot!.scaling.y).toBeCloseTo(1.5, 4);
      expect(pivot!.scaling.z).toBeCloseTo(1.5, 4);

      const container = pivot!.getChildTransformNodes().find((n) => n.name === 'sculpture_art-sculpture-1');
      expect(container).toBeDefined();
      expect(container!.scaling.x).toBeCloseTo(0.3, 4);
      expect(container!.scaling.y).toBeCloseTo(0.3, 4);
      expect(container!.scaling.z).toBeCloseTo(0.3, 4);
      // Center X=1 scaled by 0.3 -> offsetX = -0.3; minY=-1 scaled by 0.3 -> offsetY = 0 - (-0.3) = 0.3 relative to pivot
      expect(container!.position.x).toBeCloseTo(-0.3, 4);
      expect(container!.position.y).toBeCloseTo(0.3, 4);
      expect(container!.position.z).toBeCloseTo(0, 4);
    } finally {
      importSpy.mockRestore();
      scene.dispose();
      engine.dispose();
    }
  });
});
