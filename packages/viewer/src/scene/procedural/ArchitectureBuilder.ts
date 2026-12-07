import {
  AbstractMesh,
  Color3,
  DynamicTexture,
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
import type { ProceduralGalleryConfig } from '@art-gallery/shared';
import type { FloorPlan, RoomRect, WallSegment } from './FloorPlanGenerator.js';
import { createPbrMaterial, kelvinToColor3 } from './PbrMaterialFactory.js';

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

  const accentWallMat = config.accentWallColor
    ? createPbrMaterial(
        'pbr_wall_accent',
        { ...config.wallMaterial, albedoColor: config.accentWallColor },
        scene,
        apiBase,
        false,
      )
    : null;

  const partitionEdgeMat = config.partitionEdgeColor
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
  const skirtingMat = new PBRMaterial('pbr_skirting', scene);
  skirtingMat.albedoColor = Color3.FromHexString(
    skirtingStyle === 'shadow_gap' ? '#18181b' : (config.skirtingColor ?? '#3f3f46'),
  );
  skirtingMat.roughness = skirtingStyle === 'shadow_gap' ? 0.95 : 0.55;
  skirtingMat.metallic = skirtingStyle === 'vent_grille' ? 0.35 : 0.05;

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

  const skyMat = new PBRMaterial('pbr_skylight_glass', scene);
  skyMat.albedoColor = Color3.FromHexString('#e6f2ff');
  skyMat.emissiveColor = Color3.FromHexString('#dceeff').scale(1.1);
  skyMat.roughness = 0.2;
  skyMat.metallic = 0;

  const woodTrimMat = new PBRMaterial('pbr_wood_trim', scene);
  woodTrimMat.albedoColor = Color3.FromHexString('#b08659');
  woodTrimMat.roughness = 0.52;
  woodTrimMat.metallic = 0.02;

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
      buildLuminousGridCeiling(room, ceilingStructMat, skyMat, scene, allMeshes, floorLayerY);
    } else if (ceilingStyle === 'skylight_beams' && room.kind === 'hall') {
      buildSkylightBeamCeiling(room, config, ceilingMat, ceilingStructMat, skyMat, scene, shadowCasters, allMeshes);
    } else if (ceilingStyle === 'pitched_truss_skylight' && room.kind === 'hall') {
      buildPitchedTrussSkylightCeiling(room, config, ceilingMat, ceilingStructMat, ceilingAccentMat, skyMat, scene, shadowCasters, allMeshes);
    } else if (ceilingStyle === 'pitched_panel_skylights' && room.kind === 'hall') {
      buildPitchedPanelSkylightsCeiling(room, config, ceilingMat, ceilingStructMat, wallMat, skyMat, lensMat, scene, allMeshes);
    } else if (ceilingStyle === 'wood_slat_perimeter_skylight' && room.kind === 'hall') {
      const slatMat = config.ceilingAccentMaterial
        ? ceilingAccentMat
        : config.ceilingStructureMaterial
          ? ceilingStructMat
          : woodTrimMat;
      buildWoodSlatPerimeterSkylightCeiling(room, config, ceilingMat, skyMat, slatMat, scene, shadowCasters, allMeshes);
    } else if (ceilingStyle === 'exposed_joists') {
      buildExposedJoistsCeiling(room, config, ceilingMat, ceilingStructMat, lensMat, scene, shadowCasters, allMeshes, floorLayerY);
    } else if (ceilingStyle === 'baffle_skylight' && room.kind === 'hall') {
      buildBaffleSkylightCeiling(room, config, ceilingStructMat, skyMat, scene, shadowCasters, allMeshes);
    } else if (ceilingStyle === 'ribbed_led_canopy') {
      buildRibbedLedCanopyCeiling(room, config, ceilingMat, ceilingStructMat, lensMat, scene, shadowCasters, allMeshes);
    } else if (ceilingStyle === 'oculus_sky' && room.kind === 'hall') {
      buildOculusSkyCeiling(room, ceilingMat, ceilingStructMat, lensMat, scene, allMeshes);
    } else if (ceilingStyle === 'coffered_sky_grid' && room.kind === 'hall') {
      buildCofferedSkyGridCeiling(room, ceilingMat, ceilingStructMat, skyMat, scene, shadowCasters, allMeshes);
    } else if (ceilingStyle === 'coffered') {
      buildCofferedCeiling(room, ceilingMat, ceilingStructMat, lensMat, scene, shadowCasters, allMeshes);
    } else {
      buildFlatRecessedCeiling(room, ceilingMat, lensMat, scene, allMeshes, floorLayerY);
    }
  }

  // 2. Architectural Walls, Accent Edges, Upper Clerestory Cove, Skirting & Portal Trim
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
    const isRecessedPlinth = skirtingStyle === 'recessed_plinth' && skirtingH > 0.005 && seg.hasSkirting;
    const wallH = isRecessedPlinth ? Math.max(0.5, seg.height - skirtingH) : seg.height;
    const wallY = isRecessedPlinth ? skirtingH + wallH / 2 : seg.centerY;

    const wall = MeshBuilder.CreateBox(
      seg.id,
      { width: seg.length, height: wallH, depth: seg.thickness },
      scene,
    );
    wall.position = new Vector3(seg.centerX, wallY, seg.centerZ);
    wall.rotation.y = seg.rotationY;
    wall.material = useAccent ? accentWallMat : wallMat;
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
      const band = MeshBuilder.CreateBox(
        `upper_cove_${seg.id}`,
        { width: seg.length + 0.006, height: upperCoveH, depth: seg.thickness + 0.012 },
        scene,
      );
      band.position = new Vector3(seg.centerX, seg.height - upperCoveH / 2, seg.centerZ);
      band.rotation.y = seg.rotationY;
      upperCoveParts.push(band);
    }

    // Skirting / Shadow-gap / Vent-grille / Inward-recessed floating plinth baseboard
    if (skirtingH > 0.005 && seg.hasSkirting) {
      const effectiveH = skirtingStyle === 'shadow_gap' ? Math.min(skirtingH, 0.05) : skirtingH;
      const skirtDepth =
        skirtingStyle === 'recessed_plinth'
          ? Math.max(0.08, seg.thickness - 0.1)
          : seg.thickness + (skirtingStyle === 'shadow_gap' ? 0.008 : 0.025);
      const skirtWidth =
        skirtingStyle === 'recessed_plinth' ? Math.max(0.1, seg.length - 0.04) : seg.length + 0.01;
      const skirt = MeshBuilder.CreateBox(
        `skirting_${seg.id}`,
        { width: skirtWidth, height: effectiveH, depth: skirtDepth },
        scene,
      );
      skirt.position = new Vector3(seg.centerX, effectiveH / 2, seg.centerZ);
      skirt.rotation.y = seg.rotationY;
      skirtingParts.push(skirt);

      if (skirtingStyle === 'vent_grille' && effectiveH >= 0.08 && louverMat) {
        for (const frac of [0.32, 0.68]) {
          const slat = MeshBuilder.CreateBox(
            `skirting_vent_${seg.id}_${frac}`,
            { width: seg.length + 0.014, height: 0.014, depth: skirtDepth + 0.008 },
            scene,
          );
          slat.position = new Vector3(seg.centerX, effectiveH * frac, seg.centerZ);
          slat.rotation.y = seg.rotationY;
          skirtingVentParts.push(slat);
        }
      }
    }

    // Optional natural oak portal wood trim framing doorway openings
    if (portalFrameStyle === 'wood_trim' && seg.id.endsWith('_lintel')) {
      const portalHeight = seg.centerY - seg.height / 2;
      if (portalHeight > 1.5) {
        const trimT = 0.07;
        const trimDepth = seg.thickness + 0.05;
        const tangentX = Math.cos(seg.rotationY);
        const tangentZ = -Math.sin(seg.rotationY);

        // Header trim
        const header = MeshBuilder.CreateBox(
          `portal_trim_top_${seg.id}`,
          { width: seg.length + trimT * 2, height: trimT, depth: trimDepth },
          scene,
        );
        header.position = new Vector3(seg.centerX, portalHeight - trimT / 2, seg.centerZ);
        header.rotation.y = seg.rotationY;
        header.material = woodTrimMat;
        header.isPickable = false;
        allMeshes.push(header);

        // Left & right jambs
        for (const sign of [-1, 1]) {
          const jamb = MeshBuilder.CreateBox(
            `portal_trim_jamb_${seg.id}_${sign > 0 ? 'r' : 'l'}`,
            { width: trimT, height: portalHeight, depth: trimDepth },
            scene,
          );
          jamb.position = new Vector3(
            seg.centerX + tangentX * sign * (seg.length / 2 - trimT / 2),
            portalHeight / 2,
            seg.centerZ + tangentZ * sign * (seg.length / 2 - trimT / 2),
          );
          jamb.rotation.y = seg.rotationY;
          jamb.material = woodTrimMat;
          jamb.isPickable = false;
          allMeshes.push(jamb);
        }
      }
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
    buildInteriorColumns(plan.rooms, columnStyle, wallMat, scene, shadowCasters, allMeshes);
  }

  // 4. Architectural Daylight Windows
  const windowStyle = config.windowStyle ?? 'none';
  if (windowStyle !== 'none') {
    buildArchitecturalWindows(plan.rooms, plan.walls, windowStyle, skyMat, scene, allMeshes);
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

function buildSkylightBeamCeiling(
  room: RoomRect,
  config: ProceduralGalleryConfig,
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  skyMat: PBRMaterial,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  const h = room.height;
  const beamSpacing = config.beamSpacingMeters ?? 2.2;
  const beamDepth = 0.38;
  const beamWidth = 0.22;

  const skylight = MeshBuilder.CreatePlane(
    `skylight_${room.id}`,
    { width: room.width, height: room.depth },
    scene,
  );
  skylight.position = new Vector3(room.centerX, h + beamDepth + 0.15, room.centerZ);
  skylight.rotation.x = -Math.PI / 2;
  skylight.material = skyMat;
  skylight.isPickable = false;
  allMeshes.push(skylight);

  const countZ = Math.max(2, Math.floor(room.depth / beamSpacing));
  const stepZ = room.depth / countZ;
  const beamParts: Mesh[] = [];
  for (let i = 0; i <= countZ; i++) {
    const z = room.centerZ - room.depth / 2 + i * stepZ;
    const beam = MeshBuilder.CreateBox(
      `beam_z_${room.id}_${i}`,
      { width: room.width, height: beamDepth, depth: beamWidth },
      scene,
    );
    beam.position = new Vector3(room.centerX, h + beamDepth / 2, z);
    beamParts.push(beam);
  }

  for (const sign of [-1, 1]) {
    const longBeam = MeshBuilder.CreateBox(
      `beam_x_${room.id}_${sign > 0 ? 'e' : 'w'}`,
      { width: beamWidth * 1.2, height: beamDepth * 0.9, depth: room.depth },
      scene,
    );
    longBeam.position = new Vector3(room.centerX + sign * (room.width * 0.28), h + beamDepth / 2, room.centerZ);
    beamParts.push(longBeam);
  }
  mergeArchitecturalMeshes(beamParts, `beam_z_${room.id}_merged`, allMeshes, {
    material: structMat,
    checkCollisions: true,
    shadowCasters,
  });
}

function buildLuminousGridCeiling(
  room: RoomRect,
  ceilingMat: PBRMaterial,
  skyMat: PBRMaterial,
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
  diffuser.material = skyMat;
  diffuser.isPickable = false;
  allMeshes.push(diffuser);

  const cellSize = 1.6;
  const cols = Math.max(2, Math.round(room.width / cellSize));
  const rows = Math.max(2, Math.round(room.depth / cellSize));
  const stepX = room.width / cols;
  const stepZ = room.depth / rows;

  const gridParts: Mesh[] = [];
  for (let i = 0; i <= cols; i++) {
    const x = room.centerX - room.width / 2 + i * stepX;
    const bar = MeshBuilder.CreateBox(
      `luminous_grid_x_${room.id}_${i}`,
      { width: 0.05, height: 0.06, depth: room.depth },
      scene,
    );
    bar.position = new Vector3(x, y, room.centerZ);
    gridParts.push(bar);
  }

  for (let j = 0; j <= rows; j++) {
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
    material: ceilingMat,
  });
}

