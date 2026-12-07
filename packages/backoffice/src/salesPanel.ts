import {
  calculateSaleSplit,
  formatBpsPercent,
  formatCents,
  renderAlert,
  renderEntityIcon,
  renderIcon,
  type CommissionBase,
  type SupportedLocale,
  type TranslationKey,
  type Translator,
} from '@art-gallery/shared';
import { api, type ApiEntity } from './api.js';
import { bindHelpTriggers, renderHelpButton } from './helpDialog.js';
import { enhanceFormAccessibility } from './formUx.js';
import { renderPrimaryCell } from './listController.js';
import { showToast } from './toast.js';

export interface SalePrefill {
  inquiryId?: string;
  exhibitionId?: string | null;
  artworkId?: string;
  buyerName?: string;
  buyerEmail?: string;
  grossAmountCents?: number | null;
}

function escapeHtml(input: string): string {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export async function mountSalesPanel(
  container: HTMLElement,
  t: Translator,
  locale: SupportedLocale,
  prefill?: SalePrefill,
): Promise<void> {
  let statusMsg = '';
  let statusIsError = false;
  let showForm = Boolean(prefill);
  let filterChannel = '';
  let filterPayout = '';
  let activePrefill: SalePrefill | undefined = prefill;

  const [artworkList, exhibitionList, commerceSettings] = await Promise.all([
    api.listAll<ApiEntity>('artworks').catch(() => [] as ApiEntity[]),
    api.listAll<ApiEntity>('exhibitions').catch(() => [] as ApiEntity[]),
    api.getCommerceSettings().catch(() => ({
      defaultCurrency: 'EUR',
      defaultTaxRateBps: 700,
      defaultCommissionBps: 3000,
      defaultCommissionBase: 'net_after_tax' as CommissionBase,
      termsUrl: null,
      withdrawalPolicyUrl: null,
      defaultPurchaseTerms: {
        termsDe: '',
        termsEn: '',
        shippingNoteDe: '',
        shippingNoteEn: '',
        pickupInfoDe: '',
        pickupInfoEn: '',
      },
      outboundWebhookUrls: [] as string[],
      webhookSecret: '',
      utmSource: 'art-gallery',
      utmMedium: '3d-exhibition',
    })),
  ]);

  const render = async () => {
    const data = await api.listSales({
      channel: filterChannel || undefined,
      artistPayoutStatus: filterPayout || undefined,
    });
    const { items, summary } = data;
    const csvUrl = api.getSalesCsvExportUrl(locale, {
      channel: filterChannel || undefined,
      artistPayoutStatus: filterPayout || undefined,
    });

    const prefillArtwork = activePrefill?.artworkId
      ? artworkList.find((a) => String(a.id) === activePrefill?.artworkId)
      : undefined;
    const initialGrossEur =
      activePrefill?.grossAmountCents != null
        ? (activePrefill.grossAmountCents / 100).toFixed(2)
        : prefillArtwork && typeof prefillArtwork.priceCents === 'number'
          ? (Number(prefillArtwork.priceCents) / 100).toFixed(2)
          : '';

    container.innerHTML = `
      <div class="bo-grid">
        ${statusMsg ? renderAlert({ variant: statusIsError ? 'danger' : 'success', message: statusMsg }) : ''}

        <div class="bo-card">
          <div class="bo-form-header">
            <h2 class="bo-heading-icon">${renderEntityIcon('sales', { size: 18 })} ${escapeHtml(t('backoffice.sales.title'))}</h2>
            <div class="bo-inline-actions">
              <button type="button" class="bo-btn bo-btn--primary" data-toggle-sale-form>
                ${renderIcon('plus', { size: 15 })} ${escapeHtml(t('backoffice.sales.recordSale'))}
              </button>
              <a class="bo-btn bo-btn--secondary" href="${escapeHtml(csvUrl)}" download>
                ${renderIcon('file-text', { size: 15 })} ${escapeHtml(t('backoffice.sales.exportCsv'))}
              </a>
              ${renderHelpButton('sales', t)}
            </div>
          </div>

          <div class="bo-stats-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin:12px 0 18px;">
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.sales.totalGross'))}</div>
              <div style="font-size:20px;font-weight:700;">${escapeHtml(formatCents(summary.totalGrossCents, summary.currency, locale))}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.sales.totalGalleryShare'))}</div>
              <div style="font-size:20px;font-weight:700;">${escapeHtml(formatCents(summary.totalGalleryShareCents, summary.currency, locale))}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.sales.totalArtistShare'))}</div>
              <div style="font-size:20px;font-weight:700;">${escapeHtml(formatCents(summary.totalArtistShareCents, summary.currency, locale))}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.sales.unpaidArtistShare'))}</div>
              <div style="font-size:20px;font-weight:700;color:#b45309;">${escapeHtml(formatCents(summary.unpaidArtistShareCents, summary.currency, locale))}</div>
            </div>
          </div>

          ${
            showForm
              ? `
                <form class="bo-card" style="margin:0 0 18px;border:1px solid var(--bo-border,#ddd);" data-record-sale-form>
                  <div class="bo-form-header">
                    <h3 class="bo-heading-icon">${renderIcon('euro', { size: 16 })} ${escapeHtml(t('backoffice.sales.formTitle'))}</h3>
                  </div>
                  ${activePrefill?.inquiryId ? `<input type="hidden" name="inquiryId" value="${escapeHtml(activePrefill.inquiryId)}" />` : ''}

                  <fieldset class="bo-fieldset">
                    <legend>${escapeHtml(t('backoffice.sales.artworkSection'))}</legend>
                    <div class="bo-row bo-row--2">
                      <div class="bo-field">
                        <label>${escapeHtml(t('backoffice.sales.fieldArtwork'))}</label>
                        <select name="artworkId" required>
                          ${artworkList
                            .map(
                              (a) =>
                                `<option value="${escapeHtml(String(a.id))}" ${activePrefill?.artworkId === String(a.id) ? 'selected' : ''}>${escapeHtml(String(a.title ?? a.id))}</option>`,
                            )
                            .join('')}
                        </select>
                      </div>
                      <div class="bo-field">
                        <label>${escapeHtml(t('backoffice.sales.fieldExhibition'))}</label>
                        <select name="exhibitionId">
                          <option value="">${escapeHtml(t('backoffice.sales.fieldExhibitionNone'))}</option>
                          ${exhibitionList
                            .map(
                              (ex) =>
                                `<option value="${escapeHtml(String(ex.id))}" ${activePrefill?.exhibitionId === String(ex.id) ? 'selected' : ''}>${escapeHtml(String(ex.title ?? ex.id))}</option>`,
                            )
                            .join('')}
                        </select>
                      </div>
                    </div>
                    <div class="bo-row bo-row--2">
                      <div class="bo-field">
                        <label>${escapeHtml(t('backoffice.sales.fieldChannel'))}</label>
                        <select name="channel">
                          <option value="inquiry" ${activePrefill?.inquiryId ? 'selected' : ''}>${escapeHtml(t('saleChannel.inquiry'))}</option>
                          <option value="offline">${escapeHtml(t('saleChannel.offline'))}</option>
                          <option value="external">${escapeHtml(t('saleChannel.external'))}</option>
                          <option value="direct_stripe">${escapeHtml(t('saleChannel.direct_stripe'))}</option>
                        </select>
                      </div>
                      <div class="bo-field">
                        <label>${escapeHtml(t('backoffice.sales.fieldQuantity'))}</label>
                        <input name="quantity" type="number" min="1" step="1" value="1" required />
                      </div>
                    </div>
                  </fieldset>

                  <fieldset class="bo-fieldset">
                    <legend>${escapeHtml(t('backoffice.sales.pricingSection'))}</legend>
                    <div class="bo-row bo-row--3">
                      <div class="bo-field">
                        <label>${escapeHtml(t('backoffice.sales.fieldGrossPrice'))} (${escapeHtml(commerceSettings.defaultCurrency)})</label>
                        <input name="grossEur" type="number" min="0" step="0.01" value="${escapeHtml(initialGrossEur)}" required />
                      </div>
                      <div class="bo-field">
                        <label>${escapeHtml(t('backoffice.sales.fieldShipping'))} (${escapeHtml(commerceSettings.defaultCurrency)})</label>
                        <input name="shippingEur" type="number" min="0" step="0.01" value="0" />
                      </div>
                      <div class="bo-field">
                        <label>${escapeHtml(t('backoffice.sales.fieldPaymentFee'))} (${escapeHtml(commerceSettings.defaultCurrency)})</label>
                        <input name="paymentFeeEur" type="number" min="0" step="0.01" value="0" />
                      </div>
                    </div>
                    <div class="bo-row bo-row--3">
                      <div class="bo-field">
                        <label>${escapeHtml(t('backoffice.sales.fieldTaxRatePct'))}</label>
                        <input name="taxRatePct" type="number" min="0" max="100" step="0.1" value="${escapeHtml(String(commerceSettings.defaultTaxRateBps / 100))}" />
                      </div>
                      <div class="bo-field">
                        <label>${escapeHtml(t('backoffice.sales.fieldCommissionPct'))}</label>
                        <input name="commissionPct" type="number" min="0" max="100" step="0.1" value="${escapeHtml(String(commerceSettings.defaultCommissionBps / 100))}" />
                      </div>
                      <div class="bo-field">
                        <label>${escapeHtml(t('backoffice.sales.fieldCommissionBase'))}</label>
                        <select name="commissionBase">
                          <option value="net_after_tax" ${commerceSettings.defaultCommissionBase === 'net_after_tax' ? 'selected' : ''}>${escapeHtml(t('commissionBase.net_after_tax'))}</option>
                          <option value="gross" ${commerceSettings.defaultCommissionBase === 'gross' ? 'selected' : ''}>${escapeHtml(t('commissionBase.gross'))}</option>
                          <option value="net_after_fees" ${commerceSettings.defaultCommissionBase === 'net_after_fees' ? 'selected' : ''}>${escapeHtml(t('commissionBase.net_after_fees'))}</option>
                        </select>
                      </div>
                    </div>
                    <p class="bo-split-preview" data-split-preview role="status" aria-live="polite"></p>
                  </fieldset>

                  <fieldset class="bo-fieldset">
                    <legend>${escapeHtml(t('backoffice.sales.buyerSection'))}</legend>
                    <div class="bo-row bo-row--2">
                      <div class="bo-field">
                        <label>${escapeHtml(t('backoffice.sales.fieldBuyerName'))}</label>
                        <input name="buyerName" type="text" autocomplete="name" value="${escapeHtml(activePrefill?.buyerName ?? '')}" required />
                      </div>
                      <div class="bo-field">
                        <label>${escapeHtml(t('backoffice.sales.fieldBuyerEmail'))}</label>
                        <input name="buyerEmail" type="email" autocomplete="email" value="${escapeHtml(activePrefill?.buyerEmail ?? '')}" />
                      </div>
                    </div>
                    <div class="bo-row bo-row--2">
                      <div class="bo-field">
                        <label>${escapeHtml(t('backoffice.sales.fieldBuyerCountry'))}</label>
                        <input name="buyerCountry" type="text" placeholder="DE" />
                      </div>
                      <div class="bo-field">
                        <label>${escapeHtml(t('backoffice.sales.fieldPaymentStatus'))}</label>
                        <select name="paymentStatus">
                          <option value="paid">${escapeHtml(t('salePaymentStatus.paid'))}</option>
                          <option value="pending">${escapeHtml(t('salePaymentStatus.pending'))}</option>
                        </select>
                      </div>
                    </div>
                    <div class="bo-field">
                      <label>${escapeHtml(t('backoffice.sales.fieldNotes'))}</label>
                      <textarea name="notes" rows="2"></textarea>
                    </div>
                    <div class="bo-checkbox-row">
                      <label>
                        <input name="markArtworkSold" type="checkbox" checked />
                        ${escapeHtml(t('backoffice.sales.fieldMarkArtworkSold'))}
                      </label>
                    </div>
                  </fieldset>

                  <div class="bo-form-actions">
                    <button type="submit" class="bo-btn bo-btn--primary">${renderIcon('save', { size: 15 })} ${escapeHtml(t('common.save'))}</button>
                    <button type="button" class="bo-btn bo-btn--secondary" data-cancel-sale-form>${escapeHtml(t('common.cancel'))}</button>
                  </div>
                </form>
              `
              : ''
          }

          <div class="bo-inline-actions" style="margin-bottom:12px;">
            <select data-filter-channel aria-label="${escapeHtml(t('backoffice.sales.colChannel'))}">
              <option value="">${escapeHtml(t('backoffice.sales.filterAllChannels'))}</option>
              <option value="inquiry" ${filterChannel === 'inquiry' ? 'selected' : ''}>${escapeHtml(t('saleChannel.inquiry'))}</option>
              <option value="offline" ${filterChannel === 'offline' ? 'selected' : ''}>${escapeHtml(t('saleChannel.offline'))}</option>
              <option value="external" ${filterChannel === 'external' ? 'selected' : ''}>${escapeHtml(t('saleChannel.external'))}</option>
              <option value="direct_stripe" ${filterChannel === 'direct_stripe' ? 'selected' : ''}>${escapeHtml(t('saleChannel.direct_stripe'))}</option>
            </select>
            <select data-filter-payout aria-label="${escapeHtml(t('backoffice.sales.colPayout'))}">
              <option value="">${escapeHtml(t('backoffice.sales.filterAllPayouts'))}</option>
              <option value="unpaid" ${filterPayout === 'unpaid' ? 'selected' : ''}>${escapeHtml(t('artistPayoutStatus.unpaid'))}</option>
              <option value="scheduled" ${filterPayout === 'scheduled' ? 'selected' : ''}>${escapeHtml(t('artistPayoutStatus.scheduled'))}</option>
              <option value="paid" ${filterPayout === 'paid' ? 'selected' : ''}>${escapeHtml(t('artistPayoutStatus.paid'))}</option>
            </select>
          </div>

          ${
            items.length === 0
              ? `<p class="bo-muted">${escapeHtml(t('backoffice.sales.empty'))}</p>`
              : `
                <div style="overflow-x:auto;">
                  <table class="bo-table">
                    <thead>
                      <tr>
                        <th>${escapeHtml(t('backoffice.sales.colSaleNumber'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colDate'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colArtwork'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colArtist'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colChannel'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colGross'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colCommission'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colGalleryShare'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colArtistShare'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colPayment'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colPayout'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colActions'))}</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${items
                        .map(
                          (s) => `
                            <tr>
                              <td><code>${escapeHtml(s.saleNumber)}</code></td>
                              <td>${escapeHtml(String(s.soldAt).slice(0, 10))}</td>
                              <td>${renderPrimaryCell(s.artworkTitle)}</td>
                              <td>${escapeHtml(s.artistName)}</td>
                              <td>${escapeHtml(t(`saleChannel.${s.channel}` as TranslationKey))}</td>
                              <td>${escapeHtml(formatCents(s.grossAmountCents, s.currency, locale))}</td>
                              <td>${escapeHtml(formatBpsPercent(s.commissionBpsApplied, locale))}</td>
                              <td>${escapeHtml(formatCents(s.galleryShareCents, s.currency, locale))}</td>
                              <td><strong>${escapeHtml(formatCents(s.artistShareCents, s.currency, locale))}</strong></td>
                              <td>${escapeHtml(t(`salePaymentStatus.${s.paymentStatus}` as TranslationKey))}</td>
                              <td>${escapeHtml(t(`artistPayoutStatus.${s.artistPayoutStatus}` as TranslationKey))}${s.artistPayoutReference ? `<br /><small class="bo-muted">${escapeHtml(s.artistPayoutReference)}</small>` : ''}</td>
                              <td>
                                ${
                                  s.artistPayoutStatus !== 'paid' && s.paymentStatus !== 'cancelled' && s.paymentStatus !== 'refunded'
                                    ? `<button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-mark-paid="${escapeHtml(s.id)}">${escapeHtml(t('backoffice.sales.markArtistPaid'))}</button>`
                                    : ''
                                }
                              </td>
                            </tr>
                          `,
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>
              `
          }
        </div>
      </div>
    `;

    bindHelpTriggers(container, t);
    enhanceFormAccessibility(container);

    container.querySelector('[data-toggle-sale-form]')?.addEventListener('click', () => {
      showForm = !showForm;
      activePrefill = undefined;
      void render();
    });

    container.querySelector('[data-cancel-sale-form]')?.addEventListener('click', () => {
      showForm = false;
      activePrefill = undefined;
      void render();
    });

    container.querySelector<HTMLSelectElement>('[data-filter-channel]')?.addEventListener('change', (e) => {
      filterChannel = (e.currentTarget as HTMLSelectElement).value;
      void render();
    });

    container.querySelector<HTMLSelectElement>('[data-filter-payout]')?.addEventListener('change', (e) => {
      filterPayout = (e.currentTarget as HTMLSelectElement).value;
      void render();
    });

    const form = container.querySelector<HTMLFormElement>('[data-record-sale-form]');
    if (form) {
      const previewEl = form.querySelector<HTMLElement>('[data-split-preview]');
      const updatePreview = () => {
        if (!previewEl) return;
        const fd = new FormData(form);
        const grossCents = Math.round(Number(fd.get('grossEur') || 0) * 100);
        const shippingCents = Math.round(Number(fd.get('shippingEur') || 0) * 100);
        const taxRateBps = Math.round(Number(fd.get('taxRatePct') || 0) * 100);
        const paymentFeeCents = Math.round(Number(fd.get('paymentFeeEur') || 0) * 100);
        const commissionBps = Math.round(Number(fd.get('commissionPct') || 0) * 100);
        const commissionBase = String(fd.get('commissionBase') || 'net_after_tax') as CommissionBase;
        const split = calculateSaleSplit({
          grossAmountCents: grossCents,
          shippingCents,
          taxRateBps,
          paymentFeeCents,
          commissionBps,
          commissionBase,
        });
        previewEl.textContent = t('backoffice.sales.previewSplit', {
          gallery: formatCents(split.galleryShareCents, commerceSettings.defaultCurrency, locale),
          artist: formatCents(split.artistShareCents, commerceSettings.defaultCurrency, locale),
          tax: formatCents(split.taxAmountCents, commerceSettings.defaultCurrency, locale),
        });
      };
      form.addEventListener('input', updatePreview);
      form.addEventListener('change', updatePreview);
      updatePreview();

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        try {
          await api.createSale({
            inquiryId: fd.get('inquiryId') ? String(fd.get('inquiryId')) : null,
            artworkId: String(fd.get('artworkId')),
            exhibitionId: fd.get('exhibitionId') ? String(fd.get('exhibitionId')) : null,
            channel: String(fd.get('channel') || 'inquiry'),
            quantity: Number(fd.get('quantity') || 1),
            currency: commerceSettings.defaultCurrency,
            grossAmountCents: Math.round(Number(fd.get('grossEur') || 0) * 100),
            shippingCents: Math.round(Number(fd.get('shippingEur') || 0) * 100),
            taxRateBps: Math.round(Number(fd.get('taxRatePct') || 0) * 100),
            paymentFeeCents: Math.round(Number(fd.get('paymentFeeEur') || 0) * 100),
            commissionBpsOverride: Math.round(Number(fd.get('commissionPct') || 0) * 100),
            commissionBaseOverride: String(fd.get('commissionBase') || 'net_after_tax'),
            buyerName: String(fd.get('buyerName') || '').trim(),
            buyerEmail: String(fd.get('buyerEmail') || '').trim() || null,
            buyerCountry: String(fd.get('buyerCountry') || '').trim() || null,
            paymentStatus: String(fd.get('paymentStatus') || 'paid'),
            notes: String(fd.get('notes') || ''),
            markArtworkSold: fd.get('markArtworkSold') === 'on',
          });
          statusMsg = t('backoffice.sales.saved');
          statusIsError = false;
          showForm = false;
          activePrefill = undefined;
          showToast({ variant: 'success', message: statusMsg });
          await render();
        } catch (err) {
          statusMsg = err instanceof Error ? err.message : String(err);
          statusIsError = true;
          showToast({ variant: 'error', message: statusMsg });
          await render();
        }
      });
    }

    container.querySelectorAll<HTMLButtonElement>('[data-mark-paid]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const saleId = btn.dataset.markPaid;
        if (!saleId) return;
        const ref = window.prompt(t('backoffice.sales.payoutReferencePrompt'), '') ?? '';
        try {
          await api.updateSale(saleId, {
            artistPayoutStatus: 'paid',
            artistPayoutReference: ref.trim() || null,
          });
          statusMsg = t('backoffice.sales.updated');
          statusIsError = false;
          showToast({ variant: 'success', message: statusMsg });
          await render();
        } catch (err) {
          statusMsg = err instanceof Error ? err.message : String(err);
          statusIsError = true;
          showToast({ variant: 'error', message: statusMsg });
          await render();
        }
      });
    });
  };

  await render();
}
