import type { ResolvedPlacement } from '../types.js';

export interface UsdzFileEntry {
  name: string;
  data: Uint8Array;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Packs uncompressed files into a valid Apple USDZ archive where every file's
 * payload starts on a 64-byte aligned offset (required by the USDZ specification).
 */
export function buildUsdzArchive(entries: UsdzFileEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const centralDirEntries: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const crc = computeCrc32(entry.data);
    const size = entry.data.length;

    // Local file header is 30 bytes + nameBytes.length + extraLen.
    // Pad extraLen so (offset + 30 + nameBytes.length + extraLen) % 64 === 0.
    const baseHeaderSize = 30 + nameBytes.length;
    const remainder = (offset + baseHeaderSize) % 64;
    const extraLen = remainder === 0 ? 0 : 64 - remainder;

    const localHeader = new Uint8Array(baseHeaderSize + extraLen);
    const view = new DataView(localHeader.buffer);
    view.setUint32(0, 0x04034b50, true); // Local file header signature
    view.setUint16(4, 20, true); // Version needed (2.0)
    view.setUint16(6, 0, true); // Flags
    view.setUint16(8, 0, true); // Compression method: 0 (STORE)
    view.setUint16(10, 0, true); // Mod time
    view.setUint16(12, 0, true); // Mod date
    view.setUint32(14, crc, true);
    view.setUint32(18, size, true);
    view.setUint32(22, size, true);
    view.setUint16(26, nameBytes.length, true);
    view.setUint16(28, extraLen, true);
    localHeader.set(nameBytes, 30);

    // Central directory entry (46 bytes + nameBytes.length)
    const cd = new Uint8Array(46 + nameBytes.length);
    const cdView = new DataView(cd.buffer);
    cdView.setUint32(0, 0x02014b50, true); // Central directory signature
    cdView.setUint16(4, 20, true); // Version made by
    cdView.setUint16(6, 20, true); // Version needed
    cdView.setUint16(8, 0, true); // Flags
    cdView.setUint16(10, 0, true); // Compression method: STORE
    cdView.setUint16(12, 0, true);
    cdView.setUint16(14, 0, true);
    cdView.setUint32(16, crc, true);
    cdView.setUint32(20, size, true);
    cdView.setUint32(24, size, true);
    cdView.setUint16(28, nameBytes.length, true);
    cdView.setUint16(30, 0, true); // Extra len in CD
    cdView.setUint16(32, 0, true); // Comment len
    cdView.setUint16(34, 0, true); // Disk number start
    cdView.setUint16(36, 0, true); // Internal attrs
    cdView.setUint32(38, 0, true); // External attrs
    cdView.setUint32(42, offset, true); // Local header offset
    cd.set(nameBytes, 46);
    centralDirEntries.push(cd);

    chunks.push(localHeader, entry.data);
    offset += localHeader.length + entry.data.length;
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const cd of centralDirEntries) {
    chunks.push(cd);
    cdSize += cd.length;
  }

  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true); // End of central directory signature
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, cdSize, true);
  eocdView.setUint32(16, cdOffset, true);
  eocdView.setUint16(20, 0, true);
  chunks.push(eocd);

  const totalLen = cdOffset + cdSize + eocd.length;
  const result = new Uint8Array(totalLen);
  let cursor = 0;
  for (const chunk of chunks) {
    result.set(chunk, cursor);
    cursor += chunk.length;
  }
  return result;
}

function hexToLinearRgb(hex: string, fallback: [number, number, number]): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return [
    Number(toLinear(r).toFixed(4)),
    Number(toLinear(g).toFixed(4)),
    Number(toLinear(b).toFixed(4)),
  ];
}

