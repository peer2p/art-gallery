export interface XrSupportLike {
  isSessionSupported?: (mode: 'immersive-vr' | 'immersive-ar' | 'inline') => Promise<boolean>;
}

/**
 * Checks whether the current browser/device supports an `immersive-vr` WebXR session.
 */
export async function isVrSupported(
  xr: XrSupportLike | undefined = typeof navigator !== 'undefined' ? navigator.xr : undefined,
): Promise<boolean> {
  if (!xr || typeof xr.isSessionSupported !== 'function') {
    return false;
  }
  try {
    return await xr.isSessionSupported('immersive-vr');
  } catch {
    return false;
  }
}
