import { describe, expect, it } from 'vitest';
import type { ResolvedPlacement } from '../types.js';
import type { FloorPlan, RoomRect } from './procedural/FloorPlanGenerator.js';
import { solveTourOrder } from './TourOrderSolver.js';

function makePlacement(
  id: string,
  x: number,
  z: number,
  options: {
    y?: number;
    rotationY?: number;
    placementType?: 'wall' | 'floor' | 'pedestal';
    tourOrder?: number | null;
  } = {},
): ResolvedPlacement {
  const placementType = options.placementType ?? 'wall';
  return {
    id,
    exhibitionId: 'ex-1',
    artworkId: `art-${id}`,
    placementType,
    position: { x, y: options.y ?? 1.6, z },
    rotation: { x: 0, y: options.rotationY ?? 0, z: 0 },
    scaleOverride: 1,
    surfaceMeshName: null,
    spotlightConfig: null,
    tourOrder: options.tourOrder ?? null,
    curatorialNote: null,
    frame: null,
    pedestal: null,
    artwork: {
      id: `art-${id}`,
      artistId: 'artist-1',
      title: `Artwork ${id}`,
      slug: `artwork-${id}`,
      kind: placementType === 'wall' ? 'painting' : 'sculpture',
      description: '',
      year: '2025',
      medium: 'Oil on canvas',
      edition: null,
      tags: [],
      widthCm: 100,
      heightCm: 80,
      depthCm: 4,
      primaryAssetUrl: null,
      galleryAssetUrls: [],
      saleStatus: 'for_sale',
      priceCents: 100000,
      currency: 'EUR',
      showPrice: true,
      externalBuyUrl: null,
      inquiryEnabled: true,
      likesCount: 0,
    },
    artist: {
      id: 'artist-1',
      name: 'Test Artist',
      slug: 'test-artist',
      shortBio: '',
      bio: '',
      website: null,
      location: null,
    },
  };
}

function makeRoom(id: string, centerX: number, centerZ: number, width = 10, depth = 10): RoomRect {
  return { id, centerX, centerZ, width, depth, height: 4.4, kind: 'hall' };
}

function makePlan(
  rooms: RoomRect[],
  connections: [string, string][],
  spawnPosition = { x: 0, y: 1.65, z: -4.5 },
  spawnRotationY = 0,
): FloorPlan {
  return {
    layoutType: rooms.length > 1 ? 'enfilade' : 'single_hall',
    rooms,
    walls: [],
    connections,
    spawnPosition,
    spawnRotationY,
  };
}

