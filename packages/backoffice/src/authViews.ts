import type { Translator } from '@art-gallery/shared';
import { api } from './api.js';

function escapeHtml(input: string): string {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface AuthSuccessInfo {
  email: string;
  role: 'owner' | 'staff' | 'artist';
  name?: string;
}

interface PublicGalleryBranding {
  logoUrl: string | null;
  title: string | null;
}

async function fetchPublicGalleryBranding(): Promise<PublicGalleryBranding> {
  if (typeof fetch !== 'function') return { logoUrl: null, title: null };
  try {
    const res = await fetch('/api/public/gallerist');
    if (!res.ok) return { logoUrl: null, title: null };
    const data = (await res.json()) as { logoUrl?: string | null; title?: string | null };
    return {
      logoUrl: typeof data.logoUrl === 'string' && data.logoUrl.trim() ? data.logoUrl : null,
      title: typeof data.title === 'string' && data.title.trim() ? data.title : null,
    };
  } catch {
    return { logoUrl: null, title: null };
  }
}

function renderLoginBrandHeader(title: string, branding: PublicGalleryBranding): string {
  const logoHtml = branding.logoUrl
    ? `<img class="bo-login-logo" src="${escapeHtml(branding.logoUrl)}" alt="${escapeHtml(branding.title || title)}" />`
    : '';
  return `<div class="bo-login-brand">${logoHtml}<h1>${escapeHtml(title)}</h1></div>`;
}

export async function renderBackofficeAuthScreen(
  root: HTMLElement,
  t: Translator,
  onAuthenticated: (info: AuthSuccessInfo) => Promise<void>,
  initialError = '',
): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const path = window.location.pathname;
  const authError = initialError || params.get('authError') || '';
  const branding = await fetchPublicGalleryBranding();

  // 1. Invitation acceptance route: /backoffice/invite?token=...
  if (path.endsWith('/invite') && params.get('token')) {
    await renderInviteAcceptanceView(root, t, params.get('token')!, onAuthenticated, branding);
    return;
  }

  let providers = {
    password: true,
    magicLink: true,
    google: false,
    oidc: false,
    oidcDisplayName: 'SSO',
    setupRequired: false,
  };
  try {
    providers = await api.authProviders();
  } catch {
    // Fallback to default password login if server unreachable
  }

  // 2. First-run setup wizard when no active owner exists yet
  if (providers.setupRequired || path.endsWith('/setup')) {
    renderFirstRunSetupView(root, t, params.get('token') ?? undefined, providers.google, onAuthenticated, branding);
    return;
  }

  let activeTab: 'password' | 'magic' = 'password';
  let statusBanner = authError ? t('auth.oauthError', { reason: authError }) : '';
  let statusIsSuccess = false;

  const render = () => {
    const oauthButtons = `
      ${
        providers.google
          ? `<a class="bo-btn bo-btn--secondary bo-oauth-btn" href="/api/auth/oauth/google?portal=backoffice">
              <span>${escapeHtml(t('auth.loginWithGoogle'))}</span>
            </a>`
          : ''
      }
      ${
        providers.oidc
          ? `<a class="bo-btn bo-btn--secondary bo-oauth-btn" href="/api/auth/oauth/oidc?portal=backoffice">
              <span>${escapeHtml(t('auth.loginWithOidc', { provider: providers.oidcDisplayName }))}</span>
            </a>`
          : ''
      }
    `;

    root.innerHTML = `
      <div class="bo-login-wrap">
        <div class="bo-card bo-login-card">
          ${renderLoginBrandHeader(t('backoffice.title'), branding)}
          <p class="bo-muted">${escapeHtml(t('backoffice.loginSubtitle'))}</p>
          ${
            providers.google || providers.oidc
              ? `<div class="bo-oauth-stack">${oauthButtons}</div>
                 <div class="bo-auth-divider"><span>${escapeHtml(t('auth.orDivider'))}</span></div>`
              : ''
          }
          <div class="bo-auth-tabs" role="tablist">
            <button type="button" class="bo-btn bo-btn--sm ${activeTab === 'password' ? 'bo-btn--primary' : 'bo-btn--secondary'}" data-auth-tab="password">${escapeHtml(t('auth.tabPassword'))}</button>
            <button type="button" class="bo-btn bo-btn--sm ${activeTab === 'magic' ? 'bo-btn--primary' : 'bo-btn--secondary'}" data-auth-tab="magic">${escapeHtml(t('auth.tabMagicLink'))}</button>
          </div>
          ${
            activeTab === 'password'
              ? `<form data-login-form novalidate>
                  <div class="bo-field">
                    <label for="bo-email">${escapeHtml(t('backoffice.emailLabel'))}</label>
                    <input id="bo-email" name="email" type="email" required autocomplete="email" />
                  </div>
                  <div class="bo-field">
                    <label for="bo-password">${escapeHtml(t('backoffice.passwordLabel'))}</label>
                    <input id="bo-password" name="password" type="password" required autocomplete="current-password" />
                  </div>
                  ${statusBanner ? `<p class="${statusIsSuccess ? 'bo-success-banner' : 'bo-error-banner'}">${escapeHtml(statusBanner)}</p>` : ''}
                  <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(t('backoffice.loginButton'))}</button>
                </form>`
              : `<form data-magic-form novalidate>
                  <p class="bo-muted">${escapeHtml(t('auth.magicLinkHint'))}</p>
                  <div class="bo-field">
                    <label for="bo-magic-email">${escapeHtml(t('backoffice.emailLabel'))}</label>
                    <input id="bo-magic-email" name="email" type="email" required autocomplete="email" />
                  </div>
                  ${statusBanner ? `<p class="${statusIsSuccess ? 'bo-success-banner' : 'bo-error-banner'}">${escapeHtml(statusBanner)}</p>` : ''}
                  <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(t('auth.magicLinkSend'))}</button>
                </form>`
          }
        </div>
      </div>
    `;

    root.querySelectorAll<HTMLButtonElement>('[data-auth-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.authTab === 'magic' ? 'magic' : 'password';
        statusBanner = '';
        render();
      });
    });

    const loginForm = root.querySelector<HTMLFormElement>('[data-login-form]');
    loginForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!loginForm.checkValidity()) {
        loginForm.reportValidity();
        return;
      }
      const fd = new FormData(loginForm);
      try {
        const res = await api.login(String(fd.get('email') ?? ''), String(fd.get('password') ?? ''));
        await onAuthenticated({
          email: res.email,
          role: res.user?.role ?? 'owner',
          name: res.user?.name,
        });
      } catch {
        statusBanner = t('backoffice.loginFailed');
        statusIsSuccess = false;
        render();
      }
    });

    const magicForm = root.querySelector<HTMLFormElement>('[data-magic-form]');
    magicForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!magicForm.checkValidity()) {
        magicForm.reportValidity();
        return;
      }
      const fd = new FormData(magicForm);
      try {
        await api.requestMagicLink(String(fd.get('email') ?? ''), 'backoffice');
        statusBanner = t('auth.magicLinkSent');
        statusIsSuccess = true;
        render();
      } catch {
        statusBanner = t('backoffice.loginFailed');
        statusIsSuccess = false;
        render();
      }
    });
  };

  render();
}

