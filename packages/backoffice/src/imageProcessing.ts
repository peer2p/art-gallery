export interface NormalizedPoint {
  /** Horizontal coordinate in [0..1] */
  x: number;
  /** Vertical coordinate in [0..1] */
  y: number;
}

export interface PerspectiveCorners {
  tl: NormalizedPoint;
  tr: NormalizedPoint;
  br: NormalizedPoint;
  bl: NormalizedPoint;
}

export type PerspectiveCornerKey = keyof PerspectiveCorners;

export interface ImageAdjustments {
  /** Percentage (50..150), default 100 */
  brightness: number;
  /** Midtone gamma (0.5..2.0), default 1.0 (>1 lifts midtones, <1 darkens midtones) */
  gamma: number;
  /** Percentage (50..180), default 100 */
  contrast: number;
  /** Percentage (0..200), default 100 */
  saturation: number;
  /** Color temperature (-100..100), default 0 (negative = cooler, positive = warmer) */
  temperature: number;
  /** Shadows lift/darken (-100..100), default 0 */
  shadows: number;
  /** Highlights recover/boost (-100..100), default 0 */
  highlights: number;
  /** Unsharp mask strength (0..100), default 0 */
  sharpen: number;
  /** Edge-preserving denoise strength (0..100), default 0 */
  denoise: number;
  /** Normalized black point for levels stretch (0..0.4), default 0 */
  levelsBlack: number;
  /** Normalized white point for levels stretch (0.6..1.0), default 1 */
  levelsWhite: number;
  /** Red channel white-balance gain multiplier (0.5..2.0), default 1 */
  wbGainR: number;
  /** Green channel white-balance gain multiplier (0.5..2.0), default 1 */
  wbGainG: number;
  /** Blue channel white-balance gain multiplier (0.5..2.0), default 1 */
  wbGainB: number;
}

export interface ImageGeometry {
  /** Number of 90-degree clockwise quarter turns (0, 1, 2, 3) */
  rotationQuarterTurns: 0 | 1 | 2 | 3;
  /** Fine straighten rotation in degrees (-15..15), default 0 */
  straightenDeg: number;
  /** 4-corner perspective quad in normalized [0..1] coordinates */
  perspective: PerspectiveCorners;
}

export interface AutoEnhanceResult {
  levelsBlack: number;
  levelsWhite: number;
  wbGainR: number;
  wbGainG: number;
  wbGainB: number;
}

export function createDefaultPerspective(): PerspectiveCorners {
  return {
    tl: { x: 0, y: 0 },
    tr: { x: 1, y: 0 },
    br: { x: 1, y: 1 },
    bl: { x: 0, y: 1 },
  };
}

export function createDefaultAdjustments(): ImageAdjustments {
  return {
    brightness: 100,
    gamma: 1,
    contrast: 100,
    saturation: 100,
    temperature: 0,
    shadows: 0,
    highlights: 0,
    sharpen: 0,
    denoise: 0,
    levelsBlack: 0,
    levelsWhite: 1,
    wbGainR: 1,
    wbGainG: 1,
    wbGainB: 1,
  };
}

