import { createTranslator, detectBrowserLocale, resolveLocale } from '@art-gallery/shared';
import { GalleryEngine } from './scene/GalleryEngine.js';
import type { ExhibitionPayload } from './types.js';
import { ArtworkModal } from './ui/ArtworkModal.js';
import { applyExhibitionTheme } from './ui/dialogUtils.js';

export class ArtGalleryElement extends HTMLElement {
  static observedAttributes = ['exhibition', 'api-base', 'locale'];

  private engine: GalleryEngine | null = null;
  private modal: ArtworkModal | null = null;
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
          <button type="button" class="ag-btn ag-btn--primary" data-tour-next>${t('viewer.tourNext')}</button>
          <button type="button" class="ag-btn ag-btn--secondary" data-vr>${t('viewer.startVr')}</button>
        </div>
      </div>
    `;

    this.modal = new ArtworkModal(apiBase, locale, t);

    const canvas = this.querySelector<HTMLCanvasElement>('.ag-canvas');
    if (canvas) {
      this.engine = new GalleryEngine(
        canvas,
        {
          onSelectPlacement: (placement) => this.modal?.open(placement),
        },
        apiBase,
      );
      await this.engine.loadExhibition(this.payload);
    }

    const sortedPlacements = [...this.payload.placements].sort(
      (a, b) => (a.tourOrder ?? 999) - (b.tourOrder ?? 999),
    );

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

    const vrBtn = this.querySelector<HTMLButtonElement>('[data-vr]');
    vrBtn?.addEventListener('click', async () => {
      const ok = await this.engine?.enableVR();
      if (!ok && vrBtn) {
        vrBtn.textContent = t('viewer.vrUnavailable');
        vrBtn.disabled = true;
      }
    });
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
