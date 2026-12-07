import {
  renderAlert,
  renderEntityIcon,
  renderIcon,
  renderPropertyIcon,
  type SupportedLocale,
  type TranslationKey,
  type Translator,
} from '@art-gallery/shared';
import { api } from './api.js';
import { renderPrimaryCell } from './listController.js';
import { bindHelpTriggers, renderHelpButton } from './helpDialog.js';
import { bindHtmlEditors, insertHtmlEditorText, renderHtmlEditorField } from './htmlEditor.js';
import { showToast } from './toast.js';

export interface MasterLayoutColors {
  headerBg: string;
  pageBg: string;
  cardBg: string;
  textColor: string;
  footerBg: string;
}

const DEFAULT_LAYOUT_COLORS: MasterLayoutColors = {
  headerBg: '#1f2937',
  pageBg: '#f4f3ef',
  cardBg: '#ffffff',
  textColor: '#1f2328',
  footerBg: '#faf9f6',
};

/**
 * Extracts inline style hex colors from the email master_layout HTML.
 */
export function extractMasterLayoutColors(html: string): MasterLayoutColors {
  const pageMatch = html.match(/<body[^>]*background-color:\s*(#[0-9a-fA-F]{6})/i);
  const cardMatch = html.match(/width="600"[^>]*background-color:\s*(#[0-9a-fA-F]{6})/i);
  const headerMatch = html.match(/<td[^>]*style="[^"]*background-color:\s*(#[0-9a-fA-F]{6})[^"]*padding:\s*24px/i);
  const textMatch = html.match(/<td[^>]*style="[^"]*padding:\s*32px[^"]*color:\s*(#[0-9a-fA-F]{6})/i);
  const footerMatch = html.match(/<td[^>]*style="[^"]*padding:\s*20px 32px[^"]*background-color:\s*(#[0-9a-fA-F]{6})/i);

  return {
    headerBg: headerMatch?.[1] ?? DEFAULT_LAYOUT_COLORS.headerBg,
    pageBg: pageMatch?.[1] ?? DEFAULT_LAYOUT_COLORS.pageBg,
    cardBg: cardMatch?.[1] ?? DEFAULT_LAYOUT_COLORS.cardBg,
    textColor: textMatch?.[1] ?? DEFAULT_LAYOUT_COLORS.textColor,
    footerBg: footerMatch?.[1] ?? DEFAULT_LAYOUT_COLORS.footerBg,
  };
}

/**
 * Applies chosen layout colors to the email master_layout HTML while preserving its table structure and placeholders.
 */
export function applyMasterLayoutColors(html: string, colors: MasterLayoutColors): string {
  let out = html;
  // Page background on <body> and outer 100% wrapper table
  out = out.replace(
    /(<body[^>]*background-color:\s*)(#[0-9a-fA-F]{6})/i,
    `$1${colors.pageBg}`,
  );
  out = out.replace(
    /(width="100%"[^>]*background-color:\s*)(#[0-9a-fA-F]{6})/i,
    `$1${colors.pageBg}`,
  );
  // Card background on 600px container table
  out = out.replace(
    /(width="600"[^>]*background-color:\s*)(#[0-9a-fA-F]{6})/i,
    `$1${colors.cardBg}`,
  );
  // Header background (replaces either {{accentColor}} or a hex color in the 24px-padded header cell)
  out = out.replace(
    /(<td[^>]*style="[^"]*background-color:\s*)(?:\{\{accentColor\}\}|#[0-9a-fA-F]{6})([^"]*padding:\s*24px)/i,
    `$1${colors.headerBg}$2`,
  );
  // Body text color on <body> and 32px-padded content cell
  out = out.replace(
    /(<body[^>]*;color:\s*)(#[0-9a-fA-F]{6})/i,
    `$1${colors.textColor}`,
  );
  out = out.replace(
    /(<td[^>]*style="[^"]*padding:\s*32px[^"]*color:\s*)(#[0-9a-fA-F]{6})/i,
    `$1${colors.textColor}`,
  );
  // Footer background on 20px 32px footer cell
  out = out.replace(
    /(<td[^>]*style="[^"]*padding:\s*20px 32px[^"]*background-color:\s*)(#[0-9a-fA-F]{6})/i,
    `$1${colors.footerBg}`,
  );
  return out;
}

function escapeHtml(input: string): string {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

type LogSortKey = 'createdAt' | 'recipientEmail' | 'subject' | 'status';

export async function mountEmailTemplatesPanel(
  container: HTMLElement,
  t: Translator,
  defaultLocale: SupportedLocale,
): Promise<void> {
  let activeLocale: SupportedLocale = defaultLocale;
  let selectedKey = 'artist_invite';
  let previewMode: 'desktop' | 'mobile' = 'desktop';
  let statusMsg = '';
  let statusIsError = false;
  let logSortBy: LogSortKey = 'createdAt';
  let logSortDir: 'asc' | 'desc' = 'desc';
  const logFilters: Record<string, string> = {};

  let templates: Awaited<ReturnType<typeof api.listEmailTemplates>>['items'] = [];
  let logs: Awaited<ReturnType<typeof api.listEmailLogs>>['items'] = [];
  let preview: { subject: string; html: string; text: string } = { subject: '', html: '', text: '' };

  const loadData = async () => {
    const [tplRes, logRes] = await Promise.all([
      api.listEmailTemplates(activeLocale),
      api.listEmailLogs(),
    ]);
    templates = tplRes.items;
    logs = logRes.items;
    const current = templates.find((tpl) => tpl.key === selectedKey) ?? templates[0];
    if (current) {
      selectedKey = current.key;
      preview = await api.previewEmailTemplate({
        key: current.key,
        locale: activeLocale,
        subject: current.subject,
        bodyHtml: current.bodyHtml,
      });
    }
  };

  const render = () => {
    const current = templates.find((tpl) => tpl.key === selectedKey) ?? templates[0];
    if (!current) return;

    const filteredLogs = logs.filter((log) => {
      if (logFilters.recipientEmail && !log.recipientEmail.toLowerCase().includes(logFilters.recipientEmail.toLowerCase())) {
        return false;
      }
      if (logFilters.subject && !log.subject.toLowerCase().includes(logFilters.subject.toLowerCase())) {
        return false;
      }
      if (logFilters.status && log.status !== logFilters.status) return false;
      return true;
    });

    const sortedLogs = [...filteredLogs].sort((a, b) => {
      const av = String(a[logSortBy] ?? '').toLowerCase();
      const bv = String(b[logSortBy] ?? '').toLowerCase();
      const cmp = av.localeCompare(bv);
      return logSortDir === 'asc' ? cmp : -cmp;
    });

    const hasLogFilters = Object.values(logFilters).some((v) => v.length > 0);
    const sortArrow = (key: LogSortKey) => (logSortBy === key ? (logSortDir === 'asc' ? ' ▲' : ' ▼') : '');
    const logColHead = (key: LogSortKey, label: string, propKey?: string) => {
      const icon = propKey ? renderPropertyIcon(propKey, { size: 13 }) : '';
      return `<th><button type="button" class="bo-sort-btn" data-log-sort="${key}" title="${escapeHtml(label)}">${icon}${icon ? ' ' : ''}${escapeHtml(label)}${sortArrow(key)}</button></th>`;
    };

    container.innerHTML = `
      <div class="bo-grid">
        ${statusMsg ? renderAlert({ variant: statusIsError ? 'danger' : 'success', message: statusMsg }) : ''}

        <div class="bo-grid-2">
          <form class="bo-card" data-tpl-form>
            <div class="bo-form-header">
              <h2 class="bo-heading-icon">${renderEntityIcon('emailTemplates', { size: 18 })} ${escapeHtml(t('backoffice.emailTemplates.title'))}</h2>
              <div class="bo-inline-actions">
                <select data-tpl-locale aria-label="${escapeHtml(t('backoffice.emailTemplates.localeLabel'))}">
                  <option value="de" ${activeLocale === 'de' ? 'selected' : ''}>Deutsch (DE)</option>
                  <option value="en" ${activeLocale === 'en' ? 'selected' : ''}>English (EN)</option>
                </select>
                ${renderHelpButton('emailTemplates', t)}
              </div>
            </div>

            <div class="bo-field">
              <label>${renderIcon('file-text', { size: 14 })} ${escapeHtml(t('backoffice.emailTemplates.title'))}</label>
              <select data-tpl-key>
                ${templates
                  .map((tpl) => {
                    const labelKey = `backoffice.emailTemplates.keys.${tpl.key}` as TranslationKey;
                    return `<option value="${escapeHtml(tpl.key)}" ${tpl.key === current.key ? 'selected' : ''}>${escapeHtml(t(labelKey))}${tpl.isCustom ? ' ★' : ''}</option>`;
                  })
                  .join('')}
              </select>
            </div>

            <div class="bo-field">
              <label for="tpl-subject">${renderIcon('type', { size: 14 })} ${escapeHtml(t('backoffice.emailTemplates.subjectLabel'))}</label>
              <input id="tpl-subject" name="subject" type="text" value="${escapeHtml(current.subject)}" required />
            </div>

            <div class="bo-field">
              <label>${renderIcon('sparkles', { size: 14 })} ${escapeHtml(t('backoffice.emailTemplates.placeholdersLabel'))}</label>
              <div class="bo-chip-row">
                ${current.placeholders
                  .map(
                    (ph) =>
                      `<button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-insert-placeholder="{{${escapeHtml(ph)}}}">{{${escapeHtml(ph)}}}</button>`,
                  )
                  .join('')}
              </div>
            </div>

            <div class="bo-field">
              <label for="tpl-body">${renderIcon('file-text', { size: 14 })} ${escapeHtml(t('backoffice.emailTemplates.bodyLabel'))}</label>
              ${
                current.key === 'master_layout'
                  ? (() => {
                      const colors = extractMasterLayoutColors(current.bodyHtml);
                      return `
                        ${renderAlert({
                          variant: 'info',
                          compact: true,
                          message: t('backoffice.emailTemplates.layoutSourceHint'),
                        })}
                        <fieldset class="bo-fieldset" style="margin-bottom:12px;">
                          <legend>${escapeHtml(t('backoffice.emailTemplates.layoutColorsHeading'))}</legend>
                          <div class="bo-row">
                            <div class="bo-field">
                              <label>${escapeHtml(t('backoffice.emailTemplates.layoutHeaderBg'))}</label>
                              <div class="bo-color-control"><input type="color" data-layout-color="headerBg" value="${escapeHtml(colors.headerBg)}" /></div>
                            </div>
                            <div class="bo-field">
                              <label>${escapeHtml(t('backoffice.emailTemplates.layoutPageBg'))}</label>
                              <div class="bo-color-control"><input type="color" data-layout-color="pageBg" value="${escapeHtml(colors.pageBg)}" /></div>
                            </div>
                            <div class="bo-field">
                              <label>${escapeHtml(t('backoffice.emailTemplates.layoutCardBg'))}</label>
                              <div class="bo-color-control"><input type="color" data-layout-color="cardBg" value="${escapeHtml(colors.cardBg)}" /></div>
                            </div>
                            <div class="bo-field">
                              <label>${escapeHtml(t('backoffice.emailTemplates.layoutTextColor'))}</label>
                              <div class="bo-color-control"><input type="color" data-layout-color="textColor" value="${escapeHtml(colors.textColor)}" /></div>
                            </div>
                            <div class="bo-field">
                              <label>${escapeHtml(t('backoffice.emailTemplates.layoutFooterBg'))}</label>
                              <div class="bo-color-control"><input type="color" data-layout-color="footerBg" value="${escapeHtml(colors.footerBg)}" /></div>
                            </div>
                          </div>
                        </fieldset>
                        <textarea id="tpl-body" name="bodyHtml" rows="14" class="bo-code-textarea" required>${escapeHtml(current.bodyHtml)}</textarea>
                      `;
                    })()
                  : renderHtmlEditorField('bodyHtml', current.bodyHtml, t)
              }
            </div>

            <div class="bo-inline-actions">
              <button type="submit" class="bo-btn bo-btn--primary">${renderIcon('save', { size: 15 })} ${escapeHtml(t('common.save'))}</button>
              <button type="button" class="bo-btn bo-btn--secondary" data-tpl-preview-btn>${renderIcon('eye', { size: 15 })} ${escapeHtml(t('backoffice.emailTemplates.previewTitle'))}</button>
              <button type="button" class="bo-btn bo-btn--secondary" data-tpl-reset>${renderIcon('rotate-ccw', { size: 15 })} ${escapeHtml(t('backoffice.emailTemplates.resetDefault'))}</button>
              <button type="button" class="bo-btn bo-btn--secondary" data-tpl-test>${renderIcon('send', { size: 15 })} ${escapeHtml(t('backoffice.emailTemplates.sendTest'))}</button>
            </div>
          </form>

          <div class="bo-card">
            <div class="bo-form-header">
              <h2 class="bo-heading-icon">${renderIcon('eye', { size: 18 })} ${escapeHtml(t('backoffice.emailTemplates.previewTitle'))}</h2>
              <div class="bo-inline-actions">
                <button type="button" class="bo-btn bo-btn--sm ${previewMode === 'desktop' ? 'bo-btn--primary' : 'bo-btn--secondary'}" data-preview-mode="desktop">${escapeHtml(t('backoffice.emailTemplates.previewDesktop'))}</button>
                <button type="button" class="bo-btn bo-btn--sm ${previewMode === 'mobile' ? 'bo-btn--primary' : 'bo-btn--secondary'}" data-preview-mode="mobile">${escapeHtml(t('backoffice.emailTemplates.previewMobile'))}</button>
              </div>
            </div>
            <p class="bo-muted"><strong>${escapeHtml(t('backoffice.emailTemplates.subjectLabel'))}:</strong> <span data-preview-subject>${escapeHtml(preview.subject)}</span></p>
            <div class="bo-email-preview-wrap ${previewMode === 'mobile' ? 'bo-email-preview-wrap--mobile' : ''}">
              <iframe class="bo-email-preview-frame" sandbox="allow-same-origin" data-preview-iframe></iframe>
            </div>
          </div>
        </div>

        <div class="bo-card">
          <div class="bo-list-header">
            <h2 class="bo-list-title bo-heading-icon">
              ${renderIcon('list', { size: 18 })}
              ${escapeHtml(t('backoffice.emailTemplates.logsTitle'))}
              <span class="bo-badge bo-badge--count">${sortedLogs.length}</span>
            </h2>
            <div class="bo-list-controls">
              ${
                hasLogFilters
                  ? `<button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-reset-log-filters aria-label="${escapeHtml(t('backoffice.filters.reset'))}" title="${escapeHtml(t('backoffice.filters.reset'))}">${renderIcon('rotate-ccw', { size: 14 })}</button>`
                  : ''
              }
            </div>
          </div>

          <div class="bo-table-wrap">
            <table class="bo-table">
              <thead>
                <tr>
                  ${logColHead('createdAt', t('columns.createdAt'), 'createdAt')}
                  ${logColHead('recipientEmail', t('columns.email'), 'email')}
                  ${logColHead('subject', t('backoffice.emailTemplates.subjectLabel'), 'title')}
                  ${logColHead('status', t('columns.status'), 'status')}
                  <th>${escapeHtml(t('common.actions'))}</th>
                </tr>
                <tr class="bo-filter-row">
                  <th></th>
                  <th><input class="bo-col-filter" type="search" data-log-filter="recipientEmail" value="${escapeHtml(logFilters.recipientEmail ?? '')}" placeholder="${escapeHtml(t('backoffice.filters.placeholder'))}" /></th>
                  <th><input class="bo-col-filter" type="search" data-log-filter="subject" value="${escapeHtml(logFilters.subject ?? '')}" placeholder="${escapeHtml(t('backoffice.filters.placeholder'))}" /></th>
                  <th>
                    <select class="bo-col-filter" data-log-filter="status">
                      <option value="">${escapeHtml(t('backoffice.filters.all'))}</option>
                      <option value="sent" ${logFilters.status === 'sent' ? 'selected' : ''}>sent</option>
                      <option value="failed" ${logFilters.status === 'failed' ? 'selected' : ''}>failed</option>
                    </select>
                  </th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                ${
                  sortedLogs.length === 0
                    ? `<tr><td colspan="5" class="bo-muted">${escapeHtml(t('common.noEntries'))}</td></tr>`
                    : sortedLogs
                        .map(
                          (log) => `
                        <tr>
                          <td>${escapeHtml(new Date(log.createdAt).toLocaleString())}</td>
                          <td>${escapeHtml(log.recipientEmail)}</td>
                          <td>${renderPrimaryCell(log.subject)}</td>
                          <td>
                            <span class="bo-badge bo-badge--${log.status}">${escapeHtml(log.status)}</span>
                            ${log.errorMessage ? `<div class="bo-muted">${escapeHtml(log.errorMessage)}</div>` : ''}
                          </td>
                          <td>
                            ${
                              log.status === 'failed'
                                ? `<button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-retry-log="${escapeHtml(log.id)}">${renderIcon('rotate-cw', { size: 13 })} ${escapeHtml(t('backoffice.emailTemplates.retry'))}</button>`
                                : ''
                            }
                          </td>
                        </tr>
                      `,
                        )
                        .join('')
                }
              </tbody>
            </table>
          </div>

          <div class="bo-list-footer">
            <span class="bo-muted">${escapeHtml(t('common.allLoaded', { count: sortedLogs.length }))}</span>
            <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon bo-back-to-top" data-back-to-top aria-label="${escapeHtml(t('common.backToTop'))}" title="${escapeHtml(t('common.backToTop'))}">
              ${renderIcon('arrow-up', { size: 15 })}
            </button>
          </div>
        </div>
      </div>
    `;

    bindHelpTriggers(container, t);
    if (current.key !== 'master_layout') {
      bindHtmlEditors(container, t);
    }

    const iframe = container.querySelector<HTMLIFrameElement>('[data-preview-iframe]');
    if (iframe) iframe.srcdoc = preview.html;

    container.querySelector<HTMLSelectElement>('[data-tpl-locale]')?.addEventListener('change', async (e) => {
      activeLocale = (e.currentTarget as HTMLSelectElement).value === 'de' ? 'de' : 'en';
      statusMsg = '';
      await loadData();
      render();
    });

    container.querySelector<HTMLSelectElement>('[data-tpl-key]')?.addEventListener('change', async (e) => {
      selectedKey = (e.currentTarget as HTMLSelectElement).value;
      statusMsg = '';
      await loadData();
      render();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-preview-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        previewMode = btn.dataset.previewMode === 'mobile' ? 'mobile' : 'desktop';
        const wrap = container.querySelector('.bo-email-preview-wrap');
        wrap?.classList.toggle('bo-email-preview-wrap--mobile', previewMode === 'mobile');
      });
    });

    const textarea = container.querySelector<HTMLTextAreaElement>('[name="bodyHtml"]');
    const subjectInput = container.querySelector<HTMLInputElement>('#tpl-subject');

    const refreshPreview = async () => {
      if (!textarea || !subjectInput) return;
      preview = await api.previewEmailTemplate({
        key: selectedKey,
        locale: activeLocale,
        subject: subjectInput.value,
        bodyHtml: textarea.value,
      });
      const subjEl = container.querySelector('[data-preview-subject]');
      if (subjEl) subjEl.textContent = preview.subject;
      if (iframe) iframe.srcdoc = preview.html;
    };

    if (current.key === 'master_layout' && textarea) {
      const colorInputs = container.querySelectorAll<HTMLInputElement>('[data-layout-color]');
      colorInputs.forEach((input) => {
        input.addEventListener('input', () => {
          const colors: MasterLayoutColors = {
            headerBg:
              container.querySelector<HTMLInputElement>('[data-layout-color="headerBg"]')?.value ??
              DEFAULT_LAYOUT_COLORS.headerBg,
            pageBg:
              container.querySelector<HTMLInputElement>('[data-layout-color="pageBg"]')?.value ??
              DEFAULT_LAYOUT_COLORS.pageBg,
            cardBg:
              container.querySelector<HTMLInputElement>('[data-layout-color="cardBg"]')?.value ??
              DEFAULT_LAYOUT_COLORS.cardBg,
            textColor:
              container.querySelector<HTMLInputElement>('[data-layout-color="textColor"]')?.value ??
              DEFAULT_LAYOUT_COLORS.textColor,
            footerBg:
              container.querySelector<HTMLInputElement>('[data-layout-color="footerBg"]')?.value ??
              DEFAULT_LAYOUT_COLORS.footerBg,
          };
          textarea.value = applyMasterLayoutColors(textarea.value, colors);
          void refreshPreview();
        });
      });
    }

    container.querySelectorAll<HTMLButtonElement>('[data-insert-placeholder]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const token = btn.dataset.insertPlaceholder ?? '';
        if (current.key !== 'master_layout' && insertHtmlEditorText(container, 'bodyHtml', token)) {
          return;
        }
        if (!textarea) return;
        const start = textarea.selectionStart ?? textarea.value.length;
        const end = textarea.selectionEnd ?? textarea.value.length;
        textarea.value = `${textarea.value.slice(0, start)}${token}${textarea.value.slice(end)}`;
        textarea.focus();
      });
    });

    container.querySelector('[data-tpl-preview-btn]')?.addEventListener('click', () => {
      void refreshPreview();
    });

    container.querySelector<HTMLFormElement>('[data-tpl-form]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!textarea || !subjectInput) return;
      try {
        await api.saveEmailTemplate(selectedKey, activeLocale, {
          subject: subjectInput.value,
          bodyHtml: textarea.value,
        });
        statusMsg = t('backoffice.emailTemplates.saved');
        statusIsError = false;
        showToast({ variant: 'success', message: statusMsg });
      } catch (err) {
        statusMsg = err instanceof Error ? err.message : 'Save failed';
        statusIsError = true;
        showToast({ variant: 'error', message: statusMsg });
      }
      await loadData();
      render();
    });

    container.querySelector('[data-tpl-reset]')?.addEventListener('click', async () => {
      try {
        await api.resetEmailTemplate(selectedKey, activeLocale);
        statusMsg = t('backoffice.emailTemplates.resetDone');
        statusIsError = false;
        showToast({ variant: 'success', message: statusMsg });
      } catch (err) {
        statusMsg = err instanceof Error ? err.message : 'Reset failed';
        statusIsError = true;
        showToast({ variant: 'error', message: statusMsg });
      }
      await loadData();
      render();
    });

    container.querySelector('[data-tpl-test]')?.addEventListener('click', async () => {
      const to = window.prompt(t('backoffice.emailTemplates.testRecipientPrompt'));
      if (!to) return;
      try {
        await api.sendTestEmail({ to: to.trim(), templateKey: selectedKey, locale: activeLocale });
        statusMsg = t('backoffice.emailTemplates.testSent', { email: to.trim() });
        statusIsError = false;
        showToast({ variant: 'success', message: statusMsg });
      } catch (err) {
        statusMsg = err instanceof Error ? err.message : 'Test email failed';
        statusIsError = true;
        showToast({ variant: 'error', message: statusMsg });
      }
      await loadData();
      render();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-log-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const col = btn.dataset.logSort as LogSortKey;
        if (logSortBy === col) logSortDir = logSortDir === 'asc' ? 'desc' : 'asc';
        else {
          logSortBy = col;
          logSortDir = col === 'createdAt' ? 'desc' : 'asc';
        }
        render();
      });
    });

    container.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-log-filter]').forEach((el) => {
      const eventName = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(eventName, () => {
        const key = el.dataset.logFilter!;
        const val = el.value.trim();
        if (val) logFilters[key] = val;
        else delete logFilters[key];
        render();
        const refocused = container.querySelector<HTMLInputElement>(`input[data-log-filter="${key}"]`);
        if (refocused && el.tagName === 'INPUT') {
          refocused.focus();
          refocused.setSelectionRange(refocused.value.length, refocused.value.length);
        }
      });
    });

    container.querySelector('[data-reset-log-filters]')?.addEventListener('click', () => {
      Object.keys(logFilters).forEach((k) => delete logFilters[k]);
      render();
    });

    container.querySelector('[data-back-to-top]')?.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-retry-log]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api.retryEmailLog(btn.dataset.retryLog!);
          statusMsg = t('backoffice.emailTemplates.retrySuccess');
          statusIsError = false;
        } catch (err) {
          statusMsg = err instanceof Error ? err.message : 'Retry failed';
          statusIsError = true;
        }
        await loadData();
        render();
      });
    });
  };

  await loadData();
  render();
}
