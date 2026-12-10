import { NullEngine, PBRMaterial, RenderTargetTexture, Scene, Texture, UniversalCamera, Vector3, VertexBuffer } from '@babylonjs/core';
import {
  formatSkyboxFilenameToLabel,
  GALLERY_ARCHITECTURAL_PRESETS,
  isSkyboxModelFilename,
  isSupportedSkyboxFilename,
  proceduralGalleryConfigSchema,
  skyboxPresetSchema,
} from '@art-gallery/shared';
import { describe, expect, it } from 'vitest';
import { buildArchitecture, WALL_UV_TILE_METERS } from './ArchitectureBuilder.js';
import { generateFloorPlan } from './FloorPlanGenerator.js';
import { buildLightingRig } from './LightingRig.js';
import { createPbrMaterial, kelvinToColor3, resolveFloorTextureUrl, resolveMaterialTextureUrl, resolveWallTextureUrl } from './PbrMaterialFactory.js';
import { detectSkyboxLayout, hasActiveSkybox, resolveSkyboxImageUrl, resolveSkyboxSource } from './SkyboxBuilder.js';
import {
  getUnobstructedWallSpans,
  isExteriorWall,
  planWallWindows,
  resolveEffectiveWindowGlazing,
} from './WindowBuilder.js';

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
      if ((parsed.partitionEdgeMaterial || parsed.partitionEdgeColor) && parsed.partitionWalls) {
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

  it('builds gap-free ceiling styles, glass/opaque variants, and honors all 4 ceiling PBR materials', () => {
    const engine = new NullEngine();
    const baseMaterials = {
      ceilingMaterial: { albedoColor: '#e5e7eb', roughness: 0.85, metallic: 0, uvScale: 1 },
      ceilingStructureMaterial: { albedoColor: '#1f2937', roughness: 0.4, metallic: 0.5, uvScale: 1 },
      ceilingAccentMaterial: { albedoColor: '#b45309', roughness: 0.5, metallic: 0.1, uvScale: 1 },
      ceilingGlassMaterial: { albedoColor: '#c7e6ff', roughness: 0.08, metallic: 0.05, alpha: 0.3, uvScale: 1 },
    };

    // 1. Pitched truss glass roof vs closed roof variants
    for (const style of ['pitched_truss_skylight', 'pitched_truss_closed'] as const) {
      const scene = new Scene(engine);
      const cfg = proceduralGalleryConfigSchema.parse({
        layoutType: 'single_hall',
        widthMeters: 12,
        depthMeters: 16,
        heightMeters: 4.8,
        ceilingStyle: style,
        ...baseMaterials,
      });
      const built = buildArchitecture(generateFloorPlan(cfg), cfg, scene);
      expect(built.allMeshes.filter((m) => m.name.startsWith('pitched_gable_')).length).toBe(2);
      expect(built.allMeshes.some((m) => m.name.startsWith('pitched_ridge_beam_'))).toBe(true);
      expect(built.allMeshes.some((m) => m.name.startsWith('truss_lower_'))).toBe(true);
      expect(built.allMeshes.some((m) => m.name.startsWith('truss_post_'))).toBe(true);

      const glassPanels = built.allMeshes.filter((m) => m.name.startsWith('pitched_sky_'));
      if (style === 'pitched_truss_skylight') {
        expect(glassPanels.length).toBe(2);
        for (const p of glassPanels) {
          expect(p.material?.name).toBe('pbr_ceiling_glass');
          expect((p.material as PBRMaterial).alpha).toBeCloseTo(0.3, 2);
        }
      } else {
        expect(glassPanels.length).toBe(0);
        expect(built.allMeshes.some((m) => m.name.startsWith('pitched_purlin_') && m.material?.name === 'pbr_ceiling_accent')).toBe(true);
      }
      scene.dispose();
    }

    // 2. Coffered sky grid (glass) vs opaque accent grid variants — flush with opening
    for (const style of ['coffered_sky_grid', 'coffered_accent_grid'] as const) {
      const scene = new Scene(engine);
      const cfg = proceduralGalleryConfigSchema.parse({
        layoutType: 'single_hall',
        widthMeters: 12,
        depthMeters: 16,
        heightMeters: 4.8,
        ceilingStyle: style,
        ...baseMaterials,
      });
      const built = buildArchitecture(generateFloorPlan(cfg), cfg, scene);
      const pane = built.allMeshes.find((m) => m.name.startsWith('coffered_sky_pane_'));
      expect(pane).toBeDefined();
      expect(pane!.position.y).toBeCloseTo(4.8 + 0.235, 3);
      expect(pane!.material?.name).toBe(style === 'coffered_sky_grid' ? 'pbr_ceiling_glass' : 'pbr_ceiling_accent');
      expect(built.allMeshes.some((m) => m.name.startsWith('coffered_sky_bars_') && m.material?.name === 'pbr_ceiling_structure')).toBe(true);
      scene.dispose();
    }

    // 3. Perimeter closures & ceiling glass material on raised skylight / ribbed ceilings
    const closureExpectations: Array<{
      style: 'skylight_beams' | 'wood_slat_perimeter_skylight' | 'baffle_skylight' | 'ribbed_led_canopy';
      closurePrefix: string;
      glassPrefix: string | null;
    }> = [
      { style: 'skylight_beams', closurePrefix: 'skylight_beams_closure_', glassPrefix: 'skylight_room_' },
      { style: 'wood_slat_perimeter_skylight', closurePrefix: 'wood_slat_closure_', glassPrefix: 'perimeter_sky_' },
      { style: 'baffle_skylight', closurePrefix: 'baffle_closure_', glassPrefix: 'baffle_sky_' },
      { style: 'ribbed_led_canopy', closurePrefix: 'ribbed_closure_', glassPrefix: null },
    ];
    for (const item of closureExpectations) {
      const scene = new Scene(engine);
      const cfg = proceduralGalleryConfigSchema.parse({
        layoutType: 'single_hall',
        widthMeters: 12,
        depthMeters: 16,
        heightMeters: 4.6,
        ceilingStyle: item.style,
        ...baseMaterials,
      });
      const built = buildArchitecture(generateFloorPlan(cfg), cfg, scene);
      const closureMesh = built.allMeshes.find(
        (m) => m.name.startsWith(item.closurePrefix) && m.material?.name === 'pbr_ceiling',
      );
      expect(closureMesh).toBeDefined();
      closureMesh!.computeWorldMatrix(true);
      // Must start at or above room.height so it never Z-fights with coplanar room wall faces below
      expect(closureMesh!.getBoundingInfo().boundingBox.minimumWorld.y).toBeGreaterThanOrEqual(4.599);
      if (item.glassPrefix) {
        const glassMesh = built.allMeshes.find((m) => m.name.startsWith(item.glassPrefix!));
        expect(glassMesh?.material?.name).toBe('pbr_ceiling_glass');
      }
      scene.dispose();
    }

    // 4. Oculus sky ceiling: true circular cutout slab facing downward + glass material (no pattern)
    {
      const scene = new Scene(engine);
      const cfg = proceduralGalleryConfigSchema.parse({
        layoutType: 'single_hall',
        widthMeters: 12,
        depthMeters: 14,
        heightMeters: 4.6,
        ceilingStyle: 'oculus_sky',
        ...baseMaterials,
      });
      const built = buildArchitecture(generateFloorPlan(cfg), cfg, scene);
      const slab = built.allMeshes.find((m) => m.name.startsWith('oculus_slab_'));
      expect(slab).toBeDefined();
      const normals = slab!.getVerticesData('normal');
      expect(normals && normals.length).toBeGreaterThan(0);
      expect(normals![1]).toBeLessThan(0);
      expect(built.allMeshes.some((m) => m.name.startsWith('oculus_drum_') && m.material?.name === 'pbr_ceiling_structure')).toBe(true);
      expect(built.allMeshes.some((m) => m.name.startsWith('oculus_collar_') && m.material?.name === 'pbr_ceiling_accent')).toBe(true);
      const skyDisc = built.allMeshes.find((m) => m.name.startsWith('oculus_sky_'));
      expect(skyDisc?.material?.name).toBe('pbr_ceiling_glass');
      expect((skyDisc?.material as PBRMaterial).albedoTexture).toBeNull();
      scene.dispose();
    }

    // 5. Exposed joists: joists raised above room height so track lamps and bay-centered downlights are unobstructed
    {
      const scene = new Scene(engine);
      const cfg = proceduralGalleryConfigSchema.parse({
        layoutType: 'single_hall',
        widthMeters: 12,
        depthMeters: 16,
        heightMeters: 4.5,
        ceilingStyle: 'exposed_joists',
        ...baseMaterials,
      });
      const built = buildArchitecture(generateFloorPlan(cfg), cfg, scene);
      expect(built.allMeshes.some((m) => m.name.startsWith('joists_closure_'))).toBe(true);
      const joistMesh = built.allMeshes.find((m) => m.name.startsWith('joist_room_'));
      expect(joistMesh).toBeDefined();
      joistMesh!.computeWorldMatrix(true);
      expect(joistMesh!.getBoundingInfo().boundingBox.minimumWorld.y).toBeGreaterThanOrEqual(4.49);
      expect(built.allMeshes.some((m) => m.name.startsWith('joist_ledger_') && m.material?.name === 'pbr_ceiling_accent')).toBe(true);
      expect(built.allMeshes.some((m) => m.name.startsWith('downlight_'))).toBe(true);
      scene.dispose();
    }

    // 6. Coffered ceiling: true 2D coffer grid + stepped inner accent moldings + centered bay downlights
    {
      const scene = new Scene(engine);
      const cfg = proceduralGalleryConfigSchema.parse({
        layoutType: 'single_hall',
        widthMeters: 12,
        depthMeters: 16,
        heightMeters: 4.5,
        ceilingStyle: 'coffered',
        ...baseMaterials,
      });
      const built = buildArchitecture(generateFloorPlan(cfg), cfg, scene);
      expect(built.allMeshes.some((m) => m.name.startsWith('coffered_closure_'))).toBe(true);
      expect(built.allMeshes.some((m) => m.name.startsWith('coffer_room_') && m.material?.name === 'pbr_ceiling_structure')).toBe(true);
      expect(built.allMeshes.some((m) => m.name.startsWith('coffer_mold_') && m.material?.name === 'pbr_ceiling_accent')).toBe(true);
      expect(built.allMeshes.some((m) => m.name.startsWith('coffer_downlight_'))).toBe(true);
      scene.dispose();
    }

    // 7. Default ceiling glass material is transparent when ceilingGlassMaterial is not explicitly configured
    {
      const scene = new Scene(engine);
      const cfg = proceduralGalleryConfigSchema.parse({
        layoutType: 'single_hall',
        widthMeters: 10,
        depthMeters: 12,
        heightMeters: 4.5,
        ceilingStyle: 'skylight_beams',
      });
      const built = buildArchitecture(generateFloorPlan(cfg), cfg, scene);
      const skylight = built.allMeshes.find((m) => m.name.startsWith('skylight_room_'));
      expect(skylight?.material?.name).toBe('pbr_ceiling_glass');
      expect((skylight?.material as PBRMaterial).alpha).toBeLessThan(0.5);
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

  it('punches real recessed wall cutouts with sills, layered frames, reflective glazing, and front-facing backdrops for all 10 window styles', () => {
    const engine = new NullEngine();
    const styles = [
      'industrial_end_window',
      'corner_slit',
      'low_ribbon',
      'panoramic_landscape',
      'arched_salon',
      'skyline_terrace',
      'classic_mullioned_bays',
      'circular_pivot',
      'bench_panoramic',
      'oriental_pointed_arch',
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

      if (
        windowStyle === 'arched_salon' ||
        windowStyle === 'circular_pivot' ||
        windowStyle === 'oriental_pointed_arch'
      ) {
        // Curved/mixed window styles use a single earcut-extruded wall mesh with carved hole(s)
        const extrudedWall = built.allMeshes.find((m) => m.name === winWallId);
        expect(extrudedWall).toBeDefined();
        expect(extrudedWall!.checkCollisions).toBe(true);
        const verts = extrudedWall!.getVerticesData(VertexBuffer.PositionKind)!;
        // Extruded wall with curved hole(s) has far more vertices than a 24-vertex box
        expect(verts.length / 3).toBeGreaterThan(80);

        if (windowStyle === 'arched_salon') {
          // Arched glass disc & arched sky backdrop disc must exist and face INTO the room (along wall normal)
          const archGlass = built.allMeshes.find((m) => m.name.startsWith(`window_arched_glass_arch_${winWallId}`));
          const archBackdrop = built.allMeshes.find((m) => m.name.startsWith(`window_arched_backdrop_arch_${winWallId}`));
          expect(archGlass).toBeDefined();
          expect(archBackdrop).toBeDefined();

          // Verify front-facing orientation: CreateDisc local -Z rotated by (rotationY + PI) aligns with wall normal
          const expectedRotY = winPlan.wall.rotationY + Math.PI;
          expect(archGlass!.rotation.y).toBeCloseTo(expectedRotY, 4);
          expect(archBackdrop!.rotation.y).toBeCloseTo(expectedRotY, 4);
        } else if (windowStyle === 'circular_pivot') {
          const pivotGlass = built.allMeshes.find((m) => m.name === `window_circular_pivot_glass_${winWallId}`);
          expect(pivotGlass).toBeDefined();
          expect(pivotGlass!.rotation.y).not.toBeCloseTo(winPlan.wall.rotationY + Math.PI, 2);
        } else if (windowStyle === 'oriental_pointed_arch') {
          expect(built.allMeshes.some((m) => m.name.startsWith(`window_oriental_glass_arch_${winWallId}`))).toBe(true);
          expect(built.allMeshes.some((m) => m.name.startsWith(`window_oriental_backdrop_arch_${winWallId}`))).toBe(true);
          expect(built.allMeshes.some((m) => m.name === `window_oriental_grille_${winWallId}`)).toBe(true);
          expect(built.allMeshes.some((m) => m.name === `window_oriental_hardware_${winWallId}`)).toBe(true);
        }
      } else {
        // Rectangular window styles decompose the wall into separate pier/apron/lintel meshes
        expect(built.allMeshes.some((m) => m.name === winWallId)).toBe(false);
        const subWalls = built.allMeshes.filter((m) => m.name.startsWith(`${winWallId}_`));
        expect(subWalls.some((m) => m.name.startsWith(`${winWallId}_pier_`))).toBe(true);

        // Verify every pier/apron/lintel shares continuous world-space UVs with surrounding walls
        const wall = winPlan.wall;
        const cosY = Math.cos(wall.rotationY);
        const sinY = Math.sin(wall.rotationY);
        for (const sub of subWalls) {
          const pos = sub.getVerticesData(VertexBuffer.PositionKind)!;
          const norm = sub.getVerticesData(VertexBuffer.NormalKind)!;
          const uvs = sub.getVerticesData(VertexBuffer.UVKind)!;
          for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
            if (norm[i + 2] > 0.5) {
              const wx = sub.position.x + pos[i] * cosY + pos[i + 2] * sinY;
              const wy = sub.position.y + pos[i + 1];
              const wz = sub.position.z - pos[i] * sinY + pos[i + 2] * cosY;
              const wnx = norm[i] * cosY + norm[i + 2] * sinY;
              const wnz = -norm[i] * sinY + norm[i + 2] * cosY;
              const expectedU = (Math.abs(wnz) >= Math.abs(wnx) ? wx : wz) / WALL_UV_TILE_METERS;
              const expectedV = wy / WALL_UV_TILE_METERS;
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

      // Bench panoramic must include a collidable cantilevered wooden bench sill
      if (windowStyle === 'bench_panoramic') {
        expect(sill!.checkCollisions).toBe(true);
      }

      // Classic mullioned bays must generate 3 tall bays on a 12m wide wall
      if (windowStyle === 'classic_mullioned_bays') {
        expect(winPlan.openings).toHaveLength(3);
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

  it('supports dynamic skybox presets (4:3 cross, 2:1 equirectangular, and .glb models) and separates window glazing from window style', () => {
    expect(detectSkyboxLayout(2048, 1536)).toBe('cross_4x3');
    expect(detectSkyboxLayout(4096, 3072)).toBe('cross_4x3');
    expect(detectSkyboxLayout(4096, 2048)).toBe('equirectangular');

    expect(hasActiveSkybox({ skyboxPreset: 'none', skyboxAssetId: null })).toBe(false);
    expect(hasActiveSkybox({ skyboxPreset: 'sunset_clouds.jpg', skyboxAssetId: null })).toBe(true);
    expect(resolveSkyboxImageUrl({ skyboxPreset: 'sunset_clouds.jpg', skyboxAssetId: null }, 'https://cdn.example')).toBe(
      'https://cdn.example/api/assets/skybox-presets/sunset_clouds.jpg',
    );
    expect(
      resolveSkyboxImageUrl(
        { skyboxPreset: 'sunset_clouds.jpg', skyboxAssetId: '11111111-1111-4111-8111-111111111111' },
        '',
      ),
    ).toBe('/api/assets/11111111-1111-4111-8111-111111111111/file');

    // Dynamic filename-to-label transformation & GLB detection
    expect(formatSkyboxFilenameToLabel('clear_sunny_sky.jpg')).toBe('Clear Sunny Sky');
    expect(formatSkyboxFilenameToLabel('clouds_over sea.jpg')).toBe('Clouds Over Sea');
    expect(formatSkyboxFilenameToLabel('myCyberCityDome.glb')).toBe('My Cyber City Dome');
    expect(formatSkyboxFilenameToLabel('HDRISunset-v2.png')).toBe('HDRI Sunset V2');
    expect(isSkyboxModelFilename('spaceDome.glb')).toBe(true);
    expect(isSkyboxModelFilename('spaceDome.gltf')).toBe(true);
    expect(isSkyboxModelFilename('sunset.jpg')).toBe(false);
    expect(isSupportedSkyboxFilename('spaceDome.glb')).toBe(true);
    expect(isSupportedSkyboxFilename('.DS_Store')).toBe(false);
    expect(() => skyboxPresetSchema.parse('custom_drop_in.glb')).not.toThrow();

    // Source kind resolution for folder presets and uploaded assets (image vs gltf)
    expect(resolveSkyboxSource({ skyboxPreset: 'cyberCity.glb', skyboxAssetId: null }, '')).toEqual({
      url: '/api/assets/skybox-presets/cyberCity.glb',
      kind: 'gltf',
    });
    expect(
      resolveSkyboxSource(
        {
          skyboxPreset: 'none',
          skyboxAssetId: '22222222-2222-4222-8222-222222222222',
          skyboxAssetKind: 'gltf',
        },
        '',
      ),
    ).toEqual({
      url: '/api/assets/22222222-2222-4222-8222-222222222222/file',
      kind: 'gltf',
    });

    // Glazing resolution matrix
    expect(resolveEffectiveWindowGlazing('industrial_end_window', 'auto', true)).toBe('clear_skybox');
    expect(resolveEffectiveWindowGlazing('panoramic_landscape', 'auto', false)).toBe('motif_landscape');
    expect(resolveEffectiveWindowGlazing('classic_mullioned_bays', 'auto', false)).toBe('motif_landscape');
    expect(resolveEffectiveWindowGlazing('bench_panoramic', 'auto', false)).toBe('motif_landscape');
    expect(resolveEffectiveWindowGlazing('circular_pivot', 'auto', false)).toBe('motif_daylight');
    expect(resolveEffectiveWindowGlazing('oriental_pointed_arch', 'auto', false)).toBe('motif_daylight');
    expect(resolveEffectiveWindowGlazing('skyline_terrace', 'auto', false)).toBe('motif_skyline');
    expect(resolveEffectiveWindowGlazing('arched_salon', 'clear_skybox', false)).toBe('motif_daylight');
    expect(resolveEffectiveWindowGlazing('arched_salon', 'frosted_emissive', true)).toBe('frosted_emissive');
    expect(resolveEffectiveWindowGlazing('arched_salon', 'motif_skyline', true)).toBe('motif_skyline');

    // Exterior wall filter prevents windows from opening into adjacent rooms
    const twoRooms = [
      { id: 'room_0', centerX: 0, centerZ: 0, width: 10, depth: 10, height: 4.5, kind: 'hall' as const },
      { id: 'room_1', centerX: 10.4, centerZ: 0, width: 10, depth: 10, height: 4.5, kind: 'hall' as const },
    ];
    expect(
      isExteriorWall(
        {
          id: 'w_east',
          roomId: 'room_0',
          side: 'east',
          centerX: 5.2,
          centerY: 2.25,
          centerZ: 0,
          length: 10,
          height: 4.5,
          thickness: 0.4,
          rotationY: -Math.PI / 2,
          normalX: -1,
          normalZ: 0,
          isDisplayWall: true,
          hasSkirting: true,
        },
        twoRooms,
      ),
    ).toBe(false);
    expect(
      isExteriorWall(
        {
          id: 'w_west',
          roomId: 'room_0',
          side: 'west',
          centerX: -5.2,
          centerY: 2.25,
          centerZ: 0,
          length: 10,
          height: 4.5,
          thickness: 0.4,
          rotationY: Math.PI / 2,
          normalX: 1,
          normalZ: 0,
          isDisplayWall: true,
          hasSkirting: true,
        },
        twoRooms,
      ),
    ).toBe(true);

    const engine = new NullEngine();

    // 1. Active image skybox + auto glazing -> clear glossy glass looking onto unlit PBR skybox inside camera.maxZ
    const skyScene = new Scene(engine);
    const skyCfg = proceduralGalleryConfigSchema.parse({
      layoutType: 'single_hall',
      widthMeters: 12,
      depthMeters: 16,
      heightMeters: 4.8,
      windowStyle: 'arched_salon',
      windowGlazing: 'auto',
      skyboxPreset: 'sunset_clouds.jpg',
      skyboxRotationDeg: 90,
    });
    const skyBuilt = buildArchitecture(generateFloorPlan(skyCfg), skyCfg, skyScene);
    const skyboxMesh = skyBuilt.allMeshes.find((m) => m.name === 'gallery_skybox');
    expect(skyboxMesh).toBeDefined();
    expect(skyboxMesh!.infiniteDistance).toBe(true);
    expect(skyboxMesh!.rotation.y).toBeCloseTo(Math.PI / 2, 4);
    expect(skyboxMesh!.material).toBeInstanceOf(PBRMaterial);
    expect((skyboxMesh!.material as PBRMaterial).unlit).toBe(true);
    expect(skyboxMesh!.getBoundingInfo().boundingSphere.radius).toBeLessThan(200);
    expect(skyBuilt.allMeshes.some((m) => m.name.includes('_backdrop'))).toBe(false);
    const clearGlass = skyBuilt.allMeshes.find((m) => m.name.startsWith('window_arched_glass_rect_'));
    expect(clearGlass?.material?.name).toBe('pbr_window_glass_clear_skybox');
    skyScene.dispose();

    // 2. Frosted luminous glazing -> opaque frosted glass, no backdrop
    const frostedScene = new Scene(engine);
    const frostedCfg = proceduralGalleryConfigSchema.parse({
      layoutType: 'single_hall',
      widthMeters: 12,
      depthMeters: 16,
      heightMeters: 4.8,
      windowStyle: 'industrial_end_window',
      windowGlazing: 'frosted_emissive',
    });
    const frostedBuilt = buildArchitecture(generateFloorPlan(frostedCfg), frostedCfg, frostedScene);
    expect(frostedBuilt.allMeshes.some((m) => m.name.includes('_backdrop'))).toBe(false);
    const frostedGlass = frostedBuilt.allMeshes.find((m) => m.name.startsWith('window_ind_glass_'));
    expect(frostedGlass?.material?.name).toBe('pbr_window_glass_frosted');
    frostedScene.dispose();

    // 3. Decoupled motif glazing: arched window with skyline motif
    const motifScene = new Scene(engine);
    const motifCfg = proceduralGalleryConfigSchema.parse({
      layoutType: 'single_hall',
      widthMeters: 12,
      depthMeters: 16,
      heightMeters: 4.8,
      windowStyle: 'arched_salon',
      windowGlazing: 'motif_skyline',
    });
    const motifBuilt = buildArchitecture(generateFloorPlan(motifCfg), motifCfg, motifScene);
    const skylineBackdrop = motifBuilt.allMeshes.find((m) => m.name.startsWith('window_arched_backdrop_rect_'));
    expect(skylineBackdrop?.material?.name).toContain('pbr_skyline_');
    motifScene.dispose();

    // 4. GLB skybox model creates infiniteDistance skybox root & enables clear window glazing
    const glbScene = new Scene(engine);
    const glbCfg = proceduralGalleryConfigSchema.parse({
      layoutType: 'single_hall',
      widthMeters: 12,
      depthMeters: 16,
      heightMeters: 4.8,
      windowStyle: 'panoramic_landscape',
      windowGlazing: 'auto',
      skyboxPreset: 'spaceDome.glb',
      skyboxRotationDeg: 45,
    });
    const glbBuilt = buildArchitecture(generateFloorPlan(glbCfg), glbCfg, glbScene);
    const glbSkybox = glbBuilt.allMeshes.find((m) => m.name === 'gallery_skybox');
    expect(glbSkybox).toBeDefined();
    expect(glbSkybox!.infiniteDistance).toBe(true);
    expect(glbSkybox!.rotation.y).toBeCloseTo(Math.PI / 4, 4);
    expect(glbBuilt.allMeshes.some((m) => m.name.includes('_backdrop'))).toBe(false);
    glbScene.dispose();

    engine.dispose();
  });

  it('produces zero overlapping wall volumes across all multi-room layouts to prevent wall-side Z-fighting', () => {
    const layouts = ['enfilade', 'courtyard_loop', 'angled_loop', 'corridor_wings'] as const;
    const corridorModes = [false, true] as const;

    for (const layoutType of layouts) {
      for (const corridorsBetweenRooms of corridorModes) {
        const plan = generateFloorPlan(
          proceduralGalleryConfigSchema.parse({
            layoutType,
            roomCount: 5,
            widthMeters: 12,
            depthMeters: 14,
            heightMeters: 4.5,
            wallThicknessMeters: 0.35,
            corridorsBetweenRooms,
            corridorWidthMeters: 3.4,
            corridorLengthMeters: 5.0,
            partitionWalls: true,
          }),
        );

        const boxes = plan.walls.map((w) => {
          const cosY = Math.abs(Math.cos(w.rotationY));
          const sinY = Math.abs(Math.sin(w.rotationY));
          const halfX = (w.length * cosY + w.thickness * sinY) / 2;
          const halfZ = (w.length * sinY + w.thickness * cosY) / 2;
          const halfY = w.height / 2;
          return {
            id: w.id,
            minX: w.centerX - halfX,
            maxX: w.centerX + halfX,
            minY: w.centerY - halfY,
            maxY: w.centerY + halfY,
            minZ: w.centerZ - halfZ,
            maxZ: w.centerZ + halfZ,
          };
        });

        const eps = 1e-3;
        for (let i = 0; i < boxes.length; i++) {
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i];
            const b = boxes[j];
            const overlapX = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
            const overlapY = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
            const overlapZ = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
            const intersects = overlapX > eps && overlapY > eps && overlapZ > eps;
            expect(
              intersects,
              `Wall overlap detected in ${layoutType} (corridors=${corridorsBetweenRooms}): ${a.id} vs ${b.id}`,
            ).toBe(false);
          }
        }
      }
    }
  });

  it('applies uniform world-space UVs to main walls, portal lintels, partition end-caps, and wall sides', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const config = proceduralGalleryConfigSchema.parse({
      layoutType: 'courtyard_loop',
      roomCount: 4,
      widthMeters: 12,
      depthMeters: 14,
      heightMeters: 4.5,
      wallThicknessMeters: 0.36,
      corridorsBetweenRooms: true,
      partitionWalls: true,
    });

    const plan = generateFloorPlan(config);
    const built = buildArchitecture(plan, config, scene);

    const lintel = built.allMeshes.find((m) => m.name.endsWith('_lintel'));
    const partition = built.allMeshes.find((m) => m.name.startsWith('wall_partition_'));
    const pier = built.allMeshes.find((m) => m.name.endsWith('_left'));
    expect(lintel).toBeDefined();
    expect(partition).toBeDefined();
    expect(pier).toBeDefined();

    for (const mesh of [lintel!, partition!, pier!]) {
      const pos = mesh.getVerticesData(VertexBuffer.PositionKind)!;
      const norm = mesh.getVerticesData(VertexBuffer.NormalKind)!;
      const uvs = mesh.getVerticesData(VertexBuffer.UVKind)!;
      const cosY = Math.cos(mesh.rotation.y);
      const sinY = Math.sin(mesh.rotation.y);
      const runsAlongX = Math.abs(cosY) >= Math.abs(sinY);

      for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
        const wx = mesh.position.x + pos[i] * cosY + pos[i + 2] * sinY;
        const wy = mesh.position.y + pos[i + 1];
        const wz = mesh.position.z - pos[i] * sinY + pos[i + 2] * cosY;
        const wnx = norm[i] * cosY + norm[i + 2] * sinY;
        const wny = norm[i + 1];
        const wnz = -norm[i] * sinY + norm[i + 2] * cosY;

        if (Math.abs(wny) > 0.5) {
          expect(uvs[j]).toBeCloseTo((runsAlongX ? wx : wz) / WALL_UV_TILE_METERS, 4);
          expect(uvs[j + 1]).toBeCloseTo((runsAlongX ? wz : wx) / WALL_UV_TILE_METERS, 4);
        } else if (Math.abs(wnz) >= Math.abs(wnx)) {
          expect(uvs[j]).toBeCloseTo(wx / WALL_UV_TILE_METERS, 4);
          expect(uvs[j + 1]).toBeCloseTo(wy / WALL_UV_TILE_METERS, 4);
        } else {
          expect(uvs[j]).toBeCloseTo(wz / WALL_UV_TILE_METERS, 4);
          expect(uvs[j + 1]).toBeCloseTo(wy / WALL_UV_TILE_METERS, 4);
        }
      }
    }

    expect(resolveWallTextureUrl('custom', '')).toBeNull();
    expect(resolveWallTextureUrl(undefined, '')).toBeNull();
    expect(resolveWallTextureUrl('travertine_honed.webp', 'https://cdn.example')).toBe(
      'https://cdn.example/api/assets/wall-textures/travertine_honed.webp',
    );
    expect(resolveWallTextureUrl('raw_concrete', '')).toBe('/api/assets/wall-textures/raw_concrete');

    const wallMat = createPbrMaterial(
      'test_wall_preset',
      {
        albedoColor: '#f5f4f0',
        roughness: 0.85,
        metallic: 0,
        uvScale: 1,
        wallPreset: 'travertine_honed.webp',
      },
      scene,
      'https://cdn.example',
      false,
    );
    expect(wallMat.albedoTexture).toBeInstanceOf(Texture);
    expect((wallMat.albedoTexture as Texture).url).toBe(
      'https://cdn.example/api/assets/wall-textures/travertine_honed.webp',
    );

    expect(resolveFloorTextureUrl('custom', '')).toBeNull();
    expect(resolveFloorTextureUrl(undefined, '')).toBeNull();
    expect(resolveFloorTextureUrl('charcoal_tiles.webp', 'https://cdn.example')).toBe(
      'https://cdn.example/api/assets/floor-textures/charcoal_tiles.webp',
    );
    expect(resolveFloorTextureUrl('warm_oak', '')).toBe('/api/assets/floor-textures/warm_oak');

    const floorMat = createPbrMaterial(
      'test_floor_preset',
      {
        albedoColor: '#6b7075',
        roughness: 0.28,
        metallic: 0.05,
        uvScale: 4,
        floorPreset: 'charcoal_tiles.webp',
      },
      scene,
      'https://cdn.example',
      true,
    );
    expect(floorMat.albedoTexture).toBeInstanceOf(Texture);
    expect((floorMat.albedoTexture as Texture).url).toBe(
      'https://cdn.example/api/assets/floor-textures/charcoal_tiles.webp',
    );
    expect(floorMat.albedoColor.r).toBe(1);
    expect(floorMat.albedoColor.g).toBe(1);
    expect(floorMat.albedoColor.b).toBe(1);

    expect(resolveMaterialTextureUrl(undefined, '')).toBeNull();
    expect(resolveMaterialTextureUrl('preset:carrara_marble.webp', 'https://cdn.example')).toBe(
      'https://cdn.example/api/assets/material-textures/carrara_marble.webp',
    );
    expect(resolveMaterialTextureUrl('11111111-1111-4111-8111-111111111111', '')).toBe(
      '/api/assets/11111111-1111-4111-8111-111111111111/file',
    );

    const materialPresetMat = createPbrMaterial(
      'test_material_preset',
      {
        albedoColor: '#ffffff',
        roughness: 0.35,
        metallic: 0.1,
        uvScale: 2,
        albedoTextureAssetId: 'preset:carrara_marble.webp',
        bumpTextureAssetId: 'preset:fluted_reeded_glass.webp',
        bumpLevel: 1.5,
      },
      scene,
      'https://cdn.example',
      false,
    );
    expect(materialPresetMat.albedoTexture).toBeInstanceOf(Texture);
    expect((materialPresetMat.albedoTexture as Texture).url).toBe(
      'https://cdn.example/api/assets/material-textures/carrara_marble.webp',
    );
    expect(materialPresetMat.bumpTexture).toBeInstanceOf(Texture);
    expect((materialPresetMat.bumpTexture as Texture).url).toBe(
      'https://cdn.example/api/assets/material-textures/fluted_reeded_glass.webp',
    );
    expect(materialPresetMat.bumpTexture!.level).toBeCloseTo(1.5, 3);

    scene.dispose();
    engine.dispose();
  });

  it('builds all portal frame profiles using custom portalFrameMaterial with flush non-overhanging block headers', () => {
    const engine = new NullEngine();
    const profiles = [
      'wood_trim',
      'slim_casing',
      'stepped_architrave',
      'classical_cornice',
      'shadow_gap_reveal',
      'deep_portal_liner',
      'altbau_ogee_miter',
      'soft_curved_cove',
      'fluted_pilaster_crown',
    ] as const;

    for (const portalFrameStyle of profiles) {
      const scene = new Scene(engine);
      const config = proceduralGalleryConfigSchema.parse({
        layoutType: 'courtyard_loop',
        roomCount: 2,
        corridorsBetweenRooms: false,
        portalWidthMeters: 3.6,
        portalHeightMeters: 3.0,
        heightMeters: 4.5,
        portalFrameStyle,
        portalFrameMaterial: {
          albedoColor: '#3b2f2f',
          roughness: 0.42,
          metallic: 0.12,
          uvScale: 1,
        },
      });

      const plan = generateFloorPlan(config);
      const built = buildArchitecture(plan, config, scene);

      const header = built.allMeshes.find((m) => m.name.startsWith('portal_trim_top_'));
      const jamb = built.allMeshes.find((m) => m.name.startsWith('portal_trim_jamb_'));
      expect(header).toBeDefined();
      expect(jamb).toBeDefined();
      expect(header!.material?.name).toBe('pbr_portal_frame');
      expect(jamb!.material?.name).toBe('pbr_portal_frame');

      // Flush block frame header must match exact opening width (no awkward overhang past jambs)
      const lintelSeg = plan.walls.find((w) => w.id.endsWith('_lintel'))!;
      const headerBounds = header!.getBoundingInfo().boundingBox;
      const headerLocalWidth = headerBounds.maximum.x - headerBounds.minimum.x;
      expect(headerLocalWidth).toBeCloseTo(lintelSeg.length, 4);

      if (portalFrameStyle === 'slim_casing') {
        expect(built.allMeshes.some((m) => m.name.startsWith('portal_trim_face_top_'))).toBe(true);
      } else if (portalFrameStyle === 'stepped_architrave') {
        expect(built.allMeshes.some((m) => m.name.startsWith('portal_trim_step2_top_'))).toBe(true);
      } else if (portalFrameStyle === 'classical_cornice') {
        expect(built.allMeshes.some((m) => m.name.startsWith('portal_trim_cornice_'))).toBe(true);
        expect(built.allMeshes.some((m) => m.name.startsWith('portal_trim_plinth_'))).toBe(true);
      } else if (portalFrameStyle === 'shadow_gap_reveal') {
        const shadowStrip = built.allMeshes.find((m) => m.name.startsWith('portal_trim_shadow_top_'));
        expect(shadowStrip).toBeDefined();
        expect(shadowStrip!.material?.name).toBe('pbr_portal_shadow_gap');
      } else if (portalFrameStyle === 'deep_portal_liner') {
        expect(built.allMeshes.some((m) => m.name.startsWith('portal_trim_collar_top_'))).toBe(true);
      } else if (portalFrameStyle === 'altbau_ogee_miter') {
        const ogee = built.allMeshes.find((m) => m.name.startsWith('portal_trim_ogee_'));
        expect(ogee).toBeDefined();
        expect(ogee!.getTotalVertices()).toBeGreaterThan(20);
        expect(ogee!.material?.name).toBe('pbr_portal_frame');
      } else if (portalFrameStyle === 'soft_curved_cove') {
        const cove = built.allMeshes.find((m) => m.name.startsWith('portal_trim_cove_'));
        expect(cove).toBeDefined();
        expect(cove!.getTotalVertices()).toBeGreaterThan(20);
        expect(cove!.material?.name).toBe('pbr_portal_frame');
      } else if (portalFrameStyle === 'fluted_pilaster_crown') {
        expect(built.allMeshes.some((m) => m.name.startsWith('portal_trim_flute_rib_'))).toBe(true);
        expect(built.allMeshes.some((m) => m.name.startsWith('portal_trim_fluted_crown_3_'))).toBe(true);
      }

      scene.dispose();
    }

    engine.dispose();
  });

  it('applies uniform metric UVs and custom columnMaterial to square, round, and profiled interior columns', () => {
    const engine = new NullEngine();

    for (const columnStyle of ['square_concrete', 'round_concrete', 'cast_iron'] as const) {
      const scene = new Scene(engine);
      const config = proceduralGalleryConfigSchema.parse({
        layoutType: 'single_hall',
        roomCount: 1,
        widthMeters: 14,
        depthMeters: 16,
        heightMeters: 4.5,
        columnStyle,
        columnMaterial: {
          albedoColor: '#dcd5c9',
          roughness: 0.72,
          metallic: 0.05,
          uvScale: 1,
          wallPreset: 'travertine_honed.webp',
        },
      });

      const plan = generateFloorPlan(config);
      const built = buildArchitecture(plan, config, scene, 'https://cdn.example');

      const colMeshes = built.allMeshes.filter((m) => m.name.startsWith('column_'));
      expect(colMeshes.length).toBeGreaterThanOrEqual(4);

      for (const mesh of colMeshes) {
        expect(mesh.material).toBeInstanceOf(PBRMaterial);
        expect(mesh.material!.name).toBe('pbr_column');
        const pbr = mesh.material as PBRMaterial;
        expect(pbr.albedoTexture).toBeInstanceOf(Texture);
        expect((pbr.albedoTexture as Texture).url).toBe(
          'https://cdn.example/api/assets/wall-textures/travertine_honed.webp',
        );
      }

      if (columnStyle === 'square_concrete') {
        const sq = colMeshes[0]!;
        const pos = sq.getVerticesData(VertexBuffer.PositionKind)!;
        const norm = sq.getVerticesData(VertexBuffer.NormalKind)!;
        const uvs = sq.getVerticesData(VertexBuffer.UVKind)!;
        for (let i = 0, j = 0; i < pos.length; i += 3, j += 2) {
          if (Math.abs(norm[i + 1]) <= 0.5) {
            const wx = sq.position.x + pos[i];
            const wy = sq.position.y + pos[i + 1];
            const wz = sq.position.z + pos[i + 2];
            const expectedU = (Math.abs(norm[i + 2]) >= Math.abs(norm[i]) ? wx : wz) / WALL_UV_TILE_METERS;
            const expectedV = wy / WALL_UV_TILE_METERS;
            expect(uvs[j]).toBeCloseTo(expectedU, 4);
            expect(uvs[j + 1]).toBeCloseTo(expectedV, 4);
          }
        }
      } else if (columnStyle === 'round_concrete') {
        const rnd = colMeshes[0]!;
        const uvs = rnd.getVerticesData(VertexBuffer.UVKind)!;
        let maxU = 0;
        let maxV = 0;
        for (let i = 0; i < uvs.length; i += 2) {
          if (uvs[i] > maxU) maxU = uvs[i];
          if (uvs[i + 1] > maxV) maxV = uvs[i + 1];
        }
        expect(maxU).toBeCloseTo((Math.PI * 0.48) / WALL_UV_TILE_METERS, 3);
        expect(maxV).toBeCloseTo(4.5 / WALL_UV_TILE_METERS, 3);
      } else {
        const shaft = colMeshes.find(
          (m) =>
            m.name.startsWith('column_iron_') &&
            !m.name.startsWith('column_iron_base_') &&
            !m.name.startsWith('column_iron_cap_'),
        );
        expect(shaft).toBeDefined();
        const uvs = shaft!.getVerticesData(VertexBuffer.UVKind)!;
        let maxV = 0;
        for (let i = 1; i < uvs.length; i += 2) {
          if (uvs[i] > maxV) maxV = uvs[i];
        }
        expect(maxV).toBeCloseTo(4.5 / WALL_UV_TILE_METERS, 3);
      }

      scene.dispose();
    }

    engine.dispose();
  });

  it('honors accentWallMaterial, skirtingMaterial, and partitionEdgeMaterial PBR definitions with legacy color fallback', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const cfg = proceduralGalleryConfigSchema.parse({
      layoutType: 'single_hall',
      widthMeters: 12,
      depthMeters: 16,
      heightMeters: 4.5,
      partitionWalls: true,
      skirtingHeightCm: 10,
      skirtingStyle: 'flush',
      accentWallMaterial: { albedoColor: '#2d4a3e', roughness: 0.72, metallic: 0.08, uvScale: 1 },
      skirtingMaterial: { albedoColor: '#1e1b18', roughness: 0.3, metallic: 0.65, uvScale: 1 },
      partitionEdgeMaterial: { albedoColor: '#c2410c', roughness: 0.25, metallic: 0.4, uvScale: 1 },
    });

    const built = buildArchitecture(generateFloorPlan(cfg), cfg, scene);
    const accentWallMesh = built.wallMeshes.find((m) => m.material?.name === 'pbr_wall_accent');
    const skirtingMesh = built.allMeshes.find((m) => m.name === 'skirting_merged');
    const partitionEdgeMesh = built.allMeshes.find((m) => m.name === 'partition_edge_merged');

    expect(accentWallMesh?.material).toBeInstanceOf(PBRMaterial);
    expect((accentWallMesh!.material as PBRMaterial).roughness).toBeCloseTo(0.72, 2);
    expect((accentWallMesh!.material as PBRMaterial).metallic).toBeCloseTo(0.08, 2);

    expect(skirtingMesh?.material).toBeInstanceOf(PBRMaterial);
    expect((skirtingMesh!.material as PBRMaterial).roughness).toBeCloseTo(0.3, 2);
    expect((skirtingMesh!.material as PBRMaterial).metallic).toBeCloseTo(0.65, 2);

    expect(partitionEdgeMesh?.material).toBeInstanceOf(PBRMaterial);
    expect((partitionEdgeMesh!.material as PBRMaterial).roughness).toBeCloseTo(0.25, 2);
    expect((partitionEdgeMesh!.material as PBRMaterial).metallic).toBeCloseTo(0.4, 2);
    scene.dispose();

    // Legacy color fallback still works for existing galleries
    const legacyScene = new Scene(engine);
    const legacyCfg = proceduralGalleryConfigSchema.parse({
      layoutType: 'single_hall',
      widthMeters: 12,
      depthMeters: 16,
      heightMeters: 4.5,
      partitionWalls: true,
      skirtingHeightCm: 10,
      skirtingStyle: 'flush',
      accentWallColor: '#474543',
      skirtingColor: '#52525b',
      partitionEdgeColor: '#d9480f',
    });
    const legacyBuilt = buildArchitecture(generateFloorPlan(legacyCfg), legacyCfg, legacyScene);
    expect(legacyBuilt.wallMeshes.some((m) => m.material?.name === 'pbr_wall_accent')).toBe(true);
    expect(legacyBuilt.allMeshes.some((m) => m.name === 'skirting_merged')).toBe(true);
    expect(legacyBuilt.allMeshes.some((m) => m.name === 'partition_edge_merged')).toBe(true);
    legacyScene.dispose();

    engine.dispose();
  });
});
