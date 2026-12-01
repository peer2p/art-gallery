import path from 'node:path';
import sharp, { type Metadata } from 'sharp';

export type ImageOptimizationFormat = 'webp' | 'original';

export interface ImageOptimizationOptions {
  format: ImageOptimizationFormat;
  /** Maximum width or height in pixels. Null disables resizing. */
  maxDimensionPx: number | null;
  /** WebP encoding quality (40..100). */
  quality: number;
}

export const DEFAULT_IMAGE_OPTIMIZATION: ImageOptimizationOptions = {
  format: 'webp',
  maxDimensionPx: 2048,
  quality: 90,
};

export const DEFAULT_THUMBNAIL_MAX_DIMENSION_PX = 240;
export const DEFAULT_THUMBNAIL_QUALITY = 78;

export interface ProcessedImageResult {
  buffer: Buffer;
  storageFilename: string;
  mimeType: string;
  widthPx: number | null;
  heightPx: number | null;
}

export interface ImageOptimizationQuery {
  format?: string;
  maxDim?: string;
  quality?: string;
}

export function parseImageOptimizationQuery(query?: ImageOptimizationQuery): ImageOptimizationOptions {
  const rawFormat = query?.format?.trim().toLowerCase();
  const format: ImageOptimizationFormat = rawFormat === 'original' ? 'original' : 'webp';

  let maxDimensionPx: number | null = DEFAULT_IMAGE_OPTIMIZATION.maxDimensionPx;
  if (query?.maxDim !== undefined && query.maxDim.trim() !== '') {
    const rawMax = query.maxDim.trim().toLowerCase();
    if (rawMax === '0' || rawMax === 'none' || rawMax === 'original') {
      maxDimensionPx = null;
    } else {
      const parsed = Number(rawMax);
      if (Number.isFinite(parsed) && parsed >= 256 && parsed <= 16384) {
        maxDimensionPx = Math.round(parsed);
      }
    }
  }

  let quality = DEFAULT_IMAGE_OPTIMIZATION.quality;
  if (query?.quality !== undefined && query.quality.trim() !== '') {
    const parsed = Number(query.quality.trim());
    if (Number.isFinite(parsed)) {
      quality = Math.min(100, Math.max(40, Math.round(parsed)));
    }
  }

  return { format, maxDimensionPx, quality };
}

function replaceExtension(filename: string, nextExt: string): string {
  const ext = path.extname(filename);
  if (!ext) return `${filename}${nextExt}`;
  return `${filename.slice(0, -ext.length)}${nextExt}`;
}

function isSvgImage(filename: string, mimeType: string): boolean {
  return mimeType.toLowerCase().includes('svg') || filename.toLowerCase().endsWith('.svg');
}

function orientedDimensions(meta: Metadata): { widthPx: number | null; heightPx: number | null } {
  const rawW = typeof meta.width === 'number' && meta.width > 0 ? meta.width : null;
  const rawH = typeof meta.height === 'number' && meta.height > 0 ? meta.height : null;
  if (rawW === null || rawH === null) return { widthPx: rawW, heightPx: rawH };
  // EXIF orientations 5..8 rotate by 90°/270°, swapping width and height
  if (meta.orientation && meta.orientation >= 5 && meta.orientation <= 8) {
    return { widthPx: rawH, heightPx: rawW };
  }
  return { widthPx: rawW, heightPx: rawH };
}

/**
 * Optimizes an uploaded raster image using sharp (EXIF auto-rotate, optional max dimension
 * resize without enlargement, and WebP conversion) or preserves the original bytes while
 * extracting pixel dimensions.
 */
export async function processImageUpload(
  buffer: Buffer,
  filename: string,
  mimeType: string,
  options: ImageOptimizationOptions = DEFAULT_IMAGE_OPTIMIZATION,
): Promise<ProcessedImageResult> {
  if (isSvgImage(filename, mimeType)) {
    try {
      const meta = await sharp(buffer).metadata();
      const dims = orientedDimensions(meta);
      return {
        buffer,
        storageFilename: filename,
        mimeType: 'image/svg+xml',
        ...dims,
      };
    } catch {
      return {
        buffer,
        storageFilename: filename,
        mimeType: 'image/svg+xml',
        widthPx: null,
        heightPx: null,
      };
    }
  }

  if (options.format === 'original') {
    try {
      const meta = await sharp(buffer).metadata();
      const dims = orientedDimensions(meta);
      return {
        buffer,
        storageFilename: filename,
        mimeType,
        ...dims,
      };
    } catch {
      return {
        buffer,
        storageFilename: filename,
        mimeType,
        widthPx: null,
        heightPx: null,
      };
    }
  }

  let pipeline = sharp(buffer, { limitInputPixels: false }).rotate();
  if (options.maxDimensionPx !== null) {
    pipeline = pipeline.resize({
      width: options.maxDimensionPx,
      height: options.maxDimensionPx,
      fit: 'inside',
      withoutEnlargement: true,
    });
  }

  const { data, info } = await pipeline
    .webp({ quality: options.quality })
    .toBuffer({ resolveWithObject: true });

  return {
    buffer: data,
    storageFilename: replaceExtension(filename, '.webp'),
    mimeType: 'image/webp',
    widthPx: info.width ?? null,
    heightPx: info.height ?? null,
  };
}

/**
 * Generates a compact WebP thumbnail for fast list views (such as the viewer List of Works panel).
 * SVGs are preserved as-is without rasterizing.
 */
export async function createImageThumbnail(
  buffer: Buffer,
  filename: string,
  mimeType: string,
  maxDimensionPx = DEFAULT_THUMBNAIL_MAX_DIMENSION_PX,
  quality = DEFAULT_THUMBNAIL_QUALITY,
): Promise<ProcessedImageResult> {
  if (isSvgImage(filename, mimeType)) {
    return {
      buffer,
      storageFilename: filename,
      mimeType: 'image/svg+xml',
      widthPx: null,
      heightPx: null,
    };
  }

  const { data, info } = await sharp(buffer, { limitInputPixels: false })
    .rotate()
    .resize({
      width: maxDimensionPx,
      height: maxDimensionPx,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality })
    .toBuffer({ resolveWithObject: true });

  const baseName = path.basename(filename, path.extname(filename)) || 'asset';
  return {
    buffer: data,
    storageFilename: `${baseName}-thumb.webp`,
    mimeType: 'image/webp',
    widthPx: info.width ?? null,
    heightPx: info.height ?? null,
  };
}
