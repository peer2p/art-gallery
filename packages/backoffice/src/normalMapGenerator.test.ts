import { describe, expect, it } from 'vitest';
import {
  buildDerivedTextureFilename,
  generateBumpMapPixels,
  generateNormalMapPixels,
} from './normalMapGenerator.js';

describe('@art-gallery/backoffice normalMapGenerator', () => {
  it('produces flat tangent-space normals (128, 128, 255) for a uniform surface', () => {
    const w = 4;
    const h = 4;
    const flat = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      flat[i * 4] = 120;
      flat[i * 4 + 1] = 120;
      flat[i * 4 + 2] = 120;
      flat[i * 4 + 3] = 255;
    }

    const normal = generateNormalMapPixels(flat, w, h, { strength: 3 });
    for (let i = 0; i < w * h; i++) {
      expect(normal[i * 4]).toBe(128);
      expect(normal[i * 4 + 1]).toBe(128);
      expect(normal[i * 4 + 2]).toBe(255);
      expect(normal[i * 4 + 3]).toBe(255);
    }
  });

  it('detects horizontal brightness edges and respects invert option', () => {
    const w = 4;
    const h = 4;
    const step = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const val = x < 2 ? 20 : 230;
        const o = (y * w + x) * 4;
        step[o] = val;
        step[o + 1] = val;
        step[o + 2] = val;
        step[o + 3] = 255;
      }
    }

    const normalDefault = generateNormalMapPixels(step, w, h, { strength: 2.5, invert: false });
    const normalInverted = generateNormalMapPixels(step, w, h, { strength: 2.5, invert: true });
    // Edge pixel at (1, 1) transitions from dark (left) to bright (right)
    const idx = (1 * w + 1) * 4;
    expect(normalDefault[idx]).toBeLessThan(128);
    expect(normalInverted[idx]).toBeGreaterThan(128);

    const bumpDefault = generateBumpMapPixels(step, w, h, { strength: 2.5, invert: false });
    const bumpInverted = generateBumpMapPixels(step, w, h, { strength: 2.5, invert: true });
    expect(bumpDefault[0]).toBeLessThan(bumpDefault[2 * 4]);
    expect(bumpInverted[0]).toBeGreaterThan(bumpInverted[2 * 4]);
  });

  it('builds clean PNG filenames for derived normal and bump maps', () => {
    expect(buildDerivedTextureFilename('oak_planks.jpg', 'normal')).toBe('oak_planks_normal.png');
    expect(buildDerivedTextureFilename('plaster.webp', 'bump')).toBe('plaster_bump.png');
    expect(buildDerivedTextureFilename('brick', 'normal')).toBe('brick_normal.png');
  });
});
