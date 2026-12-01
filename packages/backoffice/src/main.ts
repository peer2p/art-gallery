import './styles.css';
import {
  createTranslator,
  detectBrowserLocale,
  GALLERY_ARCHITECTURAL_PRESETS,
  getGalleryArchitecturalPreset,
  type ArtistLink,
  type MaterialConfig,
  type ProceduralGalleryConfig,
  type TranslationKey,
} from '@art-gallery/shared';
import { api, type ApiEntity } from './api.js';
import { ActivityTracker, mountActivityBanner, setButtonBusy } from './activityIndicator.js';
import { DecorationPreviewViewer } from '@art-gallery/viewer/decoration-preview';
import type { DecorationSpec } from '@art-gallery/viewer/types';
import { PlacementEditor3D, sortArtistsByName } from './editor3d.js';
import { ListController } from './listController.js';
import { getGalleryUrl } from './urls.js';
import { stripFileExtension, toArtworkSlug } from './filenameUtils.js';
import { bindColorControls, getTextureDisplayName, openPbrMaterialDialog, renderColorInput } from './materialDialog.js';
import { generateDerivedTextureFiles, type DerivedTextureMapMode } from './normalMapGenerator.js';
import {
  buildBackofficeUrl,
  DEFAULT_SORT_BY,
  DEFAULT_SORT_DIR,
  isModifiedNavigationClick,
  normalizeBasePath,
  parseBackofficeRoute,
  type BackofficeRoute,
  type SectionId,
} from './router.js';

interface ColumnDef {
  key: string;
  labelKey: TranslationKey;
  sortable?: boolean;
  render?: (row: ApiEntity) => string;
}

const locale = detectBrowserLocale();
const t = createTranslator(locale);
document.documentElement.lang = locale;
document.title = t('backoffice.title');

const NAV_ITEMS: { id: SectionId; labelKey: TranslationKey }[] = [
  { id: 'gallerists', labelKey: 'backoffice.nav.gallerists' },
  { id: 'exhibitions', labelKey: 'backoffice.nav.exhibitions' },
  { id: 'galleries', labelKey: 'backoffice.nav.galleries' },
  { id: 'artists', labelKey: 'backoffice.nav.artists' },
  { id: 'artworks', labelKey: 'backoffice.nav.artworks' },
  { id: 'frames', labelKey: 'backoffice.nav.frames' },
  { id: 'pedestals', labelKey: 'backoffice.nav.pedestals' },
  { id: 'decorations', labelKey: 'backoffice.nav.decorations' },
  { id: 'textures', labelKey: 'backoffice.nav.textures' },
  { id: 'inquiries', labelKey: 'backoffice.nav.inquiries' },
  { id: 'subscribers', labelKey: 'backoffice.nav.subscribers' },
];

const BASE_PATH = normalizeBasePath(
  (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL || '/backoffice/',
);
const root = document.querySelector<HTMLDivElement>('#backoffice-root')!;
const activityTracker = new ActivityTracker();
mountActivityBanner(activityTracker, document.body);
let isAuthenticated = false;
let activeRoute: BackofficeRoute = parseBackofficeRoute(
  window.location.pathname,
  window.location.search,
  BASE_PATH,
).route;
let activeEditor: PlacementEditor3D | null = null;
let activeDecorationPreview: DecorationPreviewViewer | null = null;
let activeObserver: IntersectionObserver | null = null;
let adminEmail = '';
let navigationToken = 0;

function syncUrl(route: BackofficeRoute, mode: 'push' | 'replace' = 'push'): void {
  const nextUrl = buildBackofficeUrl(route, BASE_PATH);
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (currentUrl !== nextUrl) {
    if (mode === 'push') {
      window.history.pushState(null, '', nextUrl);
    } else {
      window.history.replaceState(null, '', nextUrl);
    }
  }
  activeRoute = route;
}

function updateSidebarActiveState(section: SectionId): void {
  root.querySelectorAll<HTMLAnchorElement>('a[data-section]').forEach((link) => {
    const isActive = link.dataset.section === section;
    link.dataset.active = String(isActive);
    if (isActive) {
      link.setAttribute('aria-current', 'page');
    } else {
      link.removeAttribute('aria-current');
    }
  });
}

async function navigate(route: BackofficeRoute, mode: 'push' | 'replace' = 'push'): Promise<void> {
  syncUrl(route, mode);
  await renderRoute(route);
}

async function renderRoute(route: BackofficeRoute): Promise<void> {
  const token = ++navigationToken;
  activeRoute = route;
  updateSidebarActiveState(route.section);
  const main = document.querySelector<HTMLElement>('#bo-main-content');
  if (!main) return;
  await mountSection(main, route, token);
}

window.addEventListener('popstate', () => {
  if (!isAuthenticated) return;
  const parsed = parseBackofficeRoute(window.location.pathname, window.location.search, BASE_PATH);
  if (!parsed.canonical) {
    syncUrl(parsed.route, 'replace');
  }
  void renderRoute(parsed.route);
});

async function boot(): Promise<void> {
  try {
    const session = await api.me();
    if (session.authenticated) {
      isAuthenticated = true;
      adminEmail = session.email ?? '';
      await renderShell();
      return;
    }
  } catch {
    // Show login screen when unauthenticated or server unavailable
  }
  isAuthenticated = false;
  renderLogin();
}

function renderLogin(errorMsg = ''): void {
  root.innerHTML = `
    <div class="bo-login-wrap">
      <form class="bo-card bo-login-card" novalidate>
        <h1>${escapeHtml(t('backoffice.title'))}</h1>
        <p class="bo-muted">${escapeHtml(t('backoffice.loginSubtitle'))}</p>
        <div class="bo-field">
          <label for="bo-email">${escapeHtml(t('backoffice.emailLabel'))}</label>
          <input id="bo-email" name="email" type="email" required autocomplete="email" aria-invalid="false" />
          <div class="error-msg"><span role="img" aria-label="${escapeHtml(t('common.errorPrefix'))}">❌</span> ${escapeHtml(t('backoffice.emailError'))}</div>
        </div>
        <div class="bo-field">
          <label for="bo-password">${escapeHtml(t('backoffice.passwordLabel'))}</label>
          <input id="bo-password" name="password" type="password" required autocomplete="current-password" aria-invalid="false" />
          <div class="error-msg"><span role="img" aria-label="${escapeHtml(t('common.errorPrefix'))}">❌</span> ${escapeHtml(t('backoffice.passwordError'))}</div>
        </div>
        ${errorMsg ? `<p class="bo-error-banner">${escapeHtml(errorMsg)}</p>` : ''}
        <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(t('backoffice.loginButton'))}</button>
      </form>
    </div>
  `;

  const form = root.querySelector<HTMLFormElement>('form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }
    const fd = new FormData(form);
    const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    const restoreBtn = setButtonBusy(submitBtn, t('backoffice.status.loading'));
    try {
      const res = await activityTracker.track(t('backoffice.status.loading'), () =>
        api.login(String(fd.get('email') ?? ''), String(fd.get('password') ?? '')),
      );
      isAuthenticated = true;
      adminEmail = res.email;
      await renderShell();
    } catch {
      restoreBtn();
      renderLogin(t('backoffice.loginFailed'));
    }
  });
}

async function renderShell(): Promise<void> {
  cleanupActiveSection();

  const parsed = parseBackofficeRoute(window.location.pathname, window.location.search, BASE_PATH);
  if (!parsed.canonical) {
    syncUrl(parsed.route, 'replace');
  } else {
    activeRoute = parsed.route;
  }

  root.innerHTML = `
    <div class="bo-layout">
      <aside class="bo-sidebar">
        <h1>${escapeHtml(t('backoffice.title'))}</h1>
        <p class="bo-user">${escapeHtml(adminEmail)}</p>
        <nav class="bo-nav" aria-label="${escapeHtml(t('backoffice.title'))}">
          ${NAV_ITEMS.map((item) => {
            const isActive = item.id === activeRoute.section;
            const href = buildBackofficeUrl({ section: item.id, entityId: null, view: 'list' }, BASE_PATH);
            return `
            <a class="bo-nav-btn" href="${escapeHtml(href)}" data-section="${item.id}" data-active="${isActive}"${isActive ? ' aria-current="page"' : ''}>
              ${escapeHtml(t(item.labelKey))}
            </a>
          `;
          }).join('')}
        </nav>
        <div class="bo-sidebar-footer">
          <a class="bo-nav-btn" href="${escapeHtml(getGalleryUrl(window.location))}">${escapeHtml(t('backoffice.openGallery'))}</a>
          <button type="button" class="bo-nav-btn" data-logout>${escapeHtml(t('backoffice.logout'))}</button>
        </div>
      </aside>
      <main class="bo-main" id="bo-main-content">
        <div class="bo-card">${escapeHtml(t('common.loading'))}</div>
      </main>
    </div>
  `;

  root.querySelectorAll<HTMLAnchorElement>('a[data-section]').forEach((link) => {
    link.addEventListener('click', (e) => {
      if (isModifiedNavigationClick(e)) return;
      e.preventDefault();
      const section = link.dataset.section as SectionId;
      void navigate({ section, entityId: null, view: 'list' }, 'push');
    });
  });

  root.querySelector('[data-logout]')?.addEventListener('click', async () => {
    await api.logout();
    isAuthenticated = false;
    cleanupActiveSection();
    renderLogin();
  });

  await renderRoute(activeRoute);
}

function cleanupActiveSection(): void {
  activeEditor?.dispose();
  activeEditor = null;
  activeDecorationPreview?.dispose();
  activeDecorationPreview = null;
  activeObserver?.disconnect();
  activeObserver = null;
}

async function mountSection(main: HTMLElement, route: BackofficeRoute, token: number): Promise<void> {
  cleanupActiveSection();
  const { section } = route;
  main.innerHTML = `<div class="bo-card">${escapeHtml(t('common.loading'))}</div>`;

  try {
    if (section === 'gallerists') {
      let gallerist = await activityTracker.track(t('backoffice.status.loading'), () => api.getGallerist());
      if (token !== navigationToken) return;

      const emptyRefs = {
        galleriesList: [],
        artistsList: [],
        framesList: [],
        pedestalsList: [],
        artworksList: [],
        decorationsList: [],
        texturesList: [],
      };

      const rerenderGallerist = () => {
        main.innerHTML = `<div class="bo-grid">${renderMasterForm('gallerists', gallerist, emptyRefs)}</div>`;
        const form = main.querySelector<HTMLFormElement>('[data-master-form]');
        bindColorControls(main);
        form?.addEventListener('submit', async (event) => {
          event.preventDefault();
          try {
            const saved = await activityTracker.track(t('backoffice.status.saving'), async () => {
              const data = await buildFormPayload('gallerists', new FormData(form), gallerist);
              return api.saveGallerist(data);
            });
            gallerist = saved;
            rerenderGallerist();
          } catch (err) {
            alert(t('backoffice.status.actionError', { details: String(err) }));
          }
        });
      };

      rerenderGallerist();
      return;
    }

    const controller = new ListController(
      (opts) => api.listPage(section, opts),
      route.sortBy ?? DEFAULT_SORT_BY,
      route.sortDir ?? DEFAULT_SORT_DIR,
      20,
    );
    if (section === 'artworks' && route.artistId) {
      controller.filters.artistId = route.artistId;
    }

    const [
      ,
      galleriesList,
      artistsList,
      framesList,
      pedestalsList,
      artworksList,
      decorationsList,
      texturesList,
    ] = await activityTracker.track(t('backoffice.status.loading'), () =>
      Promise.all([
        controller.loadInitial(),
        section === 'exhibitions' ? api.listAll('galleries') : Promise.resolve([]),
        section === 'artworks' || section === 'exhibitions' ? api.listAll('artists') : Promise.resolve([]),
        section === 'artworks' || section === 'exhibitions' ? api.listAll('frames') : Promise.resolve([]),
        section === 'artworks' || section === 'exhibitions' ? api.listAll('pedestals') : Promise.resolve([]),
        section === 'exhibitions' ? api.listAll('artworks') : Promise.resolve([]),
        section === 'galleries' || section === 'exhibitions' ? api.listAll('decorations') : Promise.resolve([]),
        section === 'galleries' || section === 'frames' ? api.listAll('textures') : Promise.resolve([]),
      ]),
    );

    if (token !== navigationToken) return;

    const refs = { galleriesList, artistsList, framesList, pedestalsList, artworksList, decorationsList, texturesList };

    const openExhibitionEditor = (ex: ApiEntity, gallery: ApiEntity) => {
      activeObserver?.disconnect();
      activeObserver = null;
      activeDecorationPreview?.dispose();
      activeDecorationPreview = null;
      activeEditor?.dispose();
      activeEditor = new PlacementEditor3D(
        main,
        ex,
        gallery,
        refs.artworksList,
        refs.artistsList,
        refs.framesList,
        refs.pedestalsList,
        refs.decorationsList,
        t,
        () => void navigate({ section: 'exhibitions', entityId: null, view: 'list' }, 'push'),
      );
      void activeEditor.mount();
    };

    const openGalleryEditor = (gallery: ApiEntity) => {
      activeObserver?.disconnect();
      activeObserver = null;
      activeDecorationPreview?.dispose();
      activeDecorationPreview = null;
      activeEditor?.dispose();
      activeEditor = new PlacementEditor3D(
        main,
        null,
        gallery,
        [],
        [],
        [],
        [],
        refs.decorationsList,
        t,
        () => void navigate({ section: 'galleries', entityId: null, view: 'list' }, 'push'),
      );
      void activeEditor.mount();
    };

    if (section === 'exhibitions' && route.view === 'editor3d' && route.entityId) {
      let ex = controller.items.find((item) => item.id === route.entityId) ?? null;
      if (!ex) {
        try {
          ex = await api.getById('exhibitions', route.entityId);
        } catch {
          ex = null;
        }
      }
      if (token !== navigationToken) return;

      let gallery = ex ? refs.galleriesList.find((g) => g.id === ex.galleryId) ?? null : null;
      if (ex && !gallery && typeof ex.galleryId === 'string') {
        try {
          gallery = await api.getById('galleries', ex.galleryId);
        } catch {
          gallery = null;
        }
      }
      if (token !== navigationToken) return;

      if (ex && gallery) {
        openExhibitionEditor(ex, gallery);
        return;
      }

      // Exhibition or gallery could not be found -> fall back cleanly to the exhibitions list
      syncUrl({ section: 'exhibitions', entityId: null, view: 'list' }, 'replace');
    } else if (section === 'galleries' && route.view === 'editor3d' && route.entityId) {
      let gallery = controller.items.find((item) => item.id === route.entityId) ?? null;
      if (!gallery) {
        try {
          gallery = await api.getById('galleries', route.entityId);
        } catch {
          gallery = null;
        }
      }
      if (token !== navigationToken) return;

      if (gallery) {
        openGalleryEditor(gallery);
        return;
      }

      // Gallery could not be found -> fall back cleanly to the galleries list
      syncUrl({ section: 'galleries', entityId: null, view: 'list' }, 'replace');
    } else if (route.entityId) {
      const inLoadedPage = controller.items.find((item) => item.id === route.entityId) ?? null;
      if (inLoadedPage) {
        controller.selectRow(inLoadedPage.id);
      } else {
        let fetched: ApiEntity | null = null;
        try {
          fetched = await api.getById(section, route.entityId);
        } catch {
          fetched = null;
        }
        if (token !== navigationToken) return;
        if (fetched) {
          controller.selectRow(fetched.id, fetched);
        } else {
          controller.selectRow(null);
          syncUrl(
            {
              section,
              entityId: null,
              view: 'list',
              artistId: section === 'artworks' ? controller.filters.artistId || undefined : undefined,
              sortBy: controller.sortBy,
              sortDir: controller.sortDir,
            },
            'replace',
          );
        }
      }
    }

    const buildCurrentListRoute = (selectedId: string | null = controller.selectedId): BackofficeRoute => ({
      section,
      entityId: selectedId,
      view: 'list',
      artistId: section === 'artworks' ? controller.filters.artistId || undefined : undefined,
      sortBy: controller.sortBy,
      sortDir: controller.sortDir,
    });

    const rerender = () => {
      activeObserver?.disconnect();
      activeObserver = null;
      activeDecorationPreview?.dispose();
      activeDecorationPreview = null;

      const selected = controller.selectedItem;
      const formHtml = renderMasterForm(section, selected, refs);
      const detailPreviewHtml =
        section === 'artworks' && selected
          ? renderArtworkPreviewCard(selected, refs)
          : section === 'decorations' && selected
            ? renderDecorationPreviewCard(selected)
            : '';
      const columns = getColumnsForSection(section);
      const listHtml = renderPaginatedTable(section, controller, columns, refs);

      main.innerHTML = `
        <div class="bo-grid">
          <div class="${detailPreviewHtml ? 'bo-master-detail' : ''}">
            ${formHtml}
            ${detailPreviewHtml}
          </div>
          ${listHtml}
        </div>
      `;

      if (section === 'decorations' && selected) {
        const previewCanvas = main.querySelector<HTMLCanvasElement>('[data-decoration-preview-canvas]');
        if (previewCanvas) {
          const spec: DecorationSpec = {
            id: selected.id,
            name: String(selected.name ?? ''),
            type: (selected.type as 'gltf' | 'procedural') ?? 'procedural',
            proceduralKind: (selected.proceduralKind as DecorationSpec['proceduralKind']) ?? null,
            modelAssetUrl: selected.modelAssetId ? `/api/assets/${String(selected.modelAssetId)}/file` : null,
            scale: Number(selected.scale ?? 1),
            alignX: Number(selected.alignX ?? 0.5),
            alignZ: Number(selected.alignZ ?? 0.5),
            rotationYDeg: Number(selected.rotationYDeg ?? 0),
          };
          try {
            activeDecorationPreview = new DecorationPreviewViewer(previewCanvas, spec);
          } catch {
            // Keep form usable if WebGL preview cannot be initialized
          }
        }
      }

      bindMasterFormEvents(main, section, controller, refs, buildCurrentListRoute, rerender);
      bindTableEvents(
        main,
        section,
        controller,
        refs,
        buildCurrentListRoute,
        openExhibitionEditor,
        openGalleryEditor,
        rerender,
      );
    };

    rerender();
  } catch (err) {
    if (token !== navigationToken) return;
    main.innerHTML = `
      <div class="bo-card">
        <h2>${escapeHtml(t('backoffice.connectionErrorTitle'))}</h2>
        <p>${escapeHtml(t('backoffice.connectionErrorBody', { details: String(err) }))}</p>
      </div>
    `;
  }
}

