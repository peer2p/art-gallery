import type { ResolvedPlacement } from '../types.js';
import type { WallObstacle } from './PlacementHelpers.js';
import type { FloorPlan, RoomRect } from './procedural/FloorPlanGenerator.js';
import { solveTourOrder, type TourOrderOptions } from './TourOrderSolver.js';

export type { TourOrderOptions } from './TourOrderSolver.js';

export const DEFAULT_EYE_HEIGHT_METERS = 1.65;

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface CameraPose {
  position: Vec3Like;
  /** Pitch in radians (Babylon UniversalCamera rotation.x: negative looks up, positive looks down) */
  pitch: number;
  /** Yaw in radians (Babylon UniversalCamera rotation.y: 0 looks along +Z) */
  yaw: number;
}

export interface ArtworkViewpoint {
  placementId: string;
  lookTarget: Vec3Like;
  viewPosition: Vec3Like;
  viewYaw: number;
  viewPitch: number;
  viewDistance: number;
}

export type GuidedTourState = 'idle' | 'playing' | 'paused';

export type TourPhase = 'turn_to_path' | 'walk' | 'turn_to_artwork' | 'dwell';

export interface GuidedTourConfig {
  /** Walking speed in meters per second (0 disables guided tour) */
  speed: number;
  /** Viewing dwell time at each artwork in seconds */
  dwellSeconds: number;
  /** Optional turning speed in degrees per second (10..120, default ~32) */
  turnSpeedDegPerSec?: number;
  /** Optional lateral curve arc radius in meters for tight turns (0 = turn in place, default 0.6) */
  turnArcMeters?: number;
}

export interface ViewpointOptions {
  eyeHeight?: number;
  fovRad?: number;
  wallMargin?: number;
  minDistance?: number;
  maxDistance?: number;
}

/**
 * Quintic smootherstep easing with zero first and second derivatives at t=0 and t=1.
 * Produces silky, natural human-like acceleration and deceleration.
 */
