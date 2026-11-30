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
      buildLuminousGridCeiling(room, ceilingMat, skyMat, scene, allMeshes, floorLayerY);
    } else if (ceilingStyle === 'skylight_beams' && room.kind === 'hall') {
      buildSkylightBeamCeiling(room, config, ceilingMat, skyMat, scene, shadowCasters, allMeshes);
    } else if (ceilingStyle === 'pitched_truss_skylight' && room.kind === 'hall') {
      buildPitchedTrussSkylightCeiling(room, config, ceilingMat, skyMat, scene, shadowCasters, allMeshes);
    } else if (ceilingStyle === 'wood_slat_perimeter_skylight' && room.kind === 'hall') {
      buildWoodSlatPerimeterSkylightCeiling(room, config, ceilingMat, skyMat, woodTrimMat, scene, shadowCasters, allMeshes);
    } else if (ceilingStyle === 'exposed_joists') {
      buildExposedJoistsCeiling(room, config, ceilingMat, lensMat, scene, shadowCasters, allMeshes, floorLayerY);
    } else if (ceilingStyle === 'baffle_skylight' && room.kind === 'hall') {
      buildBaffleSkylightCeiling(room, config, ceilingMat, skyMat, scene, shadowCasters, allMeshes);
    } else if (ceilingStyle === 'coffered') {
      buildCofferedCeiling(room, ceilingMat, lensMat, scene, shadowCasters, allMeshes);
    } else {
      buildFlatRecessedCeiling(room, ceilingMat, lensMat, scene, allMeshes, floorLayerY);
    }
  }

  // 2. Architectural Walls, Accent Edges, Upper Clerestory Cove, Skirting & Portal Trim
  const portalFrameStyle = config.portalFrameStyle ?? 'frameless';
  for (const seg of plan.walls) {
    const useAccent = accentWallMat !== null && (seg.side === 'east' || (seg.side === 'north' && seg.roomId !== 'room_0'));
    const wall = MeshBuilder.CreateBox(
      seg.id,
      { width: seg.length, height: seg.height, depth: seg.thickness },
      scene,
    );
    wall.position = new Vector3(seg.centerX, seg.centerY, seg.centerZ);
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
        cap.material = partitionEdgeMat;
        cap.isPickable = false;
        allMeshes.push(cap);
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
      band.material = coveWhiteMat;
      band.isPickable = false;
      band.receiveShadows = true;
      allMeshes.push(band);
    }

    // Skirting / Shadow-gap / Vent-grille baseboard
    if (skirtingH > 0.005 && seg.hasSkirting) {
      const effectiveH = skirtingStyle === 'shadow_gap' ? Math.min(skirtingH, 0.05) : skirtingH;
      const depthBump = skirtingStyle === 'shadow_gap' ? 0.008 : 0.025;
      const skirt = MeshBuilder.CreateBox(
        `skirting_${seg.id}`,
        { width: seg.length + 0.01, height: effectiveH, depth: seg.thickness + depthBump },
        scene,
      );
      skirt.position = new Vector3(seg.centerX, effectiveH / 2, seg.centerZ);
      skirt.rotation.y = seg.rotationY;
      skirt.material = skirtingMat;
      skirt.isPickable = false;
      skirt.receiveShadows = true;
      allMeshes.push(skirt);

      if (skirtingStyle === 'vent_grille' && effectiveH >= 0.08) {
        const louverMat = new PBRMaterial(`pbr_louver_${seg.id}`, scene);
        louverMat.albedoColor = Color3.FromHexString('#1f1f22');
        louverMat.roughness = 0.4;
        louverMat.metallic = 0.5;
        for (const frac of [0.32, 0.68]) {
          const slat = MeshBuilder.CreateBox(
            `skirting_vent_${seg.id}_${frac}`,
            { width: seg.length + 0.014, height: 0.014, depth: seg.thickness + depthBump + 0.008 },
            scene,
          );
          slat.position = new Vector3(seg.centerX, effectiveH * frac, seg.centerZ);
          slat.rotation.y = seg.rotationY;
          slat.material = louverMat;
          slat.isPickable = false;
          allMeshes.push(slat);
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

  return { floorMeshes, wallMeshes, shadowCasters, allMeshes };
}

function buildSkylightBeamCeiling(
  room: RoomRect,
  config: ProceduralGalleryConfig,
  ceilingMat: PBRMaterial,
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
  for (let i = 0; i <= countZ; i++) {
    const z = room.centerZ - room.depth / 2 + i * stepZ;
    const beam = MeshBuilder.CreateBox(
      `beam_z_${room.id}_${i}`,
      { width: room.width, height: beamDepth, depth: beamWidth },
      scene,
    );
    beam.position = new Vector3(room.centerX, h + beamDepth / 2, z);
    beam.material = ceilingMat;
    beam.checkCollisions = true;
    beam.isPickable = false;
    shadowCasters.push(beam);
    allMeshes.push(beam);
  }

  for (const sign of [-1, 1]) {
    const longBeam = MeshBuilder.CreateBox(
      `beam_x_${room.id}_${sign > 0 ? 'e' : 'w'}`,
      { width: beamWidth * 1.2, height: beamDepth * 0.9, depth: room.depth },
      scene,
    );
    longBeam.position = new Vector3(room.centerX + sign * (room.width * 0.28), h + beamDepth / 2, room.centerZ);
    longBeam.material = ceilingMat;
    longBeam.isPickable = false;
    shadowCasters.push(longBeam);
    allMeshes.push(longBeam);
  }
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

  for (let i = 0; i <= cols; i++) {
    const x = room.centerX - room.width / 2 + i * stepX;
    const bar = MeshBuilder.CreateBox(
      `luminous_grid_x_${room.id}_${i}`,
      { width: 0.05, height: 0.06, depth: room.depth },
      scene,
    );
    bar.position = new Vector3(x, y, room.centerZ);
    bar.material = ceilingMat;
    bar.isPickable = false;
    allMeshes.push(bar);
  }

  for (let j = 0; j <= rows; j++) {
    const z = room.centerZ - room.depth / 2 + j * stepZ;
    const bar = MeshBuilder.CreateBox(
      `luminous_grid_z_${room.id}_${j}`,
      { width: room.width, height: 0.06, depth: 0.05 },
      scene,
    );
    bar.position = new Vector3(room.centerX, y, z);
    bar.material = ceilingMat;
    bar.isPickable = false;
    allMeshes.push(bar);
  }
}

function buildPitchedTrussSkylightCeiling(
  room: RoomRect,
  config: ProceduralGalleryConfig,
  ceilingMat: PBRMaterial,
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

  // Exposed white steel truss rafters spanning across the room
  const spacing = config.beamSpacingMeters ?? 3.2;
  const countZ = Math.max(2, Math.floor(room.depth / spacing));
  const stepZ = room.depth / countZ;
  for (let i = 1; i < countZ; i++) {
    const z = room.centerZ - room.depth / 2 + i * stepZ;
    // Lower tie chord
    const lowerChord = MeshBuilder.CreateBox(
      `truss_lower_${room.id}_${i}`,
      { width: room.width * 0.96, height: 0.12, depth: 0.12 },
      scene,
    );
    lowerChord.position = new Vector3(room.centerX, h + 0.25, z);
    lowerChord.material = ceilingMat;
    lowerChord.isPickable = false;
    shadowCasters.push(lowerChord);
    allMeshes.push(lowerChord);

    // Upper chord forming an open web truss
    const upperChord = MeshBuilder.CreateBox(
      `truss_upper_${room.id}_${i}`,
      { width: room.width * 0.82, height: 0.1, depth: 0.1 },
      scene,
    );
    upperChord.position = new Vector3(room.centerX, h + 0.72, z);
    upperChord.material = ceilingMat;
    upperChord.isPickable = false;
    allMeshes.push(upperChord);

    // Vertical web posts along truss
    const posts = 5;
    for (let p = 0; p <= posts; p++) {
      const px = room.centerX - room.width * 0.38 + (p / posts) * (room.width * 0.76);
      const post = MeshBuilder.CreateBox(
        `truss_post_${room.id}_${i}_${p}`,
        { width: 0.06, height: 0.48, depth: 0.08 },
        scene,
      );
      post.position = new Vector3(px, h + 0.48, z);
      post.material = ceilingMat;
      post.isPickable = false;
      allMeshes.push(post);
    }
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

  // Rhythmic wooden acoustic slats across the canopy underside
  const slatSpacing = Math.max(0.28, (config.beamSpacingMeters ?? 2.0) * 0.18);
  const slatCount = Math.max(6, Math.floor((room.depth - 0.8) / slatSpacing));
  const stepZ = (room.depth - 0.8) / slatCount;
  for (let i = 0; i <= slatCount; i++) {
    const z = room.centerZ - (room.depth - 0.8) / 2 + i * stepZ;
    const slat = MeshBuilder.CreateBox(
      `wood_slat_${room.id}_${i}`,
      { width: canopyWidth, height: 0.08, depth: 0.07 },
      scene,
    );
    slat.position = new Vector3(room.centerX, h + 0.04, z);
    slat.material = woodMat;
    slat.isPickable = false;
    allMeshes.push(slat);
  }
}

function buildExposedJoistsCeiling(
  room: RoomRect,
  config: ProceduralGalleryConfig,
  ceilingMat: PBRMaterial,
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

  for (let i = 1; i < countZ; i++) {
    const z = room.centerZ - room.depth / 2 + i * stepZ;
    const joist = MeshBuilder.CreateBox(
      `joist_${room.id}_${i}`,
      { width: room.width, height: joistH, depth: 0.16 },
      scene,
    );
    joist.position = new Vector3(room.centerX, room.height - joistH / 2 - layerOffsetY, z);
    joist.material = ceilingMat;
    joist.isPickable = false;
    shadowCasters.push(joist);
    allMeshes.push(joist);
  }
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
  for (let i = 0; i <= countZ; i++) {
    const z = room.centerZ - room.depth / 2 + i * stepZ;
    const baffle = MeshBuilder.CreateBox(
      `baffle_${room.id}_${i}`,
      { width: room.width, height: baffleH, depth: baffleW },
      scene,
    );
    baffle.position = new Vector3(room.centerX, h + baffleH / 2, z);
    baffle.material = ceilingMat;
    baffle.isPickable = false;
    shadowCasters.push(baffle);
    allMeshes.push(baffle);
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

  for (let cx = 1; cx <= cols; cx++) {
    for (let rz = 1; rz <= rows; rz++) {
      const disc = MeshBuilder.CreateDisc(`downlight_${room.id}_${cx}_${rz}`, { radius: 0.14, tessellation: 18 }, scene);
      disc.position = new Vector3(
        room.centerX - room.width / 2 + cx * stepX,
        room.height - 0.01 - layerOffsetY,
        room.centerZ - room.depth / 2 + rz * stepZ,
      );
      disc.rotation.x = -Math.PI / 2;
      disc.material = lensMat;
      disc.isPickable = false;
      allMeshes.push(disc);
    }
  }
}

function buildCofferedCeiling(
  room: RoomRect,
  ceilingMat: PBRMaterial,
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
    rib.material = ceilingMat;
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
  windowStyle: 'industrial_end_window' | 'corner_slit' | 'low_ribbon',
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
    rail.material = trackMat;
    rail.isPickable = false;
    allMeshes.push(rail);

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
        rod.material = trackMat;
        rod.isPickable = false;
        allMeshes.push(rod);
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
