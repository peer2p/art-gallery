import { NullEngine, PBRMaterial, RenderTargetTexture, Scene, Texture, UniversalCamera, Vector3, VertexBuffer } from '@babylonjs/core';
import { GALLERY_ARCHITECTURAL_PRESETS, proceduralGalleryConfigSchema } from '@art-gallery/shared';
import { describe, expect, it } from 'vitest';
import { buildArchitecture } from './ArchitectureBuilder.js';
import { generateFloorPlan } from './FloorPlanGenerator.js';
import { buildLightingRig } from './LightingRig.js';
import { createPbrMaterial, kelvinToColor3 } from './PbrMaterialFactory.js';
import { getUnobstructedWallSpans, planWallWindows } from './WindowBuilder.js';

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
    expect(tex.wrapU).toBe(Texture.WRAP_ADDRESSMODE);
    expect(tex.wrapV).toBe(Texture.WRAP_ADDRESSMODE);
    expect(tex.anisotropicFilteringLevel).toBeGreaterThanOrEqual(4);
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

    // Shadow map is baked once for static gallery performance and supports explicit refresh
    const shadowMap = rig.shadowGenerator?.getShadowMap();
    if (shadowMap) {
      expect(shadowMap.refreshRate).toBe(RenderTargetTexture.REFRESHRATE_RENDER_ONCE);
    }
    expect(() => rig.refreshShadows()).not.toThrow();

    // Optional ceilingStructureMaterial & ceilingAccentMaterial + recessed_plinth skirting
    const customScene = new Scene(engine);
    const customCfg = proceduralGalleryConfigSchema.parse({
      layoutType: 'single_hall',
      widthMeters: 12,
      depthMeters: 16,
      heightMeters: 4.8,
      ceilingStyle: 'pitched_truss_skylight',
      skirtingStyle: 'recessed_plinth',
      skirtingHeightCm: 12,
      ceilingStructureMaterial: { albedoColor: '#1f2937', roughness: 0.4, metallic: 0.5, uvScale: 1 },
      ceilingAccentMaterial: { albedoColor: '#b45309', roughness: 0.5, metallic: 0.1, uvScale: 1 },
      shadowQuality: 'ultra',
      shadowDarkness: 0.45,
      keyLightIntensity: 1.4,
      skylightSunAzimuthDeg: 120,
      ssaoEnabled: true,
      ssaoStrength: 1.2,
      exposure: 1.05,
      contrast: 1.1,
    });
    const customPlan = generateFloorPlan(customCfg);
    const customBuilt = buildArchitecture(customPlan, customCfg, customScene);
    const trussLower = customBuilt.allMeshes.find((m) => m.name.startsWith('truss_lower_'));
    const trussPost = customBuilt.allMeshes.find((m) => m.name.startsWith('truss_post_'));
    expect(trussLower?.material?.name).toBe('pbr_ceiling_structure');
    expect(trussPost?.material?.name).toBe('pbr_ceiling_accent');
    const customWall = customBuilt.wallMeshes[0];
    expect(customWall.position.y).toBeGreaterThan(customCfg.heightMeters / 2);
    customScene.dispose();

    rig.dispose();
    scene.dispose();
    engine.dispose();
  });

  it('builds 100% PBR architecture for every architectural preset including new ceilings, columns, windows, portals, and accents', () => {
    const engine = new NullEngine();

    for (const preset of GALLERY_ARCHITECTURAL_PRESETS) {
      const scene = new Scene(engine);
      const parsed = proceduralGalleryConfigSchema.parse(preset.config);
      const plan = generateFloorPlan(parsed);
      const built = buildArchitecture(plan, parsed, scene);

      expect(built.floorMeshes.length).toBeGreaterThanOrEqual(plan.rooms.length);
      expect(built.wallMeshes.length).toBeGreaterThan(0);

      for (const mesh of built.allMeshes) {
        if (mesh.material) {
          expect(mesh.material).toBeInstanceOf(PBRMaterial);
        }
      }

      if (parsed.ceilingStyle === 'luminous_grid') {
        expect(built.allMeshes.some((m) => m.name.startsWith('luminous_diffuser_'))).toBe(true);
      } else if (parsed.ceilingStyle === 'pitched_truss_skylight') {
        expect(built.allMeshes.some((m) => m.name.startsWith('truss_lower_'))).toBe(true);
      } else if (parsed.ceilingStyle === 'pitched_panel_skylights') {
        expect(built.allMeshes.some((m) => m.name.startsWith('pitched_skylight_'))).toBe(true);
        expect(built.allMeshes.some((m) => m.name.startsWith('pitched_gable_'))).toBe(true);
      } else if (parsed.ceilingStyle === 'wood_slat_perimeter_skylight') {
        expect(built.allMeshes.some((m) => m.name.startsWith('wood_slat_'))).toBe(true);
      } else if (parsed.ceilingStyle === 'exposed_joists') {
        expect(built.allMeshes.some((m) => m.name.startsWith('joist_'))).toBe(true);
      } else if (parsed.ceilingStyle === 'baffle_skylight') {
        expect(built.allMeshes.some((m) => m.name.startsWith('baffle_'))).toBe(true);
      } else if (parsed.ceilingStyle === 'ribbed_led_canopy') {
        expect(built.allMeshes.some((m) => m.name.startsWith('ribbed_fin_'))).toBe(true);
        expect(built.allMeshes.some((m) => m.name.startsWith('ribbed_led_'))).toBe(true);
      } else if (parsed.ceilingStyle === 'oculus_sky') {
        expect(built.allMeshes.some((m) => m.name.startsWith('oculus_sky_'))).toBe(true);
      } else if (parsed.ceilingStyle === 'coffered_sky_grid') {
        expect(built.allMeshes.some((m) => m.name.startsWith('coffered_sky_pane_'))).toBe(true);
      }

      if (parsed.columnStyle === 'cast_iron') {
        expect(built.allMeshes.some((m) => m.name.startsWith('column_iron_'))).toBe(true);
      } else if (parsed.columnStyle === 'round_concrete') {
        expect(built.allMeshes.some((m) => m.name.startsWith('column_rnd_'))).toBe(true);
      }

      if (parsed.portalFrameStyle === 'wood_trim') {
        expect(built.allMeshes.some((m) => m.name.startsWith('portal_trim_top_'))).toBe(true);
      }
      if (parsed.partitionEdgeColor && parsed.partitionWalls) {
        expect(built.allMeshes.some((m) => m.name.startsWith('partition_edge_'))).toBe(true);
      }
      if ((parsed.upperCoveHeightMeters ?? 0) > 0) {
        expect(built.allMeshes.some((m) => m.name.startsWith('upper_cove_'))).toBe(true);
      }
      if (parsed.skirtingStyle === 'vent_grille') {
        expect(built.allMeshes.some((m) => m.name.startsWith('skirting_vent_'))).toBe(true);
      }
      if (parsed.windowStyle && parsed.windowStyle !== 'none') {
        expect(built.allMeshes.some((m) => m.name.startsWith('window_'))).toBe(true);
      }
      if (parsed.woodenSideDecks) {
        expect(built.allMeshes.some((m) => m.name.startsWith('wooden_side_deck_'))).toBe(true);
      }
      if (preset.id === 'modern_skylight_pavilion') {
        expect(plan.walls.filter((w) => w.side === 'partition').length).toBeGreaterThanOrEqual(4);
      }

      scene.dispose();
    }

    engine.dispose();
  });

  it('assigns continuous world-space UVs to hall and corridor floors with matching texel density', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const config = proceduralGalleryConfigSchema.parse({
      widthMeters: 12,
      depthMeters: 16,
      layoutType: 'courtyard_loop',
      roomCount: 4,
      corridorsBetweenRooms: true,
      corridorWidthMeters: 3.2,
      corridorLengthMeters: 5.0,
    });

    const plan = generateFloorPlan(config);
    const built = buildArchitecture(plan, config, scene);

    const hallFloor = built.floorMeshes.find((m) => m.name.startsWith('floor_room_'));
    const corridorFloor = built.floorMeshes.find((m) => m.name.startsWith('floor_corridor_'));
    expect(hallFloor).toBeDefined();
    expect(corridorFloor).toBeDefined();

    for (const floor of [hallFloor!, corridorFloor!]) {
      const positions = floor.getVerticesData(VertexBuffer.PositionKind)!;
      const uvs = floor.getVerticesData(VertexBuffer.UVKind)!;
      expect(positions.length).toBeGreaterThan(0);
      expect(uvs.length).toBe((positions.length / 3) * 2);

      for (let i = 0, j = 0; i < positions.length; i += 3, j += 2) {
        const worldX = floor.position.x + positions[i];
        const worldZ = floor.position.z + positions[i + 2];
        expect(uvs[j]).toBeCloseTo(worldX / config.widthMeters, 5);
        expect(uvs[j + 1]).toBeCloseTo(worldZ / config.depthMeters, 5);
      }
    }

    scene.dispose();
    engine.dispose();
  });

  it('punches real recessed wall cutouts with sills, layered frames, reflective glazing, and front-facing backdrops for all 6 window styles', () => {
    const engine = new NullEngine();
    const styles = [
      'industrial_end_window',
      'corner_slit',
      'low_ribbon',
      'panoramic_landscape',
      'arched_salon',
      'skyline_terrace',
    ] as const;

    for (const windowStyle of styles) {
      const scene = new Scene(engine);
      const config = proceduralGalleryConfigSchema.parse({
        layoutType: 'single_hall',
        widthMeters: 12,
        depthMeters: 16,
        heightMeters: 4.8,
        wallThicknessMeters: 0.4,
        skirtingHeightCm: 12,
        skirtingStyle: 'flush',
        windowStyle,
      });

      const plan = generateFloorPlan(config);
      const windowPlans = planWallWindows(plan.rooms, plan.walls, windowStyle, 0.12, 0);
      expect(windowPlans.size).toBe(1);
      const [winWallId, winPlan] = Array.from(windowPlans.entries())[0];
      const built = buildArchitecture(plan, config, scene);

      // Every mesh must use PBRMaterial
      for (const mesh of built.allMeshes) {
        if (mesh.material) {
          expect(mesh.material).toBeInstanceOf(PBRMaterial);
        }
      }

      if (windowStyle === 'arched_salon') {
        // Arched salon uses a single earcut-extruded wall mesh with arched hole(s)
        const archedWall = built.allMeshes.find((m) => m.name === winWallId);
        expect(archedWall).toBeDefined();
        expect(archedWall!.checkCollisions).toBe(true);
        const verts = archedWall!.getVerticesData(VertexBuffer.PositionKind)!;
        // Extruded wall with arched hole(s) has far more vertices than a 24-vertex box
        expect(verts.length / 3).toBeGreaterThan(80);

        // Arched glass disc & arched sky backdrop disc must exist and face INTO the room (along wall normal)
        const archGlass = built.allMeshes.find((m) => m.name.startsWith(`window_arched_glass_arch_${winWallId}`));
        const archBackdrop = built.allMeshes.find((m) => m.name.startsWith(`window_arched_backdrop_arch_${winWallId}`));
        expect(archGlass).toBeDefined();
        expect(archBackdrop).toBeDefined();

        // Verify front-facing orientation: CreateDisc local -Z rotated by (rotationY + PI) aligns with wall normal
        const expectedRotY = winPlan.wall.rotationY + Math.PI;
        expect(archGlass!.rotation.y).toBeCloseTo(expectedRotY, 4);
        expect(archBackdrop!.rotation.y).toBeCloseTo(expectedRotY, 4);
      } else {
        // Rectangular window styles decompose the wall into separate pier/apron/lintel meshes
        expect(built.allMeshes.some((m) => m.name === winWallId)).toBe(false);
        const subWalls = built.allMeshes.filter((m) => m.name.startsWith(`${winWallId}_`));
        expect(subWalls.some((m) => m.name.startsWith(`${winWallId}_pier_`))).toBe(true);

        // Verify every pier/apron/lintel shares continuous parent-wall UVs on its interior (+Z) face
        const wall = winPlan.wall;
        const tangentX = Math.cos(wall.rotationY);
        const tangentZ = -Math.sin(wall.rotationY);
        for (const sub of subWalls) {
          const pos = sub.getVerticesData(VertexBuffer.PositionKind)!;
          const norm = sub.getVerticesData(VertexBuffer.NormalKind)!;
          const uvs = sub.getVerticesData(VertexBuffer.UVKind)!;
          const subLocalX = (sub.position.x - wall.centerX) * tangentX + (sub.position.z - wall.centerZ) * tangentZ;
          for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
            if (norm[i + 2] > 0.5) {
              const expectedU = (subLocalX + pos[i] + wall.length / 2) / wall.length;
              const expectedV = (wall.height - (sub.position.y + pos[i + 1])) / wall.height;
              expect(uvs[j]).toBeCloseTo(expectedU, 4);
              expect(uvs[j + 1]).toBeCloseTo(expectedV, 4);
            }
          }
        }
      }

      // Frame, sill, reflective glass (with collision), and recessed backdrop must all exist
      const frame = built.allMeshes.find((m) => m.name.includes('_frame_') && m.name.startsWith('window_'));
      const sill = built.allMeshes.find((m) => m.name.includes('_sill_') && m.name.startsWith('window_'));
      const glass = built.allMeshes.find((m) => m.name.includes('_glass') && m.name.startsWith('window_') && m.checkCollisions);
      const backdrop = built.allMeshes.find((m) => m.name.includes('_backdrop') && m.name.startsWith('window_'));

      expect(frame).toBeDefined();
      expect(sill).toBeDefined();
      expect(glass).toBeDefined();
      expect(backdrop).toBeDefined();

      // Verify glass & backdrop are recessed INSIDE the wall thickness (behind interior wall face)
      const wall = winPlan.wall;
      const toLocalZ = (pos: Vector3) =>
        (pos.x - wall.centerX) * wall.normalX + (pos.z - wall.centerZ) * wall.normalZ;
      const halfT = wall.thickness / 2;
      const glassLocalZ = toLocalZ(glass!.position);
      const backdropLocalZ = toLocalZ(backdrop!.position);
      expect(glassLocalZ).toBeLessThan(halfT - 0.05);
      expect(backdropLocalZ).toBeLessThan(glassLocalZ);
      expect(backdropLocalZ).toBeGreaterThan(-halfT);

      // Skyline terrace must also include its anchored handrail assembly
      if (windowStyle === 'skyline_terrace') {
        expect(built.allMeshes.some((m) => m.name.startsWith(`window_skyline_rail_${winWallId}`))).toBe(true);
      }

      scene.dispose();
    }

    engine.dispose();
  });

  it('splits skirting cleanly around floor-reaching window openings while preserving skirting below raised windows', () => {
    const floorReaching = getUnobstructedWallSpans(
      10,
      [{ centerX: 4.0, width: 0.68, bottomY: 0.02, topY: 4.5, arched: false }],
      0,
      0.12,
    );
    expect(floorReaching).toHaveLength(2);
    expect(floorReaching[0][1]).toBeCloseTo(3.66, 2);
    expect(floorReaching[1][0]).toBeCloseTo(4.34, 2);

    const raisedWindow = getUnobstructedWallSpans(
      10,
      [{ centerX: 0, width: 3.6, bottomY: 0.85, topY: 3.2, arched: false }],
      0,
      0.12,
    );
    expect(raisedWindow).toEqual([[-5, 5]]);
  });
});