export function smootherstep(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/**
 * Normalizes an angular delta in radians to the shortest signed interval (-PI, PI].
 */
export function normalizeAngleDelta(deltaRad: number): number {
  const twoPi = Math.PI * 2;
  const wrapped = ((((deltaRad + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
  return wrapped <= -Math.PI ? Math.PI : wrapped;
}

/**
 * Computes Babylon.js UniversalCamera (yaw, pitch) required to look from `from` toward `to`.
 * In Babylon's left-handed coordinate system:
 * - yaw = atan2(dx, dz) (0 looks along +Z, +PI/2 looks along +X)
 * - pitch = -atan2(dy, horizDist) (negative pitches up, positive pitches down)
 */
export function computeLookRotation(from: Vec3Like, to: Vec3Like): { yaw: number; pitch: number } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const horiz = Math.hypot(dx, dz);
  const yaw = horiz > 1e-6 ? Math.atan2(dx, dz) : 0;
  const rawPitch = -Math.atan2(dy, Math.max(horiz, 1e-6));
  const pitch = Math.max(-1.1, Math.min(1.1, rawPitch));
  return { yaw, pitch };
}

/**
 * Sorts placements in exhibition tour order using the configured strategy
 * (defaults to manual `tourOrder` ordering when `options` is omitted).
 */
export function sortPlacementsForTour(
  placements: readonly ResolvedPlacement[],
  options?: TourOrderOptions,
): ResolvedPlacement[] {
  return solveTourOrder(placements, options);
}

function findContainingOrNearestRoom(x: number, z: number, rooms: readonly RoomRect[]): RoomRect | null {
  if (rooms.length === 0) return null;

  for (const r of rooms) {
    const minX = r.centerX - r.width / 2;
    const maxX = r.centerX + r.width / 2;
    const minZ = r.centerZ - r.depth / 2;
    const maxZ = r.centerZ + r.depth / 2;
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
      return r;
    }
  }

  let best = rooms[0];
  let bestDistSq = Infinity;
  for (const r of rooms) {
    const cx = Math.min(Math.max(x, r.centerX - r.width / 2), r.centerX + r.width / 2);
    const cz = Math.min(Math.max(z, r.centerZ - r.depth / 2), r.centerZ + r.depth / 2);
    const dx = x - cx;
    const dz = z - cz;
    const distSq = dx * dx + dz * dz;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = r;
    }
  }
  return best;
}

/**
 * Ray-vs-expanded-AABB slab test in the XZ plane.
 * Returns the nearest positive hit distance along the ray (ox + dx*t, oz + dz*t), or null if no hit.
 */
function intersectRayObstacleXZ(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  maxDist: number,
  obs: WallObstacle,
  margin: number,
): number | null {
  const minX = obs.minX - margin;
  const maxX = obs.maxX + margin;
  const minZ = obs.minZ - margin;
  const maxZ = obs.maxZ + margin;

  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(dx) < 1e-6) {
    if (ox < minX || ox > maxX) return null;
  } else {
    let t1 = (minX - ox) / dx;
    let t2 = (maxX - ox) / dx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dz) < 1e-6) {
    if (oz < minZ || oz > maxZ) return null;
  } else {
    let t1 = (minZ - oz) / dz;
    let t2 = (maxZ - oz) / dz;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin > 0 ? tMin : null;
}

/**
 * Computes the ideal orthogonal camera viewpoint for an artwork placement, clamped along
 * the artwork's outward normal so the camera never ends up behind an opposite wall or inside a partition.
 */
export function computeArtworkViewpoint(
  placement: ResolvedPlacement,
  rooms: readonly RoomRect[] = [],
  obstacles: readonly WallObstacle[] = [],
  options: ViewpointOptions = {},
): ArtworkViewpoint {
  const eyeHeight = options.eyeHeight ?? DEFAULT_EYE_HEIGHT_METERS;
  const fovRad = options.fovRad ?? 0.8;
  const wallMargin = options.wallMargin ?? 0.55;
  const minDistance = options.minDistance ?? 0.85;
  const maxDistance = options.maxDistance ?? 4.2;

  const scale = Math.max(0.01, placement.scaleOverride || 1);
  const { artwork } = placement;

  let outerW = (Math.max(10, artwork.widthCm) / 100) * scale;
  let outerH = (Math.max(10, artwork.heightCm) / 100) * scale;
  let targetY = placement.position.y;

  if (artwork.kind === 'painting') {
    if (placement.frame && placement.frame.type === 'procedural') {
      const frameExtra =
        ((placement.frame.profileWidthCm +
          placement.frame.matboardWidthCm +
          Math.max(0, placement.frame.paddingCm ?? 0)) *
          2) /
        100;
      outerW += frameExtra * scale;
      outerH += frameExtra * scale;
    }
  } else {
    const pedestalH =
      placement.placementType === 'pedestal' && placement.pedestal
        ? Math.max(0, placement.pedestal.heightCm / 100)
        : 0;
    targetY = placement.position.y + (pedestalH + (artwork.heightCm / 100) * 0.5) * scale;
  }

  // Framing distance based on vertical and horizontal FOV with museum breathing room
  const halfTan = Math.tan(fovRad / 2);
  const distForHeight = ((outerH / 2) / halfTan) * 1.6;
  const distForWidth = ((outerW / 2) / (halfTan * 1.35)) * 1.45;
  const idealDist = Math.max(1.45, Math.min(maxDistance, Math.max(distForHeight, distForWidth)));

  // Outward normal of the artwork front face (+Z rotated by placement.rotation.y)
  const nx = Math.sin(placement.rotation.y);
  const nz = Math.cos(placement.rotation.y);

  let maxAllowedDist = idealDist;

  // Clamp inside the room facing the artwork's front surface
  if (rooms.length > 0) {
    const probeX = placement.position.x + nx * 0.35;
    const probeZ = placement.position.z + nz * 0.35;
    const room = findContainingOrNearestRoom(probeX, probeZ, rooms);
    if (room) {
      const minX = room.centerX - room.width / 2 + wallMargin;
      const maxX = room.centerX + room.width / 2 - wallMargin;
      const minZ = room.centerZ - room.depth / 2 + wallMargin;
      const maxZ = room.centerZ + room.depth / 2 - wallMargin;

      if (nx > 1e-4) {
        maxAllowedDist = Math.min(maxAllowedDist, (maxX - placement.position.x) / nx);
      } else if (nx < -1e-4) {
        maxAllowedDist = Math.min(maxAllowedDist, (minX - placement.position.x) / nx);
      }

      if (nz > 1e-4) {
        maxAllowedDist = Math.min(maxAllowedDist, (maxZ - placement.position.z) / nz);
      } else if (nz < -1e-4) {
        maxAllowedDist = Math.min(maxAllowedDist, (minZ - placement.position.z) / nz);
      }
    }
  }

  // Prevent stepping into partition walls or opposite obstacles along the viewing ray
  if (obstacles.length > 0) {
    const rayStartOffset = 0.2;
    const ox = placement.position.x + nx * rayStartOffset;
    const oz = placement.position.z + nz * rayStartOffset;
    const remaining = Math.max(0, maxAllowedDist - rayStartOffset);
    for (const obs of obstacles) {
      const hit = intersectRayObstacleXZ(ox, oz, nx, nz, remaining, obs, wallMargin * 0.85);
      if (hit !== null) {
        maxAllowedDist = Math.min(maxAllowedDist, rayStartOffset + hit);
      }
    }
  }

  const viewDistance = Math.max(minDistance, Math.min(idealDist, maxAllowedDist));
  const viewPosition: Vec3Like = {
    x: placement.position.x + nx * viewDistance,
    y: eyeHeight,
    z: placement.position.z + nz * viewDistance,
  };
  const lookTarget: Vec3Like = {
    x: placement.position.x,
    y: targetY,
    z: placement.position.z,
  };
  const { yaw: viewYaw, pitch: viewPitch } = computeLookRotation(viewPosition, lookTarget);

  return {
    placementId: placement.id,
    lookTarget,
    viewPosition,
    viewYaw,
    viewPitch,
    viewDistance,
  };
}

/**
 * Computes walkable XZ waypoints between two positions in a multi-room FloorPlan using BFS
 * over room connections so the camera passes naturally through portals and corridors.
 */
export function computeRoomWaypoints(
  from: { x: number; z: number },
  to: { x: number; z: number },
  plan: FloorPlan | null,
): { x: number; z: number }[] {
  if (!plan || plan.rooms.length <= 1 || plan.connections.length === 0) {
    return [{ x: to.x, z: to.z }];
  }

  const startRoom = findContainingOrNearestRoom(from.x, from.z, plan.rooms);
  const goalRoom = findContainingOrNearestRoom(to.x, to.z, plan.rooms);
  if (!startRoom || !goalRoom || startRoom.id === goalRoom.id) {
    return [{ x: to.x, z: to.z }];
  }

  const adj = new Map<string, string[]>();
  for (const [a, b] of plan.connections) {
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a)!.push(b);
    adj.get(b)!.push(a);
  }

  // BFS from startRoom to goalRoom
  const queue: string[] = [startRoom.id];
  const parent = new Map<string, string | null>([[startRoom.id, null]]);
  let found = false;

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr === goalRoom.id) {
      found = true;
      break;
    }
    for (const next of adj.get(curr) ?? []) {
      if (!parent.has(next)) {
        parent.set(next, curr);
        queue.push(next);
      }
    }
  }

  if (!found) {
    return [{ x: to.x, z: to.z }];
  }

  const roomById = new Map(plan.rooms.map((r) => [r.id, r]));
  const chain: RoomRect[] = [];
  let cursor: string | null = goalRoom.id;
  while (cursor) {
    const room = roomById.get(cursor);
    if (room) chain.push(room);
    cursor = parent.get(cursor) ?? null;
  }
  chain.reverse();

  const waypoints: { x: number; z: number }[] = [];
  for (let i = 0; i < chain.length - 1; i++) {
    const a = chain[i];
    const b = chain[i + 1];
    const portal = computeSharedPortalPoint(a, b);
    const prev = waypoints.length > 0 ? waypoints[waypoints.length - 1] : from;
    if (Math.hypot(portal.x - prev.x, portal.z - prev.z) > 0.35) {
      waypoints.push(portal);
    }
  }

  const last = waypoints.length > 0 ? waypoints[waypoints.length - 1] : from;
  if (Math.hypot(to.x - last.x, to.z - last.z) > 0.1 || waypoints.length === 0) {
    waypoints.push({ x: to.x, z: to.z });
  }

  return waypoints;
}

