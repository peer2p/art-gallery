import type { TourOrderMode } from '@art-gallery/shared';
import type { ResolvedPlacement } from '../types.js';
import type { FloorPlan, RoomRect } from './procedural/FloorPlanGenerator.js';

export interface TourOrderOptions {
  /** Ordering strategy. Defaults to 'manual' when omitted for backward compatibility. */
  mode?: TourOrderMode;
  /** Procedural gallery floor plan (rooms, walls, walkable connections). */
  floorPlan?: FloorPlan | null;
  /** Starting visitor position in world coordinates. */
  spawnPosition?: { x: number; y?: number; z: number } | null;
  /** Starting visitor yaw in radians (Babylon convention: 0 = +Z, +PI/2 = +X). */
  spawnRotationY?: number | null;
}

interface Point2D {
  x: number;
  z: number;
}

const TWO_PI = Math.PI * 2;
const WALL_PROBE_OFFSET = 0.35;
const VIEW_STANDOFF_METERS = 1.0;
const SALON_COLUMN_EPSILON_METERS = 0.35;

function normalizePositiveAngle(rad: number): number {
  const mod = rad % TWO_PI;
  return mod < 0 ? mod + TWO_PI : mod;
}

function dist2D(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function getOutwardNormal(placement: ResolvedPlacement): Point2D {
  return {
    x: Math.sin(placement.rotation.y),
    z: Math.cos(placement.rotation.y),
  };
}

/**
 * Returns the approximate standing point in front of a placement.
 * For wall artworks this separates front/back sides of partition walls cleanly;
 * for floor/pedestal sculptures it stays at the sculpture's XZ position.
 */
function getInteractionPoint(placement: ResolvedPlacement): Point2D {
  if (placement.placementType === 'wall') {
    const n = getOutwardNormal(placement);
    return {
      x: placement.position.x + n.x * VIEW_STANDOFF_METERS,
      z: placement.position.z + n.z * VIEW_STANDOFF_METERS,
    };
  }
  return { x: placement.position.x, z: placement.position.z };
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
 * Resolves the room that faces a placement (probing slightly along the outward normal
 * for wall artworks so shared walls always map to the room on the front side).
 */
function resolvePlacementRoom(placement: ResolvedPlacement, rooms: readonly RoomRect[]): RoomRect | null {
  if (placement.placementType === 'wall') {
    const n = getOutwardNormal(placement);
    return findContainingOrNearestRoom(
      placement.position.x + n.x * WALL_PROBE_OFFSET,
      placement.position.z + n.z * WALL_PROBE_OFFSET,
      rooms,
    );
  }
  return findContainingOrNearestRoom(placement.position.x, placement.position.z, rooms);
}

/**
 * Computes the manual ordering (ascending `tourOrder`, nulls last, stable on ties).
 */
export function sortPlacementsManual(placements: readonly ResolvedPlacement[]): ResolvedPlacement[] {
  return placements
    .map((p, idx) => ({ p, idx }))
    .sort((a, b) => {
      const oa = a.p.tourOrder ?? Number.MAX_SAFE_INTEGER;
      const ob = b.p.tourOrder ?? Number.MAX_SAFE_INTEGER;
      if (oa !== ob) return oa - ob;
      return a.idx - b.idx;
    })
    .map((entry) => entry.p);
}

/**
 * Computes the room traversal order across a multi-room FloorPlan using DFS with
 * directional preference (clockwise = left-first, counterclockwise = right-first).
 */
function computeRoomTraversalOrder(
  plan: FloorPlan,
  spawn: Point2D,
  spawnRotationY: number,
  direction: 'cw' | 'ccw',
): { room: RoomRect; entryPoint: Point2D; fallbackEntryAngle: number }[] {
  if (plan.rooms.length === 0) return [];

  const roomById = new Map<string, RoomRect>(plan.rooms.map((r) => [r.id, r]));
  const adj = new Map<string, string[]>();
  for (const r of plan.rooms) {
    adj.set(r.id, []);
  }
  for (const [a, b] of plan.connections) {
    adj.get(a)?.push(b);
    adj.get(b)?.push(a);
  }

  const startRoom = findContainingOrNearestRoom(spawn.x, spawn.z, plan.rooms) ?? plan.rooms[0];
  const visited = new Set<string>();
  const result: { room: RoomRect; entryPoint: Point2D; fallbackEntryAngle: number }[] = [];

  const computeDirectionalDelta = (targetAngle: number, refAngle: number): number =>
    direction === 'cw'
      ? normalizePositiveAngle(targetAngle - refAngle)
      : normalizePositiveAngle(refAngle - targetAngle);

  const computePortalEntry = (from: RoomRect, to: RoomRect): Point2D => {
    const overlapMinX = Math.max(from.centerX - from.width / 2, to.centerX - to.width / 2);
    const overlapMaxX = Math.min(from.centerX + from.width / 2, to.centerX + to.width / 2);
    const overlapMinZ = Math.max(from.centerZ - from.depth / 2, to.centerZ - to.depth / 2);
    const overlapMaxZ = Math.min(from.centerZ + from.depth / 2, to.centerZ + to.depth / 2);

    const x =
      overlapMinX <= overlapMaxX
        ? (overlapMinX + overlapMaxX) / 2
        : to.centerX + Math.sign(from.centerX - to.centerX) * (to.width / 2);
    const z =
      overlapMinZ <= overlapMaxZ
        ? (overlapMinZ + overlapMaxZ) / 2
        : to.centerZ + Math.sign(from.centerZ - to.centerZ) * (to.depth / 2);
    return { x, z };
  };

  const dfs = (room: RoomRect, entryPoint: Point2D, fallbackEntryAngle: number): void => {
    visited.add(room.id);
    result.push({ room, entryPoint, fallbackEntryAngle });

    const dxEntry = entryPoint.x - room.centerX;
    const dzEntry = entryPoint.z - room.centerZ;
    const refAngle =
      Math.hypot(dxEntry, dzEntry) > 0.25 ? Math.atan2(dxEntry, dzEntry) : fallbackEntryAngle;

    const neighbors = (adj.get(room.id) ?? [])
      .map((id) => roomById.get(id))
      .filter((r): r is RoomRect => Boolean(r) && !visited.has(r!.id));

    neighbors.sort((a, b) => {
      const angleA = Math.atan2(a.centerX - room.centerX, a.centerZ - room.centerZ);
      const angleB = Math.atan2(b.centerX - room.centerX, b.centerZ - room.centerZ);
      return computeDirectionalDelta(angleA, refAngle) - computeDirectionalDelta(angleB, refAngle);
    });

    for (const next of neighbors) {
      if (visited.has(next.id)) continue;
      const portal = computePortalEntry(room, next);
      const fromAngle = Math.atan2(room.centerX - next.centerX, room.centerZ - next.centerZ);
      dfs(next, portal, fromAngle);
    }
  };

  // Opposite of spawn facing direction serves as fallback when spawning at exact room center
  const startFallbackAngle = normalizePositiveAngle(spawnRotationY + Math.PI);
  dfs(startRoom, spawn, startFallbackAngle);

  // Defensive fallback for any disconnected rooms
  const remaining = plan.rooms
    .filter((r) => !visited.has(r.id))
    .sort(
      (a, b) =>
        dist2D({ x: a.centerX, z: a.centerZ }, spawn) - dist2D({ x: b.centerX, z: b.centerZ }, spawn),
    );
  for (const r of remaining) {
    const entryAngle = Math.atan2(spawn.x - r.centerX, spawn.z - r.centerZ);
    dfs(r, { x: r.centerX, z: r.centerZ }, entryAngle);
  }

  return result;
}

/**
 * Determines whether a placement sits on the outer perimeter wall of a room
 * (as opposed to freestanding floor/pedestal sculptures or interior partition walls).
 */
function isPerimeterWallPlacement(placement: ResolvedPlacement, room: RoomRect): boolean {
  if (placement.placementType !== 'wall') return false;

  const minX = room.centerX - room.width / 2;
  const maxX = room.centerX + room.width / 2;
  const minZ = room.centerZ - room.depth / 2;
  const maxZ = room.centerZ + room.depth / 2;

  const distToOuterWall = Math.min(
    Math.abs(placement.position.x - minX),
    Math.abs(maxX - placement.position.x),
    Math.abs(placement.position.z - minZ),
    Math.abs(maxZ - placement.position.z),
  );
  const threshold = Math.min(0.85, Math.min(room.width, room.depth) * 0.22);
  return distToOuterWall <= threshold;
}

/**
 * Sorts stacked vertical columns (salon hangings) top-to-bottom within an already
 * azimuthally ordered perimeter sequence.
 */
function sortSalonColumnsTopToBottom(ordered: ResolvedPlacement[]): ResolvedPlacement[] {
  if (ordered.length <= 1) return ordered;
  const result = [...ordered];
  let i = 0;
  while (i < result.length) {
    let j = i + 1;
    const base = result[i];
    const baseN = getOutwardNormal(base);
    while (j < result.length) {
      const cand = result[j];
      const candN = getOutwardNormal(cand);
      const sameFacing = baseN.x * candN.x + baseN.z * candN.z > 0.85;
      const horizDist = Math.hypot(
        cand.position.x - base.position.x,
        cand.position.z - base.position.z,
      );
      if (sameFacing && horizDist <= SALON_COLUMN_EPSILON_METERS) {
        j++;
      } else {
        break;
      }
    }
    if (j - i > 1) {
      const slice = result.slice(i, j).sort((a, b) => b.position.y - a.position.y);
      result.splice(i, j - i, ...slice);
    }
    i = j;
  }
  return result;
}

/**
 * Inserts interior placements (freestanding sculptures, pedestals, interior partition artworks)
 * into an existing room perimeter route using greedy Cheapest Insertion so visitors encounter
 * them naturally along the way without backtracking.
 */
function insertInteriorCheapest(
  perimeterRoute: ResolvedPlacement[],
  interiorPlacements: ResolvedPlacement[],
  entryPoint: Point2D,
): ResolvedPlacement[] {
  if (interiorPlacements.length === 0) return perimeterRoute;

  const route = [...perimeterRoute];
  const remaining = [...interiorPlacements];

  // If the room has only interior placements, seed with the one closest to the entry point
  if (route.length === 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = dist2D(entryPoint, getInteractionPoint(remaining[i]));
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    route.push(remaining.splice(bestIdx, 1)[0]);
  }

  while (remaining.length > 0) {
    let bestItemIdx = 0;
    let bestInsertPos = route.length;
    let bestCost = Infinity;

    for (let itemIdx = 0; itemIdx < remaining.length; itemIdx++) {
      const candPt = getInteractionPoint(remaining[itemIdx]);

      for (let pos = 0; pos <= route.length; pos++) {
        const prevPt = pos === 0 ? entryPoint : getInteractionPoint(route[pos - 1]);
        let cost: number;
        if (pos < route.length) {
          const nextPt = getInteractionPoint(route[pos]);
          cost = dist2D(prevPt, candPt) + dist2D(candPt, nextPt) - dist2D(prevPt, nextPt);
        } else {
          cost = dist2D(prevPt, candPt);
        }

        if (cost < bestCost - 1e-6) {
          bestCost = cost;
          bestItemIdx = itemIdx;
          bestInsertPos = pos;
        }
      }
    }

    const [chosen] = remaining.splice(bestItemIdx, 1);
    route.splice(bestInsertPos, 0, chosen);
  }

  return route;
}

/**
 * Orders placements inside a single room by sweeping radially around the room perimeter
 * from the entry point (clockwise or counterclockwise) and inserting interior artworks
 * along the way via cheapest insertion.
 */
function sortRoomPlacementsRadial(
  placementsInRoom: ResolvedPlacement[],
  room: RoomRect,
  entryPoint: Point2D,
  fallbackEntryAngle: number,
  direction: 'cw' | 'ccw',
): ResolvedPlacement[] {
  if (placementsInRoom.length <= 1) return [...placementsInRoom];

  const perimeter: ResolvedPlacement[] = [];
  const interior: ResolvedPlacement[] = [];

  for (const p of placementsInRoom) {
    if (isPerimeterWallPlacement(p, room)) {
      perimeter.push(p);
    } else {
      interior.push(p);
    }
  }

  const dxEntry = entryPoint.x - room.centerX;
  const dzEntry = entryPoint.z - room.centerZ;
  const entryAngle =
    Math.hypot(dxEntry, dzEntry) > 0.25 ? Math.atan2(dxEntry, dzEntry) : fallbackEntryAngle;

  const sweepAngle = (p: ResolvedPlacement): number => {
    const angle = Math.atan2(p.position.x - room.centerX, p.position.z - room.centerZ);
    return direction === 'cw'
      ? normalizePositiveAngle(angle - entryAngle)
      : normalizePositiveAngle(entryAngle - angle);
  };

  const orderedPerimeter = sortSalonColumnsTopToBottom(
    [...perimeter].sort((a, b) => {
      const diff = sweepAngle(a) - sweepAngle(b);
      if (Math.abs(diff) > 1e-5) return diff;
      return b.position.y - a.position.y;
    }),
  );

  return insertInteriorCheapest(orderedPerimeter, interior, entryPoint);
}

/**
 * Synthesizes a bounding room rectangle from placements when no procedural FloorPlan is available
 * (e.g. custom GLTF galleries).
 */
function buildSyntheticRoom(placements: readonly ResolvedPlacement[], spawn: Point2D): RoomRect {
  let minX = spawn.x;
  let maxX = spawn.x;
  let minZ = spawn.z;
  let maxZ = spawn.z;
  for (const p of placements) {
    if (p.position.x < minX) minX = p.position.x;
    if (p.position.x > maxX) maxX = p.position.x;
    if (p.position.z < minZ) minZ = p.position.z;
    if (p.position.z > maxZ) maxZ = p.position.z;
  }
  const width = Math.max(2, maxX - minX);
  const depth = Math.max(2, maxZ - minZ);
  return {
    id: 'synthetic_room',
    centerX: (minX + maxX) / 2,
    centerZ: (minZ + maxZ) / 2,
    width,
    depth,
    height: 4,
    kind: 'hall',
  };
}

/**
 * Orders placements by greedy nearest-neighbor starting at spawn, with a wall-continuity
 * preference so adjacent artworks on the same wall are visited before crossing the room.
 */
function sortPlacementsNearestNeighbor(
  placements: readonly ResolvedPlacement[],
  spawn: Point2D,
): ResolvedPlacement[] {
  if (placements.length <= 1) return [...placements];

  const remaining = [...placements];
  const result: ResolvedPlacement[] = [];
  let currentPos: Point2D = { ...spawn };
  let prevPlacement: ResolvedPlacement | null = null;

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestCost = Infinity;

    const prevNormal = prevPlacement?.placementType === 'wall' ? getOutwardNormal(prevPlacement) : null;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const candPt = getInteractionPoint(cand);
      let cost = dist2D(currentPos, candPt);

      // Prefer continuing along the same wall plane rather than zigzagging across the room
      if (prevPlacement && prevNormal && cand.placementType === 'wall') {
        const candNormal = getOutwardNormal(cand);
        const sameFacing = prevNormal.x * candNormal.x + prevNormal.z * candNormal.z > 0.85;
        if (sameFacing) {
          const planeOffset = Math.abs(
            (cand.position.x - prevPlacement.position.x) * prevNormal.x +
              (cand.position.z - prevPlacement.position.z) * prevNormal.z,
          );
          if (planeOffset < 0.45) {
            cost *= 0.72;
          }
        }
      }

      if (cost < bestCost) {
        bestCost = cost;
        bestIdx = i;
      }
    }

    const [chosen] = remaining.splice(bestIdx, 1);
    result.push(chosen);
    currentPos = getInteractionPoint(chosen);
    prevPlacement = chosen;
  }

  return result;
}