function getColumnsForSection(section: SectionId): ColumnDef[] {
  switch (section) {
    case 'galleries':
      return [
        { key: 'name', labelKey: 'columns.name', sortable: true },
        { key: 'slug', labelKey: 'columns.slug', sortable: true },
        { key: 'modelType', labelKey: 'columns.modelType', sortable: true },
      ];
    case 'frames':
      return [
        { key: 'name', labelKey: 'columns.name', sortable: true },
        { key: 'profileShape', labelKey: 'columns.profileShape', sortable: true },
        { key: 'profileWidthCm', labelKey: 'columns.profileWidthCm', sortable: true },
        { key: 'matboardWidthCm', labelKey: 'columns.matboardWidthCm', sortable: true },
      ];
    case 'pedestals':
      return [
        { key: 'name', labelKey: 'columns.name', sortable: true },
        { key: 'shape', labelKey: 'columns.shape', sortable: true },
        { key: 'widthCm', labelKey: 'columns.widthCm', sortable: true },
        { key: 'heightCm', labelKey: 'columns.heightCm', sortable: true },
      ];
    case 'decorations':
      return [
        { key: 'name', labelKey: 'columns.name', sortable: true },
        { key: 'type', labelKey: 'columns.type', sortable: true },
        { key: 'scale', labelKey: 'columns.scale', sortable: true },
        { key: 'alignX', labelKey: 'columns.alignX', sortable: true },
        { key: 'alignZ', labelKey: 'columns.alignZ', sortable: true },
      ];
    case 'textures':
      return [
        {
          key: 'preview',
          labelKey: 'columns.preview',
          sortable: false,
          render: (row) => {
            const url = typeof row.url === 'string' ? row.url : '';
            return url
              ? `<img class="bo-thumb" src="${escapeHtml(url)}" alt="${escapeHtml(String(row.originalFilename ?? ''))}" loading="lazy" />`
              : `<span class="bo-muted">${escapeHtml(t('common.none'))}</span>`;
          },
        },
        {
          key: 'name',
          labelKey: 'columns.name',
          sortable: true,
          render: (row) => escapeHtml(getTextureDisplayName(row)),
        },
        {
          key: 'originalFilename',
          labelKey: 'columns.filename',
          sortable: true,
          render: (row) => {
            const fname = String(row.originalFilename ?? '');
            return `<span class="bo-filename-ellipsis" title="${escapeHtml(fname)}">${escapeHtml(fname)}</span>`;
          },
        },
        {
          key: 'sizeBytes',
          labelKey: 'columns.sizeBytes',
          sortable: true,
          render: (row) => `${Math.max(1, Math.round(Number(row.sizeBytes ?? 0) / 1024))} KB`,
        },
      ];
    case 'gallerists':
      return [
        {
          key: 'preview',
          labelKey: 'columns.preview',
          sortable: false,
          render: (row) => {
            const url = typeof row.logoUrl === 'string' ? row.logoUrl : '';
            return url
              ? `<img class="bo-thumb" src="${escapeHtml(url)}" alt="${escapeHtml(String(row.title ?? ''))}" loading="lazy" />`
              : `<span class="bo-muted">${escapeHtml(t('common.none'))}</span>`;
          },
        },
        { key: 'title', labelKey: 'columns.title', sortable: true },
        { key: 'ownerName', labelKey: 'backoffice.gallerists.ownerName', sortable: false },
        {
          key: 'isActive',
          labelKey: 'backoffice.gallerists.isActive',
          sortable: true,
          render: (row) => (row.isActive ? `✓` : `—`),
        },
      ];
    case 'artists':
      return [
        {
          key: 'preview',
          labelKey: 'columns.preview',
          sortable: false,
          render: (row) => {
            const url = typeof row.avatarUrl === 'string' ? row.avatarUrl : '';
            return url
              ? `<img class="bo-avatar" src="${escapeHtml(url)}" alt="${escapeHtml(String(row.name ?? ''))}" loading="lazy" />`
              : `<span class="bo-muted">${escapeHtml(t('common.none'))}</span>`;
          },
        },
        { key: 'name', labelKey: 'columns.name', sortable: true },
        { key: 'slug', labelKey: 'columns.slug', sortable: true },
        { key: 'location', labelKey: 'columns.location', sortable: true },
      ];
    case 'artworks':
      return [
        {
          key: 'preview',
          labelKey: 'columns.preview',
          sortable: false,
          render: (row) => {
            const url = typeof row.primaryAssetUrl === 'string' ? row.primaryAssetUrl : '';
            if (row.kind === 'sculpture') {
              return `<span class="bo-thumb-3d">${escapeHtml(t('backoffice.artworks.preview3dBadge'))}</span>`;
            }
            return url
              ? `<img class="bo-thumb" src="${escapeHtml(url)}" alt="${escapeHtml(String(row.title ?? ''))}" loading="lazy" />`
              : `<span class="bo-muted">${escapeHtml(t('common.none'))}</span>`;
          },
        },
        { key: 'workNumber', labelKey: 'columns.workNumber', sortable: true },
        { key: 'title', labelKey: 'columns.title', sortable: true },
        {
          key: 'placed',
          labelKey: 'columns.placed',
          sortable: false,
          render: (row) => {
            const count = Number(row.placementCount ?? 0);
            return count > 0
              ? `<span class="bo-pill bo-pill--placed">${escapeHtml(t('backoffice.artworks.placedBadge', { count }))}</span>`
              : `<span class="bo-pill bo-pill--unplaced">${escapeHtml(t('backoffice.artworks.notPlacedBadge'))}</span>`;
          },
        },
        {
          key: 'kind',
          labelKey: 'columns.kind',
          sortable: true,
          render: (row) => escapeHtml(t(`artworkKind.${String(row.kind)}` as TranslationKey)),
        },
        { key: 'medium', labelKey: 'columns.medium', sortable: true },
        { key: 'editionSize', labelKey: 'columns.editionSize', sortable: true },
        { key: 'widthCm', labelKey: 'columns.widthCm', sortable: true },
        { key: 'heightCm', labelKey: 'columns.heightCm', sortable: true },
        {
          key: 'saleStatus',
          labelKey: 'columns.saleStatus',
          sortable: true,
          render: (row) => escapeHtml(t(`saleStatus.${String(row.saleStatus)}` as TranslationKey)),
        },
      ];
    case 'exhibitions':
      return [
        { key: 'title', labelKey: 'columns.title', sortable: true },
        {
          key: 'slug',
          labelKey: 'columns.slug',
          sortable: true,
          render: (row) => `<code>/${escapeHtml(String(row.slug ?? ''))}</code>`,
        },
        {
          key: 'status',
          labelKey: 'columns.status',
          sortable: true,
          render: (row) => escapeHtml(t(`exhibitionStatus.${String(row.status)}` as TranslationKey)),
        },
      ];
    case 'inquiries':
      return [
        { key: 'visitorName', labelKey: 'columns.visitorName', sortable: true },
        { key: 'visitorEmail', labelKey: 'columns.visitorEmail', sortable: true },
        { key: 'type', labelKey: 'columns.type', sortable: true },
        { key: 'status', labelKey: 'columns.status', sortable: true },
        { key: 'message', labelKey: 'columns.message', sortable: false },
      ];
    case 'subscribers':
      return [
        { key: 'email', labelKey: 'columns.email', sortable: true },
        { key: 'name', labelKey: 'columns.name', sortable: true },
        { key: 'status', labelKey: 'columns.status', sortable: true },
      ];
  }
}

function renderArtworkPreviewCard(
  artwork: ApiEntity,
  refs: { artistsList: ApiEntity[]; framesList: ApiEntity[]; pedestalsList: ApiEntity[] },
): string {
  const artist = refs.artistsList.find((a) => a.id === artwork.artistId);
  const frame = refs.framesList.find((f) => f.id === artwork.defaultFrameId);
  const pedestal = refs.pedestalsList.find((p) => p.id === artwork.defaultPedestalId);
  const assetUrl = typeof artwork.primaryAssetUrl === 'string' ? artwork.primaryAssetUrl : '';
  const priceCents = typeof artwork.priceCents === 'number' ? artwork.priceCents : null;
  const priceText =
    priceCents !== null
      ? new Intl.NumberFormat(locale === 'de' ? 'de-DE' : 'en-US', {
          style: 'currency',
          currency: String(artwork.currency || 'EUR'),
        }).format(priceCents / 100)
      : t('viewer.priceOnRequest');

  return `
    <aside class="bo-card bo-preview-card">
      <h2>${escapeHtml(t('backoffice.artworks.previewTitle'))}</h2>
      <div class="bo-preview-media">
        ${
          artwork.kind === 'sculpture'
            ? `<div class="bo-preview-placeholder">${escapeHtml(t('backoffice.artworks.preview3dBadge'))}</div>`
            : assetUrl
              ? `<img src="${escapeHtml(assetUrl)}" alt="${escapeHtml(String(artwork.title ?? ''))}" />`
              : `<div class="bo-preview-placeholder">${escapeHtml(t('backoffice.artworks.previewNoImage'))}</div>`
        }
      </div>
      <h3>${escapeHtml(String(artwork.title ?? ''))}</h3>
      <dl class="bo-preview-meta">
        <div><dt>${escapeHtml(t('backoffice.artworks.workNumber'))}</dt><dd>${escapeHtml(String(artwork.workNumber || t('common.none')))}</dd></div>
        <div><dt>${escapeHtml(t('backoffice.artworks.artist'))}</dt><dd>${escapeHtml(String(artist?.name ?? t('common.none')))}</dd></div>
        <div><dt>${escapeHtml(t('backoffice.artworks.kind'))}</dt><dd>${escapeHtml(t(`artworkKind.${String(artwork.kind)}` as TranslationKey))}</dd></div>
        <div><dt>${escapeHtml(t('backoffice.artworks.medium'))}</dt><dd>${escapeHtml(String(artwork.medium || t('common.none')))}</dd></div>
        <div><dt>${escapeHtml(t('backoffice.artworks.editionSize'))}</dt><dd>${String(artwork.editionSize ?? 1)}</dd></div>
        <div><dt>${escapeHtml(t('columns.placed'))}</dt><dd>${
          Number(artwork.placementCount ?? 0) > 0
            ? `<span class="bo-pill bo-pill--placed">${escapeHtml(t('backoffice.artworks.placedBadge', { count: Number(artwork.placementCount ?? 0) }))}</span>`
            : `<span class="bo-pill bo-pill--unplaced">${escapeHtml(t('backoffice.artworks.notPlacedBadge'))}</span>`
        }</dd></div>
        <div><dt>${escapeHtml(t('viewer.metaDimensions'))}</dt><dd>${String(artwork.widthCm)} × ${String(artwork.heightCm)} × ${String(artwork.depthCm)} cm</dd></div>
        <div><dt>${escapeHtml(t('backoffice.artworks.saleStatus'))}</dt><dd>${escapeHtml(t(`saleStatus.${String(artwork.saleStatus)}` as TranslationKey))} · ${escapeHtml(priceText)}</dd></div>
        <div><dt>${escapeHtml(t('backoffice.artworks.defaultFrame'))}</dt><dd>${escapeHtml(String(frame?.name ?? t('common.none')))}</dd></div>
        <div><dt>${escapeHtml(t('backoffice.artworks.defaultPedestal'))}</dt><dd>${escapeHtml(String(pedestal?.name ?? t('common.none')))}</dd></div>
        <div><dt>${escapeHtml(t('backoffice.artworks.likes'))}</dt><dd>${String(artwork.likesCount ?? 0)}</dd></div>
      </dl>
      ${artwork.description ? `<p class="bo-muted">${escapeHtml(String(artwork.description))}</p>` : ''}
    </aside>
  `;
}

