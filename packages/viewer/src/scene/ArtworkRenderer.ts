import {
  AbstractMesh,
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  SceneLoader,
  SpotLight,
  Texture,
  TransformNode,
  Vector3,
  VertexData,
  VideoTexture,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import type { ArtworkTitleTextConfig } from '@art-gallery/shared';
import type { ResolvedPlacement } from '../types.js';
import { buildProceduralFrame } from './FrameBuilder.js';
import { buildProceduralPedestal } from './PedestalBuilder.js';
import { computeArtworkAnisotropy } from './renderQuality.js';
import { buildArtworkTitleTextMesh } from './TextMeshBuilder.js';

const artworkMaterialCache = new WeakMap<Scene, Map<string, PBRMaterial>>();

function getSharedArtworkMaterial(
  scene: Scene,
  key: string,
  factory: () => PBRMaterial,
): PBRMaterial {
  let cache = artworkMaterialCache.get(scene);
  if (!cache) {
    cache = new Map();
    artworkMaterialCache.set(scene, cache);
  }
  let mat = cache.get(key);
  if (!mat) {
    mat = factory();
    cache.set(key, mat);
  }
  return mat;
}

function createDemoArtTexture(
  name: string,
  title: string,
  palette: [string, string, string],
  scene: Scene,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 1024, height: 1024 }, scene, true);
  const ctx = tex.getContext();
  const [c1, c2, c3] = palette;

  const grad = ctx.createLinearGradient(0, 0, 1024, 1024);
  grad.addColorStop(0, c1);
  grad.addColorStop(0.55, c2);
  grad.addColorStop(1, c3);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  // Geometric abstract composition
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.arc(360, 420, 260, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(17,17,17,0.22)';
  ctx.fillRect(480, 240, 340, 520);

  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 10;
  ctx.strokeRect(110, 110, 804, 804);

  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = 'bold 42px Georgia, serif';
  ctx.fillText(title, 150, 860);

  tex.update();
  return tex;
}

export interface StreamablePaintingHandle {
  placementId: string;
  mesh: Mesh;
  material: PBRMaterial;
  highResUrl: string;
  thumbnailUrl: string | null;
}

export interface RenderPlacementOptions {
  /** Renders a soft ambient-occlusion contact shadow on the wall behind paintings. Default: true */
  renderWallShadow?: boolean;
  /** Optional API base URL for resolving custom PBR texture assets on frames. */
  apiBase?: string;
  /** Optional exhibition-level 3D wall/pedestal/floor title text configuration. */
  artworkTitleText?: ArtworkTitleTextConfig | null;
  /** When true, defers full-resolution painting texture loading to ArtworkStreamManager. */
  deferTextureLoad?: boolean;
  /** Invoked when a streamable painting surface is created. */
  onStreamablePainting?: (handle: StreamablePaintingHandle) => void;
}

