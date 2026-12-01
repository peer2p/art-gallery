import { and, eq, gte, ilike, type AnyColumn, type SQL } from 'drizzle-orm';

export type SortDirection = 'asc' | 'desc';

export type ColumnFilterSpec =
  | { type: 'text'; column: AnyColumn }
  | { type: 'enum'; column: AnyColumn; values: readonly string[] }
  | { type: 'number'; column: AnyColumn; mode?: 'eq' | 'gte' | 'kbGte' };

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

export function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function buildColumnFilters(
  rawQuery: unknown,
  specs: Record<string, ColumnFilterSpec>,
): SQL | undefined {
  const q = (typeof rawQuery === 'object' && rawQuery !== null ? rawQuery : {}) as Record<string, unknown>;
  const clauses: SQL[] = [];

  for (const [paramKey, spec] of Object.entries(specs)) {
    const raw = q[paramKey];
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;

    if (spec.type === 'text') {
      clauses.push(ilike(spec.column, `%${escapeLikePattern(trimmed)}%`));
    } else if (spec.type === 'enum') {
      if (spec.values.includes(trimmed)) {
        clauses.push(eq(spec.column, trimmed));
      }
    } else if (spec.type === 'number') {
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed)) continue;
      if (spec.mode === 'kbGte') {
        clauses.push(gte(spec.column, Math.max(0, Math.round(parsed * 1024))));
      } else if (spec.mode === 'gte') {
        clauses.push(gte(spec.column, parsed));
      } else {
        clauses.push(eq(spec.column, parsed));
      }
    }
  }

  return clauses.length > 0 ? and(...clauses) : undefined;
}

export function combineWhereClauses(...clauses: (SQL | undefined)[]): SQL | undefined {
  const active = clauses.filter((c): c is SQL => c !== undefined);
  if (active.length === 0) return undefined;
  return active.length === 1 ? active[0] : and(...active);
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
