import type { FloorPlan, RoomRect, WallSegment } from './procedural/FloorPlanGenerator.js';

export type AutoHangVerticalAlign = 'top_line' | 'eye_level' | 'bottom_line';

export type AutoHangSortOrder =
  | 'work_number'
  | 'title_asc'
  | 'year_asc'
  | 'year_desc'
  | 'size_desc'
  | 'size_asc';

export interface AutoHangOptions {
  /** Group artworks by normalized medium/technique and never mix techniques on the same wall face. */
  clusterByMedium: boolean;
  /** Maximum total artworks per standard wall face. */
  maxArtworksPerWall: number;
  /** Maximum edge-to-edge distance in meters to the next artwork on the same wall. */
  maxSpacingMeters: number;
  /** Minimum edge-to-edge distance in meters between adjacent artworks on the same wall. */
  minSpacingMeters: number;
  /** Maximum total artworks per passage/corridor/portal wall face. */
  maxArtworksPerPassageWall: number;
  /** Vertical alignment mode for hung artworks. */
  verticalAlign: AutoHangVerticalAlign;
  /** Reference hanging height in meters (top edge when verticalAlign === 'top_line'). */
  hangingHeightMeters: number;
  /** Hang around rooms in clockwise order (false = counter-clockwise). */
  clockwise: boolean;
  /** Minimum clearance from wall corners / portal edges in meters. */
  wallMarginMeters: number;
  /** Sort order for artworks within each technique group (or overall). */
  sortOrder: AutoHangSortOrder;
  /** Include freestanding partition walls inside halls. */
  includePartitionWalls: boolean;
}

export const DEFAULT_AUTO_HANG_OPTIONS: AutoHangOptions = {
  clusterByMedium: true,
  maxArtworksPerWall: 2,
  maxSpacingMeters: 3.0,
  minSpacingMeters: 0.6,
  maxArtworksPerPassageWall: 1,
  verticalAlign: 'top_line',
  hangingHeightMeters: 2.5,
  clockwise: true,
  wallMarginMeters: 0.8,
  sortOrder: 'work_number',
  includePartitionWalls: true,
};

export interface AutoHangArtworkCandidate {
  id: string;
  title: string;
  workNumber?: string | null;
  year?: string | null;
  medium?: string | null;
  outerWidthMeters: number;
  outerHeightMeters: number;
}

export interface ExistingWallPlacement {
  id: string;
  artworkId: string;
  medium?: string | null;
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
  surfaceMeshName?: string | null;
  outerWidthMeters: number;
}

export interface PlannedWallPlacement {
  artworkId: string;
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
  surfaceMeshName: string;
  roomId: string;
  isPassageWall: boolean;
  mediumKey: string;
}

export interface AutoHangPlanResult {
  placements: PlannedWallPlacement[];
  unplacedArtworkIds: string[];
}

export interface AutoHangContext {
  floorPlan: FloorPlan | null;
  existingWallPlacements: ExistingWallPlacement[];
  spawnPosition: { x: number; y: number; z: number };
  spawnRotationY: number;
  wallHeightMeters: number;
}

interface Point2D {
  x: number;
  z: number;
}

interface WallFace {
  key: string;
  meshName: string;
  roomId: string;
  isPassageWall: boolean;
  isPartition: boolean;
  surfaceX: number;
  surfaceZ: number;
  nx: number;
  nz: number;
  tx: number;
  tz: number;
  rotY: number;
  length: number;
  height: number;
  occupiedIntervals: Array<{ start: number; end: number }>;
  existingCount: number;
  placedCount: number;
  mediaKeys: Set<string>;
}

interface FreeSpan {
  start: number;
  end: number;
  boundedLeftByArtwork: boolean;
  boundedRightByArtwork: boolean;
}

const TWO_PI = Math.PI * 2;
const ROOM_PROBE_OFFSET = 0.35;

function normalizePositiveAngle(rad: number): number {
  const mod = rad % TWO_PI;
  return mod < 0 ? mod + TWO_PI : mod;
}

