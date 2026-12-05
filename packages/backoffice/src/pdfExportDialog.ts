import { renderIcon, type SupportedLocale, type Translator } from '@art-gallery/shared';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function openPdfExportDialog(options: {
  exhibitionId: string;
  exhibitionTitle: string;
  defaultLocale: SupportedLocale;
  t: Translator;
}): void {
  const { exhibitionId, exhibitionTitle, defaultLocale, t } = options;

  const dialog = document.createElement('dialog');
  dialog.className = 'bo-material-dialog';
  dialog.setAttribute('closedby', 'any');

  dialog.innerHTML = `
    <form class="bo-material-form" data-pdf-form>
      <div class="bo-material-header">
        <h2>${renderIcon('file-down', { size: 18 })} ${escapeHtml(t('backoffice.pdf.title', { title: exhibitionTitle }))}</h2>
        <button type="button" class="bo-btn bo-btn--secondary" data-pdf-close>${escapeHtml(t('common.close'))}</button>
      </div>
      <div class="bo-material-body">
      <div class="bo-field">
        <label>${escapeHtml(t('backoffice.pdf.formatLabel'))}</label>
        <select name="format">
          <option value="catalog">${escapeHtml(t('backoffice.pdf.formatCatalog'))}</option>
          <option value="presentation">${escapeHtml(t('backoffice.pdf.formatPresentation'))}</option>
          <option value="labels">${escapeHtml(t('backoffice.pdf.formatLabels'))}</option>
        </select>
      </div>
      <div class="bo-field">
        <label>${escapeHtml(t('backoffice.pdf.languageLabel'))}</label>
        <select name="locale">
          <option value="de" ${defaultLocale === 'de' ? 'selected' : ''}>Deutsch (DE)</option>
          <option value="en" ${defaultLocale === 'en' ? 'selected' : ''}>English (EN)</option>
        </select>
      </div>
      <div class="bo-checkbox-row">
        <label>
          <input type="checkbox" name="includePrices" checked />
          ${escapeHtml(t('backoffice.pdf.includePrices'))}
        </label>
      </div>
      </div>
      <div class="bo-material-footer">
        <button type="button" class="bo-btn bo-btn--secondary" data-pdf-close>${escapeHtml(t('common.cancel'))}</button>
        <button type="submit" class="bo-btn bo-btn--primary">${renderIcon('download', { size: 15 })} ${escapeHtml(t('backoffice.pdf.download'))}</button>
      </div>
    </form>
  `;

  dialog.addEventListener('close', () => dialog.remove());
  dialog.querySelectorAll('[data-pdf-close]').forEach((el) => {
    el.addEventListener('click', () => dialog.close());
  });

  dialog.querySelector<HTMLFormElement>('[data-pdf-form]')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget as HTMLFormElement);
    const format = String(fd.get('format') || 'catalog');
    const locale = String(fd.get('locale') || defaultLocale);
    const includePrices = fd.get('includePrices') === 'on' ? 'true' : 'false';
    const url = `/api/admin/exhibitions/${encodeURIComponent(exhibitionId)}/export/pdf?format=${encodeURIComponent(format)}&locale=${encodeURIComponent(locale)}&includePrices=${includePrices}`;
    window.open(url, '_blank', 'noopener');
    dialog.close();
  });

  document.body.appendChild(dialog);
  dialog.showModal();
}
