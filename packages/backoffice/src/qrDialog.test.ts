import { describe, expect, it } from 'vitest';
import { sanitizeQrFilename } from './qrDialog.js';

describe('qrDialog helpers', () => {
  it('sanitizes filenames for QR downloads', () => {
    expect(sanitizeQrFilename('Licht & Form 2026!')).toBe('licht-form-2026');
    expect(sanitizeQrFilename('   ')).toBe('qr-code');
  });
});
