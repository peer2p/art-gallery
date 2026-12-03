import { and, count, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  calculateSaleSplit,
  createStripeCheckoutSchema,
  formatCents,
  resolveCommissionTerms,
  type SupportedLocale,
} from '@art-gallery/shared';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import {
  analyticsEvents,
  artists,
  artworks,
  exhibitionArtistCalls,
  exhibitions,
  instanceSettings,
  sales,
} from '../db/schema.js';
import type { MailService } from '../mailer.js';
import { createStripeCheckoutSession, verifyStripeWebhookSignature } from '../stripe.js';
import { dispatchOutboundWebhooks } from '../webhooks.js';
import { DEFAULT_COMMERCE_SETTINGS } from './adminSales.js';
import { computeDailyVisitorHash } from './analytics.js';

export function registerStripeCheckoutRoutes(
  app: FastifyInstance,
  db: Database,
  config: AppConfig,
  mailer?: MailService,
  fetchImpl: typeof fetch = fetch,
): void {
  // Public endpoint to initiate Stripe Direct Checkout with soft-reservation & legal consent validation
  app.post('/api/public/checkout/stripe', async (request, reply) => {
    const parsed = createStripeCheckoutSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }

    const input = parsed.data;
    const [settingsRow] = await db.select().from(instanceSettings).where(eq(instanceSettings.id, 1)).limit(1);
    const commerce = {
      ...DEFAULT_COMMERCE_SETTINGS,
      ...(settingsRow?.commerceSettings ?? {}),
    };

    if (!commerce.stripeEnabled || !commerce.stripeSecretKey) {
      return reply.status(503).send({ error: 'Stripe Checkout is not enabled' });
    }

    const [exhibition] = await db
      .select()
      .from(exhibitions)
      .where(eq(exhibitions.id, input.exhibitionId))
      .limit(1);
    if (!exhibition || exhibition.status !== 'published') {
      return reply.status(404).send({ error: 'Exhibition not found' });
    }
    if (exhibition.commerceMode !== 'direct_stripe' && exhibition.commerceMode !== 'mixed') {
      return reply.status(400).send({ error: 'Direct checkout is not enabled for this exhibition' });
    }

    const [artwork] = await db.select().from(artworks).where(eq(artworks.id, input.artworkId)).limit(1);
    if (!artwork) return reply.status(404).send({ error: 'Artwork not found' });
    if (artwork.saleStatus !== 'for_sale' || !artwork.directBuyEnabled || !artwork.priceCents || artwork.priceCents <= 0) {
      return reply.status(400).send({ error: 'Artwork is not available for direct checkout' });
    }

    const editionSize = artwork.editionSize ?? 1;
    const soldCount = artwork.editionSoldCount ?? 0;
    const remaining = Math.max(0, editionSize - soldCount);
    if (input.quantity > remaining) {
      return reply.status(409).send({ error: 'Requested quantity exceeds available stock' });
    }

    const now = Date.now();
    const isUniqueOrLastUnit = remaining <= 1;
    if (
      isUniqueOrLastUnit &&
      artwork.softReservedUntil &&
      new Date(artwork.softReservedUntil).getTime() > now
    ) {
      return reply.status(409).send({ error: 'Artwork is currently reserved in another active checkout' });
    }

    const shippingCents = artwork.shippingCostCents ?? commerce.defaultShippingCents ?? 0;
    const reservationMinutes = Math.max(5, Math.min(120, commerce.reservationMinutes ?? 20));
    const reservedUntil = new Date(now + reservationMinutes * 60 * 1000);
    // Stripe requires expires_at to be at least 30 minutes from now
    const stripeExpiresAtUnix = Math.floor(now / 1000) + Math.max(30, reservationMinutes) * 60;

    const baseUrl = config.PUBLIC_URL.replace(/\/+$/, '');
    const successUrl = `${baseUrl}/${encodeURIComponent(exhibition.slug)}?checkout=success&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${baseUrl}/${encodeURIComponent(exhibition.slug)}?checkout=cancelled`;

    const session = await createStripeCheckoutSession(
      commerce.stripeSecretKey,
      {
        artworkTitle: artwork.title,
        artworkDescription: artwork.medium ?? undefined,
        unitPriceCents: artwork.priceCents,
        shippingCents,
        quantity: input.quantity,
        currency: artwork.currency || commerce.defaultCurrency,
        successUrl,
        cancelUrl,
        customerEmail: input.buyerEmail || null,
        expiresAtUnix: stripeExpiresAtUnix,
        locale: input.locale,
        metadata: {
          artworkId: artwork.id,
          exhibitionId: exhibition.id,
          quantity: String(input.quantity),
          shippingCents: String(shippingCents),
          locale: input.locale,
        },
      },
      fetchImpl,
    );

    if (isUniqueOrLastUnit) {
      await db
        .update(artworks)
        .set({
          softReservedUntil: reservedUntil,
          softReservedSessionId: session.id,
          updatedAt: new Date(),
        })
        .where(eq(artworks.id, artwork.id));
    }

    // Best-effort privacy-first analytics event
    try {
      const visitorDailyHash = computeDailyVisitorHash(
        request.ip || 'unknown',
        String(request.headers['user-agent'] ?? ''),
        config.SESSION_SECRET,
      );
      await db.insert(analyticsEvents).values({
        eventType: 'checkout_start',
        exhibitionId: exhibition.id,
        artworkId: artwork.id,
        artistId: artwork.artistId,
        visitorDailyHash,
      });
    } catch {
      // Non-critical telemetry
    }

    return reply.status(201).send({
      sessionId: session.id,
      checkoutUrl: session.url,
      reservedUntil: reservedUntil.toISOString(),
    });
  });

  // Stripe Webhook Endpoint (checkout.session.completed & checkout.session.expired)
  app.post('/api/webhooks/stripe', async (request, reply) => {
    const [settingsRow] = await db.select().from(instanceSettings).where(eq(instanceSettings.id, 1)).limit(1);
    const commerce = {
      ...DEFAULT_COMMERCE_SETTINGS,
      ...(settingsRow?.commerceSettings ?? {}),
    };

    const sigHeader =
      typeof request.headers['stripe-signature'] === 'string'
        ? request.headers['stripe-signature']
        : undefined;
    const rawBody =
      typeof request.body === 'string' ? request.body : JSON.stringify(request.body ?? {});

    if (
      !commerce.stripeWebhookSecret ||
      !verifyStripeWebhookSignature(rawBody, sigHeader, commerce.stripeWebhookSecret)
    ) {
      return reply.status(401).send({ error: 'Invalid Stripe webhook signature' });
    }

    const event = (typeof request.body === 'string' ? JSON.parse(request.body) : request.body) as {
      type?: string;
      data?: {
        object?: {
          id?: string;
          amount_total?: number;
          currency?: string;
          customer_details?: { name?: string; email?: string; address?: { country?: string } };
          metadata?: Record<string, string>;
        };
      };
    };

    const sessionObj = event.data?.object;
    if (!sessionObj?.id) {
      return reply.status(200).send({ received: true });
    }

    if (event.type === 'checkout.session.expired') {
      const artworkId = sessionObj.metadata?.artworkId;
      if (artworkId) {
        await db
          .update(artworks)
          .set({
            softReservedUntil: null,
            softReservedSessionId: null,
            updatedAt: new Date(),
          })
          .where(and(eq(artworks.id, artworkId), eq(artworks.softReservedSessionId, sessionObj.id)));
      }
      return reply.status(200).send({ received: true, released: true });
    }

    if (event.type !== 'checkout.session.completed') {
      return reply.status(200).send({ received: true });
    }

    // Idempotency check
    const [existingSale] = await db
      .select()
      .from(sales)
      .where(eq(sales.externalOrderId, sessionObj.id))
      .limit(1);
    if (existingSale) {
      return reply.status(200).send({ received: true, duplicate: true, saleId: existingSale.id });
    }

    const artworkId = sessionObj.metadata?.artworkId;
    const exhibitionId = sessionObj.metadata?.exhibitionId || null;
    const quantity = Math.max(1, Number(sessionObj.metadata?.quantity ?? 1) || 1);
    const shippingCents = Math.max(0, Number(sessionObj.metadata?.shippingCents ?? 0) || 0);
    const locale: SupportedLocale = sessionObj.metadata?.locale === 'de' ? 'de' : 'en';

    if (!artworkId) {
      return reply.status(400).send({ error: 'Missing artworkId metadata on Stripe session' });
    }

    const [artwork] = await db.select().from(artworks).where(eq(artworks.id, artworkId)).limit(1);
    if (!artwork) return reply.status(404).send({ error: 'Artwork not found' });

    const [artist] = await db.select().from(artists).where(eq(artists.id, artwork.artistId)).limit(1);
    if (!artist) return reply.status(404).send({ error: 'Artist not found' });

    let callCommissionBps: number | null = null;
    if (exhibitionId) {
      const [callRow] = await db
        .select({ commissionBpsOverride: exhibitionArtistCalls.commissionBpsOverride })
        .from(exhibitionArtistCalls)
        .where(
          and(
            eq(exhibitionArtistCalls.exhibitionId, exhibitionId),
            eq(exhibitionArtistCalls.artistId, artist.id),
          ),
        )
        .limit(1);
      callCommissionBps = callRow?.commissionBpsOverride ?? null;
    }

    const resolvedCommission = resolveCommissionTerms({
      callCommissionBps,
      artistCommissionBps: artist.defaultCommissionBps,
      instanceDefaultCommissionBps: commerce.defaultCommissionBps,
      artistCommissionBase: artist.commissionBase,
      instanceDefaultCommissionBase: commerce.defaultCommissionBase,
    });

    const totalChargedCents = sessionObj.amount_total ?? (artwork.priceCents ?? 0) * quantity + shippingCents;
    const grossArtworkCents = Math.max(0, totalChargedCents - shippingCents);

    const split = calculateSaleSplit({
      grossAmountCents: grossArtworkCents,
      shippingCents,
      taxRateBps: commerce.defaultTaxRateBps,
      paymentFeeCents: 0,
      commissionBps: resolvedCommission.commissionBps,
      commissionBase: resolvedCommission.commissionBase,
    });

    const soldAt = new Date();
    const yearPrefix = `${soldAt.getUTCFullYear()}-`;
    const [{ value }] = await db
      .select({ value: count() })
      .from(sales)
      .where(sql`${sales.saleNumber} LIKE ${`${yearPrefix}%`}`);
    const saleNumber = `${yearPrefix}${String(Number(value ?? 0) + 1).padStart(4, '0')}`;

    const buyerName = sessionObj.customer_details?.name?.trim() || 'Stripe Buyer';
    const buyerEmail = sessionObj.customer_details?.email?.trim() || null;
    const buyerCountry = sessionObj.customer_details?.address?.country?.trim() || null;
    const currency = (sessionObj.currency || artwork.currency || commerce.defaultCurrency).toUpperCase();

    const [created] = await db
      .insert(sales)
      .values({
        saleNumber,
        channel: 'direct_stripe',
        exhibitionId,
        artworkId: artwork.id,
        artistId: artist.id,
        inquiryId: null,
        quantity,
        currency,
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
        buyerName,
        buyerEmail,
        buyerCountry,
        paymentStatus: 'paid',
        artistPayoutStatus: 'unpaid',
        externalOrderId: sessionObj.id,
        notes: 'Stripe Direct Checkout',
        soldAt,
      })
      .returning();

    const nextSoldCount = (artwork.editionSoldCount ?? 0) + quantity;
    const shouldMarkSold = nextSoldCount >= (artwork.editionSize ?? 1);
    await db
      .update(artworks)
      .set({
        editionSoldCount: nextSoldCount,
        ...(shouldMarkSold ? { saleStatus: 'sold' } : {}),
        softReservedUntil: null,
        softReservedSessionId: null,
        updatedAt: new Date(),
      })
      .where(eq(artworks.id, artwork.id));

    // Best-effort checkout_complete analytics event
    try {
      await db.insert(analyticsEvents).values({
        eventType: 'checkout_complete',
        exhibitionId,
        artworkId: artwork.id,
        artistId: artist.id,
        visitorDailyHash: `stripe:${sessionObj.id.slice(-16)}`,
      });
    } catch {
      // Non-critical
    }

    void dispatchOutboundWebhooks(db, 'sale.created', {
      saleId: created.id,
      saleNumber: created.saleNumber,
      channel: 'direct_stripe',
      artworkId: artwork.id,
      artistId: artist.id,
      grossAmountCents: created.grossAmountCents,
      externalOrderId: sessionObj.id,
    });

    if (mailer && buyerEmail) {
      try {
        await mailer.sendTemplatedEmail({
          templateKey: 'order_confirmation',
          locale,
          to: buyerEmail,
          variables: {
            buyerName,
            saleNumber: created.saleNumber,
            artworkTitle: artwork.title,
            artistName: artist.name,
            totalFormatted: formatCents(split.grossAmountCents + split.shippingCents, currency, locale),
          },
        });
      } catch {
        // Never fail Stripe webhook acknowledgment on SMTP hiccup
      }
    }

    return reply.status(200).send({ received: true, saleId: created.id, saleNumber: created.saleNumber });
  });
}
