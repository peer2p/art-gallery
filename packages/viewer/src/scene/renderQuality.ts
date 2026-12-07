import type { AbstractEngine, DefaultRenderingPipeline } from '@babylonjs/core';

export const MAX_DEVICE_PIXEL_RATIO = 2;
export const DEFAULT_PIPELINE_MSAA_SAMPLES = 4;
export const MAX_ARTWORK_ANISOTROPY_DESKTOP = 4;
export const MAX_ARTWORK_ANISOTROPY_MOBILE = 2;

/**
 * Computes the anisotropic filtering level for artwork textures so detailed paintings
 * remain sharp and free of Moiré shimmering at oblique viewing angles.
 */
export function computeArtworkAnisotropy(maxSupportedAnisotropy: number, isMobile = false): number {
  const safeMax = Number.isFinite(maxSupportedAnisotropy) ? Math.floor(maxSupportedAnisotropy) : 1;
  const cap = isMobile ? MAX_ARTWORK_ANISOTROPY_MOBILE : MAX_ARTWORK_ANISOTROPY_DESKTOP;
  return Math.min(cap, Math.max(1, safeMax));
}

/**
 * Computes the Babylon.js hardware scaling level for a given devicePixelRatio,
 * clamped to [1, MAX_DEVICE_PIXEL_RATIO] so HiDPI/Retina displays render crisply
 * without oversampling on extreme-DPI screens.
 */
export function computeHardwareScalingLevel(
  devicePixelRatio: number = typeof window !== 'undefined' ? window.devicePixelRatio : 1,
): number {
  const safeDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const clampedDpr = Math.min(Math.max(safeDpr, 1), MAX_DEVICE_PIXEL_RATIO);
  return 1 / clampedDpr;
}

/**
 * Applies HiDPI hardware scaling to a Babylon.js engine and resizes the render target.
 */
export function applyEngineRenderQuality(
  engine: Pick<AbstractEngine, 'setHardwareScalingLevel' | 'resize'>,
  devicePixelRatio?: number,
): void {
  engine.setHardwareScalingLevel(computeHardwareScalingLevel(devicePixelRatio));
  engine.resize();
}

/**
 * Configures antialiasing on a DefaultRenderingPipeline.
 * Uses hardware MSAA when supported (WebGL2+) for sharp edges without FXAA blur,
 * and falls back to FXAA when MSAA is unavailable.
 */
export function configurePipelineAntialiasing(
  pipeline: Pick<DefaultRenderingPipeline, 'samples' | 'fxaaEnabled'>,
  maxMsaaSamples: number,
): void {
  const safeMax = Number.isFinite(maxMsaaSamples) ? Math.floor(maxMsaaSamples) : 1;
  if (safeMax >= 2) {
    pipeline.samples = Math.min(DEFAULT_PIPELINE_MSAA_SAMPLES, safeMax);
    pipeline.fxaaEnabled = false;
  } else {
    pipeline.samples = 1;
    pipeline.fxaaEnabled = true;
  }
}
