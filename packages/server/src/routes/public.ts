import crypto from 'node:crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createInquirySchema, resolveLocale, subscribeNewsletterSchema } from '@art-gallery/shared';
import {
  createExhibitionAccessToken,
  exhibitionAccessCookieName,
  getOrCreateVisitorHash,
  isAuthorizedAdminRequest,
  verifyExhibitionAccessCode,
  verifyExhibitionAccessToken,
} from '../auth.js';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import { dispatchOutboundWebhooks } from '../webhooks.js';
import {
  artists,
  artworkLikes,
  artworks,
  decorations,
  exhibitionDecorationPlacements,
  exhibitionPlacements,
  exhibitions,
  frames,
  galleries,
  galleryDecorationPlacements,
  gallerists,
  inquiries,
  instanceSettings,
  newsletterSubscribers,
  pedestals,
} from '../db/schema.js';

export function registerPublicRoutes(
  app: FastifyInstance,
  db: Database,
  config: AppConfig,
  mailer?: import('../mailer.js').MailService,
): void {
  // Singleton gallerist profile for homepage ("/")
  app.get('/api/public/gallerist', async () => {
    const [row] = await db
      .select()
      .from(gallerists)
      .limit(1);

    if (!row) return null;

    return {
      id: row.id,
      title: row.title,
      subtitle: row.subtitle,
      ownerName: row.ownerName,
      introHtml: row.introHtml,
      logoUrl: row.logoAssetId ? `/api/assets/${row.logoAssetId}/file` : null,
      contactEmail: row.contactEmail,
      contactPhone: row.contactPhone,
      address: row.address,
      openingHours: row.openingHours,
      website: row.website,
      imprintHtml: row.imprintHtml,
      themeConfig: row.themeConfig,
      seoConfig: row.seoConfig ?? null,
      seoOgImageUrl: row.seoConfig?.ogImageAssetId
        ? `/api/assets/${row.seoConfig.ogImageAssetId}/file`
        : null,
    };
  });

  // List published & public exhibitions (for "/")
  app.get('/api/public/exhibitions', async () => {
    const rows = await db
      .select()
      .from(exhibitions)
      .where(and(eq(exhibitions.status, 'published'), eq(exhibitions.visibility, 'public')))
      .orderBy(desc(exhibitions.isFeatured), desc(exhibitions.startsAt), desc(exhibitions.createdAt));

    return rows.map((ex) => ({
      id: ex.id,
      slug: ex.slug,
      title: ex.title,
      subtitle: ex.subtitle,
      description: ex.description,
      startsAt: ex.startsAt,
      endsAt: ex.endsAt,
      isFeatured: ex.isFeatured,
      posterUrl: ex.posterAssetId ? `/api/assets/${ex.posterAssetId}/file` : null,
      themeConfig: ex.themeConfig,
    }));
  });

  // Full exhibition payload for 3D viewer ("/<slug>")
  app.get<{ Params: { slug: string } }>('/api/public/exhibitions/:slug', async (request, reply) => {
    const [exhibition] = await db
      .select()
      .from(exhibitions)
      .where(eq(exhibitions.slug, request.params.slug))
      .limit(1);

    if (!exhibition || exhibition.status !== 'published') {
      return reply.status(404).send({ error: 'Exhibition not found' });
    }

    if (exhibition.visibility === 'password' && exhibition.accessCodeHash) {
      const cookieName = exhibitionAccessCookieName(exhibition.id);
      const token = request.cookies[cookieName];
      const unlocked =
        isAuthorizedAdminRequest(request, config) ||
        verifyExhibitionAccessToken(token, exhibition.id, exhibition.accessCodeHash, config.SESSION_SECRET);

      if (!unlocked) {
        return reply.status(403).send({
          requiresPassword: true,
          exhibition: {
            id: exhibition.id,
            slug: exhibition.slug,
            title: exhibition.title,
            subtitle: exhibition.subtitle,
            posterUrl: exhibition.posterAssetId ? `/api/assets/${exhibition.posterAssetId}/file` : null,
            themeConfig: exhibition.themeConfig,
          },
        });
      }
    }

    const [gallery] = await db
      .select()
      .from(galleries)
      .where(eq(galleries.id, exhibition.galleryId))
      .limit(1);

    if (!gallery) {
      return reply.status(404).send({ error: 'Gallery not found for exhibition' });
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
        [
          ...placementRows.map((p) => p.frameIdOverride),
          ...artworkRows.map((a) => a.defaultFrameId),
        ].filter((id): id is string => Boolean(id)),
      ),
    ];
    const frameRows = frameIds.length
      ? await db.select().from(frames).where(inArray(frames.id, frameIds))
      : [];

    const pedestalIds = [
      ...new Set(
        [
          ...placementRows.map((p) => p.pedestalIdOverride),
          ...artworkRows.map((a) => a.defaultPedestalId),
        ].filter((id): id is string => Boolean(id)),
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

        const resolvedAudioGuideId = placement.audioGuideAssetIdOverride ?? artwork.audioGuideAssetId ?? null;

        return {
          ...placement,
          audioGuideUrl: resolvedAudioGuideId ? `/api/assets/${resolvedAudioGuideId}/file` : null,
          artwork: {
            ...artwork,
            isSoftReserved: Boolean(
              artwork.softReservedUntil && new Date(artwork.softReservedUntil).getTime() > Date.now(),
            ),
            primaryAssetUrl: `/api/assets/${artwork.primaryAssetId}/file`,
            thumbnailUrl: `/api/assets/${artwork.primaryAssetId}/thumbnail`,
            galleryAssetUrls: artwork.galleryAssetIds.map((id) => `/api/assets/${id}/file`),
            audioGuideUrl: artwork.audioGuideAssetId ? `/api/assets/${artwork.audioGuideAssetId}/file` : null,
          },
          artist: artist
            ? {
                ...artist,
                avatarUrl: artist.avatarAssetId ? `/api/assets/${artist.avatarAssetId}/file` : null,
              }
            : null,
          frame: resolvedFrameId ? (frameById.get(resolvedFrameId) ?? null) : null,
          pedestal: resolvedPedestalId ? (pedestalById.get(resolvedPedestalId) ?? null) : null,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    const [galleryDecorationPlacementRows, decorationPlacementRows] = await Promise.all([
      db
        .select()
        .from(galleryDecorationPlacements)
        .where(eq(galleryDecorationPlacements.galleryId, gallery.id)),
      db
        .select()
        .from(exhibitionDecorationPlacements)
        .where(eq(exhibitionDecorationPlacements.exhibitionId, exhibition.id)),
    ]);

    const ruleDecorationIds = (gallery.proceduralConfig?.decorations ?? []).map((r) => r.decorationId);
    const allDecorationIds = [
      ...new Set([
        ...ruleDecorationIds,
        ...galleryDecorationPlacementRows.map((p) => p.decorationId),
        ...decorationPlacementRows.map((p) => p.decorationId),
      ]),
    ];
    const decorationRows = allDecorationIds.length
      ? await db.select().from(decorations).where(inArray(decorations.id, allDecorationIds))
      : [];

    const decorationById = new Map(
      decorationRows.map((d) => [
        d.id,
        {
          ...d,
          modelAssetUrl: d.modelAssetId ? `/api/assets/${d.modelAssetId}/file` : null,
          textureAssetUrl: d.textureAssetId ? `/api/assets/${d.textureAssetId}/file` : null,
          videoAssetUrl: d.videoAssetId ? `/api/assets/${d.videoAssetId}/file` : null,
        },
      ]),
    );

    const resolvedGalleryDecorationPlacements = galleryDecorationPlacementRows
      .map((dp) => {
        const decoration = decorationById.get(dp.decorationId);
        if (!decoration) return null;
        return {
          ...dp,
          exhibitionId: exhibition.id,
          source: 'gallery' as const,
          decoration,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    const resolvedExhibitionDecorationPlacements = decorationPlacementRows
      .map((dp) => {
        const decoration = decorationById.get(dp.decorationId);
        if (!decoration) return null;
        return {
          ...dp,
          source: 'exhibition' as const,
          decoration,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    const resolvedDecorationPlacements = [
      ...resolvedGalleryDecorationPlacements,
      ...resolvedExhibitionDecorationPlacements,
    ];

    const playlistEntries = exhibition.sceneConfig?.ambientAudioPlaylist ?? [];
    const ambientAudioTracks =
      playlistEntries.length > 0
        ? playlistEntries.map((track) => ({
            assetId: track.assetId,
            title: track.title,
            url: `/api/assets/${track.assetId}/file`,
          }))
        : exhibition.sceneConfig?.ambientAudioAssetId
          ? [
              {
                assetId: exhibition.sceneConfig.ambientAudioAssetId,
                title: '',
                url: `/api/assets/${exhibition.sceneConfig.ambientAudioAssetId}/file`,
              },
            ]
          : [];

    const [settingsRow] = await db
      .select({ commerceSettings: instanceSettings.commerceSettings })
      .from(instanceSettings)
      .where(eq(instanceSettings.id, 1))
      .limit(1);

    const [galleristRow] = await db
      .select({
        title: gallerists.title,
        logoAssetId: gallerists.logoAssetId,
        seoConfig: gallerists.seoConfig,
      })
      .from(gallerists)
      .where(eq(gallerists.isActive, true))
      .limit(1);

    const commerceDefaults = settingsRow?.commerceSettings ?? null;

    return {
      exhibition: {
        id: exhibition.id,
        slug: exhibition.slug,
        title: exhibition.title,
        subtitle: exhibition.subtitle,
        description: exhibition.description,
        startsAt: exhibition.startsAt,
        endsAt: exhibition.endsAt,
        visibility: exhibition.visibility,
        posterUrl: exhibition.posterAssetId ? `/api/assets/${exhibition.posterAssetId}/file` : null,
        commerceMode: exhibition.commerceMode,
        hidePrices: exhibition.hidePrices,
        allowGeneralInquiries: exhibition.allowGeneralInquiries,
        purchaseTermsOverride: exhibition.purchaseTermsOverride ?? null,
        defaultPurchaseTerms: commerceDefaults?.defaultPurchaseTerms ?? null,
        termsUrl: commerceDefaults?.termsUrl || null,
        withdrawalPolicyUrl: commerceDefaults?.withdrawalPolicyUrl || null,
        utmSource: commerceDefaults?.utmSource || 'art-gallery',
        utmMedium: commerceDefaults?.utmMedium || '3d-exhibition',
        stripeEnabled: Boolean(commerceDefaults?.stripeEnabled && commerceDefaults?.stripeSecretKey),
        defaultShippingCents: commerceDefaults?.defaultShippingCents ?? 0,
        themeConfig: exhibition.themeConfig,
        sceneConfig: exhibition.sceneConfig,
        seoConfig: exhibition.seoConfig ?? null,
        ambientAudioTracks,
      },
      galleristSeo: galleristRow
        ? {
            title: galleristRow.title,
            titleTemplate: galleristRow.seoConfig?.titleTemplate ?? null,
            indexingEnabled: galleristRow.seoConfig?.indexingEnabled !== false,
            ogImageUrl: galleristRow.seoConfig?.ogImageAssetId
              ? `/api/assets/${galleristRow.seoConfig.ogImageAssetId}/file`
              : galleristRow.logoAssetId
                ? `/api/assets/${galleristRow.logoAssetId}/file`
                : null,
          }
        : null,
      gallery: {
        ...gallery,
        modelAssetUrl: gallery.modelAssetId ? `/api/assets/${gallery.modelAssetId}/file` : null,
      },
      placements: resolvedPlacements,
      galleryDecorations: [...decorationById.values()],
      decorationPlacements: resolvedDecorationPlacements,
    };
  });

  // Toggle anonymous like for an artwork
  app.post<{ Params: { id: string }; Body: { exhibitionId?: string } }>(
    '/api/public/artworks/:id/like',
    async (request, reply) => {
      const visitorHash = getOrCreateVisitorHash(request, reply, config.SESSION_SECRET);
      const artworkId = request.params.id;

      const [existing] = await db
        .select()
        .from(artworkLikes)
        .where(and(eq(artworkLikes.artworkId, artworkId), eq(artworkLikes.visitorHash, visitorHash)))
        .limit(1);

      let liked: boolean;
      if (existing) {
        await db.delete(artworkLikes).where(eq(artworkLikes.id, existing.id));
        await db
          .update(artworks)
          .set({ likesCount: sql`GREATEST(${artworks.likesCount} - 1, 0)` })
          .where(eq(artworks.id, artworkId));
        liked = false;
      } else {
        await db.insert(artworkLikes).values({
          artworkId,
          exhibitionId: request.body?.exhibitionId ?? null,
          visitorHash,
        });
        await db
          .update(artworks)
          .set({ likesCount: sql`${artworks.likesCount} + 1` })
          .where(eq(artworks.id, artworkId));
        liked = true;
      }

      const [updated] = await db
        .select({ likesCount: artworks.likesCount })
        .from(artworks)
        .where(eq(artworks.id, artworkId))
        .limit(1);

      return { liked, likesCount: updated?.likesCount ?? 0 };
    },
  );

  // Create visitor inquiry
  app.post('/api/public/inquiries', async (request, reply) => {
    const parsed = createInquirySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }
    const [created] = await db.insert(inquiries).values(parsed.data).returning();

    void dispatchOutboundWebhooks(db, 'inquiry.created', {
      inquiryId: created.id,
      exhibitionId: created.exhibitionId,
      artworkId: created.artworkId,
      type: created.type,
      visitorName: created.visitorName,
      visitorEmail: created.visitorEmail,
    });

    if (mailer) {
      try {
        const [artwork] = await db
          .select({ title: artworks.title })
          .from(artworks)
          .where(eq(artworks.id, parsed.data.artworkId))
          .limit(1);
        const artworkTitle = artwork?.title ?? 'Artwork';
        const locale = resolveLocale(request.headers['accept-language']);

        // Notify gallery owner
        await mailer.sendTemplatedEmail({
          templateKey: 'inquiry_notification',
          locale,
          to: config.ADMIN_EMAIL,
          variables: {
            artworkTitle,
            visitorName: parsed.data.visitorName,
            visitorEmail: parsed.data.visitorEmail,
            visitorPhone: parsed.data.visitorPhone ?? '',
            message: parsed.data.message,
          },
        });

        // Confirm receipt to visitor
        await mailer.sendTemplatedEmail({
          templateKey: 'inquiry_confirmation',
          locale,
          to: parsed.data.visitorEmail,
          variables: {
            artworkTitle,
            visitorName: parsed.data.visitorName,
          },
        });
      } catch {
        // Non-fatal: inquiry is already persisted in DB
      }
    }

    return reply.status(201).send({ id: created.id, status: created.status });
  });

  // Newsletter double-opt-in subscribe
  app.post('/api/public/newsletter/subscribe', async (request, reply) => {
    const parsed = subscribeNewsletterSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }

    const email = parsed.data.email.trim().toLowerCase();
    const [existing] = await db
      .select()
      .from(newsletterSubscribers)
      .where(eq(newsletterSubscribers.email, email))
      .limit(1);

    if (existing && existing.status === 'confirmed') {
      return { status: 'already_confirmed' };
    }

    const confirmToken = crypto.randomBytes(24).toString('hex');
    const unsubscribeToken = crypto.randomBytes(24).toString('hex');

    if (existing) {
      await db
        .update(newsletterSubscribers)
        .set({
          name: parsed.data.name ?? existing.name,
          status: 'pending',
          confirmToken,
          unsubscribeToken,
        })
        .where(eq(newsletterSubscribers.id, existing.id));
    } else {
      await db.insert(newsletterSubscribers).values({
        email,
        name: parsed.data.name ?? null,
        sourceExhibitionId: parsed.data.sourceExhibitionId ?? null,
        status: 'pending',
        confirmToken,
        unsubscribeToken,
      });
    }

    const confirmPath = `/api/public/newsletter/confirm/${confirmToken}`;
    if (mailer) {
      try {
        const confirmUrl = `${config.PUBLIC_URL.replace(/\/+$/, '')}${confirmPath}`;
        await mailer.sendTemplatedEmail({
          templateKey: 'newsletter_confirm',
          locale: resolveLocale(request.headers['accept-language']),
          to: email,
          variables: { url: confirmUrl },
        });
      } catch {
        // Non-fatal
      }
    }

    return reply.status(201).send({
      status: 'pending_confirmation',
      confirmPath,
    });
  });

  app.get<{ Params: { token: string } }>('/api/public/newsletter/confirm/:token', async (request, reply) => {
    const [updated] = await db
      .update(newsletterSubscribers)
      .set({ status: 'confirmed', confirmedAt: new Date() })
      .where(eq(newsletterSubscribers.confirmToken, request.params.token))
      .returning();

    if (!updated) return reply.status(404).send({ error: 'Invalid confirmation token' });
    return { status: 'confirmed', email: updated.email };
  });

  app.get<{ Params: { token: string } }>('/api/public/newsletter/unsubscribe/:token', async (request, reply) => {
    const [updated] = await db
      .update(newsletterSubscribers)
      .set({ status: 'unsubscribed' })
      .where(eq(newsletterSubscribers.unsubscribeToken, request.params.token))
      .returning();

    if (!updated) return reply.status(404).send({ error: 'Invalid unsubscribe token' });
    return { status: 'unsubscribed', email: updated.email };
  });

  app.post<{ Params: { slug: string } }>('/api/public/exhibitions/:slug/unlock', async (request, reply) => {
    const body = request.body as { accessCode?: unknown } | null | undefined;
    const rawCode = typeof body?.accessCode === 'string' ? body.accessCode.trim() : '';
    if (!rawCode || rawCode.length > 120) {
      return reply.status(400).send({ error: 'Access code is required' });
    }

    const [exhibition] = await db
      .select()
      .from(exhibitions)
      .where(eq(exhibitions.slug, request.params.slug))
      .limit(1);

    if (!exhibition || exhibition.status !== 'published') {
      return reply.status(404).send({ error: 'Exhibition not found' });
    }

    if (exhibition.visibility !== 'password' || !exhibition.accessCodeHash) {
      return { ok: true };
    }

    if (!verifyExhibitionAccessCode(rawCode, exhibition.accessCodeHash)) {
      return reply.status(401).send({ error: 'Invalid access code' });
    }

    const cookieName = exhibitionAccessCookieName(exhibition.id);
    const token = createExhibitionAccessToken(exhibition.id, exhibition.accessCodeHash, config.SESSION_SECRET);
    reply.setCookie(cookieName, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.PUBLIC_URL.startsWith('https://'),
      maxAge: 60 * 60 * 24 * 7,
    });

    return { ok: true };
  });
}