function computeSharedPortalPoint(a: RoomRect, b: RoomRect): { x: number; z: number } {
  const aMinX = a.centerX - a.width / 2;
  const aMaxX = a.centerX + a.width / 2;
  const aMinZ = a.centerZ - a.depth / 2;
  const aMaxZ = a.centerZ + a.depth / 2;

  const bMinX = b.centerX - b.width / 2;
  const bMaxX = b.centerX + b.width / 2;
  const bMinZ = b.centerZ - b.depth / 2;
  const bMaxZ = b.centerZ + b.depth / 2;

  const overlapMinX = Math.max(aMinX, bMinX);
  const overlapMaxX = Math.min(aMaxX, bMaxX);
  const overlapMinZ = Math.max(aMinZ, bMinZ);
  const overlapMaxZ = Math.min(aMaxZ, bMaxZ);

  const overlapX = overlapMaxX - overlapMinX;
  const overlapZ = overlapMaxZ - overlapMinZ;

  // Adjacent along X axis (shared vertical seam, overlapping Z)
  if (overlapZ > overlapX && overlapZ > 0.2) {
    const seamX = a.centerX < b.centerX ? (aMaxX + bMinX) / 2 : (aMinX + bMaxX) / 2;
    return { x: seamX, z: (overlapMinZ + overlapMaxZ) / 2 };
  }

  // Adjacent along Z axis (shared horizontal seam, overlapping X)
  if (overlapX > 0.2) {
    const seamZ = a.centerZ < b.centerZ ? (aMaxZ + bMinZ) / 2 : (aMinZ + bMaxZ) / 2;
    return { x: (overlapMinX + overlapMaxX) / 2, z: seamZ };
  }

  return { x: (a.centerX + b.centerX) / 2, z: (a.centerZ + b.centerZ) / 2 };
}

interface PathSample {
  x: number;
  z: number;
  s: number;
  /** Continuously unwrapped look-ahead heading along the path */
  yaw: number;
}

interface SmoothPath2D {
  samples: PathSample[];
  totalLength: number;
  startYaw: number;
  endYaw: number;
}

/**
 * Builds a C1-smooth, arc-length-parameterized 2D walking path from a polyline of waypoints.
 * Intermediate corners (such as room portals) are rounded with quadratic Bezier fillets that
 * stay inside the convex hull of the connecting segments, and look-ahead headings are unwrapped
 * continuously so the visitor's gaze glides organically into turns.
 */