/**
 * Sorts exhibition placements according to the configured tour ordering strategy.
 */
export function solveTourOrder(
  placements: readonly ResolvedPlacement[],
  options?: TourOrderOptions,
): ResolvedPlacement[] {
  if (placements.length <= 1) return [...placements];

  const mode: TourOrderMode = options?.mode ?? 'manual';
  if (mode === 'manual') {
    return sortPlacementsManual(placements);
  }

  const plan = options?.floorPlan ?? null;
  const spawn: Point2D = options?.spawnPosition
    ? { x: options.spawnPosition.x, z: options.spawnPosition.z }
    : plan
      ? { x: plan.spawnPosition.x, z: plan.spawnPosition.z }
      : { x: 0, z: 0 };
  const spawnRotationY = options?.spawnRotationY ?? plan?.spawnRotationY ?? 0;

  if (mode === 'nearest_neighbor') {
    return sortPlacementsNearestNeighbor(placements, spawn);
  }

  const direction: 'cw' | 'ccw' = mode === 'room_counterclockwise' ? 'ccw' : 'cw';

  if (!plan || plan.rooms.length === 0) {
    const syntheticRoom = buildSyntheticRoom(placements, spawn);
    const fallbackAngle = normalizePositiveAngle(spawnRotationY + Math.PI);
    return sortRoomPlacementsRadial([...placements], syntheticRoom, spawn, fallbackAngle, direction);
  }

  // Group placements by their facing room
  const byRoom = new Map<string, ResolvedPlacement[]>();
  for (const p of placements) {
    const room = resolvePlacementRoom(p, plan.rooms);
    const key = room?.id ?? plan.rooms[0].id;
    let list = byRoom.get(key);
    if (!list) {
      list = [];
      byRoom.set(key, list);
    }
    list.push(p);
  }

  const roomOrder = computeRoomTraversalOrder(plan, spawn, spawnRotationY, direction);
  const sorted: ResolvedPlacement[] = [];

  for (const { room, entryPoint, fallbackEntryAngle } of roomOrder) {
    const roomPlacements = byRoom.get(room.id);
    if (!roomPlacements || roomPlacements.length === 0) continue;
    sorted.push(
      ...sortRoomPlacementsRadial(roomPlacements, room, entryPoint, fallbackEntryAngle, direction),
    );
  }

  return sorted;
}