function formatBoxMesh(
  name: string,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number,
  materialPath: string,
): string {
  const x0 = (cx - w / 2).toFixed(5);
  const x1 = (cx + w / 2).toFixed(5);
  const y0 = (cy - h / 2).toFixed(5);
  const y1 = (cy + h / 2).toFixed(5);
  const z0 = (cz - d / 2).toFixed(5);
  const z1 = (cz + d / 2).toFixed(5);

  return `
    def Mesh "${name}" (
        prepend apiSchemas = ["MaterialBindingAPI"]
    )
    {
        float3[] extent = [(${x0}, ${y0}, ${z0}), (${x1}, ${y1}, ${z1})]
        int[] faceVertexCounts = [4, 4, 4, 4, 4, 4]
        int[] faceVertexIndices = [
            0, 1, 2, 3,
            4, 7, 6, 5,
            0, 4, 5, 1,
            2, 6, 7, 3,
            0, 3, 7, 4,
            1, 5, 6, 2
        ]
        rel material:binding = <${materialPath}>
        point3f[] points = [
            (${x0}, ${y0}, ${z1}), (${x1}, ${y0}, ${z1}), (${x1}, ${y1}, ${z1}), (${x0}, ${y1}, ${z1}),
            (${x0}, ${y0}, ${z0}), (${x1}, ${y0}, ${z0}), (${x1}, ${y1}, ${z0}), (${x0}, ${y1}, ${z0})
        ]
        uniform token subdivisionScheme = "none"
    }`;
}

/**
 * Generates an ASCII USD (`.usda`) scene representing the artwork at exact 1:1 physical
 * scale (`metersPerUnit = 1.0`), including optional matboard and 3D frame bars.
 */
