import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  Texture,
  TransformNode,
  Vector3,
  VertexData,
} from '@babylonjs/core';
import type { FrameSpec } from '../types.js';
import { createPbrMaterial } from './procedural/PbrMaterialFactory.js';

interface ProfilePoint {
  /** Normalized transverse position across the bar width: 0 = inner edge, 1 = outer edge */
  s: number;
  /** Normalized depth from back of frame (0) to frontmost peak (1) */
  z: number;
}

interface BarOrientation {
  suffix: 'top' | 'right' | 'bottom' | 'left';
  halfLen: number;
  perpHalf: number;
  alongX: number;
  alongY: number;
  outX: number;
  outY: number;
}

/**
 * Returns the closed 2D cross-section profile for each supported frame shape.
 * Points traverse from inner back (0, 0) -> inner front -> sculpted front face -> outer front -> outer back (1, 0).
 */
export function getFrameProfilePoints(shape: FrameSpec['profileShape']): ProfilePoint[] {
  switch (shape) {
    case 'flat':
      return [
        { s: 0, z: 0 },
        { s: 0, z: 0.96 },
        { s: 0.03, z: 1.0 },
        { s: 0.97, z: 1.0 },
        { s: 1.0, z: 0.96 },
        { s: 1.0, z: 0 },
      ];
    case 'beveled':
      return [
        { s: 0, z: 0 },
        { s: 0, z: 0.56 },
        { s: 0.05, z: 0.60 },
        { s: 0.78, z: 1.0 },
        { s: 0.95, z: 1.0 },
        { s: 1.0, z: 0.93 },
        { s: 1.0, z: 0 },
      ];
    case 'shadow_gap':
      return [
        { s: 0, z: 0 },
        { s: 0, z: 0.24 },
        { s: 0.62, z: 0.24 },
        { s: 0.65, z: 0.95 },
        { s: 0.70, z: 1.0 },
        { s: 0.96, z: 1.0 },
        { s: 1.0, z: 0.94 },
        { s: 1.0, z: 0 },
      ];
    case 'ornate':
      // Multi-stepped antique baroque profile:
      // inner rabbet -> beaded pearl ridge -> fillet -> concave metallic cove -> twin groove -> sculpted acanthus crown -> outer rim
      return [
        { s: 0.0, z: 0.0 },
        { s: 0.0, z: 0.42 },
        { s: 0.05, z: 0.48 },
        // Inner pearl / bead trim
        { s: 0.08, z: 0.60 },
        { s: 0.11, z: 0.66 },
        { s: 0.14, z: 0.60 },
        { s: 0.16, z: 0.52 },
        // Inner step fillet
        { s: 0.20, z: 0.56 },
        { s: 0.24, z: 0.64 },
        // Broad sweeping concave cove rising outward
        { s: 0.32, z: 0.61 },
        { s: 0.42, z: 0.64 },
        { s: 0.52, z: 0.73 },
        { s: 0.60, z: 0.85 },
        // Twin ridge separating cove from outer ornament
        { s: 0.63, z: 0.92 },
        { s: 0.66, z: 0.80 },
        { s: 0.68, z: 0.84 },
        // Prominent sculpted acanthus / leaf-scroll ogee crown
        { s: 0.74, z: 0.95 },
        { s: 0.81, z: 1.0 },
        { s: 0.88, z: 0.95 },
        { s: 0.94, z: 0.84 },
        // Crisp outer rim
        { s: 0.97, z: 0.88 },
        { s: 1.0, z: 0.84 },
        { s: 1.0, z: 0.0 },
      ];
  }
}

/**
 * Evaluates the procedural heightfield (0..1) for the baroque ornate relief across
 * bar length `u` (periodic in [0, 1)) and profile cross-section `v` (0 = inner edge, 1 = outer edge).
 */
