// @vitest-environment jsdom
import { createTranslator } from '@art-gallery/shared';
import { describe, expect, it } from 'vitest';
import {
  bindArtworkFormControls,
  isArtworkSectionVisible,
  renderArtworkPreviewPlaceholder,
  renderArtworkThumbBadge,
  syncArtworkFormVisibility,
} from './artworkForm.js';

const t = createTranslator('en');

function createArtworkForm(initialKind: '' | 'painting' | 'sculpture'): HTMLFormElement {
  const form = document.createElement('form');
  form.innerHTML = `
    <select name="kind" required>
      <option value="" ${initialKind === '' ? 'selected' : ''} disabled>Select…</option>
      <option value="painting" ${initialKind === 'painting' ? 'selected' : ''}>Painting</option>
      <option value="sculpture" ${initialKind === 'sculpture' ? 'selected' : ''}>Sculpture</option>
    </select>
    <div data-artwork-for="any"><input name="title" /></div>
    <div data-artwork-for="painting"><select name="defaultFrameId"><option value="">None</option></select></div>
    <div data-artwork-for="painting"><input name="cornerRadiusMm" type="number" value="3" /></div>
    <div data-artwork-for="sculpture"><select name="defaultPedestalId"><option value="">None</option></select></div>
    <div data-artwork-for="any"><input name="assetFile" type="file" /></div>
    <fieldset data-artwork-for="painting">
      <select name="imageFormat">
        <option value="webp" selected>WebP</option>
        <option value="original">Original</option>
      </select>
      <select name="imageMaxDim"><option value="2048" selected>2048</option></select>
      <input name="imageQuality" type="number" value="90" />
    </fieldset>
    <button type="submit" data-artwork-for="any">Save</button>
  `;
  return form;
}

describe('artworkForm', () => {
  it('evaluates data-artwork-for visibility rules correctly', () => {
    expect(isArtworkSectionVisible('any', '')).toBe(false);
    expect(isArtworkSectionVisible('painting', '')).toBe(false);
    expect(isArtworkSectionVisible('any', 'painting')).toBe(true);
    expect(isArtworkSectionVisible('painting', 'painting')).toBe(true);
    expect(isArtworkSectionVisible('sculpture', 'painting')).toBe(false);
    expect(isArtworkSectionVisible('sculpture', 'sculpture')).toBe(true);
    expect(isArtworkSectionVisible('painting', 'sculpture')).toBe(false);
  });

  it('hides all conditional fields in create mode until a type is chosen', () => {
    const form = createArtworkForm('');
    bindArtworkFormControls(form);

    expect(form.querySelector<HTMLElement>('[data-artwork-for="any"]')?.hidden).toBe(true);
    expect(form.querySelector<HTMLInputElement>('input[name="title"]')?.disabled).toBe(true);
    expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')?.hidden).toBe(true);
  });

  it('shows painting-only fields and narrows file accept when painting is selected', () => {
    const form = createArtworkForm('');
    bindArtworkFormControls(form);

    const kindSelect = form.querySelector<HTMLSelectElement>('select[name="kind"]')!;
    kindSelect.value = 'painting';
    kindSelect.dispatchEvent(new Event('change'));

    expect(form.querySelector<HTMLInputElement>('input[name="title"]')?.disabled).toBe(false);
    expect(form.querySelector<HTMLSelectElement>('select[name="defaultFrameId"]')?.disabled).toBe(false);
    expect(form.querySelector<HTMLSelectElement>('select[name="defaultPedestalId"]')?.disabled).toBe(true);
    expect(form.querySelector<HTMLInputElement>('input[name="assetFile"]')?.getAttribute('accept')).toBe('image/*');
  });

  it('shows sculpture-only fields and hides painting fields when sculpture is selected', () => {
    const form = createArtworkForm('painting');
    syncArtworkFormVisibility(form);

    const kindSelect = form.querySelector<HTMLSelectElement>('select[name="kind"]')!;
    kindSelect.value = 'sculpture';
    syncArtworkFormVisibility(form);

    expect(form.querySelector<HTMLSelectElement>('select[name="defaultFrameId"]')?.disabled).toBe(true);
    expect(form.querySelector<HTMLInputElement>('input[name="cornerRadiusMm"]')?.disabled).toBe(true);
    expect(form.querySelector<HTMLSelectElement>('select[name="defaultPedestalId"]')?.disabled).toBe(false);
    expect(form.querySelector<HTMLInputElement>('input[name="assetFile"]')?.getAttribute('accept')).toBe('.glb,.gltf');
  });

  it('renders icon-equipped square preview badges and placeholders for sculptures and videos only', () => {
    const sculptureBadge = renderArtworkThumbBadge('sculpture', t);
    const videoBadge = renderArtworkThumbBadge('video', t);
    expect(sculptureBadge).toContain('bo-thumb-3d');
    expect(sculptureBadge).toContain('<svg');
    expect(sculptureBadge).toContain('title="3D Model (.glb)"');
    expect(sculptureBadge).toContain('>3D<');
    expect(videoBadge).toContain('bo-thumb-video');
    expect(videoBadge).toContain('<svg');
    expect(videoBadge).toContain('title="Video (.mp4 / .webm)"');
    expect(videoBadge).toContain('>Video<');
    expect(renderArtworkThumbBadge('painting', t)).toBeNull();

    const sculpturePlaceholder = renderArtworkPreviewPlaceholder('sculpture', t);
    const videoPlaceholder = renderArtworkPreviewPlaceholder('video', t);
    expect(sculpturePlaceholder).toContain('bo-preview-placeholder--3d');
    expect(sculpturePlaceholder).toContain('<svg');
    expect(sculpturePlaceholder).toContain('3D Model (.glb)');
    expect(videoPlaceholder).toContain('bo-preview-placeholder--video');
    expect(videoPlaceholder).toContain('<svg');
    expect(videoPlaceholder).toContain('Video (.mp4 / .webm)');
    expect(renderArtworkPreviewPlaceholder('painting', t)).toBeNull();
  });
});
