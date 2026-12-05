import { and, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  acceptInviteSchema,
  firstRunSetupSchema,
  magicLinkRequestSchema,
  oauthProviderSchema,
  resolveLocale,
  type OAuthProvider,
} from '@art-gallery/shared';
import {
  ADMIN_COOKIE_NAME,
  createAdminSessionToken,
  createDbSession,
  destroyDbSession,
  getEffectiveOAuthConfig,
  resolveAuthenticatedUser,
  resolvePublicBaseUrl,
  verifyAdminCredentials,
} from '../auth.js';
import { generateOpaqueToken, hashOpaqueToken, hashPassword, verifyPassword } from '../auth/password.js';
import {
  buildAuthorizationUrl,
  exchangeCodeForProfile,
  generatePkcePair,
  resolveOAuthEndpoints,
} from '../auth/oauth.js';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import { authTokens, oauthAccounts, users } from '../db/schema.js';
import type { MailService } from '../mailer.js';

const OAUTH_STATE_COOKIE = 'ag_oauth_state';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

interface OAuthStatePayload {
  state: string;
  codeVerifier: string;
  portal: 'backoffice' | 'artist';
  inviteToken?: string;
}

export function registerAuthRoutes(
  app: FastifyInstance,
  config: AppConfig,
  db?: Database,
  mailer?: MailService,
): void {
  const publicBase = config.PUBLIC_URL.replace(/\/+$/, '');

  async function isSetupRequired(): Promise<boolean> {
    if (!db) return false;
    try {
      const activeOwners = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, 'owner'), eq(users.status, 'active')))
        .limit(1);
      return activeOwners.length === 0;
    } catch {
      return false;
    }
  }

  // --- Discover enabled authentication providers ---
  app.get('/api/auth/providers', async () => {
    const oauth = await getEffectiveOAuthConfig(db, config);
    const setupRequired = await isSetupRequired();
    return {
      password: true,
      magicLink: true,
      google: Boolean(oauth.googleClientId && oauth.googleClientSecret),
      oidc: Boolean(oauth.oidcIssuer && oauth.oidcClientId && oauth.oidcClientSecret),
      oidcDisplayName: oauth.oidcDisplayName || 'SSO',
      setupRequired,
    };
  });

  // --- Email + Password Login (supports both /api/auth/login and legacy /api/admin/login) ---
  const handlePasswordLogin = async (request: any, reply: any) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid credentials payload', details: parsed.error.flatten() });
    }

    const email = parsed.data.email.trim().toLowerCase();

    if (db) {
      try {
        const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
        if (user) {
          const matchesEnvOwner =
            user.role === 'owner' && verifyAdminCredentials(email, parsed.data.password, config);
          if (user.status !== 'active' && !matchesEnvOwner) {
            return reply.status(403).send({ error: 'Account is not active' });
          }
          let valid = await verifyPassword(parsed.data.password, user.passwordHash);
          if (!valid && matchesEnvOwner) {
            const nextHash = await hashPassword(parsed.data.password);
            await db
              .update(users)
              .set({ passwordHash: nextHash, status: 'active' })
              .where(eq(users.id, user.id));
            valid = true;
          }
          if (!valid) {
            return reply.status(401).send({ error: 'Invalid email or password' });
          }
          await createDbSession(db, user.id, reply, config, request.headers['user-agent']);
          return {
            authenticated: true,
            user: {
              id: user.id,
              email: user.email,
              name: user.name,
              role: user.role,
              artistId: user.artistId,
            },
            email: user.email,
          };
        }
      } catch {
        // Fall through to env credential check for mocked tests without users table
      }
    }

    // Legacy / fallback env admin login
    if (!verifyAdminCredentials(email, parsed.data.password, config)) {
      return reply.status(401).send({ error: 'Invalid email or password' });
    }

    const token = createAdminSessionToken(config.ADMIN_EMAIL, config.SESSION_SECRET);
    reply.setCookie(ADMIN_COOKIE_NAME, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.NODE_ENV === 'production',
      maxAge: 60 * 60 * 24 * 7,
    });

    return {
      authenticated: true,
      email: config.ADMIN_EMAIL,
      user: {
        id: 'env-owner',
        email: config.ADMIN_EMAIL,
        name: 'Gallery Owner',
        role: 'owner',
        artistId: null,
      },
    };
  };

  app.post('/api/auth/login', handlePasswordLogin);
  app.post('/api/admin/login', handlePasswordLogin);

  // --- Passwordless Magic Link Request ---
  app.post('/api/auth/magic-link', async (request, reply) => {
    const parsed = magicLinkRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid email address', details: parsed.error.flatten() });
    }

    if (!db || !mailer) {
      return { ok: true };
    }

    const email = parsed.data.email.trim().toLowerCase();
    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    // Always return 200 to prevent account enumeration
    if (!user || user.status !== 'active') {
      return { ok: true };
    }

    const { rawToken, tokenHash } = generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + 1000 * 60 * 15); // 15 minutes

    await db.insert(authTokens).values({
      kind: 'magic_link',
      tokenHash,
      email: user.email,
      userId: user.id,
      role: user.role,
      expiresAt,
    });

    const portalTarget = parsed.data.portal === 'artist' || user.role === 'artist' ? 'artist' : 'backoffice';
    const baseUrl = resolvePublicBaseUrl(request, config);
    const loginUrl = `${baseUrl}/api/auth/magic-link/verify?token=${encodeURIComponent(rawToken)}&portal=${portalTarget}`;
    const locale = resolveLocale(user.locale || request.headers['accept-language']);

    await mailer.sendTemplatedEmail({
      templateKey: 'magic_link',
      locale,
      to: user.email,
      variables: {
        userName: user.name || user.email,
        loginUrl,
        expiresInMinutes: '15',
      },
    });

    return { ok: true };
  });

  // --- Passwordless Magic Link Verify ---
  app.get('/api/auth/magic-link/verify', async (request, reply) => {
    const query = request.query as { token?: string; portal?: string };
    const portalRedirect = query.portal === 'artist' ? '/artist/' : '/backoffice/';

    if (!db || !query.token) {
      return reply.redirect(`${portalRedirect}?authError=invalid_token`);
    }

    const tokenHash = hashOpaqueToken(query.token);
    const [record] = await db
      .select()
      .from(authTokens)
      .where(
        and(
          eq(authTokens.kind, 'magic_link'),
          eq(authTokens.tokenHash, tokenHash),
          isNull(authTokens.usedAt),
          gt(authTokens.expiresAt, new Date()),
        ),
      )
      .limit(1);

    if (!record || !record.userId) {
      return reply.redirect(`${portalRedirect}?authError=expired_token`);
    }

    const [user] = await db.select().from(users).where(eq(users.id, record.userId)).limit(1);
    if (!user || user.status !== 'active') {
      return reply.redirect(`${portalRedirect}?authError=account_disabled`);
    }

    await db.update(authTokens).set({ usedAt: new Date() }).where(eq(authTokens.id, record.id));
    await createDbSession(db, user.id, reply, config, request.headers['user-agent']);

    const destination =
      query.portal === 'artist' && user.artistId ? '/artist/' : user.role === 'artist' ? '/artist/' : '/backoffice/';
    return reply.redirect(destination);
  });

  // --- OAuth / OIDC Start ---
  app.get('/api/auth/oauth/:provider', async (request, reply) => {
    const params = request.params as { provider: string };
    const query = request.query as { portal?: string; inviteToken?: string };
    const providerParsed = oauthProviderSchema.safeParse(params.provider);
    if (!providerParsed.success) {
      return reply.status(400).send({ error: 'Unsupported OAuth provider' });
    }
    const provider: OAuthProvider = providerParsed.data;
    const oauth = await getEffectiveOAuthConfig(db, config);

    const clientId = provider === 'google' ? oauth.googleClientId : oauth.oidcClientId;
    const clientSecret = provider === 'google' ? oauth.googleClientSecret : oauth.oidcClientSecret;
    if (!clientId || !clientSecret) {
      return reply.status(400).send({ error: `${provider} OAuth is not configured` });
    }

    const endpoints = await resolveOAuthEndpoints(provider, oauth);
    const { codeVerifier, codeChallenge, state } = generatePkcePair();
    const portal: 'backoffice' | 'artist' = query.portal === 'artist' ? 'artist' : 'backoffice';
    const statePayload: OAuthStatePayload = {
      state,
      codeVerifier,
      portal,
      ...(query.inviteToken ? { inviteToken: query.inviteToken } : {}),
    };

    reply.setCookie(OAUTH_STATE_COOKIE, Buffer.from(JSON.stringify(statePayload)).toString('base64url'), {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.NODE_ENV === 'production',
      maxAge: 60 * 10, // 10 minutes
    });

    const redirectUri = `${publicBase}/api/auth/oauth/${provider}/callback`;
    const authUrl = buildAuthorizationUrl({
      authorizationEndpoint: endpoints.authorizationEndpoint,
      clientId,
      redirectUri,
      state,
      codeChallenge,
    });
    return reply.redirect(authUrl);
  });

  // --- OAuth / OIDC Callback ---
  app.get('/api/auth/oauth/:provider/callback', async (request, reply) => {
    const params = request.params as { provider: string };
    const query = request.query as { code?: string; state?: string; error?: string };
    const providerParsed = oauthProviderSchema.safeParse(params.provider);
    if (!providerParsed.success) {
      return reply.redirect('/backoffice/?authError=unsupported_provider');
    }
    const provider: OAuthProvider = providerParsed.data;

    const rawCookie = request.cookies[OAUTH_STATE_COOKIE];
    reply.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });

    let savedState: OAuthStatePayload | null = null;
    if (rawCookie) {
      try {
        savedState = JSON.parse(Buffer.from(rawCookie, 'base64url').toString('utf8')) as OAuthStatePayload;
      } catch {
        savedState = null;
      }
    }

    const fallbackPortal = savedState?.portal === 'artist' ? '/artist/' : '/backoffice/';
    if (query.error || !query.code || !query.state || !savedState || savedState.state !== query.state || !db) {
      return reply.redirect(`${fallbackPortal}?authError=${encodeURIComponent(query.error || 'invalid_state')}`);
    }

    try {
      const oauth = await getEffectiveOAuthConfig(db, config);
      const clientId = provider === 'google' ? oauth.googleClientId : oauth.oidcClientId;
      const clientSecret = provider === 'google' ? oauth.googleClientSecret : oauth.oidcClientSecret;
      const endpoints = await resolveOAuthEndpoints(provider, oauth);
      const redirectUri = `${publicBase}/api/auth/oauth/${provider}/callback`;

      const profile = await exchangeCodeForProfile({
        provider,
        endpoints,
        clientId,
        clientSecret,
        redirectUri,
        code: query.code,
        codeVerifier: savedState.codeVerifier,
      });

      // 1. If coming from an invitation link, link this OAuth account to the invited user (even if Google email differs!)
      if (savedState.inviteToken) {
        const tokenHash = hashOpaqueToken(savedState.inviteToken);
        const [invite] = await db
          .select()
          .from(authTokens)
          .where(
            and(
              eq(authTokens.kind, 'invite'),
              eq(authTokens.tokenHash, tokenHash),
              isNull(authTokens.usedAt),
              gt(authTokens.expiresAt, new Date()),
            ),
          )
          .limit(1);

        if (!invite || !invite.userId) {
          return reply.redirect(`${fallbackPortal}?authError=invalid_invite`);
        }

        const [invitedUser] = await db.select().from(users).where(eq(users.id, invite.userId)).limit(1);
        if (!invitedUser) {
          return reply.redirect(`${fallbackPortal}?authError=invalid_invite`);
        }

        await db
          .insert(oauthAccounts)
          .values({
            userId: invitedUser.id,
            provider,
            providerAccountId: profile.providerAccountId,
            email: profile.email,
          })
          .onConflictDoNothing();

        await db
          .update(users)
          .set({
            status: 'active',
            name: invitedUser.name || profile.name,
            updatedAt: new Date(),
          })
          .where(eq(users.id, invitedUser.id));

        await db.update(authTokens).set({ usedAt: new Date() }).where(eq(authTokens.id, invite.id));
        await createDbSession(db, invitedUser.id, reply, config, request.headers['user-agent']);

        return reply.redirect(invitedUser.role === 'artist' ? '/artist/' : '/backoffice/');
      }

      // 2. Existing linked OAuth account
      const [linked] = await db
        .select({ userId: oauthAccounts.userId })
        .from(oauthAccounts)
        .where(
          and(
            eq(oauthAccounts.provider, provider),
            eq(oauthAccounts.providerAccountId, profile.providerAccountId),
          ),
        )
        .limit(1);

      let targetUser = linked
        ? (await db.select().from(users).where(eq(users.id, linked.userId)).limit(1))[0]
        : undefined;

      // 3. Auto-link by verified email (especially for first-run ADMIN_EMAIL owner or pre-invited users)
      if (!targetUser && profile.emailVerified) {
        const [byEmail] = await db.select().from(users).where(eq(users.email, profile.email)).limit(1);
        if (byEmail && byEmail.status !== 'disabled') {
          await db
            .insert(oauthAccounts)
            .values({
              userId: byEmail.id,
              provider,
              providerAccountId: profile.providerAccountId,
              email: profile.email,
            })
            .onConflictDoNothing();

          if (byEmail.status === 'invited') {
            await db
              .update(users)
              .set({ status: 'active', name: byEmail.name || profile.name, updatedAt: new Date() })
              .where(eq(users.id, byEmail.id));
          }
          targetUser = { ...byEmail, status: 'active' };
        }
      }

      if (!targetUser || targetUser.status !== 'active') {
        return reply.redirect(`${fallbackPortal}?authError=account_not_found`);
      }

      await createDbSession(db, targetUser.id, reply, config, request.headers['user-agent']);
      return reply.redirect(targetUser.role === 'artist' ? '/artist/' : '/backoffice/');
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'oauth_failed';
      return reply.redirect(`${fallbackPortal}?authError=${encodeURIComponent(reason)}`);
    }
  });

  // --- Invitation Inspection & Acceptance ---
  app.get('/api/auth/invite/:token', async (request, reply) => {
    if (!db) return reply.status(503).send({ error: 'Database unavailable' });
    const { token } = request.params as { token: string };
    const tokenHash = hashOpaqueToken(token);

    const [invite] = await db
      .select()
      .from(authTokens)
      .where(
        and(
          eq(authTokens.kind, 'invite'),
          eq(authTokens.tokenHash, tokenHash),
          isNull(authTokens.usedAt),
          gt(authTokens.expiresAt, new Date()),
        ),
      )
      .limit(1);

    if (!invite || !invite.userId) {
      return reply.status(404).send({ error: 'Invalid or expired invitation' });
    }

    const [user] = await db.select().from(users).where(eq(users.id, invite.userId)).limit(1);
    if (!user) {
      return reply.status(404).send({ error: 'Invited user not found' });
    }

    const branding = mailer ? await mailer.getGalleryBranding() : { galleryTitle: '3D Art Gallery' };
    return {
      email: user.email,
      name: user.name,
      role: user.role,
      galleryTitle: branding.galleryTitle,
    };
  });

  app.post('/api/auth/invite/:token/accept', async (request, reply) => {
    if (!db) return reply.status(503).send({ error: 'Database unavailable' });
    const { token } = request.params as { token: string };
    const parsed = acceptInviteSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid payload', details: parsed.error.flatten() });
    }

    const tokenHash = hashOpaqueToken(token);
    const [invite] = await db
      .select()
      .from(authTokens)
      .where(
        and(
          eq(authTokens.kind, 'invite'),
          eq(authTokens.tokenHash, tokenHash),
          isNull(authTokens.usedAt),
          gt(authTokens.expiresAt, new Date()),
        ),
      )
      .limit(1);

    if (!invite || !invite.userId) {
      return reply.status(404).send({ error: 'Invalid or expired invitation' });
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const [updated] = await db
      .update(users)
      .set({
        ...(parsed.data.name ? { name: parsed.data.name } : {}),
        ...(invite.artistId ? { artistId: invite.artistId } : {}),
        passwordHash,
        status: 'active',
        updatedAt: new Date(),
      })
      .where(eq(users.id, invite.userId))
      .returning();

    if (!updated) {
      return reply.status(404).send({ error: 'User not found' });
    }

    await db.update(authTokens).set({ usedAt: new Date() }).where(eq(authTokens.id, invite.id));
    await createDbSession(db, updated.id, reply, config, request.headers['user-agent']);

    return {
      authenticated: true,
      user: {
        id: updated.id,
        email: updated.email,
        name: updated.name,
        role: updated.role,
        artistId: updated.artistId,
      },
    };
  });

  // --- First-Run Owner Setup ---
  app.post('/api/auth/setup', async (request, reply) => {
    if (!db) return reply.status(503).send({ error: 'Database unavailable' });

    const setupNeeded = await isSetupRequired();
    if (!setupNeeded) {
      return reply.status(404).send({ error: 'Setup already completed' });
    }

    const parsed = firstRunSetupSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid setup payload', details: parsed.error.flatten() });
    }

    // If a setup token was provided, validate it
    if (parsed.data.token) {
      const tokenHash = hashOpaqueToken(parsed.data.token);
      const [tokenRow] = await db
        .select()
        .from(authTokens)
        .where(
          and(
            eq(authTokens.kind, 'setup'),
            eq(authTokens.tokenHash, tokenHash),
            isNull(authTokens.usedAt),
            gt(authTokens.expiresAt, new Date()),
          ),
        )
        .limit(1);
      if (!tokenRow) {
        return reply.status(403).send({ error: 'Invalid or expired setup token' });
      }
      await db.update(authTokens).set({ usedAt: new Date() }).where(eq(authTokens.id, tokenRow.id));
    }

    const email = parsed.data.email.trim().toLowerCase();
    const passwordHash = await hashPassword(parsed.data.password);

    const [existing] = await db.select().from(users).where(eq(users.role, 'owner')).limit(1);
    let owner;
    if (existing) {
      [owner] = await db
        .update(users)
        .set({
          email,
          name: parsed.data.name,
          passwordHash,
          status: 'active',
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.id))
        .returning();
    } else {
      [owner] = await db
        .insert(users)
        .values({
          email,
          name: parsed.data.name,
          role: 'owner',
          status: 'active',
          passwordHash,
          locale: 'en',
        })
        .returning();
    }

    await createDbSession(db, owner.id, reply, config, request.headers['user-agent']);
    return {
      authenticated: true,
      user: {
        id: owner.id,
        email: owner.email,
        name: owner.name,
        role: owner.role,
        artistId: null,
      },
    };
  });

  // --- Logout ---
  const handleLogout = async (request: any, reply: any) => {
    if (db) {
      await destroyDbSession(db, request, reply);
    } else {
      reply.clearCookie(ADMIN_COOKIE_NAME, { path: '/' });
    }
    return { authenticated: false };
  };

  app.post('/api/auth/logout', handleLogout);
  app.post('/api/admin/logout', handleLogout);

  // --- Current Session ---
  app.get('/api/auth/me', async (request) => {
    const user = await resolveAuthenticatedUser(request, config, db);
    if (!user) return { authenticated: false };
    return {
      authenticated: true,
      email: user.email,
      user,
    };
  });

  app.get('/api/admin/me', async (request) => {
    const user = await resolveAuthenticatedUser(request, config, db);
    if (!user || user.role === 'artist') return { authenticated: false };
    return {
      authenticated: true,
      email: user.email,
    };
  });
}