function buildPitchedTrussSkylightCeiling(
  room: RoomRect,
  config: ProceduralGalleryConfig,
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  accentMat: PBRMaterial,
  skyMat: PBRMaterial,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  const h = room.height;
  const rise = Math.min(2.2, room.width * 0.16);
  const skyWidth = room.width * 0.44;
  const flankRun = (room.width - skyWidth) / 2;
  const flankLen = Math.hypot(flankRun, rise);
  const slopeAngle = Math.atan2(rise, flankRun);

  // Sloped solid side flanks rising toward the central gabled skylight
  for (const sign of [-1, 1]) {
    const flank = MeshBuilder.CreateBox(
      `pitched_flank_${room.id}_${sign > 0 ? 'e' : 'w'}`,
      { width: flankLen + 0.15, height: 0.14, depth: room.depth + 0.3 },
      scene,
    );
    flank.position = new Vector3(
      room.centerX + sign * (skyWidth / 2 + flankRun / 2),
      h + rise / 2,
      room.centerZ,
    );
    flank.rotation.z = -sign * slopeAngle;
    flank.material = ceilingMat;
    flank.isPickable = false;
    allMeshes.push(flank);
  }

  // Central gabled glass skylight planes
  const skyRise = rise * 0.45;
  const skyHalf = skyWidth / 2;
  const skyPanelLen = Math.hypot(skyHalf, skyRise);
  const skyAngle = Math.atan2(skyRise, skyHalf);
  for (const sign of [-1, 1]) {
    const glass = MeshBuilder.CreatePlane(
      `pitched_sky_${room.id}_${sign > 0 ? 'e' : 'w'}`,
      { width: skyPanelLen + 0.1, height: room.depth },
      scene,
    );
    glass.position = new Vector3(
      room.centerX + sign * (skyHalf / 2),
      h + rise + skyRise / 2,
      room.centerZ,
    );
    glass.rotation.x = -Math.PI / 2;
    glass.rotation.y = sign * skyAngle;
    glass.material = skyMat;
    glass.isPickable = false;
    allMeshes.push(glass);
  }

  // Exposed white steel truss rafters spanning across the room (merged per material)
  const spacing = config.beamSpacingMeters ?? 3.2;
  const countZ = Math.max(2, Math.floor(room.depth / spacing));
  const stepZ = room.depth / countZ;
  const lowerChords: Mesh[] = [];
  const upperChords: Mesh[] = [];
  const trussPosts: Mesh[] = [];
  for (let i = 1; i < countZ; i++) {
    const z = room.centerZ - room.depth / 2 + i * stepZ;
    const lowerChord = MeshBuilder.CreateBox(
      `truss_lower_${room.id}_${i}`,
      { width: room.width * 0.96, height: 0.12, depth: 0.12 },
      scene,
    );
    lowerChord.position = new Vector3(room.centerX, h + 0.25, z);
    lowerChords.push(lowerChord);

    const upperChord = MeshBuilder.CreateBox(
      `truss_upper_${room.id}_${i}`,
      { width: room.width * 0.82, height: 0.1, depth: 0.1 },
      scene,
    );
    upperChord.position = new Vector3(room.centerX, h + 0.72, z);
    upperChords.push(upperChord);

    const posts = 5;
    for (let p = 0; p <= posts; p++) {
      const px = room.centerX - room.width * 0.38 + (p / posts) * (room.width * 0.76);
      const post = MeshBuilder.CreateBox(
        `truss_post_${room.id}_${i}_${p}`,
        { width: 0.06, height: 0.48, depth: 0.08 },
        scene,
      );
      post.position = new Vector3(px, h + 0.48, z);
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
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  wallMat: PBRMaterial,
  skyMat: PBRMaterial,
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
      { width: ridgeLen, height: slabT, depth: room.depth + 0.3 },
      scene,
    );
    ridgeBand.position = new Vector3(sign * (ridgeLen / 2 - 0.04), 0, 0);
    ridgeBand.material = ceilingMat;
    ridgeBand.isPickable = false;
    ridgeBand.parent = wing;
    allMeshes.push(ridgeBand);

    // Eave plaster band
    const eaveLen = (1 - outerEndFrac) * slopeLen + 0.2;
    const eaveCenterU = outerEndFrac * slopeLen + eaveLen / 2 - 0.05;
    const eaveBand = MeshBuilder.CreateBox(
      `pitched_eave_${room.id}_${sideLabel}`,
      { width: eaveLen, height: slabT, depth: room.depth + 0.3 },
      scene,
    );
    eaveBand.position = new Vector3(sign * eaveCenterU, 0, 0);
    eaveBand.material = ceilingMat;
    eaveBand.isPickable = false;
    eaveBand.parent = wing;
    allMeshes.push(eaveBand);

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

    // Recessed luminous skylight panels & eave linear light slits per bay
    for (let i = 0; i < countZ; i++) {
      const bayZ = -room.depth / 2 + (i + 0.5) * bayStepZ;

      const skyPanel = MeshBuilder.CreatePlane(
        `pitched_skylight_${room.id}_${sideLabel}_${i}`,
        { width: skySpanU, height: openingZ },
        scene,
      );
      skyPanel.position = new Vector3(sign * skyCenterU, slabT * 0.55, bayZ);
      skyPanel.rotation.x = -Math.PI / 2;
      skyPanel.material = skyMat;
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
      room.centerX - halfW, h, gableZ,
      room.centerX + halfW, h, gableZ,
      room.centerX, h + rise, gableZ,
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
  ceilingMat: PBRMaterial,
  skyMat: PBRMaterial,
  woodMat: PBRMaterial,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  const h = room.height;
  const slotWidth = Math.min(1.6, room.width * 0.15);
  const canopyWidth = Math.max(2, room.width - slotWidth * 2);

  // Full glowing daylight skylight recessed above the wood canopy
  const sky = MeshBuilder.CreatePlane(
    `perimeter_sky_${room.id}`,
    { width: room.width, height: room.depth },
    scene,
  );
  sky.position = new Vector3(room.centerX, h + 0.55, room.centerZ);
  sky.rotation.x = -Math.PI / 2;
  sky.material = skyMat;
  sky.isPickable = false;
  allMeshes.push(sky);

  // Suspended wood-slat canopy backing in center
  const backing = MeshBuilder.CreateBox(
    `wood_canopy_backing_${room.id}`,
    { width: canopyWidth, height: 0.12, depth: room.depth - 0.6 },
    scene,
  );
  backing.position = new Vector3(room.centerX, h + 0.14, room.centerZ);
  backing.material = ceilingMat;
  backing.isPickable = false;
  shadowCasters.push(backing);
  allMeshes.push(backing);

  // Rhythmic wooden acoustic slats across the canopy underside (merged into 1 draw call)
  const slatSpacing = Math.max(0.28, (config.beamSpacingMeters ?? 2.0) * 0.18);
  const slatCount = Math.max(6, Math.floor((room.depth - 0.8) / slatSpacing));
  const stepZ = (room.depth - 0.8) / slatCount;
  const slatParts: Mesh[] = [];
  for (let i = 0; i <= slatCount; i++) {
    const z = room.centerZ - (room.depth - 0.8) / 2 + i * stepZ;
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
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  lensMat: PBRMaterial,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
  layerOffsetY = 0,
): void {
  buildFlatRecessedCeiling(room, ceilingMat, lensMat, scene, allMeshes, layerOffsetY);
  const spacing = Math.min(config.beamSpacingMeters ?? 1.5, 2.2);
  const countZ = Math.max(3, Math.floor(room.depth / spacing));
  const stepZ = room.depth / countZ;
  const joistH = 0.22;

  const joistParts: Mesh[] = [];
  for (let i = 1; i < countZ; i++) {
    const z = room.centerZ - room.depth / 2 + i * stepZ;
    const joist = MeshBuilder.CreateBox(
      `joist_${room.id}_${i}`,
      { width: room.width, height: joistH, depth: 0.16 },
      scene,
    );
    joist.position = new Vector3(room.centerX, room.height - joistH / 2 - layerOffsetY, z);
    joistParts.push(joist);
  }
  mergeArchitecturalMeshes(joistParts, `joist_${room.id}_merged`, allMeshes, {
    material: structMat,
    shadowCasters,
  });
}

function buildBaffleSkylightCeiling(
  room: RoomRect,
  config: ProceduralGalleryConfig,
  ceilingMat: PBRMaterial,
  skyMat: PBRMaterial,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  const h = room.height;
  const baffleH = 0.85;
  const baffleW = 0.55;
  const spacing = config.beamSpacingMeters ?? 2.6;

  const sky = MeshBuilder.CreatePlane(
    `baffle_sky_${room.id}`,
    { width: room.width, height: room.depth },
    scene,
  );
  sky.position = new Vector3(room.centerX, h + baffleH + 0.2, room.centerZ);
  sky.rotation.x = -Math.PI / 2;
  sky.material = skyMat;
  sky.isPickable = false;
  allMeshes.push(sky);

  const countZ = Math.max(2, Math.floor(room.depth / spacing));
  const stepZ = room.depth / countZ;
  const baffleParts: Mesh[] = [];
  for (let i = 0; i <= countZ; i++) {
    const z = room.centerZ - room.depth / 2 + i * stepZ;
    const baffle = MeshBuilder.CreateBox(
      `baffle_${room.id}_${i}`,
      { width: room.width, height: baffleH, depth: baffleW },
      scene,
    );
    baffle.position = new Vector3(room.centerX, h + baffleH / 2, z);
    baffleParts.push(baffle);
  }
  mergeArchitecturalMeshes(baffleParts, `baffle_${room.id}_merged`, allMeshes, {
    material: ceilingMat,
    shadowCasters,
  });
}

function buildRibbedLedCanopyCeiling(
  room: RoomRect,
  config: ProceduralGalleryConfig,
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  lensMat: PBRMaterial,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  const h = room.height;
  const backing = MeshBuilder.CreatePlane(
    `ribbed_backing_${room.id}`,
    { width: room.width, height: room.depth },
    scene,
  );
  backing.position = new Vector3(room.centerX, h + 0.24, room.centerZ);
  backing.rotation.x = -Math.PI / 2;
  backing.material = ceilingMat;
  backing.isPickable = false;
  allMeshes.push(backing);

  const spacing = Math.max(0.55, Math.min(1.6, config.beamSpacingMeters ?? 1.1));
  const countX = Math.max(4, Math.floor(room.width / spacing));
  const stepX = room.width / countX;

  const finParts: Mesh[] = [];
  const ledParts: Mesh[] = [];
  for (let i = 0; i <= countX; i++) {
    const x = room.centerX - room.width / 2 + i * stepX;
    const rib = MeshBuilder.CreateBox(
      `ribbed_fin_${room.id}_${i}`,
      { width: 0.12, height: 0.22, depth: room.depth },
      scene,
    );
    rib.position = new Vector3(x, h + 0.11, room.centerZ);
    finParts.push(rib);

    if (i < countX && i % 2 === 0) {
      const strip = MeshBuilder.CreateBox(
        `ribbed_led_${room.id}_${i}`,
        { width: 0.06, height: 0.02, depth: room.depth * 0.92 },
        scene,
      );
      strip.position = new Vector3(x + stepX / 2, h + 0.22, room.centerZ);
      ledParts.push(strip);
    }
  }
  mergeArchitecturalMeshes(finParts, `ribbed_fin_${room.id}_merged`, allMeshes, {
    material: structMat,
    shadowCasters,
  });
  mergeArchitecturalMeshes(ledParts, `ribbed_led_${room.id}_merged`, allMeshes, {
    material: lensMat,
  });
}

function buildOculusSkyCeiling(
  room: RoomRect,
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  lensMat: PBRMaterial,
  scene: Scene,
  allMeshes: AbstractMesh[],
): void {
  const h = room.height;
  const radius = Math.min(room.width, room.depth) * 0.28;
  const sideW = (room.width - radius * 2) / 2;
  const sideD = (room.depth - radius * 2) / 2;

  // 4 outer ceiling slabs framing the central square
  if (sideW > 0.05) {
    for (const sign of [-1, 1]) {
      const slab = MeshBuilder.CreateBox(
        `oculus_slab_x_${room.id}_${sign > 0 ? 'e' : 'w'}`,
        { width: sideW, height: 0.14, depth: room.depth },
        scene,
      );
      slab.position = new Vector3(room.centerX + sign * (radius + sideW / 2), h + 0.07, room.centerZ);
      slab.material = ceilingMat;
      slab.isPickable = false;
      allMeshes.push(slab);
    }
  }
  if (sideD > 0.05) {
    for (const sign of [-1, 1]) {
      const slab = MeshBuilder.CreateBox(
        `oculus_slab_z_${room.id}_${sign > 0 ? 's' : 'n'}`,
        { width: radius * 2, height: 0.14, depth: sideD },
        scene,
      );
      slab.position = new Vector3(room.centerX, h + 0.07, room.centerZ + sign * (radius + sideD / 2));
      slab.material = ceilingMat;
      slab.isPickable = false;
      allMeshes.push(slab);
    }
  }

  // Ring collar closing corners around circular opening
  const collar = MeshBuilder.CreateTorus(
    `oculus_collar_${room.id}`,
    { diameter: radius * 2 + 0.35, thickness: 0.35, tessellation: 40 },
    scene,
  );
  collar.position = new Vector3(room.centerX, h + 0.04, room.centerZ);
  collar.scaling = new Vector3(1, 0.4, 1);
  collar.material = structMat;
  collar.isPickable = false;
  allMeshes.push(collar);

  // Blue-sky & clouds oculus disc
  const skyDomeMat = new PBRMaterial(`pbr_oculus_sky_${room.id}`, scene);
  skyDomeMat.albedoColor = Color3.FromHexString('#7bb8eb');
  skyDomeMat.emissiveColor = Color3.FromHexString('#87c2f0').scale(0.85);
  skyDomeMat.roughness = 0.4;
  skyDomeMat.metallic = 0;

  try {
    const tex = new DynamicTexture(`oculus_sky_tex_${room.id}`, { width: 512, height: 512 }, scene, false);
    const ctx = tex.getContext();
    if (ctx) {
      const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 256);
      grad.addColorStop(0, '#c6e4fb');
      grad.addColorStop(0.6, '#7cb7ea');
      grad.addColorStop(1, '#589ad8');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 512, 512);
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      for (let i = 0; i < 18; i++) {
        ctx.beginPath();
        ctx.arc(80 + ((i * 89) % 350), 90 + ((i * 67) % 320), 28 + (i % 24), 0, Math.PI * 2);
        ctx.fill();
      }
      tex.update();
      skyDomeMat.albedoTexture = tex;
      skyDomeMat.emissiveTexture = tex;
    }
  } catch {
    // Fallback to solid sky color in NullEngine
  }

  const skyDisc = MeshBuilder.CreateDisc(
    `oculus_sky_${room.id}`,
    { radius: radius + 0.2, tessellation: 40 },
    scene,
  );
  skyDisc.position = new Vector3(room.centerX, h + 0.22, room.centerZ);
  skyDisc.rotation.x = -Math.PI / 2;
  skyDisc.material = skyDomeMat;
  skyDisc.isPickable = false;
  allMeshes.push(skyDisc);

  // Ring of warm recessed downlights around oculus
  const lightCount = 12;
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
    dl.material = lensMat;
    dl.isPickable = false;
    allMeshes.push(dl);
  }
}

