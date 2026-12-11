import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { AppConfig } from './config.js';
import { createDb, type Database } from './db/index.js';
import { seedInitialDataset } from './db/starterSeed.js';
import { createStorageService, type StorageService } from './storage.js';
import { MailService } from './mailer.js';
import { bootstrapInitialOwner } from './auth/bootstrap.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerAssetRoutes } from './routes/assets.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerAdminUserRoutes } from './routes/adminUsers.js';
import { registerAdminMailRoutes } from './routes/adminMail.js';
import { registerAdminCallRoutes } from './routes/adminCalls.js';
import { registerAdminSalesRoutes } from './routes/adminSales.js';
import { registerAdminInstanceRoutes } from './routes/adminInstance.js';
import { registerAnalyticsRoutes } from './routes/analytics.js';
import { registerInboundWebhookRoutes } from './routes/webhooksInbound.js';
import { registerStripeCheckoutRoutes } from './routes/stripeCheckout.js';
import { registerArtistRoutes } from './routes/artist.js';
import { registerAIRoutes } from './routes/ai.js';
import { registerGuestbookRoutes } from './routes/guestbook.js';
import { registerMultiplayerRoutes } from './routes/multiplayer.js';
import { registerPdfExportRoutes } from './routes/pdfExport.js';
import { registerPublicRoutes } from './routes/public.js';
import { registerSeoRoutes, renderSeoViewerHtml } from './seo.js';

export interface BuildAppOptions {
  db?: Database;
  storage?: StorageService;
  mailer?: MailService;
  skipBootstrap?: boolean;
}

