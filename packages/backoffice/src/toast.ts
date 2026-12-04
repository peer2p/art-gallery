import { renderIcon } from '@art-gallery/shared';

export type ToastVariant = 'success' | 'error';

export interface ToastOptions {
  variant: ToastVariant;
  message: string;
  durationMs?: number;
}

export interface ToastLabels {
  regionLabel: string;
  closeLabel: string;
}

const DEFAULT_DURATION_MS: Record<ToastVariant, number> = {
  success: 4000,
  error: 6500,
};

interface ActiveToast {
  el: HTMLElement;
  closeBtn: HTMLButtonElement;
  timer: ReturnType<typeof setTimeout> | null;
  remainingMs: number;
  startedAt: number;
  paused: boolean;
}

type AriaNotifyDocument = Document & {
  ariaNotify?: (message: string, options?: { priority?: 'normal' | 'high' }) => void;
};

/**
 * Manages accessible, stackable toast notifications backed by `popover="manual"`
 * (with graceful fixed-position fallback) and `ariaNotify` / live-region announcements.
 */
export class ToastManager {
  private host: HTMLElement;
  private region: HTMLElement | null = null;
  private liveRegion: HTMLElement | null = null;
  private labels: ToastLabels;
  private toasts: ActiveToast[] = [];
  private priorFocus: HTMLElement | null = null;

  public constructor(host: HTMLElement = document.body, labels?: Partial<ToastLabels>) {
    this.host = host;
    this.labels = {
      regionLabel: labels?.regionLabel ?? '',
      closeLabel: labels?.closeLabel ?? '',
    };
  }

  public setLabels(labels: Partial<ToastLabels>): void {
    if (labels.regionLabel !== undefined) {
      this.labels.regionLabel = labels.regionLabel;
      if (this.region && labels.regionLabel) {
        this.region.setAttribute('aria-label', labels.regionLabel);
      }
    }
    if (labels.closeLabel !== undefined) {
      this.labels.closeLabel = labels.closeLabel;
    }
  }

  private ensureRegion(): HTMLElement {
    if (this.region && this.region.isConnected) {
      return this.region;
    }

    const region = document.createElement('div');
    region.className = 'bo-toast-region';
    region.setAttribute('role', 'region');
    if (this.labels.regionLabel) {
      region.setAttribute('aria-label', this.labels.regionLabel);
    }
    region.setAttribute('popover', 'manual');

    const live = document.createElement('div');
    live.className = 'bo-visually-hidden';
    live.setAttribute('aria-live', 'polite');
    live.setAttribute('aria-atomic', 'true');
    this.host.appendChild(live);
    this.host.appendChild(region);

    this.liveRegion = live;
    this.region = region;
    return region;
  }

  private openRegionPopover(region: HTMLElement): void {
    const pop = region as HTMLElement & { showPopover?: () => void };
    if (typeof pop.showPopover === 'function') {
      try {
        if (!region.matches(':popover-open')) {
          pop.showPopover();
        }
      } catch {
        // Fallback to fixed positioning via CSS class
      }
    }
    region.dataset.open = 'true';
  }

  private closeRegionPopoverIfEmpty(): void {
    if (!this.region || this.toasts.length > 0) return;
    const pop = this.region as HTMLElement & { hidePopover?: () => void };
    if (typeof pop.hidePopover === 'function') {
      try {
        if (this.region.matches(':popover-open')) {
          pop.hidePopover();
        }
      } catch {
        // Ignore if already closed
      }
    }
    delete this.region.dataset.open;
  }

  private announce(message: string, variant: ToastVariant): void {
    const doc = document as AriaNotifyDocument;
    if (typeof doc.ariaNotify === 'function') {
      try {
        doc.ariaNotify(message, { priority: variant === 'error' ? 'high' : 'normal' });
        return;
      } catch {
        // Fall back to live region
      }
    }
    if (this.liveRegion) {
      this.liveRegion.setAttribute('aria-live', variant === 'error' ? 'assertive' : 'polite');
      this.liveRegion.textContent = '';
      // Ensure screen readers detect repeated identical messages
      this.liveRegion.textContent = message;
    }
  }

  private startTimer(entry: ActiveToast): void {
    if (entry.remainingMs <= 0 || entry.paused) return;
    entry.startedAt = Date.now();
    entry.timer = setTimeout(() => {
      entry.timer = null;
      this.dismissEntry(entry, false);
    }, entry.remainingMs);
  }