function buildCofferedSkyGridCeiling(
  room: RoomRect,
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  skyMat: PBRMaterial,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  const h = room.height;
  const skyW = room.width * 0.54;
  const skyD = room.depth * 0.6;
  const borderW = (room.width - skyW) / 2;
  const borderD = (room.depth - skyD) / 2;

  for (const sign of [-1, 1]) {
    const sideX = MeshBuilder.CreateBox(
      `coffered_grid_border_x_${room.id}_${sign > 0 ? 'e' : 'w'}`,
      { width: borderW, height: 0.24, depth: room.depth },
      scene,
    );
    sideX.position = new Vector3(room.centerX + sign * (skyW / 2 + borderW / 2), h + 0.12, room.centerZ);
    sideX.material = ceilingMat;
    sideX.isPickable = false;
    allMeshes.push(sideX);

    const sideZ = MeshBuilder.CreateBox(
      `coffered_grid_border_z_${room.id}_${sign > 0 ? 's' : 'n'}`,
      { width: skyW, height: 0.24, depth: borderD },
      scene,
    );
    sideZ.position = new Vector3(room.centerX, h + 0.12, room.centerZ + sign * (skyD / 2 + borderD / 2));
    sideZ.material = ceilingMat;
    sideZ.isPickable = false;
    allMeshes.push(sideZ);
  }

  // Blue-sky skylight pane
  const sky = MeshBuilder.CreatePlane(
    `coffered_sky_pane_${room.id}`,
    { width: skyW, height: skyD },
    scene,
  );
  sky.position = new Vector3(room.centerX, h + 0.3, room.centerZ);
  sky.rotation.x = -Math.PI / 2;
  sky.material = skyMat;
  sky.isPickable = false;
  allMeshes.push(sky);

  // Mullion grid across skylight opening
  const cols = 3;
  const rows = 4;
  for (let c = 1; c < cols; c++) {
    const x = room.centerX - skyW / 2 + (c / cols) * skyW;
    const bar = MeshBuilder.CreateBox(
      `coffered_sky_bar_x_${room.id}_${c}`,
      { width: 0.14, height: 0.22, depth: skyD },
      scene,
    );
    bar.position = new Vector3(x, h + 0.16, room.centerZ);
    bar.material = structMat;
    bar.isPickable = false;
    shadowCasters.push(bar);
    allMeshes.push(bar);
  }
  for (let r = 1; r < rows; r++) {
    const z = room.centerZ - skyD / 2 + (r / rows) * skyD;
    const bar = MeshBuilder.CreateBox(
      `coffered_sky_bar_z_${room.id}_${r}`,
      { width: skyW, height: 0.22, depth: 0.14 },
      scene,
    );
    bar.position = new Vector3(room.centerX, h + 0.16, z);
    bar.material = structMat;
    bar.isPickable = false;
    shadowCasters.push(bar);
    allMeshes.push(bar);
  }
}

