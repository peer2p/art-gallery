import type { TranslationKey, Translator } from '@art-gallery/shared';

export type BadgeTone = 'success' | 'info' | 'warning' | 'danger' | 'neutral';

export type StatusBadgeKind =
  | 'exhibition'
  | 'sale'
  | 'inquiry'
  | 'subscriber'
  | 'active';

interface BadgeSpec {
  labelKey: TranslationKey;
  tone: BadgeTone;
}

const EXHIBITION_STATUS_MAP: Record<string, BadgeSpec> = {
  published: { labelKey: 'exhibitionStatus.published', tone: 'success' },
  scheduled: { labelKey: 'exhibitionStatus.scheduled', tone: 'info' },
  draft: { labelKey: 'exhibitionStatus.draft', tone: 'neutral' },
  archived: { labelKey: 'exhibitionStatus.archived', tone: 'warning' },
};

const SALE_STATUS_MAP: Record<string, BadgeSpec> = {
  for_sale: { labelKey: 'saleStatus.for_sale', tone: 'success' },
  reserved: { labelKey: 'saleStatus.reserved', tone: 'warning' },
  sold: { labelKey: 'saleStatus.sold', tone: 'danger' },
  not_for_sale: { labelKey: 'saleStatus.not_for_sale', tone: 'neutral' },
};

const INQUIRY_STATUS_MAP: Record<string, BadgeSpec> = {
  new: { labelKey: 'inquiryStatus.new', tone: 'info' },
  contacted: { labelKey: 'inquiryStatus.contacted', tone: 'info' },
  replied: { labelKey: 'inquiryStatus.replied', tone: 'success' },
  reserved: { labelKey: 'inquiryStatus.reserved', tone: 'warning' },
  won: { labelKey: 'inquiryStatus.won', tone: 'success' },
  lost: { labelKey: 'inquiryStatus.lost', tone: 'neutral' },
  closed: { labelKey: 'inquiryStatus.closed', tone: 'neutral' },
  spam: { labelKey: 'inquiryStatus.spam', tone: 'danger' },
};

const SUBSCRIBER_STATUS_MAP: Record<string, BadgeSpec> = {
  confirmed: { labelKey: 'subscriberStatus.confirmed', tone: 'success' },
  pending: { labelKey: 'subscriberStatus.pending', tone: 'warning' },
  unsubscribed: { labelKey: 'subscriberStatus.unsubscribed', tone: 'neutral' },
};

const ACTIVE_STATUS_MAP: Record<string, BadgeSpec> = {
  active: { labelKey: 'activeStatus.active', tone: 'success' },
  inactive: { labelKey: 'activeStatus.inactive', tone: 'neutral' },
};

const MAPS: Record<StatusBadgeKind, Record<string, BadgeSpec>> = {
  exhibition: EXHIBITION_STATUS_MAP,
  sale: SALE_STATUS_MAP,
  inquiry: INQUIRY_STATUS_MAP,
  subscriber: SUBSCRIBER_STATUS_MAP,
  active: ACTIVE_STATUS_MAP,
};

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderBadge(label: string, tone: BadgeTone): string {
  return `<span class="bo-badge bo-badge--${tone}">${escapeHtml(label)}</span>`;
}

export function renderStatusBadge(kind: StatusBadgeKind, rawValue: unknown, t: Translator): string {
  const key =
    kind === 'active'
      ? rawValue
        ? 'active'
        : 'inactive'
      : String(rawValue ?? '').trim();

  const spec = MAPS[kind][key];
  if (spec) {
    return renderBadge(t(spec.labelKey), spec.tone);
  }
  return renderBadge(key || t('common.none'), 'neutral');
}

export function renderPlacementBadge(placementCount: number, t: Translator): string {
  return placementCount > 0
    ? renderBadge(t('backoffice.artworks.placedBadge', { count: placementCount }), 'success')
    : renderBadge(t('backoffice.artworks.notPlacedBadge'), 'neutral');
}

export function renderCountBadge(count: number): string {
  const safeCount = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  return `<span class="bo-badge bo-badge--count">${safeCount}</span>`;
}
