import { renderIcon, type Translator } from '@art-gallery/shared';
import {
  DEFAULT_AUTO_HANG_OPTIONS,
  type AutoHangOptions,
  type AutoHangSortOrder,
  type AutoHangVerticalAlign,
} from '@art-gallery/viewer/engine';
import { attachLightDismissFallback } from './helpDialog.js';

export interface HangingAssistantDialogOptions {
  artistName: string;
  unhungPaintingCount: number;
  initialOptions?: Partial<AutoHangOptions>;
  t: Translator;
  onConfirm: (options: AutoHangOptions) => void;
}

const DEFAULT_HEIGHT_BY_ALIGN: Record<AutoHangVerticalAlign, number> = {
  top_line: 2.5,
  eye_level: 1.55,
  bottom_line: 1.1,
};

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function clampNumber(raw: FormDataEntryValue | null, fallback: number, min: number, max: number): number {
  if (raw === null) return fallback;
  const num = Number(String(raw).trim());
  if (!Number.isFinite(num)) return fallback;
  return Math.min(Math.max(num, min), max);
}

export function extractAutoHangOptionsFromFormData(fd: FormData): AutoHangOptions {
  const verticalAlignRaw = String(fd.get('verticalAlign') ?? DEFAULT_AUTO_HANG_OPTIONS.verticalAlign);
  const verticalAlign: AutoHangVerticalAlign =
    verticalAlignRaw === 'eye_level' || verticalAlignRaw === 'bottom_line' ? verticalAlignRaw : 'top_line';

  const sortOrderRaw = String(fd.get('sortOrder') ?? DEFAULT_AUTO_HANG_OPTIONS.sortOrder);
  const validSortOrders: AutoHangSortOrder[] = [
    'work_number',
    'title_asc',
    'year_asc',
    'year_desc',
    'size_desc',
    'size_asc',
  ];
  const sortOrder: AutoHangSortOrder = validSortOrders.includes(sortOrderRaw as AutoHangSortOrder)
    ? (sortOrderRaw as AutoHangSortOrder)
    : DEFAULT_AUTO_HANG_OPTIONS.sortOrder;

  const minSpacingMeters = clampNumber(
    fd.get('minSpacingMeters'),
    DEFAULT_AUTO_HANG_OPTIONS.minSpacingMeters,
    0.1,
    5,
  );
  const maxSpacingMeters = Math.max(
    minSpacingMeters,
    clampNumber(fd.get('maxSpacingMeters'), DEFAULT_AUTO_HANG_OPTIONS.maxSpacingMeters, 0.2, 10),
  );

  return {
    clusterByMedium: fd.get('clusterByMedium') === 'on',
    maxArtworksPerWall: Math.round(
      clampNumber(fd.get('maxArtworksPerWall'), DEFAULT_AUTO_HANG_OPTIONS.maxArtworksPerWall, 1, 20),
    ),
    maxArtworksPerPassageWall: Math.round(
      clampNumber(
        fd.get('maxArtworksPerPassageWall'),
        DEFAULT_AUTO_HANG_OPTIONS.maxArtworksPerPassageWall,
        0,
        20,
      ),
    ),
    maxSpacingMeters,
    minSpacingMeters,
    wallMarginMeters: clampNumber(
      fd.get('wallMarginMeters'),
      DEFAULT_AUTO_HANG_OPTIONS.wallMarginMeters,
      0.1,
      3,
    ),
    verticalAlign,
    hangingHeightMeters: clampNumber(
      fd.get('hangingHeightMeters'),
      DEFAULT_AUTO_HANG_OPTIONS.hangingHeightMeters,
      0.5,
      4.5,
    ),
    clockwise: fd.get('clockwise') === 'on',
    sortOrder,
    includePartitionWalls: fd.get('includePartitionWalls') === 'on',
  };
}

