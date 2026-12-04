import { describe, expect, it, vi } from 'vitest';
import type { Database } from './index.js';
import type { StorageService } from '../storage.js';
import { createStarterArtworkSvg, seedInitialDataset } from './starterSeed.js';

describe('starterSeed', () => {
  it('generates valid modernist SVG buffers for all starter variants including exhibition poster', () => {
    for (const variant of ['horizon', 'night', 'bronze', 'poster'] as const) {
      const buf = createStarterArtworkSvg(variant);
      const xml = buf.toString('utf8');
      expect(xml).toContain('<svg');
      expect(xml).toContain('</svg>');
      expect(buf.byteLength).toBeGreaterThan(200);
    }
  });

  it('skips seeding when the database already contains gallery data', async () => {
    const db = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          limit: vi.fn(async () => [{ id: 'existing-id' }]),
        })),
      })),
      insert: vi.fn(),
    } as unknown as Database;

    const storage = {
      put: vi.fn(),
    } as unknown as StorageService;

    const result = await seedInitialDataset(db, storage);
    expect(result).toEqual({ seeded: false, reason: 'already_initialized' });
    expect(storage.put).not.toHaveBeenCalled();
    expect(db.insert).not.toHaveBeenCalled();
  });

  it('seeds starter assets, gallery, artists, artworks, exhibition, placements, and gallerist on an empty database', async () => {
    let idCounter = 0;
    const insertedTables: number[] = [];

    const db = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          limit: vi.fn(async () => []),
        })),
      })),
      insert: vi.fn(() => {
        insertedTables.push(1);
        return {
          values: vi.fn((vals: Record<string, unknown> | Array<Record<string, unknown>>) => {
            const first = Array.isArray(vals) ? vals[0] : vals;
            const returning = vi.fn(async () => [{ id: `id-${++idCounter}`, ...first }]);
            return { returning, then: (resolve: (v: unknown) => void) => resolve(undefined) };
          }),
        };
      }),
    } as unknown as Database;

    const storage = {
      put: vi.fn(async (filename: string, buf: Buffer) => ({
        storageKey: `uploads/${filename}`,
        sizeBytes: buf.byteLength,
        sha256: 'abc123',
      })),
    } as unknown as StorageService;

    const result = await seedInitialDataset(db, storage);
    expect(result).toEqual({ seeded: true, exhibitionSlug: 'licht-und-form-2026' });
    expect(storage.put).toHaveBeenCalledTimes(4);
    expect(insertedTables.length).toBeGreaterThanOrEqual(14);
  });
});
