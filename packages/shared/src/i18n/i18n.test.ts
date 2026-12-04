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

  it('provides descriptive navigation tooltips distinct from labels in both en and de', () => {
    const pairs: Array<[keyof typeof DICTIONARIES.en, keyof typeof DICTIONARIES.en]> = [
      ['backoffice.nav.dashboard', 'backoffice.navTooltip.dashboard'],
      ['backoffice.nav.gallerists', 'backoffice.navTooltip.gallerists'],
      ['backoffice.nav.exhibitions', 'backoffice.navTooltip.exhibitions'],
      ['backoffice.nav.galleries', 'backoffice.navTooltip.galleries'],
      ['backoffice.nav.artists', 'backoffice.navTooltip.artists'],
      ['backoffice.nav.artworks', 'backoffice.navTooltip.artworks'],
      ['backoffice.nav.frames', 'backoffice.navTooltip.frames'],
      ['backoffice.nav.pedestals', 'backoffice.navTooltip.pedestals'],
      ['backoffice.nav.decorations', 'backoffice.navTooltip.decorations'],
      ['backoffice.nav.textures', 'backoffice.navTooltip.textures'],
      ['backoffice.nav.inquiries', 'backoffice.navTooltip.inquiries'],
      ['backoffice.nav.sales', 'backoffice.navTooltip.sales'],
      ['backoffice.nav.subscribers', 'backoffice.navTooltip.subscribers'],
      ['backoffice.nav.users', 'backoffice.navTooltip.users'],
      ['backoffice.nav.emailTemplates', 'backoffice.navTooltip.emailTemplates'],
      ['backoffice.nav.settings', 'backoffice.navTooltip.settings'],
      ['backoffice.openArtistPortal', 'backoffice.navTooltip.openArtistPortal'],
      ['backoffice.openGallery', 'backoffice.navTooltip.openGallery'],
      ['backoffice.logout', 'backoffice.navTooltip.logout'],
      ['artist.nav.dashboard', 'artist.navTooltip.dashboard'],
      ['artist.nav.artworks', 'artist.navTooltip.artworks'],
      ['artist.nav.sales', 'artist.navTooltip.sales'],
      ['artist.nav.profile', 'artist.navTooltip.profile'],
      ['artist.nav.logout', 'artist.navTooltip.logout'],
    ];

    for (const locale of ['en', 'de'] as const) {
      const dict = DICTIONARIES[locale];
      for (const [labelKey, tooltipKey] of pairs) {
        const label = dict[labelKey].trim();
        const tooltip = dict[tooltipKey].trim();
        expect(tooltip.length).toBeGreaterThan(label.length);
        expect(tooltip).not.toBe(label);
      }
    }
  });

  it('uses "Backoffice" as backoffice.title and "3D Art Gallery" as common.appName in both locales', () => {
    for (const locale of ['en', 'de'] as const) {
      expect(DICTIONARIES[locale]['backoffice.title']).toBe('Backoffice');
      expect(DICTIONARIES[locale]['common.appName']).toBe('3D Art Gallery');
    }
  });
});
