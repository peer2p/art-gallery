import { describe, expect, it } from 'vitest';
import {
  createEmptyInstanceTransferCounts,
  INSTANCE_EXPORT_FORMAT_VERSION,
  instanceExportManifestSchema,
} from './instanceTransfer.js';

describe('instanceTransfer schemas', () => {
  it('validates a well-formed instance export manifest', () => {
    const counts = {
      ...createEmptyInstanceTransferCounts(),
      assets: 12,
      galleries: 2,
      artists: 4,
      artworks: 15,
      exhibitions: 3,
    };

    const parsed = instanceExportManifestSchema.parse({
      formatVersion: INSTANCE_EXPORT_FORMAT_VERSION,
      app: 'art-gallery',
      exportedAt: '2026-12-06T00:00:00.000Z',
      sourcePublicUrl: 'http://localhost:3000',
      includeOperational: false,
      counts,
      fileCount: 18,
    });

    expect(parsed.formatVersion).toBe(1);
    expect(parsed.counts.artworks).toBe(15);
    expect(parsed.missingFiles).toEqual([]);
  });

  it('rejects unsupported format versions', () => {
    const result = instanceExportManifestSchema.safeParse({
      formatVersion: 99,
      app: 'art-gallery',
      exportedAt: '2026-12-06T00:00:00.000Z',
      sourcePublicUrl: 'http://localhost:3000',
      includeOperational: false,
      counts: createEmptyInstanceTransferCounts(),
      fileCount: 0,
    });

    expect(result.success).toBe(false);
  });
});
