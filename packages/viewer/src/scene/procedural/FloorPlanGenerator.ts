import type { GalleryLayoutType, ProceduralGalleryConfig } from '@art-gallery/shared';

export type WallSide = 'north' | 'south' | 'west' | 'east';

export interface RoomRect {
  id: string;
  centerX: number;
  centerZ: number;
  width: number;
  depth: number;
  height: number;
  kind: 'hall' | 'corridor';
}

export interface WallSegment {
  id: string;
  roomId: string;
  side: WallSide | 'partition';
  centerX: number;
  centerY: number;
  centerZ: number;
  length: number;
  height: number;
  thickness: number;
  /** Orientation around Y so local +Z points into the room */
  rotationY: number;
  normalX: number;
  normalZ: number;
  isDisplayWall: boolean;
  hasSkirting: boolean;
}

export interface FloorPlan {
  layoutType: GalleryLayoutType;
  rooms: RoomRect[];
  walls: WallSegment[];
  /** Undirected walkable connections between room/corridor IDs */
  connections: [string, string][];
  spawnPosition: { x: number; y: number; z: number };
  spawnRotationY: number;
}

interface PortalCut {
  width: number;
  height: number;
}

interface GridNode {
  key: string;
  id: string;
  gx: number;
  gz: number;
  kind: 'hall' | 'corridor';
}

interface GridGraph {
  nodes: GridNode[];
  edges: [string, string][];
}

function nodeKey(gx: number, gz: number): string {
  return `${gx},${gz}`;
}

function addUndirectedEdge(edgeSet: Set<string>, edges: [string, string][], a: string, b: string): void {
  const canonical = a < b ? `${a}|${b}` : `${b}|${a}`;
  if (edgeSet.has(canonical)) return;
  edgeSet.add(canonical);
  edges.push([a, b]);
}

function buildCycleGraph(cycleCoords: [number, number][], corridorIndices: Set<number>): GridGraph {
  const nodes: GridNode[] = [];
  const edges: [string, string][] = [];
  const edgeSet = new Set<string>();
  let hallIdx = 0;
  let corrIdx = 0;

  for (let i = 0; i < cycleCoords.length; i++) {
    const [gx, gz] = cycleCoords[i];
    const kind: 'hall' | 'corridor' = corridorIndices.has(i) ? 'corridor' : 'hall';
    const id = kind === 'hall' ? `room_${hallIdx++}` : `corridor_node_${corrIdx++}`;
    nodes.push({ key: nodeKey(gx, gz), id, gx, gz, kind });
  }

  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    const b = nodes[(i + 1) % nodes.length];
    addUndirectedEdge(edgeSet, edges, a.key, b.key);
  }

  return { nodes, edges };
}

function buildRectangularPerimeterCoords(cols: number, rows: number): [number, number][] {
  const coords: [number, number][] = [];
  for (let x = 0; x < cols; x++) coords.push([x, 0]);
  for (let z = 1; z < rows; z++) coords.push([cols - 1, z]);
  for (let x = cols - 2; x >= 0; x--) coords.push([x, rows - 1]);
  for (let z = rows - 2; z >= 1; z--) coords.push([0, z]);
  return coords;
}

/**
 * Builds an L-indented orthogonal perimeter cycle with 6 crisp 90-degree corners
 * (5 convex outer corners + 1 concave inner corner). Requires cols >= 4 and rows >= 4.
 */
function buildLShapedPerimeterCoords(cols: number, rows: number): [number, number][] {
  const coords: [number, number][] = [];
  for (let x = 0; x < cols; x++) coords.push([x, 0]);
  for (let z = 1; z <= rows - 2; z++) coords.push([cols - 1, z]);
  coords.push([cols - 2, rows - 2]);
  coords.push([cols - 2, rows - 1]);
  for (let x = cols - 3; x >= 0; x--) coords.push([x, rows - 1]);
  for (let z = rows - 2; z >= 1; z--) coords.push([0, z]);
  return coords;
}

