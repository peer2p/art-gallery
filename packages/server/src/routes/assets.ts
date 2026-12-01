import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { assetKindSchema, type AssetKind } from '@art-gallery/shared';
import { requireAdmin } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import { assets } from '../db/schema.js';
import type { StorageService } from '../storage.js';

function inferAssetKind(mimeType: string, filename: string): AssetKind {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.glb') || lower.endsWith('.gltf') || mimeType.includes('gltf')) return 'model_gltf';
  if (lower.endsWith('.woff2') || lower.endsWith('.woff') || lower.endsWith('.ttf')) return 'font';
  if (mimeType.startsWith('audio/')) return 'audio';
  return 'image';
}

export function registerAssetRoutes(
  app: FastifyInstance,
  db: Database,
  storage: StorageService,
  config: AppConfig,
): void {
  const adminGuard = requireAdmin(config);

  app.get('/api/admin/assets', { preHandler: adminGuard }, async () => {
    const rows = await db.select().from(assets).orderBy(desc(assets.createdAt));
    return rows.map((row) => ({
      ...row,
      url: `/api/assets/${row.id}/file`,
    }));
  });

  app.post('/api/admin/assets', { preHandler: adminGuard }, async (request, reply) => {
    const file = await request.file();
    if (!file) {
      return reply.status(400).send({ error: 'No file uploaded' });
    }

    const buffer = await file.toBuffer();
    const stored = await storage.put(file.filename, buffer);

    const query = request.query as { kind?: string; name?: string } | undefined;
    const parsedKind = assetKindSchema.safeParse(query?.kind);
    const kind: AssetKind = parsedKind.success
      ? parsedKind.data
      : inferAssetKind(file.mimetype, file.filename);
    const customName = typeof query?.name === 'string' && query.name.trim() ? query.name.trim().slice(0, 160) : null;

    const [created] = await db
      .insert(assets)
      .values({
        kind,
        storageKey: stored.storageKey,
        mimeType: file.mimetype || 'application/octet-stream',
        sizeBytes: stored.sizeBytes,
        name: customName,
        originalFilename: file.filename,
        sha256: stored.sha256,
        variants: {},
      })
      .returning();

    return reply.status(201).send({
      ...created,
      url: `/api/assets/${created.id}/file`,
    });
  });

  app.get<{ Params: { id: string } }>('/api/assets/:id/file', async (request, reply) => {
    const [asset] = await db.select().from(assets).where(eq(assets.id, request.params.id)).limit(1);
    if (!asset) {
      return reply.status(404).send({ error: 'Asset not found' });
    }

    const data = await storage.get(asset.storageKey);
    if (!data) {
      return reply.status(404).send({ error: 'Asset file missing in storage' });
    }

    return reply
      .header('Content-Type', asset.mimeType)
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .send(data);
  });
}
