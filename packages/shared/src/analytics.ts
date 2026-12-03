export interface UtmParams {
  source?: string | null;
  medium?: string | null;
  campaign?: string | null;
  content?: string | null;
}

/**
 * Safely appends UTM parameters to an external shop URL without overwriting existing UTM tags.
 * Returns the original URL unchanged if it cannot be parsed.
 */
export function appendUtmParams(rawUrl: string, params: UtmParams): string {
  try {
    const url = new URL(rawUrl);
    if (params.source && !url.searchParams.has('utm_source')) {
      url.searchParams.set('utm_source', params.source);
    }
    if (params.medium && !url.searchParams.has('utm_medium')) {
      url.searchParams.set('utm_medium', params.medium);
    }
    if (params.campaign && !url.searchParams.has('utm_campaign')) {
      url.searchParams.set('utm_campaign', params.campaign);
    }
    if (params.content && !url.searchParams.has('utm_content')) {
      url.searchParams.set('utm_content', params.content);
    }
    return url.toString();
  } catch {
    return rawUrl;
  }
}

/**
 * Computes a conversion percentage (0..100) rounded to 1 decimal place.
 */
export function computeConversionRate(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return 0;
  }
  return Math.round((Math.max(0, numerator) / denominator) * 1000) / 10;
}

/**
 * Extracts only the hostname from a referrer URL for privacy-preserving attribution (no query/path PII).
 */
export function extractReferrerDomain(referrer: string | null | undefined): string | null {
  if (!referrer) return null;
  try {
    const host = new URL(referrer).hostname.trim().toLowerCase();
    return host || null;
  } catch {
    return null;
  }
}