function buildEnfiladeLoopGraph(roomCount: number): GridGraph {
  const coords: [number, number][] = [];
  const corridorIndices = new Set<number>();

  // Main enfilade halls along +Z (North in world -Z)
  for (let z = 0; z < roomCount; z++) {
    coords.push([0, z]);
  }
  // Angled return corridor along East flank closing the loop with zero dead ends
  for (let z = roomCount - 1; z >= 0; z--) {
    corridorIndices.add(coords.length);
    coords.push([1, z]);
  }

  return buildCycleGraph(coords, corridorIndices);
}

function buildCourtyardLoopGraph(roomCount: number): GridGraph {
  const perimeter = roomCount <= 3 ? 4 : roomCount % 2 === 0 ? roomCount : roomCount + 1;
  const halfP = perimeter / 2 + 2;
  const cols = Math.ceil(halfP / 2);
  const rows = Math.floor(halfP / 2);
  const coords = buildRectangularPerimeterCoords(cols, rows);

  const corridorIndices = new Set<number>();
  const extraCorridors = perimeter - roomCount;
  if (extraCorridors > 0) {
    // Place extra corridor nodes at corners so halls stay grouped cleanly
    const cornerIndices = [
      cols + rows - 2, // top-right
      2 * cols + rows - 3, // top-left
      cols - 1, // bottom-right
      0, // bottom-left
    ];
    for (let i = 0; i < extraCorridors && i < cornerIndices.length; i++) {
      corridorIndices.add(cornerIndices[i]);
    }
  }

  return buildCycleGraph(coords, corridorIndices);
}

function buildAngledLoopGraph(roomCount: number): GridGraph {
  if (roomCount === 2) {
    // 2x3 loop: 2 halls on West & East middle + 4 angled 90-degree corner corridors
    const coords = buildRectangularPerimeterCoords(2, 3);
    // coords: (0,0), (1,0), (1,1), (1,2), (0,2), (0,1)
    const corridorIndices = new Set<number>([0, 1, 3, 4]);
    return buildCycleGraph(coords, corridorIndices);
  }

  if (roomCount <= 4) {
    // 3x3 ring (8 cells): 4 corner corridors + 4 side slots
    const coords = buildRectangularPerimeterCoords(3, 3);
    // Corners at indices 0, 2, 4, 6
    const corridorIndices = new Set<number>([0, 2, 4, 6]);
    if (roomCount === 3) {
      corridorIndices.add(7);
    }
    return buildCycleGraph(coords, corridorIndices);
  }

  // roomCount >= 5: L-indented loop with 6 explicit 90-degree angled corner corridors
  const minPerimeter = Math.max(12, roomCount + 6);
  const perimeter = minPerimeter % 2 === 0 ? minPerimeter : minPerimeter + 1;
  const halfP = perimeter / 2 + 2;
  const cols = Math.max(4, Math.ceil(halfP / 2));
  const rows = Math.max(4, Math.floor(halfP / 2));
  const coords = buildLShapedPerimeterCoords(cols, rows);

  // Identify all 6 turn vertices in the L-shaped cycle
  const turnIndices: number[] = [];
  for (let i = 0; i < coords.length; i++) {
    const prev = coords[(i - 1 + coords.length) % coords.length];
    const curr = coords[i];
    const next = coords[(i + 1) % coords.length];
    const dx1 = curr[0] - prev[0];
    const dz1 = curr[1] - prev[1];
    const dx2 = next[0] - curr[0];
    const dz2 = next[1] - curr[1];
    if (dx1 !== dx2 || dz1 !== dz2) {
      turnIndices.push(i);
    }
  }

  const corridorIndices = new Set<number>(turnIndices);
  const extraCorridors = coords.length - turnIndices.length - roomCount;
  if (extraCorridors > 0) {
    let added = 0;
    for (let i = coords.length - 1; i >= 0 && added < extraCorridors; i--) {
      if (!corridorIndices.has(i)) {
        corridorIndices.add(i);
        added++;
      }
    }
  }

  return buildCycleGraph(coords, corridorIndices);
}

