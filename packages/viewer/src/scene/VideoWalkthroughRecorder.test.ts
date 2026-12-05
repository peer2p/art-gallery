import { describe, expect, it } from 'vitest';
import {
  computeCoverCropRect,
  selectSupportedVideoMimeType,
  VIDEO_ASPECT_PRESETS,
} from './VideoWalkthroughRecorder.js';

describe('VideoWalkthroughRecorder helpers', () => {
  it('defines 16:9, 9:16, and 1:1 social clip presets', () => {
    expect(VIDEO_ASPECT_PRESETS['16:9']).toEqual({ width: 1280, height: 720 });
    expect(VIDEO_ASPECT_PRESETS['9:16']).toEqual({ width: 720, height: 1280 });
    expect(VIDEO_ASPECT_PRESETS['1:1']).toEqual({ width: 1080, height: 1080 });
  });

  it('computes center-crop rectangles accurately', () => {
    // 16:9 source cropped to 1:1 square
    const crop = computeCoverCropRect(1600, 900, 1080, 1080);
    expect(crop.sw).toBeCloseTo(900);
    expect(crop.sh).toBeCloseTo(900);
    expect(crop.sx).toBeCloseTo(350);
    expect(crop.sy).toBe(0);
  });

  it('selects best supported mime type with fallback', () => {
    const mp4 = selectSupportedVideoMimeType((m) => m.startsWith('video/mp4'));
    expect(mp4.extension).toBe('mp4');

    const webm = selectSupportedVideoMimeType((m) => m === 'video/webm;codecs=vp9');
    expect(webm.mimeType).toBe('video/webm;codecs=vp9');
    expect(webm.extension).toBe('webm');
  });
});
