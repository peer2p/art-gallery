import { describe, expect, it } from 'vitest';
import { isVrSupported } from './vrSupport.js';

describe('isVrSupported', () => {
  it('returns false when navigator.xr is unavailable', async () => {
    expect(await isVrSupported(undefined)).toBe(false);
    expect(await isVrSupported({})).toBe(false);
  });

  it('returns true only when immersive-vr session is supported', async () => {
    const supported = await isVrSupported({
      isSessionSupported: async (mode) => mode === 'immersive-vr',
    });
    expect(supported).toBe(true);

    const unsupported = await isVrSupported({
      isSessionSupported: async () => false,
    });
    expect(unsupported).toBe(false);
  });

  it('returns false when isSessionSupported throws', async () => {
    const errored = await isVrSupported({
      isSessionSupported: async () => {
        throw new Error('SecurityError');
      },
    });
    expect(errored).toBe(false);
  });
});
