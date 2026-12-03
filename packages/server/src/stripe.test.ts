import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createStripeCheckoutSession, verifyStripeWebhookSignature } from './stripe.js';

describe('stripe REST helpers & webhook signature verification', () => {
  it('verifies valid Stripe-Signature headers and rejects tampered or expired ones', () => {
    const secret = 'whsec_test_stripe_secret';
    const rawBody = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed' });
    const ts = String(Math.floor(Date.now() / 1000));
    const sigHex = crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');
    const header = `t=${ts},v1=${sigHex}`;

    expect(verifyStripeWebhookSignature(rawBody, header, secret)).toBe(true);
    expect(verifyStripeWebhookSignature(`${rawBody} `, header, secret)).toBe(false);
    expect(verifyStripeWebhookSignature(rawBody, header, 'wrong_secret')).toBe(false);

    const oldTs = String(Math.floor(Date.now() / 1000) - 600);
    const oldHex = crypto.createHmac('sha256', secret).update(`${oldTs}.${rawBody}`).digest('hex');
    expect(verifyStripeWebhookSignature(rawBody, `t=${oldTs},v1=${oldHex}`, secret, 300)).toBe(false);
  });

  it('creates a Stripe Checkout Session with line items, shipping, and metadata', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'cs_test_123', url: 'https://checkout.stripe.com/c/pay/cs_test_123' }),
    }) as unknown as typeof fetch;

    const session = await createStripeCheckoutSession(
      'sk_test_999',
      {
        artworkTitle: 'Horizon No. 7',
        unitPriceCents: 107000,
        shippingCents: 5000,
        quantity: 1,
        currency: 'EUR',
        successUrl: 'https://gallery.test/autumn?checkout=success',
        cancelUrl: 'https://gallery.test/autumn?checkout=cancelled',
        customerEmail: 'buyer@test.com',
        expiresAtUnix: 1900000000,
        locale: 'de',
        metadata: { artworkId: 'art-1', exhibitionId: 'ex-1' },
      },
      mockFetch,
    );

    expect(session.id).toBe('cs_test_123');
    expect(session.url).toContain('checkout.stripe.com');

    const [url, init] = (mockFetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe('https://api.stripe.com/v1/checkout/sessions');
    expect(init.headers.Authorization).toBe('Bearer sk_test_999');
    expect(init.body).toContain('line_items%5B0%5D%5Bprice_data%5D%5Bunit_amount%5D=107000');
    expect(init.body).toContain('line_items%5B1%5D%5Bprice_data%5D%5Bunit_amount%5D=5000');
    expect(init.body).toContain('metadata%5BartworkId%5D=art-1');
  });
});
