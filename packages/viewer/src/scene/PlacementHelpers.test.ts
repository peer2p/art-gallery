import { describe, expect, it } from 'vitest';
import {
  clampDecorationToRoomAndWalls,
  computeAlignedArtworkPosition,
  computeArtworkPreviewBounds,
  computeRotatedHalfExtents,
  getProceduralDecorationFootprint,
  stepRotationDeg,
  wallSegmentToObstacle,
  type GuideGridOptions,
} from './PlacementHelpers.js';
import type { RoomRect, WallSegment } from './procedural/FloorPlanGenerator.js';

describe('@art-gallery/viewer PlacementHelpers', () => {
  const hall: RoomRect = {
    id: 'room_0',
    centerX: 0,
    centerZ: 0,
    width: 10,
    depth: 12,
    height: 4.6,
    kind: 'hall',
  };

  it('steps decoration rotation in 45-degree increments normalized to [0, 360)', () => {
    expect(stepRotationDeg(0, 45)).toBe(45);
    expect(stepRotationDeg(315, 45)).toBe(0);
    expect(stepRotationDeg(0, -45)).toBe(315);
    expect(stepRotationDeg(90, -45)).toBe(45);
  });

  it('computes rotated AABB half-extents accurately for 0°, 45°, and 90°', () => {
    const fp = getProceduralDecorationFootprint('museum_bench'); // 1.8 x 0.75
    const r0 = computeRotatedHalfExtents(fp.width, fp.depth, 1, 0);
    expect(r0.halfX).toBeCloseTo(0.9, 4);
    expect(r0.halfZ).toBeCloseTo(0.375, 4);

    const r90 = computeRotatedHalfExtents(fp.width, fp.depth, 1, Math.PI / 2);
    expect(r90.halfX).toBeCloseTo(0.375, 4);
    expect(r90.halfZ).toBeCloseTo(0.9, 4);

    const r45 = computeRotatedHalfExtents(fp.width, fp.depth, 1, Math.PI / 4);
    const expected45 = (0.9 + 0.375) * Math.SQRT1_2;
    expect(r45.halfX).toBeCloseTo(expected45, 4);
    expect(r45.halfZ).toBeCloseTo(expected45, 4);

    expect(getProceduralDecorationFootprint('round_bench')).toEqual({ width: 2.16, depth: 2.16 });
    expect(getProceduralDecorationFootprint('wooden_bench')).toEqual({ width: 1.8, depth: 0.52 });
    expect(getProceduralDecorationFootprint('l_bench')).toEqual({ width: 2.6, depth: 2.0 });
    expect(getProceduralDecorationFootprint('lounge_chair')).toEqual({ width: 0.76, depth: 0.78 });
    expect(getProceduralDecorationFootprint('planter_box')).toEqual({ width: 1.5, depth: 0.55 });
    expect(getProceduralDecorationFootprint('olive_tree')).toEqual({ width: 0.95, depth: 0.95 });
    expect(getProceduralDecorationFootprint('fiddle_leaf_fig')).toEqual({ width: 0.85, depth: 0.85 });
    expect(getProceduralDecorationFootprint('monstera_plant')).toEqual({ width: 0.95, depth: 0.95 });
    expect(getProceduralDecorationFootprint('snake_plant')).toEqual({ width: 0.55, depth: 0.55 });
    expect(getProceduralDecorationFootprint('bamboo_planter')).toEqual({ width: 1.5, depth: 0.45 });
    expect(getProceduralDecorationFootprint('dried_branch_vase')).toEqual({ width: 0.56, depth: 0.56 });
    expect(getProceduralDecorationFootprint('sculpture_pedestal')).toEqual({ width: 0.65, depth: 0.65 });
    expect(getProceduralDecorationFootprint('floor_lamp')).toEqual({ width: 0.54, depth: 0.54 });
    expect(getProceduralDecorationFootprint('stanchion_barrier')).toEqual({ width: 1.76, depth: 0.34 });
    expect(getProceduralDecorationFootprint('catalog_table')).toEqual({ width: 1.4, depth: 0.64 });
    expect(getProceduralDecorationFootprint('easel_display')).toEqual({ width: 0.78, depth: 0.82 });
    expect(getProceduralDecorationFootprint('wall_divider')).toEqual({ width: 2.82, depth: 0.27 });
  });

  it('prevents placing a decoration inside a wall and snaps cleanly into corners without pushing through', () => {
    const halfX = 0.9;
    const halfZ = 0.375;
    const margin = 0.06;

    // Attempt to push far past the north-east corner (x=8, z=-9 in a 10x12 room centered at 0,0)
    const cornerPush = clampDecorationToRoomAndWalls(8, -9, halfX, halfZ, [hall], [], {
      wallMargin: margin,
      cornerSnapThreshold: 0.45,
    });
    expect(cornerPush.blocked).toBe(false);
    expect(cornerPush.snappedToCorner).toBe(true);
    expect(cornerPush.x).toBeCloseTo(5 - halfX - margin, 3);
    expect(cornerPush.z).toBeCloseTo(-6 + halfZ + margin, 3);

    // Approaching near the south-west corner within snap threshold snaps directly into the corner
    const nearCorner = clampDecorationToRoomAndWalls(-3.8, 5.4, halfX, halfZ, [hall], [], {
      wallMargin: margin,
      cornerSnapThreshold: 0.45,
    });
    expect(nearCorner.snappedToCorner).toBe(true);
    expect(nearCorner.x).toBeCloseTo(-5 + halfX + margin, 3);
    expect(nearCorner.z).toBeCloseTo(6 - halfZ - margin, 3);
  });

  it('pushes decorations out of interior partition walls and flags blocked when room is too narrow', () => {
    const partition: WallSegment = {
      id: 'wall_partition_room_0',
      roomId: 'room_0',
      side: 'partition',
      centerX: 0,
      centerY: 1.5,
      centerZ: 0,
      length: 4,
      height: 3,
      thickness: 0.3,
      rotationY: 0,
      normalX: 0,
      normalZ: 1,
      isDisplayWall: true,
      hasSkirting: true,
    };
    const obs = wallSegmentToObstacle(partition);

    const pushed = clampDecorationToRoomAndWalls(0, 0.1, 0.45, 0.45, [hall], [obs], { wallMargin: 0.06 });
    expect(pushed.blocked).toBe(false);
    // Must be pushed clear of the partition thickness (0.15) + halfZ (0.45) + margin (0.06) = 0.66
    expect(Math.abs(pushed.z)).toBeGreaterThanOrEqual(0.659);

    const tinyRoom: RoomRect = { id: 'tiny', centerX: 0, centerZ: 0, width: 1.0, depth: 1.0, height: 3, kind: 'corridor' };
    const blocked = clampDecorationToRoomAndWalls(0, 0, 1.7, 1.0, [tinyRoom], []);
    expect(blocked.blocked).toBe(true);
  });

  it('aligns artworks along top line, bottom line, wall center, eye level, and grid', () => {
    const basePick = { x: 1.13, y: 1.82, z: -5.8, rotationY: 0 };

    // Top line at 2.20m: both a 0.6m and a 1.2m artwork share the exact same top edge (2.20m)
    const topGrid: GuideGridOptions = {
      enabled: true,
      alignMode: 'top_line',
      referenceLineMeters: 2.2,
      gridStepMeters: 0.25,
    };
    const smallTop = computeAlignedArtworkPosition(basePick, 0.6, 4.6, topGrid);
    const tallTop = computeAlignedArtworkPosition(basePick, 1.2, 4.6, topGrid);
    expect(smallTop.y + 0.3).toBeCloseTo(2.2, 3);
    expect(tallTop.y + 0.6).toBeCloseTo(2.2, 3);
    expect(smallTop.x).toBeCloseTo(1.25, 3); // snapped horizontally to 0.25m

    // Bottom line at 1.10m: both artworks share the exact same bottom edge (1.10m)
    const bottomGrid: GuideGridOptions = {
      enabled: true,
      alignMode: 'bottom_line',
      referenceLineMeters: 1.1,
      gridStepMeters: 0.25,
    };
    const smallBottom = computeAlignedArtworkPosition(basePick, 0.6, 4.6, bottomGrid);
    const tallBottom = computeAlignedArtworkPosition(basePick, 1.2, 4.6, bottomGrid);
    expect(smallBottom.y - 0.3).toBeCloseTo(1.1, 3);
    expect(tallBottom.y - 0.6).toBeCloseTo(1.1, 3);

    // Wall center: centered at wallHeight / 2 (2.30m)
    const centerPos = computeAlignedArtworkPosition(basePick, 0.8, 4.6, {
      enabled: true,
      alignMode: 'wall_center',
      referenceLineMeters: 2.3,
      gridStepMeters: 0.25,
    });
    expect(centerPos.y).toBeCloseTo(2.3, 3);

    // Grid snap: snaps both x and y to 0.25m increments
    const gridPos = computeAlignedArtworkPosition(basePick, 0.8, 4.6, {
      enabled: true,
      alignMode: 'grid',
      referenceLineMeters: 1.55,
      gridStepMeters: 0.25,
    });
    expect(gridPos.x).toBeCloseTo(1.25, 3);
    expect(gridPos.y).toBeCloseTo(1.75, 3);
  });

  it('computes artwork preview bounding-box dimensions for unframed paintings, framed paintings, and sculptures', () => {
    const unframed = computeArtworkPreviewBounds({
      kind: 'painting',
      widthCm: 100,
      heightCm: 70,
      depthCm: 3,
      frame: null,
    });
    expect(unframed.hasFrame).toBe(false);
    expect(unframed.innerWidth).toBeCloseTo(1.0, 4);
    expect(unframed.innerHeight).toBeCloseTo(0.7, 4);
    expect(unframed.outerWidth).toBeCloseTo(1.0, 4);
    expect(unframed.outerHeight).toBeCloseTo(0.7, 4);
    expect(unframed.outerDepth).toBeCloseTo(0.03, 4);

    // Procedural frame adds (profileWidth + matboardWidth + padding) * 2 on both axes
    const framed = computeArtworkPreviewBounds({
      kind: 'painting',
      widthCm: 100,
      heightCm: 70,
      depthCm: 2,
      frame: {
        type: 'procedural',
        profileWidthCm: 4,
        profileDepthCm: 5,
        matboardWidthCm: 6,
        paddingCm: 1,
      },
    });
    expect(framed.hasFrame).toBe(true);
    expect(framed.innerWidth).toBeCloseTo(1.0, 4);
    expect(framed.innerHeight).toBeCloseTo(0.7, 4);
    expect(framed.outerWidth).toBeCloseTo(1.22, 4);
    expect(framed.outerHeight).toBeCloseTo(0.92, 4);
    expect(framed.outerDepth).toBeCloseTo(0.05, 4);

    // Sculpture on pedestal combines heights and uses max footprint
    const sculpture = computeArtworkPreviewBounds({
      kind: 'sculpture',
      widthCm: 35,
      heightCm: 60,
      depthCm: 30,
      pedestal: {
        widthCm: 50,
        depthCm: 50,
        heightCm: 100,
      },
    });
    expect(sculpture.hasFrame).toBe(false);
    expect(sculpture.pedestalHeight).toBeCloseTo(1.0, 4);
    expect(sculpture.outerWidth).toBeCloseTo(0.5, 4);
    expect(sculpture.outerDepth).toBeCloseTo(0.5, 4);
    expect(sculpture.outerHeight).toBeCloseTo(1.6, 4);
  });
});
