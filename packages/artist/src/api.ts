import type {
  GenerateArtworkDescriptionInput,
  ProfileCompletenessResult,
  UploadQualityDiagnostics,
} from '@art-gallery/shared';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const hasJson = init?.body !== undefined && !(init.body instanceof FormData);
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      ...(hasJson ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export interface ArtistProfile {
  id: string;
  name: string;
  slug: string;
  email: string | null;
  shortBio: string;
  bio: string;
  avatarAssetId: string | null;
  avatarUrl: string | null;
  website: string | null;
  location: string | null;
  birthYear: number | null;
  socialLinks: Record<string, string>;
  externalLinks: Array<{ label: string; url: string }>;
}

export interface ArtistArtwork {
  id: string;
  title: string;
  slug: string;
  workNumber: string | null;
  kind: 'painting' | 'sculpture';
  description: string;
  year: string | null;
  medium: string | null;
  editionSize: number;
  widthCm: number;
  heightCm: number;
  depthCm: number;
  cornerRadiusMm: number;
  canvasColor: string;
  primaryAssetId: string;
  imageUrl: string;
  thumbUrl: string;
  saleStatus: 'for_sale' | 'not_for_sale' | 'reserved' | 'sold';
  priceCents: number | null;
  currency: string;
  externalBuyUrl: string | null;
  likesCount: number;
  placementCount?: number;
  isPlaced?: boolean;
}

export interface ArtistExhibitionCall {
  id: string;
  exhibitionId: string;
  exhibitionTitle: string;
  exhibitionSlug: string;
  exhibitionStatus: string;
  message: string;
  maxWorks: number | null;
  deadlineAt: string | null;
  allow3dPreview: boolean;
  submissions: Array<{ id: string; artworkId: string; artistNote: string }>;
}

export interface ArtistExhibitionSummary {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  status: string;
  posterUrl: string | null;
  canPreview3d: boolean;
}

export const artistApi = {
  me: () =>
    request<{
      authenticated: boolean;
      user?: { id: string; email: string; name: string; role: 'owner' | 'staff' | 'artist'; artistId: string | null };
    }>('/api/auth/me'),
  providers: () =>
    request<{
      password: boolean;
      magicLink: boolean;
      google: boolean;
      oidc: boolean;
      oidcDisplayName: string;
    }>('/api/auth/providers'),
  login: (email: string, password: string) =>
    request<{ authenticated: boolean; user?: { role: string } }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  requestMagicLink: (email: string) =>
    request<{ ok: boolean }>('/api/auth/magic-link', {
      method: 'POST',
      body: JSON.stringify({ email, portal: 'artist' }),
    }),
  inspectInvite: (token: string) =>
    request<{ email: string; name: string; role: string; galleryTitle: string }>(
      `/api/auth/invite/${encodeURIComponent(token)}`,
    ),
  acceptInvite: (token: string, payload: { name?: string; password: string }) =>
    request<{ authenticated: boolean }>(`/api/auth/invite/${encodeURIComponent(token)}/accept`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () => request<{ authenticated: false }>('/api/auth/logout', { method: 'POST', body: '{}' }),

  getProfile: () =>
    request<{ artist: ArtistProfile; completeness: ProfileCompletenessResult }>('/api/artist/profile'),
  saveProfile: (payload: Partial<ArtistProfile>) =>
    request<{ artist: ArtistProfile; completeness: ProfileCompletenessResult }>('/api/artist/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  listArtworks: () => request<{ items: ArtistArtwork[] }>('/api/artist/artworks'),
  createArtwork: (payload: Record<string, unknown>) =>
    request<{ artwork: ArtistArtwork }>('/api/artist/artworks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateArtwork: (id: string, payload: Record<string, unknown>) =>
    request<{ artwork: ArtistArtwork }>(`/api/artist/artworks/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteArtwork: (id: string) =>
    request<{ deleted: boolean }>(`/api/artist/artworks/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  uploadAsset: (
    file: File,
    opts?: {
      widthCm?: number;
      heightCm?: number;
      format?: 'webp' | 'original';
      maxDim?: number | null;
      quality?: number;
    },
  ) => {
    const fd = new FormData();
    fd.append('file', file);
    const params = new URLSearchParams();
    if (opts?.widthCm) params.set('widthCm', String(opts.widthCm));
    if (opts?.heightCm) params.set('heightCm', String(opts.heightCm));
    if (opts?.format) params.set('format', opts.format);
    if (opts?.maxDim !== undefined) {
      params.set('maxDim', opts.maxDim === null ? '0' : String(opts.maxDim));
    }
    if (opts?.quality !== undefined) params.set('quality', String(opts.quality));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<{
      asset: { id: string; url: string; thumbUrl: string; widthPx?: number | null; heightPx?: number | null };
      diagnostics: UploadQualityDiagnostics | null;
    }>(`/api/artist/assets/upload${qs}`, {
      method: 'POST',
      body: fd,
    });
  },

  listCalls: () => request<{ items: ArtistExhibitionCall[] }>('/api/artist/calls'),
  submitToCall: (callId: string, artworkId: string, artistNote = '') =>
    request<{ submission: unknown }>(`/api/artist/calls/${encodeURIComponent(callId)}/submissions`, {
      method: 'POST',
      body: JSON.stringify({ artworkId, artistNote }),
    }),
  withdrawFromCall: (callId: string, artworkId: string) =>
    request<{ deleted: boolean }>(
      `/api/artist/calls/${encodeURIComponent(callId)}/submissions/${encodeURIComponent(artworkId)}`,
      { method: 'DELETE' },
    ),

  listExhibitions: () => request<{ items: ArtistExhibitionSummary[] }>('/api/artist/exhibitions'),
  getExhibitionPreview: (id: string) =>
    request<Record<string, unknown>>(`/api/artist/exhibitions/${encodeURIComponent(id)}/preview`),

  getStatsAndSales: () =>
    request<{
      telemetry: {
        totalInspects: number;
        totalLikes: number;
        totalInquiries: number;
        artworkPerformance: Array<{
          artworkId: string;
          title: string;
          inspects: number;
          likes: number;
          inquiries: number;
          saleStatus: string;
        }>;
      };
      summary: {
        soldCount: number;
        totalArtistShareCents: number;
        paidOutCents: number;
        openPayoutsCents: number;
        currency: string;
      };
      sales: Array<{
        id: string;
        saleNumber: string;
        soldAt: string;
        channel: 'inquiry' | 'direct_stripe' | 'external' | 'offline';
        artworkId: string;
        artworkTitle: string;
        exhibitionTitle: string | null;
        quantity: number;
        currency: string;
        grossAmountCents: number;
        netAmountCents: number;
        commissionBpsApplied: number;
        commissionBaseApplied: string;
        artistShareCents: number;
        paymentStatus: 'pending' | 'paid' | 'refunded' | 'cancelled';
        artistPayoutStatus: 'unpaid' | 'scheduled' | 'paid';
        artistPaidAt: string | null;
        artistPayoutReference: string | null;
      }>;
    }>('/api/artist/stats-and-sales'),
  getSalesCsvExportUrl: (locale: 'en' | 'de') => `/api/artist/sales/export.csv?locale=${locale}`,
  getAIStatus: () => request<{ configured: boolean; model: string }>('/api/ai/status'),
  generateArtworkDescription: (payload: GenerateArtworkDescriptionInput) =>
    request<{ description: string; model: string; usedImage: boolean }>(
      '/api/artist/ai/generate-artwork-description',
      { method: 'POST', body: JSON.stringify(payload) },
    ),
};
