// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { AmbientAudioPlayer } from './AmbientAudioPlayer.js';

function createMockAudio(playImpl?: () => Promise<void>) {
  const listeners = new Map<string, Set<() => void>>();
  let paused = true;
  let src = '';

  const mock = {
    preload: '',
    volume: 1,
    currentTime: 0,
    get paused() {
      return paused;
    },
    get src() {
      return src;
    },
    set src(value: string) {
      src = value;
    },
    play: vi.fn(() => {
      if (playImpl) {
        return playImpl().then(() => {
          paused = false;
        });
      }
      paused = false;
      return Promise.resolve();
    }),
    pause: vi.fn(() => {
      paused = true;
    }),
    removeAttribute: vi.fn((attr: string) => {
      if (attr === 'src') src = '';
    }),
    addEventListener: vi.fn((event: string, fn: () => void) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(fn);
    }),
    removeEventListener: vi.fn((event: string, fn: () => void) => {
      listeners.get(event)?.delete(fn);
    }),
    emit(event: string) {
      for (const fn of listeners.get(event) ?? []) {
        fn();
      }
    },
  };

  return mock;
}

describe('@art-gallery/viewer AmbientAudioPlayer', () => {
  it('loops across multiple tracks in order when tracks end', async () => {
    const audio = createMockAudio();
    const player = new AmbientAudioPlayer({
      tracks: [
        { assetId: 'a1', title: 'Track 1', url: '/api/assets/a1/file' },
        { assetId: 'a2', title: 'Track 2', url: '/api/assets/a2/file' },
      ],
      initialVolume: 0.4,
      apiBase: 'https://gallery.example',
      createAudio: () => audio as unknown as HTMLAudioElement,
    });

    expect(audio.src).toBe('https://gallery.example/api/assets/a1/file');
    expect(audio.volume).toBe(0.4);

    player.start();
    await Promise.resolve();
    expect(audio.play).toHaveBeenCalledTimes(1);
    expect(player.getState().currentTrackIndex).toBe(0);

    // Track 1 ends -> advances to Track 2
    audio.emit('ended');
    await Promise.resolve();
    expect(audio.src).toBe('https://gallery.example/api/assets/a2/file');
    expect(player.getState().currentTrackIndex).toBe(1);
    expect(audio.play).toHaveBeenCalledTimes(2);

    // Track 2 ends -> loops back to Track 1
    audio.emit('ended');
    await Promise.resolve();
    expect(audio.src).toBe('https://gallery.example/api/assets/a1/file');
    expect(player.getState().currentTrackIndex).toBe(0);
    expect(audio.play).toHaveBeenCalledTimes(3);

    player.dispose();
  });

  it('restarts single-track playlist from currentTime 0 when ended', async () => {
    const audio = createMockAudio();
    const player = new AmbientAudioPlayer({
      tracks: [{ assetId: 'a1', title: 'Solo', url: '/api/assets/a1/file' }],
      initialVolume: 0.5,
      createAudio: () => audio as unknown as HTMLAudioElement,
    });

    player.start();
    await Promise.resolve();
    audio.currentTime = 42;

    audio.emit('ended');
    await Promise.resolve();
    expect(audio.currentTime).toBe(0);
    expect(audio.play).toHaveBeenCalledTimes(2);

    player.dispose();
  });

  it('pauses playback when volume is set to 0 and resumes when raised above 0', async () => {
    const audio = createMockAudio();
    const player = new AmbientAudioPlayer({
      tracks: [{ assetId: 'a1', title: 'Loop', url: '/api/assets/a1/file' }],
      initialVolume: 0.5,
      createAudio: () => audio as unknown as HTMLAudioElement,
    });

    player.start();
    await Promise.resolve();
    expect(player.getState().isPlaying).toBe(true);

    // Volume 0 => pause playing
    player.setVolume(0);
    expect(audio.volume).toBe(0);
    expect(audio.pause).toHaveBeenCalledTimes(1);
    expect(player.getState().isPlaying).toBe(false);

    // Raise volume above 0 => resume playing
    player.setVolume(0.75);
    await Promise.resolve();
    expect(audio.volume).toBe(0.75);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(player.getState().isPlaying).toBe(true);

    // Toggle mute pauses and restores previous volume
    player.toggleMute();
    expect(audio.volume).toBe(0);
    expect(audio.pause).toHaveBeenCalledTimes(2);

    player.toggleMute();
    await Promise.resolve();
    expect(audio.volume).toBe(0.75);
    expect(audio.play).toHaveBeenCalledTimes(3);

    player.dispose();
  });

  it('retries playback on first user gesture if browser blocks autoplay', async () => {
    let blocked = true;
    const audio = createMockAudio(() =>
      blocked ? Promise.reject(new Error('NotAllowedError')) : Promise.resolve(),
    );

    const player = new AmbientAudioPlayer({
      tracks: [{ assetId: 'a1', title: 'Loop', url: '/api/assets/a1/file' }],
      initialVolume: 0.35,
      createAudio: () => audio as unknown as HTMLAudioElement,
    });

    player.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(player.getState().isPlaying).toBe(false);

    blocked = false;
    window.dispatchEvent(new Event('pointerdown'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(player.getState().isPlaying).toBe(true);

    player.dispose();
  });

  it('ducks and restores ambient volume when audio guide plays', () => {
    const audio = createMockAudio();
    const player = new AmbientAudioPlayer({
      tracks: [{ assetId: 'a1', title: 'Ambient', url: '/api/assets/a1/file' }],
      initialVolume: 0.5,
      createAudio: () => audio as unknown as HTMLAudioElement,
    });

    expect(audio.volume).toBeCloseTo(0.5);
    player.setDucked(true);
    expect(audio.volume).toBeCloseTo(0.1);
    player.setDucked(false);
    expect(audio.volume).toBeCloseTo(0.5);

    player.dispose();
  });
});
