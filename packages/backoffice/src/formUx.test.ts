// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  bindConditionalFieldGroups,
  enhanceFormAccessibility,
  syncConditionalFieldGroups,
} from './formUx.js';

describe('formUx', () => {
  it('links labels to controls via for/id and marks required fields without duplicating', () => {
    const form = document.createElement('form');
    form.innerHTML = `
      <div class="bo-field">
        <label>Title</label>
        <input name="title" required />
      </div>
      <div class="bo-field">
        <label>Optional note</label>
        <textarea name="note"></textarea>
      </div>
      <div class="bo-field">
        <label><input type="checkbox" name="active" /> Active</label>
      </div>
    `;

    enhanceFormAccessibility(form);
    // Calling twice must be idempotent
    enhanceFormAccessibility(form);

    const titleInput = form.querySelector<HTMLInputElement>('input[name="title"]')!;
    const titleLabel = titleInput.closest('.bo-field')!.querySelector('label')!;
    expect(titleInput.id).toMatch(/^bo-fld-\d+$/);
    expect(titleLabel.htmlFor).toBe(titleInput.id);
    expect(titleLabel.querySelectorAll('.bo-required-mark')).toHaveLength(1);
    expect(titleLabel.querySelector('.bo-required-mark')?.getAttribute('aria-hidden')).toBe('true');

    const noteTextarea = form.querySelector<HTMLTextAreaElement>('textarea[name="note"]')!;
    const noteLabel = noteTextarea.closest('.bo-field')!.querySelector('label')!;
    expect(noteLabel.htmlFor).toBe(noteTextarea.id);
    expect(noteLabel.querySelector('.bo-required-mark')).toBeNull();
  });

  it('toggles visual inactive state for dependent field groups without disabling inputs', () => {
    const form = document.createElement('form');
    form.innerHTML = `
      <label><input type="checkbox" name="corridorsBetweenRooms" /> Corridors</label>
      <div class="bo-field" data-depends-on="corridorsBetweenRooms">
        <label>Corridor width</label>
        <input name="corridorWidthMeters" type="number" value="3.6" />
      </div>
    `;

    bindConditionalFieldGroups(form);

    const checkbox = form.querySelector<HTMLInputElement>('input[name="corridorsBetweenRooms"]')!;
    const dependent = form.querySelector<HTMLElement>('[data-depends-on="corridorsBetweenRooms"]')!;
    const widthInput = form.querySelector<HTMLInputElement>('input[name="corridorWidthMeters"]')!;

    expect(dependent.classList.contains('bo-dependent--inactive')).toBe(true);
    expect(dependent.getAttribute('aria-disabled')).toBe('true');
    expect(widthInput.disabled).toBe(false);

    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change'));

    expect(dependent.classList.contains('bo-dependent--inactive')).toBe(false);
    expect(dependent.getAttribute('aria-disabled')).toBe('false');

    // Programmatic update (e.g. preset application) + sync
    checkbox.checked = false;
    syncConditionalFieldGroups(form);
    expect(dependent.classList.contains('bo-dependent--inactive')).toBe(true);

    // FormData still preserves the numeric value
    const fd = new FormData(form);
    expect(fd.get('corridorWidthMeters')).toBe('3.6');
  });
});
