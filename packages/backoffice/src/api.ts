import type {
  AIEndpointProbeInput,
  AISettingsPublicResponse,
  AISettingsUpdateInput,
  GenerateArtworkDescriptionInput,
  InstanceImportResponse,
  InstanceInspectResponse,
} from '@art-gallery/shared';

import type {
  FloorTexturePresetItem,
  MaterialTexturePresetItem,
  SkyboxPresetItem,
  WallTexturePresetItem,
} from '@art-gallery/shared';

export interface ApiEntity {
  id: string;
  [key: string]: unknown;
}

export type SortDirection = 'asc' | 'desc';

export interface ListQueryOptions {
  limit?: number;
  offset?: number;
  sortBy?: string;
  sortDir?: SortDirection;
  filters?: Record<string, string>;
}

export interface PaginatedList<T = ApiEntity> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const hasJsonBody = init?.body !== undefined && !(init.body instanceof FormData);
  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers: {
      ...(hasJsonBody ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export interface ImageUploadOptions {
  format?: 'webp' | 'original';
  /** Maximum width/height in px; null or 0 keeps original dimensions. */
  maxDim?: number | null;
  /** Compression quality (40..100). */
  quality?: number;
}

export interface UploadedAssetResponse {
  id: string;
  url: string;
  widthPx?: number | null;
  heightPx?: number | null;
  sizeBytes?: number;
  mimeType?: string;
}

export const api = {
  me: () =>
    request<{
      authenticated: boolean;
      email?: string;
      user?: { id: string; email: string; name: string; role: 'owner' | 'staff' | 'artist'; artistId: string | null };
    }>('/api/auth/me'),
  authProviders: () =>
    request<{
      password: boolean;
      magicLink: boolean;
      google: boolean;
      oidc: boolean;
      oidcDisplayName: string;
      setupRequired: boolean;
    }>('/api/auth/providers'),
  login: (email: string, password: string) =>
    request<{
      authenticated: boolean;
      email: string;
      user?: { id: string; email: string; name: string; role: 'owner' | 'staff' | 'artist'; artistId: string | null };
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  requestMagicLink: (email: string, portal: 'backoffice' | 'artist' = 'backoffice') =>
    request<{ ok: boolean }>('/api/auth/magic-link', {
      method: 'POST',
      body: JSON.stringify({ email, portal }),
    }),
  completeSetup: (payload: { token?: string; email: string; name: string; password: string }) =>
    request<{ authenticated: boolean; user: { id: string; email: string; name: string; role: 'owner' } }>(
      '/api/auth/setup',
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  inspectInvite: (token: string) =>
    request<{ email: string; name: string; role: 'staff' | 'artist'; galleryTitle: string }>(
      `/api/auth/invite/${encodeURIComponent(token)}`,
    ),
  acceptInvite: (token: string, payload: { name?: string; password: string }) =>
    request<{ authenticated: boolean; user: { id: string; email: string; name: string; role: string } }>(
      `/api/auth/invite/${encodeURIComponent(token)}/accept`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  logout: () => request<{ authenticated: false }>('/api/auth/logout', { method: 'POST', body: '{}' }),

  listSkyboxPresets: () =>
    request<{ items: SkyboxPresetItem[] }>('/api/assets/skybox-presets').then((r) => r.items ?? []),

  listWallTexturePresets: () =>
    request<{ items: WallTexturePresetItem[] }>('/api/assets/wall-textures').then((r) => r.items ?? []),

  listFloorTexturePresets: () =>
    request<{ items: FloorTexturePresetItem[] }>('/api/assets/floor-textures').then((r) => r.items ?? []),

  listMaterialTexturePresets: () =>
    request<{ items: MaterialTexturePresetItem[] }>('/api/assets/material-textures').then((r) => r.items ?? []),

  fetchPresetTextureFile: async (kind: 'wall' | 'floor' | 'material', filename: string): Promise<File> => {
    const folder =
      kind === 'wall' ? 'wall-textures' : kind === 'floor' ? 'floor-textures' : 'material-textures';
    const res = await fetch(`/api/assets/${folder}/${encodeURIComponent(filename)}`, {
      credentials: 'include',
    });
    if (!res.ok) {
      throw new Error(`Failed to load preset texture (${res.status})`);
    }
    const blob = await res.blob();
    const mimeType = blob.type || (filename.toLowerCase().endsWith('.png') ? 'image/png' : filename.toLowerCase().endsWith('.webp') ? 'image/webp' : 'image/jpeg');
    return new File([blob], filename, { type: mimeType });
  },

  listPage: <T = ApiEntity>(resource: string, opts: ListQueryOptions = {}) => {
    const params = new URLSearchParams();
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.offset !== undefined) params.set('offset', String(opts.offset));
    if (opts.sortBy) params.set('sortBy', opts.sortBy);
    if (opts.sortDir) params.set('sortDir', opts.sortDir);
    if (opts.filters) {
      for (const [k, v] of Object.entries(opts.filters)) {
        if (v) params.set(k, v);
      }
    }
    const qs = params.toString();
    return request<PaginatedList<T>>(`/api/admin/${resource}${qs ? `?${qs}` : ''}`);
  },

  listAll: async <T = ApiEntity>(resource: string): Promise<T[]> => {
    const pageSize = 100;
    const allItems: T[] = [];
    let offset = 0;

    while (true) {
      const page = await api.listPage<T>(resource, { limit: pageSize, offset });
      allItems.push(...page.items);
      if (!page.hasMore || page.items.length === 0) {
        break;
      }
      offset += page.items.length;
    }

    return allItems;
  },

  getById: <T = ApiEntity>(resource: string, id: string) =>
    request<T>(`/api/admin/${resource}/${encodeURIComponent(id)}`),

  create: <T = ApiEntity>(resource: string, payload: unknown) =>
    request<T>(`/api/admin/${resource}`, { method: 'POST', body: JSON.stringify(payload) }),
  update: <T = ApiEntity>(resource: string, id: string, payload: unknown) =>
    request<T>(`/api/admin/${resource}/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  remove: (resource: string, id: string) =>
    request<{ deleted: boolean }>(`/api/admin/${resource}/${id}`, { method: 'DELETE' }),

  getGallerist: () => request<ApiEntity>('/api/admin/gallerist'),
  saveGallerist: (payload: unknown) =>
    request<ApiEntity>('/api/admin/gallerist', { method: 'PUT', body: JSON.stringify(payload) }),

  listPlacements: (exhibitionId: string) =>
    request<ApiEntity[]>(`/api/admin/exhibitions/${exhibitionId}/placements`),
  createPlacement: (exhibitionId: string, payload: unknown) =>
    request<ApiEntity>(`/api/admin/exhibitions/${exhibitionId}/placements`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updatePlacement: (placementId: string, payload: unknown) =>
    request<ApiEntity>(`/api/admin/placements/${placementId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deletePlacement: (placementId: string) =>
    request<{ deleted: boolean }>(`/api/admin/placements/${placementId}`, { method: 'DELETE' }),
  deleteAllPlacements: (exhibitionId: string) =>
    request<{ deleted: boolean; deletedCount: number; deletedIds: string[] }>(
      `/api/admin/exhibitions/${exhibitionId}/placements`,
      { method: 'DELETE' },
    ),

  listDecorationPlacements: (exhibitionId: string) =>
    request<ApiEntity[]>(`/api/admin/exhibitions/${exhibitionId}/decoration-placements`),
  createDecorationPlacement: (exhibitionId: string, payload: unknown) =>
    request<ApiEntity>(`/api/admin/exhibitions/${exhibitionId}/decoration-placements`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDecorationPlacement: (placementId: string, payload: unknown) =>
    request<ApiEntity>(`/api/admin/decoration-placements/${placementId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteDecorationPlacement: (placementId: string) =>
    request<{ deleted: boolean }>(`/api/admin/decoration-placements/${placementId}`, { method: 'DELETE' }),

  listGalleryDecorationPlacements: (galleryId: string) =>
    request<ApiEntity[]>(`/api/admin/galleries/${galleryId}/decoration-placements`),
  createGalleryDecorationPlacement: (galleryId: string, payload: unknown) =>
    request<ApiEntity>(`/api/admin/galleries/${galleryId}/decoration-placements`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateGalleryDecorationPlacement: (placementId: string, payload: unknown) =>
    request<ApiEntity>(`/api/admin/gallery-decoration-placements/${placementId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteGalleryDecorationPlacement: (placementId: string) =>
    request<{ deleted: boolean }>(`/api/admin/gallery-decoration-placements/${placementId}`, { method: 'DELETE' }),

  uploadAsset: async (
    file: File,
    kind?: string,
    name?: string,
    optimization?: ImageUploadOptions,
  ): Promise<UploadedAssetResponse> => {
    const fd = new FormData();
    fd.append('file', file);
    const params = new URLSearchParams();
    if (kind) params.set('kind', kind);
    if (name && name.trim()) params.set('name', name.trim());
    if (optimization?.format) params.set('format', optimization.format);
    if (optimization?.maxDim !== undefined) {
      params.set('maxDim', optimization.maxDim === null ? '0' : String(optimization.maxDim));
    }
    if (optimization?.quality !== undefined) {
      params.set('quality', String(optimization.quality));
    }
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<UploadedAssetResponse>(`/api/admin/assets${qs}`, {
      method: 'POST',
      body: fd,
    });
  },

  // --- Users & Invitations ---
  listUsers: () =>
    request<{
      items: Array<{
        id: string;
        email: string;
        name: string;
        role: 'owner' | 'staff' | 'artist';
        status: 'invited' | 'active' | 'disabled';
        artistId: string | null;
        artistName: string | null;
        lastLoginAt: string | null;
        createdAt: string;
      }>;
    }>('/api/admin/users'),
  inviteUser: (payload: { email: string; name?: string; role: 'staff' | 'artist'; artistId?: string }) =>
    request<{ user: ApiEntity; mailSent: boolean; mailSimulated?: boolean; mailError?: string }>(
      '/api/admin/users/invite',
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  inviteArtistById: (artistId: string) =>
    request<{ user: ApiEntity; mailSent: boolean; mailSimulated?: boolean; mailError?: string }>(
      `/api/admin/artists/${encodeURIComponent(artistId)}/invite`,
      { method: 'POST', body: '{}' },
    ),
  updateUser: (id: string, payload: { name?: string; role?: string; status?: string }) =>
    request<{ user: ApiEntity }>(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteUser: (id: string) =>
    request<{ deleted: boolean }>(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // --- Email Templates & Logs ---
  listEmailTemplates: (locale: 'en' | 'de') =>
    request<{
      locale: 'en' | 'de';
      items: Array<{
        key: string;
        locale: 'en' | 'de';
        subject: string;
        bodyHtml: string;
        isCustom: boolean;
        placeholders: string[];
      }>;
    }>(`/api/admin/email-templates?locale=${locale}`),
  saveEmailTemplate: (key: string, locale: 'en' | 'de', payload: { subject: string; bodyHtml: string }) =>
    request<{ ok: boolean }>(`/api/admin/email-templates/${encodeURIComponent(key)}/${locale}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  resetEmailTemplate: (key: string, locale: 'en' | 'de') =>
    request<{ ok: boolean; subject: string; bodyHtml: string }>(
      `/api/admin/email-templates/${encodeURIComponent(key)}/${locale}/reset`,
      { method: 'POST', body: '{}' },
    ),
  previewEmailTemplate: (payload: { key: string; locale: 'en' | 'de'; subject?: string; bodyHtml?: string }) =>
    request<{ subject: string; html: string; text: string }>('/api/admin/email-templates/preview', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  sendTestEmail: (payload: { to: string; templateKey?: string; locale: 'en' | 'de' }) =>
    request<{ ok: boolean; simulated?: boolean }>('/api/admin/email/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listEmailLogs: () =>
    request<{
      items: Array<{
        id: string;
        templateKey: string;
        recipientEmail: string;
        subject: string;
        status: 'sent' | 'failed';
        errorMessage: string | null;
        createdAt: string;
      }>;
    }>('/api/admin/email-logs'),
  retryEmailLog: (id: string) =>
    request<{ ok: boolean }>(`/api/admin/email-logs/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
      body: '{}',
    }),

  // --- Auth & Mail Settings ---
  getAuthMailSettings: () =>
    request<{
      smtpConfig: { host: string; port: number; secure: boolean; user: string; hasPass: boolean; from: string };
      oauthConfig: {
        googleClientId: string;
        hasGoogleClientSecret: boolean;
        oidcIssuer: string;
        oidcClientId: string;
        hasOidcClientSecret: boolean;
        oidcDisplayName: string;
      };
      callbackUrls: { google: string; oidc: string };
    }>('/api/admin/settings/auth-mail'),
  saveAuthMailSettings: (payload: unknown) =>
    request<{ ok: boolean }>('/api/admin/settings/auth-mail', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // --- Exhibition Call for Works ---
  listExhibitionCalls: (exhibitionId: string) =>
    request<{
      items: Array<{
        id: string;
        exhibitionId: string;
        artistId: string;
        artistName: string;
        artistEmail: string | null;
        message: string;
        maxWorks: number | null;
        deadlineAt: string | null;
        allow3dPreview: boolean;
        invitedAt: string;
        submissions: Array<{
          id: string;
          artworkId: string;
          artworkTitle: string;
          primaryAssetId: string;
          widthCm: number;
          heightCm: number;
          artistNote: string;
        }>;
      }>;
    }>(`/api/admin/exhibitions/${encodeURIComponent(exhibitionId)}/calls`),
  createExhibitionCall: (
    exhibitionId: string,
    payload: {
      artistId: string;
      message?: string;
      maxWorks?: number | null;
      deadlineAt?: string | null;
      allow3dPreview?: boolean;
      sendEmail?: boolean;
    },
  ) =>
    request<{ call: ApiEntity; mailSent: boolean }>(
      `/api/admin/exhibitions/${encodeURIComponent(exhibitionId)}/calls`,
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  deleteExhibitionCall: (exhibitionId: string, callId: string) =>
    request<{ deleted: boolean }>(
      `/api/admin/exhibitions/${encodeURIComponent(exhibitionId)}/calls/${encodeURIComponent(callId)}`,
      { method: 'DELETE' },
    ),

  // --- Commerce Settings & Sales Ledger ---
  getCommerceSettings: () =>
    request<{
      defaultCurrency: string;
      defaultTaxRateBps: number;
      defaultCommissionBps: number;
      defaultCommissionBase: 'gross' | 'net_after_tax' | 'net_after_fees';
      termsUrl: string | null;
      withdrawalPolicyUrl: string | null;
      defaultPurchaseTerms: {
        termsDe: string;
        termsEn: string;
        shippingNoteDe: string;
        shippingNoteEn: string;
        pickupInfoDe: string;
        pickupInfoEn: string;
      };
      outboundWebhookUrls: string[];
      webhookSecret: string;
      utmSource: string;
      utmMedium: string;
      stripeEnabled?: boolean;
      hasStripeSecretKey?: boolean;
      hasStripeWebhookSecret?: boolean;
      defaultShippingCents?: number;
      reservationMinutes?: number;
    }>('/api/admin/commerce/settings'),
  saveCommerceSettings: (payload: unknown) =>
    request<Record<string, unknown>>('/api/admin/commerce/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  listSales: (filters?: { channel?: string; artistPayoutStatus?: string; paymentStatus?: string }) => {
    const params = new URLSearchParams();
    if (filters?.channel) params.set('channel', filters.channel);
    if (filters?.artistPayoutStatus) params.set('artistPayoutStatus', filters.artistPayoutStatus);
    if (filters?.paymentStatus) params.set('paymentStatus', filters.paymentStatus);
    const qs = params.toString();
    return request<{
      items: Array<{
        id: string;
        saleNumber: string;
        channel: 'inquiry' | 'direct_stripe' | 'external' | 'offline';
        exhibitionId: string | null;
        exhibitionTitle: string | null;
        artworkId: string;
        artworkTitle: string;
        artistId: string;
        artistName: string;
        inquiryId: string | null;
        quantity: number;
        currency: string;
        grossAmountCents: number;
        netAmountCents: number;
        shippingCents: number;
        taxRateBps: number;
        taxAmountCents: number;
        paymentFeeCents: number;
        commissionBpsApplied: number;
        commissionBaseApplied: 'gross' | 'net_after_tax' | 'net_after_fees';
        galleryShareCents: number;
        artistShareCents: number;
        buyerName: string;
        buyerEmail: string | null;
        buyerCountry: string | null;
        paymentStatus: 'pending' | 'paid' | 'refunded' | 'cancelled';
        artistPayoutStatus: 'unpaid' | 'scheduled' | 'paid';
        artistPaidAt: string | null;
        artistPayoutReference: string | null;
        externalOrderId: string | null;
        notes: string;
        soldAt: string;
      }>;
      summary: {
        totalCount: number;
        totalGrossCents: number;
        totalNetCents: number;
        totalTaxCents: number;
        totalGalleryShareCents: number;
        totalArtistShareCents: number;
        unpaidArtistShareCents: number;
        currency: string;
      };
    }>(`/api/admin/sales${qs ? `?${qs}` : ''}`);
  },
  createSale: (payload: Record<string, unknown>) =>
    request<Record<string, unknown>>('/api/admin/sales', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateSale: (id: string, payload: Record<string, unknown>) =>
    request<Record<string, unknown>>(`/api/admin/sales/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  getSalesCsvExportUrl: (locale: 'en' | 'de', filters?: { channel?: string; artistPayoutStatus?: string }) => {
    const params = new URLSearchParams({ locale });
    if (filters?.channel) params.set('channel', filters.channel);
    if (filters?.artistPayoutStatus) params.set('artistPayoutStatus', filters.artistPayoutStatus);
    return `/api/admin/sales/export.csv?${params.toString()}`;
  },
  getDashboard: (opts?: { days?: string; exhibitionId?: string }) => {
    const params = new URLSearchParams();
    if (opts?.days) params.set('days', opts.days);
    if (opts?.exhibitionId) params.set('exhibitionId', opts.exhibitionId);
    const qs = params.toString();
    return request<{
      periodDays: number | null;
      visitors: {
        uniqueVisitors: number;
        exhibitionViews: number;
        artworkInspects: number;
        externalBuyClicks: number;
        inquiryStarts: number;
        inquirySubmits: number;
        inspectToInquiryRate: number;
      };
      topArtworks: Array<{
        artworkId: string;
        title: string;
        artistName: string;
        inspects: number;
        likes: number;
        inquiries: number;
      }>;
      topExhibitions: Array<{
        exhibitionId: string;
        title: string;
        slug: string;
        views: number;
        uniqueVisitors: number;
        inquiries: number;
      }>;
      opportunities: {
        totalOpen: number;
        byStatus: Record<string, number>;
        pipelineValueCents: number;
        overdueReservations: number;
      };
      finances: {
        totalSalesCount: number;
        totalGrossCents: number;
        totalNetCents: number;
        totalTaxCents: number;
        totalGalleryShareCents: number;
        totalArtistShareCents: number;
        unpaidArtistShareCents: number;
        currency: string;
      };
    }>(`/api/admin/dashboard${qs ? `?${qs}` : ''}`);
  },

  // --- AI Settings & Generation ---
  getAISettings: () => request<AISettingsPublicResponse>('/api/admin/settings/ai'),
  saveAISettings: (payload: AISettingsUpdateInput) =>
    request<AISettingsPublicResponse>('/api/admin/settings/ai', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  testAIConnection: (payload: AIEndpointProbeInput) =>
    request<{ ok: boolean; latencyMs: number; model: string; reply?: string; error?: string }>(
      '/api/admin/settings/ai/test',
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  discoverAIModels: (payload: AIEndpointProbeInput) =>
    request<{ models: string[] }>('/api/admin/settings/ai/models', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getAIStatus: () => request<{ configured: boolean; model: string }>('/api/ai/status'),
  generateArtworkDescription: (payload: GenerateArtworkDescriptionInput) =>
    request<{ description: string; model: string; usedImage: boolean }>(
      '/api/admin/ai/generate-artwork-description',
      { method: 'POST', body: JSON.stringify(payload) },
    ),

  // --- Instance Export & Import ---
  downloadInstanceExport: async (includeOperational = false): Promise<{ blob: Blob; filename: string }> => {
    const qs = includeOperational ? '?includeOperational=true' : '';
    const res = await fetch(`/api/admin/instance/export${qs}`, {
      method: 'GET',
      credentials: 'include',
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(text || `HTTP ${res.status}`);
    }
    const disposition = res.headers.get('Content-Disposition') ?? '';
    const match = /filename="([^"]+)"/i.exec(disposition);
    const filename = match?.[1] ?? 'art-gallery-instance.zip';
    const blob = await res.blob();
    return { blob, filename };
  },
  inspectInstanceImport: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<InstanceInspectResponse>('/api/admin/instance/import/inspect', {
      method: 'POST',
      body: fd,
    });
  },
  importInstanceArchive: (file: File, options?: { importOperational?: boolean }) => {
    const fd = new FormData();
    fd.append('file', file);
    const qs =
      options?.importOperational !== undefined
        ? `?importOperational=${options.importOperational ? 'true' : 'false'}`
        : '';
    return request<InstanceImportResponse>(`/api/admin/instance/import${qs}`, {
      method: 'POST',
      body: fd,
    });
  },
};
