import type { XrSupportLike } from './vrSupport.js';

export interface ArCapabilities {
  webXrAr: boolean;
  iosQuickLook: boolean;
  androidDevice: boolean;
  anyNativeAr: boolean;
}

/**
 * Checks whether the current browser/device supports a WebXR `immersive-ar` session.
 */
export async function isArSupported(
  xr: XrSupportLike | undefined = typeof navigator !== 'undefined' ? navigator.xr : undefined,
): Promise<boolean> {
  if (!xr || typeof xr.isSessionSupported !== 'function') {
    return false;
  }
  try {
    return await xr.isSessionSupported('immersive-ar');
  } catch {
    return false;
  }
}

/**
 * Checks whether the current browser supports Apple AR Quick Look (`<a rel="ar">`).
 */
export function isIosQuickLookSupported(
  doc: Pick<Document, 'createElement'> | undefined = typeof document !== 'undefined' ? document : undefined,
  nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints' | 'platform'> | undefined = typeof navigator !== 'undefined'
    ? navigator
    : undefined,
): boolean {
  if (doc) {
    try {
      const a = doc.createElement('a');
      if (a.relList && typeof a.relList.supports === 'function' && a.relList.supports('ar')) {
        return true;
      }
    } catch {
      // Ignore DOM probe errors
    }
  }
  if (!nav) return false;
  const ua = nav.userAgent || '';
  const isIosUa = /iPad|iPhone|iPod/i.test(ua);
  const isIpadOs = nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1;
  return isIosUa || isIpadOs;
}

/**
 * Checks whether the current user agent is an Android device (eligible for Android Scene Viewer / WebXR AR).
 */
export function isAndroidDevice(
  nav: Pick<Navigator, 'userAgent'> | undefined = typeof navigator !== 'undefined' ? navigator : undefined,
): boolean {
  if (!nav?.userAgent) return false;
  return /Android/i.test(nav.userAgent);
}

/**
 * Detects all available native AR capabilities on the current device.
 */
export async function detectArCapabilities(opts?: {
  xr?: XrSupportLike;
  doc?: Pick<Document, 'createElement'>;
  nav?: Pick<Navigator, 'userAgent' | 'maxTouchPoints' | 'platform'>;
}): Promise<ArCapabilities> {
  const webXrAr = await isArSupported(opts?.xr);
  const iosQuickLook = isIosQuickLookSupported(opts?.doc, opts?.nav);
  const androidDevice = isAndroidDevice(opts?.nav);
  return {
    webXrAr,
    iosQuickLook,
    androidDevice,
    anyNativeAr: webXrAr || iosQuickLook || androidDevice,
  };
}

/**
 * Builds an Android Google Scene Viewer intent URL for a publicly accessible HTTPS `.glb` asset.
 */
export function buildAndroidSceneViewerUrl(glbUrl: string, title: string, fallbackUrl?: string): string {
  const params = new URLSearchParams({
    file: glbUrl,
    mode: 'ar_preferred',
    title,
  });
  const fallbackSegment = fallbackUrl
    ? `;S.browser_fallback_url=${encodeURIComponent(fallbackUrl)}`
    : '';
  return `intent://arvr.google.com/scene-viewer/1.0?${params.toString()}#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW${fallbackSegment};end;`;
}

/**
 * Builds a deep link to an artwork that immediately opens the Room Preview / AR dialog.
 */
export function buildArtworkArDeepLink(
  origin: string,
  exhibitionSlug: string,
  artworkSlug: string,
  view: 'ar' | 'room' = 'ar',
): string {
  const base = origin.replace(/\/+$/, '');
  return `${base}/${encodeURIComponent(exhibitionSlug)}?artwork=${encodeURIComponent(artworkSlug)}&view=${view}`;
}
