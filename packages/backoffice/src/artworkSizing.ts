export type DetectedArtworkKind = 'painting' | 'sculpture' | 'video';

export interface ImageDimensions {
  width: number;
  height: number;
}

export interface ImageOptimizationFormValues {
  format: 'webp' | 'original';
  maxDim: number | null;
  quality: number;
}

/**
 * Classifies an uploaded artwork file as a 3D sculpture (`.glb`/`.gltf`),
 * a video (`.mp4`/`.webm`), or a 2D painting.
 */
export function classifyArtworkFile(file: { name: string; type?: string }): DetectedArtworkKind {
  const lower = file.name.toLowerCase();
  const mime = (file.type ?? '').toLowerCase();
  if (lower.endsWith('.glb') || lower.endsWith('.gltf') || mime.includes('gltf')) {
    return 'sculpture';
  }
  if (lower.endsWith('.mp4') || lower.endsWith('.webm') || mime.startsWith('video/')) {
    return 'video';
  }
  return 'painting';
}

/**
 * Checks whether a file is a raster/vector image that can have natural pixel dimensions.
 */
export function isArtworkImageFile(file: { name: string; type?: string }): boolean {
  if (classifyArtworkFile(file) !== 'painting') return false;
  const mime = (file.type ?? '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|svg|avif|bmp|tiff?)$/i.test(file.name);
}

/**
 * Computes proportional artwork height (cm) from a target width (cm) and natural image dimensions.
 * Rounded to 1 decimal place and clamped to the schema range `[0.1, 2000]`.
 */
export function computeHeightFromAspectRatio(
  widthCm: number,
  naturalWidth: number,
  naturalHeight: number,
): number | null {
  if (
    !Number.isFinite(widthCm) ||
    widthCm <= 0 ||
    !Number.isFinite(naturalWidth) ||
    naturalWidth <= 0 ||
    !Number.isFinite(naturalHeight) ||
    naturalHeight <= 0
  ) {
    return null;
  }
  const raw = widthCm * (naturalHeight / naturalWidth);
  const rounded = Math.round(raw * 10) / 10;
  return Math.min(2000, Math.max(0.1, rounded));
}

/**
 * Reads natural pixel dimensions of a browser `File` image without uploading it.
 * Returns `null` for non-images or unreadable formats.
 */
export async function readImageDimensions(file: File): Promise<ImageDimensions | null> {
  if (!isArtworkImageFile(file)) return null;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const dims =
        bitmap.width > 0 && bitmap.height > 0 ? { width: bitmap.width, height: bitmap.height } : null;
      if (typeof bitmap.close === 'function') bitmap.close();
      if (dims) return dims;
    } catch {
      // Fall back to HTMLImageElement decoding below
    }
  }

  if (typeof Image === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<ImageDimensions | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          resolve({ width: img.naturalWidth, height: img.naturalHeight });
        } else {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = objectUrl;
    });
  } finally {
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

/**
 * Extracts image optimization settings from a FormData instance.
 */
export function extractImageOptimizationFromFormData(fd: FormData): ImageOptimizationFormValues {
  const rawFormat = String(fd.get('imageFormat') ?? 'webp').trim().toLowerCase();
  const format: 'webp' | 'original' = rawFormat === 'original' ? 'original' : 'webp';

  const rawMaxDim = String(fd.get('imageMaxDim') ?? '2048').trim();
  const parsedMax = Number(rawMaxDim);
  const maxDim = rawMaxDim === '0' || rawMaxDim === '' || !Number.isFinite(parsedMax) || parsedMax <= 0
    ? null
    : Math.round(parsedMax);

  const rawQuality = Number(fd.get('imageQuality') ?? 90);
  const quality = Number.isFinite(rawQuality) ? Math.min(100, Math.max(40, Math.round(rawQuality))) : 90;

  return { format, maxDim, quality };
}

/**
 * Keeps the optimization sub-controls (max resolution & quality) disabled when
 * "Keep original format" is selected.
 */
export function bindImageOptimizationControls(root: ParentNode): void {
  const formatSelect = root.querySelector<HTMLSelectElement>('select[name="imageFormat"]');
  const maxDimSelect = root.querySelector<HTMLSelectElement>('select[name="imageMaxDim"]');
  const qualityInput = root.querySelector<HTMLInputElement>('input[name="imageQuality"]');
  if (!formatSelect) return;

  const sync = () => {
    const isOriginal = formatSelect.value === 'original';
    if (maxDimSelect) maxDimSelect.disabled = isOriginal;
    if (qualityInput) qualityInput.disabled = isOriginal;
  };
  sync();
  formatSelect.addEventListener('change', sync);
}

export interface BindArtworkAspectRatioOptions {
  /** Optional custom dimension reader (for dependency injection in tests). */
  readDimensions?: (file: File) => Promise<ImageDimensions | null>;
  /** Initial image URL on edit forms so aspect ratio can be preserved if width changes. */
  initialImageUrl?: string | null;
}

/**
 * Wires automatic height calculation from image aspect ratio and file-type detection
 * on the single artwork form.
 */
export function bindArtworkAspectRatio(
  form: HTMLFormElement,
  options: BindArtworkAspectRatioOptions = {},
): void {
  const fileInput = form.querySelector<HTMLInputElement>('input[name="assetFile"]');
  const widthInput = form.querySelector<HTMLInputElement>('input[name="widthCm"]');
  const heightInput = form.querySelector<HTMLInputElement>('input[name="heightCm"]');
  const keepRatioCheckbox = form.querySelector<HTMLInputElement>('input[name="keepAspectRatio"]');
  const kindSelect = form.querySelector<HTMLSelectElement>('select[name="kind"]');
  if (!widthInput || !heightInput) return;

  const readDims = options.readDimensions ?? readImageDimensions;
  let activeDims: ImageDimensions | null = null;

  const applyHeightFromWidth = () => {
    if (!activeDims) return;
    if (keepRatioCheckbox && !keepRatioCheckbox.checked) return;
    const widthVal = Number(widthInput.value);
    const nextHeight = computeHeightFromAspectRatio(widthVal, activeDims.width, activeDims.height);
    if (nextHeight !== null) {
      heightInput.value = String(nextHeight);
    }
  };

  if (options.initialImageUrl && typeof Image !== 'undefined') {
    const img = new Image();
    img.onload = () => {
      if (!activeDims && img.naturalWidth > 0 && img.naturalHeight > 0) {
        activeDims = { width: img.naturalWidth, height: img.naturalHeight };
      }
    };
    img.src = options.initialImageUrl;
  }

  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;

    const detectedKind = classifyArtworkFile(file);
    if (kindSelect && kindSelect.value !== detectedKind) {
      const hasOption = Array.from(kindSelect.options).some((opt) => opt.value === detectedKind);
      if (hasOption) {
        kindSelect.value = detectedKind;
        kindSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }

    if (detectedKind !== 'painting') {
      activeDims = null;
      return;
    }

    void readDims(file).then((dims) => {
      if (!dims) return;
      activeDims = dims;
      applyHeightFromWidth();
    });
  });

  widthInput.addEventListener('input', () => {
    applyHeightFromWidth();
  });

  keepRatioCheckbox?.addEventListener('change', () => {
    if (keepRatioCheckbox.checked) {
      applyHeightFromWidth();
    }
  });
}