function sampleOrnateReliefHeight(u: number, v: number): number {
  const uu = ((u % 1) + 1) % 1;

  // Inner beaded pearl trim (v in 0.06..0.16)
  if (v >= 0.06 && v <= 0.16) {
    const vc = (v - 0.11) / 0.05;
    const uPearl = ((uu * 16) % 1) * 2 - 1;
    const r2 = uPearl * uPearl + vc * vc;
    if (r2 < 0.85) {
      return 0.45 + 0.55 * Math.sqrt(Math.max(0, 1 - r2 / 0.85));
    }
    return 0.12;
  }

  // Inner dark recessed groove (v in 0.16..0.24)
  if (v > 0.16 && v < 0.24) {
    const t = (v - 0.16) / 0.08;
    return 0.22 + 0.18 * Math.sin(t * Math.PI);
  }

  // Sweeping metallic cove with subtle hand-gilded brushing (v in 0.24..0.60)
  if (v >= 0.24 && v <= 0.60) {
    const fineBrush = 0.035 * Math.sin(v * Math.PI * 18);
    const subtleGesso = 0.025 * Math.sin(uu * Math.PI * 8 + v * 9) * Math.cos(uu * Math.PI * 4 - v * 5);
    return 0.56 + fineBrush + subtleGesso;
  }

  // Twin separating fillet groove (v in 0.60..0.68)
  if (v > 0.60 && v < 0.68) {
    const t = (v - 0.60) / 0.08;
    return 0.20 + 0.52 * Math.pow(Math.sin(t * Math.PI), 2);
  }

  // Outer baroque acanthus / scalloped leaf-scroll ornament (v in 0.68..0.94)
  if (v >= 0.68 && v <= 0.94) {
    const tu = (uu * 4) % 1;
    const tv = (v - 0.68) / 0.26;
    const au = Math.abs(tu - 0.5) * 2; // 0 at motif center, 1 at motif seam

    // Primary scalloped C/S-scroll arch
    const archV = 0.24 + 0.56 * Math.sin((1 - au) * Math.PI * 0.5);
    const dArch = Math.abs(tv - archV);
    const primaryRidge = Math.exp(-dArch * dArch * 26);

    // Secondary curled leaf volute near motif seams
    const voluteCenterV = 0.42 + 0.22 * Math.cos(au * Math.PI);
    const dVolute = Math.hypot((au - 0.72) * 1.4, tv - voluteCenterV);
    const voluteRidge = Math.exp(-dVolute * dVolute * 18) * 0.55;

    // Radiating scalloped shell ribs
    const lobeEnv = Math.sin(tv * Math.PI);
    const ribs = 0.5 + 0.5 * Math.cos(au * Math.PI * 5 - tv * 2.4);
    const crest = 0.10 + 0.58 * primaryRidge + voluteRidge + 0.22 * lobeEnv * (0.35 + 0.65 * ribs);

    return Math.min(1, Math.max(0, crest));
  }

  // Outer rim bead (v > 0.94)
  if (v > 0.94) {
    const t = (v - 0.94) / 0.06;
    return 0.52 + 0.30 * Math.sin(t * Math.PI);
  }

  return 0.45;
}

interface OrnateReliefTextures {
  normalTexture: DynamicTexture;
  aoTexture: DynamicTexture;
}

const ornateReliefCache = new WeakMap<Scene, OrnateReliefTextures>();
const frameMaterialCache = new WeakMap<Scene, Map<string, PBRMaterial>>();

function getSceneMaterialCache(scene: Scene): Map<string, PBRMaterial> {
  let cache = frameMaterialCache.get(scene);
  if (!cache) {
    cache = new Map();
    frameMaterialCache.set(scene, cache);
  }
  return cache;
}

/**
 * Generates (or retrieves from the per-scene cache) paired tangent-space normal map and
 * cavity ambient occlusion (antique patina) DynamicTextures for ornate frames.
 * Returns null in headless Node/NullEngine environments.
 */
