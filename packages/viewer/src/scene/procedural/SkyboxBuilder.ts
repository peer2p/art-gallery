import {
  AbstractMesh,
  Color3,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  SceneLoader,
  Texture,
  Vector3,
  VertexData,
} from '@babylonjs/core';
import {
  isSkyboxModelFilename,
  type ProceduralGalleryConfig,
  type SkyboxAssetKind,
} from '@art-gallery/shared';

export type SkyboxImageLayout = 'cross_4x3' | 'equirectangular';

export interface ResolvedSkyboxSource {
  url: string;
  kind: SkyboxAssetKind;
}

/**
 * Skybox size kept strictly inside the camera far plane (camera.maxZ = 250):
 * half-diagonal = 90 * sqrt(3) ≈ 155.9 < 250, preventing any far-plane clipping bands.
 */
const SKYBOX_SIZE = 180;

/**
 * Returns true when the procedural gallery config specifies either a custom uploaded
 * skybox asset or a preset file from assets/skybox/.
 */
export function hasActiveSkybox(
  config: Pick<ProceduralGalleryConfig, 'skyboxPreset' | 'skyboxAssetId'>,
): boolean {
  return Boolean(config.skyboxAssetId) || (Boolean(config.skyboxPreset) && config.skyboxPreset !== 'none');
}

/**
 * Resolves the HTTP URL and asset kind ('image' vs 'gltf') for the configured skybox.
 * Custom uploaded assets take priority over folder presets.
 */
export function resolveSkyboxSource(
  config: Pick<ProceduralGalleryConfig, 'skyboxPreset' | 'skyboxAssetId' | 'skyboxAssetKind'>,
  apiBase = '',
): ResolvedSkyboxSource | null {
  if (config.skyboxAssetId) {
    return {
      url: `${apiBase}/api/assets/${config.skyboxAssetId}/file`,
      kind: config.skyboxAssetKind ?? 'image',
    };
  }
  if (config.skyboxPreset && config.skyboxPreset !== 'none') {
    return {
      url: `${apiBase}/api/assets/skybox-presets/${encodeURIComponent(config.skyboxPreset)}`,
      kind: isSkyboxModelFilename(config.skyboxPreset) ? 'gltf' : 'image',
    };
  }
  return null;
}

/**
 * Resolves the HTTP URL for the gallery's configured skybox (custom upload takes priority over preset).
 */
export function resolveSkyboxImageUrl(
  config: Pick<ProceduralGalleryConfig, 'skyboxPreset' | 'skyboxAssetId' | 'skyboxAssetKind'>,
  apiBase = '',
): string | null {
  return resolveSkyboxSource(config, apiBase)?.url ?? null;
}

/**
 * Classifies a skybox image by aspect ratio:
 * - ~2:1 (>= 1.65) -> equirectangular 360 panorama
 * - ~4:3 (< 1.65)  -> standard 4x3 horizontal cross cubemap
 */
export function detectSkyboxLayout(width: number, height: number): SkyboxImageLayout {
  if (height <= 0) return 'cross_4x3';
  return width / height >= 1.65 ? 'equirectangular' : 'cross_4x3';
}

/**
 * Builds an inward-facing skybox cube whose 6 faces sample directly from a single
 * 4x3 horizontal-cross cubemap texture with a tiny edge inset to eliminate seam bleeding.
 */