function normalizeStrictPositiveAngle(rad: number): number {
  const angle = normalizePositiveAngle(rad);
  return angle < 1e-4 ? TWO_PI : angle;
}

export function normalizeMediumKey(medium: string | null | undefined): string {
  return typeof medium === 'string' ? medium.trim().toLowerCase() : '';
}

function round3(val: number): number {
  return Number(val.toFixed(3));
}

function pointInsideRoom(x: number, z: number, room: RoomRect, eps = 0.02): boolean {
  const halfW = room.width / 2 + eps;
  const halfD = room.depth / 2 + eps;
  return (
    x >= room.centerX - halfW &&
    x <= room.centerX + halfW &&
    z >= room.centerZ - halfD &&
    z <= room.centerZ + halfD
  );
}

function findContainingRoom(x: number, z: number, rooms: readonly RoomRect[]): RoomRect | null {
  for (const room of rooms) {
    if (pointInsideRoom(x, z, room, 0.02)) {
      return room;
    }
  }
  return null;
}

function findContainingOrNearestRoom(x: number, z: number, rooms: readonly RoomRect[]): RoomRect | null {
  const direct = findContainingRoom(x, z, rooms);
  if (direct) return direct;
  if (rooms.length === 0) return null;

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

function computeRoomTraversalOrder(
  plan: FloorPlan,
  spawn: Point2D,
  spawnRotationY: number,
  clockwise: boolean,
): Array<{ room: RoomRect; entryPoint: Point2D; fallbackEntryAngle: number }> {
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
  const result: Array<{ room: RoomRect; entryPoint: Point2D; fallbackEntryAngle: number }> = [];

  const computeDirectionalDelta = (targetAngle: number, refAngle: number): number =>
    clockwise
      ? normalizeStrictPositiveAngle(refAngle - targetAngle)
      : normalizeStrictPositiveAngle(targetAngle - refAngle);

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
      .filter((r): r is RoomRect => r !== undefined && !visited.has(r.id));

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

  const startFallbackAngle = normalizePositiveAngle(spawnRotationY + Math.PI);
  dfs(startRoom, spawn, startFallbackAngle);

  // Defensive fallback for any disconnected rooms
  const remaining = plan.rooms
    .filter((r) => !visited.has(r.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const room of remaining) {
    result.push({ room, entryPoint: { x: room.centerX, z: room.centerZ }, fallbackEntryAngle: 0 });
  }

  return result;
}

function isPortalJambWall(seg: WallSegment): boolean {
  return seg.id.endsWith('_left') || seg.id.endsWith('_right');
}

function buildWallFace(
  seg: WallSegment,
  sideSign: 1 | -1,
  room: RoomRect,
): WallFace {
  const nx = seg.normalX * sideSign;
  const nz = seg.normalZ * sideSign;
  const rotY = Math.atan2(nx, nz);
  const tx = Math.cos(rotY);
  const tz = -Math.sin(rotY);
  const offset = seg.thickness / 2;
  const surfaceX = seg.centerX + nx * offset;
  const surfaceZ = seg.centerZ + nz * offset;
  const isPartition = seg.side === 'partition';
  const isPassageWall = !isPartition && (room.kind === 'corridor' || isPortalJambWall(seg));

  return {
    key: `${seg.id}:${sideSign > 0 ? 'front' : 'back'}:${room.id}`,
    meshName: seg.id,
    roomId: room.id,
    isPassageWall,
    isPartition,
    surfaceX,
    surfaceZ,
    nx,
    nz,
    tx,
    tz,
    rotY,
    length: seg.length,
    height: seg.height,
    occupiedIntervals: [],
    existingCount: 0,
    placedCount: 0,
    mediaKeys: new Set<string>(),
  };
}

function extractOrderedWallFaces(
  plan: FloorPlan,
  spawn: Point2D,
  spawnRotationY: number,
  options: AutoHangOptions,
): WallFace[] {
  const roomById = new Map<string, RoomRect>(plan.rooms.map((r) => [r.id, r]));
  const facesByRoom = new Map<string, WallFace[]>();
  for (const room of plan.rooms) {
    facesByRoom.set(room.id, []);
  }

  for (const seg of plan.walls) {
    if (!seg.isDisplayWall) continue;
    if (seg.side === 'partition' && !options.includePartitionWalls) continue;

    // Front face (+normal)
    const frontProbeX = seg.centerX + seg.normalX * (seg.thickness / 2 + ROOM_PROBE_OFFSET);
    const frontProbeZ = seg.centerZ + seg.normalZ * (seg.thickness / 2 + ROOM_PROBE_OFFSET);
    const frontRoom =
      findContainingRoom(frontProbeX, frontProbeZ, plan.rooms) ??
      roomById.get(seg.roomId) ??
      findContainingOrNearestRoom(frontProbeX, frontProbeZ, plan.rooms);

    if (frontRoom) {
      facesByRoom.get(frontRoom.id)?.push(buildWallFace(seg, 1, frontRoom));
    }

    // Back face (-normal): always for partition walls, and also for shared walls facing another room
    if (seg.side === 'partition') {
      const backRoom = frontRoom ?? roomById.get(seg.roomId);
      if (backRoom) {
        facesByRoom.get(backRoom.id)?.push(buildWallFace(seg, -1, backRoom));
      }
    } else {
      const backProbeX = seg.centerX - seg.normalX * (seg.thickness / 2 + ROOM_PROBE_OFFSET);
      const backProbeZ = seg.centerZ - seg.normalZ * (seg.thickness / 2 + ROOM_PROBE_OFFSET);
      const backRoom = findContainingRoom(backProbeX, backProbeZ, plan.rooms);
      if (backRoom && backRoom.id !== frontRoom?.id) {
        facesByRoom.get(backRoom.id)?.push(buildWallFace(seg, -1, backRoom));
      }
    }
  }

  const orderedRooms = computeRoomTraversalOrder(plan, spawn, spawnRotationY, options.clockwise);
  const orderedFaces: WallFace[] = [];

  for (const { room, entryPoint, fallbackEntryAngle } of orderedRooms) {
    const roomFaces = facesByRoom.get(room.id) ?? [];
    if (roomFaces.length === 0) continue;

    const dxEntry = entryPoint.x - room.centerX;
    const dzEntry = entryPoint.z - room.centerZ;
    const refAngle =
      Math.hypot(dxEntry, dzEntry) > 0.25 ? Math.atan2(dxEntry, dzEntry) : fallbackEntryAngle;

    const perimeterFaces = roomFaces.filter((f) => !f.isPartition);
    const partitionFaces = roomFaces.filter((f) => f.isPartition);

    const sortAngleDelta = (face: WallFace): number => {
      const angle = Math.atan2(face.surfaceX - room.centerX, face.surfaceZ - room.centerZ);
      return options.clockwise
        ? normalizeStrictPositiveAngle(refAngle - angle)
        : normalizeStrictPositiveAngle(angle - refAngle);
    };

    perimeterFaces.sort((a, b) => sortAngleDelta(a) - sortAngleDelta(b));
    partitionFaces.sort((a, b) => sortAngleDelta(a) - sortAngleDelta(b));

    orderedFaces.push(...perimeterFaces, ...partitionFaces);
  }

  return orderedFaces;
}

function attachExistingPlacementsToFaces(
  faces: WallFace[],
  existingPlacements: readonly ExistingWallPlacement[],
): void {
  for (const placement of existingPlacements) {
    const pnx = Math.sin(placement.rotation.y);
    const pnz = Math.cos(placement.rotation.y);

    let bestFace: WallFace | null = null;
    let bestDist = Infinity;
    let bestU = 0;

    for (const face of faces) {
      const normalDot = pnx * face.nx + pnz * face.nz;
      if (normalDot < 0.85) continue;

      const dx = placement.position.x - face.surfaceX;
      const dz = placement.position.z - face.surfaceZ;
      const perpDist = Math.abs(dx * face.nx + dz * face.nz);
      if (perpDist > 0.35) continue;

      const u = dx * face.tx + dz * face.tz;
      if (Math.abs(u) > face.length / 2 + 0.15) continue;

      const meshBonus = placement.surfaceMeshName === face.meshName ? -0.1 : 0;
      const score = perpDist + meshBonus;
      if (score < bestDist) {
        bestDist = score;
        bestFace = face;
        bestU = u;
      }
    }

    if (bestFace) {
      const halfW = Math.max(0.05, placement.outerWidthMeters) / 2;
      bestFace.occupiedIntervals.push({ start: bestU - halfW, end: bestU + halfW });
      bestFace.existingCount += 1;
      bestFace.mediaKeys.add(normalizeMediumKey(placement.medium));
    }
  }
}

function parseYearNumber(year: string | null | undefined): number | null {
  if (!year) return null;
  const match = /\d{4}/.exec(year);
  return match ? Number(match[0]) : null;
}

function compareArtworks(
  a: AutoHangArtworkCandidate,
  b: AutoHangArtworkCandidate,
  sortOrder: AutoHangSortOrder,
): number {
  switch (sortOrder) {
    case 'title_asc':
      return a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
    case 'year_asc': {
      const ya = parseYearNumber(a.year);
      const yb = parseYearNumber(b.year);
      if (ya !== null && yb !== null && ya !== yb) return ya - yb;
      if (ya !== null && yb === null) return -1;
      if (ya === null && yb !== null) return 1;
      return a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
    }
    case 'year_desc': {
      const ya = parseYearNumber(a.year);
      const yb = parseYearNumber(b.year);
      if (ya !== null && yb !== null && ya !== yb) return yb - ya;
      if (ya !== null && yb === null) return -1;
      if (ya === null && yb !== null) return 1;
      return a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
    }
    case 'size_desc': {
      const areaA = a.outerWidthMeters * a.outerHeightMeters;
      const areaB = b.outerWidthMeters * b.outerHeightMeters;
      if (Math.abs(areaB - areaA) > 1e-4) return areaB - areaA;
      return a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
    }
    case 'size_asc': {
      const areaA = a.outerWidthMeters * a.outerHeightMeters;
      const areaB = b.outerWidthMeters * b.outerHeightMeters;
      if (Math.abs(areaA - areaB) > 1e-4) return areaA - areaB;
      return a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
    }
    case 'work_number':
    default: {
      const wa = (a.workNumber ?? '').trim();
      const wb = (b.workNumber ?? '').trim();
      if (wa && wb) {
        const cmp = wa.localeCompare(wb, undefined, { sensitivity: 'base', numeric: true });
        if (cmp !== 0) return cmp;
      } else if (wa && !wb) {
        return -1;
      } else if (!wa && wb) {
        return 1;
      }
      return a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true });
    }
  }
}