interface RoundedPoint2D {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

/**
 * Generates counter-clockwise 2D perimeter points and outward normals for a rounded rectangle.
 */
function buildRoundedRectPoints(width: number, height: number, radius: number, segmentsPerCorner = 6): RoundedPoint2D[] {
  const hw = width / 2;
  const hh = height / 2;
  const r = Math.min(Math.max(radius, 0), hw - 0.0005, hh - 0.0005);

  const corners: Array<{ cx: number; cy: number; startAngle: number; endAngle: number }> = [
    { cx: hw - r, cy: hh - r, startAngle: 0, endAngle: Math.PI / 2 },
    { cx: -hw + r, cy: hh - r, startAngle: Math.PI / 2, endAngle: Math.PI },
    { cx: -hw + r, cy: -hh + r, startAngle: Math.PI, endAngle: (Math.PI * 3) / 2 },
    { cx: hw - r, cy: -hh + r, startAngle: (Math.PI * 3) / 2, endAngle: Math.PI * 2 },
  ];

  const pts: RoundedPoint2D[] = [];
  for (const c of corners) {
    for (let s = 0; s <= segmentsPerCorner; s++) {
      const angle = c.startAngle + ((c.endAngle - c.startAngle) * s) / segmentsPerCorner;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      pts.push({
        x: c.cx + r * cos,
        y: c.cy + r * sin,
        nx: cos,
        ny: sin,
      });
    }
  }
  return pts;
}

function createRoundedCanvasBacking(
  name: string,
  width: number,
  height: number,
  depth: number,
  radius: number,
  scene: Scene,
): Mesh {
  const hd = depth / 2;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  if (radius <= 0.0002) {
    const hw = width / 2;
    const hh = height / 2;

    // 1. Four flat-shaded side faces (no +Z front cap so canvasFront never z-fights at distance)
    const sides: Array<{ x0: number; y0: number; x1: number; y1: number; nx: number; ny: number }> = [
      { x0: hw, y0: -hh, x1: hw, y1: hh, nx: 1, ny: 0 },
      { x0: hw, y0: hh, x1: -hw, y1: hh, nx: 0, ny: 1 },
      { x0: -hw, y0: hh, x1: -hw, y1: -hh, nx: -1, ny: 0 },
      { x0: -hw, y0: -hh, x1: hw, y1: -hh, nx: 0, ny: -1 },
    ];
    for (const s of sides) {
      const base = positions.length / 3;
      positions.push(
        s.x0, s.y0, -hd,
        s.x0, s.y0, hd,
        s.x1, s.y1, -hd,
        s.x1, s.y1, hd,
      );
      normals.push(
        s.nx, s.ny, 0,
        s.nx, s.ny, 0,
        s.nx, s.ny, 0,
        s.nx, s.ny, 0,
      );
      uvs.push(0, 0, 0, 1, 1, 0, 1, 1);
      indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    }

    // 2. Back cap (-Z)
    const backBase = positions.length / 3;
    positions.push(
      hw, -hh, -hd,
      hw, hh, -hd,
      -hw, hh, -hd,
      -hw, -hh, -hd,
    );
    normals.push(
      0, 0, -1,
      0, 0, -1,
      0, 0, -1,
      0, 0, -1,
    );
    uvs.push(1, 0, 1, 1, 0, 1, 0, 0);
    indices.push(backBase, backBase + 1, backBase + 2, backBase, backBase + 2, backBase + 3);

    const mesh = new Mesh(name, scene);
    const vd = new VertexData();
    vd.positions = positions;
    vd.normals = normals;
    vd.uvs = uvs;
    vd.indices = indices;
    vd.applyToMesh(mesh);
    return mesh;
  }

  const pts = buildRoundedRectPoints(width, height, radius, 6);
  const n = pts.length;

  // 1. Side ribbon (smooth normals around rounded corners; no +Z front cap so canvasFront never z-fights)
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const u = i / n;
    positions.push(p.x, p.y, -hd, p.x, p.y, hd);
    normals.push(p.nx, p.ny, 0, p.nx, p.ny, 0);
    uvs.push(u, 0, u, 1);
  }
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const b0 = i * 2;
    const f0 = i * 2 + 1;
    const b1 = next * 2;
    const f1 = next * 2 + 1;
    indices.push(b0, f0, b1, b1, f0, f1);
  }

  // 2. Back cap (-Z)
  const backCenterIdx = positions.length / 3;
  positions.push(0, 0, -hd);
  normals.push(0, 0, -1);
  uvs.push(0.5, 0.5);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    positions.push(p.x, p.y, -hd);
    normals.push(0, 0, -1);
    uvs.push((p.x + width / 2) / width, (p.y + height / 2) / height);
  }
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    indices.push(backCenterIdx, backCenterIdx + 1 + i, backCenterIdx + 1 + next);
  }

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.applyToMesh(mesh);
  return mesh;
}

