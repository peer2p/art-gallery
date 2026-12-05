import {
  renderAlert,
  renderIcon,
  type InstanceImportResponse,
  type InstanceInspectResponse,
  type SupportedLocale,
  type Translator,
} from '@art-gallery/shared';
import { api } from './api.js';
import { showToast } from './toast.js';

function escapeHtml(input: string): string {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function extractErrorMessage(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  try {
    const parsed = JSON.parse(err.message) as { error?: string };
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim();
    }
  } catch {
    // Plain text error message
  }
  return err.message;
}

export interface InstanceTransferDeps {
  downloadInstanceExport: typeof api.downloadInstanceExport;
  inspectInstanceImport: typeof api.inspectInstanceImport;
  importInstanceArchive: typeof api.importInstanceArchive;
  triggerDownload?: (blob: Blob, filename: string) => void;
}

function defaultTriggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function renderInstanceTransferCard(t: Translator): string {
  return `
    <div class="bo-card" data-instance-transfer-card>
      <div class="bo-form-header">
        <h2 class="bo-heading-icon">
          ${renderIcon('hard-drive', { size: 18 })}
          <span>${escapeHtml(t('backoffice.settings.instanceTransferHeading'))}</span>
        </h2>
      </div>

      ${renderAlert({
        variant: 'info',
        compact: true,
        message: `${t('backoffice.settings.instanceTransferHint')} ${t('backoffice.settings.instanceTransferCredentialsNote')}`,
      })}

      <fieldset class="bo-fieldset" style="margin-top:12px;">
        <legend>${escapeHtml(t('backoffice.settings.instanceExportSection'))}</legend>
        <div class="bo-checkbox-row">
          <label>
            <input type="checkbox" data-instance-export-operational />
            ${escapeHtml(t('backoffice.settings.instanceExportIncludeOperational'))}
          </label>
        </div>
        <div class="bo-form-actions" style="margin-top:10px;">
          <button type="button" class="bo-btn bo-btn--primary" data-instance-export-btn>
            ${renderIcon('download', { size: 15 })}
            <span data-instance-export-label>${escapeHtml(t('backoffice.settings.instanceExportButton'))}</span>
          </button>
        </div>
      </fieldset>

      <fieldset class="bo-fieldset" style="margin-top:14px;">
        <legend>${escapeHtml(t('backoffice.settings.instanceImportSection'))}</legend>
        <div class="bo-field">
          <label>${renderIcon('folder-up', { size: 14 })} ${escapeHtml(t('backoffice.settings.instanceImportFileLabel'))}</label>
          <input type="file" accept=".zip,application/zip" data-instance-import-file />
        </div>

        <div data-instance-import-status style="margin-top:8px;"></div>
        <div data-instance-import-preview style="margin-top:10px;"></div>

        <div data-instance-import-controls style="display:none;margin-top:12px;">
          ${renderAlert({
            variant: 'warning',
            compact: true,
            message: t('backoffice.settings.instanceImportReplaceWarning'),
          })}
          <div class="bo-checkbox-row" data-instance-import-op-wrap style="display:none;margin-top:8px;">
            <label>
              <input type="checkbox" data-instance-import-op-checkbox checked />
              ${escapeHtml(t('backoffice.settings.instanceImportOperationalToggle'))}
            </label>
          </div>
          <div class="bo-checkbox-row" style="margin-top:8px;">
            <label>
              <input type="checkbox" data-instance-import-confirm />
              ${escapeHtml(t('backoffice.settings.instanceImportConfirmLabel'))}
            </label>
          </div>
          <div class="bo-form-actions" style="margin-top:10px;">
            <button type="button" class="bo-btn bo-btn--danger" data-instance-import-btn disabled>
              ${renderIcon('upload', { size: 15 })}
              <span data-instance-import-label>${escapeHtml(t('backoffice.settings.instanceImportButton'))}</span>
            </button>
          </div>
        </div>
      </fieldset>
    </div>
  `;
}

