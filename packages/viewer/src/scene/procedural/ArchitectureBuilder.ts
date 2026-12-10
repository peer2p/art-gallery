import {
  AbstractMesh,
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import type { PortalFrameStyle, ProceduralGalleryConfig } from '@art-gallery/shared';
import type { FloorPlan, RoomRect, WallSegment } from './FloorPlanGenerator.js';
import { createPbrMaterial, kelvinToColor3 } from './PbrMaterialFactory.js';
import { buildGallerySkybox, hasActiveSkybox } from './SkyboxBuilder.js';
import {
  buildPerforatedWall,
  buildRecessedWindows,
  getUnobstructedWallSpans,
  planWallWindows,
} from './WindowBuilder.js';

export interface BuiltArchitecture {
  floorMeshes: AbstractMesh[];
  wallMeshes: AbstractMesh[];
  shadowCasters: AbstractMesh[];
  allMeshes: AbstractMesh[];
}

/**
 * Merges a batch of static architectural meshes that share the same material into a single
 * draw call while preserving collisions, shadow-casting, and pickability flags.
 */
function mergeArchitecturalMeshes(
  meshes: Mesh[],
  mergedName: string,
  allMeshes: AbstractMesh[],
  options: {
    material: PBRMaterial;
    isPickable?: boolean;
    checkCollisions?: boolean;
    receiveShadows?: boolean;
    shadowCasters?: AbstractMesh[];
  },
): void {
  if (meshes.length === 0) return;
  for (const m of meshes) {
    m.material = options.material;
    m.computeWorldMatrix(true);
  }
  const result =
    meshes.length === 1
      ? meshes[0]
      : Mesh.MergeMeshes(meshes, true, true, undefined, false, false);
  if (result) {
    result.name = mergedName;
    result.material = options.material;
    result.isPickable = options.isPickable ?? false;
    if (options.checkCollisions) result.checkCollisions = true;
    if (options.receiveShadows) result.receiveShadows = true;
    options.shadowCasters?.push(result);
    allMeshes.push(result);
    return;
  }
  for (const m of meshes) {
    m.isPickable = options.isPickable ?? false;
    if (options.checkCollisions) m.checkCollisions = true;
    if (options.receiveShadows) m.receiveShadows = true;
    options.shadowCasters?.push(m);
    allMeshes.push(m);
  }
}

/**
 * Rewrites a floor mesh's UV coordinates into continuous world-space coordinates
 * normalized by the reference hall dimensions so all halls and corridors share the
 * exact same texel density and align seamlessly across room-to-corridor thresholds.
 */
export function applyWorldSpaceFloorUVs(
  mesh: Mesh,
  centerX: number,
  centerZ: number,
  refWidth: number,
  refDepth: number,
): void {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  if (!positions) return;
  const safeRefW = Math.max(refWidth, 1);
  const safeRefD = Math.max(refDepth, 1);
  const uvs = new Float32Array((positions.length / 3) * 2);
  for (let i = 0, j = 0; i < positions.length; i += 3, j += 2) {
    const worldX = centerX + positions[i];
    const worldZ = centerZ + positions[i + 2];
    uvs[j] = worldX / safeRefW;
    uvs[j + 1] = worldZ / safeRefD;
  }
  mesh.setVerticesData(VertexBuffer.UVKind, uvs);
}

/**
 * Uniform metric tile size (in meters) for world-space wall UV coordinates.
 * Using the same horizontal and vertical reference size ensures square 1:1 wall textures
 * (brick, concrete panels, stone, wood slats, plaster) never stretch horizontally
 * regardless of room width or ceiling height, so UV Scale 1x1 renders at true 2.5m x 2.5m scale.
 */
export const WALL_UV_TILE_METERS = 2.5;

/**
 * Rewrites a wall mesh's UV coordinates into continuous world-space triplanar coordinates
 * normalized by the reference horizontal and vertical tile dimensions so every wall face,
 * portal lintel, partition side, jamb reveal, and corner pillar shares identical texel
 * density and seamless horizontal/vertical alignment without stretching or squashing.
 */
export function applyWorldSpaceWallUVs(
  mesh: Mesh,
  posX: number,
  posY: number,
  posZ: number,
  rotationY: number,
  refHorizontal: number,
  refHeight: number,
): void {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  const normals = mesh.getVerticesData(VertexBuffer.NormalKind);
  if (!positions || !normals) return;

  const safeRefH = Math.max(refHorizontal, 1);
  const safeRefV = Math.max(refHeight, 1);
  const cosY = Math.cos(rotationY);
  const sinY = Math.sin(rotationY);
  const runsAlongX = Math.abs(cosY) >= Math.abs(sinY);
  const uvs = new Float32Array((positions.length / 3) * 2);

  for (let i = 0, j = 0; i < positions.length; i += 3, j += 2) {
    const lx = positions[i];
    const ly = positions[i + 1];
    const lz = positions[i + 2];
    const lnx = normals[i];
    const lny = normals[i + 1];
    const lnz = normals[i + 2];

    const wx = posX + lx * cosY + lz * sinY;
    const wy = posY + ly;
    const wz = posZ - lx * sinY + lz * cosY;

    const wnx = lnx * cosY + lnz * sinY;
    const wny = lny;
    const wnz = -lnx * sinY + lnz * cosY;

    if (Math.abs(wny) > 0.5) {
      // Horizontal faces (lintel soffits, partition tops, window sills/soffits)
      uvs[j] = (runsAlongX ? wx : wz) / safeRefH;
      uvs[j + 1] = (runsAlongX ? wz : wx) / safeRefV;
    } else if (Math.abs(wnz) >= Math.abs(wnx)) {
      // North / South facing vertical surfaces
      uvs[j] = wx / safeRefH;
      uvs[j + 1] = wy / safeRefV;
    } else {
      // East / West facing vertical surfaces (including wall sides, jambs, partition end caps)
      uvs[j] = wz / safeRefH;
      uvs[j + 1] = wy / safeRefV;
    }
  }

  mesh.setVerticesData(VertexBuffer.UVKind, uvs);
}

/**
 * Builds the 3D architectural geometry for a FloorPlan using 100% PBRMaterial:
 * thick walls with optional accent colors, upper clerestory coves, framed portals,
 * skirting styles, multiple skylight/architectural ceilings, structural columns,
 * daylight window reveals, and ceiling track spotlight rails (ThinInstance).
 */
export function buildArchitecture(
  plan: FloorPlan,
  config: ProceduralGalleryConfig,
  scene: Scene,
  apiBase = '',
): BuiltArchitecture {
  const floorMeshes: AbstractMesh[] = [];
  const wallMeshes: AbstractMesh[] = [];
  const shadowCasters: AbstractMesh[] = [];
  const allMeshes: AbstractMesh[] = [];

  const wallMat = createPbrMaterial('pbr_wall', config.wallMaterial, scene, apiBase, false);
  const floorMat = createPbrMaterial('pbr_floor', config.floorMaterial, scene, apiBase, true);
  const ceilingMat = createPbrMaterial('pbr_ceiling', config.ceilingMaterial, scene, apiBase, false);
  const ceilingStructMat = config.ceilingStructureMaterial
    ? createPbrMaterial('pbr_ceiling_structure', config.ceilingStructureMaterial, scene, apiBase, false)
    : ceilingMat;
  const ceilingAccentMat = config.ceilingAccentMaterial
    ? createPbrMaterial('pbr_ceiling_accent', config.ceilingAccentMaterial, scene, apiBase, false)
    : ceilingStructMat;
  const ceilingGlassMat = config.ceilingGlassMaterial
    ? (() => {
        const m = createPbrMaterial('pbr_ceiling_glass', config.ceilingGlassMaterial, scene, apiBase, false);
        m.backFaceCulling = false;
        return m;
      })()
    : (() => {
        const m = new PBRMaterial('pbr_ceiling_glass', scene);
        m.albedoColor = Color3.FromHexString('#d9ecfa');
        m.roughness = 0.06;
        m.metallic = 0.08;
        m.alpha = 0.24;
        m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        m.backFaceCulling = false;
        m.clearCoat.isEnabled = true;
        m.clearCoat.intensity = 0.85;
        m.clearCoat.roughness = 0.05;
        return m;
      })();

  const accentWallMat = config.accentWallMaterial
    ? createPbrMaterial('pbr_wall_accent', config.accentWallMaterial, scene, apiBase, false)
    : config.accentWallColor
      ? createPbrMaterial(
          'pbr_wall_accent',
          { ...config.wallMaterial, albedoColor: config.accentWallColor },
          scene,
          apiBase,
          false,
        )
      : null;

  const partitionEdgeMat = config.partitionEdgeMaterial
    ? createPbrMaterial('pbr_partition_edge', config.partitionEdgeMaterial, scene, apiBase, false)
    : config.partitionEdgeColor
      ? (() => {
          const m = new PBRMaterial('pbr_partition_edge', scene);
          m.albedoColor = Color3.FromHexString(config.partitionEdgeColor);
          m.roughness = 0.45;
          m.metallic = 0.02;
          return m;
        })()
      : null;

  const coveWhiteMat = new PBRMaterial('pbr_upper_cove', scene);
  coveWhiteMat.albedoColor = Color3.FromHexString('#ffffff');
  coveWhiteMat.roughness = 0.9;
  coveWhiteMat.metallic = 0;

  const skirtingStyle = config.skirtingStyle ?? 'flush';
  const skirtingMat = config.skirtingMaterial
    ? createPbrMaterial('pbr_skirting', config.skirtingMaterial, scene, apiBase, false)
    : (() => {
        const m = new PBRMaterial('pbr_skirting', scene);
        m.albedoColor = Color3.FromHexString(
          skirtingStyle === 'shadow_gap' ? '#18181b' : (config.skirtingColor ?? '#3f3f46'),
        );
        m.roughness = skirtingStyle === 'shadow_gap' ? 0.95 : 0.55;
        m.metallic = skirtingStyle === 'vent_grille' ? 0.35 : 0.05;
        return m;
      })();

  const trackStyle = config.trackStyle ?? 'wall_wash';
  const trackMat = new PBRMaterial('pbr_track_rail', scene);
  trackMat.albedoColor = Color3.FromHexString(
    trackStyle === 'recessed_slot' || trackStyle === 'suspended_cable' ? '#27272a' : '#e4e4e7',
  );
  trackMat.roughness = 0.35;
  trackMat.metallic = trackStyle === 'suspended_cable' ? 0.65 : 0.25;

  const spotColor = kelvinToColor3(config.spotColorTempKelvin ?? 3600);
  const lensMat = new PBRMaterial('pbr_spot_lens', scene);
  lensMat.albedoColor = spotColor;
  lensMat.emissiveColor = spotColor.scale(1.6);
  lensMat.roughness = 0.1;
  lensMat.metallic = 0;

  const woodTrimMat = new PBRMaterial('pbr_wood_trim', scene);
  woodTrimMat.albedoColor = Color3.FromHexString('#b08659');
  woodTrimMat.roughness = 0.52;
  woodTrimMat.metallic = 0.02;

  const portalFrameMat = config.portalFrameMaterial
    ? createPbrMaterial('pbr_portal_frame', config.portalFrameMaterial, scene, apiBase, false)
    : woodTrimMat;
  const customColumnMat = config.columnMaterial
    ? createPbrMaterial('pbr_column', config.columnMaterial, scene, apiBase, false)
    : null;

  const portalShadowGapMat =
    (config.portalFrameStyle ?? 'frameless') === 'shadow_gap_reveal'
      ? (() => {
          const m = new PBRMaterial('pbr_portal_shadow_gap', scene);
          m.albedoColor = Color3.FromHexString('#18181b');
          m.roughness = 0.92;
          m.metallic = 0.04;
          return m;
        })()
      : null;

  const ceilingStyle = config.ceilingStyle ?? 'skylight_beams';
  const skirtingH = (config.skirtingHeightCm ?? 10) / 100;
  const upperCoveH = Math.max(0, config.upperCoveHeightMeters ?? 0);

  // 1. Floors & Ceilings per room
  const wallT = config.wallThicknessMeters ?? 0.35;
  for (const room of plan.rooms) {
    // Sub-millimeter Y layering prevents WebGL Z-fighting where hall & corridor thresholds meet
    const floorLayerY = room.kind === 'hall' ? 0 : room.id.startsWith('corridor_seg_') ? 0.0008 : 0.0004;
    const floor = MeshBuilder.CreateGround(
      `floor_${room.id}`,
      { width: room.width + wallT, height: room.depth + wallT },
      scene,
    );
    applyWorldSpaceFloorUVs(floor, room.centerX, room.centerZ, config.widthMeters, config.depthMeters);
    floor.position = new Vector3(room.centerX, floorLayerY, room.centerZ);
    floor.material = floorMat;
    floor.checkCollisions = true;
    floor.receiveShadows = true;
    floorMeshes.push(floor);
    allMeshes.push(floor);

    if (ceilingStyle === 'luminous_grid') {
      buildLuminousGridCeiling(room, ceilingStructMat, ceilingAccentMat, ceilingGlassMat, scene, allMeshes, floorLayerY);
    } else if (ceilingStyle === 'skylight_beams' && room.kind === 'hall') {
      buildSkylightBeamCeiling(room, config, wallT, ceilingMat, ceilingStructMat, ceilingAccentMat, ceilingGlassMat, scene, shadowCasters, allMeshes);
    } else if ((ceilingStyle === 'pitched_truss_skylight' || ceilingStyle === 'pitched_truss_closed') && room.kind === 'hall') {
      buildPitchedTrussSkylightCeiling(
        room,
        config,
        wallT,
        ceilingMat,
        ceilingStructMat,
        ceilingAccentMat,
        wallMat,
        ceilingGlassMat,
        ceilingStyle === 'pitched_truss_skylight',
        scene,
        shadowCasters,
        allMeshes,
      );
    } else if (ceilingStyle === 'pitched_panel_skylights' && room.kind === 'hall') {
      buildPitchedPanelSkylightsCeiling(room, config, wallT, ceilingMat, ceilingStructMat, ceilingAccentMat, wallMat, ceilingGlassMat, lensMat, scene, allMeshes);
    } else if (ceilingStyle === 'wood_slat_perimeter_skylight' && room.kind === 'hall') {
      const slatMat = config.ceilingAccentMaterial
        ? ceilingAccentMat
        : config.ceilingStructureMaterial
          ? ceilingStructMat
          : woodTrimMat;
      buildWoodSlatPerimeterSkylightCeiling(room, config, wallT, ceilingMat, ceilingStructMat, ceilingGlassMat, slatMat, scene, shadowCasters, allMeshes);
    } else if (ceilingStyle === 'exposed_joists') {
      buildExposedJoistsCeiling(room, config, wallT, ceilingMat, ceilingStructMat, ceilingAccentMat, lensMat, scene, shadowCasters, allMeshes, floorLayerY);
    } else if (ceilingStyle === 'baffle_skylight' && room.kind === 'hall') {
      buildBaffleSkylightCeiling(room, config, wallT, ceilingMat, ceilingStructMat, ceilingAccentMat, ceilingGlassMat, scene, shadowCasters, allMeshes);
    } else if (ceilingStyle === 'ribbed_led_canopy') {
      buildRibbedLedCanopyCeiling(room, config, wallT, ceilingMat, ceilingStructMat, ceilingAccentMat, lensMat, scene, shadowCasters, allMeshes);
    } else if (ceilingStyle === 'oculus_sky' && room.kind === 'hall') {
      buildOculusSkyCeiling(room, wallT, ceilingMat, ceilingStructMat, ceilingAccentMat, ceilingGlassMat, lensMat, scene, allMeshes);
    } else if ((ceilingStyle === 'coffered_sky_grid' || ceilingStyle === 'coffered_accent_grid') && room.kind === 'hall') {
      buildCofferedSkyGridCeiling(
        room,
        wallT,
        ceilingMat,
        ceilingStructMat,
        ceilingAccentMat,
        ceilingGlassMat,
        ceilingStyle === 'coffered_sky_grid',
        scene,
        shadowCasters,
        allMeshes,
      );
    } else if (ceilingStyle === 'coffered') {
      buildCofferedCeiling(room, wallT, ceilingMat, ceilingStructMat, ceilingAccentMat, lensMat, scene, shadowCasters, allMeshes);
    } else {
      buildFlatRecessedCeiling(room, ceilingMat, ceilingAccentMat, Boolean(config.ceilingAccentMaterial), lensMat, scene, allMeshes, floorLayerY);
    }
  }

  // 2. Architectural Walls, Accent Edges, Upper Clerestory Cove, Skirting & Portal Trim
  const windowStyle = config.windowStyle ?? 'none';
  const windowPlans = planWallWindows(plan.rooms, plan.walls, windowStyle, skirtingH, upperCoveH);

  const portalFrameStyle = config.portalFrameStyle ?? 'frameless';
  const partitionEdgeParts: Mesh[] = [];
  const upperCoveParts: Mesh[] = [];
  const skirtingParts: Mesh[] = [];
  const skirtingVentParts: Mesh[] = [];
  const louverMat =
    skirtingStyle === 'vent_grille'
      ? (() => {
          const m = new PBRMaterial('pbr_skirting_louver', scene);
          m.albedoColor = Color3.FromHexString('#1f1f22');
          m.roughness = 0.4;
          m.metallic = 0.5;
          return m;
        })()
      : null;

  for (const seg of plan.walls) {
    const useAccent = accentWallMat !== null && (seg.side === 'east' || (seg.side === 'north' && seg.roomId !== 'room_0'));
    const activeWallMat = useAccent ? accentWallMat : wallMat;
    const isRecessedPlinth = skirtingStyle === 'recessed_plinth' && skirtingH > 0.005 && seg.hasSkirting;
    const wallBottomY = isRecessedPlinth ? skirtingH : 0;
    const wallH = isRecessedPlinth ? Math.max(0.5, seg.height - skirtingH) : seg.height;
    const wallY = isRecessedPlinth ? skirtingH + wallH / 2 : seg.centerY;
    const winPlan = windowPlans.get(seg.id);

    if (winPlan) {
      buildPerforatedWall(
        winPlan,
        wallBottomY,
        wallBottomY + wallH,
        activeWallMat,
        scene,
        wallMeshes,
        allMeshes,
        WALL_UV_TILE_METERS,
        WALL_UV_TILE_METERS,
      );
    } else {
      const wall = MeshBuilder.CreateBox(
        seg.id,
        { width: seg.length, height: wallH, depth: seg.thickness },
        scene,
      );
      wall.position = new Vector3(seg.centerX, wallY, seg.centerZ);
      wall.rotation.y = seg.rotationY;
      applyWorldSpaceWallUVs(
        wall,
        seg.centerX,
        wallY,
        seg.centerZ,
        seg.rotationY,
        WALL_UV_TILE_METERS,
        WALL_UV_TILE_METERS,
      );
      wall.material = activeWallMat;
      wall.checkCollisions = true;
      wall.receiveShadows = true;
      if (seg.isDisplayWall) {
        wallMeshes.push(wall);
      }
      // Only interior partition walls cast shadows; outer perimeter walls must not blanket-shadow the floor
      if (seg.side === 'partition') {
        shadowCasters.push(wall);
      }
      allMeshes.push(wall);
    }

    // Optional accent-colored end-caps on freestanding partition walls
    if (seg.side === 'partition' && partitionEdgeMat) {
      const tangentX = Math.cos(seg.rotationY);
      const tangentZ = -Math.sin(seg.rotationY);
      for (const sign of [-1, 1]) {
        const cap = MeshBuilder.CreateBox(
          `partition_edge_${seg.id}_${sign > 0 ? 'r' : 'l'}`,
          { width: 0.04, height: seg.height + 0.004, depth: seg.thickness + 0.006 },
          scene,
        );
        cap.position = new Vector3(
          seg.centerX + tangentX * sign * (seg.length / 2),
          seg.centerY,
          seg.centerZ + tangentZ * sign * (seg.length / 2),
        );
        cap.rotation.y = seg.rotationY;
        partitionEdgeParts.push(cap);
      }
    }

    // Optional upper white clerestory band above colored walls
    if (upperCoveH > 0.05 && seg.hasSkirting && seg.side !== 'partition' && seg.height > upperCoveH + 1.2) {
      const coveSpans = winPlan
        ? getUnobstructedWallSpans(seg.length, winPlan.openings, seg.height - upperCoveH, seg.height)
        : ([[-seg.length / 2, seg.length / 2]] as [number, number][]);
      const tangentX = Math.cos(seg.rotationY);
      const tangentZ = -Math.sin(seg.rotationY);
      coveSpans.forEach(([x0, x1], sIdx) => {
        const spanLen = x1 - x0;
        const spanCx = (x0 + x1) / 2;
        const band = MeshBuilder.CreateBox(
          `upper_cove_${seg.id}_${sIdx}`,
          { width: spanLen + 0.006, height: upperCoveH, depth: seg.thickness + 0.012 },
          scene,
        );
        band.position = new Vector3(
          seg.centerX + tangentX * spanCx,
          seg.height - upperCoveH / 2,
          seg.centerZ + tangentZ * spanCx,
        );
        band.rotation.y = seg.rotationY;
        upperCoveParts.push(band);
      });
    }

    // Skirting / Shadow-gap / Vent-grille / Inward-recessed floating plinth baseboard
    if (skirtingH > 0.005 && seg.hasSkirting) {
      const effectiveH = skirtingStyle === 'shadow_gap' ? Math.min(skirtingH, 0.05) : skirtingH;
      const skirtDepth =
        skirtingStyle === 'recessed_plinth'
          ? Math.max(0.08, seg.thickness - 0.1)
          : seg.thickness + (skirtingStyle === 'shadow_gap' ? 0.008 : 0.025);
      const skirtSpans = winPlan
        ? getUnobstructedWallSpans(seg.length, winPlan.openings, 0, effectiveH)
        : ([[-seg.length / 2, seg.length / 2]] as [number, number][]);
      const tangentX = Math.cos(seg.rotationY);
      const tangentZ = -Math.sin(seg.rotationY);

      skirtSpans.forEach(([x0, x1], sIdx) => {
        const spanLen = x1 - x0;
        const spanCx = (x0 + x1) / 2;
        const skirtWidth =
          skirtingStyle === 'recessed_plinth' ? Math.max(0.1, spanLen - 0.04) : spanLen + 0.01;
        const skirt = MeshBuilder.CreateBox(
          `skirting_${seg.id}_${sIdx}`,
          { width: skirtWidth, height: effectiveH, depth: skirtDepth },
          scene,
        );
        skirt.position = new Vector3(
          seg.centerX + tangentX * spanCx,
          effectiveH / 2,
          seg.centerZ + tangentZ * spanCx,
        );
        skirt.rotation.y = seg.rotationY;
        skirtingParts.push(skirt);

        if (skirtingStyle === 'vent_grille' && effectiveH >= 0.08 && louverMat) {
          for (const frac of [0.32, 0.68]) {
            const slat = MeshBuilder.CreateBox(
              `skirting_vent_${seg.id}_${sIdx}_${frac}`,
              { width: spanLen + 0.014, height: 0.014, depth: skirtDepth + 0.008 },
              scene,
            );
            slat.position = new Vector3(
              seg.centerX + tangentX * spanCx,
              effectiveH * frac,
              seg.centerZ + tangentZ * spanCx,
            );
            slat.rotation.y = seg.rotationY;
            skirtingVentParts.push(slat);
          }
        }
      });
    }

    // Optional architectural portal frame casing around doorway openings (profile decoupled from material)
    if (portalFrameStyle !== 'frameless' && seg.id.endsWith('_lintel')) {
      buildPortalFrame(
        seg,
        portalFrameStyle,
        portalFrameMat,
        portalShadowGapMat,
        scene,
        allMeshes,
      );
    }
  }

  if (partitionEdgeMat) {
    mergeArchitecturalMeshes(partitionEdgeParts, 'partition_edge_merged', allMeshes, {
      material: partitionEdgeMat,
    });
  }
  mergeArchitecturalMeshes(upperCoveParts, 'upper_cove_merged', allMeshes, {
    material: coveWhiteMat,
    receiveShadows: true,
  });
  mergeArchitecturalMeshes(skirtingParts, 'skirting_merged', allMeshes, {
    material: skirtingMat,
    receiveShadows: true,
  });
  if (louverMat) {
    mergeArchitecturalMeshes(skirtingVentParts, 'skirting_vent_merged', allMeshes, {
      material: louverMat,
    });
  }

  // 3. Structural Interior Columns
  const columnStyle = config.columnStyle ?? 'none';
  if (columnStyle !== 'none') {
    buildInteriorColumns(plan.rooms, columnStyle, wallMat, customColumnMat, scene, shadowCasters, allMeshes);
  }

  // 4. Optional Exterior Skybox & Recessed Architectural Daylight Windows
  const skyboxActive = hasActiveSkybox(config);
  if (skyboxActive) {
    const skyboxMesh = buildGallerySkybox(config, scene, apiBase);
    if (skyboxMesh) {
      allMeshes.push(skyboxMesh);
    }
  }

  if (windowPlans.size > 0) {
    const frostedWindowSkyMat = new PBRMaterial('pbr_window_frosted_sky', scene);
    frostedWindowSkyMat.albedoColor = Color3.FromHexString('#e6f2ff');
    frostedWindowSkyMat.emissiveColor = Color3.FromHexString('#dceeff').scale(1.1);
    frostedWindowSkyMat.roughness = 0.2;
    frostedWindowSkyMat.metallic = 0;

    buildRecessedWindows(windowPlans, {
      wallMat,
      accentWallMat,
      skyMat: frostedWindowSkyMat,
      skirtingH,
      upperCoveH,
      windowGlazing: config.windowGlazing,
      hasSkybox: skyboxActive,
      scene,
      wallMeshes,
      shadowCasters,
      allMeshes,
    });
  }

  // 5. Ceiling Track Spotlight Rails & Instanced Fixtures
  if (config.trackRailsEnabled ?? true) {
    buildTrackLightingFixtures(plan.walls, config, trackMat, lensMat, scene, allMeshes);
  }

  // 6. Optional Raised Wooden Side Terraces (entrance boardwalk platforms)
  if (config.woodenSideDecks) {
    buildWoodenSideDecks(plan.rooms, scene, floorMeshes, allMeshes);
  }

  return { floorMeshes, wallMeshes, shadowCasters, allMeshes };
}

/**
 * Builds the 3D portal frame profile around a doorway lintel segment using the gallery's
 * configured portalFrameMaterial. Every profile uses exact non-overlapping joints with
 * zero unintended header overhang and world-proportional UVs.
 */
function buildPortalFrame(
  seg: WallSegment,
  style: Exclude<PortalFrameStyle, 'frameless'>,
  frameMat: PBRMaterial,
  shadowGapMat: PBRMaterial | null,
  scene: Scene,
  allMeshes: AbstractMesh[],
): void {
  const portalHeight = seg.centerY - seg.height / 2;
  if (portalHeight <= 1.5) return;

  const halfOpenW = seg.length / 2;
  const halfWallT = seg.thickness / 2;
  const tangentX = Math.cos(seg.rotationY);
  const tangentZ = -Math.sin(seg.rotationY);
  const normalX = Math.sin(seg.rotationY);
  const normalZ = Math.cos(seg.rotationY);

  const addPart = (
    name: string,
    width: number,
    height: number,
    depth: number,
    localX: number,
    centerY: number,
    localZ: number,
    mat: PBRMaterial = frameMat,
  ) => {
    if (width <= 0.002 || height <= 0.002 || depth <= 0.002) return;
    const mesh = MeshBuilder.CreateBox(name, { width, height, depth }, scene);
    const wx = seg.centerX + tangentX * localX + normalX * localZ;
    const wz = seg.centerZ + tangentZ * localX + normalZ * localZ;
    mesh.position = new Vector3(wx, centerY, wz);
    mesh.rotation.y = seg.rotationY;
    applyWorldSpaceWallUVs(mesh, wx, centerY, wz, seg.rotationY, 2.0, 2.0);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    allMeshes.push(mesh);
  };

  if (style === 'wood_trim') {
    // Flush rectangular block frame: header spans exact opening width, jambs sit cleanly beneath
    const trimT = 0.065;
    const trimDepth = seg.thickness + 0.04;
    addPart(`portal_trim_top_${seg.id}`, seg.length, trimT, trimDepth, 0, portalHeight - trimT / 2, 0);
    const jambH = portalHeight - trimT;
    for (const sign of [-1, 1]) {
      addPart(
        `portal_trim_jamb_${seg.id}_${sign > 0 ? 'r' : 'l'}`,
        trimT,
        jambH,
        trimDepth,
        sign * (halfOpenW - trimT / 2),
        jambH / 2,
        0,
      );
    }
    return;
  }

  if (style === 'slim_casing') {
    const linerT = 0.032;
    const linerDepth = seg.thickness + 0.004;
    const jambH = portalHeight - linerT;
    addPart(`portal_trim_top_${seg.id}`, seg.length, linerT, linerDepth, 0, portalHeight - linerT / 2, 0);
    for (const sign of [-1, 1]) {
      addPart(
        `portal_trim_jamb_${seg.id}_${sign > 0 ? 'r' : 'l'}`,
        linerT,
        jambH,
        linerDepth,
        sign * (halfOpenW - linerT / 2),
        jambH / 2,
        0,
      );
    }

    const faceW = 0.075;
    const faceProj = 0.018;
    const faceOverWall = faceW - linerT;
    for (const zSign of [-1, 1]) {
      const zFace = zSign * (halfWallT + faceProj / 2);
      const faceTag = zSign > 0 ? 'f' : 'b';
      addPart(
        `portal_trim_face_top_${seg.id}_${faceTag}`,
        seg.length + faceOverWall * 2,
        faceW,
        faceProj,
        0,
        jambH + faceW / 2,
        zFace,
      );
      for (const sign of [-1, 1]) {
        addPart(
          `portal_trim_face_jamb_${seg.id}_${faceTag}_${sign > 0 ? 'r' : 'l'}`,
          faceW,
          jambH,
          faceProj,
          sign * (halfOpenW - linerT + faceW / 2),
          jambH / 2,
          zFace,
        );
      }
    }
    return;
  }

  if (style === 'stepped_architrave') {
    const linerT = 0.04;
    const linerDepth = seg.thickness + 0.016;
    const jambH = portalHeight - linerT;
    addPart(`portal_trim_top_${seg.id}`, seg.length, linerT, linerDepth, 0, portalHeight - linerT / 2, 0);
    for (const sign of [-1, 1]) {
      addPart(
        `portal_trim_jamb_${seg.id}_${sign > 0 ? 'r' : 'l'}`,
        linerT,
        jambH,
        linerDepth,
        sign * (halfOpenW - linerT / 2),
        jambH / 2,
        0,
      );
    }

    const t1W = 0.1;
    const t1Proj = 0.018;
    const t1Over = t1W - linerT;
    const t2W = 0.048;
    const t2Proj = 0.016;
    const t2Over = t2W - linerT;

    for (const zSign of [-1, 1]) {
      const faceTag = zSign > 0 ? 'f' : 'b';
      const z1 = zSign * (halfWallT + t1Proj / 2);
      const z2 = zSign * (halfWallT + t1Proj + t2Proj / 2);

      // Outer stepped band
      addPart(
        `portal_trim_step1_top_${seg.id}_${faceTag}`,
        seg.length + t1Over * 2,
        t1W,
        t1Proj,
        0,
        jambH + t1W / 2,
        z1,
      );
      for (const sign of [-1, 1]) {
        addPart(
          `portal_trim_step1_jamb_${seg.id}_${faceTag}_${sign > 0 ? 'r' : 'l'}`,
          t1W,
          jambH,
          t1Proj,
          sign * (halfOpenW - linerT + t1W / 2),
          jambH / 2,
          z1,
        );
      }

      // Inner raised fillet step
      addPart(
        `portal_trim_step2_top_${seg.id}_${faceTag}`,
        seg.length + t2Over * 2,
        t2W,
        t2Proj,
        0,
        jambH + t2W / 2,
        z2,
      );
      for (const sign of [-1, 1]) {
        addPart(
          `portal_trim_step2_jamb_${seg.id}_${faceTag}_${sign > 0 ? 'r' : 'l'}`,
          t2W,
          jambH,
          t2Proj,
          sign * (halfOpenW - linerT + t2W / 2),
          jambH / 2,
          z2,
        );
      }
    }
    return;
  }

  if (style === 'classical_cornice') {
    const linerT = 0.045;
    const linerDepth = seg.thickness + 0.016;
    const jambH = portalHeight - linerT;
    addPart(`portal_trim_top_${seg.id}`, seg.length, linerT, linerDepth, 0, portalHeight - linerT / 2, 0);
    for (const sign of [-1, 1]) {
      addPart(
        `portal_trim_jamb_${seg.id}_${sign > 0 ? 'r' : 'l'}`,
        linerT,
        jambH,
        linerDepth,
        sign * (halfOpenW - linerT / 2),
        jambH / 2,
        0,
      );
    }

    const plinthH = Math.min(0.22, jambH * 0.12);
    const plinthW = 0.125;
    const plinthProj = 0.036;
    const pilW = 0.105;
    const pilProj = 0.024;
    const pilH = Math.max(0.2, jambH - plinthH);
    const friezeH = 0.11;
    const friezeProj = 0.028;
    const corniceH = 0.055;
    const corniceProj = 0.058;
    const corniceOver = 0.045;
    const pilOverWall = pilW - linerT;

    for (const zSign of [-1, 1]) {
      const faceTag = zSign > 0 ? 'f' : 'b';
      for (const sign of [-1, 1]) {
        const sTag = sign > 0 ? 'r' : 'l';
        addPart(
          `portal_trim_plinth_${seg.id}_${faceTag}_${sTag}`,
          plinthW,
          plinthH,
          plinthProj,
          sign * (halfOpenW - linerT + plinthW / 2),
          plinthH / 2,
          zSign * (halfWallT + plinthProj / 2),
        );
        addPart(
          `portal_trim_pilaster_${seg.id}_${faceTag}_${sTag}`,
          pilW,
          pilH,
          pilProj,
          sign * (halfOpenW - linerT + pilW / 2),
          plinthH + pilH / 2,
          zSign * (halfWallT + pilProj / 2),
        );
      }
      addPart(
        `portal_trim_frieze_${seg.id}_${faceTag}`,
        seg.length + pilOverWall * 2,
        friezeH,
        friezeProj,
        0,
        jambH + friezeH / 2,
        zSign * (halfWallT + friezeProj / 2),
      );
      addPart(
        `portal_trim_cornice_${seg.id}_${faceTag}`,
        seg.length + (pilOverWall + corniceOver) * 2,
        corniceH,
        corniceProj,
        0,
        jambH + friezeH + corniceH / 2,
        zSign * (halfWallT + corniceProj / 2),
      );
    }
    return;
  }

  if (style === 'shadow_gap_reveal') {
    const linerT = 0.035;
    const linerDepth = seg.thickness + 0.008;
    const jambH = portalHeight - linerT;
    addPart(`portal_trim_top_${seg.id}`, seg.length, linerT, linerDepth, 0, portalHeight - linerT / 2, 0);
    for (const sign of [-1, 1]) {
      addPart(
        `portal_trim_jamb_${seg.id}_${sign > 0 ? 'r' : 'l'}`,
        linerT,
        jambH,
        linerDepth,
        sign * (halfOpenW - linerT / 2),
        jambH / 2,
        0,
      );
    }

    const gapW = 0.016;
    const gapProj = 0.006;
    const gapMat = shadowGapMat ?? frameMat;
    for (const zSign of [-1, 1]) {
      const faceTag = zSign > 0 ? 'f' : 'b';
      const zGap = zSign * (halfWallT + gapProj / 2);
      addPart(
        `portal_trim_shadow_top_${seg.id}_${faceTag}`,
        seg.length + gapW * 2,
        gapW,
        gapProj,
        0,
        portalHeight + gapW / 2,
        zGap,
        gapMat,
      );
      for (const sign of [-1, 1]) {
        addPart(
          `portal_trim_shadow_jamb_${seg.id}_${faceTag}_${sign > 0 ? 'r' : 'l'}`,
          gapW,
          portalHeight,
          gapProj,
          sign * (halfOpenW + gapW / 2),
          portalHeight / 2,
          zGap,
          gapMat,
        );
      }
    }
    return;
  }

  // Build a continuous 45-degree mitered 2D molding profile along the U-shaped doorway perimeter
  const addMiteredProfileCasing = (
    namePrefix: string,
    profile: ReadonlyArray<readonly [u: number, z: number]>,
    linerT: number,
  ) => {
    const innerHalfW = Math.max(0.1, halfOpenW - linerT);
    const innerTopY = Math.max(0.2, portalHeight - linerT);
    const nPts = profile.length;
    if (nPts < 2) return;

    // Precompute cumulative arc length along the cross-section for uniform V/U texture mapping
    const arcLen: number[] = [0];
    for (let k = 1; k < nPts; k++) {
      const du = profile[k][0] - profile[k - 1][0];
      const dz = profile[k][1] - profile[k - 1][1];
      arcLen.push(arcLen[k - 1] + Math.hypot(du, dz));
    }

    for (const zSign of [-1, 1]) {
      const faceTag = zSign > 0 ? 'f' : 'b';
      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];

      const stationPoint = (station: 0 | 1 | 2 | 3, u: number, z: number): [number, number, number] => {
        const pz = zSign * (halfWallT + z);
        if (station === 0) return [-innerHalfW - u, 0, pz];
        if (station === 1) return [-innerHalfW - u, innerTopY + u, pz];
        if (station === 2) return [innerHalfW + u, innerTopY + u, pz];
        return [innerHalfW + u, 0, pz];
      };

      // Emit 3 separate mitered legs (left jamb, top header, right jamb) for crisp 45° miter creases
      const legs: ReadonlyArray<readonly [0 | 1 | 2 | 3, 0 | 1 | 2 | 3, number]> = [
        [0, 1, innerTopY],
        [1, 2, innerHalfW * 2],
        [2, 3, innerTopY],
      ];

      for (const [s0, s1, legLen] of legs) {
        const base = positions.length / 3;
        for (let k = 0; k < nPts; k++) {
          const [u, z] = profile[k];
          const p0 = stationPoint(s0, u, z);
          const p1 = stationPoint(s1, u, z);
          positions.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
          const uCoord = arcLen[k] / 2.0;
          uvs.push(uCoord, 0, uCoord, legLen / 2.0);
        }
        for (let k = 0; k < nPts - 1; k++) {
          const a = base + k * 2;
          const b = base + k * 2 + 1;
          const d = base + (k + 1) * 2;
          const c = base + (k + 1) * 2 + 1;
          if (zSign > 0) {
            indices.push(a, d, c, a, c, b);
          } else {
            indices.push(a, c, d, a, b, c);
          }
        }
      }

      const normals: number[] = [];
      VertexData.ComputeNormals(positions, indices, normals);
      const mesh = new Mesh(`${namePrefix}_${seg.id}_${faceTag}`, scene);
      const vd = new VertexData();
      vd.positions = positions;
      vd.indices = indices;
      vd.normals = normals;
      vd.uvs = uvs;
      vd.applyToMesh(mesh);

      mesh.position = new Vector3(seg.centerX, 0, seg.centerZ);
      mesh.rotation.y = seg.rotationY;
      mesh.material = frameMat;
      mesh.isPickable = false;
      mesh.receiveShadows = true;
      allMeshes.push(mesh);
    }
  };

  if (style === 'altbau_ogee_miter') {
    // Classic European Altbau / Berliner Profil mitered casing with inner fillet, deep cove, ogee wave, and outer bead
    const linerT = 0.036;
    const linerDepth = seg.thickness + 0.008;
    const jambH = portalHeight - linerT;
    addPart(`portal_trim_top_${seg.id}`, seg.length, linerT, linerDepth, 0, portalHeight - linerT / 2, 0);
    for (const sign of [-1, 1]) {
      addPart(
        `portal_trim_jamb_${seg.id}_${sign > 0 ? 'r' : 'l'}`,
        linerT,
        jambH,
        linerDepth,
        sign * (halfOpenW - linerT / 2),
        jambH / 2,
        0,
      );
    }

    const ogeeProfile: ReadonlyArray<readonly [number, number]> = [
      [0.0, 0.0],
      [0.0, 0.015],
      [0.015, 0.015],
      [0.018, 0.018],
      [0.024, 0.014],
      [0.032, 0.012],
      [0.041, 0.014],
      [0.050, 0.020],
      [0.059, 0.027],
      [0.068, 0.030],
      [0.076, 0.028],
      [0.083, 0.023],
      [0.089, 0.025],
      [0.095, 0.021],
      [0.101, 0.016],
      [0.105, 0.0],
    ];
    addMiteredProfileCasing('portal_trim_ogee', ogeeProfile, linerT);
    return;
  }

  if (style === 'soft_curved_cove') {
    // Sculptural broad curved cove casing with rounded inner lip, gentle wide scoop, and full outer bullnose
    const linerT = 0.036;
    const linerDepth = seg.thickness + 0.008;
    const jambH = portalHeight - linerT;
    addPart(`portal_trim_top_${seg.id}`, seg.length, linerT, linerDepth, 0, portalHeight - linerT / 2, 0);
    for (const sign of [-1, 1]) {
      addPart(
        `portal_trim_jamb_${seg.id}_${sign > 0 ? 'r' : 'l'}`,
        linerT,
        jambH,
        linerDepth,
        sign * (halfOpenW - linerT / 2),
        jambH / 2,
        0,
      );
    }

    const coveProfile: ReadonlyArray<readonly [number, number]> = [
      [0.0, 0.0],
      [0.0, 0.011],
      [0.004, 0.015],
      [0.011, 0.017],
      [0.022, 0.016],
      [0.036, 0.014],
      [0.050, 0.015],
      [0.064, 0.019],
      [0.076, 0.025],
      [0.086, 0.028],
      [0.095, 0.025],
      [0.101, 0.017],
      [0.106, 0.012],
      [0.109, 0.006],
      [0.111, 0.0],
    ];
    addMiteredProfileCasing('portal_trim_cove', coveProfile, linerT);
    return;
  }

  if (style === 'fluted_pilaster_crown') {
    // Neoclassical fluted pilaster jambs (Kanneluren) crowned by a multi-tiered flared entablature
    const linerT = 0.04;
    const linerDepth = seg.thickness + 0.012;
    const jambH = portalHeight - linerT;
    addPart(`portal_trim_top_${seg.id}`, seg.length, linerT, linerDepth, 0, portalHeight - linerT / 2, 0);
    for (const sign of [-1, 1]) {
      addPart(
        `portal_trim_jamb_${seg.id}_${sign > 0 ? 'r' : 'l'}`,
        linerT,
        jambH,
        linerDepth,
        sign * (halfOpenW - linerT / 2),
        jambH / 2,
        0,
      );
    }

    const innerBandW = 0.034;
    const innerBandProj = 0.015;
    const pilW = 0.105;
    const pilBaseProj = 0.017;
    const ribProj = 0.008;
    const ribCount = 5;
    const ribW = 0.011;
    const pilOverWall = pilW - linerT;
    const fullSpanW = seg.length + pilOverWall * 2;

    const headerArchH = 0.056;
    const headerArchProj = 0.022;
    const tiers: ReadonlyArray<{ h: number; proj: number; over: number }> = [
      { h: 0.018, proj: 0.029, over: 0.012 },
      { h: 0.024, proj: 0.038, over: 0.026 },
      { h: 0.024, proj: 0.048, over: 0.042 },
      { h: 0.022, proj: 0.060, over: 0.060 },
    ];

    for (const zSign of [-1, 1]) {
      const faceTag = zSign > 0 ? 'f' : 'b';

      // Inner reveal stepped frame band
      addPart(
        `portal_trim_fluted_inner_top_${seg.id}_${faceTag}`,
        seg.length + (innerBandW - linerT) * 2,
        innerBandW,
        innerBandProj,
        0,
        jambH + innerBandW / 2,
        zSign * (halfWallT + innerBandProj / 2),
      );

      // Left & right fluted pilasters (backing board + 5 vertical reeds creating 4 crisp flutes)
      for (const sign of [-1, 1]) {
        const sTag = sign > 0 ? 'r' : 'l';
        const pilCenterX = sign * (halfOpenW - linerT + pilW / 2);
        addPart(
          `portal_trim_fluted_pilaster_${seg.id}_${faceTag}_${sTag}`,
          pilW,
          jambH + headerArchH,
          pilBaseProj,
          pilCenterX,
          (jambH + headerArchH) / 2,
          zSign * (halfWallT + pilBaseProj / 2),
        );

        const pilInnerX = sign * (halfOpenW - linerT);
        for (let r = 0; r < ribCount; r++) {
          const frac = (r + 0.5) / ribCount;
          const rx = pilInnerX + sign * (frac * pilW);
          addPart(
            `portal_trim_flute_rib_${seg.id}_${faceTag}_${sTag}_${r}`,
            ribW,
            jambH + headerArchH - 0.012,
            ribProj,
            rx,
            (jambH + headerArchH - 0.012) / 2,
            zSign * (halfWallT + pilBaseProj + ribProj / 2),
          );
        }
      }

      // Horizontal architrave header between pilasters
      addPart(
        `portal_trim_fluted_architrave_${seg.id}_${faceTag}`,
        Math.max(0.1, seg.length - linerT * 2),
        headerArchH,
        headerArchProj,
        0,
        jambH + headerArchH / 2,
        zSign * (halfWallT + headerArchProj / 2),
      );

      // Multi-tiered flared crown entablature (Bekrönung)
      let curY = jambH + headerArchH;
      for (let ti = 0; ti < tiers.length; ti++) {
        const tier = tiers[ti];
        addPart(
          `portal_trim_fluted_crown_${ti}_${seg.id}_${faceTag}`,
          fullSpanW + tier.over * 2,
          tier.h,
          tier.proj,
          0,
          curY + tier.h / 2,
          zSign * (halfWallT + tier.proj / 2),
        );
        curY += tier.h;
      }
    }
    return;
  }

  // deep_portal_liner: bold sculptural architectural sleeve projecting proudly on both sides
  const linerT = 0.08;
  const sleeveDepth = seg.thickness + 0.16;
  const jambH = portalHeight - linerT;
  addPart(`portal_trim_top_${seg.id}`, seg.length, linerT, sleeveDepth, 0, portalHeight - linerT / 2, 0);
  for (const sign of [-1, 1]) {
    addPart(
      `portal_trim_jamb_${seg.id}_${sign > 0 ? 'r' : 'l'}`,
      linerT,
      jambH,
      sleeveDepth,
      sign * (halfOpenW - linerT / 2),
      jambH / 2,
      0,
    );
  }
  const collarW = 0.035;
  const collarProj = 0.025;
  for (const zSign of [-1, 1]) {
    const faceTag = zSign > 0 ? 'f' : 'b';
    const zCollar = zSign * (halfWallT + collarProj / 2);
    addPart(
      `portal_trim_collar_top_${seg.id}_${faceTag}`,
      seg.length + collarW * 2,
      collarW,
      collarProj,
      0,
      portalHeight + collarW / 2,
      zCollar,
    );
    for (const sign of [-1, 1]) {
      addPart(
        `portal_trim_collar_jamb_${seg.id}_${faceTag}_${sign > 0 ? 'r' : 'l'}`,
        collarW,
        portalHeight,
        collarProj,
        sign * (halfOpenW + collarW / 2),
        portalHeight / 2,
        zCollar,
      );
    }
  }
}

