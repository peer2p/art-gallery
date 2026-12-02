import { renderEntityIcon, renderIcon, type SupportedLocale, type Translator } from '@art-gallery/shared';
import { api } from './api.js';
import { bindHelpTriggers, renderHelpButton } from './helpDialog.js';

function escapeHtml(input: string): string {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export async function mountAuthMailSettingsPanel(
  container: HTMLElement,
  t: Translator,
  locale: SupportedLocale,
): Promise<void> {
  let statusMsg = '';
  let statusIsError = false;

  const render = async () => {
    const data = await api.getAuthMailSettings();

    container.innerHTML = `
      <div class="bo-grid">
        ${statusMsg ? `<p class="${statusIsError ? 'bo-error-banner' : 'bo-success-banner'}">${escapeHtml(statusMsg)}</p>` : ''}

        <form class="bo-card" data-auth-mail-form>
          <div class="bo-form-header">
            <h2 class="bo-heading-icon">${renderEntityIcon('authMailSettings', { size: 18 })} ${escapeHtml(t('backoffice.settings.authMailTitle'))}</h2>
            ${renderHelpButton('authMailSettings', t)}
          </div>

          <h3 class="bo-heading-icon">${renderIcon('mail', { size: 16 })} ${escapeHtml(t('backoffice.settings.smtpHeading'))}</h3>
          <p class="bo-muted">${escapeHtml(t('backoffice.settings.gmailAppPasswordHint'))}</p>

          <div class="bo-grid-2">
            <div class="bo-field">
              <label>${renderIcon('globe', { size: 14 })} ${escapeHtml(t('backoffice.settings.smtpHost'))}</label>
              <input name="smtpHost" type="text" value="${escapeHtml(data.smtpConfig.host)}" placeholder="smtp.gmail.com" />
            </div>
            <div class="bo-field">
              <label>${renderIcon('hash', { size: 14 })} ${escapeHtml(t('backoffice.settings.smtpPort'))}</label>
              <input name="smtpPort" type="number" value="${escapeHtml(String(data.smtpConfig.port))}" min="1" max="65535" />
            </div>
            <div class="bo-field">
              <label>${renderIcon('user', { size: 14 })} ${escapeHtml(t('backoffice.settings.smtpUser'))}</label>
              <input name="smtpUser" type="text" value="${escapeHtml(data.smtpConfig.user)}" />
            </div>
            <div class="bo-field">
              <label>${renderIcon('lock', { size: 14 })} ${escapeHtml(t('backoffice.settings.smtpPass'))}</label>
              <input name="smtpPass" type="password" placeholder="${data.smtpConfig.hasPass ? '••••••••' : ''}" autocomplete="new-password" />
            </div>
            <div class="bo-field">
              <label>${renderIcon('mail', { size: 14 })} ${escapeHtml(t('backoffice.settings.smtpFrom'))}</label>
              <input name="smtpFrom" type="text" value="${escapeHtml(data.smtpConfig.from)}" />
            </div>
            <div class="bo-field bo-field--checkbox">
              <label>
                <input name="smtpSecure" type="checkbox" ${data.smtpConfig.secure ? 'checked' : ''} />
                ${escapeHtml(t('backoffice.settings.smtpSecure'))}
              </label>
            </div>
          </div>

          <hr />

          <h3 class="bo-heading-icon">${renderIcon('lock', { size: 16 })} ${escapeHtml(t('backoffice.settings.oauthHeading'))}</h3>
          <p class="bo-muted">
            ${escapeHtml(t('backoffice.settings.callbackHint'))}<br />
            <code>${escapeHtml(data.callbackUrls.google)}</code><br />
            <code>${escapeHtml(data.callbackUrls.oidc)}</code>
          </p>

          <div class="bo-grid-2">
            <div class="bo-field">
              <label>${renderIcon('globe', { size: 14 })} ${escapeHtml(t('backoffice.settings.googleClientId'))}</label>
              <input name="googleClientId" type="text" value="${escapeHtml(data.oauthConfig.googleClientId)}" />
            </div>
            <div class="bo-field">
              <label>${renderIcon('lock', { size: 14 })} ${escapeHtml(t('backoffice.settings.googleClientSecret'))}</label>
              <input name="googleClientSecret" type="password" placeholder="${data.oauthConfig.hasGoogleClientSecret ? '••••••••' : ''}" autocomplete="new-password" />
            </div>
            <div class="bo-field">
              <label>${renderIcon('type', { size: 14 })} ${escapeHtml(t('backoffice.settings.oidcDisplayName'))}</label>
              <input name="oidcDisplayName" type="text" value="${escapeHtml(data.oauthConfig.oidcDisplayName)}" />
            </div>
            <div class="bo-field">
              <label>${renderIcon('link', { size: 14 })} ${escapeHtml(t('backoffice.settings.oidcIssuer'))}</label>
              <input name="oidcIssuer" type="url" value="${escapeHtml(data.oauthConfig.oidcIssuer)}" placeholder="https://auth.example.com/realms/gallery" />
            </div>
            <div class="bo-field">
              <label>${renderIcon('user', { size: 14 })} ${escapeHtml(t('backoffice.settings.oidcClientId'))}</label>
              <input name="oidcClientId" type="text" value="${escapeHtml(data.oauthConfig.oidcClientId)}" />
            </div>
            <div class="bo-field">
              <label>${renderIcon('lock', { size: 14 })} ${escapeHtml(t('backoffice.settings.oidcClientSecret'))}</label>
              <input name="oidcClientSecret" type="password" placeholder="${data.oauthConfig.hasOidcClientSecret ? '••••••••' : ''}" autocomplete="new-password" />
            </div>
          </div>

          <div class="bo-inline-actions">
            <button type="submit" class="bo-btn bo-btn--primary">${renderIcon('save', { size: 15 })} ${escapeHtml(t('common.save'))}</button>
            <button type="button" class="bo-btn bo-btn--secondary" data-send-test-mail>${renderIcon('send', { size: 15 })} ${escapeHtml(t('backoffice.emailTemplates.sendTest'))}</button>
          </div>
        </form>
      </div>
    `;

    bindHelpTriggers(container, t);

    container.querySelector<HTMLFormElement>('[data-auth-mail-form]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget as HTMLFormElement);
      try {
        await api.saveAuthMailSettings({
          smtpConfig: {
            host: String(fd.get('smtpHost') ?? '').trim(),
            port: Number(fd.get('smtpPort') ?? 587),
            secure: fd.get('smtpSecure') === 'on',
            user: String(fd.get('smtpUser') ?? '').trim(),
            pass: String(fd.get('smtpPass') ?? ''),
            from: String(fd.get('smtpFrom') ?? '').trim(),
          },
          oauthConfig: {
            googleClientId: String(fd.get('googleClientId') ?? '').trim(),
            googleClientSecret: String(fd.get('googleClientSecret') ?? ''),
            oidcDisplayName: String(fd.get('oidcDisplayName') ?? 'SSO').trim() || 'SSO',
            oidcIssuer: String(fd.get('oidcIssuer') ?? '').trim(),
            oidcClientId: String(fd.get('oidcClientId') ?? '').trim(),
            oidcClientSecret: String(fd.get('oidcClientSecret') ?? ''),
          },
        });
        statusMsg = t('backoffice.settings.saved');
        statusIsError = false;
      } catch (err) {
        statusMsg = err instanceof Error ? err.message : 'Save failed';
        statusIsError = true;
      }
      await render();
    });

    container.querySelector('[data-send-test-mail]')?.addEventListener('click', async () => {
      const to = window.prompt(t('backoffice.emailTemplates.testRecipientPrompt'));
      if (!to) return;
      try {
        await api.sendTestEmail({ to: to.trim(), locale });
        statusMsg = t('backoffice.emailTemplates.testSent', { email: to.trim() });
        statusIsError = false;
      } catch (err) {
        statusMsg = err instanceof Error ? err.message : 'Test email failed';
        statusIsError = true;
      }
      await render();
    });
  };

  await render();
}
