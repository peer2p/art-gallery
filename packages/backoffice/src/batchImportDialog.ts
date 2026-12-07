import { renderIcon, renderPropertyIcon, type TranslationKey, type Translator } from '@art-gallery/shared';
import { api, type ApiEntity, type ImageUploadOptions, type UploadedAssetResponse } from './api.js';
import { renderArtworkThumbBadge } from './artworkForm.js';
import {
  bindImageOptimizationControls,
  classifyArtworkFile,
  computeHeightFromAspectRatio,
  isArtworkImageFile,
  readImageDimensions,
  type DetectedArtworkKind,
  type ImageDimensions,
} from './artworkSizing.js';
import { stripFileExtension, toArtworkSlug } from './filenameUtils.js';
import { attachLightDismissFallback } from './helpDialog.js';
import { renderPrimaryCell } from './listController.js';

export type BatchItemStatus = 'pending' | 'uploading' | 'done' | 'error';

export interface BatchQueueItem {
  id: string;
  file: File;
  title: string;
  slug: string;
  kind: DetectedArtworkKind;
  naturalDimensions: ImageDimensions | null;
  thumbUrl: string | null;
  status: BatchItemStatus;
  errorMessage?: string;
}

export type BatchSaleStatus = 'for_sale' | 'not_for_sale' | 'reserved' | 'sold';

export interface BatchArtworkPayloadInput {
  artistId: string;
  title: string;
  slug: string;
  kind: DetectedArtworkKind;
  year?: string | null;
  medium?: string | null;
  saleStatus?: BatchSaleStatus;
  widthCm: number;
  heightCm: number;
  primaryAssetId: string;
  defaultFrameId: string | null;
  defaultPedestalId: string | null;
}

export interface BatchImportDialogOptions {
  artists: ApiEntity[];
  frames: ApiEntity[];
  pedestals: ApiEntity[];
  initialArtistId?: string;
  t: Translator;
  onImported: () => void | Promise<void>;
  /** Optional overrides for testing */
  uploadAsset?: (
    file: File,
    kind?: string,
    name?: string,
    optimization?: ImageUploadOptions,
  ) => Promise<UploadedAssetResponse>;
  createArtwork?: (payload: Record<string, unknown>) => Promise<ApiEntity>;
  readDimensions?: (file: File) => Promise<ImageDimensions | null>;
}

const DEFAULT_SCULPTURE_HEIGHT_CM = 80;

const MEDIUM_PRESET_KEYS: readonly TranslationKey[] = [
  'mediumPreset.oil',
  'mediumPreset.etching',
  'mediumPreset.acrylic',
  'mediumPreset.watercolor',
  'mediumPreset.charcoal',
  'mediumPreset.photography',
  'mediumPreset.lithograph',
  'mediumPreset.bronze',
  'mediumPreset.marble',
  'mediumPreset.mixedMedia',
];

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Builds the API payload for a single batch-imported artwork.
 * Applies `defaultFrameId` only for paintings and `defaultPedestalId` only for sculptures,
 * and leaves `description` empty.
 */
export function buildBatchArtworkPayload(input: BatchArtworkPayloadInput): Record<string, unknown> {
  const trimmedMedium = input.medium?.trim() || null;
  const trimmedYear = input.year?.trim() || null;
  return {
    artistId: input.artistId,
    title: input.title,
    slug: input.slug,
    kind: input.kind,
    year: trimmedYear,
    medium: trimmedMedium,
    description: '',
    editionSize: 1,
    widthCm: input.widthCm,
    heightCm: input.heightCm,
    depthCm: 3,
    cornerRadiusMm: 3,
    canvasColor: '#e6e2d8',
    primaryAssetId: input.primaryAssetId,
    defaultFrameId: input.kind === 'painting' ? input.defaultFrameId : null,
    defaultPedestalId: input.kind === 'sculpture' ? input.defaultPedestalId : null,
    saleStatus: input.saleStatus ?? 'not_for_sale',
    priceCents: null,
    externalBuyUrl: null,
  };
}