function getOrCreateOrnateReliefTextures(scene: Scene): OrnateReliefTextures | null {
  if (typeof document === 'undefined') return null;
  const cached = ornateReliefCache.get(scene);
  if (cached) return cached;

  const size = 512;
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    // DynamicTexture has invertY = true by default, so canvas top (y = 0) maps to v = 1 (outer edge)
    const v = 1 - y / (size - 1);
    for (let x = 0; x < size; x++) {
      const u = x / size;
      heights[y * size + x] = sampleOrnateReliefHeight(u, v);
    }
  }

  const normalTexture = new DynamicTexture('shared_ornate_normal', { width: size, height: size }, scene, true);
  const nCtx = normalTexture.getContext();
  const nImg = nCtx.getImageData(0, 0, size, size);

  const aoTexture = new DynamicTexture('shared_ornate_ao', { width: size, height: size }, scene, true);
  const aoCtx = aoTexture.getContext();
  const aoImg = aoCtx.getImageData(0, 0, size, size);

  const strength = 5.5;

  for (let y = 0; y < size; y++) {
    const yPrev = Math.max(0, y - 1);
    const yNext = Math.min(size - 1, y + 1);
    for (let x = 0; x < size; x++) {
      const xPrev = (x - 1 + size) % size;
      const xNext = (x + 1) % size;

      const hL = heights[y * size + xPrev];
      const hR = heights[y * size + xNext];
      const hU = heights[yPrev * size + x];
      const hD = heights[yNext * size + x];

      const dhdx = (hR - hL) * strength;
      const dhdy = (hD - hU) * strength;

      const invLen = 1 / Math.hypot(dhdx, dhdy, 1);
      const nx = -dhdx * invLen;
      const ny = dhdy * invLen;
      const nz = invLen;

      const idx = (y * size + x) * 4;
      nImg.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;

      // Cavity patina: dark warm shadow in carved recesses, bright white on raised crests
      const h = heights[y * size + x];
      const aoBase = Math.min(1, Math.max(0.24, 0.24 + Math.pow(h, 0.72) * 0.78));
      aoImg.data[idx] = Math.round(aoBase * 255);
      aoImg.data[idx + 1] = Math.round(Math.max(0, aoBase - 0.03 * (1 - h)) * 255);
      aoImg.data[idx + 2] = Math.round(Math.max(0, aoBase - 0.08 * (1 - h)) * 255);
      aoImg.data[idx + 3] = 255;
    }
  }

  nCtx.putImageData(nImg, 0, 0);
  normalTexture.update();
  normalTexture.wrapU = Texture.WRAP_ADDRESSMODE;
  normalTexture.wrapV = Texture.CLAMP_ADDRESSMODE;

  aoCtx.putImageData(aoImg, 0, 0);
  aoTexture.update();
  aoTexture.wrapU = Texture.WRAP_ADDRESSMODE;
  aoTexture.wrapV = Texture.CLAMP_ADDRESSMODE;

  const result = { normalTexture, aoTexture };
  ornateReliefCache.set(scene, result);
  return result;
}

/**
 * Builds one 45-degree mitered frame bar mesh extruded along a 2D cross-section profile.
 * Invariant: (alongX, alongY, 0) x (outX, outY, 0) = (0, 0, +1), ensuring outward-facing
 * triangles in Babylon.js left-handed coordinates for every segment around the closed loop.
 */