function buildFlatRecessedCeiling(
  room: RoomRect,
  ceilingMat: PBRMaterial,
  lensMat: PBRMaterial,
  scene: Scene,
  allMeshes: AbstractMesh[],
  layerOffsetY = 0,
): void {
  const ceiling = MeshBuilder.CreateGround(
    `ceiling_${room.id}`,
    { width: room.width + 0.4, height: room.depth + 0.4 },
    scene,
  );
  ceiling.position = new Vector3(room.centerX, room.height - layerOffsetY, room.centerZ);
  ceiling.rotation.x = Math.PI;
  ceiling.material = ceilingMat;
  ceiling.checkCollisions = true;
  ceiling.isPickable = false;
  allMeshes.push(ceiling);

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
        room.height - 0.01 - layerOffsetY,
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
  ceilingMat: PBRMaterial,
  structMat: PBRMaterial,
  lensMat: PBRMaterial,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  buildFlatRecessedCeiling(room, ceilingMat, lensMat, scene, allMeshes);
  const ribH = 0.25;
  for (const offset of [-room.depth * 0.25, 0, room.depth * 0.25]) {
    const rib = MeshBuilder.CreateBox(
      `coffer_${room.id}_${offset.toFixed(1)}`,
      { width: room.width, height: ribH, depth: 0.24 },
      scene,
    );
    rib.position = new Vector3(room.centerX, room.height - ribH / 2, room.centerZ + offset);
    rib.material = structMat;
    rib.isPickable = false;
    shadowCasters.push(rib);
    allMeshes.push(rib);
  }
}