/**
 * Derives a valid title and URL slug from an uploaded filename (without extension).
 */
export function deriveBatchTitleAndSlug(filename: string): { title: string; slug: string } {
  const stripped = stripFileExtension(filename) || filename.trim() || 'Artwork';
  const title = stripped.slice(0, 240);
  const slug = toArtworkSlug(title) || 'artwork';
  return { title, slug };
}

/**
 * Resolves the artwork dimensions (cm) for a queued item given the configured default width.
 */
export function resolveBatchItemDimensions(
  item: Pick<BatchQueueItem, 'kind' | 'naturalDimensions'>,
  defaultWidthCm: number,
  fallbackImageDims?: ImageDimensions | null,
): { widthCm: number; heightCm: number } {
  const widthCm = Number.isFinite(defaultWidthCm) && defaultWidthCm > 0 ? defaultWidthCm : 100;
  if (item.kind !== 'painting') {
    return { widthCm, heightCm: DEFAULT_SCULPTURE_HEIGHT_CM };
  }
  const dims = item.naturalDimensions ?? fallbackImageDims ?? null;
  const computedHeight = dims ? computeHeightFromAspectRatio(widthCm, dims.width, dims.height) : null;
  return { widthCm, heightCm: computedHeight ?? DEFAULT_SCULPTURE_HEIGHT_CM };
}

