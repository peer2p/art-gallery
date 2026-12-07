import {
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  TransformNode,
  Vector3,
  type IFontData,
  type Nullable,
} from '@babylonjs/core';
import earcut from 'earcut';
import type { ArtworkTitleTextAlign, ArtworkTitleTextConfig, MaterialConfig } from '@art-gallery/shared';
import type { DecorationSpec } from '../types.js';
import { isMobileOrIosBrowser } from './ArtworkStreamManager.js';
import { createPbrMaterial } from './procedural/PbrMaterialFactory.js';

const titleTextMaterialCache = new WeakMap<Scene, Map<string, PBRMaterial>>();
import droidSansBoldFont from '../assets/fonts/Droid_Sans_Bold.json';
import droidSansRegularFont from '../assets/fonts/Droid_Sans_Regular.json';
import kenneyFutureFont from '../assets/fonts/Kenney_Future_Regular.json';

export interface TextMeshFontOption {
  id: string;
  name: string;
}

export const TEXT_MESH_FONT_OPTIONS: TextMeshFontOption[] = [
  { id: 'droid_sans_regular', name: 'Droid Sans Regular' },
  { id: 'droid_sans_bold', name: 'Droid Sans Bold' },
  { id: 'kenney_future', name: 'Kenney Future' },
];

const BUNDLED_FONTS: Record<string, IFontData> = {
  droid_sans_regular: droidSansRegularFont as unknown as IFontData,
  droid_sans_bold: droidSansBoldFont as unknown as IFontData,
  kenney_future: kenneyFutureFont as unknown as IFontData,
};

export function resolveTextMeshFontData(fontId?: string | null): IFontData {
  if (!fontId) return BUNDLED_FONTS.droid_sans_regular;
  const key = fontId.trim().toLowerCase();
  return BUNDLED_FONTS[key] ?? BUNDLED_FONTS.droid_sans_regular;
}

export interface BuildTextMeshOptions {
  surfaceNormal?: { x: number; y: number; z: number } | null;
  apiBase?: string;
}

function buildSingleLineMesh(
  name: string,
  line: string,
  fontData: IFontData,
  size: number,
  depth: number,
  resolution: number,
  scene: Scene,
): Mesh {
  let mesh: Nullable<Mesh> = null;
  try {
    mesh = MeshBuilder.CreateText(
      name,
      line,
      fontData,
      {
        size,
        resolution,
        depth,
        sideOrientation: Mesh.DOUBLESIDE,
      },
      scene,
      earcut,
    );
  } catch {
    mesh = null;
  }

  if (!mesh || mesh.getTotalVertices() === 0) {
    mesh?.dispose();
    mesh = MeshBuilder.CreateBox(
      name,
      {
        width: Math.max(0.25, line.length * size * 0.52),
        height: size,
        depth,
      },
      scene,
    );
  }

  // Center horizontally on X and align Z back face to 0 so text extrudes cleanly forward from the wall
  mesh.computeWorldMatrix(true);
  mesh.refreshBoundingInfo();
  const bb = mesh.getBoundingInfo().boundingBox;
  const centerX = bb.center.x;
  const centerY = bb.center.y;
  const minZ = bb.minimum.z;

  const positions = mesh.getVerticesData('position');
  if (positions) {
    const updated = new Float32Array(positions.length);
    for (let i = 0; i < positions.length; i += 3) {
      updated[i] = positions[i] - centerX;
      updated[i + 1] = positions[i + 1] - centerY;
      updated[i + 2] = positions[i + 2] - minZ;
    }
    mesh.updateVerticesData('position', updated);
    mesh.refreshBoundingInfo();
  }

  return mesh;
}

export function buildTextMeshDecoration(
  name: string,
  decoration: DecorationSpec,
  position: { x: number; y: number; z: number },
  rotationYRad: number,
  finalScale: number,
  scene: Scene,
  options?: BuildTextMeshOptions,
): TransformNode {
  const holder = new TransformNode(name, scene);
  const rawText = (decoration.textContent ?? decoration.name ?? 'Gallery').trim() || 'Gallery';
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const effectiveLines = lines.length > 0 ? lines : ['Gallery'];

  const size = Math.max(0.05, Math.min(10, Number(decoration.textSize ?? 0.45))) * finalScale;
  const depth = Math.max(0.005, Math.min(2, Number(decoration.textDepth ?? 0.06))) * finalScale;
  const resolution = Math.max(1, Math.min(32, Math.round(Number(decoration.textResolution ?? 8))));
  const fontData = resolveTextMeshFontData(decoration.textFont);

  const matConfig: MaterialConfig = {
    albedoColor: '#1f1f24',
    roughness: 0.38,
    metallic: 0.15,
    uvScale: 1,
    ...(decoration.materialConfig ?? {}),
  };
  const material = createPbrMaterial(`${name}_mat`, matConfig, scene, options?.apiBase ?? '');

  const lineSpacing = size * 1.3;
  const totalHeight = (effectiveLines.length - 1) * lineSpacing;

  for (let i = 0; i < effectiveLines.length; i++) {
    const lineMesh = buildSingleLineMesh(
      `${name}_line_${i}`,
      effectiveLines[i],
      fontData,
      size,
      depth,
      resolution,
      scene,
    );
    lineMesh.position.y = totalHeight / 2 - i * lineSpacing;
    lineMesh.material = material;
    lineMesh.parent = holder;
  }

  const pos = new Vector3(position.x, position.y, position.z);
  const n = options?.surfaceNormal;
  const normal =
    n && (n.x !== 0 || n.y !== 0 || n.z !== 0)
      ? new Vector3(n.x, n.y, n.z).normalize()
      : new Vector3(Math.sin(rotationYRad), 0, Math.cos(rotationYRad)).normalize();

  // Place slightly proud of the surface so back face never z-fights with wall
  holder.position = pos.add(normal.scale(0.004));

  const upRef = Math.abs(Vector3.Dot(normal, Vector3.Up())) > 0.98 ? Vector3.Forward() : Vector3.Up();
  const forward = normal.scale(-1);
  const right = Vector3.Cross(upRef, forward).normalize();
  const trueUp = Vector3.Cross(forward, right).normalize();
  const baseQ = Quaternion.RotationQuaternionFromAxis(right, trueUp, forward);
  const spinQ = Quaternion.RotationAxis(normal, rotationYRad);
  holder.rotationQuaternion = spinQ.multiply(baseQ);

  return holder;
}

