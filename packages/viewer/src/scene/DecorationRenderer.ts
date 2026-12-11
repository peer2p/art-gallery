import {
  AbstractMesh,
  Color3,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  SceneLoader,
  Texture,
  TransformNode,
  Vector3,
  VertexData,
  VideoTexture,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import type { DecorationHotspotConfig, ProceduralDecorationKind } from '@art-gallery/shared';
import type { DecorationSpec } from '../types.js';
import type { FloorPlan } from './procedural/FloorPlanGenerator.js';
import { buildExtendedProceduralDecoration } from './procedural/ProceduralDecorations.js';
import { buildTextMeshDecoration } from './TextMeshBuilder.js';

export interface DistributedDecorationTransform {
  roomId: string;
  position: { x: number; y: number; z: number };
  rotationYRad: number;
}

/**
 * Distributes `count` instances of a decoration across the halls of a FloorPlan
 * using normalized room alignments:
 * - alignX: 0 = left (west), 0.5 = center, 1 = right (east)
 * - alignZ: 0 = top (north), 0.5 = center, 1 = bottom (south)
 */
export function computeDistributedDecorationPositions(
  plan: FloorPlan,
  alignX: number,
  alignZ: number,
  count: number,
  rotationYDeg = 0,
  wallMargin = 1.2,
): DistributedDecorationTransform[] {
  const safeCount = Math.max(0, Math.trunc(count));
  if (safeCount === 0 || plan.rooms.length === 0) return [];

  const targetRooms = plan.rooms.filter((r) => r.kind === 'hall');
  const rooms = targetRooms.length > 0 ? targetRooms : plan.rooms;

  const clampedX = Math.min(Math.max(alignX, 0), 1);
  const clampedZ = Math.min(Math.max(alignZ, 0), 1);
  const rotRad = (rotationYDeg * Math.PI) / 180;

  // Assign counts round-robin across rooms
  const perRoom = rooms.map(() => 0);
  for (let i = 0; i < safeCount; i++) {
    perRoom[i % rooms.length] += 1;
  }

  const results: DistributedDecorationTransform[] = [];

  for (let rIdx = 0; rIdx < rooms.length; rIdx++) {
    const room = rooms[rIdx];
    const n = perRoom[rIdx];
    if (n === 0) continue;

    const usableW = Math.max(0.5, room.width - wallMargin * 2);
    const usableD = Math.max(0.5, room.depth - wallMargin * 2);

    const minX = room.centerX - usableW / 2;
    const minZ = room.centerZ - usableD / 2;

    const anchorX = minX + clampedX * usableW;
    const anchorZ = minZ + clampedZ * usableD;

    if (n === 1) {
      results.push({
        roomId: room.id,
        position: { x: Number(anchorX.toFixed(3)), y: 0, z: Number(anchorZ.toFixed(3)) },
        rotationYRad: rotRad,
      });
      continue;
    }

    // Spread multiple instances in the same room evenly along the room's longer axis
    const spreadAlongZ = usableD >= usableW;
    const span = (spreadAlongZ ? usableD : usableW) * 0.7;
    for (let k = 0; k < n; k++) {
      const frac = n > 1 ? k / (n - 1) - 0.5 : 0;
      const offset = frac * span;
      const x = spreadAlongZ
        ? anchorX
        : Math.min(Math.max(anchorX + offset, minX), minX + usableW);
      const z = spreadAlongZ
        ? Math.min(Math.max(anchorZ + offset, minZ), minZ + usableD)
        : anchorZ;

      results.push({
        roomId: room.id,
        position: { x: Number(x.toFixed(3)), y: 0, z: Number(z.toFixed(3)) },
        rotationYRad: rotRad,
      });
    }
  }

  return results;
}

function createRingSectorMesh(
  name: string,
  innerRadius: number,
  outerRadius: number,
  height: number,
  startAngleRad: number,
  endAngleRad: number,
  segments: number,
  scene: Scene,
): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  const halfH = height / 2;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const angle = startAngleRad + t * (endAngleRad - startAngleRad);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    // 0: inner bottom, 1: outer bottom, 2: outer top, 3: inner top
    positions.push(
      innerRadius * cos, -halfH, innerRadius * sin,
      outerRadius * cos, -halfH, outerRadius * sin,
      outerRadius * cos, halfH, outerRadius * sin,
      innerRadius * cos, halfH, innerRadius * sin,
    );
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    // Top face (3, 2, b+2, b+3)
    indices.push(a + 3, a + 2, b + 2, a + 3, b + 2, b + 3);
    // Bottom face (0, 1, b+1, b+0)
    indices.push(a, b + 1, a + 1, a, b, b + 1);
    // Outer face (1, 2, b+2, b+1)
    indices.push(a + 1, b + 2, a + 2, a + 1, b + 1, b + 2);
    // Inner face (0, 3, b+3, b+0)
    indices.push(a, a + 3, b + 3, a, b + 3, b);
  }

  // Start cap (0, 1, 2, 3)
  indices.push(0, 1, 2, 0, 2, 3);
  // End cap
  const last = segments * 4;
  indices.push(last, last + 2, last + 1, last, last + 3, last + 2);

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const uvs = new Float32Array((positions.length / 3) * 2);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  vd.uvs = uvs;

  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

