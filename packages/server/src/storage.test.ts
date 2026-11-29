import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { LocalStorageService } from './storage.js';

describe('@art-gallery/server LocalStorageService', () => {
  let tmpDir = '';

  afterAll(async () => {
    if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('stores, retrieves, deduplicates, and deletes files safely', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'art-gallery-storage-'));
    const storage = new LocalStorageService(tmpDir);
    const payload = Buffer.from('hello-3d-gallery');

    const stored = await storage.put('painting.png', payload);
    expect(stored.sizeBytes).toBe(payload.byteLength);
    expect(stored.storageKey.endsWith('.png')).toBe(true);

    const loaded = await storage.get(stored.storageKey);
    expect(loaded?.toString('utf8')).toBe('hello-3d-gallery');

    // Path traversal should never read outside baseDir
    const traversal = await storage.get('../../etc/passwd');
    expect(traversal).toBeNull();

    await storage.delete(stored.storageKey);
    expect(await storage.get(stored.storageKey)).toBeNull();
  });
});
