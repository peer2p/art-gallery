import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  inviteUserSchema,
  oauthConfigSchema,
  resolveLocale,
  smtpConfigSchema,
  updateUserSchema,
} from '@art-gallery/shared';
import { z } from 'zod';
import {
  getEffectiveOAuthConfig,
  getEffectiveSmtpConfig,
  requireAdmin,
  requireOwner,
  resolvePublicBaseUrl,
} from '../auth.js';
import { clearOidcDiscoveryCache } from '../auth/oauth.js';
import { generateOpaqueToken } from '../auth/password.js';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import { artists, authTokens, instanceSettings, sessions, users } from '../db/schema.js';
import type { MailService } from '../mailer.js';

const INVITE_TTL_DAYS = 7;

const authMailSettingsSchema = z.object({
  smtpConfig: smtpConfigSchema.optional(),
  oauthConfig: oauthConfigSchema.optional(),
});

export function registerAdminUserRoutes(
  app: FastifyInstance,
  db: Database,
  config: AppConfig,
  mailer: MailService,
): void {
  const adminGuard = requireAdmin(config, db);
  const ownerGuard = requireOwner(config, db);
  const publicBase = config.PUBLIC_URL.replace(/\/+$/, '');

  async function createAndSendInvite(params: {
    email: string;
    name?: string;
    role: 'staff' | 'artist';
    artistId?: string | null;
    invitedByUserId?: string | null;
    localeHeader?: string;
    explicitLocale?: 'en' | 'de';
    baseUrl: string;
  }) {
    const normalizedEmail = params.email.trim().toLowerCase();
    const locale = params.explicitLocale ?? resolveLocale(params.localeHeader);

    let [user] = await db.select().from(users).where(eq(users.email, normalizedEmail)).limit(1);
    if (!user && params.artistId) {
      [user] = await db.select().from(users).where(eq(users.artistId, params.artistId)).limit(1);
    }

    if (!user) {
      [user] = await db
        .insert(users)
        .values({
          email: normalizedEmail,
          name: params.name?.trim() || normalizedEmail.split('@')[0] || '',
          role: params.role,
          status: 'invited',
          artistId: params.artistId ?? null,
          locale,
        })
        .returning();
    } else {
      [user] = await db
        .update(users)
        .set({
          email: normalizedEmail,
          ...(params.name?.trim() ? { name: params.name.trim() } : {}),
          ...(params.artistId ? { artistId: params.artistId } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id))
        .returning();
    }

    const { rawToken, tokenHash } = generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * INVITE_TTL_DAYS);

    await db.insert(authTokens).values({
      kind: 'invite',
      tokenHash,
      email: user.email,
      userId: user.id,
      role: user.role,
      artistId: user.artistId,
      invitedByUserId: params.invitedByUserId && params.invitedByUserId !== 'env-owner' ? params.invitedByUserId : null,
      expiresAt,
    });

    const invitePath = params.role === 'artist' ? '/artist/invite' : '/backoffice/invite';
    const inviteUrl = `${params.baseUrl}${invitePath}?token=${encodeURIComponent(rawToken)}`;

    const mailResult = await mailer.sendTemplatedEmail({
      templateKey: params.role === 'artist' ? 'artist_invite' : 'staff_invite',
      locale,
      to: user.email,
      variables: {
        artistName: user.name || user.email,
        staffName: user.name || user.email,
        inviteUrl,
        expiresInDays: String(INVITE_TTL_DAYS),
      },
    });

    return { user, inviteUrl, mailResult };
  }

  // List all users (accessible to owner & staff so staff can see artist portal invite statuses)
  app.get('/api/admin/users', { preHandler: adminGuard }, async () => {
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        role: users.role,
        status: users.status,
        artistId: users.artistId,
        locale: users.locale,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
        artistName: artists.name,
      })
      .from(users)
      .leftJoin(artists, eq(users.artistId, artists.id))
      .orderBy(desc(users.createdAt));

    return { items: rows };
  });

  // Invite staff (owner only) or artist (owner & staff)
  app.post('/api/admin/users/invite', { preHandler: adminGuard }, async (request, reply) => {
    const parsed = inviteUserSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid invite payload', details: parsed.error.flatten() });
    }

    const caller = request.authUser;
    if (parsed.data.role === 'staff' && caller?.role !== 'owner') {
      return reply.status(403).send({ error: 'Only the gallery owner can invite staff members' });
    }

    if (parsed.data.role === 'artist' && !parsed.data.artistId) {
      return reply.status(400).send({ error: 'artistId is required when inviting an artist' });
    }

    let artistName = parsed.data.name;
    if (parsed.data.artistId) {
      const [artist] = await db.select().from(artists).where(eq(artists.id, parsed.data.artistId)).limit(1);
      if (!artist) {
        return reply.status(404).send({ error: 'Artist not found' });
      }
      artistName = artistName || artist.name;
    }

    const result = await createAndSendInvite({
      email: parsed.data.email,
      name: artistName,
      role: parsed.data.role,
      artistId: parsed.data.artistId ?? null,
      invitedByUserId: caller?.id ?? null,
      localeHeader: request.headers['accept-language'],
      explicitLocale: parsed.data.locale,
      baseUrl: resolvePublicBaseUrl(request, config),
    });

    return reply.status(201).send({
      user: {
        id: result.user.id,
        email: result.user.email,
        name: result.user.name,
        role: result.user.role,
        status: result.user.status,
        artistId: result.user.artistId,
      },
      mailSent: result.mailResult.sent,
      mailSimulated: result.mailResult.simulated ?? false,
      ...(result.mailResult.error ? { mailError: result.mailResult.error } : {}),
    });
  });

  // Shortcut: invite an artist directly by artist ID (uses artist.email)
  app.post('/api/admin/artists/:id/invite', { preHandler: adminGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const [artist] = await db.select().from(artists).where(eq(artists.id, id)).limit(1);
    if (!artist) {
      return reply.status(404).send({ error: 'Artist not found' });
    }
    if (!artist.email || !artist.email.trim()) {
      return reply.status(400).send({ error: 'Artist does not have an email address' });
    }

    const result = await createAndSendInvite({
      email: artist.email,
      name: artist.name,
      role: 'artist',
      artistId: artist.id,
      invitedByUserId: request.authUser?.id ?? null,
      localeHeader: request.headers['accept-language'],
      baseUrl: resolvePublicBaseUrl(request, config),
    });

    return reply.status(201).send({
      user: {
        id: result.user.id,
        email: result.user.email,
        name: result.user.name,
        role: result.user.role,
        status: result.user.status,
        artistId: result.user.artistId,
      },
      mailSent: result.mailResult.sent,
      mailSimulated: result.mailResult.simulated ?? false,
      ...(result.mailResult.error ? { mailError: result.mailResult.error } : {}),
    });
  });

  // Update user role / status (owner only)
  app.patch('/api/admin/users/:id', { preHandler: ownerGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = updateUserSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid user update', details: parsed.error.flatten() });
    }

    const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!target) {
      return reply.status(404).send({ error: 'User not found' });
    }

    if (target.role === 'owner' && (parsed.data.role && parsed.data.role !== 'owner' || parsed.data.status === 'disabled')) {
      return reply.status(400).send({ error: 'Primary owner account cannot be demoted or disabled' });
    }

    const [updated] = await db
      .update(users)
      .set({
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.role !== undefined ? { role: parsed.data.role } : {}),
        ...(parsed.data.status !== undefined ? { status: parsed.data.status } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, id))
      .returning();

    // Immediately revoke all active sessions if user was disabled
    if (parsed.data.status === 'disabled') {
      await db.delete(sessions).where(eq(sessions.userId, id));
    }

    return {
      user: {
        id: updated.id,
        email: updated.email,
        name: updated.name,
        role: updated.role,
        status: updated.status,
        artistId: updated.artistId,
      },
    };
  });

  // Delete user (owner only, primary owner protected)
  app.delete('/api/admin/users/:id', { preHandler: ownerGuard }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!target) {
      return reply.status(404).send({ error: 'User not found' });
    }
    if (target.role === 'owner') {
      return reply.status(400).send({ error: 'Primary owner account cannot be deleted' });
    }
    await db.delete(users).where(eq(users.id, id));
    return { deleted: true };
  });

  // Owner-only runtime SMTP & OAuth settings (secrets masked on GET)
  app.get('/api/admin/settings/auth-mail', { preHandler: ownerGuard }, async () => {
    const smtp = await getEffectiveSmtpConfig(db, config);
    const oauth = await getEffectiveOAuthConfig(db, config);
    return {
      smtpConfig: {
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        user: smtp.user,
        hasPass: Boolean(smtp.pass),
        from: smtp.from,
      },
      oauthConfig: {
        googleClientId: oauth.googleClientId,
        hasGoogleClientSecret: Boolean(oauth.googleClientSecret),
        oidcIssuer: oauth.oidcIssuer,
        oidcClientId: oauth.oidcClientId,
        hasOidcClientSecret: Boolean(oauth.oidcClientSecret),
        oidcDisplayName: oauth.oidcDisplayName,
      },
      callbackUrls: {
        google: `${publicBase}/api/auth/oauth/google/callback`,
        oidc: `${publicBase}/api/auth/oauth/oidc/callback`,
      },
    };
  });

  app.put('/api/admin/settings/auth-mail', { preHandler: ownerGuard }, async (request, reply) => {
    const parsed = authMailSettingsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid settings payload', details: parsed.error.flatten() });
    }

    const existingSmtp = await getEffectiveSmtpConfig(db, config);
    const existingOAuth = await getEffectiveOAuthConfig(db, config);

    const nextSmtp = parsed.data.smtpConfig
      ? {
          ...parsed.data.smtpConfig,
          pass: parsed.data.smtpConfig.pass || existingSmtp.pass,
        }
      : existingSmtp;

    const nextOAuth = parsed.data.oauthConfig
      ? {
          ...parsed.data.oauthConfig,
          googleClientSecret: parsed.data.oauthConfig.googleClientSecret || existingOAuth.googleClientSecret,
          oidcClientSecret: parsed.data.oauthConfig.oidcClientSecret || existingOAuth.oidcClientSecret,
        }
      : existingOAuth;

    const [existingRow] = await db.select({ id: instanceSettings.id }).from(instanceSettings).limit(1);
    if (existingRow) {
      await db
        .update(instanceSettings)
        .set({ smtpConfig: nextSmtp, oauthConfig: nextOAuth, updatedAt: new Date() })
        .where(eq(instanceSettings.id, existingRow.id));
    } else {
      await db.insert(instanceSettings).values({
        id: 1,
        smtpConfig: nextSmtp,
        oauthConfig: nextOAuth,
      });
    }

    clearOidcDiscoveryCache();
    return { ok: true };
  });
}
