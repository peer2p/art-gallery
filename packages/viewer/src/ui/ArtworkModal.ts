import { marked } from 'marked';
import {
  renderIcon,
  renderPropertyIcon,
  sanitizeHtml,
  type ExhibitionThemeConfig,
  type SupportedLocale,
  type TranslationKey,
  type Translator,
} from '@art-gallery/shared';
import type { ResolvedPlacement } from '../types.js';
import { IsolatedArtworkViewer } from '../scene/IsolatedArtworkViewer.js';
import { applyExhibitionTheme, enableDialogLightDismissFallback, formatPrice } from './dialogUtils.js';

const SALE_STATUS_KEYS: Record<ResolvedPlacement['artwork']['saleStatus'], TranslationKey> = {
  for_sale: 'saleStatus.for_sale',
  not_for_sale: 'saleStatus.not_for_sale',
  reserved: 'saleStatus.reserved',
  sold: 'saleStatus.sold',
};

export class ArtworkModal {
  private readonly dialog: HTMLDialogElement;
  private readonly iframeDialog: HTMLDialogElement;
  private isolatedViewer: IsolatedArtworkViewer | null = null;

  constructor(
    private readonly apiBase: string,
    private readonly locale: SupportedLocale,
    private readonly t: Translator,
    theme?: ExhibitionThemeConfig,
  ) {
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'ag-dialog';
    this.dialog.setAttribute('closedby', 'any');
    this.dialog.setAttribute('aria-labelledby', 'ag-modal-title');
    enableDialogLightDismissFallback(this.dialog);

    this.dialog.addEventListener('close', () => {
      this.isolatedViewer?.dispose();
      this.isolatedViewer = null;
    });

    this.iframeDialog = document.createElement('dialog');
    this.iframeDialog.className = 'ag-iframe-dialog';
    this.iframeDialog.setAttribute('closedby', 'any');
    enableDialogLightDismissFallback(this.iframeDialog);
    this.iframeDialog.addEventListener('close', () => {
      this.iframeDialog.innerHTML = '';
    });

    if (theme) {
      applyExhibitionTheme(this.dialog, theme);
      applyExhibitionTheme(this.iframeDialog, theme);
    }

    document.body.appendChild(this.dialog);
    document.body.appendChild(this.iframeDialog);
  }

  private openIframePopup(label: string, url: string): void {
    this.iframeDialog.innerHTML = `
      <div class="ag-iframe-shell">
        <div class="ag-iframe-header">
          <strong>${escapeHtml(label)}</strong>
          <div class="ag-iframe-header-actions">
            <a class="ag-btn ag-btn--secondary ag-btn--icon" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(this.t('viewer.openExternalNewTab'))}" title="${escapeHtml(this.t('viewer.openExternalNewTab'))}">${renderIcon('external-link', { size: 15 })}</a>
            <button type="button" class="ag-icon-btn" data-close-iframe aria-label="${escapeHtml(this.t('common.close'))}" title="${escapeHtml(this.t('common.close'))}">${renderIcon('x', { size: 16 })}</button>
          </div>
        </div>
        <iframe class="ag-iframe-frame" src="${escapeHtml(url)}" title="${escapeHtml(label)}" sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerpolicy="no-referrer"></iframe>
      </div>
    `;
    this.iframeDialog.querySelector('[data-close-iframe]')?.addEventListener('click', () => {
      this.iframeDialog.close();
    });
    this.iframeDialog.showModal();
  }