function buildCeilingPerimeterClosure(
  room: RoomRect,
  bottomY: number,
  topY: number,
  wallT: number,
  mat: PBRMaterial,
  scene: Scene,
  allMeshes: AbstractMesh[],
  prefix: string,
): void {
  // Start strictly at bottomY (wall top) with zero downward overlap onto the coplanar room wall face,
  // and keep X/Z closure segments non-overlapping at the 4 corners to prevent any WebGL Z-fighting.
  const height = Math.max(0.06, topY - bottomY + 0.04);
  const centerY = bottomY + height / 2;
  const parts: Mesh[] = [];

  for (const sign of [-1, 1]) {
    const sideX = MeshBuilder.CreateBox(
      `${prefix}_x_${room.id}_${sign > 0 ? 'e' : 'w'}`,
      { width: wallT, height, depth: room.depth },
      scene,
    );
    sideX.position = new Vector3(room.centerX + sign * (room.width / 2 + wallT / 2), centerY, room.centerZ);
    parts.push(sideX);

    const sideZ = MeshBuilder.CreateBox(
      `${prefix}_z_${room.id}_${sign > 0 ? 's' : 'n'}`,
      { width: room.width + wallT * 2, height, depth: wallT },
      scene,
    );
    sideZ.position = new Vector3(room.centerX, centerY, room.centerZ + sign * (room.depth / 2 + wallT / 2));
    parts.push(sideZ);
  }

  mergeArchitecturalMeshes(parts, `${prefix}_${room.id}_merged`, allMeshes, {
    material: mat,
  });
}

