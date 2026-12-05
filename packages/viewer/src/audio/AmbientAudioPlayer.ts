export interface AmbientAudioTrackSource {
  assetId: string;
  title: string;
  url: string;
}

export interface AmbientAudioState {
  volume: number;
  isPlaying: boolean;
  currentTrackIndex: number;
}

export interface AmbientAudioPlayerOptions {
  tracks: AmbientAudioTrackSource[];
  initialVolume?: number;
  apiBase?: string;
  onStateChange?: (state: AmbientAudioState) => void;
  createAudio?: () => HTMLAudioElement;
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0.35;
  return Math.max(0, Math.min(1, value));
}

function resolveTrackUrl(url: string, apiBase: string): string {
  if (!apiBase || /^https?:\/\//i.test(url)) return url;
  return `${apiBase.replace(/\/+$/, '')}${url.startsWith('/') ? url : `/${url}`}`;
}

export class AmbientAudioPlayer {
  private readonly tracks: AmbientAudioTrackSource[];
  private readonly apiBase: string;
  private readonly audio: HTMLAudioElement;
  private readonly onStateChange?: (state: AmbientAudioState) => void;

  private currentIndex = 0;
  private volume: number;
  private lastNonZeroVolume: number;
  private ducked = false;
  private isPlaying = false;
  private consecutiveErrors = 0;
  private disposed = false;
  private waitingForGesture = false;

  private readonly handleEnded: () => void;
  private readonly handleError: () => void;
  private readonly handlePlaying: () => void;
  private readonly handlePause: () => void;
  private readonly handleUserGesture: () => void;

  constructor(options: AmbientAudioPlayerOptions) {
    this.tracks = options.tracks;
    this.apiBase = options.apiBase ?? '';
    this.onStateChange = options.onStateChange;
    this.volume = clampVolume(options.initialVolume ?? 0.35);
    this.lastNonZeroVolume = this.volume > 0 ? this.volume : 0.35;

    this.audio = options.createAudio ? options.createAudio() : new Audio();
    this.audio.preload = 'auto';
    this.audio.volume = this.volume;

    this.handleEnded = () => {
      if (this.disposed || this.tracks.length === 0) return;
      this.consecutiveErrors = 0;
      this.advanceTrack(true);
    };

    this.handleError = () => {
      if (this.disposed || this.tracks.length === 0) return;
      this.consecutiveErrors += 1;
      if (this.consecutiveErrors >= this.tracks.length) {
        this.isPlaying = false;
        this.emitState();
        return;
      }
      this.advanceTrack(this.volume > 0);
    };

    this.handlePlaying = () => {
      if (this.disposed) return;
      this.consecutiveErrors = 0;
      this.isPlaying = true;
      this.removeGestureListeners();
      this.emitState();
    };

    this.handlePause = () => {
      if (this.disposed) return;
      this.isPlaying = false;
      this.emitState();
    };

    this.handleUserGesture = () => {
      this.removeGestureListeners();
      if (!this.disposed && this.volume > 0 && !this.isPlaying) {
        this.attemptPlay();
      }
    };

    this.audio.addEventListener('ended', this.handleEnded);
    this.audio.addEventListener('error', this.handleError);
    this.audio.addEventListener('playing', this.handlePlaying);
    this.audio.addEventListener('pause', this.handlePause);

    if (this.tracks.length > 0) {
      this.audio.src = resolveTrackUrl(this.tracks[0].url, this.apiBase);
    }
  }

  getState(): AmbientAudioState {
    return {
      volume: this.volume,
      isPlaying: this.isPlaying,
      currentTrackIndex: this.currentIndex,
    };
  }

  start(): void {
    if (this.disposed || this.tracks.length === 0) return;
    if (this.volume <= 0) {
      this.audio.pause();
      this.isPlaying = false;
      this.emitState();
      return;
    }
    this.attemptPlay();
  }

  setVolume(nextVolume: number): void {
    if (this.disposed) return;
    const clamped = clampVolume(nextVolume);
    this.volume = clamped;
    this.audio.volume = this.ducked ? clamped * 0.2 : clamped;

    if (clamped === 0) {
      this.removeGestureListeners();
      this.audio.pause();
      this.isPlaying = false;
      this.emitState();
      return;
    }

    this.lastNonZeroVolume = clamped;
    if (this.tracks.length > 0 && this.audio.paused) {
      this.attemptPlay();
    } else {
      this.emitState();
    }
  }

  setDucked(ducked: boolean): void {
    if (this.disposed || this.ducked === ducked) return;
    this.ducked = ducked;
    this.audio.volume = ducked ? this.volume * 0.2 : this.volume;
  }

  toggleMute(): void {
    if (this.volume > 0) {
      this.setVolume(0);
    } else {
      this.setVolume(this.lastNonZeroVolume > 0 ? this.lastNonZeroVolume : 0.35);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.removeGestureListeners();
    this.audio.removeEventListener('ended', this.handleEnded);
    this.audio.removeEventListener('error', this.handleError);
    this.audio.removeEventListener('playing', this.handlePlaying);
    this.audio.removeEventListener('pause', this.handlePause);
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.isPlaying = false;
  }

  private advanceTrack(shouldPlay: boolean): void {
    if (this.tracks.length === 0) return;
    this.currentIndex = (this.currentIndex + 1) % this.tracks.length;
    if (this.tracks.length === 1) {
      this.audio.currentTime = 0;
    } else {
      this.audio.src = resolveTrackUrl(this.tracks[this.currentIndex].url, this.apiBase);
    }
    if (shouldPlay && this.volume > 0) {
      this.attemptPlay();
    } else {
      this.emitState();
    }
  }

  private attemptPlay(): void {
    if (this.disposed || this.volume <= 0 || this.tracks.length === 0) return;
    try {
      const result = this.audio.play();
      if (result && typeof result.then === 'function') {
        void result
          .then(() => {
            if (!this.disposed && this.volume > 0) {
              this.isPlaying = true;
              this.removeGestureListeners();
              this.emitState();
            }
          })
          .catch(() => {
            if (!this.disposed && this.volume > 0) {
              this.isPlaying = false;
              this.attachGestureListeners();
              this.emitState();
            }
          });
      } else {
        this.isPlaying = true;
        this.emitState();
      }
    } catch {
      this.isPlaying = false;
      this.attachGestureListeners();
      this.emitState();
    }
  }

  private attachGestureListeners(): void {
    if (this.waitingForGesture || typeof window === 'undefined') return;
    this.waitingForGesture = true;
    window.addEventListener('pointerdown', this.handleUserGesture, { passive: true });
    window.addEventListener('keydown', this.handleUserGesture, { passive: true });
    window.addEventListener('touchstart', this.handleUserGesture, { passive: true });
  }

  private removeGestureListeners(): void {
    if (!this.waitingForGesture || typeof window === 'undefined') return;
    this.waitingForGesture = false;
    window.removeEventListener('pointerdown', this.handleUserGesture);
    window.removeEventListener('keydown', this.handleUserGesture);
    window.removeEventListener('touchstart', this.handleUserGesture);
  }

  private emitState(): void {
    this.onStateChange?.(this.getState());
  }
}
