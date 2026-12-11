import {
  Color3,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  TransformNode,
  Vector3,
  VertexData,
} from '@babylonjs/core';
import type { ProceduralDecorationKind } from '@art-gallery/shared';

export type SharedDecMatGetter = (
  scene: Scene,
  key: string,
  factory: () => PBRMaterial,
) => PBRMaterial;

export type DecorationPartMerger = (
  parts: Mesh[],
  mergedName: string,
  material: PBRMaterial,
  parent: TransformNode,
) => void;

type LeafProfile = 'lanceolate' | 'broad_oval' | 'heart' | 'sword';

/**
 * Builds a lightweight 3D sculpted botanical leaf blade extending along +Z from the petiole at (0,0,0).
 * Includes lengthwise natural arching and a subtle V-shaped midrib fold so light models both halves.
 */
function createSculptedLeafMesh(
  name: string,
  length: number,
  maxWidth: number,
  archHeight: number,
  foldDepth: number,
  profile: LeafProfile,
  segments: number,
  scene: Scene,
): Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const widthAt = (t: number): number => {
    if (profile === 'sword') {
      // Wide near base, gently tapering to a sharp tip
      return Math.pow(1 - t, 0.72) * (0.45 + 0.55 * Math.sin(Math.min(t * 2.2, 1) * (Math.PI / 2)));
    }
    if (profile === 'heart') {
      // Broad rounded base lobes tapering to a pointed tip
      const baseBulge = Math.sin(Math.pow(t, 0.62) * Math.PI);
      return Math.max(0.02, baseBulge);
    }
    if (profile === 'broad_oval') {
      // Fiddle-leaf silhouette: gentle waist pinch around t=0.28, fuller upper lobe
      const base = Math.sin(Math.pow(t, 0.78) * Math.PI);
      const waist = 1 - 0.16 * Math.exp(-Math.pow((t - 0.28) / 0.14, 2));
      return Math.max(0.02, base * waist);
    }
    // lanceolate (olive, bamboo)
    return Math.sin(t * Math.PI);
  };

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const z = t * length;
    const halfW = (maxWidth * 0.5) * widthAt(t);
    // Natural upward arch then gentle downward droop at the tip
    const archY = Math.sin(t * Math.PI) * archHeight - t * t * archHeight * 0.45;
    const midFold = foldDepth * Math.sin(t * Math.PI);

    // 3 vertices across width: left edge, center midrib, right edge
    positions.push(
      -halfW, archY + midFold, z,
      0, archY, z,
      halfW, archY + midFold, z,
    );
    uvs.push(0, t, 0.5, t, 1, t);
  }

  for (let i = 0; i < segments; i++) {
    const row = i * 3;
    const next = (i + 1) * 3;
    // Left half
    indices.push(row, next, next + 1, row, next + 1, row + 1);
    // Right half
    indices.push(row + 1, next + 1, next + 2, row + 1, next + 2, row + 2);
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  vd.uvs = uvs;

  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

/**
 * Creates a smooth tapered tube along a 3D path for organic stems, trunks, branches, and draped ropes.
 */
function createTaperedTubeMesh(
  name: string,
  path: Vector3[],
  radiusStart: number,
  radiusEnd: number,
  tessellation: number,
  scene: Scene,
): Mesh {
  const maxIdx = Math.max(1, path.length - 1);
  return MeshBuilder.CreateTube(
    name,
    {
      path,
      radiusFunction: (i) => radiusStart + (radiusEnd - radiusStart) * (i / maxIdx),
      tessellation,
      cap: Mesh.CAP_ALL,
    },
    scene,
  );
}

/**
 * Deterministic pseudo-random helper in [0, 1) so procedural foliage looks organic yet repeatable.
 */
function seededUnit(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Builds extended gallery and botanical procedural decorations.
 * Returns true if the kind was handled, false if the caller should handle core legacy kinds.
 */
export function buildExtendedProceduralDecoration(
  name: string,
  kind: ProceduralDecorationKind,
  root: TransformNode,
  scene: Scene,
  getSharedDecMat: SharedDecMatGetter,
  mergeDecorationParts: DecorationPartMerger,
): boolean {
  if (kind === 'olive_tree') {
    const terracottaMat = getSharedDecMat(scene, 'olive_tree_terracotta', () => {
      const m = new PBRMaterial('shared_olive_tree_terracotta_mat', scene);
      m.albedoColor = Color3.FromHexString('#b56948');
      m.roughness = 0.82;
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
    const pebbleMat = getSharedDecMat(scene, 'olive_tree_pebbles', () => {
      const m = new PBRMaterial('shared_olive_tree_pebbles_mat', scene);
      m.albedoColor = Color3.FromHexString('#c7bfb1');
      m.roughness = 0.84;
      m.metallic = 0;
      return m;
    });
    const barkMat = getSharedDecMat(scene, 'olive_tree_bark', () => {
      const m = new PBRMaterial('shared_olive_tree_bark_mat', scene);
      m.albedoColor = Color3.FromHexString('#6d5e4e');
      m.roughness = 0.9;
      m.metallic = 0;
      return m;
    });
    const sageMat = getSharedDecMat(scene, 'olive_tree_leaf_sage', () => {
      const m = new PBRMaterial('shared_olive_tree_leaf_sage_mat', scene);
      m.albedoColor = Color3.FromHexString('#5f7052');
      m.roughness = 0.62;
      m.metallic = 0;
      m.backFaceCulling = false;
      return m;
    });
    const silverMat = getSharedDecMat(scene, 'olive_tree_leaf_silver', () => {
      const m = new PBRMaterial('shared_olive_tree_leaf_silver_mat', scene);
      m.albedoColor = Color3.FromHexString('#859478');
      m.roughness = 0.58;
      m.metallic = 0;
      m.backFaceCulling = false;
      return m;
    });

    // Terracotta pot + saucer + rolled rim
    const potParts: Mesh[] = [];
    const saucer = MeshBuilder.CreateCylinder(
      `${name}_saucer`,
      { diameterTop: 0.44, diameterBottom: 0.40, height: 0.036, tessellation: 24 },
      scene,
    );
    saucer.position.y = 0.018;
    potParts.push(saucer);

    const potBody = MeshBuilder.CreateCylinder(
      `${name}_pot_body`,
      { diameterTop: 0.50, diameterBottom: 0.34, height: 0.50, tessellation: 24 },
      scene,
    );
    potBody.position.y = 0.036 + 0.25;
    potParts.push(potBody);

    const rim = MeshBuilder.CreateCylinder(
      `${name}_pot_rim`,
      { diameterTop: 0.54, diameterBottom: 0.51, height: 0.06, tessellation: 24 },
      scene,
    );
    rim.position.y = 0.535;
    potParts.push(rim);
    mergeDecorationParts(potParts, `${name}_pot`, terracottaMat, root);

    // Soil & scattered limestone pebbles
    const soil = MeshBuilder.CreateCylinder(
      `${name}_soil`,
      { diameter: 0.46, height: 0.03, tessellation: 20 },
      scene,
    );
    soil.position.y = 0.525;
    soil.material = soilMat;
    soil.parent = root;

    const pebbleParts: Mesh[] = [];
    for (let i = 0; i < 10; i++) {
      const angle = (i / 10) * Math.PI * 2 + seededUnit(i + 1) * 0.4;
      const dist = 0.09 + seededUnit(i + 11) * 0.11;
      const p = MeshBuilder.CreateSphere(`${name}_peb_${i}`, { diameter: 0.042, segments: 6 }, scene);
      p.position = new Vector3(Math.cos(angle) * dist, 0.545, Math.sin(angle) * dist);
      p.scaling = new Vector3(1.2, 0.52, 0.9);
      p.rotation.y = angle;
      pebbleParts.push(p);
    }
    mergeDecorationParts(pebbleParts, `${name}_pebbles`, pebbleMat, root);

    // Curved gnarled trunk + 4 primary branches
    const woodParts: Mesh[] = [];
    const trunkPath = [
      new Vector3(0, 0.50, 0),
      new Vector3(0.025, 0.78, -0.015),
      new Vector3(-0.02, 1.08, 0.02),
      new Vector3(0.01, 1.36, 0.005),
    ];
    woodParts.push(createTaperedTubeMesh(`${name}_trunk`, trunkPath, 0.046, 0.026, 10, scene));

    const branchDefs: Array<{ mid: Vector3; tip: Vector3 }> = [
      { mid: new Vector3(0.14, 1.54, 0.09), tip: new Vector3(0.28, 1.78, 0.18) },
      { mid: new Vector3(-0.15, 1.52, 0.11), tip: new Vector3(-0.30, 1.72, 0.20) },
      { mid: new Vector3(-0.09, 1.56, -0.14), tip: new Vector3(-0.19, 1.84, -0.27) },
      { mid: new Vector3(0.12, 1.58, -0.12), tip: new Vector3(0.24, 1.82, -0.22) },
      { mid: new Vector3(0.02, 1.62, 0.02), tip: new Vector3(0.04, 1.94, 0.03) },
    ];
    branchDefs.forEach((b, idx) => {
      woodParts.push(
        createTaperedTubeMesh(
          `${name}_branch_${idx}`,
          [new Vector3(0.01, 1.32, 0.005), b.mid, b.tip],
          0.022,
          0.008,
          8,
          scene,
        ),
      );
    });
    mergeDecorationParts(woodParts, `${name}_wood`, barkMat, root);

    // Airy olive foliage canopy built from sculpted lanceolate leaves
    const clusterCenters = [
      new Vector3(0.28, 1.78, 0.18),
      new Vector3(-0.30, 1.72, 0.20),
      new Vector3(-0.19, 1.84, -0.27),
      new Vector3(0.24, 1.82, -0.22),
      new Vector3(0.04, 1.94, 0.03),
      new Vector3(0.14, 1.60, 0.05),
      new Vector3(-0.14, 1.62, -0.08),
    ];
    const sageLeaves: Mesh[] = [];
    const silverLeaves: Mesh[] = [];
    clusterCenters.forEach((center, cIdx) => {
      for (let i = 0; i < 12; i++) {
        const s = cIdx * 31 + i * 7 + 3;
        const yaw = (i / 12) * Math.PI * 2 + seededUnit(s) * 0.5;
        const pitch = -0.35 + seededUnit(s + 1) * 0.85;
        const len = 0.16 + seededUnit(s + 2) * 0.07;
        const wid = 0.05 + seededUnit(s + 3) * 0.025;
        const leaf = createSculptedLeafMesh(
          `${name}_leaf_${cIdx}_${i}`,
          len,
          wid,
          0.018,
          0.006,
          'lanceolate',
          4,
          scene,
        );
        leaf.position = center.add(
          new Vector3(
            (seededUnit(s + 4) - 0.5) * 0.16,
            (seededUnit(s + 5) - 0.5) * 0.14,
            (seededUnit(s + 6) - 0.5) * 0.16,
          ),
        );
        leaf.rotation = new Vector3(pitch, yaw, (seededUnit(s + 7) - 0.5) * 0.6);
        if (i % 3 === 0) silverLeaves.push(leaf);
        else sageLeaves.push(leaf);
      }
    });
    mergeDecorationParts(sageLeaves, `${name}_foliage_sage`, sageMat, root);
    mergeDecorationParts(silverLeaves, `${name}_foliage_silver`, silverMat, root);
    return true;
  }

  if (kind === 'fiddle_leaf_fig') {
    const standMat = getSharedDecMat(scene, 'fiddle_leaf_stand', () => {
      const m = new PBRMaterial('shared_fiddle_leaf_stand_mat', scene);
      m.albedoColor = Color3.FromHexString('#5f4029');
      m.roughness = 0.52;
      m.metallic = 0.02;
      return m;
    });
    const ceramicMat = getSharedDecMat(scene, 'fiddle_leaf_ceramic', () => {
      const m = new PBRMaterial('shared_fiddle_leaf_ceramic_mat', scene);
      m.albedoColor = Color3.FromHexString('#f0eee8');
      m.roughness = 0.36;
      m.metallic = 0.02;
      m.clearCoat.isEnabled = true;
      m.clearCoat.intensity = 0.25;
      m.clearCoat.roughness = 0.22;
      return m;
    });
    const soilMat = getSharedDecMat(scene, 'plant_pot_soil', () => {
      const m = new PBRMaterial('shared_plant_soil_mat', scene);
      m.albedoColor = Color3.FromHexString('#3b2f26');
      m.roughness = 0.95;
      m.metallic = 0;
      return m;
    });
    const stemMat = getSharedDecMat(scene, 'fiddle_leaf_stem', () => {
      const m = new PBRMaterial('shared_fiddle_leaf_stem_mat', scene);
      m.albedoColor = Color3.FromHexString('#685442');
      m.roughness = 0.86;
      m.metallic = 0;
      return m;
    });
    const leafDarkMat = getSharedDecMat(scene, 'fiddle_leaf_dark', () => {
      const m = new PBRMaterial('shared_fiddle_leaf_dark_mat', scene);
      m.albedoColor = Color3.FromHexString('#264c2d');
      m.roughness = 0.30;
      m.metallic = 0;
      m.clearCoat.isEnabled = true;
      m.clearCoat.intensity = 0.35;
      m.clearCoat.roughness = 0.20;
      m.backFaceCulling = false;
      return m;
    });
    const leafFreshMat = getSharedDecMat(scene, 'fiddle_leaf_fresh', () => {
      const m = new PBRMaterial('shared_fiddle_leaf_fresh_mat', scene);
      m.albedoColor = Color3.FromHexString('#3e6c3b');
      m.roughness = 0.32;
      m.metallic = 0;
      m.clearCoat.isEnabled = true;
      m.clearCoat.intensity = 0.30;
      m.clearCoat.roughness = 0.22;
      m.backFaceCulling = false;
      return m;
    });

    // Minimalist mid-century walnut plant stand
    const standParts: Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = MeshBuilder.CreateCylinder(
        `${name}_stand_leg_${i}`,
        { diameter: 0.032, height: 0.36, tessellation: 12 },
        scene,
      );
      leg.position = new Vector3(Math.cos(angle) * 0.24, 0.18, Math.sin(angle) * 0.24);
      standParts.push(leg);
    }
    const crossA = MeshBuilder.CreateBox(`${name}_cross_a`, { width: 0.48, height: 0.03, depth: 0.03 }, scene);
    crossA.position.y = 0.15;
    crossA.rotation.y = Math.PI / 4;
    standParts.push(crossA);
    const crossB = MeshBuilder.CreateBox(`${name}_cross_b`, { width: 0.48, height: 0.03, depth: 0.03 }, scene);
    crossB.position.y = 0.15;
    crossB.rotation.y = -Math.PI / 4;
    standParts.push(crossB);
    mergeDecorationParts(standParts, `${name}_stand`, standMat, root);

    // Glazed ceramic planter
    const potParts: Mesh[] = [];
    const pot = MeshBuilder.CreateCylinder(
      `${name}_pot_body`,
      { diameterTop: 0.44, diameterBottom: 0.38, height: 0.42, tessellation: 26 },
      scene,
    );
    pot.position.y = 0.165 + 0.21;
    potParts.push(pot);
    const lip = MeshBuilder.CreateTorus(
      `${name}_pot_lip`,
      { diameter: 0.435, thickness: 0.022, tessellation: 26 },
      scene,
    );
    lip.position.y = 0.585;
    potParts.push(lip);
    mergeDecorationParts(potParts, `${name}_pot`, ceramicMat, root);

    const soil = MeshBuilder.CreateCylinder(
      `${name}_soil`,
      { diameter: 0.40, height: 0.03, tessellation: 20 },
      scene,
    );
    soil.position.y = 0.555;
    soil.material = soilMat;
    soil.parent = root;

    // Main stem + smaller side shoot
    const stemParts: Mesh[] = [];
    stemParts.push(
      createTaperedTubeMesh(
        `${name}_main_stem`,
        [
          new Vector3(0, 0.54, 0),
          new Vector3(0.015, 0.92, -0.01),
          new Vector3(-0.012, 1.28, 0.012),
          new Vector3(0.005, 1.62, 0),
        ],
        0.024,
        0.010,
        10,
        scene,
      ),
    );
    stemParts.push(
      createTaperedTubeMesh(
        `${name}_side_stem`,
        [
          new Vector3(0.008, 0.80, -0.005),
          new Vector3(0.09, 1.02, 0.05),
          new Vector3(0.14, 1.24, 0.08),
        ],
        0.015,
        0.008,
        8,
        scene,
      ),
    );
    mergeDecorationParts(stemParts, `${name}_stems`, stemMat, root);

    // Spirally arranged large waxy fiddle-shaped leaves
    const darkLeaves: Mesh[] = [];
    const freshLeaves: Mesh[] = [];
    const goldenAngle = 2.3999632;
    for (let i = 0; i < 15; i++) {
      const frac = i / 14;
      const y = 0.82 + frac * 0.82;
      const yaw = i * goldenAngle;
      const sizeScale = 1.08 - frac * 0.30;
      const leaf = createSculptedLeafMesh(
        `${name}_leaf_${i}`,
        0.34 * sizeScale,
        0.22 * sizeScale,
        0.055,
        0.022,
        'broad_oval',
        6,
        scene,
      );
      leaf.position = new Vector3(Math.cos(yaw) * 0.015, y, Math.sin(yaw) * 0.015);
      // Lower leaves droop slightly more, upper leaves reach upward
      const pitch = -0.55 + frac * 0.25;
      leaf.rotation = new Vector3(pitch, yaw, 0);
      if (i >= 11) freshLeaves.push(leaf);
      else darkLeaves.push(leaf);
    }
    // 4 leaves on the side shoot
    for (let j = 0; j < 4; j++) {
      const frac = j / 3;
      const yaw = j * goldenAngle + 0.8;
      const leaf = createSculptedLeafMesh(
        `${name}_side_leaf_${j}`,
        0.25 - frac * 0.04,
        0.16 - frac * 0.02,
        0.04,
        0.016,
        'broad_oval',
        5,
        scene,
      );
      leaf.position = new Vector3(0.11 + frac * 0.03, 1.05 + frac * 0.20, 0.06 + frac * 0.02);
      leaf.rotation = new Vector3(-0.42 + frac * 0.15, yaw, 0);
      if (j === 3) freshLeaves.push(leaf);
      else darkLeaves.push(leaf);
    }
    mergeDecorationParts(darkLeaves, `${name}_foliage_dark`, leafDarkMat, root);
    mergeDecorationParts(freshLeaves, `${name}_foliage_fresh`, leafFreshMat, root);
    return true;
  }

  if (kind === 'monstera_plant') {
    const stoneMat = getSharedDecMat(scene, 'monstera_stone_pot', () => {
      const m = new PBRMaterial('shared_monstera_stone_pot_mat', scene);
      m.albedoColor = Color3.FromHexString('#4a4c4f');
      m.roughness = 0.84;
      m.metallic = 0.04;
      return m;
    });
    const soilMat = getSharedDecMat(scene, 'plant_pot_soil', () => {
      const m = new PBRMaterial('shared_plant_soil_mat', scene);
      m.albedoColor = Color3.FromHexString('#3b2f26');
      m.roughness = 0.95;
      m.metallic = 0;
      return m;
    });
    const petioleMat = getSharedDecMat(scene, 'monstera_petiole', () => {
      const m = new PBRMaterial('shared_monstera_petiole_mat', scene);
      m.albedoColor = Color3.FromHexString('#365f38');
      m.roughness = 0.54;
      m.metallic = 0;
      return m;
    });
    const leafDeepMat = getSharedDecMat(scene, 'monstera_leaf_deep', () => {
      const m = new PBRMaterial('shared_monstera_leaf_deep_mat', scene);
      m.albedoColor = Color3.FromHexString('#24522f');
      m.roughness = 0.28;
      m.metallic = 0;
      m.clearCoat.isEnabled = true;
      m.clearCoat.intensity = 0.40;
      m.clearCoat.roughness = 0.18;
      m.backFaceCulling = false;
      return m;
    });
    const leafMidMat = getSharedDecMat(scene, 'monstera_leaf_mid', () => {
      const m = new PBRMaterial('shared_monstera_leaf_mid_mat', scene);
      m.albedoColor = Color3.FromHexString('#346a3d');
      m.roughness = 0.30;
      m.metallic = 0;
      m.clearCoat.isEnabled = true;
      m.clearCoat.intensity = 0.35;
      m.clearCoat.roughness = 0.20;
      m.backFaceCulling = false;
      return m;
    });

    // Wide matte basalt stone pot
    const potParts: Mesh[] = [];
    const pot = MeshBuilder.CreateCylinder(
      `${name}_pot_body`,
      { diameterTop: 0.52, diameterBottom: 0.38, height: 0.42, tessellation: 26 },
      scene,
    );
    pot.position.y = 0.21;
    potParts.push(pot);
    const rim = MeshBuilder.CreateCylinder(
      `${name}_pot_rim`,
      { diameterTop: 0.55, diameterBottom: 0.52, height: 0.04, tessellation: 26 },
      scene,
    );
    rim.position.y = 0.42;
    potParts.push(rim);
    mergeDecorationParts(potParts, `${name}_pot`, stoneMat, root);

    const soil = MeshBuilder.CreateCylinder(
      `${name}_soil`,
      { diameter: 0.47, height: 0.03, tessellation: 20 },
      scene,
    );
    soil.position.y = 0.415;
    soil.material = soilMat;
    soil.parent = root;

    const stems: Mesh[] = [];
    const deepLeaves: Mesh[] = [];
    const midLeaves: Mesh[] = [];
    const frondCount = 11;
    for (let i = 0; i < frondCount; i++) {
      const angle = (i / frondCount) * Math.PI * 2 + seededUnit(i + 5) * 0.28;
      const tier = i % 3; // 0 = low outer, 1 = mid, 2 = tall inner
      const reach = tier === 0 ? 0.34 : tier === 1 ? 0.26 : 0.16;
      const topY = tier === 0 ? 0.76 : tier === 1 ? 0.98 : 1.18;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);

      const start = new Vector3(cos * 0.04, 0.40, sin * 0.04);
      const mid = new Vector3(cos * (reach * 0.58), (0.40 + topY) * 0.55, sin * (reach * 0.58));
      const tip = new Vector3(cos * reach, topY, sin * reach);
      stems.push(createTaperedTubeMesh(`${name}_petiole_${i}`, [start, mid, tip], 0.011, 0.007, 7, scene));

      const leafLen = tier === 2 ? 0.34 : 0.40;
      const leafWid = tier === 2 ? 0.27 : 0.33;
      const leaf = createSculptedLeafMesh(
        `${name}_leaf_${i}`,
        leafLen,
        leafWid,
        0.075,
        0.028,
        'heart',
        6,
        scene,
      );
      leaf.position = tip;
      // Rotate leaf to point outward along `angle` (+Z local aligns with sin/cos via Math.atan2(cos, sin))
      const yaw = Math.atan2(cos, sin);
      const pitch = tier === 0 ? 0.32 : tier === 1 ? 0.18 : 0.05;
      leaf.rotation = new Vector3(pitch, yaw, 0);
      if (tier === 2 || i % 3 === 1) midLeaves.push(leaf);
      else deepLeaves.push(leaf);
    }
    mergeDecorationParts(stems, `${name}_petioles`, petioleMat, root);
    mergeDecorationParts(deepLeaves, `${name}_foliage_deep`, leafDeepMat, root);
    mergeDecorationParts(midLeaves, `${name}_foliage_mid`, leafMidMat, root);
    return true;
  }

  if (kind === 'snake_plant') {
    const potMat = getSharedDecMat(scene, 'snake_plant_pot', () => {
      const m = new PBRMaterial('shared_snake_plant_pot_mat', scene);
      m.albedoColor = Color3.FromHexString('#38393d');
      m.roughness = 0.80;
      m.metallic = 0.05;
      return m;
    });
    const brassMat = getSharedDecMat(scene, 'museum_brushed_brass', () => {
      const m = new PBRMaterial('shared_museum_brushed_brass_mat', scene);
      m.albedoColor = Color3.FromHexString('#c6a35c');
      m.roughness = 0.26;
      m.metallic = 0.88;
      return m;
    });
    const pebbleMat = getSharedDecMat(scene, 'snake_plant_pebbles', () => {
      const m = new PBRMaterial('shared_snake_plant_pebbles_mat', scene);
      m.albedoColor = Color3.FromHexString('#8f8d87');
      m.roughness = 0.78;
      m.metallic = 0;
      return m;
    });
    const bladeDarkMat = getSharedDecMat(scene, 'snake_plant_blade_dark', () => {
      const m = new PBRMaterial('shared_snake_plant_blade_dark_mat', scene);
      m.albedoColor = Color3.FromHexString('#264c36');
      m.roughness = 0.44;
      m.metallic = 0;
      m.clearCoat.isEnabled = true;
      m.clearCoat.intensity = 0.22;
      m.clearCoat.roughness = 0.30;
      m.backFaceCulling = false;
      return m;
    });
    const bladeLightMat = getSharedDecMat(scene, 'snake_plant_blade_light', () => {
      const m = new PBRMaterial('shared_snake_plant_blade_light_mat', scene);
      m.albedoColor = Color3.FromHexString('#587d4d');
      m.roughness = 0.46;
      m.metallic = 0;
      m.clearCoat.isEnabled = true;
      m.clearCoat.intensity = 0.18;
      m.clearCoat.roughness = 0.32;
      m.backFaceCulling = false;
      return m;
    });

    const pot = MeshBuilder.CreateCylinder(
      `${name}_pot`,
      { diameterTop: 0.40, diameterBottom: 0.34, height: 0.46, tessellation: 26 },
      scene,
    );
    pot.position.y = 0.23;
    pot.material = potMat;
    pot.parent = root;

    const brassRim = MeshBuilder.CreateCylinder(
      `${name}_brass_rim`,
      { diameterTop: 0.412, diameterBottom: 0.408, height: 0.042, tessellation: 26 },
      scene,
    );
    brassRim.position.y = 0.445;
    brassRim.material = brassMat;
    brassRim.parent = root;

    const bed = MeshBuilder.CreateCylinder(
      `${name}_pebble_bed`,
      { diameter: 0.37, height: 0.03, tessellation: 20 },
      scene,
    );
    bed.position.y = 0.44;
    bed.material = pebbleMat;
    bed.parent = root;

    // 16 upright sword blades arranged in concentric natural clusters
    const darkBlades: Mesh[] = [];
    const lightBlades: Mesh[] = [];
    for (let i = 0; i < 16; i++) {
      const ring = i < 5 ? 0 : i < 11 ? 1 : 2;
      const angle = (i / (ring === 0 ? 5 : ring === 1 ? 6 : 5)) * Math.PI * 2 + ring * 0.7;
      const radius = ring === 0 ? 0.035 : ring === 1 ? 0.085 : 0.125;
      const len = (ring === 0 ? 0.84 : ring === 1 ? 0.70 : 0.54) + (seededUnit(i + 20) - 0.5) * 0.14;
      const wid = 0.072 + seededUnit(i + 30) * 0.022;

      const blade = createSculptedLeafMesh(
        `${name}_blade_${i}`,
        len,
        wid,
        0.024,
        0.012,
        'sword',
        6,
        scene,
      );
      blade.position = new Vector3(Math.cos(angle) * radius, 0.43, Math.sin(angle) * radius);
      // Orient +Z straight up (-PI/2 pitch), with gentle outward splay and subtle twist
      const splay = 0.06 + ring * 0.07;
      const yaw = Math.atan2(Math.cos(angle), Math.sin(angle));
      blade.rotation = new Vector3(-Math.PI / 2 + splay, yaw, (seededUnit(i + 40) - 0.5) * 0.25);
      if (i % 3 === 0) lightBlades.push(blade);
      else darkBlades.push(blade);
    }
    mergeDecorationParts(darkBlades, `${name}_blades_dark`, bladeDarkMat, root);
    mergeDecorationParts(lightBlades, `${name}_blades_light`, bladeLightMat, root);
    return true;
  }

  if (kind === 'bamboo_planter') {
    const troughMat = getSharedDecMat(scene, 'bamboo_trough', () => {
      const m = new PBRMaterial('shared_bamboo_trough_mat', scene);
      m.albedoColor = Color3.FromHexString('#36383b');
      m.roughness = 0.76;
      m.metallic = 0.06;
      return m;
    });
    const mulchMat = getSharedDecMat(scene, 'bamboo_mulch', () => {
      const m = new PBRMaterial('shared_bamboo_mulch_mat', scene);
      m.albedoColor = Color3.FromHexString('#2a2c2f');
      m.roughness = 0.90;
      m.metallic = 0;
      return m;
    });
    const culmMat = getSharedDecMat(scene, 'bamboo_culm', () => {
      const m = new PBRMaterial('shared_bamboo_culm_mat', scene);
      m.albedoColor = Color3.FromHexString('#838e4f');
      m.roughness = 0.42;
      m.metallic = 0;
      m.clearCoat.isEnabled = true;
      m.clearCoat.intensity = 0.2;
      m.clearCoat.roughness = 0.3;
      return m;
    });
    const leafDarkMat = getSharedDecMat(scene, 'bamboo_leaf_dark', () => {
      const m = new PBRMaterial('shared_bamboo_leaf_dark_mat', scene);
      m.albedoColor = Color3.FromHexString('#3d6838');
      m.roughness = 0.55;
      m.metallic = 0;
      m.backFaceCulling = false;
      return m;
    });
    const leafLightMat = getSharedDecMat(scene, 'bamboo_leaf_light', () => {
      const m = new PBRMaterial('shared_bamboo_leaf_light_mat', scene);
      m.albedoColor = Color3.FromHexString('#588248');
      m.roughness = 0.52;
      m.metallic = 0;
      m.backFaceCulling = false;
      return m;
    });

    // Architectural anthracite trough with recessed plinth
    const troughParts: Mesh[] = [];
    const plinth = MeshBuilder.CreateBox(`${name}_plinth`, { width: 1.42, height: 0.05, depth: 0.36 }, scene);
    plinth.position.y = 0.025;
    troughParts.push(plinth);
    const body = MeshBuilder.CreateBox(`${name}_body`, { width: 1.48, height: 0.39, depth: 0.42 }, scene);
    body.position.y = 0.05 + 0.195;
    troughParts.push(body);
    mergeDecorationParts(troughParts, `${name}_trough`, troughMat, root);

    const mulch = MeshBuilder.CreateBox(`${name}_mulch`, { width: 1.40, height: 0.03, depth: 0.34 }, scene);
    mulch.position.y = 0.43;
    mulch.material = mulchMat;
    mulch.parent = root;

    // 9 segmented bamboo culms with node rings + feathery upper foliage
    const culmParts: Mesh[] = [];
    const darkLeaves: Mesh[] = [];
    const lightLeaves: Mesh[] = [];
    const culmSpecs = [
      { x: -0.58, z: -0.05, h: 1.65 },
      { x: -0.43, z: 0.06, h: 1.92 },
      { x: -0.28, z: -0.04, h: 1.78 },
      { x: -0.14, z: 0.05, h: 2.04 },
      { x: 0.01, z: -0.06, h: 1.88 },
      { x: 0.16, z: 0.04, h: 2.08 },
      { x: 0.30, z: -0.05, h: 1.74 },
      { x: 0.45, z: 0.05, h: 1.96 },
      { x: 0.58, z: -0.03, h: 1.62 },
    ];
    culmSpecs.forEach((c, idx) => {
      const leanX = (seededUnit(idx + 50) - 0.5) * 0.06;
      const leanZ = (seededUnit(idx + 60) - 0.5) * 0.05;
      const culm = MeshBuilder.CreateCylinder(
        `${name}_culm_${idx}`,
        { diameterTop: 0.022, diameterBottom: 0.032, height: c.h - 0.40, tessellation: 10 },
        scene,
      );
      culm.position = new Vector3(c.x + leanX * 0.5, 0.42 + (c.h - 0.40) / 2, c.z + leanZ * 0.5);
      culm.rotation = new Vector3(leanZ, 0, -leanX);
      culmParts.push(culm);

      // Node rings along culm
      for (let ny = 0.72; ny < c.h - 0.08; ny += 0.34) {
        const frac = (ny - 0.42) / (c.h - 0.40);
        const nodeRing = MeshBuilder.CreateTorus(
          `${name}_node_${idx}_${Math.round(ny * 10)}`,
          { diameter: 0.031 - frac * 0.008, thickness: 0.006, tessellation: 10 },
          scene,
        );
        nodeRing.position = new Vector3(c.x + leanX * frac, ny, c.z + leanZ * frac);
        culmParts.push(nodeRing);
      }

      // Feathery leaf sprays on upper 3 tiers
      for (let tier = 0; tier < 3; tier++) {
        const ly = c.h - 0.12 - tier * 0.30;
        const frac = (ly - 0.42) / (c.h - 0.40);
        const basePos = new Vector3(c.x + leanX * frac, ly, c.z + leanZ * frac);
        for (let l = 0; l < 4; l++) {
          const s = idx * 41 + tier * 13 + l * 3;
          const yaw = (l / 4) * Math.PI * 2 + tier * 0.9 + seededUnit(s) * 0.4;
          const leaf = createSculptedLeafMesh(
            `${name}_bleaf_${idx}_${tier}_${l}`,
            0.18 + seededUnit(s + 1) * 0.05,
            0.038,
            0.022,
            0.005,
            'lanceolate',
            4,
            scene,
          );
          leaf.position = basePos;
          leaf.rotation = new Vector3(0.28 + seededUnit(s + 2) * 0.35, yaw, 0);
          if ((idx + l) % 2 === 0) darkLeaves.push(leaf);
          else lightLeaves.push(leaf);
        }
      }
    });
    mergeDecorationParts(culmParts, `${name}_culms`, culmMat, root);
    mergeDecorationParts(darkLeaves, `${name}_foliage_dark`, leafDarkMat, root);
    mergeDecorationParts(lightLeaves, `${name}_foliage_light`, leafLightMat, root);
    return true;
  }

  if (kind === 'dried_branch_vase') {
    const vaseMat = getSharedDecMat(scene, 'dried_branch_vase_stoneware', () => {
      const m = new PBRMaterial('shared_dried_branch_vase_mat', scene);
      m.albedoColor = Color3.FromHexString('#d7cfc3');
      m.roughness = 0.78;
      m.metallic = 0.02;
      return m;
    });
    const branchMat = getSharedDecMat(scene, 'dried_branch_wood', () => {
      const m = new PBRMaterial('shared_dried_branch_wood_mat', scene);
      m.albedoColor = Color3.FromHexString('#776450');
      m.roughness = 0.88;
      m.metallic = 0;
      return m;
    });
    const budMat = getSharedDecMat(scene, 'dried_branch_buds', () => {
      const m = new PBRMaterial('shared_dried_branch_buds_mat', scene);
      m.albedoColor = Color3.FromHexString('#c9b799');
      m.roughness = 0.82;
      m.metallic = 0;
      return m;
    });

    // Sculptural amphora-profile stoneware vase via CreateLathe
    const vaseProfile = [
      new Vector3(0.001, 0, 0),
      new Vector3(0.145, 0, 0),
      new Vector3(0.165, 0.06, 0),
      new Vector3(0.215, 0.20, 0),
      new Vector3(0.232, 0.35, 0),
      new Vector3(0.205, 0.50, 0),
      new Vector3(0.130, 0.62, 0),
      new Vector3(0.085, 0.70, 0),
      new Vector3(0.098, 0.77, 0),
      new Vector3(0.080, 0.77, 0),
      new Vector3(0.068, 0.68, 0),
    ];
    const vase = MeshBuilder.CreateLathe(
      `${name}_vase`,
      { shape: vaseProfile, tessellation: 28, sideOrientation: Mesh.DOUBLESIDE },
      scene,
    );
    vase.material = vaseMat;
    vase.parent = root;

    // 5 sinuous sculptural branches with sub-twigs
    const branchParts: Mesh[] = [];
    const budParts: Mesh[] = [];
    const paths: Vector3[][] = [
      [new Vector3(0, 0.64, 0), new Vector3(0.05, 1.05, 0.04), new Vector3(0.18, 1.48, 0.10), new Vector3(0.24, 1.84, 0.06)],
      [new Vector3(-0.01, 0.64, 0.01), new Vector3(-0.08, 1.02, 0.07), new Vector3(-0.22, 1.40, 0.14), new Vector3(-0.28, 1.72, 0.18)],
      [new Vector3(0.01, 0.64, -0.01), new Vector3(0.06, 0.98, -0.08), new Vector3(0.14, 1.38, -0.18), new Vector3(0.10, 1.76, -0.24)],
      [new Vector3(-0.02, 0.64, -0.01), new Vector3(-0.10, 0.95, -0.06), new Vector3(-0.18, 1.32, -0.14), new Vector3(-0.25, 1.58, -0.10)],
      [new Vector3(0, 0.64, 0), new Vector3(-0.02, 1.12, -0.02), new Vector3(0.04, 1.54, 0.03), new Vector3(-0.02, 1.88, -0.02)],
    ];
    paths.forEach((p, idx) => {
      branchParts.push(createTaperedTubeMesh(`${name}_branch_${idx}`, p, 0.013, 0.004, 7, scene));
      // Add a small forked twig off segment 2
      const forkStart = p[2];
      const forkEnd = forkStart.add(
        new Vector3(
          (idx % 2 === 0 ? 1 : -1) * 0.12,
          0.16,
          (idx % 3 === 0 ? -1 : 1) * 0.09,
        ),
      );
      branchParts.push(createTaperedTubeMesh(`${name}_twig_${idx}`, [forkStart, forkEnd], 0.006, 0.003, 6, scene));

      // Place subtle dried pods/buds near tips
      for (const tip of [p[3], forkEnd]) {
        const bud = MeshBuilder.CreateSphere(`${name}_bud_${idx}_${budParts.length}`, { diameter: 0.028, segments: 6 }, scene);
        bud.position = tip;
        bud.scaling = new Vector3(0.75, 1.35, 0.75);
        budParts.push(bud);
      }
    });
    mergeDecorationParts(branchParts, `${name}_branches`, branchMat, root);
    mergeDecorationParts(budParts, `${name}_buds`, budMat, root);
    return true;
  }

  if (kind === 'stanchion_barrier') {
    const brassMat = getSharedDecMat(scene, 'museum_brushed_brass', () => {
      const m = new PBRMaterial('shared_museum_brushed_brass_mat', scene);
      m.albedoColor = Color3.FromHexString('#c6a35c');
      m.roughness = 0.26;
      m.metallic = 0.88;
      return m;
    });
    const rubberMat = getSharedDecMat(scene, 'stanchion_rubber', () => {
      const m = new PBRMaterial('shared_stanchion_rubber_mat', scene);
      m.albedoColor = Color3.FromHexString('#1e1f22');
      m.roughness = 0.90;
      m.metallic = 0.02;
      return m;
    });
    const velvetMat = getSharedDecMat(scene, 'stanchion_velvet_rope', () => {
      const m = new PBRMaterial('shared_stanchion_velvet_rope_mat', scene);
      m.albedoColor = Color3.FromHexString('#731c28');
      m.roughness = 0.88;
      m.metallic = 0.02;
      return m;
    });

    const brassParts: Mesh[] = [];
    const rubberParts: Mesh[] = [];
    const halfSpan = 0.72;

    for (const sign of [-1, 1]) {
      const x = sign * halfSpan;
      const pad = MeshBuilder.CreateCylinder(`${name}_pad_${sign}`, { diameter: 0.32, height: 0.012, tessellation: 24 }, scene);
      pad.position = new Vector3(x, 0.006, 0);
      rubberParts.push(pad);

      const base = MeshBuilder.CreateCylinder(
        `${name}_base_${sign}`,
        { diameterTop: 0.24, diameterBottom: 0.31, height: 0.045, tessellation: 24 },
        scene,
      );
      base.position = new Vector3(x, 0.012 + 0.0225, 0);
      brassParts.push(base);

      const post = MeshBuilder.CreateCylinder(
        `${name}_post_${sign}`,
        { diameter: 0.042, height: 0.85, tessellation: 16 },
        scene,
      );
      post.position = new Vector3(x, 0.055 + 0.425, 0);
      brassParts.push(post);

      const collar = MeshBuilder.CreateCylinder(
        `${name}_collar_${sign}`,
        { diameter: 0.068, height: 0.024, tessellation: 16 },
        scene,
      );
      collar.position = new Vector3(x, 0.86, 0);
      brassParts.push(collar);

      const finial = MeshBuilder.CreateSphere(`${name}_finial_${sign}`, { diameter: 0.072, segments: 14 }, scene);
      finial.position = new Vector3(x, 0.935, 0);
      brassParts.push(finial);
    }

    // Catenary velvet rope between the two posts
    const ropePath: Vector3[] = [];
    const steps = 18;
    const ropeEnd = halfSpan - 0.032;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const t = u * 2 - 1; // -1..1
      const rx = t * ropeEnd;
      // Smooth catenary-like parabolic sag from 0.855 down to 0.565
      const ry = 0.565 + 0.29 * t * t;
      ropePath.push(new Vector3(rx, ry, 0));
    }
    const rope = createTaperedTubeMesh(`${name}_rope`, ropePath, 0.021, 0.021, 12, scene);
    rope.material = velvetMat;
    rope.parent = root;

    mergeDecorationParts(brassParts, `${name}_stanchions`, brassMat, root);
    mergeDecorationParts(rubberParts, `${name}_pads`, rubberMat, root);
    return true;
  }

  if (kind === 'catalog_table') {
    const steelMat = getSharedDecMat(scene, 'catalog_table_steel', () => {
      const m = new PBRMaterial('shared_catalog_table_steel_mat', scene);
      m.albedoColor = Color3.FromHexString('#232428');
      m.roughness = 0.42;
      m.metallic = 0.78;
      return m;
    });
    const oakMat = getSharedDecMat(scene, 'wooden_bench_oak', () => {
      const m = new PBRMaterial('shared_wooden_bench_oak_mat', scene);
      m.albedoColor = Color3.FromHexString('#c89f70');
      m.roughness = 0.54;
      m.metallic = 0.02;
      return m;
    });
    const paperMat = getSharedDecMat(scene, 'catalog_paper', () => {
      const m = new PBRMaterial('shared_catalog_paper_mat', scene);
      m.albedoColor = Color3.FromHexString('#f4f2ec');
      m.roughness = 0.86;
      m.metallic = 0;
      return m;
    });
    const coverNavyMat = getSharedDecMat(scene, 'catalog_cover_navy', () => {
      const m = new PBRMaterial('shared_catalog_cover_navy_mat', scene);
      m.albedoColor = Color3.FromHexString('#2d3a4b');
      m.roughness = 0.62;
      m.metallic = 0.02;
      return m;
    });
    const coverOchreMat = getSharedDecMat(scene, 'catalog_cover_ochre', () => {
      const m = new PBRMaterial('shared_catalog_cover_ochre_mat', scene);
      m.albedoColor = Color3.FromHexString('#a65c42');
      m.roughness = 0.65;
      m.metallic = 0.02;
      return m;
    });

    // Slim architectural steel frame + upright book easel stand
    const frameParts: Mesh[] = [];
    const legCoords = [
      [-0.65, -0.27],
      [0.65, -0.27],
      [-0.65, 0.27],
      [0.65, 0.27],
    ];
    legCoords.forEach(([lx, lz], i) => {
      const leg = MeshBuilder.CreateBox(`${name}_leg_${i}`, { width: 0.032, height: 0.74, depth: 0.032 }, scene);
      leg.position = new Vector3(lx, 0.37, lz);
      frameParts.push(leg);
    });
    for (const sz of [-0.27, 0.27]) {
      const rail = MeshBuilder.CreateBox(`${name}_rail_${sz}`, { width: 1.30, height: 0.028, depth: 0.028 }, scene);
      rail.position = new Vector3(0, 0.725, sz);
      frameParts.push(rail);
    }
    for (const sx of [-0.65, 0.65]) {
      const sideRail = MeshBuilder.CreateBox(`${name}_srail_${sx}`, { width: 0.028, height: 0.028, depth: 0.54 }, scene);
      sideRail.position = new Vector3(sx, 0.18, 0);
      frameParts.push(sideRail);
    }
    const lowerBar = MeshBuilder.CreateBox(`${name}_lower_bar`, { width: 1.30, height: 0.024, depth: 0.024 }, scene);
    lowerBar.position = new Vector3(0, 0.18, 0);
    frameParts.push(lowerBar);

    // Small metal display stand on tabletop right side
    const standBase = MeshBuilder.CreateBox(`${name}_bookstand_base`, { width: 0.18, height: 0.008, depth: 0.16 }, scene);
    standBase.position = new Vector3(0.42, 0.789, -0.06);
    frameParts.push(standBase);
    mergeDecorationParts(frameParts, `${name}_frame`, steelMat, root);

    // Oak tabletop
    const top = MeshBuilder.CreateBox(`${name}_top`, { width: 1.40, height: 0.045, depth: 0.64 }, scene);
    top.position.y = 0.7625;
    top.material = oakMat;
    top.parent = root;

    // Stacked exhibition catalogs + open spread + upright featured catalog
    const paperParts: Mesh[] = [];
    const navyParts: Mesh[] = [];
    const ochreParts: Mesh[] = [];

    // Left stack (4 navy catalogs)
    for (let i = 0; i < 4; i++) {
      const by = 0.785 + i * 0.022;
      const rot = (i - 1.5) * 0.04;
      const pages = MeshBuilder.CreateBox(`${name}_stack_l_p_${i}`, { width: 0.23, height: 0.016, depth: 0.29 }, scene);
      pages.position = new Vector3(-0.44, by + 0.010, 0.02);
      pages.rotation.y = rot;
      paperParts.push(pages);
      const cover = MeshBuilder.CreateBox(`${name}_stack_l_c_${i}`, { width: 0.24, height: 0.005, depth: 0.30 }, scene);
      cover.position = new Vector3(-0.44, by + 0.020, 0.02);
      cover.rotation.y = rot;
      navyParts.push(cover);
    }

    // Center open art book spread
    const openCover = MeshBuilder.CreateBox(`${name}_open_cover`, { width: 0.48, height: 0.006, depth: 0.30 }, scene);
    openCover.position = new Vector3(-0.02, 0.788, 0.04);
    ochreParts.push(openCover);
    const leftPage = MeshBuilder.CreateBox(`${name}_open_lp`, { width: 0.22, height: 0.012, depth: 0.28 }, scene);
    leftPage.position = new Vector3(-0.135, 0.798, 0.04);
    leftPage.rotation.z = -0.05;
    paperParts.push(leftPage);
    const rightPage = MeshBuilder.CreateBox(`${name}_open_rp`, { width: 0.22, height: 0.012, depth: 0.28 }, scene);
    rightPage.position = new Vector3(0.095, 0.798, 0.04);
    rightPage.rotation.z = 0.05;
    paperParts.push(rightPage);

    // Right upright featured catalog
    const uprightCover = MeshBuilder.CreateBox(`${name}_upright_c`, { width: 0.24, height: 0.31, depth: 0.022 }, scene);
    uprightCover.position = new Vector3(0.42, 0.93, -0.08);
    uprightCover.rotation = new Vector3(-0.26, -0.18, 0);
    ochreParts.push(uprightCover);

    mergeDecorationParts(paperParts, `${name}_pages`, paperMat, root);
    mergeDecorationParts(navyParts, `${name}_covers_navy`, coverNavyMat, root);
    mergeDecorationParts(ochreParts, `${name}_covers_ochre`, coverOchreMat, root);
    return true;
  }

  if (kind === 'easel_display') {
    const woodMat = getSharedDecMat(scene, 'easel_beech_wood', () => {
      const m = new PBRMaterial('shared_easel_beech_wood_mat', scene);
      m.albedoColor = Color3.FromHexString('#a87c4f');
      m.roughness = 0.55;
      m.metallic = 0.02;
      return m;
    });
    const frameMat = getSharedDecMat(scene, 'easel_board_frame', () => {
      const m = new PBRMaterial('shared_easel_board_frame_mat', scene);
      m.albedoColor = Color3.FromHexString('#222326');
      m.roughness = 0.52;
      m.metallic = 0.08;
      return m;
    });
    const canvasMat = getSharedDecMat(scene, 'easel_board_canvas', () => {
      const m = new PBRMaterial('shared_easel_board_canvas_mat', scene);
      m.albedoColor = Color3.FromHexString('#f3f0e8');
      m.roughness = 0.84;
      m.metallic = 0;
      return m;
    });

    const woodParts: Mesh[] = [];
    const tilt = -0.17; // Leans slightly backward toward -Z

    // Two splayed front legs
    for (const sign of [-1, 1]) {
      const leg = MeshBuilder.CreateBox(`${name}_fleg_${sign}`, { width: 0.042, height: 1.72, depth: 0.036 }, scene);
      leg.position = new Vector3(sign * 0.21, 0.84, 0.14);
      leg.rotation = new Vector3(tilt, 0, sign * 0.14);
      woodParts.push(leg);
    }

    // Hinged rear stabilizer leg
    const rearLeg = MeshBuilder.CreateBox(`${name}_rleg`, { width: 0.042, height: 1.66, depth: 0.036 }, scene);
    rearLeg.position = new Vector3(0, 0.81, -0.22);
    rearLeg.rotation.x = 0.26;
    woodParts.push(rearLeg);

    // Central vertical mast
    const mast = MeshBuilder.CreateBox(`${name}_mast`, { width: 0.046, height: 1.48, depth: 0.036 }, scene);
    mast.position = new Vector3(0, 0.96, 0.11);
    mast.rotation.x = tilt;
    woodParts.push(mast);

    // Horizontal picture ledge + lower brace + top clamp
    const ledge = MeshBuilder.CreateBox(`${name}_ledge`, { width: 0.68, height: 0.04, depth: 0.095 }, scene);
    ledge.position = new Vector3(0, 0.76, 0.19);
    ledge.rotation.x = tilt;
    woodParts.push(ledge);

    const brace = MeshBuilder.CreateBox(`${name}_brace`, { width: 0.62, height: 0.036, depth: 0.032 }, scene);
    brace.position = new Vector3(0, 0.34, 0.21);
    brace.rotation.x = tilt;
    woodParts.push(brace);

    const clamp = MeshBuilder.CreateBox(`${name}_clamp`, { width: 0.11, height: 0.05, depth: 0.08 }, scene);
    clamp.position = new Vector3(0, 1.54, 0.05);
    clamp.rotation.x = tilt;
    woodParts.push(clamp);
    mergeDecorationParts(woodParts, `${name}_easel`, woodMat, root);

    // Framed gallery linen display board resting on the ledge
    const boardCenter = new Vector3(0, 1.15, 0.14);
    const boardFrame = MeshBuilder.CreateBox(`${name}_board_frame`, { width: 0.62, height: 0.78, depth: 0.032 }, scene);
    boardFrame.position = boardCenter;
    boardFrame.rotation.x = tilt;
    boardFrame.material = frameMat;
    boardFrame.parent = root;

    const boardCanvas = MeshBuilder.CreateBox(`${name}_board_canvas`, { width: 0.56, height: 0.72, depth: 0.036 }, scene);
    boardCanvas.position = boardCenter;
    boardCanvas.rotation.x = tilt;
    boardCanvas.material = canvasMat;
    boardCanvas.parent = root;
    return true;
  }

  if (kind === 'lounge_chair') {
    const steelMat = getSharedDecMat(scene, 'lounge_chair_steel', () => {
      const m = new PBRMaterial('shared_lounge_chair_steel_mat', scene);
      m.albedoColor = Color3.FromHexString('#c8ccd2');
      m.roughness = 0.24;
      m.metallic = 0.88;
      return m;
    });
    const leatherMat = getSharedDecMat(scene, 'lounge_chair_cognac_leather', () => {
      const m = new PBRMaterial('shared_lounge_chair_leather_mat', scene);
      m.albedoColor = Color3.FromHexString('#8a5332');
      m.roughness = 0.50;
      m.metallic = 0.02;
      m.clearCoat.isEnabled = true;
      m.clearCoat.intensity = 0.16;
      m.clearCoat.roughness = 0.42;
      return m;
    });

    // Modernist brushed steel sled frame
    const frameParts: Mesh[] = [];
    for (const sign of [-1, 1]) {
      const x = sign * 0.35;
      const runner = MeshBuilder.CreateBox(`${name}_runner_${sign}`, { width: 0.028, height: 0.028, depth: 0.74 }, scene);
      runner.position = new Vector3(x, 0.014, 0);
      frameParts.push(runner);

      const frontPost = MeshBuilder.CreateBox(`${name}_fpost_${sign}`, { width: 0.028, height: 0.56, depth: 0.028 }, scene);
      frontPost.position = new Vector3(x, 0.294, 0.34);
      frameParts.push(frontPost);

      const rearPost = MeshBuilder.CreateBox(`${name}_rpost_${sign}`, { width: 0.028, height: 0.56, depth: 0.028 }, scene);
      rearPost.position = new Vector3(x, 0.294, -0.34);
      frameParts.push(rearPost);

      const armBar = MeshBuilder.CreateBox(`${name}_arm_${sign}`, { width: 0.032, height: 0.026, depth: 0.71 }, scene);
      armBar.position = new Vector3(x, 0.574, 0);
      frameParts.push(armBar);
    }
    const frontCross = MeshBuilder.CreateBox(`${name}_fcross`, { width: 0.70, height: 0.028, depth: 0.028 }, scene);
    frontCross.position = new Vector3(0, 0.34, 0.28);
    frameParts.push(frontCross);
    const rearCross = MeshBuilder.CreateBox(`${name}_rcross`, { width: 0.70, height: 0.028, depth: 0.028 }, scene);
    rearCross.position = new Vector3(0, 0.28, -0.26);
    frameParts.push(rearCross);
    mergeDecorationParts(frameParts, `${name}_frame`, steelMat, root);

    // Reclined cognac leather cushions + armrest pads
    const leatherParts: Mesh[] = [];
    const seat = MeshBuilder.CreateBox(`${name}_seat`, { width: 0.66, height: 0.11, depth: 0.62 }, scene);
    seat.position = new Vector3(0, 0.38, 0.03);
    seat.rotation.x = -0.10;
    leatherParts.push(seat);

    const back = MeshBuilder.CreateBox(`${name}_back`, { width: 0.66, height: 0.44, depth: 0.11 }, scene);
    back.position = new Vector3(0, 0.59, -0.28);
    back.rotation.x = -0.26;
    leatherParts.push(back);

    for (const sign of [-1, 1]) {
      const pad = MeshBuilder.CreateBox(`${name}_armpad_${sign}`, { width: 0.056, height: 0.028, depth: 0.44 }, scene);
      pad.position = new Vector3(sign * 0.35, 0.598, 0.05);
      leatherParts.push(pad);
    }
    mergeDecorationParts(leatherParts, `${name}_cushions`, leatherMat, root);
    return true;
  }

  if (kind === 'wall_divider') {
    const plinthMat = getSharedDecMat(scene, 'wall_divider_plinth', () => {
      const m = new PBRMaterial('shared_wall_divider_plinth_mat', scene);
      m.albedoColor = Color3.FromHexString('#252629');
      m.roughness = 0.65;
      m.metallic = 0.25;
      return m;
    });
    const wallMat = getSharedDecMat(scene, 'wall_divider_plaster', () => {
      const m = new PBRMaterial('shared_wall_divider_plaster_mat', scene);
      m.albedoColor = Color3.FromHexString('#f3f2ee');
      m.roughness = 0.84;
      m.metallic = 0.01;
      return m;
    });
    const trimMat = getSharedDecMat(scene, 'wooden_bench_oak', () => {
      const m = new PBRMaterial('shared_wooden_bench_oak_mat', scene);
      m.albedoColor = Color3.FromHexString('#c89f70');
      m.roughness = 0.54;
      m.metallic = 0.02;
      return m;
    });

    const plinth = MeshBuilder.CreateBox(`${name}_plinth`, { width: 2.74, height: 0.07, depth: 0.20 }, scene);
    plinth.position.y = 0.035;
    plinth.material = plinthMat;
    plinth.parent = root;

    const wall = MeshBuilder.CreateBox(`${name}_wall`, { width: 2.80, height: 2.43, depth: 0.26 }, scene);
    wall.position.y = 0.07 + 1.215;
    wall.material = wallMat;
    wall.parent = root;

    const trimParts: Mesh[] = [];
    for (const sign of [-1, 1]) {
      const cap = MeshBuilder.CreateBox(`${name}_trim_${sign}`, { width: 0.016, height: 2.43, depth: 0.266 }, scene);
      cap.position = new Vector3(sign * 1.408, 0.07 + 1.215, 0);
      trimParts.push(cap);
    }
    mergeDecorationParts(trimParts, `${name}_trim`, trimMat, root);
    return true;
  }

  return false;
}