function buildCorridorWingsGraph(roomCount: number): GridGraph {
  const wingRows = Math.max(2, Math.ceil(roomCount / 2));
  const nodes: GridNode[] = [];
  const edges: [string, string][] = [];
  const edgeSet = new Set<string>();

  let hallIdx = 0;
  let corrIdx = 0;

  // Central spine corridor at gx = 1
  for (let z = 0; z < wingRows; z++) {
    nodes.push({
      key: nodeKey(1, z),
      id: `corridor_node_${corrIdx++}`,
      gx: 1,
      gz: z,
      kind: 'corridor',
    });
  }

  // West (gx = 0) & East (gx = 2) wing columns
  for (let z = 0; z < wingRows; z++) {
    const westKind: 'hall' | 'corridor' = hallIdx < roomCount ? 'hall' : 'corridor';
    nodes.push({
      key: nodeKey(0, z),
      id: westKind === 'hall' ? `room_${hallIdx++}` : `corridor_node_${corrIdx++}`,
      gx: 0,
      gz: z,
      kind: westKind,
    });

    const eastKind: 'hall' | 'corridor' = hallIdx < roomCount ? 'hall' : 'corridor';
    nodes.push({
      key: nodeKey(2, z),
      id: eastKind === 'hall' ? `room_${hallIdx++}` : `corridor_node_${corrIdx++}`,
      gx: 2,
      gz: z,
      kind: eastKind,
    });
  }

  // Connect spine & wing columns vertically and link every row horizontally (double-loop, zero dead ends)
  for (let z = 0; z < wingRows; z++) {
    addUndirectedEdge(edgeSet, edges, nodeKey(0, z), nodeKey(1, z));
    addUndirectedEdge(edgeSet, edges, nodeKey(1, z), nodeKey(2, z));
    if (z < wingRows - 1) {
      addUndirectedEdge(edgeSet, edges, nodeKey(0, z), nodeKey(0, z + 1));
      addUndirectedEdge(edgeSet, edges, nodeKey(1, z), nodeKey(1, z + 1));
      addUndirectedEdge(edgeSet, edges, nodeKey(2, z), nodeKey(2, z + 1));
    }
  }

  return { nodes, edges };
}