function renderDecorationPreviewCard(decoration: ApiEntity): string {
  return `
    <aside class="bo-card bo-preview-card">
      <h2>${escapeHtml(t('backoffice.decorations.previewTitle'))}</h2>
      <div class="bo-preview-media bo-preview-media--3d">
        <canvas class="bo-preview-canvas" data-decoration-preview-canvas></canvas>
      </div>
      <h3>${escapeHtml(String(decoration.name ?? ''))}</h3>
      <dl class="bo-preview-meta">
        <div><dt>${escapeHtml(t('backoffice.decorations.type'))}</dt><dd>${escapeHtml(String(decoration.type ?? ''))}</dd></div>
        <div><dt>${escapeHtml(t('backoffice.decorations.scale'))}</dt><dd>${String(decoration.scale ?? 1)}</dd></div>
        <div><dt>${escapeHtml(t('columns.alignX'))}</dt><dd>${String(decoration.alignX ?? 0.5)}</dd></div>
        <div><dt>${escapeHtml(t('columns.alignZ'))}</dt><dd>${String(decoration.alignZ ?? 0.5)}</dd></div>
      </dl>
    </aside>
  `;
}

function renderMasterForm(
  section: SectionId,
  selected: ApiEntity | null,
  refs: {
    galleriesList: ApiEntity[];
    artistsList: ApiEntity[];
    framesList: ApiEntity[];
    pedestalsList: ApiEntity[];
    decorationsList: ApiEntity[];
    texturesList: ApiEntity[];
  },
): string {
  const isEdit = Boolean(selected);
  const submitLabel = isEdit ? t('common.update') : t('common.create');
  const editHeader = isEdit
    ? `<div class="bo-edit-bar">
        <span>${escapeHtml(t('backoffice.editingBanner', { label: String(selected?.title ?? selected?.name ?? selected?.visitorName ?? selected?.id) }))}</span>
        <button type="button" class="bo-btn bo-btn--secondary" data-cancel-edit>${escapeHtml(t('backoffice.cancelEdit'))}</button>
      </div>`
    : '';

  if (section === 'subscribers') return '';

  if (section === 'textures') {
    if (isEdit && selected) {
      return `
        <form class="bo-card" data-master-form>
          <h2>${escapeHtml(t('backoffice.textures.formEdit'))}</h2>
          ${editHeader}
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.textures.nameLabel'))}</label>
            <input name="name" required maxlength="160" placeholder="${escapeHtml(t('backoffice.textures.namePlaceholder'))}" value="${escapeHtml(getTextureDisplayName(selected))}" />
          </div>
          <div class="bo-field">
            <label>${escapeHtml(t('columns.filename'))}</label>
            <input value="${escapeHtml(String(selected.originalFilename ?? ''))}" disabled />
          </div>
          <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(submitLabel)}</button>
        </form>
      `;
    }
    return `
      <form class="bo-card" data-master-form>
        <h2>${escapeHtml(t('backoffice.textures.formCreate'))}</h2>
        <div class="bo-field">
          <label>${escapeHtml(t('backoffice.textures.nameLabel'))}</label>
          <input name="name" maxlength="160" placeholder="${escapeHtml(t('backoffice.textures.namePlaceholder'))}" />
        </div>
        <div class="bo-field">
          <label>${escapeHtml(t('backoffice.textures.fileLabel'))}</label>
          <input name="textureFile" type="file" accept="image/*" required />
        </div>
        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.textures.mapMode'))}</legend>
          <div class="bo-field">
            <label><input name="generateMaps" type="checkbox" /> ${escapeHtml(t('backoffice.textures.generateMaps'))}</label>
          </div>
          <div data-map-options hidden>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.textures.mapMode'))}</label>
              <select name="mapMode">
                <option value="normal" selected>${escapeHtml(t('backoffice.textures.mapModeNormal'))}</option>
                <option value="bump">${escapeHtml(t('backoffice.textures.mapModeBump'))}</option>
                <option value="both">${escapeHtml(t('backoffice.textures.mapModeBoth'))}</option>
              </select>
            </div>
            <div class="bo-row">
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.textures.mapStrength'))}</label>
                <input name="mapStrength" type="number" min="0.5" max="10" step="0.5" value="2.5" />
              </div>
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.textures.mapBlur'))}</label>
                <input name="mapBlur" type="number" min="0" max="3" step="1" value="0" />
              </div>
            </div>
            <div class="bo-field">
              <label><input name="mapInvert" type="checkbox" /> ${escapeHtml(t('backoffice.textures.mapInvert'))}</label>
            </div>
          </div>
        </fieldset>
        <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(t('backoffice.textures.uploadButton'))}</button>
      </form>
    `;
  }

  if (section === 'inquiries') {
    if (!selected) return '';
    return `
      <form class="bo-card" data-master-form>
        <h2>${escapeHtml(t('backoffice.inquiries.formEdit'))}</h2>
        ${editHeader}
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('columns.visitorName'))}</label><input value="${escapeHtml(String(selected.visitorName ?? ''))}" disabled /></div>
          <div class="bo-field"><label>${escapeHtml(t('columns.visitorEmail'))}</label><input value="${escapeHtml(String(selected.visitorEmail ?? ''))}" disabled /></div>
          <div class="bo-field">
            <label>${escapeHtml(t('columns.status'))}</label>
            <select name="status">
              ${['new', 'replied', 'closed', 'spam']
                .map((s) => `<option value="${s}" ${selected.status === s ? 'selected' : ''}>${s}</option>`)
                .join('')}
            </select>
          </div>
        </div>
        <div class="bo-field"><label>${escapeHtml(t('backoffice.inquiries.internalNotes'))}</label><textarea name="internalNotes" rows="3">${escapeHtml(String(selected.internalNotes ?? ''))}</textarea></div>
        <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(submitLabel)}</button>
      </form>
    `;
  }

  if (section === 'galleries') {
    const proc = (selected?.proceduralConfig ?? {}) as Record<string, unknown>;
    const defaultWall: MaterialConfig = {
      albedoColor: '#f5f4f0',
      roughness: 0.86,
      metallic: 0,
      uvScale: 1,
      uScale: 1,
      vScale: 1,
    };
    const defaultFloor: MaterialConfig = {
      albedoColor: '#6b7075',
      roughness: 0.26,
      metallic: 0.04,
      uvScale: 6,
      uScale: 6,
      vScale: 8,
      rotationDeg: 0,
      clearCoatIntensity: 0.35,
      clearCoatRoughness: 0.16,
      refractionIntensity: 0,
      indexOfRefraction: 1.5,
      floorPreset: 'charcoal_tiles',
    };
    const defaultCeiling: MaterialConfig = {
      albedoColor: '#fafafa',
      roughness: 0.9,
      metallic: 0,
      uvScale: 1,
      uScale: 1,
      vScale: 1,
    };
    const wallMat: MaterialConfig = { ...defaultWall, ...((proc.wallMaterial ?? {}) as Partial<MaterialConfig>) };
    const floorMat: MaterialConfig = { ...defaultFloor, ...((proc.floorMaterial ?? {}) as Partial<MaterialConfig>) };
    const ceilingMat: MaterialConfig = { ...defaultCeiling, ...((proc.ceilingMaterial ?? {}) as Partial<MaterialConfig>) };
    const defaultCeilingStruct: MaterialConfig = {
      albedoColor: '#27272a',
      roughness: 0.45,
      metallic: 0.35,
      uvScale: 1,
      uScale: 1,
      vScale: 1,
    };
    const defaultCeilingAccent: MaterialConfig = {
      albedoColor: '#b08659',
      roughness: 0.52,
      metallic: 0.04,
      uvScale: 1,
      uScale: 1,
      vScale: 1,
    };
    const hasCeilingStructMat = Boolean(proc.ceilingStructureMaterial);
    const hasCeilingAccentMat = Boolean(proc.ceilingAccentMaterial);
    const ceilingStructMat: MaterialConfig = {
      ...defaultCeilingStruct,
      ...((proc.ceilingStructureMaterial ?? {}) as Partial<MaterialConfig>),
    };
    const ceilingAccentMat: MaterialConfig = {
      ...defaultCeilingAccent,
      ...((proc.ceilingAccentMaterial ?? {}) as Partial<MaterialConfig>),
    };
    const layoutType = String(proc.layoutType ?? 'angled_loop');
    const ceilingStyle = String(proc.ceilingStyle ?? 'skylight_beams');
    const skirtingStyle = String(proc.skirtingStyle ?? 'flush');
    const trackStyle = String(proc.trackStyle ?? 'wall_wash');
    const columnStyle = String(proc.columnStyle ?? 'none');
    const portalFrameStyle = String(proc.portalFrameStyle ?? 'frameless');
    const windowStyle = String(proc.windowStyle ?? 'none');
    const shadowQuality = String(proc.shadowQuality ?? 'high');
    const accentWallColor = typeof proc.accentWallColor === 'string' && proc.accentWallColor ? proc.accentWallColor : null;
    const partitionEdgeColor = typeof proc.partitionEdgeColor === 'string' && proc.partitionEdgeColor ? proc.partitionEdgeColor : null;

    type GalleryMatSlot = 'floor' | 'wall' | 'ceiling' | 'ceilingStructure' | 'ceilingAccent';
    const renderMatSummaryCard = (
      slot: GalleryMatSlot,
      labelKey: TranslationKey,
      mat: MaterialConfig,
      optionalCheck?: { name: string; checked: boolean },
    ) => {
      const bump = mat.bumpTextureAssetId ?? mat.normalTextureAssetId;
      const meta = `${mat.albedoColor} · R:${mat.roughness} M:${mat.metallic}${mat.albedoTextureAssetId ? ' · Tex' : ''}${bump ? ' · Bump' : ''}`;
      return `
        <div class="bo-material-card" data-mat-card="${slot}">
          <div class="bo-material-card-head">
            <span class="bo-material-chip" data-mat-chip="${slot}" style="background:${escapeHtml(mat.albedoColor)}"></span>
            <div>
              ${
                optionalCheck
                  ? `<label><strong><input type="checkbox" name="${optionalCheck.name}" ${optionalCheck.checked ? 'checked' : ''} /> ${escapeHtml(t(labelKey))}</strong></label>`
                  : `<strong>${escapeHtml(t(labelKey))}</strong>`
              }
              <div class="bo-muted" data-mat-meta="${slot}">${escapeHtml(meta)}</div>
            </div>
          </div>
          <input type="hidden" name="${slot}MaterialJson" value="${escapeHtml(JSON.stringify(mat))}" />
          <button type="button" class="bo-btn bo-btn--secondary" data-edit-material="${slot}">${escapeHtml(t('backoffice.galleries.editMaterial'))}</button>
        </div>
      `;
    };

    return `
      <form class="bo-card" data-master-form>
        <h2>${escapeHtml(t(isEdit ? 'backoffice.galleries.formEdit' : 'backoffice.galleries.formCreate'))}</h2>
        ${editHeader}
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('columns.name'))}</label><input name="name" required value="${escapeHtml(String(selected?.name ?? ''))}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('columns.slug'))}</label><input name="slug" required value="${escapeHtml(String(selected?.slug ?? ''))}" /></div>
        </div>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.galleries.presetSection'))}</legend>
          <div class="bo-row">
            <div class="bo-field">
              <select data-gallery-preset-select>
                <option value="">${escapeHtml(t('backoffice.galleries.presetPlaceholder'))}</option>
                ${GALLERY_ARCHITECTURAL_PRESETS.map(
                  (preset) => `<option value="${escapeHtml(preset.id)}">${escapeHtml(t(preset.labelKey))}</option>`,
                ).join('')}
              </select>
            </div>
            <div class="bo-field">
              <button type="button" class="bo-btn bo-btn--secondary" data-apply-gallery-preset>${escapeHtml(t('backoffice.galleries.presetApply'))}</button>
            </div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.galleries.layoutSection'))}</legend>
          <div class="bo-row">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.layoutType'))}</label>
              <select name="layoutType">
                <option value="angled_loop" ${layoutType === 'angled_loop' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.layoutAngledLoop'))}</option>
                <option value="courtyard_loop" ${layoutType === 'courtyard_loop' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.layoutCourtyardLoop'))}</option>
                <option value="enfilade" ${layoutType === 'enfilade' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.layoutEnfilade'))}</option>
                <option value="corridor_wings" ${layoutType === 'corridor_wings' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.layoutCorridorWings'))}</option>
                <option value="single_hall" ${layoutType === 'single_hall' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.layoutSingleHall'))}</option>
              </select>
            </div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.roomCount'))}</label><input name="roomCount" type="number" min="1" max="24" step="1" value="${String(proc.roomCount ?? 4)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.widthMeters'))}</label><input name="widthMeters" type="number" min="3" max="100" step="any" value="${String(proc.widthMeters ?? 12)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.depthMeters'))}</label><input name="depthMeters" type="number" min="3" max="100" step="any" value="${String(proc.depthMeters ?? 16)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.heightMeters'))}</label><input name="heightMeters" type="number" min="2.4" max="20" step="any" value="${String(proc.heightMeters ?? 4.6)}" /></div>
          </div>
          <div class="bo-row">
            <div class="bo-field"><label><input name="corridorsBetweenRooms" type="checkbox" ${proc.corridorsBetweenRooms ? 'checked' : ''} /> ${escapeHtml(t('backoffice.galleries.corridorsBetweenRooms'))}</label></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.corridorWidthMeters'))}</label><input name="corridorWidthMeters" type="number" min="2" max="8" step="any" value="${String(proc.corridorWidthMeters ?? 3.6)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.corridorLengthMeters'))}</label><input name="corridorLengthMeters" type="number" min="2" max="16" step="any" value="${String(proc.corridorLengthMeters ?? 5)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.portalWidthMeters'))}</label><input name="portalWidthMeters" type="number" min="2" max="8" step="any" value="${String(proc.portalWidthMeters ?? 4.2)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.wallThicknessMeters'))}</label><input name="wallThicknessMeters" type="number" min="0.15" max="0.8" step="any" value="${String(proc.wallThicknessMeters ?? 0.35)}" /></div>
            <div class="bo-field"><label><input name="partitionWalls" type="checkbox" ${proc.partitionWalls ? 'checked' : ''} /> ${escapeHtml(t('backoffice.galleries.partitionWalls'))}</label></div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.galleries.architectureSection'))}</legend>
          <div class="bo-row">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.ceilingStyle'))}</label>
              <select name="ceilingStyle">
                <option value="skylight_beams" ${ceilingStyle === 'skylight_beams' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingSkylightBeams'))}</option>
                <option value="luminous_grid" ${ceilingStyle === 'luminous_grid' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingLuminousGrid'))}</option>
                <option value="pitched_truss_skylight" ${ceilingStyle === 'pitched_truss_skylight' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingPitchedTrussSkylight'))}</option>
                <option value="pitched_panel_skylights" ${ceilingStyle === 'pitched_panel_skylights' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingPitchedPanelSkylights'))}</option>
                <option value="wood_slat_perimeter_skylight" ${ceilingStyle === 'wood_slat_perimeter_skylight' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingWoodSlatPerimeterSkylight'))}</option>
                <option value="exposed_joists" ${ceilingStyle === 'exposed_joists' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingExposedJoists'))}</option>
                <option value="baffle_skylight" ${ceilingStyle === 'baffle_skylight' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingBaffleSkylight'))}</option>
                <option value="ribbed_led_canopy" ${ceilingStyle === 'ribbed_led_canopy' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingRibbedLedCanopy'))}</option>
                <option value="oculus_sky" ${ceilingStyle === 'oculus_sky' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingOculusSky'))}</option>
                <option value="coffered_sky_grid" ${ceilingStyle === 'coffered_sky_grid' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingCofferedSkyGrid'))}</option>
                <option value="flat_recessed" ${ceilingStyle === 'flat_recessed' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingFlat'))}</option>
                <option value="coffered" ${ceilingStyle === 'coffered' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingCoffered'))}</option>
              </select>
            </div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.columnStyle'))}</label>
              <select name="columnStyle">
                <option value="none" ${columnStyle === 'none' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.columnStyleNone'))}</option>
                <option value="square_concrete" ${columnStyle === 'square_concrete' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.columnStyleSquareConcrete'))}</option>
                <option value="round_concrete" ${columnStyle === 'round_concrete' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.columnStyleRoundConcrete'))}</option>
                <option value="cast_iron" ${columnStyle === 'cast_iron' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.columnStyleCastIron'))}</option>
              </select>
            </div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.portalFrameStyle'))}</label>
              <select name="portalFrameStyle">
                <option value="frameless" ${portalFrameStyle === 'frameless' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.portalFrameFrameless'))}</option>
                <option value="wood_trim" ${portalFrameStyle === 'wood_trim' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.portalFrameWoodTrim'))}</option>
              </select>
            </div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.windowStyle'))}</label>
              <select name="windowStyle">
                <option value="none" ${windowStyle === 'none' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowStyleNone'))}</option>
                <option value="industrial_end_window" ${windowStyle === 'industrial_end_window' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowStyleIndustrialEnd'))}</option>
                <option value="corner_slit" ${windowStyle === 'corner_slit' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowStyleCornerSlit'))}</option>
                <option value="low_ribbon" ${windowStyle === 'low_ribbon' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowStyleLowRibbon'))}</option>
                <option value="panoramic_landscape" ${windowStyle === 'panoramic_landscape' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowStylePanoramicLandscape'))}</option>
                <option value="arched_salon" ${windowStyle === 'arched_salon' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowStyleArchedSalon'))}</option>
                <option value="skyline_terrace" ${windowStyle === 'skyline_terrace' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowStyleSkylineTerrace'))}</option>
              </select>
            </div>
          </div>
          <div class="bo-row">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.skirtingStyle'))}</label>
              <select name="skirtingStyle">
                <option value="flush" ${skirtingStyle === 'flush' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.skirtingStyleFlush'))}</option>
                <option value="shadow_gap" ${skirtingStyle === 'shadow_gap' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.skirtingStyleShadowGap'))}</option>
                <option value="vent_grille" ${skirtingStyle === 'vent_grille' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.skirtingStyleVentGrille'))}</option>
                <option value="recessed_plinth" ${skirtingStyle === 'recessed_plinth' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.skirtingStyleRecessedPlinth'))}</option>
              </select>
            </div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.skirtingHeightCm'))}</label><input name="skirtingHeightCm" type="number" min="0" max="25" value="${String(proc.skirtingHeightCm ?? 10)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.skirtingColor'))}</label>${renderColorInput('skirtingColor', String(proc.skirtingColor ?? '#3f3f46'), '#3f3f46')}</div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.upperCoveHeightMeters'))}</label><input name="upperCoveHeightMeters" type="number" min="0" max="3" step="any" value="${String(proc.upperCoveHeightMeters ?? 0)}" /></div>
          </div>
          <div class="bo-row">
            <div class="bo-field"><label><input name="trackRailsEnabled" type="checkbox" ${proc.trackRailsEnabled !== false ? 'checked' : ''} /> ${escapeHtml(t('backoffice.galleries.trackRailsEnabled'))}</label></div>
            <div class="bo-field"><label><input name="woodenSideDecks" type="checkbox" ${proc.woodenSideDecks ? 'checked' : ''} /> ${escapeHtml(t('backoffice.galleries.woodenSideDecks'))}</label></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.trackStyle'))}</label>
              <select name="trackStyle">
                <option value="wall_wash" ${trackStyle === 'wall_wash' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.trackStyleWallWash'))}</option>
                <option value="perimeter_loop" ${trackStyle === 'perimeter_loop' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.trackStylePerimeterLoop'))}</option>
                <option value="recessed_slot" ${trackStyle === 'recessed_slot' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.trackStyleRecessedSlot'))}</option>
                <option value="suspended_cable" ${trackStyle === 'suspended_cable' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.trackStyleSuspendedCable'))}</option>
              </select>
            </div>
            <div class="bo-field">
              <label><input type="checkbox" name="enableAccentWallColor" ${accentWallColor ? 'checked' : ''} /> ${escapeHtml(t('backoffice.galleries.accentWallColor'))}</label>
              ${renderColorInput('accentWallColor', accentWallColor ?? '#4f5d47', '#4f5d47')}
            </div>
            <div class="bo-field">
              <label><input type="checkbox" name="enablePartitionEdgeColor" ${partitionEdgeColor ? 'checked' : ''} /> ${escapeHtml(t('backoffice.galleries.partitionEdgeColor'))}</label>
              ${renderColorInput('partitionEdgeColor', partitionEdgeColor ?? '#d9480f', '#d9480f')}
            </div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.galleries.materialsSection'))}</legend>
          <div class="bo-material-summary-grid">
            ${renderMatSummaryCard('floor', 'backoffice.galleries.floorMaterial', floorMat)}
            ${renderMatSummaryCard('wall', 'backoffice.galleries.wallMaterial', wallMat)}
            ${renderMatSummaryCard('ceiling', 'backoffice.galleries.ceilingMaterial', ceilingMat)}
            ${renderMatSummaryCard('ceilingStructure', 'backoffice.galleries.ceilingStructureMaterial', ceilingStructMat, { name: 'enableCeilingStructureMaterial', checked: hasCeilingStructMat })}
            ${renderMatSummaryCard('ceilingAccent', 'backoffice.galleries.ceilingAccentMaterial', ceilingAccentMat, { name: 'enableCeilingAccentMaterial', checked: hasCeilingAccentMat })}
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.galleries.lightingSection'))}</legend>
          <div class="bo-row">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.lightingPreset'))}</label>
              <select name="lightingPreset">
                <option value="warm_museum" ${proc.lightingPreset === 'warm_museum' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.lightingWarm'))}</option>
                <option value="daylight" ${proc.lightingPreset === 'daylight' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.lightingDaylight'))}</option>
                <option value="bright_white_cube" ${proc.lightingPreset === 'bright_white_cube' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.lightingBrightWhite'))}</option>
                <option value="dramatic_spot" ${proc.lightingPreset === 'dramatic_spot' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.lightingDramatic'))}</option>
              </select>
            </div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.spotColorTempKelvin'))}</label><input name="spotColorTempKelvin" type="number" min="2400" max="7000" step="100" value="${String(proc.spotColorTempKelvin ?? 3600)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.spotIntensity'))}</label><input name="spotIntensity" type="number" min="0" max="4" step="any" value="${String(proc.spotIntensity ?? 1.3)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.ambientIntensity'))}</label><input name="ambientIntensity" type="number" min="0.05" max="1.5" step="any" value="${String(proc.ambientIntensity ?? 0.65)}" /></div>
          </div>
          <div class="bo-row">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.environmentIntensity'))}</label><input name="environmentIntensity" type="number" min="0.1" max="2" step="any" value="${String(proc.environmentIntensity ?? 0.85)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.keyLightIntensity'))}</label><input name="keyLightIntensity" type="number" min="0" max="4" step="any" value="${String(proc.keyLightIntensity ?? 1.35)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.skylightSunElevationDeg'))}</label><input name="skylightSunElevationDeg" type="number" min="15" max="85" step="1" value="${String(proc.skylightSunElevationDeg ?? 58)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.skylightSunAzimuthDeg'))}</label><input name="skylightSunAzimuthDeg" type="number" min="0" max="360" step="5" value="${String(proc.skylightSunAzimuthDeg ?? 34)}" /></div>
          </div>
          <div class="bo-row">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.shadowQuality'))}</label>
              <select name="shadowQuality">
                <option value="low" ${shadowQuality === 'low' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.shadowQualityLow'))}</option>
                <option value="medium" ${shadowQuality === 'medium' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.shadowQualityMedium'))}</option>
                <option value="high" ${shadowQuality === 'high' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.shadowQualityHigh'))}</option>
                <option value="ultra" ${shadowQuality === 'ultra' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.shadowQualityUltra'))}</option>
              </select>
            </div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.shadowDarkness'))}</label><input name="shadowDarkness" type="number" min="0" max="0.95" step="0.05" value="${String(proc.shadowDarkness ?? 0.35)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.exposure'))}</label><input name="exposure" type="number" min="0.4" max="2" step="0.05" value="${String(proc.exposure ?? 1.0)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.contrast'))}</label><input name="contrast" type="number" min="0.5" max="2" step="0.05" value="${String(proc.contrast ?? 1.08)}" /></div>
          </div>
          <div class="bo-row">
            <div class="bo-field"><label><input name="shadowsEnabled" type="checkbox" ${proc.shadowsEnabled !== false ? 'checked' : ''} /> ${escapeHtml(t('backoffice.galleries.shadowsEnabled'))}</label></div>
            <div class="bo-field"><label><input name="ssaoEnabled" type="checkbox" ${proc.ssaoEnabled ? 'checked' : ''} /> ${escapeHtml(t('backoffice.galleries.ssaoEnabled'))}</label></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.ssaoStrength'))}</label><input name="ssaoStrength" type="number" min="0.2" max="2.5" step="0.1" value="${String(proc.ssaoStrength ?? 1.0)}" /></div>
            <div class="bo-field"><label><input name="bloomEnabled" type="checkbox" ${proc.bloomEnabled !== false ? 'checked' : ''} /> ${escapeHtml(t('backoffice.galleries.bloomEnabled'))}</label></div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.galleries.decorationsSection'))}</legend>
          ${
            refs.decorationsList.length === 0
              ? `<p class="bo-muted">${escapeHtml(t('backoffice.galleries.noDecorationsConfigured'))}</p>`
              : `<div class="bo-row">
                  ${refs.decorationsList
                    .map((dec) => {
                      const rules = (proc.decorations as { decorationId: string; count: number }[] | undefined) ?? [];
                      const existingCount = rules.find((r) => r.decorationId === dec.id)?.count ?? 0;
                      return `<div class="bo-field">
                        <label>${escapeHtml(String(dec.name))} (${escapeHtml(t('backoffice.galleries.decorationCount'))})</label>
                        <input name="decCount_${dec.id}" type="number" min="0" max="50" step="1" value="${String(existingCount)}" />
                      </div>`;
                    })
                    .join('')}
                </div>`
          }
        </fieldset>

        <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.modelFile'))}</label><input name="modelFile" type="file" accept=".glb,.gltf" /></div>
        <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(submitLabel)}</button>
      </form>
    `;
  }

  if (section === 'frames') {
    const defaultFrameMat: MaterialConfig = {
      albedoColor: '#5c4028',
      roughness: 0.45,
      metallic: 0.05,
      uvScale: 1,
    };
    const frameMat: MaterialConfig = {
      ...defaultFrameMat,
      ...((selected?.materialConfig ?? {}) as Partial<MaterialConfig>),
    };
    const frameBump = frameMat.bumpTextureAssetId ?? frameMat.normalTextureAssetId;
    const frameMeta = `${frameMat.albedoColor} · R:${frameMat.roughness} M:${frameMat.metallic}${frameMat.albedoTextureAssetId ? ' · Tex' : ''}${frameBump ? ' · Bump' : ''}`;
    return `
      <form class="bo-card" data-master-form>
        <h2>${escapeHtml(t(isEdit ? 'backoffice.frames.formEdit' : 'backoffice.frames.formCreate'))}</h2>
        ${editHeader}
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('columns.name'))}</label><input name="name" required value="${escapeHtml(String(selected?.name ?? ''))}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.frames.profileShape'))}</label>
            <select name="profileShape">
              <option value="beveled" ${selected?.profileShape === 'beveled' ? 'selected' : ''}>${escapeHtml(t('backoffice.frames.shapeBeveled'))}</option>
              <option value="shadow_gap" ${selected?.profileShape === 'shadow_gap' ? 'selected' : ''}>${escapeHtml(t('backoffice.frames.shapeShadowGap'))}</option>
              <option value="flat" ${selected?.profileShape === 'flat' ? 'selected' : ''}>${escapeHtml(t('backoffice.frames.shapeFlat'))}</option>
              <option value="ornate" ${selected?.profileShape === 'ornate' ? 'selected' : ''}>${escapeHtml(t('backoffice.frames.shapeOrnate'))}</option>
            </select>
          </div>
        </div>
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('backoffice.frames.profileWidthCm'))}</label><input name="profileWidthCm" type="number" step="any" value="${String(selected?.profileWidthCm ?? 3.5)}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.frames.profileDepthCm'))}</label><input name="profileDepthCm" type="number" step="any" value="${String(selected?.profileDepthCm ?? 4)}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.frames.paddingCm'))}</label><input name="paddingCm" type="number" min="0" max="20" step="any" value="${String(selected?.paddingCm ?? 0)}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.frames.matboardWidthCm'))}</label><input name="matboardWidthCm" type="number" step="any" value="${String(selected?.matboardWidthCm ?? 0)}" /></div>
        </div>
        <div class="bo-row">
          <div class="bo-field">
            <div class="bo-material-card" data-mat-card="frame">
              <div class="bo-material-card-head">
                <span class="bo-material-chip" data-mat-chip="frame" style="background:${escapeHtml(frameMat.albedoColor)}"></span>
                <div>
                  <strong>${escapeHtml(t('backoffice.frames.frameMaterial'))}</strong>
                  <div class="bo-muted" data-mat-meta="frame">${escapeHtml(frameMeta)}</div>
                </div>
              </div>
              <input type="hidden" name="frameMaterialJson" value="${escapeHtml(JSON.stringify(frameMat))}" />
              <button type="button" class="bo-btn bo-btn--secondary" data-edit-material="frame">${escapeHtml(t('backoffice.galleries.editMaterial'))}</button>
            </div>
          </div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.frames.matboardColor'))}</label>${renderColorInput('matboardColor', String(selected?.matboardColor ?? '#f7f5ef'), '#f7f5ef')}</div>
          <div class="bo-field"><label><input name="hasGlass" type="checkbox" ${selected?.hasGlass ? 'checked' : ''} /> ${escapeHtml(t('backoffice.frames.hasGlass'))}</label></div>
        </div>
        <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(submitLabel)}</button>
      </form>
    `;
  }

  if (section === 'pedestals') {
    const mat = (selected?.materialConfig ?? {}) as Record<string, unknown>;
    return `
      <form class="bo-card" data-master-form>
        <h2>${escapeHtml(t(isEdit ? 'backoffice.pedestals.formEdit' : 'backoffice.pedestals.formCreate'))}</h2>
        ${editHeader}
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('columns.name'))}</label><input name="name" required value="${escapeHtml(String(selected?.name ?? ''))}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.pedestals.shape'))}</label>
            <select name="shape">
              <option value="box" ${selected?.shape === 'box' ? 'selected' : ''}>${escapeHtml(t('backoffice.pedestals.shapeBox'))}</option>
              <option value="cylinder" ${selected?.shape === 'cylinder' ? 'selected' : ''}>${escapeHtml(t('backoffice.pedestals.shapeCylinder'))}</option>
            </select>
          </div>
        </div>
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('backoffice.pedestals.widthCm'))}</label><input name="widthCm" type="number" value="${String(selected?.widthCm ?? 55)}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.pedestals.depthCm'))}</label><input name="depthCm" type="number" value="${String(selected?.depthCm ?? 55)}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.pedestals.heightCm'))}</label><input name="heightCm" type="number" value="${String(selected?.heightCm ?? 95)}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.pedestals.color'))}</label>${renderColorInput('albedoColor', String(mat.albedoColor ?? '#f2f0ec'), '#f2f0ec')}</div>
        </div>
        <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(submitLabel)}</button>
      </form>
    `;
  }

  if (section === 'decorations') {
    const decType = String(selected?.type ?? 'gltf');
    const procKind = String(selected?.proceduralKind ?? 'museum_bench');
    const collidable = selected?.collidable === undefined ? decType !== 'decal' : Boolean(selected.collidable);
    const selectedTexId = String(selected?.textureAssetId ?? '');
    const decalTint = String(selected?.decalTintColor ?? '#ffffff');
    return `
      <form class="bo-card" data-master-form>
        <h2>${escapeHtml(t(isEdit ? 'backoffice.decorations.formEdit' : 'backoffice.decorations.formCreate'))}</h2>
        ${editHeader}
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('columns.name'))}</label><input name="name" required value="${escapeHtml(String(selected?.name ?? ''))}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.type'))}</label>
            <select name="type">
              <option value="gltf" ${decType === 'gltf' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.typeGltf'))}</option>
              <option value="procedural" ${decType === 'procedural' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.typeProcedural'))}</option>
              <option value="decal" ${decType === 'decal' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.typeDecal'))}</option>
            </select>
          </div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.proceduralKind'))}</label>
            <select name="proceduralKind">
              <option value="museum_bench" ${procKind === 'museum_bench' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindBench'))}</option>
              <option value="round_bench" ${procKind === 'round_bench' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindRoundBench'))}</option>
              <option value="wooden_bench" ${procKind === 'wooden_bench' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindWoodenBench'))}</option>
              <option value="l_bench" ${procKind === 'l_bench' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindLBench'))}</option>
              <option value="plant_pot" ${procKind === 'plant_pot' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindPlantPot'))}</option>
              <option value="planter_box" ${procKind === 'planter_box' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindPlanterBox'))}</option>
              <option value="info_kiosk" ${procKind === 'info_kiosk' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindInfoKiosk'))}</option>
              <option value="sculpture_platform" ${procKind === 'sculpture_platform' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindSculpturePlatform'))}</option>
              <option value="sculpture_pedestal" ${procKind === 'sculpture_pedestal' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindSculpturePedestal'))}</option>
              <option value="display_vitrine" ${procKind === 'display_vitrine' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindDisplayVitrine'))}</option>
              <option value="reception_desk" ${procKind === 'reception_desk' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindReceptionDesk'))}</option>
              <option value="floor_lamp" ${procKind === 'floor_lamp' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindFloorLamp'))}</option>
            </select>
          </div>
        </div>
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.modelFile'))}</label><input name="modelFile" type="file" accept=".glb,.gltf" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.scale'))}</label><input name="scale" type="number" step="any" min="0.01" max="50" value="${String(selected?.scale ?? 1)}" required /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.rotationYDeg'))}</label><input name="rotationYDeg" type="number" step="any" min="0" max="360" value="${String(selected?.rotationYDeg ?? 0)}" /></div>
          <div class="bo-field"><label><input name="collidable" type="checkbox" ${collidable ? 'checked' : ''} /> ${escapeHtml(t('backoffice.decorations.collidable'))}</label></div>
        </div>
        <div class="bo-row">
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.decorations.decalTexture'))}</label>
            <select name="textureAssetId">
              <option value="">${escapeHtml(t('backoffice.material.noTexture'))}</option>
              ${refs.texturesList
                .map(
                  (tex) =>
                    `<option value="${escapeHtml(tex.id)}" ${selectedTexId === tex.id ? 'selected' : ''}>${escapeHtml(getTextureDisplayName(tex))}</option>`,
                )
                .join('')}
            </select>
          </div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.decalTextureFile'))}</label><input name="decalTextureFile" type="file" accept="image/*" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.decalWidthMeters'))}</label><input name="decalWidthMeters" type="number" step="any" min="0.05" max="30" value="${String(selected?.decalWidthMeters ?? 1.2)}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.decalHeightMeters'))}</label><input name="decalHeightMeters" type="number" step="any" min="0.05" max="30" value="${String(selected?.decalHeightMeters ?? 1.2)}" /></div>
        </div>
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.decalOpacity'))}</label><input name="decalOpacity" type="number" step="0.05" min="0.05" max="1" value="${String(selected?.decalOpacity ?? 1)}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.decalTintColor'))}</label>${renderColorInput('decalTintColor', decalTint, '#ffffff')}</div>
        </div>
        <div class="bo-row">
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.decorations.alignX'))}</label>
            <input name="alignX" type="number" step="any" min="0" max="1" value="${String(selected?.alignX ?? 0.5)}" required />
            <div class="bo-align-presets">
              <button type="button" class="bo-btn bo-btn--secondary" data-set-field="alignX" data-set-val="0">${escapeHtml(t('backoffice.decorations.alignLeft'))}</button>
              <button type="button" class="bo-btn bo-btn--secondary" data-set-field="alignX" data-set-val="0.5">${escapeHtml(t('backoffice.decorations.alignCenter'))}</button>
              <button type="button" class="bo-btn bo-btn--secondary" data-set-field="alignX" data-set-val="1">${escapeHtml(t('backoffice.decorations.alignRight'))}</button>
            </div>
          </div>
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.decorations.alignZ'))}</label>
            <input name="alignZ" type="number" step="any" min="0" max="1" value="${String(selected?.alignZ ?? 0.5)}" required />
            <div class="bo-align-presets">
              <button type="button" class="bo-btn bo-btn--secondary" data-set-field="alignZ" data-set-val="0">${escapeHtml(t('backoffice.decorations.alignTop'))}</button>
              <button type="button" class="bo-btn bo-btn--secondary" data-set-field="alignZ" data-set-val="0.5">${escapeHtml(t('backoffice.decorations.alignCenter'))}</button>
              <button type="button" class="bo-btn bo-btn--secondary" data-set-field="alignZ" data-set-val="1">${escapeHtml(t('backoffice.decorations.alignBottom'))}</button>
            </div>
          </div>
        </div>
        <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(submitLabel)}</button>
      </form>
    `;
  }

  if (section === 'gallerists') {
    const theme = (selected?.themeConfig ?? {}) as Record<string, unknown>;
    const logoUrl = typeof selected?.logoUrl === 'string' ? selected.logoUrl : '';
    const rawRadius = Number(theme.borderRadiusPx);
    const borderRadiusPx = Number.isFinite(rawRadius) ? rawRadius : 10;
    return `
      <form class="bo-card" data-master-form>
        <h2>${escapeHtml(t('backoffice.gallerists.formEdit'))}</h2>
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.title'))}</label><input name="title" required value="${escapeHtml(String(selected?.title ?? ''))}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.subtitle'))}</label><input name="subtitle" value="${escapeHtml(String(selected?.subtitle ?? ''))}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.ownerName'))}</label><input name="ownerName" value="${escapeHtml(String(selected?.ownerName ?? ''))}" /></div>
        </div>
        <div class="bo-field">
          <label>${escapeHtml(t('backoffice.gallerists.logoFile'))}</label>
          ${logoUrl ? `<img class="bo-thumb" src="${escapeHtml(logoUrl)}" alt="" style="margin-bottom:6px;max-height:48px;width:auto" />` : ''}
          <input name="logoFile" type="file" accept="image/*" />
        </div>
        <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.introHtml'))}</label><textarea name="introHtml" rows="4">${escapeHtml(String(selected?.introHtml ?? ''))}</textarea></div>
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.contactEmail'))}</label><input name="contactEmail" type="email" value="${escapeHtml(String(selected?.contactEmail ?? ''))}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.contactPhone'))}</label><input name="contactPhone" value="${escapeHtml(String(selected?.contactPhone ?? ''))}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.website'))}</label><input name="website" type="url" placeholder="https://…" value="${escapeHtml(String(selected?.website ?? ''))}" /></div>
        </div>
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.address'))}</label><textarea name="address" rows="2">${escapeHtml(String(selected?.address ?? ''))}</textarea></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.openingHours'))}</label><textarea name="openingHours" rows="2">${escapeHtml(String(selected?.openingHours ?? ''))}</textarea></div>
        </div>
        <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.imprintHtml'))}</label><textarea name="imprintHtml" rows="4">${escapeHtml(String(selected?.imprintHtml ?? ''))}</textarea></div>
        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.gallerists.homepageStyling'))}</legend>
          <div class="bo-row">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.backgroundColor'))}</label>${renderColorInput('backgroundColor', String(theme.backgroundColor ?? '#faf9f6'), '#faf9f6')}</div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.surfaceColor'))}</label>${renderColorInput('surfaceColor', String(theme.surfaceColor ?? '#ffffff'), '#ffffff')}</div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.textColor'))}</label>${renderColorInput('textColor', String(theme.textColor ?? '#18181b'), '#18181b')}</div>
          </div>
          <div class="bo-row">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.primaryColor'))}</label>${renderColorInput('primaryColor', String(theme.primaryColor ?? '#111111'), '#111111')}</div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.accentColor'))}</label>${renderColorInput('accentColor', String(theme.accentColor ?? '#b45309'), '#b45309')}</div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.buttonColor'))}</label>${renderColorInput('buttonColor', String(theme.buttonColor ?? '#e4e4e7'), '#e4e4e7')}</div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.buttonTextColor'))}</label>${renderColorInput('buttonTextColor', String(theme.buttonTextColor ?? '#18181b'), '#18181b')}</div>
          </div>
          <div class="bo-row">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.headingFont'))}</label><input name="fontFamilyHeading" value="${escapeHtml(String(theme.fontFamilyHeading ?? 'Georgia, serif'))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.bodyFont'))}</label><input name="fontFamilyBody" value="${escapeHtml(String(theme.fontFamilyBody ?? 'system-ui, -apple-system, sans-serif'))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.borderRadiusPx'))}</label><input name="borderRadiusPx" type="number" min="0" max="32" step="1" value="${escapeHtml(String(borderRadiusPx))}" /></div>
          </div>
        </fieldset>
        <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(submitLabel)}</button>
      </form>
    `;
  }

  if (section === 'artists') {
    const avatarUrl = typeof selected?.avatarUrl === 'string' ? selected.avatarUrl : '';
    const externalLinks = Array.isArray(selected?.externalLinks)
      ? (selected.externalLinks as ArtistLink[])
      : [];
    return `
      <form class="bo-card" data-master-form>
        <h2>${escapeHtml(t(isEdit ? 'backoffice.artists.formEdit' : 'backoffice.artists.formCreate'))}</h2>
        ${editHeader}
        ${avatarUrl ? `<div class="bo-field"><img class="bo-avatar bo-avatar--lg" src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(String(selected?.name ?? ''))}" /></div>` : ''}
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('columns.name'))}</label><input name="name" required value="${escapeHtml(String(selected?.name ?? ''))}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('columns.slug'))}</label><input name="slug" required value="${escapeHtml(String(selected?.slug ?? ''))}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artists.location'))}</label><input name="location" value="${escapeHtml(String(selected?.location ?? ''))}" /></div>
        </div>
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artists.website'))}</label><input name="website" type="url" placeholder="https://…" value="${escapeHtml(String(selected?.website ?? ''))}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artists.avatarFile'))}</label><input name="avatarFile" type="file" accept="image/*" /></div>
        </div>
        <div class="bo-field"><label>${escapeHtml(t('backoffice.artists.shortBio'))}</label><textarea name="shortBio" rows="2">${escapeHtml(String(selected?.shortBio ?? ''))}</textarea></div>
        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.artists.externalLinks'))}</legend>
          <div class="bo-links-list" data-artist-links-list>
            ${externalLinks
              .map(
                (link) => `
              <div class="bo-link-row" data-artist-link-row>
                <input name="linkLabel" type="text" placeholder="${escapeHtml(t('backoffice.artists.linkLabel'))}" value="${escapeHtml(link.label)}" />
                <input name="linkUrl" type="url" placeholder="${escapeHtml(t('backoffice.artists.linkUrl'))}" value="${escapeHtml(link.url)}" />
                <button type="button" class="bo-btn bo-btn--danger" data-remove-link-row>✕</button>
              </div>
            `,
              )
              .join('')}
          </div>
          <button type="button" class="bo-btn bo-btn--secondary" data-add-link-row>${escapeHtml(t('backoffice.artists.addLink'))}</button>
        </fieldset>
        <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(submitLabel)}</button>
      </form>
    `;
  }

  if (section === 'artworks') {
    const priceEur = typeof selected?.priceCents === 'number' ? String(selected.priceCents / 100) : '';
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
    return `
      <form class="bo-card" data-master-form>
        <h2>${escapeHtml(t(isEdit ? 'backoffice.artworks.formEdit' : 'backoffice.artworks.formCreate'))}</h2>
        ${editHeader}
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('columns.title'))}</label><input name="title" required value="${escapeHtml(String(selected?.title ?? ''))}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('columns.slug'))}</label><input name="slug" required value="${escapeHtml(String(selected?.slug ?? ''))}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.workNumber'))}</label><input name="workNumber" maxlength="80" value="${escapeHtml(String(selected?.workNumber ?? ''))}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.kind'))}</label>
            <select name="kind">
              <option value="painting" ${selected?.kind === 'painting' ? 'selected' : ''}>${escapeHtml(t('artworkKind.painting'))}</option>
              <option value="sculpture" ${selected?.kind === 'sculpture' ? 'selected' : ''}>${escapeHtml(t('artworkKind.sculpture'))}</option>
            </select>
          </div>
        </div>
        <div class="bo-row">
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.artworks.medium'))}</label>
            <input name="medium" list="bo-medium-presets" placeholder="${escapeHtml(t('backoffice.artworks.mediumPlaceholder'))}" value="${escapeHtml(String(selected?.medium ?? ''))}" />
            <datalist id="bo-medium-presets">
              ${mediumPresetKeys.map((k) => `<option value="${escapeHtml(t(k))}"></option>`).join('')}
            </datalist>
          </div>
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.artworks.editionSize'))}</label>
            <input name="editionSize" type="number" min="1" step="1" value="${String(selected?.editionSize ?? 1)}" required />
          </div>
        </div>
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.artist'))}</label>
            <select name="artistId" required>${refs.artistsList.map((a) => `<option value="${a.id}" ${selected?.artistId === a.id ? 'selected' : ''}>${escapeHtml(String(a.name))}</option>`).join('')}</select>
          </div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.defaultFrame'))}</label>
            <select name="defaultFrameId"><option value="">${escapeHtml(t('backoffice.artworks.noFrame'))}</option>${refs.framesList.map((f) => `<option value="${f.id}" ${selected?.defaultFrameId === f.id ? 'selected' : ''}>${escapeHtml(String(f.name))}</option>`).join('')}</select>
          </div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.defaultPedestal'))}</label>
            <select name="defaultPedestalId"><option value="">${escapeHtml(t('backoffice.artworks.noPedestal'))}</option>${refs.pedestalsList.map((p) => `<option value="${p.id}" ${selected?.defaultPedestalId === p.id ? 'selected' : ''}>${escapeHtml(String(p.name))}</option>`).join('')}</select>
          </div>
        </div>
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.widthCm'))}</label><input name="widthCm" type="number" step="any" value="${String(selected?.widthCm ?? 100)}" required /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.heightCm'))}</label><input name="heightCm" type="number" step="any" value="${String(selected?.heightCm ?? 80)}" required /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.depthCm'))}</label><input name="depthCm" type="number" step="any" value="${String(selected?.depthCm ?? 3)}" required /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.cornerRadiusMm'))}</label><input name="cornerRadiusMm" type="number" min="0" max="200" step="any" value="${String(selected?.cornerRadiusMm ?? 3)}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.canvasColor'))}</label>${renderColorInput('canvasColor', String(selected?.canvasColor ?? '#e6e2d8'), '#e6e2d8')}</div>
        </div>
        <div class="bo-row">
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.saleStatus'))}</label>
            <select name="saleStatus">
              ${(['for_sale', 'not_for_sale', 'reserved', 'sold'] as const)
                .map((s) => `<option value="${s}" ${selected?.saleStatus === s ? 'selected' : ''}>${escapeHtml(t(`saleStatus.${s}`))}</option>`)
                .join('')}
            </select>
          </div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.priceEur'))}</label><input name="priceEur" type="number" step="1" value="${escapeHtml(priceEur)}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.externalBuyUrl'))}</label><input name="externalBuyUrl" type="url" value="${escapeHtml(String(selected?.externalBuyUrl ?? ''))}" /></div>
        </div>
        <div class="bo-field">
          <label>${escapeHtml(t(isEdit ? 'backoffice.artworks.assetFileOptionalOnEdit' : 'backoffice.artworks.assetFile'))}</label>
          <input name="assetFile" type="file" ${isEdit ? '' : 'required'} />
        </div>
        <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.description'))}</label><textarea name="description" rows="2">${escapeHtml(String(selected?.description ?? ''))}</textarea></div>
        <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(submitLabel)}</button>
      </form>
    `;
  }

  // Exhibitions
  const theme = (selected?.themeConfig ?? {}) as Record<string, unknown>;
  const scene = (selected?.sceneConfig ?? {}) as Record<string, unknown>;
  const guidedTourSpeed =
    typeof scene.guidedTourSpeed === 'number' && Number.isFinite(scene.guidedTourSpeed)
      ? scene.guidedTourSpeed
      : scene.guidedTourEnabled === false
        ? 0
        : 1.2;
  const guidedTourDwellSeconds =
    typeof scene.guidedTourDwellSeconds === 'number' && Number.isFinite(scene.guidedTourDwellSeconds)
      ? scene.guidedTourDwellSeconds
      : 5;
  return `
    <form class="bo-card" data-master-form>
      <h2>${escapeHtml(t(isEdit ? 'backoffice.exhibitions.formEdit' : 'backoffice.exhibitions.formCreate'))}</h2>
      ${editHeader}
      <div class="bo-row">
        <div class="bo-field"><label>${escapeHtml(t('columns.title'))}</label><input name="title" required value="${escapeHtml(String(selected?.title ?? ''))}" /></div>
        <div class="bo-field"><label>${escapeHtml(t('columns.slug'))}</label><input name="slug" required value="${escapeHtml(String(selected?.slug ?? ''))}" /></div>
        <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.gallery'))}</label>
          <select name="galleryId" required>${refs.galleriesList.map((g) => `<option value="${g.id}" ${selected?.galleryId === g.id ? 'selected' : ''}>${escapeHtml(String(g.name))}</option>`).join('')}</select>
        </div>
      </div>
      <div class="bo-row">
        <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.status'))}</label>
          <select name="status">
            ${(['published', 'draft', 'scheduled', 'archived'] as const)
              .map((s) => `<option value="${s}" ${selected?.status === s ? 'selected' : ''}>${escapeHtml(t(`exhibitionStatus.${s}`))}</option>`)
              .join('')}
          </select>
        </div>
        <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.primaryColor'))}</label>${renderColorInput('primaryColor', String(theme.primaryColor ?? '#111111'), '#111111')}</div>
        <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.accentColor'))}</label>${renderColorInput('accentColor', String(theme.accentColor ?? '#b45309'), '#b45309')}</div>
        <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.guiBackgroundColor'))}</label>${renderColorInput('surfaceColor', String(theme.surfaceColor ?? '#ffffff'), '#ffffff')}</div>
      </div>
      <div class="bo-row">
        <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.buttonColor'))}</label>${renderColorInput('buttonColor', String(theme.buttonColor ?? '#e4e4e7'), '#e4e4e7')}</div>
        <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.buttonTextColor'))}</label>${renderColorInput('buttonTextColor', String(theme.buttonTextColor ?? '#18181b'), '#18181b')}</div>
        <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.headingFont'))}</label><input name="fontFamilyHeading" value="${escapeHtml(String(theme.fontFamilyHeading ?? 'Georgia, serif'))}" /></div>
      </div>
      <div class="bo-row">
        <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.guidedTourSpeed'))}</label><input name="guidedTourSpeed" type="number" min="0" max="5" step="0.1" value="${escapeHtml(String(guidedTourSpeed))}" /></div>
        <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.guidedTourDwellSeconds'))}</label><input name="guidedTourDwellSeconds" type="number" min="0" max="120" step="0.5" value="${escapeHtml(String(guidedTourDwellSeconds))}" /></div>
      </div>
      <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.posterFile'))}</label><input name="posterFile" type="file" accept="image/*" /></div>
      <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.description'))}</label><textarea name="description" rows="2">${escapeHtml(String(selected?.description ?? ''))}</textarea></div>
      <button type="submit" class="bo-btn bo-btn--primary">${escapeHtml(submitLabel)}</button>
    </form>
  `;
}

function renderPaginatedTable(
  section: SectionId,
  controller: ListController,
  columns: ColumnDef[],
  refs: { artistsList: ApiEntity[] },
): string {
  const titleKey = `backoffice.${section}.listTitle` as TranslationKey;
  const canDelete = section !== 'inquiries' && section !== 'subscribers';
  const showActionsCol = canDelete;

  const activeArtistFilter = controller.filters.artistId ?? '';
  const filterBarHtml =
    section === 'artworks'
      ? `<label class="bo-inline-label">
          ${escapeHtml(t('backoffice.artworks.filterArtist'))}
          <select data-filter-artist>
            <option value="">${escapeHtml(t('backoffice.artworks.allArtists'))}</option>
            ${sortArtistsByName(refs.artistsList)
              .map(
                (a) =>
                  `<option value="${a.id}" ${activeArtistFilter === a.id ? 'selected' : ''}>${escapeHtml(String(a.name))}</option>`,
              )
              .join('')}
          </select>
        </label>`
      : '';

  return `
    <div class="bo-card">
      <div class="bo-list-header">
        <h2>${escapeHtml(t(titleKey))} (${controller.total})</h2>
        ${filterBarHtml}
      </div>
      <table class="bo-table">
        <thead>
          <tr>
            ${columns
              .map((col) => {
                if (!col.sortable) return `<th>${escapeHtml(t(col.labelKey))}</th>`;
                const isSorted = controller.sortBy === col.key;
                const arrow = isSorted ? (controller.sortDir === 'asc' ? ' ▲' : ' ▼') : '';
                return `<th><button type="button" class="bo-sort-btn" data-sort-col="${col.key}">${escapeHtml(t(col.labelKey))}${arrow}</button></th>`;
              })
              .join('')}
            ${showActionsCol ? `<th>${escapeHtml(t('common.actions'))}</th>` : ''}
          </tr>
        </thead>
        <tbody>
          ${
            controller.items.length === 0
              ? `<tr><td colspan="${columns.length + (showActionsCol ? 1 : 0)}" class="bo-muted">${escapeHtml(t('common.noEntries'))}</td></tr>`
              : controller.items
                  .map(
                    (row) => `
              <tr class="bo-row-selectable" data-row-id="${row.id}" data-selected="${controller.selectedId === row.id}">
                ${columns
                  .map((col) => `<td>${col.render ? col.render(row) : escapeHtml(String(row[col.key] ?? t('common.none')))}</td>`)
                  .join('')}
                ${
                  showActionsCol
                    ? `<td class="bo-table-actions">
                        ${
                          section === 'exhibitions'
                            ? `<a class="bo-btn bo-btn--primary" href="${escapeHtml(buildBackofficeUrl({ section: 'exhibitions', entityId: row.id, view: 'editor3d' }, BASE_PATH))}" data-open-editor="${row.id}">${escapeHtml(t('backoffice.exhibitions.placeIn3d'))}</a>`
                            : section === 'galleries'
                              ? `<a class="bo-btn bo-btn--primary" href="${escapeHtml(buildBackofficeUrl({ section: 'galleries', entityId: row.id, view: 'editor3d' }, BASE_PATH))}" data-open-gallery-editor="${row.id}">${escapeHtml(t('backoffice.galleries.decorateIn3d'))}</a>`
                              : ''
                        }
                        ${
                          canDelete
                            ? `<button type="button" class="bo-btn bo-btn--danger" data-delete-id="${row.id}">${escapeHtml(t('common.delete'))}</button>`
                            : ''
                        }
                      </td>`
                    : ''
                }
              </tr>
            `,
                  )
                  .join('')
          }
        </tbody>
      </table>
      <div class="bo-scroll-sentinel" data-scroll-sentinel>
        ${
          controller.hasMore
            ? `<span class="bo-muted">${escapeHtml(t('common.loadMore'))}</span>`
            : controller.total > 0
              ? `<span class="bo-muted">${escapeHtml(t('common.allLoaded', { count: controller.total }))}</span>`
              : ''
        }
      </div>
    </div>
  `;
}

function bindMasterFormEvents(
  main: HTMLElement,
  section: SectionId,
  controller: ListController,
  refs: { texturesList: ApiEntity[] },
  buildCurrentListRoute: (selectedId?: string | null) => BackofficeRoute,
  rerender: () => void,
): void {
  bindColorControls(main);

  if (section === 'textures') {
    const genCb = main.querySelector<HTMLInputElement>('input[name="generateMaps"]');
    const mapOpts = main.querySelector<HTMLElement>('[data-map-options]');
    if (genCb && mapOpts) {
      const syncMapOpts = () => {
        mapOpts.hidden = !genCb.checked;
      };
      syncMapOpts();
      genCb.addEventListener('change', syncMapOpts);
    }
  }

  main.querySelector('[data-cancel-edit]')?.addEventListener('click', () => {
    controller.selectRow(null);
    syncUrl(buildCurrentListRoute(null), 'push');
    rerender();
  });

  main.querySelectorAll<HTMLButtonElement>('[data-set-field]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fieldName = btn.dataset.setField;
      const val = btn.dataset.setVal;
      if (!fieldName || val === undefined) return;
      const input = main.querySelector<HTMLInputElement>(`[data-master-form] [name="${fieldName}"]`);
      if (input) input.value = val;
    });
  });

  const form = main.querySelector<HTMLFormElement>('[data-master-form]');

  if (section === 'galleries' && form) {
    type GalleryMatSlot = 'floor' | 'wall' | 'ceiling' | 'ceilingStructure' | 'ceilingAccent';
    const labelMap: Record<GalleryMatSlot, TranslationKey> = {
      floor: 'backoffice.galleries.floorMaterial',
      wall: 'backoffice.galleries.wallMaterial',
      ceiling: 'backoffice.galleries.ceilingMaterial',
      ceilingStructure: 'backoffice.galleries.ceilingStructureMaterial',
      ceilingAccent: 'backoffice.galleries.ceilingAccentMaterial',
    };
    form.querySelectorAll<HTMLButtonElement>('[data-edit-material]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = btn.dataset.editMaterial as GalleryMatSlot | undefined;
        if (!slot) return;
        const hiddenInput = form.querySelector<HTMLInputElement>(`input[name="${slot}MaterialJson"]`);
        if (!hiddenInput) return;
        let current: Partial<MaterialConfig> = {};
        try {
          current = JSON.parse(hiddenInput.value) as Partial<MaterialConfig>;
        } catch {
          current = {};
        }
        openPbrMaterialDialog({
          label: t(labelMap[slot]),
          value: current,
          textures: refs.texturesList,
          showFloorPreset: slot === 'floor',
          showWallPreset: slot === 'wall',
          t,
          onSave: (next) => {
            hiddenInput.value = JSON.stringify(next);
            if (slot === 'ceilingStructure') {
              const cb = form.querySelector<HTMLInputElement>('input[name="enableCeilingStructureMaterial"]');
              if (cb) cb.checked = true;
            } else if (slot === 'ceilingAccent') {
              const cb = form.querySelector<HTMLInputElement>('input[name="enableCeilingAccentMaterial"]');
              if (cb) cb.checked = true;
            }
            const chip = form.querySelector<HTMLElement>(`[data-mat-chip="${slot}"]`);
            if (chip) chip.style.background = next.albedoColor;
            const metaEl = form.querySelector<HTMLElement>(`[data-mat-meta="${slot}"]`);
            if (metaEl) {
              const bump = next.bumpTextureAssetId ?? next.normalTextureAssetId;
              metaEl.textContent = `${next.albedoColor} · R:${next.roughness} M:${next.metallic}${next.albedoTextureAssetId ? ' · Tex' : ''}${bump ? ' · Bump' : ''}`;
            }
          },
        });
      });
    });

    const applyPresetBtn = form.querySelector<HTMLButtonElement>('[data-apply-gallery-preset]');
    const presetSelect = form.querySelector<HTMLSelectElement>('[data-gallery-preset-select]');
    applyPresetBtn?.addEventListener('click', () => {
      const preset = getGalleryArchitecturalPreset(presetSelect?.value ?? '');
      if (!preset) return;
      const cfg: ProceduralGalleryConfig = preset.config;

      const setField = (name: string, val: string | number | undefined) => {
        if (val === undefined) return;
        const el = form.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`);
        if (el) el.value = String(val);
      };
      const setCheck = (name: string, checked: boolean) => {
        const el = form.querySelector<HTMLInputElement>(`input[name="${name}"]`);
        if (el) el.checked = checked;
      };
      const setColor = (name: string, hex: string) => {
        const swatch = form.querySelector<HTMLInputElement>(`input[type="color"][name="${name}"]`);
        if (!swatch) return;
        swatch.value = hex;
        const hexText = swatch.closest('[data-color-control]')?.querySelector<HTMLInputElement>('[data-color-hex]');
        if (hexText) hexText.value = hex;
      };
      const setMat = (slot: 'floor' | 'wall' | 'ceiling', mat: MaterialConfig) => {
        const hidden = form.querySelector<HTMLInputElement>(`input[name="${slot}MaterialJson"]`);
        if (hidden) hidden.value = JSON.stringify(mat);
        const chip = form.querySelector<HTMLElement>(`[data-mat-chip="${slot}"]`);
        if (chip) chip.style.background = mat.albedoColor;
        const metaEl = form.querySelector<HTMLElement>(`[data-mat-meta="${slot}"]`);
        if (metaEl) {
          const bump = mat.bumpTextureAssetId ?? mat.normalTextureAssetId;
          metaEl.textContent = `${mat.albedoColor} · R:${mat.roughness} M:${mat.metallic}${mat.albedoTextureAssetId ? ' · Tex' : ''}${bump ? ' · Bump' : ''}`;
        }
      };

      setField('layoutType', cfg.layoutType ?? 'angled_loop');
      setField('roomCount', cfg.roomCount ?? 1);
      setField('widthMeters', cfg.widthMeters);
      setField('depthMeters', cfg.depthMeters);
      setField('heightMeters', cfg.heightMeters);
      setCheck('corridorsBetweenRooms', Boolean(cfg.corridorsBetweenRooms));
      setField('corridorWidthMeters', cfg.corridorWidthMeters ?? 3.6);
      setField('corridorLengthMeters', cfg.corridorLengthMeters ?? 5);
      setField('portalWidthMeters', cfg.portalWidthMeters ?? 4.2);
      setField('wallThicknessMeters', cfg.wallThicknessMeters ?? 0.35);
      setCheck('partitionWalls', Boolean(cfg.partitionWalls));
      setField('ceilingStyle', cfg.ceilingStyle ?? 'skylight_beams');
      setField('columnStyle', cfg.columnStyle ?? 'none');
      setField('portalFrameStyle', cfg.portalFrameStyle ?? 'frameless');
      setField('windowStyle', cfg.windowStyle ?? 'none');
      setField('skirtingStyle', cfg.skirtingStyle ?? 'flush');
      setField('skirtingHeightCm', cfg.skirtingHeightCm ?? 10);
      setColor('skirtingColor', cfg.skirtingColor ?? '#3f3f46');
      setField('upperCoveHeightMeters', cfg.upperCoveHeightMeters ?? 0);
      setCheck('trackRailsEnabled', cfg.trackRailsEnabled !== false);
      setCheck('woodenSideDecks', Boolean(cfg.woodenSideDecks));
      setField('trackStyle', cfg.trackStyle ?? 'wall_wash');
      setCheck('enableAccentWallColor', Boolean(cfg.accentWallColor));
      if (cfg.accentWallColor) setColor('accentWallColor', cfg.accentWallColor);
      setCheck('enablePartitionEdgeColor', Boolean(cfg.partitionEdgeColor));
      if (cfg.partitionEdgeColor) setColor('partitionEdgeColor', cfg.partitionEdgeColor);
      setField('lightingPreset', cfg.lightingPreset ?? 'warm_museum');
      setField('spotColorTempKelvin', cfg.spotColorTempKelvin ?? 3600);
      setField('spotIntensity', cfg.spotIntensity ?? 1.3);
      setField('ambientIntensity', cfg.ambientIntensity ?? 0.65);
      setCheck('shadowsEnabled', cfg.shadowsEnabled !== false);
      setCheck('bloomEnabled', cfg.bloomEnabled !== false);
      setMat('wall', cfg.wallMaterial);
      setMat('floor', cfg.floorMaterial);
      setMat('ceiling', cfg.ceilingMaterial);
    });
  }

  if (section === 'frames' && form) {
    const editBtn = form.querySelector<HTMLButtonElement>('[data-edit-material="frame"]');
    editBtn?.addEventListener('click', () => {
      const hiddenInput = form.querySelector<HTMLInputElement>('input[name="frameMaterialJson"]');
      if (!hiddenInput) return;
      let current: Partial<MaterialConfig> = {};
      try {
        current = JSON.parse(hiddenInput.value) as Partial<MaterialConfig>;
      } catch {
        current = {};
      }
      openPbrMaterialDialog({
        label: t('backoffice.frames.frameMaterial'),
        value: current,
        textures: refs.texturesList,
        showFloorPreset: false,
        showWallPreset: false,
        t,
        onSave: (next) => {
          hiddenInput.value = JSON.stringify(next);
          const chip = form.querySelector<HTMLElement>('[data-mat-chip="frame"]');
          if (chip) chip.style.background = next.albedoColor;
          const metaEl = form.querySelector<HTMLElement>('[data-mat-meta="frame"]');
          if (metaEl) {
            const bump = next.bumpTextureAssetId ?? next.normalTextureAssetId;
            metaEl.textContent = `${next.albedoColor} · R:${next.roughness} M:${next.metallic}${next.albedoTextureAssetId ? ' · Tex' : ''}${bump ? ' · Bump' : ''}`;
          }
        },
      });
    });
  }

  if (section === 'artists' && form) {
    const linksList = form.querySelector<HTMLElement>('[data-artist-links-list]');
    const bindRemoveButtons = () => {
      linksList?.querySelectorAll<HTMLButtonElement>('[data-remove-link-row]').forEach((btn) => {
        btn.onclick = () => btn.closest('[data-artist-link-row]')?.remove();
      });
    };
    bindRemoveButtons();
    form.querySelector<HTMLButtonElement>('[data-add-link-row]')?.addEventListener('click', () => {
      if (!linksList) return;
      const row = document.createElement('div');
      row.className = 'bo-link-row';
      row.setAttribute('data-artist-link-row', '');
      row.innerHTML = `
        <input name="linkLabel" type="text" placeholder="${escapeHtml(t('backoffice.artists.linkLabel'))}" />
        <input name="linkUrl" type="url" placeholder="${escapeHtml(t('backoffice.artists.linkUrl'))}" />
        <button type="button" class="bo-btn bo-btn--danger" data-remove-link-row>✕</button>
      `;
      linksList.appendChild(row);
      bindRemoveButtons();
    });
  }

  if (section === 'artworks' && form) {
    const fileInput = form.querySelector<HTMLInputElement>('input[name="assetFile"]');
    fileInput?.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      const derivedTitle = stripFileExtension(file.name);
      if (!derivedTitle) return;
      const titleInput = form.querySelector<HTMLInputElement>('input[name="title"]');
      if (titleInput && titleInput.value.trim() === '') {
        titleInput.value = derivedTitle;
      }
      const slugInput = form.querySelector<HTMLInputElement>('input[name="slug"]');
      if (slugInput && slugInput.value.trim() === '') {
        const derivedSlug = toArtworkSlug(derivedTitle);
        if (derivedSlug) slugInput.value = derivedSlug;
      }
    });
  }

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submitBtn?.disabled) return;
    const fd = new FormData(form);
    const restoreBtn = setButtonBusy(submitBtn, t('backoffice.status.saving'));

    try {
      await activityTracker.track(
        t('backoffice.status.saving'),
        async () => {
          if (section === 'textures') {
            const selected = controller.selectedItem;
            const customName = String(fd.get('name') || '').trim();
            if (selected) {
              const updated = await api.update('textures', selected.id, { name: customName });
              await controller.loadInitial();
              controller.selectRow(updated.id, updated);
              return;
            }
            const texFile = fd.get('textureFile') as File | null;
            if (texFile && texFile.size > 0) {
              await api.uploadAsset(texFile, 'texture', customName || undefined);
              if (fd.get('generateMaps') === 'on') {
                const mode = String(fd.get('mapMode') || 'normal') as DerivedTextureMapMode;
                const strength = Number(fd.get('mapStrength') ?? 2.5);
                const blurPasses = Number(fd.get('mapBlur') ?? 0);
                const invert = fd.get('mapInvert') === 'on';
                const derivedFiles = await generateDerivedTextureFiles(texFile, mode, {
                  strength,
                  blurPasses,
                  invert,
                });
                for (const derived of derivedFiles) {
                  const isBump = derived.name.endsWith('_bump.png');
                  const derivedLabel = customName
                    ? `${customName} (${isBump ? 'Bump' : 'Normal'})`
                    : undefined;
                  await api.uploadAsset(derived, 'texture', derivedLabel);
                }
              }
            }
            await controller.loadInitial();
            return;
          }

          const selected = controller.selectedItem;
          const payload = await buildFormPayload(section, fd, selected);

          if (selected) {
            const updated = await api.update(section, selected.id, payload);
            await controller.loadInitial();
            controller.selectRow(updated.id, updated);
          } else {
            await api.create(section, payload);
            await controller.loadInitial();
          }
        },
        {
          successMessage: t('backoffice.status.saved'),
          formatError: (err) => t('backoffice.status.actionError', { details: String(err) }),
        },
      );
      rerender();
    } catch {
      restoreBtn();
    }
  });
}

