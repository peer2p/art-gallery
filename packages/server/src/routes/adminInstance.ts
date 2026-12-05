import type { FastifyInstance } from 'fastify';
import { requireOwner } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import type { StorageService } from '../storage.js';
import {
  exportInstanceArchive,
  importInstanceArchive,
  inspectInstanceArchive,
  InstanceTransferError,
} from '../instanceTransfer.js';

function parseBooleanFlag(value: unknown): boolean | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes') return true;
  if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
  return undefined;
}

export function registerAdminInstanceRoutes(
  app: FastifyInstance,
  db: Database,
  storage: StorageService,
  config: AppConfig,
): void {
  const ownerGuard = requireOwner(config, db);
  const maxArchiveBytes = Math.max(config.MAX_UPLOAD_SIZE_MB, 512) * 1024 * 1024;

  app.get('/api/admin/instance/export', { preHandler: ownerGuard }, async (request, reply) => {
    const query = request.query as { includeOperational?: string } | undefined;
    const includeOperational = parseBooleanFlag(query?.includeOperational) ?? false;

    const result = await exportInstanceArchive(db, storage, {
      includeOperational,
      sourcePublicUrl: config.PUBLIC_URL,
    });

    return reply
      .header('Content-Type', 'application/zip')
      .header('Content-Disposition', `attachment; filename="${result.filename}"`)
      .header('Content-Length', String(result.buffer.byteLength))
      .header('Cache-Control', 'no-store')
      .send(result.buffer);
  });

  app.post('/api/admin/instance/import/inspect', { preHandler: ownerGuard }, async (request, reply) => {
    const file = await request.file({ limits: { fileSize: maxArchiveBytes } });
    if (!file) {
      return reply.status(400).send({ error: 'No ZIP archive uploaded' });
    }

    const buffer = await file.toBuffer();
    try {
      const inspection = inspectInstanceArchive(buffer);
      return reply.send(inspection);
    } catch (err) {
      if (err instanceof InstanceTransferError) {
        return reply.status(err.statusCode).send({ error: err.message });
      }
      throw err;
    }
  });

  app.post('/api/admin/instance/import', { preHandler: ownerGuard }, async (request, reply) => {
    const query = request.query as { importOperational?: string } | undefined;
    const file = await request.file({ limits: { fileSize: maxArchiveBytes } });
    if (!file) {
      return reply.status(400).send({ error: 'No ZIP archive uploaded' });
    }

    const buffer = await file.toBuffer();
    const importOperational = parseBooleanFlag(query?.importOperational);

    try {
      const result = await importInstanceArchive(db, storage, buffer, {
        importOperational,
      });
      return reply.send(result);
    } catch (err) {
      if (err instanceof InstanceTransferError) {
        return reply.status(err.statusCode).send({ error: err.message });
      }
      throw err;
    }
  });
}