function buildSkylightBeamCeiling(
  room: RoomRect,
  config: ProceduralGalleryConfig,
  wallT: number,
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  accentMat: PBRMaterial,
  glassMat: PBRMaterial,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  const h = room.height;
  const beamSpacing = config.beamSpacingMeters ?? 2.2;
  const beamDepth = 0.38;
  const beamWidth = 0.22;
  const skyY = h + beamDepth + 0.15;

  buildCeilingPerimeterClosure(room, h, skyY, wallT, ceilingMat, scene, allMeshes, 'skylight_beams_closure');

  const skylight = MeshBuilder.CreatePlane(
    `skylight_${room.id}`,
    { width: room.width + 0.2, height: room.depth + 0.2 },
    scene,
  );
  skylight.position = new Vector3(room.centerX, skyY, room.centerZ);
  skylight.rotation.x = -Math.PI / 2;
  skylight.material = glassMat;
  skylight.isPickable = false;
  allMeshes.push(skylight);

  const countZ = Math.max(2, Math.floor(room.depth / beamSpacing));
  const stepZ = room.depth / countZ;
  const beamParts: Mesh[] = [];
  for (let i = 1; i < countZ; i++) {
    const z = room.centerZ - room.depth / 2 + i * stepZ;
    const beam = MeshBuilder.CreateBox(
      `beam_z_${room.id}_${i}`,
      { width: room.width + 0.06, height: beamDepth, depth: beamWidth },
      scene,
    );
    beam.position = new Vector3(room.centerX, h + beamDepth / 2 + 0.004, z);
    beamParts.push(beam);
  }
  mergeArchitecturalMeshes(beamParts, `beam_z_${room.id}_merged`, allMeshes, {
    material: structMat,
    checkCollisions: true,
    shadowCasters,
  });

  const longBeamParts: Mesh[] = [];
  for (const sign of [-1, 1]) {
    const longBeam = MeshBuilder.CreateBox(
      `beam_x_${room.id}_${sign > 0 ? 'e' : 'w'}`,
      { width: beamWidth * 1.2, height: beamDepth * 0.9, depth: room.depth + 0.06 },
      scene,
    );
    longBeam.position = new Vector3(room.centerX + sign * (room.width * 0.28), h + beamDepth / 2 + 0.008, room.centerZ);
    longBeamParts.push(longBeam);
  }
  mergeArchitecturalMeshes(longBeamParts, `beam_x_${room.id}_merged`, allMeshes, {
    material: accentMat,
    checkCollisions: true,
    shadowCasters,
  });
}

