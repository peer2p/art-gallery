import { describe, expect, it } from 'vitest';
import { createZipArchive, readZipArchive, ZipArchiveError } from './zipArchive.js';

describe('zipArchive', () => {
  it('round-trips stored binary files and deflated JSON files with UTF-8 names', () => {
    const jsonPayload = Buffer.from(
      JSON.stringify({ hello: 'world', repeated: 'art-gallery '.repeat(100) }),
      'utf8',
    );
    const binaryPayload = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);

    const archive = createZipArchive([
      { name: 'manifest.json', data: jsonPayload, compress: true },
      { name: 'files/ab/sample-ümlaut.png', data: binaryPayload, compress: false },
      { name: 'empty.txt', data: Buffer.alloc(0), compress: true },
    ]);

    const extracted = readZipArchive(archive);
    expect(extracted.size).toBe(3);
    expect(extracted.get('manifest.json')?.equals(jsonPayload)).toBe(true);
    expect(extracted.get('files/ab/sample-ümlaut.png')?.equals(binaryPayload)).toBe(true);
    expect(extracted.get('empty.txt')?.byteLength).toBe(0);
  });

  it('rejects path traversal entries on creation', () => {
    expect(() =>
      createZipArchive([{ name: '../evil.txt', data: Buffer.from('nope') }]),
    ).toThrow(ZipArchiveError);
  });

  it('rejects corrupted CRC-32 checksums on read', () => {
    const archive = createZipArchive([
      { name: 'data.txt', data: Buffer.from('integrity-check'), compress: false },
    ]);

    // Flip a byte inside the stored payload near the start (after 30-byte header + 8-byte name)
    const corrupted = Buffer.from(archive);
    corrupted[38] = corrupted[38]! ^ 0xff;

    expect(() => readZipArchive(corrupted)).toThrow(/CRC-32/);
  });

  it('rejects invalid non-ZIP buffers', () => {
    expect(() => readZipArchive(Buffer.from('not a zip file at all'))).toThrow(ZipArchiveError);
  });

  it('enforces maxTotalUncompressedBytes limit', () => {
    const archive = createZipArchive([
      { name: 'big.txt', data: Buffer.alloc(1024, 0x41), compress: true },
    ]);

    expect(() => readZipArchive(archive, { maxTotalUncompressedBytes: 512 })).toThrow(
      /maximum uncompressed size/,
    );
  });
});