function buildSmoothPath2D(points: { x: number; z: number }[]): SmoothPath2D {
  const rawPts: { x: number; z: number }[] = [points[0]];

  if (points.length === 2) {
    const a = points[0];
    const b = points[1];
    const steps = Math.max(8, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      rawPts.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  } else {
    const filletSubdivisions = 12;
    for (let i = 1; i < points.length - 1; i++) {
      const prev = points[i - 1];
      const curr = points[i];
      const next = points[i + 1];

      const dInX = curr.x - prev.x;
      const dInZ = curr.z - prev.z;
      const lenIn = Math.hypot(dInX, dInZ);

      const dOutX = next.x - curr.x;
      const dOutZ = next.z - curr.z;
      const lenOut = Math.hypot(dOutX, dOutZ);

      if (lenIn < 1e-4 || lenOut < 1e-4) continue;

      const r = Math.min(0.95, lenIn * 0.38, lenOut * 0.38);
      const entry = {
        x: curr.x - (dInX / lenIn) * r,
        z: curr.z - (dInZ / lenIn) * r,
      };
      const exit = {
        x: curr.x + (dOutX / lenOut) * r,
        z: curr.z + (dOutZ / lenOut) * r,
      };

      // Subdivide straight lead-in to fillet entry
      const last = rawPts[rawPts.length - 1];
      const leadDist = Math.hypot(entry.x - last.x, entry.z - last.z);
      const leadSteps = Math.max(1, Math.ceil(leadDist / 0.3));
      for (let s = 1; s <= leadSteps; s++) {
        const t = s / leadSteps;
        rawPts.push({ x: last.x + (entry.x - last.x) * t, z: last.z + (entry.z - last.z) * t });
      }

      // Quadratic Bezier fillet around corner `curr`
      for (let s = 1; s <= filletSubdivisions; s++) {
        const t = s / filletSubdivisions;
        const omt = 1 - t;
        rawPts.push({
          x: omt * omt * entry.x + 2 * omt * t * curr.x + t * t * exit.x,
          z: omt * omt * entry.z + 2 * omt * t * curr.z + t * t * exit.z,
        });
      }
    }

    const finalPt = points[points.length - 1];
    const last = rawPts[rawPts.length - 1];
    const tailDist = Math.hypot(finalPt.x - last.x, finalPt.z - last.z);
    const tailSteps = Math.max(1, Math.ceil(tailDist / 0.3));
    for (let s = 1; s <= tailSteps; s++) {
      const t = s / tailSteps;
      rawPts.push({ x: last.x + (finalPt.x - last.x) * t, z: last.z + (finalPt.z - last.z) * t });
    }
  }

  // Compute cumulative arc length
  const arcLengths: number[] = [0];
  let totalLength = 0;
  for (let i = 1; i < rawPts.length; i++) {
    totalLength += Math.hypot(rawPts[i].x - rawPts[i - 1].x, rawPts[i].z - rawPts[i - 1].z);
    arcLengths.push(totalLength);
  }

  // Compute smooth look-ahead heading at each sample and unwrap continuously
  const lookAheadDist = Math.min(1.35, Math.max(0.25, totalLength * 0.25));
  const samples: PathSample[] = [];
  let prevYaw = 0;

  for (let i = 0; i < rawPts.length; i++) {
    const sHere = arcLengths[i];
    const sTarget = Math.min(totalLength, sHere + lookAheadDist);

    // Find point at sTarget (or fall back to final segment tangent at the very end)
    let tx: number;
    let tz: number;
    if (sTarget - sHere > 1e-4) {
      let j = i;
      while (j < rawPts.length - 1 && arcLengths[j + 1] < sTarget) j++;
      const segLen = arcLengths[j + 1] - arcLengths[j];
      const f = segLen > 1e-6 ? (sTarget - arcLengths[j]) / segLen : 0;
      const aheadX = rawPts[j].x + (rawPts[j + 1].x - rawPts[j].x) * f;
      const aheadZ = rawPts[j].z + (rawPts[j + 1].z - rawPts[j].z) * f;
      tx = aheadX - rawPts[i].x;
      tz = aheadZ - rawPts[i].z;
    } else if (i > 0) {
      tx = rawPts[i].x - rawPts[i - 1].x;
      tz = rawPts[i].z - rawPts[i - 1].z;
    } else {
      tx = 0;
      tz = 1;
    }

    const rawYaw = Math.hypot(tx, tz) > 1e-6 ? Math.atan2(tx, tz) : prevYaw;
    const unwrappedYaw = i === 0 ? rawYaw : prevYaw + normalizeAngleDelta(rawYaw - prevYaw);
    prevYaw = unwrappedYaw;

    samples.push({
      x: rawPts[i].x,
      z: rawPts[i].z,
      s: sHere,
      yaw: unwrappedYaw,
    });
  }

  return {
    samples,
    totalLength,
    startYaw: samples[0]?.yaw ?? 0,
    endYaw: samples[samples.length - 1]?.yaw ?? 0,
  };
}

function sampleSmoothPath(path: SmoothPath2D, s: number): { x: number; z: number; yaw: number } {
  const { samples, totalLength } = path;
  if (samples.length === 0) return { x: 0, z: 0, yaw: 0 };
  if (s <= 0 || totalLength <= 1e-6) {
    return { x: samples[0].x, z: samples[0].z, yaw: samples[0].yaw };
  }
  if (s >= totalLength) {
    const last = samples[samples.length - 1];
    return { x: last.x, z: last.z, yaw: last.yaw };
  }

  // Binary search for segment containing arc length `s`
  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].s <= s) lo = mid;
    else hi = mid;
  }

  const a = samples[lo];
  const b = samples[hi];
  const span = b.s - a.s;
  const f = span > 1e-6 ? (s - a.s) / span : 0;

  return {
    x: a.x + (b.x - a.x) * f,
    z: a.z + (b.z - a.z) * f,
    yaw: a.yaw + (b.yaw - a.yaw) * f,
  };
}

