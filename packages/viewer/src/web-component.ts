import {
  createTranslator,
  detectBrowserLocale,
  hideAllTooltips,
  renderIcon,
  resolveLocale,
  setTooltip,
} from '@art-gallery/shared';
import { AmbientAudioPlayer, type AmbientAudioTrackSource } from './audio/AmbientAudioPlayer.js';
import { sortPlacementsForTour, type GuidedTourState } from './scene/CameraTourController.js';
import { GalleryEngine } from './scene/GalleryEngine.js';
import { MultiplayerManager } from './scene/MultiplayerManager.js';
import { prefersReducedMotion } from './scene/SceneIntro.js';
import { VideoWalkthroughRecorder, type VideoAspectPreset } from './scene/VideoWalkthroughRecorder.js';
import { isVrSupported } from './scene/vrSupport.js';
import { applyClientSeoHead, buildClientExhibitionSeo } from './seo.js';
import type { ExhibitionPayload, ResolvedPlacement } from './types.js';
import { ArtworkModal } from './ui/ArtworkModal.js';
import { applyExhibitionTheme } from './ui/dialogUtils.js';
import { GuestbookDrawer } from './ui/GuestbookDrawer.js';
import { HotspotModal } from './ui/HotspotModal.js';
import { RoomPreviewDialog, type RoomPreviewTab } from './ui/RoomPreviewDialog.js';
import { buildArtworkDeepLink, ShareDialog } from './ui/ShareDialog.js';
import { ViewerPanels } from './ui/ViewerPanels.js';

const MIN_CURTAIN_DISPLAY_MS = 450;
const CURTAIN_TITLE_OUT_LEAD_MS = 180;
const CURTAIN_HUD_REVEAL_DELAY_MS = 350;
const CURTAIN_REMOVE_DELAY_MS = 750;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface LockedExhibitionGate {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  posterUrl: string | null;
  themeConfig: ExhibitionPayload['exhibition']['themeConfig'];
}

type FetchExhibitionResult =
  | { status: 'ok'; payload: ExhibitionPayload }
  | { status: 'locked'; gate: LockedExhibitionGate }
  | { status: 'not_found' };

export class ArtGalleryElement extends HTMLElement {
  static observedAttributes = ['exhibition', 'api-base', 'locale'];

  private engine: GalleryEngine | null = null;
  private modal: ArtworkModal | null = null;
  private panels: ViewerPanels | null = null;
  private shareDialog: ShareDialog | null = null;
  private hotspotModal: HotspotModal | null = null;
  private guestbookDrawer: GuestbookDrawer | null = null;
  private standaloneRoomPreview: RoomPreviewDialog | null = null;
  private clipRecorder: VideoWalkthroughRecorder | null = null;
  private multiplayer: MultiplayerManager | null = null;
  private audioPlayer: AmbientAudioPlayer | null = null;
  private payload: ExhibitionPayload | null = null;
  private tourIndex = -1;
  private cleanupFullscreenListener: (() => void) | null = null;
  private isDisconnected = false;
  private revealTimers: ReturnType<typeof setTimeout>[] = [];

  async connectedCallback(): Promise<void> {
    if (this.engine) return;
    this.isDisconnected = false;

    const slug = this.getAttribute('exhibition') ?? '';
    const apiBase = this.getAttribute('api-base') ?? '';
    const localeAttr = this.getAttribute('locale');
    const locale = localeAttr ? resolveLocale(localeAttr) : detectBrowserLocale();
    const t = createTranslator(locale);

    const curtainShownAt = Date.now();
    this.innerHTML = `
      <div class="ag-stage ag-stage--loading">
        <div class="ag-curtain" role="status" aria-live="polite">
          <div class="ag-curtain-content">
            <div class="ag-curtain-progress" aria-hidden="true"><span></span></div>
            <p class="ag-curtain-status">${escapeHtml(t('viewer.preparingExhibition'))}</p>
          </div>
        </div>
      </div>
    `;

    const result = slug ? await this.fetchExhibition(slug, apiBase) : { status: 'not_found' as const };
    if (this.isDisconnected) return;
    if (result.status === 'locked') {
      this.renderPasswordGate(result.gate, slug, apiBase, t);
      return;
    }
    this.payload = result.status === 'ok' ? result.payload : null;
    if (!this.payload) {
      this.innerHTML = `
        <div class="ag-directory">
          <div class="ag-dir-header">
            <div>
              <span class="ag-kicker">${t('viewer.kicker')}</span>
              <h1>${t('viewer.exhibitionNotFound')}</h1>
            </div>
            <a class="ag-btn ag-btn--secondary ag-btn--icon" href="/" data-back-dir aria-label="${t('viewer.backToDirectory')}" title="${t('viewer.backToDirectory')}">${renderIcon('arrow-left', { size: 16 })}</a>
          </div>
        </div>
      `;
      return;
    }

    applyExhibitionTheme(this, this.payload.exhibition.themeConfig);

    if (
      this.hasAttribute('update-seo') &&
      typeof document !== 'undefined' &&
      typeof window !== 'undefined'
    ) {
      applyClientSeoHead(
        buildClientExhibitionSeo(this.payload, window.location.origin, t('common.appName')),
        document,
      );
    }

    // Fast-path for ?artwork=<slug>&view=ar|room deep links (e.g. smartphone QR scans):
    // Open the lightweight AR/room preview directly without booting the heavy 3D WebGL engine,
    // preventing iOS Safari Jetsam / OOM crashes from simultaneous WebGL contexts.
    if (typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search);
      const targetArtworkSlug = searchParams.get('artwork');
      const requestedView = searchParams.get('view');
      if (targetArtworkSlug && (requestedView === 'ar' || requestedView === 'room')) {
        const match = this.payload.placements.find((p) => p.artwork.slug === targetArtworkSlug);
        if (match) {
          this.mountLightweightArView(
            this.payload,
            match,
            requestedView === 'ar' ? 'ar' : 'staging',
            apiBase,
            locale,
            t,
          );
          return;
        }
      }
    }

