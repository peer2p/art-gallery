import { describe, expect, it } from 'vitest';
import { buildPaginatedResponse, parseListQuery } from './pagination.js';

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
});
