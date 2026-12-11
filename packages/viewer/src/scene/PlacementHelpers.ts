import type { ProceduralDecorationKind } from '@art-gallery/shared';
import type { RoomRect, WallSegment } from './procedural/FloorPlanGenerator.js';

export type ArtworkAlignMode =
  | 'free'
  | 'eye_level'
  | 'wall_center'
  | 'top_line'
  | 'bottom_line'
  | 'grid';

export interface GuideGridOptions {
  enabled: boolean;
  alignMode: ArtworkAlignMode;
  /** Reference horizontal line height in meters (used by eye_level, top_line, bottom_line) */
  referenceLineMeters: number;
  /** Grid spacing in meters (default 0.25m for snapping, 0.5m for major lines) */
  gridStepMeters: number;
  /** Whether to snap horizontal wall position to gridStepMeters when grid is enabled */
  snapHorizontal?: boolean;
}

export interface WallObstacle {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ClampedDecorationPosition {
  x: number;
  z: number;
  snappedToCorner: boolean;
  blocked: boolean;
}

export interface ArtworkPreviewSpec {
  kind: 'painting' | 'sculpture';
  widthCm: number;
  heightCm: number;
  depthCm: number;
  frame?: {
    type: 'procedural' | 'gltf';
    profileWidthCm: number;
    profileDepthCm: number;
    matboardWidthCm: number;
    paddingCm?: number;
  } | null;
  pedestal?: {
    widthCm: number;
    depthCm: number;
    heightCm: number;
  } | null;
}

export interface ArtworkPreviewBounds {
  innerWidth: number;
  innerHeight: number;
  innerDepth: number;
  outerWidth: number;
  outerHeight: number;
  outerDepth: number;
  hasFrame: boolean;
  pedestalHeight: number;
  pedestalWidth: number;
  pedestalDepth: number;
}

/**
 * Computes physical inner and outer bounding-box dimensions in meters for an artwork placement
 * preview, accounting for procedural frames (matboard, padding, profile) and sculpture pedestals.
 */
export function computeArtworkPreviewBounds(spec: ArtworkPreviewSpec): ArtworkPreviewBounds {
  const innerWidth = Math.max(0.05, (spec.widthCm || 80) / 100);
  const innerHeight = Math.max(0.05, (spec.heightCm || 80) / 100);
  const innerDepth = Math.max(0.015, (spec.depthCm || 2) / 100);

  if (spec.kind === 'sculpture') {
    const pedestalHeight = spec.pedestal ? Math.max(0, spec.pedestal.heightCm / 100) : 0;
    const pedestalWidth = spec.pedestal ? Math.max(0.1, spec.pedestal.widthCm / 100) : 0;
    const pedestalDepth = spec.pedestal ? Math.max(0.1, spec.pedestal.depthCm / 100) : 0;
    return {
      innerWidth,
      innerHeight,
      innerDepth,
      outerWidth: Math.max(innerWidth, pedestalWidth),
      outerHeight: innerHeight + pedestalHeight,
      outerDepth: Math.max(innerDepth, pedestalDepth),
      hasFrame: false,
      pedestalHeight,
      pedestalWidth,
      pedestalDepth,
    };
  }

  const hasFrame = Boolean(spec.frame && spec.frame.type === 'procedural');
  const frameExtra =
    hasFrame && spec.frame
      ? ((spec.frame.profileWidthCm + spec.frame.matboardWidthCm + Math.max(0, spec.frame.paddingCm ?? 0)) * 2) / 100
      : 0;
  const outerDepth =
    hasFrame && spec.frame ? Math.max(innerDepth, spec.frame.profileDepthCm / 100) : innerDepth;

  return {
    innerWidth,
    innerHeight,
    innerDepth,
    outerWidth: innerWidth + frameExtra,
    outerHeight: innerHeight + frameExtra,
    outerDepth,
    hasFrame,
    pedestalHeight: 0,
    pedestalWidth: 0,
    pedestalDepth: 0,
  };
}

export const DEFAULT_REFERENCE_LINES: Record<ArtworkAlignMode, number> = {
  free: 1.55,
  eye_level: 1.55,
  wall_center: 2.3,
  top_line: 2.2,
  bottom_line: 1.1,
  grid: 1.55,
};

/**
 * Steps a rotation angle in degrees by `deltaDeg` (typically ±45°) and normalizes to [0, 360).
 */
export function stepRotationDeg(currentDeg: number, deltaDeg: number): number {
  const raw = Math.round(currentDeg + deltaDeg);
  return ((raw % 360) + 360) % 360;
}

/**
 * Returns the base (unscaled, unrotated) floor footprint in meters for built-in procedural decorations.
 */
export function getProceduralDecorationFootprint(
  kind: ProceduralDecorationKind | null | undefined,
): { width: number; depth: number } {
  switch (kind) {
    case 'round_bench':
      return { width: 2.16, depth: 2.16 };
    case 'wooden_bench':
      return { width: 1.8, depth: 0.52 };
    case 'l_bench':
      return { width: 2.6, depth: 2.0 };
    case 'lounge_chair':
      return { width: 0.76, depth: 0.78 };
    case 'plant_pot':
      return { width: 0.78, depth: 0.78 };
    case 'planter_box':
      return { width: 1.5, depth: 0.55 };
    case 'olive_tree':
      return { width: 0.95, depth: 0.95 };
    case 'fiddle_leaf_fig':
      return { width: 0.85, depth: 0.85 };
    case 'monstera_plant':
      return { width: 0.95, depth: 0.95 };
    case 'snake_plant':
      return { width: 0.55, depth: 0.55 };
    case 'bamboo_planter':
      return { width: 1.5, depth: 0.45 };
    case 'dried_branch_vase':
      return { width: 0.56, depth: 0.56 };
    case 'info_kiosk':
      return { width: 0.52, depth: 0.38 };
    case 'sculpture_platform':
      return { width: 3.4, depth: 2.0 };
    case 'sculpture_pedestal':
      return { width: 0.65, depth: 0.65 };
    case 'display_vitrine':
      return { width: 0.9, depth: 0.9 };
    case 'reception_desk':
      return { width: 2.4, depth: 0.85 };
    case 'floor_lamp':
      return { width: 0.54, depth: 0.54 };
    case 'stanchion_barrier':
      return { width: 1.76, depth: 0.34 };
    case 'catalog_table':
      return { width: 1.4, depth: 0.64 };
    case 'easel_display':
      return { width: 0.78, depth: 0.82 };
    case 'wall_divider':
      return { width: 2.82, depth: 0.27 };
    case 'museum_bench':
    default:
      return { width: 1.8, depth: 0.75 };
  }
}

/**
 * Computes world-space axis-aligned half-extents (halfX, halfZ) for a box of given base
 * width/depth after applying uniform scale and Y-axis rotation.
 */
export function computeRotatedHalfExtents(
  width: number,
  depth: number,
  scale: number,
  rotationYRad: number,
): { halfX: number; halfZ: number } {
  const safeScale = Math.max(0.01, scale || 1);
  const hw = (Math.max(0.1, width) * safeScale) / 2;
  const hd = (Math.max(0.1, depth) * safeScale) / 2;
  const c = Math.abs(Math.cos(rotationYRad));
  const s = Math.abs(Math.sin(rotationYRad));
  return {
    halfX: hw * c + hd * s,
    halfZ: hw * s + hd * c,
  };
}

/**
 * Converts a FloorPlan WallSegment into an axis-aligned 2D floor obstacle AABB.
 */
export function wallSegmentToObstacle(seg: WallSegment): WallObstacle {
  const { halfX, halfZ } = computeRotatedHalfExtents(seg.length, seg.thickness, 1, seg.rotationY);
  return {
    minX: seg.centerX - halfX,
    maxX: seg.centerX + halfX,
    minZ: seg.centerZ - halfZ,
    maxZ: seg.centerZ + halfZ,
  };
}

function findBestRoom(x: number, z: number, rooms: RoomRect[]): RoomRect | null {
  if (rooms.length === 0) return null;

  // Prefer a room that directly contains the point
  for (const r of rooms) {
    const minX = r.centerX - r.width / 2;
    const maxX = r.centerX + r.width / 2;
    const minZ = r.centerZ - r.depth / 2;
    const maxZ = r.centerZ + r.depth / 2;
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
      return r;
    }
  }