const proceduralDecMatCache = new WeakMap<Scene, Map<string, PBRMaterial>>();

function getSharedDecMat(
  scene: Scene,
  key: string,
  factory: () => PBRMaterial,
): PBRMaterial {
  let cache = proceduralDecMatCache.get(scene);
  if (!cache) {
    cache = new Map();
    proceduralDecMatCache.set(scene, cache);
  }
  let mat = cache.get(key);
  if (!mat) {
    mat = factory();
    cache.set(key, mat);
  }
  return mat;
}

function mergeDecorationParts(
  parts: Mesh[],
  mergedName: string,
  material: PBRMaterial,
  parent: TransformNode,
): void {
  if (parts.length === 0) return;
  if (parts.length === 1) {
    parts[0].name = mergedName;
    parts[0].material = material;
    parts[0].parent = parent;
    return;
  }
  for (const part of parts) {
    part.computeWorldMatrix(true);
  }
  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
  if (merged) {
    merged.name = mergedName;
    merged.material = material;
    merged.parent = parent;
  } else {
    for (const part of parts) {
      part.material = material;
      part.parent = parent;
    }
  }
}

function buildProceduralDecorationMeshes(
  name: string,
  kind: ProceduralDecorationKind,
  root: TransformNode,
  scene: Scene,
): void {
  if (buildExtendedProceduralDecoration(name, kind, root, scene, getSharedDecMat, mergeDecorationParts)) {
    return;
  }

  if (kind === 'plant_pot') {
    const potMat = getSharedDecMat(scene, 'plant_pot_pot', () => {
      const m = new PBRMaterial('shared_plant_pot_mat', scene);
      m.albedoColor = Color3.FromHexString('#e5e5e0');
      m.roughness = 0.72;
      m.metallic = 0.02;
      return m;
    });

    const soilMat = getSharedDecMat(scene, 'plant_pot_soil', () => {
      const m = new PBRMaterial('shared_plant_soil_mat', scene);
      m.albedoColor = Color3.FromHexString('#3b2f26');
      m.roughness = 0.95;
      m.metallic = 0;
      return m;
    });

    const foliageMat = getSharedDecMat(scene, 'plant_pot_foliage', () => {
      const m = new PBRMaterial('shared_plant_foliage_mat', scene);
      m.albedoColor = Color3.FromHexString('#3f6246');
      m.roughness = 0.75;
      m.metallic = 0;
      return m;
    });

    const pot = MeshBuilder.CreateCylinder(`${name}_pot`, { diameterTop: 0.62, diameterBottom: 0.46, height: 0.65, tessellation: 24 }, scene);
    pot.position.y = 0.325;
    pot.material = potMat;
    pot.parent = root;

    const soil = MeshBuilder.CreateCylinder(`${name}_soil`, { diameter: 0.56, height: 0.04, tessellation: 20 }, scene);
    soil.position.y = 0.648;
    soil.material = soilMat;
    soil.parent = root;

    const crown = MeshBuilder.CreateSphere(`${name}_crown_main`, { diameter: 0.72, segments: 12 }, scene);
    crown.position = new Vector3(0, 1.05, 0);
    crown.scaling = new Vector3(1, 1.25, 1);

    const side = MeshBuilder.CreateSphere(`${name}_crown_side`, { diameter: 0.46, segments: 10 }, scene);
    side.position = new Vector3(0.24, 0.9, 0.14);

    mergeDecorationParts([crown, side], `${name}_foliage`, foliageMat, root);
    return;
  }

  if (kind === 'info_kiosk') {
    const bodyMat = getSharedDecMat(scene, 'info_kiosk_body', () => {
      const m = new PBRMaterial('shared_info_kiosk_body_mat', scene);
      m.albedoColor = Color3.FromHexString('#f4f4f5');
      m.roughness = 0.5;
      m.metallic = 0.05;
      return m;
    });

    const panelMat = getSharedDecMat(scene, 'info_kiosk_panel', () => {
      const m = new PBRMaterial('shared_info_kiosk_panel_mat', scene);
      m.albedoColor = Color3.FromHexString('#18181b');
      m.roughness = 0.25;
      m.metallic = 0.3;
      return m;
    });

    const base = MeshBuilder.CreateBox(`${name}_base`, { width: 0.5, height: 1.05, depth: 0.35 }, scene);
    base.position.y = 0.525;
    base.material = bodyMat;
    base.parent = root;

    const screen = MeshBuilder.CreateBox(`${name}_plaque`, { width: 0.46, height: 0.03, depth: 0.34 }, scene);
    screen.position = new Vector3(0, 1.08, 0.02);
    screen.rotation.x = 0.45;
    screen.material = panelMat;
    screen.parent = root;
    return;
  }

  if (kind === 'sculpture_platform') {
    const deckMat = getSharedDecMat(scene, 'sculpture_platform_deck', () => {
      const m = new PBRMaterial('shared_sculpture_platform_deck_mat', scene);
      m.albedoColor = Color3.FromHexString('#f5f4f0');
      m.roughness = 0.65;
      m.metallic = 0.02;
      return m;
    });

    const ribMat = getSharedDecMat(scene, 'sculpture_platform_rib', () => {
      const m = new PBRMaterial('shared_sculpture_platform_rib_mat', scene);
      m.albedoColor = Color3.FromHexString('#c8a97e');
      m.roughness = 0.6;
      m.metallic = 0;
      return m;
    });

    const deck = MeshBuilder.CreateBox(`${name}_deck`, { width: 3.4, height: 0.08, depth: 2.0 }, scene);
    deck.position.y = 0.44;
    deck.material = deckMat;
    deck.parent = root;

    const ribParts: Mesh[] = [];
    for (let i = -3; i <= 3; i++) {
      const rib = MeshBuilder.CreateBox(`${name}_rib_${i}`, { width: 0.06, height: 0.4, depth: 1.84 }, scene);
      rib.position = new Vector3(i * 0.48, 0.2, 0);
      ribParts.push(rib);
    }

    const spine = MeshBuilder.CreateBox(`${name}_spine`, { width: 3.2, height: 0.36, depth: 0.08 }, scene);
    spine.position.y = 0.2;
    ribParts.push(spine);
    mergeDecorationParts(ribParts, `${name}_ribs`, ribMat, root);
    return;
  }

  if (kind === 'display_vitrine') {
    const plinthMat = getSharedDecMat(scene, 'display_vitrine_plinth', () => {
      const m = new PBRMaterial('shared_display_vitrine_plinth_mat', scene);
      m.albedoColor = Color3.FromHexString('#f4f4f2');
      m.roughness = 0.72;
      m.metallic = 0;
      return m;
    });

    const glassMat = getSharedDecMat(scene, 'display_vitrine_glass', () => {
      const m = new PBRMaterial('shared_display_vitrine_glass_mat', scene);
      m.albedoColor = Color3.FromHexString('#e8f4f8');
      m.roughness = 0.08;
      m.metallic = 0.1;
      m.alpha = 0.28;
      m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      return m;
    });

    const plinth = MeshBuilder.CreateBox(`${name}_plinth`, { width: 0.9, height: 0.95, depth: 0.9 }, scene);
    plinth.position.y = 0.475;
    plinth.material = plinthMat;
    plinth.parent = root;

    const hood = MeshBuilder.CreateBox(`${name}_hood`, { width: 0.86, height: 0.85, depth: 0.86 }, scene);
    hood.position.y = 0.95 + 0.425;
    hood.material = glassMat;
    hood.parent = root;
    return;
  }

  if (kind === 'reception_desk') {
    const bodyMat = getSharedDecMat(scene, 'reception_desk_body', () => {
      const m = new PBRMaterial('shared_reception_desk_mat', scene);
      m.albedoColor = Color3.FromHexString('#f8f8f6');
      m.roughness = 0.25;
      m.metallic = 0.05;
      m.clearCoat.isEnabled = true;
      m.clearCoat.intensity = 0.45;
      m.clearCoat.roughness = 0.14;
      return m;
    });

    const kickMat = getSharedDecMat(scene, 'reception_desk_kick', () => {
      const m = new PBRMaterial('shared_reception_kick_mat', scene);
      m.albedoColor = Color3.FromHexString('#3f3f46');
      m.roughness = 0.55;
      m.metallic = 0.2;
      return m;
    });

    const kick = MeshBuilder.CreateBox(`${name}_kick`, { width: 2.32, height: 0.1, depth: 0.78 }, scene);
    kick.position.y = 0.05;
    kick.material = kickMat;
    kick.parent = root;

    const mainBody = MeshBuilder.CreateBox(`${name}_body`, { width: 2.4, height: 0.9, depth: 0.85 }, scene);
    mainBody.position.y = 0.55;

    const upperCounter = MeshBuilder.CreateBox(`${name}_counter`, { width: 1.5, height: 0.18, depth: 0.36 }, scene);
    upperCounter.position = new Vector3(-0.35, 1.09, -0.24);

    mergeDecorationParts([mainBody, upperCounter], `${name}_body`, bodyMat, root);
    return;
  }

  if (kind === 'round_bench') {
    const woodFrameMat = getSharedDecMat(scene, 'round_bench_wood_frame', () => {
      const m = new PBRMaterial('shared_round_bench_wood_frame_mat', scene);
      m.albedoColor = Color3.FromHexString('#c59b6d');
      m.roughness = 0.56;
      m.metallic = 0.02;
      return m;
    });

    const woodInlayMat = getSharedDecMat(scene, 'round_bench_wood_inlay', () => {
      const m = new PBRMaterial('shared_round_bench_wood_inlay_mat', scene);
      m.albedoColor = Color3.FromHexString('#d2ad80');
      m.roughness = 0.52;
      m.metallic = 0.02;
      return m;
    });

    const cushionMat = getSharedDecMat(scene, 'round_bench_cushion', () => {
      const m = new PBRMaterial('shared_round_bench_cushion_mat', scene);
      m.albedoColor = Color3.FromHexString('#3d2b24');
      m.roughness = 0.64;
      m.metallic = 0.02;
      return m;
    });

    // Outer wooden ring apron + 6 sturdy wooden legs merged into 1 mesh
    const frameParts: Mesh[] = [];
    const apron = createRingSectorMesh(`${name}_apron`, 0.56, 1.05, 0.09, 0, Math.PI * 2, 40, scene);
    apron.position.y = 0.295;
    frameParts.push(apron);

    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2;
      const leg = MeshBuilder.CreateCylinder(`${name}_leg_${i}`, { diameterTop: 0.08, diameterBottom: 0.065, height: 0.26, tessellation: 14 }, scene);
      leg.position = new Vector3(Math.cos(angle) * 0.94, 0.13, Math.sin(angle) * 0.94);
      frameParts.push(leg);
    }
    mergeDecorationParts(frameParts, `${name}_frame`, woodFrameMat, root);

    // Central circular wooden inlay table
    const centerInlay = MeshBuilder.CreateCylinder(`${name}_center_inlay`, { diameter: 1.14, height: 0.06, tessellation: 32 }, scene);
    centerInlay.position.y = 0.34;
    centerInlay.material = woodInlayMat;
    centerInlay.parent = root;

    // 4 curved upholstered cushion quadrants merged into 1 mesh
    const gapRad = 0.07;
    const cushionParts: Mesh[] = [];
    for (let q = 0; q < 4; q++) {
      const startA = q * (Math.PI / 2) + gapRad;
      const endA = (q + 1) * (Math.PI / 2) - gapRad;
      const cushion = createRingSectorMesh(`${name}_cushion_${q}`, 0.54, 1.07, 0.11, startA, endA, 12, scene);
      cushion.position.y = 0.395;
      cushionParts.push(cushion);
    }
    mergeDecorationParts(cushionParts, `${name}_cushions`, cushionMat, root);
    return;
  }

  if (kind === 'l_bench') {
    const monolithMat = getSharedDecMat(scene, 'l_bench_monolith', () => {
      const m = new PBRMaterial('shared_l_bench_monolith_mat', scene);
      m.albedoColor = Color3.FromHexString('#f1f0ec');
      m.roughness = 0.68;
      m.metallic = 0.02;
      return m;
    });

    // Monolithic L-shaped architectural bench/counter merged into 1 mesh
    const backH = 0.92;
    const backT = 0.22;
    const seatH = 0.48;
    const seatD = 0.56;
    const totalW = 2.6;
    const totalD = 2.0;

    const backLong = MeshBuilder.CreateBox(`${name}_back_long`, { width: totalW, height: backH, depth: backT }, scene);
    backLong.position = new Vector3(0, backH / 2, -totalD / 2 + backT / 2);

    const backShortD = totalD - backT;
    const backShort = MeshBuilder.CreateBox(`${name}_back_short`, { width: backT, height: backH, depth: backShortD }, scene);
    backShort.position = new Vector3(totalW / 2 - backT / 2, backH / 2, backT / 2);

    const seatLongW = totalW - backT;
    const seatLong = MeshBuilder.CreateBox(`${name}_seat_long`, { width: seatLongW, height: seatH, depth: seatD }, scene);
    seatLong.position = new Vector3(-backT / 2, seatH / 2, -totalD / 2 + backT + seatD / 2);

    const seatShortD = totalD - backT - seatD;
    const seatShort = MeshBuilder.CreateBox(`${name}_seat_short`, { width: seatD, height: seatH, depth: seatShortD }, scene);
    seatShort.position = new Vector3(totalW / 2 - backT - seatD / 2, seatH / 2, -totalD / 2 + backT + seatD + seatShortD / 2);

    mergeDecorationParts([backLong, backShort, seatLong, seatShort], `${name}_monolith`, monolithMat, root);
    return;
  }

  if (kind === 'wooden_bench') {
    const oakMat = getSharedDecMat(scene, 'wooden_bench_oak', () => {
      const m = new PBRMaterial('shared_wooden_bench_oak_mat', scene);
      m.albedoColor = Color3.FromHexString('#c89f70');
      m.roughness = 0.54;
      m.metallic = 0.02;
      return m;
    });

    const parts: Mesh[] = [];
    const top = MeshBuilder.CreateBox(`${name}_top`, { width: 1.8, height: 0.07, depth: 0.52 }, scene);
    top.position.y = 0.415;
    parts.push(top);

    for (const sign of [-1, 1]) {
      const leg = MeshBuilder.CreateBox(`${name}_leg_${sign > 0 ? 'r' : 'l'}`, { width: 0.12, height: 0.38, depth: 0.44 }, scene);
      leg.position = new Vector3(sign * 0.66, 0.19, 0);
      parts.push(leg);
    }
    mergeDecorationParts(parts, `${name}_bench`, oakMat, root);
    return;
  }

  if (kind === 'planter_box') {
    const boxMat = getSharedDecMat(scene, 'planter_box_wood', () => {
      const m = new PBRMaterial('shared_planter_box_mat', scene);
      m.albedoColor = Color3.FromHexString('#b88e5e');
      m.roughness = 0.6;
      m.metallic = 0.02;
      return m;
    });

    const kickMat = getSharedDecMat(scene, 'planter_box_kick', () => {
      const m = new PBRMaterial('shared_planter_kick_mat', scene);
      m.albedoColor = Color3.FromHexString('#2e2924');
      m.roughness = 0.8;
      m.metallic = 0.05;
      return m;
    });

    const soilMat = getSharedDecMat(scene, 'plant_pot_soil', () => {
      const m = new PBRMaterial('shared_plant_soil_mat', scene);
      m.albedoColor = Color3.FromHexString('#3b2f26');
      m.roughness = 0.95;
      m.metallic = 0;
      return m;
    });

    const foliageDark = getSharedDecMat(scene, 'planter_box_foliage_dark', () => {
      const m = new PBRMaterial('shared_planter_foliage_dark_mat', scene);
      m.albedoColor = Color3.FromHexString('#315235');
      m.roughness = 0.78;
      m.metallic = 0;
      return m;
    });

    const foliageLight = getSharedDecMat(scene, 'planter_box_foliage_light', () => {
      const m = new PBRMaterial('shared_planter_foliage_light_mat', scene);
      m.albedoColor = Color3.FromHexString('#487049');
      m.roughness = 0.75;
      m.metallic = 0;
      return m;
    });

    const kick = MeshBuilder.CreateBox(`${name}_kick`, { width: 1.44, height: 0.05, depth: 0.49 }, scene);
    kick.position.y = 0.025;
    kick.material = kickMat;
    kick.parent = root;

    const box = MeshBuilder.CreateBox(`${name}_box`, { width: 1.5, height: 0.38, depth: 0.55 }, scene);
    box.position.y = 0.24;
    box.material = boxMat;
    box.parent = root;

    const soil = MeshBuilder.CreateBox(`${name}_soil`, { width: 1.42, height: 0.03, depth: 0.47 }, scene);
    soil.position.y = 0.428;
    soil.material = soilMat;
    soil.parent = root;

    const shrubSpecs = [
      { x: -0.48, z: -0.04, d: 0.38, sy: 0.95, light: false },
      { x: -0.22, z: 0.06, d: 0.44, sy: 1.15, light: true },
      { x: 0.04, z: -0.05, d: 0.42, sy: 1.25, light: false },
      { x: 0.28, z: 0.04, d: 0.4, sy: 1.05, light: true },
      { x: 0.5, z: -0.02, d: 0.34, sy: 0.9, light: false },
    ];
    const darkShrubs: Mesh[] = [];
    const lightShrubs: Mesh[] = [];
    shrubSpecs.forEach((s, idx) => {
      const shrub = MeshBuilder.CreateSphere(`${name}_shrub_${idx}`, { diameter: s.d, segments: 10 }, scene);
      shrub.position = new Vector3(s.x, 0.42 + (s.d * s.sy) * 0.38, s.z);
      shrub.scaling = new Vector3(1, s.sy, 0.95);
      if (s.light) lightShrubs.push(shrub);
      else darkShrubs.push(shrub);
    });
    mergeDecorationParts(darkShrubs, `${name}_shrubs_dark`, foliageDark, root);
    mergeDecorationParts(lightShrubs, `${name}_shrubs_light`, foliageLight, root);
    return;
  }

  if (kind === 'sculpture_pedestal') {
    const plinthMat = getSharedDecMat(scene, 'sculpture_pedestal_plinth', () => {
      const m = new PBRMaterial('shared_sculpture_pedestal_plinth_mat', scene);
      m.albedoColor = Color3.FromHexString('#f3f2ee');
      m.roughness = 0.65;
      m.metallic = 0.02;
      return m;
    });

    const kickMat = getSharedDecMat(scene, 'sculpture_pedestal_kick', () => {
      const m = new PBRMaterial('shared_sculpture_pedestal_kick_mat', scene);
      m.albedoColor = Color3.FromHexString('#27272a');
      m.roughness = 0.8;
      m.metallic = 0.05;
      return m;
    });

    const bronzeMat = getSharedDecMat(scene, 'sculpture_pedestal_bronze', () => {
      const m = new PBRMaterial('shared_sculpture_pedestal_bronze_mat', scene);
      m.albedoColor = Color3.FromHexString('#9b7a4c');
      m.roughness = 0.28;
      m.metallic = 0.86;
      return m;
    });

    const kick = MeshBuilder.CreateBox(`${name}_kick`, { width: 0.61, height: 0.04, depth: 0.61 }, scene);
    kick.position.y = 0.02;

    const basePlate = MeshBuilder.CreateBox(`${name}_sculp_base`, { width: 0.36, height: 0.04, depth: 0.36 }, scene);
    basePlate.position.y = 1.06;
    mergeDecorationParts([kick, basePlate], `${name}_kick`, kickMat, root);

    const plinth = MeshBuilder.CreateBox(`${name}_plinth`, { width: 0.65, height: 1.0, depth: 0.65 }, scene);
    plinth.position.y = 0.54;

    const orb = MeshBuilder.CreateSphere(`${name}_sculp_orb`, { diameter: 0.18, segments: 16 }, scene);
    orb.position = new Vector3(0.04, 1.32, -0.02);
    mergeDecorationParts([plinth, orb], `${name}_plinth`, plinthMat, root);

    const torus = MeshBuilder.CreateTorus(`${name}_sculp_ring`, { diameter: 0.42, thickness: 0.075, tessellation: 28 }, scene);
    torus.position = new Vector3(0, 1.32, 0);
    torus.rotation = new Vector3(Math.PI / 2.4, 0.35, 0.2);
    torus.material = bronzeMat;
    torus.parent = root;
    return;
  }

  if (kind === 'floor_lamp') {
    const baseMat = getSharedDecMat(scene, 'floor_lamp_base', () => {
      const m = new PBRMaterial('shared_floor_lamp_base_mat', scene);
      m.albedoColor = Color3.FromHexString('#d6d3cd');
      m.roughness = 0.35;
      m.metallic = 0.04;
      return m;
    });

    const stemMat = getSharedDecMat(scene, 'floor_lamp_stem', () => {
      const m = new PBRMaterial('shared_floor_lamp_stem_mat', scene);
      m.albedoColor = Color3.FromHexString('#27272a');
      m.roughness = 0.3;
      m.metallic = 0.85;
      return m;
    });

    const shadeMat = getSharedDecMat(scene, 'floor_lamp_shade', () => {
      const m = new PBRMaterial('shared_floor_lamp_shade_mat', scene);
      m.albedoColor = Color3.FromHexString('#f5efe6');
      m.emissiveColor = Color3.FromHexString('#ffe4bd').scale(0.45);
      m.roughness = 0.8;
      m.metallic = 0;
      return m;
    });

    const base = MeshBuilder.CreateCylinder(`${name}_base`, { diameter: 0.38, height: 0.05, tessellation: 24 }, scene);
    base.position.y = 0.025;
    base.material = baseMat;
    base.parent = root;

    const stem = MeshBuilder.CreateCylinder(`${name}_stem`, { diameter: 0.028, height: 1.65, tessellation: 14 }, scene);
    stem.position.y = 0.85;
    stem.material = stemMat;
    stem.parent = root;

    const shade = MeshBuilder.CreateCylinder(`${name}_shade`, { diameterTop: 0.48, diameterBottom: 0.54, height: 0.28, tessellation: 28 }, scene);
    shade.position.y = 1.72;
    shade.material = shadeMat;
    shade.parent = root;
    return;
  }

  // Default: museum_bench
  const leatherMat = getSharedDecMat(scene, 'museum_bench_leather', () => {
    const m = new PBRMaterial('shared_museum_bench_leather_mat', scene);
    m.albedoColor = Color3.FromHexString('#27272a');
    m.roughness = 0.65;
    m.metallic = 0.02;
    return m;
  });

  const chromeMat = getSharedDecMat(scene, 'museum_bench_chrome', () => {
    const m = new PBRMaterial('shared_museum_bench_chrome_mat', scene);
    m.albedoColor = Color3.FromHexString('#d4d4d8');
    m.roughness = 0.2;
    m.metallic = 0.9;
    return m;
  });

  const seat = MeshBuilder.CreateBox(`${name}_seat`, { width: 1.8, height: 0.24, depth: 0.75 }, scene);
  seat.position.y = 0.34;
  seat.material = leatherMat;
  seat.parent = root;

  const legOffsets = [
    [-0.76, -0.27],
    [0.76, -0.27],
    [-0.76, 0.27],
    [0.76, 0.27],
  ];
  const legParts: Mesh[] = [];
  for (let i = 0; i < legOffsets.length; i++) {
    const [lx, lz] = legOffsets[i];
    const leg = MeshBuilder.CreateCylinder(`${name}_leg_${i}`, { diameter: 0.04, height: 0.22 }, scene);
    leg.position = new Vector3(lx, 0.11, lz);
    legParts.push(leg);
  }
  mergeDecorationParts(legParts, `${name}_legs`, chromeMat, root);
}