export function resolveRepoRoot(moduleUrl: string = import.meta.url): string {
  const currentDir = path.dirname(fileURLToPath(moduleUrl));
  return path.resolve(currentDir, '../../..');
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
      fileSize: config.MAX_UPLOAD_SIZE_MB * 1024 * 1024,
    },
  });

  await app.register(websocket);

  let poolToClose: { end: () => Promise<void> } | null = null;
  let db = options.db;
  if (!db) {
    const created = createDb(config.DATABASE_URL);
    db = created.db;
    poolToClose = created.pool;
  }

  const storage = options.storage ?? createStorageService(config);
  const mailer = options.mailer ?? new MailService(db, config);

  app.get('/api/health', async () => {
    return { status: 'ok', service: 'art-gallery-server', timestamp: new Date().toISOString() };
  });

  registerAuthRoutes(app, config, db, mailer);
  registerAssetRoutes(app, db, storage, config);
  registerAdminRoutes(app, db, config);
  registerAdminUserRoutes(app, db, config, mailer);
  registerAdminMailRoutes(app, db, config, mailer);
  registerAdminCallRoutes(app, db, config, mailer);
  registerAdminSalesRoutes(app, db, config);
  registerAdminInstanceRoutes(app, db, storage, config);
  registerAnalyticsRoutes(app, db, config);
  registerInboundWebhookRoutes(app, db, config);
  registerStripeCheckoutRoutes(app, db, config, mailer);
  registerArtistRoutes(app, db, storage, config);
  registerAIRoutes(app, db, storage, config);
  registerGuestbookRoutes(app, db, config);
  registerMultiplayerRoutes(app, db, config);
  registerPdfExportRoutes(app, db, storage, config);
  registerPublicRoutes(app, db, config, mailer);
  registerSeoRoutes(app, db, config);

  // Automatic migrations, first-admin onboarding, and starter dataset in non-test environments
  if (!options.skipBootstrap && config.NODE_ENV !== 'test') {
    if (config.AUTO_MIGRATE) {
      try {
        const currentDir = path.dirname(fileURLToPath(import.meta.url));
        const migrationsFolder = path.resolve(currentDir, '../drizzle');
        if (fs.existsSync(migrationsFolder)) {
          await migrate(db, { migrationsFolder });
          app.log.info('Database migrations verified/applied.');
        }
      } catch (err) {
        app.log.warn({ err }, 'Automatic database migration failed (ensure PostgreSQL is reachable)');
      }
    }

    try {
      const bootstrap = await bootstrapInitialOwner(db, config);
      if (bootstrap.status === 'seeded_owner') {
        app.log.info({ ownerEmail: bootstrap.ownerEmail }, 'Bootstrapped initial owner account from ADMIN_EMAIL');
      } else if (bootstrap.status === 'setup_required') {
        app.log.warn(
          { ownerEmail: bootstrap.ownerEmail, setupUrl: bootstrap.setupUrl },
          'First-run setup required! Open the setupUrl or sign in with Google OAuth using ADMIN_EMAIL.',
        );
      }
    } catch (err) {
      app.log.warn({ err }, 'Skipping automatic owner bootstrap (database may not be migrated yet)');
    }

    if (config.SEED_INITIAL_DATA) {
      try {
        const seedRes = await seedInitialDataset(db, storage);
        if (seedRes.seeded) {
          app.log.info(
            { exhibitionSlug: seedRes.exhibitionSlug },
            'Seeded initial starter gallery dataset (set SEED_INITIAL_DATA=false to start empty)',
          );
        }
      } catch (err) {
        app.log.warn({ err }, 'Skipping initial starter dataset seed');
      }
    }
  }

  // In production / Docker, serve built SPA bundles for /, /backoffice, and /artist from one container
  if (config.NODE_ENV === 'production') {
    const repoRoot = resolveRepoRoot();
    const viewerDist = path.resolve(repoRoot, 'packages/viewer/dist');
    const backofficeDist = path.resolve(repoRoot, 'packages/backoffice/dist');
    const artistDist = path.resolve(repoRoot, 'packages/artist/dist');

    if (fs.existsSync(backofficeDist)) {
      await app.register(fastifyStatic, {
        root: backofficeDist,
        prefix: '/backoffice/',
        decorateReply: false,
      });
    }
    if (fs.existsSync(artistDist)) {
      await app.register(fastifyStatic, {
        root: artistDist,
        prefix: '/artist/',
        decorateReply: false,
      });
    }
    if (fs.existsSync(viewerDist)) {
      await app.register(fastifyStatic, {
        root: viewerDist,
        prefix: '/',
        index: false,
        decorateReply: true,
      });

      const viewerIndexPath = path.join(viewerDist, 'index.html');
      if (fs.existsSync(viewerIndexPath)) {
        const viewerBaseHtml = fs.readFileSync(viewerIndexPath, 'utf8');
        app.get('/', async (request, reply) => {
          const rendered = await renderSeoViewerHtml(
            db,
            config,
            viewerBaseHtml,
            '/',
            request.headers['accept-language'],
          );
          if (rendered.robotsHeader) {
            reply.header('X-Robots-Tag', rendered.robotsHeader);
          }
          return reply.status(rendered.statusCode).type('text/html; charset=utf-8').send(rendered.html);
        });
      }
    }

    app.setNotFoundHandler(async (request, reply) => {
      if (request.url.startsWith('/api/')) {
        return reply.status(404).send({ error: 'Not found' });
      }
      if (request.url.startsWith('/backoffice') && fs.existsSync(path.join(backofficeDist, 'index.html'))) {
        return reply
          .header('X-Robots-Tag', 'noindex, nofollow')
          .type('text/html; charset=utf-8')
          .send(fs.readFileSync(path.join(backofficeDist, 'index.html')));
      }
      if (request.url.startsWith('/artist') && fs.existsSync(path.join(artistDist, 'index.html'))) {
        return reply
          .header('X-Robots-Tag', 'noindex, nofollow')
          .type('text/html; charset=utf-8')
          .send(fs.readFileSync(path.join(artistDist, 'index.html')));
      }
      const viewerIndexPath = path.join(viewerDist, 'index.html');
      if (fs.existsSync(viewerIndexPath)) {
        const viewerBaseHtml = fs.readFileSync(viewerIndexPath, 'utf8');
        const rendered = await renderSeoViewerHtml(
          db,
          config,
          viewerBaseHtml,
          request.url,
          request.headers['accept-language'],
        );
        if (rendered.robotsHeader) {
          reply.header('X-Robots-Tag', rendered.robotsHeader);
        }
        return reply.status(rendered.statusCode).type('text/html; charset=utf-8').send(rendered.html);
      }
      return reply.status(404).send({ error: 'Not found' });
    });
  }

  if (poolToClose) {
    app.addHook('onClose', async () => {
      await poolToClose.end();
    });
  }

  return app;
}
