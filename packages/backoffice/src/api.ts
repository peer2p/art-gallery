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
  me: () => request<{ authenticated: boolean; email?: string }>('/api/admin/me'),
  login: (email: string, password: string) =>
    request<{ authenticated: boolean; email: string }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  logout: () => request<{ authenticated: false }>('/api/admin/logout', { method: 'POST', body: '{}' }),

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
};