  public open(placement: ResolvedPlacement): void {
    this.isolatedViewer?.dispose();
    this.isolatedViewer = null;

    const { artwork, artist } = placement;
    const saleLabel = this.t(SALE_STATUS_KEYS[artwork.saleStatus]);
    const priceLabel =
      artwork.saleStatus === 'for_sale'
        ? formatPrice(artwork.priceCents, artwork.currency, artwork.showPrice, this.locale, this.t)
        : saleLabel;

    const descHtml = marked.parse(artwork.description || '', { async: false }) as string;
    const artistShortBioHtml = artist?.shortBio ? sanitizeHtml(artist.shortBio).trim() : '';
    const artistBioHtml = artist?.bio ? sanitizeHtml(artist.bio).trim() : '';

    this.dialog.innerHTML = `
      <div class="ag-modal-grid">
        <div class="ag-modal-stage">
          <canvas class="ag-isolated-canvas"></canvas>
          <span class="ag-modal-hint">${escapeHtml(this.t('viewer.modalOrbitHint'))}</span>
        </div>
        <div class="ag-modal-body">
          <div class="ag-modal-header">
            <div>
              <span class="ag-badge ag-badge--${artwork.saleStatus}">${escapeHtml(saleLabel)}</span>
              <h2 id="ag-modal-title">${escapeHtml(artwork.title)}</h2>
              ${
                artist
                  ? `<div class="ag-artist-row">
                      ${artist.avatarUrl ? `<img class="ag-artist-avatar" src="${escapeHtml(artist.avatarUrl)}" alt="${escapeHtml(artist.name)}" />` : ''}
                      <p class="ag-artist-line">${escapeHtml(artist.name)}${artwork.year ? ` · ${escapeHtml(artwork.year)}` : ''}</p>
                    </div>`
                  : ''
              }
            </div>
            <button type="button" class="ag-icon-btn" data-close aria-label="${escapeHtml(this.t('common.close'))}" title="${escapeHtml(this.t('common.close'))}">${renderIcon('x', { size: 16 })}</button>
          </div>

          <dl class="ag-meta-list">
            ${artwork.workNumber ? `<div><dt class="ag-meta-dt-icon">${renderPropertyIcon('workNumber')} ${escapeHtml(this.t('viewer.metaWorkNumber'))}</dt><dd>${escapeHtml(artwork.workNumber)}</dd></div>` : ''}
            ${artwork.year ? `<div><dt class="ag-meta-dt-icon">${renderPropertyIcon('year')} ${escapeHtml(this.t('viewer.metaYear'))}</dt><dd>${escapeHtml(artwork.year)}</dd></div>` : ''}
            ${artwork.medium ? `<div><dt class="ag-meta-dt-icon">${renderPropertyIcon('medium')} ${escapeHtml(this.t('viewer.metaMedium'))}</dt><dd>${escapeHtml(artwork.medium)}</dd></div>` : ''}
            <div><dt class="ag-meta-dt-icon">${renderPropertyIcon('dimensions')} ${escapeHtml(this.t('viewer.metaDimensions'))}</dt><dd>${artwork.widthCm} × ${artwork.heightCm}${artwork.kind === 'sculpture' ? ` × ${artwork.depthCm}` : ''} cm</dd></div>
            <div><dt class="ag-meta-dt-icon">${renderPropertyIcon('edition')} ${escapeHtml(this.t('viewer.metaEdition'))}</dt><dd>${escapeHtml(artwork.edition || String(artwork.editionSize ?? 1))}</dd></div>
            ${placement.frame ? `<div><dt class="ag-meta-dt-icon">${renderPropertyIcon('frame')} ${escapeHtml(this.t('viewer.metaFrame'))}</dt><dd>${escapeHtml(placement.frame.name)}</dd></div>` : ''}
            <div><dt class="ag-meta-dt-icon">${renderPropertyIcon('price')} ${escapeHtml(this.t('viewer.metaPriceStatus'))}</dt><dd><strong>${escapeHtml(priceLabel)}</strong></dd></div>
          </dl>

          <div class="ag-prose">${descHtml}</div>
          ${placement.curatorialNote ? `<blockquote class="ag-note">${escapeHtml(placement.curatorialNote)}</blockquote>` : ''}
          ${
            artist &&
            (artistShortBioHtml ||
              artistBioHtml ||
              artist.location ||
              artist.website ||
              (artist.externalLinks && artist.externalLinks.length > 0))
              ? `<section class="ag-artist-card">
                  <h3>${escapeHtml(this.t('viewer.artistSectionTitle'))}</h3>
                  <div class="ag-artist-row">
                    ${artist.avatarUrl ? `<img class="ag-artist-avatar" src="${escapeHtml(artist.avatarUrl)}" alt="${escapeHtml(artist.name)}" />` : ''}
                    <div>
                      <strong>${escapeHtml(artist.name)}</strong>${artist.location ? ` · <span class="ag-artist-line">${escapeHtml(artist.location)}</span>` : ''}
                    </div>
                  </div>
                  ${artistShortBioHtml ? `<div class="ag-artist-short-bio ag-prose">${artistShortBioHtml}</div>` : ''}
                  ${artistBioHtml ? `<div class="ag-artist-bio ag-prose">${artistBioHtml}</div>` : ''}
                  <div class="ag-artist-links">
                    ${
                      artist.website
                        ? `<button type="button" class="ag-btn ag-btn--secondary" data-iframe-url="${escapeHtml(artist.website)}" data-iframe-label="${escapeHtml(this.t('viewer.artistWebsite'))}" title="${escapeHtml(this.t('viewer.artistWebsite'))}">${renderIcon('globe', { size: 14 })} ${escapeHtml(this.t('viewer.artistWebsite'))}</button>`
                        : ''
                    }
                    ${(artist.externalLinks ?? [])
                      .map(
                        (link) =>
                          `<button type="button" class="ag-btn ag-btn--secondary" data-iframe-url="${escapeHtml(link.url)}" data-iframe-label="${escapeHtml(link.label)}" title="${escapeHtml(link.label)}">${renderIcon('external-link', { size: 14 })} ${escapeHtml(link.label)}</button>`,
                      )
                      .join('')}
                  </div>
                </section>`
              : ''
          }

          <div class="ag-actions">
            <button type="button" class="ag-btn ag-btn--secondary" data-like aria-label="${escapeHtml(this.t('backoffice.artworks.likes'))}" title="${escapeHtml(this.t('backoffice.artworks.likes'))}">
              ${renderIcon('heart', { size: 15 })} <span data-like-count>${artwork.likesCount}</span>
            </button>
            ${
              artwork.saleStatus === 'for_sale' && artwork.externalBuyUrl
                ? `<a class="ag-btn ag-btn--primary ag-btn--icon" href="${escapeHtml(artwork.externalBuyUrl)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(this.t('viewer.buyExternal'))}" title="${escapeHtml(this.t('viewer.buyExternal'))}">${renderIcon('shopping-bag', { size: 16 })}</a>`
                : ''
            }
            ${
              artwork.inquiryEnabled
                ? `<button type="button" class="ag-btn ag-btn--accent ag-btn--icon" data-toggle-inquiry aria-label="${escapeHtml(this.t('viewer.sendInquiry'))}" title="${escapeHtml(this.t('viewer.sendInquiry'))}">${renderIcon('mail', { size: 16 })}</button>`
                : ''
            }
          </div>

          <form class="ag-inquiry-form" hidden novalidate>
            <h3>${escapeHtml(this.t('viewer.inquiryHeading', { title: artwork.title }))}</h3>
            <div class="ag-field">
              <label for="inq-name">${escapeHtml(this.t('viewer.inquiryNameLabel'))}</label>
              <input id="inq-name" name="visitorName" type="text" required autocomplete="name" aria-invalid="false" />
              <div class="error-msg"><span role="img" aria-label="${escapeHtml(this.t('common.errorPrefix'))}">❌</span> ${escapeHtml(this.t('viewer.inquiryNameError'))}</div>
            </div>
            <div class="ag-field">
              <label for="inq-email">${escapeHtml(this.t('viewer.inquiryEmailLabel'))}</label>
              <span class="hint">${escapeHtml(this.t('viewer.inquiryEmailHint'))}</span>
              <input id="inq-email" name="visitorEmail" type="email" required autocomplete="email" aria-invalid="false" />
              <div class="error-msg"><span role="img" aria-label="${escapeHtml(this.t('common.errorPrefix'))}">❌</span> ${escapeHtml(this.t('viewer.inquiryEmailError'))}</div>
            </div>
            <div class="ag-field">
              <label for="inq-msg">${escapeHtml(this.t('viewer.inquiryMessageLabel'))}</label>
              <textarea id="inq-msg" name="message" rows="3" required aria-invalid="false">${escapeHtml(this.t('viewer.inquiryDefaultMessage', { title: artwork.title }))}</textarea>
              <div class="error-msg"><span role="img" aria-label="${escapeHtml(this.t('common.errorPrefix'))}">❌</span> ${escapeHtml(this.t('viewer.inquiryMessageError'))}</div>
            </div>
            <button type="submit" class="ag-btn ag-btn--primary">${escapeHtml(this.t('viewer.inquirySubmit'))}</button>
            <p class="ag-form-status" aria-live="polite"></p>
          </form>
        </div>
      </div>
    `;

    if (typeof this.dialog.showModal === 'function') {
      this.dialog.showModal();
    } else {
      this.dialog.setAttribute('open', '');
    }

    const isoCanvas = this.dialog.querySelector<HTMLCanvasElement>('.ag-isolated-canvas');
    if (isoCanvas) {
      try {
        this.isolatedViewer = new IsolatedArtworkViewer(isoCanvas, placement);
      } catch {
        // Keep modal accessible even if secondary WebGL context fails
      }
    }

    this.dialog.querySelector('[data-close]')?.addEventListener('click', () => this.dialog.close());

    this.dialog.querySelectorAll<HTMLButtonElement>('[data-iframe-url]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const url = btn.dataset.iframeUrl;
        const label = btn.dataset.iframeLabel ?? url ?? '';
        if (url) this.openIframePopup(label, url);
      });
    });

    const likeBtn = this.dialog.querySelector<HTMLButtonElement>('[data-like]');
    const likeCountEl = this.dialog.querySelector<HTMLSpanElement>('[data-like-count]');
    likeBtn?.addEventListener('click', async () => {
      try {
        const res = await fetch(`${this.apiBase}/api/public/artworks/${artwork.id}/like`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ exhibitionId: placement.exhibitionId }),
        });
        if (res.ok) {
          const data = (await res.json()) as { liked: boolean; likesCount: number };
          artwork.likesCount = data.likesCount;
          if (likeCountEl) likeCountEl.textContent = String(data.likesCount);
          likeBtn.dataset.liked = String(data.liked);
          return;
        }
      } catch {
        // Demo/offline fallback toggle
      }
      artwork.likesCount += 1;
      if (likeCountEl) likeCountEl.textContent = String(artwork.likesCount);
    });

    const inquiryForm = this.dialog.querySelector<HTMLFormElement>('.ag-inquiry-form');
    this.dialog.querySelector('[data-toggle-inquiry]')?.addEventListener('click', () => {
      if (inquiryForm) inquiryForm.hidden = !inquiryForm.hidden;
    });

    inquiryForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!inquiryForm.checkValidity()) {
        inquiryForm.reportValidity();
        return;
      }
      const statusEl = inquiryForm.querySelector<HTMLParagraphElement>('.ag-form-status');
      const fd = new FormData(inquiryForm);
      const payload = {
        exhibitionId: placement.exhibitionId,
        artworkId: artwork.id,
        type: artwork.saleStatus === 'for_sale' ? 'purchase' : 'info',
        visitorName: String(fd.get('visitorName') ?? ''),
        visitorEmail: String(fd.get('visitorEmail') ?? ''),
        message: String(fd.get('message') ?? ''),
      };
      try {
        const res = await fetch(`${this.apiBase}/api/public/inquiries`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (statusEl) {
          statusEl.textContent = res.ok ? this.t('viewer.inquirySuccess') : this.t('viewer.inquiryFailed');
        }
        if (res.ok) inquiryForm.reset();
      } catch {
        if (statusEl) statusEl.textContent = this.t('viewer.inquiryOffline');
      }
    });
  }

  public dispose(): void {
    this.isolatedViewer?.dispose();
    this.dialog.remove();
    this.iframeDialog.remove();
  }
}

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