interface FluidTourLeg {
  inPlaceTurn: boolean;
  path: SmoothPath2D;
  startPos: Vec3Like;
  endPos: Vec3Like;
  startYaw: number;
  startPitch: number;
  endYaw: number;
  endPitch: number;
  /** Signed shortest delta from path.startYaw to startYaw */
  startDeltaYaw: number;
  /** Signed shortest delta from path.endYaw to endYaw */
  endDeltaYaw: number;
  /** Direct shortest delta from startYaw to endYaw (used when inPlaceTurn = true) */
  directDeltaYaw: number;
  /** Time when forward walking starts (small lead-in only for large turn-arounds) */
  tWalkStart: number;
  /** Time when forward walking completes */
  tWalkEnd: number;
  /** Time when departure turn-out blend finishes (overlaps with walking) */
  tDepartEnd: number;
  /** Time when arrival turn-in toward the artwork begins (overlaps with walking) */
  tArriveStart: number;
  /** Total leg duration including any gentle arrival settle */
  totalDuration: number;
  elapsedSec: number;
}

interface ActiveTransition {
  startPos: Vec3Like;
  endPos: Vec3Like;
  startYaw: number;
  deltaYaw: number;
  startPitch: number;
  deltaPitch: number;
  durationSec: number;
  elapsedSec: number;
  animateRotation: boolean;
}

export interface CameraTourControllerCallbacks {
  onTourStateChange?: (state: GuidedTourState, currentIndex: number) => void;
  onActiveArtworkChange?: (placementId: string, index: number) => void;
}

/**
 * Pure camera navigation & guided-tour state machine.
 * Drives both smooth single-artwork focus (Prev/Next, floor click) and a fluid, organic
 * human guided tour where turns are gently eased and blended into the forward walk.
 */
export class CameraTourController {
  private viewpoints: ArtworkViewpoint[] = [];
  private floorPlan: FloorPlan | null = null;
  private config: GuidedTourConfig = { speed: 1.2, dwellSeconds: 5 };
  private tourState: GuidedTourState = 'idle';
  private currentIndex = 0;
  private phase: TourPhase = 'turn_to_path';
  private pausedDuringDwell = false;

  private activeLeg: FluidTourLeg | null = null;
  private dwellPose: CameraPose = { position: { x: 0, y: DEFAULT_EYE_HEIGHT_METERS, z: 0 }, yaw: 0, pitch: 0 };
  private dwellElapsedSec = 0;

  private focusTransition: ActiveTransition | null = null;
  private callbacks: CameraTourControllerCallbacks;

  constructor(callbacks: CameraTourControllerCallbacks = {}) {
    this.callbacks = callbacks;
  }

  public configure(
    viewpoints: ArtworkViewpoint[],
    config: GuidedTourConfig,
    floorPlan: FloorPlan | null = null,
  ): void {
    this.stopAll();
    this.viewpoints = viewpoints;
    this.config = {
      speed: Math.max(0, config.speed),
      dwellSeconds: Math.max(0, config.dwellSeconds),
      ...(typeof config.turnSpeedDegPerSec === 'number' && Number.isFinite(config.turnSpeedDegPerSec)
        ? { turnSpeedDegPerSec: Math.max(10, Math.min(120, config.turnSpeedDegPerSec)) }
        : {}),
      ...(typeof config.turnArcMeters === 'number' && Number.isFinite(config.turnArcMeters)
        ? { turnArcMeters: Math.max(0, Math.min(2.5, config.turnArcMeters)) }
        : {}),
    };
    this.floorPlan = floorPlan;
    this.currentIndex = 0;
    this.pausedDuringDwell = false;
  }

  public getTourState(): GuidedTourState {
    return this.tourState;
  }

  public getPhase(): TourPhase {
    return this.phase;
  }

  public getCurrentIndex(): number {
    return this.currentIndex;
  }

  public isTourAvailable(): boolean {
    return this.config.speed > 0 && this.viewpoints.length > 0;
  }

  public isAnimating(): boolean {
    return this.tourState === 'playing' || this.focusTransition !== null;
  }

  /**
   * Starts a smooth eased transition to an explicit target pose (used by Prev/Next artwork
   * navigation and floor click-to-move). Pauses the guided tour if it was playing.
   */
  public startFocusTransition(
    currentPose: CameraPose,
    targetPos: Vec3Like,
    targetRotation?: { yaw: number; pitch: number },
    placementIndex?: number,
  ): void {
    if (this.tourState === 'playing') {
      this.pauseTour();
    }
    if (placementIndex !== undefined && placementIndex >= 0 && placementIndex < this.viewpoints.length) {
      this.currentIndex = placementIndex;
      this.pausedDuringDwell = true;
    }

    const dist = Math.hypot(targetPos.x - currentPose.position.x, targetPos.z - currentPose.position.z);
    const deltaYaw = targetRotation ? normalizeAngleDelta(targetRotation.yaw - currentPose.yaw) : 0;
    const deltaPitch = targetRotation ? targetRotation.pitch - currentPose.pitch : 0;

    // Natural duration scaled by distance and rotation angle
    const moveTime = dist / 3.0;
    const turnTime = Math.abs(deltaYaw) / 1.6;
    const durationSec = Math.max(0.75, Math.min(2.1, Math.max(moveTime, turnTime, 0.85)));

    this.focusTransition = {
      startPos: { ...currentPose.position },
      endPos: { ...targetPos },
      startYaw: currentPose.yaw,
      deltaYaw,
      startPitch: currentPose.pitch,
      deltaPitch,
      durationSec,
      elapsedSec: 0,
      animateRotation: Boolean(targetRotation),
    };
  }

  public cancelFocusTransition(): void {
    this.focusTransition = null;
  }

