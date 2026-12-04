import { renderEntityIcon, renderIcon, type TranslationKey, type Translator, type UserRole } from '@art-gallery/shared';
import type { SectionId } from './router.js';

export const ONBOARDING_STORAGE_KEY = 'art-gallery:backoffice-onboarding-dismissed';

export interface OnboardingStep {
  section: SectionId;
  titleKey: TranslationKey;
  descKey: TranslationKey;
  ownerOnly?: boolean;
}

export const BACKOFFICE_ONBOARDING_STEPS: ReadonlyArray<OnboardingStep> = [
  {
    section: 'gallerists',
    titleKey: 'backoffice.onboarding.stepBrandingTitle',
    descKey: 'backoffice.onboarding.stepBrandingDesc',
  },
  {
    section: 'settings',
    titleKey: 'backoffice.onboarding.stepSettingsTitle',
    descKey: 'backoffice.onboarding.stepSettingsDesc',
    ownerOnly: true,
  },
  {
    section: 'artworks',
    titleKey: 'backoffice.onboarding.stepArtworksTitle',
    descKey: 'backoffice.onboarding.stepArtworksDesc',
  },
  {
    section: 'exhibitions',
    titleKey: 'backoffice.onboarding.stepExhibitionsTitle',
    descKey: 'backoffice.onboarding.stepExhibitionsDesc',
  },
  {
    section: 'users',
    titleKey: 'backoffice.onboarding.stepUsersTitle',
    descKey: 'backoffice.onboarding.stepUsersDesc',
  },
];

function escapeHtml(input: string): string {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function isOnboardingDismissed(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(ONBOARDING_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissOnboarding(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

/**
 * Mounts a dismissible first-steps guide into `host` until the user hides it.
 */
export function mountOnboardingBanner(
  host: HTMLElement,
  t: Translator,
  role: UserRole,
  onNavigate: (section: SectionId) => void,
): void {
  if (isOnboardingDismissed()) {
    host.innerHTML = '';
    return;
  }

  const visibleSteps = BACKOFFICE_ONBOARDING_STEPS.filter((step) => !step.ownerOnly || role === 'owner');

  host.innerHTML = `
    <section class="bo-card bo-onboarding-card" role="region" aria-label="${escapeHtml(t('backoffice.onboarding.title'))}">
      <div class="bo-onboarding-header">
        <div>
          <h2 class="bo-heading-icon">${renderIcon('sparkles', { size: 18 })} ${escapeHtml(t('backoffice.onboarding.title'))}</h2>
          <p class="bo-muted" style="margin:4px 0 0;">${escapeHtml(t('backoffice.onboarding.subtitle'))}</p>
        </div>
        <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-dismiss-onboarding>
          ${renderIcon('x', { size: 14 })} ${escapeHtml(t('backoffice.onboarding.dismiss'))}
        </button>
      </div>
      <div class="bo-onboarding-steps">
        ${visibleSteps
          .map(
            (step) => `
          <button type="button" class="bo-onboarding-step" data-onboarding-section="${step.section}">
            <span class="bo-onboarding-step__icon">${renderEntityIcon(step.section, { size: 16 })}</span>
            <span class="bo-onboarding-step__content">
              <strong>${escapeHtml(t(step.titleKey))}</strong>
              <span>${escapeHtml(t(step.descKey))}</span>
            </span>
          </button>
        `,
          )
          .join('')}
      </div>
    </section>
  `;

  host.querySelector('[data-dismiss-onboarding]')?.addEventListener('click', () => {
    dismissOnboarding();
    host.innerHTML = '';
  });

  host.querySelectorAll<HTMLButtonElement>('[data-onboarding-section]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const section = btn.dataset.onboardingSection as SectionId | undefined;
      if (section) {
        onNavigate(section);
      }
    });
  });
}
