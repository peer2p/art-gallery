import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  assetKindSchema,
  formatFloorTextureFilenameToLabel,
  formatMaterialTextureFilenameToLabel,
  formatSkyboxFilenameToLabel,
  formatWallTextureFilenameToLabel,
  isSkyboxModelFilename,
  isSupportedFloorTextureFilename,
  isSupportedMaterialTextureFilename,
  isSupportedSkyboxFilename,
  isSupportedWallTextureFilename,
  type AssetKind,
  type FloorTexturePresetItem,
  type MaterialTexturePresetItem,
  type SkyboxPresetItem,
  type WallTexturePresetItem,
} from '@art-gallery/shared';
import { requireAdmin } from '../auth.js';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/index.js';
import { assets } from '../db/schema.js';
import type { StorageService } from '../storage.js';
import {
  createImageThumbnail,
  parseImageOptimizationQuery,
  processImageUpload,
  type ImageOptimizationQuery,
} from '../imageProcessor.js';

const ALLOWED_AUDIO_MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
};

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
  'application/ogg',
  'audio/vorbis',
  'audio/opus',
]);

const ALLOWED_VIDEO_MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm']);

function inferAssetKind(mimeType: string, filename: string): AssetKind {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.glb') || lower.endsWith('.gltf') || mimeType.includes('gltf')) return 'model_gltf';
  if (lower.endsWith('.woff2') || lower.endsWith('.woff') || lower.endsWith('.ttf')) return 'font';
  if (lower.endsWith('.mp3') || lower.endsWith('.ogg') || mimeType.startsWith('audio/')) return 'audio';
  if (lower.endsWith('.mp4') || lower.endsWith('.webm') || mimeType.startsWith('video/')) return 'video';
  return 'image';
}

function resolveValidatedVideoMimeType(mimeType: string, filename: string): string | null {
  const lower = filename.toLowerCase();
  const normalizedMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (lower.endsWith('.mp4')) return ALLOWED_VIDEO_MIME_BY_EXT['.mp4'];
  if (lower.endsWith('.webm')) return ALLOWED_VIDEO_MIME_BY_EXT['.webm'];
  if (ALLOWED_VIDEO_MIMES.has(normalizedMime)) return normalizedMime;
  return null;
}

function resolveValidatedAudioMimeType(mimeType: string, filename: string): string | null {
  const lower = filename.toLowerCase();
  const normalizedMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (lower.endsWith('.mp3')) {
    return ALLOWED_AUDIO_MIME_BY_EXT['.mp3'];
  }
  if (lower.endsWith('.ogg')) {
    return ALLOWED_AUDIO_MIME_BY_EXT['.ogg'];
  }
  if (ALLOWED_AUDIO_MIMES.has(normalizedMime)) {
    return normalizedMime === 'audio/mp3'
      ? 'audio/mpeg'
      : normalizedMime === 'application/ogg'
        ? 'audio/ogg'
        : normalizedMime;
  }
  return null;
}

function parseSingleByteRange(rangeHeader: string, totalLength: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) return null;
  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return null;

  let start: number;
  let end: number;
  if (!startStr) {
    const suffixLength = Number(endStr);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return null;
    start = Math.max(0, totalLength - suffixLength);
    end = totalLength - 1;
  } else {
    start = Number(startStr);
    end = endStr ? Math.min(totalLength - 1, Number(endStr)) : totalLength - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalLength || end < start) {
    return null;
  }
  return { start, end };
}

