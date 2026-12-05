import zlib from 'node:zlib';

const LOCAL_FILE_HEADER_SIG = 0x04034b50;
const CENTRAL_DIR_HEADER_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;

const METHOD_STORE = 0;
const METHOD_DEFLATE = 8;
const FLAG_UTF8 = 0x0800;

export interface ZipEntryInput {
  name: string;
  data: Buffer;
  /** Compress entry with raw DEFLATE (recommended for JSON/text; omit or false for already-compressed media). */
  compress?: boolean;
}

export interface ReadZipOptions {
  maxEntries?: number;
  maxTotalUncompressedBytes?: number;
}

export class ZipArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipArchiveError';
  }
}

export function sanitizeZipEntryName(rawName: string): string {
  if (!rawName || rawName.includes('\0')) {
    throw new ZipArchiveError('Invalid ZIP entry name');
  }
  const normalized = rawName.replaceAll('\\', '/');
  if (normalized.startsWith('/') || normalized.includes('://')) {
    throw new ZipArchiveError(`Unsafe ZIP entry path: ${rawName}`);
  }
  const segments = normalized.split('/');
  for (const segment of segments) {
    if (segment === '..' || segment === '.') {
      throw new ZipArchiveError(`Unsafe ZIP entry path traversal: ${rawName}`);
    }
  }
  return normalized;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getUTCFullYear()));
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = Math.floor(date.getUTCSeconds() / 2);

  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

/**
 * Builds a standard PKZIP archive buffer using Node's built-in `node:zlib`.
 * Supports Store (0) and Deflate (8) with UTF-8 filenames and CRC-32 checksums.
 */
export function createZipArchive(entries: ZipEntryInput[], now: Date = new Date()): Buffer {
  const { dosTime, dosDate } = toDosTimeDate(now);
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const safeName = sanitizeZipEntryName(entry.name);
    const nameBuf = Buffer.from(safeName, 'utf8');
    const uncompressed = entry.data;
    const crc = zlib.crc32(uncompressed) >>> 0;

    let method = METHOD_STORE;
    let payload = uncompressed;
    if (entry.compress && uncompressed.byteLength > 0) {
      const deflated = zlib.deflateRawSync(uncompressed, { level: 6 });
      if (deflated.byteLength < uncompressed.byteLength) {
        method = METHOD_DEFLATE;
        payload = deflated;
      }
    }

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(LOCAL_FILE_HEADER_SIG, 0);
    localHeader.writeUInt16LE(20, 4); // version needed to extract (2.0)
    localHeader.writeUInt16LE(FLAG_UTF8, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.byteLength, 18);
    localHeader.writeUInt32LE(uncompressed.byteLength, 22);
    localHeader.writeUInt16LE(nameBuf.byteLength, 26);
    localHeader.writeUInt16LE(0, 28); // extra field length

    localParts.push(localHeader, nameBuf, payload);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(CENTRAL_DIR_HEADER_SIG, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(FLAG_UTF8, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.byteLength, 20);
    centralHeader.writeUInt32LE(uncompressed.byteLength, 24);
    centralHeader.writeUInt16LE(nameBuf.byteLength, 28);
    centralHeader.writeUInt16LE(0, 30); // extra length
    centralHeader.writeUInt16LE(0, 32); // comment length
    centralHeader.writeUInt16LE(0, 34); // disk number
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

    centralParts.push(centralHeader, nameBuf);

    offset += localHeader.byteLength + nameBuf.byteLength + payload.byteLength;
  }

  const centralDirBuffer = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(EOCD_SIG, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // central dir start disk
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuffer.byteLength, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, centralDirBuffer, eocd]);
}

function findEocdOffset(buffer: Buffer): number {
  const minOffset = Math.max(0, buffer.byteLength - 22 - 65535);
  for (let i = buffer.byteLength - 22; i >= minOffset; i--) {
    if (buffer.readUInt32LE(i) === EOCD_SIG) {
      const commentLength = buffer.readUInt16LE(i + 20);
      if (i + 22 + commentLength === buffer.byteLength) {
        return i;
      }
    }
  }
  return -1;
}

