import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AppConfig } from './config.js';

export interface StoredFile {
  storageKey: string;
  sizeBytes: number;
  sha256: string;
}

export interface StorageService {
  put(filename: string, buffer: Buffer): Promise<StoredFile>;
  get(storageKey: string): Promise<Buffer | null>;
  delete(storageKey: string): Promise<void>;
}

export class LocalStorageService implements StorageService {
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
  }

  async put(filename: string, buffer: Buffer): Promise<StoredFile> {
    await fs.mkdir(this.baseDir, { recursive: true });
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    const ext = path.extname(filename).toLowerCase().replace(/[^a-z0-9.]/g, '') || '.bin';
    const storageKey = `${sha256.slice(0, 2)}/${sha256}${ext}`;
    const fullPath = path.join(this.baseDir, storageKey);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, buffer);
    return {
      storageKey,
      sizeBytes: buffer.byteLength,
      sha256,
    };
  }

  async get(storageKey: string): Promise<Buffer | null> {
    const normalized = path.normalize(storageKey).replace(/^(\.\.[/\\])+/, '');
    const fullPath = path.join(this.baseDir, normalized);
    if (!fullPath.startsWith(this.baseDir)) return null;
    try {
      return await fs.readFile(fullPath);
    } catch {
      return null;
    }
  }

  async delete(storageKey: string): Promise<void> {
    const normalized = path.normalize(storageKey).replace(/^(\.\.[/\\])+/, '');
    const fullPath = path.join(this.baseDir, normalized);
    if (!fullPath.startsWith(this.baseDir)) return;
    await fs.rm(fullPath, { force: true });
  }
}

export function createStorageService(config: AppConfig): StorageService {
  // V1 defaults to LocalStorageService; S3 driver can be plugged in via the same StorageService interface.
  return new LocalStorageService(config.STORAGE_LOCAL_DIR);
}