function createRoundedCanvasFront(
  name: string,
  width: number,
  height: number,
  radius: number,
  scene: Scene,
): Mesh {
  if (radius <= 0.0002) {
    return MeshBuilder.CreatePlane(name, { width, height }, scene);
  }

  const pts = buildRoundedRectPoints(width, height, radius, 6);
  const n = pts.length;

  const positions: number[] = [0, 0, 0];
  const normals: number[] = [0, 0, -1];
  const uvs: number[] = [0.5, 0.5];
  const indices: number[] = [];

  for (let i = 0; i < n; i++) {
    const p = pts[i];
    positions.push(p.x, p.y, 0);
    normals.push(0, 0, -1);
    uvs.push((p.x + width / 2) / width, (p.y + height / 2) / height);
  }
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    indices.push(0, 1 + i, 1 + next);
  }

  const mesh = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.applyToMesh(mesh);
  return mesh;
}

function createWallContactShadow(
  name: string,
  outerWidth: number,
  outerHeight: number,
  outerDepth: number,
  scene: Scene,
): ReturnType<typeof MeshBuilder.CreatePlane> {
  const spread = Math.min(Math.max(outerDepth * 2.8, 0.065), 0.16);
  const shadowW = outerWidth + spread * 2;
  const shadowH = outerHeight + spread * 2;

  const plane = MeshBuilder.CreatePlane(name, { width: shadowW, height: shadowH }, scene);
  plane.position = new Vector3(0.012, -Math.min(outerDepth * 0.65, 0.032), 0.0025);
  plane.rotation.y = Math.PI;
  plane.isPickable = false;
  plane.checkCollisions = false;

  const mat = new PBRMaterial(`${name}_mat`, scene);
  mat.albedoColor = Color3.White();
  mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  mat.disableDepthWrite = true;
  mat.zOffset = -1;
  mat.unlit = true;
  mat.roughness = 1;
  mat.metallic = 0;

  if (typeof document !== 'undefined' || typeof OffscreenCanvas !== 'undefined') {
    // 128x128 without mipmaps = 64 KB VRAM per painting (21x smaller than 512x512 + mipmaps)
    // while preserving the exact per-artwork aspect ratio so the shadow always extends outside the frame.
    const texSize = 128;
    const tex = new DynamicTexture(`${name}_tex`, { width: texSize, height: texSize }, scene, false);
    tex.hasAlpha = true;
    const ctx = tex.getContext();
    if (ctx) {
      ctx.clearRect(0, 0, texSize, texSize);
      const padX = Math.max(4, Math.round((spread / shadowW) * texSize));
      const padY = Math.max(4, Math.round((spread / shadowH) * texSize));
      const rectW = texSize - padX * 2;
      const rectH = texSize - padY * 2;
      const blurPx = Math.max(3, Math.round(Math.min(padX, padY) * 0.65));
      const ambientAlpha = Math.min(0.46, 0.28 + outerDepth * 3.2);
      const contactAlpha = Math.min(0.55, 0.34 + outerDepth * 3.5);

      // Pass 1: Soft directional museum spotlight drop shadow
      ctx.save();
      ctx.shadowColor = `rgba(0, 0, 0, ${ambientAlpha.toFixed(2)})`;
      ctx.shadowBlur = blurPx;
      ctx.shadowOffsetX = Math.max(1, Math.round(blurPx * 0.18));
      ctx.shadowOffsetY = Math.max(1, Math.round(blurPx * 0.35));
      ctx.fillStyle = `rgba(0, 0, 0, ${(ambientAlpha * 0.85).toFixed(2)})`;
      ctx.fillRect(padX, padY, rectW, rectH);
      ctx.restore();

      // Pass 2: Tight ambient-occlusion crease right along the canvas/frame edge
      ctx.save();
      ctx.shadowColor = `rgba(0, 0, 0, ${contactAlpha.toFixed(2)})`;
      ctx.shadowBlur = Math.max(2, Math.round(blurPx * 0.32));
      ctx.shadowOffsetX = 1;
      ctx.shadowOffsetY = 1;
      ctx.fillStyle = `rgba(0, 0, 0, ${(contactAlpha * 0.9).toFixed(2)})`;
      ctx.fillRect(padX, padY, rectW, rectH);
      ctx.restore();

      tex.update();
    }
    mat.albedoTexture = tex;
    mat.useAlphaFromAlbedoTexture = true;
  } else {
    mat.albedoColor = Color3.Black();
    mat.alpha = 0.28;
  }

  plane.material = mat;

  return plane;
}

