import type { TranslationKey } from '@art-gallery/shared';
import type { ResolvedPlacement } from '../types.js';

export type RoomPresetId = 'living' | 'loft' | 'office' | 'gallery' | 'custom';

export interface RoomPresetSpec {
  id: Exclude<RoomPresetId, 'custom'>;
  labelKey: TranslationKey;
  /** Physical width of the visible wall in centimeters (used for true-to-scale sizing). */
  wallWidthCm: number;
  defaultWallColor: string;
  /** Default normalized artwork center position (0..1). */
  defaultArtworkX: number;
  defaultArtworkY: number;
}

export interface WallColorSwatch {
  id: string;
  labelKey: TranslationKey;
  hex: string;
}

export const ROOM_PRESETS: readonly RoomPresetSpec[] = [
  {
    id: 'living',
    labelKey: 'viewer.room.presetLiving',
    wallWidthCm: 360,
    defaultWallColor: '#f3efe8',
    defaultArtworkX: 0.5,
    defaultArtworkY: 0.36,
  },
  {
    id: 'loft',
    labelKey: 'viewer.room.presetLoft',
    wallWidthCm: 420,
    defaultWallColor: '#d9d4cb',
    defaultArtworkX: 0.44,
    defaultArtworkY: 0.37,
  },
  {
    id: 'office',
    labelKey: 'viewer.room.presetOffice',
    wallWidthCm: 320,
    defaultWallColor: '#ebe4d6',
    defaultArtworkX: 0.5,
    defaultArtworkY: 0.35,
  },
  {
    id: 'gallery',
    labelKey: 'viewer.room.presetGallery',
    wallWidthCm: 400,
    defaultWallColor: '#f5f4f0',
    defaultArtworkX: 0.5,
    defaultArtworkY: 0.39,
  },
];

export const WALL_COLOR_SWATCHES: readonly WallColorSwatch[] = [
  { id: 'warm-white', labelKey: 'viewer.room.wallColorWarmWhite', hex: '#f3efe8' },
  { id: 'gallery-cream', labelKey: 'viewer.room.wallColorGalleryCream', hex: '#ebe4d6' },
  { id: 'greige', labelKey: 'viewer.room.wallColorGreige', hex: '#d9d4cb' },
  { id: 'sage', labelKey: 'viewer.room.wallColorSage', hex: '#cfd6cc' },
  { id: 'slate', labelKey: 'viewer.room.wallColorSlate', hex: '#545c66' },
  { id: 'terracotta', labelKey: 'viewer.room.wallColorTerracotta', hex: '#c68973' },
];

export interface Point2D {
  x: number;
  y: number;
}

export interface ArtworkPixelMetrics {
  pixelsPerCm: number;
  artWidthPx: number;
  artHeightPx: number;
  matWidthPx: number;
  frameWidthPx: number;
  outerWidthPx: number;
  outerHeightPx: number;
}

/**
 * Computes exact pixel dimensions for an artwork (plus optional matboard and frame)
 * given the canvas width and the physical visible wall width in centimeters.
 */
export function computeArtworkPixelMetrics(
  placement: ResolvedPlacement,
  canvasWidth: number,
  wallWidthCm: number,
): ArtworkPixelMetrics {
  const safeWallCm = Math.max(40, wallWidthCm);
  const pixelsPerCm = canvasWidth / safeWallCm;
  const artWidthPx = Math.max(8, placement.artwork.widthCm * pixelsPerCm);
  const artHeightPx = Math.max(8, placement.artwork.heightCm * pixelsPerCm);
  const matWidthPx = placement.frame ? Math.max(0, (placement.frame.matboardWidthCm || 0) * pixelsPerCm) : 0;
  const frameWidthPx = placement.frame ? Math.max(2, (placement.frame.profileWidthCm || 2.5) * pixelsPerCm) : 0;
  const outerWidthPx = artWidthPx + (matWidthPx + frameWidthPx) * 2;
  const outerHeightPx = artHeightPx + (matWidthPx + frameWidthPx) * 2;

  return {
    pixelsPerCm,
    artWidthPx,
    artHeightPx,
    matWidthPx,
    frameWidthPx,
    outerWidthPx,
    outerHeightPx,
  };
}

/**
 * Computes the physical wall width (cm) represented by `canvasWidth` pixels from
 * a 2-point user measurement of a reference object whose real-world length is `referenceCm`.
 */
