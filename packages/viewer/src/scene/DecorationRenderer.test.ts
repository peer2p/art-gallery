import { NullEngine, PBRMaterial, Scene } from '@babylonjs/core';
import {
  createDecorationSchema,
  proceduralDecorationKindSchema,
  proceduralGalleryConfigSchema,
} from '@art-gallery/shared';
import { describe, expect, it } from 'vitest';
import { computeDistributedDecorationPositions, renderDecorationInScene } from './DecorationRenderer.js';
import { generateFloorPlan } from './procedural/FloorPlanGenerator.js';

describe('@art-gallery/viewer DecorationRenderer & distribution', () => {
  it('validates decoration schema defaults and bounds (alignX/alignZ 0..1)', () => {
    const parsed = createDecorationSchema.parse({
      name: 'Olive Planter',
      type: 'procedural',
      proceduralKind: 'plant_pot',
      scale: 1.2,
      alignX: 0,
      alignZ: 1,
    });
    expect(parsed.scale).toBe(1.2);
    expect(parsed.alignX).toBe(0);
    expect(parsed.alignZ).toBe(1);

    expect(() => createDecorationSchema.parse({ name: 'Bad', alignX: 1.5 })).toThrow();
    expect(() => createDecorationSchema.parse({ name: 'Bad', alignZ: -0.1 })).toThrow();
  });

  it('distributes decorations across rooms respecting 0..1 horizontal and vertical alignments', () => {
    const plan = generateFloorPlan(
      proceduralGalleryConfigSchema.parse({
        layoutType: 'enfilade',
        roomCount: 2,
        widthMeters: 10,
        depthMeters: 12,
      }),
    );

    const leftTop = computeDistributedDecorationPositions(plan, 0, 0, 2);
    const center = computeDistributedDecorationPositions(plan, 0.5, 0.5, 2);
    const rightBottom = computeDistributedDecorationPositions(plan, 1, 1, 2);

    expect(leftTop).toHaveLength(2);
    expect(leftTop[0].position.y).toBe(0);
    expect(leftTop[0].position.x).toBeLessThan(center[0].position.x);
    expect(center[0].position.x).toBeLessThan(rightBottom[0].position.x);
    expect(leftTop[0].position.z).toBeLessThan(rightBottom[0].position.z);
  });

  it('renders procedural PBR decorations grounded at y=0 with collisions and manual removal metadata', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    for (const kind of proceduralDecorationKindSchema.options) {
      const node = await renderDecorationInScene(
        `test_${kind}`,
        {
          id: `dec_${kind}`,
          name: kind,
          type: 'procedural',
          proceduralKind: kind,
          modelAssetUrl: null,
          scale: 1,
          alignX: 0.5,
          alignZ: 0.5,
          rotationYDeg: 0,
        },
        { x: 1, y: 0, z: -2 },
        0,
        1,
        scene,
        `manual_${kind}`,
      );

      expect(node.position.y).toBe(0);
      const meshes = node.getChildMeshes();
      expect(meshes.length).toBeGreaterThan(0);
      for (const m of meshes) {
        expect(m.material).toBeInstanceOf(PBRMaterial);
        expect(m.checkCollisions).toBe(true);
        expect(m.getTotalVertices()).toBeGreaterThan(0);
        expect((m.metadata as { decorationPlacementId?: string })?.decorationPlacementId).toBe(`manual_${kind}`);
      }
      if (kind === 'plant_pot') {
        const pot = meshes.find((m) => m.name.endsWith('_pot'));
        const soil = meshes.find((m) => m.name.endsWith('_soil'));
        expect(pot && soil).toBeTruthy();
        expect(soil!.position.y).toBeGreaterThan(0.64);
      }
      if (kind === 'round_bench') {
        // Merged apron+6 legs, center inlay, and merged 4 cushions = 3 draw calls (down from 12)
        expect(meshes.length).toBe(3);
      }
      if (kind === 'l_bench' || kind === 'wooden_bench') {
        // All same-material blocks merged into 1 single draw call
        expect(meshes.length).toBe(1);
      }
      if (kind === 'olive_tree') {
        // Merged terracotta pot, soil, pebbles, trunk+branches, sage foliage, silver foliage
        expect(meshes.length).toBe(6);
      }
      if (kind === 'stanchion_barrier' || kind === 'dried_branch_vase' || kind === 'wall_divider') {
        expect(meshes.length).toBe(3);
      }
      if (kind === 'lounge_chair') {
        expect(meshes.length).toBe(2);
      }
    }

    // Multiple instances of the same procedural decoration share cached PBR materials
    const benchA = await renderDecorationInScene(
      'bench_a',
      {
        id: 'dec_bench_a',
        name: 'Bench A',
        type: 'procedural',
        proceduralKind: 'wooden_bench',
        modelAssetUrl: null,
        scale: 1,
        alignX: 0.5,
        alignZ: 0.5,
        rotationYDeg: 0,
      },
      { x: 0, y: 0, z: 0 },
      0,
      1,
      scene,
    );
    const benchB = await renderDecorationInScene(
      'bench_b',
      {
        id: 'dec_bench_b',
        name: 'Bench B',
        type: 'procedural',
        proceduralKind: 'wooden_bench',
        modelAssetUrl: null,
        scale: 1,
        alignX: 0.5,
        alignZ: 0.5,
        rotationYDeg: 0,
      },
      { x: 2, y: 0, z: 0 },
      0,
      1,
      scene,
    );
    expect(benchA.getChildMeshes()[0].material).toBe(benchB.getChildMeshes()[0].material);

    scene.dispose();
    engine.dispose();
  });

  it('respects collidable toggle and renders surface decals with zOffset and normal orientation', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const nonColliding = await renderDecorationInScene(
      'non_colliding_bench',
      {
        id: 'dec_nc',
        name: 'Ghost Bench',
        type: 'procedural',
        proceduralKind: 'museum_bench',
        modelAssetUrl: null,
        collidable: false,
        scale: 1,
        alignX: 0.5,
        alignZ: 0.5,
        rotationYDeg: 0,
      },
      { x: 0, y: 0, z: 0 },
      0,
      1,
      scene,
    );
    for (const m of nonColliding.getChildMeshes()) {
      expect(m.checkCollisions).toBe(false);
    }

    const wallDecal = await renderDecorationInScene(
      'wall_sign_decal',
      {
        id: 'dec_sign',
        name: 'Gallery Sign',
        type: 'decal',
        proceduralKind: null,
        modelAssetUrl: null,
        textureAssetUrl: null,
        decalWidthMeters: 1.5,
        decalHeightMeters: 0.6,
        decalOpacity: 0.9,
        decalTintColor: '#ffffff',
        collidable: false,
        scale: 1,
        alignX: 0.5,
        alignZ: 0.5,
        rotationYDeg: 0,
      },
      { x: 0, y: 1.8, z: -4 },
      0,
      1,
      scene,
      'manual_decal_1',
      { surfaceNormal: { x: 0, y: 0, z: 1 } },
    );
    const decalMeshes = wallDecal.getChildMeshes();
    expect(decalMeshes.length).toBe(1);
    expect(decalMeshes[0].checkCollisions).toBe(false);
    expect((decalMeshes[0].material as PBRMaterial).zOffset).toBe(-2);
    expect((decalMeshes[0].metadata as { decorationPlacementId?: string })?.decorationPlacementId).toBe('manual_decal_1');

    scene.dispose();
    engine.dispose();
  });
});
