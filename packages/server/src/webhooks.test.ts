import { describe, expect, it, vi } from 'vitest';
import type { Database } from './db/index.js';
import { dispatchOutboundWebhooks, signWebhookPayload, verifyWebhookSignature } from './webhooks.js';

describe('webhooks HMAC signing & dispatch', () => {
  it('signs and verifies valid payloads and rejects tampered or expired ones', () => {
    const secret = 'whsec_test_123456';
    const ts = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({ event: 'sale.created', data: { id: '1' } });
    const sig = signWebhookPayload(secret, ts, body);

    expect(sig.startsWith('sha256=')).toBe(true);
    expect(verifyWebhookSignature(secret, ts, body, sig)).toBe(true);
    expect(verifyWebhookSignature(secret, ts, `${body} `, sig)).toBe(false);
    expect(verifyWebhookSignature('wrong-secret', ts, body, sig)).toBe(false);

    const oldTs = String(Math.floor(Date.now() / 1000) - 600);
    const oldSig = signWebhookPayload(secret, oldTs, body);
    expect(verifyWebhookSignature(secret, oldTs, body, oldSig, 300)).toBe(false);
  });

  it('dispatches signed JSON payloads to configured outbound webhook URLs', async () => {
    const stubDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            limit: async () => [
              {
                id: 1,
                webhookUrls: ['https://legacy.example/hook'],
                commerceSettings: {
                  outboundWebhookUrls: ['https://wp.example/wp-json/art-gallery/v1/webhook'],
                  webhookSecret: 'secret-abc',
                },
              },
            ],
          }),
        }),
      }),
    } as unknown as Database;

    const mockFetch = vi.fn().mockResolvedValue({ ok: true }) as unknown as typeof fetch;

    await dispatchOutboundWebhooks(stubDb, 'sale.created', { saleId: 's-1' }, mockFetch);

    expect(mockFetch).toHaveBeenCalledTimes(2);
    const [url, init] = (mockFetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe('https://wp.example/wp-json/art-gallery/v1/webhook');
    expect(init.method).toBe('POST');
    expect(init.headers['X-ArtGallery-Event']).toBe('sale.created');
    expect(init.headers['X-ArtGallery-Signature']).toMatch(/^sha256=[a-f0-9]{64}$/);
  });
});
