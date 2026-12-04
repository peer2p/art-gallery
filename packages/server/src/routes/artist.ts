import { and, desc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  buildCsvDocument,
  computeArtistProfileCompleteness,
  createArtworkSchema,
  createTranslator,
  evaluateArtworkUploadQuality,
  resolveLocale,
  sanitizeHtml,
  submitArtworkToCallSchema,
  updateArtistSelfProfileSchema,
  type SupportedLocale,
} from '@art-gallery/shared';
import { requireArtist } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import {
  analyticsEvents,
  artists,
  artworks,
  assets,
  decorations,
  exhibitionArtistCalls,
  exhibitionCallSubmissions,
  exhibitionDecorationPlacements,
  exhibitionPlacements,
  exhibitions,
  frames,
  galleries,
  galleryDecorationPlacements,
  inquiries,
  pedestals,
  sales,
} from '../db/schema.js';
import { createImageThumbnail, parseImageOptimizationQuery, processImageUpload, type ImageOptimizationQuery } from '../imageProcessor.js';
import type { StorageService } from '../storage.js';

function slugifyTitle(input: string): string {
  return (
    input
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'artwork'
  );
}

export function registerArtistRoutes(
  app: FastifyInstance,
  db: Database,
  storage: StorageService,
  config: AppConfig,
): void {
  const artistGuard = requireArtist(config, db);

  // --- Artist Self Profile + Completeness Checklist ---
  app.get('/api/artist/profile', { preHandler: artistGuard }, async (request, reply) => {
    const artistId = request.authUser!.artistId!;
    const [artist] = await db.select().from(artists).where(eq(artists.id, artistId)).limit(1);
    if (!artist) {
      return reply.status(404).send({ error: 'Artist profile not found' });
    }

    const ownArtworks = await db
      .select({ id: artworks.id })
      .from(artworks)
      .where(eq(artworks.artistId, artistId));

    const completeness = computeArtistProfileCompleteness({
      avatarAssetId: artist.avatarAssetId,
      shortBio: artist.shortBio,
      bio: artist.bio,
      website: artist.website,
      externalLinks: artist.externalLinks,
      socialLinks: artist.socialLinks,
      artworkCount: ownArtworks.length,
    });

    return {
      artist: {
        ...artist,
        avatarUrl: artist.avatarAssetId ? `/api/assets/${artist.avatarAssetId}/file` : null,
      },
      completeness,
    };
  });

  app.put('/api/artist/profile', { preHandler: artistGuard }, async (request, reply) => {
    const artistId = request.authUser!.artistId!;
    const parsed = updateArtistSelfProfileSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid profile update', details: parsed.error.flatten() });
    }

    const data = parsed.data;
    const [updated] = await db
      .update(artists)
      .set({
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.shortBio !== undefined ? { shortBio: sanitizeHtml(data.shortBio) } : {}),
        ...(data.bio !== undefined ? { bio: sanitizeHtml(data.bio) } : {}),
        ...(data.avatarAssetId !== undefined ? { avatarAssetId: data.avatarAssetId } : {}),
        ...(data.website !== undefined ? { website: data.website || null } : {}),
        ...(data.socialLinks !== undefined ? { socialLinks: data.socialLinks } : {}),
        ...(data.externalLinks !== undefined ? { externalLinks: data.externalLinks } : {}),
        ...(data.location !== undefined ? { location: data.location } : {}),
        ...(data.birthYear !== undefined ? { birthYear: data.birthYear } : {}),
        updatedAt: new Date(),
      })
      .where(eq(artists.id, artistId))
      .returning();

    if (!updated) {
      return reply.status(404).send({ error: 'Artist not found' });
    }

    const ownArtworks = await db.select({ id: artworks.id }).from(artworks).where(eq(artworks.artistId, artistId));
    const completeness = computeArtistProfileCompleteness({
      avatarAssetId: updated.avatarAssetId,
      shortBio: updated.shortBio,
      bio: updated.bio,
      website: updated.website,
      externalLinks: updated.externalLinks,
      socialLinks: updated.socialLinks,
      artworkCount: ownArtworks.length,
    });

    return {
      artist: {
        ...updated,
        avatarUrl: updated.avatarAssetId ? `/api/assets/${updated.avatarAssetId}/file` : null,
      },
      completeness,
    };
  });

  // --- Artist Asset Upload with Automatic Quality & Aspect-Ratio Checks ---
  app.post('/api/artist/assets/upload', { preHandler: artistGuard }, async (request, reply) => {
    const file = await request.file();
    if (!file) {
      return reply.status(400).send({ error: 'No file uploaded' });
    }

    const query = request.query as ({ widthCm?: string; heightCm?: string; kind?: string } & ImageOptimizationQuery);
    const widthCm = query.widthCm ? Number(query.widthCm) : undefined;
    const heightCm = query.heightCm ? Number(query.heightCm) : undefined;
    const lower = file.filename.toLowerCase();
    const isGltf = lower.endsWith('.glb') || lower.endsWith('.gltf') || file.mimetype.includes('gltf');
    const kind = isGltf ? 'model_gltf' : 'image';

    let uploadBuffer: Buffer = await file.toBuffer();
    let mimeType = file.mimetype || 'application/octet-stream';
    let storageFilename = file.filename;
    let widthPx: number | null = null;
    let heightPx: number | null = null;
    const variants: { thumb?: string } = {};
    let diagnostics = null;

    if (kind === 'image') {
      const optOptions = parseImageOptimizationQuery(query);
      const processed = await processImageUpload(uploadBuffer, file.filename, mimeType, optOptions);
      uploadBuffer = processed.buffer;
      mimeType = processed.mimeType;
      storageFilename = processed.storageFilename;
      widthPx = processed.widthPx;
      heightPx = processed.heightPx;

      if (widthPx && heightPx) {
        diagnostics = evaluateArtworkUploadQuality({
          widthPx,
          heightPx,
          widthCm: Number.isFinite(widthCm) ? widthCm : undefined,
          heightCm: Number.isFinite(heightCm) ? heightCm : undefined,
        });
      }

      if (mimeType !== 'image/svg+xml') {
        try {
          const thumb = await createImageThumbnail(uploadBuffer, storageFilename, mimeType);
          const storedThumb = await storage.put(thumb.storageFilename, thumb.buffer);
          variants.thumb = storedThumb.storageKey;
        } catch {
          // Non-fatal
        }
      }
    }

    const stored = await storage.put(storageFilename, uploadBuffer);

    const [created] = await db
      .insert(assets)
      .values({
        kind,
        storageKey: stored.storageKey,
        mimeType,
        sizeBytes: stored.sizeBytes,
        originalFilename: file.filename,
        widthPx,
        heightPx,
        variants,
        sha256: stored.sha256,
      })
      .returning();

    return reply.status(201).send({
      asset: {
        ...created,
        url: `/api/assets/${created.id}/file`,
        thumbUrl: created.variants?.thumb ? `/api/assets/${created.id}/thumbnailnail` : `/api/assets/${created.id}/file`,
      },
      diagnostics,
    });
  });

  // --- Artist Artworks CRUD (strictly scoped to own artistId; immediately approved & placeable) ---
  app.get('/api/artist/artworks', { preHandler: artistGuard }, async (request) => {
    const artistId = request.authUser!.artistId!;
    const rows = await db
      .select()
      .from(artworks)
      .where(eq(artworks.artistId, artistId))
      .orderBy(desc(artworks.createdAt));

    const artworkIds = rows.map((r) => r.id);
    const placementRows = artworkIds.length
      ? await db
          .select({ artworkId: exhibitionPlacements.artworkId })
          .from(exhibitionPlacements)
          .where(inArray(exhibitionPlacements.artworkId, artworkIds))
      : [];
    const placementCountById = new Map<string, number>();
    for (const p of placementRows) {
      placementCountById.set(p.artworkId, (placementCountById.get(p.artworkId) ?? 0) + 1);
    }

    return {
      items: rows.map((row) => {
        const placementCount = placementCountById.get(row.id) ?? 0;
        return {
          ...row,
          imageUrl: `/api/assets/${row.primaryAssetId}/file`,
          thumbUrl: `/api/assets/${row.primaryAssetId}/thumbnail`,
          placementCount,
          isPlaced: placementCount > 0,
        };
      }),
    };
  });

  app.post('/api/artist/artworks', { preHandler: artistGuard }, async (request, reply) => {
    const artistId = request.authUser!.artistId!;
    const body = (request.body ?? {}) as Record<string, unknown>;
    const rawTitle = typeof body.title === 'string' ? body.title : '';
    const generatedSlug =
      typeof body.slug === 'string' && body.slug.trim()
        ? body.slug.trim()
        : `${slugifyTitle(rawTitle)}-${Date.now().toString(36)}`;

    const parsed = createArtworkSchema.safeParse({
      ...body,
      artistId,
      slug: generatedSlug,
    });
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid artwork payload', details: parsed.error.flatten() });
    }

    const [created] = await db
      .insert(artworks)
      .values({
        ...parsed.data,
        artistId,
        description: sanitizeHtml(parsed.data.description),
        externalBuyUrl: parsed.data.externalBuyUrl || null,
      })
      .returning();

    return reply.status(201).send({
      artwork: {
        ...created,
        imageUrl: `/api/assets/${created.primaryAssetId}/file`,
        thumbUrl: `/api/assets/${created.primaryAssetId}/thumbnail`,
      },
    });
  });

  app.put('/api/artist/artworks/:id', { preHandler: artistGuard }, async (request, reply) => {
    const artistId = request.authUser!.artistId!;
    const { id } = request.params as { id: string };

    const [existing] = await db
      .select()
      .from(artworks)
      .where(and(eq(artworks.id, id), eq(artworks.artistId, artistId)))
      .limit(1);

    if (!existing) {
      return reply.status(404).send({ error: 'Artwork not found' });
    }

    const body = (request.body ?? {}) as Record<string, unknown>;
    const parsed = createArtworkSchema.partial().safeParse({
      ...body,
      artistId,
    });
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid artwork update', details: parsed.error.flatten() });
    }

    const { artistId: _ignored, ...updateData } = parsed.data;
    const [updated] = await db
      .update(artworks)
      .set({
        ...updateData,
        ...(updateData.description !== undefined ? { description: sanitizeHtml(updateData.description) } : {}),
        ...(updateData.externalBuyUrl !== undefined ? { externalBuyUrl: updateData.externalBuyUrl || null } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(artworks.id, id), eq(artworks.artistId, artistId)))
      .returning();

    return {
      artwork: {
        ...updated,
        imageUrl: `/api/assets/${updated.primaryAssetId}/file`,
        thumbUrl: `/api/assets/${updated.primaryAssetId}/thumbnail`,
      },
    };
  });

  app.delete('/api/artist/artworks/:id', { preHandler: artistGuard }, async (request, reply) => {
    const artistId = request.authUser!.artistId!;
    const { id } = request.params as { id: string };

    const [owned] = await db
      .select({ id: artworks.id })
      .from(artworks)
      .where(and(eq(artworks.id, id), eq(artworks.artistId, artistId)))
      .limit(1);

    if (!owned) {
      return reply.status(404).send({ error: 'Artwork not found' });
    }

    const activePlacements = await db
      .select({ id: exhibitionPlacements.id })
      .from(exhibitionPlacements)
      .where(eq(exhibitionPlacements.artworkId, id))
      .limit(1);

    if (activePlacements.length > 0) {
      return reply
        .status(409)
        .send({ error: 'Artwork is currently placed in an exhibition and cannot be deleted' });
    }

    await db.delete(artworks).where(and(eq(artworks.id, id), eq(artworks.artistId, artistId)));
    return { deleted: true };
  });

  // --- Open Exhibition Calls ("Call for Works") ---
  app.get('/api/artist/calls', { preHandler: artistGuard }, async (request) => {
    const artistId = request.authUser!.artistId!;
    const calls = await db
      .select({
        id: exhibitionArtistCalls.id,
        exhibitionId: exhibitionArtistCalls.exhibitionId,
        exhibitionTitle: exhibitions.title,
        exhibitionSlug: exhibitions.slug,
        exhibitionStatus: exhibitions.status,
        message: exhibitionArtistCalls.message,
        maxWorks: exhibitionArtistCalls.maxWorks,
        deadlineAt: exhibitionArtistCalls.deadlineAt,
        allow3dPreview: exhibitionArtistCalls.allow3dPreview,
        invitedAt: exhibitionArtistCalls.invitedAt,
      })
      .from(exhibitionArtistCalls)
      .innerJoin(exhibitions, eq(exhibitionArtistCalls.exhibitionId, exhibitions.id))
      .where(eq(exhibitionArtistCalls.artistId, artistId))
      .orderBy(desc(exhibitionArtistCalls.invitedAt));

    const items = await Promise.all(
      calls.map(async (call) => {
        const submissions = await db
          .select({
            id: exhibitionCallSubmissions.id,
            artworkId: exhibitionCallSubmissions.artworkId,
            artistNote: exhibitionCallSubmissions.artistNote,
            createdAt: exhibitionCallSubmissions.createdAt,
          })
          .from(exhibitionCallSubmissions)
          .where(eq(exhibitionCallSubmissions.callId, call.id));
        return { ...call, submissions };
      }),
    );

    return { items };
  });

  app.post('/api/artist/calls/:callId/submissions', { preHandler: artistGuard }, async (request, reply) => {
    const artistId = request.authUser!.artistId!;
    const { callId } = request.params as { callId: string };
    const parsed = submitArtworkToCallSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid submission', details: parsed.error.flatten() });
    }

    const [call] = await db
      .select()
      .from(exhibitionArtistCalls)
      .where(and(eq(exhibitionArtistCalls.id, callId), eq(exhibitionArtistCalls.artistId, artistId)))
      .limit(1);
    if (!call) {
      return reply.status(404).send({ error: 'Exhibition call not found' });
    }

    const [artwork] = await db
      .select()
      .from(artworks)
      .where(and(eq(artworks.id, parsed.data.artworkId), eq(artworks.artistId, artistId)))
      .limit(1);
    if (!artwork) {
      return reply.status(404).send({ error: 'Artwork not found or not owned by artist' });
    }

    if (call.maxWorks) {
      const existingSubs = await db
        .select({ id: exhibitionCallSubmissions.id })
        .from(exhibitionCallSubmissions)
        .where(eq(exhibitionCallSubmissions.callId, call.id));
      if (existingSubs.length >= call.maxWorks) {
        return reply.status(400).send({ error: `Maximum of ${call.maxWorks} works reached for this call` });
      }
    }

    const [submission] = await db
      .insert(exhibitionCallSubmissions)
      .values({
        callId: call.id,
        artworkId: artwork.id,
        artistNote: parsed.data.artistNote,
      })
      .onConflictDoNothing()
      .returning();

    return reply.status(201).send({ submission });
  });

  app.delete(
    '/api/artist/calls/:callId/submissions/:artworkId',
    { preHandler: artistGuard },
    async (request, reply) => {
      const artistId = request.authUser!.artistId!;
      const { callId, artworkId } = request.params as { callId: string; artworkId: string };

      const [call] = await db
        .select({ id: exhibitionArtistCalls.id })
        .from(exhibitionArtistCalls)
        .where(and(eq(exhibitionArtistCalls.id, callId), eq(exhibitionArtistCalls.artistId, artistId)))
        .limit(1);
      if (!call) {
        return reply.status(404).send({ error: 'Exhibition call not found' });
      }

      await db
        .delete(exhibitionCallSubmissions)
        .where(
          and(
            eq(exhibitionCallSubmissions.callId, call.id),
            eq(exhibitionCallSubmissions.artworkId, artworkId),
          ),
        );
      return { deleted: true };
    },
  );

  // --- Artist Exhibitions & Authorized 3D Hanging Preview ---
  app.get('/api/artist/exhibitions', { preHandler: artistGuard }, async (request) => {
    const artistId = request.authUser!.artistId!;

    const ownArtworkRows = await db
      .select({ id: artworks.id })
      .from(artworks)
      .where(eq(artworks.artistId, artistId));
    const ownArtworkIds = ownArtworkRows.map((a) => a.id);

    const placedExhibitionIds = ownArtworkIds.length
      ? (
          await db
            .select({ exhibitionId: exhibitionPlacements.exhibitionId })
            .from(exhibitionPlacements)
            .where(inArray(exhibitionPlacements.artworkId, ownArtworkIds))
        ).map((r) => r.exhibitionId)
      : [];

    const callExhibitionRows = await db
      .select({
        exhibitionId: exhibitionArtistCalls.exhibitionId,
        allow3dPreview: exhibitionArtistCalls.allow3dPreview,
      })
      .from(exhibitionArtistCalls)
      .where(eq(exhibitionArtistCalls.artistId, artistId));

    const previewAllowedSet = new Set<string>(placedExhibitionIds);
    for (const row of callExhibitionRows) {
      if (row.allow3dPreview) previewAllowedSet.add(row.exhibitionId);
    }

    const allExhibitionIds = [...previewAllowedSet];
    if (allExhibitionIds.length === 0) {
      return { items: [] };
    }

    const exRows = await db
      .select()
      .from(exhibitions)
      .where(inArray(exhibitions.id, allExhibitionIds))
      .orderBy(desc(exhibitions.updatedAt));

    return {
      items: exRows.map((ex) => ({
        id: ex.id,
        slug: ex.slug,
        title: ex.title,
        subtitle: ex.subtitle,
        status: ex.status,
        startsAt: ex.startsAt,
        endsAt: ex.endsAt,
        posterUrl: ex.posterAssetId ? `/api/assets/${ex.posterAssetId}/file` : null,
        canPreview3d: true,
      })),
    };
  });

  app.get('/api/artist/exhibitions/:id/preview', { preHandler: artistGuard }, async (request, reply) => {
    const artistId = request.authUser!.artistId!;
    const { id } = request.params as { id: string };

    const [exhibition] = await db.select().from(exhibitions).where(eq(exhibitions.id, id)).limit(1);
    if (!exhibition) {
      return reply.status(404).send({ error: 'Exhibition not found' });
    }

    // Verify artist has either a placed artwork or an active call with allow3dPreview=true
    const ownArtworkIds = (
      await db.select({ id: artworks.id }).from(artworks).where(eq(artworks.artistId, artistId))
    ).map((a) => a.id);

    const hasPlacement = ownArtworkIds.length
      ? (
          await db
            .select({ id: exhibitionPlacements.id })
            .from(exhibitionPlacements)
            .where(
              and(
                eq(exhibitionPlacements.exhibitionId, exhibition.id),
                inArray(exhibitionPlacements.artworkId, ownArtworkIds),
              ),
            )
            .limit(1)
        ).length > 0
      : false;

    const [callRow] = await db
      .select({ allow3dPreview: exhibitionArtistCalls.allow3dPreview })
      .from(exhibitionArtistCalls)
      .where(
        and(
          eq(exhibitionArtistCalls.exhibitionId, exhibition.id),
          eq(exhibitionArtistCalls.artistId, artistId),
        ),
      )
      .limit(1);

    if (!hasPlacement && !callRow?.allow3dPreview && exhibition.status !== 'published') {
      return reply.status(403).send({ error: '3D preview is not enabled for this exhibition' });
    }

    const [gallery] = await db.select().from(galleries).where(eq(galleries.id, exhibition.galleryId)).limit(1);
    if (!gallery) {
      return reply.status(404).send({ error: 'Gallery not found' });
    }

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
    const frameIds = [
      ...new Set(
        [...placementRows.map((p) => p.frameIdOverride), ...artworkRows.map((a) => a.defaultFrameId)].filter(
          (fid): fid is string => Boolean(fid),
        ),
      ),
    ];
    const frameRows = frameIds.length ? await db.select().from(frames).where(inArray(frames.id, frameIds)) : [];
    const pedestalIds = [
      ...new Set(
        [...placementRows.map((p) => p.pedestalIdOverride), ...artworkRows.map((a) => a.defaultPedestalId)].filter(
          (pid): pid is string => Boolean(pid),
        ),
      ),
    ];
    const pedestalRows = pedestalIds.length
      ? await db.select().from(pedestals).where(inArray(pedestals.id, pedestalIds))
      : [];

    const artworkById = new Map(artworkRows.map((a) => [a.id, a]));
    const artistById = new Map(artistRows.map((a) => [a.id, a]));
    const frameById = new Map(frameRows.map((f) => [f.id, f]));
    const pedestalById = new Map(pedestalRows.map((p) => [p.id, p]));

    const resolvedPlacements = placementRows
      .map((placement) => {
        const artwork = artworkById.get(placement.artworkId);
        if (!artwork) return null;
        const artist = artistById.get(artwork.artistId) ?? null;
        const resolvedFrameId = placement.disableFrame
          ? null
          : (placement.frameIdOverride ?? artwork.defaultFrameId);
        const resolvedPedestalId = placement.disablePedestal
          ? null
          : (placement.pedestalIdOverride ?? artwork.defaultPedestalId);
        return {
          ...placement,
          artwork: {
            ...artwork,
            primaryAssetUrl: `/api/assets/${artwork.primaryAssetId}/file`,
            artist: artist
              ? {
                  ...artist,
                  avatarUrl: artist.avatarAssetId ? `/api/assets/${artist.avatarAssetId}/file` : null,
                }
              : null,
          },
          frame: resolvedFrameId ? (frameById.get(resolvedFrameId) ?? null) : null,
          pedestal: resolvedPedestalId ? (pedestalById.get(resolvedPedestalId) ?? null) : null,
        };
      })
      .filter((p): p is NonNullable<typeof p> => p !== null);

    const exDecoRows = await db
      .select()
      .from(exhibitionDecorationPlacements)
      .where(eq(exhibitionDecorationPlacements.exhibitionId, exhibition.id));
    const galDecoRows = await db
      .select()
      .from(galleryDecorationPlacements)
      .where(eq(galleryDecorationPlacements.galleryId, gallery.id));

    const allDecoIds = [...new Set([...exDecoRows, ...galDecoRows].map((d) => d.decorationId))];
    const decoRows = allDecoIds.length
      ? await db.select().from(decorations).where(inArray(decorations.id, allDecoIds))
      : [];
    const decoById = new Map(decoRows.map((d) => [d.id, d]));

    const mapDeco = (row: {
      id: string;
      decorationId: string;
      position: { x: number; y: number; z: number };
      rotation: { x: number; y: number; z: number };
      surfaceNormal: { x: number; y: number; z: number } | null;
      scaleOverride: number;
    }) => {
      const deco = decoById.get(row.decorationId);
      if (!deco) return null;
      return {
        ...row,
        decoration: {
          ...deco,
          modelUrl: deco.modelAssetId ? `/api/assets/${deco.modelAssetId}/file` : null,
          textureUrl: deco.textureAssetId ? `/api/assets/${deco.textureAssetId}/file` : null,
        },
      };
    };

    return {
      exhibition: {
        ...exhibition,
        posterUrl: exhibition.posterAssetId ? `/api/assets/${exhibition.posterAssetId}/file` : null,
      },
      gallery: {
        ...gallery,
        modelAssetUrl: gallery.modelAssetId ? `/api/assets/${gallery.modelAssetId}/file` : null,
      },
      placements: resolvedPlacements,
      galleryDecorations: [...decoById.values()],
      decorationPlacements: [...galDecoRows, ...exDecoRows].map(mapDeco).filter((d) => d !== null),
    };
  });

  // Artist's own privacy-safe telemetry & sales settlements (strictly NO buyer PII)
  app.get('/api/artist/stats-and-sales', { preHandler: artistGuard }, async (request) => {
    const artistId = request.authUser!.artistId!;
    const [ownArtworks, eventRows, saleRows] = await Promise.all([
      db
        .select({
          id: artworks.id,
          title: artworks.title,
          likesCount: artworks.likesCount,
          saleStatus: artworks.saleStatus,
          editionSize: artworks.editionSize,
          editionSoldCount: artworks.editionSoldCount,
        })
        .from(artworks)
        .where(eq(artworks.artistId, artistId)),
      db.select().from(analyticsEvents).where(eq(analyticsEvents.artistId, artistId)),
      db.select().from(sales).where(eq(sales.artistId, artistId)).orderBy(desc(sales.soldAt), desc(sales.createdAt)),
    ]);

    const ownArtworkIds = ownArtworks.map((a) => a.id);
    const inquiryRows =
      ownArtworkIds.length > 0
        ? await db.select().from(inquiries).where(inArray(inquiries.artworkId, ownArtworkIds))
        : [];

    const exhibitionIds = [
      ...new Set(saleRows.map((s) => s.exhibitionId).filter((id): id is string => Boolean(id))),
    ];
    const exhibitionRows =
      exhibitionIds.length > 0
        ? await db
            .select({ id: exhibitions.id, title: exhibitions.title })
            .from(exhibitions)
            .where(inArray(exhibitions.id, exhibitionIds))
        : [];

    const artworkTitleById = new Map(ownArtworks.map((a) => [a.id, a.title]));
    const exhibitionTitleById = new Map(exhibitionRows.map((e) => [e.id, e.title]));

    const inspectCountByArtwork = new Map<string, number>();
    let totalInspects = 0;
    for (const ev of eventRows) {
      if (ev.eventType === 'artwork_inspect') {
        totalInspects += 1;
        if (ev.artworkId) {
          inspectCountByArtwork.set(ev.artworkId, (inspectCountByArtwork.get(ev.artworkId) ?? 0) + 1);
        }
      }
    }

    const inquiryCountByArtwork = new Map<string, number>();
    let totalInquiries = 0;
    for (const inq of inquiryRows) {
      if (inq.status === 'spam') continue;
      totalInquiries += 1;
      inquiryCountByArtwork.set(inq.artworkId, (inquiryCountByArtwork.get(inq.artworkId) ?? 0) + 1);
    }

    const totalLikes = ownArtworks.reduce((sum, a) => sum + (a.likesCount ?? 0), 0);

    const artworkPerformance = ownArtworks
      .map((a) => ({
        artworkId: a.id,
        title: a.title,
        inspects: inspectCountByArtwork.get(a.id) ?? 0,
        likes: a.likesCount ?? 0,
        inquiries: inquiryCountByArtwork.get(a.id) ?? 0,
        saleStatus: a.saleStatus,
      }))
      .sort((a, b) => b.inspects - a.inspects || b.likes - a.likes);

    const activeSales = saleRows.filter((s) => s.paymentStatus !== 'cancelled' && s.paymentStatus !== 'refunded');
    const currency = activeSales[0]?.currency ?? 'EUR';

    // Strip all buyer PII (buyerName, buyerEmail, buyerCountry) for GDPR compliance
    const privacySafeSales = saleRows.map((s) => ({
      id: s.id,
      saleNumber: s.saleNumber,
      soldAt: s.soldAt,
      channel: s.channel,
      artworkId: s.artworkId,
      artworkTitle: artworkTitleById.get(s.artworkId) ?? '',
      exhibitionTitle: s.exhibitionId ? (exhibitionTitleById.get(s.exhibitionId) ?? null) : null,
      quantity: s.quantity,
      currency: s.currency,
      grossAmountCents: s.grossAmountCents,
      netAmountCents: s.netAmountCents,
      commissionBpsApplied: s.commissionBpsApplied,
      commissionBaseApplied: s.commissionBaseApplied,
      artistShareCents: s.artistShareCents,
      paymentStatus: s.paymentStatus,
      artistPayoutStatus: s.artistPayoutStatus,
      artistPaidAt: s.artistPaidAt,
      artistPayoutReference: s.artistPayoutReference,
    }));

    return {
      telemetry: {
        totalInspects,
        totalLikes,
        totalInquiries,
        artworkPerformance,
      },
      summary: {
        soldCount: activeSales.reduce((sum, s) => sum + s.quantity, 0),
        totalArtistShareCents: activeSales.reduce((sum, s) => sum + s.artistShareCents, 0),
        paidOutCents: activeSales
          .filter((s) => s.artistPayoutStatus === 'paid')
          .reduce((sum, s) => sum + s.artistShareCents, 0),
        openPayoutsCents: activeSales
          .filter((s) => s.artistPayoutStatus !== 'paid')
          .reduce((sum, s) => sum + s.artistShareCents, 0),
        currency,
      },
      sales: privacySafeSales,
    };
  });

  // Artist's own GDPR-safe CSV export (no buyer PII)
  app.get('/api/artist/sales/export.csv', { preHandler: artistGuard }, async (request, reply) => {
    const artistId = request.authUser!.artistId!;
    const query = (request.query ?? {}) as { locale?: string; delimiter?: string };
    const locale: SupportedLocale =
      query.locale === 'de' || query.locale === 'en'
        ? query.locale
        : resolveLocale(request.headers['accept-language']);
    const t = createTranslator(locale);
    const delimiter = query.delimiter === ',' || query.delimiter === ';' ? query.delimiter : locale === 'de' ? ';' : ',';

    const [ownArtworks, saleRows] = await Promise.all([
      db.select({ id: artworks.id, title: artworks.title }).from(artworks).where(eq(artworks.artistId, artistId)),
      db.select().from(sales).where(eq(sales.artistId, artistId)).orderBy(desc(sales.soldAt)),
    ]);

    const artworkTitleById = new Map(ownArtworks.map((a) => [a.id, a.title]));
    const centsToDecimal = (cents: number) => (cents / 100).toFixed(2);

    const headers = [
      t('csv.sales.saleNumber'),
      t('csv.sales.soldAt'),
      t('csv.sales.channel'),
      t('csv.sales.artwork'),
      t('csv.sales.quantity'),
      t('csv.sales.currency'),
      t('csv.sales.grossAmount'),
      t('csv.sales.commissionPct'),
      t('csv.sales.artistShare'),
      t('csv.sales.paymentStatus'),
      t('csv.sales.artistPayoutStatus'),
      t('csv.sales.artistPaidAt'),
      t('csv.sales.artistPayoutReference'),
    ];

    const rows = saleRows.map((s) => [
      s.saleNumber,
      s.soldAt instanceof Date ? s.soldAt.toISOString().slice(0, 10) : String(s.soldAt).slice(0, 10),
      t(`saleChannel.${s.channel}` as Parameters<typeof t>[0]),
      artworkTitleById.get(s.artworkId) ?? '',
      s.quantity,
      s.currency,
      centsToDecimal(s.grossAmountCents),
      (s.commissionBpsApplied / 100).toFixed(2),
      centsToDecimal(s.artistShareCents),
      t(`salePaymentStatus.${s.paymentStatus}` as Parameters<typeof t>[0]),
      t(`artistPayoutStatus.${s.artistPayoutStatus}` as Parameters<typeof t>[0]),
      s.artistPaidAt ? (s.artistPaidAt instanceof Date ? s.artistPaidAt.toISOString().slice(0, 10) : String(s.artistPaidAt).slice(0, 10)) : '',
      s.artistPayoutReference ?? '',
    ]);

    const csv = buildCsvDocument(headers, rows, delimiter);
    const dateStamp = new Date().toISOString().slice(0, 10);

    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="my-sales-${dateStamp}.csv"`)
      .send(csv);
  });
}
