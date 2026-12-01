import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  createImageThumbnail,
  DEFAULT_IMAGE_OPTIMIZATION,
  parseImageOptimizationQuery,
  processImageUpload,
} from './imageProcessor.js';

async function createTestPng(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 180, g: 90, b: 40, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
}

describe('imageProcessor', () => {
  it('parses default and custom optimization query options', () => {
    expect(parseImageOptimizationQuery(undefined)).toEqual(DEFAULT_IMAGE_OPTIMIZATION);
    expect(parseImageOptimizationQuery({ format: 'original' })).toEqual({
      format: 'original',
      maxDimensionPx: 2048,
      quality: 90,
    });
    expect(parseImageOptimizationQuery({ format: 'webp', maxDim: '4096', quality: '85' })).toEqual({
      format: 'webp',
      maxDimensionPx: 4096,
      quality: 85,
    });
    expect(parseImageOptimizationQuery({ maxDim: '0', quality: '150' })).toEqual({
      format: 'webp',
      maxDimensionPx: null,
      quality: 100,
    });
    expect(parseImageOptimizationQuery({ maxDim: 'none', quality: '10' })).toEqual({
      format: 'webp',
      maxDimensionPx: null,
      quality: 40,
    });
  });

  it('converts raster images to WebP and resizes down to maxDimensionPx without enlarging', async () => {
    const largePng = await createTestPng(3000, 1500);
    const resized = await processImageUpload(largePng, 'landscape.png', 'image/png', {
      format: 'webp',
      maxDimensionPx: 2048,
      quality: 90,
    });

    expect(resized.mimeType).toBe('image/webp');
    expect(resized.storageFilename).toBe('landscape.webp');
    expect(resized.widthPx).toBe(2048);
    expect(resized.heightPx).toBe(1024);

    const smallPng = await createTestPng(400, 300);
    const notEnlarged = await processImageUpload(smallPng, 'small.png', 'image/png', {
      format: 'webp',
      maxDimensionPx: 2048,
      quality: 90,
    });
    expect(notEnlarged.widthPx).toBe(400);
    expect(notEnlarged.heightPx).toBe(300);
    expect(notEnlarged.mimeType).toBe('image/webp');
  });

  it('keeps original image bytes while extracting pixel dimensions when format is original', async () => {
    const png = await createTestPng(640, 480);
    const result = await processImageUpload(png, 'original.png', 'image/png', {
      format: 'original',
      maxDimensionPx: 2048,
      quality: 90,
    });

    expect(result.buffer.equals(png)).toBe(true);
    expect(result.mimeType).toBe('image/png');
    expect(result.storageFilename).toBe('original.png');
    expect(result.widthPx).toBe(640);
    expect(result.heightPx).toBe(480);
  });

  it('preserves SVG images without rasterizing them', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"></svg>');
    const result = await processImageUpload(svg, 'logo.svg', 'image/svg+xml', DEFAULT_IMAGE_OPTIMIZATION);

    expect(result.buffer.equals(svg)).toBe(true);
    expect(result.mimeType).toBe('image/svg+xml');
    expect(result.storageFilename).toBe('logo.svg');
  });

  it('generates compact WebP thumbnails preserving aspect ratio without enlarging', async () => {
    const largePng = await createTestPng(1600, 800);
    const thumb = await createImageThumbnail(largePng, 'painting.png', 'image/png');
    expect(thumb.mimeType).toBe('image/webp');
    expect(thumb.storageFilename).toBe('painting-thumb.webp');
    expect(thumb.widthPx).toBe(240);
    expect(thumb.heightPx).toBe(120);

    const tinyPng = await createTestPng(100, 80);
    const tinyThumb = await createImageThumbnail(tinyPng, 'tiny.png', 'image/png');
    expect(tinyThumb.widthPx).toBe(100);
    expect(tinyThumb.heightPx).toBe(80);
  });
});
