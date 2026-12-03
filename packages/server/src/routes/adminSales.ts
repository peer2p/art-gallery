import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  buildCsvDocument,
  calculateSaleSplit,
  commerceSettingsSchema,
  createSaleSchema,
  createTranslator,
  resolveCommissionTerms,
  resolveLocale,
  updateSaleSchema,
  uuidSchema,
  type CommerceSettings,
  type SupportedLocale,
} from '@art-gallery/shared';
import { requireAdmin } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import {
  artists,
  artworks,
  exhibitionArtistCalls,
  exhibitions,
  inquiries,
  instanceSettings,
  sales,
} from '../db/schema.js';
import { dispatchOutboundWebhooks } from '../webhooks.js';

export const DEFAULT_COMMERCE_SETTINGS: CommerceSettings = {
  defaultCurrency: 'EUR',
  defaultTaxRateBps: 700,
  defaultCommissionBps: 3000,
  defaultCommissionBase: 'net_after_tax',
  termsUrl: null,
  withdrawalPolicyUrl: null,
  defaultPurchaseTerms: {
    termsDe: '',
    termsEn: '',
    shippingNoteDe: '',
    shippingNoteEn: '',
    pickupInfoDe: '',
    pickupInfoEn: '',
  },
  outboundWebhookUrls: [],
  webhookSecret: '',
  utmSource: 'art-gallery',
  utmMedium: '3d-exhibition',
  stripeEnabled: false,
  stripeSecretKey: '',
  stripeWebhookSecret: '',
  defaultShippingCents: 0,
  reservationMinutes: 20,
};

async function getEffectiveCommerceSettings(db: Database): Promise<CommerceSettings> {
  const [row] = await db.select().from(instanceSettings).where(eq(instanceSettings.id, 1)).limit(1);
  if (!row?.commerceSettings) return DEFAULT_COMMERCE_SETTINGS;
  return {
    ...DEFAULT_COMMERCE_SETTINGS,
    ...row.commerceSettings,
    defaultPurchaseTerms: {
      ...DEFAULT_COMMERCE_SETTINGS.defaultPurchaseTerms,
      ...(row.commerceSettings.defaultPurchaseTerms ?? {}),
    },
  };
}

