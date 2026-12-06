import {
  appendUtmParams,
  formatCents,
  formatRichTextHtml,
  renderAlert,
  renderIcon,
  renderPropertyIcon,
  resolveLocalizedPurchaseTerms,
  sanitizeHtml,
  type AnalyticsEventType,
  type ExhibitionThemeConfig,
  type SupportedLocale,
  type TranslationKey,
  type Translator,
} from '@art-gallery/shared';
import type { ExhibitionCommerceContext, ResolvedPlacement } from '../types.js';
import { IsolatedArtworkViewer } from '../scene/IsolatedArtworkViewer.js';
import { applyExhibitionTheme, enableDialogLightDismissFallback, formatPrice } from './dialogUtils.js';
import { RoomPreviewDialog, type RoomPreviewTab } from './RoomPreviewDialog.js';
import { buildArtworkDeepLink, ShareDialog } from './ShareDialog.js';

const SALE_STATUS_KEYS: Record<ResolvedPlacement['artwork']['saleStatus'], TranslationKey> = {
  for_sale: 'saleStatus.for_sale',
  not_for_sale: 'saleStatus.not_for_sale',
  reserved: 'saleStatus.reserved',
  sold: 'saleStatus.sold',
};

export class ArtworkModal {
  private readonly dialog: HTMLDialogElement;
  private readonly iframeDialog: HTMLDialogElement;
  private readonly shareDialog: ShareDialog;
  private readonly roomPreviewDialog: RoomPreviewDialog;
  private isolatedViewer: IsolatedArtworkViewer | null = null;
  private activePlacement: ResolvedPlacement | null = null;