function createWallWithOptionalPortal(
  baseId: string,
  room: RoomRect,
  side: WallSide,
  thickness: number,
  portal: PortalCut | null,
  extendHorizontalCorners: boolean | { west: boolean; east: boolean },
): WallSegment[] {
  const halfW = room.width / 2;
  const halfD = room.depth / 2;
  const h = room.height;

  const isHorizontal = side === 'north' || side === 'south';
  const extendWest =
    typeof extendHorizontalCorners === 'boolean' ? extendHorizontalCorners : extendHorizontalCorners.west;
  const extendEast =
    typeof extendHorizontalCorners === 'boolean' ? extendHorizontalCorners : extendHorizontalCorners.east;
  const westExtra = isHorizontal && extendWest ? thickness : 0;
  const eastExtra = isHorizontal && extendEast ? thickness : 0;
  const totalLen = isHorizontal ? room.width + westExtra + eastExtra : room.depth;
  const horizontalShiftX = isHorizontal ? (eastExtra - westExtra) / 2 : 0;

  const normalX = side === 'west' ? 1 : side === 'east' ? -1 : 0;
  const normalZ = side === 'north' ? 1 : side === 'south' ? -1 : 0;
  const rotationY = Math.atan2(normalX, normalZ);

  const wallCenterX =
    side === 'west'
      ? room.centerX - halfW - thickness / 2
      : side === 'east'
        ? room.centerX + halfW + thickness / 2
        : room.centerX + horizontalShiftX;

  const wallCenterZ =
    side === 'north'
      ? room.centerZ - halfD - thickness / 2
      : side === 'south'
        ? room.centerZ + halfD + thickness / 2
        : room.centerZ;

  const dirX = isHorizontal ? 1 : 0;
  const dirZ = isHorizontal ? 0 : 1;

  if (!portal) {
    return [
      {
        id: `${baseId}_${side}`,
        roomId: room.id,
        side,
        centerX: wallCenterX,
        centerY: h / 2,
        centerZ: wallCenterZ,
        length: totalLen,
        height: h,
        thickness,
        rotationY,
        normalX,
        normalZ,
        isDisplayWall: totalLen >= 1.5,
        hasSkirting: true,
      },
    ];
  }

  const segments: WallSegment[] = [];
  const innerSpan = isHorizontal ? room.width : room.depth;
  const pWidth = Math.min(portal.width, Math.max(1.2, innerSpan - 0.6));
  const pHeight = Math.min(portal.height, h - 0.35);
  const portalCenterX = isHorizontal ? room.centerX : wallCenterX;
  const portalCenterZ = isHorizontal ? wallCenterZ : room.centerZ;
  const leftEdge = isHorizontal ? room.centerX - halfW - westExtra : room.centerZ - halfD;
  const rightEdge = isHorizontal ? room.centerX + halfW + eastExtra : room.centerZ + halfD;
  const portalLeft = (isHorizontal ? portalCenterX : portalCenterZ) - pWidth / 2;
  const portalRight = (isHorizontal ? portalCenterX : portalCenterZ) + pWidth / 2;
  const leftLen = portalLeft - leftEdge;
  const rightLen = rightEdge - portalRight;

  if (leftLen > 0.12) {
    const leftCenter = (leftEdge + portalLeft) / 2;
    segments.push({
      id: `${baseId}_${side}_left`,
      roomId: room.id,
      side,
      centerX: isHorizontal ? leftCenter : wallCenterX,
      centerY: h / 2,
      centerZ: isHorizontal ? wallCenterZ : leftCenter,
      length: leftLen,
      height: h,
      thickness,
      rotationY,
      normalX,
      normalZ,
      isDisplayWall: leftLen >= 1.5,
      hasSkirting: true,
    });
  }

  if (rightLen > 0.12) {
    const rightCenter = (portalRight + rightEdge) / 2;
    segments.push({
      id: `${baseId}_${side}_right`,
      roomId: room.id,
      side,
      centerX: isHorizontal ? rightCenter : wallCenterX,
      centerY: h / 2,
      centerZ: isHorizontal ? wallCenterZ : rightCenter,
      length: rightLen,
      height: h,
      thickness,
      rotationY,
      normalX,
      normalZ,
      isDisplayWall: rightLen >= 1.5,
      hasSkirting: true,
    });
  }

  // Top lintel above the portal opening
  const lintelHeight = h - pHeight;
  if (lintelHeight > 0.1) {
    segments.push({
      id: `${baseId}_${side}_lintel`,
      roomId: room.id,
      side,
      centerX: portalCenterX,
      centerY: pHeight + lintelHeight / 2,
      centerZ: portalCenterZ,
      length: pWidth,
      height: lintelHeight,
      thickness,
      rotationY,
      normalX,
      normalZ,
      isDisplayWall: false,
      hasSkirting: false,
    });
  }

  void dirX;
  void dirZ;
  return segments;
}

function getEdgeSide(from: GridNode, to: GridNode): WallSide {
  if (to.gx > from.gx) return 'east';
  if (to.gx < from.gx) return 'west';
  if (to.gz > from.gz) return 'north';
  return 'south';
}

function oppositeSide(side: WallSide): WallSide {
  switch (side) {
    case 'north':
      return 'south';
    case 'south':
      return 'north';
    case 'west':
      return 'east';
    case 'east':
      return 'west';
  }
}

