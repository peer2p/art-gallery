import { eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { resolveLocale } from '@art-gallery/shared';
import { requireAdmin } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import { artists, artworks, assets, exhibitionPlacements, exhibitions, gallerists } from '../db/schema.js';
import { generateExhibitionPdfBuffer, type PdfExportFormat } from '../pdfExport.js';
import type { StorageService } from '../storage.js';

export function registerPdfExportRoutes(
  app: FastifyInstance,
  db: Database,
  storage: StorageService,
  config: AppConfig,
): void {
  const adminGuard = requireAdmin(config, db);

  app.get<{
    Params: { id: string };
    Querystring: { format?: string; locale?: string; includePrices?: string };
  }>('/api/admin/exhibitions/:id/export/pdf', { preHandler: adminGuard }, async (request, reply) => {
    const rawFormat = request.query?.format;
    const format: PdfExportFormat =
      rawFormat === 'presentation' || rawFormat === 'labels' ? rawFormat : 'catalog';
    const locale = resolveLocale(request.query?.locale || request.headers['accept-language']);
    const includePrices = request.query?.includePrices !== 'false';

    const [exhibition] = await db
      .select()
      .from(exhibitions)
      .where(eq(exhibitions.id, request.params.id))
      .limit(1);
    if (!exhibition) {
      return reply.status(404).send({ error: 'Exhibition not found' });
    }

    const [gallerist] = await db.select().from(gallerists).limit(1);
    const placementRows = await db
      .select()
      .from(exhibitionPlacements)
      .where(eq(exhibitionPlacements.exhibitionId, exhibition.id));

    const artworkIds = [...new Set(placementRows.map((p) => p.artworkId))];
    const artworkRows = artworkIds.length
      ? await db.select().from(artworks).where(inArray(artworks.id, artworkIds))
      : [];
    const artistIds = [...new Set(artworkRows.map((a) => a.artistId))];
    const artistRows = artistIds.length
      ? await db.select().from(artists).where(inArray(artists.id, artistIds))
      : [];

    const assetIds = [
      ...new Set(
        [exhibition.posterAssetId, ...artworkRows.map((a) => a.primaryAssetId)].filter(
          (id): id is string => Boolean(id),
        ),
      ),
    ];
    const assetRows = assetIds.length
      ? await db.select().from(assets).where(inArray(assets.id, assetIds))
      : [];
    const assetById = new Map(assetRows.map((a) => [a.id, a]));
    const artistById = new Map(artistRows.map((a) => [a.id, a]));
    const artworkById = new Map(artworkRows.map((a) => [a.id, a]));

    const loadImageBuffer = async (assetId: string | null | undefined): Promise<Buffer | null> => {
      if (!assetId) return null;
      const asset = assetById.get(assetId);
      if (!asset || asset.kind !== 'image') return null;
      try {
        return await storage.get(asset.storageKey);
      } catch {
        return null;
      }
    };

    const posterBuffer = await loadImageBuffer(exhibition.posterAssetId);
    const sortedPlacements = [...placementRows].sort(
      (a, b) => (a.tourOrder ?? Number.MAX_SAFE_INTEGER) - (b.tourOrder ?? Number.MAX_SAFE_INTEGER),
    );

    const pdfArtworks = await Promise.all(
      sortedPlacements.map(async (p) => {
        const art = artworkById.get(p.artworkId);
        if (!art) return null;
        const artist = artistById.get(art.artistId);
        const imageBuffer = await loadImageBuffer(art.primaryAssetId);
        return {
          id: art.id,
          slug: art.slug,
          title: art.title,
          artistName: artist?.name ?? '',
          year: art.year,
          medium: art.medium,
          workNumber: art.workNumber,
          widthCm: art.widthCm,
          heightCm: art.heightCm,
          depthCm: art.depthCm,
          kind: art.kind,
          edition: art.edition,
          priceCents: art.priceCents,
          currency: art.currency,
          showPrice: art.showPrice,
          saleStatus: art.saleStatus,
          description: art.description,
          curatorialNote: p.curatorialNote,
          imageBuffer,
        };
      }),
    );

    const pdfBuffer = await generateExhibitionPdfBuffer({
      format,
      locale,
      includePrices: includePrices && !exhibition.hidePrices && exhibition.commerceMode !== 'showcase',
      publicUrl: config.PUBLIC_URL,
      galleryName: gallerist?.title || '3D Art Gallery',
      exhibition: {
        slug: exhibition.slug,
        title: exhibition.title,
        subtitle: exhibition.subtitle,
        description: exhibition.description,
        startsAt: exhibition.startsAt,
        endsAt: exhibition.endsAt,
        posterBuffer,
      },
      artworks: pdfArtworks.filter((x): x is NonNullable<typeof x> => x !== null),
    });

    const filename = `${exhibition.slug}-${format}.pdf`;
    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .send(pdfBuffer);
  });
}
