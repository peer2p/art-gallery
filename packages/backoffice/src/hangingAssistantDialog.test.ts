// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createTranslator } from '@art-gallery/shared';
import { DEFAULT_AUTO_HANG_OPTIONS } from '@art-gallery/viewer/engine';
import {
  extractAutoHangOptionsFromFormData,
  openHangingAssistantDialog,
} from './hangingAssistantDialog.js';

const t = createTranslator('en');

describe('hangingAssistantDialog', () => {
  it('extracts defaults and clamps invalid values safely from FormData', () => {
    const fd = new FormData();
    fd.set('clusterByMedium', 'on');
    fd.set('maxArtworksPerWall', '3');
    fd.set('maxArtworksPerPassageWall', '0');
    fd.set('minSpacingMeters', '1.2');
    fd.set('maxSpacingMeters', '0.8'); // smaller than min -> raised to min
    fd.set('wallMarginMeters', '0.9');
    fd.set('verticalAlign', 'eye_level');
    fd.set('hangingHeightMeters', '1.6');
    fd.set('clockwise', 'on');
    fd.set('sortOrder', 'size_desc');
    fd.set('includePartitionWalls', 'on');

    const opts = extractAutoHangOptionsFromFormData(fd);
    expect(opts).toEqual({
      clusterByMedium: true,
      maxArtworksPerWall: 3,
      maxArtworksPerPassageWall: 0,
      minSpacingMeters: 1.2,
      maxSpacingMeters: 1.2,
      wallMarginMeters: 0.9,
      verticalAlign: 'eye_level',
      hangingHeightMeters: 1.6,
      clockwise: true,
      sortOrder: 'size_desc',
      includePartitionWalls: true,
    });
  });

  it('opens a modal dialog with user-requested defaults and invokes onConfirm on OK', () => {
    const onConfirm = vi.fn();
    const dialog = openHangingAssistantDialog({
      artistName: 'Ada Lovelace',
      unhungPaintingCount: 5,
      t,
      onConfirm,
    });

    expect(dialog.getAttribute('closedby')).toBe('any');
    expect(dialog.getAttribute('aria-labelledby')).toBe('bo-assistant-title');
    expect(dialog.textContent).toContain('Ada Lovelace');
    expect(dialog.textContent).toContain('5');

    const maxPerWall = dialog.querySelector<HTMLInputElement>('input[name="maxArtworksPerWall"]')!;
    const maxPassage = dialog.querySelector<HTMLInputElement>('input[name="maxArtworksPerPassageWall"]')!;
    const maxSpacing = dialog.querySelector<HTMLInputElement>('input[name="maxSpacingMeters"]')!;
    const heightInput = dialog.querySelector<HTMLInputElement>('input[name="hangingHeightMeters"]')!;
    const alignSelect = dialog.querySelector<HTMLSelectElement>('select[name="verticalAlign"]')!;
    const clusterCb = dialog.querySelector<HTMLInputElement>('input[name="clusterByMedium"]')!;
    const clockwiseCb = dialog.querySelector<HTMLInputElement>('input[name="clockwise"]')!;

    expect(maxPerWall.value).toBe('2');
    expect(maxPassage.value).toBe('1');
    expect(maxSpacing.value).toBe('3');
    expect(heightInput.value).toBe('2.5');
    expect(alignSelect.value).toBe('top_line');
    expect(clusterCb.checked).toBe(true);
    expect(clockwiseCb.checked).toBe(true);

    // Changing vertical alignment updates height to matching sensible default
    alignSelect.value = 'eye_level';
    alignSelect.dispatchEvent(new Event('change'));
    expect(heightInput.value).toBe('1.55');

    // Switch back to top_line and confirm
    alignSelect.value = 'top_line';
    alignSelect.dispatchEvent(new Event('change'));
    expect(heightInput.value).toBe('2.5');

    const form = dialog.querySelector<HTMLFormElement>('.bo-assistant-form')!;
    const confirmBtn = dialog.querySelector<HTMLButtonElement>('[data-assistant-confirm]')!;
    const submitEvent = new Event('submit', { bubbles: true, cancelable: true }) as Event & {
      submitter?: HTMLButtonElement;
    };
    Object.defineProperty(submitEvent, 'submitter', { value: confirmBtn });
    form.dispatchEvent(submitEvent);

    dialog.returnValue = 'confirm';
    dialog.dispatchEvent(new Event('close'));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith(DEFAULT_AUTO_HANG_OPTIONS);
    expect(dialog.isConnected).toBe(false);
  });

  it('disables OK button when there are no unhung paintings', () => {
    const dialog = openHangingAssistantDialog({
      artistName: 'Ada Lovelace',
      unhungPaintingCount: 0,
      t,
      onConfirm: vi.fn(),
    });

    const confirmBtn = dialog.querySelector<HTMLButtonElement>('[data-assistant-confirm]')!;
    expect(confirmBtn.disabled).toBe(true);
    dialog.remove();
  });
});
