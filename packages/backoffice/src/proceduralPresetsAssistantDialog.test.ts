// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createTranslator, proceduralDecorationKindSchema } from '@art-gallery/shared';
import {
  buildMissingProceduralDecorationPayloads,
  getMissingProceduralDecorationKinds,
  openProceduralPresetsAssistantDialog,
  PROCEDURAL_DECORATION_LABEL_KEYS,
} from './proceduralPresetsAssistantDialog.js';

const tEn = createTranslator('en');
const tDe = createTranslator('de');

describe('proceduralPresetsAssistantDialog', () => {
  it('computes missing procedural kinds ignoring non-procedural decorations', () => {
    const allKinds = proceduralDecorationKindSchema.options;
    expect(getMissingProceduralDecorationKinds([])).toEqual(allKinds);

    const existing = [
      { type: 'procedural', proceduralKind: 'museum_bench' },
      { type: 'procedural', proceduralKind: 'olive_tree' },
      { type: 'gltf', proceduralKind: 'plant_pot' },
      { type: 'decal', proceduralKind: null },
    ];
    const missing = getMissingProceduralDecorationKinds(existing);
    expect(missing).toHaveLength(allKinds.length - 2);
    expect(missing).not.toContain('museum_bench');
    expect(missing).not.toContain('olive_tree');
    expect(missing).toContain('plant_pot');

    const allExisting = allKinds.map((kind) => ({ type: 'procedural', proceduralKind: kind }));
    expect(getMissingProceduralDecorationKinds(allExisting)).toEqual([]);
  });

  it('builds localized creation payloads using preset names and requested collidable flag', () => {
    const enPayloads = buildMissingProceduralDecorationPayloads(['olive_tree', 'stanchion_barrier'], true, tEn);
    expect(enPayloads).toEqual([
      {
        name: tEn(PROCEDURAL_DECORATION_LABEL_KEYS.olive_tree),
        type: 'procedural',
        proceduralKind: 'olive_tree',
        collidable: true,
      },
      {
        name: tEn(PROCEDURAL_DECORATION_LABEL_KEYS.stanchion_barrier),
        type: 'procedural',
        proceduralKind: 'stanchion_barrier',
        collidable: true,
      },
    ]);

    const dePayloads = buildMissingProceduralDecorationPayloads(['monstera_plant'], false, tDe);
    expect(dePayloads).toEqual([
      {
        name: tDe(PROCEDURAL_DECORATION_LABEL_KEYS.monstera_plant),
        type: 'procedural',
        proceduralKind: 'monstera_plant',
        collidable: false,
      },
    ]);
  });

  it('opens a modal dialog with only the collidable setting and creates all missing presets on confirm', async () => {
    const allKinds = proceduralDecorationKindSchema.options;
    const keepMissing = new Set(['olive_tree', 'snake_plant']);
    const existing = allKinds
      .filter((k) => !keepMissing.has(k))
      .map((k) => ({ type: 'procedural', proceduralKind: k }));

    const createDecoration = vi.fn().mockResolvedValue({ id: 'created' });
    const onCreated = vi.fn();

    const dialog = openProceduralPresetsAssistantDialog({
      existingDecorations: existing,
      t: tEn,
      createDecoration,
      onCreated,
    });

    expect(dialog.getAttribute('closedby')).toBe('any');
    expect(dialog.getAttribute('aria-labelledby')).toBe('bo-preset-assistant-title');
    expect(dialog.textContent).toContain('2 procedural presets');
    expect(dialog.textContent).toContain('Create 2 Decorations');
    expect(dialog.textContent).not.toContain('{count}');

    const listItems = Array.from(dialog.querySelectorAll('[data-preset-assistant-list] li')).map(
      (el) => el.textContent,
    );
    expect(listItems).toEqual([
      tEn(PROCEDURAL_DECORATION_LABEL_KEYS.olive_tree),
      tEn(PROCEDURAL_DECORATION_LABEL_KEYS.snake_plant),
    ]);

    // Only the single collidable checkbox is configurable
    const inputs = dialog.querySelectorAll('input, select, textarea');
    expect(inputs).toHaveLength(1);
    const collidableCb = inputs[0] as HTMLInputElement;
    expect(collidableCb.type).toBe('checkbox');
    expect(collidableCb.name).toBe('collidable');
    expect(collidableCb.checked).toBe(true);

    // Toggle collidable off and confirm
    collidableCb.checked = false;
    const form = dialog.querySelector<HTMLFormElement>('.bo-assistant-form')!;
    const confirmBtn = dialog.querySelector<HTMLButtonElement>('[data-preset-assistant-confirm]')!;
    expect(confirmBtn.disabled).toBe(false);

    const submitEvent = new Event('submit', { bubbles: true, cancelable: true });
    Object.defineProperty(submitEvent, 'submitter', { value: confirmBtn });
    form.dispatchEvent(submitEvent);

    await vi.waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith(2);
    });

    expect(createDecoration).toHaveBeenCalledTimes(2);
    expect(createDecoration).toHaveBeenNthCalledWith(1, {
      name: tEn(PROCEDURAL_DECORATION_LABEL_KEYS.olive_tree),
      type: 'procedural',
      proceduralKind: 'olive_tree',
      collidable: false,
    });
    expect(createDecoration).toHaveBeenNthCalledWith(2, {
      name: tEn(PROCEDURAL_DECORATION_LABEL_KEYS.snake_plant),
      type: 'procedural',
      proceduralKind: 'snake_plant',
      collidable: false,
    });
    expect(dialog.isConnected).toBe(false);
  });

  it('disables confirmation and hides settings when all procedural presets already exist', () => {
    const allExisting = proceduralDecorationKindSchema.options.map((k) => ({
      type: 'procedural',
      proceduralKind: k,
    }));

    const dialog = openProceduralPresetsAssistantDialog({
      existingDecorations: allExisting,
      t: tEn,
      createDecoration: vi.fn(),
      onCreated: vi.fn(),
    });

    const confirmBtn = dialog.querySelector<HTMLButtonElement>('[data-preset-assistant-confirm]')!;
    expect(confirmBtn.disabled).toBe(true);
    expect(dialog.querySelector('[data-preset-assistant-list]')).toBeNull();
    expect(dialog.querySelector('input[name="collidable"]')).toBeNull();
    expect(dialog.textContent).toContain(tEn('backoffice.decorations.presetAssistantAllExist'));
    dialog.remove();
  });
});