function buildLuminousGridCeiling(
  room: RoomRect,
  structMat: PBRMaterial,
  accentMat: PBRMaterial,
  glassMat: PBRMaterial,
  scene: Scene,
  allMeshes: AbstractMesh[],
  layerOffsetY = 0,
): void {
  const y = room.height - layerOffsetY;
  const diffuser = MeshBuilder.CreatePlane(
    `luminous_diffuser_${room.id}`,
    { width: room.width + 0.2, height: room.depth + 0.2 },
    scene,
  );
  diffuser.position = new Vector3(room.centerX, y + 0.04, room.centerZ);
  diffuser.rotation.x = -Math.PI / 2;
  diffuser.material = glassMat;
  diffuser.isPickable = false;
  allMeshes.push(diffuser);

  const cellSize = 1.6;
  const cols = Math.max(2, Math.round(room.width / cellSize));
  const rows = Math.max(2, Math.round(room.depth / cellSize));
  const stepX = room.width / cols;
  const stepZ = room.depth / rows;

  const gridParts: Mesh[] = [];
  for (let i = 1; i < cols; i++) {
    const x = room.centerX - room.width / 2 + i * stepX;
    const bar = MeshBuilder.CreateBox(
      `luminous_grid_x_${room.id}_${i}`,
      { width: 0.05, height: 0.06, depth: room.depth },
      scene,
    );
    bar.position = new Vector3(x, y, room.centerZ);
    gridParts.push(bar);
  }

  for (let j = 1; j < rows; j++) {
    const z = room.centerZ - room.depth / 2 + j * stepZ;
    const bar = MeshBuilder.CreateBox(
      `luminous_grid_z_${room.id}_${j}`,
      { width: room.width, height: 0.06, depth: 0.05 },
      scene,
    );
    bar.position = new Vector3(room.centerX, y, z);
    gridParts.push(bar);
  }
  mergeArchitecturalMeshes(gridParts, `luminous_grid_${room.id}_merged`, allMeshes, {
    material: structMat,
  });

  // Perimeter accent trim frame around the luminous grid (embedded slightly into walls to prevent Z-fighting)
  const trimParts: Mesh[] = [];
  for (const sign of [-1, 1]) {
    const trimX = MeshBuilder.CreateBox(
      `luminous_trim_x_${room.id}_${sign > 0 ? 'e' : 'w'}`,
      { width: 0.11, height: 0.07, depth: room.depth - 0.14 },
      scene,
    );
    trimX.position = new Vector3(room.centerX + sign * (room.width / 2 - 0.035), y, room.centerZ);
    trimParts.push(trimX);

    const trimZ = MeshBuilder.CreateBox(
      `luminous_trim_z_${room.id}_${sign > 0 ? 's' : 'n'}`,
      { width: room.width + 0.04, height: 0.07, depth: 0.11 },
      scene,
    );
    trimZ.position = new Vector3(room.centerX, y, room.centerZ + sign * (room.depth / 2 - 0.035));
    trimParts.push(trimZ);
  }
  mergeArchitecturalMeshes(trimParts, `luminous_trim_${room.id}_merged`, allMeshes, {
    material: accentMat,
  });
}

