import {
  renderIcon,
  type ExhibitionThemeConfig,
  type SupportedLocale,
  type Translator,
} from '@art-gallery/shared';
import { applyExhibitionTheme, enableDialogLightDismissFallback } from './dialogUtils.js';

export interface GuestbookEntryItem {
  id: string;
  artworkId: string | null;
  authorName: string;
  authorLocation: string | null;
  message: string;
  createdAt: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export class GuestbookDrawer {
  private readonly dialog: HTMLDialogElement;

  constructor(
    private readonly exhibitionSlug: string,
    private readonly apiBase: string,
    private readonly locale: SupportedLocale,
    private readonly t: Translator,
    theme?: ExhibitionThemeConfig,
  ) {
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'ag-share-dialog ag-guestbook-dialog';
    this.dialog.setAttribute('closedby', 'any');
    enableDialogLightDismissFallback(this.dialog);
    if (theme) {
      applyExhibitionTheme(this.dialog, theme);
    }
    document.body.appendChild(this.dialog);
  }

  async open(options?: { artworkId?: string; artworkTitle?: string }): Promise<void> {
    const artworkId = options?.artworkId ?? null;
    const heading = options?.artworkTitle
      ? this.t('viewer.commentsTitle', { title: options.artworkTitle })
      : this.t('viewer.guestbookTitle');

    this.dialog.innerHTML = `
      <div class="ag-share-shell ag-guestbook-shell">
        <div class="ag-share-header">
          <h2>${renderIcon('book-open', { size: 18 })} ${escapeHtml(heading)}</h2>
          <button type="button" class="ag-icon-btn" data-gb-close aria-label="${escapeHtml(this.t('common.close'))}" title="${escapeHtml(this.t('common.close'))}">
            ${renderIcon('x', { size: 16 })}
          </button>
        </div>
        <form class="ag-guestbook-form" data-gb-form>
          <div class="ag-gb-row">
            <input name="authorName" type="text" required maxlength="120" placeholder="${escapeHtml(this.t('viewer.guestbookNamePlaceholder'))}" />
            <input name="authorLocation" type="text" maxlength="120" placeholder="${escapeHtml(this.t('viewer.guestbookLocationPlaceholder'))}" />
          </div>
          <textarea name="message" rows="3" required minlength="2" maxlength="2000" placeholder="${escapeHtml(this.t('viewer.guestbookMessagePlaceholder'))}"></textarea>
          <input name="honeypot" type="text" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px;opacity:0;" />
          <div class="ag-gb-submit-row">
            <button type="submit" class="ag-btn ag-btn--accent" data-gb-submit>${escapeHtml(this.t('viewer.guestbookSubmit'))}</button>
            <span class="ag-gb-status" data-gb-status aria-live="polite"></span>
          </div>
        </form>
        <div class="ag-guestbook-list" data-gb-list>
          <p class="ag-gb-empty">${escapeHtml(this.t('common.loading'))}</p>
        </div>
      </div>
    `;

    this.dialog.querySelector('[data-gb-close]')?.addEventListener('click', () => this.dialog.close());
    this.dialog.showModal();

    const listEl = this.dialog.querySelector<HTMLElement>('[data-gb-list]');
    const form = this.dialog.querySelector<HTMLFormElement>('[data-gb-form]');
    const statusEl = this.dialog.querySelector<HTMLElement>('[data-gb-status]');
    const submitBtn = this.dialog.querySelector<HTMLButtonElement>('[data-gb-submit]');

    const renderEntries = (items: GuestbookEntryItem[]) => {
      if (!listEl) return;
      if (items.length === 0) {
        listEl.innerHTML = `<p class="ag-gb-empty">${escapeHtml(this.t('viewer.guestbookEmpty'))}</p>`;
        return;
      }
      listEl.innerHTML = items
        .map((item) => {
          const dateStr = new Date(item.createdAt).toLocaleDateString(this.locale === 'de' ? 'de-DE' : 'en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          });
          return `
            <article class="ag-gb-entry">
              <div class="ag-gb-entry-meta">
                <strong>${escapeHtml(item.authorName)}</strong>
                ${item.authorLocation ? `<span>· ${escapeHtml(item.authorLocation)}</span>` : ''}
                <time>${escapeHtml(dateStr)}</time>
              </div>
              <p>${escapeHtml(item.message)}</p>
            </article>
          `;
        })
        .join('');
    };

    const loadEntries = async () => {
      try {
        const qs = artworkId ? `?artworkId=${encodeURIComponent(artworkId)}` : '';
        const res = await fetch(
          `${this.apiBase}/api/public/exhibitions/${encodeURIComponent(this.exhibitionSlug)}/guestbook${qs}`,
          { credentials: 'include' },
        );
        if (!res.ok) {
          renderEntries([]);
          return;
        }
        const data = (await res.json()) as { items?: GuestbookEntryItem[] };
        renderEntries(data.items ?? []);
      } catch {
        renderEntries([]);
      }
    };

    await loadEntries();

    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!submitBtn || !statusEl) return;
      const fd = new FormData(form);
      submitBtn.disabled = true;
      statusEl.textContent = '';

      try {
        const res = await fetch(
          `${this.apiBase}/api/public/exhibitions/${encodeURIComponent(this.exhibitionSlug)}/guestbook`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              artworkId,
              authorName: String(fd.get('authorName') || '').trim(),
              authorLocation: String(fd.get('authorLocation') || '').trim() || null,
              message: String(fd.get('message') || '').trim(),
              honeypot: String(fd.get('honeypot') || ''),
            }),
          },
        );
        if (res.ok) {
          const data = (await res.json()) as { status?: string };
          form.reset();
          statusEl.textContent =
            data.status === 'pending'
              ? this.t('viewer.guestbookPendingNotice')
              : this.t('viewer.guestbookSuccess');
          if (data.status !== 'pending') {
            await loadEntries();
          }
        } else {
          statusEl.textContent = this.t('viewer.guestbookError');
        }
      } catch {
        statusEl.textContent = this.t('viewer.guestbookError');
      } finally {
        submitBtn.disabled = false;
      }
    });
  }

  dispose(): void {
    if (this.dialog.open) this.dialog.close();
    this.dialog.remove();
  }
}
