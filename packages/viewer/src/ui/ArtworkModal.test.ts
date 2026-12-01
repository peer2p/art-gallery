// @vitest-environment jsdom
import { createTranslator, type ExhibitionThemeConfig } from '@art-gallery/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { ArtworkModal } from './ArtworkModal.js';

describe('ArtworkModal theming', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('applies exhibition theme CSS variables to both modal dialogs on document.body', () => {
    const theme: ExhibitionThemeConfig = {
      primaryColor: '#2563eb',
      accentColor: '#d97706',
      backgroundColor: '#111827',
      surfaceColor: '#1f2937',
      textColor: '#f9fafb',
      buttonColor: '#374151',
      buttonTextColor: '#e5e7eb',
      fontFamilyHeading: 'Georgia, serif',
      fontFamilyBody: 'system-ui, sans-serif',
      fontStylesheetUrl: null,
      borderRadiusPx: 12,
      logoAssetId: null,
      customCss: '',
    };

    new ArtworkModal('', 'en', createTranslator('en'), theme);

    const dialog = document.body.querySelector('dialog.ag-dialog') as HTMLDialogElement | null;
    const iframeDialog = document.body.querySelector('dialog.ag-iframe-dialog') as HTMLDialogElement | null;

    expect(dialog).not.toBeNull();
    expect(iframeDialog).not.toBeNull();
    expect(dialog?.style.getPropertyValue('--ag-primary')).toBe('#2563eb');
    expect(dialog?.style.getPropertyValue('--ag-surface')).toBe('#1f2937');
    expect(dialog?.style.getPropertyValue('--ag-btn-bg')).toBe('#374151');
    expect(dialog?.style.getPropertyValue('--ag-btn-text')).toBe('#e5e7eb');
    expect(iframeDialog?.style.getPropertyValue('--ag-surface')).toBe('#1f2937');
    expect(iframeDialog?.style.getPropertyValue('--ag-btn-bg')).toBe('#374151');
  });

  it('renders artwork creation date (year) in the detail metadata list', () => {
    const modal = new ArtworkModal('', 'de', createTranslator('de'));
    modal.open({
      id: 'pl-1',
      exhibitionId: 'ex-1',
      artworkId: 'art-1',
      surfaceMeshName: null,
      placementType: 'wall',
      position: { x: 0, y: 1.5, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scaleOverride: 1,
      spotlightConfig: null,
      tourOrder: 1,
      curatorialNote: null,
      artwork: {
        id: 'art-1',
        artistId: 'artist-1',
        title: 'Morgenlicht',
        slug: 'morgenlicht',
        workNumber: 'W-01',
        kind: 'painting',
        description: '',
        year: '2022–2024',
        medium: 'Öl auf Leinwand',
        edition: null,
        editionSize: 1,
        tags: [],
        widthCm: 100,
        heightCm: 80,
        depthCm: 3,
        cornerRadiusMm: 3,
        canvasColor: '#e6e2d8',
        primaryAssetUrl: null,
        galleryAssetUrls: [],
        saleStatus: 'for_sale',
        priceCents: 120000,
        currency: 'EUR',
        showPrice: true,
        externalBuyUrl: null,
        inquiryEnabled: true,
        likesCount: 0,
      },
      artist: {
        id: 'artist-1',
        name: 'Clara Monet',
        slug: 'clara-monet',
        shortBio: '',
        bio: '',
        avatarUrl: null,
        website: null,
        location: null,
        externalLinks: [],
      },
      frame: null,
      pedestal: null,
    });

    const metaList = document.body.querySelector('dialog.ag-dialog .ag-meta-list');
    expect(metaList?.textContent).toContain('Entstehungsdatum');
    expect(metaList?.textContent).toContain('2022–2024');
  });
});
