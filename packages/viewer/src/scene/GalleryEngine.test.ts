import { describe, expect, it } from 'vitest';
import {
  applyTouchLookDelta,
  MAX_CAMERA_PITCH_RAD,
  TOUCH_LOOK_SENSITIVITY_RAD_PER_PX,
} from './GalleryEngine.js';

describe('applyTouchLookDelta', () => {
  it('turns camera in swipe direction by default (invert = false): swipe right -> look right, swipe up -> look up', () => {
    // deltaX > 0 (swipe right) increases yaw; deltaY < 0 (swipe up) decreases pitch (tilts up in Babylon)
    const next = applyTouchLookDelta({ x: 0, y: 1.0 }, 100, -50);
    expect(next.y).toBeCloseTo(1.0 + 100 * TOUCH_LOOK_SENSITIVITY_RAD_PER_PX, 5);
    expect(next.x).toBeCloseTo(-50 * TOUCH_LOOK_SENSITIVITY_RAD_PER_PX, 5);
  });

  it('inverts both touch look axes when invert = true (drag-the-scene mode)', () => {
    const next = applyTouchLookDelta({ x: 0, y: 1.0 }, 100, -50, true);
    expect(next.y).toBeCloseTo(1.0 - 100 * TOUCH_LOOK_SENSITIVITY_RAD_PER_PX, 5);
    expect(next.x).toBeCloseTo(50 * TOUCH_LOOK_SENSITIVITY_RAD_PER_PX, 5);
  });

  it('clamps vertical pitch to avoid camera flip in both modes', () => {
    const up = applyTouchLookDelta({ x: 0, y: 0 }, 0, -5000, false);
    expect(up.x).toBe(-MAX_CAMERA_PITCH_RAD);

    const down = applyTouchLookDelta({ x: 0, y: 0 }, 0, 5000, false);
    expect(down.x).toBe(MAX_CAMERA_PITCH_RAD);

    const invertedUp = applyTouchLookDelta({ x: 0, y: 0 }, 0, -5000, true);
    expect(invertedUp.x).toBe(MAX_CAMERA_PITCH_RAD);
  });
});