async function buildFormPayload(
  section: SectionId,
  fd: FormData,
  selected: ApiEntity | null,
): Promise<Record<string, unknown>> {
  if (section === 'inquiries') {
    return {
      status: String(fd.get('status')),
      internalNotes: String(fd.get('internalNotes') ?? ''),
    };
  }

  if (section === 'galleries') {
    const file = fd.get('modelFile') as File | null;
    let modelAssetId = (selected?.modelAssetId as string | null) ?? null;
    if (file && file.size > 0) {
      const uploaded = await api.uploadAsset(file, 'model_gltf');
      modelAssetId = uploaded.id;
    }

    const parseMatJson = (fieldName: string, fallback: MaterialConfig): MaterialConfig => {
      const raw = String(fd.get(fieldName) ?? '');
      try {
        return { ...fallback, ...(JSON.parse(raw) as Partial<MaterialConfig>) };
      } catch {
        return fallback;
      }
    };

    const wallMaterial = parseMatJson('wallMaterialJson', {
      albedoColor: '#f5f4f0',
      roughness: 0.86,
      metallic: 0,
      uvScale: 1,
    });
    const floorMaterial = parseMatJson('floorMaterialJson', {
      albedoColor: '#6b7075',
      roughness: 0.26,
      metallic: 0.04,
      uvScale: 6,
      uScale: 6,
      vScale: 8,
      floorPreset: 'charcoal_tiles',
    });
    const ceilingMaterial = parseMatJson('ceilingMaterialJson', {
      albedoColor: '#fafafa',
      roughness: 0.9,
      metallic: 0,
      uvScale: 1,
    });

    const decorationRules: { decorationId: string; count: number }[] = [];
    for (const [key, value] of fd.entries()) {
      if (key.startsWith('decCount_')) {
        const count = Math.trunc(Number(value));
        if (count > 0) {
          decorationRules.push({ decorationId: key.slice('decCount_'.length), count });
        }
      }
    }

    return {
      name: String(fd.get('name')),
      slug: String(fd.get('slug')),
      modelType: modelAssetId ? 'gltf' : 'procedural',
      modelAssetId,
      proceduralConfig: {
        layoutType: String(fd.get('layoutType') || 'angled_loop'),
        roomCount: Math.min(Math.max(Math.trunc(Number(fd.get('roomCount') || 4)), 1), 24),
        corridorsBetweenRooms: fd.get('corridorsBetweenRooms') === 'on',
        corridorWidthMeters: Number(fd.get('corridorWidthMeters') || 3.6),
        corridorLengthMeters: Number(fd.get('corridorLengthMeters') || 5),
        widthMeters: Number(fd.get('widthMeters')),
        depthMeters: Number(fd.get('depthMeters')),
        heightMeters: Number(fd.get('heightMeters')),
        portalWidthMeters: Number(fd.get('portalWidthMeters') || 4.2),
        wallThicknessMeters: Number(fd.get('wallThicknessMeters') || 0.35),
        partitionWalls: fd.get('partitionWalls') === 'on',
        ceilingStyle: String(fd.get('ceilingStyle') || 'skylight_beams'),
        columnStyle: String(fd.get('columnStyle') || 'none'),
        portalFrameStyle: String(fd.get('portalFrameStyle') || 'frameless'),
        windowStyle: String(fd.get('windowStyle') || 'none'),
        skirtingStyle: String(fd.get('skirtingStyle') || 'flush'),
        skirtingHeightCm: Number(fd.get('skirtingHeightCm') ?? 10),
        skirtingColor: String(fd.get('skirtingColor') || '#3f3f46'),
        upperCoveHeightMeters: Math.max(0, Math.min(3, Number(fd.get('upperCoveHeightMeters') ?? 0))),
        trackRailsEnabled: fd.get('trackRailsEnabled') === 'on',
        woodenSideDecks: fd.get('woodenSideDecks') === 'on',
        trackStyle: String(fd.get('trackStyle') || 'wall_wash'),
        accentWallColor:
          fd.get('enableAccentWallColor') === 'on' ? String(fd.get('accentWallColor') || '#4f5d47') : null,
        partitionEdgeColor:
          fd.get('enablePartitionEdgeColor') === 'on' ? String(fd.get('partitionEdgeColor') || '#d9480f') : null,
        lightingPreset: String(fd.get('lightingPreset') || 'warm_museum'),
        spotColorTempKelvin: Number(fd.get('spotColorTempKelvin') || 3600),
        spotIntensity: Number(fd.get('spotIntensity') ?? 1.3),
        ambientIntensity: Number(fd.get('ambientIntensity') ?? 0.65),
        environmentIntensity: Number(fd.get('environmentIntensity') ?? 0.85),
        keyLightIntensity: Number(fd.get('keyLightIntensity') ?? 1.35),
        skylightSunElevationDeg: Number(fd.get('skylightSunElevationDeg') ?? 58),
        skylightSunAzimuthDeg: Number(fd.get('skylightSunAzimuthDeg') ?? 34),
        shadowsEnabled: fd.get('shadowsEnabled') === 'on',
        shadowQuality: String(fd.get('shadowQuality') || 'high'),
        shadowDarkness: Number(fd.get('shadowDarkness') ?? 0.35),
        ssaoEnabled: fd.get('ssaoEnabled') === 'on',
        ssaoStrength: Number(fd.get('ssaoStrength') ?? 1.0),
        exposure: Number(fd.get('exposure') ?? 1.0),
        contrast: Number(fd.get('contrast') ?? 1.08),
        bloomEnabled: fd.get('bloomEnabled') === 'on',
        toneMapping: 'aces',
        decorations: decorationRules,
        wallMaterial,
        floorMaterial,
        ceilingMaterial,
        ceilingStructureMaterial:
          fd.get('enableCeilingStructureMaterial') === 'on'
            ? parseMatJson('ceilingStructureMaterialJson', {
                albedoColor: '#27272a',
                roughness: 0.45,
                metallic: 0.35,
                uvScale: 1,
                uScale: 1,
                vScale: 1,
              })
            : null,
        ceilingAccentMaterial:
          fd.get('enableCeilingAccentMaterial') === 'on'
            ? parseMatJson('ceilingAccentMaterialJson', {
                albedoColor: '#b08659',
                roughness: 0.52,
                metallic: 0.04,
                uvScale: 1,
                uScale: 1,
                vScale: 1,
              })
            : null,
      },
    };
  }

  if (section === 'frames') {
    const defaultFrameMaterial: MaterialConfig = {
      albedoColor: '#5c4028',
      roughness: 0.45,
      metallic: 0.05,
      uvScale: 1,
    };
    let materialConfig: MaterialConfig = defaultFrameMaterial;
    const rawMat = fd.get('frameMaterialJson');
    if (typeof rawMat === 'string' && rawMat.trim()) {
      try {
        materialConfig = { ...defaultFrameMaterial, ...(JSON.parse(rawMat) as Partial<MaterialConfig>) };
      } catch {
        materialConfig = defaultFrameMaterial;
      }
    }
    return {
      name: String(fd.get('name')),
      type: 'procedural',
      profileShape: String(fd.get('profileShape')),
      profileWidthCm: Number(fd.get('profileWidthCm')),
      profileDepthCm: Number(fd.get('profileDepthCm')),
      paddingCm: Math.max(0, Number(fd.get('paddingCm') ?? 0)),
      matboardWidthCm: Number(fd.get('matboardWidthCm')),
      matboardColor: String(fd.get('matboardColor')),
      hasGlass: fd.get('hasGlass') === 'on',
      materialConfig,
    };
  }

  if (section === 'pedestals') {
    return {
      name: String(fd.get('name')),
      type: 'procedural',
      shape: String(fd.get('shape')),
      widthCm: Number(fd.get('widthCm')),
      depthCm: Number(fd.get('depthCm')),
      heightCm: Number(fd.get('heightCm')),
      materialConfig: { albedoColor: String(fd.get('albedoColor')), roughness: 0.75, metallic: 0, uvScale: 1 },
    };
  }

  if (section === 'decorations') {
    const file = fd.get('modelFile') as File | null;
    let modelAssetId = (selected?.modelAssetId as string | null) ?? null;
    if (file && file.size > 0) {
      const uploaded = await api.uploadAsset(file, 'model_gltf');
      modelAssetId = uploaded.id;
    }
    const type = String(fd.get('type') || 'gltf');
    let textureAssetId = String(fd.get('textureAssetId') || '') || null;
    const decalFile = fd.get('decalTextureFile') as File | null;
    if (decalFile && decalFile.size > 0) {
      const uploadedTex = await api.uploadAsset(decalFile, 'texture');
      textureAssetId = uploadedTex.id;
    }
    return {
      name: String(fd.get('name')),
      type,
      proceduralKind: type === 'procedural' ? String(fd.get('proceduralKind') || 'museum_bench') : null,
      modelAssetId: type === 'gltf' ? modelAssetId : null,
      textureAssetId: type === 'decal' ? textureAssetId : null,
      decalWidthMeters: Math.max(0.05, Number(fd.get('decalWidthMeters') || 1.2)),
      decalHeightMeters: Math.max(0.05, Number(fd.get('decalHeightMeters') || 1.2)),
      decalOpacity: Math.min(Math.max(Number(fd.get('decalOpacity') ?? 1), 0.05), 1),
      decalTintColor: String(fd.get('decalTintColor') || '#ffffff'),
      collidable: fd.get('collidable') === 'on',
      scale: Number(fd.get('scale') || 1),
      alignX: Math.min(Math.max(Number(fd.get('alignX') ?? 0.5), 0), 1),
      alignZ: Math.min(Math.max(Number(fd.get('alignZ') ?? 0.5), 0), 1),
      rotationYDeg: Number(fd.get('rotationYDeg') ?? 0),
    };
  }

  if (section === 'gallerists') {
    const logoFile = fd.get('logoFile') as File | null;
    let logoAssetId = (selected?.logoAssetId as string | null) ?? null;
    if (logoFile && logoFile.size > 0) {
      const uploaded = await api.uploadAsset(logoFile, 'image');
      logoAssetId = uploaded.id;
    }
    const prevTheme = (selected?.themeConfig ?? {}) as Record<string, unknown>;
    const rawRadius = Number(fd.get('borderRadiusPx'));
    const borderRadiusPx = Number.isFinite(rawRadius) ? Math.max(0, Math.min(32, Math.round(rawRadius))) : 10;
    return {
      title: String(fd.get('title')),
      subtitle: String(fd.get('subtitle') || ''),
      ownerName: fd.get('ownerName') ? String(fd.get('ownerName')).trim() : null,
      introHtml: String(fd.get('introHtml') || ''),
      logoAssetId,
      contactEmail: fd.get('contactEmail') ? String(fd.get('contactEmail')).trim() : null,
      contactPhone: fd.get('contactPhone') ? String(fd.get('contactPhone')).trim() : null,
      address: fd.get('address') ? String(fd.get('address')).trim() : null,
      openingHours: fd.get('openingHours') ? String(fd.get('openingHours')).trim() : null,
      website: fd.get('website') ? String(fd.get('website')).trim() : null,
      imprintHtml: String(fd.get('imprintHtml') || ''),
      isActive: true,
      themeConfig: {
        ...prevTheme,
        backgroundColor: String(fd.get('backgroundColor')),
        surfaceColor: String(fd.get('surfaceColor')),
        textColor: String(fd.get('textColor')),
        primaryColor: String(fd.get('primaryColor')),
        accentColor: String(fd.get('accentColor')),
        buttonColor: String(fd.get('buttonColor')),
        buttonTextColor: String(fd.get('buttonTextColor')),
        fontFamilyHeading: String(fd.get('fontFamilyHeading') || 'Georgia, serif'),
        fontFamilyBody: String(fd.get('fontFamilyBody') || 'system-ui, -apple-system, sans-serif'),
        borderRadiusPx,
      },
    };
  }

  if (section === 'artists') {
    const avatarFile = fd.get('avatarFile') as File | null;
    let avatarAssetId = (selected?.avatarAssetId as string | null) ?? null;
    if (avatarFile && avatarFile.size > 0) {
      const uploaded = await api.uploadAsset(avatarFile, 'image');
      avatarAssetId = uploaded.id;
    }
    const labels = fd.getAll('linkLabel').map((v) => String(v).trim());
    const urls = fd.getAll('linkUrl').map((v) => String(v).trim());
    const externalLinks: ArtistLink[] = [];
    for (let i = 0; i < Math.min(labels.length, urls.length); i++) {
      if (labels[i] && urls[i]) {
        externalLinks.push({ label: labels[i], url: urls[i] });
      }
    }
    return {
      name: String(fd.get('name')),
      slug: String(fd.get('slug')),
      location: String(fd.get('location') || '') || null,
      website: String(fd.get('website') || '').trim() || null,
      shortBio: String(fd.get('shortBio') || ''),
      externalLinks,
      avatarAssetId,
    };
  }

  if (section === 'artworks') {
    const file = fd.get('assetFile') as File | null;
    let primaryAssetId = (selected?.primaryAssetId as string | undefined) ?? undefined;
    if (file && file.size > 0) {
      const uploaded = await api.uploadAsset(file);
      primaryAssetId = uploaded.id;
    }
    const priceEur = String(fd.get('priceEur') || '').trim();
    return {
      artistId: String(fd.get('artistId')),
      title: String(fd.get('title')),
      slug: String(fd.get('slug')),
      workNumber: String(fd.get('workNumber') || '').trim() || null,
      kind: String(fd.get('kind')),
      medium: String(fd.get('medium') || '').trim() || null,
      editionSize: Math.max(1, Math.trunc(Number(fd.get('editionSize') || 1))),
      widthCm: Number(fd.get('widthCm')),
      heightCm: Number(fd.get('heightCm')),
      depthCm: Number(fd.get('depthCm')),
      cornerRadiusMm: Number(fd.get('cornerRadiusMm') ?? 3),
      canvasColor: String(fd.get('canvasColor') || '#e6e2d8'),
      ...(primaryAssetId ? { primaryAssetId } : {}),
      defaultFrameId: String(fd.get('defaultFrameId') || '') || null,
      defaultPedestalId: String(fd.get('defaultPedestalId') || '') || null,
      saleStatus: String(fd.get('saleStatus')),
      priceCents: priceEur ? Math.round(Number(priceEur) * 100) : null,
      externalBuyUrl: String(fd.get('externalBuyUrl') || '') || null,
      description: String(fd.get('description') || ''),
    };
  }

  // Exhibitions
  const poster = fd.get('posterFile') as File | null;
  let posterAssetId = (selected?.posterAssetId as string | null) ?? null;
  if (poster && poster.size > 0) {
    const uploaded = await api.uploadAsset(poster, 'image');
    posterAssetId = uploaded.id;
  }
  const prevTheme = (selected?.themeConfig ?? {}) as Record<string, unknown>;
  const prevScene = (selected?.sceneConfig ?? {}) as Record<string, unknown>;
  const rawSpeed = Number(fd.get('guidedTourSpeed'));
  const guidedTourSpeed = Number.isFinite(rawSpeed) ? Math.max(0, Math.min(5, rawSpeed)) : 1.2;
  const rawDwell = Number(fd.get('guidedTourDwellSeconds'));
  const guidedTourDwellSeconds = Number.isFinite(rawDwell) ? Math.max(0, Math.min(120, rawDwell)) : 5;

  return {
    galleryId: String(fd.get('galleryId')),
    title: String(fd.get('title')),
    slug: String(fd.get('slug')),
    status: String(fd.get('status')),
    description: String(fd.get('description') || ''),
    posterAssetId,
    themeConfig: {
      ...prevTheme,
      primaryColor: String(fd.get('primaryColor')),
      accentColor: String(fd.get('accentColor')),
      surfaceColor: String(fd.get('surfaceColor')),
      buttonColor: String(fd.get('buttonColor')),
      buttonTextColor: String(fd.get('buttonTextColor')),
      fontFamilyHeading: String(fd.get('fontFamilyHeading')),
    },
    sceneConfig: {
      ...prevScene,
      guidedTourEnabled: guidedTourSpeed > 0,
      guidedTourSpeed,
      guidedTourDwellSeconds,
    },
  };
}

