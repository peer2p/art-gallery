import { renderIcon, type Translator } from '@art-gallery/shared';
import { confirmDelete } from './confirmDialog.js';

interface AdminGuestbookEntry {
  id: string;
  authorName: string;
  authorLocation: string | null;
  message: string;
  status: 'pending' | 'approved' | 'hidden';
  artworkTitle: string | null;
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

export async function openGuestbookModerationDialog(options: {
  exhibitionId: string;
  exhibitionTitle: string;
  t: Translator;
}): Promise<void> {
  const { exhibitionId, exhibitionTitle, t } = options;

  const dialog = document.createElement('dialog');
  dialog.className = 'bo-material-dialog';
  dialog.setAttribute('closedby', 'any');

  const render = async () => {
    const res = await fetch(`/api/admin/guestbook?exhibitionId=${encodeURIComponent(exhibitionId)}`, {
      credentials: 'include',
    });
    const data = res.ok ? ((await res.json()) as { items?: AdminGuestbookEntry[] }) : { items: [] };
    const items = data.items ?? [];

    dialog.innerHTML = `
      <div class="bo-material-form">
        <div class="bo-material-header">
          <h2>${renderIcon('book-open', { size: 18 })} ${escapeHtml(t('backoffice.guestbook.title', { title: exhibitionTitle }))}</h2>
          <button type="button" class="bo-btn bo-btn--secondary" data-gb-close>${escapeHtml(t('common.close'))}</button>
        </div>
        <div class="bo-material-body">
        ${
          items.length === 0
            ? `<p style="opacity:0.7;text-align:center;">${escapeHtml(t('backoffice.guestbook.empty'))}</p>`
            : items
                .map(
                  (item) => `
              <div style="border:1px solid #e4e4e7;border-radius:8px;padding:12px;display:flex;flex-direction:column;gap:6px;">
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px;">
                  <strong>${escapeHtml(item.authorName)}</strong>
                  ${item.authorLocation ? `<span style="opacity:0.7;">· ${escapeHtml(item.authorLocation)}</span>` : ''}
                  ${item.artworkTitle ? `<span class="bo-badge">${escapeHtml(item.artworkTitle)}</span>` : ''}
                  <span class="bo-badge" style="margin-left:auto;">${escapeHtml(
                    t(
                      item.status === 'pending'
                        ? 'backoffice.guestbook.statusPending'
                        : item.status === 'hidden'
                          ? 'backoffice.guestbook.statusHidden'
                          : 'backoffice.guestbook.statusApproved',
                    ),
                  )}</span>
                </div>
                <p style="margin:0;font-size:14px;white-space:pre-wrap;">${escapeHtml(item.message)}</p>
                <div style="display:flex;gap:6px;margin-top:4px;">
                  ${
                    item.status !== 'approved'
                      ? `<button type="button" class="bo-btn bo-btn--primary bo-btn--sm" data-gb-status="approved" data-gb-id="${item.id}">${escapeHtml(t('backoffice.guestbook.approve'))}</button>`
                      : ''
                  }
                  ${
                    item.status !== 'hidden'
                      ? `<button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-gb-status="hidden" data-gb-id="${item.id}">${escapeHtml(t('backoffice.guestbook.hide'))}</button>`
                      : ''
                  }
                  <button type="button" class="bo-btn bo-btn--danger bo-btn--sm" data-gb-delete="${item.id}" data-gb-author="${escapeHtml(item.authorName)}">${escapeHtml(t('common.delete'))}</button>
                </div>
              </div>
            `,
                )
                .join('')
        }
        </div>
      </div>
    `;

    dialog.querySelector('[data-gb-close]')?.addEventListener('click', () => dialog.close());
    dialog.querySelectorAll<HTMLButtonElement>('[data-gb-status]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.gbId;
        const status = btn.dataset.gbStatus;
        if (!id || !status) return;
        await fetch(`/api/admin/guestbook/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ status }),
        });
        await render();
      });
    });
    dialog.querySelectorAll<HTMLButtonElement>('[data-gb-delete]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.gbDelete;
        if (!id) return;
        const confirmed = await confirmDelete({
          label: btn.dataset.gbAuthor ?? '',
          t,
        });
        if (!confirmed) return;
        await fetch(`/api/admin/guestbook/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          credentials: 'include',
        });
        await render();
      });
    });
  };

  dialog.addEventListener('close', () => dialog.remove());
  document.body.appendChild(dialog);
  dialog.showModal();
  await render();
}