export function computeWallWidthFromReference(
  canvasWidth: number,
  p1: Point2D,
  p2: Point2D,
  referenceCm: number,
): number | null {
  const pixelDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  if (!Number.isFinite(pixelDist) || pixelDist < 4 || !Number.isFinite(referenceCm) || referenceCm <= 0) {
    return null;
  }
  const pixelsPerCm = pixelDist / referenceCm;
  const wallWidthCm = canvasWidth / pixelsPerCm;
  return Math.round(Math.min(1200, Math.max(50, wallWidthCm)));
}

/**
 * Clamps normalized artwork center coordinates so the artwork remains within the canvas bounds.
 */
export function clampArtworkPosition(
  normX: number,
  normY: number,
  outerWidthPx: number,
  outerHeightPx: number,
  canvasWidth: number,
  canvasHeight: number,
): { x: number; y: number } {
  const minX = Math.min(0.45, Math.max(0.05, outerWidthPx / (2 * Math.max(1, canvasWidth))));
  const minY = Math.min(0.45, Math.max(0.05, outerHeightPx / (2 * Math.max(1, canvasHeight))));
  return {
    x: Math.min(1 - minX, Math.max(minX, normX)),
    y: Math.min(1 - minY, Math.max(minY, normY)),
  };
}

export interface RoomStagingState {
  presetId: RoomPresetId;
  wallColor: string;
  customWallWidthCm: number;
  shadowIntensity: number; // 0..1
  showDimensions: boolean;
  showCaption: boolean;
  artworkNormX: number;
  artworkNormY: number;
}

export interface CalibrationOverlay {
  active: boolean;
  points: Point2D[];
}

