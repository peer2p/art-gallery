import {
  createTranslator,
  detectBrowserLocale,
  renderIcon,
  resolveLocale,
  setTooltip,
} from '@art-gallery/shared';
import { AmbientAudioPlayer, type AmbientAudioTrackSource } from './audio/AmbientAudioPlayer.js';
import { sortPlacementsForTour, type GuidedTourState } from './scene/CameraTourController.js';
import { GalleryEngine } from './scene/GalleryEngine.js';
import { prefersReducedMotion } from './scene/SceneIntro.js';
import { isVrSupported } from './scene/vrSupport.js';
import { applyClientSeoHead, buildClientExhibitionSeo } from './seo.js';
import type { ExhibitionPayload } from './types.js';
import { ArtworkModal } from './ui/ArtworkModal.js';
import { applyExhibitionTheme } from './ui/dialogUtils.js';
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

export class ArtGalleryElement extends HTMLElement {
  static observedAttributes = ['exhibition', 'api-base', 'locale'];

  private engine: GalleryEngine | null = null;
  private modal: ArtworkModal | null = null;
  private panels: ViewerPanels | null = null;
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

    this.payload = slug ? await this.fetchExhibition(slug, apiBase) : null;
    if (this.isDisconnected) return;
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
        </div>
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
      </div>
    `;

    this.modal = new ArtworkModal(apiBase, locale, t, this.payload.exhibition.themeConfig, {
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
    });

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

  private async fetchExhibition(slug: string, apiBase: string): Promise<ExhibitionPayload | null> {
    try {
      const res = await fetch(`${apiBase}/api/public/exhibitions/${encodeURIComponent(slug)}`);
      if (res.ok) {
        return (await res.json()) as ExhibitionPayload;
      }
    } catch {
      return null;
    }
    return null;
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
  }
}

export function registerArtGalleryElement(tagName = 'art-gallery'): void {
  if (!customElements.get(tagName)) {
    customElements.define(tagName, ArtGalleryElement);
  }
}
