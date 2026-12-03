import { and, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { createExhibitionCallSchema, resolveLocale } from '@art-gallery/shared';
import { requireAdmin, resolvePublicBaseUrl } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import {
  artists,
  artworks,
  exhibitionArtistCalls,
  exhibitionCallSubmissions,
  exhibitions,
} from '../db/schema.js';
import type { MailService } from '../mailer.js';

export function registerAdminCallRoutes(
  app: FastifyInstance,
  db: Database,
  config: AppConfig,
  mailer: MailService,
): void {
  const adminGuard = requireAdmin(config, db);

  // List all calls & submissions for an exhibition
  app.get('/api/admin/exhibitions/:exhibitionId/calls', { preHandler: adminGuard }, async (request) => {
    const { exhibitionId } = request.params as { exhibitionId: string };
    const calls = await db
      .select({
        id: exhibitionArtistCalls.id,
        exhibitionId: exhibitionArtistCalls.exhibitionId,
        artistId: exhibitionArtistCalls.artistId,
        artistName: artists.name,
        artistEmail: artists.email,
        message: exhibitionArtistCalls.message,
        maxWorks: exhibitionArtistCalls.maxWorks,
        deadlineAt: exhibitionArtistCalls.deadlineAt,
        allow3dPreview: exhibitionArtistCalls.allow3dPreview,
        invitedAt: exhibitionArtistCalls.invitedAt,
      })
      .from(exhibitionArtistCalls)
      .innerJoin(artists, eq(exhibitionArtistCalls.artistId, artists.id))
      .where(eq(exhibitionArtistCalls.exhibitionId, exhibitionId))
      .orderBy(desc(exhibitionArtistCalls.invitedAt));

    const items = await Promise.all(
      calls.map(async (call) => {
        const submissions = await db
          .select({
            id: exhibitionCallSubmissions.id,
            artworkId: artworks.id,
            artworkTitle: artworks.title,
            primaryAssetId: artworks.primaryAssetId,
            widthCm: artworks.widthCm,
            heightCm: artworks.heightCm,
            artistNote: exhibitionCallSubmissions.artistNote,
            createdAt: exhibitionCallSubmissions.createdAt,
          })
          .from(exhibitionCallSubmissions)
          .innerJoin(artworks, eq(exhibitionCallSubmissions.artworkId, artworks.id))
          .where(eq(exhibitionCallSubmissions.callId, call.id));

        return { ...call, submissions };
      }),
    );

    return { items };
  });

  // Create or update a call for works for an artist in an exhibition
  app.post('/api/admin/exhibitions/:exhibitionId/calls', { preHandler: adminGuard }, async (request, reply) => {
    const { exhibitionId } = request.params as { exhibitionId: string };
    const parsed = createExhibitionCallSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid call payload', details: parsed.error.flatten() });
    }

    const [exhibition] = await db.select().from(exhibitions).where(eq(exhibitions.id, exhibitionId)).limit(1);
    if (!exhibition) {
      return reply.status(404).send({ error: 'Exhibition not found' });
    }

    const [artist] = await db.select().from(artists).where(eq(artists.id, parsed.data.artistId)).limit(1);
    if (!artist) {
      return reply.status(404).send({ error: 'Artist not found' });
    }

    const deadlineAt = parsed.data.deadlineAt ? new Date(parsed.data.deadlineAt) : null;

    const [existing] = await db
      .select()
      .from(exhibitionArtistCalls)
      .where(
        and(
          eq(exhibitionArtistCalls.exhibitionId, exhibitionId),
          eq(exhibitionArtistCalls.artistId, parsed.data.artistId),
        ),
      )
      .limit(1);

    let call;
    if (existing) {
      [call] = await db
        .update(exhibitionArtistCalls)
        .set({
          message: parsed.data.message,
          maxWorks: parsed.data.maxWorks ?? null,
          deadlineAt,
          allow3dPreview: parsed.data.allow3dPreview,
          commissionBpsOverride: parsed.data.commissionBpsOverride ?? null,
          participationFeeCents: parsed.data.participationFeeCents ?? null,
          invitedAt: new Date(),
        })
        .where(eq(exhibitionArtistCalls.id, existing.id))
        .returning();
    } else {
      [call] = await db
        .insert(exhibitionArtistCalls)
        .values({
          exhibitionId,
          artistId: parsed.data.artistId,
          message: parsed.data.message,
          maxWorks: parsed.data.maxWorks ?? null,
          deadlineAt,
          allow3dPreview: parsed.data.allow3dPreview,
          commissionBpsOverride: parsed.data.commissionBpsOverride ?? null,
          participationFeeCents: parsed.data.participationFeeCents ?? null,
        })
        .returning();
    }

    let mailSent = false;
    if (parsed.data.sendEmail && artist.email) {
      const locale = resolveLocale(request.headers['accept-language']);
      const res = await mailer.sendTemplatedEmail({
        templateKey: 'call_for_works',
        locale,
        to: artist.email,
        variables: {
          artistName: artist.name,
          exhibitionTitle: exhibition.title,
          deadline: deadlineAt ? deadlineAt.toISOString().slice(0, 10) : '—',
          maxWorks: parsed.data.maxWorks ? String(parsed.data.maxWorks) : '—',
          message: parsed.data.message || '',
          portalUrl: `${resolvePublicBaseUrl(request, config)}/artist/`,
        },
      });
      mailSent = res.sent;
    }

    return reply.status(201).send({ call, mailSent });
  });

  // Delete a call
  app.delete('/api/admin/exhibitions/:exhibitionId/calls/:callId', { preHandler: adminGuard }, async (request) => {
    const { exhibitionId, callId } = request.params as { exhibitionId: string; callId: string };
    await db
      .delete(exhibitionArtistCalls)
      .where(and(eq(exhibitionArtistCalls.id, callId), eq(exhibitionArtistCalls.exhibitionId, exhibitionId)));
    return { deleted: true };
  });
}
