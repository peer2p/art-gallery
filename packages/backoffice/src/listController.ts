import type { ApiEntity, ListQueryOptions, PaginatedList, SortDirection } from './api.js';

export type PageFetcher<T extends ApiEntity> = (opts: ListQueryOptions) => Promise<PaginatedList<T>>;

export class ListController<T extends ApiEntity = ApiEntity> {
  public items: T[] = [];
  public total = 0;
  public hasMore = true;
  public loading = false;
  public sortBy: string;
  public sortDir: SortDirection;
  public filters: Record<string, string> = {};
  public selectedId: string | null = null;
  private selectedFallback: T | null = null;

  constructor(
    private readonly fetcher: PageFetcher<T>,
    defaultSortBy: string,
    defaultSortDir: SortDirection = 'desc',
    public readonly pageSize = 20,
  ) {
    this.sortBy = defaultSortBy;
    this.sortDir = defaultSortDir;
  }

  public get selectedItem(): T | null {
    if (!this.selectedId) return null;
    const fromPage = this.items.find((item) => item.id === this.selectedId);
    if (fromPage) return fromPage;
    return this.selectedFallback?.id === this.selectedId ? this.selectedFallback : null;
  }

  public async loadInitial(): Promise<void> {
    this.items = [];
    this.total = 0;
    this.hasMore = true;
    await this.loadNextPage();
  }

  public async loadNextPage(): Promise<boolean> {
    if (this.loading || !this.hasMore) return false;
    this.loading = true;
    try {
      const page = await this.fetcher({
        limit: this.pageSize,
        offset: this.items.length,
        sortBy: this.sortBy,
        sortDir: this.sortDir,
        filters: this.filters,
      });
      this.items = [...this.items, ...page.items];
      this.total = page.total;
      this.hasMore = page.hasMore;
      return true;
    } finally {
      this.loading = false;
    }
  }

  public async toggleSort(column: string): Promise<void> {
    if (this.sortBy === column) {
      this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortBy = column;
      this.sortDir = 'asc';
    }
    await this.loadInitial();
  }

  public async setFilter(key: string, value: string): Promise<void> {
    if (value) {
      this.filters[key] = value;
    } else {
      delete this.filters[key];
    }
    this.selectedId = null;
    this.selectedFallback = null;
    await this.loadInitial();
  }

  public async clearFilters(): Promise<void> {
    if (Object.keys(this.filters).length === 0) return;
    this.filters = {};
    this.selectedId = null;
    this.selectedFallback = null;
    await this.loadInitial();
  }

  public selectRow(id: string | null, fallbackEntity?: T | null): T | null {
    this.selectedId = id;
    this.selectedFallback = id ? (fallbackEntity ?? null) : null;
    return this.selectedItem;
  }
}

function escapeCellHtml(input: string): string {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Renders a primary identifying table cell value in bold with a 200px ellipsis
 * and a native tooltip showing the full text on hover.
 */
export function renderPrimaryCell(value: string): string {
  const escaped = escapeCellHtml(value);
  return `<span class="bo-cell-primary" title="${escaped}">${escaped}</span>`;
}