function buildInteriorColumns(
  rooms: RoomRect[],
  columnStyle: 'square_concrete' | 'round_concrete' | 'cast_iron',
  wallMat: PBRMaterial,
  scene: Scene,
  shadowCasters: AbstractMesh[],
  allMeshes: AbstractMesh[],
): void {
  const ironMat =
    columnStyle === 'cast_iron'
      ? (() => {
          const m = new PBRMaterial('pbr_cast_iron_column', scene);
          m.albedoColor = Color3.FromHexString('#2c2a29');
          m.roughness = 0.42;
          m.metallic = 0.78;
          return m;
        })()
      : null;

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
        col.material = wallMat;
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
        col.material = wallMat;
        col.checkCollisions = true;
        col.receiveShadows = true;
        shadowCasters.push(col);
        allMeshes.push(col);
      } else {
        // Historic cast-iron column with plinth base and decorative capital
        const shaft = MeshBuilder.CreateCylinder(
          `column_iron_${room.id}_${i}`,
          { diameterTop: 0.2, diameterBottom: 0.24, height: room.height, tessellation: 20 },
          scene,
        );
        shaft.position = new Vector3(cx, room.height / 2, cz);
        shaft.material = ironMat;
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
        base.material = ironMat;
        base.isPickable = false;
        allMeshes.push(base);

        const cap = MeshBuilder.CreateCylinder(
          `column_iron_cap_${room.id}_${i}`,
          { diameterTop: 0.36, diameterBottom: 0.22, height: 0.24, tessellation: 16 },
          scene,
        );
        cap.position = new Vector3(cx, room.height - 0.12, cz);
        cap.material = ironMat;
        cap.isPickable = false;
        allMeshes.push(cap);
      }
    }
  }
}

