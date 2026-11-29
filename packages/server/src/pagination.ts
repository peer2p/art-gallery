export type SortDirection = 'asc' | 'desc';

export interface ParsedListQuery<TCol extends string> {
  limit: number;
  offset: number;
  sortBy: TCol;
  sortDir: SortDirection;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export function parseListQuery<TCol extends string>(
  rawQuery: unknown,
  allowedSortColumns: readonly TCol[],
  defaultSortBy: TCol,
): ParsedListQuery<TCol> {
  const q = (typeof rawQuery === 'object' && rawQuery !== null ? rawQuery : {}) as Record<string, unknown>;

  const rawLimit = Number(q.limit);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 100) : 20;

  const rawOffset = Number(q.offset);
  const offset = Number.isFinite(rawOffset) ? Math.max(Math.trunc(rawOffset), 0) : 0;

  const requestedSortBy = typeof q.sortBy === 'string' ? q.sortBy : '';
  const sortBy = (allowedSortColumns.includes(requestedSortBy as TCol)
    ? requestedSortBy
    : defaultSortBy) as TCol;

  const sortDir: SortDirection = q.sortDir === 'asc' ? 'asc' : 'desc';

  return { limit, offset, sortBy, sortDir };
}

export function buildPaginatedResponse<T>(
  items: T[],
  total: number,
  limit: number,
  offset: number,
): PaginatedResponse<T> {
  return {
    items,
    total,
    limit,
    offset,
    hasMore: offset + items.length < total,
  };
}
