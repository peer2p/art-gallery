import 'tippy.js/dist/tippy.css';
import './styles.css';
import {
  createTranslator,
  detectBrowserLocale,
  formatFloorTextureFilenameToLabel,
  formatMaterialTextureFilenameToLabel,
  formatRichTextHtml,
  formatSkyboxFilenameToLabel,
  formatWallTextureFilenameToLabel,
  GALLERY_ARCHITECTURAL_PRESETS,
  getGalleryArchitecturalPreset,
  initGlobalTooltips,
  isSkyboxModelFilename,
  renderAlert,
  renderEntityIcon,
  renderIcon,
  renderPropertyIcon,
  type AmbientAudioTrack,
  type ArtistLink,
  type FloorTexturePresetItem,
  type MaterialConfig,
  type MaterialTexturePresetItem,
  type ProceduralGalleryConfig,
  type SkyboxPresetItem,
  type TourOrderMode,
  type TranslationKey,
  type UserRole,
  type WallTexturePresetItem,
} from '@art-gallery/shared';
import { api, type ApiEntity } from './api.js';
import { renderBackofficeAuthScreen } from './authViews.js';
import { mountUsersPanel } from './usersPanel.js';
import { mountEmailTemplatesPanel } from './emailTemplatesPanel.js';
import { mountSettingsPanel } from './settingsPanel.js';
import { mountDashboardPanel } from './dashboardPanel.js';
import { mountOnboardingBanner } from './onboardingBanner.js';
import { mountSalesPanel, type SalePrefill } from './salesPanel.js';
import { mountExhibitionCallsPanel } from './exhibitionCallsPanel.js';
import {
  ActivityTracker,
  createSectionLoadingOverlay,
  mountActivityBanner,
  setButtonBusy,
  type SectionLoadingOverlay,
} from './activityIndicator.js';
import {
  bindAudioPlaylistFieldset,
  extractAudioPlaylistFromFormData,
  renderAudioPlaylistFieldset,
} from './audioPlaylist.js';
import { DecorationPreviewViewer } from '@art-gallery/viewer/decoration-preview';
import type { DecorationSpec } from '@art-gallery/viewer/types';
import { openGuestbookModerationDialog } from './guestbookDialog.js';
import { openPdfExportDialog } from './pdfExportDialog.js';
import { openQrCodeDialog } from './qrDialog.js';
import { bindDecorationFormControls } from './decorationForm.js';
import { PlacementEditor3D, sortArtistsByName } from './editor3d.js';
import { ListController, renderPrimaryCell } from './listController.js';
import {
  ARTIST_PORTAL_WINDOW_NAME,
  EXHIBITION_VISIT_WINDOW_NAME,
  GALLERY_WINDOW_NAME,
  getArtistPortalUrl,
  getExhibitionVisitUrl,
  getGalleryUrl,
} from './urls.js';
import { stripFileExtension } from './filenameUtils.js';
import {
  bindArtworkFormControls,
  renderArtworkPreviewPlaceholder,
  renderArtworkThumbBadge,
} from './artworkForm.js';
import { renderTexturePreviewCard } from './texturePreview.js';
import {
  extractExhibitionSubtitleFromFormData,
  renderExhibitionSubtitleField,
} from './exhibitionForm.js';
import {
  bindGenerateArtworkDescriptionButton,
  renderGenerateDescriptionButton,
} from './aiArtworkDescription.js';
import { mountArtworkImageEditor } from './artworkImageEditor.js';
import {
  bindArtworkAspectRatio,
  bindImageOptimizationControls,
  classifyArtworkFile,
  extractImageOptimizationFromFormData,
} from './artworkSizing.js';
import { openBatchImportDialog } from './batchImportDialog.js';
import { openProceduralPresetsAssistantDialog } from './proceduralPresetsAssistantDialog.js';
import { confirmDelete } from './confirmDialog.js';
import {
  bindColorControls,
  getTextureDisplayName,
  openPbrMaterialDialog,
  renderColorInput,
  renderMaterialSummaryCard,
  updateMaterialSummaryCard,
} from './materialDialog.js';
import { bindConditionalFieldGroups, enhanceFormAccessibility, syncConditionalFieldGroups } from './formUx.js';
import { configureToastLabels, showToast } from './toast.js';
import { generateDerivedTextureFiles, type DerivedTextureMapMode } from './normalMapGenerator.js';
import { assignFileToDropzoneInput, bindFileDropzones, renderFileDropzone } from './fileDropzone.js';
import {
  openMeshEditorOverlay,
  renderMeshEditorActions,
  syncMeshEditorActionButtons,
  type MeshEditorContextKind,
  type MeshEditorMode,
} from './meshEditorOverlay.js';
import { bindHtmlEditors, renderHtmlEditorField } from './htmlEditor.js';
import { bindHelpTriggers, renderHelpButton } from './helpDialog.js';
import { renderCountBadge, renderPlacementBadge, renderStatusBadge } from './statusBadge.js';
import { bindAutoSlug } from './slugSync.js';
import {
  afterMasterFormSaved,
  canCreateInSection,
  closeMasterFormState,
  isMasterFormVisible,
  selectMasterRowState,
  toggleCreateMasterForm,
} from './masterFormState.js';
import {
  buildBackofficeUrl,
  DEFAULT_SORT_BY,
  DEFAULT_SORT_DIR,
  isModifiedNavigationClick,
  normalizeBasePath,
  parseBackofficeRoute,
  resolveEditorBackRoute,
  type BackofficeRoute,
  type SectionId,
} from './router.js';

type ColumnFilterDef =
  | { kind: 'text'; param?: string }
  | { kind: 'number'; param?: string; placeholderKey?: TranslationKey }
  | { kind: 'select'; param?: string; options: { value: string; labelKey: TranslationKey }[] };

interface ColumnDef {
  key: string;
  labelKey: TranslationKey;
  sortable?: boolean;
  primary?: boolean;
  filter?: ColumnFilterDef;
  render?: (row: ApiEntity) => string;
}

const locale = detectBrowserLocale();
const t = createTranslator(locale);
document.documentElement.lang = locale;
document.title = t('backoffice.title');

const NAV_ITEMS: {
  id: SectionId;
  labelKey: TranslationKey;
  tooltipKey: TranslationKey;
  ownerOnly?: boolean;
}[] = [
  { id: 'dashboard', labelKey: 'backoffice.nav.dashboard', tooltipKey: 'backoffice.navTooltip.dashboard' },
  { id: 'gallerists', labelKey: 'backoffice.nav.gallerists', tooltipKey: 'backoffice.navTooltip.gallerists' },
  { id: 'exhibitions', labelKey: 'backoffice.nav.exhibitions', tooltipKey: 'backoffice.navTooltip.exhibitions' },
  { id: 'galleries', labelKey: 'backoffice.nav.galleries', tooltipKey: 'backoffice.navTooltip.galleries' },
  { id: 'artists', labelKey: 'backoffice.nav.artists', tooltipKey: 'backoffice.navTooltip.artists' },
  { id: 'artworks', labelKey: 'backoffice.nav.artworks', tooltipKey: 'backoffice.navTooltip.artworks' },
  { id: 'frames', labelKey: 'backoffice.nav.frames', tooltipKey: 'backoffice.navTooltip.frames' },
  { id: 'pedestals', labelKey: 'backoffice.nav.pedestals', tooltipKey: 'backoffice.navTooltip.pedestals' },
  { id: 'decorations', labelKey: 'backoffice.nav.decorations', tooltipKey: 'backoffice.navTooltip.decorations' },
  { id: 'textures', labelKey: 'backoffice.nav.textures', tooltipKey: 'backoffice.navTooltip.textures' },
  { id: 'inquiries', labelKey: 'backoffice.nav.inquiries', tooltipKey: 'backoffice.navTooltip.inquiries' },
  { id: 'sales', labelKey: 'backoffice.nav.sales', tooltipKey: 'backoffice.navTooltip.sales' },
  { id: 'subscribers', labelKey: 'backoffice.nav.subscribers', tooltipKey: 'backoffice.navTooltip.subscribers' },
  { id: 'users', labelKey: 'backoffice.nav.users', tooltipKey: 'backoffice.navTooltip.users' },
  { id: 'emailTemplates', labelKey: 'backoffice.nav.emailTemplates', tooltipKey: 'backoffice.navTooltip.emailTemplates' },
  { id: 'settings', labelKey: 'backoffice.nav.settings', tooltipKey: 'backoffice.navTooltip.settings', ownerOnly: true },
];

const BASE_PATH = normalizeBasePath(
  (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL || '/backoffice/',
);
const root = document.querySelector<HTMLDivElement>('#backoffice-root')!;
const activityTracker = new ActivityTracker();
mountActivityBanner(activityTracker, document.body);
configureToastLabels({
  regionLabel: t('backoffice.toast.regionLabel'),
  closeLabel: t('common.close'),
});
activityTracker.subscribe((state) => {
  if ((state.kind === 'success' || state.kind === 'error') && state.message) {
    showToast({ variant: state.kind, message: state.message });
  }
});
initGlobalTooltips(document.body);
let isAuthenticated = false;
let activeRoute: BackofficeRoute = parseBackofficeRoute(
  window.location.pathname,
  window.location.search,
  BASE_PATH,
).route;
let activeEditor: PlacementEditor3D | null = null;
let activeDecorationPreview: DecorationPreviewViewer | null = null;
let pendingSalePrefill: SalePrefill | undefined = undefined;
let activeObserver: IntersectionObserver | null = null;
let activeDropzoneCleanup: (() => void) | null = null;
let activeImageEditorCleanup: (() => void) | null = null;
let activeFilterDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let adminEmail = '';
let adminRole: UserRole = 'owner';
let navigationToken = 0;
let sectionLoadingOverlay: SectionLoadingOverlay | null = null;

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
      if (session.user?.role === 'artist') {
        window.location.href = '/artist/';
        return;
      }
      isAuthenticated = true;
      adminEmail = session.email ?? session.user?.email ?? '';
      adminRole = session.user?.role ?? 'owner';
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
  void renderBackofficeAuthScreen(
    root,
    t,
    async (info) => {
      if (info.role === 'artist') {
        window.location.href = '/artist/';
        return;
      }
      isAuthenticated = true;
      adminEmail = info.email;
      adminRole = info.role;
      await renderShell();
    },
    errorMsg,
  );
}

async function renderShell(): Promise<void> {
  cleanupActiveSection();
  sectionLoadingOverlay?.destroy();
  sectionLoadingOverlay = null;

  const parsed = parseBackofficeRoute(window.location.pathname, window.location.search, BASE_PATH);
  if (!parsed.canonical) {
    syncUrl(parsed.route, 'replace');
  } else {
    activeRoute = parsed.route;
  }

  root.innerHTML = `
    <div class="bo-layout">
      <aside class="bo-sidebar">
        <div class="bo-sidebar-brand">
          <a class="bo-brand-link" href="https://peer2p.github.io/art-gallery/" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(t('common.appName'))}" title="${escapeHtml(t('common.appName'))}" data-tippy-placement="right">
            <img class="bo-brand-icon" src="${escapeHtml(`${BASE_PATH}/favicon.svg`)}" alt="" width="36" height="36" />
          </a>
          <div class="bo-sidebar-brand-text">
            <h1>${escapeHtml(t('backoffice.title'))}</h1>
            <p class="bo-user">${escapeHtml(adminEmail)}</p>
          </div>
        </div>
        <nav class="bo-nav" aria-label="${escapeHtml(t('backoffice.title'))}">
          ${NAV_ITEMS.filter((item) => !item.ownerOnly || adminRole === 'owner')
            .map((item) => {
              const isActive = item.id === activeRoute.section;
              const href = buildBackofficeUrl({ section: item.id, entityId: null, view: 'list' }, BASE_PATH);
              return `
            <a class="bo-nav-btn" href="${escapeHtml(href)}" data-section="${item.id}" data-active="${isActive}"${isActive ? ' aria-current="page"' : ''} title="${escapeHtml(t(item.tooltipKey))}" data-tippy-placement="right">
              ${renderEntityIcon(item.id, { size: 16 })}
              <span>${escapeHtml(t(item.labelKey))}</span>
            </a>
          `;
            })
            .join('')}
        </nav>
        <div class="bo-sidebar-footer">
          <a class="bo-nav-btn" href="${escapeHtml(getArtistPortalUrl(window.location))}" target="${ARTIST_PORTAL_WINDOW_NAME}" data-reusable-tab="${ARTIST_PORTAL_WINDOW_NAME}" title="${escapeHtml(t('backoffice.navTooltip.openArtistPortal'))}" data-tippy-placement="right">${renderIcon('user', { size: 16 })}<span>${escapeHtml(t('backoffice.openArtistPortal'))}</span></a>
          <a class="bo-nav-btn" href="${escapeHtml(getGalleryUrl(window.location))}" target="${GALLERY_WINDOW_NAME}" data-reusable-tab="${GALLERY_WINDOW_NAME}" title="${escapeHtml(t('backoffice.navTooltip.openGallery'))}" data-tippy-placement="right">${renderIcon('external-link', { size: 16 })}<span>${escapeHtml(t('backoffice.openGallery'))}</span></a>
          <button type="button" class="bo-nav-btn" data-logout title="${escapeHtml(t('backoffice.navTooltip.logout'))}" data-tippy-placement="right">${renderIcon('log-out', { size: 16 })}<span>${escapeHtml(t('backoffice.logout'))}</span></button>
        </div>
      </aside>
      <main class="bo-main">
        <div id="bo-onboarding-host"></div>
        <div id="bo-main-content"></div>
      </main>
    </div>
  `;

  const mainShell = root.querySelector<HTMLElement>('.bo-main');
  const mainContent = root.querySelector<HTMLElement>('#bo-main-content');
  if (mainShell) {
    sectionLoadingOverlay = createSectionLoadingOverlay(mainShell, mainContent);
  }

  const onboardingHost = root.querySelector<HTMLElement>('#bo-onboarding-host');
  if (onboardingHost) {
    mountOnboardingBanner(onboardingHost, t, adminRole, (section) => {
      void navigate({ section, entityId: null, view: 'list' }, 'push');
    });
  }

  root.querySelectorAll<HTMLAnchorElement>('a[data-section]').forEach((link) => {
    link.addEventListener('click', (e) => {
      if (isModifiedNavigationClick(e)) return;
      e.preventDefault();
      const section = link.dataset.section as SectionId;
      void navigate({ section, entityId: null, view: 'list' }, 'push');
    });
  });

  root.querySelectorAll<HTMLAnchorElement>('a[data-reusable-tab]').forEach((link) => {
    link.addEventListener('click', (e) => {
      if (isModifiedNavigationClick(e)) return;
      const targetName = link.dataset.reusableTab;
      if (!targetName) return;
      e.preventDefault();
      const win = window.open(link.href, targetName);
      win?.focus();
    });
  });

  root.querySelector('[data-logout]')?.addEventListener('click', async () => {
    await api.logout();
    isAuthenticated = false;
    cleanupActiveSection();
    sectionLoadingOverlay?.destroy();
    sectionLoadingOverlay = null;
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
  activeDropzoneCleanup?.();
  activeDropzoneCleanup = null;
  activeImageEditorCleanup?.();
  activeImageEditorCleanup = null;
  if (activeFilterDebounceTimer !== null) {
    clearTimeout(activeFilterDebounceTimer);
    activeFilterDebounceTimer = null;
  }
}

async function mountSection(main: HTMLElement, route: BackofficeRoute, token: number): Promise<void> {
  cleanupActiveSection();
  const { section } = route;
  sectionLoadingOverlay?.show(t('common.loading'));

  try {
    if (section === 'dashboard') {
      await mountDashboardPanel(main, t, locale, (sec) => {
        navigate({ section: sec, entityId: null, view: 'list' });
      });
      return;
    }
    if (section === 'users') {
      await mountUsersPanel(main, t, adminRole);
      return;
    }
    if (section === 'emailTemplates') {
      await mountEmailTemplatesPanel(main, t, locale);
      return;
    }
    if (section === 'settings') {
      await mountSettingsPanel(main, t, locale);
      return;
    }
    if (section === 'sales') {
      const prefill = pendingSalePrefill;
      pendingSalePrefill = undefined;
      await mountSalesPanel(main, t, locale, prefill);
      return;
    }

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
        skyboxPresets: [] as SkyboxPresetItem[],
        wallTexturePresets: [] as WallTexturePresetItem[],
        floorTexturePresets: [] as FloorTexturePresetItem[],
        materialTexturePresets: [] as MaterialTexturePresetItem[],
      };

      const rerenderGallerist = () => {
        activeDropzoneCleanup?.();
        activeDropzoneCleanup = null;
        main.innerHTML = `<div class="bo-grid">${renderMasterForm('gallerists', gallerist, emptyRefs)}</div>`;
        const form = main.querySelector<HTMLFormElement>('[data-master-form]');
        bindColorControls(main);
        decorateFormLabelsWithPropertyIcons(main);
        enhanceFormAccessibility(main);
        bindConditionalFieldGroups(main);
        activeDropzoneCleanup = bindFileDropzones(main, t);
        bindHtmlEditors(main, t);
        bindHelpTriggers(main, t);
        form?.addEventListener('submit', async (event) => {
          event.preventDefault();
          const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]');
          if (submitBtn?.disabled) return;
          const restoreBtn = setButtonBusy(submitBtn, t('backoffice.status.saving'));
          try {
            const saved = await activityTracker.track(
              t('backoffice.status.saving'),
              async () => {
                const data = await buildFormPayload('gallerists', new FormData(form), gallerist);
                return api.saveGallerist(data);
              },
              {
                successMessage: t('backoffice.status.saved'),
                formatError: (err) => t('backoffice.status.actionError', { details: String(err) }),
              },
            );
            gallerist = saved;
            rerenderGallerist();
            scrollToTopFast();
          } catch {
            restoreBtn();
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
      skyboxPresets,
      wallTexturePresets,
      floorTexturePresets,
      materialTexturePresets,
    ] = await activityTracker.track(t('backoffice.status.loading'), () =>
      Promise.all([
        controller.loadInitial(),
        section === 'exhibitions' ? api.listAll('galleries') : Promise.resolve([]),
        section === 'artworks' || section === 'exhibitions' ? api.listAll('artists') : Promise.resolve([]),
        section === 'artworks' || section === 'exhibitions' ? api.listAll('frames') : Promise.resolve([]),
        section === 'artworks' || section === 'exhibitions' ? api.listAll('pedestals') : Promise.resolve([]),
        section === 'exhibitions' ? api.listAll('artworks') : Promise.resolve([]),
        section === 'galleries' || section === 'exhibitions' ? api.listAll('decorations') : Promise.resolve([]),
        section === 'galleries' || section === 'frames' || section === 'decorations' ? api.listAll('textures') : Promise.resolve([]),
        section === 'galleries' ? api.listSkyboxPresets().catch(() => [] as SkyboxPresetItem[]) : Promise.resolve([] as SkyboxPresetItem[]),
        section === 'galleries' || section === 'textures' ? api.listWallTexturePresets().catch(() => [] as WallTexturePresetItem[]) : Promise.resolve([] as WallTexturePresetItem[]),
        section === 'galleries' || section === 'textures' ? api.listFloorTexturePresets().catch(() => [] as FloorTexturePresetItem[]) : Promise.resolve([] as FloorTexturePresetItem[]),
        section === 'galleries' || section === 'frames' || section === 'decorations' || section === 'textures'
          ? api.listMaterialTexturePresets().catch(() => [] as MaterialTexturePresetItem[])
          : Promise.resolve([] as MaterialTexturePresetItem[]),
      ]),
    );

    if (token !== navigationToken) return;

    const refs = { galleriesList, artistsList, framesList, pedestalsList, artworksList, decorationsList, texturesList, skyboxPresets, wallTexturePresets, floorTexturePresets, materialTexturePresets };

    const openExhibitionEditor = (ex: ApiEntity, gallery: ApiEntity, options?: { returnToForm?: boolean }) => {
      const returnToForm = Boolean(options?.returnToForm);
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
        () => void navigate(resolveEditorBackRoute('exhibitions', ex.id, returnToForm), 'push'),
        { returnToForm },
      );
      void activeEditor.mount();
    };

    const openGalleryEditor = (gallery: ApiEntity, options?: { returnToForm?: boolean }) => {
      const returnToForm = Boolean(options?.returnToForm);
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
        () => void navigate(resolveEditorBackRoute('galleries', gallery.id, returnToForm), 'push'),
        { returnToForm },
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
        openExhibitionEditor(ex, gallery, { returnToForm: Boolean(route.returnToForm) });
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
        openGalleryEditor(gallery, { returnToForm: Boolean(route.returnToForm) });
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

    let isCreateFormOpen = false;

    const focusMasterFormFirstControl = () => {
      const firstControl = main.querySelector<HTMLElement>(
        '[data-master-form] input:not([type="hidden"]):not([disabled]), [data-master-form] select:not([disabled]), [data-master-form] textarea:not([disabled])',
      );
      firstControl?.focus();
    };

    const rerender = () => {
      activeObserver?.disconnect();
      activeObserver = null;
      activeDecorationPreview?.dispose();
      activeDecorationPreview = null;
      activeDropzoneCleanup?.();
      activeDropzoneCleanup = null;
      activeImageEditorCleanup?.();
      activeImageEditorCleanup = null;

      const selected = controller.selectedItem;
      const showMasterForm = isMasterFormVisible(section, {
        isCreateOpen: isCreateFormOpen,
        selectedId: selected?.id ?? null,
      });
      const formHtml = showMasterForm ? renderMasterForm(section, selected, refs) : '';
      const detailPreviewHtml =
        showMasterForm && section === 'artworks' && selected
          ? renderArtworkPreviewCard(selected, refs)
          : showMasterForm && section === 'decorations' && selected
            ? renderDecorationPreviewCard(selected)
            : showMasterForm && section === 'textures' && selected
              ? renderTexturePreviewCard(selected, t, locale)
              : '';
      const columns = getColumnsForSection(section);
      const listHtml = renderPaginatedTable(section, controller, columns, refs, {
        showMasterForm,
        isCreateFormOpen,
      });

      main.innerHTML = `
        <div class="bo-grid">
          ${
            formHtml
              ? `<div id="bo-master-form-region" class="${detailPreviewHtml ? 'bo-master-detail' : ''}">
                  ${formHtml}
                  ${detailPreviewHtml}
                </div>`
              : ''
          }
          ${showMasterForm && section === 'exhibitions' && selected ? '<div data-exhibition-calls-host></div>' : ''}
          ${listHtml}
        </div>
      `;

      if (section === 'exhibitions' && selected) {
        const callsHost = main.querySelector<HTMLElement>('[data-exhibition-calls-host]');
        if (callsHost) {
          void mountExhibitionCallsPanel(callsHost, selected.id, t);
        }
      }

      if (section === 'inquiries' && selected) {
        main.querySelector<HTMLButtonElement>('[data-record-sale-from-inquiry]')?.addEventListener('click', () => {
          pendingSalePrefill = {
            inquiryId: String(selected.id),
            exhibitionId: selected.exhibitionId ? String(selected.exhibitionId) : null,
            artworkId: selected.artworkId ? String(selected.artworkId) : undefined,
            buyerName: String(selected.visitorName ?? ''),
            buyerEmail: String(selected.visitorEmail ?? ''),
            grossAmountCents:
              typeof selected.offeredPriceCents === 'number' ? selected.offeredPriceCents : null,
          };
          navigate({ section: 'sales', entityId: null, view: 'list' });
        });
      }

      if (section === 'artists' && selected) {
        main.querySelector<HTMLButtonElement>('[data-invite-artist-btn]')?.addEventListener('click', async (ev) => {
          const btn = ev.currentTarget as HTMLButtonElement;
          const restore = setButtonBusy(btn, t('backoffice.status.saving'));
          try {
            const res = await api.inviteArtistById(selected.id);
            alert(t('backoffice.users.inviteSent', { email: String(res.user.email ?? selected.email ?? '') }));
          } catch (err) {
            alert(t('backoffice.status.actionError', { details: String(err) }));
          } finally {
            restore();
          }
        });
      }

      if (section === 'artworks' && selected && selected.kind === 'painting' && typeof selected.primaryAssetUrl === 'string' && selected.primaryAssetUrl) {
        const previewMedia = main.querySelector<HTMLElement>('[data-preview-media-static]');
        const editorHost = main.querySelector<HTMLElement>('[data-image-editor-host]');
        const toggleBtn = main.querySelector<HTMLButtonElement>('[data-toggle-image-editor]');
        const assetUrl = selected.primaryAssetUrl;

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
            imageUrl: assetUrl,
            artworkTitle: String(selected.title ?? ''),
            artworkWidthCm: Number(selected.widthCm ?? 100),
            t,
            onCancel: closeEditor,
            onSave: async (result) => {
              await activityTracker.track(
                t('backoffice.artworks.imageEditorSaving'),
                async () => {
                  const uploaded = await api.uploadAsset(result.file, 'image');
                  const patchPayload: Record<string, unknown> = { primaryAssetId: uploaded.id };
                  if (result.updatedHeightCm !== null) {
                    patchPayload.heightCm = result.updatedHeightCm;
                  }
                  const updated = await api.update('artworks', selected.id, patchPayload);
                  await controller.loadInitial();
                  controller.selectRow(updated.id, updated);
                },
                {
                  successMessage: t('backoffice.artworks.imageEditorSaved'),
                  formatError: (err) => t('backoffice.status.actionError', { details: String(err) }),
                },
              );
              rerender();
            },
          });
        });
      }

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

      if (section === 'artworks' || section === 'decorations' || section === 'galleries') {
        const contextKind: MeshEditorContextKind =
          section === 'artworks' ? 'sculpture' : section === 'decorations' ? 'decoration' : 'gallery';
        const fileInputName = section === 'artworks' ? 'assetFile' : 'modelFile';
        const nameInputName = section === 'artworks' ? 'title' : 'name';
        const actionsContainer = main.querySelector<HTMLElement>(`[data-mesh-editor-actions="${contextKind}"]`);
        const fileInput = main.querySelector<HTMLInputElement>(`input[name="${fileInputName}"]`);

        const getServerAssetUrl = (): string | null => {
          if (!selected) return null;
          if (section === 'artworks') {
            if (selected.kind !== 'sculpture') return null;
            if (typeof selected.primaryAssetUrl === 'string' && selected.primaryAssetUrl) {
              return selected.primaryAssetUrl;
            }
            if (selected.primaryAssetId) {
              return `/api/assets/${String(selected.primaryAssetId)}/file`;
            }
            return null;
          }
          if (selected.modelAssetId) {
            return `/api/assets/${String(selected.modelAssetId)}/file`;
          }
          return null;
        };

        const hasExistingModel = (): boolean => Boolean(fileInput?.files?.[0] || getServerAssetUrl());

        const syncActions = () => {
          syncMeshEditorActionButtons(actionsContainer, hasExistingModel(), t);
        };

        fileInput?.addEventListener('change', syncActions);

        const launchMeshEditor = (requestedMode: MeshEditorMode) => {
          const nameInput = main.querySelector<HTMLInputElement>(`input[name="${nameInputName}"]`);
          const entityName =
            nameInput?.value.trim() || String(selected?.[nameInputName] ?? '').trim() || undefined;
          const stagedFile = requestedMode === 'edit' ? (fileInput?.files?.[0] ?? null) : null;
          const serverUrl = requestedMode === 'edit' && !stagedFile ? getServerAssetUrl() : null;
          const effectiveMode: MeshEditorMode =
            requestedMode === 'edit' && (stagedFile || serverUrl) ? 'edit' : 'create';

          openMeshEditorOverlay({
            contextKind,
            mode: effectiveMode,
            entityName,
            sourceFile: stagedFile,
            sourceUrl: serverUrl,
            t,
            onSave: async (file) => {
              if (selected) {
                await activityTracker.track(
                  t('backoffice.meshEditor.saving'),
                  async () => {
                    const uploaded = await api.uploadAsset(file, 'model_gltf');
                    const patch: Record<string, unknown> =
                      section === 'artworks'
                        ? { primaryAssetId: uploaded.id }
                        : section === 'decorations'
                          ? { type: 'gltf', modelAssetId: uploaded.id }
                          : { modelType: 'gltf', modelAssetId: uploaded.id };
                    const updated = await api.update(section, selected.id, patch);
                    Object.assign(selected, updated);
                    const idx = controller.items.findIndex((item) => item.id === selected.id);
                    if (idx !== -1) {
                      controller.items[idx] = { ...controller.items[idx], ...updated };
                    }
                    if (fileInput) {
                      fileInput.value = '';
                      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
                    }
                    if (section === 'decorations') {
                      const previewCanvas = main.querySelector<HTMLCanvasElement>('[data-decoration-preview-canvas]');
                      if (previewCanvas) {
                        activeDecorationPreview?.dispose();
                        activeDecorationPreview = null;
                        const spec: DecorationSpec = {
                          id: selected.id,
                          name: String(selected.name ?? ''),
                          type: 'gltf',
                          proceduralKind: null,
                          modelAssetUrl: `/api/assets/${uploaded.id}/file`,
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
                    syncActions();
                  },
                  {
                    successMessage: t('backoffice.meshEditor.savedPersisted'),
                    formatError: (err) => t('backoffice.meshEditor.saveError', { details: String(err) }),
                  },
                );
                return;
              }

              if (fileInput) {
                assignFileToDropzoneInput(fileInput, file);
              }
              syncActions();
              showToast({
                variant: 'success',
                message: t('backoffice.meshEditor.savedStaged', { filename: file.name }),
              });
            },
          });
        };

        actionsContainer?.querySelectorAll<HTMLButtonElement>('[data-mesh-editor-open]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const mode = btn.dataset.meshEditorOpen === 'edit' ? 'edit' : 'create';
            launchMeshEditor(mode);
          });
        });

        main.querySelectorAll<HTMLButtonElement>('[data-preview-open-mesh-editor]').forEach((btn) => {
          btn.addEventListener('click', () => {
            launchMeshEditor(hasExistingModel() ? 'edit' : 'create');
          });
        });

        // Dedicated Mesh Editor slot for 3D .glb/.gltf skybox models on the galleries form
        if (section === 'galleries') {
          const skyboxActions = main.querySelector<HTMLElement>('[data-mesh-editor-actions="skybox"]');
          const skyboxInput = main.querySelector<HTMLInputElement>('input[name="skyboxFile"]');
          const skyboxPresetSelect = main.querySelector<HTMLSelectElement>('select[name="skyboxPreset"]');

          const getSkyboxServerModelUrl = (): string | null => {
            const procCfg = (selected?.proceduralConfig ?? {}) as Record<string, unknown>;
            if (procCfg.skyboxAssetId && procCfg.skyboxAssetKind === 'gltf') {
              return `/api/assets/${String(procCfg.skyboxAssetId)}/file`;
            }
            const presetVal = skyboxPresetSelect?.value || String(procCfg.skyboxPreset ?? 'none');
            if (presetVal && presetVal !== 'none' && isSkyboxModelFilename(presetVal)) {
              return `/api/assets/skybox-presets/${encodeURIComponent(presetVal)}`;
            }
            return null;
          };

          const getStagedSkyboxModelFile = (): File | null => {
            const f = skyboxInput?.files?.[0] ?? null;
            return f && isSkyboxModelFilename(f.name) ? f : null;
          };

          const hasExistingSkyboxModel = (): boolean =>
            Boolean(getStagedSkyboxModelFile() || getSkyboxServerModelUrl());

          const syncSkyboxActions = () => {
            syncMeshEditorActionButtons(skyboxActions, hasExistingSkyboxModel(), t);
          };

          skyboxInput?.addEventListener('change', syncSkyboxActions);
          skyboxPresetSelect?.addEventListener('change', syncSkyboxActions);

          const launchSkyboxMeshEditor = (requestedMode: MeshEditorMode) => {
            const nameInput = main.querySelector<HTMLInputElement>('input[name="name"]');
            const entityName =
              nameInput?.value.trim() || String(selected?.name ?? '').trim() || undefined;
            const stagedFile = requestedMode === 'edit' ? getStagedSkyboxModelFile() : null;
            const serverUrl = requestedMode === 'edit' && !stagedFile ? getSkyboxServerModelUrl() : null;
            const effectiveMode: MeshEditorMode =
              requestedMode === 'edit' && (stagedFile || serverUrl) ? 'edit' : 'create';

            openMeshEditorOverlay({
              contextKind: 'skybox',
              mode: effectiveMode,
              entityName,
              sourceFile: stagedFile,
              sourceUrl: serverUrl,
              t,
              onSave: async (file) => {
                if (selected) {
                  await activityTracker.track(
                    t('backoffice.meshEditor.saving'),
                    async () => {
                      const uploaded = await api.uploadAsset(file, 'model_gltf');
                      const existingProc = (selected.proceduralConfig ?? {}) as Record<string, unknown>;
                      const updated = await api.update('galleries', selected.id, {
                        proceduralConfig: {
                          ...existingProc,
                          skyboxAssetId: uploaded.id,
                          skyboxAssetKind: 'gltf',
                        },
                      });
                      Object.assign(selected, updated);
                      const idx = controller.items.findIndex((item) => item.id === selected.id);
                      if (idx !== -1) {
                        controller.items[idx] = { ...controller.items[idx], ...updated };
                      }
                      if (skyboxInput) {
                        skyboxInput.value = '';
                        skyboxInput.dispatchEvent(new Event('change', { bubbles: true }));
                      }
                      syncSkyboxActions();
                    },
                    {
                      successMessage: t('backoffice.meshEditor.savedPersisted'),
                      formatError: (err) => t('backoffice.meshEditor.saveError', { details: String(err) }),
                    },
                  );
                  return;
                }

                if (skyboxInput) {
                  assignFileToDropzoneInput(skyboxInput, file);
                }
                syncSkyboxActions();
                showToast({
                  variant: 'success',
                  message: t('backoffice.meshEditor.savedStaged', { filename: file.name }),
                });
              },
            });
          };

          skyboxActions?.querySelectorAll<HTMLButtonElement>('[data-mesh-editor-open]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const mode = btn.dataset.meshEditorOpen === 'edit' ? 'edit' : 'create';
              launchSkyboxMeshEditor(mode);
            });
          });
        }
      }

      const handleCloseForm = () => {
        const next = closeMasterFormState();
        isCreateFormOpen = next.isCreateOpen;
        if (controller.selectedId !== null) {
          controller.selectRow(null);
          syncUrl(buildCurrentListRoute(null), 'push');
        }
        rerender();
      };

      const handleToggleCreateForm = () => {
        const prevSelectedId = controller.selectedId;
        const next = toggleCreateMasterForm(section, {
          isCreateOpen: isCreateFormOpen,
          selectedId: controller.selectedItem?.id ?? null,
        });
        isCreateFormOpen = next.isCreateOpen;
        if (prevSelectedId !== null) {
          controller.selectRow(null);
          syncUrl(buildCurrentListRoute(null), 'push');
        }
        rerender();
        if (isCreateFormOpen) {
          scrollToTopFast();
          focusMasterFormFirstControl();
        }
      };

      const handleSelectRow = (id: string | null) => {
        const next = selectMasterRowState(id);
        isCreateFormOpen = next.isCreateOpen;
        controller.selectRow(next.selectedId);
        syncUrl(buildCurrentListRoute(next.selectedId), 'push');
        rerender();
        scrollToTopFast();
      };

      const handleAfterFormSaved = (
        updatedId: string | null,
        options?: { savedEntity?: ApiEntity; openEditorAfterSave?: boolean },
      ) => {
        if (options?.openEditorAfterSave && options.savedEntity) {
          if (section === 'galleries') {
            isCreateFormOpen = false;
            syncUrl(buildCurrentListRoute(options.savedEntity.id), 'replace');
            syncUrl(
              { section: 'galleries', entityId: options.savedEntity.id, view: 'editor3d', returnToForm: true },
              'push',
            );
            openGalleryEditor(options.savedEntity, { returnToForm: true });
            return;
          }
          if (section === 'exhibitions') {
            const gallery = refs.galleriesList.find((g) => g.id === options.savedEntity?.galleryId) ?? null;
            if (gallery) {
              isCreateFormOpen = false;
              syncUrl(buildCurrentListRoute(options.savedEntity.id), 'replace');
              syncUrl(
                { section: 'exhibitions', entityId: options.savedEntity.id, view: 'editor3d', returnToForm: true },
                'push',
              );
              openExhibitionEditor(options.savedEntity, gallery, { returnToForm: true });
              return;
            }
          }
        }
        const next = afterMasterFormSaved(updatedId);
        isCreateFormOpen = next.isCreateOpen;
        rerender();
      };

      bindMasterFormEvents(main, section, controller, refs, handleCloseForm, handleAfterFormSaved);
      bindTableEvents(
        main,
        section,
        controller,
        refs,
        buildCurrentListRoute,
        openExhibitionEditor,
        openGalleryEditor,
        handleToggleCreateForm,
        handleSelectRow,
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
  } finally {
    if (token === navigationToken) {
      sectionLoadingOverlay?.hide();
    }
  }
}