export function buildArtworkUsda(placement: ResolvedPlacement, textureAssetPath: string): string {
  const { artwork, frame } = placement;
  const w = Math.max(0.05, artwork.widthCm / 100);
  const h = Math.max(0.05, artwork.heightCm / 100);
  const d = Math.max(0.015, (artwork.depthCm || 2.5) / 100);

  const canvasRgb = hexToLinearRgb(artwork.canvasColor || '#e6e2d8', [0.78, 0.75, 0.68]);

  const hw = (w / 2).toFixed(5);
  const hh = (h / 2).toFixed(5);
  const frontZ = (d / 2 + 0.001).toFixed(5);

  let frameMaterials = '';
  let frameMeshes = '';

  if (frame) {
    const matW = Math.max(0, (frame.matboardWidthCm || 0) / 100);
    const profW = Math.max(0.008, (frame.profileWidthCm || 3) / 100);
    const profD = Math.max(d + 0.006, (frame.profileDepthCm || 4) / 100);
    const innerW = w + matW * 2;
    const innerH = h + matW * 2;
    const outerW = innerW + profW * 2;
    const outerH = innerH + profW * 2;

    const frameRgb = hexToLinearRgb(frame.materialConfig.albedoColor || '#262320', [0.04, 0.035, 0.03]);
    const roughness = Number(Math.min(1, Math.max(0.05, frame.materialConfig.roughness ?? 0.45)).toFixed(3));
    const metallic = Number(Math.min(1, Math.max(0, frame.materialConfig.metallic ?? 0.05)).toFixed(3));

    frameMaterials += `
        def Material "FrameMaterial"
        {
            token outputs:surface.connect = </ArtworkRoot/Materials/FrameMaterial/PBRShader.outputs:surface>
            def Shader "PBRShader"
            {
                uniform token info:id = "UsdPreviewSurface"
                color3f inputs:diffuseColor = (${frameRgb[0]}, ${frameRgb[1]}, ${frameRgb[2]})
                float inputs:metallic = ${metallic}
                float inputs:roughness = ${roughness}
                token outputs:surface
            }
        }`;

    if (matW > 0.001) {
      const matRgb = hexToLinearRgb(frame.matboardColor || '#f7f5f0', [0.92, 0.9, 0.86]);
      frameMaterials += `
        def Material "MatboardMaterial"
        {
            token outputs:surface.connect = </ArtworkRoot/Materials/MatboardMaterial/PBRShader.outputs:surface>
            def Shader "PBRShader"
            {
                uniform token info:id = "UsdPreviewSurface"
                color3f inputs:diffuseColor = (${matRgb[0]}, ${matRgb[1]}, ${matRgb[2]})
                float inputs:roughness = 0.85
                token outputs:surface
            }
        }`;
      frameMeshes += formatBoxMesh(
        'Matboard',
        0,
        0,
        d / 2 - 0.001,
        innerW,
        innerH,
        0.003,
        '/ArtworkRoot/Materials/MatboardMaterial',
      );
    }

    const barZ = (profD - d) / 2;
    frameMeshes += formatBoxMesh('FrameTop', 0, innerH / 2 + profW / 2, barZ, outerW, profW, profD, '/ArtworkRoot/Materials/FrameMaterial');
    frameMeshes += formatBoxMesh('FrameBottom', 0, -(innerH / 2 + profW / 2), barZ, outerW, profW, profD, '/ArtworkRoot/Materials/FrameMaterial');
    frameMeshes += formatBoxMesh('FrameLeft', -(innerW / 2 + profW / 2), 0, barZ, profW, innerH, profD, '/ArtworkRoot/Materials/FrameMaterial');
    frameMeshes += formatBoxMesh('FrameRight', innerW / 2 + profW / 2, 0, barZ, profW, innerH, profD, '/ArtworkRoot/Materials/FrameMaterial');
  }

  const backingMesh = formatBoxMesh(
    'CanvasBacking',
    0,
    0,
    0,
    w,
    h,
    d,
    '/ArtworkRoot/Materials/CanvasMaterial',
  );

  return `#usda 1.0
(
    defaultPrim = "ArtworkRoot"
    metersPerUnit = 1
    upAxis = "Y"
)

def Xform "ArtworkRoot"
{
    def Scope "Materials"
    {
        def Material "ArtworkMaterial"
        {
            token outputs:surface.connect = </ArtworkRoot/Materials/ArtworkMaterial/PBRShader.outputs:surface>

            def Shader "PBRShader"
            {
                uniform token info:id = "UsdPreviewSurface"
                color3f inputs:diffuseColor.connect = </ArtworkRoot/Materials/ArtworkMaterial/DiffuseTexture.outputs:rgb>
                float inputs:roughness = 0.45
                float inputs:metallic = 0.0
                token outputs:surface
            }

            def Shader "stReader"
            {
                uniform token info:id = "UsdPrimvarReader_float2"
                token inputs:varname = "st"
                float2 outputs:result
            }

            def Shader "DiffuseTexture"
            {
                uniform token info:id = "UsdUVTexture"
                asset inputs:file = @${textureAssetPath}@
                float2 inputs:st.connect = </ArtworkRoot/Materials/ArtworkMaterial/stReader.outputs:result>
                token inputs:wrapS = "clamp"
                token inputs:wrapT = "clamp"
                float3 outputs:rgb
            }
        }

        def Material "CanvasMaterial"
        {
            token outputs:surface.connect = </ArtworkRoot/Materials/CanvasMaterial/PBRShader.outputs:surface>
            def Shader "PBRShader"
            {
                uniform token info:id = "UsdPreviewSurface"
                color3f inputs:diffuseColor = (${canvasRgb[0]}, ${canvasRgb[1]}, ${canvasRgb[2]})
                float inputs:roughness = 0.8
                token outputs:surface
            }
        }${frameMaterials}
    }
${backingMesh}
    def Mesh "ArtworkFront" (
        prepend apiSchemas = ["MaterialBindingAPI"]
    )
    {
        float3[] extent = [(-${hw}, -${hh}, ${frontZ}), (${hw}, ${hh}, ${frontZ})]
        int[] faceVertexCounts = [4]
        int[] faceVertexIndices = [0, 1, 2, 3]
        rel material:binding = </ArtworkRoot/Materials/ArtworkMaterial>
        normal3f[] normals = [(0, 0, 1), (0, 0, 1), (0, 0, 1), (0, 0, 1)]
        point3f[] points = [(-${hw}, -${hh}, ${frontZ}), (${hw}, -${hh}, ${frontZ}), (${hw}, ${hh}, ${frontZ}), (-${hw}, ${hh}, ${frontZ})]
        texCoord2f[] primvars:st = [(0, 0), (1, 0), (1, 1), (0, 1)] (
            interpolation = "vertex"
        )
        uniform token subdivisionScheme = "none"
    }${frameMeshes}
}
`;
}

