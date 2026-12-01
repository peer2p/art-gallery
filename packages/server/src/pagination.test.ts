import { describe, expect, it } from 'vitest';
import {
  buildColumnFilters,
  buildPaginatedResponse,
  combineWhereClauses,
  escapeLikePattern,
  parseListQuery,
} from './pagination.js';
import { artworks } from './db/schema.js';

describe('@art-gallery/server pagination', () => {
  it('applies defaults and clamps limit/offset safely', () => {
    expect(parseListQuery({}, ['name', 'createdAt'], 'createdAt')).toEqual({
      limit: 20,
      offset: 0,
      sortBy: 'createdAt',
      sortDir: 'desc',
    });

    expect(
      parseListQuery({ limit: '500', offset: '-10', sortBy: 'name', sortDir: 'asc' }, ['name', 'createdAt'], 'createdAt'),
    ).toEqual({
      limit: 100,
      offset: 0,
      sortBy: 'name',
      sortDir: 'asc',
    });
  });

  it('rejects non-allowlisted sortBy columns and falls back to default', () => {
    const parsed = parseListQuery({ sortBy: 'DROP TABLE' }, ['name', 'createdAt'], 'createdAt');
    expect(parsed.sortBy).toBe('createdAt');
  });

  it('computes hasMore accurately in buildPaginatedResponse', () => {
    expect(buildPaginatedResponse([1, 2], 5, 2, 0).hasMore).toBe(true);
    expect(buildPaginatedResponse([5], 5, 2, 4).hasMore).toBe(false);
  });

  it('escapes SQL LIKE wildcards safely', () => {
    expect(escapeLikePattern('100%_test\\path')).toBe('100\\%\\_test\\\\path');
  });

  it('builds SQL filters only for valid text, enum, and number query parameters', () => {
    const empty = buildColumnFilters({}, { title: { type: 'text', column: artworks.title } });
    expect(empty).toBeUndefined();

    const invalidEnum = buildColumnFilters(
      { saleStatus: 'invalid_value', widthCm: 'not-a-number' },
      {
        saleStatus: { type: 'enum', column: artworks.saleStatus, values: ['for_sale', 'sold'] },
        widthCm: { type: 'number', column: artworks.widthCm },
      },
    );
    expect(invalidEnum).toBeUndefined();

    const valid = buildColumnFilters(
      { title: 'Sunset', saleStatus: 'for_sale', widthCm: '120' },
      {
        title: { type: 'text', column: artworks.title },
        saleStatus: { type: 'enum', column: artworks.saleStatus, values: ['for_sale', 'sold'] },
        widthCm: { type: 'number', column: artworks.widthCm },
      },
    );
    expect(valid).toBeDefined();
    expect(combineWhereClauses(undefined, valid, undefined)).toBe(valid);
  });
});