export function createDefaultGeometry(): ImageGeometry {
  return {
    rotationQuarterTurns: 0,
    straightenDeg: 0,
    perspective: createDefaultPerspective(),
  };
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

export function clampAdjustments(input: Partial<ImageAdjustments>): ImageAdjustments {
  const defaults = createDefaultAdjustments();
  const levelsBlack = clamp(input.levelsBlack ?? defaults.levelsBlack, 0, 0.4);
  const levelsWhite = Math.max(
    levelsBlack + 0.1,
    clamp(input.levelsWhite ?? defaults.levelsWhite, 0.6, 1),
  );
  return {
    brightness: Math.round(clamp(input.brightness ?? defaults.brightness, 50, 150)),
    gamma: Math.round(clamp(input.gamma ?? defaults.gamma, 0.5, 2) * 100) / 100,
    contrast: Math.round(clamp(input.contrast ?? defaults.contrast, 50, 180)),
    saturation: Math.round(clamp(input.saturation ?? defaults.saturation, 0, 200)),
    temperature: Math.round(clamp(input.temperature ?? defaults.temperature, -100, 100)),
    shadows: Math.round(clamp(input.shadows ?? defaults.shadows, -100, 100)),
    highlights: Math.round(clamp(input.highlights ?? defaults.highlights, -100, 100)),
    sharpen: Math.round(clamp(input.sharpen ?? defaults.sharpen, 0, 100)),
    denoise: Math.round(clamp(input.denoise ?? defaults.denoise, 0, 100)),
    levelsBlack,
    levelsWhite,
    wbGainR: clamp(input.wbGainR ?? defaults.wbGainR, 0.5, 2),
    wbGainG: clamp(input.wbGainG ?? defaults.wbGainG, 0.5, 2),
    wbGainB: clamp(input.wbGainB ?? defaults.wbGainB, 0.5, 2),
  };
}

export function isDefaultAdjustments(adj: ImageAdjustments): boolean {
  return (
    adj.brightness === 100 &&
    Math.abs(adj.gamma - 1) < 1e-4 &&
    adj.contrast === 100 &&
    adj.saturation === 100 &&
    adj.temperature === 0 &&
    adj.shadows === 0 &&
    adj.highlights === 0 &&
    adj.sharpen === 0 &&
    adj.denoise === 0 &&
    adj.levelsBlack <= 1e-4 &&
    adj.levelsWhite >= 1 - 1e-4 &&
    Math.abs(adj.wbGainR - 1) < 1e-4 &&
    Math.abs(adj.wbGainG - 1) < 1e-4 &&
    Math.abs(adj.wbGainB - 1) < 1e-4
  );
}

export function isDefaultPerspective(p: PerspectiveCorners): boolean {
  const eps = 1e-3;
  return (
    Math.abs(p.tl.x) < eps &&
    Math.abs(p.tl.y) < eps &&
    Math.abs(p.tr.x - 1) < eps &&
    Math.abs(p.tr.y) < eps &&
    Math.abs(p.br.x - 1) < eps &&
    Math.abs(p.br.y - 1) < eps &&
    Math.abs(p.bl.x) < eps &&
    Math.abs(p.bl.y - 1) < eps
  );
}

export function clampPerspectivePoint(point: NormalizedPoint): NormalizedPoint {
  return {
    x: clamp(point.x, 0, 1),
    y: clamp(point.y, 0, 1),
  };
}

/**
 * Computes per-channel white-balance gains that neutralize a sampled `(r, g, b)` reference pixel.
 */
export function computeWhiteBalanceGains(
  r: number,
  g: number,
  b: number,
): { wbGainR: number; wbGainG: number; wbGainB: number } {
  const safeR = Math.max(1, r);
  const safeG = Math.max(1, g);
  const safeB = Math.max(1, b);
  const avg = (safeR + safeG + safeB) / 3;
  if (avg < 8) {
    return { wbGainR: 1, wbGainG: 1, wbGainB: 1 };
  }
  const rawR = clamp(avg / safeR, 0.5, 2);
  const rawG = clamp(avg / safeG, 0.5, 2);
  const rawB = clamp(avg / safeB, 0.5, 2);
  // Normalize average gain to 1.0 to avoid unintended exposure shifts
  const norm = (rawR + rawG + rawB) / 3;
  return {
    wbGainR: clamp(rawR / norm, 0.5, 2),
    wbGainG: clamp(rawG / norm, 0.5, 2),
    wbGainB: clamp(rawB / norm, 0.5, 2),
  };
}

/**
 * Computes automatic levels (1st–99th luminance percentile stretch) and a gentle
 * damped gray-world white balance for faded, low-contrast, or yellowed artwork photos.
 */
export function computeAutoEnhance(pixels: Uint8ClampedArray): AutoEnhanceResult {
  const histogram = new Uint32Array(256);
  let totalPixels = 0;
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;

  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3];
    if (a < 16) continue;
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const lum = Math.min(255, Math.max(0, Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)));
    histogram[lum]++;
    sumR += r;
    sumG += g;
    sumB += b;
    totalPixels++;
  }

  if (totalPixels === 0) {
    return { levelsBlack: 0, levelsWhite: 1, wbGainR: 1, wbGainG: 1, wbGainB: 1 };
  }

  const lowTarget = totalPixels * 0.01;
  const highTarget = totalPixels * 0.99;

  let cumulative = 0;
  let pLow = 0;
  for (let i = 0; i < 256; i++) {
    cumulative += histogram[i];
    if (cumulative >= lowTarget) {
      pLow = i;
      break;
    }
  }

  cumulative = 0;
  let pHigh = 255;
  for (let i = 0; i < 256; i++) {
    cumulative += histogram[i];
    if (cumulative >= highTarget) {
      pHigh = i;
      break;
    }
  }

  let levelsBlack = 0;
  let levelsWhite = 1;
  if (pHigh - pLow >= 16) {
    levelsBlack = clamp(pLow / 255, 0, 0.35);
    levelsWhite = clamp(pHigh / 255, 0.65, 1);
  }

  // Gentle 50% damped gray-world white balance so artistic palettes are respected
  const meanR = sumR / totalPixels;
  const meanG = sumG / totalPixels;
  const meanB = sumB / totalPixels;
  const fullWb = computeWhiteBalanceGains(meanR, meanG, meanB);
  const blend = 0.5;

  return {
    levelsBlack,
    levelsWhite,
    wbGainR: clamp(1 + (fullWb.wbGainR - 1) * blend, 0.8, 1.25),
    wbGainG: clamp(1 + (fullWb.wbGainG - 1) * blend, 0.8, 1.25),
    wbGainB: clamp(1 + (fullWb.wbGainB - 1) * blend, 0.8, 1.25),
  };
}

