import { createTranslator } from '@art-gallery/shared';
import { describe, expect, it } from 'vitest';
import { formatTextureFileSize, renderTexturePreviewCard } from './texturePreview.js';

describe('@art-gallery/backoffice texturePreview', () => {
  it('formats texture file sizes in KB and MB for en and de locales', () => {
    expect(formatTextureFileSize(0, 'en')).toBe('0 KB');
    expect(formatTextureFileSize(4096, 'en')).toBe('4 KB');
    expect(formatTextureFileSize(1_572_864, 'en')).toBe('1.5 MB');
    expect(formatTextureFileSize(1_572_864, 'de')).toBe('1,5 MB');
  });

  it('renders the texture preview card with image and technical metrics', () => {
    const t = createTranslator('de');
    const html = renderTexturePreviewCard(
      {
        id: 'tex-123',
        name: 'Fischgrät Eiche',
        originalFilename: 'herringbone_parquet.webp',
        url: '/api/assets/tex-123/file',
        widthPx: 1024,
        heightPx: 1024,
        sizeBytes: 259_072,
        mimeType: 'image/webp',
        createdAt: '2026-12-08T21:00:00.000Z',
      },
      t,
      'de',
    );

    expect(html).toContain('bo-preview-card');
    expect(html).toContain('Textur-Vorschau');
    expect(html).toContain('src="/api/assets/tex-123/file"');
    expect(html).toContain('Fischgrät Eiche');
    expect(html).toContain('1024 × 1024 px');
    expect(html).toContain('253 KB');
    expect(html).toContain('image/webp');
    expect(html).toContain('herringbone_parquet.webp');
  });

  it('falls back gracefully when optional metrics are missing', () => {
    const t = createTranslator('en');
    const html = renderTexturePreviewCard(
      {
        id: 'tex-456',
        originalFilename: 'plaster.png',
        sizeBytes: 2048,
      },
      t,
      'en',
    );

    expect(html).toContain('Texture Preview');
    expect(html).toContain('/api/assets/tex-456/file');
    expect(html).toContain('plaster.png');
    expect(html).toContain('2 KB');
  });
});
