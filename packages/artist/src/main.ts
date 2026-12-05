import 'tippy.js/dist/tippy.css';
import '../../backoffice/src/styles.css';
import './styles.css';
import {
  createTranslator,
  detectBrowserLocale,
  evaluateArtworkUploadQuality,
  formatBpsPercent,
  formatCents,
  initGlobalTooltips,
  renderAlert,
  renderIcon,
  type ProfileCompletenessResult,
  type TranslationKey,
  type Translator,
  type UploadQualityDiagnostics,
} from '@art-gallery/shared';
import { bindFileDropzones, renderFileDropzone } from '../../backoffice/src/fileDropzone.js';
import { bindHtmlEditors, renderHtmlEditorField } from '../../backoffice/src/htmlEditor.js';
import { bindArtworkFormControls } from '../../backoffice/src/artworkForm.js';
import {
  bindGenerateArtworkDescriptionButton,
  renderGenerateDescriptionButton,
} from '../../backoffice/src/aiArtworkDescription.js';
import { mountArtworkImageEditor } from '../../backoffice/src/artworkImageEditor.js';
import {
  classifyArtworkFile,
  computeHeightFromAspectRatio,
  extractImageOptimizationFromFormData,
  readImageDimensions,
} from '../../backoffice/src/artworkSizing.js';
import {
  artistApi,
  type ArtistArtwork,
  type ArtistExhibitionCall,
  type ArtistExhibitionSummary,
  type ArtistProfile,
} from './api.js';
import {
  buildArtistUrl,
  isModifiedNavigationClick,
  normalizeBasePath,
  parseArtistRoute,
  type ArtistRoute,
  type ArtistSectionId,
} from './router.js';

function escapeHtml(input: string): string {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formatUploadDiagnosticMessages(
  diagnostics: UploadQualityDiagnostics,
  t: Translator,
): Array<{ level: 'ok' | 'warn'; text: string }> {
  if (diagnostics.warnings.length === 0) {
    return [
      {
        level: 'ok',
        text: t('artist.artworks.uploadCheck.ok', {
          width: diagnostics.widthPx,
          height: diagnostics.heightPx,
        }),
      },
    ];
  }

  const messages: Array<{ level: 'ok' | 'warn'; text: string }> = [];
  if (diagnostics.warnings.includes('low_resolution')) {
    messages.push({
      level: 'warn',
      text: t('artist.artworks.uploadCheck.lowResolution', {
        width: diagnostics.widthPx,
        height: diagnostics.heightPx,
        dpi: diagnostics.effectiveDpi ?? 0,
        widthCm: diagnostics.widthCm ?? 0,
        heightCm: diagnostics.heightCm ?? 0,
      }),
    });
  }
  if (diagnostics.warnings.includes('aspect_ratio_mismatch')) {
    messages.push({
      level: 'warn',
      text: t('artist.artworks.uploadCheck.aspectMismatch', {
        diff: diagnostics.aspectRatioDiffPercent ?? 0,
        width: diagnostics.widthPx,
        height: diagnostics.heightPx,
        widthCm: diagnostics.widthCm ?? 0,
        heightCm: diagnostics.heightCm ?? 0,
      }),
    });
  }
  return messages;
}

const BASE_PATH = normalizeBasePath(
  (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL || '/artist/',
);

const locale = detectBrowserLocale();
const t = createTranslator(locale);

export const ARTIST_NAV_ITEMS: ReadonlyArray<{
  id: ArtistSectionId;
  icon: 'home' | 'image' | 'bar-chart' | 'user';
  labelKey: TranslationKey;
  tooltipKey: TranslationKey;
}> = [
  { id: 'dashboard', icon: 'home', labelKey: 'artist.nav.dashboard', tooltipKey: 'artist.navTooltip.dashboard' },
  { id: 'artworks', icon: 'image', labelKey: 'artist.nav.artworks', tooltipKey: 'artist.navTooltip.artworks' },
  { id: 'sales', icon: 'bar-chart', labelKey: 'artist.nav.sales', tooltipKey: 'artist.navTooltip.sales' },
  { id: 'profile', icon: 'user', labelKey: 'artist.nav.profile', tooltipKey: 'artist.navTooltip.profile' },
];

async function boot(): Promise<void> {
  const root = document.querySelector<HTMLDivElement>('#artist-root');
  if (!root) return;

  initGlobalTooltips(document.body);
  document.documentElement.lang = locale;
  document.title = t('artist.portalTitle');

  const params = new URLSearchParams(window.location.search);
  const path = window.location.pathname;

  if (path.endsWith('/invite') && params.get('token')) {
    await renderInviteView(root, params.get('token')!);
    return;
  }

  try {
    const session = await artistApi.me();
    if (session.authenticated && session.user?.artistId) {
      await renderPortalShell(root);
      return;
    }
  } catch {
    // Unauthenticated
  }

  await renderLoginView(root, params.get('authError') || '');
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

function renderAuthBrandHeader(title: string, branding: PublicGalleryBranding): string {
  const logoHtml = branding.logoUrl
    ? `<img class="ap-auth-logo" src="${escapeHtml(branding.logoUrl)}" alt="${escapeHtml(branding.title || title)}" />`
    : '';
  return `<div class="ap-auth-brand">${logoHtml}<h1>${escapeHtml(title)}</h1></div>`;
}

async function renderLoginView(root: HTMLElement, initialError = ''): Promise<void> {
  let providers = { password: true, magicLink: true, google: false, oidc: false, oidcDisplayName: 'SSO' };
  const [branding] = await Promise.all([
    fetchPublicGalleryBranding(),
    artistApi
      .providers()
      .then((p) => {
        providers = p;
      })
      .catch(() => {
        // Fallback
      }),
  ]);

  let activeTab: 'magic' | 'password' = 'magic';
  let banner = initialError ? t('auth.oauthError', { reason: initialError }) : '';
  let bannerType: 'error' | 'success' = 'error';

  const render = () => {
    root.innerHTML = `
      <div class="ap-auth-wrap">
        <div class="ap-card ap-auth-card">
          ${renderAuthBrandHeader(t('artist.portalTitle'), branding)}
          ${
            providers.google || providers.oidc
              ? `<div style="display:flex;flex-direction:column;gap:8px;margin:14px 0;">
                  ${
                    providers.google
                      ? `<a class="ap-btn ap-btn--secondary" href="/api/auth/oauth/google?portal=artist">${escapeHtml(t('auth.loginWithGoogle'))}</a>`
                      : ''
                  }
                  ${
                    providers.oidc
                      ? `<a class="ap-btn ap-btn--secondary" href="/api/auth/oauth/oidc?portal=artist">${escapeHtml(t('auth.loginWithOidc', { provider: providers.oidcDisplayName }))}</a>`
                      : ''
                  }
                </div>
                <p class="ap-muted" style="text-align:center;">— ${escapeHtml(t('auth.orDivider'))} —</p>`
              : ''
          }
          <div style="display:flex;gap:8px;margin-bottom:14px;">
            <button type="button" class="ap-btn ap-btn--sm ${activeTab === 'magic' ? 'ap-btn--primary' : 'ap-btn--secondary'}" data-tab="magic">${escapeHtml(t('auth.tabMagicLink'))}</button>
            <button type="button" class="ap-btn ap-btn--sm ${activeTab === 'password' ? 'ap-btn--primary' : 'ap-btn--secondary'}" data-tab="password">${escapeHtml(t('auth.tabPassword'))}</button>
          </div>
          ${
            activeTab === 'magic'
              ? `<form data-magic-form>
                  <p class="ap-muted">${escapeHtml(t('auth.magicLinkHint'))}</p>
                  <div class="ap-field">
                    <label>${escapeHtml(t('columns.email'))}</label>
                    <input name="email" type="email" required />
                  </div>
                  ${banner ? `<div class="ap-banner ap-banner--${bannerType}">${escapeHtml(banner)}</div>` : ''}
                  <button type="submit" class="ap-btn ap-btn--primary" style="width:100%;">${escapeHtml(t('auth.magicLinkSend'))}</button>
                </form>`
              : `<form data-login-form>
                  <div class="ap-field">
                    <label>${escapeHtml(t('columns.email'))}</label>
                    <input name="email" type="email" required />
                  </div>
                  <div class="ap-field">
                    <label>${escapeHtml(t('backoffice.passwordLabel'))}</label>
                    <input name="password" type="password" required />
                  </div>
                  ${banner ? `<div class="ap-banner ap-banner--${bannerType}">${escapeHtml(banner)}</div>` : ''}
                  <button type="submit" class="ap-btn ap-btn--primary" style="width:100%;">${escapeHtml(t('backoffice.loginButton'))}</button>
                </form>`
          }
        </div>
      </div>
    `;

    root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab === 'password' ? 'password' : 'magic';
        banner = '';
        render();
      });
    });

    root.querySelector<HTMLFormElement>('[data-magic-form]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget as HTMLFormElement);
      try {
        await artistApi.requestMagicLink(String(fd.get('email') ?? ''));
        banner = t('auth.magicLinkSent');
        bannerType = 'success';
      } catch {
        banner = t('backoffice.loginFailed');
        bannerType = 'error';
      }
      render();
    });

    root.querySelector<HTMLFormElement>('[data-login-form]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget as HTMLFormElement);
      try {
        await artistApi.login(String(fd.get('email') ?? ''), String(fd.get('password') ?? ''));
        await renderPortalShell(root);
      } catch {
        banner = t('backoffice.loginFailed');
        bannerType = 'error';
        render();
      }
    });
  };

  render();
}