/**
 * Edge-preserving 3×3 bilateral-style denoise filter.
 */
function applyEdgePreservingDenoise(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  strength: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const blend = clamp(strength / 100, 0, 1);
  const rangeSigma = 18 + blend * 42;
  const invTwoSigmaSq = 1 / (2 * rangeSigma * rangeSigma);

  for (let y = 0; y < height; y++) {
    const yMin = Math.max(0, y - 1);
    const yMax = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const cr = src[idx];
      const cg = src[idx + 1];
      const cb = src[idx + 2];
      const ca = src[idx + 3];

      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accW = 0;

      const xMin = Math.max(0, x - 1);
      const xMax = Math.min(width - 1, x + 1);

      for (let ny = yMin; ny <= yMax; ny++) {
        const wy = ny === y ? 2 : 1;
        for (let nx = xMin; nx <= xMax; nx++) {
          const wx = nx === x ? 2 : 1;
          const nIdx = (ny * width + nx) * 4;
          const nr = src[nIdx];
          const ng = src[nIdx + 1];
          const nb = src[nIdx + 2];
          const dr = nr - cr;
          const dg = ng - cg;
          const db = nb - cb;
          const distSq = (dr * dr + dg * dg + db * db) / 3;
          const w = wx * wy * Math.exp(-distSq * invTwoSigmaSq);
          accR += nr * w;
          accG += ng * w;
          accB += nb * w;
          accW += w;
        }
      }

      const fr = accW > 0 ? accR / accW : cr;
      const fg = accW > 0 ? accG / accW : cg;
      const fb = accW > 0 ? accB / accW : cb;

      out[idx] = Math.round(cr + (fr - cr) * blend);
      out[idx + 1] = Math.round(cg + (fg - cg) * blend);
      out[idx + 2] = Math.round(cb + (fb - cb) * blend);
      out[idx + 3] = ca;
    }
  }

  return out;
}

/**
 * Unsharp mask sharpening using a 3×3 Gaussian-weighted kernel.
 */
function applyUnsharpMask(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  strength: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const amount = clamp(strength / 100, 0, 1) * 1.6;

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - 1);
    const y2 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - 1);
      const x2 = Math.min(width - 1, x + 1);
      const idx = (y * width + x) * 4;

      const iTL = (y0 * width + x0) * 4;
      const iTC = (y0 * width + x) * 4;
      const iTR = (y0 * width + x2) * 4;
      const iML = (y * width + x0) * 4;
      const iMR = (y * width + x2) * 4;
      const iBL = (y2 * width + x0) * 4;
      const iBC = (y2 * width + x) * 4;
      const iBR = (y2 * width + x2) * 4;

      for (let c = 0; c < 3; c++) {
        const center = src[idx + c];
        const blur =
          (src[iTL + c] +
            2 * src[iTC + c] +
            src[iTR + c] +
            2 * src[iML + c] +
            4 * center +
            2 * src[iMR + c] +
            src[iBL + c] +
            2 * src[iBC + c] +
            src[iBR + c]) /
          16;
        const sharpened = center + amount * (center - blur);
        out[idx + c] = Math.min(255, Math.max(0, Math.round(sharpened)));
      }
      out[idx + 3] = src[idx + 3];
    }
  }

  return out;
}

/**
 * Applies all tonal, color, denoise, and sharpening adjustments to an RGBA pixel buffer.
 * Returns a new `Uint8ClampedArray` without mutating `src`.
 */
