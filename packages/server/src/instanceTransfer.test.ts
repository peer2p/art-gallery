import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { StorageService } from './storage.js';
import type { Database } from './db/index.js';
import {
  analyticsEvents,
  artists,
  artworkLikes,
  artworks,
  assets,
  decorations,
  emailTemplates,
  exhibitionArtistCalls,
  exhibitionCallSubmissions,
  exhibitionDecorationPlacements,
  exhibitionPlacements,
  exhibitions,
  frames,
  gallerists,
  galleries,
  galleryDecorationPlacements,
  guestbookEntries,
  inquiries,
  instanceSettings,
  newsletterSubscribers,
  pedestals,
  sales,
  users,
} from './db/schema.js';
import {
  exportInstanceArchive,
  importInstanceArchive,
  inspectInstanceArchive,
  InstanceTransferError,
} from './instanceTransfer.js';
import { createZipArchive, readZipArchive } from './zipArchive.js';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';

function createMemoryStorage(): { storage: StorageService; files: Map<string, Buffer> } {
  const files = new Map<string, Buffer>();
  const storage: StorageService = {
    async put(filename: string, buffer: Buffer) {
      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      const dotIdx = filename.lastIndexOf('.');
      const ext = dotIdx >= 0 ? filename.slice(dotIdx).toLowerCase() : '.bin';
      const storageKey = `${sha256.slice(0, 2)}/${sha256}${ext}`;
      files.set(storageKey, Buffer.from(buffer));
      return { storageKey, sizeBytes: buffer.byteLength, sha256 };
    },
    async get(storageKey: string) {
      return files.get(storageKey) ?? null;
    },
    async delete(storageKey: string) {
      files.delete(storageKey);
    },
  };
  return { storage, files };
}

function createFakeDb(initialTables: Map<unknown, Array<Record<string, unknown>>>) {
  const tables = new Map<unknown, Array<Record<string, unknown>>>();
  for (const [table, rows] of initialTables.entries()) {
    tables.set(table, rows.map((r) => ({ ...r })));
  }

  const deletedOrder: unknown[] = [];
  const insertedOrder: unknown[] = [];
  const updatedUsers: Array<{ artistId: string | null }> = [];
  let updatedSettings: Record<string, unknown> | null = null;

  const makeClient = () => ({
    select: () => ({
      from: (table: unknown) => {
        const rows = (tables.get(table) ?? []).map((r) => ({ ...r }));
        const promise = Promise.resolve(rows) as Promise<Array<Record<string, unknown>>> & {
          where: () => Promise<Array<Record<string, unknown>>> & { limit: () => Promise<Array<Record<string, unknown>>> };
          limit: () => Promise<Array<Record<string, unknown>>>;
        };
        promise.where = () => {
          const filtered = table === users ? rows.filter((r) => r.artistId != null) : rows;
          const p = Promise.resolve(filtered) as Promise<Array<Record<string, unknown>>> & {
            limit: () => Promise<Array<Record<string, unknown>>>;
          };
          p.limit = () => Promise.resolve(filtered.slice(0, 1));
          return p;
        };
        promise.limit = () => Promise.resolve(rows.slice(0, 1));
        return promise;
      },
    }),
    delete: async (table: unknown) => {
      deletedOrder.push(table);
      tables.set(table, []);
    },
    insert: (table: unknown) => ({
      values: async (rowsOrRow: Array<Record<string, unknown>> | Record<string, unknown>) => {
        insertedOrder.push(table);
        const batch = Array.isArray(rowsOrRow) ? rowsOrRow : [rowsOrRow];
        const current = tables.get(table) ?? [];
        tables.set(table, [...current, ...batch.map((r) => ({ ...r }))]);
      },
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          if (table === users) {
            updatedUsers.push({ artistId: (values.artistId as string | null) ?? null });
          } else if (table === instanceSettings) {
            updatedSettings = values;
            const current = tables.get(instanceSettings) ?? [];
            if (current[0]) {
              tables.set(instanceSettings, [{ ...current[0], ...values }]);
            }
          }
        },
      }),
    }),
  });

  const client = makeClient();
  const db = {
    ...client,
    transaction: async <T>(fn: (tx: ReturnType<typeof makeClient>) => Promise<T>): Promise<T> => {
      return fn(makeClient());
    },
  } as unknown as Database;

  return { db, tables, deletedOrder, insertedOrder, updatedUsers, getUpdatedSettings: () => updatedSettings };
}

