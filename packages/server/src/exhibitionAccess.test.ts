import { describe, expect, it } from 'vitest';
import {
  createExhibitionAccessToken,
  exhibitionAccessCookieName,
  hashExhibitionAccessCode,
  verifyExhibitionAccessCode,
  verifyExhibitionAccessToken,
} from './auth.js';

describe('Exhibition password protection helpers', () => {
  const secret = 'test-session-secret-with-at-least-32-chars';
  const exhibitionId = '550e8400-e29b-41d4-a716-446655440000';

  it('builds a safe cookie name per exhibition', () => {
    expect(exhibitionAccessCookieName(exhibitionId)).toBe(`ag_ex_access_${exhibitionId}`);
  });

  it('hashes and verifies access codes in timing-safe manner', () => {
    const hash = hashExhibitionAccessCode('vip-preview-2026');
    expect(verifyExhibitionAccessCode('vip-preview-2026', hash)).toBe(true);
    expect(verifyExhibitionAccessCode('wrong-password', hash)).toBe(false);
    expect(verifyExhibitionAccessCode('', hash)).toBe(false);
    expect(verifyExhibitionAccessCode('vip-preview-2026', null)).toBe(false);
  });

  it('signs and verifies exhibition access tokens and invalidates on password change', () => {
    const hashV1 = hashExhibitionAccessCode('secret-one');
    const hashV2 = hashExhibitionAccessCode('secret-two');

    const token = createExhibitionAccessToken(exhibitionId, hashV1, secret);
    expect(verifyExhibitionAccessToken(token, exhibitionId, hashV1, secret)).toBe(true);
    expect(verifyExhibitionAccessToken(token, exhibitionId, hashV2, secret)).toBe(false);
    expect(verifyExhibitionAccessToken(token, 'other-exhibition-id', hashV1, secret)).toBe(false);
    expect(verifyExhibitionAccessToken(token, exhibitionId, hashV1, 'wrong-secret')).toBe(false);
    expect(verifyExhibitionAccessToken(undefined, exhibitionId, hashV1, secret)).toBe(false);
  });
});