  private pauseTimer(entry: ActiveToast): void {
    entry.paused = true;
    if (entry.timer !== null) {
      clearTimeout(entry.timer);
      entry.timer = null;
      const elapsed = Date.now() - entry.startedAt;
      entry.remainingMs = Math.max(400, entry.remainingMs - elapsed);
    }
  }

  private resumeTimer(entry: ActiveToast): void {
    if (!entry.paused) return;
    entry.paused = false;
    this.startTimer(entry);
  }

  private dismissEntry(entry: ActiveToast, manual: boolean): void {
    const idx = this.toasts.indexOf(entry);
    if (idx === -1) return;

    if (entry.timer !== null) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }

    const hadFocus = entry.el.contains(document.activeElement);
    this.toasts.splice(idx, 1);
    entry.el.remove();
    this.closeRegionPopoverIfEmpty();

    if (manual && hadFocus) {
      const next = this.toasts[idx] ?? this.toasts[idx - 1];
      if (next) {
        next.closeBtn.focus();
      } else if (this.priorFocus && this.priorFocus.isConnected) {
        this.priorFocus.focus();
      }
    }
  }

  public show(options: ToastOptions): () => void {
    const region = this.ensureRegion();
    if (document.activeElement instanceof HTMLElement && !region.contains(document.activeElement)) {
      this.priorFocus = document.activeElement;
    }

    const toastEl = document.createElement('div');
    toastEl.className = `bo-toast bo-toast--${options.variant}`;
    toastEl.dataset.toastVariant = options.variant;

    const iconWrap = document.createElement('span');
    iconWrap.className = 'bo-toast__icon';
    iconWrap.setAttribute('aria-hidden', 'true');
    iconWrap.innerHTML =
      options.variant === 'success'
        ? renderIcon('badge-check', { size: 18 })
        : renderIcon('alert-circle', { size: 18 });

    const body = document.createElement('div');
    body.className = 'bo-toast__message';
    body.textContent = options.message;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'bo-toast__close';
    if (this.labels.closeLabel) {
      closeBtn.setAttribute('aria-label', this.labels.closeLabel);
      closeBtn.title = this.labels.closeLabel;
    }
    closeBtn.innerHTML = renderIcon('x', { size: 15 });

    toastEl.append(iconWrap, body, closeBtn);
    region.appendChild(toastEl);
    this.openRegionPopover(region);

    const durationMs = options.durationMs ?? DEFAULT_DURATION_MS[options.variant];
    const entry: ActiveToast = {
      el: toastEl,
      closeBtn,
      timer: null,
      remainingMs: durationMs,
      startedAt: Date.now(),
      paused: false,
    };
    this.toasts.push(entry);

    closeBtn.addEventListener('click', () => this.dismissEntry(entry, true));
    toastEl.addEventListener('mouseenter', () => this.pauseTimer(entry));
    toastEl.addEventListener('mouseleave', () => {
      if (!toastEl.contains(document.activeElement)) {
        this.resumeTimer(entry);
      }
    });
    toastEl.addEventListener('focusin', () => this.pauseTimer(entry));
    toastEl.addEventListener('focusout', (ev) => {
      const nextTarget = ev.relatedTarget as Node | null;
      if (!nextTarget || !toastEl.contains(nextTarget)) {
        this.resumeTimer(entry);
      }
    });

    this.startTimer(entry);
    this.announce(options.message, options.variant);

    return () => this.dismissEntry(entry, false);
  }

  public clearAll(): void {
    for (const entry of [...this.toasts]) {
      this.dismissEntry(entry, false);
    }
  }

  public dispose(): void {
    this.clearAll();
    this.region?.remove();
    this.liveRegion?.remove();
    this.region = null;
    this.liveRegion = null;
  }
}

let defaultManager: ToastManager | null = null;

function getDefaultToastManager(): ToastManager {
  if (!defaultManager) {
    defaultManager = new ToastManager(document.body);
  }
  return defaultManager;
}

export function configureToastLabels(labels: Partial<ToastLabels>): void {
  getDefaultToastManager().setLabels(labels);
}

export function showToast(options: ToastOptions): () => void {
  return getDefaultToastManager().show(options);
}
