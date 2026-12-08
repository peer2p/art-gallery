import { renderAlert, type Translator } from '@art-gallery/shared';
import { api } from './api.js';
import { enhanceFormAccessibility } from './formUx.js';
import { renderPrimaryCell } from './listController.js';
import { showToast } from './toast.js';
import { confirmDelete } from './confirmDialog.js';

function escapeHtml(input: string): string {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export async function mountExhibitionCallsPanel(
  container: HTMLElement,
  exhibitionId: string,
  t: Translator,
): Promise<void> {
  let statusMsg = '';
  let statusIsError = false;

  const render = async () => {
    const [{ items: calls }, artists] = await Promise.all([
      api.listExhibitionCalls(exhibitionId),
      api.listAll('artists'),
    ]);

    container.innerHTML = `
      <div class="bo-card" style="margin-top: 16px;">
        <h3>${escapeHtml(t('backoffice.calls.title'))}</h3>
        ${statusMsg ? renderAlert({ variant: statusIsError ? 'danger' : 'success', message: statusMsg }) : ''}

        <form data-call-form>
          <div class="bo-row bo-row--3">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.calls.selectArtist'))}</label>
              <select name="artistId" required>
                <option value="">—</option>
                ${artists
                  .map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(String(a.name ?? ''))}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.calls.deadlineLabel'))}</label>
              <input name="deadlineAt" type="date" />
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.calls.maxWorksLabel'))}</label>
              <input name="maxWorks" type="number" min="1" max="200" />
            </div>
          </div>
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.calls.messageLabel'))}</label>
            <input name="message" type="text" />
          </div>
          <div class="bo-checkbox-row">
            <label>
              <input name="allow3dPreview" type="checkbox" checked />
              ${escapeHtml(t('backoffice.calls.allow3dPreview'))}
            </label>
            <label>
              <input name="sendEmail" type="checkbox" checked />
              ${escapeHtml(t('backoffice.calls.sendEmail'))}
            </label>
          </div>
          <div class="bo-form-actions">
            <button type="submit" class="bo-btn bo-btn--primary bo-btn--sm">${escapeHtml(t('backoffice.calls.inviteArtist'))}</button>
          </div>
        </form>

        <div style="margin-top: 16px;">
          ${
            calls.length === 0
              ? `<p class="bo-muted">${escapeHtml(t('backoffice.calls.noCalls'))}</p>`
              : `<table class="bo-table">
                  <thead>
                    <tr>
                      <th>${escapeHtml(t('backoffice.calls.selectArtist'))}</th>
                      <th>${escapeHtml(t('backoffice.calls.deadlineLabel'))}</th>
                      <th>${escapeHtml(t('backoffice.nav.artworks'))}</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    ${calls
                      .map(
                        (call) => `
                      <tr>
                        <td>
                          ${renderPrimaryCell(call.artistName)}
                          ${call.message ? `<div class="bo-muted">${escapeHtml(call.message)}</div>` : ''}
                        </td>
                        <td>${call.deadlineAt ? escapeHtml(call.deadlineAt.slice(0, 10)) : '—'}</td>
                        <td>
                          <span class="bo-badge">${escapeHtml(t('backoffice.calls.submissionsCount', { count: call.submissions.length }))}</span>
                          ${
                            call.submissions.length > 0
                              ? `<div class="bo-muted">${call.submissions.map((s) => escapeHtml(s.artworkTitle)).join(', ')}</div>`
                              : ''
                          }
                        </td>
                        <td>
                          <button type="button" class="bo-btn bo-btn--danger bo-btn--sm" data-delete-call="${escapeHtml(call.id)}" data-call-label="${escapeHtml(call.artistName)}">${escapeHtml(t('common.delete'))}</button>
                        </td>
                      </tr>
                    `,
                      )
                      .join('')}
                  </tbody>
                </table>`
          }
        </div>
      </div>
    `;

    enhanceFormAccessibility(container);
    container.querySelector<HTMLFormElement>('[data-call-form]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget as HTMLFormElement);
      const artistId = String(fd.get('artistId') ?? '').trim();
      if (!artistId) return;
      const deadlineRaw = String(fd.get('deadlineAt') ?? '').trim();
      const maxWorksRaw = String(fd.get('maxWorks') ?? '').trim();
      try {
        await api.createExhibitionCall(exhibitionId, {
          artistId,
          message: String(fd.get('message') ?? '').trim(),
          maxWorks: maxWorksRaw ? Number(maxWorksRaw) : null,
          deadlineAt: deadlineRaw ? new Date(`${deadlineRaw}T23:59:59Z`).toISOString() : null,
          allow3dPreview: fd.get('allow3dPreview') === 'on',
          sendEmail: fd.get('sendEmail') === 'on',
        });
        statusMsg = t('backoffice.calls.created');
        statusIsError = false;
        showToast({ variant: 'success', message: statusMsg });
      } catch (err) {
        statusMsg = err instanceof Error ? err.message : 'Failed to create call';
        statusIsError = true;
        showToast({ variant: 'error', message: statusMsg });
      }
      await render();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-delete-call]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const confirmed = await confirmDelete({
          label: btn.dataset.callLabel ?? '',
          t,
        });
        if (!confirmed) return;
        await api.deleteExhibitionCall(exhibitionId, btn.dataset.deleteCall!);
        await render();
      });
    });
  };

  await render();
}