export async function renderPlacementInScene(
  placement: ResolvedPlacement,
  scene: Scene,
  _onSelect?: (placement: ResolvedPlacement) => void,
  options: RenderPlacementOptions = {},
): Promise<TransformNode> {
  const root = new TransformNode(`placement_${placement.id}`, scene);
  root.position = new Vector3(placement.position.x, placement.position.y, placement.position.z);
  root.rotation = new Vector3(placement.rotation.x, placement.rotation.y, placement.rotation.z);

  const { artwork } = placement;
  const scaleOverride = placement.scaleOverride || 1;

  if (artwork.kind === 'painting' || artwork.kind === 'video') {
    root.scaling.setAll(scaleOverride);
    const w = artwork.widthCm / 100;
    const h = artwork.heightCm / 100;
    const d = Math.max(artwork.depthCm / 100, 0.015);
    const cornerRadiusM = Math.max(0, (artwork.cornerRadiusMm ?? 3) / 1000);
    const zOffset = placement.frame?.matboardWidthCm ? 0.008 : 0.004;
    const frameBorderM =
      placement.frame && placement.frame.type === 'procedural'
        ? Math.max(0.002, placement.frame.profileWidthCm / 100) +
          Math.max(0, placement.frame.matboardWidthCm / 100) +
          Math.max(0, (placement.frame.paddingCm ?? 0) / 100)
        : 0;

    // Soft contact shadow on the wall behind the canvas/frame so depth/relief reads clearly
    if (options.renderWallShadow !== false) {
      const frameExtra = frameBorderM * 2;
      const outerD =
        placement.frame && placement.frame.type === 'procedural'
          ? Math.max(d, placement.frame.profileDepthCm / 100)
          : d;
      const wallShadow = createWallContactShadow(
        `artwork_shadow_${artwork.id}`,
        w + frameExtra,
        h + frameExtra,
        outerD,
        scene,
      );
      wallShadow.parent = root;
    }

    // Stretcher backing box for physical 3D depth, rounded corners, and customizable canvas edge color
    const canvasBacking = createRoundedCanvasBacking(
      `artwork_backing_${artwork.id}`,
      w,
      h,
      d,
      cornerRadiusM,
      scene,
    );
    canvasBacking.position.z = d / 2 + zOffset;
    canvasBacking.receiveShadows = true;
    canvasBacking.parent = root;

    const canvasHex = (artwork.canvasColor || '#e6e2d8').toLowerCase();
    const backingMat = getSharedArtworkMaterial(scene, `backing:${canvasHex}`, () => {
      const mat = new PBRMaterial(`artwork_backing_mat_${canvasHex}`, scene);
      mat.albedoColor = Color3.FromHexString(canvasHex);
      mat.roughness = 0.88;
      mat.metallic = 0;
      return mat;
    });
    canvasBacking.material = backingMat;

    // Front artwork surface sits flush with the open-front backing rim facing +Z (rotation.y = Math.PI)
    const canvasFront = createRoundedCanvasFront(
      `artwork_${artwork.id}`,
      w,
      h,
      cornerRadiusM,
      scene,
    );
    canvasFront.position.z = d + zOffset;
    canvasFront.rotation.y = Math.PI;
    canvasFront.parent = root;

    const artMat = new PBRMaterial(`artwork_mat_${artwork.id}`, scene);
    artMat.albedoColor = Color3.White();
    artMat.roughness = 0.62;
    artMat.metallic = 0;

    if (artwork.kind === 'video' && artwork.primaryAssetUrl && typeof document !== 'undefined') {
      const videoTex = new VideoTexture(
        `video_tex_${artwork.id}`,
        artwork.primaryAssetUrl,
        scene,
        false,
        false,
        VideoTexture.TRILINEAR_SAMPLINGMODE,
        {
          autoPlay: true,
          loop: true,
          muted: true,
          autoUpdateTexture: true,
        },
      );
      artMat.albedoTexture = videoTex;
      artMat.emissiveTexture = videoTex;
      artMat.emissiveColor = Color3.White();
      artMat.emissiveIntensity = 0.85;
      artMat.roughness = 0.28;
    } else if (artwork.primaryAssetUrl && artwork.kind === 'painting') {
      if (options.deferTextureLoad) {
        artMat.albedoColor = Color3.FromHexString(artwork.canvasColor || '#e8e4dc');
        options.onStreamablePainting?.({
          placementId: placement.id,
          mesh: canvasFront,
          material: artMat,
          highResUrl: artwork.primaryAssetUrl,
          thumbnailUrl: artwork.thumbnailUrl ?? null,
        });
      } else {
        const tex = new Texture(
          artwork.primaryAssetUrl,
          scene,
          false,
          true,
          Texture.TRILINEAR_SAMPLINGMODE,
        );
        const maxAniso = scene.getEngine().getCaps().maxAnisotropy ?? 4;
        tex.anisotropicFilteringLevel = computeArtworkAnisotropy(maxAniso);
        artMat.albedoTexture = tex;
      }
    } else {
      artMat.albedoTexture = createDemoArtTexture(
        `demo_tex_${artwork.id}`,
        artwork.title,
        artwork.demoPalette ?? ['#1e3a5f', '#c86d51', '#f2d0a4'],
        scene,
      );
    }
    canvasFront.material = artMat;

    if (placement.frame && placement.frame.type === 'procedural') {
      const frameNode = buildProceduralFrame(
        `frame_${placement.id}`,
        w,
        h,
        placement.frame,
        scene,
        options.apiBase ?? '',
      );
      frameNode.parent = root;
    }

    // Subtle red dot indicator next to sold artworks (museum convention)
    if (artwork.saleStatus === 'sold') {
      const dot = MeshBuilder.CreateDisc(`sold_dot_${artwork.id}`, { radius: 0.018 }, scene);
      dot.position = new Vector3(w / 2 + frameBorderM + 0.08, -(h / 2 + frameBorderM) + 0.04, 0.005);
      dot.rotation.y = Math.PI;
      const dotMat = getSharedArtworkMaterial(scene, 'sold_dot_mat', () => {
        const mat = new PBRMaterial('sold_dot_shared_mat', scene);
        mat.albedoColor = Color3.FromHexString('#dc2626');
        mat.emissiveColor = Color3.FromHexString('#991b1b');
        mat.roughness = 0.4;
        mat.metallic = 0;
        return mat;
      });
      dot.material = dotMat;
      dot.parent = root;
    }

    // Optional 3D wall title text below the painting/video
    if (options.artworkTitleText?.enabled && artwork.title) {
      const sizeM = Math.max(0.01, options.artworkTitleText.sizeCm / 100);
      const marginY = Math.max(0.06, sizeM * 0.85);
      const titleNode = buildArtworkTitleTextMesh(
        `artwork_title_text_${placement.id}`,
        {
          title: artwork.title,
          config: options.artworkTitleText,
          referenceWidthMeters: w + frameBorderM * 2,
          surface: 'wall',
          position: {
            y: -(h / 2 + frameBorderM) - marginY - sizeM / 2,
            z: 0.004,
          },
        },
        scene,
      );
      titleNode.parent = root;
    }
  } else {
    // Sculpture (optionally mounted on a pedestal)
    let baseOffsetY = 0;
    if (placement.placementType === 'pedestal' && placement.pedestal) {
      const pedMesh = buildProceduralPedestal(`pedestal_${placement.id}`, placement.pedestal, scene);
      pedMesh.parent = root;
      baseOffsetY = placement.pedestal.heightCm / 100;
    }

    // Pivot anchored on floor or pedestal top so scaleOverride scales ONLY the sculpture, never the pedestal
    const sculpturePivot = new TransformNode(`sculpture_pivot_${placement.id}`, scene);
    sculpturePivot.position.y = baseOffsetY;
    sculpturePivot.scaling.setAll(scaleOverride);
    sculpturePivot.parent = root;

    const targetWidth = artwork.widthCm / 100;
    const targetHeight = artwork.heightCm / 100;
    const targetDepth = artwork.depthCm / 100;

    if (artwork.primaryAssetUrl) {
      try {
        const result = await SceneLoader.ImportMeshAsync('', '', artwork.primaryAssetUrl, scene);
        const container = new TransformNode(`sculpture_${artwork.id}`, scene);
        for (const m of result.meshes) {
          if (!m.parent) m.parent = container;
        }
        container.computeWorldMatrix(true);

        const bounds = measureImportedSculptureBounds(result.meshes);
        if (bounds) {
          const norm = computeSculptureNormalization(
            bounds,
            { width: targetWidth, height: targetHeight, depth: targetDepth },
            0,
          );
          container.scaling.setAll(norm.scale);
          container.position.set(norm.offsetX, norm.offsetY, norm.offsetZ);
        }
        container.parent = sculpturePivot;
      } catch {
        // Fallback sculpture mesh if asset fails to load
        const fallback = createDemoSculptureMesh(`sculpture_${artwork.id}`, targetHeight, 0, scene);
        fallback.parent = sculpturePivot;
      }
    } else {
      const demoMesh = createDemoSculptureMesh(`sculpture_${artwork.id}`, targetHeight, 0, scene);
      demoMesh.parent = sculpturePivot;
    }

    // Optional 3D title text on pedestal front face OR flat on the floor in front of the sculpture
    if (options.artworkTitleText?.enabled && artwork.title) {
      const sizeM = Math.max(0.01, options.artworkTitleText.sizeCm / 100);
      if (placement.placementType === 'pedestal' && placement.pedestal) {
        const pedW = placement.pedestal.widthCm / 100;
        const pedD = placement.pedestal.depthCm / 100;
        const pedH = placement.pedestal.heightCm / 100;
        const titleNode = buildArtworkTitleTextMesh(
          `artwork_title_text_${placement.id}`,
          {
            title: artwork.title,
            config: options.artworkTitleText,
            referenceWidthMeters: pedW * 0.9,
            surface: 'pedestal',
            position: {
              y: Math.max(sizeM, pedH - Math.max(0.12, sizeM * 1.4)),
              z: pedD / 2 + 0.004,
            },
          },
          scene,
        );
        titleNode.parent = root;
      } else {
        const scW = Math.max(0.3, (artwork.widthCm / 100) * scaleOverride);
        const scD = Math.max(0.3, (artwork.depthCm / 100) * scaleOverride);
        const titleNode = buildArtworkTitleTextMesh(
          `artwork_title_text_${placement.id}`,
          {
            title: artwork.title,
            config: options.artworkTitleText,
            referenceWidthMeters: scW,
            surface: 'floor',
            position: {
              y: 0.004,
              z: scD / 2 + Math.max(0.16, sizeM * 1.6),
            },
          },
          scene,
        );
        titleNode.parent = root;
      }
    }
  }

  // Optional artwork spotlight
  if (placement.spotlightConfig?.enabled) {
    const spot = new SpotLight(
      `spot_${placement.id}`,
      new Vector3(0, 1.4, 1.4),
      new Vector3(0, -0.7, -0.7).normalize(),
      (placement.spotlightConfig.angleDeg * Math.PI) / 180,
      2,
      scene,
    );
    spot.intensity = placement.spotlightConfig.intensity;
    spot.diffuse = Color3.FromHexString(placement.spotlightConfig.colorHex);
    spot.parent = root;
  }

  // Tag all physical child meshes for reliable picking and FPS camera collisions
  for (const childMesh of root.getChildMeshes()) {
    const isHelper =
      childMesh.name.includes('_glass') ||
      childMesh.name.startsWith('sold_dot_') ||
      childMesh.name.startsWith('artwork_shadow_') ||
      childMesh.name.startsWith('artwork_title_text_');
    if (isHelper) continue;
    childMesh.isPickable = true;
    childMesh.checkCollisions = true;
    childMesh.metadata = { ...(childMesh.metadata ?? {}), placementId: placement.id };
  }

  return root;
}

