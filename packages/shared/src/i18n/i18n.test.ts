import { describe, expect, it } from 'vitest';
import { createTranslator, DICTIONARIES, resolveLocale } from './index.js';

describe('@art-gallery/shared i18n', () => {
  it('resolves German locales to de', () => {
    expect(resolveLocale('de')).toBe('de');
    expect(resolveLocale('de-AT')).toBe('de');
    expect(resolveLocale('de-CH, en;q=0.8')).toBe('de');
    expect(resolveLocale(['fr-FR', 'de-DE'])).toBe('de');
  });

  it('resolves English and unsupported locales to en', () => {
    expect(resolveLocale('en-US')).toBe('en');
    expect(resolveLocale('fr-FR')).toBe('en');
    expect(resolveLocale('ja, zh;q=0.9')).toBe('en');
    expect(resolveLocale(undefined)).toBe('en');
    expect(resolveLocale('')).toBe('en');
  });

  it('interpolates parameters in both en and de', () => {
    const tEn = createTranslator('en');
    const tDe = createTranslator('de');

    expect(tEn('viewer.inquiryHeading', { title: 'Horizon IV' })).toBe('Inquiry about “Horizon IV”');
    expect(tDe('viewer.inquiryHeading', { title: 'Horizont IV' })).toBe('Anfrage zu „Horizont IV“');
  });

  it('keeps complete key parity between en and de dictionaries', () => {
    const enKeys = Object.keys(DICTIONARIES.en).sort();
    const deKeys = Object.keys(DICTIONARIES.de).sort();
    expect(deKeys).toEqual(enKeys);
  });
});