function bindTableEvents(
  main: HTMLElement,
  section: SectionId,
  controller: ListController,
  refs: {
    galleriesList: ApiEntity[];
    artistsList: ApiEntity[];
    framesList: ApiEntity[];
    pedestalsList: ApiEntity[];
    artworksList: ApiEntity[];
    decorationsList: ApiEntity[];
  },
  buildCurrentListRoute: (selectedId?: string | null) => BackofficeRoute,
  openExhibitionEditor: (ex: ApiEntity, gallery: ApiEntity) => void,
  openGalleryEditor: (gallery: ApiEntity) => void,
  rerender: () => void,
): void {
  // Artist filter dropdown (Artworks list)
  const artistFilterSelect = main.querySelector<HTMLSelectElement>('[data-filter-artist]');
  artistFilterSelect?.addEventListener('change', async () => {
    await controller.setFilter('artistId', artistFilterSelect.value);
    syncUrl(buildCurrentListRoute(null), 'replace');
    rerender();
  });

  // Sortable column headers
  main.querySelectorAll<HTMLButtonElement>('[data-sort-col]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const col = btn.dataset.sortCol;
      if (!col) return;
      await controller.toggleSort(col);
      syncUrl(buildCurrentListRoute(), 'replace');
      rerender();
    });
  });

  // Row click -> populate Master Form in Edit mode (and show Artwork Detail Preview)
  main.querySelectorAll<HTMLTableRowElement>('[data-row-id]').forEach((tr) => {
    tr.addEventListener('click', () => {
      const id = tr.dataset.rowId ?? null;
      controller.selectRow(id);
      syncUrl(buildCurrentListRoute(id), 'push');
      rerender();
    });
  });

  // Delete button (stopPropagation so row-click does not fire)
  main.querySelectorAll<HTMLButtonElement>('[data-delete-id]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.deleteId;
      if (!id || btn.disabled) return;
      const restoreBtn = setButtonBusy(btn, t('backoffice.status.deleting'));
      try {
        await activityTracker.track(
          t('backoffice.status.deleting'),
          async () => {
            await api.remove(section, id);
            if (controller.selectedId === id) {
              controller.selectRow(null);
              syncUrl(buildCurrentListRoute(null), 'replace');
            }
            await controller.loadInitial();
          },
          {
            successMessage: t('backoffice.status.deleted'),
            formatError: (err) => t('backoffice.status.actionError', { details: String(err) }),
          },
        );
        rerender();
      } catch {
        restoreBtn();
      }
    });
  });

  // "Place in 3D" link (uses data-open-editor -> dataset.openEditor)
  main.querySelectorAll<HTMLAnchorElement>('[data-open-editor]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isModifiedNavigationClick(e)) return;
      e.preventDefault();
      const exId = link.dataset.openEditor;
      if (!exId) return;
      const ex = controller.items.find((i) => i.id === exId);
      if (!ex) return;
      const gallery = refs.galleriesList.find((g) => g.id === ex.galleryId);
      if (!gallery) return;

      syncUrl({ section: 'exhibitions', entityId: ex.id, view: 'editor3d' }, 'push');
      openExhibitionEditor(ex, gallery);
    });
  });

  // "Decorate Gallery" link (uses data-open-gallery-editor -> dataset.openGalleryEditor)
  main.querySelectorAll<HTMLAnchorElement>('[data-open-gallery-editor]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isModifiedNavigationClick(e)) return;
      e.preventDefault();
      const galleryId = link.dataset.openGalleryEditor;
      if (!galleryId) return;
      const gallery = controller.items.find((i) => i.id === galleryId);
      if (!gallery) return;

      syncUrl({ section: 'galleries', entityId: gallery.id, view: 'editor3d' }, 'push');
      openGalleryEditor(gallery);
    });
  });

  // Infinite scroll via IntersectionObserver
  const sentinel = main.querySelector<HTMLElement>('[data-scroll-sentinel]');
  if (sentinel && controller.hasMore && typeof IntersectionObserver !== 'undefined') {
    activeObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void controller.loadNextPage().then((loaded) => {
            if (loaded) rerender();
          });
        }
      },
      { rootMargin: '200px' },
    );
    activeObserver.observe(sentinel);
  }
}

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

void boot();