function renderFirstRunSetupView(
  root: HTMLElement,
  t: Translator,
  setupToken: string | undefined,
  googleEnabled: boolean,
  onAuthenticated: (info: AuthSuccessInfo) => Promise<void>,
  branding: PublicGalleryBranding = { logoUrl: null, title: null },
): void {
  let errorMsg = '';

  const render = () => {
    root.innerHTML = `
      <div class="bo-login-wrap">
        <div class="bo-card bo-login-card">
          ${renderLoginBrandHeader(t('auth.setupTitle'), branding)}
          <p class="bo-muted">${escapeHtml(t('auth.setupSubtitle'))}</p>
          ${
            googleEnabled
              ? `<div class="bo-oauth-stack">
                  <a class="bo-btn bo-btn--secondary bo-oauth-btn" href="/api/auth/oauth/google?portal=backoffice">
                    ${escapeHtml(t('auth.loginWithGoogle'))}
                  </a>
                </div>
                <div class="bo-auth-divider"><span>${escapeHtml(t('auth.orDivider'))}</span></div>`
              : ''
          }
          <form data-setup-form novalidate>
            <div class="bo-field">
              <label for="setup-name">${escapeHtml(t('auth.setupNameLabel'))}</label>
              <input id="setup-name" name="name" type="text" required />
            </div>
            <div class="bo-field">
              <label for="setup-email">${escapeHtml(t('auth.setupEmailLabel'))}</label>
              <input id="setup-email" name="email" type="email" required />
            </div>
            <div class="bo-field">
              <label for="setup-password">${escapeHtml(t('auth.setupPasswordLabel'))}</label>
              <input id="setup-password" name="password" type="password" minlength="8" required />
            </div>
            ${errorMsg ? `<p class="bo-error-banner">${escapeHtml(errorMsg)}</p>` : ''}
            <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(t('auth.setupSubmit'))}</button>
          </form>
        </div>
      </div>
    `;

    const form = root.querySelector<HTMLFormElement>('[data-setup-form]');
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!form.checkValidity()) {
        form.reportValidity();
        return;
      }
      const fd = new FormData(form);
      try {
        const res = await api.completeSetup({
          token: setupToken,
          name: String(fd.get('name') ?? ''),
          email: String(fd.get('email') ?? ''),
          password: String(fd.get('password') ?? ''),
        });
        window.history.replaceState(null, '', '/backoffice/exhibitions');
        await onAuthenticated({ email: res.user.email, role: res.user.role, name: res.user.name });
      } catch (err) {
        errorMsg = err instanceof Error ? err.message : t('backoffice.loginFailed');
        render();
      }
    });
  };

  render();
}

