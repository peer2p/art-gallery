import { describe, expect, it, vi } from 'vitest';
import type { FastifyRequest } from 'fastify';
import { resolvePublicBaseUrl } from '../auth.js';
import { loadConfig } from '../config.js';
import { bootstrapInitialOwner } from './bootstrap.js';
import { generateOpaqueToken, hashOpaqueToken, hashPassword, verifyPassword } from './password.js';
import {
  buildAuthorizationUrl,
  clearOidcDiscoveryCache,
  exchangeCodeForProfile,
  generatePkcePair,
  resolveOAuthEndpoints,
} from './oauth.js';

describe('password and token crypto helpers', () => {
  it('hashes and verifies passwords with scrypt', async () => {
    const hash = await hashPassword('super-secret-password');
    expect(hash.startsWith('scrypt:')).toBe(true);
    expect(await verifyPassword('super-secret-password', hash)).toBe(true);
    expect(await verifyPassword('wrong-password', hash)).toBe(false);
    expect(await verifyPassword('super-secret-password', null)).toBe(false);
  });

  it('generates opaque tokens whose SHA-256 hash matches deterministically', () => {
    const { rawToken, tokenHash } = generateOpaqueToken(32);
    expect(rawToken.length).toBeGreaterThan(20);
    expect(hashOpaqueToken(rawToken)).toBe(tokenHash);
  });
});

describe('OAuth / OIDC PKCE helpers', () => {
  it('builds Google authorization URL with PKCE S256 parameters', async () => {
    const { codeChallenge, state } = generatePkcePair();
    const endpoints = await resolveOAuthEndpoints('google', {
      googleClientId: 'cid',
      googleClientSecret: 'sec',
      oidcIssuer: '',
      oidcClientId: '',
      oidcClientSecret: '',
      oidcDisplayName: 'SSO',
    });

    const url = new URL(
      buildAuthorizationUrl({
        authorizationEndpoint: endpoints.authorizationEndpoint,
        clientId: 'cid',
        redirectUri: 'https://gallery.example.com/api/auth/oauth/google/callback',
        state,
        codeChallenge,
      }),
    );

    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('code_challenge')).toBe(codeChallenge);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe(state);
    expect(url.searchParams.get('scope')).toBe('openid email profile');
  });

  it('discovers generic OIDC endpoints and exchanges authorization code for profile', async () => {
    clearOidcDiscoveryCache();
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/.well-known/openid-configuration')) {
        return new Response(
          JSON.stringify({
            authorization_endpoint: 'https://idp.example.com/auth',
            token_endpoint: 'https://idp.example.com/token',
            userinfo_endpoint: 'https://idp.example.com/userinfo',
          }),
          { status: 200 },
        );
      }
      if (url === 'https://idp.example.com/token') {
        return new Response(JSON.stringify({ access_token: 'tok-123' }), { status: 200 });
      }
      if (url === 'https://idp.example.com/userinfo') {
        return new Response(
          JSON.stringify({
            sub: 'user-42',
            email: 'Artist@Example.com',
            email_verified: true,
            name: 'Clara Lindner',
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    }) as unknown as typeof fetch;

    const endpoints = await resolveOAuthEndpoints(
      'oidc',
      {
        googleClientId: '',
        googleClientSecret: '',
        oidcIssuer: 'https://idp.example.com',
        oidcClientId: 'oidc-cid',
        oidcClientSecret: 'oidc-sec',
        oidcDisplayName: 'Gallery SSO',
      },
      mockFetch,
    );

    const profile = await exchangeCodeForProfile({
      provider: 'oidc',
      endpoints,
      clientId: 'oidc-cid',
      clientSecret: 'oidc-sec',
      redirectUri: 'https://gallery.example.com/api/auth/oauth/oidc/callback',
      code: 'auth-code',
      codeVerifier: 'verifier',
      fetchImpl: mockFetch,
    });

    expect(profile).toEqual({
      provider: 'oidc',
      providerAccountId: 'user-42',
      email: 'artist@example.com',
      emailVerified: true,
      name: 'Clara Lindner',
    });
  });
});

describe('resolvePublicBaseUrl', () => {
  it('uses localhost Origin header in development mode and PUBLIC_URL in production', () => {
    const devConfig = loadConfig({
      NODE_ENV: 'development',
      PUBLIC_URL: 'http://localhost:3000',
      ADMIN_EMAIL: 'owner@example.com',
      SESSION_SECRET: '0123456789abcdef0123456789abcdef',
    });
    const prodConfig = loadConfig({
      NODE_ENV: 'production',
      PUBLIC_URL: 'https://gallery.example.com/',
      ADMIN_EMAIL: 'owner@example.com',
      ADMIN_PASSWORD: 'secure-password',
      SESSION_SECRET: '0123456789abcdef0123456789abcdef',
    });

    const devReq = { headers: { origin: 'http://localhost:5173' } } as unknown as FastifyRequest;
    expect(resolvePublicBaseUrl(devReq, devConfig)).toBe('http://localhost:5173');
    expect(resolvePublicBaseUrl(devReq, prodConfig)).toBe('https://gallery.example.com');
  });
});

describe('bootstrapInitialOwner', () => {
  it('syncs updated ADMIN_PASSWORD to an existing owner account in the database', async () => {
    const oldHash = await hashPassword('old-password');
    let updatedValues: Record<string, unknown> | null = null;
    let selectCall = 0;

    const fakeDb = {
      select: () => ({
        from: () => ({
          limit: async () => {
            selectCall += 1;
            return [{ id: 'owner-1' }];
          },
          where: () => ({
            limit: async () => [
              {
                id: 'owner-1',
                email: 'owner@example.com',
                role: 'owner',
                status: 'active',
                passwordHash: oldHash,
              },
            ],
          }),
        }),
      }),
      update: () => ({
        set: (vals: Record<string, unknown>) => {
          updatedValues = vals;
          return {
            where: async () => [],
          };
        },
      }),
    };

    const config = loadConfig({
      NODE_ENV: 'development',
      PUBLIC_URL: 'http://localhost:3000',
      ADMIN_EMAIL: 'owner@example.com',
      ADMIN_PASSWORD: 'new-env-password',
      SESSION_SECRET: '0123456789abcdef0123456789abcdef',
    });

    const result = await bootstrapInitialOwner(fakeDb as never, config);
    expect(result.status).toBe('existing_users');
    expect(selectCall).toBe(1);
    expect(updatedValues).not.toBeNull();
    expect(await verifyPassword('new-env-password', String(updatedValues!['passwordHash']))).toBe(true);
  });
});
