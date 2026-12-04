// @vitest-environment jsdom
import { createTranslator } from '@art-gallery/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  applyCropDrag,
  buildCanvasFilterString,
  clampCropRect,
  computeCroppedPixelRect,
  createFullCropRect,
  MIN_CROP_FRACTION,
  mountArtworkImageEditor,
} from './artworkImageEditor.js';

const t = createTranslator('en');

describe('artworkImageEditor', () => {
  it('clamps crop rectangles within [0..1] while enforcing minimum crop size', () => {
    expect(clampCropRect({ x: -0.2, y: -0.1, w: 0.5, h: 0.5 })).toEqual({ x: 0, y: 0, w: 0.5, h: 0.5 });
    expect(clampCropRect({ x: 0.8, y: 0.8, w: 0.5, h: 0.5 })).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
    const tiny = clampCropRect({ x: 0.2, y: 0.3, w: 0.001, h: 0.001 });
    expect(tiny.w).toBe(MIN_CROP_FRACTION);
    expect(tiny.h).toBe(MIN_CROP_FRACTION);
  });

  it('applies move and corner/edge drag deltas accurately', () => {
    const start = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 };

    const moved = applyCropDrag(start, 'move', 0.1, -0.1);
    expect(moved.x).toBeCloseTo(0.3);
    expect(moved.y).toBeCloseTo(0.1);
    expect(moved.w).toBeCloseTo(0.5);
    expect(moved.h).toBeCloseTo(0.5);

    const nw = applyCropDrag(start, 'nw', 0.1, 0.1);
    expect(nw.x).toBeCloseTo(0.3);
    expect(nw.y).toBeCloseTo(0.3);
    expect(nw.w).toBeCloseTo(0.4);
    expect(nw.h).toBeCloseTo(0.4);

    const se = applyCropDrag(start, 'se', -0.1, 0.2);
    expect(se.x).toBeCloseTo(0.2);
    expect(se.y).toBeCloseTo(0.2);
    expect(se.w).toBeCloseTo(0.4);
    expect(se.h).toBeCloseTo(0.7);
  });

  it('computes cropped source pixel coordinates and canvas filter strings', () => {
    expect(computeCroppedPixelRect({ x: 0.25, y: 0.5, w: 0.5, h: 0.25 }, 2000, 1000)).toEqual({
      sx: 500,
      sy: 500,
      sw: 1000,
      sh: 250,
    });
    expect(computeCroppedPixelRect(createFullCropRect(), 800, 600)).toEqual({
      sx: 0,
      sy: 0,
      sw: 800,
      sh: 600,
    });

    expect(buildCanvasFilterString({ contrast: 100, saturation: 100 })).toBe('none');
    expect(buildCanvasFilterString({ contrast: 120, saturation: 135 })).toBe('contrast(120%) saturate(135%)');
    expect(buildCanvasFilterString({ contrast: 250, saturation: -10 })).toBe('contrast(180%) saturate(0%)');
  });

  it('mounts sliders, resets adjustments, and triggers onCancel', () => {
    const host = document.createElement('div');
    const onCancel = vi.fn();
    const onSave = vi.fn(async () => undefined);

    const cleanup = mountArtworkImageEditor({
      container: host,
      imageUrl: '/api/assets/test/file',
      artworkTitle: 'Test Painting',
      artworkWidthCm: 100,
      t,
      onSave,
      onCancel,
    });

    const contrastSlider = host.querySelector<HTMLInputElement>('input[name="contrast"]')!;
    const saturationSlider = host.querySelector<HTMLInputElement>('input[name="saturation"]')!;
    const contrastVal = host.querySelector<HTMLElement>('[data-contrast-val]')!;
    const saturationVal = host.querySelector<HTMLElement>('[data-saturation-val]')!;

    contrastSlider.value = '130';
    contrastSlider.dispatchEvent(new Event('input'));
    saturationSlider.value = '150';
    saturationSlider.dispatchEvent(new Event('input'));

    expect(contrastVal.textContent).toBe('130%');
    expect(saturationVal.textContent).toBe('150%');

    host.querySelector<HTMLButtonElement>('[data-img-editor-reset]')!.click();
    expect(contrastSlider.value).toBe('100');
    expect(saturationSlider.value).toBe('100');
    expect(contrastVal.textContent).toBe('100%');
    expect(saturationVal.textContent).toBe('100%');

    host.querySelector<HTMLButtonElement>('[data-img-editor-cancel]')!.click();
    expect(onCancel).toHaveBeenCalledTimes(1);

    cleanup();
  });

  it('supports extended restoration sliders, mode toggles, reset, and localized help dialog', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const cleanup = mountArtworkImageEditor({
      container: host,
      imageUrl: '/api/assets/test/file',
      artworkTitle: 'Aged Painting',
      artworkWidthCm: 80,
      t,
      onSave: vi.fn(async () => undefined),
      onCancel: vi.fn(),
    });

    const brightness = host.querySelector<HTMLInputElement>('input[name="brightness"]')!;
    const gamma = host.querySelector<HTMLInputElement>('input[name="gamma"]')!;
    const temperature = host.querySelector<HTMLInputElement>('input[name="temperature"]')!;
    const shadows = host.querySelector<HTMLInputElement>('input[name="shadows"]')!;
    const highlights = host.querySelector<HTMLInputElement>('input[name="highlights"]')!;
    const sharpen = host.querySelector<HTMLInputElement>('input[name="sharpen"]')!;
    const denoise = host.querySelector<HTMLInputElement>('input[name="denoise"]')!;
    const straighten = host.querySelector<HTMLInputElement>('input[name="straighten"]')!;

    brightness.value = '115';
    brightness.dispatchEvent(new Event('input'));
    gamma.value = '1.25';
    gamma.dispatchEvent(new Event('input'));
    temperature.value = '-25';
    temperature.dispatchEvent(new Event('input'));
    shadows.value = '40';
    shadows.dispatchEvent(new Event('input'));
    highlights.value = '-30';
    highlights.dispatchEvent(new Event('input'));
    sharpen.value = '45';
    sharpen.dispatchEvent(new Event('input'));
    denoise.value = '20';
    denoise.dispatchEvent(new Event('input'));
    straighten.value = '2.5';
    straighten.dispatchEvent(new Event('input'));

    expect(host.querySelector('[data-brightness-val]')?.textContent).toBe('115%');
    expect(host.querySelector('[data-gamma-val]')?.textContent).toBe('1.25');
    expect(host.querySelector('[data-temperature-val]')?.textContent).toBe('-25');
    expect(host.querySelector('[data-shadows-val]')?.textContent).toBe('+40');
    expect(host.querySelector('[data-highlights-val]')?.textContent).toBe('-30');
    expect(host.querySelector('[data-sharpen-val]')?.textContent).toBe('45%');
    expect(host.querySelector('[data-denoise-val]')?.textContent).toBe('20%');
    expect(host.querySelector('[data-straighten-val]')?.textContent).toBe('2.5°');

    // Toggle eyedropper & perspective modes
    const eyedropperBtn = host.querySelector<HTMLButtonElement>('[data-img-editor-eyedropper]')!;
    const perspectiveBtn = host.querySelector<HTMLButtonElement>('[data-img-editor-perspective]')!;
    eyedropperBtn.click();
    expect(eyedropperBtn.getAttribute('aria-pressed')).toBe('true');
    expect(perspectiveBtn.getAttribute('aria-pressed')).toBe('false');

    perspectiveBtn.click();
    expect(perspectiveBtn.getAttribute('aria-pressed')).toBe('true');
    expect(eyedropperBtn.getAttribute('aria-pressed')).toBe('false');

    // Reset restores all values & exits active modes
    host.querySelector<HTMLButtonElement>('[data-img-editor-reset]')!.click();
    expect(brightness.value).toBe('100');
    expect(gamma.value).toBe('1');
    expect(temperature.value).toBe('0');
    expect(shadows.value).toBe('0');
    expect(highlights.value).toBe('0');
    expect(sharpen.value).toBe('0');
    expect(denoise.value).toBe('0');
    expect(straighten.value).toBe('0');
    expect(perspectiveBtn.getAttribute('aria-pressed')).toBe('false');

    // Help button opens the localized Image Editor help dialog
    host.querySelector<HTMLButtonElement>('[data-img-editor-help]')!.click();
    const helpDialog = document.querySelector<HTMLDialogElement>('dialog.bo-help-dialog');
    expect(helpDialog).not.toBeNull();
    expect(helpDialog?.querySelector('h1')?.textContent).toBe(t('backoffice.help.imageEditor.title'));
    expect(helpDialog?.querySelectorAll('.bo-help-list li').length).toBeGreaterThanOrEqual(8);

    helpDialog?.remove();
    cleanup();
    host.remove();
  });
});
