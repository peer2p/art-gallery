// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createTranslator } from '@art-gallery/shared';
import {
  bindAudioPlaylistFieldset,
  extractAudioPlaylistFromFormData,
  isSupportedAudioFile,
  renderAudioPlaylistFieldset,
} from './audioPlaylist.js';

describe('@art-gallery/backoffice audioPlaylist', () => {
  const t = createTranslator('en');

  it('accepts .mp3 and .ogg files and rejects unsupported formats', () => {
    expect(isSupportedAudioFile({ name: 'ambient.mp3', type: 'audio/mpeg' })).toBe(true);
    expect(isSupportedAudioFile({ name: 'ambient.OGG', type: '' })).toBe(true);
    expect(isSupportedAudioFile({ name: 'stream', type: 'audio/ogg; codecs=opus' })).toBe(true);
    expect(isSupportedAudioFile({ name: 'clip.wav', type: 'audio/wav' })).toBe(false);
    expect(isSupportedAudioFile({ name: 'poster.png', type: 'image/png' })).toBe(false);
  });

  it('renders playlist, updates volume display, reorders, removes, and extracts form data', () => {
    const form = document.createElement('form');
    form.innerHTML = renderAudioPlaylistFieldset(
      [
        { assetId: '11111111-1111-4111-8111-111111111111', title: 'First Track' },
        { assetId: '22222222-2222-4222-8222-222222222222', title: 'Second Track' },
      ],
      0.4,
      t,
    );
    document.body.appendChild(form);

    bindAudioPlaylistFieldset(form, {
      t,
      uploadAudio: vi.fn(),
    });

    const slider = form.querySelector<HTMLInputElement>('[data-audio-volume-slider]')!;
    const valueEl = form.querySelector<HTMLElement>('[data-audio-volume-value]')!;
    expect(valueEl.textContent).toBe('40%');

    slider.value = '75';
    slider.dispatchEvent(new Event('input'));
    expect(valueEl.textContent).toBe('75%');

    // Move second track up so order becomes [Second Track, First Track]
    const moveUpButtons = form.querySelectorAll<HTMLButtonElement>('[data-audio-move-up]');
    expect(moveUpButtons[0].disabled).toBe(true);
    expect(moveUpButtons[1].disabled).toBe(false);
    moveUpButtons[1].click();

    const extracted = extractAudioPlaylistFromFormData(new FormData(form));
    expect(extracted.ambientAudioVolume).toBe(0.75);
    expect(extracted.ambientAudioPlaylist).toEqual([
      { assetId: '22222222-2222-4222-8222-222222222222', title: 'Second Track' },
      { assetId: '11111111-1111-4111-8111-111111111111', title: 'First Track' },
    ]);

    // Remove first track in current order
    form.querySelector<HTMLButtonElement>('[data-audio-remove]')!.click();
    const afterRemove = extractAudioPlaylistFromFormData(new FormData(form));
    expect(afterRemove.ambientAudioPlaylist).toEqual([
      { assetId: '11111111-1111-4111-8111-111111111111', title: 'First Track' },
    ]);

    form.remove();
  });

  it('uploads valid audio files and shows an error for invalid formats', async () => {
    const form = document.createElement('form');
    form.innerHTML = renderAudioPlaylistFieldset([], 0.35, t);
    document.body.appendChild(form);

    const uploadAudio = vi.fn().mockResolvedValue({
      id: '33333333-3333-4333-8333-333333333333',
      url: '/api/assets/33333333-3333-4333-8333-333333333333/file',
    });

    bindAudioPlaylistFieldset(form, { t, uploadAudio });

    const input = form.querySelector<HTMLInputElement>('[data-audio-upload-input]')!;
    const errorEl = form.querySelector<HTMLElement>('[data-audio-upload-error]')!;
    const emptyEl = form.querySelector<HTMLElement>('[data-audio-playlist-empty]')!;
    expect(emptyEl.hidden).toBe(false);

    // Trigger change with one invalid (.wav) and one valid (.mp3) file
    const badFile = new File(['bad'], 'voice.wav', { type: 'audio/wav' });
    const goodFile = new File(['mp3data'], 'Evening Jazz.mp3', { type: 'audio/mpeg' });
    Object.defineProperty(input, 'files', {
      value: [badFile, goodFile],
      configurable: true,
    });
    input.dispatchEvent(new Event('change'));

    // Wait for async upload promise to settle
    await vi.waitFor(() => {
      expect(uploadAudio).toHaveBeenCalledTimes(1);
      expect(form.querySelectorAll('[data-audio-track-row]')).toHaveLength(1);
    });

    expect(uploadAudio).toHaveBeenCalledWith(goodFile, 'Evening Jazz');
    expect(errorEl.hidden).toBe(false);
    expect(emptyEl.hidden).toBe(true);

    const extracted = extractAudioPlaylistFromFormData(new FormData(form));
    expect(extracted.ambientAudioPlaylist).toEqual([
      { assetId: '33333333-3333-4333-8333-333333333333', title: 'Evening Jazz' },
    ]);

    form.remove();
  });
});