function getColumnsForSection(section: SectionId): ColumnDef[] {
  switch (section) {
    case 'galleries':
      return [
        { key: 'name', labelKey: 'columns.name', sortable: true, primary: true, filter: { kind: 'text' } },
        { key: 'slug', labelKey: 'columns.slug', sortable: true, filter: { kind: 'text' } },
        {
          key: 'modelType',
          labelKey: 'columns.modelType',
          sortable: true,
          filter: {
            kind: 'select',
            options: [
              { value: 'procedural', labelKey: 'galleryModelType.procedural' },
              { value: 'gltf', labelKey: 'galleryModelType.gltf' },
            ],
          },
          render: (row) => escapeHtml(t(`galleryModelType.${String(row.modelType)}` as TranslationKey)),
        },
      ];
    case 'frames':
      return [
        { key: 'name', labelKey: 'columns.name', sortable: true, primary: true, filter: { kind: 'text' } },
        {
          key: 'profileShape',
          labelKey: 'columns.profileShape',
          sortable: true,
          filter: {
            kind: 'select',
            options: [
              { value: 'beveled', labelKey: 'backoffice.frames.shapeBeveled' },
              { value: 'shadow_gap', labelKey: 'backoffice.frames.shapeShadowGap' },
              { value: 'flat', labelKey: 'backoffice.frames.shapeFlat' },
              { value: 'ornate', labelKey: 'backoffice.frames.shapeOrnate' },
            ],
          },
          render: (row) => {
            const map: Record<string, TranslationKey> = {
              beveled: 'backoffice.frames.shapeBeveled',
              shadow_gap: 'backoffice.frames.shapeShadowGap',
              flat: 'backoffice.frames.shapeFlat',
              ornate: 'backoffice.frames.shapeOrnate',
            };
            const key = map[String(row.profileShape ?? '')];
            return escapeHtml(key ? t(key) : String(row.profileShape ?? t('common.none')));
          },
        },
        { key: 'profileWidthCm', labelKey: 'columns.profileWidthCm', sortable: true, filter: { kind: 'number' } },
        { key: 'matboardWidthCm', labelKey: 'columns.matboardWidthCm', sortable: true, filter: { kind: 'number' } },
      ];
    case 'pedestals':
      return [
        { key: 'name', labelKey: 'columns.name', sortable: true, primary: true, filter: { kind: 'text' } },
        {
          key: 'shape',
          labelKey: 'columns.shape',
          sortable: true,
          filter: {
            kind: 'select',
            options: [
              { value: 'box', labelKey: 'backoffice.pedestals.shapeBox' },
              { value: 'cylinder', labelKey: 'backoffice.pedestals.shapeCylinder' },
            ],
          },
          render: (row) => {
            const key: TranslationKey | undefined =
              row.shape === 'box'
                ? 'backoffice.pedestals.shapeBox'
                : row.shape === 'cylinder'
                  ? 'backoffice.pedestals.shapeCylinder'
                  : undefined;
            return escapeHtml(key ? t(key) : String(row.shape ?? t('common.none')));
          },
        },
        { key: 'widthCm', labelKey: 'columns.widthCm', sortable: true, filter: { kind: 'number' } },
        { key: 'heightCm', labelKey: 'columns.heightCm', sortable: true, filter: { kind: 'number' } },
      ];
    case 'decorations':
      return [
        { key: 'name', labelKey: 'columns.name', sortable: true, primary: true, filter: { kind: 'text' } },
        {
          key: 'type',
          labelKey: 'columns.type',
          sortable: true,
          filter: {
            kind: 'select',
            options: [
              { value: 'gltf', labelKey: 'backoffice.decorations.typeGltf' },
              { value: 'procedural', labelKey: 'backoffice.decorations.typeProcedural' },
              { value: 'decal', labelKey: 'backoffice.decorations.typeDecal' },
            ],
          },
          render: (row) => {
            const map: Record<string, TranslationKey> = {
              gltf: 'backoffice.decorations.typeGltf',
              procedural: 'backoffice.decorations.typeProcedural',
              decal: 'backoffice.decorations.typeDecal',
            };
            const key = map[String(row.type ?? '')];
            return escapeHtml(key ? t(key) : String(row.type ?? t('common.none')));
          },
        },
        { key: 'scale', labelKey: 'columns.scale', sortable: true, filter: { kind: 'number' } },
        { key: 'alignX', labelKey: 'columns.alignX', sortable: true, filter: { kind: 'number' } },
        { key: 'alignZ', labelKey: 'columns.alignZ', sortable: true, filter: { kind: 'number' } },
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
          primary: true,
          filter: { kind: 'text' },
          render: (row) => renderPrimaryCell(getTextureDisplayName(row)),
        },
        {
          key: 'originalFilename',
          labelKey: 'columns.filename',
          sortable: true,
          filter: { kind: 'text' },
          render: (row) => {
            const fname = String(row.originalFilename ?? '');
            return `<span class="bo-filename-ellipsis" title="${escapeHtml(fname)}">${escapeHtml(fname)}</span>`;
          },
        },
        {
          key: 'sizeBytes',
          labelKey: 'columns.sizeBytes',
          sortable: true,
          filter: { kind: 'number', placeholderKey: 'backoffice.filters.minKbPlaceholder' },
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
        { key: 'title', labelKey: 'columns.title', sortable: true, primary: true },
        { key: 'ownerName', labelKey: 'backoffice.gallerists.ownerName', sortable: false },
        {
          key: 'isActive',
          labelKey: 'backoffice.gallerists.isActive',
          sortable: true,
          render: (row) => renderStatusBadge('active', row.isActive, t),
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
        { key: 'name', labelKey: 'columns.name', sortable: true, primary: true, filter: { kind: 'text' } },
        { key: 'slug', labelKey: 'columns.slug', sortable: true, filter: { kind: 'text' } },
        { key: 'location', labelKey: 'columns.location', sortable: true, filter: { kind: 'text' } },
      ];
    case 'artworks':
      return [
        {
          key: 'preview',
          labelKey: 'columns.preview',
          sortable: false,
          render: (row) => {
            const url = typeof row.primaryAssetUrl === 'string' ? row.primaryAssetUrl : '';
            const badge = renderArtworkThumbBadge(row.kind, t);
            if (badge) {
              return badge;
            }
            return url
              ? `<img class="bo-thumb" src="${escapeHtml(url)}" alt="${escapeHtml(String(row.title ?? ''))}" loading="lazy" />`
              : `<span class="bo-muted">${escapeHtml(t('common.none'))}</span>`;
          },
        },
        { key: 'workNumber', labelKey: 'columns.workNumber', sortable: true, filter: { kind: 'text' } },
        { key: 'title', labelKey: 'columns.title', sortable: true, primary: true, filter: { kind: 'text' } },
        { key: 'year', labelKey: 'columns.year', sortable: true, filter: { kind: 'text' } },
        {
          key: 'placed',
          labelKey: 'columns.placed',
          sortable: false,
          filter: {
            kind: 'select',
            options: [
              { value: 'placed', labelKey: 'backoffice.filters.placed' },
              { value: 'unplaced', labelKey: 'backoffice.filters.unplaced' },
            ],
          },
          render: (row) => renderPlacementBadge(Number(row.placementCount ?? 0), t),
        },
        {
          key: 'kind',
          labelKey: 'columns.kind',
          sortable: true,
          filter: {
            kind: 'select',
            options: [
              { value: 'painting', labelKey: 'artworkKind.painting' },
              { value: 'sculpture', labelKey: 'artworkKind.sculpture' },
              { value: 'video', labelKey: 'artworkKind.video' },
            ],
          },
          render: (row) => escapeHtml(t(`artworkKind.${String(row.kind)}` as TranslationKey)),
        },
        { key: 'medium', labelKey: 'columns.medium', sortable: true, filter: { kind: 'text' } },
        { key: 'editionSize', labelKey: 'columns.editionSize', sortable: true, filter: { kind: 'number' } },
        { key: 'widthCm', labelKey: 'columns.widthCm', sortable: true, filter: { kind: 'number' } },
        { key: 'heightCm', labelKey: 'columns.heightCm', sortable: true, filter: { kind: 'number' } },
        {
          key: 'saleStatus',
          labelKey: 'columns.saleStatus',
          sortable: true,
          filter: {
            kind: 'select',
            options: [
              { value: 'for_sale', labelKey: 'saleStatus.for_sale' },
              { value: 'not_for_sale', labelKey: 'saleStatus.not_for_sale' },
              { value: 'reserved', labelKey: 'saleStatus.reserved' },
              { value: 'sold', labelKey: 'saleStatus.sold' },
            ],
          },
          render: (row) => renderStatusBadge('sale', row.saleStatus, t),
        },
      ];
    case 'exhibitions':
      return [
        { key: 'title', labelKey: 'columns.title', sortable: true, primary: true, filter: { kind: 'text' } },
        {
          key: 'slug',
          labelKey: 'columns.slug',
          sortable: true,
          filter: { kind: 'text' },
          render: (row) => `<code>/${escapeHtml(String(row.slug ?? ''))}</code>`,
        },
        {
          key: 'status',
          labelKey: 'columns.status',
          sortable: true,
          filter: {
            kind: 'select',
            options: [
              { value: 'published', labelKey: 'exhibitionStatus.published' },
              { value: 'draft', labelKey: 'exhibitionStatus.draft' },
              { value: 'scheduled', labelKey: 'exhibitionStatus.scheduled' },
              { value: 'archived', labelKey: 'exhibitionStatus.archived' },
            ],
          },
          render: (row) => renderStatusBadge('exhibition', row.status, t),
        },
      ];
    case 'inquiries':
      return [
        { key: 'visitorName', labelKey: 'columns.visitorName', sortable: true, primary: true, filter: { kind: 'text' } },
        { key: 'visitorEmail', labelKey: 'columns.visitorEmail', sortable: true, filter: { kind: 'text' } },
        {
          key: 'type',
          labelKey: 'columns.type',
          sortable: true,
          filter: {
            kind: 'select',
            options: [
              { value: 'purchase', labelKey: 'inquiryType.purchase' },
              { value: 'info', labelKey: 'inquiryType.info' },
              { value: 'viewing', labelKey: 'inquiryType.viewing' },
            ],
          },
          render: (row) => escapeHtml(t(`inquiryType.${String(row.type)}` as TranslationKey)),
        },
        {
          key: 'status',
          labelKey: 'columns.status',
          sortable: true,
          filter: {
            kind: 'select',
            options: [
              { value: 'new', labelKey: 'inquiryStatus.new' },
              { value: 'contacted', labelKey: 'inquiryStatus.contacted' },
              { value: 'replied', labelKey: 'inquiryStatus.replied' },
              { value: 'reserved', labelKey: 'inquiryStatus.reserved' },
              { value: 'won', labelKey: 'inquiryStatus.won' },
              { value: 'lost', labelKey: 'inquiryStatus.lost' },
              { value: 'closed', labelKey: 'inquiryStatus.closed' },
              { value: 'spam', labelKey: 'inquiryStatus.spam' },
            ],
          },
          render: (row) => renderStatusBadge('inquiry', row.status, t),
        },
        { key: 'message', labelKey: 'columns.message', sortable: false, filter: { kind: 'text' } },
      ];
    case 'subscribers':
      return [
        { key: 'email', labelKey: 'columns.email', sortable: true, primary: true, filter: { kind: 'text' } },
        { key: 'name', labelKey: 'columns.name', sortable: true, filter: { kind: 'text' } },
        {
          key: 'status',
          labelKey: 'columns.status',
          sortable: true,
          filter: {
            kind: 'select',
            options: [
              { value: 'confirmed', labelKey: 'subscriberStatus.confirmed' },
              { value: 'pending', labelKey: 'subscriberStatus.pending' },
              { value: 'unsubscribed', labelKey: 'subscriberStatus.unsubscribed' },
            ],
          },
          render: (row) => renderStatusBadge('subscriber', row.status, t),
        },
      ];
    default:
      return [];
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

  const canEditImage = artwork.kind === 'painting' && Boolean(assetUrl);
  const canEditSculpture = artwork.kind === 'sculpture';
  const previewPlaceholder = renderArtworkPreviewPlaceholder(artwork.kind, t);

  return `
    <aside class="bo-card bo-preview-card">
      <div class="bo-card-header">
        <h2 class="bo-heading-icon">${renderEntityIcon('artworks', { size: 18 })} ${escapeHtml(t('backoffice.artworks.previewTitle'))}</h2>
        ${
          canEditImage
            ? `<button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-toggle-image-editor aria-label="${escapeHtml(t('backoffice.artworks.imageEditorToggle'))}" title="${escapeHtml(t('backoffice.artworks.imageEditorToggle'))}">${renderIcon('crop', { size: 15 })}</button>`
            : canEditSculpture
              ? `<button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-preview-open-mesh-editor="sculpture" aria-label="${escapeHtml(t('backoffice.meshEditor.editAction'))}" title="${escapeHtml(t('backoffice.meshEditor.editAction'))}">${renderIcon('shapes', { size: 15 })}</button>`
              : ''
        }
      </div>
      <div class="bo-preview-media" data-preview-media-static>
        ${
          previewPlaceholder
            ? previewPlaceholder
            : assetUrl
              ? `<img src="${escapeHtml(assetUrl)}" alt="${escapeHtml(String(artwork.title ?? ''))}" />`
              : `<div class="bo-preview-placeholder">${escapeHtml(t('backoffice.artworks.previewNoImage'))}</div>`
        }
      </div>
      ${canEditImage ? '<div data-image-editor-host hidden></div>' : ''}
      <h3>${escapeHtml(String(artwork.title ?? ''))}</h3>
      <dl class="bo-preview-meta">
        <div><dt class="bo-dt-icon">${renderPropertyIcon('workNumber')} ${escapeHtml(t('backoffice.artworks.workNumber'))}</dt><dd>${escapeHtml(String(artwork.workNumber || t('common.none')))}</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('year')} ${escapeHtml(t('backoffice.artworks.year'))}</dt><dd>${escapeHtml(String(artwork.year || t('common.none')))}</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('artist')} ${escapeHtml(t('backoffice.artworks.artist'))}</dt><dd>${escapeHtml(String(artist?.name ?? t('common.none')))}</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('kind')} ${escapeHtml(t('backoffice.artworks.kind'))}</dt><dd>${escapeHtml(t(`artworkKind.${String(artwork.kind)}` as TranslationKey))}</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('medium')} ${escapeHtml(t('backoffice.artworks.medium'))}</dt><dd>${escapeHtml(String(artwork.medium || t('common.none')))}</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('editionSize')} ${escapeHtml(t('backoffice.artworks.editionSize'))}</dt><dd>${String(artwork.editionSize ?? 1)}</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('placed')} ${escapeHtml(t('columns.placed'))}</dt><dd>${renderPlacementBadge(Number(artwork.placementCount ?? 0), t)}</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('dimensions')} ${escapeHtml(t('viewer.metaDimensions'))}</dt><dd>${String(artwork.widthCm)} × ${String(artwork.heightCm)} × ${String(artwork.depthCm)} cm</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('saleStatus')} ${escapeHtml(t('backoffice.artworks.saleStatus'))}</dt><dd>${renderStatusBadge('sale', artwork.saleStatus, t)} · ${escapeHtml(priceText)}</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('defaultFrame')} ${escapeHtml(t('backoffice.artworks.defaultFrame'))}</dt><dd>${escapeHtml(String(frame?.name ?? t('common.none')))}</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('defaultPedestal')} ${escapeHtml(t('backoffice.artworks.defaultPedestal'))}</dt><dd>${escapeHtml(String(pedestal?.name ?? t('common.none')))}</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('likes')} ${escapeHtml(t('backoffice.artworks.likes'))}</dt><dd>${String(artwork.likesCount ?? 0)}</dd></div>
      </dl>
      ${artwork.description ? `<div class="bo-prose bo-muted">${formatRichTextHtml(String(artwork.description))}</div>` : ''}
    </aside>
  `;
}

function renderDecorationPreviewCard(decoration: ApiEntity): string {
  const isCustomGltf = decoration.type === 'gltf';
  return `
    <aside class="bo-card bo-preview-card">
      <div class="bo-card-header">
        <h2 class="bo-heading-icon">${renderEntityIcon('decorations', { size: 18 })} ${escapeHtml(t('backoffice.decorations.previewTitle'))}</h2>
        ${
          isCustomGltf
            ? `<button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-preview-open-mesh-editor="decoration" aria-label="${escapeHtml(t('backoffice.meshEditor.editAction'))}" title="${escapeHtml(t('backoffice.meshEditor.editAction'))}">${renderIcon('shapes', { size: 15 })}</button>`
            : ''
        }
      </div>
      <div class="bo-preview-media bo-preview-media--3d">
        <canvas class="bo-preview-canvas" data-decoration-preview-canvas></canvas>
      </div>
      <h3>${escapeHtml(String(decoration.name ?? ''))}</h3>
      <dl class="bo-preview-meta">
        <div><dt class="bo-dt-icon">${renderPropertyIcon('type')} ${escapeHtml(t('backoffice.decorations.type'))}</dt><dd>${escapeHtml(String(decoration.type ?? ''))}</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('scale')} ${escapeHtml(t('backoffice.decorations.scale'))}</dt><dd>${String(decoration.scale ?? 1)}</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('alignX')} ${escapeHtml(t('columns.alignX'))}</dt><dd>${String(decoration.alignX ?? 0.5)}</dd></div>
        <div><dt class="bo-dt-icon">${renderPropertyIcon('alignZ')} ${escapeHtml(t('columns.alignZ'))}</dt><dd>${String(decoration.alignZ ?? 0.5)}</dd></div>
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
    skyboxPresets: SkyboxPresetItem[];
    wallTexturePresets?: WallTexturePresetItem[];
    floorTexturePresets?: FloorTexturePresetItem[];
    materialTexturePresets?: MaterialTexturePresetItem[];
  },
): string {
  const isEdit = Boolean(selected);
  const submitLabel = isEdit ? t('common.update') : t('common.create');
  const submitIcon = renderIcon(isEdit ? 'save' : 'plus', { size: 15 });
  const closeBtnHtml =
    !isEdit && section !== 'gallerists'
      ? `<button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-cancel-edit aria-label="${escapeHtml(t('common.close'))}" title="${escapeHtml(t('common.close'))}">${renderIcon('x', { size: 15 })}</button>`
      : '';
  const renderFormHeader = (title: string) =>
    `<div class="bo-card-header"><h2 class="bo-heading-icon">${renderEntityIcon(section, { size: 18 })} ${escapeHtml(title)}</h2><div class="bo-inline-actions">${renderHelpButton(section, t)}${closeBtnHtml}</div></div>`;
  const editHeader = isEdit
    ? `<div class="bo-edit-bar">
        <span>${escapeHtml(t('backoffice.editingBanner', { label: String(selected?.title ?? selected?.name ?? selected?.visitorName ?? selected?.id) }))}</span>
        <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-cancel-edit aria-label="${escapeHtml(t('backoffice.cancelEdit'))}" title="${escapeHtml(t('backoffice.cancelEdit'))}">${renderIcon('x', { size: 15 })}</button>
      </div>`
    : '';

  if (section === 'subscribers') return '';

  if (section === 'textures') {
    if (isEdit && selected) {
      return `
        <form class="bo-card" data-master-form>
          ${renderFormHeader(t('backoffice.textures.formEdit'))}
          ${editHeader}
          <div class="bo-row bo-row--2">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.textures.nameLabel'))}</label>
              <input name="name" required maxlength="160" placeholder="${escapeHtml(t('backoffice.textures.namePlaceholder'))}" value="${escapeHtml(getTextureDisplayName(selected))}" />
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('columns.filename'))}</label>
              <input value="${escapeHtml(String(selected.originalFilename ?? ''))}" disabled />
            </div>
          </div>
          <div class="bo-form-actions">
            <button type="submit" class="bo-btn bo-btn--primary">${submitIcon} ${escapeHtml(submitLabel)}</button>
          </div>
        </form>
      `;
    }
    const wallPresets = refs.wallTexturePresets ?? [];
    const floorPresets = refs.floorTexturePresets ?? [];
    const materialPresets = refs.materialTexturePresets ?? [];
    return `
      <form class="bo-card" data-master-form>
        ${renderFormHeader(t('backoffice.textures.formCreate'))}
        <div class="bo-field">
          <label>${escapeHtml(t('backoffice.textures.nameLabel'))}</label>
          <input name="name" maxlength="160" placeholder="${escapeHtml(t('backoffice.textures.namePlaceholder'))}" />
        </div>
        <div class="bo-field">
          <label>${escapeHtml(t('backoffice.textures.sourceLabel'))}</label>
          <div class="bo-texture-source-group" role="radiogroup" aria-label="${escapeHtml(t('backoffice.textures.sourceLabel'))}">
            <label class="bo-texture-source-option">
              <input type="radio" name="textureSource" value="upload" checked />
              <span>${escapeHtml(t('backoffice.textures.sourceUpload'))}</span>
            </label>
            <label class="bo-texture-source-option">
              <input type="radio" name="textureSource" value="wall" />
              <span>${escapeHtml(t('backoffice.textures.sourceWallPreset'))}</span>
            </label>
            <label class="bo-texture-source-option">
              <input type="radio" name="textureSource" value="floor" />
              <span>${escapeHtml(t('backoffice.textures.sourceFloorPreset'))}</span>
            </label>
            <label class="bo-texture-source-option">
              <input type="radio" name="textureSource" value="material" />
              <span>${escapeHtml(t('backoffice.textures.sourceMaterialPreset'))}</span>
            </label>
          </div>
        </div>
        <div class="bo-field" data-texture-source-panel="upload">
          <label>${escapeHtml(t('backoffice.textures.fileLabel'))}</label>
          ${renderFileDropzone({ name: 'textureFile', accept: 'image/*', required: true, t })}
        </div>
        <div class="bo-field" data-texture-source-panel="wall" hidden>
          <label>${escapeHtml(t('backoffice.textures.presetSelectLabel'))}</label>
          <div class="bo-wall-preset-picker">
            <select name="wallTexturePreset" data-texture-preset-select="wall">
              <option value="">${escapeHtml(t('backoffice.textures.presetSelectPlaceholder'))}</option>
              ${wallPresets
                .map((preset) => `<option value="${escapeHtml(preset.id)}">${escapeHtml(preset.label)}</option>`)
                .join('')}
            </select>
            <img class="bo-wall-preset-preview" data-texture-preset-preview="wall" alt="" hidden />
          </div>
        </div>
        <div class="bo-field" data-texture-source-panel="floor" hidden>
          <label>${escapeHtml(t('backoffice.textures.presetSelectLabel'))}</label>
          <div class="bo-wall-preset-picker">
            <select name="floorTexturePreset" data-texture-preset-select="floor">
              <option value="">${escapeHtml(t('backoffice.textures.presetSelectPlaceholder'))}</option>
              ${floorPresets
                .map((preset) => `<option value="${escapeHtml(preset.id)}">${escapeHtml(preset.label)}</option>`)
                .join('')}
            </select>
            <img class="bo-wall-preset-preview" data-texture-preset-preview="floor" alt="" hidden />
          </div>
        </div>
        <div class="bo-field" data-texture-source-panel="material" hidden>
          <label>${escapeHtml(t('backoffice.textures.presetSelectLabel'))}</label>
          <div class="bo-wall-preset-picker">
            <select name="materialTexturePreset" data-texture-preset-select="material">
              <option value="">${escapeHtml(t('backoffice.textures.presetSelectPlaceholder'))}</option>
              ${materialPresets
                .map((preset) => `<option value="${escapeHtml(preset.id)}">${escapeHtml(preset.label)}</option>`)
                .join('')}
            </select>
            <img class="bo-wall-preset-preview" data-texture-preset-preview="material" alt="" hidden />
          </div>
        </div>
        <div class="bo-checkbox-row">
          <label><input name="generateMaps" type="checkbox" /> ${escapeHtml(t('backoffice.textures.generateMaps'))}</label>
        </div>
        <div data-map-options hidden>
          <div class="bo-row bo-row--3">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.textures.mapMode'))}</label>
              <select name="mapMode">
                <option value="normal" selected>${escapeHtml(t('backoffice.textures.mapModeNormal'))}</option>
                <option value="bump">${escapeHtml(t('backoffice.textures.mapModeBump'))}</option>
                <option value="both">${escapeHtml(t('backoffice.textures.mapModeBoth'))}</option>
              </select>
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.textures.mapStrength'))}</label>
              <input name="mapStrength" type="number" min="0.5" max="10" step="0.5" value="2.5" />
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.textures.mapBlur'))}</label>
              <input name="mapBlur" type="number" min="0" max="3" step="1" value="0" />
            </div>
          </div>
          <div class="bo-checkbox-row">
            <label><input name="mapInvert" type="checkbox" /> ${escapeHtml(t('backoffice.textures.mapInvert'))}</label>
          </div>
        </div>
        <div class="bo-form-actions">
          <button type="submit" class="bo-btn bo-btn--primary">${renderIcon('plus', { size: 15 })} ${escapeHtml(t('backoffice.textures.uploadButton'))}</button>
        </div>
      </form>
    `;
  }

  if (section === 'inquiries') {
    if (!selected) return '';
    const offeredPriceEur =
      typeof selected.offeredPriceCents === 'number' ? String(selected.offeredPriceCents / 100) : '';
    const reservedUntilVal =
      typeof selected.reservedUntil === 'string' && selected.reservedUntil
        ? selected.reservedUntil.slice(0, 16)
        : '';
    return `
      <form class="bo-card" data-master-form>
        ${renderFormHeader(t('backoffice.inquiries.formEdit'))}
        ${editHeader}
        <div class="bo-readonly-strip" aria-label="${escapeHtml(t('backoffice.inquiries.visitorSection'))}">
          <div class="bo-readonly-item">
            <span class="bo-readonly-label">${escapeHtml(t('columns.visitorName'))}</span>
            <span class="bo-readonly-value">${escapeHtml(String(selected.visitorName ?? '—'))}</span>
          </div>
          <div class="bo-readonly-item">
            <span class="bo-readonly-label">${escapeHtml(t('columns.visitorEmail'))}</span>
            <span class="bo-readonly-value">${escapeHtml(String(selected.visitorEmail ?? '—'))}</span>
          </div>
        </div>
        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.inquiries.processingSection'))}</legend>
          <div class="bo-row bo-row--3">
            <div class="bo-field">
              <label>${escapeHtml(t('columns.status'))}</label>
              <select name="status">
                ${(['new', 'contacted', 'replied', 'reserved', 'won', 'lost', 'closed', 'spam'] as const)
                  .map(
                    (s) =>
                      `<option value="${s}" ${selected.status === s ? 'selected' : ''}>${escapeHtml(t(`inquiryStatus.${s}`))}</option>`,
                  )
                  .join('')}
              </select>
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.inquiries.offeredPrice'))}</label>
              <input name="offeredPriceEur" type="number" min="0" step="0.01" value="${escapeHtml(offeredPriceEur)}" />
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.inquiries.reservedUntil'))}</label>
              <input name="reservedUntil" type="datetime-local" value="${escapeHtml(reservedUntilVal)}" />
            </div>
          </div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.inquiries.internalNotes'))}</label><textarea name="internalNotes" rows="3">${escapeHtml(String(selected.internalNotes ?? ''))}</textarea></div>
        </fieldset>
        <div class="bo-form-actions">
          <button type="submit" class="bo-btn bo-btn--primary">${submitIcon} ${escapeHtml(submitLabel)}</button>
          <button type="button" class="bo-btn bo-btn--secondary" data-record-sale-from-inquiry>
            ${renderIcon('euro', { size: 15 })} ${escapeHtml(t('backoffice.inquiries.recordSale'))}
          </button>
        </div>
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
    const defaultCeilingGlass: MaterialConfig = {
      albedoColor: '#d9ecfa',
      roughness: 0.06,
      metallic: 0.08,
      alpha: 0.24,
      clearCoatIntensity: 0.85,
      clearCoatRoughness: 0.05,
      uvScale: 1,
      uScale: 1,
      vScale: 1,
    };
    const defaultPortalFrame: MaterialConfig = {
      albedoColor: '#b08659',
      roughness: 0.52,
      metallic: 0.04,
      uvScale: 1,
      uScale: 1,
      vScale: 1,
    };
    const defaultColumn: MaterialConfig = {
      albedoColor: '#9c968d',
      roughness: 0.78,
      metallic: 0.04,
      uvScale: 1,
      uScale: 1,
      vScale: 1,
    };
    const defaultAccentWall: MaterialConfig = {
      albedoColor: '#4f5d47',
      roughness: 0.85,
      metallic: 0,
      uvScale: 1,
      uScale: 1,
      vScale: 1,
    };
    const defaultSkirting: MaterialConfig = {
      albedoColor: '#3f3f46',
      roughness: 0.55,
      metallic: 0.05,
      uvScale: 1,
      uScale: 1,
      vScale: 1,
    };
    const defaultPartitionEdge: MaterialConfig = {
      albedoColor: '#d9480f',
      roughness: 0.45,
      metallic: 0.02,
      uvScale: 1,
      uScale: 1,
      vScale: 1,
    };
    const legacyAccentWallColor =
      typeof proc.accentWallColor === 'string' && proc.accentWallColor ? proc.accentWallColor : null;
    const legacySkirtingColor =
      typeof proc.skirtingColor === 'string' && proc.skirtingColor ? proc.skirtingColor : null;
    const legacyPartitionEdgeColor =
      typeof proc.partitionEdgeColor === 'string' && proc.partitionEdgeColor ? proc.partitionEdgeColor : null;
    const hasAccentWallMat = Boolean(proc.accentWallMaterial || legacyAccentWallColor);
    const hasSkirtingMat = Boolean(proc.skirtingMaterial || legacySkirtingColor);
    const hasPartitionEdgeMat = Boolean(proc.partitionEdgeMaterial || legacyPartitionEdgeColor);
    const hasCeilingStructMat = Boolean(proc.ceilingStructureMaterial);
    const hasCeilingAccentMat = Boolean(proc.ceilingAccentMaterial);
    const hasCeilingGlassMat = Boolean(proc.ceilingGlassMaterial);
    const hasPortalFrameMat = Boolean(proc.portalFrameMaterial);
    const hasColumnMat = Boolean(proc.columnMaterial);
    const accentWallMat: MaterialConfig = proc.accentWallMaterial
      ? { ...defaultAccentWall, ...(proc.accentWallMaterial as Partial<MaterialConfig>) }
      : legacyAccentWallColor
        ? { ...wallMat, albedoColor: legacyAccentWallColor }
        : defaultAccentWall;
    const skirtingMat: MaterialConfig = proc.skirtingMaterial
      ? { ...defaultSkirting, ...(proc.skirtingMaterial as Partial<MaterialConfig>) }
      : legacySkirtingColor
        ? { ...defaultSkirting, albedoColor: legacySkirtingColor }
        : defaultSkirting;
    const partitionEdgeMat: MaterialConfig = proc.partitionEdgeMaterial
      ? { ...defaultPartitionEdge, ...(proc.partitionEdgeMaterial as Partial<MaterialConfig>) }
      : legacyPartitionEdgeColor
        ? { ...defaultPartitionEdge, albedoColor: legacyPartitionEdgeColor }
        : defaultPartitionEdge;
    const ceilingStructMat: MaterialConfig = {
      ...defaultCeilingStruct,
      ...((proc.ceilingStructureMaterial ?? {}) as Partial<MaterialConfig>),
    };
    const ceilingAccentMat: MaterialConfig = {
      ...defaultCeilingAccent,
      ...((proc.ceilingAccentMaterial ?? {}) as Partial<MaterialConfig>),
    };
    const ceilingGlassMat: MaterialConfig = {
      ...defaultCeilingGlass,
      ...((proc.ceilingGlassMaterial ?? {}) as Partial<MaterialConfig>),
    };
    const portalFrameMat: MaterialConfig = {
      ...defaultPortalFrame,
      ...((proc.portalFrameMaterial ?? {}) as Partial<MaterialConfig>),
    };
    const columnMat: MaterialConfig = {
      ...defaultColumn,
      ...((proc.columnMaterial ?? {}) as Partial<MaterialConfig>),
    };
    const layoutType = String(proc.layoutType ?? 'angled_loop');
    const ceilingStyle = String(proc.ceilingStyle ?? 'skylight_beams');
    const skirtingStyle = String(proc.skirtingStyle ?? 'flush');
    const trackStyle = String(proc.trackStyle ?? 'wall_wash');
    const columnStyle = String(proc.columnStyle ?? 'none');
    const portalFrameStyle = String(proc.portalFrameStyle ?? 'frameless');
    const windowStyle = String(proc.windowStyle ?? 'none');
    const windowGlazing = String(proc.windowGlazing ?? 'auto');
    const skyboxPreset = String(proc.skyboxPreset ?? 'none');
    const skyboxAssetId = typeof proc.skyboxAssetId === 'string' && proc.skyboxAssetId ? proc.skyboxAssetId : null;
    const skyboxAssetKind = proc.skyboxAssetKind === 'gltf' ? 'gltf' : 'image';
    const skyboxRotationDeg = Number(proc.skyboxRotationDeg ?? 0);
    const hasExistingSkyboxModel =
      Boolean(skyboxAssetId && skyboxAssetKind === 'gltf') ||
      (skyboxPreset !== 'none' && isSkyboxModelFilename(skyboxPreset));
    const skyboxPresetOptions: SkyboxPresetItem[] = [...refs.skyboxPresets];
    if (
      skyboxPreset !== 'none' &&
      !skyboxPresetOptions.some((item) => item.id === skyboxPreset)
    ) {
      skyboxPresetOptions.unshift({
        id: skyboxPreset,
        filename: skyboxPreset,
        kind: isSkyboxModelFilename(skyboxPreset) ? 'gltf' : 'image',
        label: formatSkyboxFilenameToLabel(skyboxPreset),
      });
    }
    const shadowQuality = String(proc.shadowQuality ?? 'high');

    type GalleryMatSlot =
      | 'floor'
      | 'wall'
      | 'ceiling'
      | 'accentWall'
      | 'skirting'
      | 'partitionEdge'
      | 'ceilingStructure'
      | 'ceilingAccent'
      | 'ceilingGlass'
      | 'portalFrame'
      | 'column';
    const materialPreviewSources = {
      textures: refs.texturesList,
      wallTexturePresets: refs.wallTexturePresets,
      floorTexturePresets: refs.floorTexturePresets,
      materialTexturePresets: refs.materialTexturePresets,
    };
    const renderMatSummaryCard = (
      slot: GalleryMatSlot,
      labelKey: TranslationKey,
      mat: MaterialConfig,
      optionalCheck?: { name: string; checked: boolean },
    ) =>
      renderMaterialSummaryCard({
        slot,
        label: t(labelKey),
        material: mat,
        editLabel: t('backoffice.galleries.editMaterial'),
        sources: materialPreviewSources,
        optionalCheck,
      });

    const hasActiveDecorations = Array.isArray(proc.decorations) && (proc.decorations as { count: number }[]).some((r) => r.count > 0);
    const hasCustomModel = selected?.modelType === 'gltf';

    return `
      <form class="bo-card" data-master-form>
        ${renderFormHeader(t(isEdit ? 'backoffice.galleries.formEdit' : 'backoffice.galleries.formCreate'))}
        ${editHeader}
        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.galleries.identitySection'))}</legend>
          <div class="bo-row bo-row--2">
            <div class="bo-field"><label>${escapeHtml(t('columns.name'))}</label><input name="name" required value="${escapeHtml(String(selected?.name ?? ''))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('columns.slug'))}</label><input name="slug" required value="${escapeHtml(String(selected?.slug ?? ''))}" /></div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.galleries.presetSection'))}</legend>
          <div class="bo-row--preset" style="margin-bottom:10px;">
            <select data-gallery-preset-select aria-label="${escapeHtml(t('backoffice.galleries.presetSection'))}">
              <option value="">${escapeHtml(t('backoffice.galleries.presetPlaceholder'))}</option>
              ${GALLERY_ARCHITECTURAL_PRESETS.map(
                (preset) => `<option value="${escapeHtml(preset.id)}">${escapeHtml(t(preset.labelKey))}</option>`,
              ).join('')}
            </select>
            <button type="button" class="bo-btn bo-btn--secondary" data-apply-gallery-preset>${escapeHtml(t('backoffice.galleries.presetApply'))}</button>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.galleries.layoutSection'))}</legend>
          <div class="bo-row bo-row--2">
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
          </div>
          <div class="bo-row bo-row--3">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.widthMeters'))}</label><input name="widthMeters" type="number" min="3" max="100" step="any" value="${String(proc.widthMeters ?? 12)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.depthMeters'))}</label><input name="depthMeters" type="number" min="3" max="100" step="any" value="${String(proc.depthMeters ?? 16)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.heightMeters'))}</label><input name="heightMeters" type="number" min="2.4" max="20" step="any" value="${String(proc.heightMeters ?? 4.6)}" /></div>
          </div>
          <div class="bo-subgroup-title">${escapeHtml(t('backoffice.galleries.corridorsWallsSub'))}</div>
          <div class="bo-checkbox-row">
            <label><input name="corridorsBetweenRooms" type="checkbox" ${proc.corridorsBetweenRooms ? 'checked' : ''} /> ${escapeHtml(t('backoffice.galleries.corridorsBetweenRooms'))}</label>
            <label><input name="partitionWalls" type="checkbox" ${proc.partitionWalls ? 'checked' : ''} /> ${escapeHtml(t('backoffice.galleries.partitionWalls'))}</label>
          </div>
          <div class="bo-row bo-row--compact">
            <div class="bo-field" data-depends-on="corridorsBetweenRooms"><label>${escapeHtml(t('backoffice.galleries.corridorWidthMeters'))}</label><input name="corridorWidthMeters" type="number" min="2" max="8" step="any" value="${String(proc.corridorWidthMeters ?? 3.6)}" /></div>
            <div class="bo-field" data-depends-on="corridorsBetweenRooms"><label>${escapeHtml(t('backoffice.galleries.corridorLengthMeters'))}</label><input name="corridorLengthMeters" type="number" min="2" max="16" step="any" value="${String(proc.corridorLengthMeters ?? 5)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.portalWidthMeters'))}</label><input name="portalWidthMeters" type="number" min="2" max="8" step="any" value="${String(proc.portalWidthMeters ?? 4.2)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.wallThicknessMeters'))}</label><input name="wallThicknessMeters" type="number" min="0.15" max="0.8" step="any" value="${String(proc.wallThicknessMeters ?? 0.35)}" /></div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.galleries.architectureSection'))}</legend>
          <div class="bo-row bo-row--2">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.ceilingStyle'))}</label>
              <select name="ceilingStyle">
                <option value="skylight_beams" ${ceilingStyle === 'skylight_beams' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingSkylightBeams'))}</option>
                <option value="luminous_grid" ${ceilingStyle === 'luminous_grid' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingLuminousGrid'))}</option>
                <option value="pitched_truss_skylight" ${ceilingStyle === 'pitched_truss_skylight' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingPitchedTrussSkylight'))}</option>
                <option value="pitched_truss_closed" ${ceilingStyle === 'pitched_truss_closed' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingPitchedTrussClosed'))}</option>
                <option value="pitched_panel_skylights" ${ceilingStyle === 'pitched_panel_skylights' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingPitchedPanelSkylights'))}</option>
                <option value="wood_slat_perimeter_skylight" ${ceilingStyle === 'wood_slat_perimeter_skylight' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingWoodSlatPerimeterSkylight'))}</option>
                <option value="exposed_joists" ${ceilingStyle === 'exposed_joists' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingExposedJoists'))}</option>
                <option value="baffle_skylight" ${ceilingStyle === 'baffle_skylight' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingBaffleSkylight'))}</option>
                <option value="ribbed_led_canopy" ${ceilingStyle === 'ribbed_led_canopy' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingRibbedLedCanopy'))}</option>
                <option value="oculus_sky" ${ceilingStyle === 'oculus_sky' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingOculusSky'))}</option>
                <option value="coffered_sky_grid" ${ceilingStyle === 'coffered_sky_grid' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingCofferedSkyGrid'))}</option>
                <option value="coffered_accent_grid" ${ceilingStyle === 'coffered_accent_grid' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingCofferedAccentGrid'))}</option>
                <option value="flat_recessed" ${ceilingStyle === 'flat_recessed' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingFlat'))}</option>
                <option value="coffered" ${ceilingStyle === 'coffered' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.ceilingCoffered'))}</option>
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
                <option value="classic_mullioned_bays" ${windowStyle === 'classic_mullioned_bays' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowStyleClassicMullionedBays'))}</option>
                <option value="circular_pivot" ${windowStyle === 'circular_pivot' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowStyleCircularPivot'))}</option>
                <option value="bench_panoramic" ${windowStyle === 'bench_panoramic' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowStyleBenchPanoramic'))}</option>
                <option value="oriental_pointed_arch" ${windowStyle === 'oriental_pointed_arch' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowStyleOrientalPointedArch'))}</option>
              </select>
            </div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.windowGlazing'))}</label>
              <select name="windowGlazing">
                <option value="auto" ${windowGlazing === 'auto' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowGlazingAuto'))}</option>
                <option value="clear_skybox" ${windowGlazing === 'clear_skybox' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowGlazingClearSkybox'))}</option>
                <option value="frosted_emissive" ${windowGlazing === 'frosted_emissive' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowGlazingFrostedEmissive'))}</option>
                <option value="motif_daylight" ${windowGlazing === 'motif_daylight' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowGlazingMotifDaylight'))}</option>
                <option value="motif_landscape" ${windowGlazing === 'motif_landscape' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowGlazingMotifLandscape'))}</option>
                <option value="motif_skyline" ${windowGlazing === 'motif_skyline' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.windowGlazingMotifSkyline'))}</option>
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
                <option value="slim_casing" ${portalFrameStyle === 'slim_casing' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.portalFrameSlimCasing'))}</option>
                <option value="stepped_architrave" ${portalFrameStyle === 'stepped_architrave' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.portalFrameSteppedArchitrave'))}</option>
                <option value="classical_cornice" ${portalFrameStyle === 'classical_cornice' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.portalFrameClassicalCornice'))}</option>
                <option value="shadow_gap_reveal" ${portalFrameStyle === 'shadow_gap_reveal' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.portalFrameShadowGapReveal'))}</option>
                <option value="deep_portal_liner" ${portalFrameStyle === 'deep_portal_liner' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.portalFrameDeepPortalLiner'))}</option>
                <option value="altbau_ogee_miter" ${portalFrameStyle === 'altbau_ogee_miter' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.portalFrameAltbauOgeeMiter'))}</option>
                <option value="soft_curved_cove" ${portalFrameStyle === 'soft_curved_cove' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.portalFrameSoftCurvedCove'))}</option>
                <option value="fluted_pilaster_crown" ${portalFrameStyle === 'fluted_pilaster_crown' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.portalFrameFlutedPilasterCrown'))}</option>
              </select>
            </div>
          </div>

          <div class="bo-subgroup-title">${escapeHtml(t('backoffice.galleries.skyboxSub'))}</div>
          <div class="bo-row bo-row--2">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.skyboxPreset'))}</label>
              <select name="skyboxPreset">
                <option value="none" ${skyboxPreset === 'none' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.skyboxPresetNone'))}</option>
                ${skyboxPresetOptions
                  .map(
                    (preset) =>
                      `<option value="${escapeHtml(preset.id)}" ${skyboxPreset === preset.id ? 'selected' : ''}>${escapeHtml(
                        preset.kind === 'gltf' ? `${preset.label} (3D)` : preset.label,
                      )}</option>`,
                  )
                  .join('')}
              </select>
            </div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.skyboxRotationDeg'))}</label>
              <input name="skyboxRotationDeg" type="number" min="0" max="360" step="1" value="${String(skyboxRotationDeg)}" />
            </div>
          </div>
          <div class="bo-field" style="margin-top:8px;">
            <label>${escapeHtml(t('backoffice.galleries.skyboxCustomFile'))}</label>
            ${renderFileDropzone({ name: 'skyboxFile', accept: 'image/jpeg,image/png,image/webp,.glb,.gltf', t })}
            ${renderMeshEditorActions({
              slot: 'skybox',
              hasExistingModel: hasExistingSkyboxModel,
              t,
            })}
            ${
              skyboxAssetId
                ? `<label style="display:inline-flex;align-items:center;gap:6px;margin-top:6px;"><input name="clearSkyboxAsset" type="checkbox" /> ${escapeHtml(t('backoffice.galleries.skyboxClearCustom'))}</label>`
                : ''
            }
          </div>

          <div class="bo-subgroup-title">${escapeHtml(t('backoffice.galleries.skirtingCoveSub'))}</div>
          <div class="bo-row bo-row--compact">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.skirtingStyle'))}</label>
              <select name="skirtingStyle">
                <option value="flush" ${skirtingStyle === 'flush' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.skirtingStyleFlush'))}</option>
                <option value="shadow_gap" ${skirtingStyle === 'shadow_gap' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.skirtingStyleShadowGap'))}</option>
                <option value="vent_grille" ${skirtingStyle === 'vent_grille' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.skirtingStyleVentGrille'))}</option>
                <option value="recessed_plinth" ${skirtingStyle === 'recessed_plinth' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.skirtingStyleRecessedPlinth'))}</option>
              </select>
            </div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.skirtingHeightCm'))}</label><input name="skirtingHeightCm" type="number" min="0" max="25" step="any" value="${String(proc.skirtingHeightCm ?? 10)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.upperCoveHeightMeters'))}</label><input name="upperCoveHeightMeters" type="number" min="0" max="3" step="any" value="${String(proc.upperCoveHeightMeters ?? 0)}" /></div>
          </div>

          <div class="bo-subgroup-title">${escapeHtml(t('backoffice.galleries.tracksAccentsSub'))}</div>
          <div class="bo-checkbox-row">
            <label><input name="trackRailsEnabled" type="checkbox" ${proc.trackRailsEnabled !== false ? 'checked' : ''} /> ${escapeHtml(t('backoffice.galleries.trackRailsEnabled'))}</label>
            <label><input name="woodenSideDecks" type="checkbox" ${proc.woodenSideDecks ? 'checked' : ''} /> ${escapeHtml(t('backoffice.galleries.woodenSideDecks'))}</label>
          </div>
          <div class="bo-row bo-row--2">
            <div class="bo-field" data-depends-on="trackRailsEnabled"><label>${escapeHtml(t('backoffice.galleries.trackStyle'))}</label>
              <select name="trackStyle">
                <option value="wall_wash" ${trackStyle === 'wall_wash' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.trackStyleWallWash'))}</option>
                <option value="perimeter_loop" ${trackStyle === 'perimeter_loop' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.trackStylePerimeterLoop'))}</option>
                <option value="recessed_slot" ${trackStyle === 'recessed_slot' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.trackStyleRecessedSlot'))}</option>
                <option value="suspended_cable" ${trackStyle === 'suspended_cable' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.trackStyleSuspendedCable'))}</option>
              </select>
            </div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.galleries.materialsSection'))}</legend>
          <div class="bo-material-summary-grid">
            ${renderMatSummaryCard('floor', 'backoffice.galleries.floorMaterial', floorMat)}
            ${renderMatSummaryCard('wall', 'backoffice.galleries.wallMaterial', wallMat)}
            ${renderMatSummaryCard('ceiling', 'backoffice.galleries.ceilingMaterial', ceilingMat)}
            ${renderMatSummaryCard('accentWall', 'backoffice.galleries.accentWallMaterial', accentWallMat, { name: 'enableAccentWallMaterial', checked: hasAccentWallMat })}
            ${renderMatSummaryCard('skirting', 'backoffice.galleries.skirtingMaterial', skirtingMat, { name: 'enableSkirtingMaterial', checked: hasSkirtingMat })}
            ${renderMatSummaryCard('partitionEdge', 'backoffice.galleries.partitionEdgeMaterial', partitionEdgeMat, { name: 'enablePartitionEdgeMaterial', checked: hasPartitionEdgeMat })}
            ${renderMatSummaryCard('ceilingStructure', 'backoffice.galleries.ceilingStructureMaterial', ceilingStructMat, { name: 'enableCeilingStructureMaterial', checked: hasCeilingStructMat })}
            ${renderMatSummaryCard('ceilingAccent', 'backoffice.galleries.ceilingAccentMaterial', ceilingAccentMat, { name: 'enableCeilingAccentMaterial', checked: hasCeilingAccentMat })}
            ${renderMatSummaryCard('ceilingGlass', 'backoffice.galleries.ceilingGlassMaterial', ceilingGlassMat, { name: 'enableCeilingGlassMaterial', checked: hasCeilingGlassMat })}
            ${renderMatSummaryCard('portalFrame', 'backoffice.galleries.portalFrameMaterial', portalFrameMat, { name: 'enablePortalFrameMaterial', checked: hasPortalFrameMat })}
            ${renderMatSummaryCard('column', 'backoffice.galleries.columnMaterial', columnMat, { name: 'enableColumnMaterial', checked: hasColumnMat })}
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.galleries.lightingSection'))}</legend>
          <div class="bo-row bo-row--2">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.lightingPreset'))}</label>
              <select name="lightingPreset">
                <option value="warm_museum" ${proc.lightingPreset === 'warm_museum' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.lightingWarm'))}</option>
                <option value="daylight" ${proc.lightingPreset === 'daylight' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.lightingDaylight'))}</option>
                <option value="bright_white_cube" ${proc.lightingPreset === 'bright_white_cube' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.lightingBrightWhite'))}</option>
                <option value="dramatic_spot" ${proc.lightingPreset === 'dramatic_spot' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.lightingDramatic'))}</option>
              </select>
            </div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.spotColorTempKelvin'))}</label><input name="spotColorTempKelvin" type="number" min="2400" max="7000" step="any" value="${String(proc.spotColorTempKelvin ?? 3600)}" /></div>
          </div>
          <div class="bo-row bo-row--3">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.spotIntensity'))}</label><input name="spotIntensity" type="number" min="0" max="4" step="any" value="${String(proc.spotIntensity ?? 1.3)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.ambientIntensity'))}</label><input name="ambientIntensity" type="number" min="0.05" max="1.5" step="any" value="${String(proc.ambientIntensity ?? 0.65)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.keyLightIntensity'))}</label><input name="keyLightIntensity" type="number" min="0" max="4" step="any" value="${String(proc.keyLightIntensity ?? 1.35)}" /></div>
          </div>

          <details class="bo-details" style="margin-top:6px;">
            <summary>
              <span>${escapeHtml(t('backoffice.galleries.lightingAdvancedSection'))}</span>
              <span class="bo-details-tag">${escapeHtml(t('backoffice.forms.advancedSection'))}</span>
            </summary>
            <div class="bo-details-body">
              <div class="bo-row bo-row--3">
                <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.environmentIntensity'))}</label><input name="environmentIntensity" type="number" min="0.1" max="2" step="any" value="${String(proc.environmentIntensity ?? 0.85)}" /></div>
                <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.skylightSunElevationDeg'))}</label><input name="skylightSunElevationDeg" type="number" min="15" max="85" step="any" value="${String(proc.skylightSunElevationDeg ?? 58)}" /></div>
                <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.skylightSunAzimuthDeg'))}</label><input name="skylightSunAzimuthDeg" type="number" min="0" max="360" step="any" value="${String(proc.skylightSunAzimuthDeg ?? 34)}" /></div>
              </div>
              <div class="bo-checkbox-row">
                <label><input name="shadowsEnabled" type="checkbox" ${proc.shadowsEnabled !== false ? 'checked' : ''} /> ${escapeHtml(t('backoffice.galleries.shadowsEnabled'))}</label>
                <label><input name="ssaoEnabled" type="checkbox" ${proc.ssaoEnabled ? 'checked' : ''} /> ${escapeHtml(t('backoffice.galleries.ssaoEnabled'))}</label>
                <label><input name="bloomEnabled" type="checkbox" ${proc.bloomEnabled !== false ? 'checked' : ''} /> ${escapeHtml(t('backoffice.galleries.bloomEnabled'))}</label>
              </div>
              <div class="bo-row bo-row--compact">
                <div class="bo-field" data-depends-on="shadowsEnabled"><label>${escapeHtml(t('backoffice.galleries.shadowQuality'))}</label>
                  <select name="shadowQuality">
                    <option value="low" ${shadowQuality === 'low' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.shadowQualityLow'))}</option>
                    <option value="medium" ${shadowQuality === 'medium' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.shadowQualityMedium'))}</option>
                    <option value="high" ${shadowQuality === 'high' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.shadowQualityHigh'))}</option>
                    <option value="ultra" ${shadowQuality === 'ultra' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.shadowQualityUltra'))}</option>
                  </select>
                </div>
                <div class="bo-field" data-depends-on="shadowsEnabled"><label>${escapeHtml(t('backoffice.galleries.shadowDarkness'))}</label><input name="shadowDarkness" type="number" min="0" max="0.95" step="any" value="${String(proc.shadowDarkness ?? 0.35)}" /></div>
                <div class="bo-field" data-depends-on="ssaoEnabled"><label>${escapeHtml(t('backoffice.galleries.ssaoStrength'))}</label><input name="ssaoStrength" type="number" min="0.2" max="2.5" step="any" value="${String(proc.ssaoStrength ?? 1.0)}" /></div>
                <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.exposure'))}</label><input name="exposure" type="number" min="0.4" max="2" step="any" value="${String(proc.exposure ?? 1.0)}" /></div>
                <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.contrast'))}</label><input name="contrast" type="number" min="0.5" max="2" step="any" value="${String(proc.contrast ?? 1.08)}" /></div>
              </div>
            </div>
          </details>
        </fieldset>

        <details class="bo-details" ${hasActiveDecorations ? 'open' : ''}>
          <summary>
            <span>${escapeHtml(t('backoffice.galleries.decorationsSection'))}</span>
            <span class="bo-details-tag">${escapeHtml(t('backoffice.forms.optionalTag'))}</span>
          </summary>
          <div class="bo-details-body">
            ${
              refs.decorationsList.length === 0
                ? `<p class="bo-muted">${escapeHtml(t('backoffice.galleries.noDecorationsConfigured'))}</p>`
                : `<div class="bo-row bo-row--compact">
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
          </div>
        </details>

        <details class="bo-details" ${hasCustomModel ? 'open' : ''}>
          <summary>
            <span>${escapeHtml(t('backoffice.galleries.customModelSection'))}</span>
            <span class="bo-details-tag">${escapeHtml(t('backoffice.forms.optionalTag'))}</span>
          </summary>
          <div class="bo-details-body">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.galleries.modelFile'))}</label>
              ${renderFileDropzone({ name: 'modelFile', accept: '.glb,.gltf', t })}
              ${renderMeshEditorActions({
                slot: 'gallery',
                hasExistingModel: Boolean(selected?.modelAssetId),
                t,
              })}
            </div>
          </div>
        </details>

        <div class="bo-form-actions">
          <button type="submit" class="bo-btn bo-btn--primary">${submitIcon} ${escapeHtml(submitLabel)}</button>
          <button type="submit" class="bo-btn bo-btn--secondary" data-save-and-open-editor>${renderIcon('armchair', { size: 15 })} ${escapeHtml(t('backoffice.galleries.saveAndDecorate'))}</button>
        </div>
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
    return `
      <form class="bo-card" data-master-form>
        ${renderFormHeader(t(isEdit ? 'backoffice.frames.formEdit' : 'backoffice.frames.formCreate'))}
        ${editHeader}
        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.frames.profileSection'))}</legend>
          <div class="bo-row bo-row--2">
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
          <div class="bo-row bo-row--3">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.frames.profileWidthCm'))}</label><input name="profileWidthCm" type="number" step="any" value="${String(selected?.profileWidthCm ?? 3.5)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.frames.profileDepthCm'))}</label><input name="profileDepthCm" type="number" step="any" value="${String(selected?.profileDepthCm ?? 4)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.frames.paddingCm'))}</label><input name="paddingCm" type="number" min="0" max="20" step="any" value="${String(selected?.paddingCm ?? 0)}" /></div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.frames.finishSection'))}</legend>
          <div class="bo-field">
            ${renderMaterialSummaryCard({
              slot: 'frame',
              label: t('backoffice.frames.frameMaterial'),
              material: frameMat,
              editLabel: t('backoffice.galleries.editMaterial'),
              sources: {
                textures: refs.texturesList,
                materialTexturePresets: refs.materialTexturePresets,
              },
            })}
          </div>
          <div class="bo-row bo-row--2">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.frames.matboardWidthCm'))}</label><input name="matboardWidthCm" type="number" step="any" value="${String(selected?.matboardWidthCm ?? 0)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.frames.matboardColor'))}</label>${renderColorInput('matboardColor', String(selected?.matboardColor ?? '#f7f5ef'), '#f7f5ef')}</div>
          </div>
          <div class="bo-checkbox-row">
            <label><input name="hasGlass" type="checkbox" ${selected?.hasGlass ? 'checked' : ''} /> ${escapeHtml(t('backoffice.frames.hasGlass'))}</label>
          </div>
        </fieldset>

        <div class="bo-form-actions">
          <button type="submit" class="bo-btn bo-btn--primary">${submitIcon} ${escapeHtml(submitLabel)}</button>
        </div>
      </form>
    `;
  }

  if (section === 'pedestals') {
    const mat = (selected?.materialConfig ?? {}) as Record<string, unknown>;
    return `
      <form class="bo-card" data-master-form>
        ${renderFormHeader(t(isEdit ? 'backoffice.pedestals.formEdit' : 'backoffice.pedestals.formCreate'))}
        ${editHeader}
        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.pedestals.dimensionsSection'))}</legend>
          <div class="bo-row bo-row--2">
            <div class="bo-field"><label>${escapeHtml(t('columns.name'))}</label><input name="name" required value="${escapeHtml(String(selected?.name ?? ''))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.pedestals.shape'))}</label>
              <select name="shape">
                <option value="box" ${selected?.shape === 'box' ? 'selected' : ''}>${escapeHtml(t('backoffice.pedestals.shapeBox'))}</option>
                <option value="cylinder" ${selected?.shape === 'cylinder' ? 'selected' : ''}>${escapeHtml(t('backoffice.pedestals.shapeCylinder'))}</option>
              </select>
            </div>
          </div>
          <div class="bo-row bo-row--compact">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.pedestals.widthCm'))}</label><input name="widthCm" type="number" value="${String(selected?.widthCm ?? 55)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.pedestals.depthCm'))}</label><input name="depthCm" type="number" value="${String(selected?.depthCm ?? 55)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.pedestals.heightCm'))}</label><input name="heightCm" type="number" value="${String(selected?.heightCm ?? 95)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.pedestals.color'))}</label>${renderColorInput('albedoColor', String(mat.albedoColor ?? '#f2f0ec'), '#f2f0ec')}</div>
          </div>
        </fieldset>
        <div class="bo-form-actions">
          <button type="submit" class="bo-btn bo-btn--primary">${submitIcon} ${escapeHtml(submitLabel)}</button>
        </div>
      </form>
    `;
  }

  if (section === 'decorations') {
    const decType = isEdit ? String(selected?.type ?? 'gltf') : '';
    const procKind = String(selected?.proceduralKind ?? 'museum_bench');
    const collidable = selected?.collidable === undefined ? decType !== 'decal' : Boolean(selected.collidable);
    const selectedTexId = String(selected?.textureAssetId ?? '');
    const decalTint = String(selected?.decalTintColor ?? '#ffffff');
    const decalTextureUrl = selectedTexId ? `/api/assets/${selectedTexId}/file` : null;
    return `
      <form class="bo-card" data-master-form data-dec-mode="${isEdit ? 'edit' : 'create'}">
        ${renderFormHeader(t(isEdit ? 'backoffice.decorations.formEdit' : 'backoffice.decorations.formCreate'))}
        ${editHeader}
        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.decorations.basicsSection'))}</legend>
          <div class="bo-row bo-row--2">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.type'))}</label>
              <select name="type" required>
                ${!isEdit ? `<option value="" ${decType === '' ? 'selected' : ''} disabled>${escapeHtml(t('backoffice.decorations.selectTypePlaceholder'))}</option>` : ''}
                <option value="gltf" ${decType === 'gltf' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.typeGltf'))}</option>
                <option value="procedural" ${decType === 'procedural' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.typeProcedural'))}</option>
                <option value="decal" ${decType === 'decal' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.typeDecal'))}</option>
                <option value="video" ${decType === 'video' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.typeVideo'))}</option>
                <option value="text_mesh" ${decType === 'text_mesh' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.typeTextMesh'))}</option>
              </select>
            </div>
            <div class="bo-field" data-dec-for="any"><label>${escapeHtml(t('columns.name'))}</label><input name="name" required value="${escapeHtml(String(selected?.name ?? ''))}" /></div>
          </div>
          <div class="bo-field" data-dec-for="procedural"><label>${escapeHtml(t('backoffice.decorations.proceduralKind'))}</label>
            <select name="proceduralKind">
              <option value="museum_bench" ${procKind === 'museum_bench' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindBench'))}</option>
              <option value="round_bench" ${procKind === 'round_bench' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindRoundBench'))}</option>
              <option value="wooden_bench" ${procKind === 'wooden_bench' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindWoodenBench'))}</option>
              <option value="l_bench" ${procKind === 'l_bench' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindLBench'))}</option>
              <option value="lounge_chair" ${procKind === 'lounge_chair' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindLoungeChair'))}</option>
              <option value="plant_pot" ${procKind === 'plant_pot' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindPlantPot'))}</option>
              <option value="planter_box" ${procKind === 'planter_box' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindPlanterBox'))}</option>
              <option value="olive_tree" ${procKind === 'olive_tree' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindOliveTree'))}</option>
              <option value="fiddle_leaf_fig" ${procKind === 'fiddle_leaf_fig' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindFiddleLeafFig'))}</option>
              <option value="monstera_plant" ${procKind === 'monstera_plant' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindMonsteraPlant'))}</option>
              <option value="snake_plant" ${procKind === 'snake_plant' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindSnakePlant'))}</option>
              <option value="bamboo_planter" ${procKind === 'bamboo_planter' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindBambooPlanter'))}</option>
              <option value="dried_branch_vase" ${procKind === 'dried_branch_vase' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindDriedBranchVase'))}</option>
              <option value="info_kiosk" ${procKind === 'info_kiosk' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindInfoKiosk'))}</option>
              <option value="sculpture_platform" ${procKind === 'sculpture_platform' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindSculpturePlatform'))}</option>
              <option value="sculpture_pedestal" ${procKind === 'sculpture_pedestal' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindSculpturePedestal'))}</option>
              <option value="display_vitrine" ${procKind === 'display_vitrine' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindDisplayVitrine'))}</option>
              <option value="reception_desk" ${procKind === 'reception_desk' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindReceptionDesk'))}</option>
              <option value="floor_lamp" ${procKind === 'floor_lamp' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindFloorLamp'))}</option>
              <option value="stanchion_barrier" ${procKind === 'stanchion_barrier' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindStanchionBarrier'))}</option>
              <option value="catalog_table" ${procKind === 'catalog_table' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindCatalogTable'))}</option>
              <option value="easel_display" ${procKind === 'easel_display' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindEaselDisplay'))}</option>
              <option value="wall_divider" ${procKind === 'wall_divider' ? 'selected' : ''}>${escapeHtml(t('backoffice.decorations.kindWallDivider'))}</option>
            </select>
          </div>
          <div class="bo-field" data-dec-for="gltf">
            <label>${escapeHtml(t('backoffice.decorations.modelFile'))}</label>
            ${renderFileDropzone({ name: 'modelFile', accept: '.glb,.gltf', t })}
            ${renderMeshEditorActions({
              slot: 'decoration',
              hasExistingModel: Boolean(selected?.modelAssetId),
              t,
            })}
          </div>
        </fieldset>

        <fieldset class="bo-fieldset" data-dec-for="decal video">
          <legend>${escapeHtml(t('backoffice.decorations.decalSection'))}</legend>
          <div class="bo-field" data-dec-for="video">
            <label>${escapeHtml(t('backoffice.decorations.videoFile'))}</label>
            ${renderFileDropzone({ name: 'videoFile', accept: 'video/mp4,video/webm,.mp4,.webm', t })}
          </div>
          <div class="bo-checkbox-row" data-dec-for="video">
            <label><input name="videoLoop" type="checkbox" ${selected?.videoLoop !== false ? 'checked' : ''} /> ${escapeHtml(t('backoffice.decorations.videoLoop'))}</label>
            <label><input name="videoMuted" type="checkbox" ${selected?.videoMuted !== false ? 'checked' : ''} /> ${escapeHtml(t('backoffice.decorations.videoMuted'))}</label>
            <label><input name="videoAutoplay" type="checkbox" ${selected?.videoAutoplay !== false ? 'checked' : ''} /> ${escapeHtml(t('backoffice.decorations.videoAutoplay'))}</label>
          </div>
          <div class="bo-field" data-dec-for="decal">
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
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.decorations.decalTextureFile'))}</label>
            ${renderFileDropzone({ name: 'decalTextureFile', accept: 'image/*', currentImageUrl: decalTextureUrl, t })}
          </div>
          <div class="bo-row bo-row--compact">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.decalWidthMeters'))}</label><input name="decalWidthMeters" type="number" step="any" min="0.05" max="30" value="${String(selected?.decalWidthMeters ?? 1.2)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.decalHeightMeters'))}</label><input name="decalHeightMeters" type="number" step="any" min="0.05" max="30" value="${String(selected?.decalHeightMeters ?? 1.2)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.decalOpacity'))}</label><input name="decalOpacity" type="number" step="0.05" min="0.05" max="1" value="${String(selected?.decalOpacity ?? 1)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.decalTintColor'))}</label>${renderColorInput('decalTintColor', decalTint, '#ffffff')}</div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset" data-dec-for="text_mesh">
          <legend>${escapeHtml(t('backoffice.decorations.textMeshSection'))}</legend>
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.decorations.textContent'))}</label>
            <textarea name="textContent" rows="2" maxlength="1000">${escapeHtml(String(selected?.textContent ?? ''))}</textarea>
          </div>
          <div class="bo-row bo-row--2">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.decorations.textFont'))}</label>
              <select name="textFont">
                <option value="droid_sans_regular" ${(selected?.textFont ?? 'droid_sans_regular') === 'droid_sans_regular' ? 'selected' : ''}>Droid Sans Regular</option>
                <option value="droid_sans_bold" ${selected?.textFont === 'droid_sans_bold' ? 'selected' : ''}>Droid Sans Bold</option>
                <option value="kenney_future" ${selected?.textFont === 'kenney_future' ? 'selected' : ''}>Kenney Future</option>
              </select>
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.decorations.textMaterial'))}</label>
              <input type="hidden" name="decorationMaterialJson" value="${escapeHtml(JSON.stringify(selected?.materialConfig ?? { albedoColor: '#1f1f24', roughness: 0.38, metallic: 0.15, uvScale: 1 }))}" />
              <div style="display:flex;align-items:center;gap:8px;">
                <span class="bo-mat-chip" data-mat-chip="decorationText" style="background:${escapeHtml(String(((selected?.materialConfig as Record<string, unknown> | null)?.albedoColor) ?? '#1f1f24'))};width:22px;height:22px;border-radius:4px;border:1px solid rgba(0,0,0,0.2);display:inline-block;"></span>
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-edit-material="decorationText">${escapeHtml(t('backoffice.decorations.textMaterial'))}</button>
              </div>
            </div>
          </div>
          <div class="bo-row bo-row--3">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.textSize'))}</label><input name="textSize" type="number" step="0.05" min="0.05" max="10" value="${String(selected?.textSize ?? 0.45)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.textDepth'))}</label><input name="textDepth" type="number" step="0.01" min="0.005" max="2" value="${String(selected?.textDepth ?? 0.06)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.textResolution'))}</label><input name="textResolution" type="number" step="1" min="1" max="32" value="${String(selected?.textResolution ?? 8)}" /></div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset" data-dec-for="any">
          <legend>${escapeHtml(t('backoffice.decorations.placementSection'))}</legend>
          <div class="bo-row bo-row--2">
            <div class="bo-field" data-dec-for="gltf procedural"><label>${escapeHtml(t('backoffice.decorations.scale'))}</label><input name="scale" type="number" step="any" min="0.01" max="50" value="${String(selected?.scale ?? 1)}" required /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.decorations.rotationYDeg'))}</label><input name="rotationYDeg" type="number" step="any" min="0" max="360" value="${String(selected?.rotationYDeg ?? 0)}" /></div>
          </div>
          <div class="bo-checkbox-row">
            <label><input name="collidable" type="checkbox" ${collidable ? 'checked' : ''} /> ${escapeHtml(t('backoffice.decorations.collidable'))}</label>
          </div>
          <div class="bo-row bo-row--2" data-dec-for="gltf procedural">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.decorations.alignX'))}</label>
              <input name="alignX" type="number" step="any" min="0" max="1" value="${String(selected?.alignX ?? 0.5)}" required />
              <div class="bo-align-presets">
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-set-field="alignX" data-set-val="0">${escapeHtml(t('backoffice.decorations.alignLeft'))}</button>
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-set-field="alignX" data-set-val="0.5">${escapeHtml(t('backoffice.decorations.alignCenter'))}</button>
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-set-field="alignX" data-set-val="1">${escapeHtml(t('backoffice.decorations.alignRight'))}</button>
              </div>
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.decorations.alignZ'))}</label>
              <input name="alignZ" type="number" step="any" min="0" max="1" value="${String(selected?.alignZ ?? 0.5)}" required />
              <div class="bo-align-presets">
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-set-field="alignZ" data-set-val="0">${escapeHtml(t('backoffice.decorations.alignTop'))}</button>
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-set-field="alignZ" data-set-val="0.5">${escapeHtml(t('backoffice.decorations.alignCenter'))}</button>
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-set-field="alignZ" data-set-val="1">${escapeHtml(t('backoffice.decorations.alignBottom'))}</button>
              </div>
            </div>
          </div>
        </fieldset>

        <div class="bo-form-actions" data-dec-for="any">
          <button type="submit" class="bo-btn bo-btn--primary">${submitIcon} ${escapeHtml(submitLabel)}</button>
        </div>
      </form>
    `;
  }

  if (section === 'gallerists') {
    const theme = (selected?.themeConfig ?? {}) as Record<string, unknown>;
    const seo = (selected?.seoConfig ?? {}) as Record<string, unknown>;
    const logoUrl = typeof selected?.logoUrl === 'string' ? selected.logoUrl : '';
    const seoOgImageUrl =
      typeof selected?.seoOgImageUrl === 'string'
        ? selected.seoOgImageUrl
        : typeof seo.ogImageAssetId === 'string' && seo.ogImageAssetId
          ? `/api/assets/${seo.ogImageAssetId}/file`
          : '';
    const seoSocialLinksText = Array.isArray(seo.socialLinks)
      ? (seo.socialLinks as unknown[]).map((u) => String(u)).join('\n')
      : '';
    const seoIndexingEnabled = seo.indexingEnabled !== false;
    const rawRadius = Number(theme.borderRadiusPx);
    const borderRadiusPx = Number.isFinite(rawRadius) ? rawRadius : 10;
    return `
      <form class="bo-card" data-master-form>
        ${renderFormHeader(t('backoffice.gallerists.formEdit'))}
        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.gallerists.brandingSection'))}</legend>
          <div class="bo-row bo-row--3">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.title'))}</label><input name="title" required value="${escapeHtml(String(selected?.title ?? ''))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.subtitle'))}</label><input name="subtitle" value="${escapeHtml(String(selected?.subtitle ?? ''))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.ownerName'))}</label><input name="ownerName" value="${escapeHtml(String(selected?.ownerName ?? ''))}" /></div>
          </div>
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.gallerists.logoFile'))}</label>
            ${renderFileDropzone({
              name: 'logoFile',
              accept: 'image/*',
              currentImageUrl: logoUrl,
              currentLabel: String(selected?.title || t('backoffice.gallerists.logoFile')),
              previewVariant: 'logo',
              t,
            })}
          </div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.introHtml'))}</label>${renderHtmlEditorField('introHtml', String(selected?.introHtml ?? ''), t)}</div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.gallerists.contactSection'))}</legend>
          <div class="bo-row bo-row--3">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.contactEmail'))}</label><input name="contactEmail" type="email" autocomplete="email" value="${escapeHtml(String(selected?.contactEmail ?? ''))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.contactPhone'))}</label><input name="contactPhone" type="tel" autocomplete="tel" value="${escapeHtml(String(selected?.contactPhone ?? ''))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.website'))}</label><input name="website" type="url" autocomplete="url" placeholder="https://…" value="${escapeHtml(String(selected?.website ?? ''))}" /></div>
          </div>
          <div class="bo-row bo-row--2">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.address'))}</label><textarea name="address" rows="2" autocomplete="street-address">${escapeHtml(String(selected?.address ?? ''))}</textarea></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.openingHours'))}</label><textarea name="openingHours" rows="2">${escapeHtml(String(selected?.openingHours ?? ''))}</textarea></div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.gallerists.legalSection'))}</legend>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.imprintHtml'))}</label>${renderHtmlEditorField('imprintHtml', String(selected?.imprintHtml ?? ''), t)}</div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.gallerists.seoSection'))}</legend>
          <div class="bo-row bo-row--2">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.gallerists.seoMetaTitle'))}</label>
              <input name="seoMetaTitle" maxlength="160" placeholder="${escapeHtml(t('backoffice.gallerists.seoMetaTitlePlaceholder'))}" value="${escapeHtml(String(seo.metaTitle ?? ''))}" />
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.gallerists.seoTitleTemplate'))}</label>
              <input name="seoTitleTemplate" maxlength="120" placeholder="${escapeHtml(t('backoffice.gallerists.seoTitleTemplatePlaceholder'))}" value="${escapeHtml(String(seo.titleTemplate ?? ''))}" />
              <small class="bo-field-hint">${escapeHtml(t('backoffice.gallerists.seoTitleTemplateHint'))}</small>
            </div>
          </div>
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.gallerists.seoMetaDescription'))}</label>
            <textarea name="seoMetaDescription" rows="2" maxlength="320" placeholder="${escapeHtml(t('backoffice.gallerists.seoMetaDescriptionPlaceholder'))}">${escapeHtml(String(seo.metaDescription ?? ''))}</textarea>
            <small class="bo-field-hint">${escapeHtml(t('backoffice.gallerists.seoMetaDescriptionHint'))}</small>
          </div>
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.gallerists.seoOgImageFile'))}</label>
            ${renderFileDropzone({
              name: 'seoOgImageFile',
              accept: 'image/*',
              currentImageUrl: seoOgImageUrl,
              currentLabel: String(selected?.title || t('backoffice.gallerists.seoOgImageFile')),
              t,
            })}
            <small class="bo-field-hint">${escapeHtml(t('backoffice.gallerists.seoOgImageHint'))}</small>
          </div>
          <div class="bo-row bo-row--2">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.gallerists.seoSocialLinks'))}</label>
              <textarea name="seoSocialLinks" rows="3" placeholder="${escapeHtml(t('backoffice.gallerists.seoSocialLinksPlaceholder'))}">${escapeHtml(seoSocialLinksText)}</textarea>
              <small class="bo-field-hint">${escapeHtml(t('backoffice.gallerists.seoSocialLinksHint'))}</small>
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.gallerists.seoTwitterHandle'))}</label>
              <input name="seoTwitterHandle" maxlength="60" placeholder="${escapeHtml(t('backoffice.gallerists.seoTwitterHandlePlaceholder'))}" value="${escapeHtml(String(seo.twitterHandle ?? ''))}" />
              <div class="bo-checkbox-row" style="margin-top:12px;">
                <label>
                  <input name="seoIndexingEnabled" type="checkbox" ${seoIndexingEnabled ? 'checked' : ''} />
                  ${escapeHtml(t('backoffice.gallerists.seoIndexingEnabled'))}
                </label>
              </div>
              <small class="bo-field-hint">${escapeHtml(t('backoffice.gallerists.seoIndexingEnabledHint'))}</small>
            </div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.gallerists.homepageStyling'))}</legend>
          <div class="bo-row bo-row--3">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.backgroundColor'))}</label>${renderColorInput('backgroundColor', String(theme.backgroundColor ?? '#faf9f6'), '#faf9f6')}</div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.surfaceColor'))}</label>${renderColorInput('surfaceColor', String(theme.surfaceColor ?? '#ffffff'), '#ffffff')}</div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.textColor'))}</label>${renderColorInput('textColor', String(theme.textColor ?? '#18181b'), '#18181b')}</div>
          </div>
          <div class="bo-row bo-row--compact">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.primaryColor'))}</label>${renderColorInput('primaryColor', String(theme.primaryColor ?? '#111111'), '#111111')}</div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.accentColor'))}</label>${renderColorInput('accentColor', String(theme.accentColor ?? '#b45309'), '#b45309')}</div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.buttonColor'))}</label>${renderColorInput('buttonColor', String(theme.buttonColor ?? '#e4e4e7'), '#e4e4e7')}</div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.buttonTextColor'))}</label>${renderColorInput('buttonTextColor', String(theme.buttonTextColor ?? '#18181b'), '#18181b')}</div>
          </div>
          <div class="bo-row bo-row--3">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.headingFont'))}</label><input name="fontFamilyHeading" value="${escapeHtml(String(theme.fontFamilyHeading ?? 'Georgia, serif'))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.bodyFont'))}</label><input name="fontFamilyBody" value="${escapeHtml(String(theme.fontFamilyBody ?? 'system-ui, -apple-system, sans-serif'))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.gallerists.borderRadiusPx'))}</label><input name="borderRadiusPx" type="number" min="0" max="32" step="1" value="${escapeHtml(String(borderRadiusPx))}" /></div>
          </div>
        </fieldset>

        <div class="bo-form-actions">
          <button type="submit" class="bo-btn bo-btn--primary">${submitIcon} ${escapeHtml(submitLabel)}</button>
        </div>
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
        ${renderFormHeader(t(isEdit ? 'backoffice.artists.formEdit' : 'backoffice.artists.formCreate'))}
        ${editHeader}
        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.artists.profileSection'))}</legend>
          <div class="bo-row bo-row--2">
            <div class="bo-field"><label>${escapeHtml(t('columns.name'))}</label><input name="name" required value="${escapeHtml(String(selected?.name ?? ''))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('columns.slug'))}</label><input name="slug" required value="${escapeHtml(String(selected?.slug ?? ''))}" /></div>
          </div>
          <div class="bo-row bo-row--3">
            <div class="bo-field"><label>${escapeHtml(t('columns.email'))}</label><input name="email" type="email" autocomplete="email" placeholder="artist@example.com" value="${escapeHtml(String(selected?.email ?? ''))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.artists.location'))}</label><input name="location" value="${escapeHtml(String(selected?.location ?? ''))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.artists.website'))}</label><input name="website" type="url" autocomplete="url" placeholder="https://…" value="${escapeHtml(String(selected?.website ?? ''))}" /></div>
          </div>
          ${
            isEdit && selected?.email
              ? `<div class="bo-inline-actions" style="margin-bottom: 12px;">
                  <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-invite-artist-btn>
                    ${renderIcon('send', { size: 14 })} ${escapeHtml(t('backoffice.users.inviteArtist'))}
                  </button>
                </div>`
              : ''
          }
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.artists.avatarFile'))}</label>
            ${renderFileDropzone({
              name: 'avatarFile',
              accept: 'image/*',
              currentImageUrl: avatarUrl,
              currentLabel: String(selected?.name || ''),
              previewVariant: 'avatar',
              t,
            })}
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.artists.biographySection'))}</legend>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artists.shortBio'))}</label>${renderHtmlEditorField('shortBio', String(selected?.shortBio ?? ''), t)}</div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artists.bio'))}</label>${renderHtmlEditorField('bio', String(selected?.bio ?? ''), t)}</div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.artists.externalLinks'))}</legend>
          <div class="bo-links-list" data-artist-links-list>
            ${externalLinks
              .map(
                (link) => `
              <div class="bo-link-row" data-artist-link-row>
                <input name="linkLabel" type="text" placeholder="${escapeHtml(t('backoffice.artists.linkLabel'))}" value="${escapeHtml(link.label)}" />
                <input name="linkUrl" type="url" placeholder="${escapeHtml(t('backoffice.artists.linkUrl'))}" value="${escapeHtml(link.url)}" />
                <button type="button" class="bo-btn bo-btn--danger bo-btn--sm" data-remove-link-row aria-label="${escapeHtml(t('common.delete'))}">✕</button>
              </div>
            `,
              )
              .join('')}
          </div>
          <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" style="margin-bottom:8px;" data-add-link-row>${escapeHtml(t('backoffice.artists.addLink'))}</button>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.artists.commissionSection'))}</legend>
          ${renderAlert({ variant: 'info', compact: true, message: t('backoffice.artists.defaultCommissionHint') })}
          <div class="bo-row bo-row--2">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.artists.defaultCommissionPct'))}</label>
              <input name="defaultCommissionPct" type="number" min="0" max="100" step="0.1" value="${typeof selected?.defaultCommissionBps === 'number' ? escapeHtml(String(selected.defaultCommissionBps / 100)) : ''}" />
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.artists.commissionBase'))}</label>
              <select name="commissionBase">
                <option value="">${escapeHtml(t('common.none'))}</option>
                ${(['net_after_tax', 'gross', 'net_after_fees'] as const)
                  .map(
                    (b) =>
                      `<option value="${b}" ${selected?.commissionBase === b ? 'selected' : ''}>${escapeHtml(t(`commissionBase.${b}`))}</option>`,
                  )
                  .join('')}
              </select>
            </div>
          </div>
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.artists.agreementNote'))}</label>
            <textarea name="agreementNote" rows="2">${escapeHtml(String(selected?.agreementNote ?? ''))}</textarea>
          </div>
        </fieldset>

        <div class="bo-form-actions">
          <button type="submit" class="bo-btn bo-btn--primary">${submitIcon} ${escapeHtml(submitLabel)}</button>
        </div>
      </form>
    `;
  }

  if (section === 'artworks') {
    const artworkKind = isEdit ? String(selected?.kind ?? 'painting') : '';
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
    const currentArtworkImageUrl =
      selected && selected.kind === 'painting' && typeof selected.primaryAssetUrl === 'string'
        ? selected.primaryAssetUrl
        : null;
    return `
      <form class="bo-card" data-master-form data-artwork-mode="${isEdit ? 'edit' : 'create'}">
        ${renderFormHeader(t(isEdit ? 'backoffice.artworks.formEdit' : 'backoffice.artworks.formCreate'))}
        ${editHeader}

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.artworks.basicsSection'))}</legend>
          <div class="bo-row bo-row--2">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.kind'))}</label>
              <select name="kind" required>
                ${!isEdit ? `<option value="" ${artworkKind === '' ? 'selected' : ''} disabled>${escapeHtml(t('backoffice.artworks.selectKindPlaceholder'))}</option>` : ''}
                <option value="painting" ${artworkKind === 'painting' ? 'selected' : ''}>${escapeHtml(t('artworkKind.painting'))}</option>
                <option value="sculpture" ${artworkKind === 'sculpture' ? 'selected' : ''}>${escapeHtml(t('artworkKind.sculpture'))}</option>
                <option value="video" ${artworkKind === 'video' ? 'selected' : ''}>${escapeHtml(t('artworkKind.video'))}</option>
              </select>
            </div>
            <div class="bo-field" data-artwork-for="any"><label>${escapeHtml(t('backoffice.artworks.artist'))}</label>
              <select name="artistId" required>${refs.artistsList.map((a) => `<option value="${a.id}" ${selected?.artistId === a.id ? 'selected' : ''}>${escapeHtml(String(a.name))}</option>`).join('')}</select>
            </div>
          </div>
          <div class="bo-row bo-row--3" data-artwork-for="any">
            <div class="bo-field"><label>${escapeHtml(t('columns.title'))}</label><input name="title" required value="${escapeHtml(String(selected?.title ?? ''))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('columns.slug'))}</label><input name="slug" required value="${escapeHtml(String(selected?.slug ?? ''))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.workNumber'))}</label><input name="workNumber" maxlength="80" value="${escapeHtml(String(selected?.workNumber ?? ''))}" /></div>
          </div>
          <div class="bo-row bo-row--3" data-artwork-for="any">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.artworks.medium'))}</label>
              <input name="medium" list="bo-medium-presets" placeholder="${escapeHtml(t('backoffice.artworks.mediumPlaceholder'))}" value="${escapeHtml(String(selected?.medium ?? ''))}" />
              <datalist id="bo-medium-presets">
                ${mediumPresetKeys.map((k) => `<option value="${escapeHtml(t(k))}"></option>`).join('')}
              </datalist>
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.artworks.year'))}</label>
              <input name="year" maxlength="40" placeholder="${escapeHtml(t('backoffice.artworks.yearPlaceholder'))}" value="${escapeHtml(String(selected?.year ?? ''))}" />
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.artworks.editionSize'))}</label>
              <input name="editionSize" type="number" min="1" step="1" value="${String(selected?.editionSize ?? 1)}" required />
            </div>
          </div>
          <div class="bo-field" data-artwork-for="any">
            <label>${escapeHtml(t('backoffice.artworks.description'))}</label>
            ${renderHtmlEditorField('description', String(selected?.description ?? ''), t, {
              actionsHtml: renderGenerateDescriptionButton(t, { hidden: true }),
            })}
          </div>
        </fieldset>

        <fieldset class="bo-fieldset" data-artwork-for="any">
          <legend>${escapeHtml(t('backoffice.artworks.mediaSection'))}</legend>
          <div class="bo-field">
            <label>${escapeHtml(t(isEdit ? 'backoffice.artworks.assetFileOptionalOnEdit' : 'backoffice.artworks.assetFile'))}</label>
            ${renderFileDropzone({
              name: 'assetFile',
              required: !isEdit,
              currentImageUrl: currentArtworkImageUrl,
              currentLabel: String(selected?.title || ''),
              t,
            })}
            ${renderMeshEditorActions({
              slot: 'sculpture',
              hasExistingModel: Boolean(
                selected?.kind === 'sculpture' && (selected?.primaryAssetId || selected?.primaryAssetUrl),
              ),
              conditionalAttr: 'data-artwork-for="sculpture"',
              t,
            })}
          </div>
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.artworks.audioGuideFile'))}</label>
            <input name="audioGuideFile" type="file" accept=".mp3,.ogg,audio/mpeg,audio/ogg" />
            <small class="bo-hint">${escapeHtml(t('backoffice.artworks.audioGuideHint'))}</small>
            ${
              selected?.audioGuideAssetId
                ? `<div style="margin-top:6px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                    <audio controls preload="metadata" src="/api/assets/${escapeHtml(String(selected.audioGuideAssetId))}/file" style="height:32px;max-width:260px;"></audio>
                    <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;">
                      <input type="checkbox" name="removeAudioGuide" />
                      ${escapeHtml(t('backoffice.artworks.audioGuideRemove'))}
                    </label>
                  </div>`
                : ''
            }
          </div>
          <div class="bo-field" data-artwork-for="painting"><label>${escapeHtml(t('backoffice.artworks.defaultFrame'))}</label>
            <select name="defaultFrameId"><option value="">${escapeHtml(t('backoffice.artworks.noFrame'))}</option>${refs.framesList.map((f) => `<option value="${f.id}" ${selected?.defaultFrameId === f.id ? 'selected' : ''}>${escapeHtml(String(f.name))}</option>`).join('')}</select>
          </div>
          <div class="bo-field" data-artwork-for="sculpture"><label>${escapeHtml(t('backoffice.artworks.defaultPedestal'))}</label>
            <select name="defaultPedestalId"><option value="">${escapeHtml(t('backoffice.artworks.noPedestal'))}</option>${refs.pedestalsList.map((p) => `<option value="${p.id}" ${selected?.defaultPedestalId === p.id ? 'selected' : ''}>${escapeHtml(String(p.name))}</option>`).join('')}</select>
          </div>
          <details class="bo-details" data-artwork-for="painting" style="margin-top:6px;">
            <summary>
              <span>${escapeHtml(t('backoffice.artworks.imageOptimizationSection'))}</span>
              <span class="bo-details-tag">${escapeHtml(t('backoffice.forms.optionalTag'))}</span>
            </summary>
            <div class="bo-details-body">
              <div class="bo-row bo-row--3">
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
                    <option value="1024">${escapeHtml(t('backoffice.artworks.imageMaxDim1024'))}</option>
                    <option value="2048" selected>${escapeHtml(t('backoffice.artworks.imageMaxDim2048'))}</option>
                    <option value="4096">${escapeHtml(t('backoffice.artworks.imageMaxDim4096'))}</option>
                    <option value="0">${escapeHtml(t('backoffice.artworks.imageMaxDimOriginal'))}</option>
                  </select>
                </div>
                <div class="bo-field">
                  <label>${escapeHtml(t('backoffice.artworks.imageQuality'))}</label>
                  <input name="imageQuality" type="number" min="40" max="100" step="1" value="90" />
                </div>
              </div>
            </div>
          </details>
        </fieldset>

        <fieldset class="bo-fieldset" data-artwork-for="any">
          <legend>${escapeHtml(t('backoffice.artworks.dimensionsSection'))}</legend>
          <div class="bo-row bo-row--3">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.widthCm'))}</label><input name="widthCm" type="number" step="any" value="${String(selected?.widthCm ?? 100)}" required /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.heightCm'))}</label><input name="heightCm" type="number" step="any" value="${String(selected?.heightCm ?? 80)}" required /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.depthCm'))}</label><input name="depthCm" type="number" step="any" value="${String(selected?.depthCm ?? 3)}" required /></div>
          </div>
          <div class="bo-checkbox-row" data-artwork-for="painting">
            <label><input name="keepAspectRatio" type="checkbox" checked /> ${escapeHtml(t('backoffice.artworks.keepAspectRatio'))}</label>
          </div>
          <div class="bo-row bo-row--2" data-artwork-for="painting">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.cornerRadiusMm'))}</label><input name="cornerRadiusMm" type="number" min="0" max="200" step="any" value="${String(selected?.cornerRadiusMm ?? 3)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.canvasColor'))}</label>${renderColorInput('canvasColor', String(selected?.canvasColor ?? '#e6e2d8'), '#e6e2d8')}</div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset" data-artwork-for="any">
          <legend>${escapeHtml(t('backoffice.artworks.salesSection'))}</legend>
          <div class="bo-row bo-row--3">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.saleStatus'))}</label>
              <select name="saleStatus">
                ${(['for_sale', 'not_for_sale', 'reserved', 'sold'] as const)
                  .map((s) => `<option value="${s}" ${selected?.saleStatus === s ? 'selected' : ''}>${escapeHtml(t(`saleStatus.${s}`))}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.priceEur'))}</label><input name="priceEur" type="number" step="1" value="${escapeHtml(priceEur)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.shippingCostEur'))}</label><input name="shippingCostEur" type="number" min="0" step="0.01" value="${typeof selected?.shippingCostCents === 'number' ? escapeHtml(String(selected.shippingCostCents / 100)) : ''}" /></div>
          </div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.artworks.externalBuyUrl'))}</label><input name="externalBuyUrl" type="url" placeholder="https://…" value="${escapeHtml(String(selected?.externalBuyUrl ?? ''))}" /></div>
          <div class="bo-checkbox-row">
            <label>
              <input name="directBuyEnabled" type="checkbox" ${selected?.directBuyEnabled ? 'checked' : ''} />
              ${escapeHtml(t('backoffice.artworks.directBuyEnabled'))}
            </label>
          </div>
        </fieldset>

        <div class="bo-form-actions" data-artwork-for="any">
          <button type="submit" class="bo-btn bo-btn--primary">${submitIcon} ${escapeHtml(submitLabel)}</button>
        </div>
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
  const walkSpeed =
    typeof scene.walkSpeed === 'number' && Number.isFinite(scene.walkSpeed)
      ? scene.walkSpeed
      : 1.3;
  const guidedTourDwellSeconds =
    typeof scene.guidedTourDwellSeconds === 'number' && Number.isFinite(scene.guidedTourDwellSeconds)
      ? scene.guidedTourDwellSeconds
      : 5;
  const guidedTourTurnSpeedDegPerSec =
    typeof scene.guidedTourTurnSpeedDegPerSec === 'number' &&
    Number.isFinite(scene.guidedTourTurnSpeedDegPerSec)
      ? scene.guidedTourTurnSpeedDegPerSec
      : 32;
  const guidedTourTurnArcMeters =
    typeof scene.guidedTourTurnArcMeters === 'number' &&
    Number.isFinite(scene.guidedTourTurnArcMeters)
      ? scene.guidedTourTurnArcMeters
      : 0.6;
  const autostartTour = scene.autostartTour === true;
  const invertTouchControls = scene.invertTouchControls === true;
  const tourOrderModes: readonly TourOrderMode[] = [
    'room_clockwise',
    'room_counterclockwise',
    'nearest_neighbor',
    'manual',
  ];
  const tourOrderMode: TourOrderMode =
    typeof scene.tourOrderMode === 'string' &&
    (tourOrderModes as readonly string[]).includes(scene.tourOrderMode)
      ? (scene.tourOrderMode as TourOrderMode)
      : 'room_clockwise';
  const ambientAudioPlaylist: AmbientAudioTrack[] = Array.isArray(scene.ambientAudioPlaylist)
    ? (scene.ambientAudioPlaylist as AmbientAudioTrack[])
    : [];
  const ambientAudioVolume =
    typeof scene.ambientAudioVolume === 'number' && Number.isFinite(scene.ambientAudioVolume)
      ? scene.ambientAudioVolume
      : 0.35;
  const posterUrl =
    typeof selected?.posterUrl === 'string'
      ? selected.posterUrl
      : selected?.posterAssetId
        ? `/api/assets/${String(selected.posterAssetId)}/file`
        : null;
  const termsOverride = (selected?.purchaseTermsOverride as Record<string, unknown> | undefined) ?? {};
  const hasTermsOverrides = Boolean(
    termsOverride.termsDe ||
      termsOverride.termsEn ||
      termsOverride.shippingNoteDe ||
      termsOverride.shippingNoteEn ||
      termsOverride.pickupInfoDe ||
      termsOverride.pickupInfoEn,
  );
  return `
    <form class="bo-card" data-master-form>
      ${renderFormHeader(t(isEdit ? 'backoffice.exhibitions.formEdit' : 'backoffice.exhibitions.formCreate'))}
      ${editHeader}
      <fieldset class="bo-fieldset">
        <legend>${escapeHtml(t('backoffice.exhibitions.basicsSection'))}</legend>
        <div class="bo-row bo-row--2">
          <div class="bo-field"><label>${escapeHtml(t('columns.title'))}</label><input name="title" required value="${escapeHtml(String(selected?.title ?? ''))}" /></div>
          <div class="bo-field"><label>${escapeHtml(t('columns.slug'))}</label><input name="slug" required value="${escapeHtml(String(selected?.slug ?? ''))}" /></div>
        </div>
        ${renderExhibitionSubtitleField(selected?.subtitle, t)}
        <div class="bo-row bo-row--2">
          <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.gallery'))}</label>
            <select name="galleryId" required>${refs.galleriesList.map((g) => `<option value="${g.id}" ${selected?.galleryId === g.id ? 'selected' : ''}>${escapeHtml(String(g.name))}</option>`).join('')}</select>
          </div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.status'))}</label>
            <select name="status">
              ${(['published', 'draft', 'scheduled', 'archived'] as const)
                .map((s) => `<option value="${s}" ${selected?.status === s ? 'selected' : ''}>${escapeHtml(t(`exhibitionStatus.${s}`))}</option>`)
                .join('')}
            </select>
          </div>
        </div>
        <div class="bo-row bo-row--2">
          <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.visibility'))}</label>
            <select name="visibility" data-exhibition-visibility>
              ${(['public', 'unlisted', 'password'] as const)
                .map((v) => `<option value="${v}" ${(selected?.visibility ?? 'public') === v ? 'selected' : ''}>${escapeHtml(t(`exhibitionVisibility.${v}`))}</option>`)
                .join('')}
            </select>
          </div>
          <div class="bo-field" data-access-code-field style="${(selected?.visibility ?? 'public') === 'password' ? '' : 'display:none'}">
            <label>${escapeHtml(t('backoffice.exhibitions.accessCode'))}</label>
            <input name="accessCode" type="password" minlength="4" maxlength="100" autocomplete="new-password" placeholder="${escapeHtml(t('backoffice.exhibitions.accessCodePlaceholder'))}" />
            ${selected?.id ? `<small class="bo-hint">${escapeHtml(t('backoffice.exhibitions.accessCodeHint'))}</small>` : ''}
          </div>
        </div>
        <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.description'))}</label><textarea name="description" rows="2">${escapeHtml(String(selected?.description ?? ''))}</textarea></div>
      </fieldset>

      <fieldset class="bo-fieldset">
        <legend>${escapeHtml(t('backoffice.exhibitions.mediaSection'))}</legend>
        <div class="bo-field">
          <label>${escapeHtml(t('backoffice.exhibitions.posterFile'))}</label>
          ${renderFileDropzone({
            name: 'posterFile',
            accept: 'image/*',
            currentImageUrl: posterUrl,
            currentLabel: String(selected?.title || ''),
            t,
          })}
        </div>
      </fieldset>

      ${renderAudioPlaylistFieldset(ambientAudioPlaylist, ambientAudioVolume, t)}

      <fieldset class="bo-fieldset">
        <legend>${escapeHtml(t('backoffice.exhibitions.themeSection'))}</legend>
        <div class="bo-row bo-row--3">
          <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.primaryColor'))}</label>${renderColorInput('primaryColor', String(theme.primaryColor ?? '#111111'), '#111111')}</div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.accentColor'))}</label>${renderColorInput('accentColor', String(theme.accentColor ?? '#b45309'), '#b45309')}</div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.guiBackgroundColor'))}</label>${renderColorInput('surfaceColor', String(theme.surfaceColor ?? '#ffffff'), '#ffffff')}</div>
        </div>
        <div class="bo-row bo-row--3">
          <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.buttonColor'))}</label>${renderColorInput('buttonColor', String(theme.buttonColor ?? '#e4e4e7'), '#e4e4e7')}</div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.buttonTextColor'))}</label>${renderColorInput('buttonTextColor', String(theme.buttonTextColor ?? '#18181b'), '#18181b')}</div>
          <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.headingFont'))}</label><input name="fontFamilyHeading" value="${escapeHtml(String(theme.fontFamilyHeading ?? 'Georgia, serif'))}" /></div>
        </div>
      </fieldset>

      <fieldset class="bo-fieldset">
        <legend>${escapeHtml(t('backoffice.exhibitions.artworkTitleTextSection'))}</legend>
        <div class="bo-checkbox-row">
          <label>
            <input name="artworkTitleTextEnabled" type="checkbox" data-artwork-title-text-toggle ${Boolean((scene.artworkTitleText as Record<string, unknown> | undefined)?.enabled) ? 'checked' : ''} />
            ${escapeHtml(t('backoffice.exhibitions.artworkTitleTextEnabled'))}
          </label>
        </div>
        <div data-artwork-title-text-fields style="${Boolean((scene.artworkTitleText as Record<string, unknown> | undefined)?.enabled) ? '' : 'display:none'};margin-top:8px;">
          <div class="bo-row bo-row--3">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.exhibitions.artworkTitleTextColor'))}</label>
              ${renderColorInput('artworkTitleTextColor', String((scene.artworkTitleText as Record<string, unknown> | undefined)?.color ?? '#222226'), '#222226')}
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.exhibitions.artworkTitleTextFont'))}</label>
              <select name="artworkTitleTextFont">
                <option value="droid_sans_regular" ${((scene.artworkTitleText as Record<string, unknown> | undefined)?.font ?? 'droid_sans_regular') === 'droid_sans_regular' ? 'selected' : ''}>Droid Sans Regular</option>
                <option value="droid_sans_bold" ${(scene.artworkTitleText as Record<string, unknown> | undefined)?.font === 'droid_sans_bold' ? 'selected' : ''}>Droid Sans Bold</option>
                <option value="kenney_future" ${(scene.artworkTitleText as Record<string, unknown> | undefined)?.font === 'kenney_future' ? 'selected' : ''}>Kenney Future</option>
              </select>
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.exhibitions.artworkTitleTextAlign'))}</label>
              <select name="artworkTitleTextAlign">
                <option value="left" ${((scene.artworkTitleText as Record<string, unknown> | undefined)?.horizontalAlign ?? 'left') === 'left' ? 'selected' : ''}>${escapeHtml(t('backoffice.exhibitions.artworkTitleTextAlignLeft'))}</option>
                <option value="center" ${(scene.artworkTitleText as Record<string, unknown> | undefined)?.horizontalAlign === 'center' ? 'selected' : ''}>${escapeHtml(t('backoffice.exhibitions.artworkTitleTextAlignCenter'))}</option>
                <option value="right" ${(scene.artworkTitleText as Record<string, unknown> | undefined)?.horizontalAlign === 'right' ? 'selected' : ''}>${escapeHtml(t('backoffice.exhibitions.artworkTitleTextAlignRight'))}</option>
              </select>
            </div>
          </div>
          <div class="bo-row bo-row--3">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.exhibitions.artworkTitleTextSizeCm'))}</label>
              <input name="artworkTitleTextSizeCm" type="number" step="0.5" min="1" max="100" value="${String((scene.artworkTitleText as Record<string, unknown> | undefined)?.sizeCm ?? 6)}" />
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.exhibitions.artworkTitleTextDepthCm'))}</label>
              <input name="artworkTitleTextDepthCm" type="number" step="0.1" min="0.1" max="20" value="${String((scene.artworkTitleText as Record<string, unknown> | undefined)?.depthCm ?? 1)}" />
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.exhibitions.artworkTitleTextResolution'))}</label>
              <input name="artworkTitleTextResolution" type="number" step="1" min="1" max="32" value="${String((scene.artworkTitleText as Record<string, unknown> | undefined)?.resolution ?? 8)}" />
            </div>
          </div>
        </div>
      </fieldset>

      <details class="bo-details">
        <summary>
          <span>${escapeHtml(t('backoffice.exhibitions.navigationSection'))}</span>
          <span class="bo-details-tag">${escapeHtml(t('backoffice.forms.advancedSection'))}</span>
        </summary>
        <div class="bo-details-body">
          <div class="bo-row bo-row--2">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.walkSpeed'))}</label><input name="walkSpeed" type="number" min="0.3" max="5" step="0.1" value="${escapeHtml(String(walkSpeed))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.tourOrderMode'))}</label>
              <select name="tourOrderMode">
                ${tourOrderModes
                  .map((m) => `<option value="${m}" ${tourOrderMode === m ? 'selected' : ''}>${escapeHtml(t(`backoffice.exhibitions.tourOrderMode.${m}` as TranslationKey))}</option>`)
                  .join('')}
              </select>
            </div>
          </div>
          <div class="bo-row bo-row--compact">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.guidedTourSpeed'))}</label><input name="guidedTourSpeed" type="number" min="0" max="5" step="0.1" value="${escapeHtml(String(guidedTourSpeed))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.guidedTourDwellSeconds'))}</label><input name="guidedTourDwellSeconds" type="number" min="0" max="120" step="0.5" value="${escapeHtml(String(guidedTourDwellSeconds))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.guidedTourTurnSpeed'))}</label><input name="guidedTourTurnSpeedDegPerSec" type="number" min="10" max="120" step="1" value="${escapeHtml(String(guidedTourTurnSpeedDegPerSec))}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.exhibitions.guidedTourTurnArc'))}</label><input name="guidedTourTurnArcMeters" type="number" min="0" max="2.5" step="0.1" value="${escapeHtml(String(guidedTourTurnArcMeters))}" /></div>
          </div>
          <div class="bo-checkbox-row">
            <label>
              <input name="autostartTour" type="checkbox" ${autostartTour ? 'checked' : ''} />
              ${escapeHtml(t('backoffice.exhibitions.autostartTour'))}
            </label>
            <label>
              <input name="invertTouchControls" type="checkbox" ${invertTouchControls ? 'checked' : ''} />
              ${escapeHtml(t('backoffice.exhibitions.invertTouchControls'))}
            </label>
          </div>
        </div>
      </details>

      <details class="bo-details">
        <summary>
          <span>${escapeHtml(t('backoffice.exhibitions.socialSection'))}</span>
          <span class="bo-details-tag">${escapeHtml(t('backoffice.forms.advancedSection'))}</span>
        </summary>
        <div class="bo-details-body">
          <div class="bo-checkbox-row">
            <label>
              <input name="guestbookEnabled" type="checkbox" ${scene.guestbookEnabled !== false ? 'checked' : ''} />
              ${escapeHtml(t('backoffice.exhibitions.guestbookEnabled'))}
            </label>
            <label>
              <input name="artworkCommentsEnabled" type="checkbox" ${scene.artworkCommentsEnabled !== false ? 'checked' : ''} />
              ${escapeHtml(t('backoffice.exhibitions.artworkCommentsEnabled'))}
            </label>
          </div>
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.exhibitions.guestbookModeration'))}</label>
            <select name="guestbookModeration">
              <option value="auto_approve" ${(scene.guestbookModeration ?? 'auto_approve') === 'auto_approve' ? 'selected' : ''}>${escapeHtml(t('backoffice.exhibitions.guestbookModerationAuto'))}</option>
              <option value="require_approval" ${scene.guestbookModeration === 'require_approval' ? 'selected' : ''}>${escapeHtml(t('backoffice.exhibitions.guestbookModerationManual'))}</option>
            </select>
          </div>
          <hr style="border:none;border-top:1px solid #e4e4e7;margin:10px 0;" />
          <div class="bo-checkbox-row">
            <label>
              <input name="multiplayerEnabled" type="checkbox" ${Boolean((scene.multiplayer as Record<string, unknown> | undefined)?.enabled) ? 'checked' : ''} />
              ${escapeHtml(t('backoffice.exhibitions.multiplayerEnabled'))}
            </label>
          </div>
          <div class="bo-checkbox-row">
            <label>
              <input name="multiplayerAllowChat" type="checkbox" ${(scene.multiplayer as Record<string, unknown> | undefined)?.allowChat !== false ? 'checked' : ''} />
              ${escapeHtml(t('backoffice.exhibitions.multiplayerAllowChat'))}
            </label>
            <label>
              <input name="multiplayerAllowVoice" type="checkbox" ${Boolean((scene.multiplayer as Record<string, unknown> | undefined)?.allowVoice) ? 'checked' : ''} />
              ${escapeHtml(t('backoffice.exhibitions.multiplayerAllowVoice'))}
            </label>
          </div>
          <div class="bo-row bo-row--2">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.exhibitions.multiplayerMaxParticipants'))}</label>
              <input name="multiplayerMaxParticipants" type="number" min="2" max="100" step="1" value="${String((scene.multiplayer as Record<string, unknown> | undefined)?.maxParticipants ?? 20)}" />
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.exhibitions.multiplayerAvatarStyle'))}</label>
              <select name="multiplayerAvatarStyle">
                ${(['minimal', 'visor', 'stylized', 'wooden_mannequin'] as const)
                  .map(
                    (st) =>
                      `<option value="${st}" ${((scene.multiplayer as Record<string, unknown> | undefined)?.avatarStyle ?? 'minimal') === st ? 'selected' : ''}>${escapeHtml(t(`backoffice.exhibitions.avatarStyle.${st}` as TranslationKey))}</option>`,
                  )
                  .join('')}
              </select>
            </div>
          </div>
        </div>
      </details>

      <fieldset class="bo-fieldset">
        <legend>${escapeHtml(t('backoffice.exhibitions.commerceSection'))}</legend>
        <div class="bo-field">
          <label>${escapeHtml(t('backoffice.exhibitions.commerceMode'))}</label>
          <select name="commerceMode">
            ${(['inquiry', 'showcase', 'external', 'direct_stripe', 'mixed'] as const)
              .map(
                (m) =>
                  `<option value="${m}" ${(selected?.commerceMode ?? 'inquiry') === m ? 'selected' : ''}>${escapeHtml(t(`commerceMode.${m}`))}</option>`,
              )
              .join('')}
          </select>
        </div>
        <div class="bo-checkbox-row">
          <label>
            <input name="hidePrices" type="checkbox" ${selected?.hidePrices ? 'checked' : ''} />
            ${escapeHtml(t('backoffice.exhibitions.hidePrices'))}
          </label>
          <label>
            <input name="allowGeneralInquiries" type="checkbox" ${selected?.allowGeneralInquiries !== false ? 'checked' : ''} />
            ${escapeHtml(t('backoffice.exhibitions.allowGeneralInquiries'))}
          </label>
        </div>
        <details class="bo-details" ${hasTermsOverrides ? 'open' : ''} style="margin-top:6px;">
          <summary>
            <span>${escapeHtml(t('backoffice.exhibitions.termsOverridesSection'))}</span>
            <span class="bo-details-tag">${escapeHtml(t('backoffice.forms.optionalTag'))}</span>
          </summary>
          <div class="bo-details-body">
            <div class="bo-row bo-row--2">
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.exhibitions.purchaseTermsDe'))}</label>
                <textarea name="purchaseTermsDe" rows="2">${escapeHtml(String(termsOverride.termsDe ?? ''))}</textarea>
              </div>
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.exhibitions.purchaseTermsEn'))}</label>
                <textarea name="purchaseTermsEn" rows="2">${escapeHtml(String(termsOverride.termsEn ?? ''))}</textarea>
              </div>
            </div>
            <div class="bo-row bo-row--2">
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.exhibitions.shippingNoteDe'))}</label>
                <textarea name="shippingNoteDe" rows="2">${escapeHtml(String(termsOverride.shippingNoteDe ?? ''))}</textarea>
              </div>
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.exhibitions.shippingNoteEn'))}</label>
                <textarea name="shippingNoteEn" rows="2">${escapeHtml(String(termsOverride.shippingNoteEn ?? ''))}</textarea>
              </div>
            </div>
            <div class="bo-row bo-row--2">
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.exhibitions.pickupInfoDe'))}</label>
                <textarea name="pickupInfoDe" rows="2">${escapeHtml(String(termsOverride.pickupInfoDe ?? ''))}</textarea>
              </div>
              <div class="bo-field">
                <label>${escapeHtml(t('backoffice.exhibitions.pickupInfoEn'))}</label>
                <textarea name="pickupInfoEn" rows="2">${escapeHtml(String(termsOverride.pickupInfoEn ?? ''))}</textarea>
              </div>
            </div>
          </div>
        </details>
      </fieldset>

      ${(() => {
        const exSeo = (selected?.seoConfig ?? {}) as Record<string, unknown>;
        const hasExSeo = Boolean(exSeo.metaTitle || exSeo.metaDescription || exSeo.noIndex);
        return `
      <details class="bo-details" ${hasExSeo ? 'open' : ''}>
        <summary>
          <span>${escapeHtml(t('backoffice.exhibitions.seoSection'))}</span>
          <span class="bo-details-tag">${escapeHtml(t('backoffice.forms.optionalTag'))}</span>
        </summary>
        <div class="bo-details-body">
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.exhibitions.seoMetaTitle'))}</label>
            <input name="seoMetaTitle" maxlength="160" placeholder="${escapeHtml(t('backoffice.exhibitions.seoMetaTitlePlaceholder'))}" value="${escapeHtml(String(exSeo.metaTitle ?? ''))}" />
          </div>
          <div class="bo-field">
            <label>${escapeHtml(t('backoffice.exhibitions.seoMetaDescription'))}</label>
            <textarea name="seoMetaDescription" rows="2" maxlength="320" placeholder="${escapeHtml(t('backoffice.exhibitions.seoMetaDescriptionPlaceholder'))}">${escapeHtml(String(exSeo.metaDescription ?? ''))}</textarea>
          </div>
          <div class="bo-checkbox-row">
            <label>
              <input name="seoNoIndex" type="checkbox" ${exSeo.noIndex === true ? 'checked' : ''} />
              ${escapeHtml(t('backoffice.exhibitions.seoNoIndex'))}
            </label>
          </div>
          <small class="bo-field-hint">${escapeHtml(t('backoffice.exhibitions.seoNoIndexHint'))}</small>
        </div>
      </details>`;
      })()}

      <div class="bo-form-actions">
        <button type="submit" class="bo-btn bo-btn--primary">${submitIcon} ${escapeHtml(submitLabel)}</button>
        <button type="submit" class="bo-btn bo-btn--secondary" data-save-and-open-editor>${renderIcon('compass', { size: 15 })} ${escapeHtml(t('backoffice.exhibitions.saveAndHang'))}</button>
      </div>
    </form>
  `;
}

