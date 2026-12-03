import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import type { Database } from '../db/index.js';
import {
  artists,
  artworks,
  exhibitionArtistCalls,
  instanceSettings,
  sales,
} from '../db/schema.js';
import { signWebhookPayload } from '../webhooks.js';

const testConfig = loadConfig({
  NODE_ENV: 'test',
  ADMIN_EMAIL: 'curator@gallery.test',
  ADMIN_PASSWORD: 'super-secret-password',
  SESSION_SECRET: 'test-session-secret-32-chars-minimum',
  CMS_API_KEY: 'cms-test-key-123',
});

const ARTIST_ID = '11111111-1111-4111-8111-111111111111';
const ARTWORK_ID = '22222222-2222-4222-8222-222222222222';
const WEBHOOK_SECRET = 'whsec_woo_999';

function createInboundWebhookStubDb() {
  const storedSales: Array<Record<string, unknown>> = [];
  const artworkUpdates: Array<Record<string, unknown>> = [];

  const db = {
    select: () => ({
      from: (table: unknown) => {
        const makeChain = (rows: Array<Record<string, unknown>>) => ({
          where: () => makeChain(rows),
          limit: () => Promise.resolve(rows.slice(0, 1)),
          then: (resolve: (val: unknown) => void) => resolve(rows),
        });

        if (table === instanceSettings) {
          return makeChain([
            {
              id: 1,
              webhookUrls: [],
              commerceSettings: {
                defaultCurrency: 'EUR',
                defaultTaxRateBps: 700,
                defaultCommissionBps: 3000,
                defaultCommissionBase: 'net_after_tax',
                webhookSecret: WEBHOOK_SECRET,
                outboundWebhookUrls: [],
              },
            },
          ]);
        }
        if (table === artworks) {
          return makeChain([
            {
              id: ARTWORK_ID,
              artistId: ARTIST_ID,
              title: 'Woo Edition',
              slug: 'woo-edition',
              externalId: 'wc-prod-42',
              editionSize: 5,
              editionSoldCount: 0,
              saleStatus: 'for_sale',
            },
          ]);
        }
        if (table === artists) {
          return makeChain([{ id: ARTIST_ID, name: 'Elena Vance', defaultCommissionBps: 3500, commissionBase: 'net_after_tax' }]);
        }
        if (table === exhibitionArtistCalls) return makeChain([]);
        if (table === sales) {
          return {
            where: () => ({
              limit: () => Promise.resolve(storedSales.slice(0, 1)),
              then: (resolve: (val: unknown) => void) => resolve([{ value: storedSales.length }]),
            }),
          };
        }
        return makeChain([]);
      },
    }),
    insert: (table: unknown) => ({
      values: (vals: Record<string, unknown>) => ({
        returning: async () => {
          if (table === sales) {
            const created = { id: 'sale-ext-1', ...vals };
            storedSales.push(created);
            return [created];
          }
          return [vals];
        },
      }),
    }),
    update: (table: unknown) => ({
      set: (vals: Record<string, unknown>) => ({
        where: async () => {
          if (table === artworks) artworkUpdates.push(vals);
        },
      }),
    }),
  } as unknown as Database;

  return { db, storedSales, artworkUpdates };
}

describe('@art-gallery/server inbound external-sale webhook', () => {
  it('rejects unsigned requests with 401', async () => {
    const { db } = createInboundWebhookStubDb();
    const app = await buildApp(testConfig, { db });

    const res = await app.inject({
      method: 'POST',
      url: '/api/webhooks/external-sale',
      payload: { externalOrderId: 'WC-100', artworkSlug: 'woo-edition', grossAmountCents: 107000, buyerName: 'Max' },
    });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it('accepts HMAC-signed external sales, calculates split, updates inventory, and deduplicates retries', async () => {
    const { db, artworkUpdates } = createInboundWebhookStubDb();
    const app = await buildApp(testConfig, { db });

    const payload = {
      externalOrderId: 'WC-ORDER-2026-77',
      artworkExternalId: 'wc-prod-42',
      quantity: 2,
      currency: 'EUR',
      grossAmountCents: 107000,
      buyerName: 'Max Mustermann',
      buyerEmail: 'max@example.de',
      soldAt: '2026-12-02T14:00:00.000Z',
    };
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = signWebhookPayload(WEBHOOK_SECRET, ts, JSON.stringify(payload));

    const firstRes = await app.inject({
      method: 'POST',
      url: '/api/webhooks/external-sale',
      headers: {
        'x-artgallery-timestamp': ts,
        'x-artgallery-signature': sig,
      },
      payload,
    });

    expect(firstRes.statusCode).toBe(201);
    const firstBody = firstRes.json();
    expect(firstBody.duplicate).toBe(false);
    expect(firstBody.sale.channel).toBe('external');
    expect(firstBody.sale.commissionBpsApplied).toBe(3500);
    expect(firstBody.sale.galleryShareCents).toBe(35000);
    expect(firstBody.sale.artistShareCents).toBe(65000);
    expect(artworkUpdates[0].editionSoldCount).toBe(2);

    // Retry with same externalOrderId returns 200 duplicate: true
    const retryRes = await app.inject({
      method: 'POST',
      url: '/api/webhooks/external-sale',
      headers: { 'x-api-key': 'cms-test-key-123' },
      payload,
    });
    expect(retryRes.statusCode).toBe(200);
    expect(retryRes.json().duplicate).toBe(true);

    await app.close();
  });
});
