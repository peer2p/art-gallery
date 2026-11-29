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
});