/**
 * Generates a clean, orientation-friendly, closed-loop museum floor plan (rooms + corridors/portals)
 * supporting 1–24 rooms, angled 90-degree corridors, configurable narrower hallways between rooms,
 * and guaranteed loop connectivity with zero dead ends for all multi-room layouts.
 */
export function generateFloorPlan(config: ProceduralGalleryConfig): FloorPlan {
  const layoutType: GalleryLayoutType = config.layoutType ?? 'single_hall';
  const roomCount = Math.min(Math.max(config.roomCount ?? (layoutType === 'single_hall' ? 1 : 2), 1), 24);
  const w = config.widthMeters;
  const d = config.depthMeters;
  const h = config.heightMeters;
  const thickness = config.wallThicknessMeters ?? 0.35;
  const corridorW = Math.min(config.corridorWidthMeters ?? 3.6, Math.max(2.0, Math.min(w, d) - 1.2));
  const corridorLen = config.corridorLengthMeters ?? 5.0;
  const corridorsBetweenRooms =
    config.corridorsBetweenRooms ?? (layoutType === 'angled_loop' || layoutType === 'corridor_wings');
  const portalWidth = Math.min(config.portalWidthMeters ?? 4.2, Math.min(w, d) - 1.4);
  const portalHeight = Math.min(config.portalHeightMeters ?? 3.2, h - 0.5);

  const rooms: RoomRect[] = [];
  const walls: WallSegment[] = [];
  const connections: [string, string][] = [];

  if (layoutType === 'single_hall' || roomCount === 1) {
    const room: RoomRect = { id: 'room_0', centerX: 0, centerZ: 0, width: w, depth: d, height: h, kind: 'hall' };
    rooms.push(room);
    for (const side of ['north', 'south', 'west', 'east'] as const) {
      walls.push(...createWallWithOptionalPortal('wall_r0', room, side, thickness, null, true));
    }
  } else {
    let graph: GridGraph;
    switch (layoutType) {
      case 'enfilade':
        graph = buildEnfiladeLoopGraph(roomCount);
        break;
      case 'corridor_wings':
        graph = buildCorridorWingsGraph(roomCount);
        break;
      case 'angled_loop':
        graph = buildAngledLoopGraph(roomCount);
        break;
      case 'courtyard_loop':
      default:
        graph = buildCourtyardLoopGraph(roomCount);
        break;
    }

    const stepX = corridorsBetweenRooms ? w + corridorLen + 2 * thickness : w + thickness;
    const stepZ = corridorsBetweenRooms ? d + corridorLen + 2 * thickness : d + thickness;

    const nodeMap = new Map<string, GridNode>();
    const roomMap = new Map<string, RoomRect>();
    const openSidesMap = new Map<string, Set<WallSide>>();

    for (const node of graph.nodes) {
      nodeMap.set(node.key, node);
      openSidesMap.set(node.key, new Set<WallSide>());
      const rect: RoomRect = {
        id: node.id,
        centerX: node.gx * stepX,
        centerZ: -node.gz * stepZ,
        width: node.kind === 'hall' ? w : corridorW,
        depth: node.kind === 'hall' ? d : corridorW,
        height: h,
        kind: node.kind,
      };
      roomMap.set(node.key, rect);
      rooms.push(rect);
    }

    // Track sides already given a shared/portal wall so we never duplicate geometry
    const handledSides = new Map<string, Set<WallSide>>();
    for (const node of graph.nodes) {
      handledSides.set(node.key, new Set<WallSide>());
    }

    // Pre-populate all open sides before building walls
    for (const [keyA, keyB] of graph.edges) {
      const nodeA = nodeMap.get(keyA)!;
      const nodeB = nodeMap.get(keyB)!;
      const sideA = getEdgeSide(nodeA, nodeB);
      const sideB = oppositeSide(sideA);
      openSidesMap.get(keyA)!.add(sideA);
      openSidesMap.get(keyB)!.add(sideB);
    }

    const hasHallAt = (gx: number, gz: number): boolean =>
      nodeMap.get(nodeKey(gx, gz))?.kind === 'hall';

    // Determine exact horizontal corner extension for a hall wall so each shared grid corner
    // is claimed by at most one wall (eliminating diagonal and adjacent corner overlaps).
    const getHorizontalCornerExt = (node: GridNode, side: WallSide): { west: boolean; east: boolean } => {
      if (node.kind !== 'hall') return { west: false, east: false };
      if (corridorsBetweenRooms) return { west: true, east: true };
      if (side === 'north') {
        return {
          west: !hasHallAt(node.gx - 1, node.gz),
          east: true,
        };
      }
      if (side === 'south') {
        return {
          west:
            !hasHallAt(node.gx - 1, node.gz - 1) &&
            !hasHallAt(node.gx, node.gz - 1) &&
            !hasHallAt(node.gx - 1, node.gz),
          east: !hasHallAt(node.gx, node.gz - 1) && !hasHallAt(node.gx + 1, node.gz - 1),
        };
      }
      return { west: true, east: true };
    };

    let segIndex = 0;

    for (const [keyA, keyB] of graph.edges) {
      const nodeA = nodeMap.get(keyA)!;
      const nodeB = nodeMap.get(keyB)!;
      const sideA = getEdgeSide(nodeA, nodeB);

      const isHorizontalEdge = sideA === 'east' || sideA === 'west';
      const firstNode = isHorizontalEdge
        ? nodeA.gx < nodeB.gx
          ? nodeA
          : nodeB
        : nodeA.gz < nodeB.gz
          ? nodeA
          : nodeB;
      const secondNode = firstNode === nodeA ? nodeB : nodeA;
      const firstRoom = roomMap.get(firstNode.key)!;
      const secondRoom = roomMap.get(secondNode.key)!;
      const firstSide: WallSide = isHorizontalEdge ? 'east' : 'north';
      const secondSide: WallSide = isHorizontalEdge ? 'west' : 'south';

      const edgeGap = isHorizontalEdge
        ? (secondRoom.centerX - secondRoom.width / 2) - (firstRoom.centerX + firstRoom.width / 2)
        : (firstRoom.centerZ - firstRoom.depth / 2) - (secondRoom.centerZ + secondRoom.depth / 2);

      if (Math.abs(edgeGap - thickness) < 0.05 && firstNode.kind === 'hall' && secondNode.kind === 'hall') {
        // Direct shared portal wall between two adjacent halls
        walls.push(
          ...createWallWithOptionalPortal(
            `wall_${firstRoom.id}`,
            firstRoom,
            firstSide,
            thickness,
            { width: portalWidth, height: portalHeight },
            getHorizontalCornerExt(firstNode, firstSide),
          ),
        );
        handledSides.get(firstNode.key)!.add(firstSide);
        handledSides.get(secondNode.key)!.add(secondSide);
        connections.push([firstRoom.id, secondRoom.id]);
      } else {
        // Narrower connecting corridor segment between firstRoom and secondRoom
        const corridorPortalW = Math.min(portalWidth, corridorW);

        if (firstNode.kind === 'hall') {
          walls.push(
            ...createWallWithOptionalPortal(
              `wall_${firstRoom.id}`,
              firstRoom,
              firstSide,
              thickness,
              { width: corridorPortalW, height: portalHeight },
              getHorizontalCornerExt(firstNode, firstSide),
            ),
          );
        }
        if (secondNode.kind === 'hall') {
          walls.push(
            ...createWallWithOptionalPortal(
              `wall_${secondRoom.id}`,
              secondRoom,
              secondSide,
              thickness,
              { width: corridorPortalW, height: portalHeight },
              getHorizontalCornerExt(secondNode, secondSide),
            ),
          );
        }
        handledSides.get(firstNode.key)!.add(firstSide);
        handledSides.get(secondNode.key)!.add(secondSide);

        const trimFirst = firstNode.kind === 'hall' ? thickness : 0;
        const trimSecond = secondNode.kind === 'hall' ? thickness : 0;
        const segLen = edgeGap - trimFirst - trimSecond;

        if (segLen > 0.05) {
          const corrId = `corridor_seg_${segIndex++}`;
          const corrRect: RoomRect = isHorizontalEdge
            ? {
                id: corrId,
                centerX: firstRoom.centerX + firstRoom.width / 2 + trimFirst + segLen / 2,
                centerZ: firstRoom.centerZ,
                width: segLen,
                depth: corridorW,
                height: h,
                kind: 'corridor',
              }
            : {
                id: corrId,
                centerX: firstRoom.centerX,
                centerZ: firstRoom.centerZ - firstRoom.depth / 2 - trimFirst - segLen / 2,
                width: corridorW,
                depth: segLen,
                height: h,
                kind: 'corridor',
              };
          rooms.push(corrRect);

          const sideWalls: [WallSide, WallSide] = isHorizontalEdge ? ['north', 'south'] : ['west', 'east'];
          const firstOpen = openSidesMap.get(firstNode.key)!;
          const secondOpen = openSidesMap.get(secondNode.key)!;

          for (const sw of sideWalls) {
            // Trim corridor side wall back by `thickness` wherever it meets an inner 90° corridor junction
            // corner pillar, eliminating coplanar overlap and Z-fighting.
            const trimAtFirst = firstNode.kind === 'corridor' && firstOpen.has(sw) ? thickness : 0;
            const trimAtSecond = secondNode.kind === 'corridor' && secondOpen.has(sw) ? thickness : 0;
            const trimmedLen = segLen - trimAtFirst - trimAtSecond;
            if (trimmedLen <= 0.02) continue;

            const trimmedRect: RoomRect = isHorizontalEdge
              ? {
                  ...corrRect,
                  width: trimmedLen,
                  centerX: corrRect.centerX + (trimAtFirst - trimAtSecond) / 2,
                }
              : {
                  ...corrRect,
                  depth: trimmedLen,
                  centerZ: corrRect.centerZ + (trimAtSecond - trimAtFirst) / 2,
                };
            walls.push(...createWallWithOptionalPortal(`wall_${corrId}`, trimmedRect, sw, thickness, null, false));
          }

          connections.push([firstRoom.id, corrId]);
          connections.push([corrId, secondRoom.id]);
        } else {
          connections.push([firstRoom.id, secondRoom.id]);
        }
      }
    }

    // Build remaining closed walls for each node + exact 90-degree corner pillars on corridor junctions
    for (const node of graph.nodes) {
      const room = roomMap.get(node.key)!;
      const handled = handledSides.get(node.key)!;
      const open = openSidesMap.get(node.key)!;

      for (const side of ['north', 'south', 'west', 'east'] as const) {
        if (handled.has(side)) continue;
        // When halls sit directly adjacent without connecting corridors, avoid emitting
        // a duplicate solid wall where the south/west hall already owns the shared wall.
        if (!corridorsBetweenRooms && node.kind === 'hall') {
          if (side === 'south' && hasHallAt(node.gx, node.gz - 1)) {
            continue;
          }
          if (side === 'west' && hasHallAt(node.gx - 1, node.gz)) {
            continue;
          }
        }
        walls.push(
          ...createWallWithOptionalPortal(
            `wall_${room.id}`,
            room,
            side,
            thickness,
            null,
            getHorizontalCornerExt(node, side),
          ),
        );
      }

      if (node.kind === 'corridor') {
        const halfW = room.width / 2;
        const halfD = room.depth / 2;
        const corners: Array<{ id: string; a: WallSide; b: WallSide; dx: number; dz: number }> = [
          { id: 'nw', a: 'north', b: 'west', dx: -(halfW + thickness / 2), dz: -(halfD + thickness / 2) },
          { id: 'ne', a: 'north', b: 'east', dx: halfW + thickness / 2, dz: -(halfD + thickness / 2) },
          { id: 'sw', a: 'south', b: 'west', dx: -(halfW + thickness / 2), dz: halfD + thickness / 2 },
          { id: 'se', a: 'south', b: 'east', dx: halfW + thickness / 2, dz: halfD + thickness / 2 },
        ];

        for (const corner of corners) {
          const aOpen = open.has(corner.a);
          const bOpen = open.has(corner.b);
          // Seal both inner 90-degree corners (open+open) and outer 90-degree corners (closed+closed)
          if (aOpen === bOpen) {
            walls.push({
              id: `wall_${room.id}_corner_${corner.id}`,
              roomId: room.id,
              side: corner.a,
              centerX: room.centerX + corner.dx,
              centerY: h / 2,
              centerZ: room.centerZ + corner.dz,
              length: thickness,
              height: h,
              thickness,
              rotationY: 0,
              normalX: 0,
              normalZ: 1,
              isDisplayWall: false,
              hasSkirting: true,
            });
          }
        }
      }
    }
  }

  // Optional freestanding partition walls inside large halls
  if (config.partitionWalls) {
    for (const room of rooms) {
      if (room.kind !== 'hall' || room.width < 9 || room.depth < 10) continue;
      const partH = Math.min(h * 0.72, 3.1);
      const partThick = Math.max(0.24, thickness * 0.8);

      if (room.width >= 15 && room.depth >= 18) {
        // Multi-partition exhibition layout for large halls (4 staggered freestanding walls)
        const lenX = Math.min(room.width * 0.28, 4.6);
        const lenZ = Math.min(room.depth * 0.22, 4.4);
        const specs: Array<{ dx: number; dz: number; len: number; rotY: number; nx: number; nz: number }> = [
          { dx: -room.width * 0.22, dz: -room.depth * 0.18, len: lenX, rotY: 0, nx: 0, nz: 1 },
          { dx: room.width * 0.2, dz: -room.depth * 0.08, len: lenX, rotY: 0, nx: 0, nz: 1 },
          { dx: -room.width * 0.18, dz: room.depth * 0.14, len: lenZ, rotY: Math.PI / 2, nx: 1, nz: 0 },
          { dx: room.width * 0.24, dz: room.depth * 0.18, len: lenZ, rotY: Math.PI / 2, nx: -1, nz: 0 },
        ];
        specs.forEach((spec, idx) => {
          walls.push({
            id: `wall_partition_${room.id}_${idx}`,
            roomId: room.id,
            side: 'partition',
            centerX: room.centerX + spec.dx,
            centerY: partH / 2,
            centerZ: room.centerZ + spec.dz,
            length: spec.len,
            height: partH,
            thickness: partThick,
            rotationY: spec.rotY,
            normalX: spec.nx,
            normalZ: spec.nz,
            isDisplayWall: true,
            hasSkirting: true,
          });
        });
      } else {
        const partLen = Math.min(room.width * 0.42, 4.8);
        walls.push({
          id: `wall_partition_${room.id}`,
          roomId: room.id,
          side: 'partition',
          centerX: room.centerX,
          centerY: partH / 2,
          centerZ: room.centerZ,
          length: partLen,
          height: partH,
          thickness: partThick,
          rotationY: 0,
          normalX: 0,
          normalZ: 1,
          isDisplayWall: true,
          hasSkirting: true,
        });
      }
    }
  }

  const firstHall = rooms.find((r) => r.kind === 'hall') ?? rooms[0];
  return {
    layoutType,
    rooms,
    walls,
    connections,
    spawnPosition: {
      x: firstHall.centerX,
      y: 1.65,
      z: firstHall.centerZ + Math.min(firstHall.depth * 0.28, Math.max(0.5, firstHall.depth / 2 - 2.2)),
    },
    spawnRotationY: Math.PI,
  };
}