function buildPitchedTrussSkylightCeiling(
  room: RoomRect,
  config: ProceduralGalleryConfig,
  wallT: number,
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  accentMat: PBRMaterial,
  wallMat: PBRMaterial,
  glassMat: PBRMaterial,
  glassRoof: boolean,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  const h = room.height;
  const halfW = room.width / 2;
  const rise = Math.min(2.4, room.width * 0.18);
  const slopeLen = Math.hypot(halfW, rise);
  const slopeAngle = Math.atan2(rise, halfW);
  const slabT = 0.16;
  const roofDepth = room.depth + wallT * 2;
  const skyFrac = 0.56;

  const spacing = config.beamSpacingMeters ?? 3.2;
  const countZ = Math.max(2, Math.floor(room.depth / spacing));
  const stepZ = room.depth / countZ;

  // Two clean pitched roof wings meeting seamlessly at the ridge apex (0, h + rise)
  for (const sign of [-1, 1]) {
    const sideLabel = sign > 0 ? 'e' : 'w';
    const wing = new Mesh(`pitched_truss_wing_${room.id}_${sideLabel}`, scene);
    wing.position = new Vector3(room.centerX, h + rise, room.centerZ);
    wing.rotation.z = -sign * slopeAngle;
    allMeshes.push(wing);

    if (glassRoof) {
      // Solid outer eave roof flank
      const eaveLen = (1 - skyFrac) * slopeLen + 0.22;
      const eaveCenterU = skyFrac * slopeLen + eaveLen / 2 - 0.02;
      const flank = MeshBuilder.CreateBox(
        `pitched_flank_${room.id}_${sideLabel}`,
        { width: eaveLen, height: slabT, depth: roofDepth },
        scene,
      );
      flank.position = new Vector3(sign * eaveCenterU, slabT / 2, 0);
      flank.material = ceilingMat;
      flank.isPickable = false;
      flank.parent = wing;
      allMeshes.push(flank);

      // Coplanar gabled glass skylight panel meeting cleanly at the ridge
      const glassLen = skyFrac * slopeLen + 0.04;
      const glass = MeshBuilder.CreatePlane(
        `pitched_sky_${room.id}_${sideLabel}`,
        { width: glassLen, height: room.depth + 0.08 },
        scene,
      );
      glass.position = new Vector3(sign * (glassLen / 2 - 0.02), slabT * 0.6, 0);
      glass.rotation.x = -Math.PI / 2;
      glass.material = glassMat;
      glass.isPickable = false;
      glass.parent = wing;
      allMeshes.push(glass);

      // Glazing mullion along the skylight/flank seam and mid-span
      for (const uFrac of [skyFrac * 0.5, skyFrac]) {
        const purlin = MeshBuilder.CreateBox(
          `pitched_mullion_${room.id}_${sideLabel}_${uFrac.toFixed(2)}`,
          { width: 0.1, height: 0.14, depth: room.depth + 0.08 },
          scene,
        );
        purlin.position = new Vector3(sign * (uFrac * slopeLen), slabT * 0.45, 0);
        purlin.material = structMat;
        purlin.isPickable = false;
        purlin.parent = wing;
        allMeshes.push(purlin);
      }

      // Transverse glazing rafters aligned with truss bays
      for (let i = 0; i <= countZ; i++) {
        const z = -room.depth / 2 + i * stepZ;
        const rafter = MeshBuilder.CreateBox(
          `pitched_rafter_${room.id}_${sideLabel}_${i}`,
          { width: glassLen, height: 0.12, depth: 0.09 },
          scene,
        );
        rafter.position = new Vector3(sign * (glassLen / 2 - 0.02), slabT * 0.45, z);
        rafter.material = structMat;
        rafter.isPickable = false;
        rafter.parent = wing;
        allMeshes.push(rafter);
      }
    } else {
      // Closed solid gable roof slab from ridge to eave
      const fullLen = slopeLen + 0.22;
      const flank = MeshBuilder.CreateBox(
        `pitched_flank_${room.id}_${sideLabel}`,
        { width: fullLen, height: slabT, depth: roofDepth },
        scene,
      );
      flank.position = new Vector3(sign * (fullLen / 2 - 0.02), slabT / 2, 0);
      flank.material = ceilingMat;
      flank.isPickable = false;
      flank.parent = wing;
      allMeshes.push(flank);

      // Architectural accent purlins along the closed roof slope
      for (const uFrac of [0.33, 0.66]) {
        const purlin = MeshBuilder.CreateBox(
          `pitched_purlin_${room.id}_${sideLabel}_${uFrac.toFixed(2)}`,
          { width: 0.09, height: 0.08, depth: room.depth + 0.06 },
          scene,
        );
        purlin.position = new Vector3(sign * (uFrac * slopeLen), -0.02, 0);
        purlin.material = accentMat;
        purlin.isPickable = false;
        purlin.parent = wing;
        allMeshes.push(purlin);
      }
    }
  }

  // Central ridge beam sealing the apex where both roof wings meet
  const ridgeBeam = MeshBuilder.CreateBox(
    `pitched_ridge_beam_${room.id}`,
    { width: 0.18, height: 0.22, depth: roofDepth },
    scene,
  );
  ridgeBeam.position = new Vector3(room.centerX, h + rise + 0.02, room.centerZ);
  ridgeBeam.material = structMat;
  ridgeBeam.isPickable = false;
  allMeshes.push(ridgeBeam);

  // Triangular gable end-walls at north and south ends closing the roof volume completely
  for (const endSign of [-1, 1]) {
    const gableZ = room.centerZ + endSign * (room.depth / 2);
    const gable = new Mesh(`pitched_gable_${room.id}_${endSign > 0 ? 's' : 'n'}`, scene);
    const positions = [
      room.centerX - halfW - 0.04, h - 0.02, gableZ,
      room.centerX + halfW + 0.04, h - 0.02, gableZ,
      room.centerX, h + rise + 0.05, gableZ,
    ];
    const indices = endSign > 0 ? [0, 1, 2] : [0, 2, 1];
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.normals = normals;
    vd.applyToMesh(gable);
    gable.material = wallMat;
    gable.isPickable = false;
    allMeshes.push(gable);
  }

  // Pitched steel truss rafters spanning across the room (merged per material)
  const lowerChords: Mesh[] = [];
  const upperChords: Mesh[] = [];
  const trussPosts: Mesh[] = [];
  const lowerChordY = h + 0.14;
  for (let i = 1; i < countZ; i++) {
    const z = room.centerZ - room.depth / 2 + i * stepZ;
    const lowerChord = MeshBuilder.CreateBox(
      `truss_lower_${room.id}_${i}`,
      { width: room.width + 0.04, height: 0.12, depth: 0.12 },
      scene,
    );
    lowerChord.position = new Vector3(room.centerX, lowerChordY, z);
    lowerChords.push(lowerChord);

    // Sloped upper chords following the exact gable roof pitch
    for (const sign of [-1, 1]) {
      const upperChord = MeshBuilder.CreateBox(
        `truss_upper_${room.id}_${i}_${sign > 0 ? 'e' : 'w'}`,
        { width: slopeLen, height: 0.1, depth: 0.1 },
        scene,
      );
      upperChord.position = new Vector3(
        room.centerX + sign * (halfW / 2),
        h + rise / 2 - 0.06,
        z,
      );
      upperChord.rotation.z = -sign * slopeAngle;
      upperChords.push(upperChord);
    }

    // Vertical web posts sized precisely from lower chord up to the sloped upper chord
    const postPositions = [-0.66, -0.33, 0, 0.33, 0.66];
    for (let p = 0; p < postPositions.length; p++) {
      const frac = postPositions[p];
      const px = room.centerX + frac * halfW;
      const roofYAtX = h + rise * (1 - Math.abs(frac)) - 0.06;
      const postH = Math.max(0.18, roofYAtX - lowerChordY);
      const post = MeshBuilder.CreateBox(
        `truss_post_${room.id}_${i}_${p}`,
        { width: 0.07, height: postH, depth: 0.08 },
        scene,
      );
      post.position = new Vector3(px, lowerChordY + postH / 2, z);
      trussPosts.push(post);
    }
  }
  mergeArchitecturalMeshes(lowerChords, `truss_lower_${room.id}_merged`, allMeshes, {
    material: structMat,
    shadowCasters,
  });
  mergeArchitecturalMeshes(upperChords, `truss_upper_${room.id}_merged`, allMeshes, {
    material: structMat,
  });
  mergeArchitecturalMeshes(trussPosts, `truss_post_${room.id}_merged`, allMeshes, {
    material: accentMat,
  });
}

function buildPitchedPanelSkylightsCeiling(
  room: RoomRect,
  config: ProceduralGalleryConfig,
  wallT: number,
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  accentMat: PBRMaterial,
  wallMat: PBRMaterial,
  glassMat: PBRMaterial,
  lensMat: PBRMaterial,
  scene: Scene,
  allMeshes: AbstractMesh[],
): void {
  const h = room.height;
  const halfW = room.width / 2;
  const rise = Math.min(1.5, room.width * 0.085);
  const slopeLen = Math.hypot(halfW, rise);
  const slopeAngle = Math.atan2(rise, halfW);
  const slabT = 0.16;
  const roofDepth = room.depth + wallT * 2;

  const spacing = config.beamSpacingMeters ?? 3.8;
  const countZ = Math.max(3, Math.floor(room.depth / spacing));
  const bayStepZ = room.depth / countZ;
  const ribDepthZ = Math.min(0.65, bayStepZ * 0.22);
  const openingZ = Math.max(0.8, bayStepZ - ribDepthZ);

  const innerStartFrac = 0.16;
  const outerEndFrac = 0.72;
  const skySpanU = (outerEndFrac - innerStartFrac) * slopeLen;
  const skyCenterU = ((innerStartFrac + outerEndFrac) / 2) * slopeLen;

  for (const sign of [-1, 1]) {
    const sideLabel = sign > 0 ? 'e' : 'w';
    const wing = new Mesh(`pitched_panel_wing_${room.id}_${sideLabel}`, scene);
    wing.position = new Vector3(room.centerX, h + rise, room.centerZ);
    wing.rotation.z = -sign * slopeAngle;
    allMeshes.push(wing);

    // Ridge plaster band
    const ridgeLen = innerStartFrac * slopeLen + 0.08;
    const ridgeBand = MeshBuilder.CreateBox(
      `pitched_ridge_${room.id}_${sideLabel}`,
      { width: ridgeLen, height: slabT, depth: roofDepth },
      scene,
    );
    ridgeBand.position = new Vector3(sign * (ridgeLen / 2 - 0.04), 0, 0);
    ridgeBand.material = ceilingMat;
    ridgeBand.isPickable = false;
    ridgeBand.parent = wing;
    allMeshes.push(ridgeBand);

    // Eave plaster band
    const eaveLen = (1 - outerEndFrac) * slopeLen + 0.22;
    const eaveCenterU = outerEndFrac * slopeLen + eaveLen / 2 - 0.05;
    const eaveBand = MeshBuilder.CreateBox(
      `pitched_eave_${room.id}_${sideLabel}`,
      { width: eaveLen, height: slabT, depth: roofDepth },
      scene,
    );
    eaveBand.position = new Vector3(sign * eaveCenterU, 0, 0);
    eaveBand.material = ceilingMat;
    eaveBand.isPickable = false;
    eaveBand.parent = wing;
    allMeshes.push(eaveBand);

    // Accent trim rails bordering the recessed skylight bay openings
    for (const edgeU of [innerStartFrac * slopeLen, outerEndFrac * slopeLen]) {
      const trim = MeshBuilder.CreateBox(
        `pitched_sky_trim_${room.id}_${sideLabel}_${edgeU.toFixed(2)}`,
        { width: 0.06, height: 0.05, depth: room.depth },
        scene,
      );
      trim.position = new Vector3(sign * edgeU, -slabT * 0.48, 0);
      trim.material = accentMat;
      trim.isPickable = false;
      trim.parent = wing;
      allMeshes.push(trim);
    }

    // Transverse ribs between skylight bays (plus end caps)
    for (let i = 0; i <= countZ; i++) {
      const z = -room.depth / 2 + i * bayStepZ;
      const rib = MeshBuilder.CreateBox(
        `pitched_rib_${room.id}_${sideLabel}_${i}`,
        { width: skySpanU + 0.08, height: slabT, depth: ribDepthZ },
        scene,
      );
      rib.position = new Vector3(sign * skyCenterU, 0, z);
      rib.material = structMat;
      rib.isPickable = false;
      rib.parent = wing;
      allMeshes.push(rib);
    }

    // Flush glass skylight panels & eave linear light slits per bay
    for (let i = 0; i < countZ; i++) {
      const bayZ = -room.depth / 2 + (i + 0.5) * bayStepZ;

      const skyPanel = MeshBuilder.CreatePlane(
        `pitched_skylight_${room.id}_${sideLabel}_${i}`,
        { width: skySpanU + 0.06, height: openingZ + 0.06 },
        scene,
      );
      skyPanel.position = new Vector3(sign * skyCenterU, slabT * 0.48, bayZ);
      skyPanel.rotation.x = -Math.PI / 2;
      skyPanel.material = glassMat;
      skyPanel.isPickable = false;
      skyPanel.parent = wing;
      allMeshes.push(skyPanel);

      // Subtle recessed linear LED slit on the outer eave
      const slit = MeshBuilder.CreateBox(
        `pitched_eave_slit_${room.id}_${sideLabel}_${i}`,
        { width: 0.04, height: 0.02, depth: Math.min(1.1, openingZ * 0.45) },
        scene,
      );
      slit.position = new Vector3(sign * (outerEndFrac * slopeLen + eaveLen * 0.45), -slabT * 0.5, bayZ);
      slit.material = lensMat;
      slit.isPickable = false;
      slit.parent = wing;
      allMeshes.push(slit);
    }
  }

  // Triangular gable end-walls at north and south ends so no gap is visible above perimeter walls
  for (const endSign of [-1, 1]) {
    const gableZ = room.centerZ + endSign * (room.depth / 2);
    const gable = new Mesh(`pitched_gable_${room.id}_${endSign > 0 ? 's' : 'n'}`, scene);
    const positions = [
      room.centerX - halfW - 0.04, h - 0.02, gableZ,
      room.centerX + halfW + 0.04, h - 0.02, gableZ,
      room.centerX, h + rise + 0.04, gableZ,
    ];
    const indices = endSign > 0 ? [0, 1, 2] : [0, 2, 1];
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    const vd = new VertexData();
    vd.positions = positions;
    vd.indices = indices;
    vd.normals = normals;
    vd.applyToMesh(gable);
    gable.material = wallMat;
    gable.isPickable = false;
    allMeshes.push(gable);
  }
}