async function renderInviteView(root: HTMLElement, token: string): Promise<void> {
  let invite: { email: string; name: string; role: string; galleryTitle: string } | null = null;
  let providers = { google: false, oidc: false, oidcDisplayName: 'SSO' };
  const branding = await fetchPublicGalleryBranding();
  try {
    invite = await artistApi.inspectInvite(token);
    providers = await artistApi.providers();
  } catch {
    root.innerHTML = `<div class="ap-auth-wrap"><div class="ap-card ap-auth-card">${renderAuthBrandHeader(t('artist.portalTitle'), branding)}<div class="ap-banner ap-banner--error">${escapeHtml(t('auth.inviteInvalid'))}</div></div></div>`;
    return;
  }

  let errorMsg = '';
  const render = () => {
    root.innerHTML = `
      <div class="ap-auth-wrap">
        <div class="ap-card ap-auth-card">
          ${renderAuthBrandHeader(t('auth.inviteTitle', { galleryTitle: invite!.galleryTitle }), branding)}
          <p class="ap-muted">${escapeHtml(t('auth.inviteSubtitleArtist'))}</p>
          ${
            providers.google
              ? `<a class="ap-btn ap-btn--secondary" style="width:100%;margin-bottom:12px;" href="/api/auth/oauth/google?portal=artist&inviteToken=${encodeURIComponent(token)}">${escapeHtml(t('auth.loginWithGoogle'))}</a>`
              : ''
          }
          <form data-accept-form>
            <div class="ap-field">
              <label>${escapeHtml(t('auth.setupNameLabel'))}</label>
              <input name="name" type="text" value="${escapeHtml(invite!.name)}" required />
            </div>
            <div class="ap-field">
              <label>${escapeHtml(t('auth.setupPasswordLabel'))}</label>
              <input name="password" type="password" minlength="8" required />
            </div>
            ${errorMsg ? `<div class="ap-banner ap-banner--error">${escapeHtml(errorMsg)}</div>` : ''}
            <button type="submit" class="ap-btn ap-btn--primary" style="width:100%;">${escapeHtml(t('auth.inviteAcceptPassword'))}</button>
          </form>
        </div>
      </div>
    `;

    root.querySelector<HTMLFormElement>('[data-accept-form]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget as HTMLFormElement);
      try {
        await artistApi.acceptInvite(token, {
          name: String(fd.get('name') ?? ''),
          password: String(fd.get('password') ?? ''),
        });
        window.history.replaceState(
          null,
          '',
          buildArtistUrl({ section: 'dashboard', artworkId: null }, BASE_PATH),
        );
        await renderPortalShell(root);
      } catch (err) {
        errorMsg = err instanceof Error ? err.message : t('auth.inviteInvalid');
        render();
      }
    });
  };
  render();
}