describe('TourOrderSolver', () => {
  it('orders a single room clockwise (left wall -> north -> east) regardless of hanging order', () => {
    const room = makeRoom('room_0', 0, 0, 10, 10);
    const plan = makePlan([room], [], { x: 0, y: 1.65, z: -4.2 }, 0);

    // Deliberately shuffled hanging order
    const eastSouth = makePlacement('east_s', 4.95, -2, { rotationY: -Math.PI / 2, tourOrder: 1 });
    const northRight = makePlacement('north_r', 2, 4.95, { rotationY: Math.PI, tourOrder: 2 });
    const westNorth = makePlacement('west_n', -4.95, 2, { rotationY: Math.PI / 2, tourOrder: 3 });
    const eastNorth = makePlacement('east_n', 4.95, 2, { rotationY: -Math.PI / 2, tourOrder: 4 });
    const westSouth = makePlacement('west_s', -4.95, -2, { rotationY: Math.PI / 2, tourOrder: 5 });
    const northLeft = makePlacement('north_l', -2, 4.95, { rotationY: Math.PI, tourOrder: 6 });

    const ordered = solveTourOrder(
      [eastSouth, northRight, westNorth, eastNorth, westSouth, northLeft],
      { mode: 'room_clockwise', floorPlan: plan, spawnPosition: plan.spawnPosition, spawnRotationY: 0 },
    );

    expect(ordered.map((p) => p.id)).toEqual([
      'west_s',
      'west_n',
      'north_l',
      'north_r',
      'east_n',
      'east_s',
    ]);
  });

  it('orders a single room counterclockwise (right wall -> north -> west)', () => {
    const room = makeRoom('room_0', 0, 0, 10, 10);
    const plan = makePlan([room], [], { x: 0, y: 1.65, z: -4.2 }, 0);

    const westSouth = makePlacement('west_s', -4.95, -2, { rotationY: Math.PI / 2 });
    const westNorth = makePlacement('west_n', -4.95, 2, { rotationY: Math.PI / 2 });
    const northLeft = makePlacement('north_l', -2, 4.95, { rotationY: Math.PI });
    const northRight = makePlacement('north_r', 2, 4.95, { rotationY: Math.PI });
    const eastNorth = makePlacement('east_n', 4.95, 2, { rotationY: -Math.PI / 2 });
    const eastSouth = makePlacement('east_s', 4.95, -2, { rotationY: -Math.PI / 2 });

    const ordered = solveTourOrder(
      [westSouth, northLeft, eastSouth, westNorth, eastNorth, northRight],
      { mode: 'room_counterclockwise', floorPlan: plan, spawnPosition: plan.spawnPosition, spawnRotationY: 0 },
    );

    expect(ordered.map((p) => p.id)).toEqual([
      'east_s',
      'east_n',
      'north_r',
      'north_l',
      'west_n',
      'west_s',
    ]);
  });

  it('completes one room before advancing to connected rooms and respects branch direction', () => {
    // T-junction: room_0 (center) connects to room_west (-10, 0) and room_east (+10, 0)
    const r0 = makeRoom('room_0', 0, 0, 10, 10);
    const rWest = makeRoom('room_west', -10, 0, 10, 10);
    const rEast = makeRoom('room_east', 10, 0, 10, 10);
    const plan = makePlan(
      [r0, rWest, rEast],
      [
        ['room_0', 'room_west'],
        ['room_0', 'room_east'],
      ],
      { x: 0, y: 1.65, z: -4.2 },
      0,
    );

    const placements = [
      makePlacement('e1', 10, 4.95, { rotationY: Math.PI }),
      makePlacement('r0_w', -4.95, 2, { rotationY: Math.PI / 2 }),
      makePlacement('w1', -10, 4.95, { rotationY: Math.PI }),
      makePlacement('r0_e', 4.95, 2, { rotationY: -Math.PI / 2 }),
      makePlacement('w2', -14.95, 0, { rotationY: Math.PI / 2 }),
      makePlacement('e2', 14.95, 0, { rotationY: -Math.PI / 2 }),
    ];

    const cw = solveTourOrder(placements, {
      mode: 'room_clockwise',
      floorPlan: plan,
      spawnPosition: plan.spawnPosition,
      spawnRotationY: 0,
    });
    const cwIds = cw.map((p) => p.id);
    // Room 0 finishes completely first, then West wing (left-first), then East wing
    expect(cwIds.slice(0, 2)).toEqual(['r0_w', 'r0_e']);
    expect(cwIds.slice(2, 4).every((id) => id.startsWith('w'))).toBe(true);
    expect(cwIds.slice(4, 6).every((id) => id.startsWith('e'))).toBe(true);

    const ccw = solveTourOrder(placements, {
      mode: 'room_counterclockwise',
      floorPlan: plan,
      spawnPosition: plan.spawnPosition,
      spawnRotationY: 0,
    });
    const ccwIds = ccw.map((p) => p.id);
    // Room 0 finishes completely first, then East wing (right-first), then West wing
    expect(ccwIds.slice(0, 2)).toEqual(['r0_e', 'r0_w']);
    expect(ccwIds.slice(2, 4).every((id) => id.startsWith('e'))).toBe(true);
    expect(ccwIds.slice(4, 6).every((id) => id.startsWith('w'))).toBe(true);
  });

  it('inserts freestanding sculptures and interior partition artworks along the way via cheapest insertion', () => {
    const room = makeRoom('room_0', 0, 0, 12, 12);
    const plan = makePlan([room], [], { x: 0, y: 1.65, z: -5.2 }, 0);

    const west1 = makePlacement('west_1', -5.95, -2, { rotationY: Math.PI / 2 });
    const west2 = makePlacement('west_2', -5.95, 3, { rotationY: Math.PI / 2 });
    const north = makePlacement('north', 0, 5.95, { rotationY: Math.PI });
    const east = makePlacement('east', 5.95, 1, { rotationY: -Math.PI / 2 });

    // Freestanding sculpture near the north-west corner (between west_2 and north)
    const sculptureNW = makePlacement('sculpture_nw', -3.2, 3.8, { placementType: 'pedestal' });
    // Interior partition artwork facing east (standing point at x = +1.0, z = 1.0, closest to east side)
    const partEast = makePlacement('part_east', 0, 1, { placementType: 'wall', rotationY: Math.PI / 2 });

    const ordered = solveTourOrder([east, partEast, north, sculptureNW, west2, west1], {
      mode: 'room_clockwise',
      floorPlan: plan,
      spawnPosition: plan.spawnPosition,
      spawnRotationY: 0,
    });
    const ids = ordered.map((p) => p.id);

    // Sculpture in NW corner is visited between west_2 and north, not tacked onto the end
    expect(ids.indexOf('sculpture_nw')).toBeGreaterThan(ids.indexOf('west_1'));
    expect(ids.indexOf('sculpture_nw')).toBeLessThan(ids.indexOf('east'));
    // Partition facing east is visited around the east wall, not at the start
    expect(ids.indexOf('part_east')).toBeGreaterThan(ids.indexOf('north'));
  });

  it('sorts vertically stacked salon-hung artworks on the same wall top-to-bottom', () => {
    const room = makeRoom('room_0', 0, 0, 10, 10);
    const plan = makePlan([room], [], { x: 0, y: 1.65, z: -4.2 }, 0);

    const bottom = makePlacement('bottom', -4.95, 0.02, { y: 1.1, rotationY: Math.PI / 2 });
    const top = makePlacement('top', -4.95, -0.02, { y: 2.3, rotationY: Math.PI / 2 });
    const nextWall = makePlacement('north', 0, 4.95, { y: 1.6, rotationY: Math.PI });

    const ordered = solveTourOrder([bottom, nextWall, top], {
      mode: 'room_clockwise',
      floorPlan: plan,
      spawnPosition: plan.spawnPosition,
      spawnRotationY: 0,
    });

    expect(ordered.map((p) => p.id)).toEqual(['top', 'bottom', 'north']);
  });

  it('supports radial sweep fallback when floorPlan is null (custom GLTF galleries)', () => {
    const west = makePlacement('west', -5, 0, { rotationY: Math.PI / 2 });
    const north = makePlacement('north', 0, 5, { rotationY: Math.PI });
    const east = makePlacement('east', 5, 0, { rotationY: -Math.PI / 2 });

    const cw = solveTourOrder([east, north, west], {
      mode: 'room_clockwise',
      floorPlan: null,
      spawnPosition: { x: 0, z: -4 },
      spawnRotationY: 0,
    });
    expect(cw.map((p) => p.id)).toEqual(['west', 'north', 'east']);

    const ccw = solveTourOrder([east, north, west], {
      mode: 'room_counterclockwise',
      floorPlan: null,
      spawnPosition: { x: 0, z: -4 },
      spawnRotationY: 0,
    });
    expect(ccw.map((p) => p.id)).toEqual(['east', 'north', 'west']);
  });

  it('orders by nearest_neighbor with wall-continuity preference', () => {
    // Narrow corridor: two artworks on west wall (x = -2), one on east wall (x = +2)
    // West wall artworks are 2.4m apart along Z; opposite east wall is 2.0m across in viewing space.
    // Wall-continuity bonus keeps the visitor on the west wall before crossing.
    const w1 = makePlacement('w1', -2, 0, { rotationY: Math.PI / 2 });
    const w2 = makePlacement('w2', -2, 2.4, { rotationY: Math.PI / 2 });
    const e1 = makePlacement('e1', 2, 0, { rotationY: -Math.PI / 2 });

    const ordered = solveTourOrder([e1, w2, w1], {
      mode: 'nearest_neighbor',
      spawnPosition: { x: -1, z: -0.5 },
    });

    expect(ordered.map((p) => p.id)).toEqual(['w1', 'w2', 'e1']);
  });

  it('preserves explicit tourOrder ascending in manual mode (nulls last, stable)', () => {
    const a = makePlacement('a', -4, 0, { tourOrder: 3 });
    const b = makePlacement('b', 4, 0, { tourOrder: 1 });
    const c = makePlacement('c', 0, 4, { tourOrder: null });
    const d = makePlacement('d', 0, -4, { tourOrder: 2 });

    const ordered = solveTourOrder([a, b, c, d], { mode: 'manual' });
    expect(ordered.map((p) => p.id)).toEqual(['b', 'd', 'a', 'c']);
  });
});
