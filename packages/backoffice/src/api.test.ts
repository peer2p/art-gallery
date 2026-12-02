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

  it('calls gallery decoration placement endpoints with expected methods and URLs', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify([{ id: 'gdp-1' }]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'gdp-2' }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'gdp-2' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ deleted: true }), { status: 200 }));

    const list = await api.listGalleryDecorationPlacements('gal-1');
    expect(list).toHaveLength(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/admin/galleries/gal-1/decoration-placements');

    await api.createGalleryDecorationPlacement('gal-1', { galleryId: 'gal-1', decorationId: 'dec-1' });
    expect(String(fetchMock.mock.calls[1][0])).toBe('/api/admin/galleries/gal-1/decoration-placements');
    expect(fetchMock.mock.calls[1][1]?.method).toBe('POST');

    await api.updateGalleryDecorationPlacement('gdp-2', { rotation: { x: 0, y: 1.57, z: 0 } });
    expect(String(fetchMock.mock.calls[2][0])).toBe('/api/admin/gallery-decoration-placements/gdp-2');
    expect(fetchMock.mock.calls[2][1]?.method).toBe('PATCH');

    await api.deleteGalleryDecorationPlacement('gdp-2');
    expect(String(fetchMock.mock.calls[3][0])).toBe('/api/admin/gallery-decoration-placements/gdp-2');
    expect(fetchMock.mock.calls[3][1]?.method).toBe('DELETE');
  });

  it('calls bulk delete placements endpoint for an exhibition', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ deleted: true, deletedCount: 3, deletedIds: ['p-1', 'p-2', 'p-3'] }), {
        status: 200,
      }),
    );

    const result = await api.deleteAllPlacements('ex-42');
    expect(result).toEqual({ deleted: true, deletedCount: 3, deletedIds: ['p-1', 'p-2', 'p-3'] });
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/admin/exhibitions/ex-42/placements');
    expect(fetchMock.mock.calls[0][1]?.method).toBe('DELETE');
  });

  it('fetches all pages in listAll when total exceeds a single page', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [{ id: 'a-1' }, { id: 'a-2' }],
            total: 3,
            limit: 100,
            offset: 0,
            hasMore: true,
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [{ id: 'a-3' }],
            total: 3,
            limit: 100,
            offset: 2,
            hasMore: false,
          }),
          { status: 200 },
        ),
      );

    const all = await api.listAll('artworks');

    expect(all.map((item) => item.id)).toEqual(['a-1', 'a-2', 'a-3']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/admin/artworks?limit=100&offset=0');
    expect(String(fetchMock.mock.calls[1][0])).toBe('/api/admin/artworks?limit=100&offset=2');
  });
});
