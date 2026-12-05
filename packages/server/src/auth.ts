import crypto from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { OAuthConfig, SmtpConfig, UserRole } from '@art-gallery/shared';
import type { AppConfig } from './config.js';
import type { Database } from './db/index.js';
import { instanceSettings, sessions, users } from './db/schema.js';
import { generateOpaqueToken, hashOpaqueToken } from './auth/password.js';

export const SESSION_COOKIE_NAME = 'ag_session';
export const ADMIN_COOKIE_NAME = 'ag_admin_session';
export const VISITOR_COOKIE_NAME = 'ag_visitor_id';
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  artistId: string | null;
  locale: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthenticatedUser;
  }
}

function signToken(payload: string, secret: string): string {
  const hmac = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${hmac}`;
}

function verifyToken(token: string, secret: string): string | null {
  const lastDot = token.lastIndexOf('.');
  if (lastDot === -1) return null;
  const payload = token.slice(0, lastDot);
  const signature = token.slice(lastDot + 1);
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  return payload;
}

export function createAdminSessionToken(email: string, secret: string): string {
  const data = Buffer.from(JSON.stringify({ email, iat: Date.now() })).toString('base64url');
  return signToken(data, secret);
}

export function verifyAdminSessionToken(token: string | undefined, config: AppConfig): boolean {
  if (!token) return false;
  const payload = verifyToken(token, config.SESSION_SECRET);
  if (!payload) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { email?: string };
    return parsed.email === config.ADMIN_EMAIL;
  } catch {
    return false;
  }
}

export function exhibitionAccessCookieName(exhibitionId: string): string {
  return `ag_ex_access_${exhibitionId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

export function hashExhibitionAccessCode(rawCode: string): string {
  return crypto.createHash('sha256').update(rawCode).digest('hex');
}

export function verifyExhibitionAccessCode(rawCode: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !rawCode) return false;
  const computed = hashExhibitionAccessCode(rawCode);
  const a = Buffer.from(computed);
  const b = Buffer.from(storedHash);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createExhibitionAccessToken(
  exhibitionId: string,
  accessCodeHash: string,
  secret: string,
): string {
  const data = Buffer.from(
    JSON.stringify({
      exhibitionId,
      hp: accessCodeHash.slice(0, 16),
      iat: Date.now(),
    }),
  ).toString('base64url');
  return signToken(data, secret);
}

export function verifyExhibitionAccessToken(
  token: string | undefined,
  exhibitionId: string,
  accessCodeHash: string,
  secret: string,
): boolean {
  if (!token) return false;
  const payload = verifyToken(token, secret);
  if (!payload) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      exhibitionId?: string;
      hp?: string;
    };
    return parsed.exhibitionId === exhibitionId && parsed.hp === accessCodeHash.slice(0, 16);
  } catch {
    return false;
  }
}

export function verifyAdminCredentials(email: string, password: string, config: AppConfig): boolean {
  if (!config.ADMIN_PASSWORD) return false;
  const emailBuf = Buffer.from(email.trim().toLowerCase());
  const expectedEmailBuf = Buffer.from(config.ADMIN_EMAIL.trim().toLowerCase());
  if (emailBuf.length !== expectedEmailBuf.length || !crypto.timingSafeEqual(emailBuf, expectedEmailBuf)) {
    return false;
  }
  const passBuf = Buffer.from(password);
  const expectedPassBuf = Buffer.from(config.ADMIN_PASSWORD);
  if (passBuf.length !== expectedPassBuf.length) return false;
  return crypto.timingSafeEqual(passBuf, expectedPassBuf);
}