export function applyImageAdjustmentsToPixels(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  rawAdjustments: ImageAdjustments,
): Uint8ClampedArray {
  const adj = clampAdjustments(rawAdjustments);
  if (isDefaultAdjustments(adj)) {
    return new Uint8ClampedArray(src);
  }

  let working: Uint8ClampedArray = adj.denoise > 0
    ? applyEdgePreservingDenoise(src, width, height, adj.denoise)
    : new Uint8ClampedArray(src);

  const hasToneColor =
    adj.brightness !== 100 ||
    Math.abs(adj.gamma - 1) >= 1e-4 ||
    adj.contrast !== 100 ||
    adj.saturation !== 100 ||
    adj.temperature !== 0 ||
    adj.shadows !== 0 ||
    adj.highlights !== 0 ||
    adj.levelsBlack > 1e-4 ||
    adj.levelsWhite < 1 - 1e-4 ||
    Math.abs(adj.wbGainR - 1) >= 1e-4 ||
    Math.abs(adj.wbGainG - 1) >= 1e-4 ||
    Math.abs(adj.wbGainB - 1) >= 1e-4;

  if (hasToneColor) {
    const levelRange = Math.max(0.05, adj.levelsWhite - adj.levelsBlack);
    const brightnessMul = adj.brightness / 100;
    const invGamma = 1 / adj.gamma;
    const contrastMul = adj.contrast / 100;
    const satMul = adj.saturation / 100;
    const tempNorm = adj.temperature / 100;
    const shadowsNorm = adj.shadows / 100;
    const highlightsNorm = adj.highlights / 100;

    for (let i = 0; i < working.length; i += 4) {
      let r = (working[i] / 255) * adj.wbGainR;
      let g = (working[i + 1] / 255) * adj.wbGainG;
      let b = (working[i + 2] / 255) * adj.wbGainB;

      // Levels stretch
      if (adj.levelsBlack > 1e-4 || adj.levelsWhite < 1 - 1e-4) {
        r = (r - adj.levelsBlack) / levelRange;
        g = (g - adj.levelsBlack) / levelRange;
        b = (b - adj.levelsBlack) / levelRange;
      }

      // Brightness
      if (brightnessMul !== 1) {
        r *= brightnessMul;
        g *= brightnessMul;
        b *= brightnessMul;
      }

      // Color temperature (cool <-> warm)
      if (tempNorm !== 0) {
        r += tempNorm * 0.14;
        g += tempNorm * 0.02;
        b -= tempNorm * 0.14;
      }

      r = Math.min(1, Math.max(0, r));
      g = Math.min(1, Math.max(0, g));
      b = Math.min(1, Math.max(0, b));

      // Gamma (midtones)
      if (Math.abs(invGamma - 1) >= 1e-4) {
        r = Math.pow(r, invGamma);
        g = Math.pow(g, invGamma);
        b = Math.pow(b, invGamma);
      }

      // Shadows & Highlights recovery
      if (shadowsNorm !== 0 || highlightsNorm !== 0) {
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        let delta = 0;
        if (shadowsNorm !== 0) {
          const shadowMask = (1 - lum) * (1 - lum);
          delta += shadowsNorm * 0.35 * shadowMask;
        }
        if (highlightsNorm !== 0) {
          const highlightMask = lum * lum;
          delta += highlightsNorm * 0.35 * highlightMask;
        }
        r = Math.min(1, Math.max(0, r + delta));
        g = Math.min(1, Math.max(0, g + delta));
        b = Math.min(1, Math.max(0, b + delta));
      }

      // Contrast
      if (contrastMul !== 1) {
        r = (r - 0.5) * contrastMul + 0.5;
        g = (g - 0.5) * contrastMul + 0.5;
        b = (b - 0.5) * contrastMul + 0.5;
      }

      // Saturation
      if (satMul !== 1) {
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = lum + (r - lum) * satMul;
        g = lum + (g - lum) * satMul;
        b = lum + (b - lum) * satMul;
      }

      working[i] = Math.min(255, Math.max(0, Math.round(r * 255)));
      working[i + 1] = Math.min(255, Math.max(0, Math.round(g * 255)));
      working[i + 2] = Math.min(255, Math.max(0, Math.round(b * 255)));
    }
  }

  if (adj.sharpen > 0) {
    working = applyUnsharpMask(working, width, height, adj.sharpen);
  }

  return working;
}

/**
 * Computes the auto-zoom scale factor required to keep rotated corners free of black triangles
 * when fine-straightening an image of size `(width, height)` by `straightenDeg`.
 */
