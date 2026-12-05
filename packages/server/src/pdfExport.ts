import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import sharp from 'sharp';
import { createTranslator, formatCents, type SupportedLocale } from '@art-gallery/shared';

export type PdfExportFormat = 'catalog' | 'presentation' | 'labels';

export interface PdfArtworkItem {
  id: string;
  slug: string;
  title: string;
  artistName: string;
  year: string | null;
  medium: string | null;
  workNumber: string | null;
  widthCm: number;
  heightCm: number;
  depthCm: number;
  kind: 'painting' | 'sculpture' | 'video';
  edition: string | null;
  priceCents: number | null;
  currency: string;
  showPrice: boolean;
  saleStatus: string;
  description: string;
  curatorialNote: string | null;
  imageBuffer: Buffer | null;
}

export interface ExhibitionPdfInput {
  format: PdfExportFormat;
  locale: SupportedLocale;
  includePrices: boolean;
  publicUrl: string;
  galleryName: string;
  exhibition: {
    slug: string;
    title: string;
    subtitle: string;
    description: string;
    startsAt: Date | string | null;
    endsAt: Date | string | null;
    posterBuffer: Buffer | null;
  };
  artworks: PdfArtworkItem[];
}

async function normalizeImageForPdf(buf: Buffer | null, maxWidth = 1000): Promise<Buffer | null> {
  if (!buf || buf.length === 0) return null;
  try {
    return await sharp(buf)
      .rotate()
      .resize({ width: maxWidth, height: maxWidth, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 86 })
      .toBuffer();
  } catch {
    return null;
  }
}

async function makeQrPngBuffer(url: string, width = 180): Promise<Buffer | null> {
  try {
    return await QRCode.toBuffer(url, { type: 'png', margin: 1, width, errorCorrectionLevel: 'M' });
  } catch {
    return null;
  }
}

function stripHtmlAndMarkdown(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#*_`>~[\]]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatArtworkPrice(
  item: PdfArtworkItem,
  includePrices: boolean,
  locale: SupportedLocale,
  onRequestLabel: string,
): string | null {
  if (!includePrices || item.saleStatus !== 'for_sale') return null;
  if (!item.showPrice || typeof item.priceCents !== 'number') return onRequestLabel;
  return formatCents(item.priceCents, item.currency || 'EUR', locale);
}

export async function generateExhibitionPdfBuffer(input: ExhibitionPdfInput): Promise<Buffer> {
  const t = createTranslator(input.locale);
  const baseOrigin = input.publicUrl.replace(/\/+$/, '');
  const exhibitionUrl = `${baseOrigin}/${encodeURIComponent(input.exhibition.slug)}`;

  const isPresentation = input.format === 'presentation';
  const doc = new PDFDocument({
    size: isPresentation ? [842, 474] : 'A4',
    margin: isPresentation ? 40 : 48,
    info: {
      Title: input.exhibition.title,
      Author: input.galleryName,
      Creator: '3D Art Gallery',
    },
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));

  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  if (input.format === 'labels') {
    await renderWallLabels(doc, input, baseOrigin, t);
  } else if (input.format === 'presentation') {
    await renderPresentationSlides(doc, input, baseOrigin, exhibitionUrl, t);
  } else {
    await renderCatalog(doc, input, baseOrigin, exhibitionUrl, t);
  }

  doc.end();
  return done;
}

