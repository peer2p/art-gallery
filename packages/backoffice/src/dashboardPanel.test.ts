// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '@art-gallery/shared';
import { api } from './api.js';
import { mountDashboardPanel } from './dashboardPanel.js';

describe('dashboardPanel', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('renders visitor telemetry, opportunities pipeline, and finance KPIs', async () => {
    vi.spyOn(api, 'listAll').mockResolvedValue([{ id: 'ex-1', title: 'Autumn Light' }]);
    vi.spyOn(api, 'getDashboard').mockResolvedValue({
      periodDays: 30,
      visitors: {
        uniqueVisitors: 42,
        exhibitionViews: 85,
        artworkInspects: 120,
        externalBuyClicks: 14,
        inquiryStarts: 9,
        inquirySubmits: 6,
        inspectToInquiryRate: 5,
      },
      topArtworks: [
        { artworkId: 'a-1', title: 'Horizon No. 7', artistName: 'Elena Vance', inspects: 45, likes: 12, inquiries: 3 },
      ],
      topExhibitions: [
        { exhibitionId: 'ex-1', title: 'Autumn Light', slug: 'autumn-light', views: 85, uniqueVisitors: 42, inquiries: 6 },
      ],
      opportunities: {
        totalOpen: 4,
        byStatus: { new: 2, reserved: 2 },
        pipelineValueCents: 320000,
        overdueReservations: 1,
      },
      finances: {
        totalSalesCount: 2,
        totalGrossCents: 214000,
        totalNetCents: 200000,
        totalTaxCents: 14000,
        totalGalleryShareCents: 60000,
        totalArtistShareCents: 140000,
        unpaidArtistShareCents: 70000,
        currency: 'EUR',
      },
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const onNavigate = vi.fn();

    await mountDashboardPanel(container, createTranslator('en'), 'en', onNavigate);

    expect(container.textContent).toContain('42');
    expect(container.textContent).toContain('Horizon No. 7');
    expect(container.textContent).toContain('Autumn Light');
    expect(container.textContent).toContain('3,200.00');
    expect(container.textContent).toContain('2,140.00');

    container.querySelector<HTMLButtonElement>('[data-goto-sales]')?.click();
    expect(onNavigate).toHaveBeenCalledWith('sales');
  });
});
