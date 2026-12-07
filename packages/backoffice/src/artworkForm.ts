import { renderIcon, type Translator } from '@art-gallery/shared';

export type ArtworkKindSelection = '' | 'painting' | 'sculpture' | 'video';

const VALID_KINDS = new Set<string>(['painting', 'sculpture', 'video']);

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Renders the square 48x48 table/queue preview badge for non-image artwork kinds
 * (3D sculptures and videos) with their corresponding Lucide icons.
 * Returns `null` for paintings or unknown kinds.
 */
export function renderArtworkThumbBadge(kind: unknown, t: Translator): string | null {
  if (kind === 'sculpture') {
    const fullLabel = escapeHtml(t('backoffice.artworks.preview3dBadge'));
    const shortLabel = escapeHtml(t('backoffice.artworks.preview3dShort'));
    return `<span class="bo-thumb-3d" title="${fullLabel}" aria-label="${fullLabel}">${renderIcon('box', { size: 18 })}<span>${shortLabel}</span></span>`;
  }
  if (kind === 'video') {
    const fullLabel = escapeHtml(t('backoffice.artworks.previewVideoBadge'));
    const shortLabel = escapeHtml(t('backoffice.artworks.previewVideoShort'));
    return `<span class="bo-thumb-video" title="${fullLabel}" aria-label="${fullLabel}">${renderIcon('video', { size: 18 })}<span>${shortLabel}</span></span>`;
  }
  return null;
}

/**
 * Renders the detail preview card placeholder for non-image artwork kinds
 * (3D sculptures and videos) with their corresponding Lucide icons.
 * Returns `null` for paintings or unknown kinds.
 */
export function renderArtworkPreviewPlaceholder(kind: unknown, t: Translator): string | null {
  if (kind === 'sculpture') {
    return `<div class="bo-preview-placeholder bo-preview-placeholder--3d">${renderIcon('box', { size: 18 })}<span>${escapeHtml(t('backoffice.artworks.preview3dBadge'))}</span></div>`;
  }
  if (kind === 'video') {
    return `<div class="bo-preview-placeholder bo-preview-placeholder--video">${renderIcon('video', { size: 18 })}<span>${escapeHtml(t('backoffice.artworks.previewVideoBadge'))}</span></div>`;
  }
  return null;
}

/**
 * Resolves whether a section/field tagged with `data-artwork-for` should be visible
 * for the currently selected artwork kind.
 */
export function isArtworkSectionVisible(rule: string, selectedKind: ArtworkKindSelection): boolean {
  if (!VALID_KINDS.has(selectedKind)) return false;
  const tokens = rule
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.includes('any')) return true;
  return tokens.includes(selectedKind);
}

/**
 * Applies visibility, disabled state, and file-input `accept` filtering to all
 * `[data-artwork-for]` blocks inside an artwork form according to the selected kind.
 */
export function syncArtworkFormVisibility(form: HTMLFormElement): ArtworkKindSelection {
  const kindSelect = form.querySelector<HTMLSelectElement>('select[name="kind"]');
  const raw = kindSelect?.value ?? '';
  const selectedKind: ArtworkKindSelection = VALID_KINDS.has(raw) ? (raw as ArtworkKindSelection) : '';

  const conditionalEls = Array.from(form.querySelectorAll<HTMLElement>('[data-artwork-for]'));
  for (const el of conditionalEls) {
    const rule = el.dataset.artworkFor ?? '';
    const visible = isArtworkSectionVisible(rule, selectedKind);
    el.hidden = !visible;
    el.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement>(
      'input, select, textarea, button',
    ).forEach((ctrl) => {
      ctrl.disabled = !visible;
    });
  }

  // Keep image optimization sub-controls consistent if format is "original"
  if (selectedKind === 'painting') {
    const formatSelect = form.querySelector<HTMLSelectElement>('select[name="imageFormat"]');
    if (formatSelect && formatSelect.value === 'original') {
      const maxDimSelect = form.querySelector<HTMLSelectElement>('select[name="imageMaxDim"]');
      const qualityInput = form.querySelector<HTMLInputElement>('input[name="imageQuality"]');
      if (maxDimSelect) maxDimSelect.disabled = true;
      if (qualityInput) qualityInput.disabled = true;
    }
  }

  // Narrow accepted file types on the asset dropzone to match the selected kind
  const assetInput = form.querySelector<HTMLInputElement>('input[name="assetFile"]');
  if (assetInput) {
    if (selectedKind === 'painting') {
      assetInput.setAttribute('accept', 'image/*');
    } else if (selectedKind === 'sculpture') {
      assetInput.setAttribute('accept', '.glb,.gltf');
    } else if (selectedKind === 'video') {
      assetInput.setAttribute('accept', 'video/mp4,video/webm,.mp4,.webm');
    } else {
      assetInput.removeAttribute('accept');
    }
  }

  return selectedKind;
}

/**
 * Binds dynamic kind-based field visibility for the artwork create/edit form.
 * In create mode, only the kind selector is shown until the user chooses Painting or Sculpture.
 */
export function bindArtworkFormControls(form: HTMLFormElement): void {
  const kindSelect = form.querySelector<HTMLSelectElement>('select[name="kind"]');
  if (!kindSelect) return;

  kindSelect.addEventListener('change', () => {
    syncArtworkFormVisibility(form);
  });

  syncArtworkFormVisibility(form);
}
