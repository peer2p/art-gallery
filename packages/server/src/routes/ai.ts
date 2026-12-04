import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  aiEndpointProbeSchema,
  aiSettingsSchema,
  generateArtworkDescriptionSchema,
  type AISettings,
  type AISettingsPublicResponse,
  type GenerateArtworkDescriptionInput,
} from '@art-gallery/shared';
import { requireAdmin, requireArtist, requireRole } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import { artists, artworks, assets, instanceSettings } from '../db/schema.js';
import type { StorageService } from '../storage.js';
import {
  discoverAIModels,
  generateArtworkDescription,
  getEffectiveAISettings,
  prepareVisionImageDataUrl,
  testAIConnection,
  type ArtistContextForAI,
  type ArtworkContextForAI,
  type FetchFn,
} from '../aiService.js';

function toPublicAISettings(settings: AISettings): AISettingsPublicResponse {
  return {
    ...settings,
    apiKey: '',
    hasApiKey: Boolean(settings.apiKey),
  };
}

export interface RegisterAIRoutesOptions {
  fetchImpl?: FetchFn;
}

export function registerAIRoutes(
  app: FastifyInstance,
  db: Database,
  storage: StorageService,
  config: AppConfig,
  options: RegisterAIRoutesOptions = {},
): void {
  const adminGuard = requireAdmin(config, db);
  const artistGuard = requireArtist(config, db);
  const anyAuthGuard = requireRole(['owner', 'staff', 'artist'], config, db);
  const fetchImpl = options.fetchImpl ?? fetch;

  async function resolveImageDataUrl(params: {
    imageDataUrl?: string | null;
    primaryAssetId?: string | null;
    maxDim?: number;
  }): Promise<string | null> {
    const direct = (params.imageDataUrl || '').trim();
    if (direct && /^data:image\/[^;]+;base64,/i.test(direct)) {
      const match = /^data:([^;]+);base64,(.+)$/i.exec(direct);
      if (match) {
        const buf = Buffer.from(match[2], 'base64');
        return prepareVisionImageDataUrl(buf, match[1], params.maxDim);
      }
      return direct;
    }

    if (!params.primaryAssetId) return null;
    const [asset] = await db
      .select()
      .from(assets)
      .where(eq(assets.id, params.primaryAssetId))
      .limit(1);
    if (!asset || asset.kind !== 'image') return null;

    const buffer = await storage.get(asset.storageKey);
    if (!buffer) return null;
    return prepareVisionImageDataUrl(buffer, asset.mimeType, params.maxDim);
  }

  async function handleGenerateDescription(
    input: GenerateArtworkDescriptionInput,
    options: { forcedArtistId?: string | null },
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const settings = await getEffectiveAISettings(db);
    if (!settings.enabled || !settings.baseUrl.trim() || !settings.model.trim()) {
      return {
        status: 400,
        body: { error: 'AI is not enabled or configured in settings' },
      };
    }

    let dbArtwork: typeof artworks.$inferSelect | null = null;
    if (input.artworkId) {
      const [found] = await db
        .select()
        .from(artworks)
        .where(eq(artworks.id, input.artworkId))
        .limit(1);
      if (!found) {
        return { status: 404, body: { error: 'Artwork not found' } };
      }
      if (options.forcedArtistId && found.artistId !== options.forcedArtistId) {
        return { status: 403, body: { error: 'Forbidden' } };
      }
      dbArtwork = found;
    }

    const effectiveArtistId = options.forcedArtistId ?? input.artistId ?? dbArtwork?.artistId ?? null;
    let artistContext: ArtistContextForAI | null = null;
    if (effectiveArtistId) {
      const [artistRow] = await db
        .select()
        .from(artists)
        .where(eq(artists.id, effectiveArtistId))
        .limit(1);
      if (artistRow) {
        artistContext = {
          name: artistRow.name,
          shortBio: artistRow.shortBio,
          bio: artistRow.bio,
          location: artistRow.location,
          birthYear: artistRow.birthYear,
          website: artistRow.website,
        };
      }
    }

    const effectiveAssetId = input.primaryAssetId ?? dbArtwork?.primaryAssetId ?? null;
    const imageDataUrl = await resolveImageDataUrl({
      imageDataUrl: input.imageDataUrl,
      primaryAssetId: effectiveAssetId,
      maxDim: settings.visionMaxDim,
    });

    const artworkContext: ArtworkContextForAI = {
      title: input.title || dbArtwork?.title || '',
      kind: input.kind || dbArtwork?.kind || 'painting',
      medium: input.medium ?? dbArtwork?.medium ?? null,
      year: input.year ?? dbArtwork?.year ?? null,
      workNumber: input.workNumber ?? dbArtwork?.workNumber ?? null,
      widthCm: input.widthCm ?? dbArtwork?.widthCm ?? null,
      heightCm: input.heightCm ?? dbArtwork?.heightCm ?? null,
      depthCm: input.depthCm ?? dbArtwork?.depthCm ?? null,
      editionSize: input.editionSize ?? dbArtwork?.editionSize ?? null,
      saleStatus: input.saleStatus ?? dbArtwork?.saleStatus ?? null,
      priceCents: input.priceCents ?? dbArtwork?.priceCents ?? null,
      currency: input.currency ?? dbArtwork?.currency ?? 'EUR',
      canvasColor: input.canvasColor ?? dbArtwork?.canvasColor ?? null,
      existingDescription: input.existingDescription ?? dbArtwork?.description ?? null,
    };

    try {
      const result = await generateArtworkDescription({
        settings,
        artwork: artworkContext,
        artist: artistContext,
        imageDataUrl,
        locale: input.locale,
        fetchImpl,
      });
      return {
        status: 200,
        body: {
          description: result.description,
          model: result.model,
          usedImage: Boolean(imageDataUrl),
        },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        status: 502,
        body: { error: message },
      };
    }
  }

  // Lightweight status check for both Backoffice and Artist Portal
  app.get('/api/ai/status', { preHandler: anyAuthGuard }, async () => {
    const settings = await getEffectiveAISettings(db);
    return {
      configured: Boolean(settings.enabled && settings.baseUrl.trim() && settings.model.trim()),
      model: settings.enabled ? settings.model : '',
    };
  });

  // --- Admin AI Settings ---
  app.get('/api/admin/settings/ai', { preHandler: adminGuard }, async () => {
    const settings = await getEffectiveAISettings(db);
    return toPublicAISettings(settings);
  });

  app.put('/api/admin/settings/ai', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = aiSettingsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid AI settings payload', details: parsed.error.flatten() });
    }

    const current = await getEffectiveAISettings(db);
    const { clearApiKey, ...rest } = parsed.data;
    const nextApiKey = clearApiKey
      ? ''
      : rest.apiKey.trim()
        ? rest.apiKey.trim()
        : current.apiKey;

    const normalized: AISettings = {
      ...rest,
      apiKey: nextApiKey,
    };

    const [existing] = await db
      .select({ id: instanceSettings.id })
      .from(instanceSettings)
      .where(eq(instanceSettings.id, 1))
      .limit(1);

    if (!existing) {
      await db.insert(instanceSettings).values({ id: 1, aiSettings: normalized });
    } else {
      await db
        .update(instanceSettings)
        .set({ aiSettings: normalized, updatedAt: new Date() })
        .where(eq(instanceSettings.id, 1));
    }

    return toPublicAISettings(normalized);
  });

  // Test connection with submitted (possibly unsaved) settings
  app.post('/api/admin/settings/ai/test', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = aiEndpointProbeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid AI probe payload', details: parsed.error.flatten() });
    }

    const current = await getEffectiveAISettings(db);
    const probeConfig: Partial<AISettings> = {
      ...parsed.data,
      apiKey: parsed.data.apiKey?.trim() || current.apiKey,
    };

    const result = await testAIConnection(probeConfig, fetchImpl);
    return result;
  });

  // Discover available models from endpoint
  app.post('/api/admin/settings/ai/models', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = aiEndpointProbeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid AI probe payload', details: parsed.error.flatten() });
    }

    const current = await getEffectiveAISettings(db);
    const probeConfig: Partial<AISettings> = {
      ...parsed.data,
      apiKey: parsed.data.apiKey?.trim() || current.apiKey,
    };

    try {
      return await discoverAIModels(probeConfig, fetchImpl);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return reply.status(502).send({ error: message });
    }
  });

  // Admin: generate artwork description
  app.post('/api/admin/ai/generate-artwork-description', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = generateArtworkDescriptionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid artwork description payload', details: parsed.error.flatten() });
    }
    const result = await handleGenerateDescription(parsed.data, {});
    return reply.status(result.status).send(result.body);
  });

  // Artist Portal: generate artwork description for own artwork
  app.post('/api/artist/ai/generate-artwork-description', { preHandler: artistGuard }, async (request, reply) => {
    const parsed = generateArtworkDescriptionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid artwork description payload', details: parsed.error.flatten() });
    }
    const result = await handleGenerateDescription(parsed.data, {
      forcedArtistId: request.authUser?.artistId ?? null,
    });
    return reply.status(result.status).send(result.body);
  });
}
