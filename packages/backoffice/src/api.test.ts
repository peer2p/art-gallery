import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api.js';

describe('@art-gallery/backoffice api client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('omits Content-Type header on DELETE requests without body', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ deleted: true }), { status: 200 }),
    );

    await api.deletePlacement('placement-123');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    const headers = (init?.headers ?? {}) as Record<string, string>;
    expect(headers['Content-Type']).toBeUndefined();
  });

  it('sets Content-Type application/json on POST requests with JSON body', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: '1' }), { status: 201 }),
    );

    await api.create('artists', { name: 'Ada', slug: 'ada' });

    const [, init] = fetchMock.mock.calls[0];
    const headers = (init?.headers ?? {}) as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('appends non-empty filter parameters to listPage query strings', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ items: [], total: 0, limit: 20, offset: 0, hasMore: false }), { status: 200 }),
    );

    await api.listPage('artworks', {
      limit: 20,
      offset: 0,
      sortBy: 'title',
      sortDir: 'asc',
      filters: { artistId: 'artist-uuid-1', ignored: '' },
    });

    const [url] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('/api/admin/artworks?limit=20&offset=0&sortBy=title&sortDir=asc&artistId=artist-uuid-1');
  });

  it('fetches a single entity by encoded ID via getById', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ id: 'art-1', title: 'Sun' }), { status: 200 }),
    );

    const entity = await api.getById('artworks', 'art-1');

    expect(entity.id).toBe('art-1');
    const [url] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('/api/admin/artworks/art-1');
  });
});
