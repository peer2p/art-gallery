import crypto from 'node:crypto';
import type { OAuthConfig, OAuthProvider } from '@art-gallery/shared';

export interface OAuthEndpoints {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  userinfoEndpoint: string;
}

export interface OAuthUserProfile {
  provider: OAuthProvider;
  providerAccountId: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

const GOOGLE_ENDPOINTS: OAuthEndpoints = {
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
  userinfoEndpoint: 'https://openidconnect.googleapis.com/v1/userinfo',
};

const discoveryCache = new Map<string, { endpoints: OAuthEndpoints; expiresAt: number }>();

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string; state: string } {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const state = crypto.randomBytes(24).toString('base64url');
  return { codeVerifier, codeChallenge, state };
}

export async function resolveOAuthEndpoints(
  provider: OAuthProvider,
  oauthConfig: OAuthConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<OAuthEndpoints> {
  if (provider === 'google') {
    return GOOGLE_ENDPOINTS;
  }

  const issuer = oauthConfig.oidcIssuer.replace(/\/+$/, '');
  if (!issuer) {
    throw new Error('OIDC issuer URL is not configured');
  }

  const cached = discoveryCache.get(issuer);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.endpoints;
  }

  const discoveryUrl = `${issuer}/.well-known/openid-configuration`;
  const res = await fetchImpl(discoveryUrl);
  if (!res.ok) {
    throw new Error(`OIDC discovery failed with status ${res.status}`);
  }
  const doc = (await res.json()) as {
    authorization_endpoint?: string;
    token_endpoint?: string;
    userinfo_endpoint?: string;
  };
  if (!doc.authorization_endpoint || !doc.token_endpoint || !doc.userinfo_endpoint) {
    throw new Error('OIDC discovery document is missing required endpoints');
  }

  const endpoints: OAuthEndpoints = {
    authorizationEndpoint: doc.authorization_endpoint,
    tokenEndpoint: doc.token_endpoint,
    userinfoEndpoint: doc.userinfo_endpoint,
  };
  discoveryCache.set(issuer, { endpoints, expiresAt: Date.now() + 1000 * 60 * 30 });
  return endpoints;
}

export function buildAuthorizationUrl(params: {
  authorizationEndpoint: string;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(params.authorizationEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

export async function exchangeCodeForProfile(params: {
  provider: OAuthProvider;
  endpoints: OAuthEndpoints;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  code: string;
  codeVerifier: string;
  fetchImpl?: typeof fetch;
}): Promise<OAuthUserProfile> {
  const fetchFn = params.fetchImpl ?? fetch;

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: params.redirectUri,
    client_id: params.clientId,
    client_secret: params.clientSecret,
    code_verifier: params.codeVerifier,
  });

  const tokenRes = await fetchFn(params.endpoints.tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: body.toString(),
  });
  if (!tokenRes.ok) {
    throw new Error(`OAuth token exchange failed (${tokenRes.status})`);
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    throw new Error('OAuth token response missing access_token');
  }

  const userRes = await fetchFn(params.endpoints.userinfoEndpoint, {
    headers: { Authorization: `Bearer ${tokenJson.access_token}`, Accept: 'application/json' },
  });
  if (!userRes.ok) {
    throw new Error(`OAuth userinfo request failed (${userRes.status})`);
  }
  const userJson = (await userRes.json()) as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    preferred_username?: string;
  };

  if (!userJson.sub || !userJson.email) {
    throw new Error('OAuth userinfo missing sub or email');
  }

  return {
    provider: params.provider,
    providerAccountId: String(userJson.sub),
    email: userJson.email.trim().toLowerCase(),
    emailVerified: userJson.email_verified !== false,
    name: userJson.name?.trim() || userJson.preferred_username?.trim() || userJson.email.split('@')[0] || '',
  };
}

export function clearOidcDiscoveryCache(): void {
  discoveryCache.clear();
}
