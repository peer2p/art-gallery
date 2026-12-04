// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createTranslator, evaluateArtworkUploadQuality } from '@art-gallery/shared';
import { ARTIST_NAV_ITEMS, formatUploadDiagnosticMessages } from './main.js';
import { ARTIST_SECTION_IDS } from './router.js';

describe('Artist Portal navigation tooltips', () => {
  it('defines a descriptive tooltip for every Artist Portal navigation section in en and de', () => {
    expect(ARTIST_NAV_ITEMS.map((item) => item.id)).toEqual([...ARTIST_SECTION_IDS]);

    for (const locale of ['en', 'de'] as const) {
      const t = createTranslator(locale);
      for (const item of ARTIST_NAV_ITEMS) {
        const label = t(item.labelKey);
        const tooltip = t(item.tooltipKey);
        expect(tooltip.length).toBeGreaterThan(label.length);
        expect(tooltip).not.toBe(label);
      }
    }
  });
});

describe('Artist Portal upload diagnostic messages', () => {
  it('formats localized OK message when upload quality has no warnings', () => {
    const t = createTranslator('en');
    const diag = evaluateArtworkUploadQuality({ widthPx: 2000, heightPx: 1500, widthCm: 80, heightCm: 60 });
    const msgs = formatUploadDiagnosticMessages(diag, t);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].level).toBe('ok');
    expect(msgs[0].text).toContain('2000×1500');
  });

  it('formats German warning messages for low resolution and aspect ratio mismatch', () => {
    const t = createTranslator('de');
    const diag = evaluateArtworkUploadQuality({ widthPx: 500, heightPx: 300, widthCm: 100, heightCm: 100 });
    const msgs = formatUploadDiagnosticMessages(diag, t);
    expect(msgs).toHaveLength(2);
    expect(msgs.every((m) => m.level === 'warn')).toBe(true);
    expect(msgs[0].text).toContain('Geringe Auflösung');
    expect(msgs[1].text).toContain('Seitenverhältnis weicht ab');
  });
});
