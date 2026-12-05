import {
  renderAlert,
  renderEntityIcon,
  renderIcon,
  type SupportedLocale,
  type Translator,
} from '@art-gallery/shared';
import { api } from './api.js';
import { bindAISettingsCard, renderAISettingsCard } from './aiSettingsSection.js';
import { bindInstanceTransferCard, renderInstanceTransferCard } from './instanceTransferSection.js';
import { bindHelpTriggers, renderHelpButton } from './helpDialog.js';
import { bindConditionalFieldGroups, enhanceFormAccessibility } from './formUx.js';
import { showToast } from './toast.js';

function escapeHtml(input: string): string {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export async function mountSettingsPanel(
  container: HTMLElement,
  t: Translator,
  locale: SupportedLocale,
): Promise<void> {
  let statusMsg = '';
  let statusIsError = false;

  const render = async () => {
    const [data, commerce, aiSettings] = await Promise.all([
      api.getAuthMailSettings(),
      api.getCommerceSettings(),
      api.getAISettings(),
    ]);

    container.innerHTML = `
      <div class="bo-grid">
        ${
          statusMsg
            ? renderAlert({
                variant: statusIsError ? 'danger' : 'success',
                message: statusMsg,
              })
            : ''
        }

        <form class="bo-card" data-auth-mail-form>
          <div class="bo-form-header">
            <h2 class="bo-heading-icon">${renderEntityIcon('settings', { size: 18 })} ${escapeHtml(t('backoffice.settings.title'))}</h2>
            ${renderHelpButton('settings', t)}
          </div>

          <fieldset class="bo-fieldset">
            <legend>${escapeHtml(t('backoffice.settings.smtpHeading'))}</legend>
            ${renderAlert({
              variant: 'info',
              compact: true,
              message: t('backoffice.settings.gmailAppPasswordHint'),
            })}
            <div class="bo-row bo-row--2">
              <div class="bo-field">
                <label>${renderIcon('globe', { size: 14 })} ${escapeHtml(t('backoffice.settings.smtpHost'))}</label>
                <input name="smtpHost" type="text" value="${escapeHtml(data.smtpConfig.host)}" placeholder="smtp.gmail.com" />
              </div>
              <div class="bo-field">
                <label>${renderIcon('hash', { size: 14 })} ${escapeHtml(t('backoffice.settings.smtpPort'))}</label>
                <input name="smtpPort" type="number" value="${escapeHtml(String(data.smtpConfig.port))}" min="1" max="65535" />
              </div>
            </div>
            <div class="bo-row bo-row--3">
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
            </div>
            <div class="bo-checkbox-row">
              <label>
                <input name="smtpSecure" type="checkbox" ${data.smtpConfig.secure ? 'checked' : ''} />
                ${escapeHtml(t('backoffice.settings.smtpSecure'))}
              </label>
            </div>
          </fieldset>

          <fieldset class="bo-fieldset">
            <legend>${escapeHtml(t('backoffice.settings.oauthHeading'))}</legend>
            ${renderAlert({
              variant: 'info',
              compact: true,
              html: `${escapeHtml(t('backoffice.settings.callbackHint'))}<br /><code>${escapeHtml(data.callbackUrls.google)}</code><br /><code>${escapeHtml(data.callbackUrls.oidc)}</code>`,
            })}
            <div class="bo-subgroup-title" style="border-top:0;padding-top:0;margin-top:4px;">${escapeHtml(t('backoffice.settings.googleOauthSection'))}</div>
            <div class="bo-row bo-row--2">
              <div class="bo-field">
                <label>${renderIcon('globe', { size: 14 })} ${escapeHtml(t('backoffice.settings.googleClientId'))}</label>
                <input name="googleClientId" type="text" value="${escapeHtml(data.oauthConfig.googleClientId)}" />
              </div>
              <div class="bo-field">
                <label>${renderIcon('lock', { size: 14 })} ${escapeHtml(t('backoffice.settings.googleClientSecret'))}</label>
                <input name="googleClientSecret" type="password" placeholder="${data.oauthConfig.hasGoogleClientSecret ? '••••••••' : ''}" autocomplete="new-password" />
              </div>
            </div>
            <div class="bo-subgroup-title">${escapeHtml(t('backoffice.settings.oidcSection'))}</div>
            <div class="bo-row bo-row--2">
              <div class="bo-field">
                <label>${renderIcon('type', { size: 14 })} ${escapeHtml(t('backoffice.settings.oidcDisplayName'))}</label>
                <input name="oidcDisplayName" type="text" value="${escapeHtml(data.oauthConfig.oidcDisplayName)}" />
              </div>
              <div class="bo-field">
                <label>${renderIcon('link', { size: 14 })} ${escapeHtml(t('backoffice.settings.oidcIssuer'))}</label>
                <input name="oidcIssuer" type="url" value="${escapeHtml(data.oauthConfig.oidcIssuer)}" placeholder="https://auth.example.com/realms/gallery" />
              </div>
            </div>
            <div class="bo-row bo-row--2">
              <div class="bo-field">
                <label>${renderIcon('user', { size: 14 })} ${escapeHtml(t('backoffice.settings.oidcClientId'))}</label>
                <input name="oidcClientId" type="text" value="${escapeHtml(data.oauthConfig.oidcClientId)}" />
              </div>
              <div class="bo-field">
                <label>${renderIcon('lock', { size: 14 })} ${escapeHtml(t('backoffice.settings.oidcClientSecret'))}</label>
                <input name="oidcClientSecret" type="password" placeholder="${data.oauthConfig.hasOidcClientSecret ? '••••••••' : ''}" autocomplete="new-password" />
              </div>
            </div>
          </fieldset>

          <div class="bo-form-actions">
            <button type="submit" class="bo-btn bo-btn--primary">${renderIcon('save', { size: 15 })} ${escapeHtml(t('common.save'))}</button>
            <button type="button" class="bo-btn bo-btn--secondary" data-send-test-mail>${renderIcon('send', { size: 15 })} ${escapeHtml(t('backoffice.emailTemplates.sendTest'))}</button>
          </div>
        </form>

        <form class="bo-card" data-commerce-settings-form>
          <div class="bo-form-header">
            <h2 class="bo-heading-icon">${renderIcon('euro', { size: 18 })} ${escapeHtml(t('backoffice.settings.commerceHeading'))}</h2>
          </div>

          <fieldset class="bo-fieldset">
            <legend>${escapeHtml(t('backoffice.settings.currencyTaxSection'))}</legend>
            <div class="bo-row bo-row--compact">
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.settings.defaultCurrency'))}</label>
                <input name="defaultCurrency" type="text" maxlength="3" value="${escapeHtml(commerce.defaultCurrency)}" />
              </div>
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.settings.defaultTaxRatePct'))}</label>
                <input name="defaultTaxRatePct" type="number" min="0" max="100" step="0.1" value="${escapeHtml(String(commerce.defaultTaxRateBps / 100))}" />
              </div>
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.settings.defaultCommissionPct'))}</label>
                <input name="defaultCommissionPct" type="number" min="0" max="100" step="0.1" value="${escapeHtml(String(commerce.defaultCommissionBps / 100))}" />
              </div>
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.settings.defaultCommissionBase'))}</label>
                <select name="defaultCommissionBase">
                  <option value="net_after_tax" ${commerce.defaultCommissionBase === 'net_after_tax' ? 'selected' : ''}>${escapeHtml(t('commissionBase.net_after_tax'))}</option>
                  <option value="gross" ${commerce.defaultCommissionBase === 'gross' ? 'selected' : ''}>${escapeHtml(t('commissionBase.gross'))}</option>
                  <option value="net_after_fees" ${commerce.defaultCommissionBase === 'net_after_fees' ? 'selected' : ''}>${escapeHtml(t('commissionBase.net_after_fees'))}</option>
                </select>
              </div>
            </div>
          </fieldset>

          <fieldset class="bo-fieldset">
            <legend>${escapeHtml(t('backoffice.settings.legalLinksSection'))}</legend>
            <div class="bo-row bo-row--2">
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.settings.termsUrl'))}</label>
                <input name="termsUrl" type="url" value="${escapeHtml(commerce.termsUrl ?? '')}" placeholder="https://..." />
              </div>
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.settings.withdrawalPolicyUrl'))}</label>
                <input name="withdrawalPolicyUrl" type="url" value="${escapeHtml(commerce.withdrawalPolicyUrl ?? '')}" placeholder="https://..." />
              </div>
            </div>
            <details class="bo-details" style="margin-top:4px;">
              <summary>
                <span>${escapeHtml(t('backoffice.settings.defaultTextsSummary'))}</span>
                <span class="bo-details-tag">${escapeHtml(t('backoffice.forms.optionalTag'))}</span>
              </summary>
              <div class="bo-details-body">
                <div class="bo-row bo-row--2">
                  <div class="bo-field">
                    <label>${escapeHtml(t('backoffice.settings.defaultPurchaseTermsDe'))}</label>
                    <textarea name="termsDe" rows="3">${escapeHtml(commerce.defaultPurchaseTerms?.termsDe ?? '')}</textarea>
                  </div>
                  <div class="bo-field">
                    <label>${escapeHtml(t('backoffice.settings.defaultPurchaseTermsEn'))}</label>
                    <textarea name="termsEn" rows="3">${escapeHtml(commerce.defaultPurchaseTerms?.termsEn ?? '')}</textarea>
                  </div>
                </div>
                <div class="bo-row bo-row--2">
                  <div class="bo-field">
                    <label>${escapeHtml(t('backoffice.settings.defaultShippingNoteDe'))}</label>
                    <textarea name="shippingNoteDe" rows="2">${escapeHtml(commerce.defaultPurchaseTerms?.shippingNoteDe ?? '')}</textarea>
                  </div>
                  <div class="bo-field">
                    <label>${escapeHtml(t('backoffice.settings.defaultShippingNoteEn'))}</label>
                    <textarea name="shippingNoteEn" rows="2">${escapeHtml(commerce.defaultPurchaseTerms?.shippingNoteEn ?? '')}</textarea>
                  </div>
                </div>
                <div class="bo-row bo-row--2">
                  <div class="bo-field">
                    <label>${escapeHtml(t('backoffice.settings.defaultPickupInfoDe'))}</label>
                    <textarea name="pickupInfoDe" rows="2">${escapeHtml(commerce.defaultPurchaseTerms?.pickupInfoDe ?? '')}</textarea>
                  </div>
                  <div class="bo-field">
                    <label>${escapeHtml(t('backoffice.settings.defaultPickupInfoEn'))}</label>
                    <textarea name="pickupInfoEn" rows="2">${escapeHtml(commerce.defaultPurchaseTerms?.pickupInfoEn ?? '')}</textarea>
                  </div>
                </div>
              </div>
            </details>
          </fieldset>

          <fieldset class="bo-fieldset">
            <legend>${escapeHtml(t('backoffice.settings.webhooksHeading'))}</legend>
            ${renderAlert({
              variant: 'info',
              compact: true,
              html: `${escapeHtml(t('backoffice.settings.webhooksHint'))}<br /><strong>${escapeHtml(t('backoffice.settings.inboundWebhookEndpoint'))}:</strong> <code>POST ${escapeHtml(window.location.origin)}/api/webhooks/external-sale</code>`,
            })}
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.settings.outboundWebhookUrls'))}</label>
              <textarea name="outboundWebhookUrls" rows="2" placeholder="https://shop.example.com/wp-json/art-gallery/v1/webhook">${escapeHtml((commerce.outboundWebhookUrls ?? []).join('\n'))}</textarea>
            </div>
            <div class="bo-row bo-row--3">
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.settings.webhookSecret'))}</label>
                <input name="webhookSecret" type="text" value="${escapeHtml(commerce.webhookSecret ?? '')}" autocomplete="off" />
              </div>
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.settings.utmSource'))}</label>
                <input name="utmSource" type="text" value="${escapeHtml(commerce.utmSource ?? 'art-gallery')}" />
              </div>
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.settings.utmMedium'))}</label>
                <input name="utmMedium" type="text" value="${escapeHtml(commerce.utmMedium ?? '3d-exhibition')}" />
              </div>
            </div>
          </fieldset>

          <fieldset class="bo-fieldset">
            <legend>${escapeHtml(t('backoffice.settings.stripeHeading'))}</legend>
            ${renderAlert({
              variant: 'info',
              compact: true,
              html: `${escapeHtml(t('backoffice.settings.stripeHint'))}<br /><strong>${escapeHtml(t('backoffice.settings.stripeWebhookEndpoint'))}:</strong> <code>POST ${escapeHtml(window.location.origin)}/api/webhooks/stripe</code>`,
            })}
            <div class="bo-checkbox-row">
              <label>
                <input name="stripeEnabled" type="checkbox" ${commerce.stripeEnabled ? 'checked' : ''} />
                ${escapeHtml(t('backoffice.settings.stripeEnabled'))}
              </label>
            </div>
            <div data-depends-on="stripeEnabled">
              <div class="bo-row bo-row--2">
                <div class="bo-field">
                  <label>${escapeHtml(t('backoffice.settings.stripeSecretKey'))}</label>
                  <input name="stripeSecretKey" type="password" placeholder="${commerce.hasStripeSecretKey ? '••••••••' : 'sk_live_...'}" autocomplete="new-password" />
                </div>
                <div class="bo-field">
                  <label>${escapeHtml(t('backoffice.settings.stripeWebhookSecret'))}</label>
                  <input name="stripeWebhookSecret" type="password" placeholder="${commerce.hasStripeWebhookSecret ? '••••••••' : 'whsec_...'}" autocomplete="new-password" />
                </div>
              </div>
              <div class="bo-row bo-row--2">
                <div class="bo-field">
                  <label>${escapeHtml(t('backoffice.settings.defaultShippingEur'))}</label>
                  <input name="defaultShippingEur" type="number" min="0" step="0.01" value="${escapeHtml(String((commerce.defaultShippingCents ?? 0) / 100))}" />
                </div>
                <div class="bo-field">
                  <label>${escapeHtml(t('backoffice.settings.reservationMinutes'))}</label>
                  <input name="reservationMinutes" type="number" min="5" max="120" step="1" value="${escapeHtml(String(commerce.reservationMinutes ?? 20))}" />
                </div>
              </div>
            </div>
          </fieldset>

          <div class="bo-form-actions">
            <button type="submit" class="bo-btn bo-btn--primary">${renderIcon('save', { size: 15 })} ${escapeHtml(t('common.save'))}</button>
          </div>
        </form>

        ${renderAISettingsCard(aiSettings, t)}

        ${renderInstanceTransferCard(t)}
      </div>
    `;

    bindHelpTriggers(container, t);
    enhanceFormAccessibility(container);
    bindConditionalFieldGroups(container);
    bindAISettingsCard(container, aiSettings, t, async () => {
      statusMsg = t('backoffice.settings.aiSaved');
      statusIsError = false;
      await render();
    });
    bindInstanceTransferCard(container, t, locale, async (result) => {
      statusMsg = t('backoffice.settings.instanceImportSuccess', {
        exhibitions: result.counts.exhibitions,
        artworks: result.counts.artworks,
        files: result.filesRestored,
      });
      statusIsError = false;
      await render();
    });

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
        showToast({ variant: 'success', message: statusMsg });
      } catch (err) {
        statusMsg = err instanceof Error ? err.message : 'Save failed';
        statusIsError = true;
        showToast({ variant: 'error', message: statusMsg });
      }
      await render();
    });

    container.querySelector<HTMLFormElement>('[data-commerce-settings-form]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget as HTMLFormElement);
      try {
        await api.saveCommerceSettings({
          defaultCurrency: String(fd.get('defaultCurrency') ?? 'EUR').trim().toUpperCase() || 'EUR',
          defaultTaxRateBps: Math.round(Number(fd.get('defaultTaxRatePct') ?? 7) * 100),
          defaultCommissionBps: Math.round(Number(fd.get('defaultCommissionPct') ?? 30) * 100),
          defaultCommissionBase: String(fd.get('defaultCommissionBase') ?? 'net_after_tax'),
          termsUrl: String(fd.get('termsUrl') ?? '').trim() || null,
          withdrawalPolicyUrl: String(fd.get('withdrawalPolicyUrl') ?? '').trim() || null,
          defaultPurchaseTerms: {
            termsDe: String(fd.get('termsDe') ?? ''),
            termsEn: String(fd.get('termsEn') ?? ''),
            shippingNoteDe: String(fd.get('shippingNoteDe') ?? ''),
            shippingNoteEn: String(fd.get('shippingNoteEn') ?? ''),
            pickupInfoDe: String(fd.get('pickupInfoDe') ?? ''),
            pickupInfoEn: String(fd.get('pickupInfoEn') ?? ''),
          },
          outboundWebhookUrls: String(fd.get('outboundWebhookUrls') ?? '')
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean),
          webhookSecret: String(fd.get('webhookSecret') ?? '').trim(),
          utmSource: String(fd.get('utmSource') ?? 'art-gallery').trim() || 'art-gallery',
          utmMedium: String(fd.get('utmMedium') ?? '3d-exhibition').trim() || '3d-exhibition',
          stripeEnabled: fd.get('stripeEnabled') === 'on',
          stripeSecretKey: String(fd.get('stripeSecretKey') ?? '').trim(),
          stripeWebhookSecret: String(fd.get('stripeWebhookSecret') ?? '').trim(),
          defaultShippingCents: Math.max(0, Math.round(Number(fd.get('defaultShippingEur') ?? 0) * 100)),
          reservationMinutes: Math.max(5, Math.min(120, Math.round(Number(fd.get('reservationMinutes') ?? 20)))),
        });
        statusMsg = t('backoffice.settings.saved');
        statusIsError = false;
        showToast({ variant: 'success', message: statusMsg });
      } catch (err) {
        statusMsg = err instanceof Error ? err.message : 'Save failed';
        statusIsError = true;
        showToast({ variant: 'error', message: statusMsg });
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
        showToast({ variant: 'success', message: statusMsg });
      } catch (err) {
        statusMsg = err instanceof Error ? err.message : 'Test email failed';
        statusIsError = true;
        showToast({ variant: 'error', message: statusMsg });
      }
      await render();
    });
  };

  await render();
}
