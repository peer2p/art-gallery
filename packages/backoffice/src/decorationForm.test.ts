// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  bindDecorationFormControls,
  isDecorationSectionVisible,
  syncDecorationFormVisibility,
} from './decorationForm.js';

function createDecorationFormDom(mode: 'create' | 'edit', initialType: string): HTMLFormElement {
  const form = document.createElement('form');
  form.dataset.decMode = mode;
  form.innerHTML = `
    <select name="type" required>
      ${mode === 'create' ? `<option value="" ${initialType === '' ? 'selected' : ''}>Select source…</option>` : ''}
      <option value="gltf" ${initialType === 'gltf' ? 'selected' : ''}>GLTF</option>
      <option value="procedural" ${initialType === 'procedural' ? 'selected' : ''}>Procedural</option>
      <option value="decal" ${initialType === 'decal' ? 'selected' : ''}>Decal</option>
    </select>
    <div data-dec-for="any">
      <input name="name" required value="" />
      <div data-dec-for="procedural">
        <select name="proceduralKind"><option value="museum_bench">Bench</option></select>
      </div>
      <div data-dec-for="gltf">
        <input name="modelFile" type="file" />
      </div>
      <div data-dec-for="gltf procedural">
        <input name="scale" type="number" required value="1" />
        <input name="alignX" type="number" required value="0.5" />
      </div>
      <div data-dec-for="decal">
        <select name="textureAssetId"><option value="">None</option></select>
        <input name="decalWidthMeters" type="number" value="1.2" />
      </div>
      <input name="rotationYDeg" type="number" value="0" />
      <input name="collidable" type="checkbox" ${initialType !== 'decal' ? 'checked' : ''} />
      <button type="submit">Save</button>
    </div>
  `;
  return form;
}

describe('decorationForm', () => {
  it('evaluates visibility rules accurately for all source types', () => {
    expect(isDecorationSectionVisible('any', '')).toBe(false);
    expect(isDecorationSectionVisible('gltf', '')).toBe(false);
    expect(isDecorationSectionVisible('any', 'gltf')).toBe(true);
    expect(isDecorationSectionVisible('gltf procedural', 'procedural')).toBe(true);
    expect(isDecorationSectionVisible('gltf procedural', 'decal')).toBe(false);
    expect(isDecorationSectionVisible('decal', 'decal')).toBe(true);
  });

  it('hides all detail fields in create mode until a source type is selected', () => {
    const form = createDecorationFormDom('create', '');
    bindDecorationFormControls(form);

    const body = form.querySelector<HTMLElement>('[data-dec-for="any"]')!;
    const nameInput = form.querySelector<HTMLInputElement>('input[name="name"]')!;
    const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;

    expect(body.hidden).toBe(true);
    expect(nameInput.disabled).toBe(true);
    expect(submitBtn.disabled).toBe(true);
  });

  it('reveals only relevant fields when switching source type in create mode', () => {
    const form = createDecorationFormDom('create', '');
    bindDecorationFormControls(form);

    const typeSelect = form.querySelector<HTMLSelectElement>('select[name="type"]')!;
    const body = form.querySelector<HTMLElement>('[data-dec-for="any"]')!;
    const procBlock = form.querySelector<HTMLElement>('[data-dec-for="procedural"]')!;
    const gltfBlock = form.querySelector<HTMLElement>('[data-dec-for="gltf"]')!;
    const model3dBlock = form.querySelector<HTMLElement>('[data-dec-for="gltf procedural"]')!;
    const decalBlock = form.querySelector<HTMLElement>('[data-dec-for="decal"]')!;
    const collidable = form.querySelector<HTMLInputElement>('input[name="collidable"]')!;
    const scaleInput = form.querySelector<HTMLInputElement>('input[name="scale"]')!;

    // Select procedural
    typeSelect.value = 'procedural';
    typeSelect.dispatchEvent(new Event('change'));
    expect(body.hidden).toBe(false);
    expect(procBlock.hidden).toBe(false);
    expect(gltfBlock.hidden).toBe(true);
    expect(model3dBlock.hidden).toBe(false);
    expect(decalBlock.hidden).toBe(true);
    expect(scaleInput.disabled).toBe(false);
    expect(collidable.checked).toBe(true);

    // Switch to decal
    typeSelect.value = 'decal';
    typeSelect.dispatchEvent(new Event('change'));
    expect(procBlock.hidden).toBe(true);
    expect(gltfBlock.hidden).toBe(true);
    expect(model3dBlock.hidden).toBe(true);
    expect(decalBlock.hidden).toBe(false);
    expect(scaleInput.disabled).toBe(true);
    expect(collidable.checked).toBe(false);

    // Switch to gltf
    typeSelect.value = 'gltf';
    typeSelect.dispatchEvent(new Event('change'));
    expect(procBlock.hidden).toBe(true);
    expect(gltfBlock.hidden).toBe(false);
    expect(model3dBlock.hidden).toBe(false);
    expect(decalBlock.hidden).toBe(true);
    expect(scaleInput.disabled).toBe(false);
    expect(collidable.checked).toBe(true);
  });

  it('shows only the matching fields immediately in edit mode and preserves collidable', () => {
    const form = createDecorationFormDom('edit', 'decal');
    const collidable = form.querySelector<HTMLInputElement>('input[name="collidable"]')!;
    collidable.checked = true;
    bindDecorationFormControls(form);

    expect(syncDecorationFormVisibility(form)).toBe('decal');
    expect(form.querySelector<HTMLElement>('[data-dec-for="any"]')!.hidden).toBe(false);
    expect(form.querySelector<HTMLElement>('[data-dec-for="decal"]')!.hidden).toBe(false);
    expect(form.querySelector<HTMLElement>('[data-dec-for="gltf"]')!.hidden).toBe(true);
    expect(form.querySelector<HTMLElement>('[data-dec-for="procedural"]')!.hidden).toBe(true);
    expect(form.querySelector<HTMLElement>('[data-dec-for="gltf procedural"]')!.hidden).toBe(true);
    expect(collidable.checked).toBe(true);
  });
});