async function renderPortalShell(root: HTMLElement): Promise<void> {
  let profileData: { artist: ArtistProfile; completeness: ProfileCompletenessResult };
  let artworks: ArtistArtwork[] = [];
  let calls: ArtistExhibitionCall[] = [];
  let exhibitions: ArtistExhibitionSummary[] = [];
  let statusBanner = '';
  let statusIsError = false;
  let activeDropzoneCleanup: (() => void) | null = null;
  let activeImageEditorCleanup: (() => void) | null = null;

  const cleanupEditors = () => {
    activeDropzoneCleanup?.();
    activeDropzoneCleanup = null;
    activeImageEditorCleanup?.();
    activeImageEditorCleanup = null;
  };

  const refreshData = async () => {
    const [prof, arts, openCalls, exList] = await Promise.all([
      artistApi.getProfile(),
      artistApi.listArtworks(),
      artistApi.listCalls(),
      artistApi.listExhibitions(),
    ]);
    profileData = prof;
    artworks = arts.items;
    calls = openCalls.items;
    exhibitions = exList.items;
  };

  await refreshData();

  let activeRoute: ArtistRoute = parseArtistRoute(window.location.pathname, BASE_PATH).route;

  const syncUrl = (route: ArtistRoute, mode: 'push' | 'replace' = 'push'): void => {
    const nextUrl = buildArtistUrl(route, BASE_PATH);
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (currentUrl !== nextUrl) {
      if (mode === 'push') {
        window.history.pushState(null, '', nextUrl);
      } else {
        window.history.replaceState(null, '', nextUrl);
      }
    }
    activeRoute = route;
  };

  const resolveEditingArtwork = (): ArtistArtwork | null => {
    if (activeRoute.section !== 'artworks' || !activeRoute.artworkId) return null;
    const found = artworks.find((a) => a.id === activeRoute.artworkId) ?? null;
    if (!found) {
      syncUrl({ section: 'artworks', artworkId: null }, 'replace');
    }
    return found;
  };

  const initialParsed = parseArtistRoute(window.location.pathname, BASE_PATH);
  if (!initialParsed.canonical) {
    syncUrl(initialParsed.route, 'replace');
  } else {
    activeRoute = initialParsed.route;
  }

  const navigate = (route: ArtistRoute, mode: 'push' | 'replace' = 'push', clearBanner = true): void => {
    if (clearBanner) {
      statusBanner = '';
      statusIsError = false;
    }
    syncUrl(route, mode);
    render();
  };

  const handlePopState = () => {
    const parsed = parseArtistRoute(window.location.pathname, BASE_PATH);
    if (!parsed.canonical) {
      syncUrl(parsed.route, 'replace');
    } else {
      activeRoute = parsed.route;
    }
    statusBanner = '';
    statusIsError = false;
    render();
  };
  window.addEventListener('popstate', handlePopState);

  const render = () => {
    cleanupEditors();
    const activeSection = activeRoute.section;

    root.innerHTML = `
      <div class="ap-layout">
        <aside class="ap-sidebar">
          <div class="ap-sidebar-brand">
            <a class="ap-brand-link" href="https://peer2p.github.io/art-gallery/" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(t('common.appName'))}" title="${escapeHtml(t('common.appName'))}" data-tippy-placement="right">
              <img class="ap-brand-icon" src="${escapeHtml(`${BASE_PATH}/favicon.svg`)}" alt="" width="36" height="36" />
            </a>
            <div class="ap-sidebar-brand-text">
              <h1>${escapeHtml(t('artist.portalTitle'))}</h1>
              <div class="ap-muted ap-user">${escapeHtml(profileData.artist.name)}</div>
            </div>
          </div>
          <nav class="ap-nav" aria-label="${escapeHtml(t('artist.portalTitle'))}">
            ${ARTIST_NAV_ITEMS
              .map((item) => {
                const isActive = activeSection === item.id;
                const href = buildArtistUrl({ section: item.id, artworkId: null }, BASE_PATH);
                return `<a class="ap-nav-btn" href="${escapeHtml(href)}" data-nav="${item.id}" data-active="${isActive}"${isActive ? ' aria-current="page"' : ''} title="${escapeHtml(t(item.tooltipKey))}" data-tippy-placement="right">${renderIcon(item.icon, { size: 16 })} ${escapeHtml(t(item.labelKey))}</a>`;
              })
              .join('')}
          </nav>
          <div style="margin-top:auto;">
            <button type="button" class="ap-nav-btn" data-logout title="${escapeHtml(t('artist.navTooltip.logout'))}" data-tippy-placement="right">${renderIcon('log-out', { size: 16 })} ${escapeHtml(t('artist.nav.logout'))}</button>
          </div>
        </aside>
        <main class="ap-main" id="ap-main"></main>
      </div>
    `;

    root.querySelectorAll<HTMLAnchorElement>('a[data-nav]').forEach((link) => {
      link.addEventListener('click', (e) => {
        if (isModifiedNavigationClick(e)) return;
        e.preventDefault();
        const section = link.dataset.nav as ArtistSectionId;
        navigate({ section, artworkId: null }, 'push');
      });
    });

    root.querySelector('[data-logout]')?.addEventListener('click', async () => {
      window.removeEventListener('popstate', handlePopState);
      cleanupEditors();
      await artistApi.logout();
      await renderLoginView(root);
    });

    const main = root.querySelector<HTMLElement>('#ap-main')!;
    if (activeSection === 'dashboard') {
      renderDashboard(main);
    } else if (activeSection === 'artworks') {
      renderArtworks(main, resolveEditingArtwork());
    } else if (activeSection === 'sales') {
      void renderStatsAndSales(main);
    } else {
      renderProfile(main);
    }
  };

  const renderStatsAndSales = async (main: HTMLElement) => {
    main.innerHTML = `<div class="ap-card">${escapeHtml(t('common.loading'))}</div>`;
    try {
      const data = await artistApi.getStatsAndSales();
      const { telemetry, summary, sales } = data;
      const csvUrl = artistApi.getSalesCsvExportUrl(locale);

      main.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px;">
          <h2 style="margin:0;">${escapeHtml(t('artist.sales.title'))}</h2>
          <a class="bo-btn bo-btn--secondary" href="${escapeHtml(csvUrl)}" download>
            ${renderIcon('file-text', { size: 15 })} ${escapeHtml(t('artist.sales.exportCsv'))}
          </a>
        </div>

        <section class="ap-card">
          <h3>${escapeHtml(t('artist.sales.telemetrySection'))}</h3>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin:10px 0 16px;">
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="ap-muted" style="font-size:12px;">${escapeHtml(t('artist.sales.totalInspects'))}</div>
              <div style="font-size:20px;font-weight:700;">${telemetry.totalInspects}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="ap-muted" style="font-size:12px;">${escapeHtml(t('artist.sales.totalLikes'))}</div>
              <div style="font-size:20px;font-weight:700;">${telemetry.totalLikes}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="ap-muted" style="font-size:12px;">${escapeHtml(t('artist.sales.totalInquiries'))}</div>
              <div style="font-size:20px;font-weight:700;">${telemetry.totalInquiries}</div>
            </div>
          </div>

          <h4>${escapeHtml(t('artist.sales.artworkPerformance'))}</h4>
          ${
            telemetry.artworkPerformance.length === 0
              ? `<p class="ap-muted">${escapeHtml(t('artist.artworks.empty'))}</p>`
              : `
                <div style="overflow-x:auto;">
                  <table class="bo-table">
                    <thead>
                      <tr>
                        <th>${escapeHtml(t('backoffice.sales.colArtwork'))}</th>
                        <th>${escapeHtml(t('backoffice.dashboard.colInspects'))}</th>
                        <th>${escapeHtml(t('backoffice.dashboard.colLikes'))}</th>
                        <th>${escapeHtml(t('backoffice.dashboard.colInquiries'))}</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${telemetry.artworkPerformance
                        .map(
                          (row) => `
                            <tr>
                              <td><strong>${escapeHtml(row.title)}</strong></td>
                              <td>${row.inspects}</td>
                              <td>${row.likes}</td>
                              <td>${row.inquiries}</td>
                            </tr>
                          `,
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>
              `
          }
        </section>

        <section class="ap-card">
          <h3>${escapeHtml(t('artist.sales.settlementsSection'))}</h3>
          ${renderAlert({ variant: 'info', compact: true, message: t('artist.sales.privacyNote') })}
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin:10px 0 16px;">
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="ap-muted" style="font-size:12px;">${escapeHtml(t('artist.sales.soldCount'))}</div>
              <div style="font-size:20px;font-weight:700;">${summary.soldCount}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="ap-muted" style="font-size:12px;">${escapeHtml(t('artist.sales.totalEarned'))}</div>
              <div style="font-size:20px;font-weight:700;">${escapeHtml(formatCents(summary.totalArtistShareCents, summary.currency, locale))}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="ap-muted" style="font-size:12px;">${escapeHtml(t('artist.sales.paidOut'))}</div>
              <div style="font-size:20px;font-weight:700;color:#15803d;">${escapeHtml(formatCents(summary.paidOutCents, summary.currency, locale))}</div>
            </div>
            <div class="bo-card" style="margin:0;padding:12px;">
              <div class="ap-muted" style="font-size:12px;">${escapeHtml(t('artist.sales.openPayouts'))}</div>
              <div style="font-size:20px;font-weight:700;color:#b45309;">${escapeHtml(formatCents(summary.openPayoutsCents, summary.currency, locale))}</div>
            </div>
          </div>

          ${
            sales.length === 0
              ? `<p class="ap-muted">${escapeHtml(t('artist.sales.empty'))}</p>`
              : `
                <div style="overflow-x:auto;">
                  <table class="bo-table">
                    <thead>
                      <tr>
                        <th>${escapeHtml(t('backoffice.sales.colSaleNumber'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colDate'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colArtwork'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colChannel'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colGross'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colCommission'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colArtistShare'))}</th>
                        <th>${escapeHtml(t('backoffice.sales.colPayout'))}</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${sales
                        .map(
                          (s) => `
                            <tr>
                              <td><code>${escapeHtml(s.saleNumber)}</code></td>
                              <td>${escapeHtml(String(s.soldAt).slice(0, 10))}</td>
                              <td>${escapeHtml(s.artworkTitle)}</td>
                              <td>${escapeHtml(t(`saleChannel.${s.channel}` as TranslationKey))}</td>
                              <td>${escapeHtml(formatCents(s.grossAmountCents, s.currency, locale))}</td>
                              <td>${escapeHtml(formatBpsPercent(s.commissionBpsApplied, locale))}</td>
                              <td><strong>${escapeHtml(formatCents(s.artistShareCents, s.currency, locale))}</strong></td>
                              <td>${escapeHtml(t(`artistPayoutStatus.${s.artistPayoutStatus}` as TranslationKey))}${s.artistPayoutReference ? `<br /><small class="ap-muted">${escapeHtml(s.artistPayoutReference)}</small>` : ''}</td>
                            </tr>
                          `,
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>
              `
          }
        </section>
      `;
    } catch (err) {
      main.innerHTML = `<div class="ap-card">${renderAlert({ variant: 'danger', message: err instanceof Error ? err.message : String(err) })}</div>`;
    }
  };

  const renderDashboard = (main: HTMLElement) => {
    const c = profileData.completeness;
    main.innerHTML = `
      <h2>${escapeHtml(t('artist.dashboard.welcome', { name: profileData.artist.name }))}</h2>
      ${statusBanner ? renderAlert({ variant: 'success', message: statusBanner }) : ''}

      <section class="ap-card">
        <h3>${escapeHtml(t('artist.dashboard.completenessTitle'))}</h3>
        <div class="ap-muted">${escapeHtml(t('artist.dashboard.completenessSummary', { completed: c.completedCount, total: c.totalCount, percent: c.percent }))}</div>
        <div class="ap-progress-bar"><div class="ap-progress-fill" style="width:${c.percent}%;"></div></div>
        <ul class="ap-checklist">
          ${c.items
            .map(
              (item) =>
                `<li>${item.completed ? '✅' : '⬜'} ${escapeHtml(t(`artist.dashboard.step.${item.key}`))}</li>`,
            )
            .join('')}
        </ul>
      </section>

      <section class="ap-card">
        <h3>${escapeHtml(t('artist.dashboard.openCallsTitle'))}</h3>
        ${
          calls.length === 0
            ? `<p class="ap-muted">${escapeHtml(t('artist.dashboard.noOpenCalls'))}</p>`
            : calls
                .map((call) => {
                  const submittedIds = new Set(call.submissions.map((s) => s.artworkId));
                  return `
                  <div style="border-top:1px solid var(--ap-border);padding:14px 0;">
                    <div class="ap-row">
                      <strong>${escapeHtml(call.exhibitionTitle)}</strong>
                      <div class="ap-muted">
                        ${call.deadlineAt ? escapeHtml(t('artist.dashboard.deadline', { date: call.deadlineAt.slice(0, 10) })) : ''}
                        ${call.maxWorks ? ` · ${escapeHtml(t('artist.dashboard.maxWorks', { count: call.maxWorks }))}` : ''}
                      </div>
                    </div>
                    ${call.message ? `<p class="ap-muted">${escapeHtml(call.message)}</p>` : ''}
                    <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;">
                      ${artworks
                        .map((art) => {
                          const isSub = submittedIds.has(art.id);
                          return isSub
                            ? `<button type="button" class="ap-btn ap-btn--secondary ap-btn--sm" data-withdraw-call="${escapeHtml(call.id)}" data-artwork-id="${escapeHtml(art.id)}">✓ ${escapeHtml(art.title)} (${escapeHtml(t('artist.dashboard.withdraw'))})</button>`
                            : `<button type="button" class="ap-btn ap-btn--primary ap-btn--sm" data-submit-call="${escapeHtml(call.id)}" data-artwork-id="${escapeHtml(art.id)}">+ ${escapeHtml(art.title)}</button>`;
                        })
                        .join('')}
                    </div>
                  </div>
                `;
                })
                .join('')
        }
      </section>

      <section class="ap-card">
        <h3>${escapeHtml(t('artist.dashboard.myExhibitionsTitle'))}</h3>
        ${
          exhibitions.length === 0
            ? `<p class="ap-muted">${escapeHtml(t('artist.dashboard.noExhibitions'))}</p>`
            : `<div class="ap-grid-2">
                ${exhibitions
                  .map(
                    (ex) => `
                  <div class="ap-card" style="padding:16px;">
                    <strong>${escapeHtml(ex.title)}</strong>
                    <div class="ap-muted">${escapeHtml(ex.status)}</div>
                    ${
                      ex.canPreview3d
                        ? `<button type="button" class="ap-btn ap-btn--primary ap-btn--sm" style="margin-top:10px;" data-preview-ex="${escapeHtml(ex.id)}" data-preview-title="${escapeHtml(ex.title)}">
                            ${renderIcon('eye', { size: 15 })} ${escapeHtml(t('artist.dashboard.preview3d'))}
                          </button>`
                        : ''
                    }
                  </div>
                `,
                  )
                  .join('')}
              </div>`
        }
      </section>
    `;

    main.querySelectorAll<HTMLButtonElement>('[data-submit-call]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await artistApi.submitToCall(btn.dataset.submitCall!, btn.dataset.artworkId!);
        await refreshData();
        render();
      });
    });

    main.querySelectorAll<HTMLButtonElement>('[data-withdraw-call]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await artistApi.withdrawFromCall(btn.dataset.withdrawCall!, btn.dataset.artworkId!);
        await refreshData();
        render();
      });
    });

    main.querySelectorAll<HTMLButtonElement>('[data-preview-ex]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await open3dPreviewModal(btn.dataset.previewEx!, btn.dataset.previewTitle || '');
      });
    });
  };

  const renderArtworks = (main: HTMLElement, editingArtwork: ArtistArtwork | null) => {
    let lastDims: { widthPx: number; heightPx: number } | null = null;
    let diagnostics: UploadQualityDiagnostics | null = null;

    const isEdit = Boolean(editingArtwork);
    const artworkKind = editingArtwork?.kind ?? '';
    const priceEur =
      typeof editingArtwork?.priceCents === 'number' ? String(Math.round(editingArtwork.priceCents / 100)) : '';
    const mediumPresetKeys: TranslationKey[] = [
      'mediumPreset.oil',
      'mediumPreset.etching',
      'mediumPreset.acrylic',
      'mediumPreset.watercolor',
      'mediumPreset.charcoal',
      'mediumPreset.photography',
      'mediumPreset.lithograph',
      'mediumPreset.bronze',
      'mediumPreset.marble',
      'mediumPreset.mixedMedia',
    ];
    const currentImageUrl =
      editingArtwork && editingArtwork.kind !== 'sculpture' ? editingArtwork.imageUrl : null;

    const previewCardHtml =
      editingArtwork && editingArtwork.kind !== 'sculpture' && editingArtwork.imageUrl
        ? `
        <div class="bo-card bo-preview-card">
          <div class="bo-form-header ap-row">
            <h3 class="bo-heading-icon" style="margin:0;">${renderIcon('eye', { size: 17 })} ${escapeHtml(t('columns.preview'))}</h3>
            <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-toggle-image-editor>
              ${renderIcon('crop', { size: 14 })} ${escapeHtml(t('backoffice.artworks.imageEditorToggle'))}
            </button>
          </div>
          <div class="bo-preview-media" data-preview-media-static>
            <img src="${escapeHtml(editingArtwork.imageUrl)}" alt="${escapeHtml(editingArtwork.title)}" />
          </div>
          <div data-image-editor-host hidden></div>
        </div>
      `
        : '';

    main.innerHTML = `
      <div class="ap-row">
        <h2>${escapeHtml(t('artist.artworks.title'))}</h2>
      </div>
      ${statusBanner ? `<div class="ap-banner ap-banner--${statusIsError ? 'error' : 'success'}">${escapeHtml(statusBanner)}</div>` : ''}

      <div class="${previewCardHtml ? 'bo-master-detail' : ''}">
        <form class="bo-card" data-artwork-form data-artwork-mode="${isEdit ? 'edit' : 'create'}">
          <h3 class="bo-heading-icon">${renderIcon('image', { size: 18 })} ${escapeHtml(isEdit ? t('artist.artworks.editTitle') : t('artist.artworks.addNew'))}</h3>

          <div class="bo-row">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.artworks.kind'))}</label>
              <select name="kind" required>
                ${!isEdit ? `<option value="" ${artworkKind === '' ? 'selected' : ''} disabled>${escapeHtml(t('backoffice.artworks.selectKindPlaceholder'))}</option>` : ''}
                <option value="painting" ${artworkKind === 'painting' ? 'selected' : ''}>${escapeHtml(t('artworkKind.painting'))}</option>
                <option value="sculpture" ${artworkKind === 'sculpture' ? 'selected' : ''}>${escapeHtml(t('artworkKind.sculpture'))}</option>
              </select>
            </div>
            <div class="bo-field" data-artwork-for="any">
              <label>${escapeHtml(t('columns.title'))}</label>
              <input name="title" required value="${escapeHtml(editingArtwork?.title ?? '')}" />
            </div>
            <div class="bo-field" data-artwork-for="any">
              <label>${escapeHtml(t('backoffice.artworks.workNumber'))}</label>
              <input name="workNumber" maxlength="80" value="${escapeHtml(editingArtwork?.workNumber ?? '')}" />
            </div>
          </div>

          <div class="bo-row" data-artwork-for="any">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.artworks.medium'))}</label>
              <input name="medium" list="ap-medium-presets" placeholder="${escapeHtml(t('backoffice.artworks.mediumPlaceholder'))}" value="${escapeHtml(editingArtwork?.medium ?? '')}" />
              <datalist id="ap-medium-presets">
                ${mediumPresetKeys.map((k) => `<option value="${escapeHtml(t(k))}"></option>`).join('')}
              </datalist>
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.artworks.year'))}</label>
              <input name="year" maxlength="40" placeholder="${escapeHtml(t('backoffice.artworks.yearPlaceholder'))}" value="${escapeHtml(editingArtwork?.year ?? '')}" />
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.artworks.editionSize'))}</label>
              <input name="editionSize" type="number" min="1" step="1" value="${String(editingArtwork?.editionSize ?? 1)}" required />
            </div>
          </div>

          <div class="bo-row" data-artwork-for="any">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.artworks.widthCm'))}</label>
              <input name="widthCm" type="number" step="any" min="0.1" value="${String(editingArtwork?.widthCm ?? 100)}" required />
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.artworks.heightCm'))}</label>
              <input name="heightCm" type="number" step="any" min="0.1" value="${String(editingArtwork?.heightCm ?? 80)}" required />
            </div>
            <div class="bo-field bo-field--checkbox-inline" data-artwork-for="painting">
              <label><input name="keepAspectRatio" type="checkbox" checked /> ${escapeHtml(t('backoffice.artworks.keepAspectRatio'))}</label>
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.artworks.depthCm'))}</label>
              <input name="depthCm" type="number" step="any" min="0.1" value="${String(editingArtwork?.depthCm ?? 3)}" required />
            </div>
            <div class="bo-field" data-artwork-for="painting">
              <label>${escapeHtml(t('backoffice.artworks.cornerRadiusMm'))}</label>
              <input name="cornerRadiusMm" type="number" min="0" max="200" step="any" value="${String(editingArtwork?.cornerRadiusMm ?? 3)}" />
            </div>
            <div class="bo-field" data-artwork-for="painting">
              <label>${escapeHtml(t('backoffice.artworks.canvasColor'))}</label>
              <input name="canvasColor" type="color" value="${escapeHtml(editingArtwork?.canvasColor ?? '#e6e2d8')}" />
            </div>
          </div>

          <div class="bo-row" data-artwork-for="any">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.artworks.saleStatus'))}</label>
              <select name="saleStatus">
                ${(['for_sale', 'not_for_sale', 'reserved', 'sold'] as const)
                  .map(
                    (s) =>
                      `<option value="${s}" ${(editingArtwork?.saleStatus ?? 'not_for_sale') === s ? 'selected' : ''}>${escapeHtml(t(`saleStatus.${s}`))}</option>`,
                  )
                  .join('')}
              </select>
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.artworks.priceEur'))}</label>
              <input name="priceEur" type="number" step="1" value="${escapeHtml(priceEur)}" />
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.artworks.externalBuyUrl'))}</label>
              <input name="externalBuyUrl" type="url" value="${escapeHtml(editingArtwork?.externalBuyUrl ?? '')}" />
            </div>
          </div>

          <div class="bo-field" data-artwork-for="any">
            <label>${escapeHtml(t(isEdit ? 'backoffice.artworks.assetFileOptionalOnEdit' : 'backoffice.artworks.assetFile'))}</label>
            ${renderFileDropzone({
              name: 'assetFile',
              required: !isEdit,
              currentImageUrl,
              currentLabel: editingArtwork?.title ?? '',
              t,
            })}
          </div>
          <div data-upload-diag></div>

          <fieldset class="bo-fieldset" data-artwork-for="painting">
            <legend>${escapeHtml(t('backoffice.artworks.imageOptimizationSection'))}</legend>
            <div class="bo-row">
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.artworks.imageFormat'))}</label>
                <select name="imageFormat">
                  <option value="webp" selected>${escapeHtml(t('backoffice.artworks.imageFormatWebp'))}</option>
                  <option value="original">${escapeHtml(t('backoffice.artworks.imageFormatOriginal'))}</option>
                </select>
              </div>
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.artworks.imageMaxDim'))}</label>
                <select name="imageMaxDim">
                  <option value="2048" selected>2048 px</option>
                  <option value="4096">4096 px</option>
                  <option value="1024">1024 px</option>
                  <option value="0">${escapeHtml(t('backoffice.artworks.imageMaxDimOriginal'))}</option>
                </select>
              </div>
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.artworks.imageQuality'))}</label>
                <input name="imageQuality" type="number" min="40" max="100" value="85" />
              </div>
            </div>
          </fieldset>

          <div class="bo-field" data-artwork-for="any">
            <label>${escapeHtml(t('backoffice.artworks.description'))}</label>
            ${renderHtmlEditorField('description', editingArtwork?.description ?? '', t, {
              actionsHtml: renderGenerateDescriptionButton(t, { hidden: true }),
            })}
          </div>

          <div class="ap-row" data-artwork-for="any">
            <button type="submit" class="bo-btn bo-btn--primary">${renderIcon('save', { size: 15 })} ${escapeHtml(t('common.save'))}</button>
            ${isEdit ? `<button type="button" class="bo-btn bo-btn--secondary" data-cancel-edit>${escapeHtml(t('common.cancel'))}</button>` : ''}
          </div>
        </form>
        ${previewCardHtml}
      </div>

      <div class="ap-artworks-grid">
        ${
          artworks.length === 0
            ? `<p class="ap-muted">${escapeHtml(t('artist.artworks.empty'))}</p>`
            : artworks
                .map(
                  (art) => `
              <div class="bo-card ap-artwork-card">
                <img class="ap-artwork-thumb" src="${escapeHtml(art.thumbUrl)}" alt="${escapeHtml(art.title)}" loading="lazy" />
                <div class="ap-row">
                  <strong>${escapeHtml(art.title)}</strong>
                  ${art.isPlaced ? `<span class="bo-badge bo-badge--active">${escapeHtml(t('backoffice.filters.placed'))}</span>` : ''}
                </div>
                <div class="ap-muted">${art.widthCm} × ${art.heightCm} cm · ${escapeHtml(t('artist.artworks.likes', { count: art.likesCount }))}</div>
                <div class="ap-row">
                  <a
                    class="bo-btn bo-btn--secondary bo-btn--sm"
                    href="${escapeHtml(buildArtistUrl({ section: 'artworks', artworkId: art.id }, BASE_PATH))}"
                    data-edit-art="${escapeHtml(art.id)}"
                  >${escapeHtml(t('common.edit'))}</a>
                  <button
                    type="button"
                    class="bo-btn bo-btn--danger bo-btn--sm"
                    data-del-art="${escapeHtml(art.id)}"
                    ${art.isPlaced ? `disabled title="${escapeHtml(t('artist.artworks.cannotDeletePlaced'))}"` : ''}
                  >
                    ${renderIcon('trash', { size: 13 })} ${escapeHtml(t('common.delete'))}
                  </button>
                </div>
              </div>
            `,
                )
                .join('')
        }
      </div>
    `;

    const form = main.querySelector<HTMLFormElement>('[data-artwork-form]')!;
    activeDropzoneCleanup = bindFileDropzones(main, t);
    bindHtmlEditors(main, t);
    bindArtworkFormControls(form);
    bindGenerateArtworkDescriptionButton({
      form,
      artworkId: editingArtwork?.id ?? null,
      primaryAssetId: editingArtwork?.primaryAssetId ?? null,
      artistId: profileData.artist.id,
      locale,
      t,
      checkConfigured: () => artistApi.getAIStatus().then((s) => s.configured),
      generate: (payload) => artistApi.generateArtworkDescription(payload),
      onSuccess: (message) => {
        statusBanner = message;
        statusIsError = false;
        const bannerHost = main.querySelector('.ap-banner');
        if (bannerHost) {
          bannerHost.textContent = message;
        }
      },
      onError: (message) => {
        alert(message);
      },
    });

    // Bind Backoffice Artwork Image Editor (crop, contrast, saturation) when editing a 2D painting
    if (editingArtwork && editingArtwork.kind !== 'sculpture' && editingArtwork.imageUrl) {
      const currentArt = editingArtwork;
      const previewMedia = main.querySelector<HTMLElement>('[data-preview-media-static]');
      const editorHost = main.querySelector<HTMLElement>('[data-image-editor-host]');
      const toggleBtn = main.querySelector<HTMLButtonElement>('[data-toggle-image-editor]');

      const closeEditor = () => {
        activeImageEditorCleanup?.();
        activeImageEditorCleanup = null;
        if (editorHost) {
          editorHost.innerHTML = '';
          editorHost.hidden = true;
        }
        if (previewMedia) previewMedia.hidden = false;
        if (toggleBtn) toggleBtn.hidden = false;
      };

      toggleBtn?.addEventListener('click', () => {
        if (!editorHost) return;
        if (previewMedia) previewMedia.hidden = true;
        toggleBtn.hidden = true;
        editorHost.hidden = false;
        activeImageEditorCleanup?.();
        activeImageEditorCleanup = mountArtworkImageEditor({
          container: editorHost,
          imageUrl: currentArt.imageUrl,
          artworkTitle: currentArt.title,
          artworkWidthCm: currentArt.widthCm,
          t,
          onCancel: closeEditor,
          onSave: async (result) => {
            const uploaded = await artistApi.uploadAsset(result.file, {
              format: 'webp',
              maxDim: 2048,
              quality: 90,
            });
            const updatePayload: Record<string, unknown> = { primaryAssetId: uploaded.asset.id };
            if (result.updatedHeightCm !== null) {
              updatePayload.heightCm = result.updatedHeightCm;
            }
            await artistApi.updateArtwork(currentArt.id, updatePayload);
            statusBanner = t('artist.artworks.saved');
            statusIsError = false;
            await refreshData();
            navigate({ section: 'artworks', artworkId: currentArt.id }, 'replace', false);
          },
        });
      });
    }

    const fileInput = form.querySelector<HTMLInputElement>('input[name="assetFile"]');
    const widthInput = form.querySelector<HTMLInputElement>('input[name="widthCm"]');
    const heightInput = form.querySelector<HTMLInputElement>('input[name="heightCm"]');
    const keepAspectCheckbox = form.querySelector<HTMLInputElement>('input[name="keepAspectRatio"]');

    const updateLocalDiagnostics = () => {
      if (!lastDims) return;
      diagnostics = evaluateArtworkUploadQuality({
        widthPx: lastDims.widthPx,
        heightPx: lastDims.heightPx,
        widthCm: Number(widthInput?.value || 0),
        heightCm: Number(heightInput?.value || 0),
      });
      const host = form.querySelector('[data-upload-diag]');
      if (host) {
        host.innerHTML = formatUploadDiagnosticMessages(diagnostics, t)
          .map(
            (m) =>
              `<div class="ap-banner ap-banner--${m.level === 'ok' ? 'success' : 'warn'}">${escapeHtml(m.text)}</div>`,
          )
          .join('');
      }
    };

    widthInput?.addEventListener('input', () => {
      if (lastDims && keepAspectCheckbox?.checked && heightInput) {
        const computed = computeHeightFromAspectRatio(Number(widthInput.value), lastDims.widthPx, lastDims.heightPx);
        if (computed !== null) heightInput.value = String(computed);
      }
      updateLocalDiagnostics();
    });
    heightInput?.addEventListener('input', updateLocalDiagnostics);

    fileInput?.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      const dims = await readImageDimensions(file);
      if (dims) {
        lastDims = { widthPx: dims.width, heightPx: dims.height };
        if (keepAspectCheckbox?.checked && widthInput && heightInput) {
          const computed = computeHeightFromAspectRatio(Number(widthInput.value), dims.width, dims.height);
          if (computed !== null) heightInput.value = String(computed);
        }
        updateLocalDiagnostics();
      }
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const kind = String(fd.get('kind') || editingArtwork?.kind || 'painting');
      const file = fd.get('assetFile') as File | null;
      let primaryAssetId = editingArtwork?.primaryAssetId ?? '';

      if (file && file.size > 0) {
        const detectedKind = classifyArtworkFile(file);
        const opt = detectedKind === 'painting' ? extractImageOptimizationFromFormData(fd) : undefined;
        const uploaded = await artistApi.uploadAsset(file, {
          widthCm: Number(fd.get('widthCm') || 0),
          heightCm: Number(fd.get('heightCm') || 0),
          ...(opt ?? {}),
        });
        primaryAssetId = uploaded.asset.id;
      }

      if (!primaryAssetId) {
        alert(t('backoffice.dropzone.cta'));
        return;
      }

      const priceEurRaw = String(fd.get('priceEur') || '').trim();
      const payload = {
        kind,
        title: String(fd.get('title') ?? '').trim(),
        workNumber: String(fd.get('workNumber') ?? '').trim() || null,
        medium: String(fd.get('medium') ?? '').trim() || null,
        year: String(fd.get('year') ?? '').trim() || null,
        editionSize: Math.max(1, Math.round(Number(fd.get('editionSize') ?? 1))),
        saleStatus: String(fd.get('saleStatus') ?? 'not_for_sale'),
        priceCents: priceEurRaw ? Math.round(Number(priceEurRaw) * 100) : null,
        externalBuyUrl: String(fd.get('externalBuyUrl') ?? '').trim() || null,
        widthCm: Number(fd.get('widthCm') ?? 100),
        heightCm: Number(fd.get('heightCm') ?? 80),
        depthCm: Number(fd.get('depthCm') ?? 3),
        cornerRadiusMm: Number(fd.get('cornerRadiusMm') ?? 3),
        canvasColor: String(fd.get('canvasColor') ?? '#e6e2d8'),
        description: String(fd.get('description') ?? ''),
        primaryAssetId,
      };

      try {
        if (editingArtwork) {
          await artistApi.updateArtwork(editingArtwork.id, payload);
        } else {
          await artistApi.createArtwork(payload);
        }
        statusBanner = t('artist.artworks.saved');
        statusIsError = false;
        await refreshData();
        navigate({ section: 'artworks', artworkId: null }, 'push', false);
      } catch (err) {
        statusBanner = err instanceof Error ? err.message : 'Save failed';
        statusIsError = true;
        render();
      }
    });

    main.querySelector('[data-cancel-edit]')?.addEventListener('click', () => {
      navigate({ section: 'artworks', artworkId: null }, 'push');
    });

    main.querySelectorAll<HTMLAnchorElement>('a[data-edit-art]').forEach((link) => {
      link.addEventListener('click', (e) => {
        if (isModifiedNavigationClick(e)) return;
        e.preventDefault();
        const artworkId = link.dataset.editArt ?? null;
        navigate({ section: 'artworks', artworkId }, 'push');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });

    main.querySelectorAll<HTMLButtonElement>('[data-del-art]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const deletedId = btn.dataset.delArt!;
        const art = artworks.find((a) => a.id === deletedId);
        if (art?.isPlaced) {
          statusBanner = t('artist.artworks.cannotDeletePlaced');
          statusIsError = true;
          render();
          return;
        }
        try {
          await artistApi.deleteArtwork(deletedId);
          statusBanner = t('artist.artworks.deleted');
          statusIsError = false;
          await refreshData();
          if (activeRoute.artworkId === deletedId) {
            navigate({ section: 'artworks', artworkId: null }, 'replace', false);
            return;
          }
        } catch (err) {
          statusBanner = err instanceof Error ? err.message : t('artist.artworks.cannotDeletePlaced');
          statusIsError = true;
        }
        render();
      });
    });
  };

  const renderProfile = (main: HTMLElement) => {
    const a = profileData.artist;

    main.innerHTML = `
      <h2>${escapeHtml(t('artist.profile.title'))}</h2>
      ${statusBanner ? `<div class="ap-banner ap-banner--${statusIsError ? 'error' : 'success'}">${escapeHtml(statusBanner)}</div>` : ''}
      <form class="bo-card" data-profile-form>
        <div class="ap-grid-2">
          <div class="bo-field">
            <label>${escapeHtml(t('columns.name'))}</label>
            <input name="name" type="text" required value="${escapeHtml(a.name)}" />
          </div>
          <div class="bo-field">
            <label>${escapeHtml(t('artist.profile.websiteLabel'))}</label>
            <input name="website" type="url" value="${escapeHtml(a.website ?? '')}" />
          </div>
          <div class="bo-field">
            <label>${escapeHtml(t('artist.profile.locationLabel'))}</label>
            <input name="location" type="text" value="${escapeHtml(a.location ?? '')}" />
          </div>
          <div class="bo-field">
            <label>${escapeHtml(t('artist.profile.birthYearLabel'))}</label>
            <input name="birthYear" type="number" value="${escapeHtml(a.birthYear ? String(a.birthYear) : '')}" />
          </div>
        </div>
        <div class="bo-field">
          <label>${escapeHtml(t('artist.profile.avatarLabel'))}</label>
          ${renderFileDropzone({
            name: 'avatarFile',
            accept: 'image/*',
            currentImageUrl: a.avatarUrl,
            currentLabel: a.name,
            previewVariant: 'avatar',
            t,
          })}
        </div>
        <div class="bo-field">
          <label>${escapeHtml(t('artist.profile.shortBioLabel'))}</label>
          ${renderHtmlEditorField('shortBio', a.shortBio ?? '', t)}
        </div>
        <div class="bo-field">
          <label>${escapeHtml(t('artist.profile.bioLabel'))}</label>
          ${renderHtmlEditorField('bio', a.bio ?? '', t)}
        </div>
        <button type="submit" class="bo-btn bo-btn--primary">${renderIcon('save', { size: 15 })} ${escapeHtml(t('artist.profile.save'))}</button>
      </form>
    `;

    activeDropzoneCleanup = bindFileDropzones(main, t);
    bindHtmlEditors(main, t);

    main.querySelector<HTMLFormElement>('[data-profile-form]')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget as HTMLFormElement);
      let avatarAssetId = a.avatarAssetId;
      const avatarFile = fd.get('avatarFile') as File | null;
      if (avatarFile && avatarFile.size > 0) {
        const uploaded = await artistApi.uploadAsset(avatarFile);
        avatarAssetId = uploaded.asset.id;
      }
      const birthYearRaw = String(fd.get('birthYear') ?? '').trim();
      await artistApi.saveProfile({
        name: String(fd.get('name') ?? '').trim(),
        website: String(fd.get('website') ?? '').trim() || null,
        location: String(fd.get('location') ?? '').trim() || null,
        birthYear: birthYearRaw ? Number(birthYearRaw) : null,
        shortBio: String(fd.get('shortBio') ?? ''),
        bio: String(fd.get('bio') ?? ''),
        avatarAssetId,
      });
      statusBanner = t('artist.profile.saved');
      statusIsError = false;
      await refreshData();
      render();
    });
  };

  render();
}

async function open3dPreviewModal(exhibitionId: string, title: string): Promise<void> {
  const modal = document.createElement('div');
  modal.className = 'ap-preview-modal';
  modal.innerHTML = `
    <div class="ap-preview-bar">
      <strong>${escapeHtml(title)} — ${escapeHtml(t('artist.dashboard.preview3d'))}</strong>
      <button type="button" class="ap-btn ap-btn--secondary ap-btn--sm" data-close-preview>${escapeHtml(t('artist.dashboard.closePreview'))}</button>
    </div>
    <div class="ap-preview-canvas-host" data-preview-host></div>
  `;
  document.body.appendChild(modal);

  modal.querySelector('[data-close-preview]')?.addEventListener('click', () => {
    modal.remove();
  });

  try {
    const payload = await artistApi.getExhibitionPreview(exhibitionId);
    const host = modal.querySelector<HTMLElement>('[data-preview-host]')!;
    // Dynamically import @art-gallery/viewer to keep the initial artist portal bundle tiny
    const viewerMod = (await import('@art-gallery/viewer')) as {
      mountGalleryViewer?: (container: HTMLElement, options: Record<string, unknown>) => { dispose?: () => void };
    };
    if (typeof viewerMod.mountGalleryViewer === 'function') {
      const instance = viewerMod.mountGalleryViewer(host, { payload, readOnly: true });
      modal.querySelector('[data-close-preview]')?.addEventListener('click', () => {
        instance?.dispose?.();
      });
    } else {
      const slug = (payload.exhibition as { slug?: string } | undefined)?.slug;
      host.innerHTML = `<iframe src="/${encodeURIComponent(slug ?? '')}" style="width:100%;height:100%;border:0;"></iframe>`;
    }
  } catch (err) {
    const host = modal.querySelector<HTMLElement>('[data-preview-host]')!;
    host.innerHTML = `<div style="color:#fff;padding:24px;">${escapeHtml(String(err))}</div>`;
  }
}

if (typeof document !== 'undefined') {
  void boot();
}
