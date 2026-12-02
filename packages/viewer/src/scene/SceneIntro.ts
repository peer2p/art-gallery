import type { CameraPose, Vec3Like } from './CameraTourController.js';
import type { WallObstacle } from './PlacementHelpers.js';
import type { RoomRect } from './procedural/FloorPlanGenerator.js';

export const DEFAULT_INTRO_PULLBACK_METERS = 1.35;
export const DEFAULT_INTRO_WALL_MARGIN_METERS = 0.55;
export const DEFAULT_INTRO_DURATION_SECONDS = 1.35;
export const MIN_INTRO_DISTANCE_METERS = 0.05;

export interface IntroStartOptions {
  /** Maximum distance in meters to step back behind the spawn point. */
  pullbackMeters?: number;
  /** Minimum clearance from room boundaries and partition walls in meters. */
  wallMarginMeters?: number;
}

/**
 * Smooth cubic ease-out curve: begins moving gently as the curtain lifts
 * and decelerates smoothly to rest at the target spawn position.
 */
export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  const inv = 1 - clamped;
  return 1 - inv * inv * inv;
}

/**
 * Checks whether the user's OS/browser prefers reduced motion.
 */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function findContainingRoom(x: number, z: number, rooms: readonly RoomRect[]): RoomRect | null {
  for (const room of rooms) {
    const minX = room.centerX - room.width / 2;
    const maxX = room.centerX + room.width / 2;
    const minZ = room.centerZ - room.depth / 2;
    const maxZ = room.centerZ + room.depth / 2;
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
      return room;
    }
  }
  return null;
}

function intersectRayAabbXZ(
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  maxDist: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): number | null {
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

  return tMin >= 0 && tMin <= maxDist ? tMin : null;
}

/**
 * Computes a safe starting position slightly behind `spawn` along the backward look vector
 * so the viewer can perform a subtle "step-in" glide toward the exhibition spawn point
 * without clipping through room walls or interior partitions.
 */
export function computeIntroStartPosition(
  spawn: Vec3Like,
  rotationY: number,
  rooms: readonly RoomRect[],
  wallObstacles: readonly WallObstacle[],
  options: IntroStartOptions = {},
): Vec3Like {
  const pullback = Math.max(0, options.pullbackMeters ?? DEFAULT_INTRO_PULLBACK_METERS);
  const margin = Math.max(0.1, options.wallMarginMeters ?? DEFAULT_INTRO_WALL_MARGIN_METERS);

  if (pullback < MIN_INTRO_DISTANCE_METERS) {
    return { x: spawn.x, y: spawn.y, z: spawn.z };
  }

  // In Babylon's left-handed coordinate system, yaw = 0 looks along +Z and yaw = +PI/2 along +X.
  const backX = -Math.sin(rotationY);
  const backZ = -Math.cos(rotationY);

  let maxAllowedDist = pullback;

  const containingRoom = findContainingRoom(spawn.x, spawn.z, rooms);
  if (containingRoom) {
    const innerMinX = containingRoom.centerX - containingRoom.width / 2 + margin;
    const innerMaxX = containingRoom.centerX + containingRoom.width / 2 - margin;
    const innerMinZ = containingRoom.centerZ - containingRoom.depth / 2 + margin;
    const innerMaxZ = containingRoom.centerZ + containingRoom.depth / 2 - margin;

    if (backX > 1e-6) {
      maxAllowedDist = Math.min(maxAllowedDist, Math.max(0, (innerMaxX - spawn.x) / backX));
    } else if (backX < -1e-6) {
      maxAllowedDist = Math.min(maxAllowedDist, Math.max(0, (innerMinX - spawn.x) / backX));
    }

    if (backZ > 1e-6) {
      maxAllowedDist = Math.min(maxAllowedDist, Math.max(0, (innerMaxZ - spawn.z) / backZ));
    } else if (backZ < -1e-6) {
      maxAllowedDist = Math.min(maxAllowedDist, Math.max(0, (innerMinZ - spawn.z) / backZ));
    }
  }

  for (const obs of wallObstacles) {
    const hitDist = intersectRayAabbXZ(
      spawn.x,
      spawn.z,
      backX,
      backZ,
      maxAllowedDist,
      obs.minX - margin,
      obs.maxX + margin,
      obs.minZ - margin,
      obs.maxZ + margin,
    );
    if (hitDist !== null) {
      maxAllowedDist = Math.min(maxAllowedDist, Math.max(0, hitDist));
    }
  }

  if (maxAllowedDist < MIN_INTRO_DISTANCE_METERS) {
    return { x: spawn.x, y: spawn.y, z: spawn.z };
  }

  return {
    x: spawn.x + backX * maxAllowedDist,
    y: spawn.y,
    z: spawn.z + backZ * maxAllowedDist,
  };
}

/**
 * Stateful controller for the subtle entry "step-in" camera glide.
 * Interruptible at any time when the user begins manual navigation.
 */
export class CameraIntroController {
  private active = false;
  private elapsedSec = 0;
  private durationSec = DEFAULT_INTRO_DURATION_SECONDS;
  private fromPos: Vec3Like = { x: 0, y: 0, z: 0 };
  private toPos: Vec3Like = { x: 0, y: 0, z: 0 };
  private yaw = 0;

  public start(
    fromPos: Vec3Like,
    toPos: Vec3Like,
    yaw: number,
    durationSec = DEFAULT_INTRO_DURATION_SECONDS,
  ): boolean {
    const dist = Math.hypot(toPos.x - fromPos.x, toPos.y - fromPos.y, toPos.z - fromPos.z);
    if (dist < MIN_INTRO_DISTANCE_METERS || !Number.isFinite(durationSec) || durationSec <= 0) {
      this.active = false;
      return false;
    }

    this.fromPos = { x: fromPos.x, y: fromPos.y, z: fromPos.z };
    this.toPos = { x: toPos.x, y: toPos.y, z: toPos.z };
    this.yaw = yaw;
    this.durationSec = durationSec;
    this.elapsedSec = 0;
    this.active = true;
    return true;
  }

  public isActive(): boolean {
    return this.active;
  }

  public cancel(): void {
    this.active = false;
  }

  public step(dtSec: number): CameraPose | null {
    if (!this.active) return null;

    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0;
    this.elapsedSec += safeDt;

    if (this.elapsedSec >= this.durationSec - 1e-6) {
      this.active = false;
      return {
        position: { x: this.toPos.x, y: this.toPos.y, z: this.toPos.z },
        pitch: 0,
        yaw: this.yaw,
      };
    }

    const t = easeOutCubic(this.elapsedSec / this.durationSec);
    return {
      position: {
        x: this.fromPos.x + (this.toPos.x - this.fromPos.x) * t,
        y: this.fromPos.y + (this.toPos.y - this.fromPos.y) * t,
        z: this.fromPos.z + (this.toPos.z - this.fromPos.z) * t,
      },
      pitch: 0,
      yaw: this.yaw,
    };
  }
}