describe('instanceTransfer', () => {
  it('exports content + media files, strips secrets, and round-trips cleanly on import', async () => {
    const srcStorage = createMemoryStorage();
    const imgBuf = Buffer.from('fake-webp-image-bytes');
    const thumbBuf = Buffer.from('fake-thumb-webp-bytes');
    const storedImg = await srcStorage.storage.put('painting.webp', imgBuf);
    const storedThumb = await srcStorage.storage.put('painting-thumb.webp', thumbBuf);

    const assetId = '11111111-1111-4111-8111-111111111111';
    const artistId = '22222222-2222-4222-8222-222222222222';
    const galleryId = '33333333-3333-4333-8333-333333333333';
    const artworkId = '44444444-4444-4444-8444-444444444444';
    const exhibitionId = '55555555-5555-4555-8555-555555555555';
    const now = new Date('2026-12-05T12:00:00.000Z');

    const srcDb = createFakeDb(
      new Map<unknown, Array<Record<string, unknown>>>([
        [
          assets,
          [
            {
              id: assetId,
              kind: 'image',
              storageKey: storedImg.storageKey,
              mimeType: 'image/webp',
              sizeBytes: storedImg.sizeBytes,
              name: 'Painting',
              originalFilename: 'painting.webp',
              widthPx: 1200,
              heightPx: 900,
              variants: { thumb: storedThumb.storageKey },
              sha256: storedImg.sha256,
              createdAt: now,
            },
          ],
        ],
        [artists, [{ id: artistId, name: 'Ada Artist', slug: 'ada-artist', createdAt: now, updatedAt: now }]],
        [galleries, [{ id: galleryId, name: 'Main Hall', slug: 'main-hall', createdAt: now, updatedAt: now }]],
        [
          artworks,
          [
            {
              id: artworkId,
              artistId,
              title: 'Blue Horizon',
              slug: 'blue-horizon',
              primaryAssetId: assetId,
              widthCm: 100,
              heightCm: 80,
              createdAt: now,
              updatedAt: now,
            },
          ],
        ],
        [
          exhibitions,
          [
            {
              id: exhibitionId,
              galleryId,
              slug: 'winter-show',
              title: 'Winter Show',
              startsAt: now,
              createdAt: now,
              updatedAt: now,
            },
          ],
        ],
        [
          emailTemplates,
          [
            {
              id: '66666666-6666-4666-8666-666666666666',
              key: 'invite_staff',
              locale: 'en',
              subject: 'Welcome',
              bodyHtml: '<p>Hi</p>',
              updatedByUserId: '99999999-9999-4999-8999-999999999999',
              updatedAt: now,
            },
          ],
        ],
        [
          instanceSettings,
          [
            {
              id: 1,
              galleryTitle: 'Staging Gallery',
              defaultLocale: 'de',
              imprintUrl: 'https://staging.example.com/imprint',
              privacyPolicyUrl: null,
              defaultThemeConfig: null,
              smtpConfig: { host: 'smtp.secret', port: 587, secure: false, user: 'u', pass: 'SUPER_SECRET', from: 'a@b.c' },
              oauthConfig: { googleClientId: 'id', googleClientSecret: 'OAUTH_SECRET' },
              aiSettings: { enabled: true, apiKey: 'AI_SECRET_KEY', model: 'gpt-4o' },
              commerceSettings: {
                defaultCurrency: 'CHF',
                defaultTaxRateBps: 810,
                defaultCommissionBps: 2500,
                defaultCommissionBase: 'gross',
                webhookSecret: 'WH_SECRET',
                stripeEnabled: true,
                stripeSecretKey: 'sk_live_SECRET',
                stripeWebhookSecret: 'whsec_SECRET',
                outboundWebhookUrls: ['https://staging-hook.example.com'],
                utmSource: 'gallery',
                utmMedium: '3d',
                defaultShippingCents: 1500,
                reservationMinutes: 30,
              },
              updatedAt: now,
            },
          ],
        ],
        [guestbookEntries, [{ id: '77777777-7777-4777-8777-777777777777', exhibitionId, authorName: 'Bob', message: 'Nice!', visitorHash: 'h', createdAt: now }]],
      ]),
    );

    // 1. Export without operational data
    const exported = await exportInstanceArchive(srcDb.db, srcStorage.storage, {
      includeOperational: false,
      sourcePublicUrl: 'https://staging.example.com',
    });

    expect(exported.filename).toMatch(/^art-gallery-instance-\d{4}-\d{2}-\d{2}-\d{6}\.zip$/);
    expect(exported.manifest.counts.assets).toBe(1);
    expect(exported.manifest.counts.artworks).toBe(1);
    expect(exported.manifest.counts.exhibitions).toBe(1);
    expect(exported.manifest.counts.guestbookEntries).toBe(0);
    expect(exported.manifest.fileCount).toBe(2);
    expect(exported.manifest.missingFiles).toEqual([]);

    // Verify secrets are NOT present anywhere in data.json
    const zipEntries = readZipArchive(exported.buffer);
    const rawDataText = zipEntries.get('data.json')!.toString('utf8');
    expect(rawDataText).not.toContain('SUPER_SECRET');
    expect(rawDataText).not.toContain('OAUTH_SECRET');
    expect(rawDataText).not.toContain('AI_SECRET_KEY');
    expect(rawDataText).not.toContain('sk_live_SECRET');
    expect(rawDataText).not.toContain('whsec_SECRET');
    expect(rawDataText).not.toContain('WH_SECRET');

    // 2. Inspect archive
    const inspection = inspectInstanceArchive(exported.buffer);
    expect(inspection.archiveFileCount).toBe(2);
    expect(inspection.missingAssetFiles).toEqual([]);
    expect(inspection.warnings).toEqual([]);
    expect(inspection.manifest.sourcePublicUrl).toBe('https://staging.example.com');

    // 3. Import into target instance that already has its own secrets and an artist-linked user
    const targetStorage = createMemoryStorage();
    const targetDb = createFakeDb(
      new Map<unknown, Array<Record<string, unknown>>>([
        [
          users,
          [{ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', email: 'ada@example.com', artistId }],
        ],
        [
          instanceSettings,
          [
            {
              id: 1,
              galleryTitle: 'Old Target Title',
              defaultLocale: 'en',
              smtpConfig: { host: 'smtp.prod', pass: 'PROD_SMTP_PASS' },
              oauthConfig: { googleClientSecret: 'PROD_OAUTH' },
              aiSettings: { apiKey: 'PROD_AI_KEY' },
              commerceSettings: {
                defaultCurrency: 'EUR',
                defaultTaxRateBps: 700,
                defaultCommissionBps: 3000,
                defaultCommissionBase: 'net_after_tax',
                webhookSecret: 'PROD_WH_SECRET',
                stripeEnabled: true,
                stripeSecretKey: 'sk_live_PROD',
                stripeWebhookSecret: 'whsec_PROD',
                outboundWebhookUrls: ['https://prod-hook.example.com'],
              },
              updatedAt: now,
            },
          ],
        ],
      ]),
    );

    const importRes = await importInstanceArchive(targetDb.db, targetStorage.storage, exported.buffer);
    expect(importRes.imported).toBe(true);
    expect(importRes.filesRestored).toBe(2);
    expect(importRes.counts.exhibitions).toBe(1);
    expect(importRes.counts.artworks).toBe(1);
    expect(importRes.missingFiles).toEqual([]);

    // Verify target storage received both files
    expect(await targetStorage.storage.get(storedImg.storageKey)).toEqual(imgBuf);
    expect(await targetStorage.storage.get(storedThumb.storageKey)).toEqual(thumbBuf);

    // Verify target secrets were preserved while non-secret settings were updated
    const finalSettings = targetDb.tables.get(instanceSettings)?.[0] as Record<string, unknown>;
    expect(finalSettings.galleryTitle).toBe('Staging Gallery');
    expect(finalSettings.defaultLocale).toBe('de');
    expect((finalSettings.smtpConfig as Record<string, unknown>).pass).toBe('PROD_SMTP_PASS');
    expect((finalSettings.aiSettings as Record<string, unknown>).apiKey).toBe('PROD_AI_KEY');
    const finalCommerce = finalSettings.commerceSettings as Record<string, unknown>;
    expect(finalCommerce.defaultCurrency).toBe('CHF');
    expect(finalCommerce.stripeSecretKey).toBe('sk_live_PROD');
    expect(finalCommerce.webhookSecret).toBe('PROD_WH_SECRET');

    // Verify dates were revived to Date objects
    const importedExhibition = targetDb.tables.get(exhibitions)?.[0] as Record<string, unknown>;
    expect(importedExhibition.startsAt).toBeInstanceOf(Date);

    // Verify artist-linked user was re-linked
    expect(targetDb.updatedUsers).toEqual([{ artistId }]);

    // Verify FK deletion order puts sales/exhibitions/artworks before artists/galleries/assets
    expect(targetDb.deletedOrder.indexOf(sales)).toBeLessThan(targetDb.deletedOrder.indexOf(artworks));
    expect(targetDb.deletedOrder.indexOf(exhibitions)).toBeLessThan(targetDb.deletedOrder.indexOf(galleries));
    expect(targetDb.deletedOrder.indexOf(artworks)).toBeLessThan(targetDb.deletedOrder.indexOf(artists));
    expect(targetDb.deletedOrder.indexOf(artworks)).toBeLessThan(targetDb.deletedOrder.indexOf(assets));
    // Verify insertion order puts assets/artists/galleries before artworks/exhibitions
    expect(targetDb.insertedOrder.indexOf(assets)).toBeLessThan(targetDb.insertedOrder.indexOf(artworks));
    expect(targetDb.insertedOrder.indexOf(artists)).toBeLessThan(targetDb.insertedOrder.indexOf(artworks));
    expect(targetDb.insertedOrder.indexOf(galleries)).toBeLessThan(targetDb.insertedOrder.indexOf(exhibitions));
  });

  it('rejects archives missing manifest.json or data.json', () => {
    const emptyZip = createZipArchive([{ name: 'readme.txt', data: Buffer.from('hello') }]);
    expect(() => inspectInstanceArchive(emptyZip)).toThrow(InstanceTransferError);
  });

  it('protects export/import HTTP endpoints with owner authentication', async () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      CMS_API_KEY: 'test-owner-api-key',
      SESSION_SECRET: 'test-session-secret-123456',
    });
    const fakeDb = createFakeDb(
      new Map<unknown, Array<Record<string, unknown>>>([
        [assets, []],
        [gallerists, []],
        [galleries, []],
        [artists, []],
        [frames, []],
        [pedestals, []],
        [decorations, []],
        [artworks, []],
        [exhibitions, []],
        [exhibitionPlacements, []],
        [exhibitionDecorationPlacements, []],
        [galleryDecorationPlacements, []],
        [emailTemplates, []],
        [instanceSettings, []],
        [guestbookEntries, []],
        [artworkLikes, []],
        [inquiries, []],
        [newsletterSubscribers, []],
        [exhibitionArtistCalls, []],
        [exhibitionCallSubmissions, []],
        [sales, []],
        [analyticsEvents, []],
      ]),
    );
    const { storage } = createMemoryStorage();
    const app = await buildApp(config, { db: fakeDb.db, storage, skipBootstrap: true });

    try {
      const unauth = await app.inject({ method: 'GET', url: '/api/admin/instance/export' });
      expect(unauth.statusCode).toBe(401);

      const authExport = await app.inject({
        method: 'GET',
        url: '/api/admin/instance/export',
        headers: { 'x-api-key': 'test-owner-api-key' },
      });
      expect(authExport.statusCode).toBe(200);
      expect(authExport.headers['content-type']).toBe('application/zip');
      expect(authExport.headers['content-disposition']).toContain('art-gallery-instance-');

      const entries = readZipArchive(authExport.rawPayload);
      expect(entries.has('manifest.json')).toBe(true);
      expect(entries.has('data.json')).toBe(true);
    } finally {
      await app.close();
    }
  });
});
