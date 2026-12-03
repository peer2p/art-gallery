import crypto from 'node:crypto';
import { and, eq, gte, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  computeConversionRate,
  extractReferrerDomain,
  trackAnalyticsEventSchema,
  uuidSchema,
} from '@art-gallery/shared';
import { requireAdmin } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import {
  analyticsEvents,
  artists,
  artworks,
  exhibitions,
  inquiries,
  sales,
} from '../db/schema.js';

/**
 * Generates a cookie-free, privacy-preserving daily visitor hash (rotates automatically every UTC day).
 */
export function computeDailyVisitorHash(ip: string, userAgent: string, secret: string, now = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  return crypto
    .createHmac('sha256', secret)
    .update(`${day}|${ip}|${userAgent}`)
    .digest('hex')
    .slice(0, 32);
}

export function registerAnalyticsRoutes(app: FastifyInstance, db: Database, config: AppConfig): void {
  const adminGuard = requireAdmin(config, db);

  // Public cookie-free telemetry ingestion endpoint
  app.post('/api/public/analytics/event', async (request, reply) => {
    const parsed = trackAnalyticsEventSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid analytics event', details: parsed.error.flatten() });
    }

    const input = parsed.data;
    let artistId: string | null = null;
    if (input.artworkId) {
      const [art] = await db
        .select({ artistId: artworks.artistId })
        .from(artworks)
        .where(eq(artworks.id, input.artworkId))
        .limit(1);
      artistId = art?.artistId ?? null;
    }

    const userAgent = String(request.headers['user-agent'] ?? '');
    const visitorDailyHash = computeDailyVisitorHash(request.ip || 'unknown', userAgent, config.SESSION_SECRET);
    const referrerDomain =
      input.referrerDomain ?? extractReferrerDomain(String(request.headers.referer ?? ''));

    await db.insert(analyticsEvents).values({
      eventType: input.eventType,
      exhibitionId: input.exhibitionId ?? null,
      artworkId: input.artworkId ?? null,
      artistId,
      visitorDailyHash,
      durationSec: input.durationSec ?? null,
      referrerDomain,
    });

    return reply.status(201).send({ ok: true });
  });

  // Backoffice unified dashboard (Visitors + Opportunities + Finances)
  app.get('/api/admin/dashboard', { preHandler: adminGuard }, async (request) => {
    const query = (request.query ?? {}) as {
      days?: string;
      exhibitionId?: string;
    };

    const daysNum = query.days === 'all' ? null : Math.max(1, Math.min(3650, Number(query.days ?? 30) || 30));
    const since = daysNum ? new Date(Date.now() - daysNum * 24 * 60 * 60 * 1000) : null;
    const exhibitionId = query.exhibitionId && uuidSchema.safeParse(query.exhibitionId).success ? query.exhibitionId : null;

    const eventConds = [];
    if (since) eventConds.push(gte(analyticsEvents.createdAt, since));
    if (exhibitionId) eventConds.push(eq(analyticsEvents.exhibitionId, exhibitionId));

    const inquiryConds = [];
    if (since) inquiryConds.push(gte(inquiries.createdAt, since));
    if (exhibitionId) inquiryConds.push(eq(inquiries.exhibitionId, exhibitionId));

    const saleConds = [];
    if (since) saleConds.push(gte(sales.soldAt, since));
    if (exhibitionId) saleConds.push(eq(sales.exhibitionId, exhibitionId));

    const [eventRows, inquiryRows, saleRows, allArtworks, allExhibitions, allArtists] = await Promise.all([
      eventConds.length > 0
        ? db.select().from(analyticsEvents).where(and(...eventConds))
        : db.select().from(analyticsEvents),
      inquiryConds.length > 0
        ? db.select().from(inquiries).where(and(...inquiryConds))
        : db.select().from(inquiries),
      saleConds.length > 0
        ? db.select().from(sales).where(and(...saleConds))
        : db.select().from(sales),
      db
        .select({
          id: artworks.id,
          title: artworks.title,
          artistId: artworks.artistId,
          priceCents: artworks.priceCents,
          likesCount: artworks.likesCount,
        })
        .from(artworks),
      db.select({ id: exhibitions.id, title: exhibitions.title, slug: exhibitions.slug }).from(exhibitions),
      db.select({ id: artists.id, name: artists.name }).from(artists),
    ]);

    const artworkById = new Map(allArtworks.map((a) => [a.id, a]));
    const artistNameById = new Map(allArtists.map((a) => [a.id, a.name]));
    const exhibitionById = new Map(allExhibitions.map((e) => [e.id, e]));

    // 1. Visitor & Engagement telemetry
    const uniqueHashes = new Set<string>();
    let exhibitionViews = 0;
    let artworkInspects = 0;
    let externalBuyClicks = 0;
    let inquiryStarts = 0;
    let inquirySubmits = 0;

    const artworkInspectCounts = new Map<string, number>();
    const exhibitionViewCounts = new Map<string, number>();
    const exhibitionVisitorSets = new Map<string, Set<string>>();

    for (const ev of eventRows) {
      uniqueHashes.add(ev.visitorDailyHash);
      if (ev.eventType === 'exhibition_view') {
        exhibitionViews += 1;
        if (ev.exhibitionId) {
          exhibitionViewCounts.set(ev.exhibitionId, (exhibitionViewCounts.get(ev.exhibitionId) ?? 0) + 1);
          if (!exhibitionVisitorSets.has(ev.exhibitionId)) exhibitionVisitorSets.set(ev.exhibitionId, new Set());
          exhibitionVisitorSets.get(ev.exhibitionId)!.add(ev.visitorDailyHash);
        }
      } else if (ev.eventType === 'artwork_inspect') {
        artworkInspects += 1;
        if (ev.artworkId) {
          artworkInspectCounts.set(ev.artworkId, (artworkInspectCounts.get(ev.artworkId) ?? 0) + 1);
        }
      } else if (ev.eventType === 'external_buy_click') {
        externalBuyClicks += 1;
      } else if (ev.eventType === 'inquiry_start') {
        inquiryStarts += 1;
      } else if (ev.eventType === 'inquiry_submit') {
        inquirySubmits += 1;
      }
    }

    const artworkInquiryCounts = new Map<string, number>();
    const exhibitionInquiryCounts = new Map<string, number>();
    for (const inq of inquiryRows) {
      if (inq.status === 'spam') continue;
      artworkInquiryCounts.set(inq.artworkId, (artworkInquiryCounts.get(inq.artworkId) ?? 0) + 1);
      exhibitionInquiryCounts.set(inq.exhibitionId, (exhibitionInquiryCounts.get(inq.exhibitionId) ?? 0) + 1);
    }

    const topArtworks = [...new Set([...artworkInspectCounts.keys(), ...artworkInquiryCounts.keys()])]
      .map((artId) => {
        const art = artworkById.get(artId);
        return {
          artworkId: artId,
          title: art?.title ?? '',
          artistName: art ? (artistNameById.get(art.artistId) ?? '') : '',
          inspects: artworkInspectCounts.get(artId) ?? 0,
          likes: art?.likesCount ?? 0,
          inquiries: artworkInquiryCounts.get(artId) ?? 0,
        };
      })
      .sort((a, b) => b.inspects - a.inspects || b.inquiries - a.inquiries || b.likes - a.likes)
      .slice(0, 10);

    const topExhibitions = [...new Set([...exhibitionViewCounts.keys(), ...exhibitionInquiryCounts.keys()])]
      .map((exId) => {
        const ex = exhibitionById.get(exId);
        return {
          exhibitionId: exId,
          title: ex?.title ?? '',
          slug: ex?.slug ?? '',
          views: exhibitionViewCounts.get(exId) ?? 0,
          uniqueVisitors: exhibitionVisitorSets.get(exId)?.size ?? 0,
          inquiries: exhibitionInquiryCounts.get(exId) ?? 0,
        };
      })
      .sort((a, b) => b.views - a.views || b.inquiries - a.inquiries)
      .slice(0, 10);

    // 2. Opportunities Pipeline
    const now = Date.now();
    const byStatus: Record<string, number> = {};
    let totalOpen = 0;
    let pipelineValueCents = 0;
    let overdueReservations = 0;
    const openStatuses = new Set(['new', 'contacted', 'replied', 'reserved']);

    for (const inq of inquiryRows) {
      byStatus[inq.status] = (byStatus[inq.status] ?? 0) + 1;
      if (openStatuses.has(inq.status)) {
        totalOpen += 1;
        const art = artworkById.get(inq.artworkId);
        pipelineValueCents += inq.offeredPriceCents ?? art?.priceCents ?? 0;
      }
      if (inq.status === 'reserved' && inq.reservedUntil && new Date(inq.reservedUntil).getTime() < now) {
        overdueReservations += 1;
      }
    }

    // 3. Finances & Artist Shares
    const activeSales = saleRows.filter((s) => s.paymentStatus !== 'cancelled' && s.paymentStatus !== 'refunded');
    const finances = {
      totalSalesCount: activeSales.length,
      totalGrossCents: activeSales.reduce((sum, s) => sum + s.grossAmountCents, 0),
      totalNetCents: activeSales.reduce((sum, s) => sum + s.netAmountCents, 0),
      totalTaxCents: activeSales.reduce((sum, s) => sum + s.taxAmountCents, 0),
      totalGalleryShareCents: activeSales.reduce((sum, s) => sum + s.galleryShareCents, 0),
      totalArtistShareCents: activeSales.reduce((sum, s) => sum + s.artistShareCents, 0),
      unpaidArtistShareCents: activeSales
        .filter((s) => s.artistPayoutStatus !== 'paid')
        .reduce((sum, s) => sum + s.artistShareCents, 0),
      currency: activeSales[0]?.currency ?? 'EUR',
    };

    return {
      periodDays: daysNum,
      visitors: {
        uniqueVisitors: uniqueHashes.size,
        exhibitionViews,
        artworkInspects,
        externalBuyClicks,
        inquiryStarts,
        inquirySubmits: Math.max(inquirySubmits, inquiryRows.filter((i) => i.status !== 'spam').length),
        inspectToInquiryRate: computeConversionRate(
          Math.max(inquirySubmits, inquiryRows.filter((i) => i.status !== 'spam').length),
          artworkInspects,
        ),
      },
      topArtworks,
      topExhibitions,
      opportunities: {
        totalOpen,
        byStatus,
        pipelineValueCents,
        overdueReservations,
      },
      finances,
    };
  });
}
