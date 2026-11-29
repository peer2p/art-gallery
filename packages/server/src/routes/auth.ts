import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  ADMIN_COOKIE_NAME,
  createAdminSessionToken,
  isAuthorizedAdminRequest,
  verifyAdminCredentials,
} from '../auth.js';
import type { AppConfig } from '../config.js';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export function registerAuthRoutes(app: FastifyInstance, config: AppConfig): void {
  app.post('/api/admin/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Invalid credentials payload', details: parsed.error.flatten() });
    }

    if (!verifyAdminCredentials(parsed.data.email, parsed.data.password, config)) {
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

    return { authenticated: true, email: config.ADMIN_EMAIL };
  });

  app.post('/api/admin/logout', async (_request, reply) => {
    reply.clearCookie(ADMIN_COOKIE_NAME, { path: '/' });
    return { authenticated: false };
  });

  app.get('/api/admin/me', async (request) => {
    const authenticated = isAuthorizedAdminRequest(request, config);
    return authenticated ? { authenticated: true, email: config.ADMIN_EMAIL } : { authenticated: false };
  });
}
