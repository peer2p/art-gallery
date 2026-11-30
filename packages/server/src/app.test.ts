import { describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import type { Database } from './db/index.js';

const testConfig = loadConfig({
  NODE_ENV: 'test',
  ADMIN_EMAIL: 'curator@gallery.test',
  ADMIN_PASSWORD: 'super-secret-password',
  SESSION_SECRET: 'test-session-secret-32-chars-minimum',
  CMS_API_KEY: 'cms-test-key-123',
});

// Minimal stub DB for auth & health route tests (no live Postgres required)
const stubDb = {} as unknown as Database;

describe('@art-gallery/server auth & health', () => {
  it('responds to /api/health', async () => {
    const app = await buildApp(testConfig, { db: stubDb });
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('ok');
    await app.close();
  });

  it('rejects unauthenticated admin requests with 401', async () => {
    const app = await buildApp(testConfig, { db: stubDb });
    const res = await app.inject({ method: 'GET', url: '/api/admin/galleries' });
    expect(res.statusCode).toBe(401);
    await app.close();
  });

  it('authenticates admin via login cookie and reports /api/admin/me', async () => {
    const app = await buildApp(testConfig, { db: stubDb });

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { email: 'curator@gallery.test', password: 'super-secret-password' },
    });
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.json().authenticated).toBe(true);

    const setCookie = loginRes.headers['set-cookie'];
    const cookieHeader = Array.isArray(setCookie) ? setCookie[0] : (setCookie ?? '');

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/admin/me',
      headers: { cookie: cookieHeader },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json()).toEqual({ authenticated: true, email: 'curator@gallery.test' });

    await app.close();
  });

  it('authorizes CMS requests with valid x-api-key header', async () => {
    const app = await buildApp(testConfig, { db: stubDb });
    const meRes = await app.inject({
      method: 'GET',
      url: '/api/admin/me',
      headers: { 'x-api-key': 'cms-test-key-123' },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().authenticated).toBe(true);
    await app.close();
  });

  it('returns 404 for single-entity admin GET when ID is not a valid UUID', async () => {
    const app = await buildApp(testConfig, { db: stubDb });
    const res = await app.inject({
      method: 'GET',
      url: '/api/admin/galleries/not-a-uuid',
      headers: { 'x-api-key': 'cms-test-key-123' },
    });
    expect(res.statusCode).toBe(404);
    await app.close();
  });
});