  /**
   * Starts the guided tour from the given camera pose.
   */
  public startTour(currentPose: CameraPose, startIndex?: number): boolean {
    if (!this.isTourAvailable()) return false;
    this.focusTransition = null;

    if (startIndex !== undefined && startIndex >= 0 && startIndex < this.viewpoints.length) {
      this.currentIndex = startIndex;
    } else if (this.currentIndex < 0 || this.currentIndex >= this.viewpoints.length) {
      this.currentIndex = 0;
    }

    this.tourState = 'playing';
    this.pausedDuringDwell = false;
    this.beginNavigationToCurrentArtwork(currentPose);
    this.callbacks.onTourStateChange?.(this.tourState, this.currentIndex);
    return true;
  }

  /**
   * Pauses the guided tour at its current position/artwork so the user can explore freely
   * or inspect an artwork detail modal and later resume from their current position.
   */
  public pauseTour(): void {
    if (this.tourState !== 'playing') return;
    this.pausedDuringDwell = this.phase === 'dwell';
    this.tourState = 'paused';
    this.callbacks.onTourStateChange?.(this.tourState, this.currentIndex);
  }

  /**
   * Resumes a paused guided tour from the user's current camera pose.
   * If paused while viewing (dwelling at) an artwork, advances smoothly to the next artwork;
   * if paused while walking toward an artwork, continues smoothly toward that artwork.
   */
  public resumeTour(currentPose: CameraPose): boolean {
    if (!this.isTourAvailable()) return false;
    if (this.tourState === 'idle') {
      return this.startTour(currentPose);
    }
    if (this.tourState === 'playing') return true;

    this.focusTransition = null;
    if (this.pausedDuringDwell && this.viewpoints.length > 0) {
      this.currentIndex = (this.currentIndex + 1) % this.viewpoints.length;
    }
    this.pausedDuringDwell = false;
    this.tourState = 'playing';
    this.beginNavigationToCurrentArtwork(currentPose);
    this.callbacks.onTourStateChange?.(this.tourState, this.currentIndex);
    return true;
  }

  public stopAll(): void {
    const wasActive = this.tourState !== 'idle';
    this.focusTransition = null;
    this.activeLeg = null;
    this.tourState = 'idle';
    this.pausedDuringDwell = false;
    if (wasActive) {
      this.callbacks.onTourStateChange?.(this.tourState, this.currentIndex);
    }
  }

  /**
   * Advances active animations or guided tour by `dtSec` seconds and returns the next camera pose,
   * or null if no automated camera movement is active.
   */
  public step(dtSec: number, currentPose: CameraPose): CameraPose | null {
    const dt = Math.max(0, Math.min(0.1, dtSec));

    if (this.focusTransition) {
      return this.stepFocusTransition(dt);
    }

    if (this.tourState === 'playing' && this.viewpoints.length > 0) {
      return this.stepGuidedTour(dt, currentPose);
    }

    return null;
  }

  private stepFocusTransition(dt: number): CameraPose {
    const tr = this.focusTransition!;
    tr.elapsedSec += dt;
    const rawT = tr.durationSec > 1e-6 ? tr.elapsedSec / tr.durationSec : 1;
    const k = smootherstep(rawT);

    const pose: CameraPose = {
      position: {
        x: tr.startPos.x + (tr.endPos.x - tr.startPos.x) * k,
        y: tr.startPos.y + (tr.endPos.y - tr.startPos.y) * k,
        z: tr.startPos.z + (tr.endPos.z - tr.startPos.z) * k,
      },
      yaw: tr.animateRotation ? tr.startYaw + tr.deltaYaw * k : tr.startYaw,
      pitch: tr.animateRotation ? tr.startPitch + tr.deltaPitch * k : tr.startPitch,
    };

    if (rawT >= 1) {
      this.focusTransition = null;
    }

    return pose;
  }

  private getCalmTurnSpeedRadPerSec(): number {
    if (
      typeof this.config.turnSpeedDegPerSec === 'number' &&
      Number.isFinite(this.config.turnSpeedDegPerSec) &&
      this.config.turnSpeedDegPerSec > 0
    ) {
      const clampedDeg = Math.max(10, Math.min(120, this.config.turnSpeedDegPerSec));
      return (clampedDeg * Math.PI) / 180;
    }
    // Relaxed human turning rate (~32 deg/s at default 1.2 m/s walking pace -> ~2.8s for 90 deg)
    const speedFactor = Math.max(0.45, Math.min(2.0, this.config.speed / 1.2));
    return 0.56 * speedFactor;
  }