function buildArtworkGroups(
  artworks: readonly AutoHangArtworkCandidate[],
  options: AutoHangOptions,
): Array<{ mediumKey: string; items: AutoHangArtworkCandidate[] }> {
  const sorted = [...artworks].sort((a, b) => compareArtworks(a, b, options.sortOrder));
  if (!options.clusterByMedium) {
    return [{ mediumKey: '*', items: sorted }];
  }

  const byMedium = new Map<string, AutoHangArtworkCandidate[]>();
  for (const art of sorted) {
    const key = normalizeMediumKey(art.medium);
    const list = byMedium.get(key) ?? [];
    list.push(art);
    byMedium.set(key, list);
  }

  const entries = [...byMedium.entries()].sort(([keyA, listA], [keyB, listB]) => {
    // Keep unspecified medium group last
    if (keyA === '' && keyB !== '') return 1;
    if (keyA !== '' && keyB === '') return -1;
    if (listB.length !== listA.length) return listB.length - listA.length;
    return keyA.localeCompare(keyB, undefined, { sensitivity: 'base' });
  });

  return entries.map(([mediumKey, items]) => ({ mediumKey, items }));
}

function computeFreeSpans(
  face: WallFace,
  wallMarginMeters: number,
  minSpacingMeters: number,
  clockwise: boolean,
): FreeSpan[] {
  const usableStart = -face.length / 2 + wallMarginMeters;
  const usableEnd = face.length / 2 - wallMarginMeters;
  if (usableEnd <= usableStart + 0.05) return [];

  if (face.occupiedIntervals.length === 0) {
    return [
      {
        start: usableStart,
        end: usableEnd,
        boundedLeftByArtwork: false,
        boundedRightByArtwork: false,
      },
    ];
  }

  // Merge occupied intervals expanded by minSpacingMeters
  const expanded = face.occupiedIntervals
    .map((iv) => ({
      start: iv.start - minSpacingMeters,
      end: iv.end + minSpacingMeters,
    }))
    .sort((a, b) => a.start - b.start);

  const merged: Array<{ start: number; end: number }> = [];
  for (const iv of expanded) {
    const prev = merged[merged.length - 1];
    if (prev && iv.start <= prev.end) {
      prev.end = Math.max(prev.end, iv.end);
    } else {
      merged.push({ ...iv });
    }
  }

  const spans: FreeSpan[] = [];
  let cursor = usableStart;
  let boundedLeft = false;

  for (const block of merged) {
    if (block.end <= usableStart) {
      boundedLeft = true;
      continue;
    }
    if (block.start >= usableEnd) {
      if (usableEnd > cursor + 0.05) {
        spans.push({
          start: cursor,
          end: usableEnd,
          boundedLeftByArtwork: boundedLeft,
          boundedRightByArtwork: true,
        });
      }
      cursor = usableEnd;
      break;
    }

    if (block.start > cursor + 0.05) {
      spans.push({
        start: cursor,
        end: block.start,
        boundedLeftByArtwork: boundedLeft,
        boundedRightByArtwork: true,
      });
    }
    cursor = Math.max(cursor, block.end);
    boundedLeft = true;
  }

  if (usableEnd > cursor + 0.05) {
    spans.push({
      start: cursor,
      end: usableEnd,
      boundedLeftByArtwork: boundedLeft,
      boundedRightByArtwork: false,
    });
  }

  return clockwise ? spans : spans.reverse();
}