    await this.mountFullExhibition(this.payload, apiBase, locale, t, curtainShownAt);
  }

  private mountLightweightArView(
    payload: ExhibitionPayload,
    placement: ResolvedPlacement,
    initialTab: RoomPreviewTab,
    apiBase: string,
    locale: ReturnType<typeof resolveLocale>,
    t: ReturnType<typeof createTranslator>,
  ): void {
    const safeTitle = escapeHtml(payload.exhibition.title);
    const safeWorkTitle = escapeHtml(placement.artwork.title);
    const safeArtist = placement.artist?.name ? escapeHtml(placement.artist.name) : '';
    const previewImg =
      placement.artwork.thumbnailUrl ||
      (placement.artwork.kind === 'painting' ? placement.artwork.primaryAssetUrl : null);
    const previewSrc = previewImg
      ? previewImg.startsWith('http')
        ? previewImg
        : `${apiBase}${previewImg}`
      : null;

    this.innerHTML = `
      <div class="ag-password-gate" data-ar-landing>
        <div class="ag-password-card">
          ${previewSrc ? `<img class="ag-password-poster" src="${escapeHtml(previewSrc)}" alt="${safeWorkTitle}" />` : ''}
          <div class="ag-password-body">
            <span class="ag-kicker">${renderIcon('scan', { size: 14 })} ${safeTitle}</span>
            <h1>${safeWorkTitle}</h1>
            ${safeArtist ? `<p class="ag-password-subtitle">${safeArtist}</p>` : ''}
            <div class="ag-password-actions">
              <button type="button" class="ag-btn ag-btn--primary" data-reopen-ar>
                ${renderIcon('scan', { size: 15 })} ${escapeHtml(t('viewer.ar.reopenPreview'))}
              </button>
              <button type="button" class="ag-btn ag-btn--secondary" data-enter-3d>
                ${renderIcon('box', { size: 15 })} ${escapeHtml(t('viewer.ar.enterExhibition'))}
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    this.standaloneRoomPreview?.dispose();
    this.standaloneRoomPreview = new RoomPreviewDialog(
      apiBase,
      t,
      payload.exhibition.themeConfig,
      payload.exhibition.slug,
    );

    this.querySelector('[data-reopen-ar]')?.addEventListener('click', () => {
      void this.standaloneRoomPreview?.open(placement, initialTab);
    });

    this.querySelector('[data-enter-3d]')?.addEventListener('click', () => {
      this.standaloneRoomPreview?.dispose();
      this.standaloneRoomPreview = null;
      if (typeof window !== 'undefined' && typeof window.history?.replaceState === 'function') {
        const url = new URL(window.location.href);
        url.searchParams.delete('view');
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
      void this.mountFullExhibition(payload, apiBase, locale, t, Date.now());
    });

    void this.standaloneRoomPreview.open(placement, initialTab);
  }

  private async mountFullExhibition(
    payload: ExhibitionPayload,
    apiBase: string,
    locale: ReturnType<typeof resolveLocale>,
    t: ReturnType<typeof createTranslator>,
    curtainShownAt: number,
  ): Promise<void> {
    this.payload = payload;

    const rawTourSpeed = this.payload.exhibition.sceneConfig.guidedTourSpeed;
    const guidedTourSpeed =
      typeof rawTourSpeed === 'number' && Number.isFinite(rawTourSpeed)
        ? Math.max(0, rawTourSpeed)
        : this.payload.exhibition.sceneConfig.guidedTourEnabled === false
          ? 0
          : 1.2;
    const offerGuidedTour = guidedTourSpeed > 0 && this.payload.placements.length > 0;
    const shouldAutostartTour = offerGuidedTour && this.payload.exhibition.sceneConfig.autostartTour === true;
    const audioTracks = this.resolveAudioTracks(this.payload);
    const hasAudio = audioTracks.length > 0;
    const rawInitialVolume = this.payload.exhibition.sceneConfig.ambientAudioVolume;
    const initialAudioVolume =
      typeof rawInitialVolume === 'number' && Number.isFinite(rawInitialVolume)
        ? Math.max(0, Math.min(1, rawInitialVolume))
        : 0.35;
    const initialAudioPercent = Math.round(initialAudioVolume * 100);
    const canFullscreen =
      typeof document.documentElement?.requestFullscreen === 'function' &&
      document.fullscreenEnabled !== false;

    const safeTitle = escapeHtml(this.payload.exhibition.title);
    const safeSubtitle = this.payload.exhibition.subtitle
      ? escapeHtml(this.payload.exhibition.subtitle)
      : '';
    const safeDescription = this.payload.exhibition.description
      ? escapeHtml(this.payload.exhibition.description)
      : '';
    const semanticWorksHtml = this.payload.placements
      .map((placement) => {
        const workTitle = escapeHtml(placement.artwork.title);
        const artistName = placement.artist?.name ? ` — ${escapeHtml(placement.artist.name)}` : '';
        const metaParts = [placement.artwork.year, placement.artwork.medium]
          .filter((v): v is string => Boolean(v))
          .map(escapeHtml)
          .join(', ');
        return `<li>${workTitle}${artistName}${metaParts ? ` (${metaParts})` : ''}</li>`;
      })
      .join('');

    this.innerHTML = `
      <div class="ag-stage ag-stage--loading">
        <canvas class="ag-canvas"></canvas>
        <div class="ag-hud">
          <div class="ag-hud-top">
            <a class="ag-back-link ag-btn--icon" href="/" data-back-dir aria-label="${t('viewer.backToDirectory')}" title="${t('viewer.backToDirectory')}">${renderIcon('arrow-left', { size: 16 })}</a>
            <div class="ag-hud-text">
              <h1>${safeTitle}</h1>
              <p>${safeSubtitle || escapeHtml(t('viewer.controlsHint'))}</p>
            </div>
          </div>
        </div>
        <div class="ag-toolbar">
          <button type="button" class="ag-btn ag-btn--secondary ag-btn--icon" data-back-to-start aria-label="${t('viewer.backToStart')}" title="${t('viewer.backToStart')}">${renderIcon('home', { size: 17 })}</button>
          <button type="button" class="ag-btn ag-btn--secondary ag-btn--icon" data-tour-prev aria-label="${t('viewer.tourPrev')}" title="${t('viewer.tourPrev')}">${renderIcon('chevron-left', { size: 18 })}</button>
          <button type="button" class="ag-btn ag-btn--secondary ag-btn--icon" data-tour-next aria-label="${t('viewer.tourNext')}" title="${t('viewer.tourNext')}">${renderIcon('chevron-right', { size: 18 })}</button>
          ${
            offerGuidedTour
              ? `<button type="button" class="ag-btn ag-btn--accent ag-btn--icon" data-guided-tour aria-pressed="false" aria-label="${t('viewer.guidedTourStart')}" title="${t('viewer.guidedTourStart')}">${renderIcon('play', { size: 16 })}</button>`
              : ''
          }
          <span class="ag-toolbar-divider" aria-hidden="true"></span>
          <button type="button" class="ag-btn ag-btn--secondary ag-btn--icon" data-works-list aria-label="${t('viewer.listOfWorks')}" title="${t('viewer.listOfWorks')}">${renderIcon('list', { size: 17 })}</button>
          <button type="button" class="ag-btn ag-btn--secondary ag-btn--icon" data-about-exhibition aria-label="${t('viewer.aboutExhibition')}" title="${t('viewer.aboutExhibition')}">${renderIcon('info', { size: 17 })}</button>
          ${
            this.payload.exhibition.sceneConfig.guestbookEnabled !== false
              ? `<button type="button" class="ag-btn ag-btn--secondary ag-btn--icon" data-guestbook-open aria-label="${t('viewer.guestbook')}" title="${t('viewer.guestbook')}">${renderIcon('book-open', { size: 16 })}</button>`
              : ''
          }
          ${
            this.payload.exhibition.sceneConfig.multiplayer?.enabled
              ? `<button type="button" class="ag-btn ag-btn--secondary ag-mp-pill" data-mp-toggle aria-label="${t('viewer.multiplayerToggle')}" title="${t('viewer.multiplayerToggle')}"><span class="ag-mp-dot" aria-hidden="true"></span>${renderIcon('users', { size: 16 })}<span data-mp-count>1</span></button>`
              : ''
          }
          <button type="button" class="ag-btn ag-btn--secondary ag-btn--icon" data-share-exhibition aria-label="${t('viewer.share')}" title="${t('viewer.share')}">${renderIcon('share-2', { size: 16 })}</button>
          <button type="button" class="ag-btn ag-btn--secondary ag-btn--icon" data-record-clip aria-label="${t('viewer.recordClip')}" title="${t('viewer.recordClip')}">${renderIcon('clapperboard', { size: 16 })}</button>
          <button type="button" class="ag-btn ag-btn--secondary ag-btn--icon" data-help-controls aria-label="${t('viewer.helpControls')}" title="${t('viewer.helpControls')}">${renderIcon('help-circle', { size: 17 })}</button>
          ${
            hasAudio || canFullscreen
              ? '<span class="ag-toolbar-divider" aria-hidden="true"></span>'
              : ''
          }
          ${
            hasAudio
              ? `<div class="ag-audio-control" data-audio-control>
                  <button
                    type="button"
                    class="ag-audio-toggle"
                    data-audio-toggle
                    aria-label="${initialAudioPercent > 0 ? t('viewer.audioMute') : t('viewer.audioUnmute')}"
                    title="${initialAudioPercent > 0 ? t('viewer.audioMute') : t('viewer.audioUnmute')}"
                  >${renderIcon(initialAudioPercent > 0 ? 'volume-2' : 'volume-x', { size: 16 })}</button>
                  <input
                    type="range"
                    class="ag-audio-slider"
                    data-audio-slider
                    min="0"
                    max="100"
                    step="1"
                    value="${initialAudioPercent}"
                    aria-label="${t('viewer.audioVolume')}"
                    title="${t('viewer.audioVolume')}"
                  />
                </div>`
              : ''
          }
          ${
            canFullscreen
              ? `<button type="button" class="ag-btn ag-btn--secondary ag-btn--icon" data-fullscreen-toggle aria-pressed="false" aria-label="${t('viewer.fullscreenEnter')}" title="${t('viewer.fullscreenEnter')}">${renderIcon('maximize', { size: 16 })}</button>`
              : ''
          }
          <button type="button" class="ag-btn ag-btn--secondary ag-btn--icon" data-hud-hide aria-label="${t('viewer.hideUi')}" title="${t('viewer.hideUi')}">${renderIcon('eye-off', { size: 16 })}</button>
        </div>
        <button type="button" class="ag-btn ag-btn--secondary ag-btn--icon ag-hud-restore" data-hud-restore aria-label="${t('viewer.showUi')}" title="${t('viewer.showUi')}">${renderIcon('eye', { size: 16 })}</button>
        <div class="ag-curtain" role="status" aria-live="polite" data-curtain>
          <div class="ag-curtain-content">
            <h2 class="ag-curtain-title">${safeTitle}</h2>
            ${safeSubtitle ? `<p class="ag-curtain-subtitle">${safeSubtitle}</p>` : ''}
            <div class="ag-curtain-progress" aria-hidden="true"><span></span></div>
            <p class="ag-curtain-status">${escapeHtml(t('viewer.preparingExhibition'))}</p>
          </div>
        </div>
        <section class="ag-sr-only" aria-label="${safeTitle}">
          ${safeDescription ? `<p>${safeDescription}</p>` : ''}
          ${semanticWorksHtml ? `<ul>${semanticWorksHtml}</ul>` : ''}
        </section>
        ${
          this.payload.exhibition.sceneConfig.multiplayer?.enabled
            ? `<aside class="ag-mp-panel" data-mp-panel hidden>
                <div class="ag-mp-header">
                  <strong>${renderIcon('users', { size: 15 })} ${escapeHtml(t('viewer.multiplayerTitle'))} (<span data-mp-panel-count>1</span>)</strong>
                  <button type="button" class="ag-icon-btn" data-mp-close aria-label="${escapeHtml(t('common.close'))}">${renderIcon('x', { size: 14 })}</button>
                </div>
                <div class="ag-mp-name-row">
                  <input type="text" maxlength="40" data-mp-name placeholder="${escapeHtml(t('viewer.multiplayerNamePlaceholder'))}" />
                  ${
                    this.payload.exhibition.sceneConfig.multiplayer.allowVoice
                      ? `<button type="button" class="ag-btn ag-btn--secondary ag-btn--sm" data-mp-voice>${renderIcon('mic', { size: 14 })} <span>${escapeHtml(t('viewer.multiplayerVoiceJoin'))}</span></button>`
                      : ''
                  }
                </div>
                ${
                  this.payload.exhibition.sceneConfig.multiplayer.allowChat !== false
                    ? `<div class="ag-mp-messages" data-mp-messages></div>
                       <form class="ag-mp-chat-form" data-mp-chat-form>
                         <input type="text" maxlength="500" data-mp-chat-input placeholder="${escapeHtml(t('viewer.multiplayerChatPlaceholder'))}" />
                         <button type="submit" class="ag-btn ag-btn--accent ag-btn--sm">${escapeHtml(t('viewer.multiplayerChatSend'))}</button>
                       </form>`
                    : ''
                }
              </aside>`
            : ''
        }
      </div>
    `;

    this.modal = new ArtworkModal(
      apiBase,
      locale,
      t,
      this.payload.exhibition.themeConfig,
      {
        commerceMode: this.payload.exhibition.commerceMode,
        hidePrices: this.payload.exhibition.hidePrices,
        allowGeneralInquiries: this.payload.exhibition.allowGeneralInquiries,
        purchaseTermsOverride: this.payload.exhibition.purchaseTermsOverride,
        defaultPurchaseTerms: this.payload.exhibition.defaultPurchaseTerms,
        termsUrl: this.payload.exhibition.termsUrl,
        withdrawalPolicyUrl: this.payload.exhibition.withdrawalPolicyUrl,
        utmSource: this.payload.exhibition.utmSource,
        utmMedium: this.payload.exhibition.utmMedium,
        exhibitionSlug: this.payload.exhibition.slug,
        stripeEnabled: this.payload.exhibition.stripeEnabled,
        defaultShippingCents: this.payload.exhibition.defaultShippingCents,
      },
      (playing) => {
        this.audioPlayer?.setDucked(playing);
      },
    );

    if (apiBase && this.payload.exhibition.id && typeof fetch === 'function') {
      void fetch(`${apiBase}/api/public/analytics/event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventType: 'exhibition_view',
          exhibitionId: this.payload.exhibition.id,
        }),
        keepalive: true,
      }).catch(() => {
        // Best-effort privacy-first telemetry
      });
    }

    const guidedTourBtn = this.querySelector<HTMLButtonElement>('[data-guided-tour]');
    const updateGuidedTourButton = (state: GuidedTourState, currentIndex: number) => {
      this.tourIndex = currentIndex;
      this.panels?.updateActiveWork(currentIndex);
      if (!guidedTourBtn) return;
      if (state === 'playing') {
        const label = t('viewer.guidedTourPause');
        guidedTourBtn.innerHTML = renderIcon('pause', { size: 16 });
        guidedTourBtn.setAttribute('aria-pressed', 'true');
        guidedTourBtn.setAttribute('aria-label', label);
        setTooltip(guidedTourBtn, label);
      } else if (state === 'paused') {
        const label = t('viewer.guidedTourResume');
        guidedTourBtn.innerHTML = renderIcon('play', { size: 16 });
        guidedTourBtn.setAttribute('aria-pressed', 'false');
        guidedTourBtn.setAttribute('aria-label', label);
        setTooltip(guidedTourBtn, label);
      } else {
        const label = t('viewer.guidedTourStart');
        guidedTourBtn.innerHTML = renderIcon('play', { size: 16 });
        guidedTourBtn.setAttribute('aria-pressed', 'false');
        guidedTourBtn.setAttribute('aria-label', label);
        setTooltip(guidedTourBtn, label);
      }
    };

    const reducedMotion = prefersReducedMotion();
    const canvas = this.querySelector<HTMLCanvasElement>('.ag-canvas');
    if (canvas) {
      this.engine = new GalleryEngine(
        canvas,
        {
          onSelectPlacement: (placement) => {
            this.engine?.pauseGuidedTour();
            this.modal?.open(placement);
          },
          onSelectHotspot: (hotspot) => {
            this.engine?.pauseGuidedTour();
            this.hotspotModal?.open(hotspot);
          },
          onGuidedTourStateChange: (state, index) => {
            updateGuidedTourButton(state, index);
          },
        },
        apiBase,
      );
      await this.engine.loadExhibition(this.payload);
      if (this.isDisconnected) return;
      if (!reducedMotion && !shouldAutostartTour) {
        this.engine.prepareEntryIntro();
      }
      await this.engine.waitUntilReady();
      if (this.isDisconnected) return;
    }

    const sortedPlacements =
      this.engine?.getSortedTourPlacements() ??
      sortPlacementsForTour(this.payload.placements, {
        mode: this.payload.exhibition.sceneConfig.tourOrderMode ?? 'room_clockwise',
      });

    this.panels = new ViewerPanels({
      payload: this.payload,
      sortedPlacements,
      apiBase,
      locale,
      t,
      onSelectWork: (placementId, idx) => {
        this.tourIndex = idx;
        this.engine?.focusPlacement(placementId);
      },
    });

    this.shareDialog = new ShareDialog(t, this.payload.exhibition.themeConfig);
    this.hotspotModal = new HotspotModal(apiBase, t, this.payload.exhibition.themeConfig);
    this.guestbookDrawer = new GuestbookDrawer(
      this.payload.exhibition.slug,
      apiBase,
      locale,
      t,
      this.payload.exhibition.themeConfig,
    );

    this.querySelector('[data-guestbook-open]')?.addEventListener('click', () => {
      void this.guestbookDrawer?.open();
    });

    const recordBtn = this.querySelector<HTMLButtonElement>('[data-record-clip]');
    recordBtn?.addEventListener('click', () => {
      if (!this.payload || !canvas) return;
      if (this.clipRecorder?.isRecording()) {
        void this.stopClipRecording(recordBtn, t);
        return;
      }
      this.openClipRecordDialog(canvas, recordBtn, t);
    });

    this.querySelector('[data-share-exhibition]')?.addEventListener('click', () => {
      if (!this.payload) return;
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const url = `${origin}/${encodeURIComponent(this.payload.exhibition.slug)}`;
      void this.shareDialog?.open(url, this.payload.exhibition.title);
    });

    if (typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search);
      const targetArtworkSlug = searchParams.get('artwork');
      const requestedView = searchParams.get('view');
      if (targetArtworkSlug) {
        const matchIdx = sortedPlacements.findIndex((p) => p.artwork.slug === targetArtworkSlug);
        if (matchIdx >= 0) {
          const match = sortedPlacements[matchIdx];
          this.tourIndex = matchIdx;
          this.engine?.focusPlacement(match.id);
          this.modal?.open(match);
          if (requestedView === 'ar' || requestedView === 'room') {
            this.modal?.openRoomPreview(match, requestedView === 'ar' ? 'ar' : 'staging');
          }
        }
      }
    }

    if (this.payload.exhibition.sceneConfig.multiplayer?.enabled && this.engine) {
      const mpPanel = this.querySelector<HTMLElement>('[data-mp-panel]');
      const mpToggleBtn = this.querySelector<HTMLButtonElement>('[data-mp-toggle]');
      const mpCountEl = this.querySelector<HTMLElement>('[data-mp-count]');
      const mpPanelCountEl = this.querySelector<HTMLElement>('[data-mp-panel-count]');
      const mpMessagesEl = this.querySelector<HTMLElement>('[data-mp-messages]');
      const mpNameInput = this.querySelector<HTMLInputElement>('[data-mp-name]');
      const mpVoiceBtn = this.querySelector<HTMLButtonElement>('[data-mp-voice]');

      this.multiplayer = new MultiplayerManager(
        this.engine.getScene(),
        this.payload.exhibition.slug,
        apiBase,
        () => this.engine?.getLiveCameraPose() ?? { x: 0, y: 1.65, z: 0, ry: 0 },
        {
          onPeersChange: (peers, self) => {
            const total = peers.length + (self ? 1 : 0);
            if (mpCountEl) mpCountEl.textContent = String(Math.max(1, total));
            if (mpPanelCountEl) mpPanelCountEl.textContent = String(Math.max(1, total));
            if (mpNameInput && self && document.activeElement !== mpNameInput && !mpNameInput.value) {
              mpNameInput.value = self.name;
            }
          },
          onChatMessage: (msg) => {
            if (!mpMessagesEl) return;
            const row = document.createElement('div');
            row.className = 'ag-mp-msg';
            row.innerHTML = `<strong style="color:${escapeHtml(msg.color)}">${escapeHtml(msg.name)}:</strong> ${escapeHtml(msg.text)}`;
            mpMessagesEl.appendChild(row);
            mpMessagesEl.scrollTop = mpMessagesEl.scrollHeight;
          },
          onVoiceStateChange: (enabled) => {
            if (!mpVoiceBtn) return;
            mpVoiceBtn.innerHTML = `${renderIcon(enabled ? 'mic-off' : 'mic', { size: 14 })} <span>${escapeHtml(
              enabled ? t('viewer.multiplayerVoiceLeave') : t('viewer.multiplayerVoiceJoin'),
            )}</span>`;
            mpVoiceBtn.classList.toggle('ag-btn--accent', enabled);
          },
          onConnectionChange: (connected) => {
            mpToggleBtn?.classList.toggle('is-connected', connected);
          },
        },
        this.payload.exhibition.sceneConfig.multiplayer.avatarStyle ?? 'minimal',
      );
      this.multiplayer.connect();

      this.querySelector('[data-mp-toggle]')?.addEventListener('click', () => {
        if (mpPanel) mpPanel.hidden = !mpPanel.hidden;
      });
      this.querySelector('[data-mp-close]')?.addEventListener('click', () => {
        if (mpPanel) mpPanel.hidden = true;
      });
      mpNameInput?.addEventListener('change', () => {
        this.multiplayer?.setDisplayName(mpNameInput.value);
      });
      mpVoiceBtn?.addEventListener('click', async () => {
        try {
          await this.multiplayer?.toggleVoice();
        } catch {
          if (mpMessagesEl) {
            const row = document.createElement('div');
            row.className = 'ag-mp-msg ag-mp-msg--error';
            row.textContent = t('viewer.multiplayerVoiceError');
            mpMessagesEl.appendChild(row);
          }
        }
      });
      const mpChatForm = this.querySelector<HTMLFormElement>('[data-mp-chat-form]');
      const mpChatInput = this.querySelector<HTMLInputElement>('[data-mp-chat-input]');
      mpChatForm?.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!mpChatInput?.value.trim()) return;
        this.multiplayer?.sendChat(mpChatInput.value);
        mpChatInput.value = '';
      });
    }

    this.querySelector('[data-back-to-start]')?.addEventListener('click', () => {
      this.tourIndex = -1;
      this.panels?.updateActiveWork(-1);
      this.engine?.resetToStart();
    });

    this.querySelector('[data-works-list]')?.addEventListener('click', () => {
      this.panels?.openWorksList(this.tourIndex);
    });

    this.querySelector('[data-about-exhibition]')?.addEventListener('click', () => {
      this.panels?.openAbout();
    });

    this.querySelector('[data-help-controls]')?.addEventListener('click', () => {
      this.panels?.openHelp();
    });

    const stageEl = this.querySelector<HTMLElement>('.ag-stage');
    this.querySelector<HTMLButtonElement>('[data-hud-hide]')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement | null)?.blur?.();
      hideAllTooltips();
      stageEl?.classList.add('ag-stage--hud-hidden');
    });
    this.querySelector<HTMLButtonElement>('[data-hud-restore]')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement | null)?.blur?.();
      hideAllTooltips();
      stageEl?.classList.remove('ag-stage--hud-hidden');
    });

    const fullscreenBtn = this.querySelector<HTMLButtonElement>('[data-fullscreen-toggle]');
    if (fullscreenBtn) {
      const syncFullscreenUi = () => {
        const isFullscreen = Boolean(document.fullscreenElement);
        const label = isFullscreen ? t('viewer.fullscreenExit') : t('viewer.fullscreenEnter');
        fullscreenBtn.innerHTML = renderIcon(isFullscreen ? 'minimize' : 'maximize', { size: 16 });
        fullscreenBtn.setAttribute('aria-pressed', String(isFullscreen));
        fullscreenBtn.setAttribute('aria-label', label);
        setTooltip(fullscreenBtn, label);
      };

      fullscreenBtn.addEventListener('click', () => {
        if (document.fullscreenElement) {
          void document.exitFullscreen?.();
        } else {
          void document.documentElement.requestFullscreen?.();
        }
      });

      document.addEventListener('fullscreenchange', syncFullscreenUi);
      this.cleanupFullscreenListener = () => {
        document.removeEventListener('fullscreenchange', syncFullscreenUi);
      };
      syncFullscreenUi();
    }

    this.querySelector('[data-tour-next]')?.addEventListener('click', () => {
      if (!sortedPlacements.length) return;
      this.tourIndex = (this.tourIndex + 1) % sortedPlacements.length;
      this.panels?.updateActiveWork(this.tourIndex);
      this.engine?.focusPlacement(sortedPlacements[this.tourIndex].id);
    });

    this.querySelector('[data-tour-prev]')?.addEventListener('click', () => {
      if (!sortedPlacements.length) return;
      this.tourIndex = (this.tourIndex - 1 + sortedPlacements.length) % sortedPlacements.length;
      this.panels?.updateActiveWork(this.tourIndex);
      this.engine?.focusPlacement(sortedPlacements[this.tourIndex].id);
    });

    guidedTourBtn?.addEventListener('click', () => {
      this.engine?.toggleGuidedTour();
    });

    if (hasAudio) {
      const audioToggleBtn = this.querySelector<HTMLButtonElement>('[data-audio-toggle]');
      const audioSlider = this.querySelector<HTMLInputElement>('[data-audio-slider]');

      const syncAudioUi = (volume: number) => {
        const percent = Math.round(volume * 100);
        if (audioSlider && audioSlider.value !== String(percent)) {
          audioSlider.value = String(percent);
        }
        if (audioToggleBtn) {
          const isMuted = percent === 0;
          audioToggleBtn.innerHTML = renderIcon(isMuted ? 'volume-x' : percent < 50 ? 'volume-1' : 'volume-2', {
            size: 16,
          });
          const label = isMuted ? t('viewer.audioUnmute') : t('viewer.audioMute');
          audioToggleBtn.setAttribute('aria-label', label);
          setTooltip(audioToggleBtn, label);
        }
      };

      this.audioPlayer = new AmbientAudioPlayer({
        tracks: audioTracks,
        initialVolume: initialAudioVolume,
        apiBase,
        onStateChange: (state) => {
          syncAudioUi(state.volume);
        },
      });

      audioSlider?.addEventListener('input', () => {
        const percent = Number(audioSlider.value);
        this.audioPlayer?.setVolume(Number.isFinite(percent) ? percent / 100 : 0);
      });

      audioToggleBtn?.addEventListener('click', () => {
        this.audioPlayer?.toggleMute();
      });

      syncAudioUi(initialAudioVolume);
      this.audioPlayer.start();
    }

    const toolbar = this.querySelector<HTMLElement>('.ag-toolbar');
    void isVrSupported().then((supported) => {
      if (!supported || !toolbar) return;
      const vrBtn = document.createElement('button');
      vrBtn.type = 'button';
      vrBtn.className = 'ag-btn ag-btn--secondary ag-btn--icon';
      vrBtn.dataset.vr = '';
      const vrLabel = t('viewer.startVr');
      vrBtn.innerHTML = renderIcon('glasses', { size: 18 });
      vrBtn.setAttribute('aria-label', vrLabel);
      setTooltip(vrBtn, vrLabel);
      vrBtn.addEventListener('click', async () => {
        const ok = await this.engine?.enableVR();
        if (!ok) {
          const unavail = t('viewer.vrUnavailable');
          vrBtn.setAttribute('aria-label', unavail);
          setTooltip(vrBtn, unavail);
          vrBtn.disabled = true;
        }
      });
      toolbar.appendChild(vrBtn);
    });

    await this.revealStage(curtainShownAt, reducedMotion, shouldAutostartTour);
  }

  private async revealStage(
    curtainShownAt: number,
    reducedMotion: boolean,
    shouldAutostartTour: boolean,
  ): Promise<void> {
    const stageEl = this.querySelector<HTMLElement>('.ag-stage');
    const curtainEl = this.querySelector<HTMLElement>('[data-curtain]');
    if (!curtainEl) {
      stageEl?.classList.remove('ag-stage--loading');
      if (shouldAutostartTour) {
        this.engine?.startGuidedTour();
      }
      return;
    }

    const elapsedMs = Date.now() - curtainShownAt;
    const minDisplayMs = reducedMotion ? 0 : MIN_CURTAIN_DISPLAY_MS;
    if (elapsedMs < minDisplayMs) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, minDisplayMs - elapsedMs);
        this.revealTimers.push(timer);
      });
    }
    if (this.isDisconnected) return;

    if (reducedMotion) {
      curtainEl.classList.add('ag-curtain--fading');
      stageEl?.classList.remove('ag-stage--loading');
      if (shouldAutostartTour) {
        this.engine?.startGuidedTour();
      }
      const removeTimer = setTimeout(() => {
        curtainEl.remove();
      }, 280);
      this.revealTimers.push(removeTimer);
      return;
    }

    curtainEl.classList.add('ag-curtain--title-out');

    const fadeTimer = setTimeout(() => {
      if (this.isDisconnected) return;
      curtainEl.classList.add('ag-curtain--fading');
      if (shouldAutostartTour) {
        this.engine?.startGuidedTour();
      } else {
        this.engine?.playEntryIntro();
      }
    }, CURTAIN_TITLE_OUT_LEAD_MS);
    this.revealTimers.push(fadeTimer);

    const hudTimer = setTimeout(() => {
      if (this.isDisconnected) return;
      stageEl?.classList.remove('ag-stage--loading');
    }, CURTAIN_TITLE_OUT_LEAD_MS + CURTAIN_HUD_REVEAL_DELAY_MS);
    this.revealTimers.push(hudTimer);

    const removeTimer = setTimeout(() => {
      if (this.isDisconnected) return;
      curtainEl.remove();
    }, CURTAIN_TITLE_OUT_LEAD_MS + CURTAIN_REMOVE_DELAY_MS);
    this.revealTimers.push(removeTimer);
  }

  private resolveAudioTracks(payload: ExhibitionPayload): AmbientAudioTrackSource[] {
    if (payload.exhibition.ambientAudioTracks && payload.exhibition.ambientAudioTracks.length > 0) {
      return payload.exhibition.ambientAudioTracks;
    }
    const playlist = payload.exhibition.sceneConfig.ambientAudioPlaylist ?? [];
    if (playlist.length > 0) {
      return playlist.map((track) => ({
        assetId: track.assetId,
        title: track.title,
        url: `/api/assets/${track.assetId}/file`,
      }));
    }
    if (payload.exhibition.sceneConfig.ambientAudioAssetId) {
      return [
        {
          assetId: payload.exhibition.sceneConfig.ambientAudioAssetId,
          title: '',
          url: `/api/assets/${payload.exhibition.sceneConfig.ambientAudioAssetId}/file`,
        },
      ];
    }
    return [];
  }

  private renderPasswordGate(
    gate: LockedExhibitionGate,
    slug: string,
    apiBase: string,
    t: ReturnType<typeof createTranslator>,
  ): void {
    applyExhibitionTheme(this, gate.themeConfig);
    this.innerHTML = `
      <div class="ag-password-gate">
        <div class="ag-password-card">
          ${gate.posterUrl ? `<img class="ag-password-poster" src="${escapeHtml(gate.posterUrl)}" alt="${escapeHtml(gate.title)}" />` : ''}
          <div class="ag-password-body">
            <span class="ag-kicker">${renderIcon('lock', { size: 14 })} ${escapeHtml(t('viewer.passwordGateTitle'))}</span>
            <h1>${escapeHtml(gate.title)}</h1>
            ${gate.subtitle ? `<p class="ag-password-subtitle">${escapeHtml(gate.subtitle)}</p>` : ''}
            <p class="ag-password-desc">${escapeHtml(t('viewer.passwordGateSubtitle'))}</p>
            <form class="ag-password-form" data-password-form>
              <label for="ag-access-code">${escapeHtml(t('viewer.passwordGateLabel'))}</label>
              <input
                id="ag-access-code"
                name="accessCode"
                type="password"
                required
                autocomplete="current-password"
                placeholder="${escapeHtml(t('viewer.passwordGatePlaceholder'))}"
              />
              <p class="ag-password-error" data-password-error hidden></p>
              <div class="ag-password-actions">
                <button type="submit" class="ag-btn ag-btn--accent" data-password-submit>
                  ${escapeHtml(t('viewer.passwordGateSubmit'))}
                </button>
                <a class="ag-btn ag-btn--secondary" href="/" data-back-dir>${escapeHtml(t('viewer.backToDirectory'))}</a>
              </div>
            </form>
          </div>
        </div>
      </div>
    `;

    const form = this.querySelector<HTMLFormElement>('[data-password-form]');
    const errorEl = this.querySelector<HTMLParagraphElement>('[data-password-error]');
    const submitBtn = this.querySelector<HTMLButtonElement>('[data-password-submit]');
    const input = this.querySelector<HTMLInputElement>('#ag-access-code');
    input?.focus();

    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!input || !submitBtn || !errorEl) return;
      const accessCode = input.value.trim();
      if (!accessCode) return;

      submitBtn.disabled = true;
      submitBtn.textContent = t('viewer.passwordGateUnlocking');
      errorEl.hidden = true;

      try {
        const res = await fetch(`${apiBase}/api/public/exhibitions/${encodeURIComponent(slug)}/unlock`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ accessCode }),
        });
        if (res.ok) {
          await this.connectedCallback();
          return;
        }
        errorEl.textContent = res.status === 401 ? t('viewer.passwordGateInvalid') : t('viewer.passwordGateError');
        errorEl.hidden = false;
      } catch {
        errorEl.textContent = t('viewer.passwordGateError');
        errorEl.hidden = false;
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = t('viewer.passwordGateSubmit');
      }
    });
  }

  private async fetchExhibition(slug: string, apiBase: string): Promise<FetchExhibitionResult> {
    try {
      const res = await fetch(`${apiBase}/api/public/exhibitions/${encodeURIComponent(slug)}`, {
        credentials: 'include',
      });
      if (res.ok) {
        return { status: 'ok', payload: (await res.json()) as ExhibitionPayload };
      }
      if (res.status === 403) {
        const body = (await res.json()) as { requiresPassword?: boolean; exhibition?: LockedExhibitionGate };
        if (body?.requiresPassword && body.exhibition) {
          return { status: 'locked', gate: body.exhibition };
        }
      }
    } catch {
      return { status: 'not_found' };
    }
    return { status: 'not_found' };
  }

  disconnectedCallback(): void {
    this.isDisconnected = true;
    for (const timer of this.revealTimers) {
      clearTimeout(timer);
    }
    this.revealTimers = [];
    this.cleanupFullscreenListener?.();
    this.cleanupFullscreenListener = null;
    this.audioPlayer?.dispose();
    this.audioPlayer = null;
    this.engine?.dispose();
    this.engine = null;
    this.modal?.dispose();
    this.modal = null;
    this.panels?.dispose();
    this.panels = null;
    this.shareDialog?.dispose();
    this.shareDialog = null;
    this.hotspotModal?.dispose();
    this.hotspotModal = null;
    this.guestbookDrawer?.dispose();
    this.guestbookDrawer = null;
    this.standaloneRoomPreview?.dispose();
    this.standaloneRoomPreview = null;
    this.multiplayer?.dispose();
    this.multiplayer = null;
    if (this.clipRecorder?.isRecording()) {
      void this.clipRecorder.stop();
    }
    this.clipRecorder = null;
  }

  private async stopClipRecording(
    recordBtn: HTMLButtonElement,
    t: ReturnType<typeof createTranslator>,
  ): Promise<void> {
    const rec = this.clipRecorder;
    if (!rec) return;
    const result = await rec.stop();
    this.clipRecorder = null;
    recordBtn.classList.remove('ag-btn--recording');
    recordBtn.innerHTML = renderIcon('clapperboard', { size: 16 });
    recordBtn.setAttribute('aria-label', t('viewer.recordClip'));
    setTooltip(recordBtn, t('viewer.recordClip'));

    const slug = this.payload?.exhibition.slug || 'exhibition';
    const url = URL.createObjectURL(result.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-walkthrough.${result.extension}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  private openClipRecordDialog(
    canvas: HTMLCanvasElement,
    recordBtn: HTMLButtonElement,
    t: ReturnType<typeof createTranslator>,
  ): void {
    const dialog = document.createElement('dialog');
    dialog.className = 'ag-share-dialog';
    if (this.payload) applyExhibitionTheme(dialog, this.payload.exhibition.themeConfig);

    dialog.innerHTML = `
      <div class="ag-share-shell">
        <div class="ag-share-header">
          <h2>${renderIcon('clapperboard', { size: 18 })} ${escapeHtml(t('viewer.recordDialogTitle'))}</h2>
          <button type="button" class="ag-icon-btn" data-rec-close aria-label="${escapeHtml(t('common.close'))}">${renderIcon('x', { size: 16 })}</button>
        </div>
        <form class="ag-guestbook-form" data-rec-form>
          <label>${escapeHtml(t('viewer.recordAspectLabel'))}</label>
          <select name="aspect" style="padding:8px 10px;border-radius:6px;border:1px solid rgba(0,0,0,0.2);">
            <option value="16:9">${escapeHtml(t('viewer.recordAspect16x9'))}</option>
            <option value="9:16">${escapeHtml(t('viewer.recordAspect9x16'))}</option>
            <option value="1:1">${escapeHtml(t('viewer.recordAspect1x1'))}</option>
          </select>
          <label style="display:flex;align-items:center;gap:8px;font-size:0.9rem;">
            <input type="checkbox" name="withTour" checked />
            ${escapeHtml(t('viewer.recordWithTour'))}
          </label>
          <label style="display:flex;align-items:center;gap:8px;font-size:0.9rem;">
            <input type="checkbox" name="includeTitle" checked />
            ${escapeHtml(t('viewer.recordIncludeTitle'))}
          </label>
          <p class="ag-password-error" data-rec-error hidden></p>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
            <button type="button" class="ag-btn ag-btn--secondary" data-rec-close>${escapeHtml(t('common.cancel'))}</button>
            <button type="submit" class="ag-btn ag-btn--accent">${escapeHtml(t('viewer.recordStart'))}</button>
          </div>
        </form>
      </div>
    `;

    dialog.addEventListener('close', () => dialog.remove());
    dialog.querySelectorAll('[data-rec-close]').forEach((el) => el.addEventListener('click', () => dialog.close()));
    dialog.querySelector<HTMLFormElement>('[data-rec-form]')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget as HTMLFormElement);
      const aspect = (String(fd.get('aspect') || '16:9') as VideoAspectPreset);
      const withTour = fd.get('withTour') === 'on';
      const includeTitle = fd.get('includeTitle') === 'on';

      try {
        this.clipRecorder = new VideoWalkthroughRecorder({
          sourceCanvas: canvas,
          aspect,
          titleOverlay: includeTitle ? this.payload?.exhibition.title : undefined,
          subtitleOverlay: includeTitle ? this.payload?.exhibition.subtitle || undefined : undefined,
          subscribeAfterRender: this.engine
            ? (onFrame) => this.engine!.onAfterRender(onFrame)
            : undefined,
        });
        this.clipRecorder.start();
        if (withTour) {
          this.engine?.startGuidedTour();
        }
        recordBtn.classList.add('ag-btn--recording');
        recordBtn.innerHTML = `<span class="ag-rec-dot"></span> ${escapeHtml(t('viewer.recordBadge'))}`;
        recordBtn.setAttribute('aria-label', t('viewer.recordStop'));
        setTooltip(recordBtn, t('viewer.recordStop'));
        dialog.close();
      } catch {
        const errEl = dialog.querySelector<HTMLElement>('[data-rec-error]');
        if (errEl) {
          errEl.textContent = t('viewer.recordUnsupported');
          errEl.hidden = false;
        }
      }
    });

    document.body.appendChild(dialog);
    dialog.showModal();
  }
}

export function registerArtGalleryElement(tagName = 'art-gallery'): void {
  if (!customElements.get(tagName)) {
    customElements.define(tagName, ArtGalleryElement);
  }
}