function adjustHexBrightness(hex: string, delta: number): string {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return hex;
  const r = Math.min(255, Math.max(0, parseInt(clean.slice(0, 2), 16) + delta));
  const g = Math.min(255, Math.max(0, parseInt(clean.slice(2, 4), 16) + delta));
  const b = Math.min(255, Math.max(0, parseInt(clean.slice(4, 6), 16) + delta));
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Interactive 2D Room Staging Canvas that composites an artwork (with its frame, matboard,
 * and directional wall shadow) true-to-scale onto architectural interior presets or a user-uploaded
 * wall photo, and exports high-resolution marketing PNGs.
 */
export class RoomStagingCanvas {
  private readonly ctx: CanvasRenderingContext2D | null;
  private artworkImage: HTMLImageElement | null = null;
  private customRoomImage: HTMLImageElement | null = null;
  private state: RoomStagingState;
  private calibration: CalibrationOverlay = { active: false, points: [] };
  private dragging = false;
  private dragOffsetX = 0;
  private dragOffsetY = 0;
  private onCalibrationPoint?: (points: Point2D[]) => void;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly placement: ResolvedPlacement,
    private readonly apiBase: string,
  ) {
    this.canvas.width = 1500;
    this.canvas.height = 1000;
    this.ctx = canvas.getContext('2d');

    const defaultPreset = ROOM_PRESETS[0];
    this.state = {
      presetId: defaultPreset.id,
      wallColor: defaultPreset.defaultWallColor,
      customWallWidthCm: 300,
      shadowIntensity: 0.65,
      showDimensions: true,
      showCaption: false,
      artworkNormX: defaultPreset.defaultArtworkX,
      artworkNormY: defaultPreset.defaultArtworkY,
    };

    this.bindPointerEvents();
    this.loadArtworkImage();
    this.render();
  }

  public getState(): Readonly<RoomStagingState> {
    return { ...this.state };
  }

  public getEffectiveWallWidthCm(): number {
    if (this.state.presetId === 'custom') {
      return this.state.customWallWidthCm;
    }
    return ROOM_PRESETS.find((p) => p.id === this.state.presetId)?.wallWidthCm ?? 360;
  }

  public setPreset(presetId: RoomPresetId): void {
    this.state.presetId = presetId;
    if (presetId !== 'custom') {
      const preset = ROOM_PRESETS.find((p) => p.id === presetId);
      if (preset) {
        this.state.wallColor = preset.defaultWallColor;
        this.state.artworkNormX = preset.defaultArtworkX;
        this.state.artworkNormY = preset.defaultArtworkY;
      }
      this.canvas.width = 1500;
      this.canvas.height = 1000;
    } else if (this.customRoomImage) {
      this.resizeCanvasToCustomPhoto(this.customRoomImage);
    }
    this.render();
  }

  public setWallColor(hex: string): void {
    this.state.wallColor = hex;
    this.render();
  }

  public setCustomWallWidthCm(cm: number): void {
    this.state.customWallWidthCm = Math.min(1200, Math.max(50, Math.round(cm)));
    this.render();
  }

  public setShadowIntensity(intensity: number): void {
    this.state.shadowIntensity = Math.min(1, Math.max(0, intensity));
    this.render();
  }

  public setShowDimensions(show: boolean): void {
    this.state.showDimensions = show;
    this.render();
  }

  public setShowCaption(show: boolean): void {
    this.state.showCaption = show;
    this.render();
  }

  public resetArtworkPosition(): void {
    const preset = ROOM_PRESETS.find((p) => p.id === this.state.presetId);
    this.state.artworkNormX = preset?.defaultArtworkX ?? 0.5;
    this.state.artworkNormY = preset?.defaultArtworkY ?? 0.42;
    this.render();
  }

  public setCalibrationMode(active: boolean, onPoint?: (points: Point2D[]) => void): void {
    this.calibration = { active, points: [] };
    this.onCalibrationPoint = onPoint;
    this.canvas.style.cursor = active ? 'crosshair' : 'grab';
    this.render();
  }

  public applyCalibrationReference(referenceCm: number): number | null {
    if (this.calibration.points.length < 2) return null;
    const computed = computeWallWidthFromReference(
      this.canvas.width,
      this.calibration.points[0],
      this.calibration.points[1],
      referenceCm,
    );
    if (computed !== null) {
      this.state.customWallWidthCm = computed;
      this.calibration = { active: false, points: [] };
      this.canvas.style.cursor = 'grab';
      this.render();
    }
    return computed;
  }

  public loadCustomRoomFile(file: File): Promise<boolean> {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const src = typeof reader.result === 'string' ? reader.result : '';
        if (!src) {
          resolve(false);
          return;
        }
        const img = new Image();
        img.onload = () => {
          this.customRoomImage = img;
          this.state.presetId = 'custom';
          this.state.artworkNormX = 0.5;
          this.state.artworkNormY = 0.42;
          this.resizeCanvasToCustomPhoto(img);
          this.render();
          resolve(true);
        };
        img.onerror = () => resolve(false);
        img.src = src;
      };
      reader.onerror = () => resolve(false);
      reader.readAsDataURL(file);
    });
  }

  public exportPngDataUrl(): string {
    const prevCalibration = this.calibration.active;
    this.calibration.active = false;
    this.render();
    let dataUrl = '';
    try {
      dataUrl = this.canvas.toDataURL('image/png');
    } catch {
      dataUrl = '';
    }
    this.calibration.active = prevCalibration;
    if (prevCalibration) this.render();
    return dataUrl;
  }

  public dispose(): void {
    this.canvas.onpointerdown = null;
    this.canvas.onpointermove = null;
    this.canvas.onpointerup = null;
    this.canvas.onpointercancel = null;
  }

  private resizeCanvasToCustomPhoto(img: HTMLImageElement): void {
    const maxW = 1600;
    const natW = img.naturalWidth || 1500;
    const natH = img.naturalHeight || 1000;
    const scale = Math.min(1, maxW / natW);
    this.canvas.width = Math.max(400, Math.round(natW * scale));
    this.canvas.height = Math.max(300, Math.round(natH * scale));
  }

  private loadArtworkImage(): void {
    const { artwork } = this.placement;
    const assetPath =
      artwork.kind === 'painting' && artwork.primaryAssetUrl
        ? artwork.primaryAssetUrl
        : artwork.thumbnailUrl || null;
    if (!assetPath) return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      this.artworkImage = img;
      this.render();
    };
    img.src = `${this.apiBase}${assetPath}`;
  }

  private toCanvasCoords(event: PointerEvent): Point2D {
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = this.canvas.width / Math.max(1, rect.width);
    const scaleY = this.canvas.height / Math.max(1, rect.height);
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    };
  }

  private bindPointerEvents(): void {
    this.canvas.style.cursor = 'grab';

    this.canvas.onpointerdown = (event: PointerEvent) => {
      const pt = this.toCanvasCoords(event);

      if (this.calibration.active) {
        if (this.calibration.points.length >= 2) {
          this.calibration.points = [pt];
        } else {
          this.calibration.points.push(pt);
        }
        this.onCalibrationPoint?.([...this.calibration.points]);
        this.render();
        return;
      }

      const metrics = computeArtworkPixelMetrics(
        this.placement,
        this.canvas.width,
        this.getEffectiveWallWidthCm(),
      );
      const cx = this.state.artworkNormX * this.canvas.width;
      const cy = this.state.artworkNormY * this.canvas.height;
      const halfW = metrics.outerWidthPx / 2 + 16;
      const halfH = metrics.outerHeightPx / 2 + 16;

      if (Math.abs(pt.x - cx) <= halfW && Math.abs(pt.y - cy) <= halfH) {
        this.dragging = true;
        this.dragOffsetX = pt.x - cx;
        this.dragOffsetY = pt.y - cy;
        this.canvas.style.cursor = 'grabbing';
        this.canvas.setPointerCapture?.(event.pointerId);
      }
    };

    this.canvas.onpointermove = (event: PointerEvent) => {
      if (!this.dragging) return;
      const pt = this.toCanvasCoords(event);
      const metrics = computeArtworkPixelMetrics(
        this.placement,
        this.canvas.width,
        this.getEffectiveWallWidthCm(),
      );
      const clamped = clampArtworkPosition(
        (pt.x - this.dragOffsetX) / this.canvas.width,
        (pt.y - this.dragOffsetY) / this.canvas.height,
        metrics.outerWidthPx,
        metrics.outerHeightPx,
        this.canvas.width,
        this.canvas.height,
      );
      this.state.artworkNormX = clamped.x;
      this.state.artworkNormY = clamped.y;
      this.render();
    };

    const endDrag = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.canvas.style.cursor = this.calibration.active ? 'crosshair' : 'grab';
    };

    this.canvas.onpointerup = endDrag;
    this.canvas.onpointercancel = endDrag;
  }

  public render(): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const W = this.canvas.width;
    const H = this.canvas.height;
    ctx.clearRect(0, 0, W, H);

    // 1. Background room (either custom uploaded photo or procedural architectural preset)
    if (this.state.presetId === 'custom' && this.customRoomImage) {
      ctx.drawImage(this.customRoomImage, 0, 0, W, H);
    } else {
      this.drawPresetRoom(ctx, W, H, this.state.presetId === 'custom' ? 'living' : this.state.presetId);
    }

    // 2. True-to-scale artwork + frame + matboard + directional drop shadow
    const metrics = computeArtworkPixelMetrics(this.placement, W, this.getEffectiveWallWidthCm());
    const clamped = clampArtworkPosition(
      this.state.artworkNormX,
      this.state.artworkNormY,
      metrics.outerWidthPx,
      metrics.outerHeightPx,
      W,
      H,
    );
    this.state.artworkNormX = clamped.x;
    this.state.artworkNormY = clamped.y;

    const cx = clamped.x * W;
    const cy = clamped.y * H;
    this.drawFramedArtwork(ctx, cx, cy, metrics);

    // 3. Optional physical dimension ticks
    if (this.state.showDimensions) {
      this.drawDimensionOverlay(ctx, cx, cy, metrics);
    }

    // 4. Optional marketing caption bar
    if (this.state.showCaption) {
      this.drawMarketingCaption(ctx, W, H);
    }

    // 5. Optional 2-point calibration ruler overlay
    if (this.calibration.active && this.calibration.points.length > 0) {
      this.drawCalibrationOverlay(ctx);
    }
  }

  private drawPresetRoom(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    preset: Exclude<RoomPresetId, 'custom'>,
  ): void {
    const wallY = Math.round(H * 0.78);
    const wallBase = this.state.wallColor;

    // Wall gradient with soft natural daylight falloff
    const wallGrad = ctx.createLinearGradient(0, 0, W, wallY);
    wallGrad.addColorStop(0, adjustHexBrightness(wallBase, 10));
    wallGrad.addColorStop(0.55, wallBase);
    wallGrad.addColorStop(1, adjustHexBrightness(wallBase, -16));
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, W, wallY);

    // Subtle overhead gallery / ambient vignette
    const spotGrad = ctx.createRadialGradient(W * 0.5, H * 0.14, W * 0.04, W * 0.5, H * 0.36, W * 0.62);
    spotGrad.addColorStop(0, 'rgba(255,252,244,0.22)');
    spotGrad.addColorStop(1, 'rgba(0,0,0,0.08)');
    ctx.fillStyle = spotGrad;
    ctx.fillRect(0, 0, W, wallY);

    if (preset === 'living') {
      // Baseboard
      ctx.fillStyle = '#e7e2d9';
      ctx.fillRect(0, wallY - 18, W, 18);
      ctx.fillStyle = 'rgba(0,0,0,0.08)';
      ctx.fillRect(0, wallY - 19, W, 1.5);

      // Warm oak hardwood floor
      const floorGrad = ctx.createLinearGradient(0, wallY, 0, H);
      floorGrad.addColorStop(0, '#bfa484');
      floorGrad.addColorStop(1, '#9e8160');
      ctx.fillStyle = floorGrad;
      ctx.fillRect(0, wallY, W, H - wallY);
      ctx.strokeStyle = 'rgba(72,52,32,0.14)';
      ctx.lineWidth = 1.5;
      for (let y = wallY + 26; y < H; y += 34) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
      }

      // Modern linen sofa (220 cm wide -> 220/360 of canvas width)
      const pxPerCm = W / 360;
      const sofaW = 220 * pxPerCm;
      const sofaX = (W - sofaW) / 2;
      const sofaBottomY = wallY + 78;
      const sofaH = 74 * pxPerCm;
      const sofaTopY = sofaBottomY - sofaH;

      // Floor contact shadow under sofa
      ctx.fillStyle = 'rgba(20,16,12,0.24)';
      ctx.beginPath();
      ctx.ellipse(W / 2, sofaBottomY + 4, sofaW * 0.52, 16, 0, 0, Math.PI * 2);
      ctx.fill();

      // Sofa legs
      ctx.fillStyle = '#4e3c2c';
      ctx.fillRect(sofaX + 26, sofaBottomY - 18, 12, 20);
      ctx.fillRect(sofaX + sofaW - 38, sofaBottomY - 18, 12, 20);

      // Back cushions
      ctx.fillStyle = '#d7cfc2';
      this.roundRect(ctx, sofaX + 22, sofaTopY, sofaW - 44, sofaH * 0.56, 16);
      ctx.fill();
      ctx.strokeStyle = 'rgba(80,70,58,0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(W / 2, sofaTopY + 6);
      ctx.lineTo(W / 2, sofaTopY + sofaH * 0.54);
      ctx.stroke();

      // Seat base & armrests
      ctx.fillStyle = '#e2dbd0';
      this.roundRect(ctx, sofaX, sofaTopY + sofaH * 0.34, sofaW, sofaH * 0.58, 14);
      ctx.fill();
      ctx.fillStyle = '#cbc2b4';
      this.roundRect(ctx, sofaX, sofaTopY + sofaH * 0.72, sofaW, sofaH * 0.2, 8);
      ctx.fill();

      // Accent throw pillows
      ctx.fillStyle = '#8b6f5c';
      this.roundRect(ctx, sofaX + 36, sofaTopY + sofaH * 0.16, 76, 68, 12);
      ctx.fill();
      ctx.fillStyle = '#6f7c72';
      this.roundRect(ctx, sofaX + sofaW - 112, sofaTopY + sofaH * 0.18, 72, 64, 12);
      ctx.fill();

      // Minimalist oak side table & ceramic lamp on left
      const tableX = sofaX - 138;
      const tableY = sofaBottomY - 102;
      ctx.fillStyle = '#7b5e42';
      ctx.fillRect(tableX, tableY, 102, 10);
      ctx.fillRect(tableX + 16, tableY + 10, 8, 92);
      ctx.fillRect(tableX + 78, tableY + 10, 8, 92);
      // Ceramic vase
      ctx.fillStyle = '#c8bfb2';
      ctx.beginPath();
      ctx.ellipse(tableX + 51, tableY - 24, 18, 26, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (preset === 'loft') {
      // Concrete wall formwork seams
      ctx.strokeStyle = 'rgba(0,0,0,0.06)';
      ctx.lineWidth = 1.5;
      for (let x = W * 0.2; x < W * 0.85; x += W * 0.22) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, wallY);
        ctx.stroke();
      }

      // Steel industrial mullion window on the right
      const winX = W * 0.82;
      ctx.fillStyle = '#eae6de';
      ctx.fillRect(winX, 0, W - winX, wallY);
      ctx.fillStyle = '#25272a';
      ctx.fillRect(winX - 10, 0, 14, wallY);
      for (let y = 120; y < wallY; y += 160) {
        ctx.fillRect(winX, y, W - winX, 10);
      }

      // Diagonal daylight cast
      ctx.fillStyle = 'rgba(255,248,232,0.12)';
      ctx.beginPath();
      ctx.moveTo(winX, 0);
      ctx.lineTo(W * 0.45, wallY);
      ctx.lineTo(W * 0.72, wallY);
      ctx.lineTo(winX, H * 0.45);
      ctx.closePath();
      ctx.fill();

      // Polished concrete floor
      const floorGrad = ctx.createLinearGradient(0, wallY, 0, H);
      floorGrad.addColorStop(0, '#787774');
      floorGrad.addColorStop(1, '#585754');
      ctx.fillStyle = floorGrad;
      ctx.fillRect(0, wallY, W, H - wallY);

      // Cognac leather loft bench (200 cm wide)
      const pxPerCm = W / 420;
      const benchW = 200 * pxPerCm;
      const benchX = W * 0.44 - benchW / 2;
      const benchBottom = wallY + 72;
      const benchH = 52 * pxPerCm;
      const benchTop = benchBottom - benchH;

      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath();
      ctx.ellipse(W * 0.44, benchBottom + 4, benchW * 0.5, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#262626';
      ctx.fillRect(benchX + 24, benchTop + benchH * 0.55, 10, benchH * 0.45);
      ctx.fillRect(benchX + benchW - 34, benchTop + benchH * 0.55, 10, benchH * 0.45);
      ctx.fillStyle = '#8f5232';
      this.roundRect(ctx, benchX, benchTop, benchW, benchH * 0.58, 12);
      ctx.fill();
    } else if (preset === 'office') {
      // Architectural wainscoting / dado rail
      const dadoY = Math.round(H * 0.62);
      ctx.fillStyle = 'rgba(0,0,0,0.04)';
      ctx.fillRect(0, dadoY, W, wallY - dadoY);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(0, dadoY, W, 3);
      ctx.fillStyle = 'rgba(0,0,0,0.08)';
      ctx.fillRect(0, dadoY + 3, W, 2);

      // Floor
      const floorGrad = ctx.createLinearGradient(0, wallY, 0, H);
      floorGrad.addColorStop(0, '#8d7a66');
      floorGrad.addColorStop(1, '#6c5a48');
      ctx.fillStyle = floorGrad;
      ctx.fillRect(0, wallY, W, H - wallY);

      // Mid-century walnut desk (180 cm wide)
      const pxPerCm = W / 320;
      const deskW = 180 * pxPerCm;
      const deskX = (W - deskW) / 2;
      const deskTopY = wallY - 120;
      const deskBottomY = wallY + 70;

      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.ellipse(W / 2, deskBottomY + 4, deskW * 0.48, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      // Desk legs
      ctx.fillStyle = '#473324';
      ctx.fillRect(deskX + 26, deskTopY + 18, 14, deskBottomY - deskTopY - 18);
      ctx.fillRect(deskX + deskW - 40, deskTopY + 18, 14, deskBottomY - deskTopY - 18);
      // Desk tabletop
      ctx.fillStyle = '#684a34';
      this.roundRect(ctx, deskX, deskTopY, deskW, 24, 4);
      ctx.fill();

      // Desk objects (minimalist lamp & books)
      ctx.fillStyle = '#2d3136';
      ctx.fillRect(deskX + 54, deskTopY - 64, 5, 64);
      ctx.beginPath();
      ctx.arc(deskX + 68, deskTopY - 64, 22, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = '#d8d0c5';
      ctx.fillRect(deskX + deskW - 126, deskTopY - 16, 72, 16);
      ctx.fillStyle = '#3d5149';
      ctx.fillRect(deskX + deskW - 118, deskTopY - 30, 58, 14);
    } else {
      // Minimalist White-Cube Gallery Wall
      ctx.fillStyle = 'rgba(0,0,0,0.06)';
      ctx.fillRect(0, wallY - 2, W, 2);

      const floorGrad = ctx.createLinearGradient(0, wallY, 0, H);
      floorGrad.addColorStop(0, '#dcd9d2');
      floorGrad.addColorStop(1, '#c5c1b8');
      ctx.fillStyle = floorGrad;
      ctx.fillRect(0, wallY, W, H - wallY);

      // Museum viewing bench (160 cm wide)
      const pxPerCm = W / 400;
      const benchW = 160 * pxPerCm;
      const benchX = (W - benchW) / 2;
      const benchBottom = wallY + 72;
      const benchH = 44 * pxPerCm;
      const benchTop = benchBottom - benchH;

      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath();
      ctx.ellipse(W / 2, benchBottom + 4, benchW * 0.5, 12, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#2a2a2a';
      ctx.fillRect(benchX + 34, benchTop + 26, 12, benchBottom - benchTop - 26);
      ctx.fillRect(benchX + benchW - 46, benchTop + 26, 12, benchBottom - benchTop - 26);
      ctx.fillStyle = '#cbb79c';
      this.roundRect(ctx, benchX, benchTop, benchW, 28, 4);
      ctx.fill();
    }
  }

  private drawFramedArtwork(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    metrics: ArtworkPixelMetrics,
  ): void {
    const { outerWidthPx, outerHeightPx, frameWidthPx, matWidthPx, artWidthPx, artHeightPx } = metrics;
    const ox = cx - outerWidthPx / 2;
    const oy = cy - outerHeightPx / 2;

    // Directional wall drop shadow + tight contact shadow
    if (this.state.shadowIntensity > 0.01) {
      const alpha = this.state.shadowIntensity;
      ctx.save();
      ctx.shadowColor = `rgba(12, 10, 8, ${(0.34 * alpha).toFixed(3)})`;
      ctx.shadowBlur = Math.max(12, Math.round(outerWidthPx * 0.055));
      ctx.shadowOffsetX = Math.max(4, Math.round(outerWidthPx * 0.014));
      ctx.shadowOffsetY = Math.max(8, Math.round(outerHeightPx * 0.028));
      ctx.fillStyle = '#111111';
      ctx.fillRect(ox, oy, outerWidthPx, outerHeightPx);
      ctx.restore();
    }

    const frame = this.placement.frame;
    if (frame && frameWidthPx > 0) {
      const frameColor = frame.materialConfig.albedoColor || '#262320';
      ctx.fillStyle = frameColor;
      ctx.fillRect(ox, oy, outerWidthPx, outerHeightPx);

      // Subtle bevel highlight on top/left and shade on bottom/right
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = Math.max(1, frameWidthPx * 0.14);
      ctx.strokeRect(ox + 1, oy + 1, outerWidthPx - 2, outerHeightPx - 2);

      // Shadow-gap inner dark recess if shadow_gap profile
      if (frame.profileShape === 'shadow_gap') {
        ctx.fillStyle = '#141414';
        ctx.fillRect(
          ox + frameWidthPx * 0.72,
          oy + frameWidthPx * 0.72,
          outerWidthPx - frameWidthPx * 1.44,
          outerHeightPx - frameWidthPx * 1.44,
        );
      }

      // Matboard
      if (matWidthPx > 0.5) {
        const mx = ox + frameWidthPx;
        const my = oy + frameWidthPx;
        const mw = outerWidthPx - frameWidthPx * 2;
        const mh = outerHeightPx - frameWidthPx * 2;
        ctx.fillStyle = frame.matboardColor || '#f7f5f0';
        ctx.fillRect(mx, my, mw, mh);

        // Subtle inner matboard bevel shadow
        ctx.strokeStyle = 'rgba(0,0,0,0.18)';
        ctx.lineWidth = 1;
        ctx.strokeRect(
          cx - artWidthPx / 2 - 0.5,
          cy - artHeightPx / 2 - 0.5,
          artWidthPx + 1,
          artHeightPx + 1,
        );
      }
    }

    // Artwork image (or procedural demo palette fallback)
    const ax = cx - artWidthPx / 2;
    const ay = cy - artHeightPx / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ax, ay, artWidthPx, artHeightPx);
    ctx.clip();

    if (this.artworkImage && this.artworkImage.complete && this.artworkImage.naturalWidth > 0) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.artworkImage, ax, ay, artWidthPx, artHeightPx);
    } else {
      const [c1, c2, c3] = this.placement.artwork.demoPalette ?? ['#2c3e50', '#c0392b', '#f39c12'];
      const grad = ctx.createLinearGradient(ax, ay, ax + artWidthPx, ay + artHeightPx);
      grad.addColorStop(0, c1);
      grad.addColorStop(0.55, c2);
      grad.addColorStop(1, c3);
      ctx.fillStyle = grad;
      ctx.fillRect(ax, ay, artWidthPx, artHeightPx);

      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.arc(ax + artWidthPx * 0.36, ay + artHeightPx * 0.42, Math.min(artWidthPx, artHeightPx) * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle glass sheen when frame hasGlass
    if (frame?.hasGlass) {
      const sheen = ctx.createLinearGradient(ax, ay, ax + artWidthPx * 0.85, ay + artHeightPx * 0.85);
      sheen.addColorStop(0, 'rgba(255,255,255,0.11)');
      sheen.addColorStop(0.45, 'rgba(255,255,255,0.02)');
      sheen.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(ax, ay, artWidthPx, artHeightPx);
    }

    ctx.restore();
  }

  private drawDimensionOverlay(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    metrics: ArtworkPixelMetrics,
  ): void {
    const { outerWidthPx, outerHeightPx } = metrics;
    const x0 = cx - outerWidthPx / 2;
    const x1 = cx + outerWidthPx / 2;
    const y0 = cy - outerHeightPx / 2;
    const y1 = cy + outerHeightPx / 2;
    const pad = 16;

    ctx.save();
    ctx.strokeStyle = 'rgba(24, 24, 24, 0.55)';
    ctx.fillStyle = 'rgba(24, 24, 24, 0.82)';
    ctx.lineWidth = 1.5;
    ctx.font = '600 18px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    // Horizontal width line below artwork
    const lineY = y1 + pad;
    ctx.beginPath();
    ctx.moveTo(x0, lineY - 5);
    ctx.lineTo(x0, lineY + 5);
    ctx.moveTo(x0, lineY);
    ctx.lineTo(x1, lineY);
    ctx.moveTo(x1, lineY - 5);
    ctx.lineTo(x1, lineY + 5);
    ctx.stroke();

    const widthLabel = `${this.placement.artwork.widthCm} cm`;
    this.drawPillLabel(ctx, cx, lineY + 18, widthLabel);

    // Vertical height line to the right of artwork
    const lineX = x1 + pad;
    ctx.beginPath();
    ctx.moveTo(lineX - 5, y0);
    ctx.lineTo(lineX + 5, y0);
    ctx.moveTo(lineX, y0);
    ctx.lineTo(lineX, y1);
    ctx.moveTo(lineX - 5, y1);
    ctx.lineTo(lineX + 5, y1);
    ctx.stroke();

    const heightLabel = `${this.placement.artwork.heightCm} cm`;
    this.drawPillLabel(ctx, lineX + 44, cy, heightLabel);
    ctx.restore();
  }

  private drawPillLabel(ctx: CanvasRenderingContext2D, cx: number, cy: number, text: string): void {
    const textW = ctx.measureText(text).width;
    const padX = 10;
    const h = 26;
    const w = textW + padX * 2;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    this.roundRect(ctx, cx - w / 2, cy - h / 2, w, h, 13);
    ctx.fill();
    ctx.fillStyle = '#1a1a1a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy + 0.5);
  }

  private drawMarketingCaption(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const barH = 58;
    ctx.save();
    ctx.fillStyle = 'rgba(18, 18, 18, 0.78)';
    ctx.fillRect(0, H - barH, W, barH);

    const { artwork, artist } = this.placement;
    const parts = [
      artwork.title,
      artist?.name ?? null,
      `${artwork.widthCm} × ${artwork.heightCm}${artwork.kind === 'sculpture' ? ` × ${artwork.depthCm}` : ''} cm`,
    ].filter(Boolean);

    ctx.fillStyle = '#f8f7f4';
    ctx.font = '500 22px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(parts.join('  ·  '), 28, H - barH / 2);
    ctx.restore();
  }

  private drawCalibrationOverlay(ctx: CanvasRenderingContext2D): void {
    const pts = this.calibration.points;
    ctx.save();
    ctx.strokeStyle = '#f59e0b';
    ctx.fillStyle = '#f59e0b';
    ctx.lineWidth = 4;

    if (pts.length === 2) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[1].x, pts[1].y);
      ctx.stroke();
    }

    for (const p of pts) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.restore();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }
}
