import crypto from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from './config.js';

export const ADMIN_COOKIE_NAME = 'ag_admin_session';
export const VISITOR_COOKIE_NAME = 'ag_visitor_id';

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

export function verifyAdminCredentials(email: string, password: string, config: AppConfig): boolean {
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

export function isAuthorizedAdminRequest(request: FastifyRequest, config: AppConfig): boolean {
  const apiKey = request.headers['x-api-key'];
  if (config.CMS_API_KEY && typeof apiKey === 'string' && apiKey.length > 0) {
    const keyBuf = Buffer.from(apiKey);
    const expectedBuf = Buffer.from(config.CMS_API_KEY);
    if (keyBuf.length === expectedBuf.length && crypto.timingSafeEqual(keyBuf, expectedBuf)) {
      return true;
    }
  }
  return verifyAdminSessionToken(request.cookies[ADMIN_COOKIE_NAME], config);
}

export function requireAdmin(config: AppConfig) {
  return async function adminPreHandler(request: FastifyRequest, reply: FastifyReply) {
    if (!isAuthorizedAdminRequest(request, config)) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }
  };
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
