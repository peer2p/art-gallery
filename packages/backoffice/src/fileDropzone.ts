import { renderIcon, type Translator } from '@art-gallery/shared';
import { attachLightDismissFallback } from './helpDialog.js';

export type DropzonePreviewVariant = 'default' | 'avatar' | 'logo';

export interface FileDropzoneOptions {
  name: string;
  accept?: string;
  required?: boolean;
  currentImageUrl?: string | null;
  currentLabel?: string;
  previewVariant?: DropzonePreviewVariant;
  t: Translator;
}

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

export function openImagePreviewDialog(imageUrl: string, caption: string, t: Translator): HTMLDialogElement {
  const headingId = 'bo-image-preview-title';
  const dialog = document.createElement('dialog');
  dialog.className = 'bo-image-preview-dialog';
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', headingId);

  dialog.innerHTML = `
    <div class="bo-image-preview-shell">
      <header class="bo-image-preview-header">
        <h1 id="${headingId}">${escapeHtml(caption || t('backoffice.dropzone.previewTitle'))}</h1>
        <form method="dialog">
          <button type="submit" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" autofocus aria-label="${escapeHtml(t('common.close'))}" title="${escapeHtml(t('common.close'))}">${renderIcon('x', { size: 15 })}</button>
        </form>
      </header>
      <div class="bo-image-preview-stage">
        <img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(caption || t('backoffice.dropzone.previewTitle'))}" />
      </div>
    </div>
  `;

  attachLightDismissFallback(dialog);
  dialog.addEventListener('close', () => {
    dialog.returnValue = '';
    dialog.remove();
  });

  document.body.appendChild(dialog);
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
  return dialog;
}

export function renderFileDropzone(opts: FileDropzoneOptions): string {
  const variant = opts.previewVariant ?? 'default';
  const currentUrl = opts.currentImageUrl?.trim() ?? '';
  const hasCurrent = Boolean(currentUrl);
  const acceptAttr = opts.accept ? ` accept="${escapeHtml(opts.accept)}"` : '';
  const reqAttr = opts.required ? ' required' : '';
  const ctaText = hasCurrent ? opts.t('backoffice.dropzone.replaceCta') : opts.t('backoffice.dropzone.cta');
  const formatsHint = opts.accept
    ? `<span class="bo-dropzone-hint">${escapeHtml(opts.t('backoffice.dropzone.accepted', { formats: opts.accept }))}</span>`
    : '';
  const thumbClass =
    variant === 'logo'
      ? 'bo-dropzone-thumb bo-dropzone-thumb--logo'
      : variant === 'avatar'
        ? 'bo-dropzone-thumb bo-dropzone-thumb--avatar'
        : 'bo-dropzone-thumb';

  return `
    <div
      class="bo-dropzone"
      data-file-dropzone
      data-preview-variant="${escapeHtml(variant)}"
      data-initial-image-url="${escapeHtml(currentUrl)}"
      data-initial-label="${escapeHtml(opts.currentLabel ?? opts.t('backoffice.dropzone.currentImage'))}"
      tabindex="0"
      role="button"
    >
      <input
        class="bo-dropzone-input"
        name="${escapeHtml(opts.name)}"
        type="file"${acceptAttr}${reqAttr}
        tabindex="-1"
      />
      <div class="bo-dropzone-preview" data-dropzone-preview${hasCurrent ? '' : ' hidden'}>
        <button
          type="button"
          class="bo-dropzone-thumb-btn"
          data-dropzone-preview-open
          aria-label="${escapeHtml(opts.t('backoffice.dropzone.preview'))}"
          title="${escapeHtml(opts.t('backoffice.dropzone.preview'))}"
        >
          <img
            class="${thumbClass}"
            data-dropzone-thumb
            src="${escapeHtml(currentUrl)}"
            alt="${escapeHtml(opts.currentLabel ?? opts.t('backoffice.dropzone.currentImage'))}"
          />
        </button>
      </div>
      <div class="bo-dropzone-body">
        <span class="bo-dropzone-icon" aria-hidden="true">${renderIcon('upload', { size: 20 })}</span>
        <span class="bo-dropzone-cta" data-dropzone-cta>${escapeHtml(ctaText)}</span>
        <span class="bo-dropzone-meta" data-dropzone-meta${hasCurrent ? '' : ' hidden'}>${
          hasCurrent ? escapeHtml(opts.currentLabel ?? opts.t('backoffice.dropzone.currentImage')) : ''
        }</span>
        ${formatsHint}
      </div>
      <div class="bo-dropzone-actions" data-dropzone-actions${hasCurrent ? '' : ' hidden'}>
        <button
          type="button"
          class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon"
          data-dropzone-preview-open${hasCurrent ? '' : ' hidden'}
          aria-label="${escapeHtml(opts.t('backoffice.dropzone.preview'))}"
          title="${escapeHtml(opts.t('backoffice.dropzone.preview'))}"
        >${renderIcon('eye', { size: 14 })}</button>
        <button
          type="button"
          class="bo-btn bo-btn--danger bo-btn--sm bo-btn--icon"
          data-dropzone-clear
          aria-label="${escapeHtml(opts.t('backoffice.dropzone.clear'))}"
          title="${escapeHtml(opts.t('backoffice.dropzone.clear'))}"
          hidden
        >${renderIcon('trash', { size: 14 })}</button>
      </div>
    </div>
  `;
}

function isImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(file.name);
}

/**
 * Programmatically assigns a `File` to a dropzone `<input type="file">` and
 * dispatches a bubbling `change` event so dropzone previews and form listeners stay in sync.
 */
export function assignFileToDropzoneInput(input: HTMLInputElement, file: File): boolean {
  if (typeof DataTransfer === 'undefined') {
    return false;
  }
  const dt = new DataTransfer();
  dt.items.add(file);
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

/**
 * Binds drag-and-drop, file selection, live thumbnail preview, and lightbox preview
 * on all `[data-file-dropzone]` containers within `root`.
 * Returns a cleanup callback that revokes any created object URLs.
 */
export function bindFileDropzones(root: ParentNode, t: Translator): () => void {
  const objectUrls = new Set<string>();

  root.querySelectorAll<HTMLElement>('[data-file-dropzone]').forEach((zone) => {
    const input = zone.querySelector<HTMLInputElement>('.bo-dropzone-input');
    const previewWrap = zone.querySelector<HTMLElement>('[data-dropzone-preview]');
    const thumbImg = zone.querySelector<HTMLImageElement>('[data-dropzone-thumb]');
    const ctaEl = zone.querySelector<HTMLElement>('[data-dropzone-cta]');
    const metaEl = zone.querySelector<HTMLElement>('[data-dropzone-meta]');
    const actionsWrap = zone.querySelector<HTMLElement>('[data-dropzone-actions]');
    const previewButtons = zone.querySelectorAll<HTMLButtonElement>('[data-dropzone-preview-open]');
    const clearBtn = zone.querySelector<HTMLButtonElement>('[data-dropzone-clear]');
    if (!input) return;

    const initialImageUrl = zone.dataset.initialImageUrl ?? '';
    const initialLabel = zone.dataset.initialLabel ?? t('backoffice.dropzone.currentImage');
    let activeObjectUrl: string | null = null;
    let activePreviewUrl = initialImageUrl;
    let activePreviewLabel = initialLabel;

    const revokeActiveObjectUrl = () => {
      if (activeObjectUrl) {
        if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(activeObjectUrl);
        }
        objectUrls.delete(activeObjectUrl);
        activeObjectUrl = null;
      }
    };

    const syncUi = () => {
      const file = input.files?.[0] ?? null;
      revokeActiveObjectUrl();

      if (file) {
        const sizeLabel = formatBytes(file.size);
        const fileSummary = sizeLabel
          ? `${t('backoffice.dropzone.selectedFile', { name: file.name })} (${sizeLabel})`
          : t('backoffice.dropzone.selectedFile', { name: file.name });

        if (ctaEl) ctaEl.textContent = t('backoffice.dropzone.replaceCta');
        if (metaEl) {
          metaEl.textContent = fileSummary;
          metaEl.hidden = false;
        }
        if (clearBtn) clearBtn.hidden = false;
        if (actionsWrap) actionsWrap.hidden = false;

        if (isImageFile(file) && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          activeObjectUrl = URL.createObjectURL(file);
          objectUrls.add(activeObjectUrl);
          activePreviewUrl = activeObjectUrl;
          activePreviewLabel = file.name;
          if (thumbImg) {
            thumbImg.src = activeObjectUrl;
            thumbImg.alt = file.name;
          }
          if (previewWrap) previewWrap.hidden = false;
          previewButtons.forEach((b) => {
            b.hidden = false;
          });
        } else {
          activePreviewUrl = '';
          activePreviewLabel = file.name;
          if (previewWrap) previewWrap.hidden = true;
          previewButtons.forEach((b) => {
            b.hidden = true;
          });
        }
        return;
      }

      // No newly selected file -> revert to initial image if any
      activePreviewUrl = initialImageUrl;
      activePreviewLabel = initialLabel;
      if (clearBtn) clearBtn.hidden = true;
      if (initialImageUrl) {
        if (ctaEl) ctaEl.textContent = t('backoffice.dropzone.replaceCta');
        if (metaEl) {
          metaEl.textContent = initialLabel;
          metaEl.hidden = false;
        }
        if (thumbImg) {
          thumbImg.src = initialImageUrl;
          thumbImg.alt = initialLabel;
        }
        if (previewWrap) previewWrap.hidden = false;
        if (actionsWrap) actionsWrap.hidden = false;
        previewButtons.forEach((b) => {
          b.hidden = false;
        });
      } else {
        if (ctaEl) ctaEl.textContent = t('backoffice.dropzone.cta');
        if (metaEl) {
          metaEl.textContent = '';
          metaEl.hidden = true;
        }
        if (previewWrap) previewWrap.hidden = true;
        if (actionsWrap) actionsWrap.hidden = true;
        previewButtons.forEach((b) => {
          b.hidden = true;
        });
      }
    };

    const assignFile = (file: File) => {
      if (typeof DataTransfer !== 'undefined') {
        const dt = new DataTransfer();
        dt.items.add(file);
        input.files = dt.files;
      }
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };

    input.addEventListener('change', syncUi);

    zone.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-dropzone-preview-open], [data-dropzone-clear], .bo-dropzone-input')) {
        return;
      }
      input.click();
    });

    zone.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        const target = event.target as HTMLElement | null;
        if (target?.closest('[data-dropzone-preview-open], [data-dropzone-clear]')) return;
        event.preventDefault();
        input.click();
      }
    });

    const setDragging = (dragging: boolean) => {
      zone.dataset.dragging = String(dragging);
    };

    zone.addEventListener('dragenter', (event) => {
      event.preventDefault();
      setDragging(true);
    });
    zone.addEventListener('dragover', (event) => {
      event.preventDefault();
      setDragging(true);
    });
    zone.addEventListener('dragleave', (event) => {
      if (!zone.contains(event.relatedTarget as Node | null)) {
        setDragging(false);
      }
    });
    zone.addEventListener('drop', (event) => {
      event.preventDefault();
      setDragging(false);
      const file = event.dataTransfer?.files?.[0];
      if (file) assignFile(file);
    });

    previewButtons.forEach((btn) => {
      btn.addEventListener('click', (event) => {
        event.stopPropagation();
        if (!activePreviewUrl) return;
        openImagePreviewDialog(activePreviewUrl, activePreviewLabel, t);
      });
    });

    clearBtn?.addEventListener('click', (event) => {
      event.stopPropagation();
      input.value = '';
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });

  return () => {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      for (const url of objectUrls) {
        URL.revokeObjectURL(url);
      }
    }
    objectUrls.clear();
  };
}