export interface SculptureBounds {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface SculptureNormalization {
  scale: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
}

/**
 * Computes a uniform scale factor and grounding/centering offsets so an imported
 * 3D sculpture matches its configured height (or fallback width/depth) and rests
 * centered at `baseOffsetY` (floor or pedestal top).
 */
export function computeSculptureNormalization(
  bounds: SculptureBounds,
  targetDimsMeters: { width: number; height: number; depth: number },
  baseOffsetY: number,
): SculptureNormalization {
  const rawW = bounds.maxX - bounds.minX;
  const rawH = bounds.maxY - bounds.minY;
  const rawD = bounds.maxZ - bounds.minZ;

  let scale = 1;
  if (Number.isFinite(targetDimsMeters.height) && targetDimsMeters.height > 0 && rawH > 1e-4) {
    scale = targetDimsMeters.height / rawH;
  } else if (Number.isFinite(targetDimsMeters.width) && targetDimsMeters.width > 0 && rawW > 1e-4) {
    scale = targetDimsMeters.width / rawW;
  } else if (Number.isFinite(targetDimsMeters.depth) && targetDimsMeters.depth > 0 && rawD > 1e-4) {
    scale = targetDimsMeters.depth / rawD;
  }

  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerZ = (bounds.minZ + bounds.maxZ) / 2;

  return {
    scale,
    offsetX: -centerX * scale,
    offsetY: baseOffsetY - bounds.minY * scale,
    offsetZ: -centerZ * scale,
  };
}

function measureImportedSculptureBounds(meshes: AbstractMesh[]): SculptureBounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let found = false;

