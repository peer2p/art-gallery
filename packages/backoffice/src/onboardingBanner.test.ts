// @vitest-environment jsdom
import { createTranslator } from '@art-gallery/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isOnboardingDismissed,
  mountOnboardingBanner,
  ONBOARDING_STORAGE_KEY,
} from './onboardingBanner.js';

describe('Backoffice onboarding banner', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders all 5 onboarding steps for owners and navigates on click', () => {
    const host = document.createElement('div');
    const onNavigate = vi.fn();

    mountOnboardingBanner(host, createTranslator('de'), 'owner', onNavigate);

    const steps = host.querySelectorAll<HTMLButtonElement>('[data-onboarding-section]');
    expect(steps).toHaveLength(5);
    expect(host.textContent).toContain('Erste Schritte');

    const settingsBtn = host.querySelector<HTMLButtonElement>('[data-onboarding-section="settings"]');
    expect(settingsBtn).not.toBeNull();
    settingsBtn?.click();
    expect(onNavigate).toHaveBeenCalledWith('settings');
  });

  it('hides owner-only settings step for staff users', () => {
    const host = document.createElement('div');
    mountOnboardingBanner(host, createTranslator('en'), 'staff', vi.fn());

    const steps = host.querySelectorAll<HTMLButtonElement>('[data-onboarding-section]');
    expect(steps).toHaveLength(4);
    expect(host.querySelector('[data-onboarding-section="settings"]')).toBeNull();
  });

  it('dismisses the banner and persists dismissal in localStorage', () => {
    const host = document.createElement('div');
    mountOnboardingBanner(host, createTranslator('en'), 'owner', vi.fn());
    expect(isOnboardingDismissed()).toBe(false);

    host.querySelector<HTMLButtonElement>('[data-dismiss-onboarding]')?.click();
    expect(isOnboardingDismissed()).toBe(true);
    expect(localStorage.getItem(ONBOARDING_STORAGE_KEY)).toBe('1');
    expect(host.innerHTML).toBe('');

    // Subsequent mount stays empty
    mountOnboardingBanner(host, createTranslator('en'), 'owner', vi.fn());
    expect(host.innerHTML).toBe('');
  });
});
