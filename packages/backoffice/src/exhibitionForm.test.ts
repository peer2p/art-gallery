// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createTranslator } from '@art-gallery/shared';
import {
  EXHIBITION_SUBTITLE_MAX_LENGTH,
  extractExhibitionSubtitleFromFormData,
  renderExhibitionSubtitleField,
} from './exhibitionForm.js';

describe('exhibitionForm', () => {
  it('renders the exhibition subtitle input with translated label, max length, and escaped value', () => {
    const tDe = createTranslator('de');
    const html = renderExhibitionSubtitleField('Contemporary "Art" & <Sculpture>', tDe);

    const form = document.createElement('form');
    form.innerHTML = html;

    const label = form.querySelector('label');
    const input = form.querySelector<HTMLInputElement>('input[name="subtitle"]');
    expect(label?.textContent).toBe('Untertitel');
    expect(input).not.toBeNull();
    expect(input?.maxLength).toBe(EXHIBITION_SUBTITLE_MAX_LENGTH);
    expect(input?.value).toBe('Contemporary "Art" & <Sculpture>');
  });

  it('renders an empty subtitle input when subtitle is missing or null', () => {
    const tEn = createTranslator('en');
    const form = document.createElement('form');
    form.innerHTML = renderExhibitionSubtitleField(null, tEn);

    const label = form.querySelector('label');
    const input = form.querySelector<HTMLInputElement>('input[name="subtitle"]');
    expect(label?.textContent).toBe('Subtitle');
    expect(input?.value).toBe('');
  });

  it('extracts and trims the exhibition subtitle from FormData, allowing empty values to clear it', () => {
    const form = document.createElement('form');
    form.innerHTML = renderExhibitionSubtitleField('  Summer Highlights  ', createTranslator('en'));
    expect(extractExhibitionSubtitleFromFormData(new FormData(form))).toBe('Summer Highlights');

    const input = form.querySelector<HTMLInputElement>('input[name="subtitle"]')!;
    input.value = '   ';
    expect(extractExhibitionSubtitleFromFormData(new FormData(form))).toBe('');
  });
});