function computeHangingCenterY(
  outerHeightMeters: number,
  wallHeightMeters: number,
  verticalAlign: AutoHangVerticalAlign,
  hangingHeightMeters: number,
): number {
  const safeArtH = Math.max(0.05, outerHeightMeters);
  const safeWallH = Math.max(1.5, wallHeightMeters);
  const minCenterY = Math.min(safeWallH / 2, safeArtH / 2 + 0.15);
  const maxCenterY = Math.max(minCenterY, safeWallH - safeArtH / 2 - 0.15);

  let rawY: number;
  switch (verticalAlign) {
    case 'top_line':
      rawY = hangingHeightMeters - safeArtH / 2;
      break;
    case 'bottom_line':
      rawY = hangingHeightMeters + safeArtH / 2;
      break;
    case 'eye_level':
    default:
      rawY = hangingHeightMeters;
      break;
  }

  return round3(Math.min(Math.max(rawY, minCenterY), maxCenterY));
}

function layoutBatchInSpan(
  batch: readonly AutoHangArtworkCandidate[],
  span: FreeSpan,
  minSpacingMeters: number,
  maxSpacingMeters: number,
  clockwise: boolean,
): number[] | null {
  const k = batch.length;
  if (k === 0) return [];

  const spanLen = span.end - span.start;
  const widths = batch.map((a) => Math.max(0.05, a.outerWidthMeters));
  const totalArtW = widths.reduce((sum, w) => sum + w, 0);
  const minRequired = totalArtW + (k - 1) * minSpacingMeters;

  if (minRequired > spanLen + 1e-4) {
    return null;
  }

  let gap = 0;
  if (k > 1) {
    const idealGap = (spanLen - totalArtW) / (k + 1);
    const maxFittingGap = (spanLen - totalArtW) / (k - 1);
    if (idealGap >= minSpacingMeters) {
      gap = Math.min(maxSpacingMeters, idealGap);
    } else {
      gap = Math.min(maxSpacingMeters, Math.max(minSpacingMeters, maxFittingGap));
    }
  }

  const groupSpan = totalArtW + Math.max(0, k - 1) * gap;
  const spanCenter = (span.start + span.end) / 2;
  let groupStart = spanCenter - groupSpan / 2;

  // Respect maxSpacingMeters relative to an adjacent already-hung artwork when present
  const maxSlackFromNeighbor = Math.max(0, maxSpacingMeters - minSpacingMeters);
  if (span.boundedLeftByArtwork && !span.boundedRightByArtwork) {
    if (groupStart - span.start > maxSlackFromNeighbor) {
      groupStart = span.start + maxSlackFromNeighbor;
    }
  } else if (span.boundedRightByArtwork && !span.boundedLeftByArtwork) {
    const groupEnd = groupStart + groupSpan;
    if (span.end - groupEnd > maxSlackFromNeighbor) {
      groupStart = span.end - maxSlackFromNeighbor - groupSpan;
    }
  }

  // Clamp strictly inside span
  groupStart = Math.max(span.start, Math.min(groupStart, span.end - groupSpan));

  // Compute centers along u
  const centers: number[] = [];
  if (clockwise) {
    let cursor = groupStart;
    for (let i = 0; i < k; i++) {
      centers.push(cursor + widths[i] / 2);
      cursor += widths[i] + gap;
    }
  } else {
    let cursor = groupStart + groupSpan;
    for (let i = 0; i < k; i++) {
      centers.push(cursor - widths[i] / 2);
      cursor -= widths[i] + gap;
    }
  }

  return centers;
}

