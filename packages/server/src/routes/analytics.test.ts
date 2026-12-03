import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import type { Database } from '../db/index.js';
import {
  analyticsEvents,
  artists,
  artworks,
  exhibitions,
  inquiries,
  sales,
} from '../db/schema.js';
import { computeDailyVisitorHash } from './analytics.js';

const testConfig = loadConfig({
  NODE_ENV: 'test',
  ADMIN_EMAIL: 'curator@gallery.test',
  ADMIN_PASSWORD: 'super-secret-password',
  SESSION_SECRET: 'test-session-secret-32-chars-minimum',
  CMS_API_KEY: 'cms-test-key-123',
});

const AUTH_HEADERS = { 'x-api-key': 'cms-test-key-123' };
const EXHIBITION_ID = '33333333-3333-4333-8333-333333333333';
const ARTWORK_ID = '22222222-2222-4222-8222-222222222222';
const ARTIST_ID = '11111111-1111-4111-8111-111111111111';

describe('@art-gallery/server analytics & dashboard', () => {
  it('computes deterministic daily hashes that rotate across UTC days', () => {
    const h1 = computeDailyVisitorHash('127.0.0.1', 'Mozilla/5.0', 'secret', new Date('2026-12-01T10:00:00Z'));
    const h2 = computeDailyVisitorHash('127.0.0.1', 'Mozilla/5.0', 'secret', new Date('2026-12-01T22:00:00Z'));
    const h3 = computeDailyVisitorHash('127.0.0.1', 'Mozilla/5.0', 'secret', new Date('2026-12-02T01:00:00Z'));
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toHaveLength(32);
  });

  it('ingests cookie-free public events and aggregates dashboard KPIs', async () => {
    const insertedEvents: Array<Record<string, unknown>> = [];

    const db = {
      select: () => ({
        from: (table: unknown) => {
          const makeChain = (rows: Array<Record<string, unknown>>) => ({
            where: () => makeChain(rows),
            limit: () => Promise.resolve(rows.slice(0, 1)),
            then: (resolve: (val: unknown) => void) => resolve(rows),
          });

          if (table === analyticsEvents) return makeChain(insertedEvents);
          if (table === artworks) {
            return makeChain([
              { id: ARTWORK_ID, title: 'Horizon No. 7', artistId: ARTIST_ID, priceCents: 150000, likesCount: 4 },
            ]);
          }
          if (table === artists) return makeChain([{ id: ARTIST_ID, name: 'Elena Vance' }]);
          if (table === exhibitions) return makeChain([{ id: EXHIBITION_ID, title: 'Autumn Light', slug: 'autumn-light' }]);
          if (table === inquiries) {
            return makeChain([
              {
                id: 'inq-1',
                exhibitionId: EXHIBITION_ID,
                artworkId: ARTWORK_ID,
                status: 'reserved',
                offeredPriceCents: 140000,
                reservedUntil: new Date('2020-01-01T00:00:00Z'), // overdue
                createdAt: new Date(),
              },
            ]);
          }
          if (table === sales) {
            return makeChain([
              {
                id: 'sale-1',
                exhibitionId: EXHIBITION_ID,
                artworkId: ARTWORK_ID,
                artistId: ARTIST_ID,
                currency: 'EUR',
                grossAmountCents: 107000,
                netAmountCents: 100000,
                taxAmountCents: 7000,
                galleryShareCents: 30000,
                artistShareCents: 70000,
                paymentStatus: 'paid',
                artistPayoutStatus: 'unpaid',
                soldAt: new Date(),
              },
            ]);
          }
          return makeChain([]);
        },
      }),
      insert: (table: unknown) => ({
        values: async (vals: Record<string, unknown>) => {
          if (table === analyticsEvents) {
            insertedEvents.push({ ...vals, createdAt: new Date() });
          }
        },
      }),
    } as unknown as Database;

    const app = await buildApp(testConfig, { db });

    const ev1 = await app.inject({
      method: 'POST',
      url: '/api/public/analytics/event',
      payload: { eventType: 'exhibition_view', exhibitionId: EXHIBITION_ID },
    });
    expect(ev1.statusCode).toBe(201);

    const ev2 = await app.inject({
      method: 'POST',
      url: '/api/public/analytics/event',
      payload: { eventType: 'artwork_inspect', exhibitionId: EXHIBITION_ID, artworkId: ARTWORK_ID },
    });
    expect(ev2.statusCode).toBe(201);
    expect(insertedEvents[1].artistId).toBe(ARTIST_ID);

    const dashRes = await app.inject({
      method: 'GET',
      url: '/api/admin/dashboard?days=30',
      headers: AUTH_HEADERS,
    });
    expect(dashRes.statusCode).toBe(200);
    const body = dashRes.json();

    expect(body.visitors.uniqueVisitors).toBe(1);
    expect(body.visitors.exhibitionViews).toBe(1);
    expect(body.visitors.artworkInspects).toBe(1);
    expect(body.topArtworks[0].title).toBe('Horizon No. 7');
    expect(body.opportunities.totalOpen).toBe(1);
    expect(body.opportunities.pipelineValueCents).toBe(140000);
    expect(body.opportunities.overdueReservations).toBe(1);
    expect(body.finances.totalGrossCents).toBe(107000);
    expect(body.finances.unpaidArtistShareCents).toBe(70000);

    await app.close();
  });
});
