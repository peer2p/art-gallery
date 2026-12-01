import { NullEngine, PBRMaterial, Scene } from '@babylonjs/core';
import { createDecorationSchema, proceduralGalleryConfigSchema } from '@art-gallery/shared';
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

    for (const kind of [
      'museum_bench',
      'round_bench',
      'wooden_bench',
      'plant_pot',
      'planter_box',
      'info_kiosk',
      'sculpture_platform',
      'sculpture_pedestal',
      'display_vitrine',
      'reception_desk',
      'floor_lamp',
    ] as const) {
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
        expect((m.metadata as { decorationPlacementId?: string })?.decorationPlacementId).toBe(`manual_${kind}`);
      }
    }

    scene.dispose();
    engine.dispose();
  });
});