/**
 * Computes the local X offset in an artwork's coordinate frame (where +Z faces the viewer,
 * +X is the viewer's left, and -X is the viewer's right).
 */
export function computeTitleHorizontalOffsetX(
  align: ArtworkTitleTextAlign,
  referenceWidthMeters: number,
  textWidthMeters: number,
): number {
  if (align === 'left') {
    return referenceWidthMeters / 2 - textWidthMeters / 2;
  }
  if (align === 'right') {
    return -(referenceWidthMeters / 2 - textWidthMeters / 2);
  }
  return 0;
}

export interface BuildArtworkTitleTextOptions {
  title: string;
  config: ArtworkTitleTextConfig;
  referenceWidthMeters: number;
  surface: 'wall' | 'pedestal' | 'floor';
  position: { y: number; z: number };
}

/**
 * Builds a 3D extruded title text mesh positioned beneath an artwork:
 * - wall: flush on the wall beneath a painting/video (+Z facing viewer)
 * - pedestal: flush on the front face of the pedestal (+Z facing viewer)
 * - floor: flat on the floor in front of a free-standing sculpture (+Y facing up, reading upright from +Z)
 */
export function buildArtworkTitleTextMesh(
  name: string,
  options: BuildArtworkTitleTextOptions,
  scene: Scene,
): TransformNode {
  const holder = new TransformNode(name, scene);
  const text = options.title.trim();
  if (!text) return holder;

  const size = Math.max(0.01, Math.min(1, options.config.sizeCm / 100));
  const depth = Math.max(0.001, Math.min(0.2, options.config.depthCm / 100));
  const rawResolution = Math.max(1, Math.min(32, Math.round(options.config.resolution)));
  const resolution = isMobileOrIosBrowser() ? Math.min(rawResolution, 4) : rawResolution;
  const fontData = resolveTextMeshFontData(options.config.font);

  const mesh = buildSingleLineMesh(`${name}_mesh`, text, fontData, size, depth, resolution, scene);
  mesh.computeWorldMatrix(true);
  mesh.refreshBoundingInfo();
  const bb = mesh.getBoundingInfo().boundingBox;
  const textWidth = Math.max(0, bb.maximum.x - bb.minimum.x);

  const colorKey = (options.config.color || '#222226').toLowerCase();
  let matCache = titleTextMaterialCache.get(scene);
  if (!matCache) {
    matCache = new Map();
    titleTextMaterialCache.set(scene, matCache);
  }
  let mat = matCache.get(colorKey);
  if (!mat) {
    mat = createPbrMaterial(
      `artwork_title_text_mat_${colorKey}`,
      {
        albedoColor: colorKey,
        roughness: 0.42,
        metallic: 0.08,
        uvScale: 1,
      },
      scene,
    );
    matCache.set(colorKey, mat);
  }
  mesh.material = mat;
  mesh.parent = holder;

  const offsetX = computeTitleHorizontalOffsetX(
    options.config.horizontalAlign ?? 'left',
    options.referenceWidthMeters,
    textWidth,
  );

  holder.position = new Vector3(offsetX, options.position.y, options.position.z);

  if (options.surface === 'floor') {
    const normal = Vector3.Up();
    const forward = normal.scale(-1);
    const upRef = new Vector3(0, 0, -1);
    const right = Vector3.Cross(upRef, forward).normalize();
    const trueUp = Vector3.Cross(forward, right).normalize();
    holder.rotationQuaternion = Quaternion.RotationQuaternionFromAxis(right, trueUp, forward);
  } else {
    const normal = new Vector3(0, 0, 1);
    const forward = normal.scale(-1);
    const upRef = Vector3.Up();
    const right = Vector3.Cross(upRef, forward).normalize();
    const trueUp = Vector3.Cross(forward, right).normalize();
    holder.rotationQuaternion = Quaternion.RotationQuaternionFromAxis(right, trueUp, forward);
  }

  return holder;
}
