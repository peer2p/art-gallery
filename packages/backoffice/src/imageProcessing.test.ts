import { describe, expect, it } from 'vitest';
import {
  applyImageAdjustmentsToPixels,
  clampAdjustments,
  clampPerspectivePoint,
  computeAutoEnhance,
  computeHomography,
  computeRectifiedDimensions,
  computeStraightenZoom,
  computeWhiteBalanceGains,
  createDefaultAdjustments,
  createDefaultPerspective,
  isDefaultAdjustments,
  isDefaultPerspective,
  warpPerspectivePixels,
} from './imageProcessing.js';

function makeSolidPixels(w: number, h: number, r: number, g: number, b: number, a = 255): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = r;
    buf[i + 1] = g;
    buf[i + 2] = b;
    buf[i + 3] = a;
  }
  return buf;
}

describe('imageProcessing', () => {
  it('validates and clamps adjustments and perspective defaults', () => {
    const defaults = createDefaultAdjustments();
    expect(isDefaultAdjustments(defaults)).toBe(true);
    expect(isDefaultPerspective(createDefaultPerspective())).toBe(true);

    const clamped = clampAdjustments({
      brightness: 999,
      gamma: 0.1,
      contrast: 10,
      saturation: 500,
      temperature: -999,
      shadows: 250,
      highlights: -250,
      sharpen: 150,
      denoise: -20,
      levelsBlack: 0.9,
      levelsWhite: 0.1,
      wbGainR: 5,
      wbGainB: 0.1,
    });
    expect(clamped.brightness).toBe(150);
    expect(clamped.gamma).toBe(0.5);
    expect(clamped.contrast).toBe(50);
    expect(clamped.saturation).toBe(200);
    expect(clamped.temperature).toBe(-100);
    expect(clamped.shadows).toBe(100);
    expect(clamped.highlights).toBe(-100);
    expect(clamped.sharpen).toBe(100);
    expect(clamped.denoise).toBe(0);
    expect(clamped.levelsBlack).toBe(0.4);
    expect(clamped.levelsWhite).toBe(0.6);
    expect(clamped.wbGainR).toBe(2);
    expect(clamped.wbGainB).toBe(0.5);

    expect(clampPerspectivePoint({ x: -0.5, y: 1.8 })).toEqual({ x: 0, y: 1 });
  });

  it('computes white-balance gains that neutralize a warm color cast', () => {
    // Yellowed paper: high R & G, lower B
    const gains = computeWhiteBalanceGains(230, 210, 150);
    expect(gains.wbGainB).toBeGreaterThan(gains.wbGainR);
    expect(gains.wbGainB).toBeGreaterThan(1);
    expect(gains.wbGainR).toBeLessThan(1);

    // Near-black sample safely returns neutral gains
    expect(computeWhiteBalanceGains(2, 2, 2)).toEqual({ wbGainR: 1, wbGainG: 1, wbGainB: 1 });
  });

  it('computes auto-enhance levels and damped white balance for faded yellowed photos', () => {
    // Construct a faded image spanning luminance ~60..190 with a warm cast
    const pixels = new Uint8ClampedArray(100 * 4);
    for (let i = 0; i < 100; i++) {
      const t = i / 99;
      pixels[i * 4] = Math.round(70 + t * 130); // R: 70..200
      pixels[i * 4 + 1] = Math.round(60 + t * 120); // G: 60..180
      pixels[i * 4 + 2] = Math.round(45 + t * 100); // B: 45..145
      pixels[i * 4 + 3] = 255;
    }

    const auto = computeAutoEnhance(pixels);
    expect(auto.levelsBlack).toBeGreaterThan(0.15);
    expect(auto.levelsWhite).toBeLessThan(0.85);
    expect(auto.wbGainB).toBeGreaterThan(auto.wbGainR);
  });

  it('applies tonal, color, temperature, shadows, highlights, saturation, sharpen, and denoise adjustments', () => {
    const src = makeSolidPixels(4, 4, 100, 100, 100);
    const untouched = applyImageAdjustmentsToPixels(src, 4, 4, createDefaultAdjustments());
    expect(untouched).toEqual(src);
    expect(untouched).not.toBe(src);

    // Midtone gamma > 1 lifts mid-gray without clipping
    const lifted = applyImageAdjustmentsToPixels(src, 4, 4, { ...createDefaultAdjustments(), gamma: 1.5 });
    expect(lifted[0]).toBeGreaterThan(src[0]);

    // Warm temperature boosts red and reduces blue
    const warm = applyImageAdjustmentsToPixels(src, 4, 4, { ...createDefaultAdjustments(), temperature: 80 });
    expect(warm[0]).toBeGreaterThan(warm[2]);

    // Shadows lift brightens dark pixels strongly
    const dark = makeSolidPixels(2, 2, 30, 30, 30);
    const liftedShadows = applyImageAdjustmentsToPixels(dark, 2, 2, {
      ...createDefaultAdjustments(),
      shadows: 100,
    });
    expect(liftedShadows[0]).toBeGreaterThan(dark[0] + 30);

    // Highlights recovery darkens bright pixels
    const bright = makeSolidPixels(2, 2, 235, 235, 235);
    const recoveredHighlights = applyImageAdjustmentsToPixels(bright, 2, 2, {
      ...createDefaultAdjustments(),
      highlights: -100,
    });
    expect(recoveredHighlights[0]).toBeLessThan(bright[0] - 30);

    // Zero saturation desaturates color to neutral gray
    const red = makeSolidPixels(2, 2, 220, 40, 40);
    const gray = applyImageAdjustmentsToPixels(red, 2, 2, { ...createDefaultAdjustments(), saturation: 0 });
    expect(gray[0]).toBe(gray[1]);
    expect(gray[1]).toBe(gray[2]);
  });

  it('sharpens edges with unsharp mask and smooths noise with edge-preserving denoise', () => {
    // 5x5 image with a bright center pixel (edge/impulse)
    const w = 5;
    const h = 5;
    const src = makeSolidPixels(w, h, 100, 100, 100);
    const centerIdx = (2 * w + 2) * 4;
    src[centerIdx] = 180;
    src[centerIdx + 1] = 180;
    src[centerIdx + 2] = 180;

    const sharpened = applyImageAdjustmentsToPixels(src, w, h, {
      ...createDefaultAdjustments(),
      sharpen: 100,
    });
    expect(sharpened[centerIdx]).toBeGreaterThan(180);

    // Mild noise around 120 should be pulled closer to 120 by denoise
    const noisy = makeSolidPixels(w, h, 120, 120, 120);
    noisy[centerIdx] = 138;
    noisy[centerIdx + 1] = 138;
    noisy[centerIdx + 2] = 138;
    const denoised = applyImageAdjustmentsToPixels(noisy, w, h, {
      ...createDefaultAdjustments(),
      denoise: 100,
    });
    expect(denoised[centerIdx]).toBeLessThan(138);
    expect(denoised[centerIdx]).toBeGreaterThanOrEqual(120);
  });

  it('computes straighten zoom factor symmetrically', () => {
    expect(computeStraightenZoom(400, 300, 0)).toBe(1);
    const zPos = computeStraightenZoom(400, 300, 5);
    const zNeg = computeStraightenZoom(400, 300, -5);
    expect(zPos).toBeGreaterThan(1);
    expect(zPos).toBeCloseTo(zNeg, 6);
  });

  it('computes homography and rectifies perspective quads cleanly', () => {
    const identityCorners = createDefaultPerspective();
    const H = computeHomography(10, 10, identityCorners, 10, 10);
    expect(H).not.toBeNull();

    // Gradient test image
    const w = 8;
    const h = 8;
    const src = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        src[idx] = x * 30;
        src[idx + 1] = y * 30;
        src[idx + 2] = 128;
        src[idx + 3] = 255;
      }
    }

    const identityWarped = warpPerspectivePixels(src, w, h, identityCorners, w, h);
    expect(identityWarped[0]).toBe(src[0]);
    expect(identityWarped[(3 * w + 4) * 4]).toBeCloseTo(src[(3 * w + 4) * 4], 0);

    // Sub-quad rectified dimensions reflect quad edge lengths
    const subCorners = {
      tl: { x: 0.1, y: 0.2 },
      tr: { x: 0.9, y: 0.2 },
      br: { x: 0.85, y: 0.8 },
      bl: { x: 0.15, y: 0.8 },
    };
    const dims = computeRectifiedDimensions(subCorners, 1000, 500);
    expect(dims.width).toBe(800);
    expect(dims.height).toBeGreaterThan(295);
    expect(dims.height).toBeLessThanOrEqual(310);
  });
});