function renderInspectionPreview(
  inspection: InstanceInspectResponse,
  t: Translator,
  locale: SupportedLocale,
): string {
  const { manifest, archiveFileCount, missingAssetFiles } = inspection;
  const exportedDate = new Date(manifest.exportedAt);
  const formattedDate = Number.isNaN(exportedDate.getTime())
    ? manifest.exportedAt
    : exportedDate.toLocaleString(locale === 'de' ? 'de-DE' : 'en-US');

  const summary = t('backoffice.settings.instanceImportSummary', {
    exhibitions: manifest.counts.exhibitions,
    galleries: manifest.counts.galleries,
    artists: manifest.counts.artists,
    artworks: manifest.counts.artworks,
    assets: manifest.counts.assets,
    files: archiveFileCount,
  });

  const missingWarning =
    missingAssetFiles.length > 0
      ? renderAlert({
          variant: 'warning',
          compact: true,
          message: t('backoffice.settings.instanceImportMissingFilesWarning', {
            count: missingAssetFiles.length,
          }),
        })
      : '';

  return `
    <div class="bo-instance-preview" style="padding:10px 12px;border:1px solid var(--bo-border, #d8d4cc);border-radius:8px;background:var(--bo-surface-subtle, rgba(0,0,0,0.02));">
      <div style="font-weight:600;margin-bottom:6px;">${escapeHtml(t('backoffice.settings.instanceImportPreviewTitle'))}</div>
      <div style="font-size:0.9rem;display:grid;gap:4px;">
        <div><strong>${escapeHtml(t('backoffice.settings.instanceImportExportedAt'))}:</strong> ${escapeHtml(formattedDate)}</div>
        ${
          manifest.sourcePublicUrl
            ? `<div><strong>${escapeHtml(t('backoffice.settings.instanceImportSourceUrl'))}:</strong> <code>${escapeHtml(manifest.sourcePublicUrl)}</code></div>`
            : ''
        }
        <div><strong>${escapeHtml(t('backoffice.settings.instanceImportFilesCount'))}:</strong> ${escapeHtml(String(archiveFileCount))}</div>
        <div>${escapeHtml(summary)}</div>
        ${
          manifest.includeOperational
            ? `<div><em>${escapeHtml(t('backoffice.settings.instanceImportOperationalIncluded'))}</em></div>`
            : ''
        }
      </div>
      ${missingWarning ? `<div style="margin-top:8px;">${missingWarning}</div>` : ''}
    </div>
  `;
}

