import {
  renderIcon,
  sanitizeHtml,
  type DecorationHotspotConfig,
  type Translator,
} from '@art-gallery/shared';
import { bindHtmlEditors, renderHtmlEditorField } from './htmlEditor.js';
import { bindColorControls, normalizeHexColor, renderColorInput } from './materialDialog.js';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface PlacementHotspotDialogOptions {
  decorationName: string;
  initial: DecorationHotspotConfig | null | undefined;
  t: Translator;
  onSave: (next: DecorationHotspotConfig | null) => Promise<void> | void;
}

export function openPlacementHotspotDialog(options: PlacementHotspotDialogOptions): void {
  const { decorationName, initial, t, onSave } = options;
  const hasHighlight = Boolean(initial?.highlightColor);
  const current: DecorationHotspotConfig = {
    enabled: Boolean(initial?.enabled),
    title: initial?.title ?? '',
    bodyHtml: initial?.bodyHtml ?? initial?.bodyMarkdown ?? '',
    linkUrl: initial?.linkUrl ?? '',
    linkLabel: initial?.linkLabel ?? '',
    mediaAssetId: initial?.mediaAssetId ?? null,
    highlightColor: initial?.highlightColor ?? null,
  };

  const dialog = document.createElement('dialog');
  dialog.className = 'bo-material-dialog';
  dialog.setAttribute('closedby', 'any');

  dialog.innerHTML = `
    <form class="bo-material-form" data-hs-form>
      <div class="bo-material-header">
        <h2>${renderIcon('pin', { size: 17 })} ${escapeHtml(t('backoffice.editor.hotspotDialogTitle', { name: decorationName }))}</h2>
        <button type="button" class="bo-btn bo-btn--secondary" data-hs-close>${escapeHtml(t('common.close'))}</button>
      </div>
      <div class="bo-material-body">
        <div class="bo-checkbox-row">
          <label>
            <input name="enabled" type="checkbox" data-hs-enabled ${current.enabled ? 'checked' : ''} />
            ${escapeHtml(t('backoffice.decorations.hotspotEnabled'))}
          </label>
        </div>
        <div class="bo-field">
          <label>
            <input name="enableHighlightColor" type="checkbox" data-hs-highlight-toggle ${hasHighlight ? 'checked' : ''} />
            ${escapeHtml(t('backoffice.decorations.hotspotHighlightColor'))}
          </label>
          <div data-hs-highlight-wrap style="${hasHighlight ? '' : 'display:none;'}margin-top:6px;">
            ${renderColorInput('highlightColor', current.highlightColor ?? '#f59e0b', '#f59e0b')}
          </div>
          <small class="bo-hint">${escapeHtml(t('backoffice.decorations.hotspotHighlightHint'))}</small>
        </div>
        <div class="bo-field">
          <label>${escapeHtml(t('backoffice.decorations.hotspotTitle'))}</label>
          <input name="title" maxlength="200" value="${escapeHtml(current.title)}" />
        </div>
        <div class="bo-field">
          <label>${escapeHtml(t('backoffice.decorations.hotspotBody'))}</label>
          ${renderHtmlEditorField('bodyHtml', current.bodyHtml, t)}
        </div>
        <div class="bo-row bo-row--2">
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.decorations.hotspotLinkUrl'))}</label>
            <input name="linkUrl" type="url" value="${escapeHtml(current.linkUrl ?? '')}" />
          </div>
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.decorations.hotspotLinkLabel'))}</label>
            <input name="linkLabel" maxlength="120" value="${escapeHtml(current.linkLabel ?? '')}" />
          </div>
        </div>
      </div>
      <div class="bo-material-footer">
        <button type="button" class="bo-btn bo-btn--secondary" data-hs-close>${escapeHtml(t('common.cancel'))}</button>
        <button type="submit" class="bo-btn bo-btn--primary" data-hs-save>${renderIcon('save', { size: 15 })} ${escapeHtml(t('common.save'))}</button>
      </div>
    </form>
  `;

  dialog.addEventListener('close', () => dialog.remove());
  dialog.querySelectorAll('[data-hs-close]').forEach((el) => {
    el.addEventListener('click', () => dialog.close());
  });

  const hlToggle = dialog.querySelector<HTMLInputElement>('[data-hs-highlight-toggle]');
  const hlWrap = dialog.querySelector<HTMLElement>('[data-hs-highlight-wrap]');
  if (hlToggle && hlWrap) {
    hlToggle.addEventListener('change', () => {
      hlWrap.style.display = hlToggle.checked ? '' : 'none';
    });
  }

  document.body.appendChild(dialog);
  dialog.showModal();
  bindColorControls(dialog);
  bindHtmlEditors(dialog, t);

  dialog.querySelector<HTMLFormElement>('[data-hs-form]')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const saveBtn = dialog.querySelector<HTMLButtonElement>('[data-hs-save]');
    if (saveBtn) saveBtn.disabled = true;

    const fd = new FormData(form);
    const enabled = fd.get('enabled') === 'on';
    const highlightEnabled = fd.get('enableHighlightColor') === 'on';
    const next: DecorationHotspotConfig | null = enabled
      ? {
          enabled: true,
          title: String(fd.get('title') || '').trim(),
          bodyHtml: sanitizeHtml(String(fd.get('bodyHtml') || '')),
          linkUrl: String(fd.get('linkUrl') || '').trim() || null,
          linkLabel: String(fd.get('linkLabel') || '').trim() || null,
          mediaAssetId: current.mediaAssetId ?? null,
          highlightColor: highlightEnabled
            ? normalizeHexColor(String(fd.get('highlightColor') || '#f59e0b'), '#f59e0b')
            : null,
        }
      : null;

    try {
      await onSave(next);
      dialog.close();
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  });
}
