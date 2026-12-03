import { describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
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

const testConfig = loadConfig({
  NODE_ENV: 'test',
  ADMIN_EMAIL: 'curator@gallery.test',
  ADMIN_PASSWORD: 'super-secret-password',
  SESSION_SECRET: 'test-session-secret-32-chars-minimum',
  CMS_API_KEY: 'cms-test-key-123',
});

const AUTH_HEADERS = { 'x-api-key': 'cms-test-key-123' };

const ARTIST_ID = '11111111-1111-4111-8111-111111111111';
const ARTWORK_ID = '22222222-2222-4222-8222-222222222222';
const EXHIBITION_ID = '33333333-3333-4333-8333-333333333333';
const INQUIRY_ID = '44444444-4444-4444-8444-444444444444';
const SALE_ID = '55555555-5555-4555-8555-555555555555';

function createSalesStubDb() {
  let settingsRow: Record<string, unknown> | null = {
    id: 1,
    commerceSettings: {
      defaultCurrency: 'EUR',
      defaultTaxRateBps: 700,
      defaultCommissionBps: 3000,
      defaultCommissionBase: 'net_after_tax',
      termsUrl: 'https://gallery.test/terms',
      withdrawalPolicyUrl: 'https://gallery.test/withdrawal',
      defaultPurchaseTerms: {
        termsDe: 'Standard DE',
        termsEn: 'Default EN',
        shippingNoteDe: '',
        shippingNoteEn: '',
        pickupInfoDe: '',
        pickupInfoEn: '',
      },
    },
  };

  const artistRow = {
    id: ARTIST_ID,
    name: 'Elena Vance',
    defaultCommissionBps: 4000,
    commissionBase: 'net_after_tax' as const,
  };

  const artworkRow = {
    id: ARTWORK_ID,
    artistId: ARTIST_ID,
    title: 'Horizon No. 7',
    editionSize: 1,
    editionSoldCount: 0,
    saleStatus: 'for_sale',
  };

  const exhibitionRow = {
    id: EXHIBITION_ID,
    title: 'Autumn Light',
  };

  const storedSales: Array<Record<string, unknown>> = [];
  const artworkUpdates: Array<Record<string, unknown>> = [];
  const inquiryUpdates: Array<Record<string, unknown>> = [];

  const db = {
    select: () => ({
      from: (table: unknown) => {
        const makeChain = (rows: Array<Record<string, unknown>>) => ({
          where: () => makeChain(rows),
          orderBy: () => Promise.resolve(rows),
          limit: () => Promise.resolve(rows.slice(0, 1)),
          then: (resolve: (val: unknown) => void) => resolve(rows),
        });

        if (table === instanceSettings) return makeChain(settingsRow ? [settingsRow] : []);
        if (table === artworks) return makeChain([artworkRow]);
        if (table === artists) return makeChain([artistRow]);
        if (table === exhibitions) return makeChain([exhibitionRow]);
        if (table === exhibitionArtistCalls) return makeChain([]);
        if (table === sales) {
          return {
            where: () => ({
              orderBy: () => Promise.resolve(storedSales),
              limit: () => Promise.resolve(storedSales.slice(0, 1)),
              then: (resolve: (val: unknown) => void) => resolve([{ value: storedSales.length }]),
            }),
            orderBy: () => Promise.resolve(storedSales),
            limit: () => Promise.resolve(storedSales.slice(0, 1)),
          };
        }
        return makeChain([]);
      },
    }),
    insert: (table: unknown) => ({
      values: (vals: Record<string, unknown>) => ({
        returning: async () => {
          if (table === sales) {
            const created = {
              id: SALE_ID,
              createdAt: new Date('2026-12-01T10:00:00Z'),
              updatedAt: new Date('2026-12-01T10:00:00Z'),
              ...vals,
            };
            storedSales.push(created);
            return [created];
          }
          if (table === instanceSettings) {
            settingsRow = { id: 1, ...vals };
            return [settingsRow];
          }
          return [vals];
        },
        then: (resolve: (val: unknown) => void) => {
          if (table === instanceSettings) {
            settingsRow = { id: 1, ...vals };
          }
          resolve(undefined);
        },
      }),
    }),
    update: (table: unknown) => ({
      set: (vals: Record<string, unknown>) => ({
        where: () => ({
          returning: async () => {
            if (table === sales && storedSales[0]) {
              Object.assign(storedSales[0], vals);
              return [storedSales[0]];
            }
            return [];
          },
          then: (resolve: (val: unknown) => void) => {
            if (table === artworks) artworkUpdates.push(vals);
            if (table === inquiries) inquiryUpdates.push(vals);
            if (table === instanceSettings && settingsRow) Object.assign(settingsRow, vals);
            resolve(undefined);
          },
        }),
      }),
    }),
  } as unknown as Database;

  return { db, storedSales, artworkUpdates, inquiryUpdates };
}

describe('@art-gallery/server admin sales & commerce settings', () => {
  it('returns and updates commerce settings', async () => {
    const { db } = createSalesStubDb();
    const app = await buildApp(testConfig, { db });

    const getRes = await app.inject({
      method: 'GET',
      url: '/api/admin/commerce/settings',
      headers: AUTH_HEADERS,
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().defaultCommissionBps).toBe(3000);

    const putRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/commerce/settings',
      headers: AUTH_HEADERS,
      payload: {
        defaultCurrency: 'EUR',
        defaultTaxRateBps: 1900,
        defaultCommissionBps: 3500,
        defaultCommissionBase: 'net_after_fees',
        termsUrl: 'https://gallery.test/agb',
        withdrawalPolicyUrl: '',
        defaultPurchaseTerms: {
          termsDe: 'Kauf auf Rechnung',
          termsEn: 'Purchase by invoice',
          shippingNoteDe: 'Versichert',
          shippingNoteEn: 'Insured',
          pickupInfoDe: '',
          pickupInfoEn: '',
        },
      },
    });
    expect(putRes.statusCode).toBe(200);
    expect(putRes.json().defaultCommissionBps).toBe(3500);
    expect(putRes.json().withdrawalPolicyUrl).toBeNull();

    await app.close();
  });

  it('records a sale with immutable commission snapshot, updates inquiry & artwork inventory, and exports CSV', async () => {
    const { db, artworkUpdates, inquiryUpdates } = createSalesStubDb();
    const app = await buildApp(testConfig, { db });

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/admin/sales',
      headers: AUTH_HEADERS,
      payload: {
        channel: 'inquiry',
        exhibitionId: EXHIBITION_ID,
        artworkId: ARTWORK_ID,
        inquiryId: INQUIRY_ID,
        quantity: 1,
        currency: 'EUR',
        grossAmountCents: 107000, // 1000 EUR net + 70 EUR VAT (7%)
        shippingCents: 5000,
        buyerName: 'Clara Collector',
        buyerEmail: 'clara@collector.test',
        paymentStatus: 'paid',
        markArtworkSold: true,
        soldAt: '2026-12-01T12:00:00.000Z',
      },
    });

    expect(createRes.statusCode).toBe(201);
    const created = createRes.json();
    // Artist defaultCommissionBps = 4000 (40%) overrides instance default 3000 (30%)
    expect(created.commissionBpsApplied).toBe(4000);
    expect(created.netAmountCents).toBe(100000);
    expect(created.taxAmountCents).toBe(7000);
    expect(created.galleryShareCents).toBe(40000);
    expect(created.artistShareCents).toBe(60000);
    expect(created.saleNumber).toBe('2026-0001');

    // Inquiry marked won & artwork marked sold
    expect(inquiryUpdates).toHaveLength(1);
    expect(inquiryUpdates[0].status).toBe('won');
    expect(artworkUpdates).toHaveLength(1);
    expect(artworkUpdates[0].saleStatus).toBe('sold');
    expect(artworkUpdates[0].editionSoldCount).toBe(1);

    // List sales & summary
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/admin/sales',
      headers: AUTH_HEADERS,
    });
    expect(listRes.statusCode).toBe(200);
    const listBody = listRes.json();
    expect(listBody.items).toHaveLength(1);
    expect(listBody.summary.totalGrossCents).toBe(107000);
    expect(listBody.summary.unpaidArtistShareCents).toBe(60000);

    // Mark artist payout as paid
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/admin/sales/${SALE_ID}`,
      headers: AUTH_HEADERS,
      payload: {
        artistPayoutStatus: 'paid',
        artistPayoutReference: 'SEPA-2026-99',
      },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().artistPayoutStatus).toBe('paid');
    expect(patchRes.json().artistPayoutReference).toBe('SEPA-2026-99');

    // Export German CSV
    const csvRes = await app.inject({
      method: 'GET',
      url: '/api/admin/sales/export.csv?locale=de',
      headers: AUTH_HEADERS,
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.body.startsWith('\uFEFF')).toBe(true);
    expect(csvRes.body).toContain('Belegnummer;Verkaufsdatum');
    expect(csvRes.body).toContain('2026-0001');
    expect(csvRes.body).toContain('Horizon No. 7');
    expect(csvRes.body).toContain('Elena Vance');
    expect(csvRes.body).toContain('SEPA-2026-99');

    await app.close();
  });
});
