import {
  AbstractMesh,
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Scene,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import type { WindowGlazing, WindowStyle } from '@art-gallery/shared';
import earcut from 'earcut';
import type { RoomRect, WallSegment } from './FloorPlanGenerator.js';

export type ActiveWindowStyle = Exclude<WindowStyle, 'none'>;
export type ResolvedWindowGlazing = Exclude<WindowGlazing, 'auto'>;
export type WindowOpeningShape = 'rect' | 'arched' | 'circular' | 'pointed_arch';

export interface WindowOpeningRect {
  /** Local X center along wall (-wall.length/2 .. +wall.length/2) */
  centerX: number;
  width: number;
  /** Bottom Y coordinate in world meters */
  bottomY: number;
  /** Top Y coordinate of the rectangular portion in world meters (or top of circle for circular openings) */
  topY: number;
  /** If true, a semicircular arch of radius width/2 sits directly atop topY */
  arched: boolean;
  /** Explicit cutout shape; falls back to arched ? 'arched' : 'rect' */
  shape?: WindowOpeningShape;
  /** Rise height above topY for pointed_arch openings */
  archHeight?: number;
}

function resolveOpeningShape(op: WindowOpeningRect): WindowOpeningShape {
  return op.shape ?? (op.arched ? 'arched' : 'rect');
}

function getOpeningMaxY(op: WindowOpeningRect): number {
  const shape = resolveOpeningShape(op);
  if (shape === 'arched') return op.topY + op.width / 2;
  if (shape === 'pointed_arch') return op.topY + (op.archHeight ?? op.width * 0.58);
  return op.topY;
}

export interface WallWindowPlan {
  wall: WallSegment;
  style: ActiveWindowStyle;
  openings: WindowOpeningRect[];
}

export interface WindowBuildContext {
  wallMat: PBRMaterial;
  accentWallMat: PBRMaterial | null;
  skyMat: PBRMaterial;
  skirtingH: number;
  upperCoveH: number;
  windowGlazing?: WindowGlazing;
  hasSkybox?: boolean;
  scene: Scene;
  wallMeshes: AbstractMesh[];
  shadowCasters: AbstractMesh[];
  allMeshes: AbstractMesh[];
}

const ARCH_SEGMENTS = 24;
const CIRCLE_SEGMENTS = 40;
const POINTED_ARCH_HALF_SEGMENTS = 14;

/**
 * Resolves the effective glazing mode for a window from the configured glazing option,
 * window architecture style, and whether a gallery skybox is currently active.
 */
export function resolveEffectiveWindowGlazing(
  style: ActiveWindowStyle,
  configuredGlazing: WindowGlazing | undefined,
  hasSkybox: boolean,
): ResolvedWindowGlazing {
  if (configuredGlazing === 'clear_skybox') {
    return hasSkybox ? 'clear_skybox' : 'motif_daylight';
  }
  if (
    configuredGlazing === 'frosted_emissive' ||
    configuredGlazing === 'motif_daylight' ||
    configuredGlazing === 'motif_landscape' ||
    configuredGlazing === 'motif_skyline'
  ) {
    return configuredGlazing;
  }
  // 'auto' or undefined: clear skybox view whenever a skybox is active, otherwise style-matched motif
  if (hasSkybox) return 'clear_skybox';
  if (style === 'panoramic_landscape' || style === 'classic_mullioned_bays' || style === 'bench_panoramic') {
    return 'motif_landscape';
  }
  if (style === 'skyline_terrace') return 'motif_skyline';
  return 'motif_daylight';
}

/**
 * Checks that the exterior side of a wall segment does not border another room or corridor,
 * ensuring transparent windows always face the open exterior skybox.
 */
export function isExteriorWall(wall: WallSegment, rooms: RoomRect[]): boolean {
  const probeDist = wall.thickness / 2 + 0.6;
  const probeX = wall.centerX - wall.normalX * probeDist;
  const probeZ = wall.centerZ - wall.normalZ * probeDist;
  for (const r of rooms) {
    if (r.id === wall.roomId) continue;
    const margin = 0.25;
    if (
      probeX >= r.centerX - r.width / 2 - margin &&
      probeX <= r.centerX + r.width / 2 + margin &&
      probeZ >= r.centerZ - r.depth / 2 - margin &&
      probeZ <= r.centerZ + r.depth / 2 + margin
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Selects one solid non-portal exterior wall per hall and computes the exact
 * local-space opening geometry for each configured window style so walls,
 * skirting, upper coves, and recessed window assemblies all share one source of truth.
 */
export function planWallWindows(
  rooms: RoomRect[],
  walls: WallSegment[],
  windowStyle: WindowStyle,
  skirtingH: number,
  upperCoveH: number,
): Map<string, WallWindowPlan> {
  const plans = new Map<string, WallWindowPlan>();
  if (windowStyle === 'none') return plans;

  const usedRooms = new Set<string>();
  for (const wall of walls) {
    if (!wall.isDisplayWall || wall.side === 'partition' || usedRooms.has(wall.roomId)) continue;
    if (wall.id.includes('_left') || wall.id.includes('_right') || wall.id.includes('_lintel')) continue;
    const room = rooms.find((r) => r.id === wall.roomId && r.kind === 'hall');
    if (!room || wall.length < 4) continue;
    if (!isExteriorWall(wall, rooms)) continue;

    const openings = computeOpeningsForWall(wall, windowStyle, skirtingH, upperCoveH);
    if (openings.length === 0) continue;

    usedRooms.add(wall.roomId);
    plans.set(wall.id, { wall, style: windowStyle, openings });
  }

  return plans;
}

function computeOpeningsForWall(
  wall: WallSegment,
  style: ActiveWindowStyle,
  skirtingH: number,
  upperCoveH: number,
): WindowOpeningRect[] {
  const topClearance = upperCoveH > 0.05 ? upperCoveH + 0.18 : 0.28;
  const maxTopY = Math.max(1.8, wall.height - topClearance);
  const safeSkirtingTop = Math.max(0.18, skirtingH + 0.14);

  if (style === 'industrial_end_window') {
    const winW = Math.min(3.8, Math.max(2.2, wall.length * 0.46));
    const bottomY = Math.max(0.85, safeSkirtingTop + 0.15);
    const maxH = Math.max(1.2, maxTopY - bottomY);
    const winH = Math.min(2.7, wall.height * 0.6, maxH);
    return [{ centerX: 0, width: winW, bottomY, topY: bottomY + winH, arched: false }];
  }

  if (style === 'corner_slit') {
    const slitW = 0.68;
    const bottomY = 0.02;
    const topY = Math.max(2.0, wall.height - Math.max(0.1, upperCoveH + 0.08));
    const marginFromCorner = 0.36;
    const centerX = wall.length / 2 - slitW / 2 - marginFromCorner;
    return [{ centerX, width: slitW, bottomY, topY, arched: false }];
  }

  if (style === 'low_ribbon') {
    const ribW = Math.min(wall.length - 1.2, Math.max(3.0, Math.min(wall.length * 0.72, 6.8)));
    const bottomY = Math.max(0.32, safeSkirtingTop);
    const ribH = Math.min(0.82, Math.max(0.55, wall.height * 0.19));
    return [{ centerX: 0, width: ribW, bottomY, topY: Math.min(maxTopY, bottomY + ribH), arched: false }];
  }

  if (style === 'panoramic_landscape') {
    const winW = Math.min(6.2, Math.max(3.2, wall.length * 0.46));
    const bottomY = Math.max(0.95, safeSkirtingTop + 0.25);
    const maxH = Math.max(1.2, maxTopY - bottomY);
    const winH = Math.min(2.35, wall.height * 0.48, maxH);
    return [{ centerX: 0, width: winW, bottomY, topY: bottomY + winH, arched: false }];
  }

  if (style === 'arched_salon') {
    const winW = Math.min(1.65, Math.max(1.1, wall.length * 0.22));
    const radius = winW / 2;
    const bottomY = Math.max(0.82, safeSkirtingTop + 0.2);
    const maxRectH = Math.max(0.9, maxTopY - bottomY - radius - 0.12);
    const rectH = Math.min(2.25, wall.height * 0.44, maxRectH);
    const offsets = wall.length >= 7.5 ? [-winW * 1.18, winW * 1.18] : [0];
    return offsets.map((centerX) => ({
      centerX,
      width: winW,
      bottomY,
      topY: bottomY + rectH,
      arched: true,
      shape: 'arched',
    }));
  }

  if (style === 'classic_mullioned_bays') {
    const bayCount = wall.length >= 9.0 ? 3 : wall.length >= 5.6 ? 2 : 1;
    const winW = Math.min(1.85, Math.max(1.25, (wall.length / (bayCount * 1.75))));
    const bottomY = Math.max(0.46, safeSkirtingTop + 0.14);
    const maxH = Math.max(1.6, maxTopY - bottomY);
    const winH = Math.min(3.45, wall.height * 0.78, maxH);
    const spacing = bayCount > 1 ? Math.min(winW * 1.72, (wall.length - winW - 1.2) / (bayCount - 1)) : 0;
    const startX = -((bayCount - 1) * spacing) / 2;
    const result: WindowOpeningRect[] = [];
    for (let i = 0; i < bayCount; i++) {
      result.push({
        centerX: startX + i * spacing,
        width: winW,
        bottomY,
        topY: bottomY + winH,
        arched: false,
        shape: 'rect',
      });
    }
    return result;
  }

  if (style === 'circular_pivot') {
    const maxDiamH = Math.max(1.2, maxTopY - safeSkirtingTop - 0.55);
    const maxDiamW = Math.max(1.2, wall.length - 1.6);
    const diam = Math.min(2.35, wall.height * 0.54, wall.length * 0.34, maxDiamH, maxDiamW);
    const radius = diam / 2;
    const idealCy = Math.max(safeSkirtingTop + radius + 0.25, Math.min(maxTopY - radius - 0.15, wall.height * 0.5));
    return [
      {
        centerX: 0,
        width: diam,
        bottomY: idealCy - radius,
        topY: idealCy + radius,
        arched: false,
        shape: 'circular',
      },
    ];
  }

  if (style === 'bench_panoramic') {
    const winW = Math.min(wall.length - 1.4, Math.max(2.6, Math.min(wall.length * 0.56, 5.4)));
    const bottomY = Math.max(0.46, safeSkirtingTop + 0.2);
    const maxH = Math.max(1.6, maxTopY - bottomY);
    const winH = Math.min(3.65, wall.height * 0.78, maxH);
    return [{ centerX: 0, width: winW, bottomY, topY: bottomY + winH, arched: false, shape: 'rect' }];
  }

  if (style === 'oriental_pointed_arch') {
    const bayCount = wall.length >= 8.8 ? 2 : 1;
    const winW = Math.min(1.68, Math.max(1.2, wall.length * 0.19));
    const bottomY = Math.max(0.76, safeSkirtingTop + 0.2);
    const lintelGap = 0.22;
    const availH = Math.max(2.1, maxTopY - bottomY - 0.16);
    const archH = Math.min(winW * 0.6, Math.max(0.55, availH * 0.28));
    const rectH = Math.min(2.15, Math.max(1.15, availH - archH - lintelGap));
    const archBaseY = bottomY + rectH + lintelGap;
    const offsets = bayCount === 2 ? [-winW * 1.45, winW * 1.45] : [0];
    const result: WindowOpeningRect[] = [];
    for (const cx of offsets) {
      // Lower rectangular casement opening
      result.push({
        centerX: cx,
        width: winW,
        bottomY,
        topY: bottomY + rectH,
        arched: false,
        shape: 'rect',
      });
      // Upper pointed-arch tympanum lattice opening
      result.push({
        centerX: cx,
        width: winW,
        bottomY: archBaseY,
        topY: archBaseY,
        arched: false,
        shape: 'pointed_arch',
        archHeight: archH,
      });
    }
    return result;
  }

  // skyline_terrace
  const winW = Math.min(wall.length - 1.0, Math.max(3.6, Math.min(wall.length * 0.84, 12.0)));
  const bottomY = Math.max(0.28, safeSkirtingTop);
  const maxH = Math.max(1.8, maxTopY - bottomY);
  const winH = Math.min(3.3, wall.height * 0.68, maxH);
  return [{ centerX: 0, width: winW, bottomY, topY: bottomY + winH, arched: false }];
}

/**
 * Returns horizontal solid spans [xStart, xEnd] along a wall's local X axis
 * after subtracting any openings that overlap the given vertical [yMin, yMax] band.
 * Used to cleanly split skirting and upper coves around floor- or ceiling-reaching windows.
 */
export function getUnobstructedWallSpans(
  wallLength: number,
  openings: WindowOpeningRect[],
  yMin: number,
  yMax: number,
): [number, number][] {
  const halfL = wallLength / 2;
  let spans: [number, number][] = [[-halfL, halfL]];

  for (const op of openings) {
    const opMaxY = getOpeningMaxY(op);
    if (opMaxY <= yMin + 0.005 || op.bottomY >= yMax - 0.005) continue;

    const cutL = op.centerX - op.width / 2;
    const cutR = op.centerX + op.width / 2;
    const next: [number, number][] = [];
    for (const [sL, sR] of spans) {
      if (cutR <= sL || cutL >= sR) {
        next.push([sL, sR]);
      } else {
        if (cutL > sL + 0.04) next.push([sL, cutL]);
        if (cutR < sR - 0.04) next.push([cutR, sR]);
      }
    }
    spans = next;
  }

  return spans;
}

/**
 * Builds a wall segment with genuine 3D window openings punched straight through
 * the wall thickness so deep reveals and sills form naturally.
 * - Rectangular openings are decomposed into clean axis-aligned boxes (piers, apron, lintel).
 * - Arched openings are built via earcut-triangulated extruded 2D polygon geometry with smooth curved intrados.
 */
export function buildPerforatedWall(
  plan: WallWindowPlan,
  wallBottomY: number,
  wallTopY: number,
  material: PBRMaterial,
  scene: Scene,
  wallMeshes: AbstractMesh[],
  allMeshes: AbstractMesh[],
  refHorizontal?: number,
  refHeight?: number,
): void {
  const { wall, openings } = plan;
  const hasCurvedCutout = openings.some((o) => resolveOpeningShape(o) !== 'rect');
  const uvRefH = Math.max(refHorizontal ?? wall.length, 1);
  const uvRefV = Math.max(refHeight ?? Math.max(0.1, wallTopY - wallBottomY), 1);

  if (hasCurvedCutout) {
    const mesh = createExtrudedCutoutWallMesh(wall, openings, wallBottomY, wallTopY, scene, uvRefH, uvRefV);
    mesh.material = material;
    mesh.checkCollisions = true;
    mesh.receiveShadows = true;
    if (wall.isDisplayWall) {
      wallMeshes.push(mesh);
    }
    allMeshes.push(mesh);
    return;
  }

  // Rectangular openings: decompose into exact pier / apron / lintel boxes in wall-local space
  const sorted = [...openings].sort((a, b) => a.centerX - b.centerX);
  const halfL = wall.length / 2;
  const wallH = Math.max(0.1, wallTopY - wallBottomY);
  const tangentX = Math.cos(wall.rotationY);
  const tangentZ = -Math.sin(wall.rotationY);

  const addBox = (suffix: string, xMin: number, xMax: number, yMin: number, yMax: number) => {
    const w = xMax - xMin;
    const h = yMax - yMin;
    if (w < 0.02 || h < 0.02) return;
    const localCx = (xMin + xMax) / 2;
    const localCy = (yMin + yMax) / 2;
    const box = MeshBuilder.CreateBox(
      `${wall.id}_${suffix}`,
      { width: w, height: h, depth: wall.thickness },
      scene,
    );
    const posX = wall.centerX + tangentX * localCx;
    const posZ = wall.centerZ + tangentZ * localCx;
    box.position = new Vector3(posX, localCy, posZ);
    box.rotation.y = wall.rotationY;
    applyContinuousWallUVs(box, posX, localCy, posZ, wall.rotationY, uvRefH, uvRefV);
    box.material = material;
    box.checkCollisions = true;
    box.receiveShadows = true;
    if (wall.isDisplayWall && w >= 0.45 && h >= 0.8) {
      wallMeshes.push(box);
    }
    allMeshes.push(box);
  };

  let cursorX = -halfL;
  sorted.forEach((op, idx) => {
    const opL = Math.max(-halfL, op.centerX - op.width / 2);
    const opR = Math.min(halfL, op.centerX + op.width / 2);
    const opB = Math.max(wallBottomY, op.bottomY);
    const opT = Math.min(wallTopY, op.topY);

    // Left pier
    if (opL > cursorX + 0.02) {
      addBox(`pier_${idx}`, cursorX, opL, wallBottomY, wallBottomY + wallH);
    }
    // Apron / spandrel below opening
    if (opB > wallBottomY + 0.02) {
      addBox(`apron_${idx}`, opL, opR, wallBottomY, opB);
    }
    // Lintel above opening
    if (wallTopY > opT + 0.02) {
      addBox(`lintel_${idx}`, opL, opR, opT, wallTopY);
    }
    cursorX = opR;
  });

  // Rightmost pier
  if (halfL > cursorX + 0.02) {
    addBox('pier_end', cursorX, halfL, wallBottomY, wallBottomY + wallH);
  }
}

/**
 * Rewrites a sub-wall box's UV coordinates into continuous world-space triplanar coordinates
 * normalized by the reference hall width and height so piers, aprons, lintels, and
 * window reveals share identical texel density with all surrounding walls.
 */
export function applyContinuousWallUVs(
  mesh: Mesh,
  posX: number,
  posY: number,
  posZ: number,
  rotationY: number,
  refHorizontal: number,
  refHeight: number,
): void {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  const normals = mesh.getVerticesData(VertexBuffer.NormalKind);
  if (!positions || !normals) return;

  const safeRefH = Math.max(refHorizontal, 1);
  const safeRefV = Math.max(refHeight, 1);
  const cosY = Math.cos(rotationY);
  const sinY = Math.sin(rotationY);
  const runsAlongX = Math.abs(cosY) >= Math.abs(sinY);
  const uvs = new Float32Array((positions.length / 3) * 2);

  for (let i = 0, j = 0; i < positions.length; i += 3, j += 2) {
    const lx = positions[i];
    const ly = positions[i + 1];
    const lz = positions[i + 2];
    const lnx = normals[i];
    const lny = normals[i + 1];
    const lnz = normals[i + 2];

    const wx = posX + lx * cosY + lz * sinY;
    const wy = posY + ly;
    const wz = posZ - lx * sinY + lz * cosY;

    const wnx = lnx * cosY + lnz * sinY;
    const wny = lny;
    const wnz = -lnx * sinY + lnz * cosY;

    if (Math.abs(wny) > 0.5) {
      uvs[j] = (runsAlongX ? wx : wz) / safeRefH;
      uvs[j + 1] = (runsAlongX ? wz : wx) / safeRefV;
    } else if (Math.abs(wnz) >= Math.abs(wnx)) {
      uvs[j] = wx / safeRefH;
      uvs[j + 1] = wy / safeRefV;
    } else {
      uvs[j] = wz / safeRefH;
      uvs[j + 1] = wy / safeRefV;
    }
  }

  mesh.setVerticesData(VertexBuffer.UVKind, uvs);
}

/**
 * Computes the two-center pointed-arch parameters (arc center offset d and radius R)
 * for an arch of half-width `hw` and apex rise `ah` (enforcing ah >= hw * 1.06 for a crisp point).
 */
function getPointedArchParams(hw: number, ah: number): { d: number; R: number; thetaApex: number; effectiveAh: number } {
  const effectiveAh = Math.max(hw * 1.06, ah);
  const d = (effectiveAh * effectiveAh - hw * hw) / (2 * hw);
  const R = hw + d;
  const thetaApex = Math.atan2(effectiveAh, d);
  return { d, R, thetaApex, effectiveAh };
}

/**
 * Generates CCW points along a two-center pointed arch from right springing (+hw, 0)
 * through apex (0, ah) to left springing (-hw, 0).
 */
function samplePointedArchPoints(
  centerX: number,
  springY: number,
  hw: number,
  ah: number,
  halfSegments = POINTED_ARCH_HALF_SEGMENTS,
): [number, number][] {
  const { d, R, thetaApex } = getPointedArchParams(hw, ah);
  const pts: [number, number][] = [];
  // Right arc: from right springing (a = 0) up to apex (a = thetaApex)
  for (let i = 0; i <= halfSegments; i++) {
    const a = (i / halfSegments) * thetaApex;
    pts.push([centerX - d + Math.cos(a) * R, springY + Math.sin(a) * R]);
  }
  // Left arc: from just past apex down to left springing (a = PI)
  for (let i = 1; i <= halfSegments; i++) {
    const a = Math.PI - thetaApex + (i / halfSegments) * thetaApex;
    pts.push([centerX + d + Math.cos(a) * R, springY + Math.sin(a) * R]);
  }
  return pts;
}

/**
 * Constructs a watertight extruded wall mesh with arbitrary curved or mixed cutouts
 * (rectangular, semicircular arched, circular, and pointed-arch openings).
 * Uses earcut for the front (+Z) and back (-Z) wall faces and stitches smooth reveals
 * across the full wall thickness.
 */
function createExtrudedCutoutWallMesh(
  wall: WallSegment,
  openings: WindowOpeningRect[],
  wallBottomY: number,
  wallTopY: number,
  scene: Scene,
  refHorizontal: number,
  refHeight: number,
): Mesh {
  const halfL = wall.length / 2;
  const halfT = wall.thickness / 2;
  const wallH = Math.max(0.1, wallTopY - wallBottomY);

  // Build 2D flat coordinate array for earcut: outer rectangle (CCW) + hole contours (CCW)
  const flatCoords: number[] = [
    -halfL, wallBottomY,
    halfL, wallBottomY,
    halfL, wallTopY,
    -halfL, wallTopY,
  ];
  const holeIndices: number[] = [];
  const holeContours: [number, number][][] = [];

  for (const op of openings) {
    const shape = resolveOpeningShape(op);
    const r = op.width / 2;
    const xL = op.centerX - r;
    const xR = op.centerX + r;
    const y0 = Math.max(wallBottomY + 0.04, op.bottomY);
    const contour: [number, number][] = [];

    if (shape === 'circular') {
      const cy = (op.bottomY + op.topY) / 2;
      for (let s = 0; s < CIRCLE_SEGMENTS; s++) {
        const angle = (s / CIRCLE_SEGMENTS) * Math.PI * 2;
        contour.push([op.centerX + Math.cos(angle) * r, cy + Math.sin(angle) * r]);
      }
    } else if (shape === 'pointed_arch') {
      const ySpring = op.topY;
      const archH = op.archHeight ?? op.width * 0.58;
      if (ySpring > y0 + 0.02) {
        contour.push([xL, y0], [xR, y0]);
      }
      const archPts = samplePointedArchPoints(op.centerX, ySpring, r, archH);
      for (const pt of archPts) {
        contour.push(pt);
      }
    } else if (shape === 'arched') {
      const ySpring = op.topY;
      contour.push([xL, y0], [xR, y0]);
      for (let s = 0; s <= ARCH_SEGMENTS; s++) {
        const angle = (s / ARCH_SEGMENTS) * Math.PI;
        contour.push([op.centerX + Math.cos(angle) * r, ySpring + Math.sin(angle) * r]);
      }
    } else {
      const y1 = Math.min(wallTopY - 0.04, op.topY);
      contour.push([xL, y0], [xR, y0], [xR, y1], [xL, y1]);
    }

    holeIndices.push(flatCoords.length / 2);
    for (const [px, py] of contour) {
      flatCoords.push(px, py);
    }
    holeContours.push(contour);
  }

  const triIndices = earcut(flatCoords, holeIndices, 2);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const num2dVerts = flatCoords.length / 2;

  // 1. Interior front face (z = +halfT, normal = (0, 0, +1)) — matches CreateBox interior UV projection
  const frontBase = 0;
  for (let i = 0; i < num2dVerts; i++) {
    const x = flatCoords[i * 2];
    const y = flatCoords[i * 2 + 1];
    positions.push(x, y, halfT);
    normals.push(0, 0, 1);
    uvs.push((x + halfL) / Math.max(wall.length, 1), (wallTopY - y) / wallH);
  }
  for (let i = 0; i < triIndices.length; i += 3) {
    // Swap winding for +Z normal in Babylon's left-handed system
    indices.push(frontBase + triIndices[i], frontBase + triIndices[i + 2], frontBase + triIndices[i + 1]);
  }

  // 2. Exterior back face (z = -halfT, normal = (0, 0, -1))
  const backBase = positions.length / 3;
  for (let i = 0; i < num2dVerts; i++) {
    const x = flatCoords[i * 2];
    const y = flatCoords[i * 2 + 1];
    positions.push(x, y, -halfT);
    normals.push(0, 0, -1);
    uvs.push((x + halfL) / Math.max(wall.length, 1), (y - wallBottomY) / wallH);
  }
  for (let i = 0; i < triIndices.length; i += 3) {
    indices.push(backBase + triIndices[i], backBase + triIndices[i + 1], backBase + triIndices[i + 2]);
  }

  // Helper to emit a flat-shaded quad strip along a 2D contour extruded from +halfT to -halfT
  const emitExtrudedLoop = (loop: [number, number][], inwardNormal: boolean) => {
    const n = loop.length;
    for (let i = 0; i < n; i++) {
      const [ax, ay] = loop[i];
      const [bx, by] = loop[(i + 1) % n];
      const dx = bx - ax;
      const dy = by - ay;
      const segLen = Math.hypot(dx, dy);
      if (segLen < 1e-5) continue;

      // Left-hand perpendicular of (dx, dy) points inward for CCW loops; right-hand points outward
      const nx = (inwardNormal ? -dy : dy) / segLen;
      const ny = (inwardNormal ? dx : -dx) / segLen;

      const base = positions.length / 3;
      positions.push(
        ax, ay, halfT,
        bx, by, halfT,
        bx, by, -halfT,
        ax, ay, -halfT,
      );
      normals.push(
        nx, ny, 0,
        nx, ny, 0,
        nx, ny, 0,
        nx, ny, 0,
      );
      const uLen = segLen / Math.max(wall.length, 1);
      const vDepth = wall.thickness / wallH;
      uvs.push(
        0, 0,
        uLen, 0,
        uLen, vDepth,
        0, vDepth,
      );

      if (inwardNormal) {
        indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
      } else {
        indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
  };

  // 3. Outer wall perimeter sides (normal outward)
  emitExtrudedLoop(
    [
      [-halfL, wallBottomY],
      [halfL, wallBottomY],
      [halfL, wallTopY],
      [-halfL, wallTopY],
    ],
    false,
  );

  // 4. Inner window reveal walls / Leibung (normal pointing INTO the window opening)
  for (const contour of holeContours) {
    emitExtrudedLoop(contour, true);
  }

  const mesh = new Mesh(wall.id, scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.uvs = uvs;
  vd.indices = indices;
  vd.applyToMesh(mesh);

  mesh.position = new Vector3(wall.centerX, 0, wall.centerZ);
  mesh.rotation.y = wall.rotationY;
  applyContinuousWallUVs(mesh, wall.centerX, 0, wall.centerZ, wall.rotationY, refHorizontal, refHeight);
  return mesh;
}

/**
 * Merges a list of local-space child meshes into a single world-space mesh with the given material.
 */
function mergeWindowParts(
  parts: Mesh[],
  name: string,
  material: PBRMaterial,
  allMeshes: AbstractMesh[],
  options?: {
    castShadow?: boolean;
    shadowCasters?: AbstractMesh[];
    receiveShadows?: boolean;
    checkCollisions?: boolean;
  },
): Mesh | null {
  if (parts.length === 0) return null;
  for (const m of parts) {
    m.material = material;
    m.computeWorldMatrix(true);
  }
  if (parts.length === 1) {
    const single = parts[0];
    single.computeWorldMatrix(true);
    single.setParent(null);
    single.name = name;
    single.material = material;
    single.isPickable = false;
    if (options?.receiveShadows) single.receiveShadows = true;
    if (options?.checkCollisions) single.checkCollisions = true;
    if (options?.castShadow) options.shadowCasters?.push(single);
    allMeshes.push(single);
    return single;
  }
  const merged = Mesh.MergeMeshes(parts, true, true, undefined, false, false);
  if (!merged) {
    for (const m of parts) {
      m.computeWorldMatrix(true);
      m.setParent(null);
      m.isPickable = false;
      if (options?.receiveShadows) m.receiveShadows = true;
      if (options?.checkCollisions) m.checkCollisions = true;
      if (options?.castShadow) options.shadowCasters?.push(m);
      allMeshes.push(m);
    }
    return null;
  }
  merged.name = name;
  merged.material = material;
  merged.isPickable = false;
  if (options?.receiveShadows) merged.receiveShadows = true;
  if (options?.checkCollisions) merged.checkCollisions = true;
  if (options?.castShadow) options.shadowCasters?.push(merged);
  allMeshes.push(merged);
  return merged;
}

/**
 * Builds all recessed architectural window assemblies (frames, mullions, profiled sills,
 * reflective glazing, and parallax-recessed exterior backdrops) inside the perforated wall openings.
 */
export function buildRecessedWindows(
  windowPlans: Map<string, WallWindowPlan>,
  ctx: WindowBuildContext,
): void {
  if (windowPlans.size === 0) return;

  const { scene, shadowCasters, allMeshes } = ctx;

  // Shared PBR material palette for architectural window hardware & glazing
  const darkMetalMat = new PBRMaterial('pbr_window_frame_dark', scene);
  darkMetalMat.albedoColor = Color3.FromHexString('#1e2024');
  darkMetalMat.roughness = 0.34;
  darkMetalMat.metallic = 0.68;

  const bronzeMetalMat = new PBRMaterial('pbr_window_frame_bronze', scene);
  bronzeMetalMat.albedoColor = Color3.FromHexString('#2b2723');
  bronzeMetalMat.roughness = 0.36;
  bronzeMetalMat.metallic = 0.58;

  const salonWoodMat = new PBRMaterial('pbr_window_frame_salon', scene);
  salonWoodMat.albedoColor = Color3.FromHexString('#e8e2d5');
  salonWoodMat.roughness = 0.44;
  salonWoodMat.metallic = 0.02;

  const sillStoneMat = new PBRMaterial('pbr_window_sill_stone', scene);
  sillStoneMat.albedoColor = Color3.FromHexString('#ded9cf');
  sillStoneMat.roughness = 0.34;
  sillStoneMat.metallic = 0.03;
  sillStoneMat.clearCoat.isEnabled = true;
  sillStoneMat.clearCoat.intensity = 0.25;
  sillStoneMat.clearCoat.roughness = 0.28;

  const sillDarkMat = new PBRMaterial('pbr_window_sill_dark', scene);
  sillDarkMat.albedoColor = Color3.FromHexString('#34373c');
  sillDarkMat.roughness = 0.32;
  sillDarkMat.metallic = 0.22;
  sillDarkMat.clearCoat.isEnabled = true;
  sillDarkMat.clearCoat.intensity = 0.28;
  sillDarkMat.clearCoat.roughness = 0.24;

  const glassMat = new PBRMaterial('pbr_window_glass', scene);
  glassMat.albedoColor = Color3.FromHexString('#d9ecfa');
  glassMat.roughness = 0.05;
  glassMat.metallic = 0.08;
  glassMat.alpha = 0.22;
  glassMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  glassMat.backFaceCulling = false;
  glassMat.clearCoat.isEnabled = true;
  glassMat.clearCoat.intensity = 0.85;
  glassMat.clearCoat.roughness = 0.04;

  const clearSkyboxGlassMat = new PBRMaterial('pbr_window_glass_clear_skybox', scene);
  clearSkyboxGlassMat.albedoColor = Color3.FromHexString('#e8f4fd');
  clearSkyboxGlassMat.roughness = 0.06;
  clearSkyboxGlassMat.metallic = 0.04;
  clearSkyboxGlassMat.alpha = 0.08;
  clearSkyboxGlassMat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  clearSkyboxGlassMat.backFaceCulling = false;
  clearSkyboxGlassMat.clearCoat.isEnabled = true;
  clearSkyboxGlassMat.clearCoat.intensity = 0.32;
  clearSkyboxGlassMat.clearCoat.roughness = 0.06;

  const frostedGlassMat = new PBRMaterial('pbr_window_glass_frosted', scene);
  frostedGlassMat.albedoColor = Color3.FromHexString('#eef4fa');
  frostedGlassMat.emissiveColor = Color3.FromHexString('#dce9f7').scale(0.72);
  frostedGlassMat.roughness = 0.42;
  frostedGlassMat.metallic = 0.02;
  frostedGlassMat.clearCoat.isEnabled = true;
  frostedGlassMat.clearCoat.intensity = 0.32;
  frostedGlassMat.clearCoat.roughness = 0.25;

  const handrailMat = new PBRMaterial('pbr_window_handrail', scene);
  handrailMat.albedoColor = Color3.FromHexString('#a3a8b0');
  handrailMat.roughness = 0.26;
  handrailMat.metallic = 0.82;

  const whiteWoodMat = new PBRMaterial('pbr_window_frame_white', scene);
  whiteWoodMat.albedoColor = Color3.FromHexString('#f4f3ef');
  whiteWoodMat.roughness = 0.36;
  whiteWoodMat.metallic = 0.02;

  const whiteSillMat = new PBRMaterial('pbr_window_sill_white', scene);
  whiteSillMat.albedoColor = Color3.FromHexString('#f7f6f2');
  whiteSillMat.roughness = 0.28;
  whiteSillMat.metallic = 0.02;
  whiteSillMat.clearCoat.isEnabled = true;
  whiteSillMat.clearCoat.intensity = 0.24;
  whiteSillMat.clearCoat.roughness = 0.24;

  const warmBenchWoodMat = new PBRMaterial('pbr_window_bench_wood', scene);
  warmBenchWoodMat.albedoColor = Color3.FromHexString('#a67546');
  warmBenchWoodMat.roughness = 0.42;
  warmBenchWoodMat.metallic = 0.02;
  warmBenchWoodMat.clearCoat.isEnabled = true;
  warmBenchWoodMat.clearCoat.intensity = 0.18;
  warmBenchWoodMat.clearCoat.roughness = 0.34;

  const orientalWoodMat = new PBRMaterial('pbr_window_oriental_wood', scene);
  orientalWoodMat.albedoColor = Color3.FromHexString('#5e381c');
  orientalWoodMat.roughness = 0.44;
  orientalWoodMat.metallic = 0.03;

  const orientalStoneMat = new PBRMaterial('pbr_window_oriental_stone', scene);
  orientalStoneMat.albedoColor = Color3.FromHexString('#d9ccb8');
  orientalStoneMat.roughness = 0.56;
  orientalStoneMat.metallic = 0.02;

  const orientalIronMat = new PBRMaterial('pbr_window_oriental_iron', scene);
  orientalIronMat.albedoColor = Color3.FromHexString('#26282b');
  orientalIronMat.roughness = 0.42;
  orientalIronMat.metallic = 0.78;

  const orientalBrassMat = new PBRMaterial('pbr_window_oriental_brass', scene);
  orientalBrassMat.albedoColor = Color3.FromHexString('#b6914c');
  orientalBrassMat.roughness = 0.32;
  orientalBrassMat.metallic = 0.86;

  const resolveBackdropMat = (glazing: ResolvedWindowGlazing, wallId: string): PBRMaterial | null => {
    if (glazing === 'clear_skybox' || glazing === 'frosted_emissive') return null;
    if (glazing === 'motif_landscape') return createPanoramicLandscapeMaterial(`pbr_panoramic_landscape_${wallId}`, scene);
    if (glazing === 'motif_skyline') return createSkylineBackdropMaterial(`pbr_skyline_${wallId}`, scene);
    return createDaylightSkyBackdropMaterial(`pbr_win_sky_${wallId}`, scene);
  };

  const resolvePaneGlassMat = (glazing: ResolvedWindowGlazing): PBRMaterial => {
    if (glazing === 'clear_skybox') return clearSkyboxGlassMat;
    if (glazing === 'frosted_emissive') return frostedGlassMat;
    return glassMat;
  };

  for (const plan of windowPlans.values()) {
    const { wall, style, openings } = plan;
    const effectiveGlazing = resolveEffectiveWindowGlazing(style, ctx.windowGlazing, Boolean(ctx.hasSkybox));
    const activeGlassMat = resolvePaneGlassMat(effectiveGlazing);
    const activeBackdropMat = resolveBackdropMat(effectiveGlazing, wall.id);
    const halfT = wall.thickness / 2;

    // Consistent recess depth inside the wall thickness:
    // +halfT = interior room face, -halfT = exterior face
    const backdropZ = -halfT + 0.018;
    const glassZ = backdropZ + Math.min(0.085, wall.thickness * 0.24);
    const frameDepth = Math.min(0.09, wall.thickness * 0.26);
    const frameZ = glassZ + 0.022;
    const innerBarDepth = frameDepth * 0.62;
    const secondaryBarDepth = frameDepth * 0.44;
    const sillOverhang = 0.045;
    const sillBackZ = frameZ - frameDepth * 0.45;
    const sillFrontZ = halfT + sillOverhang;
    const sillDepth = sillFrontZ - sillBackZ;
    const sillCenterZ = (sillBackZ + sillFrontZ) / 2;

    const root = new TransformNode(`window_root_${wall.id}`, scene);
    root.position = new Vector3(wall.centerX, 0, wall.centerZ);
    root.rotation.y = wall.rotationY;
    root.computeWorldMatrix(true);

    const frameParts: Mesh[] = [];
    const sillParts: Mesh[] = [];
    const railParts: Mesh[] = [];

    const addLocalBox = (
      bucket: Mesh[],
      name: string,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
    ) => {
      if (w < 0.004 || h < 0.004 || d < 0.004) return;
      const box = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
      box.position = new Vector3(x, y, z);
      box.parent = root;
      bucket.push(box);
    };

    const addInwardPlane = (
      name: string,
      w: number,
      h: number,
      x: number,
      y: number,
      z: number,
      mat: PBRMaterial,
      checkCollisions = false,
    ) => {
      const plane = MeshBuilder.CreatePlane(name, { width: w, height: h }, scene);
      // CreatePlane faces -Z by default; rotate PI around Y so front face points +Z into the room
      plane.position = Vector3.TransformCoordinates(new Vector3(x, y, z), root.getWorldMatrix());
      plane.rotation.y = wall.rotationY + Math.PI;
      plane.material = mat;
      plane.isPickable = false;
      if (checkCollisions) plane.checkCollisions = true;
      allMeshes.push(plane);
    };

    const addInwardArchDisc = (
      name: string,
      radius: number,
      x: number,
      y: number,
      z: number,
      mat: PBRMaterial,
      checkCollisions = false,
    ) => {
      const disc = MeshBuilder.CreateDisc(
        name,
        { radius, arc: 0.5, tessellation: ARCH_SEGMENTS },
        scene,
      );
      // CreateDisc faces -Z by default; rotate PI around Y so front face points +Z into the room
      disc.position = Vector3.TransformCoordinates(new Vector3(x, y, z), root.getWorldMatrix());
      disc.rotation.y = wall.rotationY + Math.PI;
      disc.material = mat;
      disc.isPickable = false;
      if (checkCollisions) disc.checkCollisions = true;
      allMeshes.push(disc);
    };

    const addInwardFullDisc = (
      name: string,
      radius: number,
      x: number,
      y: number,
      z: number,
      mat: PBRMaterial,
      checkCollisions = false,
      extraRotY = 0,
    ) => {
      const disc = MeshBuilder.CreateDisc(
        name,
        { radius, arc: 1, tessellation: CIRCLE_SEGMENTS },
        scene,
      );
      disc.position = Vector3.TransformCoordinates(new Vector3(x, y, z), root.getWorldMatrix());
      disc.rotation.y = wall.rotationY + Math.PI + extraRotY;
      disc.material = mat;
      disc.isPickable = false;
      if (checkCollisions) disc.checkCollisions = true;
      allMeshes.push(disc);
    };

    const addInwardPointedArch = (
      name: string,
      halfWidth: number,
      archHeight: number,
      x: number,
      y: number,
      z: number,
      mat: PBRMaterial,
      checkCollisions = false,
    ) => {
      const archMesh = createPointedArchFillMesh(name, halfWidth, archHeight, scene);
      archMesh.position = Vector3.TransformCoordinates(new Vector3(x, y, z), root.getWorldMatrix());
      archMesh.rotation.y = wall.rotationY;
      archMesh.material = mat;
      archMesh.isPickable = false;
      if (checkCollisions) archMesh.checkCollisions = true;
      allMeshes.push(archMesh);
    };

    const addSill = (op: WindowOpeningRect, idx: number, thickness: number, overhangX: number, withApron: boolean) => {
      const w = op.width + overhangX * 2;
      const topY = op.bottomY + 0.004;
      addLocalBox(
        sillParts,
        `window_sill_${wall.id}_${idx}`,
        w,
        thickness,
        sillDepth,
        op.centerX,
        topY - thickness / 2,
        sillCenterZ,
      );
      if (withApron) {
        // Subtle recessed shadow-apron molding under the protruding interior sill lip
        addLocalBox(
          sillParts,
          `window_sill_apron_${wall.id}_${idx}`,
          w - 0.04,
          0.032,
          0.026,
          op.centerX,
          topY - thickness - 0.016,
          halfT + 0.013,
        );
      }
    };

    const addPerimeterFrame = (
      op: WindowOpeningRect,
      idx: number,
      frameW: number,
      bottomBarH = frameW,
    ) => {
      const h = op.topY - op.bottomY;
      const cy = (op.bottomY + op.topY) / 2;
      const innerH = Math.max(0.05, h - frameW - bottomBarH);
      const innerCy = op.bottomY + bottomBarH + innerH / 2;

      // Top head frame (full width)
      addLocalBox(
        frameParts,
        `window_head_${wall.id}_${idx}`,
        op.width,
        frameW,
        frameDepth,
        op.centerX,
        op.topY - frameW / 2,
        frameZ,
      );
      // Bottom sill track (full width)
      addLocalBox(
        frameParts,
        `window_bottom_${wall.id}_${idx}`,
        op.width,
        bottomBarH,
        frameDepth,
        op.centerX,
        op.bottomY + bottomBarH / 2,
        frameZ,
      );
      // Left & right jambs strictly inset between head & bottom track (zero corner overlap!)
      for (const sign of [-1, 1]) {
        addLocalBox(
          frameParts,
          `window_jamb_${wall.id}_${idx}_${sign > 0 ? 'r' : 'l'}`,
          frameW,
          innerH,
          frameDepth,
          op.centerX + sign * (op.width / 2 - frameW / 2),
          innerCy,
          frameZ,
        );
      }
    };

    if (style === 'industrial_end_window') {
      const op = openings[0];
      const h = op.topY - op.bottomY;
      const cy = (op.bottomY + op.topY) / 2;
      const frameW = 0.072;

      addSill(op, 0, 0.056, 0.06, true);
      addPerimeterFrame(op, 0, frameW);

      const innerW = op.width - frameW * 2;
      const innerH = h - frameW * 2;
      const cols = op.width >= 3.2 ? 4 : 3;
      const rows = h >= 2.1 ? 3 : 2;

      // Equal-spaced vertical primary mullions (slightly recessed inside outer frame -> zero Z-fighting)
      for (let c = 1; c < cols; c++) {
        const mx = op.centerX - innerW / 2 + (c / cols) * innerW;
        addLocalBox(
          frameParts,
          `window_ind_v_${wall.id}_${c}`,
          0.042,
          innerH,
          innerBarDepth,
          mx,
          cy,
          frameZ - 0.008,
        );
      }

      // Equal-spaced horizontal secondary glazing bars (recessed behind vertical mullions -> clean step)
      for (let r = 1; r < rows; r++) {
        const my = op.bottomY + frameW + (r / rows) * innerH;
        addLocalBox(
          frameParts,
          `window_ind_h_${wall.id}_${r}`,
          innerW,
          0.032,
          secondaryBarDepth,
          op.centerX,
          my,
          frameZ - 0.015,
        );
      }

      // Authentic industrial hopper/awning vent inner sash on upper center pane(s)
      const cellW = innerW / cols;
      const cellH = innerH / rows;
      const ventCols = cols >= 4 ? [1, 2] : [1];
      const ventRow = rows - 1;
      const ventY = op.bottomY + frameW + (ventRow + 0.5) * cellH;
      for (const vc of ventCols) {
        const vx = op.centerX - innerW / 2 + (vc + 0.5) * cellW;
        const insetW = cellW - 0.06;
        const insetH = cellH - 0.06;
        const sashT = 0.022;
        addLocalBox(frameParts, `window_ind_vent_t_${wall.id}_${vc}`, insetW, sashT, 0.028, vx, ventY + insetH / 2 - sashT / 2, frameZ + 0.006);
        addLocalBox(frameParts, `window_ind_vent_b_${wall.id}_${vc}`, insetW, sashT, 0.028, vx, ventY - insetH / 2 + sashT / 2, frameZ + 0.006);
        addLocalBox(frameParts, `window_ind_vent_l_${wall.id}_${vc}`, sashT, insetH - sashT * 2, 0.028, vx - insetW / 2 + sashT / 2, ventY, frameZ + 0.006);
        addLocalBox(frameParts, `window_ind_vent_r_${wall.id}_${vc}`, sashT, insetH - sashT * 2, 0.028, vx + insetW / 2 - sashT / 2, ventY, frameZ + 0.006);
      }

      addInwardPlane(`window_ind_glass_${wall.id}`, innerW, innerH, op.centerX, cy, glassZ, activeGlassMat, true);
      if (activeBackdropMat) {
        addInwardPlane(`window_ind_backdrop_${wall.id}`, op.width + 0.02, h + 0.02, op.centerX, cy, backdropZ, activeBackdropMat);
      }

      mergeWindowParts(frameParts, `window_ind_frame_${wall.id}`, darkMetalMat, allMeshes, {
        castShadow: true,
        shadowCasters,
        receiveShadows: true,
      });
      mergeWindowParts(sillParts, `window_ind_sill_${wall.id}`, sillDarkMat, allMeshes, {
        receiveShadows: true,
      });
    } else if (style === 'corner_slit') {
      const op = openings[0];
      const h = op.topY - op.bottomY;
      const cy = (op.bottomY + op.topY) / 2;
      const frameW = 0.052;

      // Flush architectural metal floor threshold spanning full reveal depth
      addLocalBox(
        sillParts,
        `window_slit_threshold_${wall.id}`,
        op.width,
        0.032,
        sillDepth - sillOverhang,
        op.centerX,
        0.016,
        (sillBackZ + halfT) / 2,
      );

      addPerimeterFrame(op, 0, frameW, 0.04);

      const innerW = op.width - frameW * 2;
      const innerH = h - frameW - 0.04;
      const transoms = Math.max(3, Math.floor(innerH / 1.05));
      for (let i = 1; i < transoms; i++) {
        const ty = op.bottomY + 0.04 + (i / transoms) * innerH;
        addLocalBox(
          frameParts,
          `window_slit_transom_${wall.id}_${i}`,
          innerW,
          0.034,
          innerBarDepth,
          op.centerX,
          ty,
          frameZ - 0.01,
        );
      }

      addInwardPlane(`window_slit_glass_${wall.id}`, innerW, innerH, op.centerX, op.bottomY + 0.04 + innerH / 2, glassZ, activeGlassMat, true);
      if (activeBackdropMat) {
        addInwardPlane(`window_slit_backdrop_${wall.id}`, op.width + 0.02, h + 0.02, op.centerX, cy, backdropZ, activeBackdropMat);
      }

      mergeWindowParts(frameParts, `window_slit_frame_${wall.id}`, darkMetalMat, allMeshes, {
        castShadow: true,
        shadowCasters,
        receiveShadows: true,
      });
      mergeWindowParts(sillParts, `window_slit_sill_${wall.id}`, sillDarkMat, allMeshes, {
        receiveShadows: true,
      });
    } else if (style === 'low_ribbon') {
      const op = openings[0];
      const h = op.topY - op.bottomY;
      const cy = (op.bottomY + op.topY) / 2;
      const frameW = 0.058;

      addSill(op, 0, 0.052, 0.05, true);
      addPerimeterFrame(op, 0, frameW);

      const innerW = op.width - frameW * 2;
      const innerH = h - frameW * 2;
      const bays = Math.max(3, Math.round(innerW / 1.35));

      for (let b = 1; b < bays; b++) {
        const mx = op.centerX - innerW / 2 + (b / bays) * innerW;
        addLocalBox(
          frameParts,
          `window_ribbon_mullion_${wall.id}_${b}`,
          0.042,
          innerH,
          innerBarDepth,
          mx,
          cy,
          frameZ - 0.008,
        );
      }

      addInwardPlane(`window_ribbon_glass_${wall.id}`, innerW, innerH, op.centerX, cy, glassZ, activeGlassMat, true);
      if (activeBackdropMat) {
        addInwardPlane(`window_ribbon_backdrop_${wall.id}`, op.width + 0.02, h + 0.02, op.centerX, cy, backdropZ, activeBackdropMat);
      }

      mergeWindowParts(frameParts, `window_ribbon_frame_${wall.id}`, darkMetalMat, allMeshes, {
        castShadow: true,
        shadowCasters,
        receiveShadows: true,
      });
      mergeWindowParts(sillParts, `window_ribbon_sill_${wall.id}`, sillStoneMat, allMeshes, {
        receiveShadows: true,
      });
    } else if (style === 'panoramic_landscape') {
      const op = openings[0];
      const h = op.topY - op.bottomY;
      const cy = (op.bottomY + op.topY) / 2;
      const frameW = 0.068;

      addSill(op, 0, 0.064, 0.08, true);
      addPerimeterFrame(op, 0, frameW);

      const innerW = op.width - frameW * 2;
      const innerH = h - frameW * 2;
      const bays = op.width >= 5.2 ? 4 : 3;

      // Slim vertical architectural mullions creating a balanced panoramic triptych / quadtych
      for (let b = 1; b < bays; b++) {
        const mx = op.centerX - innerW / 2 + (b / bays) * innerW;
        addLocalBox(
          frameParts,
          `window_panoramic_mullion_${wall.id}_${b}`,
          0.044,
          innerH,
          innerBarDepth,
          mx,
          cy,
          frameZ - 0.008,
        );
      }

      addInwardPlane(`window_panoramic_glass_${wall.id}`, innerW, innerH, op.centerX, cy, glassZ, activeGlassMat, true);
      if (activeBackdropMat) {
        addInwardPlane(`window_panoramic_backdrop_${wall.id}`, op.width + 0.02, h + 0.02, op.centerX, cy, backdropZ, activeBackdropMat);
      }

      mergeWindowParts(frameParts, `window_panoramic_frame_${wall.id}`, bronzeMetalMat, allMeshes, {
        castShadow: true,
        shadowCasters,
        receiveShadows: true,
      });
      mergeWindowParts(sillParts, `window_panoramic_sill_${wall.id}`, sillStoneMat, allMeshes, {
        receiveShadows: true,
      });
    } else if (style === 'arched_salon') {
      openings.forEach((op, idx) => {
        const r = op.width / 2;
        const rectH = op.topY - op.bottomY;
        const frameW = 0.066;
        const innerR = r - frameW;
        const impostH = 0.062;
        const lowerInnerW = op.width - frameW * 2;
        const lowerInnerBottom = op.bottomY + frameW;
        const lowerInnerTop = op.topY - impostH / 2;
        const lowerInnerH = Math.max(0.2, lowerInnerTop - lowerInnerBottom);
        const lowerInnerCy = (lowerInnerBottom + lowerInnerTop) / 2;

        // Classical protruding stone window sill with apron
        addSill(op, idx, 0.068, 0.09, true);

        // Bottom frame rail
        addLocalBox(
          frameParts,
          `window_arched_bottom_${wall.id}_${idx}`,
          op.width,
          frameW,
          frameDepth,
          op.centerX,
          op.bottomY + frameW / 2,
          frameZ,
        );

        // Left & right vertical jamb frames running up to the springing line
        for (const sign of [-1, 1]) {
          addLocalBox(
            frameParts,
            `window_arched_jamb_${wall.id}_${idx}_${sign > 0 ? 'r' : 'l'}`,
            frameW,
            rectH - frameW,
            frameDepth,
            op.centerX + sign * (r - frameW / 2),
            op.bottomY + frameW + (rectH - frameW) / 2,
            frameZ,
          );
        }

        // Classical impost transom bar (Kaempfer) right at the springing line
        addLocalBox(
          frameParts,
          `window_arched_impost_${wall.id}_${idx}`,
          op.width - frameW * 1.6,
          impostH,
          frameDepth * 0.96,
          op.centerX,
          op.topY,
          frameZ + 0.002,
        );

        // True 3D semicircular outer arch frame matching the carved wall arch
        const outerArchRing = createExtrudedArchRingMesh(
          `window_arched_outer_ring_${wall.id}_${idx}`,
          innerR,
          r + 0.004,
          frameDepth,
          ARCH_SEGMENTS,
          scene,
        );
        outerArchRing.position = new Vector3(op.centerX, op.topY, frameZ);
        outerArchRing.parent = root;
        frameParts.push(outerArchRing);

        // Concentric inner fanlight arch ring
        const fanInnerR = innerR * 0.44;
        const fanOuterR = fanInnerR + 0.032;
        const innerArchRing = createExtrudedArchRingMesh(
          `window_arched_inner_ring_${wall.id}_${idx}`,
          fanInnerR,
          fanOuterR,
          innerBarDepth,
          ARCH_SEGMENTS,
          scene,
        );
        innerArchRing.position = new Vector3(op.centerX, op.topY, frameZ - 0.008);
        innerArchRing.parent = root;
        frameParts.push(innerArchRing);

        // Radial fanlight spokes (45, 90, 135 deg) from inner ring to outer arch frame
        const spokeLen = innerR - fanInnerR;
        const spokeMidR = (fanInnerR + innerR) / 2;
        for (const deg of [45, 90, 135]) {
          const rad = (deg * Math.PI) / 180;
          const spoke = MeshBuilder.CreateBox(
            `window_arched_spoke_${wall.id}_${idx}_${deg}`,
            { width: spokeLen + 0.01, height: 0.028, depth: secondaryBarDepth },
            scene,
          );
          spoke.position = new Vector3(
            op.centerX + Math.cos(rad) * spokeMidR,
            op.topY + Math.sin(rad) * spokeMidR,
            frameZ - 0.012,
          );
          spoke.rotation.z = rad;
          spoke.parent = root;
          frameParts.push(spoke);
        }

        // Symmetrical lower French casement central meeting stile + 2 horizontal glazing bars
        addLocalBox(
          frameParts,
          `window_arched_center_stile_${wall.id}_${idx}`,
          0.048,
          lowerInnerH,
          innerBarDepth,
          op.centerX,
          lowerInnerCy,
          frameZ - 0.006,
        );

        for (let rIdx = 1; rIdx <= 2; rIdx++) {
          const barY = lowerInnerBottom + (rIdx / 3) * lowerInnerH;
          addLocalBox(
            frameParts,
            `window_arched_bar_h_${wall.id}_${idx}_${rIdx}`,
            lowerInnerW,
            0.028,
            secondaryBarDepth,
            op.centerX,
            barY,
            frameZ - 0.014,
          );
        }

        // Front-facing (+Z) glazing: rectangular lower pane + semicircular arch disc
        addInwardPlane(
          `window_arched_glass_rect_${wall.id}_${idx}`,
          op.width - frameW,
          rectH - frameW / 2,
          op.centerX,
          op.bottomY + frameW / 2 + (rectH - frameW / 2) / 2,
          glassZ,
          activeGlassMat,
          true,
        );
        addInwardArchDisc(
          `window_arched_glass_arch_${wall.id}_${idx}`,
          r - frameW * 0.4,
          op.centerX,
          op.topY,
          glassZ,
          activeGlassMat,
          false,
        );

        // Front-facing (+Z) parallax-recessed motif backdrop (omitted for clear_skybox & frosted_emissive)
        if (activeBackdropMat) {
          addInwardPlane(
            `window_arched_backdrop_rect_${wall.id}_${idx}`,
            op.width + 0.02,
            rectH + 0.02,
            op.centerX,
            op.bottomY + rectH / 2,
            backdropZ,
            activeBackdropMat,
          );
          addInwardArchDisc(
            `window_arched_backdrop_arch_${wall.id}_${idx}`,
            r + 0.015,
            op.centerX,
            op.topY,
            backdropZ,
            activeBackdropMat,
          );
        }
      });

      mergeWindowParts(frameParts, `window_arched_frame_${wall.id}`, salonWoodMat, allMeshes, {
        castShadow: true,
        shadowCasters,
        receiveShadows: true,
      });
      mergeWindowParts(sillParts, `window_arched_sill_${wall.id}`, sillStoneMat, allMeshes, {
        receiveShadows: true,
      });
    } else if (style === 'skyline_terrace') {
      const op = openings[0];
      const h = op.topY - op.bottomY;
      const cy = (op.bottomY + op.topY) / 2;
      const frameW = 0.078;

      addSill(op, 0, 0.062, 0.06, false);
      addPerimeterFrame(op, 0, frameW);

      const innerW = op.width - frameW * 2;
      const innerH = h - frameW * 2;
      const bays = Math.max(3, Math.round(innerW / 1.9));

      // Vertical curtain-wall structural mullions
      for (let b = 1; b < bays; b++) {
        const mx = op.centerX - innerW / 2 + (b / bays) * innerW;
        addLocalBox(
          frameParts,
          `window_skyline_mullion_${wall.id}_${b}`,
          0.052,
          innerH,
          innerBarDepth,
          mx,
          cy,
          frameZ - 0.008,
        );
      }

      // Upper horizontal curtain-wall transom bar at ~76% height
      const transomY = op.bottomY + frameW + innerH * 0.76;
      addLocalBox(
        frameParts,
        `window_skyline_transom_${wall.id}`,
        innerW,
        0.044,
        secondaryBarDepth,
        op.centerX,
        transomY,
        frameZ - 0.014,
      );

      // Architectural terrace balustrade handrail anchored to the sill with vertical stanchion posts
      const railH = Math.min(0.92, innerH * 0.42);
      const railY = op.bottomY + railH;
      const railZ = Math.min(halfT - 0.04, frameZ + frameDepth / 2 + 0.055);
      addLocalBox(
        railParts,
        `window_skyline_handrail_${wall.id}`,
        op.width - 0.04,
        0.044,
        0.052,
        op.centerX,
        railY,
        railZ,
      );

      // Vertical stanchions aligned to ends and curtain-wall mullions
      const postCount = bays;
      for (let p = 0; p <= postCount; p++) {
        const px =
          p === 0
            ? op.centerX - op.width / 2 + 0.06
            : p === postCount
              ? op.centerX + op.width / 2 - 0.06
              : op.centerX - innerW / 2 + (p / bays) * innerW;
        addLocalBox(
          railParts,
          `window_skyline_post_${wall.id}_${p}`,
          0.028,
          railH,
          0.032,
          px,
          op.bottomY + railH / 2,
          railZ,
        );
      }

      // Subtle lower safety-glass balustrade panel
      addInwardPlane(
        `window_skyline_balustrade_glass_${wall.id}`,
        op.width - 0.14,
        Math.max(0.2, railH - 0.1),
        op.centerX,
        op.bottomY + railH / 2 - 0.02,
        railZ - 0.016,
        glassMat,
      );

      addInwardPlane(`window_skyline_glass_${wall.id}`, innerW, innerH, op.centerX, cy, glassZ, activeGlassMat, true);
      if (activeBackdropMat) {
        addInwardPlane(`window_skyline_backdrop_${wall.id}`, op.width + 0.02, h + 0.02, op.centerX, cy, backdropZ, activeBackdropMat);
      }

      mergeWindowParts(frameParts, `window_skyline_frame_${wall.id}`, darkMetalMat, allMeshes, {
        castShadow: true,
        shadowCasters,
        receiveShadows: true,
      });
      mergeWindowParts(sillParts, `window_skyline_sill_${wall.id}`, sillDarkMat, allMeshes, {
        receiveShadows: true,
      });
      mergeWindowParts(railParts, `window_skyline_rail_${wall.id}`, handrailMat, allMeshes, {
        castShadow: true,
        shadowCasters,
        receiveShadows: true,
      });
    } else if (style === 'classic_mullioned_bays') {
      openings.forEach((op, idx) => {
        const h = op.topY - op.bottomY;
        const cy = (op.bottomY + op.topY) / 2;
        const frameW = 0.068;

        // Crisp white painted sill with subtle overhang & shadow apron
        addSill(op, idx, 0.056, 0.075, true);
        addPerimeterFrame(op, idx, frameW);

        const innerW = op.width - frameW * 2;
        const innerH = h - frameW * 2;
        const innerBottom = op.bottomY + frameW;

        // Prominent central horizontal transom dividing upper and lower 2x2 sashes
        const transomH = 0.072;
        const transomY = innerBottom + innerH * 0.5;
        addLocalBox(
          frameParts,
          `window_classic_transom_${wall.id}_${idx}`,
          innerW,
          transomH,
          frameDepth * 0.94,
          op.centerX,
          transomY,
          frameZ + 0.002,
        );

        // Build upper and lower 2x2 multi-pane casement halves (8 panes per tall bay)
        const halves: { y0: number; y1: number; tag: string }[] = [
          { y0: innerBottom, y1: transomY - transomH / 2, tag: 'lo' },
          { y0: transomY + transomH / 2, y1: innerBottom + innerH, tag: 'hi' },
        ];
        const sashW = 0.032;
        for (const half of halves) {
          const hh = half.y1 - half.y0;
          const hCy = (half.y0 + half.y1) / 2;
          // Recessed inner sash perimeter rails
          addLocalBox(frameParts, `window_classic_sash_t_${wall.id}_${idx}_${half.tag}`, innerW, sashW, innerBarDepth, op.centerX, half.y1 - sashW / 2, frameZ - 0.008);
          addLocalBox(frameParts, `window_classic_sash_b_${wall.id}_${idx}_${half.tag}`, innerW, sashW, innerBarDepth, op.centerX, half.y0 + sashW / 2, frameZ - 0.008);
          for (const sign of [-1, 1]) {
            addLocalBox(
              frameParts,
              `window_classic_sash_s_${wall.id}_${idx}_${half.tag}_${sign > 0 ? 'r' : 'l'}`,
              sashW,
              Math.max(0.05, hh - sashW * 2),
              innerBarDepth,
              op.centerX + sign * (innerW / 2 - sashW / 2),
              hCy,
              frameZ - 0.008,
            );
          }

          // Fine 2x2 muntin crossbars inside each half
          const paneW = Math.max(0.1, innerW - sashW * 2);
          const paneH = Math.max(0.1, hh - sashW * 2);
          addLocalBox(
            frameParts,
            `window_classic_muntin_v_${wall.id}_${idx}_${half.tag}`,
            0.032,
            paneH,
            secondaryBarDepth,
            op.centerX,
            hCy,
            frameZ - 0.012,
          );
          addLocalBox(
            frameParts,
            `window_classic_muntin_h_${wall.id}_${idx}_${half.tag}`,
            paneW,
            0.028,
            secondaryBarDepth,
            op.centerX,
            hCy,
            frameZ - 0.014,
          );
        }

        addInwardPlane(
          `window_classic_glass_${wall.id}_${idx}`,
          innerW,
          innerH,
          op.centerX,
          cy,
          glassZ,
          activeGlassMat,
          true,
        );
        if (activeBackdropMat) {
          addInwardPlane(
            `window_classic_backdrop_${wall.id}_${idx}`,
            op.width + 0.02,
            h + 0.02,
            op.centerX,
            cy,
            backdropZ,
            activeBackdropMat,
          );
        }
      });

      mergeWindowParts(frameParts, `window_classic_frame_${wall.id}`, whiteWoodMat, allMeshes, {
        castShadow: true,
        shadowCasters,
        receiveShadows: true,
      });
      mergeWindowParts(sillParts, `window_classic_sill_${wall.id}`, whiteSillMat, allMeshes, {
        receiveShadows: true,
      });
    } else if (style === 'circular_pivot') {
      const op = openings[0];
      const r = op.width / 2;
      const cy = (op.bottomY + op.topY) / 2;
      const outerFrameThick = 0.064;
      const innerR = r - outerFrameThick;

      // Outer matte-black steel circular casing ring fitted flush into the round wall reveal
      const outerRing = createExtrudedFullRingMesh(
        `window_circular_outer_ring_${wall.id}`,
        innerR,
        r + 0.006,
        frameDepth,
        CIRCLE_SEGMENTS,
        scene,
      );
      outerRing.position = new Vector3(op.centerX, cy, frameZ);
      outerRing.parent = root;
      frameParts.push(outerRing);

      // Sleek recessed perimeter steel liner trim ring at the reveal threshold
      const revealTrimRing = createExtrudedFullRingMesh(
        `window_circular_trim_ring_${wall.id}`,
        r - 0.018,
        r + 0.008,
        Math.min(0.036, wall.thickness * 0.14),
        CIRCLE_SEGMENTS,
        scene,
      );
      revealTrimRing.position = new Vector3(op.centerX, cy, frameZ + frameDepth * 0.45);
      revealTrimRing.parent = root;
      sillParts.push(revealTrimRing);

      // Top and bottom vertical pivot hinge pins connecting the outer ring to the pivoting sash
      for (const sign of [-1, 1]) {
        const pin = MeshBuilder.CreateCylinder(
          `window_circular_pivot_pin_${wall.id}_${sign > 0 ? 't' : 'b'}`,
          { diameter: 0.028, height: 0.055, tessellation: 12 },
          scene,
        );
        pin.position = new Vector3(op.centerX, cy + sign * (innerR - 0.008), frameZ);
        pin.parent = root;
        frameParts.push(pin);
      }

      // Pivoting inner circular sash rotated open around the vertical Y axis (~35 deg)
      const pivotAngle = 0.62;
      const sashOuterR = innerR - 0.016;
      const sashThick = 0.056;
      const sashInnerR = sashOuterR - sashThick;

      const pivotNode = new TransformNode(`window_circular_pivot_node_${wall.id}`, scene);
      pivotNode.position = new Vector3(op.centerX, cy, frameZ);
      pivotNode.rotation.y = pivotAngle;
      pivotNode.parent = root;
      pivotNode.computeWorldMatrix(true);

      const sashRing = createExtrudedFullRingMesh(
        `window_circular_sash_ring_${wall.id}`,
        sashInnerR,
        sashOuterR,
        frameDepth * 0.88,
        CIRCLE_SEGMENTS,
        scene,
      );
      sashRing.parent = pivotNode;
      frameParts.push(sashRing);

      // Small side latch handle mounted on the left edge of the pivoting sash
      const latchBase = MeshBuilder.CreateBox(
        `window_circular_latch_base_${wall.id}`,
        { width: 0.028, height: 0.085, depth: 0.044 },
        scene,
      );
      latchBase.position = new Vector3(-(sashOuterR - 0.01), 0, frameDepth * 0.35);
      latchBase.parent = pivotNode;
      frameParts.push(latchBase);

      const latchGrip = MeshBuilder.CreateBox(
        `window_circular_latch_grip_${wall.id}`,
        { width: 0.058, height: 0.022, depth: 0.022 },
        scene,
      );
      latchGrip.position = new Vector3(-(sashOuterR - 0.032), 0, frameDepth * 0.56);
      latchGrip.parent = pivotNode;
      frameParts.push(latchGrip);

      // Angled clear glass disc mounted inside the pivoting circular sash
      addInwardFullDisc(
        `window_circular_pivot_glass_${wall.id}`,
        sashInnerR + 0.006,
        op.centerX,
        cy,
        frameZ,
        glassMat,
        false,
        pivotAngle,
      );

      // Flat recessed glazing & collision barrier disc inside the circular wall cutout
      addInwardFullDisc(
        `window_circular_glass_${wall.id}`,
        innerR + 0.01,
        op.centerX,
        cy,
        glassZ,
        activeGlassMat,
        true,
      );

      if (activeBackdropMat) {
        addInwardFullDisc(
          `window_circular_backdrop_${wall.id}`,
          r + 0.015,
          op.centerX,
          cy,
          backdropZ,
          activeBackdropMat,
        );
      }

      mergeWindowParts(frameParts, `window_circular_frame_${wall.id}`, darkMetalMat, allMeshes, {
        castShadow: true,
        shadowCasters,
        receiveShadows: true,
      });
      mergeWindowParts(sillParts, `window_circular_sill_${wall.id}`, sillDarkMat, allMeshes, {
        receiveShadows: true,
      });
      pivotNode.dispose();
    } else if (style === 'bench_panoramic') {
      const op = openings[0];
      const h = op.topY - op.bottomY;
      const cy = (op.bottomY + op.topY) / 2;
      const frameW = 0.066;

      // Signature cantilevered warm natural-oak window bench protruding into the room
      const benchThickness = 0.082;
      const benchOverhangX = 0.12;
      const benchFrontZ = halfT + 0.36;
      const benchDepth = benchFrontZ - sillBackZ;
      const benchCenterZ = (sillBackZ + benchFrontZ) / 2;
      const benchW = op.width + benchOverhangX * 2;
      const benchTopY = op.bottomY + 0.004;

      addLocalBox(
        sillParts,
        `window_bench_slab_${wall.id}`,
        benchW,
        benchThickness,
        benchDepth,
        op.centerX,
        benchTopY - benchThickness / 2,
        benchCenterZ,
      );
      // Recessed shadow-plinth apron beneath the cantilevered bench
      const apronH = Math.min(0.15, Math.max(0.08, benchTopY - benchThickness - 0.18));
      addLocalBox(
        sillParts,
        `window_bench_apron_${wall.id}`,
        benchW - 0.08,
        apronH,
        benchDepth - 0.07,
        op.centerX,
        benchTopY - benchThickness - apronH / 2,
        benchCenterZ - 0.035,
      );

      addPerimeterFrame(op, 0, frameW);

      const innerW = op.width - frameW * 2;
      const innerH = h - frameW * 2;
      const innerBottom = op.bottomY + frameW;

      // Asymmetric modern vertical mullion(s) matching contemporary gallery glazing
      const mullionFractions = op.width >= 4.2 ? [0.28, 0.72] : [0.32];
      mullionFractions.forEach((frac, mIdx) => {
        const mx = op.centerX - innerW / 2 + innerW * frac;
        addLocalBox(
          frameParts,
          `window_bench_mullion_${wall.id}_${mIdx}`,
          0.056,
          innerH,
          frameDepth * 0.92,
          mx,
          cy,
          frameZ - 0.004,
        );
      });

      // Clean mid-upper horizontal transom bar (~56% height)
      const transomY = innerBottom + innerH * 0.56;
      addLocalBox(
        frameParts,
        `window_bench_transom_${wall.id}`,
        innerW,
        0.048,
        innerBarDepth,
        op.centerX,
        transomY,
        frameZ - 0.01,
      );

      addInwardPlane(`window_bench_glass_${wall.id}`, innerW, innerH, op.centerX, cy, glassZ, activeGlassMat, true);
      if (activeBackdropMat) {
        addInwardPlane(
          `window_bench_backdrop_${wall.id}`,
          op.width + 0.02,
          h + 0.02,
          op.centerX,
          cy,
          backdropZ,
          activeBackdropMat,
        );
      }

      mergeWindowParts(frameParts, `window_bench_frame_${wall.id}`, darkMetalMat, allMeshes, {
        castShadow: true,
        shadowCasters,
        receiveShadows: true,
      });
      mergeWindowParts(sillParts, `window_bench_sill_${wall.id}`, warmBenchWoodMat, allMeshes, {
        castShadow: true,
        shadowCasters,
        receiveShadows: true,
        checkCollisions: true,
      });
    } else if (style === 'oriental_pointed_arch') {
      const ironParts: Mesh[] = [];
      const brassParts: Mesh[] = [];
      const hingeNodes: TransformNode[] = [];

      // Group openings in pairs: [lowerRect, upperPointedArch] per bay
      for (let i = 0; i < openings.length; i += 2) {
        const rectOp = openings[i];
        const archOp = openings[i + 1];
        const bayIdx = i / 2;

        // --- 1. Lower rectangular casement window ---
        const rectH = rectOp.topY - rectOp.bottomY;
        const rectCy = (rectOp.bottomY + rectOp.topY) / 2;
        const frameW = 0.068;

        // Warm carved stone windowsill + stepped interior stone casing surround
        addSill(rectOp, bayIdx, 0.068, 0.14, true);

        const casingW = 0.11;
        const casingD = 0.042;
        const casingZ = halfT + casingD / 2;
        // Left & right carved stone pilasters flanking the lower window
        for (const sign of [-1, 1]) {
          addLocalBox(
            sillParts,
            `window_oriental_casing_jamb_${wall.id}_${bayIdx}_${sign > 0 ? 'r' : 'l'}`,
            casingW,
            rectH + 0.18,
            casingD,
            rectOp.centerX + sign * (rectOp.width / 2 + casingW / 2),
            rectCy + 0.06,
            casingZ,
          );
        }
        // Carved stone lintel cornice between lower casement and upper pointed-arch tympanum
        const lintelY = archOp ? (rectOp.topY + archOp.bottomY) / 2 : rectOp.topY + 0.11;
        addLocalBox(
          sillParts,
          `window_oriental_casing_lintel_${wall.id}_${bayIdx}`,
          rectOp.width + casingW * 2 + 0.08,
          0.16,
          casingD + 0.022,
          rectOp.centerX,
          lintelY,
          halfT + (casingD + 0.022) / 2,
        );

        // Rich oiled-wood outer perimeter frame
        addPerimeterFrame(rectOp, bayIdx, frameW);

        const innerW = rectOp.width - frameW * 2;
        const innerH = rectH - frameW * 2;
        const innerBottom = rectOp.bottomY + frameW;

        // Upper rectangular transom bar (~78% height)
        const transomH = 0.056;
        const transomY = innerBottom + innerH * 0.78;
        addLocalBox(
          frameParts,
          `window_oriental_transom_${wall.id}_${bayIdx}`,
          innerW,
          transomH,
          frameDepth * 0.92,
          rectOp.centerX,
          transomY,
          frameZ,
        );

        // Twin wooden casements below the transom: right closed, left swung slightly open inward
        const casementBottom = innerBottom;
        const casementTop = transomY - transomH / 2;
        const casementH = Math.max(0.2, casementTop - casementBottom);
        const casementCy = (casementBottom + casementTop) / 2;
        const leafW = innerW / 2 - 0.008;
        const stileW = 0.048;
        const sashD = frameDepth * 0.72;

        // Right casement (closed)
        const rightCx = rectOp.centerX + innerW / 4;
        addLocalBox(frameParts, `window_oriental_rc_t_${wall.id}_${bayIdx}`, leafW, stileW, sashD, rightCx, casementTop - stileW / 2, frameZ + 0.006);
        addLocalBox(frameParts, `window_oriental_rc_b_${wall.id}_${bayIdx}`, leafW, stileW, sashD, rightCx, casementBottom + stileW / 2, frameZ + 0.006);
        addLocalBox(frameParts, `window_oriental_rc_l_${wall.id}_${bayIdx}`, stileW, casementH - stileW * 2, sashD, rightCx - leafW / 2 + stileW / 2, casementCy, frameZ + 0.006);
        addLocalBox(frameParts, `window_oriental_rc_r_${wall.id}_${bayIdx}`, stileW, casementH - stileW * 2, sashD, rightCx + leafW / 2 - stileW / 2, casementCy, frameZ + 0.006);

        // Brass casement latch handle on the closed right casement meeting stile
        addLocalBox(
          brassParts,
          `window_oriental_latch_${wall.id}_${bayIdx}`,
          0.022,
          0.095,
          0.028,
          rightCx - leafW / 2 + stileW * 0.55,
          casementCy,
          frameZ + sashD / 2 + 0.014,
        );
        addLocalBox(
          brassParts,
          `window_oriental_latch_bar_${wall.id}_${bayIdx}`,
          0.075,
          0.018,
          0.018,
          rightCx - leafW / 2 + stileW * 0.55,
          casementCy + 0.01,
          frameZ + sashD / 2 + 0.032,
        );

        // Left casement hinged at the left jamb and swung open inward (~34 deg)
        const hingeNode = new TransformNode(`window_oriental_hinge_${wall.id}_${bayIdx}`, scene);
        hingeNode.position = new Vector3(rectOp.centerX - innerW / 2, casementCy, frameZ + 0.006);
        hingeNode.rotation.y = -0.58;
        hingeNode.parent = root;
        hingeNode.computeWorldMatrix(true);

        const addHingedBox = (name: string, w: number, hBox: number, d: number, x: number, y: number, z: number) => {
          const b = MeshBuilder.CreateBox(name, { width: w, height: hBox, depth: d }, scene);
          b.position = new Vector3(x, y, z);
          b.parent = hingeNode;
          frameParts.push(b);
        };
        addHingedBox(`window_oriental_lc_t_${wall.id}_${bayIdx}`, leafW, stileW, sashD, leafW / 2, casementH / 2 - stileW / 2, 0);
        addHingedBox(`window_oriental_lc_b_${wall.id}_${bayIdx}`, leafW, stileW, sashD, leafW / 2, -casementH / 2 + stileW / 2, 0);
        addHingedBox(`window_oriental_lc_l_${wall.id}_${bayIdx}`, stileW, casementH - stileW * 2, sashD, stileW / 2, 0, 0);
        addHingedBox(`window_oriental_lc_r_${wall.id}_${bayIdx}`, stileW, casementH - stileW * 2, sashD, leafW - stileW / 2, 0, 0);

        // Glass pane inside the swung-open left casement leaf
        const leafGlass = MeshBuilder.CreatePlane(
          `window_oriental_lc_glass_${wall.id}_${bayIdx}`,
          { width: Math.max(0.08, leafW - stileW * 1.8), height: Math.max(0.08, casementH - stileW * 1.8) },
          scene,
        );
        leafGlass.position = Vector3.TransformCoordinates(new Vector3(leafW / 2, 0, 0), hingeNode.getWorldMatrix());
        leafGlass.rotation.y = wall.rotationY + Math.PI - 0.58;
        leafGlass.material = glassMat;
        leafGlass.isPickable = false;
        allMeshes.push(leafGlass);
        hingeNodes.push(hingeNode);

        // Decorative wrought-iron exterior security grille with intersection nodes
        const grilleZ = glassZ + 0.012;
        const vBars = 4;
        const hBars = 5;
        const barThick = 0.016;
        for (let c = 1; c <= vBars; c++) {
          const gx = rectOp.centerX - innerW / 2 + (c / (vBars + 1)) * innerW;
          addLocalBox(ironParts, `window_oriental_grille_v_${wall.id}_${bayIdx}_${c}`, barThick, innerH, barThick, gx, rectCy, grilleZ);
        }
        for (let rIdx = 1; rIdx <= hBars; rIdx++) {
          const gy = innerBottom + (rIdx / (hBars + 1)) * innerH;
          addLocalBox(ironParts, `window_oriental_grille_h_${wall.id}_${bayIdx}_${rIdx}`, innerW, barThick, barThick, rectOp.centerX, gy, grilleZ);
          for (let c = 1; c <= vBars; c++) {
            const gx = rectOp.centerX - innerW / 2 + (c / (vBars + 1)) * innerW;
            addLocalBox(
              ironParts,
              `window_oriental_grille_node_${wall.id}_${bayIdx}_${rIdx}_${c}`,
              0.032,
              0.032,
              0.024,
              gx,
              gy,
              grilleZ,
            );
          }
        }

        addInwardPlane(
          `window_oriental_glass_rect_${wall.id}_${bayIdx}`,
          innerW,
          innerH,
          rectOp.centerX,
          rectCy,
          glassZ,
          activeGlassMat,
          true,
        );
        if (activeBackdropMat) {
          addInwardPlane(
            `window_oriental_backdrop_rect_${wall.id}_${bayIdx}`,
            rectOp.width + 0.02,
            rectH + 0.02,
            rectOp.centerX,
            rectCy,
            backdropZ,
            activeBackdropMat,
          );
        }

        // --- 2. Upper pointed-arch tympanum lattice window ---
        if (archOp) {
          const hw = archOp.width / 2;
          const ah = archOp.archHeight ?? archOp.width * 0.58;
          const archFrameT = 0.058;
          const archInnerHw = hw - archFrameT;
          const archInnerAh = Math.max(archInnerHw * 1.06, ah - archFrameT * 1.15);

          // Pointed-arch wooden outer frame + bottom base rail
          const archRing = createExtrudedPointedArchRingMesh(
            `window_oriental_arch_ring_${wall.id}_${bayIdx}`,
            hw,
            ah,
            archFrameT,
            frameDepth,
            scene,
          );
          archRing.position = new Vector3(archOp.centerX, archOp.topY, frameZ);
          archRing.parent = root;
          frameParts.push(archRing);

          addLocalBox(
            frameParts,
            `window_oriental_arch_base_${wall.id}_${bayIdx}`,
            archOp.width,
            archFrameT,
            frameDepth,
            archOp.centerX,
            archOp.topY + archFrameT / 2,
            frameZ,
          );

          // Geometric Ottoman diagonal diamond lattice inside the pointed arch
          const { d: inD, R: inR, effectiveAh: inEffAh } = getPointedArchParams(archInnerHw, archInnerAh);
          const latticeBaseY = archOp.topY + archFrameT;
          const latticeSlope = 1.15; // ~49 deg diagonal crisscross
          const latticeSpacing = 0.22;
          const latticeBarW = 0.022;
          const latticeDepth = secondaryBarDepth;

          const clipLineToPointedArch = (slope: number, interceptY: number): [[number, number], [number, number]] | null => {
            // Sample along X across [-archInnerHw, +archInnerHw] to find exact entry/exit inside the pointed arch
            const steps = 48;
            let firstPt: [number, number] | null = null;
            let lastPt: [number, number] | null = null;
            for (let s = 0; s <= steps; s++) {
              const lx = -archInnerHw + (s / steps) * (archInnerHw * 2);
              const ly = slope * lx + interceptY;
              if (ly < 0 || ly > inEffAh) continue;
              const maxXAtY = Math.sqrt(Math.max(0, inR * inR - ly * ly)) - inD;
              if (Math.abs(lx) <= maxXAtY) {
                if (!firstPt) firstPt = [lx, ly];
                lastPt = [lx, ly];
              }
            }
            if (!firstPt || !lastPt) return null;
            if (Math.hypot(lastPt[0] - firstPt[0], lastPt[1] - firstPt[1]) < 0.06) return null;
            return [firstPt, lastPt];
          };

          for (const dir of [-1, 1]) {
            const slope = dir * latticeSlope;
            for (let k = -4; k <= 6; k++) {
              const interceptY = k * latticeSpacing;
              const seg = clipLineToPointedArch(slope, interceptY);
              if (!seg) continue;
              const [[x0, y0], [x1, y1]] = seg;
              const len = Math.hypot(x1 - x0, y1 - y0);
              const mx = (x0 + x1) / 2;
              const my = (y0 + y1) / 2;
              const angle = Math.atan2(y1 - y0, x1 - x0);
              const rib = MeshBuilder.CreateBox(
                `window_oriental_lattice_${wall.id}_${bayIdx}_${dir > 0 ? 'p' : 'n'}_${k}`,
                { width: len, height: latticeBarW, depth: latticeDepth },
                scene,
              );
              rib.position = new Vector3(archOp.centerX + mx, latticeBaseY + my, frameZ - 0.01);
              rib.rotation.z = angle;
              rib.parent = root;
              frameParts.push(rib);
            }
          }

          // Pointed-arch glass & backdrop
          addInwardPointedArch(
            `window_oriental_glass_arch_${wall.id}_${bayIdx}`,
            hw - archFrameT * 0.4,
            ah - archFrameT * 0.4,
            archOp.centerX,
            archOp.topY,
            glassZ,
            activeGlassMat,
            false,
          );
          if (activeBackdropMat) {
            addInwardPointedArch(
              `window_oriental_backdrop_arch_${wall.id}_${bayIdx}`,
              hw + 0.015,
              ah + 0.015,
              archOp.centerX,
              archOp.topY,
              backdropZ,
              activeBackdropMat,
              false,
            );
          }
        }
      }

      mergeWindowParts(frameParts, `window_oriental_frame_${wall.id}`, orientalWoodMat, allMeshes, {
        castShadow: true,
        shadowCasters,
        receiveShadows: true,
      });
      mergeWindowParts(sillParts, `window_oriental_sill_${wall.id}`, orientalStoneMat, allMeshes, {
        castShadow: true,
        shadowCasters,
        receiveShadows: true,
      });
      mergeWindowParts(ironParts, `window_oriental_grille_${wall.id}`, orientalIronMat, allMeshes, {
        castShadow: true,
        shadowCasters,
        receiveShadows: true,
      });
      mergeWindowParts(brassParts, `window_oriental_hardware_${wall.id}`, orientalBrassMat, allMeshes, {
        receiveShadows: true,
      });
      for (const node of hingeNodes) {
        node.dispose();
      }
    }

    root.dispose();
  }
}

/**
 * Builds a solid 3D extruded semicircular arch ring in the XY plane (angle 0..PI),
 * extruded symmetrically along Z (-depth/2 .. +depth/2).
 */
function createExtrudedArchRingMesh(
  name: string,
  innerRadius: number,
  outerRadius: number,
  depth: number,
  segments: number,
  scene: Scene,
): Mesh {
  const halfD = depth / 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushQuad = (a: Vector3, b: Vector3, c: Vector3, d: Vector3) => {
    const base = positions.length / 3;
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI;
    const a1 = ((i + 1) / segments) * Math.PI;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const o0f = new Vector3(c0 * outerRadius, s0 * outerRadius, halfD);
    const o1f = new Vector3(c1 * outerRadius, s1 * outerRadius, halfD);
    const i1f = new Vector3(c1 * innerRadius, s1 * innerRadius, halfD);
    const i0f = new Vector3(c0 * innerRadius, s0 * innerRadius, halfD);

    const o0b = new Vector3(c0 * outerRadius, s0 * outerRadius, -halfD);
    const o1b = new Vector3(c1 * outerRadius, s1 * outerRadius, -halfD);
    const i1b = new Vector3(c1 * innerRadius, s1 * innerRadius, -halfD);
    const i0b = new Vector3(c0 * innerRadius, s0 * innerRadius, -halfD);

    // Front face (+Z)
    pushQuad(o0f, i0f, i1f, o1f);
    // Back face (-Z)
    pushQuad(o0b, o1b, i1b, i0b);
    // Inner intrados (facing center)
    pushQuad(i0f, i0b, i1b, i1f);
    // Outer extrados (facing outward)
    pushQuad(o0f, o1f, o1b, o0b);
  }

  // End caps at angle 0 (right) and PI (left)
  pushQuad(
    new Vector3(innerRadius, 0, halfD),
    new Vector3(outerRadius, 0, halfD),
    new Vector3(outerRadius, 0, -halfD),
    new Vector3(innerRadius, 0, -halfD),
  );
  pushQuad(
    new Vector3(-outerRadius, 0, halfD),
    new Vector3(-innerRadius, 0, halfD),
    new Vector3(-innerRadius, 0, -halfD),
    new Vector3(-outerRadius, 0, -halfD),
  );

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);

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
 * Builds a closed 360-degree solid 3D extruded circular ring in the XY plane,
 * extruded symmetrically along Z (-depth/2 .. +depth/2).
 */
function createExtrudedFullRingMesh(
  name: string,
  innerRadius: number,
  outerRadius: number,
  depth: number,
  segments: number,
  scene: Scene,
): Mesh {
  const halfD = depth / 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushQuad = (a: Vector3, b: Vector3, c: Vector3, d: Vector3) => {
    const base = positions.length / 3;
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);

    const o0f = new Vector3(c0 * outerRadius, s0 * outerRadius, halfD);
    const o1f = new Vector3(c1 * outerRadius, s1 * outerRadius, halfD);
    const i1f = new Vector3(c1 * innerRadius, s1 * innerRadius, halfD);
    const i0f = new Vector3(c0 * innerRadius, s0 * innerRadius, halfD);

    const o0b = new Vector3(c0 * outerRadius, s0 * outerRadius, -halfD);
    const o1b = new Vector3(c1 * outerRadius, s1 * outerRadius, -halfD);
    const i1b = new Vector3(c1 * innerRadius, s1 * innerRadius, -halfD);
    const i0b = new Vector3(c0 * innerRadius, s0 * innerRadius, -halfD);

    pushQuad(o0f, i0f, i1f, o1f);
    pushQuad(o0b, o1b, i1b, i0b);
    pushQuad(i0f, i0b, i1b, i1f);
    pushQuad(o0f, o1f, o1b, o0b);
  }

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);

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
 * Builds a solid 3D extruded two-center pointed-arch frame ring in the XY plane
 * from right springing (+halfWidth, 0) through apex (0, archHeight) to left springing (-halfWidth, 0).
 */
function createExtrudedPointedArchRingMesh(
  name: string,
  outerHalfWidth: number,
  outerArchHeight: number,
  thickness: number,
  depth: number,
  scene: Scene,
): Mesh {
  const halfD = depth / 2;
  const innerHalfWidth = Math.max(0.08, outerHalfWidth - thickness);
  const innerArchHeight = Math.max(innerHalfWidth * 1.06, outerArchHeight - thickness * 1.15);

  const outerPts = samplePointedArchPoints(0, 0, outerHalfWidth, outerArchHeight, POINTED_ARCH_HALF_SEGMENTS);
  const innerPts = samplePointedArchPoints(0, 0, innerHalfWidth, innerArchHeight, POINTED_ARCH_HALF_SEGMENTS);

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushQuad = (a: Vector3, b: Vector3, c: Vector3, d: Vector3) => {
    const base = positions.length / 3;
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (let i = 0; i < outerPts.length - 1; i++) {
    const [ox0, oy0] = outerPts[i];
    const [ox1, oy1] = outerPts[i + 1];
    const [ix0, iy0] = innerPts[i];
    const [ix1, iy1] = innerPts[i + 1];

    const o0f = new Vector3(ox0, oy0, halfD);
    const o1f = new Vector3(ox1, oy1, halfD);
    const i1f = new Vector3(ix1, iy1, halfD);
    const i0f = new Vector3(ix0, iy0, halfD);

    const o0b = new Vector3(ox0, oy0, -halfD);
    const o1b = new Vector3(ox1, oy1, -halfD);
    const i1b = new Vector3(ix1, iy1, -halfD);
    const i0b = new Vector3(ix0, iy0, -halfD);

    pushQuad(o0f, i0f, i1f, o1f);
    pushQuad(o0b, o1b, i1b, i0b);
    pushQuad(i0f, i0b, i1b, i1f);
    pushQuad(o0f, o1f, o1b, o0b);
  }

  // Bottom springing end caps
  pushQuad(
    new Vector3(innerHalfWidth, 0, halfD),
    new Vector3(outerHalfWidth, 0, halfD),
    new Vector3(outerHalfWidth, 0, -halfD),
    new Vector3(innerHalfWidth, 0, -halfD),
  );
  pushQuad(
    new Vector3(-outerHalfWidth, 0, halfD),
    new Vector3(-innerHalfWidth, 0, halfD),
    new Vector3(-innerHalfWidth, 0, -halfD),
    new Vector3(-outerHalfWidth, 0, -halfD),
  );

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);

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
 * Builds a flat front-facing (+Z) triangulated pointed-arch fill mesh for glazing or backdrops.
 */
function createPointedArchFillMesh(
  name: string,
  halfWidth: number,
  archHeight: number,
  scene: Scene,
): Mesh {
  const pts = samplePointedArchPoints(0, 0, halfWidth, archHeight, POINTED_ARCH_HALF_SEGMENTS);
  const flatCoords: number[] = [];
  for (const [px, py] of pts) {
    flatCoords.push(px, py);
  }
  const triIndices = earcut(flatCoords, undefined, 2);

  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const safeW = Math.max(0.01, halfWidth * 2);
  const safeH = Math.max(0.01, archHeight);

  for (const [px, py] of pts) {
    positions.push(px, py, 0);
    normals.push(0, 0, 1);
    uvs.push((px + halfWidth) / safeW, py / safeH);
  }
  for (let i = 0; i < triIndices.length; i += 3) {
    // Swap winding for +Z normal in Babylon's left-handed coordinate system
    indices.push(triIndices[i], triIndices[i + 2], triIndices[i + 1]);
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

/**
 * Draws a filled ellipse using standard CanvasRenderingContext2D transforms so it
 * remains strictly compatible with Babylon's ICanvasRenderingContext interface.
 */
function fillEllipse(
  ctx: ReturnType<DynamicTexture['getContext']>,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(rx, ry);
  ctx.beginPath();
  ctx.arc(0, 0, 1, 0, Math.PI * 2);
  ctx.restore();
  ctx.fill();
}

/**
 * Generates a soft sunlit daylight sky & painterly clouds PBR backdrop material.
 */
function createDaylightSkyBackdropMaterial(name: string, scene: Scene): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  mat.albedoColor = Color3.FromHexString('#e4f0fb');
  mat.emissiveColor = Color3.FromHexString('#d6e8fa').scale(0.95);
  mat.roughness = 0.85;
  mat.metallic = 0;

  try {
    const tex = new DynamicTexture(`${name}_tex`, { width: 512, height: 512 }, scene, false);
    const ctx = tex.getContext();
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 0, 512);
      grad.addColorStop(0, '#89b8e6');
      grad.addColorStop(0.45, '#c6dff6');
      grad.addColorStop(0.82, '#edf4fb');
      grad.addColorStop(1, '#f7f3eb');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 512, 512);

      // Soft sunlit cloud puffs
      const clouds: [number, number, number, number][] = [
        [110, 140, 120, 38],
        [240, 115, 145, 44],
        [390, 165, 130, 36],
        [170, 250, 160, 42],
        [350, 280, 150, 38],
      ];
      for (const [cx, cy, rx, ry] of clouds) {
        const cg = ctx.createRadialGradient(cx, cy - ry * 0.2, ry * 0.15, cx, cy, rx);
        cg.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
        cg.addColorStop(0.55, 'rgba(255, 255, 255, 0.28)');
        cg.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = cg;
        fillEllipse(ctx, cx, cy, rx, ry);
      }
      tex.update();
      mat.albedoTexture = tex;
      mat.emissiveTexture = tex;
    }
  } catch {
    // Headless NullEngine fallback uses solid sky color
  }

  return mat;
}

/**
 * Generates a high-resolution painterly panoramic landscape backdrop with atmospheric
 * sky, layered distant mountain ridges, rolling sunlit hills, structured trees, and a garden meadow.
 */
function createPanoramicLandscapeMaterial(name: string, scene: Scene): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  mat.albedoColor = Color3.FromHexString('#7d9e6b');
  mat.emissiveColor = Color3.FromHexString('#7d9e6b').scale(0.65);
  mat.roughness = 0.85;
  mat.metallic = 0;

  try {
    const W = 1024;
    const H = 512;
    const tex = new DynamicTexture(`${name}_tex`, { width: W, height: H }, scene, false);
    const ctx = tex.getContext();
    if (ctx) {
      // 1. Atmospheric sunlit sky gradient
      const skyGrad = ctx.createLinearGradient(0, 0, 0, H * 0.62);
      skyGrad.addColorStop(0, '#78aad9');
      skyGrad.addColorStop(0.45, '#b6d5ee');
      skyGrad.addColorStop(0.82, '#e6eff5');
      skyGrad.addColorStop(1, '#f5ecd9');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, W, H);

      // Subtle warm sun halo on upper left
      const sunGrad = ctx.createRadialGradient(W * 0.22, H * 0.2, 12, W * 0.22, H * 0.2, 240);
      sunGrad.addColorStop(0, 'rgba(255, 250, 232, 0.85)');
      sunGrad.addColorStop(0.35, 'rgba(255, 244, 214, 0.35)');
      sunGrad.addColorStop(1, 'rgba(255, 244, 214, 0)');
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, W, H * 0.65);

      // Soft cirrus/cumulus clouds
      const clouds: [number, number, number, number][] = [
        [210, 95, 160, 32],
        [460, 78, 190, 38],
        [740, 110, 175, 34],
        [890, 82, 130, 28],
        [610, 148, 150, 26],
      ];
      for (const [cx, cy, rx, ry] of clouds) {
        const cg = ctx.createRadialGradient(cx, cy - ry * 0.2, ry * 0.1, cx, cy, rx);
        cg.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
        cg.addColorStop(0.55, 'rgba(248, 251, 255, 0.25)');
        cg.addColorStop(1, 'rgba(248, 251, 255, 0)');
        ctx.fillStyle = cg;
        fillEllipse(ctx, cx, cy, rx, ry);
      }

      // 2. Distant blue-grey mountain ridge (aerial perspective)
      ctx.fillStyle = '#9bb1c4';
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 16) {
        const y = H * 0.52 - Math.sin(x * 0.0055) * 34 - Math.sin(x * 0.014 + 1.2) * 18;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fill();

      // 3. Mid-distant sage hills
      const midHillGrad = ctx.createLinearGradient(0, H * 0.5, 0, H * 0.78);
      midHillGrad.addColorStop(0, '#7d9986');
      midHillGrad.addColorStop(1, '#587556');
      ctx.fillStyle = midHillGrad;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 16) {
        const y = H * 0.60 - Math.sin(x * 0.007 + 2.4) * 24 - Math.cos(x * 0.018) * 10;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fill();

      // 4. Rolling sunlit foreground meadow
      const meadowGrad = ctx.createLinearGradient(0, H * 0.66, 0, H);
      meadowGrad.addColorStop(0, '#6c8d4f');
      meadowGrad.addColorStop(0.55, '#4f7139');
      meadowGrad.addColorStop(1, '#375229');
      ctx.fillStyle = meadowGrad;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 16) {
        const y = H * 0.72 - Math.sin(x * 0.006 + 0.7) * 16;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fill();

      // 5. Structured trees (trunks + sunlit & shaded layered canopies)
      const drawTree = (tx: number, baseY: number, scale: number, isCypress: boolean) => {
        ctx.fillStyle = '#43382e';
        const trunkW = 5 * scale;
        const trunkH = 38 * scale;
        ctx.fillRect(tx - trunkW / 2, baseY - trunkH, trunkW, trunkH);

        if (isCypress) {
          ctx.fillStyle = '#2d4a2b';
          fillEllipse(ctx, tx, baseY - 62 * scale, 14 * scale, 48 * scale);
          ctx.fillStyle = 'rgba(130, 165, 86, 0.45)';
          fillEllipse(ctx, tx - 4 * scale, baseY - 68 * scale, 7 * scale, 36 * scale);
        } else {
          // Shaded lower crown
          ctx.fillStyle = '#2e4d27';
          fillEllipse(ctx, tx + 6 * scale, baseY - 48 * scale, 34 * scale, 24 * scale);
          // Mid crown
          ctx.fillStyle = '#476e36';
          fillEllipse(ctx, tx, baseY - 58 * scale, 32 * scale, 26 * scale);
          // Sunlit upper-left foliage highlight
          ctx.fillStyle = '#7da354';
          fillEllipse(ctx, tx - 10 * scale, baseY - 68 * scale, 20 * scale, 16 * scale);
        }
      };

      const trees: [number, number, number, boolean][] = [
        [95, H * 0.78, 1.35, false],
        [170, H * 0.75, 0.95, true],
        [205, H * 0.76, 1.1, true],
        [335, H * 0.72, 0.75, false],
        [490, H * 0.70, 0.68, false],
        [660, H * 0.73, 0.85, true],
        [705, H * 0.74, 1.0, false],
        [845, H * 0.77, 1.25, false],
        [940, H * 0.79, 1.15, true],
      ];
      for (const [tx, ty, sc, cy] of trees) {
        drawTree(tx, ty, sc, cy);
      }

      // 6. Subtle limestone garden terrace wall along very bottom edge
      ctx.fillStyle = '#c8c0b2';
      ctx.fillRect(0, H * 0.92, W, H * 0.08);
      ctx.fillStyle = 'rgba(255, 252, 244, 0.45)';
      ctx.fillRect(0, H * 0.92, W, 4);

      tex.update();
      mat.albedoTexture = tex;
      mat.emissiveTexture = tex;
    }
  } catch {
    // Headless NullEngine fallback
  }

  return mat;
}

/**
 * Generates a high-resolution atmospheric golden-hour / twilight city skyline backdrop
 * with layered skyscrapers, architectural setbacks/spires, and organically lit window grids.
 */
function createSkylineBackdropMaterial(name: string, scene: Scene): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  mat.albedoColor = Color3.FromHexString('#7d96b3');
  mat.emissiveColor = Color3.FromHexString('#d6b28d').scale(0.68);
  mat.roughness = 0.75;
  mat.metallic = 0;

  try {
    const W = 1024;
    const H = 512;
    const tex = new DynamicTexture(`${name}_tex`, { width: W, height: H }, scene, false);
    const ctx = tex.getContext();
    if (ctx) {
      // 1. Rich twilight / golden-hour sky gradient
      const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
      skyGrad.addColorStop(0, '#365073');
      skyGrad.addColorStop(0.32, '#5e7da3');
      skyGrad.addColorStop(0.58, '#b4a8b8');
      skyGrad.addColorStop(0.76, '#edb88b');
      skyGrad.addColorStop(0.88, '#c9886b');
      skyGrad.addColorStop(1, '#262b36');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, W, H);

      // Warm horizon sun glow
      const glow = ctx.createRadialGradient(W * 0.62, H * 0.74, 20, W * 0.62, H * 0.74, 340);
      glow.addColorStop(0, 'rgba(255, 224, 178, 0.78)');
      glow.addColorStop(0.45, 'rgba(245, 180, 128, 0.28)');
      glow.addColorStop(1, 'rgba(245, 180, 128, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);

      // Soft backlit dusk clouds
      const clouds: [number, number, number, number][] = [
        [180, 130, 170, 26],
        [470, 165, 210, 30],
        [790, 120, 180, 24],
      ];
      for (const [cx, cy, rx, ry] of clouds) {
        const cg = ctx.createRadialGradient(cx, cy + ry * 0.25, ry * 0.1, cx, cy, rx);
        cg.addColorStop(0, 'rgba(255, 215, 185, 0.42)');
        cg.addColorStop(0.6, 'rgba(185, 170, 190, 0.16)');
        cg.addColorStop(1, 'rgba(185, 170, 190, 0)');
        ctx.fillStyle = cg;
        fillEllipse(ctx, cx, cy, rx, ry);
      }

      const horizonY = H * 0.88;

      // 2. Distant hazy skyline layer
      ctx.fillStyle = '#525e73';
      let dx = 0;
      let seed = 17;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      while (dx < W) {
        const bw = 24 + Math.floor(rand() * 38);
        const bh = 45 + Math.floor(rand() * 115);
        ctx.fillRect(dx, horizonY - bh, bw, bh + H * 0.12);
        dx += bw + Math.floor(rand() * 10);
      }

      // 3. Midground & foreground architectural skyscrapers with varied crowns, setbacks & lit windows
      const towers: { x: number; w: number; h: number; spire?: boolean; setback?: boolean; slant?: boolean }[] = [
        { x: 18, w: 54, h: 175, setback: true },
        { x: 82, w: 42, h: 132 },
        { x: 136, w: 64, h: 225, spire: true, setback: true },
        { x: 212, w: 48, h: 150, slant: true },
        { x: 274, w: 58, h: 195 },
        { x: 344, w: 46, h: 145 },
        { x: 404, w: 72, h: 255, setback: true, spire: true },
        { x: 488, w: 50, h: 168 },
        { x: 552, w: 44, h: 130, slant: true },
        { x: 612, w: 60, h: 210, setback: true },
        { x: 686, w: 48, h: 158 },
        { x: 748, w: 68, h: 238, spire: true },
        { x: 828, w: 52, h: 178, setback: true },
        { x: 892, w: 56, h: 146 },
        { x: 960, w: 54, h: 192 },
      ];

      for (const t of towers) {
        const topY = horizonY - t.h;
        // Main shaft with subtle side shading
        ctx.fillStyle = '#2c3340';
        ctx.fillRect(t.x, topY, t.w, t.h + H * 0.14);
        ctx.fillStyle = '#3b4454';
        ctx.fillRect(t.x, topY, Math.max(6, t.w * 0.24), t.h + H * 0.14);

        if (t.setback) {
          const capW = t.w * 0.62;
          const capH = 26;
          ctx.fillStyle = '#2a313e';
          ctx.fillRect(t.x + (t.w - capW) / 2, topY - capH, capW, capH);
        }
        if (t.slant) {
          ctx.fillStyle = '#2c3340';
          ctx.beginPath();
          ctx.moveTo(t.x, topY);
          ctx.lineTo(t.x + t.w, topY - 22);
          ctx.lineTo(t.x + t.w, topY);
          ctx.closePath();
          ctx.fill();
        }
        if (t.spire) {
          const spBase = t.setback ? topY - 26 : topY;
          ctx.fillStyle = '#475264';
          ctx.fillRect(t.x + t.w / 2 - 1.5, spBase - 34, 3, 34);
          ctx.fillStyle = '#f28b79';
          ctx.fillRect(t.x + t.w / 2 - 1.5, spBase - 36, 3, 3);
        }

        // Organically lit office windows
        const cols = Math.max(3, Math.floor((t.w - 10) / 8));
        const rows = Math.max(4, Math.floor((t.h - 14) / 10));
        const padX = (t.w - cols * 8) / 2;
        for (let r = 0; r < rows; r++) {
          const floorLitChance = 0.22 + rand() * 0.35;
          for (let c = 0; c < cols; c++) {
            if (rand() < floorLitChance) {
              const warm = rand() > 0.3;
              ctx.fillStyle = warm
                ? `rgba(255, 224, 166, ${(0.45 + rand() * 0.45).toFixed(2)})`
                : `rgba(195, 224, 250, ${(0.35 + rand() * 0.4).toFixed(2)})`;
              ctx.fillRect(t.x + padX + c * 8, topY + 8 + r * 10, 4.5, 5.5);
            }
          }
        }
      }

      // 4. Foreground dark terrace parapet silhouette
      ctx.fillStyle = '#1b1f27';
      ctx.fillRect(0, horizonY + 4, W, H - horizonY);

      tex.update();
      mat.albedoTexture = tex;
      mat.emissiveTexture = tex;
    }
  } catch {
    // Headless NullEngine fallback
  }

  return mat;
}