function buildMiteredBarMesh(
  name: string,
  profile: ProfilePoint[],
  barW: number,
  barD: number,
  zBase: number,
  tileLengthMeters: number,
  bar: BarOrientation,
  scene: Scene,
): Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const n = profile.length;
  for (let i = 0; i < n; i++) {
    const p0 = profile[i];
    const p1 = profile[(i + 1) % n];

    const t0 = p0.s * barW;
    const t1 = p1.s * barW;
    const z0 = zBase + p0.z * barD;
    const z1 = zBase + p1.z * barD;

    const startLen0 = -(bar.halfLen + t0);
    const endLen0 = bar.halfLen + t0;
    const perp0 = bar.perpHalf + t0;

    const startLen1 = -(bar.halfLen + t1);
    const endLen1 = bar.halfLen + t1;
    const perp1 = bar.perpHalf + t1;

    const baseVertex = positions.length / 3;

    // v00: start, p0
    positions.push(
      startLen0 * bar.alongX + perp0 * bar.outX,
      startLen0 * bar.alongY + perp0 * bar.outY,
      z0,
    );
    // v10: end, p0
    positions.push(
      endLen0 * bar.alongX + perp0 * bar.outX,
      endLen0 * bar.alongY + perp0 * bar.outY,
      z0,
    );
    // v01: start, p1
    positions.push(
      startLen1 * bar.alongX + perp1 * bar.outX,
      startLen1 * bar.alongY + perp1 * bar.outY,
      z1,
    );
    // v11: end, p1
    positions.push(
      endLen1 * bar.alongX + perp1 * bar.outX,
      endLen1 * bar.alongY + perp1 * bar.outY,
      z1,
    );

    const uStart0 = startLen0 / tileLengthMeters;
    const uEnd0 = endLen0 / tileLengthMeters;
    const uStart1 = startLen1 / tileLengthMeters;
    const uEnd1 = endLen1 / tileLengthMeters;

    uvs.push(
      uStart0, p0.s,
      uEnd0, p0.s,
      uStart1, p1.s,
      uEnd1, p1.s,
    );

    // Outward-facing triangles in Babylon.js left-handed coordinates
    indices.push(
      baseVertex, baseVertex + 2, baseVertex + 1,
      baseVertex + 1, baseVertex + 2, baseVertex + 3,
    );
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);

  const mesh = new Mesh(name, scene);
  const vertexData = new VertexData();
  vertexData.positions = positions;
  vertexData.normals = normals;
  vertexData.uvs = uvs;
  vertexData.indices = indices;
  vertexData.applyToMesh(mesh);

  return mesh;
}

/**
 * Builds a procedural 3D frame around an artwork of exact physical size (widthMeters x heightMeters)
 * with watertight 45-degree mitered corners, sculpted profile cross-sections, full PBR materials,
 * and procedural baroque relief textures for ornate profiles.
 */
