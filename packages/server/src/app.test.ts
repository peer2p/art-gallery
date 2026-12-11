import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { buildApp, resolveRepoRoot } from './app.js';
import { loadConfig } from './config.js';
import type { Database } from './db/index.js';
import {
  assets,
  decorations,
  exhibitionDecorationPlacements,
  exhibitionPlacements,
  exhibitions,
  galleries,
  galleryDecorationPlacements,
} from './db/schema.js';
import { resolveUniqueSlug } from './routes/admin.js';
import type { StorageService } from './storage.js';

const testConfig = loadConfig({
  NODE_ENV: 'test',
  ADMIN_EMAIL: 'curator@gallery.test',
  ADMIN_PASSWORD: 'super-secret-password',
  SESSION_SECRET: 'test-session-secret-32-chars-minimum',
  CMS_API_KEY: 'cms-test-key-123',
});

// Minimal stub DB for auth & health route tests (no live Postgres required)
const stubDb = {} as unknown as Database;

describe('@art-gallery/server auth & health', () => {
  it('responds to /api/health', async () => {
    const app = await buildApp(testConfig, { db: stubDb });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('ok');
    await app.close();
  });

  it('rejects unauthenticated admin requests with 401', async () => {
    const app = await buildApp(testConfig, { db: stubDb });
    const res = await app.inject({ method: 'GET', url: '/api/admin/galleries' });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it('authenticates admin via login cookie and reports /api/admin/me', async () => {
    const app = await buildApp(testConfig, { db: stubDb });

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { email: 'curator@gallery.test', password: 'super-secret-password' },
    });
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.json().authenticated).toBe(true);

    const setCookie = loginRes.headers['set-cookie'];
    const cookieHeader = Array.isArray(setCookie) ? setCookie[0] : (setCookie ?? '');

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/admin/me',
      headers: { cookie: cookieHeader },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json()).toEqual({ authenticated: true, email: 'curator@gallery.test' });

    await app.close();
  });

  it('authorizes CMS requests with valid x-api-key header', async () => {
    const app = await buildApp(testConfig, { db: stubDb });
    const meRes = await app.inject({
      method: 'GET',
      url: '/api/admin/me',
      headers: { 'x-api-key': 'cms-test-key-123' },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().authenticated).toBe(true);
    await app.close();
  });

  it('returns 404 for single-entity admin GET when ID is not a valid UUID', async () => {
    const app = await buildApp(testConfig, { db: stubDb });
    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/galleries/not-a-uuid',
      headers: { 'x-api-key': 'cms-test-key-123' },
    });
    expect(res.statusCode).toBe(404);
    await app.close();
  });

  it('validates and serves gallery decoration placement CRUD endpoints', async () => {
    const galleryId = '11111111-1111-4111-8111-111111111111';
    const decorationId = '22222222-2222-4222-8222-222222222222';
    const placementId = '33333333-3333-4333-8333-333333333333';

    const storedRows = [
      {
        id: placementId,
        galleryId,
        decorationId,
        position: { x: 1, y: 0, z: -2 },
        rotation: { x: 0, y: 0, z: 0 },
        surfaceNormal: null,
        scaleOverride: 1,
      },
    ];

    const mockDb = {
      select: () => ({
        from: (table: unknown) => ({
          where: async () => (table === galleryDecorationPlacements ? storedRows : []),
        }),
      }),
      insert: () => ({
        values: (data: Record<string, unknown>) => ({
          returning: async () => [{ id: placementId, ...data }],
        }),
      }),
      update: () => ({
        set: (data: Record<string, unknown>) => ({
          where: () => ({
            returning: async () => [{ ...storedRows[0], ...data }],
          }),
        }),
      }),
      delete: () => ({
        where: () => ({
          returning: async () => [storedRows[0]],
        }),
      }),
    } as unknown as Database;

    const app = await buildApp(testConfig, { db: mockDb });
    const headers = { 'x-api-key': 'cms-test-key-123' };

    const invalidRes = await app.inject({
      method: 'POST',
      url: `/api/admin/galleries/${galleryId}/decoration-placements`,
      headers,
      payload: { decorationId: 'not-a-uuid', position: { x: 0, y: 0, z: 0 } },
    });
    expect(invalidRes.statusCode).toBe(400);

    const createRes = await app.inject({
      method: 'POST',
      url: `/api/admin/galleries/${galleryId}/decoration-placements`,
      headers,
      payload: { decorationId, position: { x: 1, y: 0, z: -2 } },
    });
    expect(createRes.statusCode).toBe(201);
    expect(createRes.json().galleryId).toBe(galleryId);

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/admin/galleries/${galleryId}/decoration-placements`,
      headers,
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json()).toHaveLength(1);

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/admin/gallery-decoration-placements/${placementId}`,
      headers,
      payload: { rotation: { x: 0, y: 1.5708, z: 0 } },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().rotation).toEqual({ x: 0, y: 1.5708, z: 0 });

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/admin/gallery-decoration-placements/${placementId}`,
      headers,
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json()).toEqual({ deleted: true, id: placementId });

    await app.close();
  });

  it('deletes all artwork placements for an exhibition in a single bulk request', async () => {
    const exhibitionId = '44444444-4444-4444-8444-444444444444';
    const deletedRows = [
      { id: '11111111-1111-4111-8111-111111111111' },
      { id: '22222222-2222-4222-8222-222222222222' },
    ];
    let callCount = 0;

    const mockDb = {
      delete: () => ({
        where: () => ({
          returning: async () => {
            callCount += 1;
            return callCount === 1 ? deletedRows : [];
          },
        }),
      }),
    } as unknown as Database;

    const app = await buildApp(testConfig, { db: mockDb });
    const headers = { 'x-api-key': 'cms-test-key-123' };

    const firstRes = await app.inject({
      method: 'DELETE',
      url: `/api/admin/exhibitions/${exhibitionId}/placements`,
      headers,
    });
    expect(firstRes.statusCode).toBe(200);
    expect(firstRes.json()).toEqual({
      deleted: true,
      deletedCount: 2,
      deletedIds: [deletedRows[0].id, deletedRows[1].id],
    });

    const emptyRes = await app.inject({
      method: 'DELETE',
      url: `/api/admin/exhibitions/${exhibitionId}/placements`,
      headers,
    });
    expect(emptyRes.statusCode).toBe(200);
    expect(emptyRes.json()).toEqual({
      deleted: true,
      deletedCount: 0,
      deletedIds: [],
    });

    await app.close();
  });

  it('inherits gallery decoration placements live when loading a public exhibition', async () => {
    const galleryId = '11111111-1111-4111-8111-111111111111';
    const exhibitionId = '44444444-4444-4444-8444-444444444444';
    const galleryDecId = '55555555-5555-4555-8555-555555555555';
    const exhibitionDecId = '66666666-6666-4666-8666-666666666666';

    const mockExhibition = {
      id: exhibitionId,
      galleryId,
      slug: 'autumn-show',
      title: 'Autumn Show',
      subtitle: '',
      description: '',
      status: 'published',
      visibility: 'public',
      startsAt: null,
      endsAt: null,
      posterAssetId: null,
      accessCodeHash: null,
      themeConfig: {},
      sceneConfig: { guidedTourEnabled: true, guidedTourSpeed: 1.2, guidedTourDwellSeconds: 5 },
    };

    const mockGallery = {
      id: galleryId,
      name: 'Main Hall',
      slug: 'main-hall',
      modelType: 'procedural',
      proceduralConfig: { decorations: [] },
      modelAssetId: null,
      modelMetadata: {},
    };

    const mockGalleryDecPlacement = {
      id: 'gdp-1',
      galleryId,
      decorationId: galleryDecId,
      position: { x: 2, y: 0, z: 1 },
      rotation: { x: 0, y: 0, z: 0 },
      surfaceNormal: null,
      scaleOverride: 1,
    };

    const mockExhibitionDecPlacement = {
      id: 'edp-1',
      exhibitionId,
      decorationId: exhibitionDecId,
      position: { x: -2, y: 0, z: -1 },
      rotation: { x: 0, y: 1.57, z: 0 },
      surfaceNormal: null,
      scaleOverride: 1,
    };

    const mockDecorations = [
      {
        id: galleryDecId,
        name: 'Gallery Bench',
        type: 'procedural',
        proceduralKind: 'museum_bench',
        modelAssetId: null,
        textureAssetId: null,
        decalWidthMeters: 1.2,
        decalHeightMeters: 1.2,
        decalOpacity: 1,
        decalTintColor: '#ffffff',
        collidable: true,
        scale: 1,
        alignX: 0.5,
        alignZ: 0.5,
        rotationYDeg: 0,
      },
      {
        id: exhibitionDecId,
        name: 'Exhibition Plant',
        type: 'procedural',
        proceduralKind: 'plant_pot',
        modelAssetId: null,
        textureAssetId: null,
        decalWidthMeters: 1.2,
        decalHeightMeters: 1.2,
        decalOpacity: 1,
        decalTintColor: '#ffffff',
        collidable: true,
        scale: 1,
        alignX: 0.5,
        alignZ: 0.5,
        rotationYDeg: 0,
      },
    ];

    const tableRows = new Map<unknown, unknown[]>([
      [exhibitions, [mockExhibition]],
      [galleries, [mockGallery]],
      [exhibitionPlacements, []],
      [galleryDecorationPlacements, [mockGalleryDecPlacement]],
      [exhibitionDecorationPlacements, [mockExhibitionDecPlacement]],
      [decorations, mockDecorations],
    ]);

    const mockDb = {
      select: () => ({
        from: (table: unknown) => {
          const rows = tableRows.get(table) ?? [];
          const query = Promise.resolve(rows) as Promise<unknown[]> & {
            where: () => Promise<unknown[]> & { limit: () => Promise<unknown[]> };
          };
          query.where = () => {
            const wherePromise = Promise.resolve(rows) as Promise<unknown[]> & {
              limit: () => Promise<unknown[]>;
            };
            wherePromise.limit = () => Promise.resolve(rows);
            return wherePromise;
          };
          return query;
        },
      }),
    } as unknown as Database;

    const app = await buildApp(testConfig, { db: mockDb });
    const res = await app.inject({ method: 'GET', url: '/api/public/exhibitions/autumn-show' });
    expect(res.statusCode).toBe(200);

    const payload = res.json();
    expect(payload.decorationPlacements).toHaveLength(2);
    expect(payload.decorationPlacements[0]).toMatchObject({
      id: 'gdp-1',
      source: 'gallery',
      exhibitionId,
      galleryId,
      decoration: { id: galleryDecId, name: 'Gallery Bench' },
    });
    expect(payload.decorationPlacements[1]).toMatchObject({
      id: 'edp-1',
      source: 'exhibition',
      exhibitionId,
      decoration: { id: exhibitionDecId, name: 'Exhibition Plant' },
    });

    await app.close();
  });

  it('validates audio asset uploads (.mp3 / .ogg) and serves byte ranges', async () => {
    const storedAssets = new Map<string, { id: string; storageKey: string; mimeType: string }>();
    const storedBuffers = new Map<string, Buffer>();
    let seq = 0;

    const mockStorage: StorageService = {
      put: async (filename, buffer) => {
        const storageKey = `audio/${++seq}-${filename}`;
        storedBuffers.set(storageKey, buffer);
        return { storageKey, sizeBytes: buffer.byteLength, sha256: `sha-${seq}` };
      },
      get: async (storageKey) => storedBuffers.get(storageKey) ?? null,
      delete: async (storageKey) => {
        storedBuffers.delete(storageKey);
      },
    };

    const mockDb = {
      insert: () => ({
        values: (data: { storageKey: string; mimeType: string; [key: string]: unknown }) => ({
          returning: async () => {
            const id = `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${seq}`;
            const row = { id, ...data };
            storedAssets.set(id, { id, storageKey: data.storageKey, mimeType: data.mimeType });
            return [row];
          },
        }),
      }),
      select: () => ({
        from: (table: unknown) => ({
          where: () => ({
            limit: async () => {
              if (table === assets) {
                const last = Array.from(storedAssets.values()).at(-1);
                return last ? [last] : [];
              }
              return [];
            },
          }),
        }),
      }),
    } as unknown as Database;

    const buildMultipart = (filename: string, contentType: string, content: Buffer) => {
      const boundary = '----ArtGalleryAudioBoundary';
      const header = Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
      );
      const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
      return {
        boundary,
        payload: Buffer.concat([header, content, footer]),
      };
    };

    const app = await buildApp(testConfig, { db: mockDb, storage: mockStorage });

    // Reject unsupported audio format (.wav)
    const wavForm = buildMultipart('clip.wav', 'audio/wav', Buffer.from('RIFF....WAVE'));
    const badRes = await app.inject({
      method: 'POST',
      url: '/api/admin/assets?kind=audio',
      headers: {
        'x-api-key': 'cms-test-key-123',
        'content-type': `multipart/form-data; boundary=${wavForm.boundary}`,
      },
      payload: wavForm.payload,
    });
    expect(badRes.statusCode).toBe(400);

    // Accept .ogg upload with normalized MIME
    const oggBytes = Buffer.from('OggS0123456789abcdef');
    const oggForm = buildMultipart('ambient.ogg', 'application/octet-stream', oggBytes);
    const oggRes = await app.inject({
      method: 'POST',
      url: '/api/admin/assets?kind=audio&name=Ambient',
      headers: {
        'x-api-key': 'cms-test-key-123',
        'content-type': `multipart/form-data; boundary=${oggForm.boundary}`,
      },
      payload: oggForm.payload,
    });
    expect(oggRes.statusCode).toBe(201);
    const uploaded = oggRes.json();
    expect(uploaded.kind).toBe('audio');
    expect(uploaded.mimeType).toBe('audio/ogg');

    // Serve HTTP byte Range for audio streaming/seeking
    const rangeRes = await app.inject({
      method: 'GET',
      url: `/api/assets/${uploaded.id}/file`,
      headers: { range: 'bytes=0-3' },
    });
    expect(rangeRes.statusCode).toBe(206);
    expect(rangeRes.headers['accept-ranges']).toBe('bytes');
    expect(rangeRes.headers['content-range']).toBe(`bytes 0-3/${oggBytes.byteLength}`);
    expect(rangeRes.rawPayload.toString()).toBe('OggS');

    // Invalid range -> 416
    const badRangeRes = await app.inject({
      method: 'GET',
      url: `/api/assets/${uploaded.id}/file`,
      headers: { range: 'bytes=999-1200' },
    });
    expect(badRangeRes.statusCode).toBe(416);

    await app.close();
  });

  it('includes resolved ambientAudioTracks in public exhibition payload', async () => {
    const exhibitionId = '66666666-6666-4666-8666-666666666666';
    const galleryId = '77777777-7777-4777-8777-777777777777';
    const track1Id = '88888888-8888-4888-8888-888888888888';
    const track2Id = '99999999-9999-4999-8999-999999999999';

    const mockExhibition = {
      id: exhibitionId,
      galleryId,
      slug: 'music-show',
      title: 'Music Show',
      subtitle: '',
      description: '',
      status: 'published',
      startsAt: null,
      endsAt: null,
      posterAssetId: null,
      themeConfig: {},
      sceneConfig: {
        autostartTour: true,
        ambientAudioVolume: 0.5,
        ambientAudioPlaylist: [
          { assetId: track1Id, title: 'Track One' },
          { assetId: track2Id, title: 'Track Two' },
        ],
      },
    };
    const mockGallery = {
      id: galleryId,
      name: 'Hall',
      slug: 'hall',
      modelType: 'procedural',
      proceduralConfig: { widthMeters: 10, depthMeters: 12, heightMeters: 4 },
      modelAssetId: null,
      modelMetadata: {},
    };

    const tableRows = new Map<unknown, unknown[]>([
      [exhibitions, [mockExhibition]],
      [galleries, [mockGallery]],
      [exhibitionPlacements, []],
      [galleryDecorationPlacements, []],
      [exhibitionDecorationPlacements, []],
      [decorations, []],
    ]);

    const mockDb = {
      select: () => ({
        from: (table: unknown) => {
          const rows = tableRows.get(table) ?? [];
          const query = Promise.resolve(rows) as Promise<unknown[]> & {
            where: () => Promise<unknown[]> & { limit: () => Promise<unknown[]> };
          };
          query.where = () => {
            const wherePromise = Promise.resolve(rows) as Promise<unknown[]> & {
              limit: () => Promise<unknown[]>;
            };
            wherePromise.limit = () => Promise.resolve(rows);
            return wherePromise;
          };
          return query;
        },
      }),
    } as unknown as Database;

    const app = await buildApp(testConfig, { db: mockDb });
    const res = await app.inject({ method: 'GET', url: '/api/public/exhibitions/music-show' });
    expect(res.statusCode).toBe(200);
    const payload = res.json();
    expect(payload.exhibition.sceneConfig.autostartTour).toBe(true);
    expect(payload.exhibition.sceneConfig.ambientAudioVolume).toBe(0.5);
    expect(payload.exhibition.ambientAudioTracks).toEqual([
      { assetId: track1Id, title: 'Track One', url: `/api/assets/${track1Id}/file` },
      { assetId: track2Id, title: 'Track Two', url: `/api/assets/${track2Id}/file` },
    ]);

    await app.close();
  });

  it('defaults MAX_UPLOAD_SIZE_MB to 200 and optimizes uploaded images to WebP', async () => {
    expect(testConfig.MAX_UPLOAD_SIZE_MB).toBe(200);

    const storedBuffers = new Map<string, Buffer>();
    let seq = 0;

    const mockStorage: StorageService = {
      put: async (filename, buffer) => {
        const storageKey = `img/${++seq}-${filename}`;
        storedBuffers.set(storageKey, buffer);
        return { storageKey, sizeBytes: buffer.byteLength, sha256: `sha-${seq}` };
      },
      get: async (storageKey) => storedBuffers.get(storageKey) ?? null,
      delete: async (storageKey) => {
        storedBuffers.delete(storageKey);
      },
    };

    const mockDb = {
      insert: () => ({
        values: (data: Record<string, unknown>) => ({
          returning: async () => [{ id: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb${seq}`, ...data }],
        }),
      }),
    } as unknown as Database;

    const pngBuffer = await sharp({
      create: { width: 1200, height: 600, channels: 4, background: { r: 30, g: 120, b: 200, alpha: 1 } },
    })
      .png()
      .toBuffer();

    const boundary = '----ArtGalleryImageBoundary';
    const buildForm = (filename: string, contentType: string, content: Buffer) =>
      Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
        ),
        content,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);

    const app = await buildApp(testConfig, { db: mockDb, storage: mockStorage });

    const webpRes = await app.inject({
      method: 'POST',
      url: '/api/admin/assets?kind=image&format=webp&maxDim=1024&quality=88',
      headers: {
        'x-api-key': 'cms-test-key-123',
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: buildForm('painting.png', 'image/png', pngBuffer),
    });
    expect(webpRes.statusCode).toBe(201);
    expect(webpRes.json()).toMatchObject({
      kind: 'image',
      mimeType: 'image/webp',
      widthPx: 1024,
      heightPx: 512,
      originalFilename: 'painting.png',
    });

    const origRes = await app.inject({
      method: 'POST',
      url: '/api/admin/assets?kind=image&format=original',
      headers: {
        'x-api-key': 'cms-test-key-123',
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: buildForm('painting.png', 'image/png', pngBuffer),
    });
    expect(origRes.statusCode).toBe(201);
    expect(origRes.json()).toMatchObject({
      kind: 'image',
      mimeType: 'image/png',
      widthPx: 1200,
      heightPx: 600,
    });

    await app.close();
  });

  it('resolves unique slugs by appending incremental numeric suffixes', () => {
    expect(resolveUniqueSlug('sunset', [])).toBe('sunset');
    expect(resolveUniqueSlug('sunset', ['sunset'])).toBe('sunset-2');
    expect(resolveUniqueSlug('sunset', ['sunset', 'sunset-2', 'sunset-3'])).toBe('sunset-4');
    const longBase = 'a'.repeat(120);
    const resolvedLong = resolveUniqueSlug(longBase, [longBase]);
    expect(resolvedLong.length).toBeLessThanOrEqual(120);
    expect(resolvedLong.endsWith('-2')).toBe(true);
  });

  it('lists and serves built-in skybox presets and includes them in the Dockerfile', async () => {
    const app = await buildApp(testConfig, { db: stubDb });

    const listRes = await app.inject({ method: 'GET', url: '/api/assets/skybox-presets' });
    expect(listRes.statusCode).toBe(200);
    const { items } = listRes.json() as {
      items: Array<{ id: string; filename: string; kind: 'image' | 'gltf'; label: string }>;
    };
    expect(items.length).toBeGreaterThan(0);

    const first = items[0]!;
    const fileRes = await app.inject({
      method: 'GET',
      url: `/api/assets/skybox-presets/${encodeURIComponent(first.filename)}`,
    });
    expect(fileRes.statusCode).toBe(200);
    expect(fileRes.rawPayload.byteLength).toBeGreaterThan(0);

    const invalidRes = await app.inject({
      method: 'GET',
      url: '/api/assets/skybox-presets/..%2Fpackage.json',
    });
    expect(invalidRes.statusCode).toBe(400);

    const dockerfilePath = path.resolve(process.cwd(), 'Dockerfile');
    const dockerfileContent = await fs.readFile(dockerfilePath, 'utf8');
    expect(dockerfileContent).toMatch(/COPY\s+assets\/skybox\s+\.\/assets\/skybox/);

    await app.close();
  });

  it('lists and serves built-in wall texture presets, supports legacy stem fallback, and includes them in Dockerfile', async () => {
    const app = await buildApp(testConfig, { db: stubDb });

    const listRes = await app.inject({ method: 'GET', url: '/api/assets/wall-textures' });
    expect(listRes.statusCode).toBe(200);
    const { items } = listRes.json() as {
      items: Array<{ id: string; filename: string; label: string }>;
    };
    expect(items.length).toBeGreaterThanOrEqual(15);

    const first = items[0]!;
    const fileRes = await app.inject({
      method: 'GET',
      url: `/api/assets/wall-textures/${encodeURIComponent(first.filename)}`,
    });
    expect(fileRes.statusCode).toBe(200);
    expect(fileRes.headers['content-type']).toBe('image/webp');
    expect(fileRes.rawPayload.byteLength).toBeGreaterThan(0);

    // Legacy stem fallback for existing DB records ("raw_concrete" -> "raw_concrete.webp")
    const legacyRes = await app.inject({
      method: 'GET',
      url: '/api/assets/wall-textures/raw_concrete',
    });
    expect(legacyRes.statusCode).toBe(200);
    expect(legacyRes.rawPayload.byteLength).toBeGreaterThan(0);

    const invalidRes = await app.inject({
      method: 'GET',
      url: '/api/assets/wall-textures/..%2Fpackage.json',
    });
    expect(invalidRes.statusCode).toBe(400);

    const dockerfilePath = path.resolve(process.cwd(), 'Dockerfile');
    const dockerfileContent = await fs.readFile(dockerfilePath, 'utf8');
    expect(dockerfileContent).toMatch(/COPY\s+assets\/wall-textures\s+\.\/assets\/wall-textures/);

    await app.close();
  });

  it('lists and serves built-in floor texture presets, supports legacy stem fallback, and includes them in Dockerfile', async () => {
    const app = await buildApp(testConfig, { db: stubDb });

    const listRes = await app.inject({ method: 'GET', url: '/api/assets/floor-textures' });
    expect(listRes.statusCode).toBe(200);
    const { items } = listRes.json() as {
      items: Array<{ id: string; filename: string; label: string }>;
    };
    expect(items.length).toBeGreaterThanOrEqual(12);

    const first = items[0]!;
    const fileRes = await app.inject({
      method: 'GET',
      url: `/api/assets/floor-textures/${encodeURIComponent(first.filename)}`,
    });
    expect(fileRes.statusCode).toBe(200);
    expect(fileRes.headers['content-type']).toBe('image/webp');
    expect(fileRes.rawPayload.byteLength).toBeGreaterThan(0);

    // Legacy stem fallback for existing DB records ("charcoal_tiles" -> "charcoal_tiles.webp")
    const legacyRes = await app.inject({
      method: 'GET',
      url: '/api/assets/floor-textures/charcoal_tiles',
    });
    expect(legacyRes.statusCode).toBe(200);
    expect(legacyRes.rawPayload.byteLength).toBeGreaterThan(0);

    const invalidRes = await app.inject({
      method: 'GET',
      url: '/api/assets/floor-textures/..%2Fpackage.json',
    });
    expect(invalidRes.statusCode).toBe(400);

    const dockerfilePath = path.resolve(process.cwd(), 'Dockerfile');
    const dockerfileContent = await fs.readFile(dockerfilePath, 'utf8');
    expect(dockerfileContent).toMatch(/COPY\s+assets\/floor-textures\s+\.\/assets\/floor-textures/);

    await app.close();
  });

  it('lists and serves built-in material texture presets, supports stem fallback, and includes them in Dockerfile', async () => {
    const app = await buildApp(testConfig, { db: stubDb });

    const listRes = await app.inject({ method: 'GET', url: '/api/assets/material-textures' });
    expect(listRes.statusCode).toBe(200);
    const { items } = listRes.json() as {
      items: Array<{ id: string; filename: string; label: string }>;
    };
    expect(items.length).toBeGreaterThanOrEqual(14);

    const first = items[0]!;
    const fileRes = await app.inject({
      method: 'GET',
      url: `/api/assets/material-textures/${encodeURIComponent(first.filename)}`,
    });
    expect(fileRes.statusCode).toBe(200);
    expect(fileRes.headers['content-type']).toBe('image/webp');
    expect(fileRes.rawPayload.byteLength).toBeGreaterThan(0);

    // Stem fallback without extension (e.g. "carrara_marble" -> "carrara_marble.webp")
    const stem = first.filename.replace(/\.[^.]+$/, '');
    const stemRes = await app.inject({
      method: 'GET',
      url: `/api/assets/material-textures/${encodeURIComponent(stem)}`,
    });
    expect(stemRes.statusCode).toBe(200);
    expect(stemRes.rawPayload.byteLength).toBeGreaterThan(0);

    const invalidRes = await app.inject({
      method: 'GET',
      url: '/api/assets/material-textures/..%2Fpackage.json',
    });
    expect(invalidRes.statusCode).toBe(400);

    const dockerfilePath = path.resolve(process.cwd(), 'Dockerfile');
    const dockerfileContent = await fs.readFile(dockerfilePath, 'utf8');
    expect(dockerfileContent).toMatch(/COPY\s+assets\/material-textures\s+\.\/assets\/material-textures/);

    await app.close();
  });

  it('resolves the repository root from module location regardless of working directory', async () => {
    const repoRoot = resolveRepoRoot();
    const rootPkg = path.join(repoRoot, 'package.json');
    const stat = await fs.stat(rootPkg);
    expect(stat.isFile()).toBe(true);
    expect(resolveRepoRoot('file:///app/packages/server/dist/app.js')).toBe('/app');
  });

  it('includes an inline first-paint boot loading overlay in viewer, backoffice, and artist index.html', async () => {
    const repoRoot = resolveRepoRoot();
    const targets = [
      { file: 'packages/viewer/index.html', rootId: 'app', cls: 'ag-boot-overlay' },
      { file: 'packages/backoffice/index.html', rootId: 'backoffice-root', cls: 'bo-boot-overlay' },
      { file: 'packages/artist/index.html', rootId: 'artist-root', cls: 'ar-boot-overlay' },
    ];
    for (const target of targets) {
      const html = await fs.readFile(path.join(repoRoot, target.file), 'utf8');
      expect(html).toContain(`id="${target.rootId}"`);
      expect(html).toContain(`class="${target.cls}"`);
      expect(html).toContain('prefers-reduced-motion');
    }
  });
});
