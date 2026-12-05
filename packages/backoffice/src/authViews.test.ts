// @vitest-environment jsdom
import { createTranslator } from '@art-gallery/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderBackofficeAuthScreen } from './authViews.js';

describe('renderBackofficeAuthScreen branding', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('displays the gallery logo next to the login title when configured', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url === '/api/public/gallerist') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            title: 'Galerie Licht & Form',
            logoUrl: '/api/assets/logo-1/file',
          }),
        });
      }
      if (url === '/api/auth/providers') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            password: true,
            magicLink: true,
            google: false,
            oidc: false,
            oidcDisplayName: 'SSO',
            setupRequired: false,
          }),
        });
      }
      return Promise.resolve({ ok: false, json: async () => ({}) });
    });
    vi.stubGlobal('fetch', fetchMock);

    const root = document.createElement('div');
    document.body.appendChild(root);

    await renderBackofficeAuthScreen(root, createTranslator('de'), async () => {});

    const brand = root.querySelector('.bo-login-brand');
    const logo = brand?.querySelector<HTMLImageElement>('img.bo-login-logo');
    const heading = brand?.querySelector('h1');

    expect(brand).not.toBeNull();
    expect(logo).not.toBeNull();
    expect(logo?.getAttribute('src')).toBe('/api/assets/logo-1/file');
    expect(logo?.getAttribute('alt')).toBe('Galerie Licht & Form');
    expect(heading?.textContent).toContain('Backoffice');
  });
});