const MAX_USDZ_TEXTURE_BYTES = 2 * 1024 * 1024;
const MAX_USDZ_TEXTURE_DIM = 1536;

async function transcodeImageBytesForUsdz(
  bytes: Uint8Array,
  mimeType: string,
): Promise<Uint8Array | null> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return null;
  }
  let bitmap: ImageBitmap | null = null;
  try {
    const sourceBlob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType || 'image/png' });
    bitmap = await createImageBitmap(sourceBlob);
    const scale = Math.min(1, MAX_USDZ_TEXTURE_DIM / Math.max(1, bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, width, height);
    const outBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.86),
    );
    if (!outBlob) return null;
    return new Uint8Array(await outBlob.arrayBuffer());
  } catch {
    return null;
  } finally {
    bitmap?.close();
  }
}

async function resolveArtworkTexturePng(placement: ResolvedPlacement, apiBase: string): Promise<Uint8Array> {
  const { artwork } = placement;
  const assetUrl =
    artwork.kind === 'painting' && artwork.primaryAssetUrl
      ? `${apiBase}${artwork.primaryAssetUrl}`
      : artwork.thumbnailUrl
        ? `${apiBase}${artwork.thumbnailUrl}`
        : null;

  if (assetUrl && typeof fetch === 'function') {
    try {
      const res = await fetch(assetUrl);
      if (res.ok) {
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        const isNativeUsdImage = contentType.includes('image/png') || contentType.includes('image/jpeg');
        if (isNativeUsdImage || contentType.startsWith('image/')) {
          const rawBytes = new Uint8Array(await res.arrayBuffer());
          if (isNativeUsdImage && rawBytes.length <= MAX_USDZ_TEXTURE_BYTES) {
            return rawBytes;
          }
          const transcoded = await transcodeImageBytesForUsdz(rawBytes, contentType);
          if (transcoded) {
            return transcoded;
          }
          if (isNativeUsdImage) {
            return rawBytes;
          }
        }
      }
    } catch {
      // Fall through to canvas render
    }
  }

  // Fallback: render a clean procedural canvas texture
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = Math.max(128, Math.round(512 * (artwork.heightCm / Math.max(1, artwork.widthCm))));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const [c1, c2, c3] = artwork.demoPalette ?? ['#2c3e50', '#c0392b', '#f39c12'];
      const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      grad.addColorStop(0, c1);
      grad.addColorStop(0.55, c2);
      grad.addColorStop(1, c3);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (blob) {
        return new Uint8Array(await blob.arrayBuffer());
      }
    }
  }

  // Minimal 1x1 PNG fallback for headless/jsdom environments
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
    0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
    0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
    0x44, 0xae, 0x42, 0x60, 0x82,
  ]);
}

/**
 * Exports a placement as a true-to-scale Apple USDZ Blob (`model/vnd.usdz+zip`).
 */
export async function exportPlacementToUsdzBlob(
  placement: ResolvedPlacement,
  apiBase: string,
): Promise<Blob> {
  const textureBytes = await resolveArtworkTexturePng(placement, apiBase);
  const isJpeg = textureBytes.length > 2 && textureBytes[0] === 0xff && textureBytes[1] === 0xd8;
  const texturePath = isJpeg ? '0/artwork.jpg' : '0/artwork.png';
  const usda = buildArtworkUsda(placement, texturePath);
  const usdaBytes = new TextEncoder().encode(usda);

  const archive = buildUsdzArchive([
    { name: 'artwork.usda', data: usdaBytes },
    { name: texturePath, data: textureBytes },
  ]);

  return new Blob([archive.buffer as ArrayBuffer], { type: 'model/vnd.usdz+zip' });
}
