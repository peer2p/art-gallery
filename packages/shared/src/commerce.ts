import type {
  CommissionBase,
  PurchaseTermsConfig,
  SupportedLocale,
} from './index.js';

export interface SaleSplitInput {
  grossAmountCents: number;
  shippingCents?: number;
  taxRateBps?: number;
  paymentFeeCents?: number;
  commissionBps: number;
  commissionBase: CommissionBase;
}

export interface SaleSplitResult {
  grossAmountCents: number;
  shippingCents: number;
  taxRateBps: number;
  netAmountCents: number;
  taxAmountCents: number;
  paymentFeeCents: number;
  commissionBps: number;
  commissionBase: CommissionBase;
  commissionableBaseCents: number;
  galleryShareCents: number;
  artistShareCents: number;
}

/**
 * Calculates tax, commissionable base, gallery share, and artist share using integer cents and basis points (100 bps = 1%).
 * Prices are treated as gross (tax-inclusive), which is standard for EU/DACH art retail.
 */
export function calculateSaleSplit(input: SaleSplitInput): SaleSplitResult {
  const grossAmountCents = Math.max(0, Math.round(input.grossAmountCents));
  const shippingCents = Math.max(0, Math.round(input.shippingCents ?? 0));
  const taxRateBps = Math.max(0, Math.min(10000, Math.round(input.taxRateBps ?? 0)));
  const paymentFeeCents = Math.max(0, Math.round(input.paymentFeeCents ?? 0));
  const commissionBps = Math.max(0, Math.min(10000, Math.round(input.commissionBps)));

  const netAmountCents =
    taxRateBps > 0 ? Math.round((grossAmountCents * 10000) / (10000 + taxRateBps)) : grossAmountCents;
  const taxAmountCents = grossAmountCents - netAmountCents;

  let commissionableBaseCents: number;
  switch (input.commissionBase) {
    case 'gross':
      commissionableBaseCents = grossAmountCents;
      break;
    case 'net_after_fees':
      commissionableBaseCents = Math.max(0, netAmountCents - paymentFeeCents);
      break;
    case 'net_after_tax':
    default:
      commissionableBaseCents = netAmountCents;
      break;
  }

  const galleryShareCents = Math.round((commissionableBaseCents * commissionBps) / 10000);
  const artistShareCents = Math.max(0, commissionableBaseCents - galleryShareCents);

  return {
    grossAmountCents,
    shippingCents,
    taxRateBps,
    netAmountCents,
    taxAmountCents,
    paymentFeeCents,
    commissionBps,
    commissionBase: input.commissionBase,
    commissionableBaseCents,
    galleryShareCents,
    artistShareCents,
  };
}

export interface ResolveCommissionTermsInput {
  callCommissionBps?: number | null;
  artistCommissionBps?: number | null;
  instanceDefaultCommissionBps?: number | null;
  artistCommissionBase?: CommissionBase | null;
  instanceDefaultCommissionBase?: CommissionBase | null;
}

export interface ResolvedCommissionTerms {
  commissionBps: number;
  commissionBase: CommissionBase;
  source: 'exhibition_call' | 'artist' | 'instance_default' | 'system_default';
}

export const SYSTEM_DEFAULT_COMMISSION_BPS = 3000;
export const SYSTEM_DEFAULT_COMMISSION_BASE: CommissionBase = 'net_after_tax';

/**
 * Resolves effective commission terms using the cascade:
 * exhibition artist call override -> artist default -> instance default -> system default (30% net_after_tax).
 */
