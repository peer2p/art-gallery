import { describe, expect, it } from 'vitest';
import {
  buildCsvDocument,
  calculateSaleSplit,
  escapeCsvCell,
  formatBpsPercent,
  formatCents,
  resolveCommissionTerms,
  resolveLocalizedPurchaseTerms,
  SYSTEM_DEFAULT_COMMISSION_BASE,
  SYSTEM_DEFAULT_COMMISSION_BPS,
} from './commerce.js';

describe('commerce helpers', () => {
  describe('calculateSaleSplit', () => {
    it('calculates net_after_tax split accurately for 7% VAT and 30% gallery commission', () => {
      const result = calculateSaleSplit({
        grossAmountCents: 107000, // 1070.00 EUR gross -> 1000.00 EUR net, 70.00 EUR tax
        shippingCents: 5000,
        taxRateBps: 700,
        paymentFeeCents: 0,
        commissionBps: 3000,
        commissionBase: 'net_after_tax',
      });

      expect(result.netAmountCents).toBe(100000);
      expect(result.taxAmountCents).toBe(7000);
      expect(result.commissionableBaseCents).toBe(100000);
      expect(result.galleryShareCents).toBe(30000);
      expect(result.artistShareCents).toBe(70000);
      expect(result.shippingCents).toBe(5000);
    });

    it('calculates gross split without deducting tax or payment fees', () => {
      const result = calculateSaleSplit({
        grossAmountCents: 200000,
        taxRateBps: 1900,
        paymentFeeCents: 5800,
        commissionBps: 5000,
        commissionBase: 'gross',
      });

      expect(result.commissionableBaseCents).toBe(200000);
      expect(result.galleryShareCents).toBe(100000);
      expect(result.artistShareCents).toBe(100000);
    });

    it('calculates net_after_fees split by subtracting payment fees from net amount', () => {
      const result = calculateSaleSplit({
        grossAmountCents: 100000,
        taxRateBps: 0,
        paymentFeeCents: 3000,
        commissionBps: 4000,
        commissionBase: 'net_after_fees',
      });

      expect(result.netAmountCents).toBe(100000);
      expect(result.commissionableBaseCents).toBe(97000);
      expect(result.galleryShareCents).toBe(38800);
      expect(result.artistShareCents).toBe(58200);
    });

    it('supports 0% commission (exhibition fee model) and 100% gallery ownership', () => {
      const zeroCommission = calculateSaleSplit({
        grossAmountCents: 50000,
        taxRateBps: 0,
        commissionBps: 0,
        commissionBase: 'net_after_tax',
      });
      expect(zeroCommission.galleryShareCents).toBe(0);
      expect(zeroCommission.artistShareCents).toBe(50000);

      const fullGallery = calculateSaleSplit({
        grossAmountCents: 50000,
        taxRateBps: 0,
        commissionBps: 10000,
        commissionBase: 'net_after_tax',
      });
      expect(fullGallery.galleryShareCents).toBe(50000);
      expect(fullGallery.artistShareCents).toBe(0);
    });

    it('clamps commissionable base to zero if payment fees exceed net amount', () => {
      const result = calculateSaleSplit({
        grossAmountCents: 1000,
        taxRateBps: 0,
        paymentFeeCents: 5000,
        commissionBps: 3000,
        commissionBase: 'net_after_fees',
      });
      expect(result.commissionableBaseCents).toBe(0);
      expect(result.galleryShareCents).toBe(0);
      expect(result.artistShareCents).toBe(0);
    });
  });

  describe('resolveCommissionTerms', () => {
    it('follows cascade: exhibition_call -> artist -> instance_default -> system_default', () => {
      expect(
        resolveCommissionTerms({
          callCommissionBps: 2500,
          artistCommissionBps: 4000,
          instanceDefaultCommissionBps: 5000,
          artistCommissionBase: 'gross',
        }),
      ).toEqual({
        commissionBps: 2500,
        commissionBase: 'gross',
        source: 'exhibition_call',
      });

      expect(
        resolveCommissionTerms({
          callCommissionBps: null,
          artistCommissionBps: 4000,
          instanceDefaultCommissionBps: 5000,
          instanceDefaultCommissionBase: 'net_after_fees',
        }),
      ).toEqual({
        commissionBps: 4000,
        commissionBase: 'net_after_fees',
        source: 'artist',
      });

      expect(
        resolveCommissionTerms({
          instanceDefaultCommissionBps: 5000,
        }),
      ).toEqual({
        commissionBps: 5000,
        commissionBase: SYSTEM_DEFAULT_COMMISSION_BASE,
        source: 'instance_default',
      });

      expect(resolveCommissionTerms({})).toEqual({
        commissionBps: SYSTEM_DEFAULT_COMMISSION_BPS,
        commissionBase: SYSTEM_DEFAULT_COMMISSION_BASE,
        source: 'system_default',
      });
    });
  });

  describe('resolveLocalizedPurchaseTerms', () => {
    it('merges exhibition overrides onto instance defaults with locale fallback', () => {
      const resolvedDe = resolveLocalizedPurchaseTerms(
        {
          termsDe: 'Ausstellungs-Bedingungen DE',
          termsEn: '',
          shippingNoteDe: '',
          shippingNoteEn: '',
          pickupInfoDe: 'Abholung nach Ausstellungsende',
          pickupInfoEn: '',
        },
        {
          termsDe: 'Standard DE',
          termsEn: 'Default EN',
          shippingNoteDe: 'Versicherter Kunstversand',
          shippingNoteEn: 'Insured art shipping',
          pickupInfoDe: 'Standard Abholung',
          pickupInfoEn: 'Default pickup',
        },
        'de',
      );

      expect(resolvedDe).toEqual({
        terms: 'Ausstellungs-Bedingungen DE',
        shippingNote: 'Versicherter Kunstversand',
        pickupInfo: 'Abholung nach Ausstellungsende',
      });

      const resolvedEn = resolveLocalizedPurchaseTerms(
        {
          termsDe: 'Nur Deutsch',
          termsEn: '',
          shippingNoteDe: '',
          shippingNoteEn: 'Express shipping',
          pickupInfoDe: '',
          pickupInfoEn: '',
        },
        {
          termsDe: 'Standard DE',
          termsEn: 'Default EN',
          shippingNoteDe: 'Versand DE',
          shippingNoteEn: 'Shipping EN',
          pickupInfoDe: '',
          pickupInfoEn: 'Gallery pickup',
        },
        'en',
      );

      expect(resolvedEn).toEqual({
        terms: 'Nur Deutsch',
        shippingNote: 'Express shipping',
        pickupInfo: 'Gallery pickup',
      });
    });
  });

  describe('formatting & CSV export', () => {
    it('formats basis points and currency cents', () => {
      expect(formatBpsPercent(3000, 'en')).toBe('30%');
      expect(formatBpsPercent(3250, 'en')).toBe('32.5%');
      expect(formatCents(125000, 'EUR', 'en')).toContain('1,250.00');
    });

    it('escapes quotes, delimiters, newlines, and spreadsheet formulas', () => {
      expect(escapeCsvCell('Hello; "World"', ';')).toBe('"Hello; ""World"""');
      expect(escapeCsvCell('=SUM(A1:A2)', ';')).toBe("'=SUM(A1:A2)");
      expect(escapeCsvCell('+1234', ';')).toBe("'+1234");
      expect(escapeCsvCell(null, ';')).toBe('');
    });

    it('builds UTF-8 BOM CSV document with CRLF line endings', () => {
      const csv = buildCsvDocument(
        ['Sale #', 'Artwork', 'Gross'],
        [
          ['2026-0001', 'Sunset; Study', 1200.5],
          ['2026-0002', '=Formula', 500],
        ],
        ';',
      );
      expect(csv.startsWith('\uFEFF')).toBe(true);
      expect(csv).toContain('Sale #;Artwork;Gross\r\n');
      expect(csv).toContain('2026-0001;"Sunset; Study";1200.5\r\n');
      expect(csv).toContain("2026-0002;'=Formula;500\r\n");
    });
  });
});
