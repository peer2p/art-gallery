import { and, count, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  calculateSaleSplit,
  inboundExternalSaleSchema,
  resolveCommissionTerms,
} from '@art-gallery/shared';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import {
  artists,
  artworks,
  exhibitionArtistCalls,
  instanceSettings,
  sales,
} from '../db/schema.js';
import { dispatchOutboundWebhooks, verifyWebhookSignature } from '../webhooks.js';
import { DEFAULT_COMMERCE_SETTINGS } from './adminSales.js';

export function registerInboundWebhookRoutes(app: FastifyInstance, db: Database, config: AppConfig): void {
  // Inbound external shop webhook (WordPress / WooCommerce / Shopify / custom CMS)
  app.post('/api/webhooks/external-sale', async (request, reply) => {
    const [settingsRow] = await db.select().from(instanceSettings).where(eq(instanceSettings.id, 1)).limit(1);
    const commerceSettings = {
      ...DEFAULT_COMMERCE_SETTINGS,
      ...(settingsRow?.commerceSettings ?? {}),
    };

    const apiKeyHeader = typeof request.headers['x-api-key'] === 'string' ? request.headers['x-api-key'] : '';
    const sigHeader =
      typeof request.headers['x-artgallery-signature'] === 'string'
        ? request.headers['x-artgallery-signature']
        : undefined;
    const tsHeader =
      typeof request.headers['x-artgallery-timestamp'] === 'string'
        ? request.headers['x-artgallery-timestamp']
        : undefined;

    const rawBody = JSON.stringify(request.body ?? {});
    const validApiKey = Boolean(config.CMS_API_KEY && apiKeyHeader && apiKeyHeader === config.CMS_API_KEY);
    const validHmac = Boolean(
      commerceSettings.webhookSecret &&
        verifyWebhookSignature(commerceSettings.webhookSecret, tsHeader, rawBody, sigHeader),
    );

    if (!validApiKey && !validHmac) {
      return reply.status(401).send({ error: 'Invalid webhook signature or API key' });
    }

    const parsed = inboundExternalSaleSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }

    const input = parsed.data;

    // Idempotency check by externalOrderId
    const [existingSale] = await db
      .select()
      .from(sales)
      .where(eq(sales.externalOrderId, input.externalOrderId))
      .limit(1);

    if (existingSale) {
      return reply.status(200).send({ duplicate: true, sale: existingSale });
    }

    // Resolve artwork by ID, slug, or externalId
    let artwork;
    if (input.artworkId) {
      [artwork] = await db.select().from(artworks).where(eq(artworks.id, input.artworkId)).limit(1);
    } else if (input.artworkSlug) {
      [artwork] = await db.select().from(artworks).where(eq(artworks.slug, input.artworkSlug)).limit(1);
    } else if (input.artworkExternalId) {
      [artwork] = await db.select().from(artworks).where(eq(artworks.externalId, input.artworkExternalId)).limit(1);
    }

    if (!artwork) {
      return reply.status(404).send({ error: 'Artwork not found for external sale' });
    }

    const [artist] = await db.select().from(artists).where(eq(artists.id, artwork.artistId)).limit(1);
    if (!artist) {
      return reply.status(404).send({ error: 'Artist not found for artwork' });
    }

    let callCommissionBps: number | null = null;
    if (input.exhibitionId) {
      const [callRow] = await db
        .select({ commissionBpsOverride: exhibitionArtistCalls.commissionBpsOverride })
        .from(exhibitionArtistCalls)
        .where(
          and(
            eq(exhibitionArtistCalls.exhibitionId, input.exhibitionId),
            eq(exhibitionArtistCalls.artistId, artist.id),
          ),
        )
        .limit(1);
      callCommissionBps = callRow?.commissionBpsOverride ?? null;
    }

    const resolvedCommission = resolveCommissionTerms({
      callCommissionBps,
      artistCommissionBps: artist.defaultCommissionBps,
      instanceDefaultCommissionBps: commerceSettings.defaultCommissionBps,
      artistCommissionBase: artist.commissionBase,
      instanceDefaultCommissionBase: commerceSettings.defaultCommissionBase,
    });

    const taxRateBps = input.taxRateBps ?? commerceSettings.defaultTaxRateBps;
    const split = calculateSaleSplit({
      grossAmountCents: input.grossAmountCents,
      shippingCents: input.shippingCents,
      taxRateBps,
      paymentFeeCents: input.paymentFeeCents,
      commissionBps: resolvedCommission.commissionBps,
      commissionBase: resolvedCommission.commissionBase,
    });

    const soldAt = input.soldAt ? new Date(input.soldAt) : new Date();
    const yearPrefix = `${soldAt.getUTCFullYear()}-`;
    const [{ value }] = await db
      .select({ value: count() })
      .from(sales)
      .where(sql`${sales.saleNumber} LIKE ${`${yearPrefix}%`}`);
    const saleNumber = `${yearPrefix}${String(Number(value ?? 0) + 1).padStart(4, '0')}`;

    const [created] = await db
      .insert(sales)
      .values({
        saleNumber,
        channel: 'external',
        exhibitionId: input.exhibitionId ?? null,
        artworkId: artwork.id,
        artistId: artist.id,
        inquiryId: null,
        quantity: input.quantity,
        currency: input.currency || commerceSettings.defaultCurrency,
        grossAmountCents: split.grossAmountCents,
        netAmountCents: split.netAmountCents,
        shippingCents: split.shippingCents,
        taxRateBps: split.taxRateBps,
        taxAmountCents: split.taxAmountCents,
        paymentFeeCents: split.paymentFeeCents,
        commissionBpsApplied: split.commissionBps,
        commissionBaseApplied: split.commissionBase,
        galleryShareCents: split.galleryShareCents,
        artistShareCents: split.artistShareCents,
        buyerName: input.buyerName,
        buyerEmail: input.buyerEmail || null,
        buyerCountry: input.buyerCountry || null,
        paymentStatus: input.paymentStatus,
        artistPayoutStatus: 'unpaid',
        externalOrderId: input.externalOrderId,
        notes: input.notes,
        soldAt,
      })
      .returning();

    if (input.markArtworkSold && input.paymentStatus !== 'cancelled' && input.paymentStatus !== 'refunded') {
      const nextSoldCount = (artwork.editionSoldCount ?? 0) + input.quantity;
      const shouldMarkSold = nextSoldCount >= (artwork.editionSize ?? 1);
      await db
        .update(artworks)
        .set({
          editionSoldCount: nextSoldCount,
          ...(shouldMarkSold ? { saleStatus: 'sold' } : {}),
          updatedAt: new Date(),
        })
        .where(eq(artworks.id, artwork.id));
    }

    void dispatchOutboundWebhooks(db, 'sale.created', {
      saleId: created.id,
      saleNumber: created.saleNumber,
      channel: 'external',
      artworkId: artwork.id,
      artistId: artist.id,
      grossAmountCents: created.grossAmountCents,
      externalOrderId: created.externalOrderId,
    });

    return reply.status(201).send({ duplicate: false, sale: created });
  });
}
