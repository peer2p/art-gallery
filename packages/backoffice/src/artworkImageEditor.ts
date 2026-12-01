import { renderIcon, type Translator } from '@art-gallery/shared';
import { computeHeightFromAspectRatio } from './artworkSizing.js';

export interface NormalizedCropRect {
  /** Left edge in [0..1] */
  x: number;
  /** Top edge in [0..1] */
  y: number;
  /** Width in (0..1] */
  w: number;
  /** Height in (0..1] */
  h: number;
}

export type CropHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w';

export interface ImageAdjustments {
  /** Percentage (50..180), default 100 */
  contrast: number;
  /** Percentage (0..200), default 100 */
  saturation: number;
}

export interface CroppedPixelRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface ArtworkImageEditorResult {
  file: File;
  croppedWidthPx: number;
  croppedHeightPx: number;
  updatedHeightCm: number | null;
}

export interface MountArtworkImageEditorOptions {
  container: HTMLElement;
  imageUrl: string;
  artworkTitle: string;
  artworkWidthCm: number;
  t: Translator;
  onSave: (result: ArtworkImageEditorResult) => Promise<void>;
  onCancel: () => void;
}

export const MIN_CROP_FRACTION = 0.05;

export function createFullCropRect(): NormalizedCropRect {
  return { x: 0, y: 0, w: 1, h: 1 };
}

/**
 * Clamps a normalized crop rectangle inside `[0..1] x [0..1]` while enforcing minimum size.
 */
export function clampCropRect(rect: NormalizedCropRect): NormalizedCropRect {
  const w = Math.min(1, Math.max(MIN_CROP_FRACTION, Number.isFinite(rect.w) ? rect.w : 1));
  const h = Math.min(1, Math.max(MIN_CROP_FRACTION, Number.isFinite(rect.h) ? rect.h : 1));
  const x = Math.min(1 - w, Math.max(0, Number.isFinite(rect.x) ? rect.x : 0));
  const y = Math.min(1 - h, Math.max(0, Number.isFinite(rect.y) ? rect.y : 0));
  return { x, y, w, h };
}

/**
 * Applies a normalized drag delta `(dx, dy)` to a starting crop rect for the given handle.
 */
export function applyCropDrag(
  start: NormalizedCropRect,
  handle: CropHandle,
  dx: number,
  dy: number,
): NormalizedCropRect {
  if (handle === 'move') {
    return clampCropRect({
      x: start.x + dx,
      y: start.y + dy,
      w: start.w,
      h: start.h,
    });
  }

  let left = start.x;
  let right = start.x + start.w;
  let top = start.y;
  let bottom = start.y + start.h;

  if (handle.includes('w')) {
    left = Math.min(right - MIN_CROP_FRACTION, Math.max(0, start.x + dx));
  }
  if (handle.includes('e')) {
    right = Math.max(left + MIN_CROP_FRACTION, Math.min(1, start.x + start.w + dx));
  }
  if (handle.includes('n')) {
    top = Math.min(bottom - MIN_CROP_FRACTION, Math.max(0, start.y + dy));
  }
  if (handle.includes('s')) {
    bottom = Math.max(top + MIN_CROP_FRACTION, Math.min(1, start.y + start.h + dy));
  }

  return clampCropRect({
    x: left,
    y: top,
    w: right - left,
    h: bottom - top,
  });
}

/**
 * Converts a normalized crop rect into integer source pixel coordinates.
 */
export function computeCroppedPixelRect(
  crop: NormalizedCropRect,
  naturalWidth: number,
  naturalHeight: number,
): CroppedPixelRect {
  const safe = clampCropRect(crop);
  const sx = Math.max(0, Math.min(naturalWidth - 1, Math.round(safe.x * naturalWidth)));
  const sy = Math.max(0, Math.min(naturalHeight - 1, Math.round(safe.y * naturalHeight)));
  const sw = Math.max(1, Math.min(naturalWidth - sx, Math.round(safe.w * naturalWidth)));
  const sh = Math.max(1, Math.min(naturalHeight - sy, Math.round(safe.h * naturalHeight)));
  return { sx, sy, sw, sh };
}

/**
 * Builds the CSS/Canvas2D filter string for contrast & saturation adjustments.
 */
