import type { Translator } from '@art-gallery/shared';
import type { ExhibitionListItem } from '../types.js';

export async function renderExhibitionDirectory(
  container: HTMLElement,
  apiBase: string,
  t: Translator,
  onSelectSlug: (slug: string) => void,
): Promise<void> {
  let exhibitions: ExhibitionListItem[] = [];

  try {
    const res = await fetch(`${apiBase}/api/public/exhibitions`);
    if (res.ok) {
      exhibitions = (await res.json()) as ExhibitionListItem[];
    }
  } catch {
    exhibitions = [];
  }

  container.innerHTML = `
    <div class="ag-directory">
      <header class="ag-dir-header">
        <div>
          <span class="ag-kicker">${escapeHtml(t('viewer.kicker'))}</span>
          <h1>${escapeHtml(t('viewer.directoryTitle'))}</h1>
          <p>${escapeHtml(t('viewer.directorySubtitle'))}</p>
        </div>
        <a class="ag-btn ag-btn--secondary" href="/backoffice/">${escapeHtml(t('common.backoffice'))}</a>
      </header>

      <section class="ag-exhibition-grid">
        ${
          exhibitions.length === 0
            ? `<p class="ag-ex-desc">${escapeHtml(t('viewer.noExhibitions'))}</p>`
            : exhibitions
                .map(
                  (ex) => `
                <article class="ag-ex-card">
                  <div class="ag-ex-poster" ${ex.posterUrl ? `style="background-image:url('${ex.posterUrl}')"` : ''}>
                    ${!ex.posterUrl ? `<span>${escapeHtml(ex.title)}</span>` : ''}
                  </div>
                  <div class="ag-ex-content">
                    <h2>${escapeHtml(ex.title)}</h2>
                    ${ex.subtitle ? `<p class="ag-ex-sub">${escapeHtml(ex.subtitle)}</p>` : ''}
                    <p class="ag-ex-desc">${escapeHtml(ex.description)}</p>
                    <button type="button" class="ag-btn ag-btn--primary" data-open-slug="${escapeHtml(ex.slug)}">
                      ${escapeHtml(t('viewer.enterExhibition'))}
                    </button>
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
          <button type="submit" class="ag-btn ag-btn--accent">${escapeHtml(t('viewer.newsletterSubmit'))}</button>
          <p class="ag-form-status" aria-live="polite"></p>
        </form>
      </section>
    </div>
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-open-slug]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const slug = btn.dataset.openSlug;
      if (slug) onSelectSlug(slug);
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
