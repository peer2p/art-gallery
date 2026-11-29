import { NullEngine, PBRMaterial, Scene, Texture, UniversalCamera, Vector3 } from '@babylonjs/core';
import { proceduralGalleryConfigSchema } from '@art-gallery/shared';
import { describe, expect, it } from 'vitest';
import { buildArchitecture } from './ArchitectureBuilder.js';
import { generateFloorPlan } from './FloorPlanGenerator.js';
import { buildLightingRig } from './LightingRig.js';
import { createPbrMaterial, kelvinToColor3 } from './PbrMaterialFactory.js';

describe('@art-gallery/viewer procedural gallery V2', () => {
  function assertClosedLoopNoDeadEnds(
    plan: ReturnType<typeof generateFloorPlan>,
    expectedHalls: number,
  ): void {
    const halls = plan.rooms.filter((r) => r.kind === 'hall');
    expect(halls).toHaveLength(expectedHalls);

    const adjacency = new Map<string, Set<string>>();
    for (const room of plan.rooms) {
      adjacency.set(room.id, new Set());
    }
    for (const [a, b] of plan.connections) {
      adjacency.get(a)?.add(b);
      adjacency.get(b)?.add(a);
    }

    // Every single room and corridor must have at least 2 connections (zero dead ends)
    for (const room of plan.rooms) {
      expect(adjacency.get(room.id)?.size ?? 0).toBeGreaterThanOrEqual(2);
    }

    // Entire floor plan must be a single connected component
    const visited = new Set<string>();
    const queue = [plan.rooms[0].id];
    visited.add(plan.rooms[0].id);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const next of adjacency.get(curr) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    expect(visited.size).toBe(plan.rooms.length);
  }

  it('generates closed-loop layouts with zero dead ends for 2 to 24 rooms across all multi-room typologies', () => {
    const layouts = ['enfilade', 'corridor_wings', 'courtyard_loop', 'angled_loop'] as const;
    const counts = [2, 3, 4, 5, 6, 7, 8, 9, 12, 17, 24];

    for (const layoutType of layouts) {
      for (const roomCount of counts) {
        const plan = generateFloorPlan(
          proceduralGalleryConfigSchema.parse({
            layoutType,
            roomCount,
            corridorsBetweenRooms: true,
            corridorWidthMeters: 3.2,
            corridorLengthMeters: 4.5,
          }),
        );
        assertClosedLoopNoDeadEnds(plan, roomCount);
      }
    }
  });

  it('supports configurable narrower corridors between rooms and angled 90-degree corridor turns', () => {
    const directLoop = generateFloorPlan(
      proceduralGalleryConfigSchema.parse({
        layoutType: 'courtyard_loop',
        roomCount: 4,
        corridorsBetweenRooms: false,
      }),
    );
    assertClosedLoopNoDeadEnds(directLoop, 4);
    expect(directLoop.rooms.filter((r) => r.kind === 'corridor')).toHaveLength(0);
    expect(directLoop.walls.some((w) => w.id.includes('_lintel'))).toBe(true);

    const corridorLoop = generateFloorPlan(
      proceduralGalleryConfigSchema.parse({
        layoutType: 'courtyard_loop',
        roomCount: 4,
        corridorsBetweenRooms: true,
        corridorWidthMeters: 3.0,
        corridorLengthMeters: 6.0,
      }),
    );
    assertClosedLoopNoDeadEnds(corridorLoop, 4);
    const corridors = corridorLoop.rooms.filter((r) => r.kind === 'corridor');
    expect(corridors).toHaveLength(4);
    for (const c of corridors) {
      expect(Math.min(c.width, c.depth)).toBeCloseTo(3.0, 2);
      expect(Math.max(c.width, c.depth)).toBeCloseTo(6.0, 2);
    }

    const angled = generateFloorPlan(
      proceduralGalleryConfigSchema.parse({
        layoutType: 'angled_loop',
        roomCount: 8,
        corridorsBetweenRooms: true,
        corridorWidthMeters: 3.4,
        corridorLengthMeters: 5.0,
        partitionWalls: true,
      }),
    );
    assertClosedLoopNoDeadEnds(angled, 8);
    expect(angled.rooms.filter((r) => r.id.startsWith('corridor_node_')).length).toBeGreaterThanOrEqual(6);
    expect(angled.walls.some((w) => w.side === 'partition')).toBe(true);
  });

  it('converts Kelvin color temperatures accurately and applies PBR UV transform, ClearCoat, and Refraction', () => {
    const warm = kelvinToColor3(3000);
    const cool = kelvinToColor3(6500);
    expect(warm.r).toBeGreaterThan(warm.b);
    expect(cool.b).toBeGreaterThan(warm.b);

    const engine = new NullEngine();
    const scene = new Scene(engine);

    const mat = createPbrMaterial(
      'test_floor_pbr',
      {
        albedoColor: '#6b7075',
        roughness: 0.22,
        metallic: 0.05,
        uvScale: 4,
        uScale: 8,
        vScale: 10,
        rotationDeg: 45,
        clearCoatIntensity: 0.4,
        clearCoatRoughness: 0.12,
        refractionIntensity: 0.25,
        indexOfRefraction: 1.52,
        albedoTextureAssetId: '11111111-1111-4111-8111-111111111111',
        bumpTextureAssetId: '22222222-2222-4222-8222-222222222222',
        bumpLevel: 1.8,
        emissiveColor: '#332211',
        emissiveIntensity: 1.2,
        glossiness: 0.65,
        directIntensity: 1.15,
      },
      scene,
      '',
      true,
    );

    expect(mat).toBeInstanceOf(PBRMaterial);
    expect(mat.clearCoat.isEnabled).toBe(true);
    expect(mat.clearCoat.intensity).toBeCloseTo(0.4, 3);
    expect(mat.subSurface.isRefractionEnabled).toBe(true);
    expect(mat.subSurface.refractionIntensity).toBeCloseTo(0.25, 3);
    expect(mat.subSurface.indexOfRefraction).toBeCloseTo(1.52, 3);
    expect(mat.bumpTexture).toBeTruthy();
    expect(mat.bumpTexture!.level).toBeCloseTo(1.8, 3);
    expect(mat.emissiveIntensity).toBeCloseTo(1.2, 3);
    expect(mat.microSurface).toBeCloseTo(0.65, 3);
    expect(mat.directIntensity).toBeCloseTo(1.15, 3);

    const tex = mat.albedoTexture as Texture;
    expect(tex.uScale).toBe(8);
    expect(tex.vScale).toBe(10);
    expect(tex.wAng).toBeCloseTo(Math.PI / 4, 4);

    scene.dispose();
    engine.dispose();
  });

  it('builds 100% PBR architecture with skylight beams, track spotlights, collisions, and lighting rig', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const cam = new UniversalCamera('cam', new Vector3(0, 1.65, 5), scene);

    const config = proceduralGalleryConfigSchema.parse({
      layoutType: 'enfilade',
      roomCount: 2,
      ceilingStyle: 'skylight_beams',
      trackRailsEnabled: true,
      shadowsEnabled: true,
    });

    const plan = generateFloorPlan(config);
    const built = buildArchitecture(plan, config, scene);
    const rig = buildLightingRig(plan, config, built.shadowCasters, cam, scene);

    expect(built.floorMeshes.length).toBeGreaterThanOrEqual(plan.rooms.length);
    expect(built.allMeshes.some((m) => m.name.startsWith('beam_z_'))).toBe(true);
    expect(built.allMeshes.some((m) => m.name === 'track_spot_housings')).toBe(true);

    // Every material used in the procedural gallery must be a PBRMaterial
    for (const mesh of built.allMeshes) {
      if (mesh.material) {
        expect(mesh.material).toBeInstanceOf(PBRMaterial);
      }
    }

    // All floors and display walls must have camera collisions enabled
    for (const floor of built.floorMeshes) expect(floor.checkCollisions).toBe(true);
    for (const wall of built.wallMeshes) expect(wall.checkCollisions).toBe(true);

    // Outer perimeter walls must not blanket-shadow the floor, while skylight beams cast shadows
    expect(built.shadowCasters.some((m) => m.name.startsWith('beam_z_'))).toBe(true);
    expect(built.shadowCasters.some((m) => m.name === 'wall_room_0_west')).toBe(false);

    rig.dispose();
    scene.dispose();
    engine.dispose();
  });
});
