// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastManager } from './toast.js';

describe('ToastManager', () => {
  let host: HTMLDivElement;
  let manager: ToastManager;

  beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement('div');
    document.body.appendChild(host);
    manager = new ToastManager(host, {
      regionLabel: 'Notifications',
      closeLabel: 'Close',
    });
  });

  afterEach(() => {
    manager.dispose();
    host.remove();
    vi.useRealTimers();
  });

  it('renders success and error toasts in a popover="manual" region and auto-dismisses', () => {
    manager.show({ variant: 'success', message: 'Saved successfully', durationMs: 2000 });
    manager.show({ variant: 'error', message: 'Save failed', durationMs: 4000 });

    const region = host.querySelector<HTMLElement>('.bo-toast-region')!;
    expect(region).not.toBeNull();
    expect(region.getAttribute('role')).toBe('region');
    expect(region.getAttribute('aria-label')).toBe('Notifications');
    expect(region.getAttribute('popover')).toBe('manual');
    expect(region.dataset.open).toBe('true');

    const toasts = region.querySelectorAll<HTMLElement>('.bo-toast');
    expect(toasts).toHaveLength(2);
    expect(toasts[0]?.dataset.toastVariant).toBe('success');
    expect(toasts[0]?.textContent).toContain('Saved successfully');
    expect(toasts[1]?.dataset.toastVariant).toBe('error');
    expect(toasts[1]?.textContent).toContain('Save failed');

    vi.advanceTimersByTime(2000);
    expect(region.querySelectorAll('.bo-toast')).toHaveLength(1);

    vi.advanceTimersByTime(2000);
    expect(region.querySelectorAll('.bo-toast')).toHaveLength(0);
    expect(region.dataset.open).toBeUndefined();
  });

  it('pauses auto-dismiss while hovered or focused and resumes afterward', () => {
    manager.show({ variant: 'success', message: 'Saved', durationMs: 1000 });
    const toast = host.querySelector<HTMLElement>('.bo-toast')!;

    toast.dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(5000);
    expect(host.querySelectorAll('.bo-toast')).toHaveLength(1);

    toast.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(1100);
    expect(host.querySelectorAll('.bo-toast')).toHaveLength(0);
  });

  it('supports manual dismissal via close button and restores focus cleanly', () => {
    const triggerBtn = document.createElement('button');
    host.appendChild(triggerBtn);
    triggerBtn.focus();

    manager.show({ variant: 'success', message: 'First', durationMs: 5000 });
    const closeBtn = host.querySelector<HTMLButtonElement>('.bo-toast__close')!;
    expect(closeBtn.getAttribute('aria-label')).toBe('Close');

    closeBtn.focus();
    closeBtn.click();

    expect(host.querySelectorAll('.bo-toast')).toHaveLength(0);
    expect(document.activeElement).toBe(triggerBtn);
  });

  it('announces toast messages in the ARIA live region with appropriate politeness', () => {
    manager.show({ variant: 'success', message: 'Changes saved', durationMs: 3000 });
    const live = host.querySelector<HTMLElement>('[aria-live]')!;
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(live.textContent).toBe('Changes saved');

    manager.show({ variant: 'error', message: 'Network error', durationMs: 3000 });
    expect(live.getAttribute('aria-live')).toBe('assertive');
    expect(live.textContent).toBe('Network error');
  });
});