function renderPaginatedTable(
  section: SectionId,
  controller: ListController,
  columns: ColumnDef[],
  refs: { artistsList: ApiEntity[] },
  options: { showMasterForm: boolean; isCreateFormOpen: boolean },
): string {
  const titleKey = `backoffice.${section}.listTitle` as TranslationKey;
  const canDelete = section !== 'inquiries' && section !== 'subscribers';
  const showActionsCol = canDelete;
  const hasAnyFilters = Object.keys(controller.filters).length > 0;
  const hasColumnFilters = columns.some((col) => Boolean(col.filter));
  const showListHelp = !options.showMasterForm;

  const createTitleKey = `backoffice.${section}.formCreate` as TranslationKey;
  const isCreateExpanded = options.isCreateFormOpen && !controller.selectedItem;
  const createBtnHtml = canCreateInSection(section)
    ? `<button type="button" class="bo-btn bo-btn--primary bo-btn--sm" data-open-create-form aria-expanded="${isCreateExpanded ? 'true' : 'false'}" aria-controls="bo-master-form-region" title="${escapeHtml(t(createTitleKey))}">${renderIcon('plus', { size: 15 })} ${escapeHtml(t('common.create'))}</button>`
    : '';

  const activeArtistFilter = controller.filters.artistId ?? '';
  const artistFilterHtml =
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

  const batchImportBtnHtml =
    section === 'artworks'
      ? `<button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-open-batch-import title="${escapeHtml(t('backoffice.artworks.batchImportButton'))}">${renderIcon('folder-up', { size: 15 })} ${escapeHtml(t('backoffice.artworks.batchImportButton'))}</button>`
      : section === 'decorations'
        ? `<button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-open-procedural-presets-assistant title="${escapeHtml(t('backoffice.decorations.presetAssistantTitle'))}">${renderIcon('sparkles', { size: 15 })} ${escapeHtml(t('backoffice.decorations.presetAssistantButton'))}</button>`
        : '';

  const filterBarHtml = `
    <div class="bo-list-controls">
      ${createBtnHtml}
      ${batchImportBtnHtml}
      ${artistFilterHtml}
      ${
        hasAnyFilters
          ? `<button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-reset-filters aria-label="${escapeHtml(t('backoffice.filters.reset'))}" title="${escapeHtml(t('backoffice.filters.reset'))}">${renderIcon('rotate-ccw', { size: 14 })}</button>`
          : ''
      }
      ${showListHelp ? renderHelpButton(section, t) : ''}
    </div>
  `;

  const filterRowHtml = hasColumnFilters
    ? `<tr class="bo-filter-row">
        ${columns
          .map((col) => {
            if (!col.filter) return '<th></th>';
            const paramKey = col.filter.param ?? col.key;
            const currentVal = controller.filters[paramKey] ?? '';
            const ariaLabel = `${t(col.labelKey)} ${t('backoffice.filters.placeholder')}`;
            if (col.filter.kind === 'select') {
              return `<th>
                <select class="bo-col-filter" data-col-filter="${escapeHtml(paramKey)}" aria-label="${escapeHtml(ariaLabel)}">
                  <option value="">${escapeHtml(t('backoffice.filters.all'))}</option>
                  ${col.filter.options
                    .map(
                      (opt) =>
                        `<option value="${escapeHtml(opt.value)}" ${currentVal === opt.value ? 'selected' : ''}>${escapeHtml(t(opt.labelKey))}</option>`,
                    )
                    .join('')}
                </select>
              </th>`;
            }
            const inputType = col.filter.kind === 'number' ? 'number' : 'search';
            const placeholder = col.filter.kind === 'number' && col.filter.placeholderKey
              ? t(col.filter.placeholderKey)
              : t('backoffice.filters.placeholder');
            return `<th>
              <input
                class="bo-col-filter"
                type="${inputType}"
                ${inputType === 'number' ? 'step="any"' : ''}
                data-col-filter="${escapeHtml(paramKey)}"
                value="${escapeHtml(currentVal)}"
                placeholder="${escapeHtml(placeholder)}"
                aria-label="${escapeHtml(ariaLabel)}"
              />
            </th>`;
          })
          .join('')}
        ${showActionsCol ? '<th></th>' : ''}
      </tr>`
    : '';

  return `
    <div class="bo-card">
      <div class="bo-list-header">
        <h2 class="bo-list-title bo-heading-icon">${renderEntityIcon(section, { size: 18 })} ${escapeHtml(t(titleKey))} ${renderCountBadge(controller.total)}</h2>
        ${filterBarHtml}
      </div>
      <div class="bo-table-wrap">
      <table class="bo-table">
        <thead>
          <tr>
            ${columns
              .map((col) => {
                const colIcon = renderPropertyIcon(col.key, { size: 13 });
                const colLabel = `${colIcon}${colIcon ? ' ' : ''}${escapeHtml(t(col.labelKey))}`;
                if (!col.sortable) return `<th><span class="bo-th-inner">${colLabel}</span></th>`;
                const isSorted = controller.sortBy === col.key;
                const arrow = isSorted ? (controller.sortDir === 'asc' ? ' ▲' : ' ▼') : '';
                return `<th><button type="button" class="bo-sort-btn" data-sort-col="${col.key}" title="${escapeHtml(t(col.labelKey))}">${colLabel}${arrow}</button></th>`;
              })
              .join('')}
            ${showActionsCol ? `<th>${escapeHtml(t('common.actions'))}</th>` : ''}
          </tr>
          ${filterRowHtml}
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
                  .map((col) => {
                    if (col.render) return `<td>${col.render(row)}</td>`;
                    const text = String(row[col.key] ?? t('common.none'));
                    return `<td>${col.primary ? renderPrimaryCell(text) : escapeHtml(text)}</td>`;
                  })
                  .join('')}
                ${
                  showActionsCol
                    ? `<td class="bo-table-actions">
                        ${
                          section === 'exhibitions'
                            ? `<a class="bo-btn bo-btn--primary bo-btn--sm bo-btn--icon" href="${escapeHtml(buildBackofficeUrl({ section: 'exhibitions', entityId: row.id, view: 'editor3d' }, BASE_PATH))}" data-open-editor="${row.id}" aria-label="${escapeHtml(t('backoffice.exhibitions.placeIn3d'))}" title="${escapeHtml(t('backoffice.exhibitions.placeIn3d'))}">${renderIcon('compass', { size: 15 })}</a><a class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" href="${escapeHtml(getExhibitionVisitUrl(window.location, String(row.slug ?? '')))}" target="${EXHIBITION_VISIT_WINDOW_NAME}" data-visit-exhibition aria-label="${escapeHtml(t('backoffice.exhibitions.visit'))}" title="${escapeHtml(t('backoffice.exhibitions.visit'))}">${renderIcon('external-link', { size: 15 })}</a><button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-qr-exhibition-slug="${escapeHtml(String(row.slug ?? ''))}" data-qr-exhibition-title="${escapeHtml(String(row.title ?? ''))}" aria-label="${escapeHtml(t('backoffice.qr.button'))}" title="${escapeHtml(t('backoffice.qr.button'))}">${renderIcon('qr-code', { size: 15 })}</button><button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-guestbook-exhibition-id="${row.id}" data-guestbook-exhibition-title="${escapeHtml(String(row.title ?? ''))}" aria-label="${escapeHtml(t('backoffice.guestbook.button'))}" title="${escapeHtml(t('backoffice.guestbook.button'))}">${renderIcon('book-open', { size: 15 })}</button><button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-pdf-exhibition-id="${row.id}" data-pdf-exhibition-title="${escapeHtml(String(row.title ?? ''))}" aria-label="${escapeHtml(t('backoffice.pdf.button'))}" title="${escapeHtml(t('backoffice.pdf.button'))}">${renderIcon('file-down', { size: 15 })}</button>`
                            : section === 'galleries'
                              ? `<a class="bo-btn bo-btn--primary bo-btn--sm bo-btn--icon" href="${escapeHtml(buildBackofficeUrl({ section: 'galleries', entityId: row.id, view: 'editor3d' }, BASE_PATH))}" data-open-gallery-editor="${row.id}" aria-label="${escapeHtml(t('backoffice.galleries.decorateIn3d'))}" title="${escapeHtml(t('backoffice.galleries.decorateIn3d'))}">${renderIcon('armchair', { size: 15 })}</a>`
                              : ''
                        }
                        ${
                          canDelete
                            ? `<button type="button" class="bo-btn bo-btn--danger bo-btn--sm bo-btn--icon" data-delete-id="${row.id}" aria-label="${escapeHtml(t('common.delete'))}" title="${escapeHtml(t('common.delete'))}">${renderIcon('trash', { size: 15 })}</button>`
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
      </div>
      <div class="bo-list-footer">
        <div class="bo-scroll-sentinel" data-scroll-sentinel>
          ${
            controller.hasMore
              ? `<span class="bo-muted">${escapeHtml(t('common.loadMore'))}</span>`
              : controller.total > 0
                ? `<span class="bo-muted">${escapeHtml(t('common.allLoaded', { count: controller.total }))}</span>`
                : ''
          }
        </div>
        <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon bo-back-to-top" data-back-to-top aria-label="${escapeHtml(t('common.backToTop'))}" title="${escapeHtml(t('common.backToTop'))}">
          ${renderIcon('arrow-up', { size: 15 })}
        </button>
      </div>
    </div>
  `;
}

function bindMasterFormEvents(
  main: HTMLElement,
  section: SectionId,
  controller: ListController,
  refs: {
    texturesList: ApiEntity[];
    wallTexturePresets?: WallTexturePresetItem[];
    floorTexturePresets?: FloorTexturePresetItem[];
    materialTexturePresets?: MaterialTexturePresetItem[];
  },
  onCloseForm: () => void,
  onAfterFormSaved: (
    updatedId: string | null,
    options?: { savedEntity?: ApiEntity; openEditorAfterSave?: boolean },
  ) => void,
): void {
  bindColorControls(main);
  decorateFormLabelsWithPropertyIcons(main);
  enhanceFormAccessibility(main);
  bindConditionalFieldGroups(main);
  activeDropzoneCleanup = bindFileDropzones(main, t);
  bindHtmlEditors(main, t);
  bindHelpTriggers(main, t);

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

    const sourceRadios = Array.from(main.querySelectorAll<HTMLInputElement>('input[name="textureSource"]'));
    const uploadPanel = main.querySelector<HTMLElement>('[data-texture-source-panel="upload"]');
    const wallPanel = main.querySelector<HTMLElement>('[data-texture-source-panel="wall"]');
    const floorPanel = main.querySelector<HTMLElement>('[data-texture-source-panel="floor"]');
    const materialPanel = main.querySelector<HTMLElement>('[data-texture-source-panel="material"]');
    const fileInput = main.querySelector<HTMLInputElement>('input[name="textureFile"]');
    const wallSelect = main.querySelector<HTMLSelectElement>('[data-texture-preset-select="wall"]');
    const floorSelect = main.querySelector<HTMLSelectElement>('[data-texture-preset-select="floor"]');
    const materialSelect = main.querySelector<HTMLSelectElement>('[data-texture-preset-select="material"]');
    const wallPreview = main.querySelector<HTMLImageElement>('[data-texture-preset-preview="wall"]');
    const floorPreview = main.querySelector<HTMLImageElement>('[data-texture-preset-preview="floor"]');
    const materialPreview = main.querySelector<HTMLImageElement>('[data-texture-preset-preview="material"]');

    if (sourceRadios.length > 0 && uploadPanel && wallPanel && floorPanel && materialPanel) {
      const syncTextureSource = () => {
        const selectedSource = sourceRadios.find((r) => r.checked)?.value ?? 'upload';
        uploadPanel.hidden = selectedSource !== 'upload';
        wallPanel.hidden = selectedSource !== 'wall';
        floorPanel.hidden = selectedSource !== 'floor';
        materialPanel.hidden = selectedSource !== 'material';
        if (fileInput) fileInput.required = selectedSource === 'upload';
        if (wallSelect) wallSelect.required = selectedSource === 'wall';
        if (floorSelect) floorSelect.required = selectedSource === 'floor';
        if (materialSelect) materialSelect.required = selectedSource === 'material';
      };
      syncTextureSource();
      sourceRadios.forEach((radio) => radio.addEventListener('change', syncTextureSource));
    }

    if (wallSelect && wallPreview) {
      wallSelect.addEventListener('change', () => {
        const val = wallSelect.value;
        if (val) {
          wallPreview.src = `/api/assets/wall-textures/${encodeURIComponent(val)}`;
          wallPreview.hidden = false;
        } else {
          wallPreview.removeAttribute('src');
          wallPreview.hidden = true;
        }
      });
    }

    if (floorSelect && floorPreview) {
      floorSelect.addEventListener('change', () => {
        const val = floorSelect.value;
        if (val) {
          floorPreview.src = `/api/assets/floor-textures/${encodeURIComponent(val)}`;
          floorPreview.hidden = false;
        } else {
          floorPreview.removeAttribute('src');
          floorPreview.hidden = true;
        }
      });
    }

    if (materialSelect && materialPreview) {
      materialSelect.addEventListener('change', () => {
        const val = materialSelect.value;
        if (val) {
          materialPreview.src = `/api/assets/material-textures/${encodeURIComponent(val)}`;
          materialPreview.hidden = false;
        } else {
          materialPreview.removeAttribute('src');
          materialPreview.hidden = true;
        }
      });
    }

    const previewImg = main.querySelector<HTMLImageElement>('[data-texture-preview-img]');
    const resolutionEl = main.querySelector<HTMLElement>('[data-texture-preview-resolution]');
    if (previewImg && resolutionEl && resolutionEl.textContent?.trim() === t('common.none')) {
      const updateNaturalRes = () => {
        if (previewImg.naturalWidth > 0 && previewImg.naturalHeight > 0) {
          resolutionEl.textContent = `${previewImg.naturalWidth} × ${previewImg.naturalHeight} px`;
        }
      };
      if (previewImg.complete) {
        updateNaturalRes();
      } else {
        previewImg.addEventListener('load', updateNaturalRes, { once: true });
      }
    }
  }

  main.querySelectorAll<HTMLButtonElement>('[data-cancel-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onCloseForm();
    });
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
    type GalleryMatSlot =
      | 'floor'
      | 'wall'
      | 'ceiling'
      | 'accentWall'
      | 'skirting'
      | 'partitionEdge'
      | 'ceilingStructure'
      | 'ceilingAccent'
      | 'ceilingGlass'
      | 'portalFrame'
      | 'column';
    const labelMap: Record<GalleryMatSlot, TranslationKey> = {
      floor: 'backoffice.galleries.floorMaterial',
      wall: 'backoffice.galleries.wallMaterial',
      ceiling: 'backoffice.galleries.ceilingMaterial',
      accentWall: 'backoffice.galleries.accentWallMaterial',
      skirting: 'backoffice.galleries.skirtingMaterial',
      partitionEdge: 'backoffice.galleries.partitionEdgeMaterial',
      ceilingStructure: 'backoffice.galleries.ceilingStructureMaterial',
      ceilingAccent: 'backoffice.galleries.ceilingAccentMaterial',
      ceilingGlass: 'backoffice.galleries.ceilingGlassMaterial',
      portalFrame: 'backoffice.galleries.portalFrameMaterial',
      column: 'backoffice.galleries.columnMaterial',
    };
    const optionalEnableCheckboxMap: Partial<Record<GalleryMatSlot, string>> = {
      accentWall: 'enableAccentWallMaterial',
      skirting: 'enableSkirtingMaterial',
      partitionEdge: 'enablePartitionEdgeMaterial',
      ceilingStructure: 'enableCeilingStructureMaterial',
      ceilingAccent: 'enableCeilingAccentMaterial',
      ceilingGlass: 'enableCeilingGlassMaterial',
      portalFrame: 'enablePortalFrameMaterial',
      column: 'enableColumnMaterial',
    };
    const galleryMatSources = {
      textures: refs.texturesList,
      wallTexturePresets: refs.wallTexturePresets,
      floorTexturePresets: refs.floorTexturePresets,
      materialTexturePresets: refs.materialTexturePresets,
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
        const usesWallPresets = slot === 'wall' || slot === 'accentWall' || slot === 'column';
        openPbrMaterialDialog({
          label: t(labelMap[slot]),
          value: current,
          textures: refs.texturesList,
          wallTexturePresets: usesWallPresets ? refs.wallTexturePresets : undefined,
          floorTexturePresets: slot === 'floor' ? refs.floorTexturePresets : undefined,
          materialTexturePresets: refs.materialTexturePresets,
          showFloorPreset: slot === 'floor',
          showWallPreset: usesWallPresets,
          t,
          onSave: (next) => {
            const enableName = optionalEnableCheckboxMap[slot];
            if (enableName) {
              const cb = form.querySelector<HTMLInputElement>(`input[name="${enableName}"]`);
              if (cb) cb.checked = true;
            }
            updateMaterialSummaryCard(form, slot, next, galleryMatSources);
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
      const setMat = (slot: GalleryMatSlot, mat: MaterialConfig) => {
        updateMaterialSummaryCard(form, slot, mat, galleryMatSources);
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
      setField('windowGlazing', cfg.windowGlazing ?? 'auto');
      setField('skyboxPreset', cfg.skyboxPreset ?? 'none');
      setField('skyboxRotationDeg', cfg.skyboxRotationDeg ?? 0);
      setField('skirtingStyle', cfg.skirtingStyle ?? 'flush');
      setField('skirtingHeightCm', cfg.skirtingHeightCm ?? 10);
      setField('upperCoveHeightMeters', cfg.upperCoveHeightMeters ?? 0);
      setCheck('trackRailsEnabled', cfg.trackRailsEnabled !== false);
      setCheck('woodenSideDecks', Boolean(cfg.woodenSideDecks));
      setField('trackStyle', cfg.trackStyle ?? 'wall_wash');
      setField('lightingPreset', cfg.lightingPreset ?? 'warm_museum');
      setField('spotColorTempKelvin', cfg.spotColorTempKelvin ?? 3600);
      setField('spotIntensity', cfg.spotIntensity ?? 1.3);
      setField('ambientIntensity', cfg.ambientIntensity ?? 0.65);
      setCheck('shadowsEnabled', cfg.shadowsEnabled !== false);
      setCheck('bloomEnabled', cfg.bloomEnabled !== false);
      setMat('wall', cfg.wallMaterial);
      setMat('floor', cfg.floorMaterial);
      setMat('ceiling', cfg.ceilingMaterial);
      setCheck('enableAccentWallMaterial', Boolean(cfg.accentWallMaterial));
      if (cfg.accentWallMaterial) setMat('accentWall', cfg.accentWallMaterial);
      setCheck('enableSkirtingMaterial', Boolean(cfg.skirtingMaterial));
      if (cfg.skirtingMaterial) setMat('skirting', cfg.skirtingMaterial);
      setCheck('enablePartitionEdgeMaterial', Boolean(cfg.partitionEdgeMaterial));
      if (cfg.partitionEdgeMaterial) setMat('partitionEdge', cfg.partitionEdgeMaterial);
      setCheck('enableCeilingStructureMaterial', Boolean(cfg.ceilingStructureMaterial));
      if (cfg.ceilingStructureMaterial) setMat('ceilingStructure', cfg.ceilingStructureMaterial);
      setCheck('enableCeilingAccentMaterial', Boolean(cfg.ceilingAccentMaterial));
      if (cfg.ceilingAccentMaterial) setMat('ceilingAccent', cfg.ceilingAccentMaterial);
      setCheck('enableCeilingGlassMaterial', Boolean(cfg.ceilingGlassMaterial));
      if (cfg.ceilingGlassMaterial) setMat('ceilingGlass', cfg.ceilingGlassMaterial);
      setCheck('enablePortalFrameMaterial', Boolean(cfg.portalFrameMaterial));
      if (cfg.portalFrameMaterial) setMat('portalFrame', cfg.portalFrameMaterial);
      setCheck('enableColumnMaterial', Boolean(cfg.columnMaterial));
      if (cfg.columnMaterial) setMat('column', cfg.columnMaterial);
      syncConditionalFieldGroups(form);
    });
  }

  if (section === 'decorations' && form) {
    bindDecorationFormControls(form);
    const editTextMatBtn = form.querySelector<HTMLButtonElement>('[data-edit-material="decorationText"]');
    editTextMatBtn?.addEventListener('click', () => {
      const hiddenInput = form.querySelector<HTMLInputElement>('input[name="decorationMaterialJson"]');
      if (!hiddenInput) return;
      let current: Partial<MaterialConfig> = {};
      try {
        current = JSON.parse(hiddenInput.value) as Partial<MaterialConfig>;
      } catch {
        current = {};
      }
      openPbrMaterialDialog({
        label: t('backoffice.decorations.textMaterial'),
        value: current,
        textures: refs.texturesList,
        materialTexturePresets: refs.materialTexturePresets,
        showFloorPreset: false,
        showWallPreset: false,
        t,
        onSave: (next) => {
          hiddenInput.value = JSON.stringify(next);
          const chip = form.querySelector<HTMLElement>('[data-mat-chip="decorationText"]');
          if (chip) chip.style.background = next.albedoColor;
        },
      });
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
        materialTexturePresets: refs.materialTexturePresets,
        showFloorPreset: false,
        showWallPreset: false,
        t,
        onSave: (next) => {
          updateMaterialSummaryCard(form, 'frame', next, {
            textures: refs.texturesList,
            materialTexturePresets: refs.materialTexturePresets,
          });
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

  if (form) {
    if (section === 'galleries' || section === 'artists') {
      bindAutoSlug(form, 'name', 'slug');
    } else if (section === 'artworks' || section === 'exhibitions') {
      bindAutoSlug(form, 'title', 'slug');
    }
  }

  if (section === 'exhibitions' && form) {
    const visibilitySelect = form.querySelector<HTMLSelectElement>('[data-exhibition-visibility]');
    const accessCodeField = form.querySelector<HTMLElement>('[data-access-code-field]');
    if (visibilitySelect && accessCodeField) {
      visibilitySelect.addEventListener('change', () => {
        accessCodeField.style.display = visibilitySelect.value === 'password' ? '' : 'none';
      });
    }
    const titleTextToggle = form.querySelector<HTMLInputElement>('[data-artwork-title-text-toggle]');
    const titleTextFields = form.querySelector<HTMLElement>('[data-artwork-title-text-fields]');
    if (titleTextToggle && titleTextFields) {
      titleTextToggle.addEventListener('change', () => {
        titleTextFields.style.display = titleTextToggle.checked ? '' : 'none';
      });
    }
    bindAudioPlaylistFieldset(form, {
      t,
      uploadAudio: (file, title) =>
        activityTracker.track(
          t('backoffice.exhibitions.backgroundMusicUploading'),
          () => api.uploadAsset(file, 'audio', title),
          {
            successMessage: t('backoffice.exhibitions.backgroundMusicUploaded'),
            formatError: (err) => t('backoffice.status.actionError', { details: String(err) }),
          },
        ),
    });
  }

  if (section === 'artworks' && form) {
    const selectedArtwork = controller.selectedItem;
    const initialImageUrl =
      selectedArtwork &&
      selectedArtwork.kind === 'painting' &&
      typeof selectedArtwork.primaryAssetUrl === 'string'
        ? selectedArtwork.primaryAssetUrl
        : null;
    bindArtworkFormControls(form);
    bindArtworkAspectRatio(form, { initialImageUrl });
    bindImageOptimizationControls(form);
    bindGenerateArtworkDescriptionButton({
      form,
      artworkId: selectedArtwork?.id ?? null,
      primaryAssetId: typeof selectedArtwork?.primaryAssetId === 'string' ? selectedArtwork.primaryAssetId : null,
      artistId: typeof selectedArtwork?.artistId === 'string' ? selectedArtwork.artistId : null,
      locale,
      t,
      checkConfigured: () => api.getAIStatus().then((s) => s.configured),
      generate: (payload) => api.generateArtworkDescription(payload),
      onSuccess: (message) => showToast({ variant: 'success', message }),
      onError: (message) => showToast({ variant: 'error', message }),
    });

    const fileInput = form.querySelector<HTMLInputElement>('input[name="assetFile"]');
    fileInput?.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      const derivedTitle = stripFileExtension(file.name);
      if (!derivedTitle) return;
      const titleInput = form.querySelector<HTMLInputElement>('input[name="title"]');
      if (titleInput && titleInput.value.trim() === '') {
        titleInput.value = derivedTitle;
        titleInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
  }

  let lastClickedSubmitter: HTMLButtonElement | null = null;
  form?.querySelectorAll<HTMLButtonElement>('button[type="submit"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      lastClickedSubmitter = btn;
    });
  });

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const allSubmitBtns = Array.from(form.querySelectorAll<HTMLButtonElement>('button[type="submit"]'));
    if (allSubmitBtns.some((btn) => btn.disabled)) return;
    const eventSubmitter = (e as SubmitEvent).submitter;
    const activeSubmitBtn =
      eventSubmitter instanceof HTMLButtonElement ? eventSubmitter : (lastClickedSubmitter ?? allSubmitBtns[0] ?? null);
    lastClickedSubmitter = null;
    const openEditorAfterSave =
      (section === 'galleries' || section === 'exhibitions') &&
      Boolean(activeSubmitBtn?.hasAttribute('data-save-and-open-editor'));
    const fd = new FormData(form);
    const restoreBtn = setButtonBusy(activeSubmitBtn, t('backoffice.status.saving'));
    const otherSubmitBtns = allSubmitBtns.filter((btn) => btn !== activeSubmitBtn);
    otherSubmitBtns.forEach((btn) => {
      btn.disabled = true;
    });
    const restoreAllBtns = () => {
      restoreBtn();
      otherSubmitBtns.forEach((btn) => {
        btn.disabled = false;
      });
    };

    try {
      let savedUpdatedId: string | null = null;
      let savedEntity: ApiEntity | null = null;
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
              savedUpdatedId = updated.id;
              savedEntity = updated;
              return;
            }
            const textureSource = String(fd.get('textureSource') || 'upload');
            let texFile: File | null = null;
            let resolvedName = customName || undefined;

            if (textureSource === 'wall') {
              const presetId = String(fd.get('wallTexturePreset') || '').trim();
              if (!presetId) {
                throw new Error(t('backoffice.textures.presetRequiredError'));
              }
              texFile = await api.fetchPresetTextureFile('wall', presetId);
              if (!resolvedName) {
                resolvedName = formatWallTextureFilenameToLabel(presetId);
              }
            } else if (textureSource === 'floor') {
              const presetId = String(fd.get('floorTexturePreset') || '').trim();
              if (!presetId) {
                throw new Error(t('backoffice.textures.presetRequiredError'));
              }
              texFile = await api.fetchPresetTextureFile('floor', presetId);
              if (!resolvedName) {
                resolvedName = formatFloorTextureFilenameToLabel(presetId);
              }
            } else if (textureSource === 'material') {
              const presetId = String(fd.get('materialTexturePreset') || '').trim();
              if (!presetId) {
                throw new Error(t('backoffice.textures.presetRequiredError'));
              }
              texFile = await api.fetchPresetTextureFile('material', presetId);
              if (!resolvedName) {
                resolvedName = formatMaterialTextureFilenameToLabel(presetId);
              }
            } else {
              texFile = fd.get('textureFile') as File | null;
            }

            if (texFile && texFile.size > 0) {
              await api.uploadAsset(texFile, 'texture', resolvedName);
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
                  const derivedLabel = resolvedName
                    ? `${resolvedName} (${isBump ? 'Bump' : 'Normal'})`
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
            savedUpdatedId = updated.id;
            savedEntity = updated;
          } else {
            const created = await api.create(section, payload);
            await controller.loadInitial();
            savedEntity = created;
            if (openEditorAfterSave) {
              controller.selectRow(created.id, created);
            }
          }
        },
        {
          successMessage: t('backoffice.status.saved'),
          formatError: (err) => t('backoffice.status.actionError', { details: String(err) }),
        },
      );
      onAfterFormSaved(savedUpdatedId, {
        savedEntity: savedEntity ?? undefined,
        openEditorAfterSave,
      });
    } catch {
      restoreAllBtns();
    }
  });
}

async function buildFormPayload(
  section: SectionId,
  fd: FormData,
  selected: ApiEntity | null,
): Promise<Record<string, unknown>> {
  if (section === 'inquiries') {
    const rawOffered = String(fd.get('offeredPriceEur') ?? '').trim();
    const rawReserved = String(fd.get('reservedUntil') ?? '').trim();
    return {
      status: String(fd.get('status')),
      internalNotes: String(fd.get('internalNotes') ?? ''),
      offeredPriceCents: rawOffered ? Math.round(Number(rawOffered) * 100) : null,
      reservedUntil: rawReserved ? new Date(rawReserved).toISOString() : null,
    };
  }

  if (section === 'galleries') {
    const file = fd.get('modelFile') as File | null;
    let modelAssetId = (selected?.modelAssetId as string | null) ?? null;
    if (file && file.size > 0) {
      const uploaded = await api.uploadAsset(file, 'model_gltf');
      modelAssetId = uploaded.id;
    }

    const existingProc = (selected?.proceduralConfig ?? {}) as Record<string, unknown>;
    const skyboxFile = fd.get('skyboxFile') as File | null;
    const clearSkybox = fd.get('clearSkyboxAsset') === 'on';
    let skyboxAssetId = clearSkybox
      ? null
      : typeof existingProc.skyboxAssetId === 'string' && existingProc.skyboxAssetId
        ? existingProc.skyboxAssetId
        : null;
    let skyboxAssetKind: 'image' | 'gltf' | null = clearSkybox
      ? null
      : existingProc.skyboxAssetKind === 'gltf'
        ? 'gltf'
        : existingProc.skyboxAssetKind === 'image'
          ? 'image'
          : skyboxAssetId
            ? 'image'
            : null;
    if (skyboxFile && skyboxFile.size > 0) {
      const isGlb = isSkyboxModelFilename(skyboxFile.name);
      const uploadedSkybox = await api.uploadAsset(skyboxFile, isGlb ? 'model_gltf' : 'texture');
      skyboxAssetId = uploadedSkybox.id;
      skyboxAssetKind = isGlb ? 'gltf' : 'image';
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
        windowGlazing: String(fd.get('windowGlazing') || 'auto'),
        skyboxPreset: String(fd.get('skyboxPreset') || 'none'),
        skyboxAssetId,
        skyboxAssetKind,
        skyboxRotationDeg: Math.max(0, Math.min(360, Number(fd.get('skyboxRotationDeg') ?? 0))),
        skirtingStyle: String(fd.get('skirtingStyle') || 'flush'),
        skirtingHeightCm: Number(fd.get('skirtingHeightCm') ?? 10),
        upperCoveHeightMeters: Math.max(0, Math.min(3, Number(fd.get('upperCoveHeightMeters') ?? 0))),
        trackRailsEnabled: fd.get('trackRailsEnabled') === 'on',
        woodenSideDecks: fd.get('woodenSideDecks') === 'on',
        trackStyle: String(fd.get('trackStyle') || 'wall_wash'),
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
        accentWallMaterial:
          fd.get('enableAccentWallMaterial') === 'on'
            ? parseMatJson('accentWallMaterialJson', {
                albedoColor: '#4f5d47',
                roughness: 0.85,
                metallic: 0,
                uvScale: 1,
                uScale: 1,
                vScale: 1,
              })
            : null,
        skirtingMaterial:
          fd.get('enableSkirtingMaterial') === 'on'
            ? parseMatJson('skirtingMaterialJson', {
                albedoColor: '#3f3f46',
                roughness: 0.55,
                metallic: 0.05,
                uvScale: 1,
                uScale: 1,
                vScale: 1,
              })
            : null,
        partitionEdgeMaterial:
          fd.get('enablePartitionEdgeMaterial') === 'on'
            ? parseMatJson('partitionEdgeMaterialJson', {
                albedoColor: '#d9480f',
                roughness: 0.45,
                metallic: 0.02,
                uvScale: 1,
                uScale: 1,
                vScale: 1,
              })
            : null,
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
        ceilingGlassMaterial:
          fd.get('enableCeilingGlassMaterial') === 'on'
            ? parseMatJson('ceilingGlassMaterialJson', {
                albedoColor: '#d9ecfa',
                roughness: 0.06,
                metallic: 0.08,
                alpha: 0.24,
                clearCoatIntensity: 0.85,
                clearCoatRoughness: 0.05,
                uvScale: 1,
                uScale: 1,
                vScale: 1,
              })
            : null,
        portalFrameMaterial:
          fd.get('enablePortalFrameMaterial') === 'on'
            ? parseMatJson('portalFrameMaterialJson', {
                albedoColor: '#b08659',
                roughness: 0.52,
                metallic: 0.04,
                uvScale: 1,
                uScale: 1,
                vScale: 1,
              })
            : null,
        columnMaterial:
          fd.get('enableColumnMaterial') === 'on'
            ? parseMatJson('columnMaterialJson', {
                albedoColor: '#9c968d',
                roughness: 0.78,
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

    const existingProc = (selected?.proceduralConfig ?? {}) as Record<string, unknown>;
    const skyboxFile = fd.get('skyboxFile') as File | null;
    const clearSkybox = fd.get('clearSkyboxAsset') === 'on';
    let skyboxAssetId = clearSkybox
      ? null
      : typeof existingProc.skyboxAssetId === 'string' && existingProc.skyboxAssetId
        ? existingProc.skyboxAssetId
        : null;
    let skyboxAssetKind: 'image' | 'gltf' | null = clearSkybox
      ? null
      : existingProc.skyboxAssetKind === 'gltf'
        ? 'gltf'
        : existingProc.skyboxAssetKind === 'image'
          ? 'image'
          : skyboxAssetId
            ? 'image'
            : null;
    if (skyboxFile && skyboxFile.size > 0) {
      const isGlb = isSkyboxModelFilename(skyboxFile.name);
      const uploadedSkybox = await api.uploadAsset(skyboxFile, isGlb ? 'model_gltf' : 'texture');
      skyboxAssetId = uploadedSkybox.id;
      skyboxAssetKind = isGlb ? 'gltf' : 'image';
    }
    const type = String(fd.get('type') || 'gltf');
    let textureAssetId = String(fd.get('textureAssetId') || '') || null;
    const decalFile = fd.get('decalTextureFile') as File | null;
    if (decalFile && decalFile.size > 0) {
      const uploadedTex = await api.uploadAsset(decalFile, 'texture');
      textureAssetId = uploadedTex.id;
    }
    let videoAssetId = (selected?.videoAssetId as string | null) ?? null;
    const videoFile = fd.get('videoFile') as File | null;
    if (videoFile && videoFile.size > 0) {
      const uploadedVideo = await api.uploadAsset(videoFile, 'video');
      videoAssetId = uploadedVideo.id;
    }
    return {
      name: String(fd.get('name')),
      type,
      proceduralKind: type === 'procedural' ? String(fd.get('proceduralKind') || 'museum_bench') : null,
      modelAssetId: type === 'gltf' ? modelAssetId : null,
      textureAssetId: type === 'decal' ? textureAssetId : null,
      videoAssetId: type === 'video' ? videoAssetId : null,
      videoLoop: fd.get('videoLoop') === 'on',
      videoMuted: fd.get('videoMuted') === 'on',
      videoAutoplay: fd.get('videoAutoplay') === 'on',
      decalWidthMeters: Math.max(0.05, Number(fd.get('decalWidthMeters') || 1.2)),
      decalHeightMeters: Math.max(0.05, Number(fd.get('decalHeightMeters') || 1.2)),
      decalOpacity: Math.min(Math.max(Number(fd.get('decalOpacity') ?? 1), 0.05), 1),
      decalTintColor: String(fd.get('decalTintColor') || '#ffffff'),
      textContent: type === 'text_mesh' ? String(fd.get('textContent') || '') : null,
      textFont: type === 'text_mesh' ? String(fd.get('textFont') || 'droid_sans_regular') : null,
      textSize: Math.max(0.05, Number(fd.get('textSize') || 0.45)),
      textDepth: Math.max(0.005, Number(fd.get('textDepth') || 0.06)),
      textResolution: Math.max(1, Math.min(32, Math.round(Number(fd.get('textResolution') || 8)))),
      materialConfig:
        type === 'text_mesh'
          ? (() => {
              try {
                return JSON.parse(String(fd.get('decorationMaterialJson') || '{}')) as MaterialConfig;
              } catch {
                return { albedoColor: '#1f1f24', roughness: 0.38, metallic: 0.15, uvScale: 1 };
              }
            })()
          : null,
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
    const prevSeo = (selected?.seoConfig ?? {}) as Record<string, unknown>;
    const seoOgImageFile = fd.get('seoOgImageFile') as File | null;
    let ogImageAssetId = (prevSeo.ogImageAssetId as string | null) ?? null;
    if (seoOgImageFile && seoOgImageFile.size > 0) {
      const uploaded = await api.uploadAsset(seoOgImageFile, 'image');
      ogImageAssetId = uploaded.id;
    }
    const socialLinks = String(fd.get('seoSocialLinks') || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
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
      seoConfig: {
        metaTitle: fd.get('seoMetaTitle') ? String(fd.get('seoMetaTitle')).trim() || null : null,
        metaDescription: fd.get('seoMetaDescription') ? String(fd.get('seoMetaDescription')).trim() || null : null,
        titleTemplate: fd.get('seoTitleTemplate') ? String(fd.get('seoTitleTemplate')).trim() || null : null,
        ogImageAssetId,
        indexingEnabled: fd.get('seoIndexingEnabled') === 'on',
        socialLinks,
        twitterHandle: fd.get('seoTwitterHandle') ? String(fd.get('seoTwitterHandle')).trim() || null : null,
      },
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
    const rawCommissionPct = String(fd.get('defaultCommissionPct') ?? '').trim();
    const rawCommissionBase = String(fd.get('commissionBase') ?? '').trim();
    return {
      name: String(fd.get('name')),
      slug: String(fd.get('slug')),
      email: String(fd.get('email') || '').trim() || null,
      location: String(fd.get('location') || '') || null,
      website: String(fd.get('website') || '').trim() || null,
      shortBio: String(fd.get('shortBio') || ''),
      bio: String(fd.get('bio') || ''),
      externalLinks,
      avatarAssetId,
      defaultCommissionBps: rawCommissionPct ? Math.round(Number(rawCommissionPct) * 100) : null,
      commissionBase: rawCommissionBase || null,
      agreementNote: String(fd.get('agreementNote') || ''),
    };
  }

  if (section === 'artworks') {
    const kind = String(fd.get('kind') || 'painting');
    const file = fd.get('assetFile') as File | null;
    let primaryAssetId = (selected?.primaryAssetId as string | undefined) ?? undefined;
    if (file && file.size > 0) {
      const detectedKind = classifyArtworkFile(file);
      const assetKind =
        kind === 'video'
          ? 'video'
          : detectedKind === 'sculpture'
            ? 'model_gltf'
            : 'image';
      const optimization = assetKind === 'image' ? extractImageOptimizationFromFormData(fd) : undefined;
      const uploaded = await api.uploadAsset(file, assetKind, undefined, optimization);
      primaryAssetId = uploaded.id;
    }
    const audioGuideFile = fd.get('audioGuideFile') as File | null;
    const removeAudioGuide = fd.get('removeAudioGuide') === 'on';
    let audioGuideAssetId: string | null | undefined =
      (selected?.audioGuideAssetId as string | null | undefined) ?? null;
    if (removeAudioGuide) {
      audioGuideAssetId = null;
    } else if (audioGuideFile && audioGuideFile.size > 0) {
      const uploadedAudio = await api.uploadAsset(audioGuideFile, 'audio');
      audioGuideAssetId = uploadedAudio.id;
    }
    const priceEur = String(fd.get('priceEur') || '').trim();
    return {
      artistId: String(fd.get('artistId')),
      title: String(fd.get('title')),
      audioGuideAssetId,
      slug: String(fd.get('slug')),
      workNumber: String(fd.get('workNumber') || '').trim() || null,
      year: String(fd.get('year') || '').trim() || null,
      kind,
      medium: String(fd.get('medium') || '').trim() || null,
      editionSize: Math.max(1, Math.trunc(Number(fd.get('editionSize') || 1))),
      widthCm: Number(fd.get('widthCm')),
      heightCm: Number(fd.get('heightCm')),
      depthCm: Number(fd.get('depthCm')),
      cornerRadiusMm: kind === 'painting' ? Number(fd.get('cornerRadiusMm') ?? 3) : 3,
      canvasColor: kind === 'painting' ? String(fd.get('canvasColor') || '#e6e2d8') : '#e6e2d8',
      ...(primaryAssetId ? { primaryAssetId } : {}),
      defaultFrameId: kind === 'painting' ? String(fd.get('defaultFrameId') || '') || null : null,
      defaultPedestalId: kind === 'sculpture' ? String(fd.get('defaultPedestalId') || '') || null : null,
      saleStatus: String(fd.get('saleStatus')),
      priceCents: priceEur ? Math.round(Number(priceEur) * 100) : null,
      shippingCostCents: String(fd.get('shippingCostEur') || '').trim()
        ? Math.max(0, Math.round(Number(fd.get('shippingCostEur')) * 100))
        : null,
      directBuyEnabled: fd.get('directBuyEnabled') === 'on',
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
  const rawWalkSpeed = Number(fd.get('walkSpeed'));
  const walkSpeed = Number.isFinite(rawWalkSpeed) ? Math.max(0.3, Math.min(5, rawWalkSpeed)) : 1.3;
  const rawDwell = Number(fd.get('guidedTourDwellSeconds'));
  const guidedTourDwellSeconds = Number.isFinite(rawDwell) ? Math.max(0, Math.min(120, rawDwell)) : 5;
  const rawTurnSpeed = Number(fd.get('guidedTourTurnSpeedDegPerSec'));
  const guidedTourTurnSpeedDegPerSec = Number.isFinite(rawTurnSpeed)
    ? Math.max(10, Math.min(120, rawTurnSpeed))
    : 32;
  const rawTurnArc = Number(fd.get('guidedTourTurnArcMeters'));
  const guidedTourTurnArcMeters = Number.isFinite(rawTurnArc)
    ? Math.max(0, Math.min(2.5, rawTurnArc))
    : 0.6;
  const rawOrderMode = String(fd.get('tourOrderMode') || 'room_clockwise');
  const validOrderModes: readonly TourOrderMode[] = [
    'room_clockwise',
    'room_counterclockwise',
    'nearest_neighbor',
    'manual',
  ];
  const tourOrderMode: TourOrderMode = (validOrderModes as readonly string[]).includes(rawOrderMode)
    ? (rawOrderMode as TourOrderMode)
    : 'room_clockwise';
  const { ambientAudioPlaylist, ambientAudioVolume } = extractAudioPlaylistFromFormData(fd);

  const purchaseTermsOverride = {
    termsDe: String(fd.get('purchaseTermsDe') || ''),
    termsEn: String(fd.get('purchaseTermsEn') || ''),
    shippingNoteDe: String(fd.get('shippingNoteDe') || ''),
    shippingNoteEn: String(fd.get('shippingNoteEn') || ''),
    pickupInfoDe: String(fd.get('pickupInfoDe') || ''),
    pickupInfoEn: String(fd.get('pickupInfoEn') || ''),
  };
  const hasTermsOverride = Object.values(purchaseTermsOverride).some((v) => v.trim().length > 0);

  const visibility = String(fd.get('visibility') || 'public');
  const rawAccessCode = String(fd.get('accessCode') || '').trim();
  const accessCodePayload =
    visibility !== 'password'
      ? { accessCode: null }
      : rawAccessCode.length >= 4
        ? { accessCode: rawAccessCode }
        : {};

  return {
    galleryId: String(fd.get('galleryId')),
    title: String(fd.get('title')),
    subtitle: extractExhibitionSubtitleFromFormData(fd),
    slug: String(fd.get('slug')),
    status: String(fd.get('status')),
    visibility,
    ...accessCodePayload,
    description: String(fd.get('description') || ''),
    posterAssetId,
    commerceMode: String(fd.get('commerceMode') || 'inquiry'),
    hidePrices: fd.get('hidePrices') === 'on',
    allowGeneralInquiries: fd.get('allowGeneralInquiries') === 'on',
    purchaseTermsOverride: hasTermsOverride ? purchaseTermsOverride : null,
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
      ambientAudioPlaylist,
      ambientAudioVolume,
      ambientAudioAssetId: ambientAudioPlaylist[0]?.assetId ?? null,
      guidedTourEnabled: guidedTourSpeed > 0,
      autostartTour: fd.get('autostartTour') === 'on',
      invertTouchControls: fd.get('invertTouchControls') === 'on',
      walkSpeed,
      guidedTourSpeed,
      guidedTourDwellSeconds,
      guidedTourTurnSpeedDegPerSec,
      guidedTourTurnArcMeters,
      tourOrderMode,
      guestbookEnabled: fd.get('guestbookEnabled') === 'on',
      guestbookModeration:
        String(fd.get('guestbookModeration') || 'auto_approve') === 'require_approval'
          ? 'require_approval'
          : 'auto_approve',
      artworkCommentsEnabled: fd.get('artworkCommentsEnabled') === 'on',
      multiplayer: {
        enabled: fd.get('multiplayerEnabled') === 'on',
        allowChat: fd.get('multiplayerAllowChat') === 'on',
        allowVoice: fd.get('multiplayerAllowVoice') === 'on',
        maxParticipants: Math.max(2, Math.min(100, Number(fd.get('multiplayerMaxParticipants') || 20))),
        avatarStyle: (() => {
          const v = String(fd.get('multiplayerAvatarStyle') || 'minimal');
          return v === 'visor' || v === 'stylized' || v === 'wooden_mannequin' ? v : 'minimal';
        })(),
      },
      artworkTitleText: {
        enabled: fd.get('artworkTitleTextEnabled') === 'on',
        color: String(fd.get('artworkTitleTextColor') || '#222226'),
        font: String(fd.get('artworkTitleTextFont') || 'droid_sans_regular'),
        sizeCm: Math.max(1, Math.min(100, Number(fd.get('artworkTitleTextSizeCm') || 6))),
        depthCm: Math.max(0.1, Math.min(20, Number(fd.get('artworkTitleTextDepthCm') || 1))),
        resolution: Math.max(1, Math.min(32, Math.round(Number(fd.get('artworkTitleTextResolution') || 8)))),
        horizontalAlign: (() => {
          const v = String(fd.get('artworkTitleTextAlign') || 'left');
          return v === 'center' || v === 'right' ? v : 'left';
        })(),
      },
    },
    seoConfig: {
      metaTitle: fd.get('seoMetaTitle') ? String(fd.get('seoMetaTitle')).trim() || null : null,
      metaDescription: fd.get('seoMetaDescription') ? String(fd.get('seoMetaDescription')).trim() || null : null,
      noIndex: fd.get('seoNoIndex') === 'on',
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
  onToggleCreateForm: () => void,
  onSelectRow: (id: string | null) => void,
  rerender: () => void,
): void {
  // Create button -> open/toggle Master Form in Create mode
  main.querySelector<HTMLButtonElement>('[data-open-create-form]')?.addEventListener('click', () => {
    onToggleCreateForm();
  });

  // Batch Artwork Import button (Artworks list)
  const batchImportBtn = main.querySelector<HTMLButtonElement>('[data-open-batch-import]');
  batchImportBtn?.addEventListener('click', () => {
    openBatchImportDialog({
      artists: refs.artistsList,
      frames: refs.framesList,
      pedestals: refs.pedestalsList,
      initialArtistId: controller.filters.artistId ?? '',
      t,
      onImported: async () => {
        await controller.loadInitial();
        rerender();
      },
    });
  });

  // Procedural Presets Assistant button (Decorations list)
  const presetAssistantBtn = main.querySelector<HTMLButtonElement>('[data-open-procedural-presets-assistant]');
  presetAssistantBtn?.addEventListener('click', async () => {
    const restore = setButtonBusy(presetAssistantBtn, t('common.loading'));
    try {
      const existingDecorations = await api.listAll('decorations');
      openProceduralPresetsAssistantDialog({
        existingDecorations,
        t,
        createDecoration: (payload) => api.create('decorations', payload),
        onCreated: async (createdCount) => {
          showToast({
            variant: 'success',
            message: t('backoffice.decorations.presetAssistantCreated', { count: createdCount }),
          });
          await controller.loadInitial();
          rerender();
        },
      });
    } catch (err) {
      showToast({
        variant: 'error',
        message: t('backoffice.status.actionError', { details: String(err) }),
      });
    } finally {
      restore();
    }
  });

  // Artist filter dropdown (Artworks list)
  const artistFilterSelect = main.querySelector<HTMLSelectElement>('[data-filter-artist]');
  artistFilterSelect?.addEventListener('change', async () => {
    await controller.setFilter('artistId', artistFilterSelect.value);
    syncUrl(buildCurrentListRoute(null), 'replace');
    rerender();
  });

  // Reset all active filters
  const resetFiltersBtn = main.querySelector<HTMLButtonElement>('[data-reset-filters]');
  resetFiltersBtn?.addEventListener('click', async () => {
    await controller.clearFilters();
    syncUrl(buildCurrentListRoute(null), 'replace');
    rerender();
  });

  // Per-column filters (selects apply immediately; text/number inputs debounce & restore focus)
  main.querySelectorAll<HTMLSelectElement>('select[data-col-filter]').forEach((select) => {
    select.addEventListener('change', async () => {
      const key = select.dataset.colFilter;
      if (!key) return;
      await controller.setFilter(key, select.value);
      syncUrl(buildCurrentListRoute(null), 'replace');
      rerender();
    });
  });

  main.querySelectorAll<HTMLInputElement>('input[data-col-filter]').forEach((input) => {
    input.addEventListener('input', () => {
      const key = input.dataset.colFilter;
      if (!key) return;
      const nextValue = input.value;
      const selectionStart = input.selectionStart;
      const selectionEnd = input.selectionEnd;

      if (activeFilterDebounceTimer !== null) {
        clearTimeout(activeFilterDebounceTimer);
      }
      activeFilterDebounceTimer = setTimeout(() => {
        activeFilterDebounceTimer = null;
        void controller.setFilter(key, nextValue).then(() => {
          syncUrl(buildCurrentListRoute(null), 'replace');
          rerender();
          const restored = main.querySelector<HTMLInputElement>(`input[data-col-filter="${key}"]`);
          if (restored) {
            restored.focus();
            if (
              restored.type !== 'number' &&
              selectionStart !== null &&
              selectionEnd !== null
            ) {
              try {
                restored.setSelectionRange(selectionStart, selectionEnd);
              } catch {
                // Ignore selection errors on unsupported input types
              }
            }
          }
        });
      }, 250);
    });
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
      onSelectRow(id);
    });
  });

  // Delete button (stopPropagation so row-click does not fire)
  main.querySelectorAll<HTMLButtonElement>('[data-delete-id]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.deleteId;
      if (!id || btn.disabled) return;
      const row = controller.items.find((item) => item.id === id);
      const label = row
        ? String(row.title ?? row.name ?? row.originalFilename ?? row.visitorName ?? '').trim()
        : '';
      const confirmed = await confirmDelete({ label, t });
      if (!confirmed) return;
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

  // PDF export dialog for exhibitions
  main.querySelectorAll<HTMLButtonElement>('[data-pdf-exhibition-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const exhibitionId = btn.dataset.pdfExhibitionId || '';
      const exhibitionTitle = btn.dataset.pdfExhibitionTitle || '';
      if (!exhibitionId) return;
      openPdfExportDialog({ exhibitionId, exhibitionTitle, defaultLocale: locale, t });
    });
  });

  // Guestbook moderation dialog for exhibitions
  main.querySelectorAll<HTMLButtonElement>('[data-guestbook-exhibition-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const exhibitionId = btn.dataset.guestbookExhibitionId || '';
      const exhibitionTitle = btn.dataset.guestbookExhibitionTitle || '';
      if (!exhibitionId) return;
      void openGuestbookModerationDialog({ exhibitionId, exhibitionTitle, t });
    });
  });

  // QR code dialog for exhibitions
  main.querySelectorAll<HTMLButtonElement>('[data-qr-exhibition-slug]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const slug = btn.dataset.qrExhibitionSlug || '';
      const title = btn.dataset.qrExhibitionTitle || slug;
      if (!slug) return;
      const url = `${window.location.origin}/${encodeURIComponent(slug)}`;
      void openQrCodeDialog({ url, title, filenameBase: slug, t });
    });
  });

  // "Visit Exhibition" link (reuse named viewer tab and focus it; stopPropagation so row-click does not open edit form)
  main.querySelectorAll<HTMLAnchorElement>('[data-visit-exhibition]').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.stopPropagation();
      if (isModifiedNavigationClick(e)) return;
      e.preventDefault();
      const win = window.open(link.href, EXHIBITION_VISIT_WINDOW_NAME);
      win?.focus();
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

  // Fast, smooth "Back to top" button below every list
  main.querySelector<HTMLButtonElement>('[data-back-to-top]')?.addEventListener('click', () => {
    scrollToTopFast();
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

function decorateFormLabelsWithPropertyIcons(container: ParentNode): void {
  container.querySelectorAll<HTMLElement>('.bo-field').forEach((field) => {
    const label = field.querySelector<HTMLLabelElement>(':scope > label');
    if (!label || label.querySelector('.ag-icon') || label.querySelector('input[type="checkbox"]')) return;
    const ctrl = field.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'input[name], select[name], textarea[name]',
    );
    const propName = ctrl?.getAttribute('name');
    if (!propName) return;
    const iconHtml = renderPropertyIcon(propName, { size: 14 });
    if (iconHtml) {
      label.classList.add('bo-label-with-icon');
      label.insertAdjacentHTML('afterbegin', `${iconHtml} `);
    }
  });
}

function scrollToTopFast(durationMs = 260): void {
  const startY = window.scrollY || document.documentElement.scrollTop || 0;
  if (startY <= 0) return;

  const prefersReducedMotion =
    typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReducedMotion || typeof window.requestAnimationFrame !== 'function') {
    window.scrollTo(0, 0);
    return;
  }

  const startTime = performance.now();
  const step = (now: number) => {
    const progress = Math.min(1, (now - startTime) / durationMs);
    const eased = 1 - Math.pow(1 - progress, 3);
    window.scrollTo(0, Math.round(startY * (1 - eased)));
    if (progress < 1) {
      window.requestAnimationFrame(step);
    }
  };
  window.requestAnimationFrame(step);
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