export function computeStraightenZoom(width: number, height: number, straightenDeg: number): number {
  const rad = (Math.abs(straightenDeg) * Math.PI) / 180;
  if (rad < 1e-5 || width <= 0 || height <= 0) return 1;
  const aspectMax = Math.max(width / height, height / width);
  return Math.cos(rad) + Math.sin(rad) * aspectMax;
}

/**
 * Solves an 8×8 linear system Ax = b via Gaussian elimination with partial pivoting.
 * Returns null if the matrix is singular.
 */
function solveLinearSystem8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = row;
      }
    }
    if (maxVal < 1e-10) return null;

    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Computes the 3×3 homography matrix (row-major 9-element array) mapping destination
 * rectangle `[0..outW] × [0..outH]` to source quad pixels defined by `corners`.
 */
export function computeHomography(
  srcW: number,
  srcH: number,
  corners: PerspectiveCorners,
  outW: number,
  outH: number,
): number[] | null {
  const dstPts: [number, number][] = [
    [0, 0],
    [outW, 0],
    [outW, outH],
    [0, outH],
  ];
  const srcPts: [number, number][] = [
    [corners.tl.x * srcW, corners.tl.y * srcH],
    [corners.tr.x * srcW, corners.tr.y * srcH],
    [corners.br.x * srcW, corners.br.y * srcH],
    [corners.bl.x * srcW, corners.bl.y * srcH],
  ];

  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const [dx, dy] = dstPts[i];
    const [sx, sy] = srcPts[i];
    A.push([dx, dy, 1, 0, 0, 0, -sx * dx, -sx * dy]);
    b.push(sx);
    A.push([0, 0, 0, dx, dy, 1, -sy * dx, -sy * dy]);
    b.push(sy);
  }

  const h = solveLinearSystem8(A, b);
  if (!h) return null;
  return [...h, 1];
}

/**
 * Estimates natural output dimensions for a perspective-rectified quad so artwork aspect ratio is preserved.
 */
export function computeRectifiedDimensions(
  corners: PerspectiveCorners,
  srcW: number,
  srcH: number,
): { width: number; height: number } {
  const dist = (a: NormalizedPoint, b: NormalizedPoint): number => {
    const dx = (a.x - b.x) * srcW;
    const dy = (a.y - b.y) * srcH;
    return Math.hypot(dx, dy);
  };
  const topW = dist(corners.tl, corners.tr);
  const bottomW = dist(corners.bl, corners.br);
  const leftH = dist(corners.tl, corners.bl);
  const rightH = dist(corners.tr, corners.br);
  return {
    width: Math.max(1, Math.round(Math.max(topW, bottomW))),
    height: Math.max(1, Math.round(Math.max(leftH, rightH))),
  };
}

/**
 * Warps a source RGBA pixel buffer from a 4-corner perspective quad into a rectified
 * rectangle of size `(outW, outH)` using bilinear interpolation.
 */
export function warpPerspectivePixels(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  corners: PerspectiveCorners,
  outW: number,
  outH: number,
): Uint8ClampedArray {
  const H = computeHomography(srcW, srcH, corners, outW, outH);
  const out = new Uint8ClampedArray(outW * outH * 4);
  if (!H) return out;

  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = H;
  const maxX = srcW - 1;
  const maxY = srcH - 1;

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const denom = h6 * x + h7 * y + h8;
      if (Math.abs(denom) < 1e-8) continue;
      const sx = (h0 * x + h1 * y + h2) / denom;
      const sy = (h3 * x + h4 * y + h5) / denom;

      const cx = Math.min(maxX, Math.max(0, sx));
      const cy = Math.min(maxY, Math.max(0, sy));
      const x0 = Math.floor(cx);
      const y0 = Math.floor(cy);
      const x1 = Math.min(maxX, x0 + 1);
      const y1 = Math.min(maxY, y0 + 1);
      const fx = cx - x0;
      const fy = cy - y0;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const oIdx = (y * outW + x) * 4;
      out[oIdx] = Math.round(src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11);
      out[oIdx + 1] = Math.round(
        src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11,
      );
      out[oIdx + 2] = Math.round(
        src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11,
      );
      out[oIdx + 3] = Math.round(
        src[i00 + 3] * w00 + src[i10 + 3] * w10 + src[i01 + 3] * w01 + src[i11 + 3] * w11,
      );
    }
  }

  return out;
}
