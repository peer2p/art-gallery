import { describe, expect, it, vi } from 'vitest';
import {
  applyEngineRenderQuality,
  computeArtworkAnisotropy,
  computeHardwareScalingLevel,
  computeSurfaceAnisotropy,
  configurePipelineAntialiasing,
  DEFAULT_PIPELINE_MSAA_SAMPLES,
  MAX_ARTWORK_ANISOTROPY_DESKTOP,
  MAX_ARTWORK_ANISOTROPY_MOBILE,
  MAX_DEVICE_PIXEL_RATIO,
  MAX_DEVICE_PIXEL_RATIO_MOBILE,
  MAX_SURFACE_ANISOTROPY_DESKTOP,
  MAX_SURFACE_ANISOTROPY_MOBILE,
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

  it('computes anisotropic filtering levels for desktop and mobile GPUs', () => {
    expect(computeArtworkAnisotropy(16, false)).toBe(MAX_ARTWORK_ANISOTROPY_DESKTOP);
    expect(computeArtworkAnisotropy(32, false)).toBe(MAX_ARTWORK_ANISOTROPY_DESKTOP);
    expect(computeArtworkAnisotropy(2, false)).toBe(2);
    expect(computeArtworkAnisotropy(16, true)).toBe(MAX_ARTWORK_ANISOTROPY_MOBILE);
    expect(computeArtworkAnisotropy(0, false)).toBe(1);
    expect(computeArtworkAnisotropy(Number.NaN, false)).toBe(1);
  });

  it('caps hardware scaling DPR and surface anisotropy more aggressively on mobile', () => {
    expect(computeHardwareScalingLevel(3, true)).toBeCloseTo(1 / MAX_DEVICE_PIXEL_RATIO_MOBILE, 5);
    expect(computeHardwareScalingLevel(2, true)).toBeCloseTo(1 / MAX_DEVICE_PIXEL_RATIO_MOBILE, 5);
    expect(computeHardwareScalingLevel(1, true)).toBe(1);

    expect(computeSurfaceAnisotropy(16, false)).toBe(MAX_SURFACE_ANISOTROPY_DESKTOP);
    expect(computeSurfaceAnisotropy(16, true)).toBe(MAX_SURFACE_ANISOTROPY_MOBILE);
    expect(computeSurfaceAnisotropy(0, true)).toBe(1);
  });
});
