import {
  renderAlert,
  renderEntityIcon,
  renderIcon,
  renderPropertyIcon,
  type Translator,
  type UserRole,
} from '@art-gallery/shared';
import { api, type ApiEntity } from './api.js';
import { renderPrimaryCell } from './listController.js';
import { bindHelpTriggers, renderHelpButton } from './helpDialog.js';
import { enhanceFormAccessibility } from './formUx.js';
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

type UserSortKey = 'name' | 'email' | 'role' | 'status' | 'artistName' | 'lastLoginAt';

export async function mountUsersPanel(
  container: HTMLElement,
  t: Translator,
  callerRole: UserRole,
): Promise<void> {
  let statusMsg = '';
  let statusIsError = false;
  let sortBy: UserSortKey = 'name';
  let sortDir: 'asc' | 'desc' = 'asc';
  const filters: Record<string, string> = {};

  let allUsers: Awaited<ReturnType<typeof api.listUsers>>['items'] = [];
  let allArtists: ApiEntity[] = [];

  const fetchData = async () => {
    const [uRes, aRes] = await Promise.all([api.listUsers(), api.listAll('artists')]);
    allUsers = uRes.items;
    allArtists = aRes;
  };

  const render = () => {
    const isOwner = callerRole === 'owner';
    const artistsWithEmail = allArtists.filter((a) => typeof a.email === 'string' && a.email.trim().length > 0);

    const filtered = allUsers.filter((u) => {
      if (filters.name && !(u.name || '').toLowerCase().includes(filters.name.toLowerCase())) return false;
      if (filters.email && !u.email.toLowerCase().includes(filters.email.toLowerCase())) return false;
      if (filters.role && u.role !== filters.role) return false;
      if (filters.status && u.status !== filters.status) return false;
      if (filters.artistName && !(u.artistName || '').toLowerCase().includes(filters.artistName.toLowerCase())) {
        return false;
      }
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      const av = String(a[sortBy] ?? '').toLowerCase();
      const bv = String(b[sortBy] ?? '').toLowerCase();
      const cmp = av.localeCompare(bv);
      return sortDir === 'asc' ? cmp : -cmp;
    });

    const hasFilters = Object.values(filters).some((v) => v.length > 0);
    const sortArrow = (key: UserSortKey) => (sortBy === key ? (sortDir === 'asc' ? ' ▲' : ' ▼') : '');
    const colHead = (key: UserSortKey, label: string, propKey?: string) => {
      const icon = propKey ? renderPropertyIcon(propKey, { size: 13 }) : '';
      return `<th><button type="button" class="bo-sort-btn" data-sort-col="${key}" title="${escapeHtml(label)}">${icon}${icon ? ' ' : ''}${escapeHtml(label)}${sortArrow(key)}</button></th>`;
    };

    container.innerHTML = `
      <div class="bo-grid">
        ${statusMsg ? renderAlert({ variant: statusIsError ? 'danger' : 'success', message: statusMsg }) : ''}

        <div class="bo-grid-2">
          ${
            isOwner
              ? `<form class="bo-card" data-invite-staff-form>
                  <div class="bo-form-header">
                    <h2 class="bo-heading-icon">${renderIcon('user', { size: 18 })} ${escapeHtml(t('backoffice.users.inviteStaff'))}</h2>
                    ${renderHelpButton('users', t)}
                  </div>
                  <div class="bo-field">
                    <label>${renderPropertyIcon('name', { size: 14 })} ${escapeHtml(t('columns.name'))}</label>
                    <input name="name" type="text" required />
                  </div>
                  <div class="bo-field">
                    <label>${renderPropertyIcon('email', { size: 14 })} ${escapeHtml(t('columns.email'))}</label>
                    <input name="email" type="email" required />
                  </div>
                  <button type="submit" class="bo-btn bo-btn--primary">${renderIcon('send', { size: 15 })} ${escapeHtml(t('backoffice.users.sendInvite'))}</button>
                </form>`
              : ''
          }

          <form class="bo-card" data-invite-artist-form>
            <div class="bo-form-header">
              <h2 class="bo-heading-icon">${renderIcon('users', { size: 18 })} ${escapeHtml(t('backoffice.users.inviteArtist'))}</h2>
              ${!isOwner ? renderHelpButton('users', t) : ''}
            </div>
            <div class="bo-field">
              <label>${renderIcon('user', { size: 14 })} ${escapeHtml(t('backoffice.calls.selectArtist'))}</label>
              <select name="artistId" required>
                <option value="">—</option>
                ${artistsWithEmail
                  .map(
                    (a) =>
                      `<option value="${escapeHtml(a.id)}">${escapeHtml(String(a.name ?? ''))} (${escapeHtml(String(a.email ?? ''))})</option>`,
                  )
                  .join('')}
              </select>
            </div>
            <button type="submit" class="bo-btn bo-btn--primary" ${artistsWithEmail.length === 0 ? 'disabled' : ''}>
              ${renderIcon('send', { size: 15 })} ${escapeHtml(t('backoffice.users.sendInvite'))}
            </button>
          </form>
        </div>

        <div class="bo-card">
          <div class="bo-list-header">
            <h2 class="bo-list-title bo-heading-icon">
              ${renderEntityIcon('users', { size: 18 })}
              ${escapeHtml(t('backoffice.users.title'))}
              <span class="bo-badge bo-badge--count">${sorted.length}</span>
            </h2>
            <div class="bo-list-controls">
              ${
                hasFilters
                  ? `<button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-reset-filters aria-label="${escapeHtml(t('backoffice.filters.reset'))}" title="${escapeHtml(t('backoffice.filters.reset'))}">${renderIcon('rotate-ccw', { size: 14 })}</button>`
                  : ''
              }
            </div>
          </div>

          <div class="bo-table-wrap">
            <table class="bo-table">
              <thead>
                <tr>
                  ${colHead('name', t('columns.name'), 'name')}
                  ${colHead('email', t('columns.email'), 'email')}
                  ${colHead('role', t('backoffice.users.columns.role'))}
                  ${colHead('status', t('columns.status'), 'status')}
                  ${colHead('artistName', t('backoffice.users.columns.linkedArtist'))}
                  ${colHead('lastLoginAt', t('backoffice.users.columns.lastLogin'), 'createdAt')}
                  <th>${escapeHtml(t('common.actions'))}</th>
                </tr>
                <tr class="bo-filter-row">
                  <th><input class="bo-col-filter" type="search" data-col-filter="name" value="${escapeHtml(filters.name ?? '')}" placeholder="${escapeHtml(t('backoffice.filters.placeholder'))}" /></th>
                  <th><input class="bo-col-filter" type="search" data-col-filter="email" value="${escapeHtml(filters.email ?? '')}" placeholder="${escapeHtml(t('backoffice.filters.placeholder'))}" /></th>
                  <th>
                    <select class="bo-col-filter" data-col-filter="role">
                      <option value="">${escapeHtml(t('backoffice.filters.all'))}</option>
                      <option value="owner" ${filters.role === 'owner' ? 'selected' : ''}>${escapeHtml(t('userRole.owner'))}</option>
                      <option value="staff" ${filters.role === 'staff' ? 'selected' : ''}>${escapeHtml(t('userRole.staff'))}</option>
                      <option value="artist" ${filters.role === 'artist' ? 'selected' : ''}>${escapeHtml(t('userRole.artist'))}</option>
                    </select>
                  </th>
                  <th>
                    <select class="bo-col-filter" data-col-filter="status">
                      <option value="">${escapeHtml(t('backoffice.filters.all'))}</option>
                      <option value="active" ${filters.status === 'active' ? 'selected' : ''}>${escapeHtml(t('userStatus.active'))}</option>
                      <option value="invited" ${filters.status === 'invited' ? 'selected' : ''}>${escapeHtml(t('userStatus.invited'))}</option>
                      <option value="disabled" ${filters.status === 'disabled' ? 'selected' : ''}>${escapeHtml(t('userStatus.disabled'))}</option>
                    </select>
                  </th>
                  <th><input class="bo-col-filter" type="search" data-col-filter="artistName" value="${escapeHtml(filters.artistName ?? '')}" placeholder="${escapeHtml(t('backoffice.filters.placeholder'))}" /></th>
                  <th></th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                ${
                  sorted.length === 0
                    ? `<tr><td colspan="7" class="bo-muted">${escapeHtml(t('common.noEntries'))}</td></tr>`
                    : sorted
                        .map(
                          (u) => `
                        <tr>
                          <td>${renderPrimaryCell(u.name || '—')}</td>
                          <td>${escapeHtml(u.email)}</td>
                          <td><span class="bo-badge">${escapeHtml(t(`userRole.${u.role}`))}</span></td>
                          <td><span class="bo-badge bo-badge--${u.status}">${escapeHtml(t(`userStatus.${u.status}`))}</span></td>
                          <td>${escapeHtml(u.artistName || '—')}</td>
                          <td>${u.lastLoginAt ? escapeHtml(new Date(u.lastLoginAt).toLocaleString()) : escapeHtml(t('backoffice.users.neverLoggedIn'))}</td>
                          <td class="bo-actions-cell">
                            ${
                              u.role !== 'owner' && isOwner
                                ? `<button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-toggle-user="${escapeHtml(u.id)}" data-next-status="${u.status === 'disabled' ? 'active' : 'disabled'}">
                                    ${renderIcon(u.status === 'disabled' ? 'check' : 'lock', { size: 13 })}
                                    ${escapeHtml(u.status === 'disabled' ? t('backoffice.users.enable') : t('backoffice.users.disable'))}
                                  </button>
                                  <button type="button" class="bo-btn bo-btn--danger bo-btn--sm bo-btn--icon" data-delete-user="${escapeHtml(u.id)}" data-user-email="${escapeHtml(u.email)}" title="${escapeHtml(t('common.delete'))}" aria-label="${escapeHtml(t('common.delete'))}">
                                    ${renderIcon('trash', { size: 14 })}
                                  </button>`
                                : ''
                            }
                          </td>
                        </tr>
                      `,
                        )
                        .join('')
                }
              </tbody>
            </table>
          </div>

          <div class="bo-list-footer">
            <span class="bo-muted">${escapeHtml(t('common.allLoaded', { count: sorted.length }))}</span>
            <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon bo-back-to-top" data-back-to-top aria-label="${escapeHtml(t('common.backToTop'))}" title="${escapeHtml(t('common.backToTop'))}">
              ${renderIcon('arrow-up', { size: 15 })}
            </button>
          </div>
        </div>
      </div>
    `;

    bindHelpTriggers(container, t);
    enhanceFormAccessibility(container);

    container.querySelectorAll<HTMLButtonElement>('[data-sort-col]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const col = btn.dataset.sortCol as UserSortKey;
        if (sortBy === col) {
          sortDir = sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          sortBy = col;
          sortDir = 'asc';
        }
        render();
      });
    });

    container.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-col-filter]').forEach((el) => {
      const eventName = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(eventName, () => {
        const key = el.dataset.colFilter!;
        const val = el.value.trim();
        if (val) filters[key] = val;
        else delete filters[key];
        render();
        const refocused = container.querySelector<HTMLInputElement>(`input[data-col-filter="${key}"]`);
        if (refocused && el.tagName === 'INPUT') {
          refocused.focus();
          refocused.setSelectionRange(refocused.value.length, refocused.value.length);
        }
      });
    });

    container.querySelector('[data-reset-filters]')?.addEventListener('click', () => {
      Object.keys(filters).forEach((k) => delete filters[k]);
      render();
    });

    container.querySelector('[data-back-to-top]')?.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    container.querySelector<HTMLFormElement>('[data-invite-staff-form]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget as HTMLFormElement);
      const email = String(fd.get('email') ?? '').trim();
      const name = String(fd.get('name') ?? '').trim();
      try {
        await api.inviteUser({ email, name, role: 'staff' });
        statusMsg = t('backoffice.users.inviteSent', { email });
        statusIsError = false;
        showToast({ variant: 'success', message: statusMsg });
      } catch (err) {
        statusMsg = err instanceof Error ? err.message : 'Failed to invite staff';
        statusIsError = true;
        showToast({ variant: 'error', message: statusMsg });
      }
      await fetchData();
      render();
    });

    container.querySelector<HTMLFormElement>('[data-invite-artist-form]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget as HTMLFormElement);
      const artistId = String(fd.get('artistId') ?? '').trim();
      if (!artistId) return;
      try {
        const res = await api.inviteArtistById(artistId);
        statusMsg = t('backoffice.users.inviteSent', { email: String(res.user.email ?? '') });
        statusIsError = false;
        showToast({ variant: 'success', message: statusMsg });
      } catch (err) {
        statusMsg = err instanceof Error ? err.message : 'Failed to invite artist';
        statusIsError = true;
        showToast({ variant: 'error', message: statusMsg });
      }
      await fetchData();
      render();
    });

    container.querySelectorAll<HTMLButtonElement>('[data-toggle-user]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await api.updateUser(btn.dataset.toggleUser!, { status: btn.dataset.nextStatus! });
          statusMsg = '';
        } catch (err) {
          statusMsg = err instanceof Error ? err.message : 'Update failed';
          statusIsError = true;
        }
        await fetchData();
        render();
      });
    });

    container.querySelectorAll<HTMLButtonElement>('[data-delete-user]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const email = btn.dataset.userEmail ?? '';
        const confirmed = await confirmDelete({
          title: t('backoffice.users.deleteConfirmTitle'),
          body: t('backoffice.users.deleteConfirm', { email }),
          t,
        });
        if (!confirmed) return;
        try {
          await api.deleteUser(btn.dataset.deleteUser!);
          statusMsg = '';
        } catch (err) {
          statusMsg = err instanceof Error ? err.message : 'Delete failed';
          statusIsError = true;
        }
        await fetchData();
        render();
      });
    });
  };

  await fetchData();
  render();
}