export function openHangingAssistantDialog(opts: HangingAssistantDialogOptions): HTMLDialogElement {
  const { artistName, unhungPaintingCount, initialOptions, t, onConfirm } = opts;
  const merged: AutoHangOptions = {
    ...DEFAULT_AUTO_HANG_OPTIONS,
    ...initialOptions,
  };

  const dialog = document.createElement('dialog');
  dialog.className = 'bo-assistant-dialog';
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', 'bo-assistant-title');

  const summaryText =
    unhungPaintingCount > 0
      ? t('backoffice.editor.assistantSummary', { artist: artistName, count: unhungPaintingCount })
      : t('backoffice.editor.assistantNoUnhung');

  dialog.innerHTML = `
    <form class="bo-assistant-form" method="dialog">
      <header class="bo-assistant-header">
        <h1 id="bo-assistant-title" class="bo-heading-icon">
          ${renderIcon('sparkles', { size: 17 })}
          <span>${escapeHtml(t('backoffice.editor.assistantTitle'))}</span>
        </h1>
        <button
          type="submit"
          value="cancel"
          formnovalidate
          class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon"
          aria-label="${escapeHtml(t('common.close'))}"
          title="${escapeHtml(t('common.close'))}"
        >${renderIcon('x', { size: 15 })}</button>
      </header>

      <div class="bo-assistant-body">
        <p class="bo-assistant-summary">${escapeHtml(summaryText)}</p>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.editor.assistantWallsSection'))}</legend>
          <div class="bo-assistant-grid">
            <label class="bo-assistant-field">
              <span>${escapeHtml(t('backoffice.editor.assistantMaxPerWall'))}</span>
              <input
                type="number"
                name="maxArtworksPerWall"
                min="1"
                max="20"
                step="1"
                value="${String(merged.maxArtworksPerWall)}"
                autofocus
              />
            </label>

            <label class="bo-assistant-field">
              <span>${escapeHtml(t('backoffice.editor.assistantMaxPerPassageWall'))}</span>
              <input
                type="number"
                name="maxArtworksPerPassageWall"
                min="0"
                max="20"
                step="1"
                value="${String(merged.maxArtworksPerPassageWall)}"
              />
            </label>

            <label class="bo-assistant-field">
              <span>${escapeHtml(t('backoffice.editor.assistantMinSpacing'))}</span>
              <input
                type="number"
                name="minSpacingMeters"
                min="0.1"
                max="5"
                step="0.1"
                value="${String(merged.minSpacingMeters)}"
              />
            </label>

            <label class="bo-assistant-field">
              <span>${escapeHtml(t('backoffice.editor.assistantMaxSpacing'))}</span>
              <input
                type="number"
                name="maxSpacingMeters"
                min="0.2"
                max="10"
                step="0.1"
                value="${String(merged.maxSpacingMeters)}"
              />
            </label>

            <label class="bo-assistant-field">
              <span>${escapeHtml(t('backoffice.editor.assistantWallMargin'))}</span>
              <input
                type="number"
                name="wallMarginMeters"
                min="0.1"
                max="3"
                step="0.1"
                value="${String(merged.wallMarginMeters)}"
              />
            </label>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.editor.assistantAlignSection'))}</legend>
          <div class="bo-assistant-grid">
            <label class="bo-assistant-field">
              <span>${escapeHtml(t('backoffice.editor.assistantVerticalAlign'))}</span>
              <select name="verticalAlign" data-assistant-align>
                <option value="top_line" ${merged.verticalAlign === 'top_line' ? 'selected' : ''}>${escapeHtml(t('backoffice.editor.assistantAlignTop'))}</option>
                <option value="eye_level" ${merged.verticalAlign === 'eye_level' ? 'selected' : ''}>${escapeHtml(t('backoffice.editor.assistantAlignEye'))}</option>
                <option value="bottom_line" ${merged.verticalAlign === 'bottom_line' ? 'selected' : ''}>${escapeHtml(t('backoffice.editor.assistantAlignBottom'))}</option>
              </select>
            </label>

            <label class="bo-assistant-field">
              <span>${escapeHtml(t('backoffice.editor.assistantHangingHeight'))}</span>
              <input
                type="number"
                name="hangingHeightMeters"
                data-assistant-height
                min="0.5"
                max="4.5"
                step="0.05"
                value="${String(merged.hangingHeightMeters)}"
              />
            </label>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.editor.assistantOrderSection'))}</legend>
          <div class="bo-assistant-grid" style="margin-bottom:10px;">
            <label class="bo-assistant-field">
              <span>${escapeHtml(t('backoffice.editor.assistantSortOrder'))}</span>
              <select name="sortOrder">
                <option value="work_number" ${merged.sortOrder === 'work_number' ? 'selected' : ''}>${escapeHtml(t('backoffice.editor.assistantSortWorkNumber'))}</option>
                <option value="title_asc" ${merged.sortOrder === 'title_asc' ? 'selected' : ''}>${escapeHtml(t('backoffice.editor.assistantSortTitleAsc'))}</option>
                <option value="year_asc" ${merged.sortOrder === 'year_asc' ? 'selected' : ''}>${escapeHtml(t('backoffice.editor.assistantSortYearAsc'))}</option>
                <option value="year_desc" ${merged.sortOrder === 'year_desc' ? 'selected' : ''}>${escapeHtml(t('backoffice.editor.assistantSortYearDesc'))}</option>
                <option value="size_desc" ${merged.sortOrder === 'size_desc' ? 'selected' : ''}>${escapeHtml(t('backoffice.editor.assistantSortSizeDesc'))}</option>
                <option value="size_asc" ${merged.sortOrder === 'size_asc' ? 'selected' : ''}>${escapeHtml(t('backoffice.editor.assistantSortSizeAsc'))}</option>
              </select>
            </label>
          </div>
          <div class="bo-assistant-checks">
            <label class="bo-assistant-check">
              <input type="checkbox" name="clusterByMedium" ${merged.clusterByMedium ? 'checked' : ''} />
              <span>${escapeHtml(t('backoffice.editor.assistantClusterByMedium'))}</span>
            </label>
            <label class="bo-assistant-check">
              <input type="checkbox" name="clockwise" ${merged.clockwise ? 'checked' : ''} />
              <span>${escapeHtml(t('backoffice.editor.assistantClockwise'))}</span>
            </label>
            <label class="bo-assistant-check">
              <input type="checkbox" name="includePartitionWalls" ${merged.includePartitionWalls ? 'checked' : ''} />
              <span>${escapeHtml(t('backoffice.editor.assistantIncludePartitions'))}</span>
            </label>
          </div>
        </fieldset>
      </div>

      <footer class="bo-assistant-footer">
        <button type="submit" value="cancel" formnovalidate class="bo-btn bo-btn--secondary">
          ${escapeHtml(t('common.cancel'))}
        </button>
        <button
          type="submit"
          value="confirm"
          class="bo-btn bo-btn--primary"
          data-assistant-confirm
          ${unhungPaintingCount === 0 ? 'disabled' : ''}
        >
          ${escapeHtml(t('backoffice.editor.assistantConfirm'))}
        </button>
      </footer>
    </form>
  `;

  const form = dialog.querySelector<HTMLFormElement>('.bo-assistant-form');
  const alignSelect = dialog.querySelector<HTMLSelectElement>('[data-assistant-align]');
  const heightInput = dialog.querySelector<HTMLInputElement>('[data-assistant-height]');

  alignSelect?.addEventListener('change', () => {
    const mode = alignSelect.value as AutoHangVerticalAlign;
    if (heightInput && mode in DEFAULT_HEIGHT_BY_ALIGN) {
      heightInput.value = String(DEFAULT_HEIGHT_BY_ALIGN[mode]);
    }
  });

  let submittedOptions: AutoHangOptions | null = null;
  form?.addEventListener('submit', (evt) => {
    const submitter = (evt as SubmitEvent).submitter as HTMLButtonElement | null;
    if (submitter?.value === 'confirm') {
      submittedOptions = extractAutoHangOptionsFromFormData(new FormData(form));
    }
  });

  attachLightDismissFallback(dialog);
  dialog.addEventListener('close', () => {
    const returnVal = dialog.returnValue;
    dialog.returnValue = '';
    dialog.remove();
    if (returnVal === 'confirm' && submittedOptions) {
      onConfirm(submittedOptions);
    }
  });

  document.body.appendChild(dialog);
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }

  return dialog;
}
