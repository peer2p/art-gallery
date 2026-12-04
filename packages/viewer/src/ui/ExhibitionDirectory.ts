import { renderIcon, renderPropertyIcon, sanitizeHtml, type Translator } from '@art-gallery/shared';
import { applyClientSeoHead, buildClientHomepageSeo } from '../seo.js';
import type { ExhibitionListItem, PublicGallerist } from '../types.js';
import { applyExhibitionTheme } from './dialogUtils.js';

export async function renderExhibitionDirectory(
  container: HTMLElement,
  apiBase: string,
  t: Translator,
  onSelectSlug: (slug: string) => void,
): Promise<void> {
  let exhibitions: ExhibitionListItem[] = [];
  let gallerist: PublicGallerist | null = null;
  let setupRequired = false;

  try {
    const [exRes, galRes, authRes] = await Promise.all([
      fetch(`${apiBase}/api/public/exhibitions`),
      fetch(`${apiBase}/api/public/gallerist`).catch(() => null),
      fetch(`${apiBase}/api/auth/providers`).catch(() => null),
    ]);
    if (exRes.ok) {
      exhibitions = (await exRes.json()) as ExhibitionListItem[];
    }
    if (galRes && galRes.ok) {
      gallerist = (await galRes.json()) as PublicGallerist | null;
    }
    if (authRes && authRes.ok) {
      const authData = (await authRes.json()) as { setupRequired?: boolean };
      setupRequired = Boolean(authData?.setupRequired);
    }
  } catch {
    exhibitions = [];
  }

  if (gallerist?.themeConfig) {
    if (typeof document !== 'undefined' && document.documentElement) {
      applyExhibitionTheme(document.documentElement, gallerist.themeConfig);
    }
    applyExhibitionTheme(container, gallerist.themeConfig);
  }

  const pageTitle = gallerist?.title || t('viewer.directoryTitle');
  const pageSubtitle = gallerist?.subtitle || t('viewer.directorySubtitle');
  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    applyClientSeoHead(
      buildClientHomepageSeo(gallerist, exhibitions, window.location.origin, pageTitle, pageSubtitle),
      document,
    );
  }
  const introHtml = gallerist?.introHtml ? sanitizeHtml(gallerist.introHtml) : '';
  const imprintHtml = gallerist?.imprintHtml ? sanitizeHtml(gallerist.imprintHtml) : '';
  const hasContact = Boolean(
    gallerist?.ownerName ||
      gallerist?.contactEmail ||
      gallerist?.contactPhone ||
      gallerist?.address ||
      gallerist?.openingHours ||
      gallerist?.website,
  );

  container.innerHTML = `
    <main class="ag-directory">
      ${
        setupRequired
          ? `<section class="ag-onboarding-banner" role="region" aria-label="${escapeHtml(t('viewer.onboarding.setupBannerTitle'))}">
              <div class="ag-onboarding-banner__body">
                <h2 class="ag-heading-icon">${renderIcon('sparkles', { size: 18 })} ${escapeHtml(t('viewer.onboarding.setupBannerTitle'))}</h2>
                <p>${escapeHtml(t('viewer.onboarding.setupBannerBody'))}</p>
              </div>
              <a class="ag-btn ag-btn--accent" href="/backoffice">
                ${renderIcon('external-link', { size: 16 })}
                <span>${escapeHtml(t('viewer.onboarding.openBackoffice'))}</span>
              </a>
            </section>`
          : ''
      }
      <header class="ag-dir-header">
        <div class="ag-dir-brand">
          ${gallerist?.logoUrl ? `<img class="ag-dir-logo" src="${escapeHtml(gallerist.logoUrl)}" alt="${escapeHtml(pageTitle)}" />` : ''}
          <div>
            <h1>${escapeHtml(pageTitle)}</h1>
            ${pageSubtitle ? `<p>${escapeHtml(pageSubtitle)}</p>` : ''}
          </div>
        </div>
      </header>

      ${introHtml ? `<section class="ag-gallerist-intro ag-prose">${introHtml}</section>` : ''}

      <section class="ag-exhibition-grid">
        ${
          exhibitions.length === 0
            ? `<div class="ag-empty-onboarding">
                <h2 class="ag-heading-icon">${renderIcon('compass', { size: 20 })} ${escapeHtml(t('viewer.onboarding.emptyTitle'))}</h2>
                <p class="ag-ex-desc">${escapeHtml(t('viewer.onboarding.emptyBody'))}</p>
                <a class="ag-btn ag-btn--primary" href="/backoffice">
                  ${renderIcon('external-link', { size: 16 })}
                  <span>${escapeHtml(t('viewer.onboarding.openBackoffice'))}</span>
                </a>
              </div>`
            : exhibitions
                .map(
                  (ex) => `
                <article class="ag-ex-card">
                  <div class="ag-ex-poster${ex.posterUrl ? ' ag-ex-poster--has-img' : ''}">
                    ${
                      ex.posterUrl
                        ? `<img class="ag-ex-poster-img" src="${escapeHtml(ex.posterUrl)}" alt="${escapeHtml(ex.title)}" loading="lazy" decoding="async" />`
                        : `<span>${escapeHtml(ex.title)}</span>`
                    }
                  </div>
                  <div class="ag-ex-content">
                    <h2>${escapeHtml(ex.title)}</h2>
                    ${ex.subtitle ? `<p class="ag-ex-sub">${escapeHtml(ex.subtitle)}</p>` : ''}
                    <p class="ag-ex-desc">${escapeHtml(ex.description)}</p>
                    <a class="ag-btn ag-btn--primary" href="/${encodeURIComponent(ex.slug)}" data-open-slug="${escapeHtml(ex.slug)}">
                      ${renderIcon('door-open', { size: 17 })}
                      <span>${escapeHtml(t('viewer.enterExhibition'))}</span>
                    </a>
                  </div>
                </article>
              `,
                )
                .join('')
        }
      </section>

      <section class="ag-newsletter-box">
        <div>
          <h2>${escapeHtml(t('viewer.newsletterTitle'))}</h2>
          <p>${escapeHtml(t('viewer.newsletterSubtitle'))}</p>
        </div>
        <form class="ag-newsletter-form" novalidate>
          <div class="ag-field">
            <label for="nl-email">${escapeHtml(t('viewer.newsletterEmailLabel'))}</label>
            <input id="nl-email" name="email" type="email" required autocomplete="email" placeholder="${escapeHtml(t('viewer.newsletterEmailPlaceholder'))}" aria-invalid="false" />
            <div class="error-msg"><span role="img" aria-label="${escapeHtml(t('common.errorPrefix'))}">❌</span> ${escapeHtml(t('viewer.newsletterEmailError'))}</div>
          </div>
          <button type="submit" class="ag-btn ag-btn--accent ag-btn--icon" aria-label="${escapeHtml(t('viewer.newsletterSubmit'))}" title="${escapeHtml(t('viewer.newsletterSubmit'))}">${renderIcon('send', { size: 16 })}</button>
          <p class="ag-form-status" aria-live="polite"></p>
        </form>
      </section>

      ${
        hasContact && gallerist
          ? `<section class="ag-gallerist-contact">
              <h2>${escapeHtml(t('viewer.contactTitle'))}</h2>
              <div class="ag-contact-grid">
                ${gallerist.ownerName ? `<div class="ag-contact-item">${renderPropertyIcon('ownerName')} <strong>${escapeHtml(gallerist.ownerName)}</strong></div>` : ''}
                ${gallerist.contactEmail ? `<div class="ag-contact-item">${renderPropertyIcon('contactEmail')} <a href="mailto:${escapeHtml(gallerist.contactEmail)}">${escapeHtml(gallerist.contactEmail)}</a></div>` : ''}
                ${gallerist.contactPhone ? `<div class="ag-contact-item">${renderPropertyIcon('contactPhone')} <a href="tel:${escapeHtml(gallerist.contactPhone)}">${escapeHtml(gallerist.contactPhone)}</a></div>` : ''}
                ${gallerist.website ? `<div class="ag-contact-item">${renderPropertyIcon('website')} <a href="${escapeHtml(gallerist.website)}" target="_blank" rel="noopener noreferrer">${escapeHtml(gallerist.website)}</a></div>` : ''}
                ${gallerist.address ? `<div class="ag-contact-item">${renderPropertyIcon('address')} <span><span class="ag-contact-label">${escapeHtml(t('viewer.addressLabel'))}:</span> ${escapeHtml(gallerist.address).replaceAll('\n', '<br />')}</span></div>` : ''}
                ${gallerist.openingHours ? `<div class="ag-contact-item">${renderPropertyIcon('openingHours')} <span><span class="ag-contact-label">${escapeHtml(t('viewer.openingHoursLabel'))}:</span> ${escapeHtml(gallerist.openingHours).replaceAll('\n', '<br />')}</span></div>` : ''}
              </div>
            </section>`
          : ''
      }

      ${
        imprintHtml
          ? `<footer class="ag-dir-footer">
              <h3 class="ag-heading-icon">${renderIcon('file-text', { size: 16 })} ${escapeHtml(t('viewer.imprintTitle'))}</h3>
              <div class="ag-prose">${imprintHtml}</div>
            </footer>`
          : ''
      }
    </main>
  `;

  container.querySelectorAll<HTMLAnchorElement>('[data-open-slug]').forEach((link) => {
    link.addEventListener('click', (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
        return;
      }
      const slug = link.dataset.openSlug;
      if (slug) {
        event.preventDefault();
        onSelectSlug(slug);
      }
    });
  });

  const nlForm = container.querySelector<HTMLFormElement>('.ag-newsletter-form');
  nlForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!nlForm.checkValidity()) {
      nlForm.reportValidity();
      return;
    }
    const statusEl = nlForm.querySelector<HTMLParagraphElement>('.ag-form-status');
    const fd = new FormData(nlForm);
    try {
      const res = await fetch(`${apiBase}/api/public/newsletter/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: String(fd.get('email') ?? '') }),
      });
      if (statusEl) {
        statusEl.textContent = res.ok ? t('viewer.newsletterSuccess') : t('viewer.newsletterFailed');
      }
      if (res.ok) nlForm.reset();
    } catch {
      if (statusEl) statusEl.textContent = t('viewer.newsletterOffline');
    }
  });
}

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