  // Otherwise pick the room with minimum squared distance from its interior rectangle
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

function overlapsObstacle(
  x: number,
  z: number,
  halfX: number,
  halfZ: number,
  wallMargin: number,
  obs: WallObstacle,
): boolean {
  const eps = 1e-4;
  return (
    x + halfX + wallMargin > obs.minX + eps &&
    x - halfX - wallMargin < obs.maxX - eps &&
    z + halfZ + wallMargin > obs.minZ + eps &&
    z - halfZ - wallMargin < obs.maxZ - eps
  );
}

function pushOutOfObstacle(
  x: number,
  z: number,
  halfX: number,
  halfZ: number,
  wallMargin: number,
  obs: WallObstacle,
): { x: number; z: number } {
  const expandX = halfX + wallMargin;
  const expandZ = halfZ + wallMargin;
  const eMinX = obs.minX - expandX;
  const eMaxX = obs.maxX + expandX;
  const eMinZ = obs.minZ - expandZ;
  const eMaxZ = obs.maxZ + expandZ;

  if (x <= eMinX || x >= eMaxX || z <= eMinZ || z >= eMaxZ) {
    return { x, z };
  }

  const dLeft = x - eMinX;
  const dRight = eMaxX - x;
  const dTop = z - eMinZ;
  const dBottom = eMaxZ - z;
  const minPen = Math.min(dLeft, dRight, dTop, dBottom);

  if (minPen === dLeft) return { x: eMinX, z };
  if (minPen === dRight) return { x: eMaxX, z };
  if (minPen === dTop) return { x, z: eMinZ };
  return { x, z: eMaxZ };
}

/**
 * Clamps a decoration's floor position (x, z) so it never intersects walls or slides through
 * room corners, and snaps cleanly into interior corners when approaching two adjacent walls.
 */
export function clampDecorationToRoomAndWalls(
  x: number,
  z: number,
  halfX: number,
  halfZ: number,
  rooms: RoomRect[],
  obstacles: WallObstacle[],
  options: { wallMargin?: number; cornerSnapThreshold?: number } = {},
): ClampedDecorationPosition {
  const wallMargin = options.wallMargin ?? 0.06;
  const cornerSnapThreshold = options.cornerSnapThreshold ?? 0.45;

  let cx = x;
  let cz = z;
  let snappedToCorner = false;
  let blocked = false;

  const room = findBestRoom(x, z, rooms);
  if (room) {
    const minX = room.centerX - room.width / 2 + halfX + wallMargin;
    const maxX = room.centerX + room.width / 2 - halfX - wallMargin;
    const minZ = room.centerZ - room.depth / 2 + halfZ + wallMargin;
    const maxZ = room.centerZ + room.depth / 2 - halfZ - wallMargin;

    if (minX > maxX || minZ > maxZ) {
      // Decoration is wider or deeper than the room itself
      return {
        x: Number(room.centerX.toFixed(3)),
        z: Number(room.centerZ.toFixed(3)),
        snappedToCorner: false,
        blocked: true,
      };
    }

    cx = Math.min(Math.max(cx, minX), maxX);
    cz = Math.min(Math.max(cz, minZ), maxZ);

    // Snap into a corner when close to both an X wall and a Z wall
    const distMinX = Math.abs(cx - minX);
    const distMaxX = Math.abs(cx - maxX);
    const distMinZ = Math.abs(cz - minZ);
    const distMaxZ = Math.abs(cz - maxZ);

    const nearX = Math.min(distMinX, distMaxX) <= cornerSnapThreshold;
    const nearZ = Math.min(distMinZ, distMaxZ) <= cornerSnapThreshold;
    if (nearX && nearZ) {
      cx = distMinX <= distMaxX ? minX : maxX;
      cz = distMinZ <= distMaxZ ? minZ : maxZ;
      snappedToCorner = true;
    }
  }

  // Resolve collisions against interior partition walls or GLTF wall obstacles
  for (let pass = 0; pass < 2; pass++) {
    for (const obs of obstacles) {
      if (overlapsObstacle(cx, cz, halfX, halfZ, wallMargin, obs)) {
        const pushed = pushOutOfObstacle(cx, cz, halfX, halfZ, wallMargin, obs);
        cx = pushed.x;
        cz = pushed.z;
      }
    }
    if (room) {
      const minX = room.centerX - room.width / 2 + halfX + wallMargin;
      const maxX = room.centerX + room.width / 2 - halfX - wallMargin;
      const minZ = room.centerZ - room.depth / 2 + halfZ + wallMargin;
      const maxZ = room.centerZ + room.depth / 2 - halfZ - wallMargin;
      cx = Math.min(Math.max(cx, minX), maxX);
      cz = Math.min(Math.max(cz, minZ), maxZ);
    }
  }

  // Final verification: if still overlapping any obstacle, mark blocked
  for (const obs of obstacles) {
    if (overlapsObstacle(cx, cz, halfX, halfZ, wallMargin, obs)) {
      blocked = true;
      break;
    }
  }

  return {
    x: Number(cx.toFixed(3)),
    z: Number(cz.toFixed(3)),
    snappedToCorner,
    blocked,
  };
}

/**
 * Computes the aligned 3D position for a wall-mounted artwork given the active GuideGridOptions.
 */
export function computeAlignedArtworkPosition(
  pick: { x: number; y: number; z: number; rotationY: number },
  artworkHeightMeters: number,
  wallHeightMeters: number,
  grid: GuideGridOptions,
): { x: number; y: number; z: number } {
  const safeArtH = Math.max(0.05, artworkHeightMeters);
  const safeWallH = Math.max(1.5, wallHeightMeters);
  const minCenterY = Math.min(safeWallH / 2, safeArtH / 2 + 0.15);
  const maxCenterY = Math.max(minCenterY, safeWallH - safeArtH / 2 - 0.15);

  if (!grid.enabled) {
    const clampedY = Math.min(Math.max(pick.y, Math.max(minCenterY, 0.5)), maxCenterY);
    return {
      x: Number(pick.x.toFixed(3)),
      y: Number(clampedY.toFixed(3)),
      z: Number(pick.z.toFixed(3)),
    };
  }

  const step = Math.max(0.05, grid.gridStepMeters || 0.25);
  let targetY = pick.y;

  switch (grid.alignMode) {
    case 'eye_level':
      targetY = grid.referenceLineMeters;
      break;
    case 'wall_center':
      targetY = safeWallH / 2;
      break;
    case 'top_line':
      targetY = grid.referenceLineMeters - safeArtH / 2;
      break;
    case 'bottom_line':
      targetY = grid.referenceLineMeters + safeArtH / 2;
      break;
    case 'grid':
      targetY = Math.round(pick.y / step) * step;
      break;
    case 'free':
    default:
      targetY = pick.y;
      break;
  }

  const clampedY = Math.min(Math.max(targetY, minCenterY), maxCenterY);

  let outX = pick.x;
  let outZ = pick.z;
  if (grid.snapHorizontal !== false) {
    // Snap along the wall tangent direction so the artwork stays flush on the wall plane
    const tangentX = Math.cos(pick.rotationY);
    const tangentZ = -Math.sin(pick.rotationY);
    const normalX = Math.sin(pick.rotationY);
    const normalZ = Math.cos(pick.rotationY);

    const alongWall = pick.x * tangentX + pick.z * tangentZ;
    const alongNormal = pick.x * normalX + pick.z * normalZ;
    const snappedAlongWall = Math.round(alongWall / step) * step;

    outX = snappedAlongWall * tangentX + alongNormal * normalX;
    outZ = snappedAlongWall * tangentZ + alongNormal * normalZ;
  }

  return {
    x: Number(outX.toFixed(3)),
    y: Number(clampedY.toFixed(3)),
    z: Number(outZ.toFixed(3)),
  };
}