  for (const m of meshes) {
    if (m.getTotalVertices() <= 0) continue;
    m.computeWorldMatrix(true);
    const bb = m.getBoundingInfo()?.boundingBox;
    if (!bb) continue;
    const min = bb.minimumWorld;
    const max = bb.maximumWorld;
    if (
      !Number.isFinite(min.x) ||
      !Number.isFinite(min.y) ||
      !Number.isFinite(min.z) ||
      !Number.isFinite(max.x) ||
      !Number.isFinite(max.y) ||
      !Number.isFinite(max.z)
    ) {
      continue;
    }
    minX = Math.min(minX, min.x);
    minY = Math.min(minY, min.y);
    minZ = Math.min(minZ, min.z);
    maxX = Math.max(maxX, max.x);
    maxY = Math.max(maxY, max.y);
    maxZ = Math.max(maxZ, max.z);
    found = true;
  }

  return found ? { minX, minY, minZ, maxX, maxY, maxZ } : null;
}

function createDemoSculptureMesh(name: string, targetHeight: number, baseOffsetY: number, scene: Scene) {
  const knot = MeshBuilder.CreateTorusKnot(
    name,
    { radius: targetHeight * 0.28, tube: targetHeight * 0.09, radialSegments: 96, tubularSegments: 24 },
    scene,
  );
  knot.position.y = baseOffsetY + targetHeight * 0.5;
  const bronzeMat = new PBRMaterial(`${name}_mat`, scene);
  bronzeMat.albedoColor = Color3.FromHexString('#9a7b4f');
  bronzeMat.metallic = 0.85;
  bronzeMat.roughness = 0.28;
  knot.material = bronzeMat;
  return knot;
}
