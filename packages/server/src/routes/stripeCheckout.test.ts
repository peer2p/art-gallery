import crypto from 'node:crypto';
import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../config.js';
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
import { registerStripeCheckoutRoutes } from './stripeCheckout.js';

const testConfig = loadConfig({
  NODE_ENV: 'test',
  PUBLIC_URL: 'https://gallery.test',
  ADMIN_EMAIL: 'curator@gallery.test',
  ADMIN_PASSWORD: 'super-secret-password',
  SESSION_SECRET: 'test-session-secret-32-chars-minimum',
  CMS_API_KEY: 'cms-test-key-123',
});

const EXHIBITION_ID = '33333333-3333-4333-8333-333333333333';
const ARTWORK_ID = '22222222-2222-4222-8222-222222222222';
const ARTIST_ID = '11111111-1111-4111-8111-111111111111';
const STRIPE_WEBHOOK_SECRET = 'whsec_test_checkout_123';

function createStripeStubDb() {
  const artworkRow: Record<string, unknown> = {
    id: ARTWORK_ID,
    artistId: ARTIST_ID,
    title: 'Solaris Study',
    medium: 'Oil on linen',
    editionSize: 1,
    editionSoldCount: 0,
    saleStatus: 'for_sale',
    priceCents: 107000,
    currency: 'EUR',
    directBuyEnabled: true,
    shippingCostCents: 4000,
    softReservedUntil: null,
    softReservedSessionId: null,
  };

  const storedSales: Array<Record<string, unknown>> = [];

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
                stripeEnabled: true,
                stripeSecretKey: 'sk_test_mock_key',
                stripeWebhookSecret: STRIPE_WEBHOOK_SECRET,
                defaultShippingCents: 2500,
                reservationMinutes: 20,
                outboundWebhookUrls: [],
              },
            },
          ]);
        }
        if (table === exhibitions) {
          return makeChain([
            { id: EXHIBITION_ID, slug: 'autumn-light', status: 'published', commerceMode: 'direct_stripe' },
          ]);
        }
        if (table === artworks) return makeChain([artworkRow]);
        if (table === artists) {
          return makeChain([
            { id: ARTIST_ID, name: 'Elena Vance', defaultCommissionBps: 4000, commissionBase: 'net_after_tax' },
          ]);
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
            const created = { id: 'sale-stripe-1', ...vals };
            storedSales.push(created);
            return [created];
          }
          return [vals];
        },
        then: (resolve: (val: unknown) => void) => {
          if (table === analyticsEvents) resolve(undefined);
          else resolve(undefined);
        },
      }),
    }),
    update: (table: unknown) => ({
      set: (vals: Record<string, unknown>) => ({
        where: async () => {
          if (table === artworks) {
            Object.assign(artworkRow, vals);
          }
        },
      }),
    }),
  } as unknown as Database;

  return { db, artworkRow, storedSales };
}

function signStripeEvent(rawBody: string): string {
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = crypto.createHmac('sha256', STRIPE_WEBHOOK_SECRET).update(`${ts}.${rawBody}`).digest('hex');
  return `t=${ts},v1=${sig}`;
}

describe('@art-gallery/server Stripe Direct Checkout & Soft-Reservation', () => {
  it('enforces legal checkboxes, soft-reserves unique works against double-selling, and completes sale on webhook', async () => {
    const { db, artworkRow, storedSales } = createStripeStubDb();
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'cs_test_unique_1', url: 'https://checkout.stripe.com/c/pay/cs_test_unique_1' }),
    }) as unknown as typeof fetch;

    const app = Fastify();
    registerStripeCheckoutRoutes(app, db, testConfig, undefined, mockFetch);

    // 1. Missing legal consent -> 400
    const badConsent = await app.inject({
      method: 'POST',
      url: '/api/public/checkout/stripe',
      payload: {
        exhibitionId: EXHIBITION_ID,
        artworkId: ARTWORK_ID,
        acceptedTerms: false,
        acceptedWithdrawal: true,
      },
    });
    expect(badConsent.statusCode).toBe(400);

    // 2. First valid checkout -> 201 & soft-reserves artwork
    const firstCheckout = await app.inject({
      method: 'POST',
      url: '/api/public/checkout/stripe',
      payload: {
        exhibitionId: EXHIBITION_ID,
        artworkId: ARTWORK_ID,
        quantity: 1,
        buyerEmail: 'clara@collector.test',
        acceptedTerms: true,
        acceptedWithdrawal: true,
        locale: 'de',
      },
    });
    expect(firstCheckout.statusCode).toBe(201);
    expect(firstCheckout.json().sessionId).toBe('cs_test_unique_1');
    expect(artworkRow.softReservedSessionId).toBe('cs_test_unique_1');
    expect(artworkRow.softReservedUntil).toBeInstanceOf(Date);

    // 3. Second concurrent checkout on same unique work -> 409 Conflict!
    const secondCheckout = await app.inject({
      method: 'POST',
      url: '/api/public/checkout/stripe',
      payload: {
        exhibitionId: EXHIBITION_ID,
        artworkId: ARTWORK_ID,
        quantity: 1,
        acceptedTerms: true,
        acceptedWithdrawal: true,
        locale: 'de',
      },
    });
    expect(secondCheckout.statusCode).toBe(409);

    // 4. Expired webhook releases soft-reservation
    const expiredEvent = {
      type: 'checkout.session.expired',
      data: { object: { id: 'cs_test_unique_1', metadata: { artworkId: ARTWORK_ID } } },
    };
    const expiredRaw = JSON.stringify(expiredEvent);
    const expiredRes = await app.inject({
      method: 'POST',
      url: '/api/webhooks/stripe',
      headers: { 'stripe-signature': signStripeEvent(expiredRaw) },
      payload: expiredEvent,
    });
    expect(expiredRes.statusCode).toBe(200);
    expect(artworkRow.softReservedUntil).toBeNull();

    // 5. Completed webhook records direct_stripe sale, splits commission, and marks artwork sold
    const completedEvent = {
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_unique_1',
          amount_total: 111000, // 1070.00 artwork + 40.00 shipping
          currency: 'eur',
          customer_details: {
            name: 'Clara Collector',
            email: 'clara@collector.test',
            address: { country: 'DE' },
          },
          metadata: {
            artworkId: ARTWORK_ID,
            exhibitionId: EXHIBITION_ID,
            quantity: '1',
            shippingCents: '4000',
            locale: 'de',
          },
        },
      },
    };
    const completedRaw = JSON.stringify(completedEvent);
    const completedRes = await app.inject({
      method: 'POST',
      url: '/api/webhooks/stripe',
      headers: { 'stripe-signature': signStripeEvent(completedRaw) },
      payload: completedEvent,
    });
    expect(completedRes.statusCode).toBe(200);
    expect(storedSales).toHaveLength(1);
    expect(storedSales[0].channel).toBe('direct_stripe');
    expect(storedSales[0].grossAmountCents).toBe(107000);
    expect(storedSales[0].shippingCents).toBe(4000);
    expect(storedSales[0].commissionBpsApplied).toBe(4000);
    expect(storedSales[0].galleryShareCents).toBe(40000);
    expect(storedSales[0].artistShareCents).toBe(60000);
    expect(artworkRow.saleStatus).toBe('sold');
    expect(artworkRow.editionSoldCount).toBe(1);

    await app.close();
  });
});
