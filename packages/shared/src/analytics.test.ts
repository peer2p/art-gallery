import { describe, expect, it } from 'vitest';
import { appendUtmParams, computeConversionRate, extractReferrerDomain } from './analytics.js';

describe('analytics helpers', () => {
  it('appends UTM parameters to external shop URLs while preserving existing query params', () => {
    const result = appendUtmParams('https://shop.example.com/product/sunset?ref=gallery', {
      source: 'art-gallery',
      medium: '3d-exhibition',
      campaign: 'autumn-light',
      content: 'sunset-study',
    });
    const parsed = new URL(result);
    expect(parsed.searchParams.get('ref')).toBe('gallery');
    expect(parsed.searchParams.get('utm_source')).toBe('art-gallery');
    expect(parsed.searchParams.get('utm_medium')).toBe('3d-exhibition');
    expect(parsed.searchParams.get('utm_campaign')).toBe('autumn-light');
    expect(parsed.searchParams.get('utm_content')).toBe('sunset-study');
  });

  it('does not overwrite existing UTM tags and gracefully returns invalid URLs', () => {
    const preserved = appendUtmParams('https://shop.example.com/item?utm_source=custom', {
      source: 'art-gallery',
      medium: '3d-exhibition',
    });
    expect(new URL(preserved).searchParams.get('utm_source')).toBe('custom');
    expect(new URL(preserved).searchParams.get('utm_medium')).toBe('3d-exhibition');
    expect(appendUtmParams('not-a-valid-url', { source: 'art-gallery' })).toBe('not-a-valid-url');
  });

  it('computes conversion rate safely with zero-division protection', () => {
    expect(computeConversionRate(5, 200)).toBe(2.5);
    expect(computeConversionRate(0, 0)).toBe(0);
    expect(computeConversionRate(3, -10)).toBe(0);
  });

  it('extracts hostname only from referrer URLs', () => {
    expect(extractReferrerDomain('https://Instagram.com/p/abc?secret=1')).toBe('instagram.com');
    expect(extractReferrerDomain('')).toBeNull();
    expect(extractReferrerDomain('invalid')).toBeNull();
  });
});