export function hasValidApiKey(request: FastifyRequest, config: AppConfig): boolean {
  const apiKey = request.headers['x-api-key'];
  if (config.CMS_API_KEY && typeof apiKey === 'string' && apiKey.length > 0) {
    const keyBuf = Buffer.from(apiKey);
    const expectedBuf = Buffer.from(config.CMS_API_KEY);
    if (keyBuf.length === expectedBuf.length && crypto.timingSafeEqual(keyBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}

export function isAuthorizedAdminRequest(request: FastifyRequest, config: AppConfig): boolean {
  if (hasValidApiKey(request, config)) return true;
  return verifyAdminSessionToken(request.cookies[ADMIN_COOKIE_NAME], config);
}

export async function createDbSession(
  db: Database,
  userId: string,
  reply: FastifyReply,
  config: AppConfig,
  userAgent?: string,
): Promise<string> {
  const { rawToken, tokenHash } = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db.insert(sessions).values({
    id: tokenHash,
    userId,
    expiresAt,
    userAgent: userAgent ?? null,
  });

  await db
    .update(users)
    .set({ lastLoginAt: new Date(), updatedAt: new Date() })
    .where(eq(users.id, userId));

  reply.setCookie(SESSION_COOKIE_NAME, rawToken, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.NODE_ENV === 'production',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });

  return rawToken;
}

export async function destroyDbSession(db: Database, request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const rawToken = request.cookies[SESSION_COOKIE_NAME];
  if (rawToken) {
    const tokenHash = hashOpaqueToken(rawToken);
    try {
      await db.delete(sessions).where(eq(sessions.id, tokenHash));
    } catch {
      // Ignore if DB is unavailable (e.g. unit tests without DB)
    }
  }
  reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  reply.clearCookie(ADMIN_COOKIE_NAME, { path: '/' });
}

export async function resolveAuthenticatedUser(
  request: FastifyRequest,
  config: AppConfig,
  db?: Database,
): Promise<AuthenticatedUser | null> {
  if (request.authUser) return request.authUser;

  const rawToken = request.cookies[SESSION_COOKIE_NAME];
  if (rawToken && db) {
    try {
      const tokenHash = hashOpaqueToken(rawToken);
      const rows = await db
        .select({
          userId: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
          status: users.status,
          artistId: users.artistId,
          locale: users.locale,
        })
        .from(sessions)
        .innerJoin(users, eq(sessions.userId, users.id))
        .where(and(eq(sessions.id, tokenHash), gt(sessions.expiresAt, new Date())))
        .limit(1);

      const row = rows[0];
      if (row && row.status === 'active') {
        const user: AuthenticatedUser = {
          id: row.userId,
          email: row.email,
          name: row.name,
          role: row.role,
          artistId: row.artistId,
          locale: row.locale,
        };
        request.authUser = user;
        return user;
      }
    } catch {
      // Fall through to legacy session check if DB table not present in mocked tests
    }
  }

  // Backward compatibility: legacy HMAC admin cookie or CMS API key
  if (isAuthorizedAdminRequest(request, config)) {
    const fallbackOwner: AuthenticatedUser = {
      id: 'env-owner',
      email: config.ADMIN_EMAIL,
      name: 'Gallery Owner',
      role: 'owner',
      artistId: null,
      locale: 'en',
    };
    request.authUser = fallbackOwner;
    return fallbackOwner;
  }

  return null;
}

export function requireRole(allowedRoles: ReadonlyArray<UserRole>, config: AppConfig, db?: Database) {
  return async function rolePreHandler(request: FastifyRequest, reply: FastifyReply) {
    const user = await resolveAuthenticatedUser(request, config, db);
    if (!user) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }
    if (!allowedRoles.includes(user.role)) {
      return reply.status(403).send({ error: 'Forbidden' });
    }
  };
}

export function requireAdmin(config: AppConfig, db?: Database) {
  return requireRole(['owner', 'staff'], config, db);
}

export function requireOwner(config: AppConfig, db?: Database) {
  return requireRole(['owner'], config, db);
}

export function requireArtist(config: AppConfig, db?: Database) {
  return async function artistPreHandler(request: FastifyRequest, reply: FastifyReply) {
    const user = await resolveAuthenticatedUser(request, config, db);
    if (!user) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }
    if (!user.artistId) {
      return reply.status(403).send({ error: 'Artist portal access required' });
    }
  };
}