  private computeTurnArcMidpoint(
    start: { x: number; z: number },
    end: { x: number; z: number },
    startYaw: number,
    endYaw: number,
    directLength: number,
  ): { x: number; z: number } | null {
    const rawArc = this.config.turnArcMeters;
    const arcMeters =
      typeof rawArc === 'number' && Number.isFinite(rawArc) ? Math.max(0, Math.min(2.5, rawArc)) : 0;
    if (arcMeters <= 0.05) return null;

    const deltaYaw = normalizeAngleDelta(endYaw - startYaw);
    const angleMag = Math.abs(deltaYaw);
    if (angleMag < 0.45) return null; // Less than ~26 deg -> straight line is already natural

    const radius = arcMeters * Math.min(1, angleMag / Math.PI);
    const midX = (start.x + end.x) * 0.5;
    const midZ = (start.z + end.z) * 0.5;

    let nx: number;
    let nz: number;
    if (directLength > 0.22) {
      const dx = end.x - start.x;
      const dz = end.z - start.z;
      nx = -dz / directLength;
      nz = dx / directLength;
    } else {
      // Stepping off into a gentle arc perpendicular/outward from the average viewing direction
      const midYaw = startYaw + deltaYaw * 0.5;
      nx = -Math.sin(midYaw);
      nz = -Math.cos(midYaw);
    }

    const candA = { x: midX + nx * radius, z: midZ + nz * radius };
    const candB = { x: midX - nx * radius, z: midZ - nz * radius };

    let chosen = candA;
    const rooms = this.floorPlan?.rooms ?? [];
    if (rooms.length > 0) {
      const room = findContainingOrNearestRoom(midX, midZ, rooms);
      if (room) {
        const distASq = (candA.x - room.centerX) ** 2 + (candA.z - room.centerZ) ** 2;
        const distBSq = (candB.x - room.centerX) ** 2 + (candB.z - room.centerZ) ** 2;
        chosen = distASq <= distBSq ? candA : candB;

        const margin = 0.6;
        const minX = room.centerX - room.width / 2 + margin;
        const maxX = room.centerX + room.width / 2 - margin;
        const minZ = room.centerZ - room.depth / 2 + margin;
        const maxZ = room.centerZ + room.depth / 2 - margin;
        if (minX < maxX) chosen.x = Math.max(minX, Math.min(maxX, chosen.x));
        if (minZ < maxZ) chosen.z = Math.max(minZ, Math.min(maxZ, chosen.z));
      }
    }

    const offsetDist = Math.hypot(chosen.x - midX, chosen.z - midZ);
    return offsetDist >= 0.12 ? chosen : null;
  }

  private beginNavigationToCurrentArtwork(fromPose: CameraPose): void {
    const vp = this.viewpoints[this.currentIndex];
    if (!vp) return;

    const waypoints = computeRoomWaypoints(
      { x: fromPose.position.x, z: fromPose.position.z },
      { x: vp.viewPosition.x, z: vp.viewPosition.z },
      this.floorPlan,
    );
    let poly: { x: number; z: number }[] = [
      { x: fromPose.position.x, z: fromPose.position.z },
      ...waypoints,
    ];
    let path = buildSmoothPath2D(poly);
    if (poly.length === 2 && path.totalLength <= 3.5) {
      const arcPt = this.computeTurnArcMidpoint(poly[0], poly[1], fromPose.yaw, vp.viewYaw, path.totalLength);
      if (arcPt) {
        poly = [poly[0], arcPt, poly[1]];
        path = buildSmoothPath2D(poly);
      }
    }
    const turnRate = this.getCalmTurnSpeedRadPerSec();

    // Already standing at the viewing position -> calm, smooth turn directly to the artwork
    if (path.totalLength <= 0.22) {
      const directDeltaYaw = normalizeAngleDelta(vp.viewYaw - fromPose.yaw);
      const directDeltaPitch = vp.viewPitch - fromPose.pitch;
      const angleMag = Math.max(Math.abs(directDeltaYaw), Math.abs(directDeltaPitch));

      if (angleMag < 0.025) {
        this.enterDwell({
          position: { ...vp.viewPosition },
          yaw: vp.viewYaw,
          pitch: vp.viewPitch,
        });
        return;
      }

      const duration = Math.max(0.85, Math.min(12.0, angleMag / turnRate));
      this.activeLeg = {
        inPlaceTurn: true,
        path,
        startPos: { ...fromPose.position },
        endPos: { ...vp.viewPosition },
        startYaw: fromPose.yaw,
        startPitch: fromPose.pitch,
        endYaw: vp.viewYaw,
        endPitch: vp.viewPitch,
        startDeltaYaw: 0,
        endDeltaYaw: 0,
        directDeltaYaw,
        tWalkStart: 0,
        tWalkEnd: duration,
        tDepartEnd: duration,
        tArriveStart: 0,
        totalDuration: duration,
        elapsedSec: 0,
      };
      this.phase = 'turn_to_artwork';
      return;
    }

    const startDeltaYaw = normalizeAngleDelta(fromPose.yaw - path.startYaw);
    const endDeltaYaw = normalizeAngleDelta(vp.viewYaw - path.endYaw);
    const startTurnMag = Math.max(Math.abs(startDeltaYaw), Math.abs(fromPose.pitch));
    const endTurnMag = Math.max(Math.abs(endDeltaYaw), Math.abs(vp.viewPitch));

    const startTurnTime = startTurnMag / turnRate;
    const endTurnTime = endTurnMag / turnRate;
    const speed = Math.max(0.1, this.config.speed);

    // Only pause briefly before stepping off when turning more than ~40 deg so the visitor
    // begins turning, then glides smoothly into the walk while completing the turn.
    const freeTurnThreshold = 0.7; // ~40 deg
    const tWalkStart =
      startTurnMag > freeTurnThreshold
        ? Math.min(3.5, ((startTurnMag - freeTurnThreshold) / turnRate) * 0.5)
        : 0;

    // Ensure walk has enough time for both comfortable walking speed and calm departure/arrival turns
    const minWalkForTurns = Math.min(10.0, (startTurnTime + endTurnTime) * 0.55);
    const walkDuration = Math.max(1.1, path.totalLength / speed, minWalkForTurns);
    const tWalkEnd = tWalkStart + walkDuration;

    // Departure turn completes smoothly during the first part of the walk
    const tDepartEnd = Math.min(
      tWalkEnd - walkDuration * 0.25,
      Math.max(tWalkStart + 0.75, startTurnTime),
    );

    // If the final orthogonal alignment requires a large turn, add a gentle settle tail after
    // the feet finish decelerating so the turn is never rushed.
    const availableApproachWindow = walkDuration * 0.52;
    const tSettle =
      endTurnTime > availableApproachWindow
        ? Math.min(5.0, (endTurnTime - availableApproachWindow) * 0.65)
        : 0;

    const totalDuration = tWalkEnd + tSettle;
    const arriveTurnSpan = Math.max(1.2, endTurnTime);
    const tArriveStart = Math.max(
      tWalkStart + walkDuration * 0.3,
      Math.min(tWalkEnd - 0.2, totalDuration - arriveTurnSpan),
    );

    this.activeLeg = {
      inPlaceTurn: false,
      path,
      startPos: { ...fromPose.position },
      endPos: { ...vp.viewPosition },
      startYaw: fromPose.yaw,
      startPitch: fromPose.pitch,
      endYaw: vp.viewYaw,
      endPitch: vp.viewPitch,
      startDeltaYaw,
      endDeltaYaw,
      directDeltaYaw: normalizeAngleDelta(vp.viewYaw - fromPose.yaw),
      tWalkStart,
      tWalkEnd,
      tDepartEnd,
      tArriveStart,
      totalDuration,
      elapsedSec: 0,
    };
    this.phase = tWalkStart > 0.02 ? 'turn_to_path' : 'walk';
  }

