// @vitest-environment jsdom
import { createTranslator, type ExhibitionThemeConfig } from '@art-gallery/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ResolvedPlacement } from '../types.js';
import { RoomPreviewDialog } from './RoomPreviewDialog.js';

function makePlacement(): ResolvedPlacement {
  return {
    id: 'pl-room-1',
    exhibitionId: 'ex-1',
    artworkId: 'art-1',
    placementType: 'wall',
    position: { x: 0, y: 1.5, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scaleOverride: 1,
    surfaceMeshName: null,
    spotlightConfig: null,
    tourOrder: 1,
    curatorialNote: null,
    artwork: {
      id: 'art-1',
      artistId: 'artist-1',
      title: 'Abendlicht',
      slug: 'abendlicht',
      kind: 'painting',
      description: '',
      year: '2025',
      medium: 'Öl auf Leinwand',
      edition: null,
      tags: [],
      widthCm: 110,
      heightCm: 85,
      depthCm: 3,
      primaryAssetUrl: null,
      galleryAssetUrls: [],
      saleStatus: 'for_sale',
      priceCents: 190000,
      currency: 'EUR',
      showPrice: true,
      externalBuyUrl: null,
      inquiryEnabled: true,
      likesCount: 2,
    },
    artist: {
      id: 'artist-1',
      name: 'Elena Richter',
      slug: 'elena-richter',
      shortBio: '',
      bio: '',
      website: null,
      location: 'Berlin',
    },
    frame: null,
    pedestal: null,
  };
}

describe('RoomPreviewDialog', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('applies exhibition theme CSS variables and renders 2D staging & AR tabs in German', async () => {
    const theme: ExhibitionThemeConfig = {
      primaryColor: '#1d4ed8',
      accentColor: '#c2410c',
      backgroundColor: '#0f172a',
      surfaceColor: '#1e293b',
      textColor: '#f8fafc',
      buttonColor: '#334155',
      buttonTextColor: '#f8fafc',
      fontFamilyHeading: 'Georgia, serif',
      fontFamilyBody: 'system-ui, sans-serif',
      fontStylesheetUrl: null,
      borderRadiusPx: 10,
      logoAssetId: null,
      customCss: '',
    };

    const dialog = new RoomPreviewDialog('', createTranslator('de'), theme, 'herbst-2026');
    await dialog.open(makePlacement(), 'staging');

    const el = document.body.querySelector<HTMLDialogElement>('dialog.ag-room-dialog');
    expect(el).not.toBeNull();
    expect(el?.style.getPropertyValue('--ag-accent')).toBe('#c2410c');
    expect(el?.textContent).toContain('Abendlicht');
    expect(el?.textContent).toContain('110 × 85 cm');
    expect(el?.textContent).toContain('2D-Raum-Vorschau');
    expect(el?.textContent).toContain('Augmented Reality (AR)');

    const stagingPanel = el?.querySelector<HTMLElement>('[data-room-panel="staging"]');
    const arPanel = el?.querySelector<HTMLElement>('[data-room-panel="ar"]');
    expect(stagingPanel?.hidden).toBe(false);
    expect(arPanel?.hidden).toBe(true);

    // Switch to AR tab
    el?.querySelector<HTMLButtonElement>('[data-room-tab="ar"]')?.click();
    expect(stagingPanel?.hidden).toBe(true);
    expect(arPanel?.hidden).toBe(false);
    expect(arPanel?.textContent).toContain('AR auf dem Smartphone öffnen');
    expect(arPanel?.querySelector('[data-ar-download-usdz]')).not.toBeNull();
    expect(arPanel?.querySelector('.ag-ar-qr-box svg')).not.toBeNull();

    dialog.dispose();
    expect(document.body.querySelector('dialog.ag-room-dialog')).toBeNull();
  });

  it('can open directly on the AR tab (e.g. from ?view=ar deep links) and notifies onClose', async () => {
    const onClose = vi.fn();
    const dialog = new RoomPreviewDialog('', createTranslator('en'), undefined, 'autumn-2026', onClose);
    await dialog.open(makePlacement(), 'ar');

    const el = document.body.querySelector<HTMLDialogElement>('dialog.ag-room-dialog');
    const stagingPanel = el?.querySelector<HTMLElement>('[data-room-panel="staging"]');
    const arPanel = el?.querySelector<HTMLElement>('[data-room-panel="ar"]');
    expect(stagingPanel?.hidden).toBe(true);
    expect(arPanel?.hidden).toBe(false);
    expect(arPanel?.textContent).toContain('Place True-to-Scale in Your Space');

    // Switching to staging tab lazily initializes the staging panel
    el?.querySelector<HTMLButtonElement>('[data-room-tab="staging"]')?.click();
    expect(stagingPanel?.hidden).toBe(false);
    expect(arPanel?.hidden).toBe(true);

    el?.dispatchEvent(new Event('close'));
    expect(onClose).toHaveBeenCalledTimes(1);

    dialog.dispose();
  });
});
