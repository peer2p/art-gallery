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

  it('renders sanitized HTML for both artist shortBio and full bio on the detail modal', () => {
    const modal = new ArtworkModal('', 'de', createTranslator('de'));
    modal.open({
      id: 'pl-2',
      exhibitionId: 'ex-1',
      artworkId: 'art-2',
      surfaceMeshName: null,
      placementType: 'wall',
      position: { x: 0, y: 1.5, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scaleOverride: 1,
      spotlightConfig: null,
      tourOrder: 2,
      curatorialNote: null,
      artwork: {
        id: 'art-2',
        artistId: 'artist-2',
        title: 'Abendlicht',
        slug: 'abendlicht',
        workNumber: null,
        kind: 'painting',
        description: '',
        year: '2025',
        medium: 'Acryl',
        edition: null,
        editionSize: 1,
        tags: [],
        widthCm: 80,
        heightCm: 60,
        depthCm: 2,
        cornerRadiusMm: 2,
        canvasColor: '#ffffff',
        primaryAssetUrl: null,
        galleryAssetUrls: [],
        saleStatus: 'not_for_sale',
        priceCents: null,
        currency: 'EUR',
        showPrice: false,
        externalBuyUrl: null,
        inquiryEnabled: false,
        likesCount: 0,
      },
      artist: {
        id: 'artist-2',
        name: 'Elena Voss',
        slug: 'elena-voss',
        shortBio: '<p>Painter in <strong>Vienna</strong><script>alert(1)</script></p>',
        bio: '<h3>Artist Statement</h3><p onclick="evil()">Exploring <em>light</em> and space.</p>',
        avatarUrl: null,
        website: null,
        location: 'Vienna',
        externalLinks: [],
      },
      frame: null,
      pedestal: null,
    });

    const shortBioEl = document.body.querySelector('dialog.ag-dialog .ag-artist-short-bio');
    const bioEl = document.body.querySelector('dialog.ag-dialog .ag-artist-bio');

    expect(shortBioEl).not.toBeNull();
    expect(shortBioEl?.querySelector('strong')?.textContent).toBe('Vienna');
    expect(shortBioEl?.innerHTML).not.toContain('<script');

    expect(bioEl).not.toBeNull();
    expect(bioEl?.querySelector('h3')?.textContent).toBe('Artist Statement');
    expect(bioEl?.querySelector('em')?.textContent).toBe('light');
    expect(bioEl?.innerHTML).not.toContain('onclick');
  });

  it('renders sanitized HTML artwork descriptions and wraps legacy plain text in paragraphs', () => {
    const modal = new ArtworkModal('', 'de', createTranslator('de'));
    modal.open({
      id: 'pl-desc-html',
      exhibitionId: 'ex-1',
      artworkId: 'art-desc-html',
      surfaceMeshName: null,
      placementType: 'wall',
      position: { x: 0, y: 1.5, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scaleOverride: 1,
      spotlightConfig: null,
      tourOrder: 1,
      curatorialNote: null,
      artwork: {
        id: 'art-desc-html',
        artistId: 'artist-1',
        title: 'Lichtspiel',
        slug: 'lichtspiel',
        workNumber: null,
        kind: 'painting',
        description:
          '<h3>Komposition</h3><p onclick="evil()">Warme <strong>Goldtöne</strong> treffen auf <em>Indigo</em>.</p><script>alert(1)</script>',
        year: '2025',
        medium: 'Öl',
        edition: null,
        editionSize: 1,
        tags: [],
        widthCm: 100,
        heightCm: 80,
        depthCm: 3,
        primaryAssetUrl: null,
        galleryAssetUrls: [],
        saleStatus: 'not_for_sale',
        priceCents: null,
        currency: 'EUR',
        showPrice: false,
        externalBuyUrl: null,
        inquiryEnabled: false,
        likesCount: 0,
      },
      artist: null,
      frame: null,
      pedestal: null,
    });

    const descEl = document.body.querySelector('dialog.ag-dialog [data-artwork-description]');
    expect(descEl).not.toBeNull();
    expect(descEl?.querySelector('h3')?.textContent).toBe('Komposition');
    expect(descEl?.querySelector('strong')?.textContent).toBe('Goldtöne');
    expect(descEl?.querySelector('em')?.textContent).toBe('Indigo');
    expect(descEl?.innerHTML).not.toContain('<script');
    expect(descEl?.innerHTML).not.toContain('onclick');

    modal.open({
      id: 'pl-desc-plain',
      exhibitionId: 'ex-1',
      artworkId: 'art-desc-plain',
      surfaceMeshName: null,
      placementType: 'wall',
      position: { x: 0, y: 1.5, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scaleOverride: 1,
      spotlightConfig: null,
      tourOrder: 2,
      curatorialNote: null,
      artwork: {
        id: 'art-desc-plain',
        artistId: 'artist-1',
        title: 'Studie',
        slug: 'studie',
        workNumber: null,
        kind: 'painting',
        description: 'Erster Absatz.\n\nZweiter Absatz.',
        year: '2024',
        medium: 'Acryl',
        edition: null,
        editionSize: 1,
        tags: [],
        widthCm: 60,
        heightCm: 50,
        depthCm: 2,
        primaryAssetUrl: null,
        galleryAssetUrls: [],
        saleStatus: 'not_for_sale',
        priceCents: null,
        currency: 'EUR',
        showPrice: false,
        externalBuyUrl: null,
        inquiryEnabled: false,
        likesCount: 0,
      },
      artist: null,
      frame: null,
      pedestal: null,
    });

    const plainDescEl = document.body.querySelector('dialog.ag-dialog [data-artwork-description]');
    expect(plainDescEl?.querySelectorAll('p')).toHaveLength(2);
    expect(plainDescEl?.textContent).toContain('Erster Absatz.');
    expect(plainDescEl?.textContent).toContain('Zweiter Absatz.');
  });

  it('hides prices and external buy buttons in showcase mode while displaying non-commercial notice', () => {
    const modal = new ArtworkModal('', 'de', createTranslator('de'), undefined, {
      commerceMode: 'showcase',
      hidePrices: false,
      allowGeneralInquiries: false,
    });
    modal.open({
      id: 'pl-3',
      exhibitionId: 'ex-1',
      artworkId: 'art-3',
      surfaceMeshName: null,
      placementType: 'wall',
      position: { x: 0, y: 1.5, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scaleOverride: 1,
      spotlightConfig: null,
      tourOrder: 1,
      curatorialNote: null,
      artwork: {
        id: 'art-3',
        artistId: 'artist-1',
        title: 'Museum Loan',
        slug: 'museum-loan',
        workNumber: null,
        kind: 'painting',
        description: '',
        year: '2024',
        medium: 'Oil',
        edition: null,
        editionSize: 1,
        tags: [],
        widthCm: 100,
        heightCm: 80,
        depthCm: 3,
        primaryAssetUrl: null,
        galleryAssetUrls: [],
        saleStatus: 'for_sale',
        priceCents: 250000,
        currency: 'EUR',
        showPrice: true,
        externalBuyUrl: 'https://shop.example.com/item-3',
        inquiryEnabled: true,
        likesCount: 0,
      },
      artist: null,
      frame: null,
      pedestal: null,
    });

    const dialog = document.body.querySelector('dialog.ag-dialog')!;
    expect(dialog.querySelector('.ag-badge')).toBeNull();
    expect(dialog.textContent).not.toContain('2.500');
    expect(dialog.querySelector('a[href="https://shop.example.com/item-3"]')).toBeNull();
    expect(dialog.querySelector('[data-toggle-inquiry]')).toBeNull();
    expect(dialog.querySelector('.ag-commerce-hint')?.textContent).toContain('reinen Präsentation');
  });

  it('displays localized purchase modalities, shipping/pickup info, edition availability, and legal links', () => {
    const modal = new ArtworkModal('', 'de', createTranslator('de'), undefined, {
      commerceMode: 'inquiry',
      purchaseTermsOverride: {
        termsDe: 'Kauf auf Rechnung nach persönlicher Rücksprache.',
        termsEn: '',
        shippingNoteDe: '',
        shippingNoteEn: '',
        pickupInfoDe: 'Abholung ab 15.05. in der Galerie.',
        pickupInfoEn: '',
      },
      defaultPurchaseTerms: {
        termsDe: 'Standardbedingungen',
        termsEn: 'Default terms',
        shippingNoteDe: 'Versicherter Kunstversand weltweit.',
        shippingNoteEn: 'Insured worldwide shipping.',
        pickupInfoDe: '',
        pickupInfoEn: '',
      },
      termsUrl: 'https://gallery.example/agb',
      withdrawalPolicyUrl: 'https://gallery.example/widerruf',
    });

    modal.open({
      id: 'pl-4',
      exhibitionId: 'ex-1',
      artworkId: 'art-4',
      surfaceMeshName: null,
      placementType: 'wall',
      position: { x: 0, y: 1.5, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scaleOverride: 1,
      spotlightConfig: null,
      tourOrder: 1,
      curatorialNote: null,
      artwork: {
        id: 'art-4',
        artistId: 'artist-1',
        title: 'Print Edition',
        slug: 'print-edition',
        workNumber: null,
        kind: 'painting',
        description: '',
        year: '2026',
        medium: 'Fine Art Print',
        edition: 'Edition of 10',
        editionSize: 10,
        editionSoldCount: 3,
        tags: [],
        widthCm: 60,
        heightCm: 80,
        depthCm: 2,
        primaryAssetUrl: null,
        galleryAssetUrls: [],
        saleStatus: 'for_sale',
        priceCents: 35000,
        currency: 'EUR',
        showPrice: true,
        externalBuyUrl: null,
        inquiryEnabled: true,
        likesCount: 2,
      },
      artist: null,
      frame: null,
      pedestal: null,
    });

    const dialog = document.body.querySelector('dialog.ag-dialog')!;
    expect(dialog.textContent).toContain('Noch 7 von 10 verfügbar');
    expect(dialog.querySelector('.ag-commerce-hint')?.textContent).toContain('Unverbindliche Anfrage');
    expect(dialog.querySelector('.ag-purchase-terms')?.textContent).toContain('Kauf auf Rechnung');
    expect(dialog.querySelector('.ag-purchase-terms')?.textContent).toContain('Versicherter Kunstversand');
    expect(dialog.querySelector('.ag-purchase-terms')?.textContent).toContain('Abholung ab 15.05.');
    expect(dialog.querySelector('a[href="https://gallery.example/agb"]')).not.toBeNull();
    expect(dialog.querySelector('a[href="https://gallery.example/widerruf"]')).not.toBeNull();
  });

  it('appends UTM parameters to external shop buy links', () => {
    const modal = new ArtworkModal('', 'en', createTranslator('en'), undefined, {
      commerceMode: 'external',
      utmSource: 'gallery-3d',
      utmMedium: 'virtual-show',
      exhibitionSlug: 'winter-salon',
    });

    modal.open({
      id: 'pl-5',
      exhibitionId: 'ex-5',
      artworkId: 'art-5',
      surfaceMeshName: null,
      placementType: 'wall',
      position: { x: 0, y: 1.5, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scaleOverride: 1,
      spotlightConfig: null,
      tourOrder: 1,
      curatorialNote: null,
      artwork: {
        id: 'art-5',
        artistId: 'artist-1',
        title: 'Winter Study',
        slug: 'winter-study',
        workNumber: null,
        kind: 'painting',
        description: '',
        year: '2026',
        medium: 'Oil',
        edition: null,
        editionSize: 1,
        tags: [],
        widthCm: 80,
        heightCm: 60,
        depthCm: 3,
        primaryAssetUrl: null,
        galleryAssetUrls: [],
        saleStatus: 'for_sale',
        priceCents: 90000,
        currency: 'EUR',
        showPrice: true,
        externalBuyUrl: 'https://shop.example.com/product/winter-study',
        inquiryEnabled: false,
        likesCount: 0,
      },
      artist: null,
      frame: null,
      pedestal: null,
    });

    const link = document.body.querySelector<HTMLAnchorElement>('dialog.ag-dialog [data-external-buy]');
    expect(link).not.toBeNull();
    const url = new URL(link!.href);
    expect(url.searchParams.get('utm_source')).toBe('gallery-3d');
    expect(url.searchParams.get('utm_medium')).toBe('virtual-show');
    expect(url.searchParams.get('utm_campaign')).toBe('winter-salon');
    expect(url.searchParams.get('utm_content')).toBe('winter-study');
  });

  it('shows soft-reservation warning and enforces legal checkboxes for Stripe Direct Checkout', () => {
    const basePlacement = {
      id: 'pl-6',
      exhibitionId: 'ex-6',
      artworkId: 'art-6',
      surfaceMeshName: null,
      placementType: 'wall' as const,
      position: { x: 0, y: 1.5, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scaleOverride: 1,
      spotlightConfig: null,
      tourOrder: 1,
      curatorialNote: null,
      artist: null,
      frame: null,
      pedestal: null,
    };

    const modal = new ArtworkModal('', 'de', createTranslator('de'), undefined, {
      commerceMode: 'direct_stripe',
      stripeEnabled: true,
      defaultShippingCents: 3500,
      termsUrl: 'https://gallery.test/agb',
      withdrawalPolicyUrl: 'https://gallery.test/widerruf',
    });

    // Soft-reserved unique work shows warning alert and hides Buy button
    modal.open({
      ...basePlacement,
      artwork: {
        id: 'art-6',
        artistId: 'artist-1',
        title: 'Unique Canvas',
        slug: 'unique-canvas',
        workNumber: null,
        kind: 'painting',
        description: '',
        year: '2026',
        medium: 'Oil',
        edition: null,
        editionSize: 1,
        tags: [],
        widthCm: 80,
        heightCm: 60,
        depthCm: 3,
        primaryAssetUrl: null,
        galleryAssetUrls: [],
        saleStatus: 'for_sale',
        priceCents: 120000,
        currency: 'EUR',
        showPrice: true,
        externalBuyUrl: null,
        inquiryEnabled: true,
        directBuyEnabled: true,
        isSoftReserved: true,
        likesCount: 0,
      },
    });
    expect(document.body.querySelector('.ag-soft-reserved-alert')).not.toBeNull();
    expect(document.body.querySelector('[data-toggle-checkout]')).toBeNull();

    // Available work shows Buy button & validates legal checkboxes on submit
    modal.open({
      ...basePlacement,
      artwork: {
        id: 'art-6',
        artistId: 'artist-1',
        title: 'Unique Canvas',
        slug: 'unique-canvas',
        workNumber: null,
        kind: 'painting',
        description: '',
        year: '2026',
        medium: 'Oil',
        edition: null,
        editionSize: 1,
        tags: [],
        widthCm: 80,
        heightCm: 60,
        depthCm: 3,
        primaryAssetUrl: null,
        galleryAssetUrls: [],
        saleStatus: 'for_sale',
        priceCents: 120000,
        currency: 'EUR',
        showPrice: true,
        externalBuyUrl: null,
        inquiryEnabled: true,
        directBuyEnabled: true,
        isSoftReserved: false,
        likesCount: 0,
      },
    });

    const toggleBtn = document.body.querySelector<HTMLButtonElement>('[data-toggle-checkout]');
    expect(toggleBtn).not.toBeNull();
    toggleBtn!.click();

    const form = document.body.querySelector<HTMLFormElement>('.ag-checkout-form')!;
    expect(form.hidden).toBe(false);
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(form.querySelector('.ag-checkout-status')?.textContent).toContain('AGB');
  });

  it('renders a View in Your Room button that opens the RoomPreviewDialog', async () => {
    const modal = new ArtworkModal('', 'de', createTranslator('de'), undefined, {
      exhibitionSlug: 'spring-2026',
    });
    modal.open({
      id: 'pl-room-btn',
      exhibitionId: 'ex-1',
      artworkId: 'art-room',
      surfaceMeshName: null,
      placementType: 'wall',
      position: { x: 0, y: 1.5, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scaleOverride: 1,
      spotlightConfig: null,
      tourOrder: 1,
      curatorialNote: null,
      artist: null,
      frame: null,
      pedestal: null,
      artwork: {
        id: 'art-room',
        artistId: 'artist-1',
        title: 'Waldlichtung',
        slug: 'waldlichtung',
        workNumber: null,
        kind: 'painting',
        description: '',
        year: '2026',
        medium: 'Oil',
        edition: null,
        editionSize: 1,
        tags: [],
        widthCm: 90,
        heightCm: 70,
        depthCm: 3,
        primaryAssetUrl: null,
        galleryAssetUrls: [],
        saleStatus: 'for_sale',
        priceCents: 110000,
        currency: 'EUR',
        showPrice: true,
        externalBuyUrl: null,
        inquiryEnabled: true,
        likesCount: 0,
      },
    });

    const roomBtn = document.body.querySelector<HTMLButtonElement>('[data-view-in-room]');
    expect(roomBtn).not.toBeNull();
    expect(roomBtn?.textContent).toContain('In deinem Raum ansehen');

    // Initial focus should land on the modal title (not on the Share icon button)
    const modalTitle = document.body.querySelector<HTMLElement>('#ag-modal-title');
    const shareBtn = document.body.querySelector<HTMLButtonElement>('[data-share-artwork]');
    expect(modalTitle?.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(modalTitle);
    expect(document.activeElement).not.toBe(shareBtn);

    roomBtn!.click();
    await new Promise((resolve) => setTimeout(resolve, 30));

    const roomDialog = document.body.querySelector<HTMLDialogElement>('dialog.ag-room-dialog');
    expect(roomDialog).not.toBeNull();
    expect(roomDialog?.textContent).toContain('Waldlichtung');
    modal.dispose();
  });
});