function buildArchitecturalWindows(
  rooms: RoomRect[],
  walls: WallSegment[],
  windowStyle:
    | 'industrial_end_window'
    | 'corner_slit'
    | 'low_ribbon'
    | 'panoramic_landscape'
    | 'arched_salon'
    | 'skyline_terrace',
  skyMat: PBRMaterial,
  scene: Scene,
  allMeshes: AbstractMesh[],
): void {
  const frameMat = new PBRMaterial('pbr_window_frame', scene);
  frameMat.albedoColor = Color3.FromHexString('#1f2024');
  frameMat.roughness = 0.35;
  frameMat.metallic = 0.6;

  // Pick one solid non-portal display wall per hall for architectural daylight windows
  const usedRooms = new Set<string>();
  for (const wall of walls) {
    if (!wall.isDisplayWall || wall.side === 'partition' || usedRooms.has(wall.roomId)) continue;
    if (wall.id.includes('_left') || wall.id.includes('_right') || wall.id.includes('_lintel')) continue;
    const room = rooms.find((r) => r.id === wall.roomId && r.kind === 'hall');
    if (!room || wall.length < 4) continue;
    usedRooms.add(wall.roomId);

    const insetX = wall.centerX + wall.normalX * (wall.thickness / 2 + 0.025);
    const insetZ = wall.centerZ + wall.normalZ * (wall.thickness / 2 + 0.025);
    const tangentX = Math.cos(wall.rotationY);
    const tangentZ = -Math.sin(wall.rotationY);

    if (windowStyle === 'industrial_end_window') {
      const winW = Math.min(3.6, wall.length * 0.45);
      const winH = Math.min(2.6, wall.height * 0.62);
      const winY = 0.85 + winH / 2;

      const glass = MeshBuilder.CreateBox(
        `window_ind_${wall.id}`,
        { width: winW, height: winH, depth: 0.03 },
        scene,
      );
      glass.position = new Vector3(insetX, winY, insetZ);
      glass.rotation.y = wall.rotationY;
      glass.material = skyMat;
      glass.isPickable = false;
      allMeshes.push(glass);

      // Black industrial mullions
      for (const frac of [-0.5, -0.16, 0.16, 0.5]) {
        const mullion = MeshBuilder.CreateBox(
          `window_mullion_v_${wall.id}_${frac}`,
          { width: 0.05, height: winH + 0.06, depth: 0.06 },
          scene,
        );
        mullion.position = new Vector3(insetX + tangentX * frac * winW, winY, insetZ + tangentZ * frac * winW);
        mullion.rotation.y = wall.rotationY;
        mullion.material = frameMat;
        mullion.isPickable = false;
        allMeshes.push(mullion);
      }
      for (const frac of [-0.5, 0, 0.5]) {
        const trans = MeshBuilder.CreateBox(
          `window_mullion_h_${wall.id}_${frac}`,
          { width: winW + 0.06, height: 0.05, depth: 0.06 },
          scene,
        );
        trans.position = new Vector3(insetX, winY + frac * winH, insetZ);
        trans.rotation.y = wall.rotationY;
        trans.material = frameMat;
        trans.isPickable = false;
        allMeshes.push(trans);
      }
    } else if (windowStyle === 'corner_slit') {
      const slitW = 0.65;
      const slitH = wall.height - 0.1;
      const offsetAlong = wall.length / 2 - slitW / 2 - 0.25;
      const sx = insetX + tangentX * offsetAlong;
      const sz = insetZ + tangentZ * offsetAlong;

      const glass = MeshBuilder.CreateBox(
        `window_slit_${wall.id}`,
        { width: slitW, height: slitH, depth: 0.03 },
        scene,
      );
      glass.position = new Vector3(sx, slitH / 2, sz);
      glass.rotation.y = wall.rotationY;
      glass.material = skyMat;
      glass.isPickable = false;
      allMeshes.push(glass);

      const barCount = Math.max(4, Math.floor(slitH / 0.85));
      for (let b = 0; b <= barCount; b++) {
        const bar = MeshBuilder.CreateBox(
          `window_slit_bar_${wall.id}_${b}`,
          { width: slitW + 0.04, height: 0.04, depth: 0.06 },
          scene,
        );
        bar.position = new Vector3(sx, (b / barCount) * slitH, sz);
        bar.rotation.y = wall.rotationY;
        bar.material = frameMat;
        bar.isPickable = false;
        allMeshes.push(bar);
      }
    } else if (windowStyle === 'low_ribbon') {
      const ribW = Math.min(wall.length * 0.72, 6.4);
      const ribH = 0.62;
      const ribY = 0.42;

      const glass = MeshBuilder.CreateBox(
        `window_ribbon_${wall.id}`,
        { width: ribW, height: ribH, depth: 0.03 },
        scene,
      );
      glass.position = new Vector3(insetX, ribY, insetZ);
      glass.rotation.y = wall.rotationY;
      glass.material = skyMat;
      glass.isPickable = false;
      allMeshes.push(glass);

      for (const yOff of [-ribH / 2, ribH / 2]) {
        const rail = MeshBuilder.CreateBox(
          `window_ribbon_rail_${wall.id}_${yOff}`,
          { width: ribW + 0.06, height: 0.05, depth: 0.06 },
          scene,
        );
        rail.position = new Vector3(insetX, ribY + yOff, insetZ);
        rail.rotation.y = wall.rotationY;
        rail.material = frameMat;
        rail.isPickable = false;
        allMeshes.push(rail);
      }
    } else if (windowStyle === 'panoramic_landscape') {
      const winW = Math.min(5.6, wall.length * 0.42);
      const winH = Math.min(2.0, wall.height * 0.45);
      const winY = 1.05 + winH / 2;

      const foliageMat = new PBRMaterial(`pbr_panoramic_foliage_${wall.id}`, scene);
      foliageMat.albedoColor = Color3.FromHexString('#5c7c48');
      foliageMat.emissiveColor = Color3.FromHexString('#3b5a2b').scale(0.55);
      foliageMat.roughness = 0.85;
      foliageMat.metallic = 0;

      // Procedural sunlit garden/forest backdrop texture when Canvas 2D is available
      try {
        const tex = new DynamicTexture(`panoramic_tex_${wall.id}`, { width: 512, height: 256 }, scene, false);
        const ctx = tex.getContext();
        if (ctx) {
          const grad = ctx.createLinearGradient(0, 0, 0, 256);
          grad.addColorStop(0, '#c8dfba');
          grad.addColorStop(0.35, '#6d9452');
          grad.addColorStop(1, '#2f4b23');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, 512, 256);
          for (let i = 0; i < 140; i++) {
            const x = ((i * 73) % 512);
            const y = 30 + ((i * 47) % 210);
            const r = 14 + (i % 24);
            ctx.fillStyle = i % 3 === 0 ? 'rgba(130, 175, 92, 0.45)' : i % 3 === 1 ? 'rgba(62, 102, 44, 0.5)' : 'rgba(42, 74, 30, 0.55)';
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
          }
          tex.update();
          foliageMat.albedoTexture = tex;
          foliageMat.emissiveTexture = tex;
        }
      } catch {
        // Fallback to solid foliage color in headless/NullEngine environments
      }

      const backdrop = MeshBuilder.CreateBox(
        `window_panoramic_${wall.id}`,
        { width: winW, height: winH, depth: 0.03 },
        scene,
      );
      backdrop.position = new Vector3(insetX, winY, insetZ);
      backdrop.rotation.y = wall.rotationY;
      backdrop.material = foliageMat;
      backdrop.isPickable = false;
      allMeshes.push(backdrop);

      // Subtle dark perimeter frame & sill
      const sill = MeshBuilder.CreateBox(
        `window_panoramic_sill_${wall.id}`,
        { width: winW + 0.08, height: 0.06, depth: 0.1 },
        scene,
      );
      sill.position = new Vector3(insetX, winY - winH / 2 - 0.02, insetZ);
      sill.rotation.y = wall.rotationY;
      sill.material = frameMat;
      sill.isPickable = false;
      allMeshes.push(sill);

      const header = MeshBuilder.CreateBox(
        `window_panoramic_head_${wall.id}`,
        { width: winW + 0.08, height: 0.05, depth: 0.08 },
        scene,
      );
      header.position = new Vector3(insetX, winY + winH / 2 + 0.02, insetZ);
      header.rotation.y = wall.rotationY;
      header.material = frameMat;
      header.isPickable = false;
      allMeshes.push(header);

      for (const sideSign of [-1, 1]) {
        const jamb = MeshBuilder.CreateBox(
          `window_panoramic_jamb_${wall.id}_${sideSign}`,
          { width: 0.05, height: winH + 0.08, depth: 0.08 },
          scene,
        );
        jamb.position = new Vector3(
          insetX + tangentX * sideSign * (winW / 2 + 0.02),
          winY,
          insetZ + tangentZ * sideSign * (winW / 2 + 0.02),
        );
        jamb.rotation.y = wall.rotationY;
        jamb.material = frameMat;
        jamb.isPickable = false;
        allMeshes.push(jamb);
      }
    } else if (windowStyle === 'arched_salon') {
      const winW = Math.min(1.45, wall.length * 0.22);
      const rectH = Math.min(2.2, wall.height * 0.44);
      const baseBottomY = 0.85;
      const offsets = wall.length >= 7 ? [-winW * 1.15, winW * 1.15] : [0];

      offsets.forEach((off, idx) => {
        const wx = insetX + tangentX * off;
        const wz = insetZ + tangentZ * off;

        const pane = MeshBuilder.CreateBox(
          `window_arched_pane_${wall.id}_${idx}`,
          { width: winW, height: rectH, depth: 0.03 },
          scene,
        );
        pane.position = new Vector3(wx, baseBottomY + rectH / 2, wz);
        pane.rotation.y = wall.rotationY;
        pane.material = skyMat;
        pane.isPickable = false;
        allMeshes.push(pane);

        const arch = MeshBuilder.CreateDisc(
          `window_arched_top_${wall.id}_${idx}`,
          { radius: winW / 2, arc: 0.5, tessellation: 20 },
          scene,
        );
        arch.position = new Vector3(wx, baseBottomY + rectH, wz);
        arch.rotation.y = wall.rotationY;
        arch.material = skyMat;
        arch.isPickable = false;
        allMeshes.push(arch);

        // Center vertical mullion
        const mullion = MeshBuilder.CreateBox(
          `window_arched_mullion_${wall.id}_${idx}`,
          { width: 0.05, height: rectH + winW / 2, depth: 0.05 },
          scene,
        );
        mullion.position = new Vector3(wx, baseBottomY + (rectH + winW / 2) / 2, wz);
        mullion.rotation.y = wall.rotationY;
        mullion.material = frameMat;
        mullion.isPickable = false;
        allMeshes.push(mullion);
      });
    } else if (windowStyle === 'skyline_terrace') {
      const winW = Math.min(wall.length * 0.88, 12.0);
      const winH = Math.min(wall.height * 0.62, 3.0);
      const winY = 0.95 + winH / 2;

      const skylineMat = new PBRMaterial(`pbr_skyline_${wall.id}`, scene);
      skylineMat.albedoColor = Color3.FromHexString('#94b0c9');
      skylineMat.emissiveColor = Color3.FromHexString('#d9b89c').scale(0.65);
      skylineMat.roughness = 0.6;
      skylineMat.metallic = 0;

      try {
        const tex = new DynamicTexture(`skyline_tex_${wall.id}`, { width: 512, height: 256 }, scene, false);
        const ctx = tex.getContext();
        if (ctx) {
          const grad = ctx.createLinearGradient(0, 0, 0, 256);
          grad.addColorStop(0, '#7297bd');
          grad.addColorStop(0.55, '#c9d7e3');
          grad.addColorStop(0.8, '#f0cda8');
          grad.addColorStop(1, '#586473');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, 512, 256);
          // Distant city horizon silhouette
          ctx.fillStyle = '#3b434f';
          for (let x = 0; x < 512; x += 22) {
            const bh = 22 + ((x * 37) % 48);
            ctx.fillRect(x, 224 - bh, 18, bh + 32);
          }
          tex.update();
          skylineMat.albedoTexture = tex;
          skylineMat.emissiveTexture = tex;
        }
      } catch {
        // Fallback to solid horizon color in NullEngine
      }

      const view = MeshBuilder.CreateBox(
        `window_skyline_${wall.id}`,
        { width: winW, height: winH, depth: 0.03 },
        scene,
      );
      view.position = new Vector3(insetX, winY, insetZ);
      view.rotation.y = wall.rotationY;
      view.material = skylineMat;
      view.isPickable = false;
      allMeshes.push(view);

      // Terrace handrail bar across bottom
      const rail = MeshBuilder.CreateBox(
        `window_skyline_rail_${wall.id}`,
        { width: winW, height: 0.05, depth: 0.08 },
        scene,
      );
      rail.position = new Vector3(insetX, 1.05, insetZ);
      rail.rotation.y = wall.rotationY;
      rail.material = frameMat;
      rail.isPickable = false;
      allMeshes.push(rail);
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
