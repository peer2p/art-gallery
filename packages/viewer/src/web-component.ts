import { createTranslator, detectBrowserLocale, resolveLocale } from '@art-gallery/shared';
import { AmbientAudioPlayer, type AmbientAudioTrackSource } from './audio/AmbientAudioPlayer.js';
import { sortPlacementsForTour, type GuidedTourState } from './scene/CameraTourController.js';
import { GalleryEngine } from './scene/GalleryEngine.js';
import { isVrSupported } from './scene/vrSupport.js';
import type { ExhibitionPayload } from './types.js';
import { ArtworkModal } from './ui/ArtworkModal.js';
import { applyExhibitionTheme } from './ui/dialogUtils.js';

export class ArtGalleryElement extends HTMLElement {
  static observedAttributes = ['exhibition', 'api-base', 'locale'];

  private engine: GalleryEngine | null = null;
  private modal: ArtworkModal | null = null;
  private audioPlayer: AmbientAudioPlayer | null = null;
  private payload: ExhibitionPayload | null = null;
  private tourIndex = -1;

  async connectedCallback(): Promise<void> {
    if (this.engine) return;

    const slug = this.getAttribute('exhibition') ?? '';
    const apiBase = this.getAttribute('api-base') ?? '';
    const localeAttr = this.getAttribute('locale');
    const locale = localeAttr ? resolveLocale(localeAttr) : detectBrowserLocale();
    const t = createTranslator(locale);

    this.payload = slug ? await this.fetchExhibition(slug, apiBase) : null;
    if (!this.payload) {
      this.innerHTML = `
        <div class="ag-directory">
          <div class="ag-dir-header">
            <div>
              <span class="ag-kicker">${t('viewer.kicker')}</span>
              <h1>${t('viewer.exhibitionNotFound')}</h1>
            </div>
            <a class="ag-btn ag-btn--secondary" href="/" data-back-dir>${t('viewer.backToDirectory')}</a>
          </div>
        </div>
      `;
      return;
    }

    applyExhibitionTheme(this, this.payload.exhibition.themeConfig);

    const rawTourSpeed = this.payload.exhibition.sceneConfig.guidedTourSpeed;
    const guidedTourSpeed =
      typeof rawTourSpeed === 'number' && Number.isFinite(rawTourSpeed)
        ? Math.max(0, rawTourSpeed)
        : this.payload.exhibition.sceneConfig.guidedTourEnabled === false
          ? 0
          : 1.2;
    const offerGuidedTour = guidedTourSpeed > 0 && this.payload.placements.length > 0;
    const audioTracks = this.resolveAudioTracks(this.payload);
    const hasAudio = audioTracks.length > 0;
    const rawInitialVolume = this.payload.exhibition.sceneConfig.ambientAudioVolume;
    const initialAudioVolume =
      typeof rawInitialVolume === 'number' && Number.isFinite(rawInitialVolume)
        ? Math.max(0, Math.min(1, rawInitialVolume))
        : 0.35;
    const initialAudioPercent = Math.round(initialAudioVolume * 100);

    this.innerHTML = `
      <div class="ag-stage">
        <canvas class="ag-canvas"></canvas>
        <div class="ag-hud">
          <div class="ag-hud-top">
            <a class="ag-back-link" href="/" data-back-dir>${t('viewer.backToDirectory')}</a>
            <h1>${this.payload.exhibition.title}</h1>
            <p>${this.payload.exhibition.subtitle || t('viewer.controlsHint')}</p>
          </div>
        </div>
        <div class="ag-toolbar">
          <button type="button" class="ag-btn ag-btn--secondary" data-tour-prev>${t('viewer.tourPrev')}</button>
          <button type="button" class="ag-btn ag-btn--secondary" data-tour-next>${t('viewer.tourNext')}</button>
          ${
            offerGuidedTour
              ? `<button type="button" class="ag-btn ag-btn--accent" data-guided-tour aria-pressed="false">${t('viewer.guidedTourStart')}</button>`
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
                  >${initialAudioPercent > 0 ? '🔊' : '🔇'}</button>
                  <input
                    type="range"
                    class="ag-audio-slider"
                    data-audio-slider
                    min="0"
                    max="100"
                    step="1"
                    value="${initialAudioPercent}"
                    aria-label="${t('viewer.audioVolume')}"
                  />
                </div>`
              : ''
          }
        </div>
      </div>
    `;

    this.modal = new ArtworkModal(apiBase, locale, t, this.payload.exhibition.themeConfig);

    const guidedTourBtn = this.querySelector<HTMLButtonElement>('[data-guided-tour]');
    const updateGuidedTourButton = (state: GuidedTourState, currentIndex: number) => {
      this.tourIndex = currentIndex;
      if (!guidedTourBtn) return;
      if (state === 'playing') {
        guidedTourBtn.textContent = t('viewer.guidedTourPause');
        guidedTourBtn.setAttribute('aria-pressed', 'true');
      } else if (state === 'paused') {
        guidedTourBtn.textContent = t('viewer.guidedTourResume');
        guidedTourBtn.setAttribute('aria-pressed', 'false');
      } else {
        guidedTourBtn.textContent = t('viewer.guidedTourStart');
        guidedTourBtn.setAttribute('aria-pressed', 'false');
      }
    };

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
    }

    const sortedPlacements =
      this.engine?.getSortedTourPlacements() ??
      sortPlacementsForTour(this.payload.placements, {
        mode: this.payload.exhibition.sceneConfig.tourOrderMode ?? 'room_clockwise',
      });

    this.querySelector('[data-tour-next]')?.addEventListener('click', () => {
      if (!sortedPlacements.length) return;
      this.tourIndex = (this.tourIndex + 1) % sortedPlacements.length;
      this.engine?.focusPlacement(sortedPlacements[this.tourIndex].id);
    });

    this.querySelector('[data-tour-prev]')?.addEventListener('click', () => {
      if (!sortedPlacements.length) return;
      this.tourIndex = (this.tourIndex - 1 + sortedPlacements.length) % sortedPlacements.length;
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
          audioToggleBtn.textContent = isMuted ? '🔇' : percent < 50 ? '🔉' : '🔊';
          const label = isMuted ? t('viewer.audioUnmute') : t('viewer.audioMute');
          audioToggleBtn.setAttribute('aria-label', label);
          audioToggleBtn.title = label;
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
      vrBtn.className = 'ag-btn ag-btn--secondary';
      vrBtn.dataset.vr = '';
      vrBtn.textContent = t('viewer.startVr');
      vrBtn.addEventListener('click', async () => {
        const ok = await this.engine?.enableVR();
        if (!ok) {
          vrBtn.textContent = t('viewer.vrUnavailable');
          vrBtn.disabled = true;
        }
      });
      toolbar.appendChild(vrBtn);
    });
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
    this.audioPlayer?.dispose();
    this.audioPlayer = null;
    this.engine?.dispose();
    this.engine = null;
    this.modal?.dispose();
    this.modal = null;
  }
}

export function registerArtGalleryElement(tagName = 'art-gallery'): void {
  if (!customElements.get(tagName)) {
    customElements.define(tagName, ArtGalleryElement);
  }
}