export function bindInstanceTransferCard(
  container: HTMLElement,
  t: Translator,
  locale: SupportedLocale,
  onImported?: (result: InstanceImportResponse) => Promise<void> | void,
  deps: InstanceTransferDeps = {
    downloadInstanceExport: api.downloadInstanceExport,
    inspectInstanceImport: api.inspectInstanceImport,
    importInstanceArchive: api.importInstanceArchive,
  },
): void {
  const card = container.querySelector<HTMLElement>('[data-instance-transfer-card]');
  if (!card) return;

  const exportOperational = card.querySelector<HTMLInputElement>('[data-instance-export-operational]');
  const exportBtn = card.querySelector<HTMLButtonElement>('[data-instance-export-btn]');
  const exportLabel = card.querySelector<HTMLElement>('[data-instance-export-label]');

  const fileInput = card.querySelector<HTMLInputElement>('[data-instance-import-file]');
  const statusEl = card.querySelector<HTMLElement>('[data-instance-import-status]');
  const previewEl = card.querySelector<HTMLElement>('[data-instance-import-preview]');
  const controlsEl = card.querySelector<HTMLElement>('[data-instance-import-controls]');
  const opWrap = card.querySelector<HTMLElement>('[data-instance-import-op-wrap]');
  const opCheckbox = card.querySelector<HTMLInputElement>('[data-instance-import-op-checkbox]');
  const confirmCheckbox = card.querySelector<HTMLInputElement>('[data-instance-import-confirm]');
  const importBtn = card.querySelector<HTMLButtonElement>('[data-instance-import-btn]');
  const importLabel = card.querySelector<HTMLElement>('[data-instance-import-label]');

  let selectedFile: File | null = null;
  let currentInspection: InstanceInspectResponse | null = null;

  const syncImportButtonState = () => {
    if (!importBtn) return;
    importBtn.disabled = !(selectedFile && currentInspection && confirmCheckbox?.checked);
  };

  exportBtn?.addEventListener('click', async () => {
    if (!exportBtn) return;
    exportBtn.disabled = true;
    if (exportLabel) exportLabel.textContent = t('backoffice.settings.instanceExporting');
    try {
      const { blob, filename } = await deps.downloadInstanceExport(Boolean(exportOperational?.checked));
      (deps.triggerDownload ?? defaultTriggerDownload)(blob, filename);
      showToast({ variant: 'success', message: t('backoffice.settings.instanceExportSuccess') });
    } catch (err) {
      const msg = t('backoffice.settings.instanceExportFailed', { error: extractErrorMessage(err) });
      showToast({ variant: 'error', message: msg });
    } finally {
      exportBtn.disabled = false;
      if (exportLabel) exportLabel.textContent = t('backoffice.settings.instanceExportButton');
    }
  });

  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0] ?? null;
    selectedFile = file;
    currentInspection = null;
    if (confirmCheckbox) confirmCheckbox.checked = false;
    if (previewEl) previewEl.innerHTML = '';
    if (controlsEl) controlsEl.style.display = 'none';
    syncImportButtonState();

    if (!file) {
      if (statusEl) statusEl.innerHTML = '';
      return;
    }

    if (statusEl) {
      statusEl.innerHTML = renderAlert({
        variant: 'info',
        compact: true,
        message: t('backoffice.settings.instanceImportInspecting'),
      });
    }

    try {
      const inspection = await deps.inspectInstanceImport(file);
      currentInspection = inspection;
      if (statusEl) statusEl.innerHTML = '';
      if (previewEl) previewEl.innerHTML = renderInspectionPreview(inspection, t, locale);
      if (controlsEl) controlsEl.style.display = '';
      if (opWrap) {
        opWrap.style.display = inspection.manifest.includeOperational ? '' : 'none';
      }
      if (opCheckbox) {
        opCheckbox.checked = Boolean(inspection.manifest.includeOperational);
      }
      syncImportButtonState();
    } catch (err) {
      selectedFile = null;
      currentInspection = null;
      const msg = t('backoffice.settings.instanceImportInspectFailed', { error: extractErrorMessage(err) });
      if (statusEl) {
        statusEl.innerHTML = renderAlert({
          variant: 'danger',
          compact: true,
          message: msg,
        });
      }
      showToast({ variant: 'error', message: msg });
      syncImportButtonState();
    }
  });

  confirmCheckbox?.addEventListener('change', syncImportButtonState);

  importBtn?.addEventListener('click', async () => {
    if (!selectedFile || !currentInspection || !confirmCheckbox?.checked || !importBtn) return;
    importBtn.disabled = true;
    if (importLabel) importLabel.textContent = t('backoffice.settings.instanceImporting');

    try {
      const result = await deps.importInstanceArchive(selectedFile, {
        importOperational: currentInspection.manifest.includeOperational
          ? Boolean(opCheckbox?.checked)
          : false,
      });

      const msg = t('backoffice.settings.instanceImportSuccess', {
        exhibitions: result.counts.exhibitions,
        artworks: result.counts.artworks,
        files: result.filesRestored,
      });
      if (statusEl) {
        statusEl.innerHTML = renderAlert({
          variant: 'success',
          compact: true,
          message: msg,
        });
      }
      showToast({ variant: 'success', message: msg });
      selectedFile = null;
      currentInspection = null;
      if (fileInput) fileInput.value = '';
      if (confirmCheckbox) confirmCheckbox.checked = false;
      if (controlsEl) controlsEl.style.display = 'none';
      if (previewEl) previewEl.innerHTML = '';
      await onImported?.(result);
    } catch (err) {
      const msg = t('backoffice.settings.instanceImportFailed', { error: extractErrorMessage(err) });
      if (statusEl) {
        statusEl.innerHTML = renderAlert({
          variant: 'danger',
          compact: true,
          message: msg,
        });
      }
      showToast({ variant: 'error', message: msg });
    } finally {
      if (importLabel) importLabel.textContent = t('backoffice.settings.instanceImportButton');
      syncImportButtonState();
    }
  });
}
