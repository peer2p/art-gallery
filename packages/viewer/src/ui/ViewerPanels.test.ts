// @vitest-environment jsdom
import { createTranslator, type ExhibitionThemeConfig } from '@art-gallery/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ExhibitionPayload, ResolvedPlacement } from '../types.js';
import { ViewerPanels } from './ViewerPanels.js';

const THEME: ExhibitionThemeConfig = {
  primaryColor: '#111111',
  accentColor: '#b45309',
  backgroundColor: '#faf9f6',
  surfaceColor: '#ffffff',
  textColor: '#18181b',
  buttonColor: '#e4e4e7',
  buttonTextColor: '#18181b',
  fontFamilyHeading: 'Georgia, serif',
  fontFamilyBody: 'system-ui, sans-serif',
  fontStylesheetUrl: null,
  borderRadiusPx: 10,
  logoAssetId: null,
  customCss: '',
};

function makePlacement(
  id: string,
  title: string,
  artistName: string,
  options: { thumbnailUrl?: string | null; primaryAssetUrl?: string | null } = {},
): ResolvedPlacement {
  return {
    id,
    exhibitionId: 'ex-1',
    artworkId: `art-${id}`,
    surfaceMeshName: null,
    placementType: 'wall',
    position: { x: 0, y: 1.5, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scaleOverride: 1,
    spotlightConfig: null,
    tourOrder: null,
    curatorialNote: null,
    artwork: {
      id: `art-${id}`,
      artistId: `artist-${artistName}`,
      title,
      slug: id,
      kind: 'painting',
      description: '',
      year: '2025',
      medium: 'Oil on canvas',
      edition: null,
      tags: [],
      widthCm: 100,
      heightCm: 80,
      depthCm: 3,
      primaryAssetUrl: options.primaryAssetUrl ?? `/api/assets/${id}/file`,
      thumbnailUrl: options.thumbnailUrl === undefined ? `/api/assets/${id}/thumbnail` : options.thumbnailUrl,
      galleryAssetUrls: [],
      saleStatus: 'for_sale',
      priceCents: 100000,
      currency: 'EUR',
      showPrice: true,
      externalBuyUrl: null,
      inquiryEnabled: true,
      likesCount: 0,
    },
    artist: {
      id: `artist-${artistName}`,
      name: artistName,
      slug: artistName.toLowerCase().replace(/\s+/g, '-'),
      shortBio: '',
      bio: '',
      avatarUrl: null,
      website: null,
      location: null,
    },
    frame: null,
    pedestal: null,
  };
}

function makePayload(placements: ResolvedPlacement[]): ExhibitionPayload {
  return {
    exhibition: {
      id: 'ex-1',
      slug: 'light-and-form',
      title: 'Light & Form',
      subtitle: 'Contemporary Perspectives',
      description: 'An exploration of **color** and architectural light.',
      startsAt: '2026-03-01T00:00:00.000Z',
      endsAt: '2026-06-30T00:00:00.000Z',
      posterUrl: '/api/assets/poster-1/file',
      themeConfig: THEME,
      sceneConfig: {
        ambientAudioPlaylist: [],
        guidedTourEnabled: true,
        autostartTour: false,
        guidedTourSpeed: 1.2,
        guidedTourDwellSeconds: 5,
        tourOrderMode: 'room_clockwise',
        ambientAudioVolume: 0.35,
      },
    },
    gallery: {
      id: 'gal-1',
      name: 'Main Hall',
      slug: 'main-hall',
      modelType: 'procedural',
      proceduralConfig: null,
      modelAssetUrl: null,
      modelMetadata: {
        spawnPosition: { x: 0, y: 1.65, z: 4 },
        spawnRotationY: 0,
        floorMeshPrefix: 'floor',
        wallMeshPrefix: 'wall',
        colliderMeshPrefix: 'col',
      },
    },
    placements,
  };
}

describe('ViewerPanels', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('renders the About Exhibition panel with title, poster, markdown description, dates, and unique artists', () => {
    const placements = [
      makePlacement('p1', 'Dawn Study', 'Elena Rostova'),
      makePlacement('p2', 'Noon Horizon', 'Elena Rostova'),
      makePlacement('p3', 'Dusk Geometry', 'Marcus Vance'),
    ];
    const panels = new ViewerPanels({
      payload: makePayload(placements),
      sortedPlacements: placements,
      apiBase: 'https://cdn.example',
      locale: 'en',
      t: createTranslator('en'),
      onSelectWork: vi.fn(),
    });

    panels.openAbout();

    const aboutDlg = document.body.querySelector<HTMLDialogElement>('dialog.ag-panel-dialog--about');
    expect(aboutDlg).not.toBeNull();
    expect(aboutDlg?.getAttribute('closedby')).toBe('any');
    expect(aboutDlg?.hasAttribute('open')).toBe(true);
    expect(aboutDlg?.textContent).toContain('Light & Form');
    expect(aboutDlg?.textContent).toContain('Contemporary Perspectives');
    expect(aboutDlg?.textContent).toContain('3 Artworks');
    expect(aboutDlg?.querySelector('.ag-about-description strong')?.textContent).toBe('color');

    const poster = aboutDlg?.querySelector<HTMLImageElement>('img.ag-about-poster');
    expect(poster?.getAttribute('src')).toBe('https://cdn.example/api/assets/poster-1/file');

    const artistTags = Array.from(aboutDlg?.querySelectorAll('.ag-artist-tag') ?? []).map((el) => el.textContent);
    expect(artistTags).toEqual(['Elena Rostova', 'Marcus Vance']);

    panels.dispose();
    expect(document.body.querySelectorAll('dialog').length).toBe(0);
  });

  it('renders the Help & Controls panel with localized control cards', () => {
    const panels = new ViewerPanels({
      payload: makePayload([]),
      sortedPlacements: [],
      apiBase: '',
      locale: 'de',
      t: createTranslator('de'),
      onSelectWork: vi.fn(),
    });

    panels.openHelp();

    const helpDlg = document.body.querySelector<HTMLDialogElement>('dialog.ag-panel-dialog--help');
    expect(helpDlg).not.toBeNull();
    expect(helpDlg?.hasAttribute('open')).toBe(true);
    expect(helpDlg?.textContent).toContain('Navigation & Steuerung');
    expect(helpDlg?.querySelectorAll('.ag-help-card').length).toBe(6);
    expect(helpDlg?.querySelectorAll('.ag-keycaps kbd').length).toBe(4);
  });

  it('renders List of Works in tour order with lazy thumbnails and triggers onSelectWork on click', () => {
    const onSelectWork = vi.fn();
    const placements = [
      makePlacement('first', 'First Painting', 'Artist A', {
        thumbnailUrl: '/api/assets/first/thumbnail',
      }),
      makePlacement('second', 'Second Painting', 'Artist B', {
        thumbnailUrl: null,
        primaryAssetUrl: '/api/assets/second/file',
      }),
    ];

    const panels = new ViewerPanels({
      payload: makePayload(placements),
      sortedPlacements: placements,
      apiBase: '',
      locale: 'en',
      t: createTranslator('en'),
      onSelectWork,
    });

    panels.openWorksList(1);

    const worksDlg = document.body.querySelector<HTMLDialogElement>('dialog.ag-panel-dialog--drawer');
    expect(worksDlg).not.toBeNull();
    expect(worksDlg?.hasAttribute('open')).toBe(true);

    const rows = Array.from(worksDlg?.querySelectorAll<HTMLButtonElement>('[data-work-row]') ?? []);
    expect(rows.length).toBe(2);

    // Check order, stacked artist & title, and lazy thumbnail URLs
    expect(rows[0].querySelector('.ag-works-artist')?.textContent).toBe('Artist A');
    expect(rows[0].querySelector('.ag-works-title')?.textContent).toBe('First Painting');
    const firstImg = rows[0].querySelector<HTMLImageElement>('img');
    expect(firstImg?.getAttribute('src')).toBe('/api/assets/first/thumbnail');
    expect(firstImg?.getAttribute('loading')).toBe('lazy');
    expect(firstImg?.getAttribute('decoding')).toBe('async');

    // Second row falls back to primaryAssetUrl when thumbnailUrl is null, and is marked active
    const secondImg = rows[1].querySelector<HTMLImageElement>('img');
    expect(secondImg?.getAttribute('src')).toBe('/api/assets/second/file');
    expect(rows[1].classList.contains('is-active')).toBe(true);
    expect(rows[1].getAttribute('aria-current')).toBe('true');

    // Clicking first row invokes callback with placementId and tour index
    rows[0].click();
    expect(onSelectWork).toHaveBeenCalledTimes(1);
    expect(onSelectWork).toHaveBeenCalledWith('first', 0);
  });
});
