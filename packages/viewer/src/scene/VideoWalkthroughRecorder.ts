export type VideoAspectPreset = '16:9' | '9:16' | '1:1';

export interface VideoAspectDimensions {
  width: number;
  height: number;
}

export const VIDEO_ASPECT_PRESETS: Record<VideoAspectPreset, VideoAspectDimensions> = {
  '16:9': { width: 1280, height: 720 },
  '9:16': { width: 720, height: 1280 },
  '1:1': { width: 1080, height: 1080 },
};

export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export function computeCoverCropRect(srcW: number, srcH: number, dstW: number, dstH: number): CropRect {
  if (srcW <= 0 || srcH <= 0 || dstW <= 0 || dstH <= 0) {
    return { sx: 0, sy: 0, sw: Math.max(1, srcW), sh: Math.max(1, srcH) };
  }
  const srcRatio = srcW / srcH;
  const dstRatio = dstW / dstH;

  if (srcRatio > dstRatio) {
    const sw = srcH * dstRatio;
    return { sx: (srcW - sw) / 2, sy: 0, sw, sh: srcH };
  }
  const sh = srcW / dstRatio;
  return { sx: 0, sy: (srcH - sh) / 2, sw: srcW, sh };
}

export function selectSupportedVideoMimeType(
  isTypeSupported?: (mime: string) => boolean,
): { mimeType: string; extension: 'mp4' | 'webm' } {
  const check =
    isTypeSupported ??
    ((mime: string) =>
      typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
        ? MediaRecorder.isTypeSupported(mime)
        : false);

  const candidates: Array<{ mimeType: string; extension: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' },
    { mimeType: 'video/mp4', extension: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
  ];

  for (const c of candidates) {
    if (check(c.mimeType)) return c;
  }
  return { mimeType: 'video/webm', extension: 'webm' };
}

export interface VideoWalkthroughRecorderOptions {
  sourceCanvas: HTMLCanvasElement;
  aspect: VideoAspectPreset;
  titleOverlay?: string;
  subtitleOverlay?: string;
  fps?: number;
  /**
   * Optional hook invoked synchronously right after each WebGL frame renders
   * (e.g. Babylon `scene.onAfterRenderObservable`). Enables recording with
   * `preserveDrawingBuffer: false` for tear-free DXGI Flip-Model presentation.
   */
  subscribeAfterRender?: (onFrame: () => void) => () => void;
}

export interface RecordedClipResult {
  blob: Blob;
  mimeType: string;
  extension: 'mp4' | 'webm';
}

export class VideoWalkthroughRecorder {
  private readonly compositeCanvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly dims: VideoAspectDimensions;
  private readonly fps: number;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private rafId: number | null = null;
  private unsubscribeAfterRender: (() => void) | null = null;
  private active = false;
  private selectedFormat = selectSupportedVideoMimeType();

  constructor(private readonly options: VideoWalkthroughRecorderOptions) {
    this.dims = VIDEO_ASPECT_PRESETS[options.aspect] ?? VIDEO_ASPECT_PRESETS['16:9'];
    this.fps = Math.max(15, Math.min(60, options.fps ?? 30));
    this.compositeCanvas = document.createElement('canvas');
    this.compositeCanvas.width = this.dims.width;
    this.compositeCanvas.height = this.dims.height;
    this.ctx = this.compositeCanvas.getContext('2d');
  }

  public isRecording(): boolean {
    return this.active;
  }

  public start(): void {
    if (this.active) return;
    if (typeof MediaRecorder === 'undefined' || typeof this.compositeCanvas.captureStream !== 'function') {
      throw new Error('Video recording is not supported in this browser');
    }

    this.selectedFormat = selectSupportedVideoMimeType();
    this.chunks = [];
    this.active = true;

    const drawFrame = () => {
      if (!this.active) return;
      if (this.ctx) {
        const src = this.options.sourceCanvas;
        const crop = computeCoverCropRect(src.width, src.height, this.dims.width, this.dims.height);
        this.ctx.drawImage(src, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, this.dims.width, this.dims.height);

        if (this.options.titleOverlay) {
          const pad = Math.round(this.dims.width * 0.04);
          const barH = Math.round(this.dims.height * 0.14);
          const grad = this.ctx.createLinearGradient(0, this.dims.height - barH * 1.4, 0, this.dims.height);
          grad.addColorStop(0, 'rgba(0,0,0,0)');
          grad.addColorStop(1, 'rgba(0,0,0,0.68)');
          this.ctx.fillStyle = grad;
          this.ctx.fillRect(0, this.dims.height - barH * 1.4, this.dims.width, barH * 1.4);

          this.ctx.fillStyle = '#ffffff';
          this.ctx.font = `600 ${Math.round(this.dims.width * 0.032)}px Georgia, serif`;
          this.ctx.fillText(this.options.titleOverlay, pad, this.dims.height - pad - (this.options.subtitleOverlay ? 28 : 4));

          if (this.options.subtitleOverlay) {
            this.ctx.fillStyle = 'rgba(255,255,255,0.82)';
            this.ctx.font = `400 ${Math.round(this.dims.width * 0.018)}px system-ui, sans-serif`;
            this.ctx.fillText(this.options.subtitleOverlay, pad, this.dims.height - pad);
          }
        }
      }
    };

    if (this.options.subscribeAfterRender) {
      this.unsubscribeAfterRender = this.options.subscribeAfterRender(drawFrame);
    } else {
      const tick = () => {
        if (!this.active) return;
        drawFrame();
        this.rafId = requestAnimationFrame(tick);
      };
      tick();
    }

    const stream = this.compositeCanvas.captureStream(this.fps);
    this.recorder = new MediaRecorder(stream, {
      mimeType: this.selectedFormat.mimeType,
      videoBitsPerSecond: 4_500_000,
    });
    this.recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
    };
    this.recorder.start(250);
  }

  public stop(): Promise<RecordedClipResult> {
    return new Promise((resolve) => {
      this.active = false;
      if (this.unsubscribeAfterRender) {
        this.unsubscribeAfterRender();
        this.unsubscribeAfterRender = null;
      }
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      const rec = this.recorder;
      if (!rec || rec.state === 'inactive') {
        const blob = new Blob(this.chunks, { type: this.selectedFormat.mimeType });
        resolve({ blob, ...this.selectedFormat });
        return;
      }
      rec.onstop = () => {
        const blob = new Blob(this.chunks, { type: this.selectedFormat.mimeType });
        this.recorder = null;
        resolve({ blob, ...this.selectedFormat });
      };
      rec.stop();
    });
  }
}
