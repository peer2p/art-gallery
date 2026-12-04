// @vitest-environment jsdom
import { createTranslator } from '@art-gallery/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderExhibitionDirectory } from './ExhibitionDirectory.js';

describe('renderExhibitionDirectory with gallerist', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('renders gallerist logo, title, sanitized intro HTML, contact info, imprint footer, and homepage styling', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/public/exhibitions')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.endsWith('/api/public/gallerist')) {
        return new Response(
          JSON.stringify({
            id: '11111111-1111-4111-8111-111111111111',
            title: 'Galerie Meridian',
            subtitle: 'Modern & Contemporary Art',
            ownerName: 'Max Mustermann',
            introHtml: '<p>Curated <strong>3D</strong> exhibitions.</p><script>alert(1)</script>',
            logoUrl: '/api/assets/22222222-2222-4222-8222-222222222222/file',
            contactEmail: 'hello@meridian.test',
            contactPhone: '+49 30 123456',
            address: 'Torstrasse 10, Berlin',
            openingHours: 'Tue-Sat 11:00-18:00',
            website: 'https://meridian.test',
            imprintHtml: '<p>Galerie Meridian GmbH</p>',
            themeConfig: {
              primaryColor: '#1d4ed8',
              accentColor: '#b45309',
              backgroundColor: '#f1f5f9',
              surfaceColor: '#ffffff',
              textColor: '#0f172a',
              buttonColor: '#e2e8f0',
              buttonTextColor: '#0f172a',
              fontFamilyHeading: 'Georgia, serif',
              fontFamilyBody: 'system-ui, sans-serif',
              fontStylesheetUrl: null,
              borderRadiusPx: 12,
              logoAssetId: null,
              customCss: '',
            },
          }),
          { status: 200 },
        );
      }
      return new Response(null, { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);

    const container = document.createElement('div');
    await renderExhibitionDirectory(container, '', createTranslator('de'), () => {});

    expect(container.querySelector('h1')?.textContent).toBe('Galerie Meridian');
    expect(container.querySelector('.ag-dir-logo')?.getAttribute('src')).toContain('/api/assets/');
    expect(container.querySelector('.ag-gallerist-intro')?.innerHTML).toContain('<strong>3D</strong>');
    expect(container.querySelector('.ag-gallerist-intro')?.innerHTML).not.toContain('<script');
    expect(container.querySelector('.ag-gallerist-contact')?.textContent).toContain('hello@meridian.test');
    expect(container.querySelector('.ag-dir-footer')?.innerHTML).toContain('Galerie Meridian GmbH');
    expect(container.style.getPropertyValue('--ag-bg')).toBe('#f1f5f9');
    expect(container.style.getPropertyValue('--ag-primary')).toBe('#1d4ed8');
    expect(container.querySelector('.ag-empty-onboarding a')?.getAttribute('href')).toBe('/backoffice');
    expect(container.querySelector('.ag-onboarding-banner')).toBeNull();
  });

  it('shows a first-run setup banner directing to /backoffice when setupRequired is true', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/public/exhibitions')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.endsWith('/api/public/gallerist')) {
        return new Response(JSON.stringify(null), { status: 200 });
      }
      if (url.endsWith('/api/auth/providers')) {
        return new Response(JSON.stringify({ setupRequired: true }), { status: 200 });
      }
      return new Response(null, { status: 404 });
    });

    vi.stubGlobal('fetch', fetchMock);

    const container = document.createElement('div');
    await renderExhibitionDirectory(container, '', createTranslator('de'), () => {});

    const banner = container.querySelector('.ag-onboarding-banner');
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain('Ersteinrichtung');
    expect(banner?.querySelector('a')?.getAttribute('href')).toBe('/backoffice');
  });
});