/**
 * Computes deterministic, non-overlapping wall placements for unhung paintings
 * across a procedural gallery floor plan according to curatorial constraints.
 */
export function planAutoHanging(
  artworks: readonly AutoHangArtworkCandidate[],
  context: AutoHangContext,
  partialOptions: Partial<AutoHangOptions> = {},
): AutoHangPlanResult {
  const minSpacingMeters = Math.max(0.05, partialOptions.minSpacingMeters ?? DEFAULT_AUTO_HANG_OPTIONS.minSpacingMeters);
  const maxSpacingMeters = Math.max(
    minSpacingMeters,
    partialOptions.maxSpacingMeters ?? DEFAULT_AUTO_HANG_OPTIONS.maxSpacingMeters,
  );
  const options: AutoHangOptions = {
    clusterByMedium: partialOptions.clusterByMedium ?? DEFAULT_AUTO_HANG_OPTIONS.clusterByMedium,
    maxArtworksPerWall: Math.max(
      1,
      Math.floor(partialOptions.maxArtworksPerWall ?? DEFAULT_AUTO_HANG_OPTIONS.maxArtworksPerWall),
    ),
    maxSpacingMeters,
    minSpacingMeters,
    maxArtworksPerPassageWall: Math.max(
      0,
      Math.floor(partialOptions.maxArtworksPerPassageWall ?? DEFAULT_AUTO_HANG_OPTIONS.maxArtworksPerPassageWall),
    ),
    verticalAlign: partialOptions.verticalAlign ?? DEFAULT_AUTO_HANG_OPTIONS.verticalAlign,
    hangingHeightMeters: Math.max(
      0.4,
      partialOptions.hangingHeightMeters ?? DEFAULT_AUTO_HANG_OPTIONS.hangingHeightMeters,
    ),
    clockwise: partialOptions.clockwise ?? DEFAULT_AUTO_HANG_OPTIONS.clockwise,
    wallMarginMeters: Math.max(0.05, partialOptions.wallMarginMeters ?? DEFAULT_AUTO_HANG_OPTIONS.wallMarginMeters),
    sortOrder: partialOptions.sortOrder ?? DEFAULT_AUTO_HANG_OPTIONS.sortOrder,
    includePartitionWalls: partialOptions.includePartitionWalls ?? DEFAULT_AUTO_HANG_OPTIONS.includePartitionWalls,
  };

  if (artworks.length === 0 || !context.floorPlan) {
    return {
      placements: [],
      unplacedArtworkIds: artworks.map((a) => a.id),
    };
  }

  const faces = extractOrderedWallFaces(
    context.floorPlan,
    { x: context.spawnPosition.x, z: context.spawnPosition.z },
    context.spawnRotationY,
    options,
  );

  attachExistingPlacementsToFaces(faces, context.existingWallPlacements);

  const groups = buildArtworkGroups(artworks, options);
  const placements: PlannedWallPlacement[] = [];
  const unplacedArtworkIds: string[] = [];

  for (const group of groups) {
    let idx = 0;

    for (const face of faces) {
      if (idx >= group.items.length) break;

      const wallLimit = face.isPassageWall ? options.maxArtworksPerPassageWall : options.maxArtworksPerWall;
      let remainingSlots = wallLimit - (face.existingCount + face.placedCount);
      if (remainingSlots <= 0) continue;

      // When clustering by technique, never mix different media on the same wall face
      if (options.clusterByMedium && face.mediaKeys.size > 0) {
        if (face.mediaKeys.size > 1 || !face.mediaKeys.has(group.mediumKey)) {
          continue;
        }
      }

      const freeSpans = computeFreeSpans(
        face,
        options.wallMarginMeters,
        options.minSpacingMeters,
        options.clockwise,
      );

      for (const span of freeSpans) {
        if (idx >= group.items.length || remainingSlots <= 0) break;

        const maxTry = Math.min(remainingSlots, group.items.length - idx);
        let chosenCount = 0;
        let chosenCenters: number[] | null = null;

        for (let k = maxTry; k >= 1; k--) {
          const candidateBatch = group.items.slice(idx, idx + k);
          const centers = layoutBatchInSpan(
            candidateBatch,
            span,
            options.minSpacingMeters,
            options.maxSpacingMeters,
            options.clockwise,
          );
          if (centers) {
            chosenCount = k;
            chosenCenters = centers;
            break;
          }
        }

        if (chosenCount > 0 && chosenCenters) {
          for (let i = 0; i < chosenCount; i++) {
            const art = group.items[idx + i];
            const u = chosenCenters[i];
            const x = round3(face.surfaceX + face.tx * u);
            const z = round3(face.surfaceZ + face.tz * u);
            const y = computeHangingCenterY(
              art.outerHeightMeters,
              face.height || context.wallHeightMeters,
              options.verticalAlign,
              options.hangingHeightMeters,
            );

            placements.push({
              artworkId: art.id,
              position: { x, y, z },
              rotation: { x: 0, y: round3(face.rotY), z: 0 },
              surfaceMeshName: face.meshName,
              roomId: face.roomId,
              isPassageWall: face.isPassageWall,
              mediumKey: group.mediumKey,
            });

            const halfW = Math.max(0.05, art.outerWidthMeters) / 2;
            face.occupiedIntervals.push({ start: u - halfW, end: u + halfW });
            face.placedCount += 1;
            if (options.clusterByMedium) {
              face.mediaKeys.add(group.mediumKey);
            }
          }

          idx += chosenCount;
          remainingSlots -= chosenCount;
        }
      }
    }

    while (idx < group.items.length) {
      unplacedArtworkIds.push(group.items[idx].id);
      idx++;
    }
  }

  return { placements, unplacedArtworkIds };
}
