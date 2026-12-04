import { describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import sharp from 'sharp';
import { loadConfig } from '../config.js';
import type { Database } from '../db/index.js';
import { artists, artworks, assets, instanceSettings } from '../db/schema.js';
import type { StorageService } from '../storage.js';
import { registerAIRoutes } from './ai.js';
import { normalizeGeneratedDescriptionHtml, prepareVisionImageDataUrl } from '../aiService.js';

function createMockDb() {
  let settingsRow: Record<string, unknown> | null = {
    id: 1,
    aiSettings: null,
  };

  const artistRow = {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Clara Weber',
    shortBio: 'Berlin-based abstract painter',
    bio: 'Clara Weber explores color fields and architectural light.',
    location: 'Berlin, Germany',
    birthYear: 1984,
    website: 'https://claraweber.art',
  };

  const assetRow = {
    id: '22222222-2222-4222-8222-222222222222',
    kind: 'image',
    mimeType: 'image/jpeg',
    storageKey: 'ab/sample.jpg',
  };

  const artworkRow = {
    id: '33333333-3333-4333-8333-333333333333',
    artistId: artistRow.id,
    primaryAssetId: assetRow.id,
    title: 'Golden Horizon',
    kind: 'painting',
    medium: 'Oil on linen',
    year: '2025',
    workNumber: 'CW-2025-04',
    widthCm: 120,
    heightCm: 90,
    depthCm: 3,
    editionSize: 1,
    saleStatus: 'for_sale',
    priceCents: 240000,
    currency: 'EUR',
    canvasColor: '#f0ece1',
    description: '',
  };

  const makeChain = (rows: unknown[]) => {
    const chain: Record<string, unknown> = {
      from: () => chain,
      where: () => chain,
      limit: () => Promise.resolve(rows),
      then: (resolve: (v: unknown) => void) => Promise.resolve(rows).then(resolve),
    };
    return chain;
  };

  const db = {
    select: () => ({
      from: (table: unknown) => {
        if (table === instanceSettings) return makeChain(settingsRow ? [settingsRow] : []);
        if (table === artists) return makeChain([artistRow]);
        if (table === assets) return makeChain([assetRow]);
        if (table === artworks) return makeChain([artworkRow]);
        return makeChain([]);
      },
    }),
    insert: (table: unknown) => ({
      values: (vals: Record<string, unknown>) => {
        if (table === instanceSettings) {
          settingsRow = { id: 1, ...vals };
        }
        return Promise.resolve([settingsRow]);
      },
    }),
    update: (table: unknown) => ({
      set: (vals: Record<string, unknown>) => ({
        where: () => {
          if (table === instanceSettings && settingsRow) {
            Object.assign(settingsRow, vals);
          }
          return Promise.resolve([settingsRow]);
        },
      }),
    }),
  } as unknown as Database;

  const storage: StorageService = {
    put: vi.fn(),
    get: vi.fn().mockResolvedValue(Buffer.from('fake-jpeg-bytes')),
    delete: vi.fn(),
  };

  return { db, storage, artistRow, artworkRow };
}

describe('@art-gallery/server AI routes', () => {
  const config = loadConfig({
    NODE_ENV: 'test',
    CMS_API_KEY: 'test-admin-key',
  });

  it('saves, masks, and preserves API keys in AI settings', async () => {
    const { db, storage } = createMockDb();
    const app = Fastify();
    await app.register(cookie, { secret: config.SESSION_SECRET });
    registerAIRoutes(app, db, storage, config);

    const headers = { 'x-api-key': 'test-admin-key' };

    const putRes = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings/ai',
      headers,
      payload: {
        enabled: true,
        protocol: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-super-secret',
        model: 'gpt-4o',
        descriptionPromptSuffix: 'Museum catalogue style, 3 sentences.',
      },
    });
    expect(putRes.statusCode).toBe(200);
    expect(putRes.json()).toMatchObject({
      enabled: true,
      apiKey: '',
      hasApiKey: true,
      model: 'gpt-4o',
      descriptionPromptSuffix: 'Museum catalogue style, 3 sentences.',
    });

    // Updating without apiKey preserves existing key
    const putRes2 = await app.inject({
      method: 'PUT',
      url: '/api/admin/settings/ai',
      headers,
      payload: {
        enabled: true,
        protocol: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: '',
        model: 'gpt-4.1',
        descriptionPromptSuffix: 'Poetic tone.',
      },
    });
    expect(putRes2.statusCode).toBe(200);
    expect(putRes2.json().hasApiKey).toBe(true);

    const statusRes = await app.inject({
      method: 'GET',
      url: '/api/ai/status',
      headers,
    });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json()).toEqual({ configured: true, model: 'gpt-4.1' });

    await app.close();
  });

  it('tests connection and discovers models against an HTTP OpenAI-compatible endpoint', async () => {
    const { db, storage } = createMockDb();
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'gpt-4o' }, { id: 'gpt-4.1' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          model: 'gpt-4o',
          choices: [{ message: { role: 'assistant', content: 'OK' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const app = Fastify();
    await app.register(cookie, { secret: config.SESSION_SECRET });
    registerAIRoutes(app, db, storage, config, { fetchImpl: fetchMock as typeof fetch });
    const headers = { 'x-api-key': 'test-admin-key' };

    const modelsRes = await app.inject({
      method: 'POST',
      url: '/api/admin/settings/ai/models',
      headers,
      payload: { protocol: 'openai', baseUrl: 'http://127.0.0.1:8787/api/antigravity/v1' },
    });
    expect(modelsRes.statusCode).toBe(200);
    expect(modelsRes.json().models).toEqual(['gpt-4o', 'gpt-4.1']);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://127.0.0.1:8787/api/antigravity/v1/models');

    const testRes = await app.inject({
      method: 'POST',
      url: '/api/admin/settings/ai/test',
      headers,
      payload: { protocol: 'openai', baseUrl: 'http://127.0.0.1:8787/api/antigravity/v1', model: 'gpt-4o' },
    });
    expect(testRes.statusCode).toBe(200);
    expect(testRes.json()).toMatchObject({ ok: true, model: 'gpt-4o', reply: 'OK' });

    await app.close();
  });

  it('sends artwork metadata, artist bio, prompt suffix, and artwork image when generating a description', async () => {
    const { db, storage, artworkRow } = createMockDb();
    let capturedBody: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          model: 'gemini-3.8-flash-medium',
          choices: [
            {
              message: {
                role: 'assistant',
                content:
                  '```html\n<p style="color:red" class="intro">Warme <strong>Goldtöne</strong> durchziehen die Leinwand von Clara Weber.</p>\n```',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const app = Fastify();
    await app.register(cookie, { secret: config.SESSION_SECRET });
    registerAIRoutes(app, db, storage, config, { fetchImpl: fetchMock as typeof fetch });
    const headers = { 'x-api-key': 'test-admin-key' };

    await app.inject({
      method: 'PUT',
      url: '/api/admin/settings/ai',
      headers,
      payload: {
        enabled: true,
        protocol: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        model: 'gpt-4o',
        descriptionPromptSuffix: 'Schreibe sehr poetisch in 2 Sätzen.',
      },
    });

    const genRes = await app.inject({
      method: 'POST',
      url: '/api/admin/ai/generate-artwork-description',
      headers,
      payload: {
        artworkId: artworkRow.id,
        locale: 'de',
        title: 'Golden Horizon',
        kind: 'painting',
        medium: 'Oil on linen',
        year: '2025',
      },
    });

    expect(genRes.statusCode).toBe(200);
    expect(genRes.json()).toEqual({
      description: '<p>Warme <strong>Goldtöne</strong> durchziehen die Leinwand von Clara Weber.</p>',
      model: 'gemini-3.8-flash-medium',
      usedImage: true,
    });

    const messages = (capturedBody as { messages: Array<{ role: string; content: unknown }> } | null)?.messages ?? [];
    expect(messages).toHaveLength(2);
    expect(String(messages[0].content)).toContain('simple, semantic HTML without any styles');
    expect(String(messages[0].content)).toContain('inline style attributes');
    expect(String(messages[0].content)).toContain('do NOT repeat or list these metadata facts');
    const userParts = messages[1].content as Array<{ type: string; text?: string; image_url?: { url: string } }>;
    expect(userParts[0].type).toBe('text');
    expect(userParts[0].text).toContain('Golden Horizon');
    expect(userParts[0].text).toContain('Oil on linen');
    expect(userParts[0].text).toContain('Clara Weber');
    expect(userParts[0].text).toContain('Schreibe sehr poetisch in 2 Sätzen.');
    expect(userParts[1].type).toBe('image_url');
    expect(userParts[1].image_url?.url).toMatch(/^data:image\//);

    await app.close();
  });

  it('normalizes generated HTML by stripping fences, styles, classes, scripts, and wrapping plain text', () => {
    expect(
      normalizeGeneratedDescriptionHtml(
        '```html\n<div class="box"><p style="font-size:20px" onclick="x()">Text <em>kursiv</em></p><script>bad()</script></div>\n```',
      ),
    ).toBe('<div><p>Text <em>kursiv</em></p></div>');

    expect(normalizeGeneratedDescriptionHtml('Absatz eins.\n\nAbsatz zwei.')).toBe(
      '<p>Absatz eins.</p><p>Absatz zwei.</p>',
    );
  });

  it('resizes vision images proportionally without distortion to the configured max dimension', async () => {
    const rawPng = await sharp({
      create: { width: 1600, height: 800, channels: 3, background: { r: 180, g: 120, b: 60 } },
    })
      .png()
      .toBuffer();

    const dataUrl = await prepareVisionImageDataUrl(rawPng, 'image/png', 512);
    expect(dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);

    const outBuf = Buffer.from(dataUrl.split(',')[1] ?? '', 'base64');
    const meta = await sharp(outBuf).metadata();
    expect(meta.width).toBe(512);
    expect(meta.height).toBe(256);
  });
});