function buildWoodSlatPerimeterSkylightCeiling(
  room: RoomRect,
  config: ProceduralGalleryConfig,
  wallT: number,
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  glassMat: PBRMaterial,
  woodMat: PBRMaterial,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  const h = room.height;
  const skyY = h + 0.55;
  const slotWidth = Math.min(1.6, room.width * 0.15);
  const canopyWidth = Math.max(2, room.width - slotWidth * 2);
  const canopyDepth = Math.max(2, room.depth - 0.6);

  buildCeilingPerimeterClosure(room, h, skyY, wallT, ceilingMat, scene, allMeshes, 'wood_slat_closure');

  // Full glass skylight recessed above the suspended wood canopy
  const sky = MeshBuilder.CreatePlane(
    `perimeter_sky_${room.id}`,
    { width: room.width + 0.2, height: room.depth + 0.2 },
    scene,
  );
  sky.position = new Vector3(room.centerX, skyY, room.centerZ);
  sky.rotation.x = -Math.PI / 2;
  sky.material = glassMat;
  sky.isPickable = false;
  allMeshes.push(sky);

  // Suspended wood-slat canopy backing in center
  const backing = MeshBuilder.CreateBox(
    `wood_canopy_backing_${room.id}`,
    { width: canopyWidth, height: 0.12, depth: canopyDepth },
    scene,
  );
  backing.position = new Vector3(room.centerX, h + 0.14, room.centerZ);
  backing.material = ceilingMat;
  backing.isPickable = false;
  shadowCasters.push(backing);
  allMeshes.push(backing);

  // Structural canopy perimeter frame rails
  const frameParts: Mesh[] = [];
  for (const sign of [-1, 1]) {
    const railX = MeshBuilder.CreateBox(
      `wood_canopy_frame_x_${room.id}_${sign > 0 ? 'e' : 'w'}`,
      { width: 0.08, height: 0.16, depth: canopyDepth + 0.08 },
      scene,
    );
    railX.position = new Vector3(room.centerX + sign * (canopyWidth / 2 + 0.02), h + 0.12, room.centerZ);
    frameParts.push(railX);

    const railZ = MeshBuilder.CreateBox(
      `wood_canopy_frame_z_${room.id}_${sign > 0 ? 's' : 'n'}`,
      { width: canopyWidth + 0.08, height: 0.16, depth: 0.08 },
      scene,
    );
    railZ.position = new Vector3(room.centerX, h + 0.12, room.centerZ + sign * (canopyDepth / 2 + 0.02));
    frameParts.push(railZ);
  }
  mergeArchitecturalMeshes(frameParts, `wood_canopy_frame_${room.id}_merged`, allMeshes, {
    material: structMat,
  });

  // Rhythmic wooden acoustic slats across the canopy underside (merged into 1 draw call)
  const slatSpacing = Math.max(0.28, (config.beamSpacingMeters ?? 2.0) * 0.18);
  const slatCount = Math.max(6, Math.floor((canopyDepth - 0.2) / slatSpacing));
  const stepZ = (canopyDepth - 0.2) / slatCount;
  const slatParts: Mesh[] = [];
  for (let i = 0; i <= slatCount; i++) {
    const z = room.centerZ - (canopyDepth - 0.2) / 2 + i * stepZ;
    const slat = MeshBuilder.CreateBox(
      `wood_slat_${room.id}_${i}`,
      { width: canopyWidth, height: 0.08, depth: 0.07 },
      scene,
    );
    slat.position = new Vector3(room.centerX, h + 0.04, z);
    slatParts.push(slat);
  }
  mergeArchitecturalMeshes(slatParts, `wood_slat_${room.id}_merged`, allMeshes, {
    material: woodMat,
  });
}

function buildExposedJoistsCeiling(
  room: RoomRect,
  config: ProceduralGalleryConfig,
  wallT: number,
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  accentMat: PBRMaterial,
  lensMat: PBRMaterial,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
  layerOffsetY = 0,
): void {
  const h = room.height - layerOffsetY;
  const joistH = 0.22;
  const slabY = h + joistH;

  // Raise the ceiling deck above the joists so joists sit cleanly above track rails
  buildCeilingPerimeterClosure(room, h, slabY, wallT, ceilingMat, scene, allMeshes, 'joists_closure');

  const ceiling = MeshBuilder.CreateGround(
    `ceiling_${room.id}`,
    { width: room.width + wallT * 2, height: room.depth + wallT * 2 },
    scene,
  );
  ceiling.position = new Vector3(room.centerX, slabY, room.centerZ);
  ceiling.rotation.x = Math.PI;
  ceiling.material = ceilingMat;
  ceiling.checkCollisions = true;
  ceiling.isPickable = false;
  allMeshes.push(ceiling);

  const spacing = Math.min(config.beamSpacingMeters ?? 1.5, 2.2);
  const countZ = Math.max(3, Math.floor(room.depth / spacing));
  const stepZ = room.depth / countZ;

  const joistParts: Mesh[] = [];
  for (let i = 1; i < countZ; i++) {
    const z = room.centerZ - room.depth / 2 + i * stepZ;
    const joist = MeshBuilder.CreateBox(
      `joist_${room.id}_${i}`,
      { width: room.width + 0.06, height: joistH - 0.004, depth: 0.16 },
      scene,
    );
    joist.position = new Vector3(room.centerX, h + joistH / 2 + 0.002, z);
    joistParts.push(joist);
  }
  mergeArchitecturalMeshes(joistParts, `joist_${room.id}_merged`, allMeshes, {
    material: structMat,
    shadowCasters,
  });

  // Perimeter wall-ledger accent beams supporting the joists (embedded slightly into walls to prevent Z-fighting)
  const ledgerParts: Mesh[] = [];
  for (const sign of [-1, 1]) {
    const ledger = MeshBuilder.CreateBox(
      `joist_ledger_${room.id}_${sign > 0 ? 'e' : 'w'}`,
      { width: 0.12, height: joistH * 0.82, depth: room.depth - 0.01 },
      scene,
    );
    ledger.position = new Vector3(room.centerX + sign * (room.width / 2 - 0.04), h + joistH * 0.56, room.centerZ);
    ledgerParts.push(ledger);
  }
  mergeArchitecturalMeshes(ledgerParts, `joist_ledger_${room.id}_merged`, allMeshes, {
    material: accentMat,
  });

  // Recessed downlights centered strictly in the bays BETWEEN joists so beams never cover lamps
  const cols = Math.max(1, Math.floor(room.width / 4));
  const stepX = room.width / (cols + 1);
  const bayStride = Math.max(1, Math.round(countZ / Math.max(1, Math.floor(room.depth / 3.5))));
  const downlightParts: Mesh[] = [];
  for (let i = 0; i < countZ; i += bayStride) {
    const bayZ = room.centerZ - room.depth / 2 + (i + 0.5) * stepZ;
    for (let cx = 1; cx <= cols; cx++) {
      const disc = MeshBuilder.CreateDisc(`downlight_${room.id}_${cx}_${i}`, { radius: 0.14, tessellation: 18 }, scene);
      disc.position = new Vector3(
        room.centerX - room.width / 2 + cx * stepX,
        slabY - 0.01,
        bayZ,
      );
      disc.rotation.x = -Math.PI / 2;
      downlightParts.push(disc);
    }
  }
  mergeArchitecturalMeshes(downlightParts, `downlight_${room.id}_merged`, allMeshes, {
    material: lensMat,
  });
}

function buildBaffleSkylightCeiling(
  room: RoomRect,
  config: ProceduralGalleryConfig,
  wallT: number,
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  accentMat: PBRMaterial,
  glassMat: PBRMaterial,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  const h = room.height;
  const baffleH = 0.85;
  const baffleW = 0.55;
  const skyY = h + baffleH + 0.2;
  const spacing = config.beamSpacingMeters ?? 2.6;

  buildCeilingPerimeterClosure(room, h, skyY, wallT, ceilingMat, scene, allMeshes, 'baffle_closure');

  const sky = MeshBuilder.CreatePlane(
    `baffle_sky_${room.id}`,
    { width: room.width + 0.2, height: room.depth + 0.2 },
    scene,
  );
  sky.position = new Vector3(room.centerX, skyY, room.centerZ);
  sky.rotation.x = -Math.PI / 2;
  sky.material = glassMat;
  sky.isPickable = false;
  allMeshes.push(sky);

  const countZ = Math.max(2, Math.floor(room.depth / spacing));
  const stepZ = room.depth / countZ;
  const baffleParts: Mesh[] = [];
  const accentParts: Mesh[] = [];
  for (let i = 1; i < countZ; i++) {
    const z = room.centerZ - room.depth / 2 + i * stepZ;
    const baffle = MeshBuilder.CreateBox(
      `baffle_${room.id}_${i}`,
      { width: room.width + 0.06, height: baffleH, depth: baffleW },
      scene,
    );
    baffle.position = new Vector3(room.centerX, h + baffleH / 2 + 0.044, z);
    baffleParts.push(baffle);

    const cap = MeshBuilder.CreateBox(
      `baffle_cap_${room.id}_${i}`,
      { width: room.width + 0.06, height: 0.04, depth: baffleW + 0.02 },
      scene,
    );
    cap.position = new Vector3(room.centerX, h + 0.024, z);
    accentParts.push(cap);
  }
  mergeArchitecturalMeshes(baffleParts, `baffle_${room.id}_merged`, allMeshes, {
    material: structMat,
    shadowCasters,
  });
  mergeArchitecturalMeshes(accentParts, `baffle_cap_${room.id}_merged`, allMeshes, {
    material: accentMat,
  });
}

function buildRibbedLedCanopyCeiling(
  room: RoomRect,
  config: ProceduralGalleryConfig,
  wallT: number,
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  accentMat: PBRMaterial,
  lensMat: PBRMaterial,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  const h = room.height;
  const backingY = h + 0.24;

  buildCeilingPerimeterClosure(room, h, backingY, wallT, ceilingMat, scene, allMeshes, 'ribbed_closure');

  const backing = MeshBuilder.CreatePlane(
    `ribbed_backing_${room.id}`,
    { width: room.width + 0.2, height: room.depth + 0.2 },
    scene,
  );
  backing.position = new Vector3(room.centerX, backingY, room.centerZ);
  backing.rotation.x = -Math.PI / 2;
  backing.material = ceilingMat;
  backing.isPickable = false;
  allMeshes.push(backing);

  const spacing = Math.max(0.55, Math.min(1.6, config.beamSpacingMeters ?? 1.1));
  const countX = Math.max(4, Math.floor(room.width / spacing));
  const stepX = room.width / countX;

  const finParts: Mesh[] = [];
  const channelParts: Mesh[] = [];
  const ledParts: Mesh[] = [];
  for (let i = 0; i < countX; i++) {
    const x = room.centerX - room.width / 2 + i * stepX;
    if (i > 0) {
      const rib = MeshBuilder.CreateBox(
        `ribbed_fin_${room.id}_${i}`,
        { width: 0.12, height: 0.22, depth: room.depth + 0.06 },
        scene,
      );
      rib.position = new Vector3(x, h + 0.124, room.centerZ);
      finParts.push(rib);
    }

    if (i % 2 === 0) {
      const channel = MeshBuilder.CreateBox(
        `ribbed_channel_${room.id}_${i}`,
        { width: 0.11, height: 0.025, depth: room.depth * 0.94 },
        scene,
      );
      channel.position = new Vector3(x + stepX / 2, backingY - 0.014, room.centerZ);
      channelParts.push(channel);

      const strip = MeshBuilder.CreateBox(
        `ribbed_led_${room.id}_${i}`,
        { width: 0.06, height: 0.02, depth: room.depth * 0.92 },
        scene,
      );
      strip.position = new Vector3(x + stepX / 2, backingY - 0.025, room.centerZ);
      ledParts.push(strip);
    }
  }
  mergeArchitecturalMeshes(finParts, `ribbed_fin_${room.id}_merged`, allMeshes, {
    material: structMat,
    shadowCasters,
  });
  mergeArchitecturalMeshes(channelParts, `ribbed_channel_${room.id}_merged`, allMeshes, {
    material: accentMat,
  });
  mergeArchitecturalMeshes(ledParts, `ribbed_led_${room.id}_merged`, allMeshes, {
    material: lensMat,
  });
}

/**
 * Builds a flat ceiling slab spanning the full room rectangle with a true circular cutout
 * in the center so there are zero corner gaps around a circular oculus.
 */
function buildCircularCutoutCeilingSlab(
  name: string,
  room: RoomRect,
  radius: number,
  y: number,
  wallT: number,
  mat: PBRMaterial,
  scene: Scene,
): Mesh {
  const halfW = room.width / 2 + wallT;
  const halfD = room.depth / 2 + wallT;

  // Include regular angular samples + exact rectangle corner angles so outer perimeter is crisp
  const baseSegments = 48;
  const rawAngles: number[] = [];
  for (let i = 0; i < baseSegments; i++) {
    rawAngles.push((i / baseSegments) * Math.PI * 2);
  }
  const cornerAngles = [
    Math.atan2(halfD, halfW),
    Math.atan2(halfD, -halfW),
    Math.atan2(-halfD, -halfW),
    Math.atan2(-halfD, halfW),
  ].map((a) => (a < 0 ? a + Math.PI * 2 : a));
  for (const ca of cornerAngles) {
    rawAngles.push(ca);
  }
  rawAngles.sort((a, b) => a - b);

  const angles: number[] = [];
  for (const a of rawAngles) {
    if (angles.length === 0 || Math.abs(a - angles[angles.length - 1]) > 1e-4) {
      angles.push(a);
    }
  }

  const n = angles.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < n; i++) {
    const a = angles[i];
    const cosA = Math.cos(a);
    const sinA = Math.sin(a);

    const ix = room.centerX + cosA * radius;
    const iz = room.centerZ + sinA * radius;
    positions.push(ix, y, iz);
    uvs.push((ix - room.centerX) / WALL_UV_TILE_METERS, (iz - room.centerZ) / WALL_UV_TILE_METERS);

    const tx = Math.abs(cosA) > 1e-6 ? halfW / Math.abs(cosA) : Infinity;
    const tz = Math.abs(sinA) > 1e-6 ? halfD / Math.abs(sinA) : Infinity;
    const t = Math.min(tx, tz);
    const ox = room.centerX + cosA * t;
    const oz = room.centerZ + sinA * t;
    positions.push(ox, y, oz);
    uvs.push((ox - room.centerX) / WALL_UV_TILE_METERS, (oz - room.centerZ) / WALL_UV_TILE_METERS);
  }

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const in0 = i * 2;
    const out0 = i * 2 + 1;
    const in1 = next * 2;
    const out1 = next * 2 + 1;
    // Winding order for downward-facing normal (0, -1, 0) in Babylon left-handed coordinates
    indices.push(in0, out1, out0);
    indices.push(in0, in1, out1);
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.applyToMesh(mesh);
  mesh.material = mat;
  mesh.isPickable = false;
  return mesh;
}