/**
 * Parses a standard PKZIP archive buffer into a map of sanitized entry names to raw buffers.
 * Validates structure, path traversal, entry limits, total uncompressed size, and CRC-32 checksums.
 */
export function readZipArchive(buffer: Buffer, options: ReadZipOptions = {}): Map<string, Buffer> {
  const maxEntries = options.maxEntries ?? 50_000;
  const maxTotalBytes = options.maxTotalUncompressedBytes ?? 2 * 1024 * 1024 * 1024;

  if (buffer.byteLength < 22) {
    throw new ZipArchiveError('File is too small to be a valid ZIP archive');
  }

  const eocdOffset = findEocdOffset(buffer);
  if (eocdOffset === -1) {
    throw new ZipArchiveError('Invalid ZIP archive: End of Central Directory record not found');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirSize = buffer.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (totalEntries > maxEntries) {
    throw new ZipArchiveError(`ZIP archive exceeds maximum entry limit (${maxEntries})`);
  }
  if (centralDirOffset + centralDirSize > eocdOffset) {
    throw new ZipArchiveError('Invalid ZIP archive: Central Directory out of bounds');
  }

  const result = new Map<string, Buffer>();
  let cursor = centralDirOffset;
  let totalUncompressed = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > centralDirOffset + centralDirSize) {
      throw new ZipArchiveError('Invalid ZIP archive: truncated Central Directory header');
    }
    if (buffer.readUInt32LE(cursor) !== CENTRAL_DIR_HEADER_SIG) {
      throw new ZipArchiveError('Invalid ZIP archive: bad Central Directory signature');
    }

    const method = buffer.readUInt16LE(cursor + 10);
    const expectedCrc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd + extraLen + commentLen > centralDirOffset + centralDirSize) {
      throw new ZipArchiveError('Invalid ZIP archive: Central Directory entry extends past directory');
    }

    const rawName = buffer.subarray(nameStart, nameEnd).toString('utf8');
    cursor = nameEnd + extraLen + commentLen;

    // Skip directory entries
    if (rawName.endsWith('/')) {
      continue;
    }

    const safeName = sanitizeZipEntryName(rawName);

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > maxTotalBytes) {
      throw new ZipArchiveError('ZIP archive exceeds maximum uncompressed size limit');
    }

    if (localHeaderOffset + 30 > buffer.byteLength) {
      throw new ZipArchiveError(`Invalid ZIP archive: local header out of bounds for ${safeName}`);
    }
    if (buffer.readUInt32LE(localHeaderOffset) !== LOCAL_FILE_HEADER_SIG) {
      throw new ZipArchiveError(`Invalid ZIP archive: bad local header signature for ${safeName}`);
    }

    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.byteLength) {
      throw new ZipArchiveError(`Invalid ZIP archive: truncated file data for ${safeName}`);
    }

    const compressedData = buffer.subarray(dataStart, dataEnd);
    let data: Buffer;
    if (method === METHOD_STORE) {
      data = Buffer.from(compressedData);
    } else if (method === METHOD_DEFLATE) {
      try {
        data = zlib.inflateRawSync(compressedData, { maxOutputLength: maxTotalBytes });
      } catch (err) {
        throw new ZipArchiveError(
          `Failed to decompress ZIP entry ${safeName}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    } else {
      throw new ZipArchiveError(`Unsupported ZIP compression method (${method}) for ${safeName}`);
    }

    if (data.byteLength !== uncompressedSize) {
      throw new ZipArchiveError(`ZIP size mismatch for ${safeName}`);
    }

    const actualCrc = zlib.crc32(data) >>> 0;
    if (actualCrc !== expectedCrc) {
      throw new ZipArchiveError(`ZIP CRC-32 checksum mismatch for ${safeName}`);
    }

    result.set(safeName, data);
  }

  return result;
}