function createHorizontalCrossSkyboxMesh(name: string, size: number, scene: Scene): Mesh {
  const h = size / 2;
  const epsU = 0.0015;
  const epsV = 0.002;

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushFace = (
    bl: [number, number, number],
    br: [number, number, number],
    tr: [number, number, number],
    tl: [number, number, number],
    normal: [number, number, number],
    col: number,
    rowFromTop: number,
  ) => {
    const base = positions.length / 3;
    positions.push(...bl, ...br, ...tr, ...tl);
    for (let i = 0; i < 4; i++) {
      normals.push(...normal);
    }
    const u0 = col / 4 + epsU;
    const u1 = (col + 1) / 4 - epsU;
    const v1 = 1 - rowFromTop / 3 - epsV;
    const v0 = 1 - (rowFromTop + 1) / 3 + epsV;
    uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  // Standard 4x3 horizontal cross:
  //        [1,0]=+Y
  // [0,1]=-X [1,1]=+Z [2,1]=+X [3,1]=-Z
  //        [1,2]=-Y
  pushFace([-h, -h, h], [h, -h, h], [h, h, h], [-h, h, h], [0, 0, -1], 1, 1); // +Z front
  pushFace([h, -h, h], [h, -h, -h], [h, h, -h], [h, h, h], [-1, 0, 0], 2, 1); // +X right
  pushFace([h, -h, -h], [-h, -h, -h], [-h, h, -h], [h, h, -h], [0, 0, 1], 3, 1); // -Z back
  pushFace([-h, -h, -h], [-h, -h, h], [-h, h, h], [-h, h, -h], [1, 0, 0], 0, 1); // -X left
  pushFace([-h, h, h], [h, h, h], [h, h, -h], [-h, h, -h], [0, -1, 0], 1, 0); // +Y top
  pushFace([-h, -h, -h], [h, -h, -h], [h, -h, h], [-h, -h, h], [0, 1, 0], 1, 2); // -Y bottom

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.applyToMesh(mesh);
  return mesh;
}

/**
 * Builds an infinite-distance PBR skybox around the gallery when a skybox preset
 * or custom skybox file is configured. Supports:
 * - 4:3 horizontal-cross cubemap images (single draw call, unlit PBR)
 * - 2:1 equirectangular 360 panoramas (auto-detected inward-facing sphere)
 * - 3D .glb / .gltf skybox domes & exterior environments (auto-centered & scaled inside camera.maxZ)
 */
export function buildGallerySkybox(
  config: Pick<ProceduralGalleryConfig, 'skyboxPreset' | 'skyboxAssetId' | 'skyboxAssetKind' | 'skyboxRotationDeg'>,
  scene: Scene,
  apiBase = '',
): AbstractMesh | null {
  const source = resolveSkyboxSource(config, apiBase);
  if (!source) return null;

  const hasWebGL =
    typeof window !== 'undefined' &&
    scene.getEngine().getCaps().maxTextureSize > 0;

  if (source.kind === 'gltf') {
    const root = new Mesh('gallery_skybox', scene);
    root.infiniteDistance = true;
    root.isPickable = false;
    root.checkCollisions = false;
    root.applyFog = false;
    root.rotation.y = ((config.skyboxRotationDeg ?? 0) * Math.PI) / 180;

    if (hasWebGL) {
      const pluginExt = source.url.toLowerCase().endsWith('.gltf') ? '.gltf' : '.glb';
      void SceneLoader.ImportMeshAsync('', '', source.url, scene, undefined, pluginExt)
        .then((result) => {
          if (scene.isDisposed || root.isDisposed()) {
            for (const m of result.meshes) m.dispose();
            return;
          }

          // Compute combined world bounds of the imported skybox model to normalize & center it
          let min = new Vector3(Infinity, Infinity, Infinity);
          let max = new Vector3(-Infinity, -Infinity, -Infinity);
          let hasGeometry = false;
          for (const m of result.meshes) {
            m.computeWorldMatrix(true);
            if (m.getTotalVertices() > 0) {
              const bb = m.getBoundingInfo().boundingBox;
              min = Vector3.Minimize(min, bb.minimumWorld);
              max = Vector3.Maximize(max, bb.maximumWorld);
              hasGeometry = true;
            }
          }

          const container = new Mesh('gallery_skybox_glb_content', scene);
          container.parent = root;
          container.infiniteDistance = true;
          container.isPickable = false;
          container.checkCollisions = false;

          for (const m of result.meshes) {
            if (!m.parent) {
              m.parent = container;
            }
            m.infiniteDistance = true;
            m.isPickable = false;
            m.checkCollisions = false;
            m.applyFog = false;
            m.receiveShadows = false;
            if (m.material) {
              m.material.backFaceCulling = false;
            }
          }

          if (hasGeometry) {
            const sizeVec = max.subtract(min);
            const maxDim = Math.max(sizeVec.x, sizeVec.y, sizeVec.z, 0.001);
            const targetDiameter = SKYBOX_SIZE;
            const scale = targetDiameter / maxDim;
            const center = min.add(max).scale(0.5);
            container.scaling = new Vector3(scale, scale, scale);
            container.position = center.scale(-scale);
          }
        })
        .catch(() => {
          // Ignore network/load errors gracefully without breaking gallery rendering
        });
    }

    return root;
  }

  // Image skybox (4:3 horizontal cross or 2:1 equirectangular)
  const skybox = createHorizontalCrossSkyboxMesh('gallery_skybox', SKYBOX_SIZE, scene);
  skybox.infiniteDistance = true;
  skybox.isPickable = false;
  skybox.checkCollisions = false;
  skybox.applyFog = false;
  skybox.rotation.y = ((config.skyboxRotationDeg ?? 0) * Math.PI) / 180;

  const mat = new PBRMaterial('pbr_gallery_skybox', scene);
  mat.unlit = true;
  mat.backFaceCulling = false;
  mat.albedoColor = Color3.White();
  mat.roughness = 1;
  mat.metallic = 0;
  skybox.material = mat;

  if (hasWebGL) {
    const tex = new Texture(source.url, scene, true, true, Texture.TRILINEAR_SAMPLINGMODE);
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    mat.albedoTexture = tex;

    tex.onLoadObservable.addOnce(() => {
      if (scene.isDisposed || skybox.isDisposed()) return;
      const sz = tex.getSize();
      if (detectSkyboxLayout(sz.width, sz.height) === 'equirectangular') {
        const sphere = MeshBuilder.CreateSphere(
          'gallery_skybox_sphere_tmp',
          { diameter: SKYBOX_SIZE, segments: 32, sideOrientation: Mesh.BACKSIDE },
          scene,
        );
        const vd = VertexData.ExtractFromMesh(sphere);
        vd.applyToMesh(skybox, false);
        sphere.dispose();
        tex.wrapU = Texture.WRAP_ADDRESSMODE;
        tex.wrapV = Texture.CLAMP_ADDRESSMODE;
      }
    });
  }

  return skybox;
}
