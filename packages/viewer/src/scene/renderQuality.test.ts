import { describe, expect, it, vi } from 'vitest';
import {
  applyEngineRenderQuality,
  computeHardwareScalingLevel,
  configurePipelineAntialiasing,
  DEFAULT_PIPELINE_MSAA_SAMPLES,
  MAX_DEVICE_PIXEL_RATIO,
} from './renderQuality.js';

describe('renderQuality', () => {
  it('computes hardware scaling level for standard, HiDPI, extreme-DPI, and invalid ratios', () => {
    expect(computeHardwareScalingLevel(1)).toBe(1);
    expect(computeHardwareScalingLevel(1.5)).toBeCloseTo(1 / 1.5, 5);
    expect(computeHardwareScalingLevel(2)).toBe(0.5);
    expect(computeHardwareScalingLevel(3)).toBe(1 / MAX_DEVICE_PIXEL_RATIO);
    expect(computeHardwareScalingLevel(0.5)).toBe(1);
    expect(computeHardwareScalingLevel(0)).toBe(1);
    expect(computeHardwareScalingLevel(Number.NaN)).toBe(1);
  });

  it('applies hardware scaling level and triggers resize on the engine', () => {
    const setHardwareScalingLevel = vi.fn();
    const resize = vi.fn();

    applyEngineRenderQuality({ setHardwareScalingLevel, resize }, 2);

    expect(setHardwareScalingLevel).toHaveBeenCalledWith(0.5);
    expect(resize).toHaveBeenCalledTimes(1);
  });

  it('enables MSAA and disables FXAA when WebGL2 MSAA is supported', () => {
    const pipeline = { samples: 1, fxaaEnabled: true };

    configurePipelineAntialiasing(pipeline, 8);
    expect(pipeline.samples).toBe(DEFAULT_PIPELINE_MSAA_SAMPLES);
    expect(pipeline.fxaaEnabled).toBe(false);

    configurePipelineAntialiasing(pipeline, 2);
    expect(pipeline.samples).toBe(2);
    expect(pipeline.fxaaEnabled).toBe(false);
  });

  it('falls back to FXAA when MSAA is unavailable', () => {
    const pipeline = { samples: 4, fxaaEnabled: false };

    configurePipelineAntialiasing(pipeline, 1);
    expect(pipeline.samples).toBe(1);
    expect(pipeline.fxaaEnabled).toBe(true);
  });
});
