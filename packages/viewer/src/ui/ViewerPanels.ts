import { marked } from 'marked';
import {
  renderIcon,
  type SupportedLocale,
  type Translator,
} from '@art-gallery/shared';
import type { ExhibitionPayload, ResolvedPlacement } from '../types.js';
import {
  applyExhibitionTheme,
  closeDialogWithAnimation,
  enableDialogLightDismissFallback,
} from './dialogUtils.js';

export interface ViewerPanelsOptions {
  payload: ExhibitionPayload;
  sortedPlacements: ResolvedPlacement[];
  apiBase: string;
  locale: SupportedLocale;
  t: Translator;
  onSelectWork: (placementId: string, tourIndex: number) => void;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function resolveAssetUrl(url: string | null | undefined, apiBase: string): string | null {
  if (!url) return null;
  if (/^https?:\/\//i.test(url) || url.startsWith('data:') || url.startsWith('blob:')) {
    return url;
  }
  return `${apiBase}${url}`;
}

function formatDateRange(
  startsAt: string | null,
  endsAt: string | null,
  locale: SupportedLocale,
): string | null {
  const intlLocale = locale === 'de' ? 'de-DE' : 'en-US';
  const fmt = new Intl.DateTimeFormat(intlLocale, { dateStyle: 'medium' });

  const formatOne = (raw: string | null): string | null => {
    if (!raw) return null;
    const date = new Date(raw);
    return Number.isNaN(date.getTime()) ? null : fmt.format(date);
  };

  const start = formatOne(startsAt);
  const end = formatOne(endsAt);
  if (start && end) return `${start} – ${end}`;
  return start ?? end;
}

function openDialog(dialog: HTMLDialogElement): void {
  dialog.removeAttribute('data-closing');
  if (typeof dialog.showModal === 'function') {
    if (!dialog.open) {
      dialog.showModal();
    }
  } else {
    dialog.setAttribute('open', '');
  }
}

export class ViewerPanels {
  private readonly aboutDialog: HTMLDialogElement;
  private readonly helpDialog: HTMLDialogElement;
  private readonly worksDialog: HTMLDialogElement;
  private readonly options: ViewerPanelsOptions;

  constructor(options: ViewerPanelsOptions) {
    this.options = options;

    this.aboutDialog = this.createDialog('ag-panel-dialog ag-panel-dialog--about', 'ag-about-title');
    this.helpDialog = this.createDialog('ag-panel-dialog ag-panel-dialog--help', 'ag-help-title');
    this.worksDialog = this.createDialog('ag-panel-dialog ag-panel-dialog--drawer', 'ag-works-title');

    this.renderAbout();
    this.renderHelp();
    this.renderWorksList(-1);

    document.body.appendChild(this.aboutDialog);
    document.body.appendChild(this.helpDialog);
    document.body.appendChild(this.worksDialog);
  }

  private createDialog(className: string, labelledBy: string): HTMLDialogElement {
    const dialog = document.createElement('dialog');
    dialog.className = className;
    dialog.setAttribute('closedby', 'any');
    dialog.setAttribute('aria-labelledby', labelledBy);
    applyExhibitionTheme(dialog, this.options.payload.exhibition.themeConfig);
    enableDialogLightDismissFallback(dialog);
    return dialog;
  }

  private closeOthers(except: HTMLDialogElement): void {
    for (const dlg of [this.aboutDialog, this.helpDialog, this.worksDialog]) {
      if (dlg !== except && dlg.open) {
        void closeDialogWithAnimation(dlg);
      }
    }
  }

  public openAbout(): void {
    this.closeOthers(this.aboutDialog);
    openDialog(this.aboutDialog);
  }

  public openHelp(): void {
    this.closeOthers(this.helpDialog);
    openDialog(this.helpDialog);
  }

  public openWorksList(activeIndex = -1): void {
    this.closeOthers(this.worksDialog);
    this.updateActiveWork(activeIndex);
    openDialog(this.worksDialog);
  }

  public updateActiveWork(activeIndex: number): void {
    this.worksDialog.querySelectorAll<HTMLButtonElement>('[data-work-row]').forEach((row) => {
      const idx = Number(row.dataset.tourIndex);
      const isActive = Number.isFinite(idx) && idx === activeIndex;
      row.classList.toggle('is-active', isActive);
      if (isActive) {
        row.setAttribute('aria-current', 'true');
      } else {
        row.removeAttribute('aria-current');
      }
    });
  }