export function openBatchImportDialog(options: BatchImportDialogOptions): HTMLDialogElement {
  const { artists, frames, pedestals, initialArtistId = '', t, onImported } = options;
  const uploadAssetFn = options.uploadAsset ?? api.uploadAsset;
  const createArtworkFn =
    options.createArtwork ?? ((payload: Record<string, unknown>) => api.create('artworks?ensureUniqueSlug=true', payload));
  const readDimsFn = options.readDimensions ?? readImageDimensions;

  const headingId = 'bo-batch-import-title';
  const dialog = document.createElement('dialog');
  dialog.className = 'bo-batch-dialog';
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', headingId);

  const sortedArtists = [...artists].sort((a, b) =>
    String(a.name ?? '').localeCompare(String(b.name ?? ''), undefined, { sensitivity: 'base' }),
  );

  dialog.innerHTML = `
    <div class="bo-batch-shell">
      <header class="bo-batch-header">
        <div>
          <h2 id="${headingId}" class="bo-heading-icon">${renderIcon('folder-up', { size: 18 })} ${escapeHtml(t('backoffice.artworks.batchTitle'))}</h2>
          <p class="bo-muted bo-batch-subtitle">${escapeHtml(t('backoffice.artworks.batchSubtitle'))}</p>
        </div>
        <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-batch-close aria-label="${escapeHtml(t('common.close'))}" title="${escapeHtml(t('common.close'))}">${renderIcon('x', { size: 15 })}</button>
      </header>

      <div class="bo-batch-body">
        <div class="bo-row">
          <div class="bo-field">
            <label for="bo-batch-artist">${escapeHtml(t('backoffice.artworks.artist'))}</label>
            <select id="bo-batch-artist" name="artistId" required>
              ${sortedArtists
                .map(
                  (a) =>
                    `<option value="${escapeHtml(a.id)}" ${initialArtistId === a.id ? 'selected' : ''}>${escapeHtml(String(a.name ?? ''))}</option>`,
                )
                .join('')}
            </select>
          </div>
          <div class="bo-field">
            <label for="bo-batch-medium">${escapeHtml(t('backoffice.artworks.medium'))}</label>
            <input
              id="bo-batch-medium"
              name="medium"
              list="bo-batch-medium-presets"
              maxlength="200"
              placeholder="${escapeHtml(t('backoffice.artworks.mediumPlaceholder'))}"
            />
            <datalist id="bo-batch-medium-presets">
              ${MEDIUM_PRESET_KEYS.map((k) => `<option value="${escapeHtml(t(k))}"></option>`).join('')}
            </datalist>
          </div>
          <div class="bo-field">
            <label for="bo-batch-year">${escapeHtml(t('backoffice.artworks.year'))}</label>
            <input
              id="bo-batch-year"
              name="year"
              maxlength="40"
              placeholder="${escapeHtml(t('backoffice.artworks.yearPlaceholder'))}"
            />
          </div>
          <div class="bo-field">
            <label for="bo-batch-sale-status">${escapeHtml(t('backoffice.artworks.saleStatus'))}</label>
            <select id="bo-batch-sale-status" name="saleStatus">
              ${(['not_for_sale', 'for_sale', 'reserved', 'sold'] as const)
                .map((s) => `<option value="${s}" ${s === 'not_for_sale' ? 'selected' : ''}>${escapeHtml(t(`saleStatus.${s}`))}</option>`)
                .join('')}
            </select>
          </div>
          <div class="bo-field">
            <label for="bo-batch-width">${escapeHtml(t('backoffice.artworks.batchDefaultWidthCm'))}</label>
            <input id="bo-batch-width" name="defaultWidthCm" type="number" min="1" max="2000" step="any" value="100" required />
          </div>
        </div>

        <div class="bo-row">
          <div class="bo-field">
            <label for="bo-batch-frame">${escapeHtml(t('backoffice.artworks.defaultFrame'))}</label>
            <select id="bo-batch-frame" name="defaultFrameId">
              <option value="">${escapeHtml(t('backoffice.artworks.noFrame'))}</option>
              ${frames.map((f) => `<option value="${escapeHtml(f.id)}">${escapeHtml(String(f.name ?? ''))}</option>`).join('')}
            </select>
            <span class="bo-field-hint">${escapeHtml(t('backoffice.artworks.batchDefaultFrameHint'))}</span>
          </div>
          <div class="bo-field">
            <label for="bo-batch-pedestal">${escapeHtml(t('backoffice.artworks.defaultPedestal'))}</label>
            <select id="bo-batch-pedestal" name="defaultPedestalId">
              <option value="">${escapeHtml(t('backoffice.artworks.noPedestal'))}</option>
              ${pedestals.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(String(p.name ?? ''))}</option>`).join('')}
            </select>
            <span class="bo-field-hint">${escapeHtml(t('backoffice.artworks.batchDefaultPedestalHint'))}</span>
          </div>
        </div>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.artworks.imageOptimizationSection'))}</legend>
          <div class="bo-row">
            <div class="bo-field">
              <label for="bo-batch-format">${escapeHtml(t('backoffice.artworks.imageFormat'))}</label>
              <select id="bo-batch-format" name="imageFormat">
                <option value="webp" selected>${escapeHtml(t('backoffice.artworks.imageFormatWebp'))}</option>
                <option value="original">${escapeHtml(t('backoffice.artworks.imageFormatOriginal'))}</option>
              </select>
            </div>
            <div class="bo-field">
              <label for="bo-batch-maxdim">${escapeHtml(t('backoffice.artworks.imageMaxDim'))}</label>
              <select id="bo-batch-maxdim" name="imageMaxDim">
                <option value="1024">${escapeHtml(t('backoffice.artworks.imageMaxDim1024'))}</option>
                <option value="2048" selected>${escapeHtml(t('backoffice.artworks.imageMaxDim2048'))}</option>
                <option value="4096">${escapeHtml(t('backoffice.artworks.imageMaxDim4096'))}</option>
                <option value="0">${escapeHtml(t('backoffice.artworks.imageMaxDimOriginal'))}</option>
              </select>
            </div>
            <div class="bo-field">
              <label for="bo-batch-quality">${escapeHtml(t('backoffice.artworks.imageQuality'))}</label>
              <input id="bo-batch-quality" name="imageQuality" type="number" min="40" max="100" step="1" value="90" />
            </div>
          </div>
        </fieldset>

        <div class="bo-dropzone bo-batch-dropzone" data-batch-dropzone tabindex="0" role="button">
          <input
            class="bo-dropzone-input"
            type="file"
            multiple
            accept="image/*,.glb,.gltf"
            data-batch-file-input
            tabindex="-1"
          />
          <div class="bo-dropzone-body">
            <span class="bo-dropzone-icon" aria-hidden="true">${renderIcon('folder-up', { size: 22 })}</span>
            <span class="bo-dropzone-cta">${escapeHtml(t('backoffice.artworks.batchDropCta'))}</span>
            <span class="bo-dropzone-hint">${escapeHtml(t('backoffice.artworks.batchDropHint'))}</span>
          </div>
        </div>

        <div class="bo-batch-queue-header">
          <span class="bo-muted" data-batch-queue-count>${escapeHtml(t('backoffice.artworks.batchEmptyQueue'))}</span>
          <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-batch-clear aria-label="${escapeHtml(t('backoffice.artworks.batchClearQueue'))}" title="${escapeHtml(t('backoffice.artworks.batchClearQueue'))}" hidden>${renderIcon('rotate-ccw', { size: 14 })}</button>
        </div>

        <div class="bo-batch-queue-wrap" data-batch-queue-wrap hidden>
          <table class="bo-table bo-batch-table">
            <thead>
              <tr>
                <th>${escapeHtml(t('backoffice.artworks.batchColFile'))}</th>
                <th>${escapeHtml(t('backoffice.artworks.batchColType'))}</th>
                <th>${escapeHtml(t('backoffice.artworks.batchColDimensions'))}</th>
                <th>${escapeHtml(t('backoffice.artworks.batchColStatus'))}</th>
                <th></th>
              </tr>
            </thead>
            <tbody data-batch-queue-body></tbody>
          </table>
        </div>

        <div class="bo-batch-progress" data-batch-progress-wrap hidden>
          <progress class="bo-batch-progress-bar" data-batch-progress value="0" max="1"></progress>
          <p class="bo-muted bo-batch-progress-text" data-batch-progress-text></p>
        </div>

        <p class="bo-batch-summary" data-batch-summary hidden></p>
      </div>

      <footer class="bo-batch-footer">
        <button type="button" class="bo-btn bo-btn--secondary" data-batch-close>${escapeHtml(t('common.close'))}</button>
        <button type="button" class="bo-btn bo-btn--primary" data-batch-start disabled>
          ${escapeHtml(t('backoffice.artworks.batchStartButton', { count: 0 }))}
        </button>
      </footer>
    </div>
  `;

  bindImageOptimizationControls(dialog);
  dialog.querySelectorAll<HTMLLabelElement>('label[for]').forEach((label) => {
    const forId = label.getAttribute('for');
    if (!forId) return;
    const ctrl = dialog.querySelector<HTMLInputElement | HTMLSelectElement>(`#${forId}`);
    const propName = ctrl?.getAttribute('name');
    if (!propName) return;
    const iconHtml = renderPropertyIcon(propName === 'defaultWidthCm' ? 'widthCm' : propName, { size: 14 });
    if (iconHtml) {
      label.classList.add('bo-label-with-icon');
      label.insertAdjacentHTML('afterbegin', `${iconHtml} `);
    }
  });
  attachLightDismissFallback(dialog);

  const items: BatchQueueItem[] = [];
  let isImporting = false;
  let importedAny = false;
  let seq = 0;

  const artistSelect = dialog.querySelector<HTMLSelectElement>('select[name="artistId"]')!;
  const mediumInput = dialog.querySelector<HTMLInputElement>('input[name="medium"]')!;
  const yearInput = dialog.querySelector<HTMLInputElement>('input[name="year"]')!;
  const saleStatusSelect = dialog.querySelector<HTMLSelectElement>('select[name="saleStatus"]')!;
  const widthInput = dialog.querySelector<HTMLInputElement>('input[name="defaultWidthCm"]')!;
  const frameSelect = dialog.querySelector<HTMLSelectElement>('select[name="defaultFrameId"]')!;
  const pedestalSelect = dialog.querySelector<HTMLSelectElement>('select[name="defaultPedestalId"]')!;
  const formatSelect = dialog.querySelector<HTMLSelectElement>('select[name="imageFormat"]')!;
  const maxDimSelect = dialog.querySelector<HTMLSelectElement>('select[name="imageMaxDim"]')!;
  const qualityInput = dialog.querySelector<HTMLInputElement>('input[name="imageQuality"]')!;
  const dropzone = dialog.querySelector<HTMLElement>('[data-batch-dropzone]')!;
  const fileInput = dialog.querySelector<HTMLInputElement>('[data-batch-file-input]')!;
  const queueCountEl = dialog.querySelector<HTMLElement>('[data-batch-queue-count]')!;
  const clearBtn = dialog.querySelector<HTMLButtonElement>('[data-batch-clear]')!;
  const queueWrap = dialog.querySelector<HTMLElement>('[data-batch-queue-wrap]')!;
  const queueBody = dialog.querySelector<HTMLTableSectionElement>('[data-batch-queue-body]')!;
  const progressWrap = dialog.querySelector<HTMLElement>('[data-batch-progress-wrap]')!;
  const progressBar = dialog.querySelector<HTMLProgressElement>('[data-batch-progress]')!;
  const progressText = dialog.querySelector<HTMLElement>('[data-batch-progress-text]')!;
  const summaryEl = dialog.querySelector<HTMLElement>('[data-batch-summary]')!;
  const startBtn = dialog.querySelector<HTMLButtonElement>('[data-batch-start]')!;

  const revokeItemThumb = (item: BatchQueueItem) => {
    if (item.thumbUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(item.thumbUrl);
      item.thumbUrl = null;
    }
  };

  const getDefaultWidth = (): number => {
    const val = Number(widthInput.value);
    return Number.isFinite(val) && val > 0 ? val : 100;
  };

  const statusLabel = (item: BatchQueueItem): string => {
    switch (item.status) {
      case 'uploading':
        return t('backoffice.artworks.batchStatusUploading');
      case 'done':
        return t('backoffice.artworks.batchStatusDone');
      case 'error':
        return t('backoffice.artworks.batchStatusError');
      default:
        return t('backoffice.artworks.batchStatusPending');
    }
  };

  const renderQueue = () => {
    const pendingCount = items.filter((item) => item.status === 'pending').length;
    const defaultWidth = getDefaultWidth();

    queueCountEl.textContent =
      items.length === 0
        ? t('backoffice.artworks.batchEmptyQueue')
        : t('backoffice.artworks.batchQueueCount', { count: items.length });
    clearBtn.hidden = items.length === 0 || isImporting;
    queueWrap.hidden = items.length === 0;
    startBtn.disabled = isImporting || pendingCount === 0 || !artistSelect.value;
    startBtn.textContent = t('backoffice.artworks.batchStartButton', { count: pendingCount });

    queueBody.innerHTML = items
      .map((item) => {
        const dims = resolveBatchItemDimensions(item, defaultWidth);
        const typeLabel = t(`artworkKind.${item.kind}`);
        const sizeLabel = formatBytes(item.file.size);
        const thumbHtml =
          renderArtworkThumbBadge(item.kind, t) ??
          (item.thumbUrl
            ? `<img class="bo-thumb" src="${escapeHtml(item.thumbUrl)}" alt="${escapeHtml(item.title)}" />`
            : '');
        const statusClass = `bo-batch-status bo-batch-status--${item.status}`;
        const statusTitle = item.errorMessage ? ` title="${escapeHtml(item.errorMessage)}"` : '';
        return `
          <tr data-batch-row="${escapeHtml(item.id)}">
            <td>
              <div class="bo-batch-file-cell">
                ${thumbHtml}
                <div>
                  ${renderPrimaryCell(item.title)}
                  <div class="bo-muted bo-batch-file-meta">${escapeHtml(item.file.name)}${sizeLabel ? ` · ${escapeHtml(sizeLabel)}` : ''}</div>
                </div>
              </div>
            </td>
            <td>${escapeHtml(typeLabel)}</td>
            <td>${dims.widthCm} × ${dims.heightCm} cm</td>
            <td><span class="${statusClass}"${statusTitle}>${escapeHtml(statusLabel(item))}</span></td>
            <td>
              ${
                item.status === 'pending' && !isImporting
                  ? `<button type="button" class="bo-btn bo-btn--danger bo-btn--sm bo-btn--icon" data-batch-remove="${escapeHtml(item.id)}" aria-label="${escapeHtml(t('backoffice.artworks.batchRemoveFile'))}" title="${escapeHtml(t('backoffice.artworks.batchRemoveFile'))}">${renderIcon('trash', { size: 14 })}</button>`
                  : ''
              }
            </td>
          </tr>
        `;
      })
      .join('');

    queueBody.querySelectorAll<HTMLButtonElement>('[data-batch-remove]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.batchRemove;
        const idx = items.findIndex((it) => it.id === id);
        if (idx >= 0) {
          revokeItemThumb(items[idx]);
          items.splice(idx, 1);
          renderQueue();
        }
      });
    });
  };

  const addFiles = (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    summaryEl.hidden = true;
    for (const file of incoming) {
      const kind = classifyArtworkFile(file);
      const { title, slug } = deriveBatchTitleAndSlug(file.name);
      const thumbUrl =
        kind === 'painting' &&
        isArtworkImageFile(file) &&
        typeof URL !== 'undefined' &&
        typeof URL.createObjectURL === 'function'
          ? URL.createObjectURL(file)
          : null;

      const item: BatchQueueItem = {
        id: `batch-${++seq}`,
        file,
        title,
        slug,
        kind,
        naturalDimensions: null,
        thumbUrl,
        status: 'pending',
      };
      items.push(item);

      if (kind === 'painting') {
        void readDimsFn(file).then((dims) => {
          if (!dims) return;
          item.naturalDimensions = dims;
          renderQueue();
        });
      }
    }
    renderQueue();
  };

  dropzone.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('.bo-dropzone-input')) return;
    if (isImporting) return;
    fileInput.click();
  });

  dropzone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!isImporting) fileInput.click();
    }
  });

  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files.length > 0) {
      addFiles(fileInput.files);
      fileInput.value = '';
    }
  });

  const setDragging = (dragging: boolean) => {
    dropzone.dataset.dragging = String(dragging);
  };
  dropzone.addEventListener('dragenter', (event) => {
    event.preventDefault();
    if (!isImporting) setDragging(true);
  });
  dropzone.addEventListener('dragover', (event) => {
    event.preventDefault();
    if (!isImporting) setDragging(true);
  });
  dropzone.addEventListener('dragleave', (event) => {
    if (!dropzone.contains(event.relatedTarget as Node | null)) {
      setDragging(false);
    }
  });
  dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    setDragging(false);
    if (isImporting) return;
    if (event.dataTransfer?.files && event.dataTransfer.files.length > 0) {
      addFiles(event.dataTransfer.files);
    }
  });

  widthInput.addEventListener('input', () => renderQueue());
  artistSelect.addEventListener('change', () => renderQueue());

  clearBtn.addEventListener('click', () => {
    if (isImporting) return;
    for (const item of items) revokeItemThumb(item);
    items.length = 0;
    summaryEl.hidden = true;
    progressWrap.hidden = true;
    renderQueue();
  });

  startBtn.addEventListener('click', async () => {
    if (isImporting) return;
    const artistId = artistSelect.value;
    if (!artistId) {
      summaryEl.textContent = t('backoffice.artworks.batchNoArtistError');
      summaryEl.hidden = false;
      return;
    }

    const pendingItems = items.filter((item) => item.status === 'pending');
    if (pendingItems.length === 0) return;

    const defaultFrameId = frameSelect.value || null;
    const defaultPedestalId = pedestalSelect.value || null;
    const medium = mediumInput.value.trim() || null;
    const year = yearInput.value.trim() || null;
    const saleStatus = (saleStatusSelect.value || 'not_for_sale') as BatchSaleStatus;
    const defaultWidthCm = getDefaultWidth();
    const rawFormat = formatSelect.value === 'original' ? 'original' : 'webp';
    const parsedMaxDim = Number(maxDimSelect.value);
    const maxDim = parsedMaxDim > 0 ? Math.round(parsedMaxDim) : null;
    const parsedQuality = Number(qualityInput.value);
    const quality = Number.isFinite(parsedQuality) ? Math.min(100, Math.max(40, Math.round(parsedQuality))) : 90;
    const imageOptimization: ImageUploadOptions = { format: rawFormat, maxDim, quality };

    isImporting = true;
    summaryEl.hidden = true;
    progressWrap.hidden = false;
    progressBar.max = pendingItems.length;
    progressBar.value = 0;
    renderQueue();

    let succeeded = 0;
    let failed = 0;

    for (let i = 0; i < pendingItems.length; i++) {
      const item = pendingItems[i];
      item.status = 'uploading';
      progressText.textContent = t('backoffice.artworks.batchImporting', {
        current: i + 1,
        total: pendingItems.length,
        name: item.file.name,
      });
      renderQueue();

      try {
        const assetKind = item.kind === 'sculpture' ? 'model_gltf' : item.kind === 'video' ? 'video' : 'image';
        const uploaded = await uploadAssetFn(
          item.file,
          assetKind,
          undefined,
          item.kind === 'painting' ? imageOptimization : undefined,
        );

        const serverDims =
          typeof uploaded.widthPx === 'number' &&
          uploaded.widthPx > 0 &&
          typeof uploaded.heightPx === 'number' &&
          uploaded.heightPx > 0
            ? { width: uploaded.widthPx, height: uploaded.heightPx }
            : null;
        if (!item.naturalDimensions && serverDims) {
          item.naturalDimensions = serverDims;
        }

        const { widthCm, heightCm } = resolveBatchItemDimensions(item, defaultWidthCm, serverDims);
        const payload = buildBatchArtworkPayload({
          artistId,
          title: item.title,
          slug: item.slug,
          kind: item.kind,
          year,
          medium,
          saleStatus,
          widthCm,
          heightCm,
          primaryAssetId: uploaded.id,
          defaultFrameId,
          defaultPedestalId,
        });

        await createArtworkFn(payload);
        item.status = 'done';
        succeeded++;
        importedAny = true;
      } catch (err) {
        item.status = 'error';
        item.errorMessage = err instanceof Error ? err.message : String(err);
        failed++;
      }

      progressBar.value = i + 1;
      renderQueue();
    }

    isImporting = false;
    progressText.textContent = '';
    summaryEl.textContent = t('backoffice.artworks.batchSummary', { succeeded, failed });
    summaryEl.hidden = false;
    renderQueue();

    if (succeeded > 0) {
      await onImported();
    }
  });

  dialog.querySelectorAll<HTMLButtonElement>('[data-batch-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (isImporting) return;
      dialog.close();
    });
  });

  dialog.addEventListener('cancel', (event) => {
    if (isImporting) event.preventDefault();
  });

  dialog.addEventListener('close', () => {
    for (const item of items) revokeItemThumb(item);
    dialog.remove();
    if (importedAny) {
      void onImported();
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
