import { renderIcon, type Translator } from '@art-gallery/shared';
import { attachLightDismissFallback } from './helpDialog.js';

export type ConfirmDialogIcon = Parameters<typeof renderIcon>[0];

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface ConfirmDialogOptions {
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  /** Icon rendered next to the dialog heading (defaults to 'trash' for danger dialogs). */
  icon?: ConfirmDialogIcon | null;
  /** Visual style for the confirm button (defaults to 'danger'). */
  variant?: 'danger' | 'primary';
  /** Optional deterministic id prefix for aria-labelledby / aria-describedby. */
  idPrefix?: string;
  onConfirm?: () => void;
  onCancel?: () => void;
}

export interface ConfirmDeleteOptions {
  /** Human-readable label of the entry being deleted (name, title, email, etc.). */
  label?: string | null;
  /** Optional custom dialog title (defaults to backoffice.confirmDelete.title). */
  title?: string;
  /** Optional custom dialog body (defaults to backoffice.confirmDelete.body / bodyGeneric). */
  body?: string;
  /** Optional custom confirm button label (defaults to common.delete). */
  confirmLabel?: string;
  t: Translator;
}

let nextConfirmDialogSeq = 0;

/**
 * Opens a styled native `<dialog>` confirmation modal following modern dialog semantics:
 * - Native `showModal()` (top layer, inert backdrop, Esc handling, focus return to invoker)
 * - No redundant `role="dialog"` or `aria-modal`
 * - Safe action (Cancel) receives `autofocus` for destructive confirmations
 * - Light-dismiss via `closedby="any"` with pointerdown/pointerup fallback
 * - Reads and resets `dialog.returnValue` on close so stale values never leak
 */
export function openConfirmDialog(opts: ConfirmDialogOptions): HTMLDialogElement {
  const {
    title,
    body,
    confirmLabel,
    cancelLabel,
    variant = 'danger',
    icon = variant === 'danger' ? 'trash' : null,
    idPrefix = `bo-confirm-${++nextConfirmDialogSeq}`,
    onConfirm,
    onCancel,
  } = opts;

  const titleId = `${idPrefix}-title`;
  const bodyId = `${idPrefix}-body`;
  const confirmBtnClass = variant === 'danger' ? 'bo-btn bo-btn--danger' : 'bo-btn bo-btn--primary';

  const dialog = document.createElement('dialog');
  dialog.className = 'bo-confirm-dialog';
  dialog.setAttribute('closedby', 'any');
  dialog.setAttribute('aria-labelledby', titleId);
  dialog.setAttribute('aria-describedby', bodyId);

  dialog.innerHTML = `
    <form class="bo-confirm-form" method="dialog">
      <header class="bo-confirm-header">
        <h1 id="${escapeHtml(titleId)}" class="bo-heading-icon">
          ${icon ? renderIcon(icon, { size: 17 }) : ''}
          <span>${escapeHtml(title)}</span>
        </h1>
      </header>
      <div class="bo-confirm-body">
        <p id="${escapeHtml(bodyId)}">${escapeHtml(body)}</p>
      </div>
      <footer class="bo-confirm-footer">
        <button type="submit" class="bo-btn bo-btn--secondary" value="cancel" autofocus data-confirm-cancel>
          ${escapeHtml(cancelLabel)}
        </button>
        <button type="submit" class="${confirmBtnClass}" value="confirm" data-confirm-accept>
          ${escapeHtml(confirmLabel)}
        </button>
      </footer>
    </form>
  `;

  attachLightDismissFallback(dialog);
  dialog.addEventListener('close', () => {
    const returnVal = dialog.returnValue;
    dialog.returnValue = '';
    dialog.remove();
    if (returnVal === 'confirm') {
      onConfirm?.();
    } else {
      onCancel?.();
    }
  });

  document.body.appendChild(dialog);
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }

  return dialog;
}

/**
 * Promise-based confirmation dialog that resolves to `true` when confirmed and `false` otherwise.
 */
export function confirmAction(opts: Omit<ConfirmDialogOptions, 'onConfirm' | 'onCancel'>): Promise<boolean> {
  return new Promise((resolve) => {
    openConfirmDialog({
      ...opts,
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
    });
  });
}

/**
 * Standardized delete confirmation dialog for backoffice list rows.
 */
export function confirmDelete(opts: ConfirmDeleteOptions): Promise<boolean> {
  const { label, title, body, confirmLabel, t } = opts;
  const trimmedLabel = typeof label === 'string' ? label.trim() : '';
  return confirmAction({
    title: title ?? t('backoffice.confirmDelete.title'),
    body:
      body ??
      (trimmedLabel
        ? t('backoffice.confirmDelete.body', { label: trimmedLabel })
        : t('backoffice.confirmDelete.bodyGeneric')),
    confirmLabel: confirmLabel ?? t('common.delete'),
    cancelLabel: t('common.cancel'),
    variant: 'danger',
    icon: 'trash',
  });
}
