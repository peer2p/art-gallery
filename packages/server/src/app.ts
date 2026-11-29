import Fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import type { AppConfig } from './config.js';
import { createDb, type Database } from './db/index.js';
import { createStorageService, type StorageService } from './storage.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerAssetRoutes } from './routes/assets.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerPublicRoutes } from './routes/public.js';

export interface BuildAppOptions {
  db?: Database;
  storage?: StorageService;
}

export async function buildApp(config: AppConfig, options: BuildAppOptions = {}) {
  const app = Fastify({
    logger: config.NODE_ENV !== 'test',
  });

  await app.register(cors, {
    origin: true,
    credentials: true,
  });

  await app.register(cookie, {
    secret: config.SESSION_SECRET,
  });

  await app.register(multipart, {
    limits: {
      fileSize: 100 * 1024 * 1024, // 100 MB (GLB models / hi-res art)
    },
  });

  let poolToClose: { end: () => Promise<void> } | null = null;
  let db = options.db;
  if (!db) {
    const created = createDb(config.DATABASE_URL);
    db = created.db;
    poolToClose = created.pool;
  }

  const storage = options.storage ?? createStorageService(config);

  app.get('/api/health', async () => {
    return { status: 'ok', service: 'art-gallery-server', timestamp: new Date().toISOString() };
  });

  registerAuthRoutes(app, config);
  registerAssetRoutes(app, db, storage, config);
  registerAdminRoutes(app, db, config);
  registerPublicRoutes(app, db, config);

  if (poolToClose) {
    app.addHook('onClose', async () => {
      await poolToClose.end();
    });
  }

  return app;
}
