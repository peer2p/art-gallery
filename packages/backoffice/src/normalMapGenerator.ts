export type DerivedTextureMapMode = 'normal' | 'bump' | 'both';

export interface MapGenerationOptions {
  /** Relief strength (0.5..10, default 2.5) */
  strength?: number;
  /** Optional 3x3 box-blur smoothing passes (0..3, default 0) */
  blurPasses?: number;
  /** Invert raised vs recessed height values */
  invert?: boolean;
}

/**
 * Computes a normalized [0..1] grayscale height field from RGBA pixel data,
 * with optional height inversion and tile-friendly 3x3 box blur passes.
 */
export function computeGrayscaleHeightField(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  invert = false,
  blurPasses = 0,
): Float32Array {
  const count = width * height;
  let field = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const o = i * 4;
    const lum = (0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]) / 255;
    field[i] = invert ? 1 - lum : lum;
  }

  const passes = Math.max(0, Math.min(3, Math.trunc(blurPasses)));
  for (let p = 0; p < passes; p++) {
    const next = new Float32Array(count);
    for (let y = 0; y < height; y++) {
      const ym = (y - 1 + height) % height;
      const yp = (y + 1) % height;
      for (let x = 0; x < width; x++) {
        const xm = (x - 1 + width) % width;
        const xp = (x + 1) % width;
        next[y * width + x] =
          (field[ym * width + xm] +
            field[ym * width + x] +
            field[ym * width + xp] +
            field[y * width + xm] +
            field[y * width + x] +
            field[y * width + xp] +
            field[yp * width + xm] +
            field[yp * width + x] +
            field[yp * width + xp]) /
          9;
      }
    }
    field = next;
  }

  return field;
}

/**
 * Generates a grayscale Bump / Height map RGBA pixel buffer from an input RGBA image.
 */
export function generateBumpMapPixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: MapGenerationOptions = {},
): Uint8ClampedArray {
  const strength = Math.max(0.5, Math.min(10, options.strength ?? 2.5));
  const field = computeGrayscaleHeightField(rgba, width, height, Boolean(options.invert), options.blurPasses ?? 0);
  const out = new Uint8ClampedArray(width * height * 4);
  const contrastGain = 0.6 + strength * 0.22;

  for (let i = 0; i < field.length; i++) {
    const centered = (field[i] - 0.5) * contrastGain + 0.5;
    const v = Math.max(0, Math.min(255, Math.round(centered * 255)));
    const o = i * 4;
    out[o] = v;
    out[o + 1] = v;
    out[o + 2] = v;
    out[o + 3] = 255;
  }
  return out;
}

/**
 * Generates a tangent-space RGB Normal map RGBA pixel buffer using a tileable 3x3 Sobel filter.
 */
export function generateNormalMapPixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: MapGenerationOptions = {},
): Uint8ClampedArray {
  const strength = Math.max(0.5, Math.min(10, options.strength ?? 2.5));
  const field = computeGrayscaleHeightField(rgba, width, height, Boolean(options.invert), options.blurPasses ?? 0);
  const out = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y++) {
    const ym = (y - 1 + height) % height;
    const yp = (y + 1) % height;
    for (let x = 0; x < width; x++) {
      const xm = (x - 1 + width) % width;
      const xp = (x + 1) % width;

      const tl = field[ym * width + xm];
      const tc = field[ym * width + x];
      const tr = field[ym * width + xp];
      const ml = field[y * width + xm];
      const mr = field[y * width + xp];
      const bl = field[yp * width + xm];
      const bc = field[yp * width + x];
      const br = field[yp * width + xp];

      const dX = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * strength;
      const dY = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * strength;
      const nx = -dX;
      const ny = -dY;
      const nz = 1;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const o = (y * width + x) * 4;
      out[o] = Math.max(0, Math.min(255, Math.round((nx * invLen * 0.5 + 0.5) * 255)));
      out[o + 1] = Math.max(0, Math.min(255, Math.round((ny * invLen * 0.5 + 0.5) * 255)));
      out[o + 2] = Math.max(0, Math.min(255, Math.round((nz * invLen * 0.5 + 0.5) * 255)));
      out[o + 3] = 255;
    }
  }
  return out;
}

/**
 * Derives a clean PNG filename for a generated normal or bump map texture.
 */
export function buildDerivedTextureFilename(originalFilename: string, suffix: 'normal' | 'bump'): string {
  const trimmed = originalFilename.trim() || 'texture';
  const dotIdx = trimmed.lastIndexOf('.');
  const base = dotIdx > 0 ? trimmed.slice(0, dotIdx) : trimmed;
  return `${base}_${suffix}.png`;
}

async function encodePixelsToPngFile(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  filename: string,
): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  const imgData = ctx.createImageData(width, height);
  imgData.data.set(pixels);
  ctx.putImageData(imgData, 0, 0);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png');
  });
  return new File([blob], filename, { type: 'image/png' });
}

/**
 * Decodes an uploaded image File on an offscreen canvas and generates Normal and/or Bump map PNG Files.
 */
export async function generateDerivedTextureFiles(
  sourceFile: File,
  mode: DerivedTextureMapMode,
  options: MapGenerationOptions = {},
): Promise<File[]> {
  const objectUrl = URL.createObjectURL(sourceFile);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode texture image'));
      el.src = objectUrl;
    });

    const maxDim = 2048;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(2, Math.round((img.naturalWidth || 256) * scale));
    const height = Math.max(2, Math.round((img.naturalHeight || 256) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.drawImage(img, 0, 0, width, height);
    const sourcePixels = ctx.getImageData(0, 0, width, height).data;

    const files: File[] = [];
    if (mode === 'normal' || mode === 'both') {
      const normalPixels = generateNormalMapPixels(sourcePixels, width, height, options);
      files.push(
        await encodePixelsToPngFile(
          normalPixels,
          width,
          height,
          buildDerivedTextureFilename(sourceFile.name, 'normal'),
        ),
      );
    }
    if (mode === 'bump' || mode === 'both') {
      const bumpPixels = generateBumpMapPixels(sourcePixels, width, height, options);
      files.push(
        await encodePixelsToPngFile(
          bumpPixels,
          width,
          height,
          buildDerivedTextureFilename(sourceFile.name, 'bump'),
        ),
      );
    }
    return files;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
