// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { bindAutoSlug, toSlug } from './slugSync.js';

describe('slugSync', () => {
  it('derives lowercase URL-safe slugs with German umlaut transliteration', () => {
    expect(toSlug('Frühlingsausstellung Öl & Größe')).toBe('fruehlingsausstellung-oel-groesse');
  });

  it('automatically updates slug while untouched and respects manual overrides', () => {
    const form = document.createElement('form');
    form.innerHTML = `
      <input name="title" value="" />
      <input name="slug" value="" />
    `;
    bindAutoSlug(form, 'title', 'slug');

    const titleInput = form.querySelector<HTMLInputElement>('input[name="title"]')!;
    const slugInput = form.querySelector<HTMLInputElement>('input[name="slug"]')!;

    titleInput.value = 'Summer Salon 2026';
    titleInput.dispatchEvent(new Event('input'));
    expect(slugInput.value).toBe('summer-salon-2026');

    // Manual override pauses auto-sync
    slugInput.value = 'custom-slug';
    slugInput.dispatchEvent(new Event('input'));
    titleInput.value = 'Winter Salon 2026';
    titleInput.dispatchEvent(new Event('input'));
    expect(slugInput.value).toBe('custom-slug');

    // Clearing the slug resumes auto-sync
    slugInput.value = '';
    slugInput.dispatchEvent(new Event('input'));
    titleInput.value = 'Autumn Salon';
    titleInput.dispatchEvent(new Event('input'));
    expect(slugInput.value).toBe('autumn-salon');
  });
});