/**
 * Resolves the public base URL for links in emails (invites, magic links, calls).
 * In development, prefers the browser's localhost Origin header (e.g. http://localhost:5173)
 * so invite links hit the Vite dev proxy instead of the API-only port 3000.
 */
export function resolvePublicBaseUrl(request: FastifyRequest, config: AppConfig): string {
  if (config.NODE_ENV === 'development') {
    const origin = request.headers.origin;
    if (typeof origin === 'string' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
      return origin.replace(/\/+$/, '');
    }
  }
  return config.PUBLIC_URL.replace(/\/+$/, '');
}

export function getOrCreateVisitorHash(request: FastifyRequest, reply: FastifyReply, secret: string): string {
  let visitorId = request.cookies[VISITOR_COOKIE_NAME];
  if (!visitorId) {
    visitorId = crypto.randomUUID();
    reply.setCookie(VISITOR_COOKIE_NAME, visitorId, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return crypto.createHmac('sha256', secret).update(visitorId).digest('hex');
}

export async function getEffectiveSmtpConfig(db: Database | undefined, config: AppConfig): Promise<SmtpConfig> {
  const envDefaults: SmtpConfig = {
    host: config.SMTP_HOST ?? '',
    port: config.SMTP_PORT ?? 587,
    secure: Boolean(config.SMTP_SECURE),
    user: config.SMTP_USER ?? '',
    pass: config.SMTP_PASS ?? '',
    from: config.SMTP_FROM ?? `3D Art Gallery <${config.ADMIN_EMAIL}>`,
  };

  if (!db) return envDefaults;
  try {
    const [settings] = await db.select({ smtpConfig: instanceSettings.smtpConfig }).from(instanceSettings).limit(1);
    const stored = settings?.smtpConfig;
    if (!stored) return envDefaults;
    return {
      host: stored.host || envDefaults.host,
      port: stored.port || envDefaults.port,
      secure: stored.host ? Boolean(stored.secure) : envDefaults.secure,
      user: stored.user || envDefaults.user,
      pass: stored.pass || envDefaults.pass,
      from: stored.from || envDefaults.from,
    };
  } catch {
    return envDefaults;
  }
}

export async function getEffectiveOAuthConfig(db: Database | undefined, config: AppConfig): Promise<OAuthConfig> {
  const envDefaults: OAuthConfig = {
    googleClientId: config.GOOGLE_CLIENT_ID ?? '',
    googleClientSecret: config.GOOGLE_CLIENT_SECRET ?? '',
    oidcIssuer: config.OIDC_ISSUER ?? '',
    oidcClientId: config.OIDC_CLIENT_ID ?? '',
    oidcClientSecret: config.OIDC_CLIENT_SECRET ?? '',
    oidcDisplayName: config.OIDC_DISPLAY_NAME || 'SSO',
  };

  if (!db) return envDefaults;
  try {
    const [settings] = await db.select({ oauthConfig: instanceSettings.oauthConfig }).from(instanceSettings).limit(1);
    const stored = settings?.oauthConfig;
    if (!stored) return envDefaults;
    return {
      googleClientId: stored.googleClientId || envDefaults.googleClientId,
      googleClientSecret: stored.googleClientSecret || envDefaults.googleClientSecret,
      oidcIssuer: stored.oidcIssuer || envDefaults.oidcIssuer,
      oidcClientId: stored.oidcClientId || envDefaults.oidcClientId,
      oidcClientSecret: stored.oidcClientSecret || envDefaults.oidcClientSecret,
      oidcDisplayName: stored.oidcDisplayName || envDefaults.oidcDisplayName,
    };
  } catch {
    return envDefaults;
  }
}