function buildOculusSkyCeiling(
  room: RoomRect,
  wallT: number,
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  accentMat: PBRMaterial,
  glassMat: PBRMaterial,
  lensMat: PBRMaterial,
  scene: Scene,
  allMeshes: AbstractMesh[],
): void {
  const h = room.height;
  const radius = Math.min(room.width, room.depth) * 0.28;
  const drumH = 0.32;

  // Seamless ceiling slab with an exact circular cutout (zero corner gaps)
  const ceilingSlab = buildCircularCutoutCeilingSlab(
    `oculus_slab_${room.id}`,
    room,
    radius,
    h,
    wallT,
    ceilingMat,
    scene,
  );
  allMeshes.push(ceilingSlab);

  // Recessed cylindrical oculus drum rising from the ceiling slab to the skylight glass
  const openDrum = MeshBuilder.CreateCylinder(
    `oculus_drum_${room.id}`,
    {
      diameter: radius * 2,
      height: drumH,
      tessellation: 48,
      cap: Mesh.NO_CAP,
      sideOrientation: Mesh.DOUBLESIDE,
    },
    scene,
  );
  openDrum.position = new Vector3(room.centerX, h + drumH / 2, room.centerZ);
  openDrum.material = structMat;
  openDrum.isPickable = false;
  allMeshes.push(openDrum);

  // Moulded circular collar trim around the oculus opening
  const collar = MeshBuilder.CreateTorus(
    `oculus_collar_${room.id}`,
    { diameter: radius * 2 + 0.14, thickness: 0.18, tessellation: 48 },
    scene,
  );
  collar.position = new Vector3(room.centerX, h + 0.01, room.centerZ);
  collar.scaling = new Vector3(1, 0.45, 1);
  collar.material = accentMat;
  collar.isPickable = false;
  allMeshes.push(collar);

  // Glass oculus skylight disc using the shared ceiling glass material (no painted pattern)
  const skyDisc = MeshBuilder.CreateDisc(
    `oculus_sky_${room.id}`,
    { radius: radius + 0.04, tessellation: 48 },
    scene,
  );
  skyDisc.position = new Vector3(room.centerX, h + drumH, room.centerZ);
  skyDisc.rotation.x = -Math.PI / 2;
  skyDisc.material = glassMat;
  skyDisc.isPickable = false;
  allMeshes.push(skyDisc);

  // Ring of warm recessed downlights around oculus
  const lightCount = 12;
  const downlightParts: Mesh[] = [];
  for (let i = 0; i < lightCount; i++) {
    const a = (i / lightCount) * Math.PI * 2;
    const dl = MeshBuilder.CreateCylinder(
      `oculus_downlight_${room.id}_${i}`,
      { diameter: 0.14, height: 0.03, tessellation: 12 },
      scene,
    );
    dl.position = new Vector3(
      room.centerX + Math.cos(a) * (radius + 0.55),
      h - 0.01,
      room.centerZ + Math.sin(a) * (radius + 0.55),
    );
    downlightParts.push(dl);
  }
  mergeArchitecturalMeshes(downlightParts, `oculus_downlight_${room.id}_merged`, allMeshes, {
    material: lensMat,
  });
}

function buildCofferedSkyGridCeiling(
  room: RoomRect,
  wallT: number,
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  accentMat: PBRMaterial,
  glassMat: PBRMaterial,
  useGlass: boolean,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  const h = room.height;
  const borderH = 0.24;
  const skyW = room.width * 0.54;
  const skyD = room.depth * 0.6;
  const borderW = (room.width - skyW) / 2 + wallT;
  const borderD = (room.depth - skyD) / 2 + wallT;

  for (const sign of [-1, 1]) {
    const sideX = MeshBuilder.CreateBox(
      `coffered_grid_border_x_${room.id}_${sign > 0 ? 'e' : 'w'}`,
      { width: borderW, height: borderH, depth: room.depth + wallT * 2 },
      scene,
    );
    sideX.position = new Vector3(room.centerX + sign * (skyW / 2 + borderW / 2), h + borderH / 2, room.centerZ);
    sideX.material = ceilingMat;
    sideX.isPickable = false;
    allMeshes.push(sideX);

    const sideZ = MeshBuilder.CreateBox(
      `coffered_grid_border_z_${room.id}_${sign > 0 ? 's' : 'n'}`,
      { width: skyW + 0.02, height: borderH, depth: borderD },
      scene,
    );
    sideZ.position = new Vector3(room.centerX, h + borderH / 2, room.centerZ + sign * (skyD / 2 + borderD / 2));
    sideZ.material = ceilingMat;
    sideZ.isPickable = false;
    allMeshes.push(sideZ);
  }

  // Flush skylight glass pane (or opaque accent panel) seated directly at the top of the opening
  const paneY = h + borderH - 0.005;
  const sky = MeshBuilder.CreatePlane(
    `coffered_sky_pane_${room.id}`,
    { width: skyW + 0.08, height: skyD + 0.08 },
    scene,
  );
  sky.position = new Vector3(room.centerX, paneY, room.centerZ);
  sky.rotation.x = -Math.PI / 2;
  sky.material = useGlass ? glassMat : accentMat;
  sky.isPickable = false;
  allMeshes.push(sky);

  // Inner opening perimeter reveal trim
  const trimMat = useGlass ? accentMat : structMat;
  const trimParts: Mesh[] = [];
  for (const sign of [-1, 1]) {
    const tx = MeshBuilder.CreateBox(
      `coffered_grid_trim_x_${room.id}_${sign > 0 ? 'e' : 'w'}`,
      { width: 0.07, height: 0.06, depth: skyD + 0.06 },
      scene,
    );
    tx.position = new Vector3(room.centerX + sign * (skyW / 2 - 0.02), h + 0.03, room.centerZ);
    trimParts.push(tx);

    const tz = MeshBuilder.CreateBox(
      `coffered_grid_trim_z_${room.id}_${sign > 0 ? 's' : 'n'}`,
      { width: skyW + 0.06, height: 0.06, depth: 0.07 },
      scene,
    );
    tz.position = new Vector3(room.centerX, h + 0.03, room.centerZ + sign * (skyD / 2 - 0.02));
    trimParts.push(tz);
  }
  mergeArchitecturalMeshes(trimParts, `coffered_grid_trim_${room.id}_merged`, allMeshes, {
    material: trimMat,
  });

  // Flush mullion grid across the opening (top meets paneY exactly)
  const mullionH = borderH - 0.02;
  const mullionY = paneY - mullionH / 2;
  const cols = 3;
  const rows = 4;
  const barParts: Mesh[] = [];
  for (let c = 1; c < cols; c++) {
    const x = room.centerX - skyW / 2 + (c / cols) * skyW;
    const bar = MeshBuilder.CreateBox(
      `coffered_sky_bar_x_${room.id}_${c}`,
      { width: 0.14, height: mullionH, depth: skyD + 0.04 },
      scene,
    );
    bar.position = new Vector3(x, mullionY, room.centerZ);
    barParts.push(bar);
  }
  for (let r = 1; r < rows; r++) {
    const z = room.centerZ - skyD / 2 + (r / rows) * skyD;
    const bar = MeshBuilder.CreateBox(
      `coffered_sky_bar_z_${room.id}_${r}`,
      { width: skyW + 0.04, height: mullionH, depth: 0.14 },
      scene,
    );
    bar.position = new Vector3(room.centerX, mullionY, z);
    barParts.push(bar);
  }
  mergeArchitecturalMeshes(barParts, `coffered_sky_bars_${room.id}_merged`, allMeshes, {
    material: structMat,
    shadowCasters,
  });
}

function buildFlatRecessedCeiling(
  room: RoomRect,
  ceilingMat: PBRMaterial,
  accentMat: PBRMaterial,
  hasCustomAccent: boolean,
  lensMat: PBRMaterial,
  scene: Scene,
  allMeshes: AbstractMesh[],
  layerOffsetY = 0,
): void {
  const y = room.height - layerOffsetY;
  const ceiling = MeshBuilder.CreateGround(
    `ceiling_${room.id}`,
    { width: room.width + 0.4, height: room.depth + 0.4 },
    scene,
  );
  ceiling.position = new Vector3(room.centerX, y, room.centerZ);
  ceiling.rotation.x = Math.PI;
  ceiling.material = ceilingMat;
  ceiling.checkCollisions = true;
  ceiling.isPickable = false;
  allMeshes.push(ceiling);

  if (hasCustomAccent) {
    const trimParts: Mesh[] = [];
    for (const sign of [-1, 1]) {
      const trimX = MeshBuilder.CreateBox(
        `flat_trim_x_${room.id}_${sign > 0 ? 'e' : 'w'}`,
        { width: 0.1, height: 0.05, depth: room.depth - 0.14 },
        scene,
      );
      trimX.position = new Vector3(room.centerX + sign * (room.width / 2 - 0.03), y - 0.028, room.centerZ);
      trimParts.push(trimX);

      const trimZ = MeshBuilder.CreateBox(
        `flat_trim_z_${room.id}_${sign > 0 ? 's' : 'n'}`,
        { width: room.width + 0.04, height: 0.05, depth: 0.1 },
        scene,
      );
      trimZ.position = new Vector3(room.centerX, y - 0.028, room.centerZ + sign * (room.depth / 2 - 0.03));
      trimParts.push(trimZ);
    }
    mergeArchitecturalMeshes(trimParts, `flat_trim_${room.id}_merged`, allMeshes, {
      material: accentMat,
    });
  }

  const cols = Math.max(1, Math.floor(room.width / 4));
  const rows = Math.max(1, Math.floor(room.depth / 4));
  const stepX = room.width / (cols + 1);
  const stepZ = room.depth / (rows + 1);

  const downlightParts: Mesh[] = [];
  for (let cx = 1; cx <= cols; cx++) {
    for (let rz = 1; rz <= rows; rz++) {
      const disc = MeshBuilder.CreateDisc(`downlight_${room.id}_${cx}_${rz}`, { radius: 0.14, tessellation: 18 }, scene);
      disc.position = new Vector3(
        room.centerX - room.width / 2 + cx * stepX,
        y - 0.01,
        room.centerZ - room.depth / 2 + rz * stepZ,
      );
      disc.rotation.x = -Math.PI / 2;
      downlightParts.push(disc);
    }
  }
  mergeArchitecturalMeshes(downlightParts, `downlight_${room.id}_merged`, allMeshes, {
    material: lensMat,
  });
}

function buildCofferedCeiling(
  room: RoomRect,
  wallT: number,
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  accentMat: PBRMaterial,
  lensMat: PBRMaterial,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  const h = room.height;
  const cofferDepth = 0.30;
  const fieldY = h + cofferDepth;

  // Recessed upper coffer ceiling field + sealed perimeter closure
  buildCeilingPerimeterClosure(room, h, fieldY, wallT, ceilingMat, scene, allMeshes, 'coffered_closure');

  const ceiling = MeshBuilder.CreateGround(
    `ceiling_${room.id}`,
    { width: room.width + wallT * 2, height: room.depth + wallT * 2 },
    scene,
  );
  ceiling.position = new Vector3(room.centerX, fieldY, room.centerZ);
  ceiling.rotation.x = Math.PI;
  ceiling.material = ceilingMat;
  ceiling.checkCollisions = true;
  ceiling.isPickable = false;
  allMeshes.push(ceiling);

  // Balanced 2D coffer grid (interior beams + non-coplanar perimeter border beams)
  const cols = Math.max(2, Math.round(room.width / 2.8));
  const rows = Math.max(2, Math.round(room.depth / 2.8));
  const cellW = room.width / cols;
  const cellD = room.depth / rows;
  const beamW = Math.min(0.32, Math.min(cellW, cellD) * 0.18);

  const beamParts: Mesh[] = [];
  for (let c = 1; c < cols; c++) {
    const x = room.centerX - room.width / 2 + c * cellW;
    const beam = MeshBuilder.CreateBox(
      `coffer_beam_x_${room.id}_${c}`,
      { width: beamW, height: cofferDepth - 0.004, depth: room.depth + 0.06 },
      scene,
    );
    beam.position = new Vector3(x, h + cofferDepth / 2 + 0.002, room.centerZ);
    beamParts.push(beam);
  }
  for (let r = 1; r < rows; r++) {
    const z = room.centerZ - room.depth / 2 + r * cellD;
    const beam = MeshBuilder.CreateBox(
      `coffer_beam_z_${room.id}_${r}`,
      { width: room.width + 0.06, height: cofferDepth - 0.008, depth: beamW },
      scene,
    );
    beam.position = new Vector3(room.centerX, h + cofferDepth / 2 + 0.004, z);
    beamParts.push(beam);
  }
  // Perimeter coffer cornice beams embedded cleanly into the walls (no coplanar faces with walls or corners)
  const borderHalfW = beamW / 2;
  for (const sign of [-1, 1]) {
    const edgeX = MeshBuilder.CreateBox(
      `coffer_edge_x_${room.id}_${sign > 0 ? 'e' : 'w'}`,
      { width: borderHalfW + 0.03, height: cofferDepth - 0.01, depth: room.depth - borderHalfW * 2 },
      scene,
    );
    edgeX.position = new Vector3(
      room.centerX + sign * (room.width / 2 - borderHalfW / 2 + 0.015),
      h + cofferDepth / 2 + 0.005,
      room.centerZ,
    );
    beamParts.push(edgeX);

    const edgeZ = MeshBuilder.CreateBox(
      `coffer_edge_z_${room.id}_${sign > 0 ? 's' : 'n'}`,
      { width: room.width + 0.06, height: cofferDepth - 0.012, depth: borderHalfW + 0.03 },
      scene,
    );
    edgeZ.position = new Vector3(
      room.centerX,
      h + cofferDepth / 2 + 0.006,
      room.centerZ + sign * (room.depth / 2 - borderHalfW / 2 + 0.015),
    );
    beamParts.push(edgeZ);
  }
  mergeArchitecturalMeshes(beamParts, `coffer_${room.id}_merged`, allMeshes, {
    material: structMat,
    shadowCasters,
  });

  // Stepped inner molding frame & centered downlight inside every coffer bay
  const moldingParts: Mesh[] = [];
  const downlightParts: Mesh[] = [];
  const stepH = 0.10;
  const stepW = Math.min(0.11, beamW * 0.42);
  const innerW = Math.max(0.3, cellW - beamW);
  const innerD = Math.max(0.3, cellD - beamW);

  for (let c = 0; c < cols; c++) {
    const cx = room.centerX - room.width / 2 + (c + 0.5) * cellW;
    for (let r = 0; r < rows; r++) {
      const cz = room.centerZ - room.depth / 2 + (r + 0.5) * cellD;

      for (const sign of [-1, 1]) {
        const mx = MeshBuilder.CreateBox(
          `coffer_mold_x_${room.id}_${c}_${r}_${sign > 0 ? 'e' : 'w'}`,
          { width: stepW, height: stepH, depth: innerD },
          scene,
        );
        mx.position = new Vector3(cx + sign * (innerW / 2 - stepW / 2), fieldY - stepH / 2, cz);
        moldingParts.push(mx);

        const mz = MeshBuilder.CreateBox(
          `coffer_mold_z_${room.id}_${c}_${r}_${sign > 0 ? 's' : 'n'}`,
          { width: innerW, height: stepH, depth: stepW },
          scene,
        );
        mz.position = new Vector3(cx, fieldY - stepH / 2, cz + sign * (innerD / 2 - stepW / 2));
        moldingParts.push(mz);
      }

      const disc = MeshBuilder.CreateDisc(`coffer_downlight_${room.id}_${c}_${r}`, { radius: 0.13, tessellation: 16 }, scene);
      disc.position = new Vector3(cx, fieldY - 0.01, cz);
      disc.rotation.x = -Math.PI / 2;
      downlightParts.push(disc);
    }
  }
  mergeArchitecturalMeshes(moldingParts, `coffer_mold_${room.id}_merged`, allMeshes, {
    material: accentMat,
  });
  mergeArchitecturalMeshes(downlightParts, `coffer_downlight_${room.id}_merged`, allMeshes, {
    material: lensMat,
  });
}