  private renderAbout(): void {
    const { payload, sortedPlacements, apiBase, locale, t } = this.options;
    const { exhibition } = payload;
    const posterUrl = resolveAssetUrl(exhibition.posterUrl, apiBase);
    const dateRange = formatDateRange(exhibition.startsAt, exhibition.endsAt, locale);
    const descHtml = exhibition.description.trim()
      ? (marked.parse(exhibition.description, { async: false }) as string)
      : `<p class="ag-panel-muted">${escapeHtml(t('viewer.aboutNoDescription'))}</p>`;

    const artistNames = [
      ...new Set(
        sortedPlacements
          .map((p) => p.artist?.name?.trim())
          .filter((name): name is string => Boolean(name)),
      ),
    ];

    this.aboutDialog.innerHTML = `
      <div class="ag-panel-shell">
        <header class="ag-panel-header">
          <div>
            <span class="ag-kicker">${escapeHtml(t('viewer.aboutPanelTitle'))}</span>
            <h2 id="ag-about-title">${escapeHtml(exhibition.title)}</h2>
            ${exhibition.subtitle ? `<p class="ag-panel-subtitle">${escapeHtml(exhibition.subtitle)}</p>` : ''}
          </div>
          <button
            type="button"
            class="ag-icon-btn"
            data-close-panel
            aria-label="${escapeHtml(t('common.close'))}"
            title="${escapeHtml(t('common.close'))}"
          >${renderIcon('x', { size: 16 })}</button>
        </header>
        <div class="ag-panel-body ag-panel-scroller">
          <div class="ag-about-layout ${posterUrl ? 'ag-about-layout--with-poster' : ''}">
            ${
              posterUrl
                ? `<div class="ag-about-poster-wrap">
                    <img
                      class="ag-about-poster"
                      src="${escapeHtml(posterUrl)}"
                      alt="${escapeHtml(exhibition.title)}"
                      decoding="async"
                    />
                  </div>`
                : ''
            }
            <div class="ag-about-details">
              <div class="ag-about-chips">
                ${
                  dateRange
                    ? `<span class="ag-chip" title="${escapeHtml(t('viewer.aboutExhibitionDates'))}">${renderIcon('calendar', { size: 14 })} ${escapeHtml(dateRange)}</span>`
                    : ''
                }
                <span class="ag-chip">${renderIcon('image', { size: 14 })} ${escapeHtml(t('viewer.aboutWorksCount', { count: sortedPlacements.length }))}</span>
              </div>
              <div class="ag-prose ag-about-description">${descHtml}</div>
              ${
                artistNames.length > 0
                  ? `<section class="ag-about-artists">
                      <h3>${escapeHtml(t('viewer.aboutArtistsTitle'))}</h3>
                      <div class="ag-artist-tags">
                        ${artistNames.map((name) => `<span class="ag-artist-tag">${escapeHtml(name)}</span>`).join('')}
                      </div>
                    </section>`
                  : ''
              }
            </div>
          </div>
        </div>
      </div>
    `;

    this.aboutDialog.querySelector('[data-close-panel]')?.addEventListener('click', () => {
      void closeDialogWithAnimation(this.aboutDialog);
    });
  }

  private renderHelp(): void {
    const { t } = this.options;

    this.helpDialog.innerHTML = `
      <div class="ag-panel-shell">
        <header class="ag-panel-header">
          <div>
            <span class="ag-kicker">${escapeHtml(t('viewer.kicker'))}</span>
            <h2 id="ag-help-title">${escapeHtml(t('viewer.helpPanelTitle'))}</h2>
            <p class="ag-panel-subtitle">${escapeHtml(t('viewer.helpSubtitle'))}</p>
          </div>
          <button
            type="button"
            class="ag-icon-btn"
            data-close-panel
            aria-label="${escapeHtml(t('common.close'))}"
            title="${escapeHtml(t('common.close'))}"
          >${renderIcon('x', { size: 16 })}</button>
        </header>
        <div class="ag-panel-body ag-panel-scroller">
          <div class="ag-help-grid">
            <article class="ag-help-card">
              <div class="ag-help-visual ag-keycaps" aria-hidden="true">
                <div class="ag-keycap-row"><kbd>W</kbd></div>
                <div class="ag-keycap-row"><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></div>
              </div>
              <div>
                <h3>${escapeHtml(t('viewer.helpMoveTitle'))}</h3>
                <p>${escapeHtml(t('viewer.helpMoveDesc'))}</p>
              </div>
            </article>
            <article class="ag-help-card">
              <div class="ag-help-visual" aria-hidden="true">${renderIcon('mouse', { size: 24 })}</div>
              <div>
                <h3>${escapeHtml(t('viewer.helpLookTitle'))}</h3>
                <p>${escapeHtml(t('viewer.helpLookDesc'))}</p>
              </div>
            </article>
            <article class="ag-help-card">
              <div class="ag-help-visual" aria-hidden="true">${renderIcon('compass', { size: 24 })}</div>
              <div>
                <h3>${escapeHtml(t('viewer.helpFloorTitle'))}</h3>
                <p>${escapeHtml(t('viewer.helpFloorDesc'))}</p>
              </div>
            </article>
            <article class="ag-help-card">
              <div class="ag-help-visual" aria-hidden="true">${renderIcon('eye', { size: 24 })}</div>
              <div>
                <h3>${escapeHtml(t('viewer.helpInspectTitle'))}</h3>
                <p>${escapeHtml(t('viewer.helpInspectDesc'))}</p>
              </div>
            </article>
            <article class="ag-help-card">
              <div class="ag-help-visual" aria-hidden="true">${renderIcon('list', { size: 24 })}</div>
              <div>
                <h3>${escapeHtml(t('viewer.helpTourTitle'))}</h3>
                <p>${escapeHtml(t('viewer.helpTourDesc'))}</p>
              </div>
            </article>
            <article class="ag-help-card">
              <div class="ag-help-visual" aria-hidden="true">${renderIcon('maximize', { size: 24 })}</div>
              <div>
                <h3>${escapeHtml(t('viewer.helpFullscreenTitle'))}</h3>
                <p>${escapeHtml(t('viewer.helpFullscreenDesc'))}</p>
              </div>
            </article>
          </div>
        </div>
      </div>
    `;

    this.helpDialog.querySelector('[data-close-panel]')?.addEventListener('click', () => {
      void closeDialogWithAnimation(this.helpDialog);
    });
  }

