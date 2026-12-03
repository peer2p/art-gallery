import { renderIcon, type AppIconName } from './icons.js';

export type AlertVariant = 'info' | 'success' | 'warning' | 'danger';

export interface AlertOptions {
  variant?: AlertVariant;
  title?: string;
  /** Plain text message (HTML-escaped automatically). */
  message?: string;
  /** Optional trusted HTML content rendered inside the alert body (e.g. inline code snippets). */
  html?: string;
  /** Smaller padding/font size for inline hints inside forms or modals. */
  compact?: boolean;
  /** Optional extra CSS class names. */
  className?: string;
}

const ALERT_ICONS: Record<AlertVariant, AppIconName> = {
  info: 'info',
  success: 'badge-check',
  warning: 'alert-triangle',
  danger: 'alert-circle',
};

function escapeHtml(input: string): string {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Renders a Bootstrap-inspired accessible alert box with variant styling and a Lucide icon.
 * Use across Backoffice, Artist Portal, and 3D Viewer for hints, notices, and status feedback.
 */
export function renderAlert(options: AlertOptions): string {
  const variant: AlertVariant = options.variant ?? 'info';
  const role = variant === 'danger' || variant === 'warning' ? 'alert' : 'status';
  const iconName = ALERT_ICONS[variant];
  const classes = [
    'ag-alert',
    `ag-alert--${variant}`,
    options.compact ? 'ag-alert--compact' : '',
    options.className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const titleHtml = options.title
    ? `<div class="ag-alert__title">${escapeHtml(options.title)}</div>`
    : '';
  const bodyHtml = options.html
    ? `<div class="ag-alert__content">${options.html}</div>`
    : `<div class="ag-alert__content">${escapeHtml(options.message ?? '')}</div>`;

  return `<div class="${escapeHtml(classes)}" role="${role}">
    <span class="ag-alert__icon" aria-hidden="true">${renderIcon(iconName, { size: options.compact ? 15 : 17 })}</span>
    <div class="ag-alert__body">${titleHtml}${bodyHtml}</div>
  </div>`;
}