export function resolveCommissionTerms(input: ResolveCommissionTermsInput): ResolvedCommissionTerms {
  const commissionBase: CommissionBase =
    input.artistCommissionBase ?? input.instanceDefaultCommissionBase ?? SYSTEM_DEFAULT_COMMISSION_BASE;

  if (typeof input.callCommissionBps === 'number') {
    return {
      commissionBps: Math.max(0, Math.min(10000, Math.round(input.callCommissionBps))),
      commissionBase,
      source: 'exhibition_call',
    };
  }
  if (typeof input.artistCommissionBps === 'number') {
    return {
      commissionBps: Math.max(0, Math.min(10000, Math.round(input.artistCommissionBps))),
      commissionBase,
      source: 'artist',
    };
  }
  if (typeof input.instanceDefaultCommissionBps === 'number') {
    return {
      commissionBps: Math.max(0, Math.min(10000, Math.round(input.instanceDefaultCommissionBps))),
      commissionBase,
      source: 'instance_default',
    };
  }

  return {
    commissionBps: SYSTEM_DEFAULT_COMMISSION_BPS,
    commissionBase,
    source: 'system_default',
  };
}

export interface ResolvedLocalizedPurchaseTerms {
  terms: string;
  shippingNote: string;
  pickupInfo: string;
}

function pickLocalizedText(
  locale: SupportedLocale,
  de?: string | null,
  en?: string | null,
): string {
  const primary = locale === 'de' ? de : en;
  const fallback = locale === 'de' ? en : de;
  const p = (primary ?? '').trim();
  if (p) return p;
  return (fallback ?? '').trim();
}

/**
 * Resolves localized purchase modalities for a visitor by merging exhibition overrides onto instance defaults.
 */
export function resolveLocalizedPurchaseTerms(
  exhibitionOverride: PurchaseTermsConfig | null | undefined,
  instanceDefault: PurchaseTermsConfig | null | undefined,
  locale: SupportedLocale,
): ResolvedLocalizedPurchaseTerms {
  const terms =
    pickLocalizedText(locale, exhibitionOverride?.termsDe, exhibitionOverride?.termsEn) ||
    pickLocalizedText(locale, instanceDefault?.termsDe, instanceDefault?.termsEn);
  const shippingNote =
    pickLocalizedText(locale, exhibitionOverride?.shippingNoteDe, exhibitionOverride?.shippingNoteEn) ||
    pickLocalizedText(locale, instanceDefault?.shippingNoteDe, instanceDefault?.shippingNoteEn);
  const pickupInfo =
    pickLocalizedText(locale, exhibitionOverride?.pickupInfoDe, exhibitionOverride?.pickupInfoEn) ||
    pickLocalizedText(locale, instanceDefault?.pickupInfoDe, instanceDefault?.pickupInfoEn);

  return { terms, shippingNote, pickupInfo };
}

/**
 * Formats basis points (e.g. 3000 -> "30%", 3250 -> "32.5%" / "32,5 %").
 */
export function formatBpsPercent(bps: number, locale: SupportedLocale = 'en'): string {
  const pct = bps / 100;
  return new Intl.NumberFormat(locale === 'de' ? 'de-DE' : 'en-US', {
    style: 'percent',
    minimumFractionDigits: pct % 1 === 0 ? 0 : 1,
    maximumFractionDigits: 2,
  }).format(pct / 100);
}

/**
 * Formats integer cents as a localized currency string.
 */
export function formatCents(
  cents: number,
  currency: string,
  locale: SupportedLocale = 'en',
): string {
  return new Intl.NumberFormat(locale === 'de' ? 'de-DE' : 'en-US', {
    style: 'currency',
    currency: currency || 'EUR',
  }).format(cents / 100);
}

/**
 * Escapes a single CSV cell value (RFC 4180) and guards against spreadsheet formula injection.
 */
export function escapeCsvCell(value: string | number | boolean | null | undefined, delimiter = ';'): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(delimiter) || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates an RFC 4180 CSV string with UTF-8 BOM for accountant/spreadsheet compatibility.
 */
export function buildCsvDocument(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
  delimiter = ';',
): string {
  const lines = [
    headers.map((h) => escapeCsvCell(h, delimiter)).join(delimiter),
    ...rows.map((row) => row.map((cell) => escapeCsvCell(cell, delimiter)).join(delimiter)),
  ];
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
