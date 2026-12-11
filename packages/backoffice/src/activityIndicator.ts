export type ActivityStateKind = 'idle' | 'busy' | 'success' | 'error';

export interface ActivitySnapshot {
  kind: ActivityStateKind;
  message: string;
  pendingCount: number;
}

export interface ActivityTrackOptions {
  successMessage?: string;
  formatError?: (err: unknown) => string;
  successDurationMs?: number;
  errorDurationMs?: number;
}

/**
 * Tracks concurrent async server actions and notifies a listener with the current
 * busy/success/error state so UI indicators stay accurate without flickering.
 */
export class ActivityTracker {
  private pendingCount = 0;
  private activeLabel = '';
  private snapshot: ActivitySnapshot = { kind: 'idle', message: '', pendingCount: 0 };
  private clearTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<(state: ActivitySnapshot) => void>();

  public get state(): ActivitySnapshot {
    return this.snapshot;
  }

  public subscribe(listener: (state: ActivitySnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(next: ActivitySnapshot): void {
    this.snapshot = next;
    for (const listener of this.listeners) {
      listener(next);
    }
  }

  private cancelTimer(): void {
    if (this.clearTimer !== null) {
      clearTimeout(this.clearTimer);
      this.clearTimer = null;
    }
  }

  private scheduleIdle(durationMs: number): void {
    this.cancelTimer();
    if (durationMs <= 0) return;
    this.clearTimer = setTimeout(() => {
      this.clearTimer = null;
      if (this.pendingCount === 0) {
        this.emit({ kind: 'idle', message: '', pendingCount: 0 });
      }
    }, durationMs);
  }

  public async track<T>(
    label: string,
    action: () => Promise<T>,
    options: ActivityTrackOptions = {},
  ): Promise<T> {
    this.cancelTimer();
    this.pendingCount += 1;
    this.activeLabel = label;
    this.emit({ kind: 'busy', message: label, pendingCount: this.pendingCount });

    try {
      const result = await action();
      this.pendingCount = Math.max(0, this.pendingCount - 1);
      if (this.pendingCount > 0) {
        this.emit({ kind: 'busy', message: this.activeLabel, pendingCount: this.pendingCount });
      } else if (options.successMessage) {
        this.emit({ kind: 'success', message: options.successMessage, pendingCount: 0 });
        this.scheduleIdle(options.successDurationMs ?? 2400);
      } else {
        this.emit({ kind: 'idle', message: '', pendingCount: 0 });
      }
      return result;
    } catch (err) {
      this.pendingCount = Math.max(0, this.pendingCount - 1);
      const errMessage = options.formatError
        ? options.formatError(err)
        : err instanceof Error
          ? err.message
          : String(err);
      if (this.pendingCount > 0) {
        this.emit({ kind: 'busy', message: this.activeLabel, pendingCount: this.pendingCount });
      } else {
        this.emit({ kind: 'error', message: errMessage, pendingCount: 0 });
        this.scheduleIdle(options.errorDurationMs ?? 5000);
      }
      throw err;
    }
  }

  public dispose(): void {
    this.cancelTimer();
    this.listeners.clear();
  }
}

/**
 * Mounts a floating loading indicator pill in `host` backed by a native indeterminate
 * `<progress>` spinner. Only displays while `state.kind === 'busy'`; success/error
 * outcomes are surfaced via the dedicated toast notification region instead.
 */
export function mountActivityBanner(tracker: ActivityTracker, host: HTMLElement): () => void {
  const el = document.createElement('div');
  el.className = 'bo-activity-pill';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  el.hidden = true;

  const spinner = document.createElement('span');
  spinner.className = 'bo-spinner';
  spinner.setAttribute('aria-hidden', 'true');

  const text = document.createElement('span');
  text.className = 'bo-activity-text';

  el.append(spinner, text);
  host.appendChild(el);

  const unsubscribe = tracker.subscribe((state) => {
    if (state.kind !== 'busy') {
      el.hidden = true;
      el.dataset.state = 'idle';
      text.textContent = '';
      return;
    }

    el.hidden = false;
    el.dataset.state = 'busy';
    text.textContent = state.message;
  });

  return () => {
    unsubscribe();
    el.remove();
  };
}

/**
 * Temporarily disables a button and displays a compact inline indeterminate `<progress>` spinner
 * alongside `busyLabel` until the returned restore callback is invoked.
 */
export function setButtonBusy(button: HTMLButtonElement | null, busyLabel: string): () => void {
  if (!button) return () => {};
  const prevHtml = button.innerHTML;
  const prevDisabled = button.disabled;

  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  button.textContent = '';

  const spinner = document.createElement('span');
  spinner.className = 'bo-spinner bo-spinner--sm';
  spinner.setAttribute('aria-hidden', 'true');

  const labelSpan = document.createElement('span');
  labelSpan.textContent = busyLabel;

  button.append(spinner, labelSpan);

  return () => {
    button.disabled = prevDisabled;
    button.removeAttribute('aria-busy');
    button.innerHTML = prevHtml;
  };
}

export interface SectionLoadingOverlay {
  show: (label: string) => void;
  hide: () => void;
  destroy: () => void;
}

/**
 * Mounts an out-of-flow loading overlay inside `host` (e.g. `.bo-main`) so initial
 * loads and section transitions never collapse or shift the page layout.
 */
export function createSectionLoadingOverlay(
  host: HTMLElement,
  contentEl?: HTMLElement | null,
): SectionLoadingOverlay {
  const overlay = document.createElement('div');
  overlay.className = 'bo-section-loading';
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');
  overlay.dataset.visible = 'false';
  overlay.hidden = true;

  const sticky = document.createElement('div');
  sticky.className = 'bo-section-loading-sticky';

  const pill = document.createElement('div');
  pill.className = 'bo-section-loading-pill';

  const spinner = document.createElement('span');
  spinner.className = 'bo-spinner';
  spinner.setAttribute('aria-hidden', 'true');

  const text = document.createElement('span');
  text.className = 'bo-section-loading-text';

  pill.append(spinner, text);
  sticky.appendChild(pill);
  overlay.appendChild(sticky);
  host.appendChild(overlay);

  return {
    show(label: string) {
      text.textContent = label;
      overlay.hidden = false;
      overlay.dataset.visible = 'true';
      contentEl?.setAttribute('aria-busy', 'true');
    },
    hide() {
      overlay.dataset.visible = 'false';
      overlay.hidden = true;
      text.textContent = '';
      contentEl?.removeAttribute('aria-busy');
    },
    destroy() {
      contentEl?.removeAttribute('aria-busy');
      overlay.remove();
    },
  };
}