  private enterDwell(fromPose: CameraPose): void {
    const vp = this.viewpoints[this.currentIndex];
    if (!vp) return;

    this.activeLeg = null;
    this.phase = 'dwell';
    this.dwellPose = {
      position: { ...vp.viewPosition },
      yaw: vp.viewYaw,
      pitch: vp.viewPitch,
    };
    this.dwellElapsedSec = 0;
    this.callbacks.onActiveArtworkChange?.(vp.placementId, this.currentIndex);
    // Keep start pose synced in case dwellSeconds is 0
    if (this.config.dwellSeconds <= 0) {
      this.dwellPose = {
        position: { ...fromPose.position },
        yaw: vp.viewYaw,
        pitch: vp.viewPitch,
      };
    }
  }

  private stepGuidedTour(dt: number, _currentPose: CameraPose): CameraPose {
    if (this.phase === 'dwell' || !this.activeLeg) {
      this.dwellElapsedSec += dt;
      const holdPose: CameraPose = {
        position: { ...this.dwellPose.position },
        yaw: this.dwellPose.yaw,
        pitch: this.dwellPose.pitch,
      };
      if (this.dwellElapsedSec >= this.config.dwellSeconds) {
        this.currentIndex = (this.currentIndex + 1) % this.viewpoints.length;
        this.beginNavigationToCurrentArtwork(holdPose);
      }
      return holdPose;
    }

    const leg = this.activeLeg;
    leg.elapsedSec += dt;
    const t = Math.min(leg.elapsedSec, leg.totalDuration);

    let pose: CameraPose;

    if (leg.inPlaceTurn) {
      const rawT = leg.totalDuration > 1e-6 ? t / leg.totalDuration : 1;
      const k = smootherstep(rawT);
      pose = {
        position: {
          x: leg.startPos.x + (leg.endPos.x - leg.startPos.x) * k,
          y: leg.startPos.y + (leg.endPos.y - leg.startPos.y) * k,
          z: leg.startPos.z + (leg.endPos.z - leg.startPos.z) * k,
        },
        yaw: leg.startYaw + leg.directDeltaYaw * k,
        pitch: leg.startPitch + (leg.endPitch - leg.startPitch) * k,
      };
      this.phase = 'turn_to_artwork';
    } else {
      const walkSpan = leg.tWalkEnd - leg.tWalkStart;
      const walkRaw = walkSpan > 1e-6 ? (t - leg.tWalkStart) / walkSpan : 1;
      const walkK = smootherstep(walkRaw);
      const sample = sampleSmoothPath(leg.path, walkK * leg.path.totalLength);

      const departWeight = leg.tDepartEnd > 1e-6 ? 1 - smootherstep(t / leg.tDepartEnd) : 0;
      const arriveSpan = leg.totalDuration - leg.tArriveStart;
      const arriveWeight = arriveSpan > 1e-6 ? smootherstep((t - leg.tArriveStart) / arriveSpan) : 1;

      const yaw = sample.yaw + leg.startDeltaYaw * departWeight + leg.endDeltaYaw * arriveWeight;
      const pitch = leg.startPitch * departWeight + leg.endPitch * arriveWeight;

      pose = {
        position: {
          x: sample.x,
          y: leg.startPos.y + (leg.endPos.y - leg.startPos.y) * walkK,
          z: sample.z,
        },
        yaw,
        pitch,
      };

      if (t < leg.tWalkStart) {
        this.phase = 'turn_to_path';
      } else if (t >= leg.tWalkEnd || t >= leg.tArriveStart + (leg.totalDuration - leg.tArriveStart) * 0.72) {
        this.phase = 'turn_to_artwork';
      } else {
        this.phase = 'walk';
      }
    }

    if (leg.elapsedSec >= leg.totalDuration) {
      this.enterDwell(pose);
    }

    return pose;
  }
}