export function buildProceduralFrame(
  name: string,
  widthMeters: number,
  heightMeters: number,
  frame: FrameSpec,
  scene: Scene,
  apiBase = '',
): TransformNode {
  const root = new TransformNode(name, scene);

  const matW = frame.matboardWidthCm / 100;
  const barW = Math.max(0.002, frame.profileWidthCm / 100);
  const barD = Math.max(0.005, frame.profileDepthCm / 100);
  const pad = Math.max(0, (frame.paddingCm ?? 0) / 100);
  const innerW = widthMeters + matW * 2;
  const innerH = heightMeters + matW * 2;
  const innerHalfW = innerW / 2 + pad;
  const innerHalfH = innerH / 2 + pad;
  const zBase = 0.003;

  const matCache = getSceneMaterialCache(scene);
  const frameMatKey = `frame:${frame.profileShape}:${apiBase}:${JSON.stringify(frame.materialConfig)}`;
  let frameMat = matCache.get(frameMatKey);
  if (!frameMat) {
    frameMat = createPbrMaterial(`${name}_mat`, frame.materialConfig, scene, apiBase, false);

    if (frame.profileShape === 'ornate') {
      const hasCustomBump = Boolean(
        frame.materialConfig.bumpTextureAssetId ?? frame.materialConfig.normalTextureAssetId,
      );
      const hasCustomAo = Boolean(frame.materialConfig.ambientTextureAssetId);
      if (!hasCustomBump || !hasCustomAo) {
        const relief = getOrCreateOrnateReliefTextures(scene);
        if (relief) {
          if (!hasCustomBump) {
            relief.normalTexture.level = frame.materialConfig.bumpLevel ?? 1.45;
            frameMat.bumpTexture = relief.normalTexture;
          }
          if (!hasCustomAo) {
            frameMat.ambientTexture = relief.aoTexture;
            frameMat.ambientTextureStrength = 0.88;
          }
        }
      }
    }
    matCache.set(frameMatKey, frameMat);
  }

  const profile = getFrameProfilePoints(frame.profileShape);
  // Keep ornate motif aspect ratio proportional to bar width across any artwork size
  const tileLengthMeters = Math.max(barW * 2.2, 0.09);

  const bars: BarOrientation[] = [
    { suffix: 'top', halfLen: innerHalfW, perpHalf: innerHalfH, alongX: 1, alongY: 0, outX: 0, outY: 1 },
    { suffix: 'right', halfLen: innerHalfH, perpHalf: innerHalfW, alongX: 0, alongY: -1, outX: 1, outY: 0 },
    { suffix: 'bottom', halfLen: innerHalfW, perpHalf: innerHalfH, alongX: -1, alongY: 0, outX: 0, outY: -1 },
    { suffix: 'left', halfLen: innerHalfH, perpHalf: innerHalfW, alongX: 0, alongY: 1, outX: -1, outY: 0 },
  ];

  // Merge all 4 mitered bars into 1 single mesh to reduce draw calls by 4x per framed artwork
  const barMeshes: Mesh[] = [];
  for (const bar of bars) {
    const barMesh = buildMiteredBarMesh(
      `${name}_${bar.suffix}`,
      profile,
      barW,
      barD,
      zBase,
      tileLengthMeters,
      bar,
      scene,
    );
    barMesh.material = frameMat;
    barMeshes.push(barMesh);
  }
  const mergedBars = Mesh.MergeMeshes(barMeshes, true, true, undefined, false, false);
  if (mergedBars) {
    mergedBars.name = `${name}_bars`;
    mergedBars.material = frameMat;
    mergedBars.parent = root;
  } else {
    for (const barMesh of barMeshes) {
      barMesh.parent = root;
    }
  }

  // Solid dark recess backing behind intentional padding so the gallery wall never peeks through the gap
  if (pad > 0.0005) {
    const recessKey = 'frame_recess_mat';
    let recessMat = matCache.get(recessKey);
    if (!recessMat) {
      recessMat = new PBRMaterial(recessKey, scene);
      recessMat.albedoColor = Color3.FromHexString('#141416');
      recessMat.roughness = 0.92;
      recessMat.metallic = 0;
      matCache.set(recessKey, recessMat);
    }

    const recess = MeshBuilder.CreateBox(
      `${name}_shadow_backing`,
      { width: innerW + pad * 2 + 0.002, height: innerH + pad * 2 + 0.002, depth: 0.004 },
      scene,
    );
    recess.position = new Vector3(0, 0, 0.004);
    recess.material = recessMat;
    recess.parent = root;
  }

  // Optional passepartout / matboard
  if (matW > 0.001) {
    const matboardKey = `frame_matboard:${frame.matboardColor.toLowerCase()}`;
    let matboardMat = matCache.get(matboardKey);
    if (!matboardMat) {
      matboardMat = new PBRMaterial(`matboard_${frame.matboardColor}`, scene);
      matboardMat.albedoColor = Color3.FromHexString(frame.matboardColor);
      matboardMat.roughness = 0.92;
      matboardMat.metallic = 0;
      matCache.set(matboardKey, matboardMat);
    }

    const backing = MeshBuilder.CreateBox(
      `${name}_matboard`,
      { width: innerW, height: innerH, depth: 0.006 },
      scene,
    );
    backing.position = new Vector3(0, 0, 0.003);
    backing.material = matboardMat;
    backing.parent = root;
  }

  // Optional subtle museum glass reflection
  if (frame.hasGlass) {
    const glassKey = 'frame_glass_mat';
    let glassMat = matCache.get(glassKey);
    if (!glassMat) {
      glassMat = new PBRMaterial(glassKey, scene);
      glassMat.albedoColor = new Color3(0.95, 0.98, 1);
      glassMat.alpha = 0.08;
      glassMat.roughness = 0.05;
      glassMat.metallic = 0.1;
      matCache.set(glassKey, glassMat);
    }

    const glass: Mesh = MeshBuilder.CreatePlane(
      `${name}_glass`,
      { width: innerW, height: innerH },
      scene,
    );
    glass.position = new Vector3(0, 0, barD - 0.004);
    glass.material = glassMat;
    glass.isPickable = false;
    glass.parent = root;
  }

  return root;
}
