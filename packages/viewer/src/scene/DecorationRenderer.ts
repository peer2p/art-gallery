import {
  Color3,
  MeshBuilder,
  PBRMaterial,
  Scene,
  SceneLoader,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import type { DecorationSpec } from '../types.js';
import type { FloorPlan } from './procedural/FloorPlanGenerator.js';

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

function buildProceduralDecorationMeshes(
  name: string,
  kind: 'museum_bench' | 'plant_pot' | 'info_kiosk',
  root: TransformNode,
  scene: Scene,
): void {
  if (kind === 'plant_pot') {
    const potMat = new PBRMaterial(`${name}_pot_mat`, scene);
    potMat.albedoColor = Color3.FromHexString('#e5e5e0');
    potMat.roughness = 0.72;
    potMat.metallic = 0.02;

    const soilMat = new PBRMaterial(`${name}_soil_mat`, scene);
    soilMat.albedoColor = Color3.FromHexString('#3b2f26');
    soilMat.roughness = 0.95;
    soilMat.metallic = 0;

    const foliageMat = new PBRMaterial(`${name}_foliage_mat`, scene);
    foliageMat.albedoColor = Color3.FromHexString('#3f6246');
    foliageMat.roughness = 0.75;
    foliageMat.metallic = 0;

    const pot = MeshBuilder.CreateCylinder(`${name}_pot`, { diameterTop: 0.62, diameterBottom: 0.46, height: 0.65, tessellation: 24 }, scene);
    pot.position.y = 0.325;
    pot.material = potMat;
    pot.parent = root;

    const soil = MeshBuilder.CreateCylinder(`${name}_soil`, { diameter: 0.56, height: 0.04, tessellation: 20 }, scene);
    soil.position.y = 0.63;
    soil.material = soilMat;
    soil.parent = root;

    const crown = MeshBuilder.CreateSphere(`${name}_crown_main`, { diameter: 0.72, segments: 12 }, scene);
    crown.position = new Vector3(0, 1.05, 0);
    crown.scaling = new Vector3(1, 1.25, 1);
    crown.material = foliageMat;
    crown.parent = root;

    const side = MeshBuilder.CreateSphere(`${name}_crown_side`, { diameter: 0.46, segments: 10 }, scene);
    side.position = new Vector3(0.24, 0.9, 0.14);
    side.material = foliageMat;
    side.parent = root;
    return;
  }

  if (kind === 'info_kiosk') {
    const bodyMat = new PBRMaterial(`${name}_body_mat`, scene);
    bodyMat.albedoColor = Color3.FromHexString('#f4f4f5');
    bodyMat.roughness = 0.5;
    bodyMat.metallic = 0.05;

    const panelMat = new PBRMaterial(`${name}_panel_mat`, scene);
    panelMat.albedoColor = Color3.FromHexString('#18181b');
    panelMat.roughness = 0.25;
    panelMat.metallic = 0.3;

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

  // Default: museum_bench
  const leatherMat = new PBRMaterial(`${name}_leather_mat`, scene);
  leatherMat.albedoColor = Color3.FromHexString('#27272a');
  leatherMat.roughness = 0.65;
  leatherMat.metallic = 0.02;

  const chromeMat = new PBRMaterial(`${name}_chrome_mat`, scene);
  chromeMat.albedoColor = Color3.FromHexString('#d4d4d8');
  chromeMat.roughness = 0.2;
  chromeMat.metallic = 0.9;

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
  for (let i = 0; i < legOffsets.length; i++) {
    const [lx, lz] = legOffsets[i];
    const leg = MeshBuilder.CreateCylinder(`${name}_leg_${i}`, { diameter: 0.04, height: 0.22 }, scene);
    leg.position = new Vector3(lx, 0.11, lz);
    leg.material = chromeMat;
    leg.parent = root;
  }
}

/**
 * Renders a decoration (uploaded GLB auto-grounded to y=0, or built-in procedural PBR model)
 * on the gallery floor with collisions and optional click-to-remove metadata.
 */
export async function renderDecorationInScene(
  instanceId: string,
  decoration: DecorationSpec,
  position: { x: number; y: number; z: number },
  rotationYRad: number,
  scaleMultiplier: number,
  scene: Scene,
  manualPlacementId?: string,
): Promise<TransformNode> {
  const root = new TransformNode(`decoration_${instanceId}`, scene);
  root.position = new Vector3(position.x, 0, position.z);
  root.rotation = new Vector3(0, rotationYRad, 0);

  const finalScale = Math.max(0.01, (decoration.scale || 1) * (scaleMultiplier || 1));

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
        container.position.y -= minY;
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

  for (const childMesh of root.getChildMeshes()) {
    childMesh.checkCollisions = true;
    childMesh.receiveShadows = true;
    if (manualPlacementId) {
      childMesh.isPickable = true;
      childMesh.metadata = { ...(childMesh.metadata ?? {}), decorationPlacementId: manualPlacementId };
    } else {
      childMesh.isPickable = false;
    }
  }

  return root;
}
