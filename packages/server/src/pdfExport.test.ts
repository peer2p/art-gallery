import { describe, expect, it } from 'vitest';
import { generateExhibitionPdfBuffer } from './pdfExport.js';

describe('Exhibition PDF export generator', () => {
  const baseInput = {
    locale: 'de' as const,
    includePrices: true,
    publicUrl: 'https://gallery.example',
    galleryName: 'Galerie Licht & Form',
    exhibition: {
      slug: 'licht-und-form-2026',
      title: 'Licht & Form 2026',
      subtitle: 'Zeitgenössische Positionen',
      description: 'Eine Ausstellung über Raum und Wahrnehmung.',
      startsAt: null,
      endsAt: null,
      posterBuffer: null,
    },
    artworks: [
      {
        id: 'art-1',
        slug: 'blue-horizon',
        title: 'Blue Horizon',
        artistName: 'Clara Weber',
        year: '2025',
        medium: 'Oil on canvas',
        workNumber: 'W-01',
        widthCm: 120,
        heightCm: 90,
        depthCm: 3,
        kind: 'painting' as const,
        edition: '1/1',
        priceCents: 240000,
        currency: 'EUR',
        showPrice: true,
        saleStatus: 'for_sale',
        description: 'Vibrant study in cobalt blue.',
        curatorialNote: null,
        imageBuffer: null,
      },
    ],
  };

  it('generates valid PDF buffers for catalog, presentation, and labels', async () => {
    for (const format of ['catalog', 'presentation', 'labels'] as const) {
      const pdf = await generateExhibitionPdfBuffer({ ...baseInput, format });
      expect(pdf.length).toBeGreaterThan(500);
      expect(pdf.subarray(0, 4).toString('ascii')).toBe('%PDF');
    }
  });
});
