import { describe, expect, it, vi } from 'vitest';
import { ActivityTracker } from './activityIndicator.js';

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
});