async function renderCatalog(
  doc: PDFKit.PDFDocument,
  input: ExhibitionPdfInput,
  baseOrigin: string,
  exhibitionUrl: string,
  t: ReturnType<typeof createTranslator>,
): Promise<void> {
  // Cover Page
  doc.font('Helvetica').fontSize(10).fillColor('#71717a').text(input.galleryName.toUpperCase(), { align: 'left' });
  doc.moveDown(1.5);
  doc.font('Helvetica-Bold').fontSize(28).fillColor('#18181b').text(input.exhibition.title);
  if (input.exhibition.subtitle) {
    doc.moveDown(0.3);
    doc.font('Helvetica').fontSize(14).fillColor('#52525b').text(input.exhibition.subtitle);
  }

  const posterImg = await normalizeImageForPdf(input.exhibition.posterBuffer, 1200);
  if (posterImg) {
    doc.moveDown(1.2);
    doc.image(posterImg, 48, doc.y, { fit: [499, 320], align: 'center' });
    doc.y = Math.max(doc.y + 336, 480);
  } else {
    doc.moveDown(2);
  }

  const cleanDesc = stripHtmlAndMarkdown(input.exhibition.description || '');
  if (cleanDesc) {
    doc.font('Helvetica').fontSize(10.5).fillColor('#27272a').text(cleanDesc.slice(0, 1200), { lineGap: 3 });
  }

  const exQr = await makeQrPngBuffer(exhibitionUrl, 140);
  if (exQr) {
    doc.image(exQr, 48, 700, { width: 72, height: 72 });
    doc.font('Helvetica').fontSize(8.5).fillColor('#71717a').text(exhibitionUrl, 130, 730, { width: 410 });
  }

  // Artwork pages (2 per page)
  for (let i = 0; i < input.artworks.length; i++) {
    const item = input.artworks[i];
    const slot = i % 2;
    if (slot === 0) doc.addPage();

    const topY = slot === 0 ? 52 : 430;
    const imgBuf = await normalizeImageForPdf(item.imageBuffer, 800);
    if (imgBuf) {
      doc.image(imgBuf, 48, topY, { fit: [210, 260] });
    } else {
      doc.rect(48, topY, 210, 160).strokeColor('#d4d4d8').stroke();
    }

    const textX = 276;
    const textW = 270;
    doc.font('Helvetica-Bold').fontSize(14).fillColor('#18181b').text(item.title, textX, topY, { width: textW });
    doc.font('Helvetica').fontSize(11).fillColor('#52525b').text(
      `${item.artistName}${item.year ? ` (${item.year})` : ''}`,
      textX,
      doc.y + 2,
      { width: textW },
    );
    doc.moveDown(0.5);

    const dims = `${item.widthCm} × ${item.heightCm}${item.kind === 'sculpture' ? ` × ${item.depthCm}` : ''} cm`;
    const metaLines: string[] = [];
    if (item.medium) metaLines.push(`${t('viewer.metaMedium')}: ${item.medium}`);
    metaLines.push(`${t('viewer.metaDimensions')}: ${dims}`);
    if (item.workNumber) metaLines.push(`${t('viewer.metaWorkNumber')}: ${item.workNumber}`);
    if (item.edition) metaLines.push(`${t('viewer.metaEdition')}: ${item.edition}`);
    const priceStr = formatArtworkPrice(item, input.includePrices, input.locale, t('viewer.priceOnRequest'));
    if (priceStr) metaLines.push(`${t('viewer.metaPriceStatus')}: ${priceStr}`);

    doc.font('Helvetica').fontSize(9.5).fillColor('#3f3f46').text(metaLines.join('\n'), textX, doc.y, {
      width: textW,
      lineGap: 2,
    });

    const note = stripHtmlAndMarkdown(item.curatorialNote || item.description || '');
    if (note) {
      doc.moveDown(0.5);
      doc.font('Helvetica').fontSize(9).fillColor('#52525b').text(note.slice(0, 380), textX, doc.y, {
        width: textW,
        lineGap: 2,
      });
    }

    const artworkUrl = `${baseOrigin}/${encodeURIComponent(input.exhibition.slug)}?artwork=${encodeURIComponent(item.slug)}`;
    const qrBuf = await makeQrPngBuffer(artworkUrl, 120);
    if (qrBuf) {
      doc.image(qrBuf, 488, topY + 250, { width: 56, height: 56 });
    }

    if (slot === 0 && i + 1 < input.artworks.length) {
      doc.moveTo(48, 405).lineTo(547, 405).strokeColor('#e4e4e7').stroke();
    }
  }
}