async function renderInviteAcceptanceView(
  root: HTMLElement,
  t: Translator,
  token: string,
  onAuthenticated: (info: AuthSuccessInfo) => Promise<void>,
  branding: PublicGalleryBranding = { logoUrl: null, title: null },
): Promise<void> {
  let inviteInfo: { email: string; name: string; role: 'staff' | 'artist'; galleryTitle: string } | null = null;
  let providers = { google: false, oidc: false, oidcDisplayName: 'SSO' };
  try {
    inviteInfo = await api.inspectInvite(token);
    providers = await api.authProviders();
  } catch {
    root.innerHTML = `
      <div class="bo-login-wrap">
        <div class="bo-card bo-login-card">
          ${renderLoginBrandHeader(t('backoffice.title'), branding)}
          <p class="bo-error-banner">${escapeHtml(t('auth.inviteInvalid'))}</p>
        </div>
      </div>
    `;
    return;
  }

  let errorMsg = '';
  const render = () => {
    root.innerHTML = `
      <div class="bo-login-wrap">
        <div class="bo-card bo-login-card">
          ${renderLoginBrandHeader(t('auth.inviteTitle', { galleryTitle: inviteInfo!.galleryTitle }), branding)}
          <p class="bo-muted">${escapeHtml(t('auth.inviteSubtitleStaff'))}</p>
          ${
            providers.google
              ? `<div class="bo-oauth-stack">
                  <a class="bo-btn bo-btn--secondary bo-oauth-btn" href="/api/auth/oauth/google?portal=backoffice&inviteToken=${encodeURIComponent(token)}">
                    ${escapeHtml(t('auth.loginWithGoogle'))}
                  </a>
                </div>
                <div class="bo-auth-divider"><span>${escapeHtml(t('auth.orDivider'))}</span></div>`
              : ''
          }
          <form data-accept-invite-form novalidate>
            <div class="bo-field">
              <label for="invite-name">${escapeHtml(t('auth.setupNameLabel'))}</label>
              <input id="invite-name" name="name" type="text" value="${escapeHtml(inviteInfo!.name)}" required />
            </div>
            <div class="bo-field">
              <label for="invite-password">${escapeHtml(t('auth.setupPasswordLabel'))}</label>
              <input id="invite-password" name="password" type="password" minlength="8" required />
            </div>
            ${errorMsg ? `<p class="bo-error-banner">${escapeHtml(errorMsg)}</p>` : ''}
            <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(t('auth.inviteAcceptPassword'))}</button>
          </form>
        </div>
      </div>
    `;

    const form = root.querySelector<HTMLFormElement>('[data-accept-invite-form]');
    form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!form.checkValidity()) {
        form.reportValidity();
        return;
      }
      const fd = new FormData(form);
      try {
        const res = await api.acceptInvite(token, {
          name: String(fd.get('name') ?? ''),
          password: String(fd.get('password') ?? ''),
        });
        window.history.replaceState(null, '', '/backoffice/exhibitions');
        await onAuthenticated({
          email: res.user.email,
          role: (res.user.role as 'owner' | 'staff' | 'artist') || 'staff',
          name: res.user.name,
        });
      } catch (err) {
        errorMsg = err instanceof Error ? err.message : t('auth.inviteInvalid');
        render();
      }
    });
  };

  render();
}