/**
 * Rewrites a cylindrical column mesh's UVs into uniform metric coordinates
 * (circumference / tileMeters horizontally, height / tileMeters vertically)
 * so seamless architectural textures wrap around round and profiled columns
 * at exact 1:1 physical scale without stretching.
 */
export function applyCylindricalMetricUVs(
  mesh: Mesh,
  diameter: number,
  height: number,
  tileMeters = WALL_UV_TILE_METERS,
): void {
  const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
  if (!uvs) return;
  const safeTile = Math.max(tileMeters, 0.1);
  const scaleU = (Math.PI * Math.max(diameter, 0.05)) / safeTile;
  const scaleV = Math.max(height, 0.05) / safeTile;
  const scaled = new Float32Array(uvs.length);
  for (let i = 0; i < uvs.length; i += 2) {
    scaled[i] = uvs[i] * scaleU;
    scaled[i + 1] = uvs[i + 1] * scaleV;
  }
  mesh.setVerticesData(VertexBuffer.UVKind, scaled);
}

function buildInteriorColumns(
  rooms: RoomRect[],
  columnStyle: 'square_concrete' | 'round_concrete' | 'cast_iron',
  wallMat: PBRMaterial,
  customColumnMat: PBRMaterial | null,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  const defaultIronMat =
    columnStyle === 'cast_iron' && !customColumnMat
      ? (() => {
          const m = new PBRMaterial('pbr_cast_iron_column', scene);
          m.albedoColor = Color3.FromHexString('#2c2a29');
          m.roughness = 0.42;
          m.metallic = 0.78;
          return m;
        })()
      : null;

  const activeColumnMat = customColumnMat ?? (columnStyle === 'cast_iron' ? defaultIronMat : wallMat);

  for (const room of rooms) {
    if (room.kind !== 'hall' || room.width < 9 || room.depth < 10) continue;

    const offsetX = room.width * 0.28;
    const offsetZ = room.depth * 0.24;
    const coords: [number, number][] = [
      [room.centerX - offsetX, room.centerZ - offsetZ],
      [room.centerX + offsetX, room.centerZ - offsetZ],
      [room.centerX - offsetX, room.centerZ + offsetZ],
      [room.centerX + offsetX, room.centerZ + offsetZ],
    ];

    for (let i = 0; i < coords.length; i++) {
      const [cx, cz] = coords[i];
      if (columnStyle === 'square_concrete') {
        const col = MeshBuilder.CreateBox(
          `column_sq_${room.id}_${i}`,
          { width: 0.52, height: room.height, depth: 0.52 },
          scene,
        );
        col.position = new Vector3(cx, room.height / 2, cz);
        applyWorldSpaceWallUVs(col, cx, room.height / 2, cz, 0, WALL_UV_TILE_METERS, WALL_UV_TILE_METERS);
        col.material = activeColumnMat;
        col.checkCollisions = true;
        col.receiveShadows = true;
        shadowCasters.push(col);
        allMeshes.push(col);
      } else if (columnStyle === 'round_concrete') {
        const col = MeshBuilder.CreateCylinder(
          `column_rnd_${room.id}_${i}`,
          { diameter: 0.48, height: room.height, tessellation: 24 },
          scene,
        );
        col.position = new Vector3(cx, room.height / 2, cz);
        applyCylindricalMetricUVs(col, 0.48, room.height, WALL_UV_TILE_METERS);
        col.material = activeColumnMat;
        col.checkCollisions = true;
        col.receiveShadows = true;
        shadowCasters.push(col);
        allMeshes.push(col);
      } else {
        // Profiled slender column with plinth base and decorative capital
        const shaft = MeshBuilder.CreateCylinder(
          `column_iron_${room.id}_${i}`,
          { diameterTop: 0.2, diameterBottom: 0.24, height: room.height, tessellation: 20 },
          scene,
        );
        shaft.position = new Vector3(cx, room.height / 2, cz);
        applyCylindricalMetricUVs(shaft, 0.22, room.height, WALL_UV_TILE_METERS);
        shaft.material = activeColumnMat;
        shaft.checkCollisions = true;
        shaft.receiveShadows = true;
        shadowCasters.push(shaft);
        allMeshes.push(shaft);

        const base = MeshBuilder.CreateCylinder(
          `column_iron_base_${room.id}_${i}`,
          { diameter: 0.34, height: 0.32, tessellation: 16 },
          scene,
        );
        base.position = new Vector3(cx, 0.16, cz);
        applyCylindricalMetricUVs(base, 0.34, 0.32, WALL_UV_TILE_METERS);
        base.material = activeColumnMat;
        base.isPickable = false;
        allMeshes.push(base);

        const cap = MeshBuilder.CreateCylinder(
          `column_iron_cap_${room.id}_${i}`,
          { diameterTop: 0.36, diameterBottom: 0.22, height: 0.24, tessellation: 16 },
          scene,
        );
        cap.position = new Vector3(cx, room.height - 0.12, cz);
        applyCylindricalMetricUVs(cap, 0.29, 0.24, WALL_UV_TILE_METERS);
        cap.material = activeColumnMat;
        cap.isPickable = false;
        allMeshes.push(cap);
      }
    }
  }
}

function buildTrackLightingFixtures(
  walls: WallSegment[],
  config: ProceduralGalleryConfig,
  trackMat: PBRMaterial,
  lensMat: PBRMaterial,
  scene: Scene,
  allMeshes: AbstractMesh[],
): void {
  const trackStyle = config.trackStyle ?? 'wall_wash';
  const spacing = config.spotSpacingMeters ?? 2.6;
  const wallOffset = trackStyle === 'perimeter_loop' ? 1.45 : 1.1;
  const railDrop =
    trackStyle === 'recessed_slot'
      ? 0.03
      : trackStyle === 'suspended_cable'
        ? 0.45
        : trackStyle === 'perimeter_loop'
          ? 0.22
          : 0.14;
  const fixtureMatrices: Matrix[] = [];
  const lensMatrices: Matrix[] = [];
  const railParts: Mesh[] = [];

  for (const wall of walls) {
    if (!wall.isDisplayWall || wall.side === 'partition' || wall.length < 2.2) continue;

    const railLen = Math.max(1, wall.length - 1.4);
    const railY = wall.height - railDrop;
    const railX = wall.centerX + wall.normalX * (wall.thickness / 2 + wallOffset);
    const railZ = wall.centerZ + wall.normalZ * (wall.thickness / 2 + wallOffset);

    const rail = MeshBuilder.CreateBox(
      `track_${wall.id}`,
      {
        width: railLen,
        height: trackStyle === 'recessed_slot' ? 0.025 : 0.04,
        depth: trackStyle === 'recessed_slot' ? 0.08 : 0.05,
      },
      scene,
    );
    rail.position = new Vector3(railX, railY, railZ);
    rail.rotation.y = wall.rotationY;
    railParts.push(rail);

    const tangentX = Math.cos(wall.rotationY);
    const tangentZ = -Math.sin(wall.rotationY);

    // Suspension cables / stems for suspended_cable and perimeter_loop
    if (trackStyle === 'suspended_cable' || trackStyle === 'perimeter_loop') {
      const rodH = railDrop;
      for (const frac of [-0.42, 0, 0.42]) {
        const rod = MeshBuilder.CreateCylinder(
          `track_rod_${wall.id}_${frac}`,
          { diameter: trackStyle === 'suspended_cable' ? 0.012 : 0.02, height: rodH, tessellation: 8 },
          scene,
        );
        rod.position = new Vector3(
          railX + tangentX * frac * railLen,
          wall.height - rodH / 2,
          railZ + tangentZ * frac * railLen,
        );
        railParts.push(rod);
      }
    }

    const spotCount = Math.max(1, Math.floor(railLen / spacing));
    const step = railLen / (spotCount + 1);

    for (let i = 1; i <= spotCount; i++) {
      const along = -railLen / 2 + i * step;
      const sx = railX + tangentX * along;
      const sy = railY - (trackStyle === 'recessed_slot' ? 0.06 : 0.12);
      const sz = railZ + tangentZ * along;

      // Aim spotlight cylinder downward toward the display wall
      const rot = Quaternion.RotationYawPitchRoll(wall.rotationY, 0.72, 0);
      fixtureMatrices.push(Matrix.Compose(Vector3.One(), rot, new Vector3(sx, sy, sz)));

      const lensOffset = new Vector3(-wall.normalX * 0.06, -0.06, -wall.normalZ * 0.06);
      lensMatrices.push(
        Matrix.Compose(Vector3.One(), rot, new Vector3(sx + lensOffset.x, sy + lensOffset.y, sz + lensOffset.z)),
      );
    }
  }

  mergeArchitecturalMeshes(railParts, 'track_rails_merged', allMeshes, {
    material: trackMat,
  });

  if (fixtureMatrices.length > 0) {
    const housingProto = MeshBuilder.CreateCylinder(
      'track_spot_housings',
      { diameter: 0.09, height: 0.18, tessellation: 14 },
      scene,
    );
    housingProto.material = trackMat;
    housingProto.isPickable = false;
    housingProto.thinInstanceAdd(fixtureMatrices);
    allMeshes.push(housingProto);

    const lensProto = MeshBuilder.CreateDisc('track_spot_lenses', { radius: 0.038, tessellation: 12 }, scene);
    lensProto.material = lensMat;
    lensProto.isPickable = false;
    lensProto.thinInstanceAdd(lensMatrices);
    allMeshes.push(lensProto);
  }
}

function buildWoodenSideDecks(
  rooms: RoomRect[],
  scene: Scene,
  floorMeshes: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  const mainHall = rooms.find((r) => r.kind === 'hall') ?? rooms[0];
  if (!mainHall) return;

  const deckMat = createPbrMaterial(
    'pbr_wooden_side_deck',
    {
      albedoColor: '#c99f6d',
      roughness: 0.56,
      metallic: 0.02,
      uvScale: 3,
      uScale: 3,
      vScale: 6,
      floorPreset: 'warm_oak',
    },
    scene,
    '',
    true,
  );

  const trimMat = new PBRMaterial('pbr_wooden_deck_trim', scene);
  trimMat.albedoColor = Color3.FromHexString('#3f352c');
  trimMat.roughness = 0.72;
  trimMat.metallic = 0.05;

  const deckW = Math.min(2.6, mainHall.width * 0.16);
  const deckD = Math.min(7.5, mainHall.depth * 0.34);
  const deckH = 0.24;
  const deckZ = mainHall.centerZ + mainHall.depth / 2 - deckD / 2;

  for (const sign of [-1, 1]) {
    const sideLabel = sign > 0 ? 'e' : 'w';
    const deckX = mainHall.centerX + sign * (mainHall.width / 2 - deckW / 2);

    const deck = MeshBuilder.CreateBox(
      `wooden_side_deck_${sideLabel}`,
      { width: deckW, height: deckH, depth: deckD },
      scene,
    );
    deck.position = new Vector3(deckX, deckH / 2, deckZ);
    deck.material = deckMat;
    deck.checkCollisions = true;
    deck.receiveShadows = true;
    deck.isPickable = false;
    floorMeshes.push(deck);
    allMeshes.push(deck);

    // Recessed dark shadow-gap kick under the inner edge of the deck
    const kick = MeshBuilder.CreateBox(
      `wooden_side_deck_kick_${sideLabel}`,
      { width: 0.04, height: 0.06, depth: deckD },
      scene,
    );
    kick.position = new Vector3(deckX - sign * (deckW / 2 - 0.01), 0.03, deckZ);
    kick.material = trimMat;
    kick.isPickable = false;
    allMeshes.push(kick);
  }
}