export function buildCanvasFilterString(adjustments: ImageAdjustments): string {
  const contrast = Math.min(180, Math.max(50, Math.round(adjustments.contrast)));
  const saturation = Math.min(200, Math.max(0, Math.round(adjustments.saturation)));
  if (contrast === 100 && saturation === 100) return 'none';
  return `contrast(${contrast}%) saturate(${saturation}%)`;
}

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function hitTestCropHandle(
  px: number,
  py: number,
  crop: NormalizedCropRect,
  canvasW: number,
  canvasH: number,
): CropHandle | null {
  const left = crop.x * canvasW;
  const top = crop.y * canvasH;
  const right = (crop.x + crop.w) * canvasW;
  const bottom = (crop.y + crop.h) * canvasH;
  const cornerRadius = 14;
  const edgeThreshold = 10;

  const nearLeft = Math.abs(px - left) <= cornerRadius;
  const nearRight = Math.abs(px - right) <= cornerRadius;
  const nearTop = Math.abs(py - top) <= cornerRadius;
  const nearBottom = Math.abs(py - bottom) <= cornerRadius;

  if (nearLeft && nearTop) return 'nw';
  if (nearRight && nearTop) return 'ne';
  if (nearLeft && nearBottom) return 'sw';
  if (nearRight && nearBottom) return 'se';

  if (px >= left && px <= right) {
    if (Math.abs(py - top) <= edgeThreshold) return 'n';
    if (Math.abs(py - bottom) <= edgeThreshold) return 's';
  }
  if (py >= top && py <= bottom) {
    if (Math.abs(px - left) <= edgeThreshold) return 'w';
    if (Math.abs(px - right) <= edgeThreshold) return 'e';
  }

  if (px > left && px < right && py > top && py < bottom) {
    return 'move';
  }
  return null;
}

function cursorForHandle(handle: CropHandle | null): string {
  switch (handle) {
    case 'nw':
    case 'se':
      return 'nwse-resize';
    case 'ne':
    case 'sw':
      return 'nesw-resize';
    case 'n':
    case 's':
      return 'ns-resize';
    case 'e':
    case 'w':
      return 'ew-resize';
    case 'move':
      return 'move';
    default:
      return 'crosshair';
  }
}

/**
 * Mounts an interactive image cropper + contrast/saturation editor inside `container`.
 * Returns a cleanup callback.
 */
