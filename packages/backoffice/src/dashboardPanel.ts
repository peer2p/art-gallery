import {
  formatCents,
  renderEntityIcon,
  renderIcon,
  type SupportedLocale,
  type TranslationKey,
  type Translator,
} from '@art-gallery/shared';
import { api, type ApiEntity } from './api.js';
import { renderPrimaryCell } from './listController.js';
import { bindHelpTriggers, renderHelpButton } from './helpDialog.js';
import type { SectionId } from './router.js';

function escapeHtml(input: string): string {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export async function mountDashboardPanel(
  container: HTMLElement,
  t: Translator,
  locale: SupportedLocale,
  onNavigate?: (section: SectionId) => void,
): Promise<void> {
  let days = '30';
  let exhibitionId = '';

  const exhibitionsList = await api.listAll<ApiEntity>('exhibitions').catch(() => [] as ApiEntity[]);

  const render = async () => {
    const data = await api.getDashboard({
      days,
      exhibitionId: exhibitionId || undefined,
    });
    const { visitors, topArtworks, topExhibitions, opportunities, finances } = data;
    const csvUrl = api.getSalesCsvExportUrl(locale);

    container.innerHTML = `
      <div class="bo-grid">
        <div class="bo-card">
          <div class="bo-form-header">
            <h2 class="bo-heading-icon">${renderEntityIcon('dashboard', { size: 18 })} ${escapeHtml(t('backoffice.dashboard.title'))}</h2>
            <div class="bo-inline-actions">
              <select data-dash-days aria-label="${escapeHtml(t('backoffice.dashboard.period30d'))}">
                <option value="7" ${days === '7' ? 'selected' : ''}>${escapeHtml(t('backoffice.dashboard.period7d'))}</option>
                <option value="30" ${days === '30' ? 'selected' : ''}>${escapeHtml(t('backoffice.dashboard.period30d'))}</option>
                <option value="90" ${days === '90' ? 'selected' : ''}>${escapeHtml(t('backoffice.dashboard.period90d'))}</option>
                <option value="all" ${days === 'all' ? 'selected' : ''}>${escapeHtml(t('backoffice.dashboard.periodAll'))}</option>
              </select>
              <select data-dash-exhibition aria-label="${escapeHtml(t('backoffice.dashboard.allExhibitions'))}">
                <option value="">${escapeHtml(t('backoffice.dashboard.allExhibitions'))}</option>
                ${exhibitionsList
                  .map(
                    (ex) =>
                      `<option value="${escapeHtml(String(ex.id))}" ${exhibitionId === String(ex.id) ? 'selected' : ''}>${escapeHtml(String(ex.title ?? ex.id))}</option>`,
                  )
                  .join('')}
              </select>
              ${renderHelpButton('dashboard', t)}
            </div>
          </div>

          <h3>${renderIcon('eye', { size: 15 })} ${escapeHtml(t('backoffice.dashboard.visitorsSection'))}</h3>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin:10px 0 18px;">
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.dashboard.uniqueVisitors'))}</div>
              <div style="font-size:20px;font-weight:700;">${visitors.uniqueVisitors}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.dashboard.exhibitionViews'))}</div>
              <div style="font-size:20px;font-weight:700;">${visitors.exhibitionViews}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.dashboard.artworkInspects'))}</div>
              <div style="font-size:20px;font-weight:700;">${visitors.artworkInspects}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.dashboard.externalBuyClicks'))}</div>
              <div style="font-size:20px;font-weight:700;">${visitors.externalBuyClicks}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.dashboard.inquirySubmits'))}</div>
              <div style="font-size:20px;font-weight:700;">${visitors.inquirySubmits}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.dashboard.conversionRate'))}</div>
              <div style="font-size:20px;font-weight:700;">${visitors.inspectToInquiryRate}%</div>
            </div>
          </div>

          <div class="bo-grid-2" style="margin-bottom:18px;">
            <div>
              <h4>${escapeHtml(t('backoffice.dashboard.topArtworks'))}</h4>
              ${
                topArtworks.length === 0
                  ? `<p class="bo-muted">${escapeHtml(t('backoffice.dashboard.noTelemetryYet'))}</p>`
                  : `
                    <table class="bo-table">
                      <thead>
                        <tr>
                          <th>${escapeHtml(t('backoffice.sales.colArtwork'))}</th>
                          <th>${escapeHtml(t('backoffice.dashboard.colInspects'))}</th>
                          <th>${escapeHtml(t('backoffice.dashboard.colLikes'))}</th>
                          <th>${escapeHtml(t('backoffice.dashboard.colInquiries'))}</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${topArtworks
                          .map(
                            (a) => `
                              <tr>
                                <td>${renderPrimaryCell(a.title)}${a.artistName ? `<br /><small class="bo-muted">${escapeHtml(a.artistName)}</small>` : ''}</td>
                                <td>${a.inspects}</td>
                                <td>${a.likes}</td>
                                <td>${a.inquiries}</td>
                              </tr>
                            `,
                          )
                          .join('')}
                      </tbody>
                    </table>
                  `
              }
            </div>
            <div>
              <h4>${escapeHtml(t('backoffice.dashboard.topExhibitions'))}</h4>
              ${
                topExhibitions.length === 0
                  ? `<p class="bo-muted">${escapeHtml(t('backoffice.dashboard.noTelemetryYet'))}</p>`
                  : `
                    <table class="bo-table">
                      <thead>
                        <tr>
                          <th>${escapeHtml(t('columns.title'))}</th>
                          <th>${escapeHtml(t('backoffice.dashboard.colViews'))}</th>
                          <th>${escapeHtml(t('backoffice.dashboard.colUniqueVisitors'))}</th>
                          <th>${escapeHtml(t('backoffice.dashboard.colInquiries'))}</th>
                        </tr>
                      </thead>
                      <tbody>
                        ${topExhibitions
                          .map(
                            (e) => `
                              <tr>
                                <td>${renderPrimaryCell(e.title)}</td>
                                <td>${e.views}</td>
                                <td>${e.uniqueVisitors}</td>
                                <td>${e.inquiries}</td>
                              </tr>
                            `,
                          )
                          .join('')}
                      </tbody>
                    </table>
                  `
              }
            </div>
          </div>

          <hr />

          <h3>${renderIcon('message-square', { size: 15 })} ${escapeHtml(t('backoffice.dashboard.opportunitiesSection'))}</h3>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin:10px 0 18px;">
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.dashboard.openOpportunities'))}</div>
              <div style="font-size:20px;font-weight:700;">${opportunities.totalOpen}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.dashboard.pipelineValue'))}</div>
              <div style="font-size:20px;font-weight:700;">${escapeHtml(formatCents(opportunities.pipelineValueCents, finances.currency, locale))}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.dashboard.overdueReservations'))}</div>
              <div style="font-size:20px;font-weight:700;${opportunities.overdueReservations > 0 ? 'color:#b91c1c;' : ''}">${opportunities.overdueReservations}</div>
            </div>
          </div>
          <div class="bo-inline-actions" style="flex-wrap:wrap;margin-bottom:18px;">
            ${Object.entries(opportunities.byStatus)
              .map(
                ([status, cnt]) =>
                  `<span class="bo-badge bo-badge--neutral">${escapeHtml(t(`inquiryStatus.${status}` as TranslationKey))}: ${cnt}</span>`,
              )
              .join('')}
          </div>

          <hr />

          <div class="bo-form-header">
            <h3>${renderIcon('euro', { size: 15 })} ${escapeHtml(t('backoffice.dashboard.financesSection'))}</h3>
            <div class="bo-inline-actions">
              <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-goto-sales>
                ${escapeHtml(t('backoffice.dashboard.openSalesLedger'))}
              </button>
              <a class="bo-btn bo-btn--secondary bo-btn--sm" href="${escapeHtml(csvUrl)}" download>
                ${renderIcon('file-text', { size: 14 })} ${escapeHtml(t('backoffice.sales.exportCsv'))}
              </a>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin:10px 0;">
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.sales.totalGross'))}</div>
              <div style="font-size:20px;font-weight:700;">${escapeHtml(formatCents(finances.totalGrossCents, finances.currency, locale))}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.sales.totalGalleryShare'))}</div>
              <div style="font-size:20px;font-weight:700;">${escapeHtml(formatCents(finances.totalGalleryShareCents, finances.currency, locale))}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.sales.totalArtistShare'))}</div>
              <div style="font-size:20px;font-weight:700;">${escapeHtml(formatCents(finances.totalArtistShareCents, finances.currency, locale))}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="bo-muted" style="font-size:12px;">${escapeHtml(t('backoffice.sales.unpaidArtistShare'))}</div>
              <div style="font-size:20px;font-weight:700;color:#b45309;">${escapeHtml(formatCents(finances.unpaidArtistShareCents, finances.currency, locale))}</div>
            </div>
          </div>
        </div>
      </div>
    `;

    bindHelpTriggers(container, t);

    container.querySelector<HTMLSelectElement>('[data-dash-days]')?.addEventListener('change', (e) => {
      days = (e.currentTarget as HTMLSelectElement).value;
      void render();
    });
    container.querySelector<HTMLSelectElement>('[data-dash-exhibition]')?.addEventListener('change', (e) => {
      exhibitionId = (e.currentTarget as HTMLSelectElement).value;
      void render();
    });
    container.querySelector('[data-goto-sales]')?.addEventListener('click', () => {
      onNavigate?.('sales');
    });
  };

  await render();
}