async function renderPresentationSlides(
  doc: PDFKit.PDFDocument,
  input: ExhibitionPdfInput,
  baseOrigin: string,
  exhibitionUrl: string,
  t: ReturnType<typeof createTranslator>,
): Promise<void> {
  // Title slide
  doc.rect(0, 0, 842, 474).fill('#111114');
  doc.font('Helvetica').fontSize(11).fillColor('#a1a1aa').text(input.galleryName.toUpperCase(), 56, 120);
  doc.font('Helvetica-Bold').fontSize(34).fillColor('#ffffff').text(input.exhibition.title, 56, 150, { width: 720 });
  if (input.exhibition.subtitle) {
    doc.font('Helvetica').fontSize(16).fillColor('#d4d4d8').text(input.exhibition.subtitle, 56, doc.y + 12, { width: 680 });
  }
  doc.font('Helvetica').fontSize(10).fillColor('#a1a1aa').text(exhibitionUrl, 56, 415);

  // Slide per artwork
  for (const item of input.artworks) {
    doc.addPage();
    doc.rect(0, 0, 842, 474).fill('#faf9f6');

    const imgBuf = await normalizeImageForPdf(item.imageBuffer, 1100);
    if (imgBuf) {
      doc.image(imgBuf, 44, 44, { fit: [430, 386], align: 'center', valign: 'center' });
    }

    const rx = 504;
    const rw = 294;
    doc.font('Helvetica-Bold').fontSize(20).fillColor('#18181b').text(item.title, rx, 56, { width: rw });
    doc.font('Helvetica').fontSize(13).fillColor('#52525b').text(
      `${item.artistName}${item.year ? ` · ${item.year}` : ''}`,
      rx,
      doc.y + 6,
      { width: rw },
    );

    const dims = `${item.widthCm} × ${item.heightCm}${item.kind === 'sculpture' ? ` × ${item.depthCm}` : ''} cm`;
    const priceStr = formatArtworkPrice(item, input.includePrices, input.locale, t('viewer.priceOnRequest'));
    const meta = [item.medium, dims, priceStr].filter(Boolean).join(' · ');
    doc.font('Helvetica').fontSize(10).fillColor('#3f3f46').text(meta, rx, doc.y + 14, { width: rw });

    const note = stripHtmlAndMarkdown(item.curatorialNote || item.description || '');
    if (note) {
      doc.font('Helvetica').fontSize(10).fillColor('#52525b').text(note.slice(0, 480), rx, doc.y + 16, {
        width: rw,
        lineGap: 3,
      });
    }

    const artworkUrl = `${baseOrigin}/${encodeURIComponent(input.exhibition.slug)}?artwork=${encodeURIComponent(item.slug)}`;
    const qrBuf = await makeQrPngBuffer(artworkUrl, 120);
    if (qrBuf) {
      doc.image(qrBuf, 738, 370, { width: 60, height: 60 });
    }
  }
}

async function renderWallLabels(
  doc: PDFKit.PDFDocument,
  input: ExhibitionPdfInput,
  baseOrigin: string,
  t: ReturnType<typeof createTranslator>,
): Promise<void> {
  const cols = 2;
  const rows = 4;
  const perPage = cols * rows;
  const marginX = 36;
  const marginY = 36;
  const gapX = 16;
  const gapY = 14;
  const labelW = (595.28 - marginX * 2 - gapX) / cols;
  const labelH = (841.89 - marginY * 2 - gapY * (rows - 1)) / rows;

  for (let i = 0; i < input.artworks.length; i++) {
    const idxOnPage = i % perPage;
    if (i > 0 && idxOnPage === 0) doc.addPage();

    const col = idxOnPage % cols;
    const row = Math.floor(idxOnPage / cols);
    const x = marginX + col * (labelW + gapX);
    const y = marginY + row * (labelH + gapY);

    doc.rect(x, y, labelW, labelH).strokeColor('#d4d4d8').lineWidth(0.6).stroke();

    const item = input.artworks[i];
    const textW = labelW - 86;
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#18181b').text(item.title, x + 12, y + 12, {
      width: textW,
      ellipsis: true,
    });
    doc.font('Helvetica').fontSize(9.5).fillColor('#3f3f46').text(
      `${item.artistName}${item.year ? `, ${item.year}` : ''}`,
      x + 12,
      doc.y + 3,
      { width: textW },
    );

    const dims = `${item.widthCm} × ${item.heightCm}${item.kind === 'sculpture' ? ` × ${item.depthCm}` : ''} cm`;
    const details = [item.medium, dims, item.workNumber ? `#${item.workNumber}` : null].filter(Boolean).join('\n');
    doc.font('Helvetica').fontSize(8.5).fillColor('#52525b').text(details, x + 12, doc.y + 6, {
      width: textW,
      lineGap: 2,
    });

    const priceStr = formatArtworkPrice(item, input.includePrices, input.locale, t('viewer.priceOnRequest'));
    if (priceStr) {
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#18181b').text(priceStr, x + 12, y + labelH - 24, {
        width: textW,
      });
    }

    const artworkUrl = `${baseOrigin}/${encodeURIComponent(input.exhibition.slug)}?artwork=${encodeURIComponent(item.slug)}`;
    const qrBuf = await makeQrPngBuffer(artworkUrl, 120);
    if (qrBuf) {
      doc.image(qrBuf, x + labelW - 68, y + labelH - 68, { width: 56, height: 56 });
    }
  }
}