async function generateSaleNumber(db: Database, soldAt: Date): Promise<string> {
  const year = soldAt.getUTCFullYear();
  const prefix = `${year}-`;
  const [{ value }] = await db
    .select({ value: count() })
    .from(sales)
    .where(sql`${sales.saleNumber} LIKE ${`${prefix}%`}`);
  const seq = Number(value ?? 0) + 1;
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

export interface EnrichedSaleRow {
  id: string;
  saleNumber: string;
  channel: string;
  exhibitionId: string | null;
  exhibitionTitle: string | null;
  artworkId: string;
  artworkTitle: string;
  artistId: string;
  artistName: string;
  inquiryId: string | null;
  quantity: number;
  currency: string;
  grossAmountCents: number;
  netAmountCents: number;
  shippingCents: number;
  taxRateBps: number;
  taxAmountCents: number;
  paymentFeeCents: number;
  commissionBpsApplied: number;
  commissionBaseApplied: string;
  galleryShareCents: number;
  artistShareCents: number;
  buyerName: string;
  buyerEmail: string | null;
  buyerCountry: string | null;
  paymentStatus: string;
  artistPayoutStatus: string;
  artistPaidAt: Date | null;
  artistPayoutReference: string | null;
  externalOrderId: string | null;
  notes: string;
  soldAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

async function loadFilteredSales(
  db: Database,
  query: {
    channel?: string;
    paymentStatus?: string;
    artistPayoutStatus?: string;
    artistId?: string;
    exhibitionId?: string;
  },
): Promise<EnrichedSaleRow[]> {
  const conditions = [];
  if (query.channel && ['inquiry', 'direct_stripe', 'external', 'offline'].includes(query.channel)) {
    conditions.push(eq(sales.channel, query.channel as 'inquiry' | 'direct_stripe' | 'external' | 'offline'));
  }
  if (query.paymentStatus && ['pending', 'paid', 'refunded', 'cancelled'].includes(query.paymentStatus)) {
    conditions.push(eq(sales.paymentStatus, query.paymentStatus as 'pending' | 'paid' | 'refunded' | 'cancelled'));
  }
  if (query.artistPayoutStatus && ['unpaid', 'scheduled', 'paid'].includes(query.artistPayoutStatus)) {
    conditions.push(eq(sales.artistPayoutStatus, query.artistPayoutStatus as 'unpaid' | 'scheduled' | 'paid'));
  }
  if (query.artistId && uuidSchema.safeParse(query.artistId).success) {
    conditions.push(eq(sales.artistId, query.artistId));
  }
  if (query.exhibitionId && uuidSchema.safeParse(query.exhibitionId).success) {
    conditions.push(eq(sales.exhibitionId, query.exhibitionId));
  }

  const rows = await (conditions.length > 0
    ? db
        .select()
        .from(sales)
        .where(and(...conditions))
    : db.select().from(sales)
  ).orderBy(desc(sales.soldAt), desc(sales.createdAt));

  if (rows.length === 0) return [];

  const artworkIds = [...new Set(rows.map((r) => r.artworkId))];
  const artistIds = [...new Set(rows.map((r) => r.artistId))];
  const exhibitionIds = [...new Set(rows.map((r) => r.exhibitionId).filter((id): id is string => Boolean(id)))];

  const [artworkRows, artistRows, exhibitionRows] = await Promise.all([
    db.select({ id: artworks.id, title: artworks.title }).from(artworks).where(inArray(artworks.id, artworkIds)),
    db.select({ id: artists.id, name: artists.name }).from(artists).where(inArray(artists.id, artistIds)),
    exhibitionIds.length > 0
      ? db.select({ id: exhibitions.id, title: exhibitions.title }).from(exhibitions).where(inArray(exhibitions.id, exhibitionIds))
      : Promise.resolve([]),
  ]);

  const artworkTitleById = new Map(artworkRows.map((a) => [a.id, a.title]));
  const artistNameById = new Map(artistRows.map((a) => [a.id, a.name]));
  const exhibitionTitleById = new Map(exhibitionRows.map((e) => [e.id, e.title]));

  return rows.map((row) => ({
    ...row,
    artworkTitle: artworkTitleById.get(row.artworkId) ?? '',
    artistName: artistNameById.get(row.artistId) ?? '',
    exhibitionTitle: row.exhibitionId ? (exhibitionTitleById.get(row.exhibitionId) ?? null) : null,
  }));
}

export function registerAdminSalesRoutes(app: FastifyInstance, db: Database, config: AppConfig): void {
  const preHandler = requireAdmin(config, db);

  // --- Commerce Settings ---
  app.get('/api/admin/commerce/settings', { preHandler }, async () => {
    const settings = await getEffectiveCommerceSettings(db);
    return {
      ...settings,
      stripeSecretKey: '',
      stripeWebhookSecret: '',
      hasStripeSecretKey: Boolean(settings.stripeSecretKey),
      hasStripeWebhookSecret: Boolean(settings.stripeWebhookSecret),
    };
  });

  app.put('/api/admin/commerce/settings', { preHandler }, async (request, reply) => {
    const parsed = commerceSettingsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }
    const current = await getEffectiveCommerceSettings(db);
    const normalized: CommerceSettings = {
      ...parsed.data,
      termsUrl: parsed.data.termsUrl || null,
      withdrawalPolicyUrl: parsed.data.withdrawalPolicyUrl || null,
      stripeSecretKey: parsed.data.stripeSecretKey?.trim() || current.stripeSecretKey || '',
      stripeWebhookSecret: parsed.data.stripeWebhookSecret?.trim() || current.stripeWebhookSecret || '',
    };

    const [existing] = await db.select({ id: instanceSettings.id }).from(instanceSettings).where(eq(instanceSettings.id, 1)).limit(1);
    if (!existing) {
      await db.insert(instanceSettings).values({ id: 1, commerceSettings: normalized });
    } else {
      await db
        .update(instanceSettings)
        .set({ commerceSettings: normalized, updatedAt: new Date() })
        .where(eq(instanceSettings.id, 1));
    }

    return {
      ...normalized,
      stripeSecretKey: '',
      stripeWebhookSecret: '',
      hasStripeSecretKey: Boolean(normalized.stripeSecretKey),
      hasStripeWebhookSecret: Boolean(normalized.stripeWebhookSecret),
    };
  });

  // --- Sales Ledger ---
  app.get('/api/admin/sales', { preHandler }, async (request) => {
    const query = (request.query ?? {}) as {
      channel?: string;
      paymentStatus?: string;
      artistPayoutStatus?: string;
      artistId?: string;
      exhibitionId?: string;
    };

    const items = await loadFilteredSales(db, query);
    const active = items.filter((s) => s.paymentStatus !== 'cancelled' && s.paymentStatus !== 'refunded');

    const summary = {
      totalCount: active.length,
      totalGrossCents: active.reduce((sum, s) => sum + s.grossAmountCents, 0),
      totalNetCents: active.reduce((sum, s) => sum + s.netAmountCents, 0),
      totalTaxCents: active.reduce((sum, s) => sum + s.taxAmountCents, 0),
      totalGalleryShareCents: active.reduce((sum, s) => sum + s.galleryShareCents, 0),
      totalArtistShareCents: active.reduce((sum, s) => sum + s.artistShareCents, 0),
      unpaidArtistShareCents: active
        .filter((s) => s.artistPayoutStatus !== 'paid')
        .reduce((sum, s) => sum + s.artistShareCents, 0),
      currency: active[0]?.currency ?? 'EUR',
    };

    return { items, summary };
  });

  app.post('/api/admin/sales', { preHandler }, async (request, reply) => {
    const parsed = createSaleSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }

    const input = parsed.data;
    const [artwork] = await db.select().from(artworks).where(eq(artworks.id, input.artworkId)).limit(1);
    if (!artwork) return reply.status(404).send({ error: 'Artwork not found' });

    const [artist] = await db.select().from(artists).where(eq(artists.id, artwork.artistId)).limit(1);
    if (!artist) return reply.status(404).send({ error: 'Artist not found for artwork' });

    const settings = await getEffectiveCommerceSettings(db);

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
      instanceDefaultCommissionBps: settings.defaultCommissionBps,
      artistCommissionBase: artist.commissionBase,
      instanceDefaultCommissionBase: settings.defaultCommissionBase,
    });

    const commissionBps = input.commissionBpsOverride ?? resolvedCommission.commissionBps;
    const commissionBase = input.commissionBaseOverride ?? resolvedCommission.commissionBase;
    const taxRateBps = input.taxRateBps ?? settings.defaultTaxRateBps;

    const split = calculateSaleSplit({
      grossAmountCents: input.grossAmountCents,
      shippingCents: input.shippingCents,
      taxRateBps,
      paymentFeeCents: input.paymentFeeCents,
      commissionBps,
      commissionBase,
    });

    const soldAt = input.soldAt ? new Date(input.soldAt) : new Date();
    const saleNumber = await generateSaleNumber(db, soldAt);

    const [created] = await db
      .insert(sales)
      .values({
        saleNumber,
        channel: input.channel,
        exhibitionId: input.exhibitionId ?? null,
        artworkId: artwork.id,
        artistId: artist.id,
        inquiryId: input.inquiryId ?? null,
        quantity: input.quantity,
        currency: input.currency || settings.defaultCurrency,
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
        artistPayoutStatus: input.artistPayoutStatus,
        artistPaidAt: input.artistPayoutStatus === 'paid' ? new Date() : null,
        artistPayoutReference: input.artistPayoutReference || null,
        externalOrderId: input.externalOrderId || null,
        notes: input.notes,
        soldAt,
      })
      .returning();

    if (input.inquiryId) {
      await db
        .update(inquiries)
        .set({ status: 'won', offeredPriceCents: split.grossAmountCents, updatedAt: new Date() })
        .where(eq(inquiries.id, input.inquiryId));
    }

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
      channel: created.channel,
      artworkId: artwork.id,
      artistId: artist.id,
      grossAmountCents: created.grossAmountCents,
    });

    return reply.status(201).send({
      ...created,
      artworkTitle: artwork.title,
      artistName: artist.name,
      exhibitionTitle: null,
    });
  });

  app.patch<{ Params: { id: string } }>('/api/admin/sales/:id', { preHandler }, async (request, reply) => {
    if (!uuidSchema.safeParse(request.params.id).success) {
      return reply.status(404).send({ error: 'Sale not found' });
    }
    const parsed = updateSaleSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Validation failed', details: parsed.error.flatten() });
    }

    const { artistPaidAt, ...rest } = parsed.data;
    const updateValues: Record<string, unknown> = {
      ...rest,
      updatedAt: new Date(),
    };
    if (artistPaidAt !== undefined) {
      updateValues.artistPaidAt = artistPaidAt ? new Date(artistPaidAt) : null;
    } else if (rest.artistPayoutStatus === 'paid') {
      updateValues.artistPaidAt = new Date();
    } else if (rest.artistPayoutStatus === 'unpaid') {
      updateValues.artistPaidAt = null;
    }

    const [updated] = await db
      .update(sales)
      .set(updateValues)
      .where(eq(sales.id, request.params.id))
      .returning();

    if (!updated) return reply.status(404).send({ error: 'Sale not found' });

    void dispatchOutboundWebhooks(db, 'sale.updated', {
      saleId: updated.id,
      saleNumber: updated.saleNumber,
      paymentStatus: updated.paymentStatus,
      artistPayoutStatus: updated.artistPayoutStatus,
    });

    return updated;
  });

  // --- Accountant CSV Export ---
  app.get('/api/admin/sales/export.csv', { preHandler }, async (request, reply) => {
    const query = (request.query ?? {}) as {
      locale?: string;
      delimiter?: string;
      channel?: string;
      paymentStatus?: string;
      artistPayoutStatus?: string;
      artistId?: string;
      exhibitionId?: string;
    };

    const locale: SupportedLocale =
      query.locale === 'de' || query.locale === 'en'
        ? query.locale
        : resolveLocale(request.headers['accept-language']);
    const t = createTranslator(locale);
    const delimiter = query.delimiter === ',' || query.delimiter === ';' ? query.delimiter : locale === 'de' ? ';' : ',';

    const items = await loadFilteredSales(db, query);
    const centsToDecimal = (cents: number) => (cents / 100).toFixed(2);

    const headers = [
      t('csv.sales.saleNumber'),
      t('csv.sales.soldAt'),
      t('csv.sales.channel'),
      t('csv.sales.exhibition'),
      t('csv.sales.artwork'),
      t('csv.sales.artist'),
      t('csv.sales.quantity'),
      t('csv.sales.currency'),
      t('csv.sales.grossAmount'),
      t('csv.sales.netAmount'),
      t('csv.sales.taxRatePct'),
      t('csv.sales.taxAmount'),
      t('csv.sales.shipping'),
      t('csv.sales.paymentFee'),
      t('csv.sales.commissionPct'),
      t('csv.sales.commissionBase'),
      t('csv.sales.galleryShare'),
      t('csv.sales.artistShare'),
      t('csv.sales.buyerName'),
      t('csv.sales.buyerEmail'),
      t('csv.sales.paymentStatus'),
      t('csv.sales.artistPayoutStatus'),
      t('csv.sales.artistPaidAt'),
      t('csv.sales.artistPayoutReference'),
      t('csv.sales.externalOrderId'),
      t('csv.sales.notes'),
    ];

    const rows = items.map((s) => [
      s.saleNumber,
      s.soldAt instanceof Date ? s.soldAt.toISOString().slice(0, 10) : String(s.soldAt).slice(0, 10),
      t(`saleChannel.${s.channel}` as Parameters<typeof t>[0]),
      s.exhibitionTitle ?? '',
      s.artworkTitle,
      s.artistName,
      s.quantity,
      s.currency,
      centsToDecimal(s.grossAmountCents),
      centsToDecimal(s.netAmountCents),
      (s.taxRateBps / 100).toFixed(2),
      centsToDecimal(s.taxAmountCents),
      centsToDecimal(s.shippingCents),
      centsToDecimal(s.paymentFeeCents),
      (s.commissionBpsApplied / 100).toFixed(2),
      t(`commissionBase.${s.commissionBaseApplied}` as Parameters<typeof t>[0]),
      centsToDecimal(s.galleryShareCents),
      centsToDecimal(s.artistShareCents),
      s.buyerName,
      s.buyerEmail ?? '',
      t(`salePaymentStatus.${s.paymentStatus}` as Parameters<typeof t>[0]),
      t(`artistPayoutStatus.${s.artistPayoutStatus}` as Parameters<typeof t>[0]),
      s.artistPaidAt ? (s.artistPaidAt instanceof Date ? s.artistPaidAt.toISOString().slice(0, 10) : String(s.artistPaidAt).slice(0, 10)) : '',
      s.artistPayoutReference ?? '',
      s.externalOrderId ?? '',
      s.notes,
    ]);

    const csv = buildCsvDocument(headers, rows, delimiter);
    const dateStamp = new Date().toISOString().slice(0, 10);

    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="sales-${dateStamp}.csv"`)
      .send(csv);
  });
}
