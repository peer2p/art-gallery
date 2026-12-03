// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '@art-gallery/shared';
import { api } from './api.js';
import { mountSalesPanel } from './salesPanel.js';

describe('salesPanel', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('renders summary KPIs, sales table, and live split preview when recording a sale', async () => {
    vi.spyOn(api, 'listAll').mockImplementation((async (resource: string) => {
      if (resource === 'artworks') {
        return [{ id: 'art-1', title: 'Horizon No. 7', priceCents: 107000 }];
      }
      return [{ id: 'ex-1', title: 'Autumn Light' }];
    }) as typeof api.listAll);

    vi.spyOn(api, 'getCommerceSettings').mockResolvedValue({
      defaultCurrency: 'EUR',
      defaultTaxRateBps: 700,
      defaultCommissionBps: 3000,
      defaultCommissionBase: 'net_after_tax',
      termsUrl: null,
      withdrawalPolicyUrl: null,
      defaultPurchaseTerms: {
        termsDe: '',
        termsEn: '',
        shippingNoteDe: '',
        shippingNoteEn: '',
        pickupInfoDe: '',
        pickupInfoEn: '',
      },
      outboundWebhookUrls: [],
      webhookSecret: '',
      utmSource: 'art-gallery',
      utmMedium: '3d-exhibition',
    });

    vi.spyOn(api, 'listSales').mockResolvedValue({
      items: [
        {
          id: 'sale-1',
          saleNumber: '2026-0001',
          channel: 'inquiry',
          exhibitionId: 'ex-1',
          exhibitionTitle: 'Autumn Light',
          artworkId: 'art-1',
          artworkTitle: 'Horizon No. 7',
          artistId: 'artist-1',
          artistName: 'Elena Vance',
          inquiryId: null,
          quantity: 1,
          currency: 'EUR',
          grossAmountCents: 107000,
          netAmountCents: 100000,
          shippingCents: 0,
          taxRateBps: 700,
          taxAmountCents: 7000,
          paymentFeeCents: 0,
          commissionBpsApplied: 3000,
          commissionBaseApplied: 'net_after_tax',
          galleryShareCents: 30000,
          artistShareCents: 70000,
          buyerName: 'Clara Collector',
          buyerEmail: 'clara@example.com',
          buyerCountry: 'DE',
          paymentStatus: 'paid',
          artistPayoutStatus: 'unpaid',
          artistPaidAt: null,
          artistPayoutReference: null,
          externalOrderId: null,
          notes: '',
          soldAt: '2026-12-01T10:00:00.000Z',
        },
      ],
      summary: {
        totalCount: 1,
        totalGrossCents: 107000,
        totalNetCents: 100000,
        totalTaxCents: 7000,
        totalGalleryShareCents: 30000,
        totalArtistShareCents: 70000,
        unpaidArtistShareCents: 70000,
        currency: 'EUR',
      },
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const t = createTranslator('en');

    await mountSalesPanel(container, t, 'en', {
      inquiryId: 'inq-1',
      artworkId: 'art-1',
      exhibitionId: 'ex-1',
      buyerName: 'Clara Collector',
      buyerEmail: 'clara@example.com',
      grossAmountCents: 107000,
    });

    expect(container.textContent).toContain('2026-0001');
    expect(container.textContent).toContain('Horizon No. 7');
    expect(container.textContent).toContain('Elena Vance');

    const preview = container.querySelector('[data-split-preview]')?.textContent ?? '';
    expect(preview).toContain('300.00');
    expect(preview).toContain('700.00');
    expect(preview).toContain('70.00');
  });
});
