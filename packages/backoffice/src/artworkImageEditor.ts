import { renderIcon, type Translator } from '@art-gallery/shared';
import { computeHeightFromAspectRatio } from './artworkSizing.js';
import { openHelpDialog } from './helpDialog.js';
import {
  applyImageAdjustmentsToPixels,
  clampPerspectivePoint,
  computeAutoEnhance,
  computeRectifiedDimensions,
  computeStraightenZoom,
  computeWhiteBalanceGains,
  createDefaultAdjustments,
  createDefaultGeometry,
  createDefaultPerspective,
  isDefaultAdjustments,
  isDefaultPerspective,
  warpPerspectivePixels,
  type ImageAdjustments,
  type ImageGeometry,
  type PerspectiveCornerKey,
  type PerspectiveCorners,
} from './imageProcessing.js';

export type { ImageAdjustments, ImageGeometry, PerspectiveCornerKey, PerspectiveCorners };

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

export type EditorInteractionMode = 'crop' | 'perspective' | 'eyedropper';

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
 * Builds the CSS/Canvas2D filter string for basic contrast & saturation adjustments.
 */
export function buildCanvasFilterString(
  adjustments: Pick<ImageAdjustments, 'contrast' | 'saturation'>,
): string {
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

function hitTestPerspectiveCorner(
  px: number,
  py: number,
  corners: PerspectiveCorners,
  canvasW: number,
  canvasH: number,
): PerspectiveCornerKey | null {
  const keys: PerspectiveCornerKey[] = ['tl', 'tr', 'br', 'bl'];
  const radius = 16;
  let closest: PerspectiveCornerKey | null = null;
  let bestDist = radius;
  for (const key of keys) {
    const cx = corners[key].x * canvasW;
    const cy = corners[key].y * canvasH;
    const dist = Math.hypot(px - cx, py - cy);
    if (dist <= bestDist) {
      bestDist = dist;
      closest = key;
    }
  }
  return closest;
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
 * Renders an `HTMLImageElement` onto an offscreen canvas with quarter-turn rotation
 * and fine straighten rotation (auto-zoomed to avoid black corners).
 */
function renderRotatedSourceCanvas(
  img: HTMLImageElement,
  rotationQuarterTurns: 0 | 1 | 2 | 3,
  straightenDeg: number,
  maxWidth?: number,
  maxHeight?: number,
): HTMLCanvasElement {
  const swapped = rotationQuarterTurns === 1 || rotationQuarterTurns === 3;
  const baseW = swapped ? img.naturalHeight : img.naturalWidth;
  const baseH = swapped ? img.naturalWidth : img.naturalHeight;

  let scale = 1;
  if (maxWidth && maxHeight) {
    scale = Math.min(1, maxWidth / baseW, maxHeight / baseH);
  }
  const outW = Math.max(1, Math.round(baseW * scale));
  const outH = Math.max(1, Math.round(baseH * scale));

  const offscreen = document.createElement('canvas');
  offscreen.width = outW;
  offscreen.height = outH;
  const ctx = offscreen.getContext('2d');
  if (!ctx) return offscreen;

  const zoom = computeStraightenZoom(outW, outH, straightenDeg);
  const totalRad = ((rotationQuarterTurns * 90 + straightenDeg) * Math.PI) / 180;

  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate(totalRad);
  ctx.scale(zoom, zoom);
  const drawW = img.naturalWidth * scale;
  const drawH = img.naturalHeight * scale;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  return offscreen;
}

function formatSigned(val: number, suffix = ''): string {
  if (val > 0) return `+${val}${suffix}`;
  return `${val}${suffix}`;
}

/**
 * Mounts an interactive artwork image editor supporting crop, 90° rotate, straighten,
 * 4-corner perspective rectification, auto-enhance, white-balance eyedropper, tonal/color
 * adjustments, sharpening, edge-preserving denoise, before/after comparison, and contextual help.
 * Returns a cleanup callback.
 */
export function mountArtworkImageEditor(options: MountArtworkImageEditorOptions): () => void {
  const { container, imageUrl, artworkTitle, artworkWidthCm, t, onSave, onCancel } = options;

  container.innerHTML = `
    <div class="bo-img-editor" data-img-editor>
      <div class="bo-img-editor-toolbar">
        <div class="bo-img-editor-toolgroup">
          <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-img-editor-auto title="${escapeHtml(t('backoffice.artworks.imageEditorAutoEnhanceHint'))}">
            ${renderIcon('wand', { size: 14 })} ${escapeHtml(t('backoffice.artworks.imageEditorAutoEnhance'))}
          </button>
          <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-img-editor-eyedropper aria-pressed="false" title="${escapeHtml(t('backoffice.artworks.imageEditorEyedropperHint'))}">
            ${renderIcon('pipette', { size: 14 })} ${escapeHtml(t('backoffice.artworks.imageEditorWhiteBalance'))}
          </button>
          <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-img-editor-perspective aria-pressed="false" title="${escapeHtml(t('backoffice.artworks.imageEditorPerspectiveHint'))}">
            ${renderIcon('scan', { size: 14 })} ${escapeHtml(t('backoffice.artworks.imageEditorPerspective'))}
          </button>
          <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-img-editor-rotate-ccw aria-label="${escapeHtml(t('backoffice.artworks.imageEditorRotateLeft'))}" title="${escapeHtml(t('backoffice.artworks.imageEditorRotateLeft'))}">
            ${renderIcon('rotate-ccw', { size: 14 })}
          </button>
          <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-img-editor-rotate-cw aria-label="${escapeHtml(t('backoffice.artworks.imageEditorRotateRight'))}" title="${escapeHtml(t('backoffice.artworks.imageEditorRotateRight'))}">
            ${renderIcon('rotate-cw', { size: 14 })}
          </button>
        </div>
        <div class="bo-img-editor-toolgroup">
          <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-img-editor-compare aria-pressed="false" title="${escapeHtml(t('backoffice.artworks.imageEditorCompareHint'))}">
            ${renderIcon('eye', { size: 14 })} ${escapeHtml(t('backoffice.artworks.imageEditorCompare'))}
          </button>
          <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-img-editor-help aria-label="${escapeHtml(t('backoffice.help.button'))}" title="${escapeHtml(t('backoffice.help.button'))}">
            ${renderIcon('help-circle', { size: 15 })}
          </button>
        </div>
      </div>

      <div class="bo-img-editor-stage">
        <canvas class="bo-img-editor-canvas" data-img-editor-canvas></canvas>
      </div>

      <div class="bo-img-editor-meta">
        <span class="bo-muted" data-img-editor-crop-size></span>
        <span class="bo-muted" data-img-editor-hint>${escapeHtml(t('backoffice.artworks.imageEditorCropHint'))}</span>
      </div>

      <div class="bo-img-editor-section-label">${escapeHtml(t('backoffice.artworks.imageEditorGroupLightColor'))}</div>
      <div class="bo-img-editor-sliders">
        <label class="bo-img-editor-slider">
          <span>${escapeHtml(t('backoffice.artworks.imageEditorBrightness'))}: <strong data-brightness-val>100%</strong></span>
          <input type="range" name="brightness" min="50" max="150" step="1" value="100" />
        </label>
        <label class="bo-img-editor-slider">
          <span>${escapeHtml(t('backoffice.artworks.imageEditorGamma'))}: <strong data-gamma-val>1.00</strong></span>
          <input type="range" name="gamma" min="0.5" max="2" step="0.05" value="1" />
        </label>
        <label class="bo-img-editor-slider">
          <span>${escapeHtml(t('backoffice.artworks.imageEditorContrast'))}: <strong data-contrast-val>100%</strong></span>
          <input type="range" name="contrast" min="50" max="180" step="1" value="100" />
        </label>
        <label class="bo-img-editor-slider">
          <span>${escapeHtml(t('backoffice.artworks.imageEditorSaturation'))}: <strong data-saturation-val>100%</strong></span>
          <input type="range" name="saturation" min="0" max="200" step="1" value="100" />
        </label>
        <label class="bo-img-editor-slider">
          <span>${escapeHtml(t('backoffice.artworks.imageEditorTemperature'))}: <strong data-temperature-val>0</strong></span>
          <input type="range" name="temperature" min="-100" max="100" step="1" value="0" />
        </label>
        <label class="bo-img-editor-slider">
          <span>${escapeHtml(t('backoffice.artworks.imageEditorShadows'))}: <strong data-shadows-val>0</strong></span>
          <input type="range" name="shadows" min="-100" max="100" step="1" value="0" />
        </label>
        <label class="bo-img-editor-slider">
          <span>${escapeHtml(t('backoffice.artworks.imageEditorHighlights'))}: <strong data-highlights-val>0</strong></span>
          <input type="range" name="highlights" min="-100" max="100" step="1" value="0" />
        </label>
      </div>

      <div class="bo-img-editor-section-label">${escapeHtml(t('backoffice.artworks.imageEditorGroupDetailGeometry'))}</div>
      <div class="bo-img-editor-sliders">
        <label class="bo-img-editor-slider">
          <span>${escapeHtml(t('backoffice.artworks.imageEditorSharpen'))}: <strong data-sharpen-val>0%</strong></span>
          <input type="range" name="sharpen" min="0" max="100" step="1" value="0" />
        </label>
        <label class="bo-img-editor-slider">
          <span>${escapeHtml(t('backoffice.artworks.imageEditorDenoise'))}: <strong data-denoise-val>0%</strong></span>
          <input type="range" name="denoise" min="0" max="100" step="1" value="0" />
        </label>
        <label class="bo-img-editor-slider">
          <span>${escapeHtml(t('backoffice.artworks.imageEditorStraighten'))}: <strong data-straighten-val>0.0°</strong></span>
          <input type="range" name="straighten" min="-15" max="15" step="0.5" value="0" />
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
  const hintEl = container.querySelector<HTMLElement>('[data-img-editor-hint]')!;

  const autoBtn = container.querySelector<HTMLButtonElement>('[data-img-editor-auto]')!;
  const eyedropperBtn = container.querySelector<HTMLButtonElement>('[data-img-editor-eyedropper]')!;
  const perspectiveBtn = container.querySelector<HTMLButtonElement>('[data-img-editor-perspective]')!;
  const rotateCcwBtn = container.querySelector<HTMLButtonElement>('[data-img-editor-rotate-ccw]')!;
  const rotateCwBtn = container.querySelector<HTMLButtonElement>('[data-img-editor-rotate-cw]')!;
  const compareBtn = container.querySelector<HTMLButtonElement>('[data-img-editor-compare]')!;
  const helpBtn = container.querySelector<HTMLButtonElement>('[data-img-editor-help]')!;

  const brightnessInput = container.querySelector<HTMLInputElement>('input[name="brightness"]')!;
  const gammaInput = container.querySelector<HTMLInputElement>('input[name="gamma"]')!;
  const contrastInput = container.querySelector<HTMLInputElement>('input[name="contrast"]')!;
  const saturationInput = container.querySelector<HTMLInputElement>('input[name="saturation"]')!;
  const temperatureInput = container.querySelector<HTMLInputElement>('input[name="temperature"]')!;
  const shadowsInput = container.querySelector<HTMLInputElement>('input[name="shadows"]')!;
  const highlightsInput = container.querySelector<HTMLInputElement>('input[name="highlights"]')!;
  const sharpenInput = container.querySelector<HTMLInputElement>('input[name="sharpen"]')!;
  const denoiseInput = container.querySelector<HTMLInputElement>('input[name="denoise"]')!;
  const straightenInput = container.querySelector<HTMLInputElement>('input[name="straighten"]')!;

  const brightnessValEl = container.querySelector<HTMLElement>('[data-brightness-val]')!;
  const gammaValEl = container.querySelector<HTMLElement>('[data-gamma-val]')!;
  const contrastValEl = container.querySelector<HTMLElement>('[data-contrast-val]')!;
  const saturationValEl = container.querySelector<HTMLElement>('[data-saturation-val]')!;
  const temperatureValEl = container.querySelector<HTMLElement>('[data-temperature-val]')!;
  const shadowsValEl = container.querySelector<HTMLElement>('[data-shadows-val]')!;
  const highlightsValEl = container.querySelector<HTMLElement>('[data-highlights-val]')!;
  const sharpenValEl = container.querySelector<HTMLElement>('[data-sharpen-val]')!;
  const denoiseValEl = container.querySelector<HTMLElement>('[data-denoise-val]')!;
  const straightenValEl = container.querySelector<HTMLElement>('[data-straighten-val]')!;

  const updateHeightCheckbox = container.querySelector<HTMLInputElement>('input[name="updateHeight"]')!;
  const resetBtn = container.querySelector<HTMLButtonElement>('[data-img-editor-reset]')!;
  const cancelBtn = container.querySelector<HTMLButtonElement>('[data-img-editor-cancel]')!;
  const applyBtn = container.querySelector<HTMLButtonElement>('[data-img-editor-apply]')!;

  let disposed = false;
  let loadedImg: HTMLImageElement | null = null;
  let crop = createFullCropRect();
  let adjustments: ImageAdjustments = createDefaultAdjustments();
  let geometry: ImageGeometry = createDefaultGeometry();
  let mode: EditorInteractionMode = 'crop';
  let comparingOriginal = false;
  let straighteningActive = false;

  // Cached geometrically transformed preview pixels for smooth 60fps slider dragging
  let cachedBasePreview: {
    width: number;
    height: number;
    pixels: Uint8ClampedArray;
    naturalEquivalentW: number;
    naturalEquivalentH: number;
  } | null = null;

  let activeCropDrag: {
    pointerId: number;
    handle: CropHandle;
    startX: number;
    startY: number;
    startCrop: NormalizedCropRect;
  } | null = null;

  let activePerspectiveDrag: {
    pointerId: number;
    corner: PerspectiveCornerKey;
  } | null = null;

  const updateModeUi = () => {
    eyedropperBtn.setAttribute('aria-pressed', String(mode === 'eyedropper'));
    eyedropperBtn.classList.toggle('bo-btn--active', mode === 'eyedropper');
    perspectiveBtn.setAttribute('aria-pressed', String(mode === 'perspective'));
    perspectiveBtn.classList.toggle('bo-btn--active', mode === 'perspective');

    if (mode === 'eyedropper') {
      hintEl.textContent = t('backoffice.artworks.imageEditorEyedropperActiveHint');
      canvas.style.cursor = 'crosshair';
    } else if (mode === 'perspective') {
      hintEl.textContent = t('backoffice.artworks.imageEditorPerspectiveActiveHint');
      canvas.style.cursor = 'grab';
    } else {
      hintEl.textContent = t('backoffice.artworks.imageEditorCropHint');
    }
  };

  const syncSliderLabels = () => {
    brightnessInput.value = String(adjustments.brightness);
    gammaInput.value = String(adjustments.gamma);
    contrastInput.value = String(adjustments.contrast);
    saturationInput.value = String(adjustments.saturation);
    temperatureInput.value = String(adjustments.temperature);
    shadowsInput.value = String(adjustments.shadows);
    highlightsInput.value = String(adjustments.highlights);
    sharpenInput.value = String(adjustments.sharpen);
    denoiseInput.value = String(adjustments.denoise);
    straightenInput.value = String(geometry.straightenDeg);

    brightnessValEl.textContent = `${adjustments.brightness}%`;
    gammaValEl.textContent = adjustments.gamma.toFixed(2);
    contrastValEl.textContent = `${adjustments.contrast}%`;
    saturationValEl.textContent = `${adjustments.saturation}%`;
    temperatureValEl.textContent = formatSigned(adjustments.temperature);
    shadowsValEl.textContent = formatSigned(adjustments.shadows);
    highlightsValEl.textContent = formatSigned(adjustments.highlights);
    sharpenValEl.textContent = `${adjustments.sharpen}%`;
    denoiseValEl.textContent = `${adjustments.denoise}%`;
    straightenValEl.textContent = `${geometry.straightenDeg.toFixed(1)}°`;
  };

  const rebuildBasePreview = () => {
    if (!loadedImg) {
      cachedBasePreview = null;
      return;
    }

    const maxPreviewW = 460;
    const maxPreviewH = 340;
    const rotatedCanvas = renderRotatedSourceCanvas(
      loadedImg,
      geometry.rotationQuarterTurns,
      geometry.straightenDeg,
      maxPreviewW,
      maxPreviewH,
    );
    const rCtx = rotatedCanvas.getContext('2d');
    if (!rCtx) return;

    const swapped = geometry.rotationQuarterTurns === 1 || geometry.rotationQuarterTurns === 3;
    const fullRotatedW = swapped ? loadedImg.naturalHeight : loadedImg.naturalWidth;
    const fullRotatedH = swapped ? loadedImg.naturalWidth : loadedImg.naturalHeight;

    const rotatedData = rCtx.getImageData(0, 0, rotatedCanvas.width, rotatedCanvas.height);

    // Apply perspective rectification in preview unless currently editing the 4 perspective corners
    if (mode !== 'perspective' && !isDefaultPerspective(geometry.perspective)) {
      const rectNatural = computeRectifiedDimensions(geometry.perspective, fullRotatedW, fullRotatedH);
      const previewScale = Math.min(1, maxPreviewW / rectNatural.width, maxPreviewH / rectNatural.height);
      const previewW = Math.max(1, Math.round(rectNatural.width * previewScale));
      const previewH = Math.max(1, Math.round(rectNatural.height * previewScale));
      const warped = warpPerspectivePixels(
        rotatedData.data,
        rotatedCanvas.width,
        rotatedCanvas.height,
        geometry.perspective,
        previewW,
        previewH,
      );
      cachedBasePreview = {
        width: previewW,
        height: previewH,
        pixels: warped,
        naturalEquivalentW: rectNatural.width,
        naturalEquivalentH: rectNatural.height,
      };
    } else {
      cachedBasePreview = {
        width: rotatedCanvas.width,
        height: rotatedCanvas.height,
        pixels: rotatedData.data,
        naturalEquivalentW: fullRotatedW,
        naturalEquivalentH: fullRotatedH,
      };
    }

    canvas.width = cachedBasePreview.width;
    canvas.height = cachedBasePreview.height;
  };

  const draw = () => {
    if (!loadedImg || disposed) return;
    if (!cachedBasePreview) rebuildBasePreview();
    if (!cachedBasePreview) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = cachedBasePreview.width;
    const h = cachedBasePreview.height;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    ctx.clearRect(0, 0, w, h);

    if (comparingOriginal) {
      // Draw untouched original image fitted into the current canvas
      ctx.drawImage(loadedImg, 0, 0, w, h);
    } else {
      const displayPixels = isDefaultAdjustments(adjustments)
        ? cachedBasePreview.pixels
        : applyImageAdjustmentsToPixels(cachedBasePreview.pixels, w, h, adjustments);
      const imageData = ctx.createImageData(w, h);
      imageData.data.set(displayPixels);
      ctx.putImageData(imageData, 0, 0);
    }

    // Optional alignment grid while fine-straightening
    if (straighteningActive && !comparingOriginal) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < 6; i++) {
        ctx.moveTo((w * i) / 6, 0);
        ctx.lineTo((w * i) / 6, h);
        ctx.moveTo(0, (h * i) / 6);
        ctx.lineTo(w, (h * i) / 6);
      }
      ctx.stroke();
      ctx.restore();
    }

    if (comparingOriginal) {
      // Show subtle "Original" badge
      ctx.save();
      ctx.fillStyle = 'rgba(24, 24, 27, 0.78)';
      ctx.fillRect(8, 8, 86, 22);
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.fillText(t('backoffice.artworks.imageEditorOriginalBadge'), 16, 23);
      ctx.restore();
      return;
    }

    if (mode === 'perspective') {
      const p = geometry.perspective;
      const pts = [
        [p.tl.x * w, p.tl.y * h],
        [p.tr.x * w, p.tr.y * h],
        [p.br.x * w, p.br.y * h],
        [p.bl.x * w, p.bl.y * h],
      ] as const;

      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      ctx.lineTo(pts[1][0], pts[1][1]);
      ctx.lineTo(pts[2][0], pts[2][1]);
      ctx.lineTo(pts[3][0], pts[3][1]);
      ctx.closePath();
      ctx.stroke();

      // Subtle internal perspective grid (3x3)
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const f of [1 / 3, 2 / 3]) {
        const topX = pts[0][0] + (pts[1][0] - pts[0][0]) * f;
        const topY = pts[0][1] + (pts[1][1] - pts[0][1]) * f;
        const botX = pts[3][0] + (pts[2][0] - pts[3][0]) * f;
        const botY = pts[3][1] + (pts[2][1] - pts[3][1]) * f;
        ctx.moveTo(topX, topY);
        ctx.lineTo(botX, botY);

        const leftX = pts[0][0] + (pts[3][0] - pts[0][0]) * f;
        const leftY = pts[0][1] + (pts[3][1] - pts[0][1]) * f;
        const rightX = pts[1][0] + (pts[2][0] - pts[1][0]) * f;
        const rightY = pts[1][1] + (pts[2][1] - pts[1][1]) * f;
        ctx.moveTo(leftX, leftY);
        ctx.lineTo(rightX, rightY);
      }
      ctx.stroke();

      // Corner handles
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      for (const [hx, hy] of pts) {
        ctx.beginPath();
        ctx.arc(hx, hy, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    } else if (mode === 'crop') {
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
    }

    const pxRect = computeCroppedPixelRect(
      crop,
      cachedBasePreview.naturalEquivalentW,
      cachedBasePreview.naturalEquivalentH,
    );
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

  const sampleWhiteBalanceAt = (px: number, py: number) => {
    if (!cachedBasePreview) return;
    const { width, height, pixels } = cachedBasePreview;
    const cx = Math.min(width - 1, Math.max(0, Math.round(px)));
    const cy = Math.min(height - 1, Math.max(0, Math.round(py)));
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let count = 0;

    for (let dy = -2; dy <= 2; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= height) continue;
      for (let dx = -2; dx <= 2; dx++) {
        const x = cx + dx;
        if (x < 0 || x >= width) continue;
        const idx = (y * width + x) * 4;
        sumR += pixels[idx];
        sumG += pixels[idx + 1];
        sumB += pixels[idx + 2];
        count++;
      }
    }

    if (count > 0) {
      const gains = computeWhiteBalanceGains(sumR / count, sumG / count, sumB / count);
      adjustments.wbGainR = gains.wbGainR;
      adjustments.wbGainG = gains.wbGainG;
      adjustments.wbGainB = gains.wbGainB;
    }

    mode = 'crop';
    updateModeUi();
    draw();
  };

  const onPointerDown = (event: PointerEvent) => {
    if (!loadedImg || comparingOriginal) return;
    const { px, py } = getCanvasPoint(event);

    if (mode === 'eyedropper') {
      event.preventDefault();
      sampleWhiteBalanceAt(px, py);
      return;
    }

    if (mode === 'perspective') {
      const corner = hitTestPerspectiveCorner(px, py, geometry.perspective, canvas.width, canvas.height);
      if (!corner) return;
      event.preventDefault();
      activePerspectiveDrag = { pointerId: event.pointerId, corner };
      if (typeof canvas.setPointerCapture === 'function') {
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch {
          // Ignore capture errors in synthetic test environments
        }
      }
      return;
    }

    const handle = hitTestCropHandle(px, py, crop, canvas.width, canvas.height);
    if (!handle) return;

    event.preventDefault();
    activeCropDrag = {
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

    if (mode === 'perspective') {
      if (!activePerspectiveDrag) {
        const hoverCorner = hitTestPerspectiveCorner(px, py, geometry.perspective, canvas.width, canvas.height);
        canvas.style.cursor = hoverCorner ? 'grab' : 'default';
        return;
      }
      if (event.pointerId !== activePerspectiveDrag.pointerId) return;
      geometry.perspective[activePerspectiveDrag.corner] = clampPerspectivePoint({
        x: canvas.width > 0 ? px / canvas.width : 0,
        y: canvas.height > 0 ? py / canvas.height : 0,
      });
      draw();
      return;
    }

    if (mode === 'eyedropper') {
      canvas.style.cursor = 'crosshair';
      return;
    }

    if (!activeCropDrag) {
      const hoverHandle = hitTestCropHandle(px, py, crop, canvas.width, canvas.height);
      canvas.style.cursor = cursorForHandle(hoverHandle);
      return;
    }
    if (event.pointerId !== activeCropDrag.pointerId) return;

    const dx = canvas.width > 0 ? (px - activeCropDrag.startX) / canvas.width : 0;
    const dy = canvas.height > 0 ? (py - activeCropDrag.startY) / canvas.height : 0;
    crop = applyCropDrag(activeCropDrag.startCrop, activeCropDrag.handle, dx, dy);
    draw();
  };

  const onPointerUp = (event: PointerEvent) => {
    if (activeCropDrag && event.pointerId === activeCropDrag.pointerId) {
      activeCropDrag = null;
    }
    if (activePerspectiveDrag && event.pointerId === activePerspectiveDrag.pointerId) {
      activePerspectiveDrag = null;
    }
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);

  // Quick toolbar buttons
  autoBtn.addEventListener('click', () => {
    if (!cachedBasePreview) return;
    const result = computeAutoEnhance(cachedBasePreview.pixels);
    adjustments.levelsBlack = result.levelsBlack;
    adjustments.levelsWhite = result.levelsWhite;
    adjustments.wbGainR = result.wbGainR;
    adjustments.wbGainG = result.wbGainG;
    adjustments.wbGainB = result.wbGainB;
    draw();
  });

  eyedropperBtn.addEventListener('click', () => {
    mode = mode === 'eyedropper' ? 'crop' : 'eyedropper';
    rebuildBasePreview();
    updateModeUi();
    draw();
  });

  perspectiveBtn.addEventListener('click', () => {
    mode = mode === 'perspective' ? 'crop' : 'perspective';
    rebuildBasePreview();
    updateModeUi();
    draw();
  });

  rotateCcwBtn.addEventListener('click', () => {
    geometry.rotationQuarterTurns = ((geometry.rotationQuarterTurns + 3) % 4) as 0 | 1 | 2 | 3;
    crop = createFullCropRect();
    geometry.perspective = createDefaultPerspective();
    rebuildBasePreview();
    draw();
  });

  rotateCwBtn.addEventListener('click', () => {
    geometry.rotationQuarterTurns = ((geometry.rotationQuarterTurns + 1) % 4) as 0 | 1 | 2 | 3;
    crop = createFullCropRect();
    geometry.perspective = createDefaultPerspective();
    rebuildBasePreview();
    draw();
  });

  const setCompare = (active: boolean) => {
    if (comparingOriginal === active) return;
    comparingOriginal = active;
    compareBtn.setAttribute('aria-pressed', String(active));
    compareBtn.classList.toggle('bo-btn--active', active);
    draw();
  };

  compareBtn.addEventListener('pointerdown', () => setCompare(true));
  compareBtn.addEventListener('pointerup', () => setCompare(false));
  compareBtn.addEventListener('pointerleave', () => setCompare(false));
  compareBtn.addEventListener('pointercancel', () => setCompare(false));
  compareBtn.addEventListener('keydown', (event) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      setCompare(!comparingOriginal);
    }
  });

  helpBtn.addEventListener('click', () => {
    openHelpDialog('imageEditor', t);
  });

  // Sliders
  brightnessInput.addEventListener('input', () => {
    adjustments.brightness = Number(brightnessInput.value);
    brightnessValEl.textContent = `${adjustments.brightness}%`;
    draw();
  });

  gammaInput.addEventListener('input', () => {
    adjustments.gamma = Number(gammaInput.value);
    gammaValEl.textContent = adjustments.gamma.toFixed(2);
    draw();
  });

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

  temperatureInput.addEventListener('input', () => {
    adjustments.temperature = Number(temperatureInput.value);
    temperatureValEl.textContent = formatSigned(adjustments.temperature);
    draw();
  });

  shadowsInput.addEventListener('input', () => {
    adjustments.shadows = Number(shadowsInput.value);
    shadowsValEl.textContent = formatSigned(adjustments.shadows);
    draw();
  });

  highlightsInput.addEventListener('input', () => {
    adjustments.highlights = Number(highlightsInput.value);
    highlightsValEl.textContent = formatSigned(adjustments.highlights);
    draw();
  });

  sharpenInput.addEventListener('input', () => {
    adjustments.sharpen = Number(sharpenInput.value);
    sharpenValEl.textContent = `${adjustments.sharpen}%`;
    draw();
  });

  denoiseInput.addEventListener('input', () => {
    adjustments.denoise = Number(denoiseInput.value);
    denoiseValEl.textContent = `${adjustments.denoise}%`;
    draw();
  });

  straightenInput.addEventListener('pointerdown', () => {
    straighteningActive = true;
    draw();
  });
  straightenInput.addEventListener('pointerup', () => {
    straighteningActive = false;
    draw();
  });
  straightenInput.addEventListener('blur', () => {
    straighteningActive = false;
    draw();
  });
  straightenInput.addEventListener('input', () => {
    geometry.straightenDeg = Number(straightenInput.value);
    straightenValEl.textContent = `${geometry.straightenDeg.toFixed(1)}°`;
    rebuildBasePreview();
    draw();
  });

  resetBtn.addEventListener('click', () => {
    crop = createFullCropRect();
    adjustments = createDefaultAdjustments();
    geometry = createDefaultGeometry();
    mode = 'crop';
    comparingOriginal = false;
    straighteningActive = false;
    compareBtn.setAttribute('aria-pressed', 'false');
    compareBtn.classList.remove('bo-btn--active');
    syncSliderLabels();
    rebuildBasePreview();
    updateModeUi();
    draw();
  });

  cancelBtn.addEventListener('click', () => {
    onCancel();
  });

  applyBtn.addEventListener('click', async () => {
    if (!loadedImg || applyBtn.disabled) return;
    applyBtn.disabled = true;

    try {
      // 1. Full-resolution rotated + straightened source canvas
      const fullRotatedCanvas = renderRotatedSourceCanvas(
        loadedImg,
        geometry.rotationQuarterTurns,
        geometry.straightenDeg,
      );
      const fullRotatedCtx = fullRotatedCanvas.getContext('2d');
      if (!fullRotatedCtx) {
        throw new Error('Could not initialize 2D canvas context');
      }

      // 2. Optional full-resolution perspective rectification
      let workingCanvas = fullRotatedCanvas;
      if (!isDefaultPerspective(geometry.perspective)) {
        const rectDims = computeRectifiedDimensions(
          geometry.perspective,
          fullRotatedCanvas.width,
          fullRotatedCanvas.height,
        );
        const srcData = fullRotatedCtx.getImageData(0, 0, fullRotatedCanvas.width, fullRotatedCanvas.height);
        const warpedPixels = warpPerspectivePixels(
          srcData.data,
          fullRotatedCanvas.width,
          fullRotatedCanvas.height,
          geometry.perspective,
          rectDims.width,
          rectDims.height,
        );
        const warpedCanvas = document.createElement('canvas');
        warpedCanvas.width = rectDims.width;
        warpedCanvas.height = rectDims.height;
        const warpedCtx = warpedCanvas.getContext('2d');
        if (!warpedCtx) {
          throw new Error('Could not initialize perspective canvas context');
        }
        const outImgData = warpedCtx.createImageData(rectDims.width, rectDims.height);
        outImgData.data.set(warpedPixels);
        warpedCtx.putImageData(outImgData, 0, 0);
        workingCanvas = warpedCanvas;
      }

      // 3. Crop
      const { sx, sy, sw, sh } = computeCroppedPixelRect(crop, workingCanvas.width, workingCanvas.height);
      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = sw;
      exportCanvas.height = sh;
      const exportCtx = exportCanvas.getContext('2d');
      if (!exportCtx) {
        throw new Error('Could not initialize export 2D canvas context');
      }
      exportCtx.drawImage(workingCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

      // 4. Pixel adjustments (levels, WB, brightness, gamma, temperature, shadows/highlights, contrast, saturation, denoise, sharpen)
      if (!isDefaultAdjustments(adjustments)) {
        const croppedData = exportCtx.getImageData(0, 0, sw, sh);
        const processed = applyImageAdjustmentsToPixels(croppedData.data, sw, sh, adjustments);
        croppedData.data.set(processed);
        exportCtx.putImageData(croppedData, 0, 0);
      }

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
    rebuildBasePreview();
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
