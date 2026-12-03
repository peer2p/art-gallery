import crypto from 'node:crypto';

export interface StripeCheckoutSessionParams {
  artworkTitle: string;
  artworkDescription?: string;
  unitPriceCents: number;
  shippingCents: number;
  quantity: number;
  currency: string;
  successUrl: string;
  cancelUrl: string;
  customerEmail?: string | null;
  expiresAtUnix: number;
  locale: 'en' | 'de';
  metadata: Record<string, string>;
}

export interface StripeCheckoutSessionResponse {
  id: string;
  url: string;
}

/**
 * Verifies Stripe's `Stripe-Signature` header (`t=<ts>,v1=<hex>`) in constant time.
 */
export function verifyStripeWebhookSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  webhookSecret: string,
  toleranceSec = 300,
): boolean {
  if (!rawBody || !signatureHeader || !webhookSecret) return false;

  const parts = signatureHeader.split(',').map((p) => p.trim());
  let timestamp = '';
  const v1Sigs: string[] = [];

  for (const part of parts) {
    const [k, v] = part.split('=');
    if (k === 't' && v) timestamp = v;
    if (k === 'v1' && v) v1Sigs.push(v);
  }

  const tsNum = Number(timestamp);
  if (!timestamp || !Number.isFinite(tsNum) || v1Sigs.length === 0) return false;

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > toleranceSec) return false;

  const expectedHex = crypto
    .createHmac('sha256', webhookSecret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'utf8');

  return v1Sigs.some((sig) => {
    const providedBuf = Buffer.from(sig, 'utf8');
    if (providedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, providedBuf);
  });
}

/**
 * Creates a Stripe Checkout Session via Stripe's REST API using native fetch (zero external SDK dependencies).
 */
export async function createStripeCheckoutSession(
  secretKey: string,
  params: StripeCheckoutSessionParams,
  fetchImpl: typeof fetch = fetch,
): Promise<StripeCheckoutSessionResponse> {
  const form = new URLSearchParams();
  form.set('mode', 'payment');
  form.set('success_url', params.successUrl);
  form.set('cancel_url', params.cancelUrl);
  form.set('locale', params.locale);
  form.set('expires_at', String(params.expiresAtUnix));
  form.set('billing_address_collection', 'required');
  form.set('shipping_address_collection[allowed_countries][0]', 'DE');
  form.set('shipping_address_collection[allowed_countries][1]', 'AT');
  form.set('shipping_address_collection[allowed_countries][2]', 'CH');
  form.set('shipping_address_collection[allowed_countries][3]', 'FR');
  form.set('shipping_address_collection[allowed_countries][4]', 'IT');
  form.set('shipping_address_collection[allowed_countries][5]', 'NL');
  form.set('shipping_address_collection[allowed_countries][6]', 'BE');
  form.set('shipping_address_collection[allowed_countries][7]', 'GB');
  form.set('shipping_address_collection[allowed_countries][8]', 'US');

  if (params.customerEmail) {
    form.set('customer_email', params.customerEmail);
  }

  const currency = (params.currency || 'EUR').toLowerCase();
  form.set('line_items[0][price_data][currency]', currency);
  form.set('line_items[0][price_data][unit_amount]', String(Math.max(50, Math.round(params.unitPriceCents))));
  form.set('line_items[0][price_data][product_data][name]', params.artworkTitle);
  if (params.artworkDescription) {
    form.set('line_items[0][price_data][product_data][description]', params.artworkDescription.slice(0, 300));
  }
  form.set('line_items[0][quantity]', String(Math.max(1, params.quantity)));

  if (params.shippingCents > 0) {
    form.set('line_items[1][price_data][currency]', currency);
    form.set('line_items[1][price_data][unit_amount]', String(Math.round(params.shippingCents)));
    form.set(
      'line_items[1][price_data][product_data][name]',
      params.locale === 'de' ? 'Versicherter Kunstversand' : 'Insured Art Shipping',
    );
    form.set('line_items[1][quantity]', '1');
  }

  for (const [k, v] of Object.entries(params.metadata)) {
    form.set(`metadata[${k}]`, v);
  }

  const response = await fetchImpl('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });

  const data = (await response.json()) as { id?: string; url?: string; error?: { message?: string } };
  if (!response.ok || !data.id || !data.url) {
    throw new Error(data.error?.message ?? `Stripe Checkout error (${response.status})`);
  }

  return { id: data.id, url: data.url };
}
