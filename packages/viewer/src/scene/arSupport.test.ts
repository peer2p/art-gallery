import { describe, expect, it, vi } from 'vitest';
import {
  buildAndroidSceneViewerUrl,
  buildArtworkArDeepLink,
  detectArCapabilities,
  isAndroidDevice,
  isArSupported,
  isIosQuickLookSupported,
} from './arSupport.js';

describe('arSupport', () => {
  it('returns false when navigator.xr is missing', async () => {
    expect(await isArSupported(undefined)).toBe(false);
    expect(await isArSupported({})).toBe(false);
  });

  it('detects WebXR immersive-ar support', async () => {
    const isSessionSupported = vi.fn().mockResolvedValue(true);
    expect(await isArSupported({ isSessionSupported })).toBe(true);
    expect(isSessionSupported).toHaveBeenCalledWith('immersive-ar');
  });

  it('returns false when isSessionSupported throws', async () => {
    const isSessionSupported = vi.fn().mockRejectedValue(new Error('denied'));
    expect(await isArSupported({ isSessionSupported })).toBe(false);
  });

  it('detects iOS Quick Look via anchor relList.supports("ar") or iOS user agent', () => {
    const mockDoc = {
      createElement: () => ({
        relList: { supports: (token: string) => token === 'ar' },
      }),
    } as unknown as Pick<Document, 'createElement'>;
    expect(isIosQuickLookSupported(mockDoc, undefined)).toBe(true);

    expect(
      isIosQuickLookSupported(undefined, {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
        maxTouchPoints: 5,
        platform: 'iPhone',
      }),
    ).toBe(true);

    expect(
      isIosQuickLookSupported(undefined, {
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        maxTouchPoints: 5,
        platform: 'MacIntel',
      }),
    ).toBe(true);

    expect(
      isIosQuickLookSupported(undefined, {
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
        maxTouchPoints: 0,
        platform: 'Win32',
      }),
    ).toBe(false);
  });

  it('detects Android devices via userAgent', () => {
    expect(isAndroidDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)' })).toBe(true);
    expect(isAndroidDevice({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)' })).toBe(false);
  });

  it('aggregates capabilities in detectArCapabilities', async () => {
    const caps = await detectArCapabilities({
      xr: { isSessionSupported: async () => true },
      doc: undefined,
      nav: { userAgent: 'Mozilla/5.0 (Linux; Android 14)', maxTouchPoints: 5, platform: 'Linux' },
    });
    expect(caps).toEqual({
      webXrAr: true,
      iosQuickLook: false,
      androidDevice: true,
      anyNativeAr: true,
    });
  });

  it('builds valid Android Scene Viewer intent URLs and AR deep links', () => {
    const svUrl = buildAndroidSceneViewerUrl(
      'https://gallery.example.com/api/assets/123/file',
      'Sunset Study',
      'https://gallery.example.com/summer?artwork=sunset-study&view=ar',
    );
    expect(svUrl).toContain('intent://arvr.google.com/scene-viewer/1.0?');
    expect(svUrl).toContain('mode=ar_preferred');
    expect(svUrl).toContain('S.browser_fallback_url=');

    const deep = buildArtworkArDeepLink('https://gallery.example.com/', 'summer-2026', 'sunset-study', 'ar');
    expect(deep).toBe('https://gallery.example.com/summer-2026?artwork=sunset-study&view=ar');
  });
});
