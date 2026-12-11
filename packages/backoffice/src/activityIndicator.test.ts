// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { ActivityTracker, createSectionLoadingOverlay, mountActivityBanner } from './activityIndicator.js';

describe('@art-gallery/backoffice ActivityTracker', () => {
  it('transitions idle -> busy -> success -> idle for tracked server actions', async () => {
    vi.useFakeTimers();
    const tracker = new ActivityTracker();
    const states: string[] = [];
    tracker.subscribe((s) => states.push(`${s.kind}:${s.message}:${s.pendingCount}`));

    let resolveAction!: (val: string) => void;
    const promise = tracker.track(
      'Saving…',
      () => new Promise<string>((resolve) => { resolveAction = resolve; }),
      { successMessage: 'Saved', successDurationMs: 1000 },
    );

    expect(tracker.state).toEqual({ kind: 'busy', message: 'Saving…', pendingCount: 1 });

    resolveAction('ok');
    await expect(promise).resolves.toBe('ok');
    expect(tracker.state).toEqual({ kind: 'success', message: 'Saved', pendingCount: 0 });

    vi.advanceTimersByTime(1000);
    expect(tracker.state).toEqual({ kind: 'idle', message: '', pendingCount: 0 });
    expect(states).toEqual(['idle::0', 'busy:Saving…:1', 'success:Saved:0', 'idle::0']);

    tracker.dispose();
    vi.useRealTimers();
  });

  it('stays busy while concurrent actions are in flight and reports errors cleanly', async () => {
    vi.useFakeTimers();
    const tracker = new ActivityTracker();

    let resolveFirst!: () => void;
    let rejectSecond!: (err: Error) => void;

    const p1 = tracker.track('Uploading…', () => new Promise<void>((r) => { resolveFirst = r; }));
    const p2 = tracker.track(
      'Saving…',
      () => new Promise<void>((_, rej) => { rejectSecond = rej; }),
      { formatError: (e) => `Failed: ${(e as Error).message}`, errorDurationMs: 2000 },
    );

    expect(tracker.state.pendingCount).toBe(2);
    expect(tracker.state.kind).toBe('busy');

    resolveFirst();
    await p1;
    // Still busy because p2 is in flight
    expect(tracker.state.kind).toBe('busy');
    expect(tracker.state.pendingCount).toBe(1);

    rejectSecond(new Error('Network down'));
    await expect(p2).rejects.toThrow('Network down');
    expect(tracker.state).toEqual({ kind: 'error', message: 'Failed: Network down', pendingCount: 0 });

    vi.advanceTimersByTime(2000);
    expect(tracker.state.kind).toBe('idle');

    tracker.dispose();
    vi.useRealTimers();
  });

  it('shows the bottom activity banner only while busy and hides it on success/error', async () => {
    const tracker = new ActivityTracker();
    const host = document.createElement('div');
    const unmount = mountActivityBanner(tracker, host);
    const pill = host.querySelector<HTMLElement>('.bo-activity-pill')!;

    expect(pill.hidden).toBe(true);

    let resolveSave!: () => void;
    const p = tracker.track(
      'Saving…',
      () => new Promise<void>((r) => { resolveSave = r; }),
      { successMessage: 'Saved', successDurationMs: 2000 },
    );
    expect(pill.hidden).toBe(false);
    expect(pill.dataset.state).toBe('busy');

    resolveSave();
    await p;
    expect(pill.hidden).toBe(true);

    unmount();
    tracker.dispose();
  });

  it('toggles the out-of-flow section loading overlay without altering content markup', () => {
    const host = document.createElement('main');
    const content = document.createElement('div');
    content.innerHTML = '<section>Existing content</section>';
    host.appendChild(content);

    const overlay = createSectionLoadingOverlay(host, content);
    const el = host.querySelector<HTMLElement>('.bo-section-loading')!;
    const text = el.querySelector<HTMLElement>('.bo-section-loading-text')!;

    expect(el.hidden).toBe(true);
    expect(el.dataset.visible).toBe('false');
    expect(content.getAttribute('aria-busy')).toBeNull();

    overlay.show('Loading…');
    expect(el.hidden).toBe(false);
    expect(el.dataset.visible).toBe('true');
    expect(text.textContent).toBe('Loading…');
    expect(content.getAttribute('aria-busy')).toBe('true');
    expect(content.innerHTML).toBe('<section>Existing content</section>');

    overlay.hide();
    expect(el.hidden).toBe(true);
    expect(el.dataset.visible).toBe('false');
    expect(content.getAttribute('aria-busy')).toBeNull();

    overlay.destroy();
    expect(host.querySelector('.bo-section-loading')).toBeNull();
  });
});
