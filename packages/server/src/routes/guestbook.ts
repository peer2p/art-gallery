import { and, desc, eq, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createGuestbookEntrySchema, updateGuestbookEntrySchema } from '@art-gallery/shared';
import { getOrCreateVisitorHash, requireAdmin } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import { artworks, exhibitions, guestbookEntries } from '../db/schema.js';

export function resolveInitialGuestbookStatus(
  moderation?: 'auto_approve' | 'require_approval',
): 'approved' | 'pending' {
  return moderation === 'require_approval' ? 'pending' : 'approved';
}

export function registerGuestbookRoutes(
  app: FastifyInstance,
  db: Database,
  config: AppConfig,
): void {
  const adminGuard = requireAdmin(config, db);

  // Public: list approved guestbook entries (or artwork comments when artworkId is provided)
  app.get<{ Params: { slug: string }; Querystring: { artworkId?: string } }>(
    '/api/public/exhibitions/:slug/guestbook',
    async (request, reply) => {
      const [exhibition] = await db
        .select()
        .from(exhibitions)
        .where(eq(exhibitions.slug, request.params.slug))
        .limit(1);

      if (!exhibition || exhibition.status !== 'published') {
        return reply.status(404).send({ error: 'Exhibition not found' });
      }

      const artworkId = request.query?.artworkId?.trim() || null;
      const conditions = [
        eq(guestbookEntries.exhibitionId, exhibition.id),
        eq(guestbookEntries.status, 'approved'),
        artworkId ? eq(guestbookEntries.artworkId, artworkId) : isNull(guestbookEntries.artworkId),
      ];

      const rows = await db
        .select({
          id: guestbookEntries.id,
          artworkId: guestbookEntries.artworkId,
          authorName: guestbookEntries.authorName,
          authorLocation: guestbookEntries.authorLocation,
          message: guestbookEntries.message,
          createdAt: guestbookEntries.createdAt,
        })
        .from(guestbookEntries)
        .where(and(...conditions))
        .orderBy(desc(guestbookEntries.createdAt))
        .limit(100);

      return { items: rows };
    },
  );

  // Public: submit a new guestbook entry or artwork comment
  app.post<{ Params: { slug: string } }>(
    '/api/public/exhibitions/:slug/guestbook',
    async (request, reply) => {
      const parsed = createGuestbookEntrySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Invalid guestbook entry', details: parsed.error.flatten() });
      }

      if (parsed.data.honeypot && parsed.data.honeypot.length > 0) {
        return reply.status(201).send({ status: 'approved', entry: null });
      }

      const [exhibition] = await db
        .select()
        .from(exhibitions)
        .where(eq(exhibitions.slug, request.params.slug))
        .limit(1);

      if (!exhibition || exhibition.status !== 'published') {
        return reply.status(404).send({ error: 'Exhibition not found' });
      }

      const sceneCfg = exhibition.sceneConfig ?? {};
      const artworkId = parsed.data.artworkId ?? null;
      if (artworkId) {
        if (sceneCfg.artworkCommentsEnabled === false) {
          return reply.status(403).send({ error: 'Artwork comments are disabled for this exhibition' });
        }
      } else if (sceneCfg.guestbookEnabled === false) {
        return reply.status(403).send({ error: 'Guestbook is disabled for this exhibition' });
      }

      const visitorHash = getOrCreateVisitorHash(request, reply, config.SESSION_SECRET);
      const initialStatus = resolveInitialGuestbookStatus(sceneCfg.guestbookModeration);

      const [created] = await db
        .insert(guestbookEntries)
        .values({
          exhibitionId: exhibition.id,
          artworkId,
          authorName: parsed.data.authorName,
          authorLocation: parsed.data.authorLocation?.trim() || null,
          message: parsed.data.message,
          status: initialStatus,
          visitorHash,
        })
        .returning({
          id: guestbookEntries.id,
          artworkId: guestbookEntries.artworkId,
          authorName: guestbookEntries.authorName,
          authorLocation: guestbookEntries.authorLocation,
          message: guestbookEntries.message,
          status: guestbookEntries.status,
          createdAt: guestbookEntries.createdAt,
        });

      return reply.status(201).send({ status: initialStatus, entry: created });
    },
  );

  // Admin: list entries for moderation
  app.get<{ Querystring: { exhibitionId?: string; status?: string } }>(
    '/api/admin/guestbook',
    { preHandler: adminGuard },
    async (request) => {
      const conditions = [];
      if (request.query?.exhibitionId) {
        conditions.push(eq(guestbookEntries.exhibitionId, request.query.exhibitionId));
      }
      if (
        request.query?.status === 'pending' ||
        request.query?.status === 'approved' ||
        request.query?.status === 'hidden'
      ) {
        conditions.push(eq(guestbookEntries.status, request.query.status));
      }

      const rows = await db
        .select({
          id: guestbookEntries.id,
          exhibitionId: guestbookEntries.exhibitionId,
          artworkId: guestbookEntries.artworkId,
          authorName: guestbookEntries.authorName,
          authorLocation: guestbookEntries.authorLocation,
          message: guestbookEntries.message,
          status: guestbookEntries.status,
          createdAt: guestbookEntries.createdAt,
          exhibitionTitle: exhibitions.title,
          artworkTitle: artworks.title,
        })
        .from(guestbookEntries)
        .leftJoin(exhibitions, eq(guestbookEntries.exhibitionId, exhibitions.id))
        .leftJoin(artworks, eq(guestbookEntries.artworkId, artworks.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(guestbookEntries.createdAt))
        .limit(200);

      return { items: rows };
    },
  );

  // Admin: update moderation status
  app.patch<{ Params: { id: string } }>(
    '/api/admin/guestbook/:id',
    { preHandler: adminGuard },
    async (request, reply) => {
      const parsed = updateGuestbookEntrySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({ error: 'Invalid status', details: parsed.error.flatten() });
      }
      const [updated] = await db
        .update(guestbookEntries)
        .set({ status: parsed.data.status })
        .where(eq(guestbookEntries.id, request.params.id))
        .returning();
      if (!updated) return reply.status(404).send({ error: 'Guestbook entry not found' });
      return updated;
    },
  );

  // Admin: delete entry
  app.delete<{ Params: { id: string } }>(
    '/api/admin/guestbook/:id',
    { preHandler: adminGuard },
    async (request, reply) => {
      const [deleted] = await db
        .delete(guestbookEntries)
        .where(eq(guestbookEntries.id, request.params.id))
        .returning({ id: guestbookEntries.id });
      if (!deleted) return reply.status(404).send({ error: 'Guestbook entry not found' });
      return { ok: true, id: deleted.id };
    },
  );
}
