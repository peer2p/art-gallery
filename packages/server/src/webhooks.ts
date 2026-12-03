import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { WebhookEventType } from '@art-gallery/shared';
import type { Database } from './db/index.js';
import { instanceSettings } from './db/schema.js';

/**
 * Computes HMAC-SHA256 signature header value for outbound/inbound webhooks.
 */
export function signWebhookPayload(secret: string, timestamp: string, rawBody: string): string {
  const digest = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
  return `sha256=${digest}`;
}

/**
 * Verifies an HMAC-SHA256 webhook signature in constant time with optional replay-window protection.
 */
export function verifyWebhookSignature(
  secret: string,
  timestamp: string | undefined,
  rawBody: string,
  signature: string | undefined,
  maxAgeSec = 300,
): boolean {
  if (!secret || !timestamp || !signature) return false;
  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > maxAgeSec) return false;

  const expected = signWebhookPayload(secret, timestamp, rawBody);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(signature, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * Best-effort outbound webhook dispatcher for gallery events (inquiry.created, sale.created, sale.updated).
 * Never throws or blocks the caller.
 */
export async function dispatchOutboundWebhooks(
  db: Database,
  eventType: WebhookEventType,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  try {
    const [row] = await db.select().from(instanceSettings).where(eq(instanceSettings.id, 1)).limit(1);
    const urls = [
      ...new Set([
        ...(row?.commerceSettings?.outboundWebhookUrls ?? []),
        ...(row?.webhookUrls ?? []),
      ]),
    ].filter((u) => typeof u === 'string' && u.startsWith('http'));

    if (urls.length === 0) return;

    const secret = row?.commerceSettings?.webhookSecret ?? '';
    const timestamp = String(Math.floor(Date.now() / 1000));
    const rawBody = JSON.stringify({
      event: eventType,
      timestamp: new Date().toISOString(),
      data: payload,
    });
    const signature = secret ? signWebhookPayload(secret, timestamp, rawBody) : '';

    await Promise.allSettled(
      urls.map(async (url) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          await fetchImpl(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-ArtGallery-Event': eventType,
              'X-ArtGallery-Timestamp': timestamp,
              ...(signature ? { 'X-ArtGallery-Signature': signature } : {}),
            },
            body: rawBody,
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }
      }),
    );
  } catch {
    // Best-effort delivery; never fail primary gallery requests
  }
}