  private renderWorksList(activeIndex: number): void {
    const { sortedPlacements, apiBase, t } = this.options;

    const rowsHtml =
      sortedPlacements.length === 0
        ? `<p class="ag-panel-muted ag-works-empty">${escapeHtml(t('viewer.worksEmpty'))}</p>`
        : sortedPlacements
            .map((placement, index) => {
              const { artwork, artist } = placement;
              const thumbUrl = resolveAssetUrl(artwork.thumbnailUrl ?? artwork.primaryAssetUrl, apiBase);
              const artistName = artist?.name?.trim() || t('viewer.worksUnknownArtist');
              const isActive = index === activeIndex;
              const orderLabel = String(index + 1).padStart(2, '0');
              const fallbackBg = artwork.demoPalette?.[0] ?? artwork.canvasColor ?? '#e4e4e7';

              return `
                <button
                  type="button"
                  class="ag-works-row${isActive ? ' is-active' : ''}"
                  data-work-row
                  data-placement-id="${escapeHtml(placement.id)}"
                  data-tour-index="${index}"
                  ${isActive ? 'aria-current="true"' : ''}
                  aria-label="${escapeHtml(t('viewer.worksJumpTo', { title: artwork.title }))}"
                >
                  <span class="ag-works-thumb" style="${thumbUrl ? '' : `background:${escapeHtml(fallbackBg)}`}">
                    ${
                      thumbUrl
                        ? `<img
                            src="${escapeHtml(thumbUrl)}"
                            alt=""
                            width="64"
                            height="64"
                            loading="lazy"
                            decoding="async"
                          />`
                        : renderIcon('image', { size: 20 })
                    }
                  </span>
                  <span class="ag-works-info">
                    <span class="ag-works-artist">${escapeHtml(artistName)}</span>
                    <span class="ag-works-title">${escapeHtml(artwork.title)}</span>
                  </span>
                  <span class="ag-works-index" aria-hidden="true">${orderLabel}</span>
                </button>
              `;
            })
            .join('');

    this.worksDialog.innerHTML = `
      <div class="ag-panel-shell">
        <header class="ag-panel-header">
          <div>
            <div class="ag-works-title-row">
              <h2 id="ag-works-title">${escapeHtml(t('viewer.worksPanelTitle'))}</h2>
              <span class="ag-chip">${escapeHtml(t('viewer.worksCountBadge', { count: sortedPlacements.length }))}</span>
            </div>
          </div>
          <button
            type="button"
            class="ag-icon-btn"
            data-close-panel
            aria-label="${escapeHtml(t('common.close'))}"
            title="${escapeHtml(t('common.close'))}"
          >${renderIcon('x', { size: 16 })}</button>
        </header>
        <div class="ag-works-list ag-panel-scroller" role="list">
          ${rowsHtml}
        </div>
      </div>
    `;

    this.worksDialog.querySelector('[data-close-panel]')?.addEventListener('click', () => {
      void closeDialogWithAnimation(this.worksDialog);
    });

    this.worksDialog.querySelectorAll<HTMLButtonElement>('[data-work-row]').forEach((row) => {
      row.addEventListener('click', () => {
        const placementId = row.dataset.placementId;
        const idx = Number(row.dataset.tourIndex);
        if (!placementId) return;
        this.options.onSelectWork(placementId, Number.isFinite(idx) ? idx : -1);
        void closeDialogWithAnimation(this.worksDialog);
      });
    });
  }

  public dispose(): void {
    this.aboutDialog.remove();
    this.helpDialog.remove();
    this.worksDialog.remove();
  }
}