export function mountArtworkImageEditor(options: MountArtworkImageEditorOptions): () => void {
  const { container, imageUrl, artworkTitle, artworkWidthCm, t, onSave, onCancel } = options;

  container.innerHTML = `
    <div class="bo-img-editor" data-img-editor>
      <div class="bo-img-editor-stage">
        <canvas class="bo-img-editor-canvas" data-img-editor-canvas></canvas>
      </div>
      <div class="bo-img-editor-meta">
        <span class="bo-muted" data-img-editor-crop-size></span>
        <span class="bo-muted">${escapeHtml(t('backoffice.artworks.imageEditorCropHint'))}</span>
      </div>
      <div class="bo-img-editor-sliders">
        <label class="bo-img-editor-slider">
          <span>${escapeHtml(t('backoffice.artworks.imageEditorContrast'))}: <strong data-contrast-val>100%</strong></span>
          <input type="range" name="contrast" min="50" max="180" step="1" value="100" />
        </label>
        <label class="bo-img-editor-slider">
          <span>${escapeHtml(t('backoffice.artworks.imageEditorSaturation'))}: <strong data-saturation-val>100%</strong></span>
          <input type="range" name="saturation" min="0" max="200" step="1" value="100" />
        </label>
      </div>
      <label class="bo-img-editor-check">
        <input type="checkbox" name="updateHeight" checked />
        <span>${escapeHtml(t('backoffice.artworks.imageEditorUpdateHeight'))}</span>
      </label>
      <div class="bo-img-editor-actions">
        <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-img-editor-reset aria-label="${escapeHtml(t('backoffice.artworks.imageEditorReset'))}" title="${escapeHtml(t('backoffice.artworks.imageEditorReset'))}">${renderIcon('rotate-ccw', { size: 14 })}</button>
        <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-img-editor-cancel aria-label="${escapeHtml(t('common.cancel'))}" title="${escapeHtml(t('common.cancel'))}">${renderIcon('x', { size: 14 })}</button>
        <button type="button" class="bo-btn bo-btn--primary bo-btn--sm" data-img-editor-apply title="${escapeHtml(t('backoffice.artworks.imageEditorApply'))}" disabled>${renderIcon('check', { size: 14 })} ${escapeHtml(t('backoffice.artworks.imageEditorApply'))}</button>
      </div>
    </div>
  `;

  const canvas = container.querySelector<HTMLCanvasElement>('[data-img-editor-canvas]')!;
  const cropSizeEl = container.querySelector<HTMLElement>('[data-img-editor-crop-size]')!;
  const contrastInput = container.querySelector<HTMLInputElement>('input[name="contrast"]')!;
  const saturationInput = container.querySelector<HTMLInputElement>('input[name="saturation"]')!;
  const contrastValEl = container.querySelector<HTMLElement>('[data-contrast-val]')!;
  const saturationValEl = container.querySelector<HTMLElement>('[data-saturation-val]')!;
  const updateHeightCheckbox = container.querySelector<HTMLInputElement>('input[name="updateHeight"]')!;
  const resetBtn = container.querySelector<HTMLButtonElement>('[data-img-editor-reset]')!;
  const cancelBtn = container.querySelector<HTMLButtonElement>('[data-img-editor-cancel]')!;
  const applyBtn = container.querySelector<HTMLButtonElement>('[data-img-editor-apply]')!;

  let disposed = false;
  let loadedImg: HTMLImageElement | null = null;
  let crop = createFullCropRect();
  const adjustments: ImageAdjustments = { contrast: 100, saturation: 100 };

  let activeDrag: {
    pointerId: number;
    handle: CropHandle;
    startX: number;
    startY: number;
    startCrop: NormalizedCropRect;
  } | null = null;

  const draw = () => {
    if (!loadedImg || disposed) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Draw filtered image
    ctx.save();
    ctx.filter = buildCanvasFilterString(adjustments);
    ctx.drawImage(loadedImg, 0, 0, w, h);
    ctx.restore();

    // Draw dark scrim outside crop rectangle
    const cx = crop.x * w;
    const cy = crop.y * h;
    const cw = crop.w * w;
    const ch = crop.h * h;

    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
    ctx.fillRect(0, 0, w, cy);
    ctx.fillRect(0, cy + ch, w, h - (cy + ch));
    ctx.fillRect(0, cy, cx, ch);
    ctx.fillRect(cx + cw, cy, w - (cx + cw), ch);

    // Crop outline
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(cx + 1, cy + 1, Math.max(0, cw - 2), Math.max(0, ch - 2));

    // Rule-of-thirds guides
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx + cw / 3, cy);
    ctx.lineTo(cx + cw / 3, cy + ch);
    ctx.moveTo(cx + (2 * cw) / 3, cy);
    ctx.lineTo(cx + (2 * cw) / 3, cy + ch);
    ctx.moveTo(cx, cy + ch / 3);
    ctx.lineTo(cx + cw, cy + ch / 3);
    ctx.moveTo(cx, cy + (2 * ch) / 3);
    ctx.lineTo(cx + cw, cy + (2 * ch) / 3);
    ctx.stroke();

    // Corner handles
    const handleSize = 10;
    const corners: [number, number][] = [
      [cx, cy],
      [cx + cw, cy],
      [cx, cy + ch],
      [cx + cw, cy + ch],
    ];
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 1.5;
    for (const [hx, hy] of corners) {
      ctx.fillRect(hx - handleSize / 2, hy - handleSize / 2, handleSize, handleSize);
      ctx.strokeRect(hx - handleSize / 2, hy - handleSize / 2, handleSize, handleSize);
    }
    ctx.restore();

    const pxRect = computeCroppedPixelRect(crop, loadedImg.naturalWidth, loadedImg.naturalHeight);
    cropSizeEl.textContent = t('backoffice.artworks.imageEditorCropSize', {
      width: pxRect.sw,
      height: pxRect.sh,
    });
  };

  const getCanvasPoint = (event: PointerEvent): { px: number; py: number } => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    return {
      px: (event.clientX - rect.left) * scaleX,
      py: (event.clientY - rect.top) * scaleY,
    };
  };

  const onPointerDown = (event: PointerEvent) => {
    if (!loadedImg) return;
    const { px, py } = getCanvasPoint(event);
    const handle = hitTestCropHandle(px, py, crop, canvas.width, canvas.height);
    if (!handle) return;

    event.preventDefault();
    activeDrag = {
      pointerId: event.pointerId,
      handle,
      startX: px,
      startY: py,
      startCrop: { ...crop },
    };
    if (typeof canvas.setPointerCapture === 'function') {
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Ignore capture errors in synthetic test environments
      }
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!loadedImg) return;
    const { px, py } = getCanvasPoint(event);
    if (!activeDrag) {
      const hoverHandle = hitTestCropHandle(px, py, crop, canvas.width, canvas.height);
      canvas.style.cursor = cursorForHandle(hoverHandle);
      return;
    }
    if (event.pointerId !== activeDrag.pointerId) return;

    const dx = canvas.width > 0 ? (px - activeDrag.startX) / canvas.width : 0;
    const dy = canvas.height > 0 ? (py - activeDrag.startY) / canvas.height : 0;
    crop = applyCropDrag(activeDrag.startCrop, activeDrag.handle, dx, dy);
    draw();
  };

  const onPointerUp = (event: PointerEvent) => {
    if (!activeDrag || event.pointerId !== activeDrag.pointerId) return;
    activeDrag = null;
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);

  contrastInput.addEventListener('input', () => {
    adjustments.contrast = Number(contrastInput.value);
    contrastValEl.textContent = `${adjustments.contrast}%`;
    draw();
  });

  saturationInput.addEventListener('input', () => {
    adjustments.saturation = Number(saturationInput.value);
    saturationValEl.textContent = `${adjustments.saturation}%`;
    draw();
  });

  resetBtn.addEventListener('click', () => {
    crop = createFullCropRect();
    adjustments.contrast = 100;
    adjustments.saturation = 100;
    contrastInput.value = '100';
    saturationInput.value = '100';
    contrastValEl.textContent = '100%';
    saturationValEl.textContent = '100%';
    draw();
  });

  cancelBtn.addEventListener('click', () => {
    onCancel();
  });

  applyBtn.addEventListener('click', async () => {
    if (!loadedImg || applyBtn.disabled) return;
    applyBtn.disabled = true;

    try {
      const { sx, sy, sw, sh } = computeCroppedPixelRect(crop, loadedImg.naturalWidth, loadedImg.naturalHeight);
      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = sw;
      exportCanvas.height = sh;
      const exportCtx = exportCanvas.getContext('2d');
      if (!exportCtx) {
        throw new Error('Could not initialize 2D canvas context');
      }

      exportCtx.filter = buildCanvasFilterString(adjustments);
      exportCtx.drawImage(loadedImg, sx, sy, sw, sh, 0, 0, sw, sh);

      const blob = await new Promise<Blob | null>((resolve) => {
        exportCanvas.toBlob((b) => resolve(b), 'image/png');
      });
      if (!blob) {
        throw new Error('Failed to encode edited image');
      }

      const safeBase = artworkTitle.trim().replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 60) || 'artwork';
      const file = new File([blob], `${safeBase}-edited.png`, { type: 'image/png' });
      const updatedHeightCm = updateHeightCheckbox.checked
        ? computeHeightFromAspectRatio(artworkWidthCm, sw, sh)
        : null;

      await onSave({
        file,
        croppedWidthPx: sw,
        croppedHeightPx: sh,
        updatedHeightCm,
      });
    } finally {
      if (!disposed) {
        applyBtn.disabled = false;
      }
    }
  });

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    if (disposed) return;
    loadedImg = img;
    const maxPreviewW = 420;
    const maxPreviewH = 320;
    const scale = Math.min(1, maxPreviewW / img.naturalWidth, maxPreviewH / img.naturalHeight);
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    applyBtn.disabled = false;
    draw();
  };
  img.src = imageUrl;

  return () => {
    disposed = true;
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
  };
}