  constructor(
    private readonly apiBase: string,
    private readonly locale: SupportedLocale,
    private readonly t: Translator,
    theme?: ExhibitionThemeConfig,
    private readonly commerce?: ExhibitionCommerceContext,
    private readonly onAudioGuidePlayingChange?: (playing: boolean) => void,
  ) {
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'ag-dialog';
    this.dialog.setAttribute('closedby', 'any');
    this.dialog.setAttribute('aria-labelledby', 'ag-modal-title');
    enableDialogLightDismissFallback(this.dialog);

    this.dialog.addEventListener('close', () => {
      const guideAudio = this.dialog.querySelector<HTMLAudioElement>('[data-audio-guide-el]');
      if (guideAudio) {
        guideAudio.pause();
        guideAudio.currentTime = 0;
      }
      const modalVideo = this.dialog.querySelector<HTMLVideoElement>('[data-modal-video-el]');
      if (modalVideo) {
        modalVideo.pause();
      }
      this.onAudioGuidePlayingChange?.(false);
      this.isolatedViewer?.dispose();
      this.isolatedViewer = null;
      this.activePlacement = null;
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
    this.shareDialog = new ShareDialog(t, theme);
    this.roomPreviewDialog = new RoomPreviewDialog(apiBase, t, theme, commerce?.exhibitionSlug, () => {
      if ((this.dialog.open || this.dialog.hasAttribute('open')) && this.activePlacement && !this.isolatedViewer) {
        const isoCanvas = this.dialog.querySelector<HTMLCanvasElement>('.ag-isolated-canvas');
        if (isoCanvas) {
          try {
            this.isolatedViewer = new IsolatedArtworkViewer(isoCanvas, this.activePlacement);
          } catch {
            // Keep modal accessible even if secondary WebGL context fails
          }
        }
      }
    });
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

  private trackEvent(eventType: AnalyticsEventType, exhibitionId: string, artworkId?: string): void {
    if (!this.apiBase || typeof fetch !== 'function') return;
    void fetch(`${this.apiBase}/api/public/analytics/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventType, exhibitionId, artworkId: artworkId ?? null }),
      keepalive: true,
    }).catch(() => {
      // Best-effort privacy-first telemetry
    });
  }

  public open(placement: ResolvedPlacement): void {
    this.isolatedViewer?.dispose();
    this.isolatedViewer = null;
    this.activePlacement = placement;
    this.trackEvent('artwork_inspect', placement.exhibitionId, placement.artwork.id);

    const { artwork, artist } = placement;
    const commerceMode = this.commerce?.commerceMode ?? 'inquiry';
    const isShowcase = commerceMode === 'showcase';
    const hidePrices = isShowcase || Boolean(this.commerce?.hidePrices);
    const allowGeneralInquiries = this.commerce?.allowGeneralInquiries !== false;

    const saleLabel = this.t(SALE_STATUS_KEYS[artwork.saleStatus]);
    const priceLabel =
      artwork.saleStatus === 'for_sale'
        ? formatPrice(artwork.priceCents, artwork.currency, artwork.showPrice, this.locale, this.t)
        : saleLabel;

    const editionSize = artwork.editionSize ?? 1;
    const editionRemaining = Math.max(0, editionSize - (artwork.editionSoldCount ?? 0));
    const canDirectBuy =
      !isShowcase &&
      (commerceMode === 'direct_stripe' || commerceMode === 'mixed') &&
      Boolean(this.commerce?.stripeEnabled) &&
      Boolean(artwork.directBuyEnabled) &&
      artwork.saleStatus === 'for_sale' &&
      typeof artwork.priceCents === 'number' &&
      artwork.priceCents > 0 &&
      editionRemaining > 0;
    const isBlockedBySoftReserve = canDirectBuy && Boolean(artwork.isSoftReserved) && editionRemaining <= 1;
    const effectiveShippingCents = artwork.shippingCostCents ?? this.commerce?.defaultShippingCents ?? 0;
    const showExternalBuy =
      !isShowcase &&
      artwork.saleStatus === 'for_sale' &&
      Boolean(artwork.externalBuyUrl) &&
      (commerceMode === 'external' || commerceMode === 'mixed' || commerceMode === 'inquiry');
    const showInquiryBtn = isShowcase
      ? allowGeneralInquiries && artwork.inquiryEnabled
      : artwork.inquiryEnabled;
    const inquiryBtnLabel = isShowcase ? this.t('viewer.sendGeneralInquiry') : this.t('viewer.sendInquiry');

    const resolvedTerms = resolveLocalizedPurchaseTerms(
      this.commerce?.purchaseTermsOverride,
      this.commerce?.defaultPurchaseTerms,
      this.locale,
    );
    const effectiveHintMode =
      commerceMode === 'mixed'
        ? artwork.externalBuyUrl
          ? 'external'
          : 'inquiry'
        : commerceMode;
    const commerceHintKey = `viewer.commerceHint.${effectiveHintMode}` as TranslationKey;
    const hasDetailedTerms = Boolean(
      resolvedTerms.terms ||
        resolvedTerms.shippingNote ||
        resolvedTerms.pickupInfo ||
        this.commerce?.termsUrl ||
        this.commerce?.withdrawalPolicyUrl,
    );

    const resolvedExternalBuyUrl =
      showExternalBuy && artwork.externalBuyUrl
        ? appendUtmParams(artwork.externalBuyUrl, {
            source: this.commerce?.utmSource || 'art-gallery',
            medium: this.commerce?.utmMedium || '3d-exhibition',
            campaign: this.commerce?.exhibitionSlug || placement.exhibitionId,
            content: artwork.slug,
          })
        : null;

    const descHtml = formatRichTextHtml(artwork.description || '');
    const artistShortBioHtml = artist?.shortBio ? sanitizeHtml(artist.shortBio).trim() : '';
    const artistBioHtml = artist?.bio ? sanitizeHtml(artist.bio).trim() : '';

    const isVideoArtwork = artwork.kind === 'video' && Boolean(artwork.primaryAssetUrl);

    this.dialog.innerHTML = `
      <div class="ag-modal-grid">
        <div class="ag-modal-stage">
          ${
            isVideoArtwork
              ? `<video class="ag-modal-video" data-modal-video-el controls autoplay loop playsinline src="${escapeHtml(`${this.apiBase}${artwork.primaryAssetUrl}`)}"></video>`
              : '<canvas class="ag-isolated-canvas"></canvas>'
          }
          <span class="ag-modal-hint">${escapeHtml(this.t('viewer.modalOrbitHint'))}</span>
        </div>
        <div class="ag-modal-body">
          <div class="ag-modal-header">
            <div>
              ${!isShowcase ? `<span class="ag-badge ag-badge--${artwork.saleStatus}">${escapeHtml(saleLabel)}</span>` : ''}
              <h2 id="ag-modal-title" tabindex="-1">${escapeHtml(artwork.title)}</h2>
              ${
                artist
                  ? `<div class="ag-artist-row">
                      ${artist.avatarUrl ? `<img class="ag-artist-avatar" src="${escapeHtml(artist.avatarUrl)}" alt="${escapeHtml(artist.name)}" />` : ''}
                      <p class="ag-artist-line">${escapeHtml(artist.name)}${artwork.year ? ` · ${escapeHtml(artwork.year)}` : ''}</p>
                    </div>`
                  : ''
              }
            </div>
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="ag-icon-btn" data-share-artwork aria-label="${escapeHtml(this.t('viewer.share'))}" title="${escapeHtml(this.t('viewer.share'))}">${renderIcon('share-2', { size: 15 })}</button>
              <button type="button" class="ag-icon-btn" data-close aria-label="${escapeHtml(this.t('common.close'))}" title="${escapeHtml(this.t('common.close'))}">${renderIcon('x', { size: 16 })}</button>
            </div>
          </div>

          <dl class="ag-meta-list">
            ${artwork.workNumber ? `<div><dt class="ag-meta-dt-icon">${renderPropertyIcon('workNumber')} ${escapeHtml(this.t('viewer.metaWorkNumber'))}</dt><dd>${escapeHtml(artwork.workNumber)}</dd></div>` : ''}
            ${artwork.year ? `<div><dt class="ag-meta-dt-icon">${renderPropertyIcon('year')} ${escapeHtml(this.t('viewer.metaYear'))}</dt><dd>${escapeHtml(artwork.year)}</dd></div>` : ''}
            ${artwork.medium ? `<div><dt class="ag-meta-dt-icon">${renderPropertyIcon('medium')} ${escapeHtml(this.t('viewer.metaMedium'))}</dt><dd>${escapeHtml(artwork.medium)}</dd></div>` : ''}
            <div><dt class="ag-meta-dt-icon">${renderPropertyIcon('dimensions')} ${escapeHtml(this.t('viewer.metaDimensions'))}</dt><dd>${artwork.widthCm} × ${artwork.heightCm}${artwork.kind === 'sculpture' ? ` × ${artwork.depthCm}` : ''} cm</dd></div>
            <div><dt class="ag-meta-dt-icon">${renderPropertyIcon('edition')} ${escapeHtml(this.t('viewer.metaEdition'))}</dt><dd>${escapeHtml(artwork.edition || String(editionSize))}${!isShowcase && editionSize > 1 && artwork.saleStatus === 'for_sale' ? ` (${escapeHtml(this.t('viewer.editionAvailable', { remaining: editionRemaining, total: editionSize }))})` : ''}</dd></div>
            ${placement.frame ? `<div><dt class="ag-meta-dt-icon">${renderPropertyIcon('frame')} ${escapeHtml(this.t('viewer.metaFrame'))}</dt><dd>${escapeHtml(placement.frame.name)}</dd></div>` : ''}
            ${!hidePrices ? `<div><dt class="ag-meta-dt-icon">${renderPropertyIcon('price')} ${escapeHtml(this.t('viewer.metaPriceStatus'))}</dt><dd><strong>${escapeHtml(priceLabel)}</strong></dd></div>` : ''}
          </dl>

          ${
            placement.audioGuideUrl || artwork.audioGuideUrl
              ? `<div class="ag-audio-guide">
                  <div class="ag-audio-guide-label">
                    ${renderIcon('headphones', { size: 16 })}
                    <span>${escapeHtml(this.t('viewer.audioGuideTitle'))}</span>
                  </div>
                  <audio class="ag-audio-guide-player" data-audio-guide-el controls preload="metadata" src="${escapeHtml(`${this.apiBase}${placement.audioGuideUrl || artwork.audioGuideUrl}`)}"></audio>
                </div>`
              : ''
          }

          ${descHtml ? '<div class="ag-prose ag-artwork-description" data-artwork-description></div>' : ''}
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
            <button type="button" class="ag-btn ag-btn--secondary" data-view-in-room>
              ${renderIcon('armchair', { size: 15 })} ${escapeHtml(this.t('viewer.viewInRoom'))}
            </button>
            <button type="button" class="ag-btn ag-btn--secondary" data-like aria-label="${escapeHtml(this.t('backoffice.artworks.likes'))}" title="${escapeHtml(this.t('backoffice.artworks.likes'))}">
              ${renderIcon('heart', { size: 15 })} <span data-like-count>${artwork.likesCount}</span>
            </button>
            ${
              canDirectBuy && !isBlockedBySoftReserve
                ? `<button type="button" class="ag-btn ag-btn--primary" data-toggle-checkout>${renderIcon('shopping-bag', { size: 15 })} ${escapeHtml(this.t('viewer.buyNow'))}</button>`
                : ''
            }
            ${
              resolvedExternalBuyUrl
                ? `<a class="ag-btn ag-btn--primary ag-btn--icon" data-external-buy href="${escapeHtml(resolvedExternalBuyUrl)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(this.t('viewer.buyExternal'))}" title="${escapeHtml(this.t('viewer.buyExternal'))}">${renderIcon('shopping-bag', { size: 16 })}</a>`
                : ''
            }
            ${
              showInquiryBtn
                ? `<button type="button" class="ag-btn ag-btn--accent ag-btn--icon" data-toggle-inquiry aria-label="${escapeHtml(inquiryBtnLabel)}" title="${escapeHtml(inquiryBtnLabel)}">${renderIcon('mail', { size: 16 })}</button>`
                : ''
            }
          </div>

          ${
            isBlockedBySoftReserve
              ? renderAlert({
                  variant: 'warning',
                  compact: true,
                  className: 'ag-soft-reserved-alert',
                  message: this.t('viewer.checkoutReservedError'),
                })
              : ''
          }

          ${
            canDirectBuy && !isBlockedBySoftReserve
              ? `
                <form class="ag-checkout-form" hidden novalidate style="margin-top:12px;padding:12px;border-radius:8px;border:1px solid rgba(127,127,127,0.25);">
                  <h3 style="margin-top:0;">${escapeHtml(this.t('viewer.directCheckoutHeading'))}</h3>
                  <p style="margin:0 0 10px;font-size:0.9rem;">
                    <strong>${escapeHtml(priceLabel)}</strong> · ${
                      effectiveShippingCents > 0
                        ? escapeHtml(
                            this.t('viewer.shippingCost', {
                              amount: formatCents(effectiveShippingCents, artwork.currency, this.locale),
                            }),
                          )
                        : escapeHtml(this.t('viewer.shippingIncluded'))
                    }
                  </p>
                  ${
                    editionRemaining > 1
                      ? `<div class="ag-field">
                          <label for="chk-qty">${escapeHtml(this.t('viewer.checkoutQuantity'))}</label>
                          <input id="chk-qty" name="quantity" type="number" min="1" max="${editionRemaining}" value="1" />
                        </div>`
                      : `<input type="hidden" name="quantity" value="1" />`
                  }
                  <div class="ag-field">
                    <label for="chk-email">${escapeHtml(this.t('viewer.checkoutEmailLabel'))}</label>
                    <input id="chk-email" name="buyerEmail" type="email" autocomplete="email" />
                  </div>
                  <div class="ag-field">
                    <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;font-size:0.875rem;">
                      <input type="checkbox" name="acceptedTerms" required />
                      <span>
                        ${escapeHtml(this.t('viewer.acceptTermsLabel'))}
                        ${this.commerce?.termsUrl ? ` <a href="${escapeHtml(this.commerce.termsUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(this.t('viewer.legalTermsLink'))}</a>` : ''}
                      </span>
                    </label>
                  </div>
                  <div class="ag-field">
                    <label style="display:flex;align-items:flex-start;gap:8px;cursor:pointer;font-size:0.875rem;">
                      <input type="checkbox" name="acceptedWithdrawal" required />
                      <span>
                        ${escapeHtml(this.t('viewer.acceptWithdrawalLabel'))}
                        ${this.commerce?.withdrawalPolicyUrl ? ` <a href="${escapeHtml(this.commerce.withdrawalPolicyUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(this.t('viewer.legalWithdrawalLink'))}</a>` : ''}
                      </span>
                    </label>
                  </div>
                  <button type="submit" class="ag-btn ag-btn--primary" data-checkout-submit>${escapeHtml(this.t('viewer.payWithStripe'))}</button>
                  <div class="ag-checkout-status" aria-live="polite" style="margin-top:8px;"></div>
                </form>
              `
              : ''
          }

          <section class="ag-commerce-modalities" style="margin-top:12px;">
            ${renderAlert({
              variant: 'info',
              compact: true,
              className: 'ag-commerce-hint',
              message: this.t(commerceHintKey),
            })}
            ${
              !isShowcase && hasDetailedTerms
                ? `
                  <details class="ag-purchase-terms" style="margin-top:8px;padding:8px 12px;border-radius:8px;background:rgba(127,127,127,0.08);font-size:0.9rem;">
                    <summary style="cursor:pointer;font-weight:600;">${escapeHtml(this.t('viewer.purchaseTermsTitle'))}</summary>
                    <div style="margin-top:6px;display:flex;flex-direction:column;gap:6px;">
                      ${resolvedTerms.terms ? `<p style="margin:0;white-space:pre-line;">${escapeHtml(resolvedTerms.terms)}</p>` : ''}
                      ${resolvedTerms.shippingNote ? `<p style="margin:0;"><strong>${escapeHtml(this.t('viewer.shippingInfoLabel'))}:</strong> ${escapeHtml(resolvedTerms.shippingNote)}</p>` : ''}
                      ${resolvedTerms.pickupInfo ? `<p style="margin:0;"><strong>${escapeHtml(this.t('viewer.pickupInfoLabel'))}:</strong> ${escapeHtml(resolvedTerms.pickupInfo)}</p>` : ''}
                      ${
                        this.commerce?.termsUrl || this.commerce?.withdrawalPolicyUrl
                          ? `<div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:2px;">
                              ${this.commerce?.termsUrl ? `<a href="${escapeHtml(this.commerce.termsUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(this.t('viewer.legalTermsLink'))}</a>` : ''}
                              ${this.commerce?.withdrawalPolicyUrl ? `<a href="${escapeHtml(this.commerce.withdrawalPolicyUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(this.t('viewer.legalWithdrawalLink'))}</a>` : ''}
                            </div>`
                          : ''
                      }
                    </div>
                  </details>
                `
                : ''
            }
          </section>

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

    const descEl = this.dialog.querySelector<HTMLElement>('[data-artwork-description]');
    if (descEl && descHtml) {
      const setHtmlFn = (descEl as HTMLElement & { setHTML?: (html: string) => void }).setHTML;
      if ('setHTML' in Element.prototype && typeof setHtmlFn === 'function') {
        setHtmlFn.call(descEl, descHtml);
      } else {
        descEl.innerHTML = descHtml;
      }
    }

    const guideAudioEl = this.dialog.querySelector<HTMLAudioElement>('[data-audio-guide-el]');
    if (guideAudioEl) {
      guideAudioEl.addEventListener('play', () => this.onAudioGuidePlayingChange?.(true));
      guideAudioEl.addEventListener('pause', () => this.onAudioGuidePlayingChange?.(false));
      guideAudioEl.addEventListener('ended', () => this.onAudioGuidePlayingChange?.(false));
    }

    this.dialog.querySelector('[data-share-artwork]')?.addEventListener('click', () => {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const exSlug = this.commerce?.exhibitionSlug ?? '';
      const shareUrl = exSlug
        ? buildArtworkDeepLink(origin, exSlug, artwork.slug)
        : typeof window !== 'undefined'
          ? window.location.href
          : '';
      void this.shareDialog.open(shareUrl, artwork.title);
    });

    if (typeof this.dialog.showModal === 'function') {
      this.dialog.showModal();
    } else {
      this.dialog.setAttribute('open', '');
    }
    this.dialog.querySelector<HTMLElement>('#ag-modal-title')?.focus({ preventScroll: true });

    const modalVideoEl = this.dialog.querySelector<HTMLVideoElement>('[data-modal-video-el]');
    if (modalVideoEl) {
      modalVideoEl.addEventListener('play', () => {
        if (!modalVideoEl.muted) this.onAudioGuidePlayingChange?.(true);
      });
      modalVideoEl.addEventListener('volumechange', () => {
        this.onAudioGuidePlayingChange?.(!modalVideoEl.paused && !modalVideoEl.muted);
      });
      modalVideoEl.addEventListener('pause', () => this.onAudioGuidePlayingChange?.(false));
      modalVideoEl.addEventListener('ended', () => this.onAudioGuidePlayingChange?.(false));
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

    this.dialog.querySelector('[data-view-in-room]')?.addEventListener('click', () => {
      this.openRoomPreview(placement, 'staging');
    });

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

    this.dialog.querySelector('[data-external-buy]')?.addEventListener('click', () => {
      this.trackEvent('external_buy_click', placement.exhibitionId, artwork.id);
    });

    const checkoutForm = this.dialog.querySelector<HTMLFormElement>('.ag-checkout-form');
    this.dialog.querySelector('[data-toggle-checkout]')?.addEventListener('click', () => {
      if (checkoutForm) {
        checkoutForm.hidden = !checkoutForm.hidden;
      }
    });

    checkoutForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const statusHost = checkoutForm.querySelector<HTMLElement>('.ag-checkout-status');
      const submitBtn = checkoutForm.querySelector<HTMLButtonElement>('[data-checkout-submit]');
      const fd = new FormData(checkoutForm);
      const acceptedTerms = fd.get('acceptedTerms') === 'on';
      const acceptedWithdrawal = fd.get('acceptedWithdrawal') === 'on';

      if (!acceptedTerms || !acceptedWithdrawal) {
        if (statusHost) {
          statusHost.innerHTML = renderAlert({
            variant: 'danger',
            compact: true,
            message: this.t('viewer.legalConsentRequired'),
          });
        }
        return;
      }

      if (submitBtn) submitBtn.disabled = true;
      if (statusHost) {
        statusHost.innerHTML = renderAlert({
          variant: 'info',
          compact: true,
          message: this.t('viewer.checkoutRedirecting'),
        });
      }

      try {
        const res = await fetch(`${this.apiBase}/api/public/checkout/stripe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            exhibitionId: placement.exhibitionId,
            artworkId: artwork.id,
            quantity: Math.max(1, Number(fd.get('quantity') ?? 1) || 1),
            buyerEmail: String(fd.get('buyerEmail') ?? '').trim(),
            acceptedTerms: true,
            acceptedWithdrawal: true,
            locale: this.locale,
          }),
        });
        if (res.status === 409) {
          if (statusHost) {
            statusHost.innerHTML = renderAlert({
              variant: 'warning',
              compact: true,
              message: this.t('viewer.checkoutReservedError'),
            });
          }
          if (submitBtn) submitBtn.disabled = false;
          return;
        }
        if (!res.ok) {
          if (statusHost) {
            statusHost.innerHTML = renderAlert({
              variant: 'danger',
              compact: true,
              message: this.t('viewer.checkoutUnavailable'),
            });
          }
          if (submitBtn) submitBtn.disabled = false;
          return;
        }
        const data = (await res.json()) as { checkoutUrl?: string };
        if (data.checkoutUrl) {
          window.location.assign(data.checkoutUrl);
        }
      } catch {
        if (statusHost) {
          statusHost.innerHTML = renderAlert({
            variant: 'danger',
            compact: true,
            message: this.t('viewer.checkoutUnavailable'),
          });
        }
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    const inquiryForm = this.dialog.querySelector<HTMLFormElement>('.ag-inquiry-form');
    this.dialog.querySelector('[data-toggle-inquiry]')?.addEventListener('click', () => {
      if (inquiryForm) {
        const opening = inquiryForm.hidden;
        inquiryForm.hidden = !inquiryForm.hidden;
        if (opening) {
          this.trackEvent('inquiry_start', placement.exhibitionId, artwork.id);
        }
      }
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
        if (res.ok) {
          this.trackEvent('inquiry_submit', placement.exhibitionId, artwork.id);
          inquiryForm.reset();
        }
      } catch {
        if (statusEl) statusEl.textContent = this.t('viewer.inquiryOffline');
      }
    });
  }

  public openRoomPreview(placement: ResolvedPlacement, tab: RoomPreviewTab = 'staging'): void {
    // Release the secondary WebGL context before opening the room/AR preview to stay within mobile memory budgets
    this.isolatedViewer?.dispose();
    this.isolatedViewer = null;
    void this.roomPreviewDialog.open(placement, tab);
  }

  public dispose(): void {
    this.isolatedViewer?.dispose();
    this.isolatedViewer = null;
    this.activePlacement = null;
    this.shareDialog.dispose();
    this.roomPreviewDialog.dispose();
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