export function registerAssetRoutes(
  app: FastifyInstance,
  db: Database,
  storage: StorageService,
  config: AppConfig,
): void {
  const adminGuard = requireAdmin(config, db);

  app.get('/api/admin/assets', { preHandler: adminGuard }, async () => {
    const rows = await db.select().from(assets).orderBy(desc(assets.createdAt));
    return rows.map((row) => ({
      ...row,
      url: `/api/assets/${row.id}/file`,
    }));
  });

  app.post('/api/admin/assets', { preHandler: adminGuard }, async (request, reply) => {
    const file = await request.file();
    if (!file) {
      return reply.status(400).send({ error: 'No file uploaded' });
    }

    const query = request.query as ({ kind?: string; name?: string } & ImageOptimizationQuery) | undefined;
    const parsedKind = assetKindSchema.safeParse(query?.kind);
    const kind: AssetKind = parsedKind.success
      ? parsedKind.data
      : inferAssetKind(file.mimetype, file.filename);
    const customName = typeof query?.name === 'string' && query.name.trim() ? query.name.trim().slice(0, 160) : null;

    let mimeType = file.mimetype || 'application/octet-stream';
    if (kind === 'audio') {
      const validatedAudioMime = resolveValidatedAudioMimeType(file.mimetype || '', file.filename);
      if (!validatedAudioMime) {
        file.file.resume();
        return reply.status(400).send({ error: 'Only .mp3 and .ogg audio files are supported' });
      }
      mimeType = validatedAudioMime;
    } else if (kind === 'video') {
      const validatedVideoMime = resolveValidatedVideoMimeType(file.mimetype || '', file.filename);
      if (!validatedVideoMime) {
        file.file.resume();
        return reply.status(400).send({ error: 'Only .mp4 and .webm video files are supported' });
      }
      mimeType = validatedVideoMime;
    }

    let uploadBuffer: Buffer = await file.toBuffer();
    let storageFilename = file.filename;
    let widthPx: number | null = null;
    let heightPx: number | null = null;

    if (kind === 'image') {
      const optOptions = parseImageOptimizationQuery(query);
      try {
        const processed = await processImageUpload(uploadBuffer, file.filename, mimeType, optOptions);
        uploadBuffer = processed.buffer;
        storageFilename = processed.storageFilename;
        mimeType = processed.mimeType;
        widthPx = processed.widthPx;
        heightPx = processed.heightPx;
      } catch (err) {
        return reply.status(400).send({
          error: 'Invalid or unsupported image file',
          details: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const stored = await storage.put(storageFilename, uploadBuffer);

    const variants: { thumb?: string } = {};
    if (kind === 'image' && mimeType !== 'image/svg+xml') {
      try {
        const thumb = await createImageThumbnail(uploadBuffer, storageFilename, mimeType);
        const storedThumb = await storage.put(thumb.storageFilename, thumb.buffer);
        variants.thumb = storedThumb.storageKey;
      } catch {
        // Non-fatal: thumbnail can still be generated on demand later
      }
    }

    const [created] = await db
      .insert(assets)
      .values({
        kind,
        storageKey: stored.storageKey,
        mimeType,
        sizeBytes: stored.sizeBytes,
        name: customName,
        originalFilename: file.filename,
        widthPx,
        heightPx,
        sha256: stored.sha256,
        variants,
      })
      .returning();

    return reply.status(201).send({
      ...created,
      url: `/api/assets/${created.id}/file`,
    });
  });

  app.get<{ Params: { id: string } }>('/api/assets/:id/thumbnail', async (request, reply) => {
    const [asset] = await db.select().from(assets).where(eq(assets.id, request.params.id)).limit(1);
    if (!asset) {
      return reply.status(404).send({ error: 'Asset not found' });
    }

    if (asset.variants?.thumb) {
      const cachedThumb = await storage.get(asset.variants.thumb);
      if (cachedThumb) {
        return reply
          .header('Content-Type', 'image/webp')
          .header('Content-Length', String(cachedThumb.byteLength))
          .header('Cache-Control', 'public, max-age=31536000, immutable')
          .send(cachedThumb);
      }
    }

    const original = await storage.get(asset.storageKey);
    if (!original) {
      return reply.status(404).send({ error: 'Asset file missing in storage' });
    }

    if (asset.kind !== 'image' || asset.mimeType === 'image/svg+xml') {
      return reply
        .header('Content-Type', asset.mimeType)
        .header('Content-Length', String(original.byteLength))
        .header('Cache-Control', 'public, max-age=31536000, immutable')
        .send(original);
    }

    try {
      const thumb = await createImageThumbnail(original, asset.originalFilename, asset.mimeType);
      const storedThumb = await storage.put(thumb.storageFilename, thumb.buffer);
      await db
        .update(assets)
        .set({ variants: { ...asset.variants, thumb: storedThumb.storageKey } })
        .where(eq(assets.id, asset.id));

      return reply
        .header('Content-Type', thumb.mimeType)
        .header('Content-Length', String(thumb.buffer.byteLength))
        .header('Cache-Control', 'public, max-age=31536000, immutable')
        .send(thumb.buffer);
    } catch {
      return reply
        .header('Content-Type', asset.mimeType)
        .header('Content-Length', String(original.byteLength))
        .header('Cache-Control', 'public, max-age=31536000, immutable')
        .send(original);
    }
  });

  app.get<{ Params: { id: string }; Querystring: { w?: string } }>(
    '/api/assets/:id/file',
    async (request, reply) => {
      const [asset] = await db.select().from(assets).where(eq(assets.id, request.params.id)).limit(1);
      if (!asset) {
        return reply.status(404).send({ error: 'Asset not found' });
      }

      // Optional on-demand resized WebP delivery for mobile/LOD 3D textures (?w=512 or ?w=1024)
      const rawWidth = request.query?.w ? Number(request.query.w) : Number.NaN;
      const requestedMaxDim =
        Number.isFinite(rawWidth) && rawWidth > 0 && rawWidth <= 1024
          ? rawWidth <= 512
            ? 512
            : 1024
          : null;

      if (requestedMaxDim && asset.kind === 'image' && asset.mimeType !== 'image/svg+xml') {
        if (requestedMaxDim === 1024 && asset.variants?.web) {
          const cachedWeb = await storage.get(asset.variants.web);
          if (cachedWeb) {
            return reply
              .header('Content-Type', 'image/webp')
              .header('Content-Length', String(cachedWeb.byteLength))
              .header('Cache-Control', 'public, max-age=31536000, immutable')
              .send(cachedWeb);
          }
        }

        const original = await storage.get(asset.storageKey);
        if (!original) {
          return reply.status(404).send({ error: 'Asset file missing in storage' });
        }

        try {
          const resized = await createImageThumbnail(
            original,
            asset.originalFilename,
            asset.mimeType,
            requestedMaxDim,
            86,
          );
          if (requestedMaxDim === 1024) {
            const storedWeb = await storage.put(resized.storageFilename, resized.buffer);
            await db
              .update(assets)
              .set({ variants: { ...asset.variants, web: storedWeb.storageKey } })
              .where(eq(assets.id, asset.id));
          }
          return reply
            .header('Content-Type', resized.mimeType)
            .header('Content-Length', String(resized.buffer.byteLength))
            .header('Cache-Control', 'public, max-age=31536000, immutable')
            .send(resized.buffer);
        } catch {
          // Fall through to original asset if resizing fails
        }
      }

      const data = await storage.get(asset.storageKey);
      if (!data) {
        return reply.status(404).send({ error: 'Asset file missing in storage' });
      }

      const totalLength = data.byteLength;
      const rangeHeader = request.headers.range;
      if (typeof rangeHeader === 'string' && totalLength > 0) {
        const range = parseSingleByteRange(rangeHeader, totalLength);
        if (!range) {
          return reply
            .status(416)
            .header('Content-Range', `bytes */${totalLength}`)
            .send();
        }
        const chunk = data.subarray(range.start, range.end + 1);
        return reply
          .status(206)
          .header('Content-Type', asset.mimeType)
          .header('Accept-Ranges', 'bytes')
          .header('Content-Range', `bytes ${range.start}-${range.end}/${totalLength}`)
          .header('Content-Length', String(chunk.byteLength))
          .header('Cache-Control', 'public, max-age=31536000, immutable')
          .send(chunk);
      }

      return reply
        .header('Content-Type', asset.mimeType)
        .header('Accept-Ranges', 'bytes')
        .header('Content-Length', String(totalLength))
        .header('Cache-Control', 'public, max-age=31536000, immutable')
        .send(data);
    },
  );

  const resolveSkyboxDir = async (): Promise<string | null> => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const candidates = [
      path.resolve(currentDir, '../../../../assets/skybox'),
      path.resolve(process.cwd(), 'assets/skybox'),
      path.resolve(process.cwd(), '../../assets/skybox'),
    ];
    for (const dir of candidates) {
      try {
        const stat = await fs.stat(dir);
        if (stat.isDirectory()) return dir;
      } catch {
        // Try next candidate
      }
    }
    return null;
  };

  const getSkyboxMimeType = (filename: string): string => {
    const lower = filename.toLowerCase();
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.glb')) return 'model/gltf-binary';
    if (lower.endsWith('.gltf')) return 'model/gltf+json';
    return 'image/jpeg';
  };

  // Dynamically lists all supported skybox images & 3D .glb/.gltf files in assets/skybox/
  app.get('/api/assets/skybox-presets', async (_request, reply) => {
    const skyboxDir = await resolveSkyboxDir();
    if (!skyboxDir) {
      return reply.send({ items: [] as SkyboxPresetItem[] });
    }
    try {
      const entries = await fs.readdir(skyboxDir, { withFileTypes: true });
      const items: SkyboxPresetItem[] = entries
        .filter((e) => e.isFile() && !e.name.startsWith('.') && isSupportedSkyboxFilename(e.name))
        .map((e) => ({
          id: e.name,
          filename: e.name,
          kind: isSkyboxModelFilename(e.name) ? ('gltf' as const) : ('image' as const),
          label: formatSkyboxFilenameToLabel(e.name),
        }))
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
      return reply.send({ items });
    } catch {
      return reply.send({ items: [] as SkyboxPresetItem[] });
    }
  });

  // Serves a single skybox preset image or .glb/.gltf file from assets/skybox/ with strict path validation
  app.get<{ Params: { id: string } }>('/api/assets/skybox-presets/:id', async (request, reply) => {
    const rawParam = request.params.id;
    const safeName = path.basename(rawParam);
    if (!safeName || safeName !== rawParam || safeName.startsWith('.') || safeName.includes('..')) {
      return reply.status(400).send({ error: 'Invalid skybox preset filename' });
    }

    const skyboxDir = await resolveSkyboxDir();
    if (!skyboxDir) {
      return reply.status(404).send({ error: 'Skybox directory not found' });
    }

    let resolvedFilename: string | null = isSupportedSkyboxFilename(safeName) ? safeName : null;
    if (!resolvedFilename) {
      // Optional stem fallback for legacy configs without file extension
      try {
        const entries = await fs.readdir(skyboxDir);
        const match = entries.find(
          (name) =>
            !name.startsWith('.') &&
            isSupportedSkyboxFilename(name) &&
            name.replace(/\.[^.]+$/, '') === safeName,
        );
        if (match) resolvedFilename = match;
      } catch {
        // Ignore directory read error
      }
    }

    if (!resolvedFilename) {
      return reply.status(404).send({ error: 'Skybox preset not found' });
    }

    const fullPath = path.resolve(skyboxDir, resolvedFilename);
    if (!fullPath.startsWith(skyboxDir + path.sep)) {
      return reply.status(400).send({ error: 'Invalid skybox preset path' });
    }

    try {
      const buffer = await fs.readFile(fullPath);
      return reply
        .header('Content-Type', getSkyboxMimeType(resolvedFilename))
        .header('Content-Length', String(buffer.byteLength))
        .header('Cache-Control', 'public, max-age=3600')
        .send(buffer);
    } catch {
      return reply.status(404).send({ error: 'Skybox preset file missing' });
    }
  });

  const resolveWallTexturesDir = async (): Promise<string | null> => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const candidates = [
      path.resolve(currentDir, '../../../../assets/wall-textures'),
      path.resolve(process.cwd(), 'assets/wall-textures'),
      path.resolve(process.cwd(), '../../assets/wall-textures'),
    ];
    for (const dir of candidates) {
      try {
        const stat = await fs.stat(dir);
        if (stat.isDirectory()) return dir;
      } catch {
        // Try next candidate
      }
    }
    return null;
  };

  const getWallTextureMimeType = (filename: string): string => {
    const lower = filename.toLowerCase();
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.webp')) return 'image/webp';
    return 'image/jpeg';
  };

  // Dynamically lists all supported wall texture images in assets/wall-textures/
  app.get('/api/assets/wall-textures', async (_request, reply) => {
    const wallTexturesDir = await resolveWallTexturesDir();
    if (!wallTexturesDir) {
      return reply.send({ items: [] as WallTexturePresetItem[] });
    }
    try {
      const entries = await fs.readdir(wallTexturesDir, { withFileTypes: true });
      const items: WallTexturePresetItem[] = entries
        .filter((e) => e.isFile() && !e.name.startsWith('.') && isSupportedWallTextureFilename(e.name))
        .map((e) => ({
          id: e.name,
          filename: e.name,
          label: formatWallTextureFilenameToLabel(e.name),
        }))
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
      return reply.send({ items });
    } catch {
      return reply.send({ items: [] as WallTexturePresetItem[] });
    }
  });

  // Serves a single wall texture preset image from assets/wall-textures/ with strict path validation
  app.get<{ Params: { id: string } }>('/api/assets/wall-textures/:id', async (request, reply) => {
    const rawParam = request.params.id;
    const safeName = path.basename(rawParam);
    if (!safeName || safeName !== rawParam || safeName.startsWith('.') || safeName.includes('..')) {
      return reply.status(400).send({ error: 'Invalid wall texture preset filename' });
    }

    const wallTexturesDir = await resolveWallTexturesDir();
    if (!wallTexturesDir) {
      return reply.status(404).send({ error: 'Wall textures directory not found' });
    }

    let resolvedFilename: string | null = isSupportedWallTextureFilename(safeName) ? safeName : null;
    if (!resolvedFilename) {
      // Optional stem fallback for legacy configs without file extension (e.g. "plaster_matte", "raw_concrete", "painted_brick")
      try {
        const entries = await fs.readdir(wallTexturesDir);
        const match = entries.find(
          (name) =>
            !name.startsWith('.') &&
            isSupportedWallTextureFilename(name) &&
            name.replace(/\.[^.]+$/, '') === safeName,
        );
        if (match) resolvedFilename = match;
      } catch {
        // Ignore directory read error
      }
    }

    if (!resolvedFilename) {
      return reply.status(404).send({ error: 'Wall texture preset not found' });
    }

    const fullPath = path.resolve(wallTexturesDir, resolvedFilename);
    if (!fullPath.startsWith(wallTexturesDir + path.sep)) {
      return reply.status(400).send({ error: 'Invalid wall texture preset path' });
    }

    try {
      const buffer = await fs.readFile(fullPath);
      return reply
        .header('Content-Type', getWallTextureMimeType(resolvedFilename))
        .header('Content-Length', String(buffer.byteLength))
        .header('Cache-Control', 'public, max-age=3600')
        .send(buffer);
    } catch {
      return reply.status(404).send({ error: 'Wall texture preset file missing' });
    }
  });

  const resolveFloorTexturesDir = async (): Promise<string | null> => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const candidates = [
      path.resolve(currentDir, '../../../../assets/floor-textures'),
      path.resolve(process.cwd(), 'assets/floor-textures'),
      path.resolve(process.cwd(), '../../assets/floor-textures'),
    ];
    for (const dir of candidates) {
      try {
        const stat = await fs.stat(dir);
        if (stat.isDirectory()) return dir;
      } catch {
        // Try next candidate
      }
    }
    return null;
  };

  // Dynamically lists all supported floor texture images in assets/floor-textures/
  app.get('/api/assets/floor-textures', async (_request, reply) => {
    const floorTexturesDir = await resolveFloorTexturesDir();
    if (!floorTexturesDir) {
      return reply.send({ items: [] as FloorTexturePresetItem[] });
    }
    try {
      const entries = await fs.readdir(floorTexturesDir, { withFileTypes: true });
      const items: FloorTexturePresetItem[] = entries
        .filter((e) => e.isFile() && !e.name.startsWith('.') && isSupportedFloorTextureFilename(e.name))
        .map((e) => ({
          id: e.name,
          filename: e.name,
          label: formatFloorTextureFilenameToLabel(e.name),
        }))
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
      return reply.send({ items });
    } catch {
      return reply.send({ items: [] as FloorTexturePresetItem[] });
    }
  });

  // Serves a single floor texture preset image from assets/floor-textures/ with strict path validation
  app.get<{ Params: { id: string } }>('/api/assets/floor-textures/:id', async (request, reply) => {
    const rawParam = request.params.id;
    const safeName = path.basename(rawParam);
    if (!safeName || safeName !== rawParam || safeName.startsWith('.') || safeName.includes('..')) {
      return reply.status(400).send({ error: 'Invalid floor texture preset filename' });
    }

    const floorTexturesDir = await resolveFloorTexturesDir();
    if (!floorTexturesDir) {
      return reply.status(404).send({ error: 'Floor textures directory not found' });
    }

    let resolvedFilename: string | null = isSupportedFloorTextureFilename(safeName) ? safeName : null;
    if (!resolvedFilename) {
      // Stem fallback for legacy configs without file extension (e.g. "charcoal_tiles", "warm_oak")
      try {
        const entries = await fs.readdir(floorTexturesDir);
        const match = entries.find(
          (name) =>
            !name.startsWith('.') &&
            isSupportedFloorTextureFilename(name) &&
            name.replace(/\.[^.]+$/, '') === safeName,
        );
        if (match) resolvedFilename = match;
      } catch {
        // Ignore directory read error
      }
    }

    if (!resolvedFilename) {
      return reply.status(404).send({ error: 'Floor texture preset not found' });
    }

    const fullPath = path.resolve(floorTexturesDir, resolvedFilename);
    if (!fullPath.startsWith(floorTexturesDir + path.sep)) {
      return reply.status(400).send({ error: 'Invalid floor texture preset path' });
    }

    try {
      const buffer = await fs.readFile(fullPath);
      return reply
        .header('Content-Type', getWallTextureMimeType(resolvedFilename))
        .header('Content-Length', String(buffer.byteLength))
        .header('Cache-Control', 'public, max-age=3600')
        .send(buffer);
    } catch {
      return reply.status(404).send({ error: 'Floor texture preset file missing' });
    }
  });

  const resolveMaterialTexturesDir = async (): Promise<string | null> => {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const candidates = [
      path.resolve(currentDir, '../../../../assets/material-textures'),
      path.resolve(process.cwd(), 'assets/material-textures'),
      path.resolve(process.cwd(), '../../assets/material-textures'),
    ];
    for (const dir of candidates) {
      try {
        const stat = await fs.stat(dir);
        if (stat.isDirectory()) return dir;
      } catch {
        // Try next candidate
      }
    }
    return null;
  };

  // Dynamically lists all supported material texture images in assets/material-textures/
  app.get('/api/assets/material-textures', async (_request, reply) => {
    const materialTexturesDir = await resolveMaterialTexturesDir();
    if (!materialTexturesDir) {
      return reply.send({ items: [] as MaterialTexturePresetItem[] });
    }
    try {
      const entries = await fs.readdir(materialTexturesDir, { withFileTypes: true });
      const items: MaterialTexturePresetItem[] = entries
        .filter((e) => e.isFile() && !e.name.startsWith('.') && isSupportedMaterialTextureFilename(e.name))
        .map((e) => ({
          id: e.name,
          filename: e.name,
          label: formatMaterialTextureFilenameToLabel(e.name),
        }))
        .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
      return reply.send({ items });
    } catch {
      return reply.send({ items: [] as MaterialTexturePresetItem[] });
    }
  });

  // Serves a single material texture preset image from assets/material-textures/ with strict path validation
  app.get<{ Params: { id: string } }>('/api/assets/material-textures/:id', async (request, reply) => {
    const rawParam = request.params.id;
    const safeName = path.basename(rawParam);
    if (!safeName || safeName !== rawParam || safeName.startsWith('.') || safeName.includes('..')) {
      return reply.status(400).send({ error: 'Invalid material texture preset filename' });
    }

    const materialTexturesDir = await resolveMaterialTexturesDir();
    if (!materialTexturesDir) {
      return reply.status(404).send({ error: 'Material textures directory not found' });
    }

    let resolvedFilename: string | null = isSupportedMaterialTextureFilename(safeName) ? safeName : null;
    if (!resolvedFilename) {
      // Optional stem fallback without file extension (e.g. "carrara_marble")
      try {
        const entries = await fs.readdir(materialTexturesDir);
        const match = entries.find(
          (name) =>
            !name.startsWith('.') &&
            isSupportedMaterialTextureFilename(name) &&
            name.replace(/\.[^.]+$/, '') === safeName,
        );
        if (match) resolvedFilename = match;
      } catch {
        // Ignore directory read error
      }
    }

    if (!resolvedFilename) {
      return reply.status(404).send({ error: 'Material texture preset not found' });
    }

    const fullPath = path.resolve(materialTexturesDir, resolvedFilename);
    if (!fullPath.startsWith(materialTexturesDir + path.sep)) {
      return reply.status(400).send({ error: 'Invalid material texture preset path' });
    }

    try {
      const buffer = await fs.readFile(fullPath);
      return reply
        .header('Content-Type', getWallTextureMimeType(resolvedFilename))
        .header('Content-Length', String(buffer.byteLength))
        .header('Cache-Control', 'public, max-age=3600')
        .send(buffer);
    } catch {
      return reply.status(404).send({ error: 'Material texture preset file missing' });
    }
  });
}