export interface RenderDecorationOptions {
  surfaceNormal?: { x: number; y: number; z: number } | null;
  targetMeshes?: AbstractMesh[];
  apiBase?: string;
  hotspot?: DecorationHotspotConfig | null;
  fullRotation?: { x: number; y: number; z: number } | null;
}

function buildDecalDecorationMesh(
  name: string,
  decoration: DecorationSpec,
  position: { x: number; y: number; z: number },
  rotationYRad: number,
  finalScale: number,
  scene: Scene,
  options?: RenderDecorationOptions,
): Mesh {
  const w = Math.max(0.05, (decoration.decalWidthMeters ?? 1.2) * finalScale);
  const h = Math.max(0.05, (decoration.decalHeightMeters ?? 1.2) * finalScale);
  const pos = new Vector3(position.x, position.y, position.z);
  const rawN = options?.surfaceNormal;
  const normal = rawN
    ? new Vector3(rawN.x, rawN.y, rawN.z).normalize()
    : Vector3.Up();

  const mat = new PBRMaterial(`${name}_decal_mat`, scene);
  mat.albedoColor = Color3.FromHexString(decoration.decalTintColor ?? '#ffffff');
  mat.roughness = 0.72;
  mat.metallic = 0.02;
  mat.alpha = Math.min(Math.max(decoration.decalOpacity ?? 1, 0.05), 1);
  mat.zOffset = -2;
  mat.backFaceCulling = true;

  if (decoration.type === 'video' && decoration.videoAssetUrl && typeof document !== 'undefined') {
    const videoTex = new VideoTexture(
      `${name}_video_tex`,
      decoration.videoAssetUrl,
      scene,
      false,
      false,
      VideoTexture.TRILINEAR_SAMPLINGMODE,
      {
        autoPlay: decoration.videoAutoplay !== false,
        loop: decoration.videoLoop !== false,
        muted: decoration.videoMuted !== false,
        autoUpdateTexture: true,
      },
    );
    mat.albedoTexture = videoTex;
    mat.emissiveTexture = videoTex;
    mat.emissiveColor = Color3.White();
    mat.emissiveIntensity = 0.85;
    mat.roughness = 0.3;
    if (mat.alpha < 1) {
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
    }
  } else if (decoration.textureAssetUrl) {
    const tex = new Texture(decoration.textureAssetUrl, scene);
    tex.hasAlpha = true;
    mat.albedoTexture = tex;
    mat.useAlphaFromAlbedoTexture = true;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  } else if (mat.alpha < 1) {
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  }

  // Try projecting a true Babylon.js decal onto the nearest wall/floor target mesh
  const candidates = (options?.targetMeshes ?? []).filter(
    (m): m is Mesh => m instanceof Mesh && m.getTotalVertices() > 0,
  );
  let targetMesh: Mesh | null = null;
  let bestDist = Infinity;
  for (const m of candidates) {
    m.computeWorldMatrix(true);
    const bb = m.getBoundingInfo()?.boundingBox;
    if (!bb) continue;
    const min = bb.minimumWorld;
    const max = bb.maximumWorld;
    const cx = Math.min(Math.max(pos.x, min.x), max.x);
    const cy = Math.min(Math.max(pos.y, min.y), max.y);
    const cz = Math.min(Math.max(pos.z, min.z), max.z);
    const d = Vector3.DistanceSquared(pos, new Vector3(cx, cy, cz));
    if (d < bestDist && d < 0.25) {
      bestDist = d;
      targetMesh = m;
    }
  }

  if (targetMesh) {
    try {
      const decal = MeshBuilder.CreateDecal(name, targetMesh, {
        position: pos,
        normal,
        size: new Vector3(w, h, 0.35),
        angle: rotationYRad,
        cullBackFaces: true,
        localMode: false,
      });
      if (decal.getTotalVertices() > 0) {
        decal.position.addInPlace(normal.scale(0.002));
        decal.material = mat;
        return decal;
      }
      decal.dispose();
    } catch {
      // Fallback to oriented plane below
    }
  }

  // Fallback oriented plane (used in previews, headless tests, or if target surface is unavailable)
  const plane = MeshBuilder.CreatePlane(name, { width: w, height: h }, scene);
  plane.position = pos.add(normal.scale(0.004));
  const upRef = Math.abs(Vector3.Dot(normal, Vector3.Up())) > 0.98 ? Vector3.Forward() : Vector3.Up();
  const forward = normal.scale(-1);
  const right = Vector3.Cross(upRef, forward).normalize();
  const trueUp = Vector3.Cross(forward, right).normalize();
  const baseQ = Quaternion.RotationQuaternionFromAxis(right, trueUp, forward);
  const spinQ = Quaternion.RotationAxis(normal, rotationYRad);
  plane.rotationQuaternion = spinQ.multiply(baseQ);
  plane.material = mat;
  return plane;
}

