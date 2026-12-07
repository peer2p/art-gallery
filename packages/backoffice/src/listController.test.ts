import { describe, expect, it, vi } from 'vitest';
import type { ApiEntity, ListQueryOptions, PaginatedList } from './api.js';
import { ListController, renderPrimaryCell } from './listController.js';

function createMockFetcher(allRows: ApiEntity[]) {
  return vi.fn(async (opts: ListQueryOptions): Promise<PaginatedList<ApiEntity>> => {
    const sortBy = opts.sortBy ?? 'name';
    const sortDir = opts.sortDir ?? 'asc';
    const filters = opts.filters ?? {};
    const filtered = allRows.filter((row) =>
      Object.entries(filters).every(([k, v]) => !v || String(row[k] ?? '') === v),
    );
    const sorted = [...filtered].sort((a, b) => {
      const av = String(a[sortBy] ?? '');
      const bv = String(b[sortBy] ?? '');
      return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
    });
    const offset = opts.offset ?? 0;
    const limit = opts.limit ?? 2;
    const items = sorted.slice(offset, offset + limit);
    return {
      items,
      total: sorted.length,
      limit,
      offset,
      hasMore: offset + items.length < sorted.length,
    };
  });
}

describe('@art-gallery/backoffice ListController', () => {
  const dataset: ApiEntity[] = [
    { id: '1', name: 'Charlie' },
    { id: '2', name: 'Alice' },
    { id: '3', name: 'Bob' },
  ];

  it('paginates via infinite scroll until hasMore is false', async () => {
    const fetcher = createMockFetcher(dataset);
    const ctrl = new ListController(fetcher, 'name', 'asc', 2);

    await ctrl.loadInitial();
    expect(ctrl.items.map((i) => i.name)).toEqual(['Alice', 'Bob']);
    expect(ctrl.hasMore).toBe(true);

    const loadedSecond = await ctrl.loadNextPage();
    expect(loadedSecond).toBe(true);
    expect(ctrl.items.map((i) => i.name)).toEqual(['Alice', 'Bob', 'Charlie']);
    expect(ctrl.hasMore).toBe(false);

    // Further calls do not trigger extra fetches
    const loadedThird = await ctrl.loadNextPage();
    expect(loadedThird).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('toggles sort direction and resets pagination', async () => {
    const fetcher = createMockFetcher(dataset);
    const ctrl = new ListController(fetcher, 'name', 'asc', 2);

    await ctrl.loadInitial();
    expect(ctrl.items[0].name).toBe('Alice');

    await ctrl.toggleSort('name');
    expect(ctrl.sortDir).toBe('desc');
    expect(ctrl.items[0].name).toBe('Charlie');
  });

  it('tracks selected row for master-detail editing', async () => {
    const fetcher = createMockFetcher(dataset);
    const ctrl = new ListController(fetcher, 'name', 'asc', 10);
    await ctrl.loadInitial();

    const selected = ctrl.selectRow('2');
    expect(selected?.name).toBe('Alice');
    expect(ctrl.selectedItem?.id).toBe('2');

    ctrl.selectRow(null);
    expect(ctrl.selectedItem).toBeNull();
  });

  it('applies and clears filters while resetting pagination and selection', async () => {
    const rows: ApiEntity[] = [
      { id: '1', name: 'Work A', artistId: 'artist-1' },
      { id: '2', name: 'Work B', artistId: 'artist-2' },
      { id: '3', name: 'Work C', artistId: 'artist-1' },
    ];
    const fetcher = createMockFetcher(rows);
    const ctrl = new ListController(fetcher, 'name', 'asc', 10);
    await ctrl.loadInitial();
    ctrl.selectRow('2');

    await ctrl.setFilter('artistId', 'artist-1');
    expect(ctrl.selectedId).toBeNull();
    expect(ctrl.total).toBe(2);
    expect(ctrl.items.map((i) => i.id)).toEqual(['1', '3']);

    await ctrl.setFilter('artistId', '');
    expect(ctrl.filters.artistId).toBeUndefined();
    expect(ctrl.total).toBe(3);

    await ctrl.setFilter('artistId', 'artist-2');
    expect(ctrl.total).toBe(1);
    await ctrl.clearFilters();
    expect(ctrl.filters).toEqual({});
    expect(ctrl.total).toBe(3);
  });

  it('renders bold 200px-ellipsis primary cells with escaped HTML and tooltip', () => {
    const html = renderPrimaryCell('A "Very Long" <Artwork> Title & More');
    expect(html).toContain('class="bo-cell-primary"');
    expect(html).toContain('title="A &quot;Very Long&quot; &lt;Artwork&gt; Title &amp; More"');
    expect(html).toContain('>A &quot;Very Long&quot; &lt;Artwork&gt; Title &amp; More</span>');
  });

  it('retains the edited item across reloads even when it is not on the first page', async () => {
    const fetcher = createMockFetcher(dataset);
    const ctrl = new ListController(fetcher, 'name', 'asc', 2);

    await ctrl.loadInitial();
    await ctrl.loadNextPage();
    // '1' (Charlie) is on page 2
    ctrl.selectRow('1');
    expect(ctrl.selectedItem?.name).toBe('Charlie');

    const updated: ApiEntity = { id: '1', name: 'Charlie Updated' };
    await ctrl.loadInitial();
    // Page 1 only has Alice & Bob, so fallback keeps Charlie Updated selected for consecutive saves
    ctrl.selectRow(updated.id, updated);
    expect(ctrl.selectedId).toBe('1');
    expect(ctrl.selectedItem).toEqual(updated);

    ctrl.selectRow(null);
    expect(ctrl.selectedItem).toBeNull();
  });
});
