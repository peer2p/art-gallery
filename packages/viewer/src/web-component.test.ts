// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExhibitionPayload } from './types.js';

const engineMock = {
  loadExhibition: vi.fn().mockResolvedValue(undefined),
  prepareEntryIntro: vi.fn(),
  playEntryIntro: vi.fn().mockReturnValue(true),
  waitUntilReady: vi.fn().mockResolvedValue(undefined),
  getSortedTourPlacements: vi.fn().mockReturnValue([]),
  startGuidedTour: vi.fn().mockReturnValue(true),
  toggleGuidedTour: vi.fn(),
  pauseGuidedTour: vi.fn(),
  focusPlacement: vi.fn(),
  resetToStart: vi.fn(),
  enableVR: vi.fn().mockResolvedValue(false),
  dispose: vi.fn(),
};

vi.mock('./scene/GalleryEngine.js', () => ({
  GalleryEngine: vi.fn(() => engineMock),
}));

vi.mock('./scene/vrSupport.js', () => ({
  isVrSupported: vi.fn().mockResolvedValue(false),
}));

import { GalleryEngine } from './scene/GalleryEngine.js';
import { registerArtGalleryElement } from './web-component.js';

function makePayload(overrides?: {
  autostartTour?: boolean;
  guidedTourSpeed?: number;
  withPlacement?: boolean;
}): ExhibitionPayload {
  const withPlacement = overrides?.withPlacement ?? true;
  return {
    exhibition: {
      id: 'ex-1',
      slug: 'autostart-test',
      title: 'Autostart Test',
      subtitle: '',
      description: '',
      startsAt: null,
      endsAt: null,
      posterUrl: null,
      themeConfig: {
        primaryColor: '#111111',
        accentColor: '#b45309',
        backgroundColor: '#f4f4f5',
        surfaceColor: '#ffffff',
        textColor: '#18181b',
        buttonColor: '#e4e4e7',
        buttonTextColor: '#18181b',
        fontFamilyHeading: 'Georgia, serif',
        fontFamilyBody: 'system-ui, sans-serif',
        borderRadiusPx: 8,
        customCss: '',
      },
      sceneConfig: {
        ambientAudioPlaylist: [],
        ambientAudioVolume: 0.35,
        guidedTourEnabled: (overrides?.guidedTourSpeed ?? 1.2) > 0,
        autostartTour: overrides?.autostartTour ?? false,
        guidedTourSpeed: overrides?.guidedTourSpeed ?? 1.2,
        guidedTourDwellSeconds: 5,
        tourOrderMode: 'room_clockwise',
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
        spawnRotationY: Math.PI,
        wallMeshPrefix: 'wall_',
        floorMeshPrefix: 'floor_',
        colliderMeshPrefix: 'collider_',
      },
    },
    placements: withPlacement
      ? [
          {
            id: 'pl-1',
            exhibitionId: 'ex-1',
            artworkId: 'art-1',
            placementType: 'wall',
            position: { x: 0, y: 1.5, z: -2 },
            rotation: { x: 0, y: 0, z: 0 },
            scaleOverride: 1,
            surfaceMeshName: null,
            spotlightConfig: null,
            tourOrder: 1,
            curatorialNote: null,
            artwork: {
              id: 'art-1',
              artistId: 'artist-1',
              title: 'Work One',
              slug: 'work-one',
              kind: 'painting',
              description: '',
              year: '2026',
              medium: 'Oil',
              edition: null,
              tags: [],
              widthCm: 100,
              heightCm: 80,
              depthCm: 3,
              primaryAssetUrl: null,
              galleryAssetUrls: [],
              saleStatus: 'for_sale',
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
          },
        ]
      : [],
  };
}

function mockMatchMedia(reducedMotion: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: reducedMotion && query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('ArtGalleryElement autostartTour', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    registerArtGalleryElement();
    mockMatchMedia(false);
  });

  afterEach(() => {
    document.body.innerHTML = '';
    window.history.replaceState({}, '', '/');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function mountWithPayload(payload: ExhibitionPayload): Promise<HTMLElement> {
    engineMock.getSortedTourPlacements.mockReturnValue(payload.placements);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => payload,
      }),
    );

    const el = document.createElement('art-gallery');
    el.setAttribute('exhibition', payload.exhibition.slug);
    el.setAttribute('locale', 'en');
    document.body.appendChild(el);

    await vi.advanceTimersByTimeAsync(1500);
    return el;
  }

  it('starts the guided tour immediately upon entering when autostartTour is true', async () => {
    await mountWithPayload(makePayload({ autostartTour: true }));

    expect(engineMock.prepareEntryIntro).not.toHaveBeenCalled();
    expect(engineMock.playEntryIntro).not.toHaveBeenCalled();
    expect(engineMock.startGuidedTour).toHaveBeenCalledTimes(1);
  });

  it('plays the entry intro and does not autostart the tour when autostartTour is false', async () => {
    await mountWithPayload(makePayload({ autostartTour: false }));

    expect(engineMock.prepareEntryIntro).toHaveBeenCalledTimes(1);
    expect(engineMock.playEntryIntro).toHaveBeenCalledTimes(1);
    expect(engineMock.startGuidedTour).not.toHaveBeenCalled();
  });

  it('does not autostart the tour when guided tour is disabled (speed 0)', async () => {
    await mountWithPayload(makePayload({ autostartTour: true, guidedTourSpeed: 0 }));

    expect(engineMock.startGuidedTour).not.toHaveBeenCalled();
    expect(engineMock.playEntryIntro).toHaveBeenCalledTimes(1);
  });

  it('still autostarts the tour immediately when reduced motion is preferred', async () => {
    mockMatchMedia(true);
    await mountWithPayload(makePayload({ autostartTour: true }));

    expect(engineMock.prepareEntryIntro).not.toHaveBeenCalled();
    expect(engineMock.playEntryIntro).not.toHaveBeenCalled();
    expect(engineMock.startGuidedTour).toHaveBeenCalledTimes(1);
  });

  it('opens lightweight AR view without booting GalleryEngine on ?artwork=...&view=ar deep links', async () => {
    window.history.replaceState({}, '', '/autostart-test?artwork=work-one&view=ar');
    const el = await mountWithPayload(makePayload());

    expect(GalleryEngine).not.toHaveBeenCalled();
    expect(el.querySelector('[data-ar-landing]')).not.toBeNull();
    const roomDialog = document.body.querySelector<HTMLDialogElement>('dialog.ag-room-dialog');
    expect(roomDialog).not.toBeNull();
    expect(roomDialog?.querySelector<HTMLElement>('[data-room-panel="ar"]')?.hidden).toBe(false);
    expect(roomDialog?.querySelector<HTMLElement>('[data-room-panel="staging"]')?.hidden).toBe(true);

    // Entering 3D exhibition on demand boots GalleryEngine cleanly
    el.querySelector<HTMLButtonElement>('[data-enter-3d]')?.click();
    await vi.advanceTimersByTimeAsync(1500);

    expect(GalleryEngine).toHaveBeenCalledTimes(1);
    expect(engineMock.loadExhibition).toHaveBeenCalledTimes(1);
  });

  it('toggles HUD visibility cleanly via hide and restore buttons', async () => {
    const el = await mountWithPayload(makePayload());
    const stage = el.querySelector<HTMLElement>('.ag-stage');
    const hideBtn = el.querySelector<HTMLButtonElement>('[data-hud-hide]');
    const restoreBtn = el.querySelector<HTMLButtonElement>('[data-hud-restore]');

    expect(stage?.classList.contains('ag-stage--hud-hidden')).toBe(false);
    hideBtn?.click();
    expect(stage?.classList.contains('ag-stage--hud-hidden')).toBe(true);
    restoreBtn?.click();
    expect(stage?.classList.contains('ag-stage--hud-hidden')).toBe(false);
  });
});
