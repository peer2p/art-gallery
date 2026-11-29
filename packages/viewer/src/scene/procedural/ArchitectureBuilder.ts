import {
  AbstractMesh,
  Color3,
  Matrix,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  Vector3,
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
 * Builds the 3D architectural geometry for a FloorPlan using 100% PBRMaterial:
 * thick walls with framed portals, skirting boards, skylight beam / recessed ceilings,
 * ceiling track spotlight rails (ThinInstance), and minimalist gallery benches.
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

  const skirtingMat = new PBRMaterial('pbr_skirting', scene);
  skirtingMat.albedoColor = Color3.FromHexString(config.skirtingColor ?? '#3f3f46');
  skirtingMat.roughness = 0.55;
  skirtingMat.metallic = 0.05;

  const trackMat = new PBRMaterial('pbr_track_rail', scene);
  trackMat.albedoColor = Color3.FromHexString('#e4e4e7');
  trackMat.roughness = 0.35;
  trackMat.metallic = 0.25;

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

  const ceilingStyle = config.ceilingStyle ?? 'skylight_beams';
  const skirtingH = (config.skirtingHeightCm ?? 10) / 100;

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
    floor.position = new Vector3(room.centerX, floorLayerY, room.centerZ);
    floor.material = floorMat;
    floor.checkCollisions = true;
    floor.receiveShadows = true;
    floorMeshes.push(floor);
    allMeshes.push(floor);

    if (ceilingStyle === 'skylight_beams' && room.kind === 'hall') {
      buildSkylightBeamCeiling(room, config, ceilingMat, skyMat, scene, shadowCasters, allMeshes);
    } else if (ceilingStyle === 'coffered') {
      buildCofferedCeiling(room, ceilingMat, lensMat, scene, shadowCasters, allMeshes);
    } else {
      buildFlatRecessedCeiling(room, ceilingMat, lensMat, scene, allMeshes, floorLayerY);
    }
  }

  // 2. Architectural Walls & Skirting Boards
  for (const seg of plan.walls) {
    const wall = MeshBuilder.CreateBox(
      seg.id,
      { width: seg.length, height: seg.height, depth: seg.thickness },
      scene,
    );
    wall.position = new Vector3(seg.centerX, seg.centerY, seg.centerZ);
    wall.rotation.y = seg.rotationY;
    wall.material = wallMat;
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

    if (skirtingH > 0.005 && seg.hasSkirting) {
      const skirt = MeshBuilder.CreateBox(
        `skirting_${seg.id}`,
        { width: seg.length + 0.01, height: skirtingH, depth: seg.thickness + 0.025 },
        scene,
      );
      skirt.position = new Vector3(seg.centerX, skirtingH / 2, seg.centerZ);
      skirt.rotation.y = seg.rotationY;
      skirt.material = skirtingMat;
      skirt.isPickable = false;
      skirt.receiveShadows = true;
      allMeshes.push(skirt);
    }
  }

  // 3. Ceiling Track Spotlight Rails & Instanced Fixtures (Reference Images 1, 3, 4)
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

  // Bright daylight skylight plane recessed above the structural beams (Reference Image 2)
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

  // Structural transverse white beams across the skylight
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

  // Two longitudinal tie beams framing the skylight opening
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

  // Recessed round LED downlights (Reference Images 1 & 4)
  const cols = Math.max(1, Math.floor(room.width / 4));
  const rows = Math.max(1, Math.floor(room.depth / 4));
  const stepX = room.width / (cols + 1);
  const stepZ = room.depth / (rows + 1);

  for (let cx = 1; cx <= cols; cx++) {
    for (let rz = 1; rz <= rows; rz++) {
      const disc = MeshBuilder.CreateDisc(`downlight_${room.id}_${cx}_${rz}`, { radius: 0.14, tessellation: 18 }, scene);
      disc.position = new Vector3(
        room.centerX - room.width / 2 + cx * stepX,
        room.height - 0.01,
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

function buildTrackLightingFixtures(
  walls: WallSegment[],
  config: ProceduralGalleryConfig,
  trackMat: PBRMaterial,
  lensMat: PBRMaterial,
  scene: Scene,
  allMeshes: AbstractMesh[],
): void {
  const spacing = config.spotSpacingMeters ?? 2.6;
  const wallOffset = 1.1;
  const fixtureMatrices: Matrix[] = [];
  const lensMatrices: Matrix[] = [];

  for (const wall of walls) {
    if (!wall.isDisplayWall || wall.side === 'partition' || wall.length < 2.2) continue;

    const railLen = Math.max(1, wall.length - 1.4);
    const railY = wall.height - 0.14;
    const railX = wall.centerX + wall.normalX * (wall.thickness / 2 + wallOffset);
    const railZ = wall.centerZ + wall.normalZ * (wall.thickness / 2 + wallOffset);

    const rail = MeshBuilder.CreateBox(
      `track_${wall.id}`,
      { width: railLen, height: 0.04, depth: 0.05 },
      scene,
    );
    rail.position = new Vector3(railX, railY, railZ);
    rail.rotation.y = wall.rotationY;
    rail.material = trackMat;
    rail.isPickable = false;
    allMeshes.push(rail);

    const spotCount = Math.max(1, Math.floor(railLen / spacing));
    const step = railLen / (spotCount + 1);
    const tangentX = Math.cos(wall.rotationY);
    const tangentZ = -Math.sin(wall.rotationY);

    for (let i = 1; i <= spotCount; i++) {
      const along = -railLen / 2 + i * step;
      const sx = railX + tangentX * along;
      const sy = railY - 0.12;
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
