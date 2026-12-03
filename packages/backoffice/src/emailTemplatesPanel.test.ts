// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { applyMasterLayoutColors, extractMasterLayoutColors } from './emailTemplatesPanel.js';

const SAMPLE_MASTER_LAYOUT = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background-color:#f4f3ef;font-family:sans-serif;color:#1f2328;">
  <table role="presentation" width="100%" style="background-color:#f4f3ef;padding:32px 16px;">
    <tr><td align="center">
      <table role="presentation" width="600" style="background-color:#ffffff;">
        <tr><td style="background-color:{{accentColor}};padding:24px 32px;color:#ffffff;">{{galleryTitle}}</td></tr>
        <tr><td style="padding:32px;font-size:15px;color:#1f2328;">{{content}}</td></tr>
        <tr><td style="padding:20px 32px;background-color:#faf9f6;color:#6b7280;">Footer</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

describe('emailTemplatesPanel master layout color helpers', () => {
  it('extracts default colors and applies custom layout colors cleanly', () => {
    const initial = extractMasterLayoutColors(SAMPLE_MASTER_LAYOUT);
    expect(initial).toEqual({
      headerBg: '#1f2937',
      pageBg: '#f4f3ef',
      cardBg: '#ffffff',
      textColor: '#1f2328',
      footerBg: '#faf9f6',
    });

    const updated = applyMasterLayoutColors(SAMPLE_MASTER_LAYOUT, {
      headerBg: '#7c2d12',
      pageBg: '#111827',
      cardBg: '#1f2937',
      textColor: '#f9fafb',
      footerBg: '#0f172a',
    });

    const roundTrip = extractMasterLayoutColors(updated);
    expect(roundTrip).toEqual({
      headerBg: '#7c2d12',
      pageBg: '#111827',
      cardBg: '#1f2937',
      textColor: '#f9fafb',
      footerBg: '#0f172a',
    });
    expect(updated).toContain('{{content}}');
    expect(updated).toContain('{{galleryTitle}}');
  });
});
