import { describe, expect, it } from 'vitest';
import {
  CameraIntroController,
  computeIntroStartPosition,
  DEFAULT_INTRO_PULLBACK_METERS,
  easeOutCubic,
  prefersReducedMotion,
} from './SceneIntro.js';
import type { RoomRect } from './procedural/FloorPlanGenerator.js';
import type { WallObstacle } from './PlacementHelpers.js';

describe('easeOutCubic', () => {
  it('returns 0 at t=0, 1 at t=1, and clamps out-of-range inputs', () => {
    expect(easeOutCubic(-0.5)).toBe(0);
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(1.5)).toBe(1);
  });

  it('decelerates smoothly (faster in the first half than the second half)', () => {
    const mid = easeOutCubic(0.5);
    expect(mid).toBeGreaterThan(0.5);
    expect(mid).toBeCloseTo(0.875, 5);
  });
});

describe('computeIntroStartPosition', () => {
  const singleRoom: RoomRect[] = [
    { id: 'room_0', centerX: 0, centerZ: 0, width: 12, depth: 16, height: 4.6, kind: 'hall' },
  ];

  it('pulls back along -Z when facing +Z (yaw = 0) with ample space behind', () => {
    const spawn = { x: 0, y: 1.65, z: 0 };
    const start = computeIntroStartPosition(spawn, 0, singleRoom, []);
    expect(start.x).toBeCloseTo(0, 5);
    expect(start.y).toBeCloseTo(1.65, 5);
    expect(start.z).toBeCloseTo(-DEFAULT_INTRO_PULLBACK_METERS, 5);
  });

  it('pulls back along -X when facing +X (yaw = PI/2)', () => {
    const spawn = { x: 0, y: 1.65, z: 0 };
    const start = computeIntroStartPosition(spawn, Math.PI / 2, singleRoom, []);
    expect(start.x).toBeCloseTo(-DEFAULT_INTRO_PULLBACK_METERS, 5);
    expect(start.y).toBeCloseTo(1.65, 5);
    expect(start.z).toBeCloseTo(0, 5);
  });

  it('clamps pullback inside the room boundary with wall clearance', () => {
    // Room Z spans [-8, +8]; with default margin 0.55, inner minZ is -7.45.
    // Spawn at z = -7.0 facing +Z leaves only 0.45m behind.
    const spawn = { x: 0, y: 1.65, z: -7.0 };
    const start = computeIntroStartPosition(spawn, 0, singleRoom, []);
    expect(start.z).toBeCloseTo(-7.45, 5);
  });

  it('returns exact spawn when already pressed against the back wall', () => {
    const spawn = { x: 0, y: 1.65, z: -7.5 };
    const start = computeIntroStartPosition(spawn, 0, singleRoom, []);
    expect(start).toEqual(spawn);
  });

  it('stops before an interior partition wall obstacle behind the spawn', () => {
    const spawn = { x: 0, y: 1.65, z: 0 };
    const partitionBehind: WallObstacle = {
      minX: -2,
      maxX: 2,
      minZ: -1.1,
      maxZ: -0.9,
    };
    // Expanded obstacle maxZ with margin 0.55 is -0.35 -> max pullback is 0.35m
    const start = computeIntroStartPosition(spawn, 0, singleRoom, [partitionBehind]);
    expect(start.z).toBeCloseTo(-0.35, 5);
  });

  it('returns spawn unchanged when pullback is 0', () => {
    const spawn = { x: 1, y: 1.65, z: 2 };
    const start = computeIntroStartPosition(spawn, 0, singleRoom, [], { pullbackMeters: 0 });
    expect(start).toEqual(spawn);
  });
});

describe('CameraIntroController', () => {
  it('stays inactive when start and target are too close or duration is invalid', () => {
    const ctrl = new CameraIntroController();
    expect(ctrl.start({ x: 0, y: 1.65, z: 0 }, { x: 0, y: 1.65, z: 0.01 }, 0, 1.2)).toBe(false);
    expect(ctrl.isActive()).toBe(false);

    expect(ctrl.start({ x: 0, y: 1.65, z: -1 }, { x: 0, y: 1.65, z: 0 }, 0, 0)).toBe(false);
    expect(ctrl.isActive()).toBe(false);
  });

  it('smoothly glides from start to spawn and finishes at the exact target pose', () => {
    const ctrl = new CameraIntroController();
    const started = ctrl.start({ x: 0, y: 1.65, z: -1.2 }, { x: 0, y: 1.65, z: 0 }, 0.4, 1.0);
    expect(started).toBe(true);
    expect(ctrl.isActive()).toBe(true);

    // Step in 0.1s increments up to 0.5s
    let pose = null;
    for (let i = 0; i < 5; i += 1) {
      pose = ctrl.step(0.1);
    }
    expect(pose).not.toBeNull();
    expect(pose!.position.z).toBeCloseTo(-1.2 + 1.2 * easeOutCubic(0.5), 5);
    expect(pose!.yaw).toBeCloseTo(0.4, 5);
    expect(pose!.pitch).toBe(0);
    expect(ctrl.isActive()).toBe(true);

    // Complete the remaining 0.5s
    for (let i = 0; i < 5; i += 1) {
      pose = ctrl.step(0.1);
    }
    expect(pose).toEqual({
      position: { x: 0, y: 1.65, z: 0 },
      pitch: 0,
      yaw: 0.4,
    });
    expect(ctrl.isActive()).toBe(false);
    expect(ctrl.step(0.1)).toBeNull();
  });

  it('cancels immediately on user interruption', () => {
    const ctrl = new CameraIntroController();
    ctrl.start({ x: 0, y: 1.65, z: -1.5 }, { x: 0, y: 1.65, z: 0 }, 0, 1.2);
    expect(ctrl.isActive()).toBe(true);

    ctrl.cancel();
    expect(ctrl.isActive()).toBe(false);
    expect(ctrl.step(0.05)).toBeNull();
  });
});

describe('prefersReducedMotion', () => {
  it('returns false safely when matchMedia is unavailable', () => {
    expect(typeof prefersReducedMotion()).toBe('boolean');
  });
});