/**
 * Renders a decoration (uploaded GLB auto-grounded to y=0, surface decal, or built-in procedural PBR model)
 * in the gallery with configurable camera collisions and optional click-to-remove metadata.
 */
export async function renderDecorationInScene(
  instanceId: string,
  decoration: DecorationSpec,
  position: { x: number; y: number; z: number },
  rotationYRad: number,
  scaleMultiplier: number,
  scene: Scene,
  manualPlacementId?: string,
  options?: RenderDecorationOptions,
): Promise<TransformNode> {
  const root = new TransformNode(`decoration_${instanceId}`, scene);
  const finalScale = Math.max(0.01, (decoration.scale || 1) * (scaleMultiplier || 1));
  const rootY =
    decoration.type === 'decal' || decoration.type === 'video' || decoration.type === 'text_mesh'
      ? position.y
      : Number.isFinite(position.y)
        ? position.y
        : 0;
  root.position = new Vector3(position.x, rootY, position.z);

  const fullRot = options?.fullRotation ?? null;
  const hasFull3DRot = Boolean(fullRot && (fullRot.x !== 0 || fullRot.y !== 0 || fullRot.z !== 0));

  if (decoration.type === 'decal' || decoration.type === 'video') {
    const decalMesh = buildDecalDecorationMesh(
      `dec_${decoration.type}_${instanceId}`,
      decoration,
      position,
      hasFull3DRot ? 0 : rotationYRad,
      finalScale,
      scene,
      options,
    );
    decalMesh.position.subtractInPlace(root.position);
    decalMesh.parent = root;
    if (fullRot) {
      root.rotation = new Vector3(fullRot.x, fullRot.y, fullRot.z);
    }
  } else if (decoration.type === 'text_mesh') {
    const textHolder = buildTextMeshDecoration(
      `dec_text_${instanceId}`,
      decoration,
      { x: 0, y: 0, z: 0 },
      0,
      finalScale,
      scene,
      { surfaceNormal: options?.surfaceNormal, apiBase: options?.apiBase },
    );
    textHolder.parent = root;
    if (fullRot) {
      root.rotation = new Vector3(fullRot.x, fullRot.y, fullRot.z);
    } else if (rotationYRad !== 0) {
      root.rotation = new Vector3(0, rotationYRad, 0);
    }
  } else {
    root.rotation = fullRot
      ? new Vector3(fullRot.x, fullRot.y, fullRot.z)
      : new Vector3(0, rotationYRad, 0);

    if (decoration.type === 'gltf' && decoration.modelAssetUrl) {
      try {
        const result = await SceneLoader.ImportMeshAsync('', '', decoration.modelAssetUrl, scene);
        const container = new TransformNode(`decoration_gltf_${instanceId}`, scene);
        container.scaling.setAll(finalScale);
        container.parent = root;

        let minY = Infinity;
        for (const m of result.meshes) {
          if (!m.parent) m.parent = container;
        }
        container.computeWorldMatrix(true);
        for (const m of result.meshes) {
          m.computeWorldMatrix(true);
          const bb = m.getBoundingInfo()?.boundingBox;
          if (bb && Number.isFinite(bb.minimumWorld.y)) {
            minY = Math.min(minY, bb.minimumWorld.y);
          }
        }
        if (Number.isFinite(minY)) {
          container.position.y -= minY - root.position.y;
        }
      } catch {
        // Fallback to museum bench if GLB fails to load
        buildProceduralDecorationMeshes(`dec_fb_${instanceId}`, 'museum_bench', root, scene);
        root.scaling.setAll(finalScale);
      }
    } else {
      buildProceduralDecorationMeshes(
        `dec_proc_${instanceId}`,
        decoration.proceduralKind ?? 'museum_bench',
        root,
        scene,
      );
      root.scaling.setAll(finalScale);
    }
  }

  const shouldCollide =
    decoration.type === 'decal' || decoration.type === 'video' || decoration.type === 'text_mesh'
      ? decoration.collidable === true
      : decoration.collidable !== false;

  const candidateHotspot = options?.hotspot ?? decoration.hotspotConfig ?? null;
  const activeHotspot = candidateHotspot?.enabled ? candidateHotspot : null;

  root.metadata = {
    ...(root.metadata ?? {}),
    ...(manualPlacementId ? { decorationPlacementId: manualPlacementId } : {}),
    ...(activeHotspot ? { decorationHotspot: activeHotspot } : {}),
  };

  for (const childMesh of root.getChildMeshes()) {
    childMesh.checkCollisions = shouldCollide;
    childMesh.receiveShadows = true;
    if (manualPlacementId || activeHotspot) {
      childMesh.isPickable = true;
      childMesh.metadata = {
        ...(childMesh.metadata ?? {}),
        ...(manualPlacementId ? { decorationPlacementId: manualPlacementId } : {}),
        ...(activeHotspot ? { decorationHotspot: activeHotspot } : {}),
      };
    } else {
      childMesh.isPickable = false;
    }
  }

  return root;
}
