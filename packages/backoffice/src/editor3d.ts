import {
  computeAlignedArtworkPosition,
  computeArtworkPreviewBounds,
  DEFAULT_AUTO_HANG_OPTIONS,
  DEFAULT_REFERENCE_LINES,
  GalleryEngine,
  planAutoHanging,
  stepRotationDeg,
  type ArtworkAlignMode,
  type ArtworkPreviewSpec,
  type AutoHangArtworkCandidate,
  type AutoHangOptions,
  type DecorationToolMode,
  type DecorationTransformUpdate,
  type EditCategory,
  type GizmoMode,
  type GuideGridOptions,
  type PlacementTransformUpdate,
  type SurfacePickResult,
} from '@art-gallery/viewer/engine';
import type {
  DecorationSpec,
  ExhibitionPayload,
  ResolvedDecorationPlacement,
  ResolvedPlacement,
} from '@art-gallery/viewer/types';
import { renderIcon, type Translator } from '@art-gallery/shared';
import { api, type ApiEntity } from './api.js';
import { openPlacementHotspotDialog } from './hotspotDialog.js';
import { openHangingAssistantDialog } from './hangingAssistantDialog.js';
import { bindHelpTriggers, renderHelpButton } from './helpDialog.js';
import { openConfirmDialog } from './confirmDialog.js';

export function sortArtistsByName(artists: ApiEntity[]): ApiEntity[] {
  return [...artists].sort((a, b) =>
    String(a.name ?? '').localeCompare(String(b.name ?? ''), undefined, { sensitivity: 'base' }),
  );
}

export function filterArtworksByArtist(artworks: ApiEntity[], artistId: string): ApiEntity[] {
  if (!artistId) return artworks;
  return artworks.filter((a) => String(a.artistId ?? '') === artistId);
}

export type EditorArtworkKindFilter = '' | 'painting' | 'sculpture' | 'video';

export interface EditorArtworkFilterOptions {
  artistId: string;
  kind: EditorArtworkKindFilter;
  unplacedOnly: boolean;
  getGlobalPlacedCount: (artworkId: string) => number;
}

/**
 * Filters artworks for the 3D exhibition editor by optional artist, optional artwork kind,
 * and optional global unplaced status (not placed in this or any other exhibition).
 */
export function filterEditorArtworks(
  artworks: ApiEntity[],
  options: EditorArtworkFilterOptions,
): ApiEntity[] {
  return filterArtworksByArtist(artworks, options.artistId).filter((artwork) => {
    if (options.kind && String(artwork.kind ?? '') !== options.kind) {
      return false;
    }
    if (options.unplacedOnly && options.getGlobalPlacedCount(artwork.id) > 0) {
      return false;
    }
    return true;
  });
}

/**
 * Computes how many times each artwork is placed in exhibitions OTHER than the currently opened one,
 * based on the total `placementCount` (or `isPlaced` boolean) returned by `/api/admin/artworks`.
 */
export function computeOtherExhibitionPlacedCounts(
  artworks: ApiEntity[],
  getCurrentExhibitionPlacedCount: (artworkId: string) => number,
): Map<string, number> {
  const result = new Map<string, number>();
  for (const artwork of artworks) {
    const totalCount =
      typeof artwork.placementCount === 'number' && Number.isFinite(artwork.placementCount)
        ? Math.max(0, artwork.placementCount)
        : artwork.isPlaced
          ? 1
          : 0;
    const inCurrent = Math.max(0, getCurrentExhibitionPlacedCount(artwork.id));
    result.set(artwork.id, Math.max(0, totalCount - inCurrent));
  }
  return result;
}

export function pickInitialArtistId(artists: ApiEntity[], artworks: ApiEntity[]): string {
  const sorted = sortArtistsByName(artists);
  const firstWithWorks = sorted.find((artist) => artworks.some((a) => String(a.artistId ?? '') === artist.id));
  return firstWithWorks?.id ?? sorted[0]?.id ?? '';
}

export function formatAngleDeg(deg: number): string {
  return `${stepRotationDeg(deg, 0)}°`;
}

export function clampPlacementScale(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  return Number(Math.max(0.05, Math.min(20, value)).toFixed(4));
}

export function buildArtworkPreviewSpec(
  artwork: ApiEntity,
  frames: ApiEntity[],
  pedestals: ApiEntity[],
): ArtworkPreviewSpec {
  const kind = artwork.kind === 'sculpture' ? 'sculpture' : 'painting';
  const frameEntity = artwork.defaultFrameId
    ? frames.find((f) => f.id === artwork.defaultFrameId) ?? null
    : null;
  const pedestalEntity = artwork.defaultPedestalId
    ? pedestals.find((p) => p.id === artwork.defaultPedestalId) ?? null
    : null;

  return {
    kind,
    widthCm: Number(artwork.widthCm ?? 80),
    heightCm: Number(artwork.heightCm ?? 80),
    depthCm: Number(artwork.depthCm ?? 2),
    frame: frameEntity
      ? {
          type: frameEntity.type === 'gltf' ? 'gltf' : 'procedural',
          profileWidthCm: Number(frameEntity.profileWidthCm ?? 0),
          profileDepthCm: Number(frameEntity.profileDepthCm ?? 0),
          matboardWidthCm: Number(frameEntity.matboardWidthCm ?? 0),
          paddingCm: Number(frameEntity.paddingCm ?? 0),
        }
      : null,
    pedestal: pedestalEntity
      ? {
          widthCm: Number(pedestalEntity.widthCm ?? 40),
          depthCm: Number(pedestalEntity.depthCm ?? 40),
          heightCm: Number(pedestalEntity.heightCm ?? 100),
        }
      : null,
  };
}

export interface PartitionedArtworks {
  unhung: ApiEntity[];
  hung: ApiEntity[];
}

export function getArtworkThumbnailUrl(artwork: ApiEntity): string | null {
  if (artwork.kind === 'sculpture' || artwork.kind === 'video') return null;
  if (typeof artwork.thumbnailUrl === 'string' && artwork.thumbnailUrl) {
    return artwork.thumbnailUrl;
  }
  if (typeof artwork.primaryAssetId === 'string' && artwork.primaryAssetId) {
    return `/api/assets/${artwork.primaryAssetId}/thumbnail`;
  }
  if (typeof artwork.primaryAssetUrl === 'string' && artwork.primaryAssetUrl) {
    return artwork.primaryAssetUrl;
  }
  return null;
}

export function partitionArtworksByPlacement(
  artworks: ApiEntity[],
  getPlacedCount: (artworkId: string) => number,
): PartitionedArtworks {
  const unhung: ApiEntity[] = [];
  const hung: ApiEntity[] = [];
  for (const artwork of artworks) {
    if (getPlacedCount(artwork.id) > 0) {
      hung.push(artwork);
    } else {
      unhung.push(artwork);
    }
  }
  return { unhung, hung };
}

export function resolveNextArtworkSelection(
  partitioned: PartitionedArtworks,
  currentSelectedId: string,
  preferUnhungAfterPlace: boolean,
  getPlacedCount: (artworkId: string) => number,
): string {
  const all = [...partitioned.unhung, ...partitioned.hung];
  if (all.length === 0) return '';

  const current = currentSelectedId ? (all.find((a) => a.id === currentSelectedId) ?? null) : null;

  if (preferUnhungAfterPlace && current) {
    const editionSize = Math.max(1, Number(current.editionSize ?? 1));
    if (getPlacedCount(current.id) >= editionSize && partitioned.unhung.length > 0) {
      return partitioned.unhung[0].id;
    }
    return current.id;
  }

  if (current) return current.id;
  return partitioned.unhung[0]?.id ?? partitioned.hung[0]?.id ?? '';
}

export function isInheritedDecorationPlacement(
  isGalleryMode: boolean,
  placement: Pick<ResolvedDecorationPlacement, 'source'> | null | undefined,
): boolean {
  return !isGalleryMode && placement?.source === 'gallery';
}

export function buildAutoHangCandidates(
  artworks: ApiEntity[],
  artistId: string,
  getPlacedCount: (artworkId: string) => number,
  frames: ApiEntity[],
  pedestals: ApiEntity[],
): AutoHangArtworkCandidate[] {
  const artistArtworks = filterArtworksByArtist(artworks, artistId);
  const { unhung } = partitionArtworksByPlacement(artistArtworks, getPlacedCount);
  return unhung
    .filter((a) => a.kind !== 'sculpture')
    .map((artwork) => {
      const bounds = computeArtworkPreviewBounds(buildArtworkPreviewSpec(artwork, frames, pedestals));
      return {
        id: artwork.id,
        title: String(artwork.title ?? ''),
        workNumber: typeof artwork.workNumber === 'string' ? artwork.workNumber : null,
        year: typeof artwork.year === 'string' ? artwork.year : null,
        medium: typeof artwork.medium === 'string' ? artwork.medium : null,
        outerWidthMeters: bounds.outerWidth,
        outerHeightMeters: bounds.outerHeight,
      };
    });
}

export function collectAllPlacementIds(
  placementsByArtwork: ReadonlyMap<string, readonly string[]>,
): string[] {
  const ids: string[] = [];
  for (const list of placementsByArtwork.values()) {
    for (const id of list) {
      ids.push(id);
    }
  }
  return ids;
}

export interface ClearAllConfirmDialogOptions {
  placedCount: number;
  t: Translator;
  onConfirm: () => void;
}

export function openClearAllConfirmDialog(opts: ClearAllConfirmDialogOptions): HTMLDialogElement {
  const { placedCount, t, onConfirm } = opts;
  return openConfirmDialog({
    title: t('backoffice.editor.clearAllConfirmTitle'),
    body: t('backoffice.editor.clearAllConfirmBody', { count: placedCount }),
    confirmLabel: t('backoffice.editor.clearAllConfirmAction'),
    cancelLabel: t('common.cancel'),
    variant: 'danger',
    icon: 'trash',
    idPrefix: 'bo-confirm-clear-all',
    onConfirm,
  });
}

export function resolveEditorBackLabelKey(
  isGalleryMode: boolean,
  returnToForm = false,
):
  | 'backoffice.editor.back'
  | 'backoffice.editor.backToExhibitionForm'
  | 'backoffice.editor.backToGalleries'
  | 'backoffice.editor.backToGalleryForm' {
  if (isGalleryMode) {
    return returnToForm ? 'backoffice.editor.backToGalleryForm' : 'backoffice.editor.backToGalleries';
  }
  return returnToForm ? 'backoffice.editor.backToExhibitionForm' : 'backoffice.editor.back';
}

export class PlacementEditor3D {
  private engine: GalleryEngine | null = null;
  private dialog: HTMLDialogElement | null = null;
  private mode: EditCategory = 'artworks';
  private selectedArtistId = '';
  private selectedKindFilter: EditorArtworkKindFilter = '';
  private unplacedOnlyFilter = false;
  private otherExhibitionPlacedCount = new Map<string, number>();
  private selectedArtworkId = '';
  private artworkDrawerOpen = true;
  private selectedDecorationId = '';
  private decorationRotationDeg = 0;
  private selectedDecorationPlacement: ResolvedDecorationPlacement | null = null;
  private selectedPlacement: ResolvedPlacement | null = null;
  private decorationToolMode: DecorationToolMode = 'select';
  private gizmoMode: GizmoMode = 'position';
  private placementsByArtwork = new Map<string, string[]>();
  private guideGrid: GuideGridOptions = {
    enabled: false,
    alignMode: 'eye_level',
    referenceLineMeters: DEFAULT_REFERENCE_LINES.eye_level,
    gridStepMeters: 0.25,
    snapHorizontal: true,
  };
  private statusTimer: ReturnType<typeof setTimeout> | null = null;
  private keydownHandler: ((evt: KeyboardEvent) => void) | null = null;
  private lastAutoHangOptions: AutoHangOptions = { ...DEFAULT_AUTO_HANG_OPTIONS };
  private autoHanging = false;
  private clearingAll = false;
  private closed = false;

  constructor(
    private readonly container: HTMLElement,
    private readonly exhibition: ApiEntity | null,
    private readonly gallery: ApiEntity,
    private readonly artworks: ApiEntity[],
    private readonly artists: ApiEntity[],
    private readonly frames: ApiEntity[],
    private readonly pedestals: ApiEntity[],
    private readonly decorations: ApiEntity[],
    private readonly t: Translator,
    private readonly onBack: () => void,
    private readonly options?: { returnToForm?: boolean },
  ) {}

  private get isGalleryMode(): boolean {
    return this.exhibition === null;
  }

  public async mount(): Promise<void> {
    this.mode = this.isGalleryMode ? 'decorations' : 'artworks';
    this.selectedArtistId = pickInitialArtistId(this.artists, this.artworks);
    const initialArtworks = filterArtworksByArtist(this.artworks, this.selectedArtistId);
    this.selectedArtworkId = initialArtworks[0]?.id ?? '';
    this.selectedDecorationId = this.decorations[0]?.id ?? '';
    this.decorationRotationDeg = stepRotationDeg(Number(this.decorations[0]?.rotationYDeg ?? 0), 0);

    const backLabel = this.t(
      resolveEditorBackLabelKey(this.isGalleryMode, Boolean(this.options?.returnToForm)),
    );
    const headingText = this.isGalleryMode
      ? this.t('backoffice.editor.headingGallery', { name: String(this.gallery.name ?? '') })
      : this.t('backoffice.editor.heading', { title: String(this.exhibition?.title ?? '') });
    const initialHint = this.isGalleryMode
      ? this.t('backoffice.editor.hintDecorations')
      : this.t('backoffice.editor.hintArtworks');

    const dialog = document.createElement('dialog');
    dialog.className = 'bo-editor-dialog';
    dialog.setAttribute('aria-labelledby', 'bo-editor-title');
    dialog.innerHTML = `
      <div class="bo-editor-shell">
        <header class="bo-editor-header">
          <div class="bo-editor-header-left">
            <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-back>${escapeHtml(backLabel)}</button>
            <h1 id="bo-editor-title" class="bo-editor-title">${escapeHtml(headingText)}</h1>
          </div>
          ${
            this.isGalleryMode
              ? ''
              : `<div class="bo-segmented" role="group">
            <button type="button" class="bo-segmented-btn" data-mode="artworks" aria-pressed="true">${escapeHtml(this.t('backoffice.editor.modeArtworks'))}</button>
            <button type="button" class="bo-segmented-btn" data-mode="decorations" aria-pressed="false">${escapeHtml(this.t('backoffice.editor.modeDecorations'))}</button>
          </div>`
          }
          <div class="bo-editor-header-right">
            <span class="bo-editor-hint" data-editor-hint>${escapeHtml(initialHint)}</span>
            ${renderHelpButton('editor3d', this.t)}
          </div>
        </header>

        <div class="bo-editor-toolbar">
          <div class="bo-editor-panel" data-panel="artworks"${this.isGalleryMode ? ' hidden' : ''}>
            <div class="bo-toolbar-group">
              <button
                type="button"
                class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon"
                data-artwork-drawer-toggle
                aria-expanded="true"
                aria-controls="bo-editor-artwork-sidebar"
                aria-label="${escapeHtml(this.t('backoffice.editor.toggleArtworkList'))}"
                title="${escapeHtml(this.t('backoffice.editor.toggleArtworkList'))}"
              >
                ${renderIcon('list', { size: 15 })}
              </button>
              <label class="bo-inline-label" for="bo-editor-artist-select">
                ${escapeHtml(this.t('backoffice.editor.selectArtist'))}
                <select id="bo-editor-artist-select" data-artist-select></select>
              </label>
              <label class="bo-inline-label" for="bo-editor-kind-filter">
                ${escapeHtml(this.t('backoffice.editor.filterKind'))}
                <select id="bo-editor-kind-filter" data-kind-filter>
                  <option value="">${escapeHtml(this.t('backoffice.editor.filterAllKinds'))}</option>
                  <option value="painting">${escapeHtml(this.t('artworkKind.painting'))}</option>
                  <option value="sculpture">${escapeHtml(this.t('artworkKind.sculpture'))}</option>
                  <option value="video">${escapeHtml(this.t('artworkKind.video'))}</option>
                </select>
              </label>
              <label class="bo-inline-label" title="${escapeHtml(this.t('backoffice.editor.filterUnplacedOnlyTitle'))}">
                <input type="checkbox" data-unplaced-only />
                <span>${escapeHtml(this.t('backoffice.editor.filterUnplacedOnly'))}</span>
              </label>
              <button
                type="button"
                class="bo-btn bo-btn--primary bo-btn--sm bo-btn--icon"
                data-hanging-assistant
                disabled
                aria-label="${escapeHtml(this.t('backoffice.editor.assistantButton'))}"
                title="${escapeHtml(this.t('backoffice.editor.assistantButton'))}"
              >
                ${renderIcon('sparkles', { size: 15 })}
              </button>
              <button
                type="button"
                class="bo-btn bo-btn--danger bo-btn--sm bo-btn--icon"
                data-clear-artwork
                disabled
                aria-label="${escapeHtml(this.t('backoffice.editor.clearArtwork'))}"
                title="${escapeHtml(this.t('backoffice.editor.clearArtwork'))}"
              >
                ${renderIcon('x', { size: 15 })}
              </button>
              <button
                type="button"
                class="bo-btn bo-btn--danger bo-btn--sm bo-btn--icon"
                data-clear-all-artworks
                disabled
                aria-label="${escapeHtml(this.t('backoffice.editor.clearAllArtworks'))}"
                title="${escapeHtml(this.t('backoffice.editor.clearAllArtworks'))}"
              >
                ${renderIcon('trash', { size: 15 })}
              </button>
            </div>

            <div class="bo-toolbar-divider" aria-hidden="true"></div>

            <div class="bo-toolbar-group bo-toolbar-group--grid">
              <button
                type="button"
                class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon"
                data-grid-toggle
                aria-pressed="false"
                aria-label="${escapeHtml(this.t('backoffice.editor.guideGrid'))}"
                title="${escapeHtml(this.t('backoffice.editor.guideGrid'))}"
              >
                ${renderIcon('grid', { size: 15 })}
              </button>
              <label class="bo-inline-label" data-grid-controls hidden>
                ${escapeHtml(this.t('backoffice.editor.alignMode'))}
                <select data-align-mode>
                  <option value="eye_level">${escapeHtml(this.t('backoffice.editor.alignEyeLevel'))}</option>
                  <option value="wall_center">${escapeHtml(this.t('backoffice.editor.alignWallCenter'))}</option>
                  <option value="top_line">${escapeHtml(this.t('backoffice.editor.alignTopLine'))}</option>
                  <option value="bottom_line">${escapeHtml(this.t('backoffice.editor.alignBottomLine'))}</option>
                  <option value="grid">${escapeHtml(this.t('backoffice.editor.alignGrid'))}</option>
                  <option value="free">${escapeHtml(this.t('backoffice.editor.alignFree'))}</option>
                </select>
              </label>
              <label class="bo-inline-label" data-line-height-wrap hidden>
                ${escapeHtml(this.t('backoffice.editor.lineHeight'))}
                <input type="number" class="bo-compact-num" data-line-height min="0.4" max="4.0" step="0.05" value="1.55" />
              </label>
            </div>

            <div class="bo-toolbar-group bo-toolbar-group--selected" data-selected-placement-group hidden>
              <div class="bo-toolbar-divider" aria-hidden="true"></div>
              <div class="bo-btn-group" role="group" aria-label="Gizmo mode">
                <button type="button" class="bo-btn bo-btn--primary bo-btn--sm bo-btn--icon" data-gizmo-mode="position" aria-label="${escapeHtml(this.t('backoffice.editor.gizmoPosition'))}" title="${escapeHtml(this.t('backoffice.editor.gizmoPosition'))}">${renderIcon('move', { size: 15 })}</button>
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-gizmo-mode="rotation" aria-label="${escapeHtml(this.t('backoffice.editor.gizmoRotation'))}" title="${escapeHtml(this.t('backoffice.editor.gizmoRotation'))}">${renderIcon('rotate-cw', { size: 15 })}</button>
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-gizmo-mode="scale" aria-label="${escapeHtml(this.t('backoffice.editor.gizmoScale'))}" title="${escapeHtml(this.t('backoffice.editor.gizmoScale'))}">${renderIcon('maximize', { size: 15 })}</button>
              </div>
              <div class="bo-toolbar-divider" aria-hidden="true"></div>
              <label class="bo-inline-label">
                ${escapeHtml(this.t('backoffice.editor.placementScaleLabel'))}
                <input type="number" class="bo-compact-num" data-sel-placement-scale min="0.05" max="20" step="0.05" value="1" />
              </label>
              <div class="bo-toolbar-divider" aria-hidden="true"></div>
              <div class="bo-rot-control">
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-sel-placement-rot-left aria-label="${escapeHtml(this.t('backoffice.editor.rotateLeft'))}" title="${escapeHtml(this.t('backoffice.editor.rotateLeft'))}">${renderIcon('rotate-ccw', { size: 14 })}</button>
                <span class="bo-angle-badge" data-sel-placement-angle>0°</span>
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-sel-placement-rot-right aria-label="${escapeHtml(this.t('backoffice.editor.rotateRight'))}" title="${escapeHtml(this.t('backoffice.editor.rotateRight'))}">${renderIcon('rotate-cw', { size: 14 })}</button>
              </div>
              <div class="bo-toolbar-divider" aria-hidden="true"></div>
              <button type="button" class="bo-btn bo-btn--danger bo-btn--sm bo-btn--icon" data-sel-placement-remove aria-label="${escapeHtml(this.t('backoffice.editor.removeDecoration'))}" title="${escapeHtml(this.t('backoffice.editor.removeDecoration'))}">${renderIcon('trash', { size: 15 })}</button>
              <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-sel-placement-done aria-label="${escapeHtml(this.t('backoffice.editor.deselectDecoration'))}" title="${escapeHtml(this.t('backoffice.editor.deselectDecoration'))}">${renderIcon('x', { size: 15 })}</button>
            </div>

            <div class="bo-selected-pill-wrap" data-selected-placement-group hidden>
              <span class="bo-selected-tag" data-selected-placement-name></span>
            </div>
          </div>

          <div class="bo-editor-panel bo-editor-panel--decorations" data-panel="decorations"${this.isGalleryMode ? '' : ' hidden'}>
            <div class="bo-toolbar-group">
              <div class="bo-btn-group" role="tablist" aria-label="Decoration tool">
                <button type="button" class="bo-btn bo-btn--primary bo-btn--sm bo-btn--icon" data-dec-tool="select" aria-label="${escapeHtml(this.t('backoffice.editor.toolSelect'))}" title="${escapeHtml(this.t('backoffice.editor.toolSelect'))}">${renderIcon('mouse', { size: 15 })}</button>
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-dec-tool="place" aria-label="${escapeHtml(this.t('backoffice.editor.toolPlace'))}" title="${escapeHtml(this.t('backoffice.editor.toolPlace'))}">${renderIcon('plus', { size: 15 })}</button>
              </div>
              <div class="bo-toolbar-divider" data-dec-place-controls hidden aria-hidden="true"></div>
              <label class="bo-inline-label" data-dec-place-controls hidden>
                ${escapeHtml(this.t('backoffice.editor.selectDecoration'))}
                <select data-decoration-select></select>
              </label>
              <div class="bo-rot-control" data-dec-place-controls hidden>
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-dec-rot-left aria-label="${escapeHtml(this.t('backoffice.editor.rotateLeft'))}" title="${escapeHtml(this.t('backoffice.editor.rotateLeft'))}">${renderIcon('rotate-ccw', { size: 14 })}</button>
                <span class="bo-angle-badge" data-dec-angle>${escapeHtml(formatAngleDeg(this.decorationRotationDeg))}</span>
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-dec-rot-right aria-label="${escapeHtml(this.t('backoffice.editor.rotateRight'))}" title="${escapeHtml(this.t('backoffice.editor.rotateRight'))}">${renderIcon('rotate-cw', { size: 14 })}</button>
              </div>
            </div>

            <div class="bo-toolbar-group bo-toolbar-group--selected" data-selected-dec-group hidden>
              <div class="bo-toolbar-divider" aria-hidden="true"></div>
              <div class="bo-btn-group" role="group" aria-label="Gizmo mode">
                <button type="button" class="bo-btn bo-btn--primary bo-btn--sm bo-btn--icon" data-gizmo-mode="position" aria-label="${escapeHtml(this.t('backoffice.editor.gizmoPosition'))}" title="${escapeHtml(this.t('backoffice.editor.gizmoPosition'))}">${renderIcon('move', { size: 15 })}</button>
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-gizmo-mode="rotation" aria-label="${escapeHtml(this.t('backoffice.editor.gizmoRotation'))}" title="${escapeHtml(this.t('backoffice.editor.gizmoRotation'))}">${renderIcon('rotate-cw', { size: 15 })}</button>
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-gizmo-mode="scale" aria-label="${escapeHtml(this.t('backoffice.editor.gizmoScale'))}" title="${escapeHtml(this.t('backoffice.editor.gizmoScale'))}">${renderIcon('maximize', { size: 15 })}</button>
              </div>
              <div class="bo-toolbar-divider" aria-hidden="true"></div>
              <div class="bo-rot-control">
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-sel-rot-left aria-label="${escapeHtml(this.t('backoffice.editor.rotateLeft'))}" title="${escapeHtml(this.t('backoffice.editor.rotateLeft'))}">${renderIcon('rotate-ccw', { size: 14 })}</button>
                <span class="bo-angle-badge" data-sel-angle>0°</span>
                <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-sel-rot-right aria-label="${escapeHtml(this.t('backoffice.editor.rotateRight'))}" title="${escapeHtml(this.t('backoffice.editor.rotateRight'))}">${renderIcon('rotate-cw', { size: 14 })}</button>
              </div>
              <div class="bo-toolbar-divider" aria-hidden="true"></div>
              <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-sel-hotspot aria-label="${escapeHtml(this.t('backoffice.editor.configureHotspot'))}" title="${escapeHtml(this.t('backoffice.editor.configureHotspot'))}">${renderIcon('pin', { size: 15 })}</button>
              <button type="button" class="bo-btn bo-btn--danger bo-btn--sm bo-btn--icon" data-sel-remove aria-label="${escapeHtml(this.t('backoffice.editor.removeDecoration'))}" title="${escapeHtml(this.t('backoffice.editor.removeDecoration'))}">${renderIcon('trash', { size: 15 })}</button>
              <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm bo-btn--icon" data-sel-done aria-label="${escapeHtml(this.t('backoffice.editor.deselectDecoration'))}" title="${escapeHtml(this.t('backoffice.editor.deselectDecoration'))}">${renderIcon('x', { size: 15 })}</button>
            </div>

            <div class="bo-selected-pill-wrap" data-selected-dec-group hidden>
              <span class="bo-selected-tag" data-selected-dec-name></span>
            </div>
          </div>
        </div>

        <div class="bo-editor-workspace">
          ${
            this.isGalleryMode
              ? ''
              : `<aside id="bo-editor-artwork-sidebar" class="bo-editor-artwork-sidebar" data-artwork-sidebar aria-label="${escapeHtml(this.t('backoffice.editor.artworkListLabel'))}">
            <section class="bo-artwork-list-section bo-artwork-list-section--unhung" data-unhung-section>
              <div class="bo-artwork-list-header">
                <h2 id="bo-editor-unhung-heading" class="bo-artwork-list-title">${escapeHtml(this.t('backoffice.editor.unhungHeading'))}</h2>
                <span class="bo-artwork-list-count" data-unhung-count>0</span>
              </div>
              <ul class="bo-artwork-list" role="list" aria-labelledby="bo-editor-unhung-heading" data-artwork-list-unhung></ul>
            </section>
            <section class="bo-artwork-list-section bo-artwork-list-section--hung" data-hung-section>
              <div class="bo-artwork-list-header">
                <h2 id="bo-editor-hung-heading" class="bo-artwork-list-title">${escapeHtml(this.t('backoffice.editor.hungHeading'))}</h2>
                <span class="bo-artwork-list-count bo-artwork-list-count--hung" data-hung-count>0</span>
              </div>
              <ul class="bo-artwork-list" role="list" aria-labelledby="bo-editor-hung-heading" data-artwork-list-hung></ul>
            </section>
          </aside>`
          }
          <div class="bo-editor-stage">
            <canvas class="bo-editor-canvas"></canvas>
            <div class="bo-editor-loading" role="status" aria-live="polite" data-editor-loading>
              <div class="bo-editor-loading-inner">
                <div class="bo-editor-loading-bar" aria-hidden="true"><span></span></div>
                <p class="bo-editor-loading-text">${escapeHtml(this.t('backoffice.editor.loadingScene'))}</p>
              </div>
            </div>
            <p class="bo-editor-status" aria-live="polite" hidden></p>
          </div>
        </div>
      </div>
    `;

    this.dialog = dialog;
    this.container.appendChild(dialog);
    bindHelpTriggers(dialog, this.t);

    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }

    dialog.addEventListener('close', () => {
      if (this.closed) return;
      this.closed = true;
      this.dispose();
      this.onBack();
    });

    dialog.querySelector('[data-back]')?.addEventListener('click', () => {
      if (typeof dialog.close === 'function' && dialog.open) {
        dialog.close();
      } else if (!this.closed) {
        this.closed = true;
        this.dispose();
        this.onBack();
      }
    });

    const modeButtons = dialog.querySelectorAll<HTMLButtonElement>('[data-mode]');
    const artworksPanel = dialog.querySelector<HTMLElement>('[data-panel="artworks"]');
    const decorationsPanel = dialog.querySelector<HTMLElement>('[data-panel="decorations"]');
    const artworkSidebar = dialog.querySelector<HTMLElement>('[data-artwork-sidebar]');
    const drawerToggleBtn = dialog.querySelector<HTMLButtonElement>('[data-artwork-drawer-toggle]');
    const hintEl = dialog.querySelector<HTMLElement>('[data-editor-hint]');

    const syncArtworkSidebarVisibility = () => {
      if (!artworkSidebar) return;
      const shouldShow = this.mode === 'artworks' && this.artworkDrawerOpen;
      artworkSidebar.hidden = !shouldShow;
      if (drawerToggleBtn) {
        drawerToggleBtn.setAttribute('aria-expanded', String(this.artworkDrawerOpen));
      }
      requestAnimationFrame(() => this.engine?.resize());
    };

    const applyMode = (nextMode: EditCategory) => {
      this.mode = nextMode;
      modeButtons.forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.mode === this.mode));
      });
      const isArt = this.mode === 'artworks';
      if (artworksPanel) artworksPanel.hidden = !isArt;
      if (decorationsPanel) decorationsPanel.hidden = isArt;
      syncArtworkSidebarVisibility();
      if (hintEl) {
        hintEl.textContent = isArt
          ? this.t('backoffice.editor.hintArtworks')
          : this.t('backoffice.editor.hintDecorations');
      }
      if (isArt) {
        this.selectDecorationPlacement(null);
      } else {
        this.selectPlacement(null);
      }
      this.engine?.setEditCategory(this.mode);
      this.syncArtworkPreview();
      this.syncDecorationPreview();
    };

    modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        applyMode((btn.dataset.mode as EditCategory) ?? 'artworks');
      });
    });

    drawerToggleBtn?.addEventListener('click', () => {
      this.artworkDrawerOpen = !this.artworkDrawerOpen;
      syncArtworkSidebarVisibility();
    });

    // Artworks controls
    const artistSelect = dialog.querySelector<HTMLSelectElement>('[data-artist-select]');
    artistSelect?.addEventListener('change', () => {
      this.selectedArtistId = artistSelect.value;
      this.selectedArtworkId = '';
      this.refreshArtworkOptions();
    });

    const kindFilterSelect = dialog.querySelector<HTMLSelectElement>('[data-kind-filter]');
    kindFilterSelect?.addEventListener('change', () => {
      const raw = kindFilterSelect.value;
      this.selectedKindFilter =
        raw === 'painting' || raw === 'sculpture' || raw === 'video' ? raw : '';
      this.selectedArtworkId = '';
      this.refreshArtistOptions();
      this.refreshArtworkOptions();
    });

    const unplacedOnlyCheckbox = dialog.querySelector<HTMLInputElement>('[data-unplaced-only]');
    unplacedOnlyCheckbox?.addEventListener('change', () => {
      this.unplacedOnlyFilter = unplacedOnlyCheckbox.checked;
      this.selectedArtworkId = '';
      this.refreshArtistOptions();
      this.refreshArtworkOptions();
    });

    artworkSidebar?.addEventListener('click', (evt) => {
      const target = evt.target as HTMLElement | null;
      if (!target) return;

      const clearBtn = target.closest<HTMLButtonElement>('[data-clear-artwork-id]');
      if (clearBtn) {
        const artId = clearBtn.dataset.clearArtworkId ?? '';
        if (artId) {
          void this.handleClearArtwork(artId);
        }
        return;
      }

      const itemBtn = target.closest<HTMLButtonElement>('[data-artwork-item]');
      if (itemBtn) {
        const artId = itemBtn.dataset.artworkItem ?? '';
        if (artId && artId !== this.selectedArtworkId) {
          this.selectedArtworkId = artId;
          this.updateSelectedArtworkItemState();
          this.updateClearButton();
          this.syncArtworkPreview();
        }
      }
    });

    dialog.querySelector<HTMLButtonElement>('[data-clear-artwork]')?.addEventListener('click', () => {
      void this.handleClearArtwork(this.selectedArtworkId);
    });

    dialog.querySelector<HTMLButtonElement>('[data-clear-all-artworks]')?.addEventListener('click', () => {
      this.openClearAllDialog();
    });

    dialog.querySelector<HTMLButtonElement>('[data-hanging-assistant]')?.addEventListener('click', () => {
      this.openAssistantDialog();
    });

    // Guide Grid controls
    const gridToggleBtn = dialog.querySelector<HTMLButtonElement>('[data-grid-toggle]');
    const gridControls = dialog.querySelector<HTMLElement>('[data-grid-controls]');
    const alignSelect = dialog.querySelector<HTMLSelectElement>('[data-align-mode]');
    const lineHeightWrap = dialog.querySelector<HTMLElement>('[data-line-height-wrap]');
    const lineHeightInput = dialog.querySelector<HTMLInputElement>('[data-line-height]');

    const syncGridUi = () => {
      if (gridToggleBtn) {
        gridToggleBtn.setAttribute('aria-pressed', String(this.guideGrid.enabled));
        gridToggleBtn.className = this.guideGrid.enabled
          ? 'bo-btn bo-btn--primary bo-btn--sm'
          : 'bo-btn bo-btn--secondary bo-btn--sm';
      }
      if (gridControls) gridControls.hidden = !this.guideGrid.enabled;
      const needsLineHeight =
        this.guideGrid.enabled &&
        (this.guideGrid.alignMode === 'eye_level' ||
          this.guideGrid.alignMode === 'top_line' ||
          this.guideGrid.alignMode === 'bottom_line');
      if (lineHeightWrap) lineHeightWrap.hidden = !needsLineHeight;
      if (lineHeightInput) lineHeightInput.value = this.guideGrid.referenceLineMeters.toFixed(2);
      this.engine?.setGuideGrid(this.guideGrid);
    };

    gridToggleBtn?.addEventListener('click', () => {
      this.guideGrid.enabled = !this.guideGrid.enabled;
      syncGridUi();
    });

    alignSelect?.addEventListener('change', () => {
      const nextAlign = (alignSelect.value as ArtworkAlignMode) || 'eye_level';
      this.guideGrid.alignMode = nextAlign;
      this.guideGrid.referenceLineMeters = DEFAULT_REFERENCE_LINES[nextAlign];
      syncGridUi();
    });

    lineHeightInput?.addEventListener('input', () => {
      const val = Number(lineHeightInput.value);
      if (Number.isFinite(val) && val >= 0.4 && val <= 4.0) {
        this.guideGrid.referenceLineMeters = val;
        this.engine?.setGuideGrid(this.guideGrid);
      }
    });

    // Decorations controls
    dialog.querySelectorAll<HTMLButtonElement>('[data-dec-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTool: DecorationToolMode = btn.dataset.decTool === 'place' ? 'place' : 'select';
        this.setDecorationToolMode(nextTool);
      });
    });

    dialog.querySelectorAll<HTMLButtonElement>('[data-gizmo-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.dataset.gizmoMode;
        const nextMode: GizmoMode = raw === 'rotation' || raw === 'scale' ? raw : 'position';
        this.setGizmoMode(nextMode);
      });
    });

    const decSelect = dialog.querySelector<HTMLSelectElement>('[data-decoration-select]');
    decSelect?.addEventListener('change', () => {
      this.selectedDecorationId = decSelect.value;
      const dec = this.decorations.find((d) => d.id === this.selectedDecorationId);
      this.decorationRotationDeg = stepRotationDeg(Number(dec?.rotationYDeg ?? 0), 0);
      this.updateDecorationAngleBadge();
      this.setDecorationToolMode('place');
    });

    dialog.querySelector<HTMLButtonElement>('[data-dec-rot-left]')?.addEventListener('click', () => {
      this.stepNewDecorationRotation(-45);
    });
    dialog.querySelector<HTMLButtonElement>('[data-dec-rot-right]')?.addEventListener('click', () => {
      this.stepNewDecorationRotation(45);
    });

    dialog.querySelector<HTMLButtonElement>('[data-sel-rot-left]')?.addEventListener('click', () => {
      void this.handleRotateSelectedDecoration(-45);
    });
    dialog.querySelector<HTMLButtonElement>('[data-sel-rot-right]')?.addEventListener('click', () => {
      void this.handleRotateSelectedDecoration(45);
    });
    dialog.querySelector<HTMLButtonElement>('[data-sel-hotspot]')?.addEventListener('click', () => {
      const sel = this.selectedDecorationPlacement;
      if (!sel) return;
      openPlacementHotspotDialog({
        decorationName: sel.decoration.name,
        initial: sel.hotspotOverride ?? sel.decoration.hotspotConfig ?? null,
        t: this.t,
        onSave: async (nextHotspot) => {
          const updated =
            sel.source === 'gallery' || this.isGalleryMode
              ? await api.updateGalleryDecorationPlacement(sel.id, { hotspotOverride: nextHotspot })
              : await api.updateDecorationPlacement(sel.id, { hotspotOverride: nextHotspot });
          const resolved = this.resolveDecorationPlacement(
            updated,
            sel.source ?? (this.isGalleryMode ? 'gallery' : 'exhibition'),
          );
          if (resolved) {
            await this.engine?.addOrUpdateDecorationPlacement(resolved);
            this.selectDecorationPlacement(resolved);
          }
          this.showStatus(this.t('backoffice.editor.hotspotSaved'));
        },
      });
    });
    dialog.querySelector<HTMLButtonElement>('[data-sel-remove]')?.addEventListener('click', () => {
      if (this.selectedDecorationPlacement) {
        void this.handleRemoveDecorationPlacement(this.selectedDecorationPlacement);
      }
    });
    dialog.querySelector<HTMLButtonElement>('[data-sel-done]')?.addEventListener('click', () => {
      this.selectDecorationPlacement(null);
    });

    // Selected sculpture placement controls (artworks mode)
    const placementScaleInput = dialog.querySelector<HTMLInputElement>('[data-sel-placement-scale]');
    placementScaleInput?.addEventListener('change', () => {
      const sel = this.selectedPlacement;
      if (!sel) return;
      const nextScale = clampPlacementScale(Number(placementScaleInput.value));
      placementScaleInput.value = String(Number(nextScale.toFixed(2)));
      void this.handleTransformPlacement(sel, { scaleOverride: nextScale }, true);
    });
    dialog.querySelector<HTMLButtonElement>('[data-sel-placement-rot-left]')?.addEventListener('click', () => {
      void this.handleRotateSelectedPlacement(-45);
    });
    dialog.querySelector<HTMLButtonElement>('[data-sel-placement-rot-right]')?.addEventListener('click', () => {
      void this.handleRotateSelectedPlacement(45);
    });
    dialog.querySelector<HTMLButtonElement>('[data-sel-placement-remove]')?.addEventListener('click', () => {
      if (this.selectedPlacement) {
        void this.handleRemovePlacement(this.selectedPlacement);
      }
    });
    dialog.querySelector<HTMLButtonElement>('[data-sel-placement-done]')?.addEventListener('click', () => {
      this.selectPlacement(null);
    });

    // Keyboard shortcuts
    this.keydownHandler = (evt: KeyboardEvent) => {
      const tag = (evt.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (this.mode === 'decorations') {
        if (evt.key === 'r' || evt.key === 'R' || evt.key === 'e' || evt.key === 'E') {
          evt.preventDefault();
          if (this.selectedDecorationPlacement) {
            void this.handleRotateSelectedDecoration(45);
          } else {
            this.stepNewDecorationRotation(45);
          }
        } else if (evt.key === 'q' || evt.key === 'Q') {
          evt.preventDefault();
          if (this.selectedDecorationPlacement) {
            void this.handleRotateSelectedDecoration(-45);
          } else {
            this.stepNewDecorationRotation(-45);
          }
        } else if ((evt.key === 'Delete' || evt.key === 'Backspace') && this.selectedDecorationPlacement) {
          evt.preventDefault();
          void this.handleRemoveDecorationPlacement(this.selectedDecorationPlacement);
        }
      } else if (this.selectedPlacement && (evt.key === 'r' || evt.key === 'R' || evt.key === 'e' || evt.key === 'E')) {
        evt.preventDefault();
        void this.handleRotateSelectedPlacement(45);
      } else if (this.selectedPlacement && (evt.key === 'q' || evt.key === 'Q')) {
        evt.preventDefault();
        void this.handleRotateSelectedPlacement(-45);
      } else if (this.selectedPlacement && (evt.key === 'Delete' || evt.key === 'Backspace')) {
        evt.preventDefault();
        void this.handleRemovePlacement(this.selectedPlacement);
      } else if (evt.key === 'g' || evt.key === 'G') {
        evt.preventDefault();
        this.guideGrid.enabled = !this.guideGrid.enabled;
        syncGridUi();
      }
    };
    dialog.addEventListener('keydown', this.keydownHandler);

    const canvas = dialog.querySelector<HTMLCanvasElement>('.bo-editor-canvas');
    if (!canvas) return;

    try {
      const [existingPlacements, existingGalleryDecorationPlacements, existingExhibitionDecorationPlacements] =
        this.isGalleryMode || !this.exhibition
          ? [
              [] as ApiEntity[],
              await api.listGalleryDecorationPlacements(this.gallery.id),
              [] as ApiEntity[],
            ]
          : await Promise.all([
              api.listPlacements(this.exhibition.id),
              api.listGalleryDecorationPlacements(this.gallery.id),
              api.listDecorationPlacements(this.exhibition.id),
            ]);

      this.placementsByArtwork.clear();
      this.selectPlacement(null);
      for (const p of existingPlacements) {
        const artId = String(p.artworkId);
        const list = this.placementsByArtwork.get(artId) ?? [];
        list.push(p.id);
        this.placementsByArtwork.set(artId, list);
      }
      this.otherExhibitionPlacedCount = computeOtherExhibitionPlacedCounts(
        this.artworks,
        (id) => this.getPlacedCount(id),
      );
      if (!this.isGalleryMode) {
        this.refreshArtistOptions();
        this.refreshArtworkOptions();
      }
      this.refreshDecorationOptions();

      this.engine = new GalleryEngine(canvas, {
        onSurfacePick: (pick) => {
          void this.handleSurfacePick(pick);
        },
        onSelectEditPlacement: (placement) => {
          this.selectPlacement(placement);
        },
        onTransformPlacement: (placement, update) => {
          void this.handleTransformPlacement(placement, update);
        },
        onRemovePlacement: (placement) => {
          void this.handleRemovePlacement(placement);
        },
        onSelectDecorationPlacement: (placement) => {
          this.setDecorationToolMode('select');
          this.selectDecorationPlacement(placement);
        },
        onTransformDecorationPlacement: (placement, update) => {
          void this.handleTransformDecorationPlacement(placement, update);
        },
        onRemoveDecorationPlacement: (placement) => {
          void this.handleRemoveDecorationPlacement(placement);
        },
      });
      this.engine.setEditMode(true);
      this.engine.setEditCategory(this.mode);
      this.setDecorationToolMode('select');
      this.engine.setGuideGrid(this.guideGrid);

      const payload = this.buildPayload(
        existingPlacements,
        existingGalleryDecorationPlacements,
        existingExhibitionDecorationPlacements,
      );
      await this.engine.loadExhibition(payload);
      if (this.closed) return;
      if (this.isGalleryMode) {
        this.syncDecorationPreview();
      } else {
        this.syncArtworkPreview();
      }
      this.engine.resize();
      await this.engine.waitUntilReady();
      if (this.closed) return;
      this.dismissLoadingOverlay();
      requestAnimationFrame(() => this.engine?.resize());
    } catch (err) {
      this.dismissLoadingOverlay(true);
      this.showStatus(this.t('backoffice.editor.loadError', { details: String(err) }), 8000);
    }
  }

  private dismissLoadingOverlay(immediate = false): void {
    const overlay = this.dialog?.querySelector<HTMLElement>('[data-editor-loading]');
    if (!overlay) return;
    if (immediate) {
      overlay.remove();
      return;
    }
    overlay.classList.add('bo-editor-loading--fading');
    setTimeout(() => {
      overlay.remove();
    }, 300);
  }

  private showStatus(message: string, durationMs = 5000): void {
    const statusEl = this.dialog?.querySelector<HTMLParagraphElement>('.bo-editor-status');
    if (!statusEl) return;

    if (this.statusTimer !== null) {
      clearTimeout(this.statusTimer);
      this.statusTimer = null;
    }

    const trimmed = message.trim();
    if (!trimmed) {
      statusEl.textContent = '';
      statusEl.hidden = true;
      return;
    }

    statusEl.textContent = trimmed;
    statusEl.hidden = false;

    if (durationMs > 0) {
      this.statusTimer = setTimeout(() => {
        statusEl.textContent = '';
        statusEl.hidden = true;
        this.statusTimer = null;
      }, durationMs);
    }
  }

  private stepNewDecorationRotation(deltaDeg: number): void {
    this.decorationRotationDeg = stepRotationDeg(this.decorationRotationDeg, deltaDeg);
    this.updateDecorationAngleBadge();
    this.syncDecorationPreview();
  }

  private updateDecorationAngleBadge(): void {
    const badge = this.dialog?.querySelector<HTMLElement>('[data-dec-angle]');
    if (badge) badge.textContent = formatAngleDeg(this.decorationRotationDeg);
  }

  private syncArtworkPreview(): void {
    if (this.mode !== 'artworks' || !this.selectedArtworkId) {
      this.engine?.setArtworkPreview(null);
      return;
    }
    const artwork = this.artworks.find((a) => a.id === this.selectedArtworkId);
    if (!artwork) {
      this.engine?.setArtworkPreview(null);
      return;
    }
    const editionSize = Math.max(1, Number(artwork.editionSize ?? 1));
    if (this.getPlacedCount(artwork.id) >= editionSize) {
      this.engine?.setArtworkPreview(null);
      return;
    }
    this.engine?.setArtworkPreview(buildArtworkPreviewSpec(artwork, this.frames, this.pedestals));
  }

  private setDecorationToolMode(tool: DecorationToolMode): void {
    this.decorationToolMode = tool;
    this.dialog?.querySelectorAll<HTMLButtonElement>('[data-dec-tool]').forEach((btn) => {
      const active = btn.dataset.decTool === tool;
      btn.classList.toggle('bo-btn--primary', active);
      btn.classList.toggle('bo-btn--secondary', !active);
    });
    this.dialog?.querySelectorAll<HTMLElement>('[data-dec-place-controls]').forEach((el) => {
      el.hidden = tool !== 'place';
    });
    if (tool === 'place') {
      this.selectDecorationPlacement(null);
    }
    this.engine?.setDecorationToolMode(tool);
    this.syncDecorationPreview();
  }

  private setGizmoMode(mode: GizmoMode): void {
    this.gizmoMode = mode;
    this.dialog?.querySelectorAll<HTMLButtonElement>('[data-gizmo-mode]').forEach((btn) => {
      const active = btn.dataset.gizmoMode === mode;
      btn.classList.toggle('bo-btn--primary', active);
      btn.classList.toggle('bo-btn--secondary', !active);
    });
    this.engine?.setGizmoMode(mode);
  }

  private selectPlacement(placement: ResolvedPlacement | null): void {
    const setSelectedGroupsHidden = (hidden: boolean) => {
      this.dialog?.querySelectorAll<HTMLElement>('[data-selected-placement-group]').forEach((el) => {
        el.hidden = hidden;
      });
    };

    this.selectedPlacement = placement;
    this.engine?.setSelectedPlacement(placement?.id ?? null);

    const nameEl = this.dialog?.querySelector<HTMLElement>('[data-selected-placement-name]');
    const angleEl = this.dialog?.querySelector<HTMLElement>('[data-sel-placement-angle]');
    const scaleInput = this.dialog?.querySelector<HTMLInputElement>('[data-sel-placement-scale]');

    if (!placement) {
      setSelectedGroupsHidden(true);
      return;
    }

    const deg = stepRotationDeg(Math.round(((placement.rotation?.y ?? 0) * 180) / Math.PI), 0);
    setSelectedGroupsHidden(false);
    if (nameEl) {
      nameEl.textContent = this.t('backoffice.editor.selectedPlacement', { title: placement.artwork.title });
    }
    if (angleEl) {
      angleEl.textContent = formatAngleDeg(deg);
    }
    if (scaleInput) {
      scaleInput.value = String(Number(clampPlacementScale(placement.scaleOverride || 1).toFixed(2)));
    }
  }

  private async handleTransformPlacement(
    placement: ResolvedPlacement,
    update: PlacementTransformUpdate,
    rerenderNode = false,
  ): Promise<void> {
    try {
      const payload: PlacementTransformUpdate = {
        ...update,
        ...(update.scaleOverride !== undefined
          ? { scaleOverride: clampPlacementScale(update.scaleOverride) }
          : {}),
      };
      const updated = await api.updatePlacement(placement.id, payload);
      const resolved = this.resolvePlacement(updated);
      if (resolved) {
        this.selectedPlacement = resolved;
        if (payload.rotation) {
          const angleEl = this.dialog?.querySelector<HTMLElement>('[data-sel-placement-angle]');
          if (angleEl) {
            const deg = stepRotationDeg(Math.round(((resolved.rotation?.y ?? 0) * 180) / Math.PI), 0);
            angleEl.textContent = formatAngleDeg(deg);
          }
        }
        if (payload.scaleOverride !== undefined) {
          const scaleInput = this.dialog?.querySelector<HTMLInputElement>('[data-sel-placement-scale]');
          if (scaleInput) {
            scaleInput.value = String(Number(resolved.scaleOverride.toFixed(2)));
          }
        }
        if (rerenderNode || payload.scaleOverride !== undefined) {
          await this.engine?.addOrUpdatePlacement(resolved);
          this.selectPlacement(resolved);
        }
      }
      this.showStatus(
        this.t('backoffice.editor.placementTransformedStatus', {
          title: placement.artwork.title,
        }),
      );
    } catch (err) {
      this.showStatus(`${this.t('common.errorPrefix')}: ${(err as Error).message}`);
    }
  }

  private async handleRotateSelectedPlacement(deltaDeg: number): Promise<void> {
    const sel = this.selectedPlacement;
    if (!sel) return;

    const currentDeg = Math.round(((sel.rotation?.y ?? 0) * 180) / Math.PI);
    const nextDeg = stepRotationDeg(currentDeg, deltaDeg);
    const nextRotRad = Number(((nextDeg * Math.PI) / 180).toFixed(4));
    const nextRot = { x: sel.rotation.x, y: nextRotRad, z: sel.rotation.z };

    await this.handleTransformPlacement(sel, { rotation: nextRot }, true);
  }

  private async handleTransformDecorationPlacement(
    placement: ResolvedDecorationPlacement,
    update: DecorationTransformUpdate,
  ): Promise<void> {
    if (isInheritedDecorationPlacement(this.isGalleryMode, placement)) return;
    try {
      const updated =
        placement.source === 'gallery' || this.isGalleryMode
          ? await api.updateGalleryDecorationPlacement(placement.id, update)
          : await api.updateDecorationPlacement(placement.id, update);
      const resolved = this.resolveDecorationPlacement(
        updated,
        placement.source ?? (this.isGalleryMode ? 'gallery' : 'exhibition'),
      );
      if (resolved) {
        this.selectedDecorationPlacement = resolved;
        if (update.rotation) {
          const angleEl = this.dialog?.querySelector<HTMLElement>('[data-sel-angle]');
          if (angleEl) {
            const deg = stepRotationDeg(Math.round(((resolved.rotation?.y ?? 0) * 180) / Math.PI), 0);
            angleEl.textContent = formatAngleDeg(deg);
          }
        }
        if (update.scaleOverride !== undefined) {
          await this.engine?.addOrUpdateDecorationPlacement(resolved);
          this.selectDecorationPlacement(resolved);
        }
      }
      this.showStatus(
        this.t('backoffice.editor.decorationTransformedStatus', {
          name: placement.decoration.name,
        }),
      );
    } catch (err) {
      this.showStatus(`${this.t('common.errorPrefix')}: ${(err as Error).message}`);
    }
  }

  private syncDecorationPreview(): void {
    if (this.mode !== 'decorations' || this.decorationToolMode !== 'place' || !this.selectedDecorationId) {
      this.engine?.setDecorationPreview(null, 0);
      return;
    }
    const dec = this.decorations.find((d) => d.id === this.selectedDecorationId);
    if (!dec) {
      this.engine?.setDecorationPreview(null, 0);
      return;
    }
    this.engine?.setDecorationPreview(this.toDecorationSpec(dec), this.decorationRotationDeg);
  }

  private selectDecorationPlacement(placement: ResolvedDecorationPlacement | null): void {
    const setSelectedGroupsHidden = (hidden: boolean) => {
      this.dialog?.querySelectorAll<HTMLElement>('[data-selected-dec-group]').forEach((el) => {
        el.hidden = hidden;
      });
    };

    if (placement && isInheritedDecorationPlacement(this.isGalleryMode, placement)) {
      this.selectedDecorationPlacement = null;
      this.engine?.setSelectedDecorationPlacement(null);
      setSelectedGroupsHidden(true);
      this.showStatus(
        this.t('backoffice.editor.inheritedDecorationStatus', { name: placement.decoration.name }),
      );
      return;
    }

    this.selectedDecorationPlacement = placement;
    this.engine?.setSelectedDecorationPlacement(placement?.id ?? null);

    const nameEl = this.dialog?.querySelector<HTMLElement>('[data-selected-dec-name]');
    const angleEl = this.dialog?.querySelector<HTMLElement>('[data-sel-angle]');
    const hotspotBtn = this.dialog?.querySelector<HTMLButtonElement>('[data-sel-hotspot]');

    if (!placement) {
      setSelectedGroupsHidden(true);
      return;
    }

    if (hotspotBtn) {
      const hasHotspot = Boolean(placement.hotspotOverride?.enabled ?? placement.decoration.hotspotConfig?.enabled);
      hotspotBtn.classList.toggle('bo-btn--primary', hasHotspot);
      hotspotBtn.classList.toggle('bo-btn--secondary', !hasHotspot);
    }

    const deg = stepRotationDeg(Math.round(((placement.rotation?.y ?? 0) * 180) / Math.PI), 0);
    setSelectedGroupsHidden(false);
    if (nameEl) {
      nameEl.textContent = this.t('backoffice.editor.selectedDecoration', { name: placement.decoration.name });
    }
    if (angleEl) {
      angleEl.textContent = formatAngleDeg(deg);
    }
  }

  private async handleRotateSelectedDecoration(deltaDeg: number): Promise<void> {
    const sel = this.selectedDecorationPlacement;
    if (!sel || isInheritedDecorationPlacement(this.isGalleryMode, sel)) return;

    const currentDeg = Math.round(((sel.rotation?.y ?? 0) * 180) / Math.PI);
    const nextDeg = stepRotationDeg(currentDeg, deltaDeg);
    const nextRotRad = Number(((nextDeg * Math.PI) / 180).toFixed(4));

    const clamped = this.engine?.clampDecorationPosition(
      sel.position.x,
      sel.position.z,
      sel.decoration,
      nextRotRad,
      sel.scaleOverride,
    );

    if (clamped?.blocked) {
      this.showStatus(this.t('backoffice.editor.decorationBlockedStatus', { name: sel.decoration.name }));
      return;
    }

    const nextPos = clamped ? { x: clamped.x, y: 0, z: clamped.z } : sel.position;
    const nextRot = { x: 0, y: nextRotRad, z: 0 };

    try {
      const updatePayload = {
        position: nextPos,
        rotation: nextRot,
      };
      if (this.isGalleryMode) {
        await api.updateGalleryDecorationPlacement(sel.id, updatePayload);
      } else {
        await api.updateDecorationPlacement(sel.id, updatePayload);
      }
      const updated: ResolvedDecorationPlacement = {
        ...sel,
        position: nextPos,
        rotation: nextRot,
      };
      await this.engine?.addOrUpdateDecorationPlacement(updated);
      this.selectDecorationPlacement(updated);
      this.showStatus(
        this.t('backoffice.editor.decorationRotatedStatus', {
          name: sel.decoration.name,
          deg: nextDeg,
        }),
      );
    } catch (err) {
      this.showStatus(this.t('backoffice.editor.rotateError', { details: String(err) }), 8000);
    }
  }

  private getPlacedCount(artworkId: string): number {
    return this.placementsByArtwork.get(artworkId)?.length ?? 0;
  }

  private getGlobalPlacedCount(artworkId: string): number {
    return (this.otherExhibitionPlacedCount.get(artworkId) ?? 0) + this.getPlacedCount(artworkId);
  }

  private refreshArtistOptions(): void {
    const select = this.dialog?.querySelector<HTMLSelectElement>('[data-artist-select]');
    if (!select) return;
    const sorted = sortArtistsByName(this.artists);
    const totalMatching = filterEditorArtworks(this.artworks, {
      artistId: '',
      kind: this.selectedKindFilter,
      unplacedOnly: this.unplacedOnlyFilter,
      getGlobalPlacedCount: (id) => this.getGlobalPlacedCount(id),
    }).length;
    const allOption = `<option value="" ${this.selectedArtistId === '' ? 'selected' : ''}>${escapeHtml(this.t('backoffice.editor.allArtists'))} (${totalMatching})</option>`;
    const artistOptions = sorted
      .map((artist) => {
        const count = filterEditorArtworks(this.artworks, {
          artistId: artist.id,
          kind: this.selectedKindFilter,
          unplacedOnly: this.unplacedOnlyFilter,
          getGlobalPlacedCount: (id) => this.getGlobalPlacedCount(id),
        }).length;
        return `<option value="${artist.id}" ${artist.id === this.selectedArtistId ? 'selected' : ''}>${escapeHtml(String(artist.name))} (${count})</option>`;
      })
      .join('');
    select.innerHTML = `${allOption}${artistOptions}`;
  }

  private updateSelectedArtworkItemState(): void {
    const sidebar = this.dialog?.querySelector<HTMLElement>('[data-artwork-sidebar]');
    if (!sidebar) return;
    sidebar.querySelectorAll<HTMLButtonElement>('[data-artwork-item]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.artworkItem === this.selectedArtworkId));
    });
  }

  private renderArtworkListItem(artwork: ApiEntity, isHung: boolean): string {
    const count = this.getPlacedCount(artwork.id);
    const editionSize = Math.max(1, Number(artwork.editionSize ?? 1));
    const isSelected = artwork.id === this.selectedArtworkId;
    const thumbUrl = getArtworkThumbnailUrl(artwork);
    const workNo = artwork.workNumber ? `${String(artwork.workNumber)} · ` : '';
    const title = String(artwork.title ?? '');
    const dimensions = `${String(artwork.widthCm ?? '')}×${String(artwork.heightCm ?? '')} cm`;
    const thumbMarkup = thumbUrl
      ? `<img class="bo-artwork-item-img" src="${escapeHtml(thumbUrl)}" alt="" loading="lazy" decoding="async" />`
      : artwork.kind === 'sculpture'
        ? `<span class="bo-artwork-item-3d" aria-hidden="true">${escapeHtml(this.t('backoffice.editor.sculptureThumbBadge'))}</span>`
        : artwork.kind === 'video'
          ? `<span class="bo-artwork-item-video" aria-hidden="true">${renderIcon('video', { size: 15 })}</span>`
          : `<span class="bo-artwork-item-placeholder" aria-hidden="true">—</span>`;
    const badgeClass =
      count >= editionSize
        ? 'bo-artwork-item-badge bo-artwork-item-badge--full'
        : count > 0
          ? 'bo-artwork-item-badge bo-artwork-item-badge--partial'
          : 'bo-artwork-item-badge';

    return `
      <li class="bo-artwork-list-item">
        <button
          type="button"
          class="bo-artwork-item-btn"
          data-artwork-item="${escapeHtml(artwork.id)}"
          aria-pressed="${isSelected ? 'true' : 'false'}"
        >
          <span class="bo-artwork-item-thumb">${thumbMarkup}</span>
          <span class="bo-artwork-item-body">
            <span class="bo-artwork-item-title">${escapeHtml(workNo)}${escapeHtml(title)}</span>
            <span class="bo-artwork-item-meta">
              <span class="bo-artwork-item-dims">${escapeHtml(dimensions)}</span>
              <span class="${badgeClass}">${count}/${editionSize}</span>
            </span>
          </span>
        </button>
        ${
          isHung
            ? `<button
                type="button"
                class="bo-artwork-item-clear"
                data-clear-artwork-id="${escapeHtml(artwork.id)}"
                aria-label="${escapeHtml(this.t('backoffice.editor.clearSingleArtworkAria', { title }))}"
                title="${escapeHtml(this.t('backoffice.editor.clearArtwork'))}"
              >×</button>`
            : ''
        }
      </li>
    `;
  }

  private refreshArtworkOptions(options: { preferUnhungAfterPlace?: boolean } = {}): void {
    const unhungList = this.dialog?.querySelector<HTMLUListElement>('[data-artwork-list-unhung]');
    const hungList = this.dialog?.querySelector<HTMLUListElement>('[data-artwork-list-hung]');
    const unhungCountEl = this.dialog?.querySelector<HTMLElement>('[data-unhung-count]');
    const hungCountEl = this.dialog?.querySelector<HTMLElement>('[data-hung-count]');
    const unhungSection = this.dialog?.querySelector<HTMLElement>('[data-unhung-section]');
    const hungSection = this.dialog?.querySelector<HTMLElement>('[data-hung-section]');
    if (!unhungList || !hungList) return;

    const filtered = filterEditorArtworks(this.artworks, {
      artistId: this.selectedArtistId,
      kind: this.selectedKindFilter,
      unplacedOnly: this.unplacedOnlyFilter,
      getGlobalPlacedCount: (id) => this.getGlobalPlacedCount(id),
    });
    const partitioned = partitionArtworksByPlacement(filtered, (id) => this.getPlacedCount(id));

    this.selectedArtworkId = resolveNextArtworkSelection(
      partitioned,
      this.selectedArtworkId,
      Boolean(options.preferUnhungAfterPlace),
      (id) => this.getPlacedCount(id),
    );

    if (unhungCountEl) unhungCountEl.textContent = String(partitioned.unhung.length);
    if (hungCountEl) hungCountEl.textContent = String(partitioned.hung.length);

    unhungSection?.classList.toggle('bo-artwork-list-section--empty', partitioned.unhung.length === 0);
    hungSection?.classList.toggle('bo-artwork-list-section--empty', partitioned.hung.length === 0);

    if (filtered.length === 0) {
      const hasExtraFilter = Boolean(this.selectedKindFilter || this.unplacedOnlyFilter || !this.selectedArtistId);
      const emptyKey = hasExtraFilter
        ? 'backoffice.editor.noArtworksMatchingFilter'
        : 'backoffice.editor.noArtworksForArtist';
      unhungList.innerHTML = `<li class="bo-artwork-list-empty">${escapeHtml(this.t(emptyKey))}</li>`;
      hungList.innerHTML = `<li class="bo-artwork-list-empty">${escapeHtml(this.t('backoffice.editor.noHungArtworks'))}</li>`;
    } else {
      unhungList.innerHTML =
        partitioned.unhung.length > 0
          ? partitioned.unhung.map((a) => this.renderArtworkListItem(a, false)).join('')
          : `<li class="bo-artwork-list-empty">${escapeHtml(this.t('backoffice.editor.allArtworksHung'))}</li>`;

      hungList.innerHTML =
        partitioned.hung.length > 0
          ? partitioned.hung.map((a) => this.renderArtworkListItem(a, true)).join('')
          : `<li class="bo-artwork-list-empty">${escapeHtml(this.t('backoffice.editor.noHungArtworks'))}</li>`;
    }

    if (this.unplacedOnlyFilter) {
      this.refreshArtistOptions();
    }
    this.updateClearButton();
    this.updateAssistantButton();
    this.syncArtworkPreview();
  }

  private updateAssistantButton(): void {
    const btn = this.dialog?.querySelector<HTMLButtonElement>('[data-hanging-assistant]');
    if (!btn) return;
    if (this.autoHanging || this.clearingAll || this.isGalleryMode) {
      btn.disabled = true;
      return;
    }
    const candidates = buildAutoHangCandidates(
      this.artworks,
      this.selectedArtistId,
      (id) => this.getPlacedCount(id),
      this.frames,
      this.pedestals,
    );
    btn.disabled = candidates.length === 0;
  }

  private openAssistantDialog(): void {
    if (this.autoHanging || this.isGalleryMode || !this.exhibition) return;

    const candidates = buildAutoHangCandidates(
      this.artworks,
      this.selectedArtistId,
      (id) => this.getPlacedCount(id),
      this.frames,
      this.pedestals,
    );
    const artist = this.artists.find((a) => a.id === this.selectedArtistId);
    const artistName = artist ? String(artist.name ?? '') : this.t('backoffice.editor.allArtists');

    openHangingAssistantDialog({
      artistName,
      unhungPaintingCount: candidates.length,
      initialOptions: this.lastAutoHangOptions,
      t: this.t,
      onConfirm: (options) => {
        this.lastAutoHangOptions = { ...options };
        void this.executeAutoHanging(options);
      },
    });
  }

  private async executeAutoHanging(options: AutoHangOptions): Promise<void> {
    if (!this.exhibition || !this.engine || this.autoHanging) return;

    const candidates = buildAutoHangCandidates(
      this.artworks,
      this.selectedArtistId,
      (id) => this.getPlacedCount(id),
      this.frames,
      this.pedestals,
    );
    if (candidates.length === 0) {
      this.showStatus(this.t('backoffice.editor.assistantNoUnhung'));
      return;
    }

    const context = this.engine.getAutoHangContext();
    if (!context.floorPlan) {
      this.showStatus(this.t('backoffice.editor.assistantUnsupportedGallery'), 7000);
      return;
    }

    const plan = planAutoHanging(candidates, context, options);
    if (plan.placements.length === 0) {
      this.showStatus(
        this.t('backoffice.editor.assistantDonePartial', {
          placed: 0,
          unplaced: plan.unplacedArtworkIds.length,
        }),
        7000,
      );
      return;
    }

    this.autoHanging = true;
    this.updateAssistantButton();
    this.updateClearButton();
    this.showStatus(
      this.t('backoffice.editor.assistantWorking', { count: plan.placements.length }),
      0,
    );

    let placedCount = 0;
    try {
      for (const planned of plan.placements) {
        if (this.closed) break;
        const created = await api.createPlacement(this.exhibition.id, {
          exhibitionId: this.exhibition.id,
          artworkId: planned.artworkId,
          placementType: 'wall',
          position: planned.position,
          rotation: planned.rotation,
          surfaceMeshName: planned.surfaceMeshName,
        });

        const resolved = this.resolvePlacement(created);
        if (resolved) {
          await this.engine?.addOrUpdatePlacement(resolved);
        }

        const list = this.placementsByArtwork.get(planned.artworkId) ?? [];
        list.push(created.id);
        this.placementsByArtwork.set(planned.artworkId, list);
        placedCount += 1;
      }

      if (!this.closed) {
        this.refreshArtworkOptions({ preferUnhungAfterPlace: true });
        if (plan.unplacedArtworkIds.length > 0) {
          this.showStatus(
            this.t('backoffice.editor.assistantDonePartial', {
              placed: placedCount,
              unplaced: plan.unplacedArtworkIds.length,
            }),
            8000,
          );
        } else {
          this.showStatus(
            this.t('backoffice.editor.assistantDone', { placed: placedCount }),
            6000,
          );
        }
      }
    } catch (err) {
      if (!this.closed) {
        this.refreshArtworkOptions();
        this.showStatus(this.t('backoffice.editor.assistantError', { details: String(err) }), 8000);
      }
    } finally {
      this.autoHanging = false;
      if (!this.closed) {
        this.updateAssistantButton();
        this.updateClearButton();
      }
    }
  }

  private updateClearButton(): void {
    const busy = this.autoHanging || this.clearingAll;
    const clearOneBtn = this.dialog?.querySelector<HTMLButtonElement>('[data-clear-artwork]');
    if (clearOneBtn) {
      const placedCount = this.selectedArtworkId ? this.getPlacedCount(this.selectedArtworkId) : 0;
      clearOneBtn.disabled = busy || placedCount === 0;
    }
    const clearAllBtn = this.dialog?.querySelector<HTMLButtonElement>('[data-clear-all-artworks]');
    if (clearAllBtn) {
      const totalPlacedCount = collectAllPlacementIds(this.placementsByArtwork).length;
      clearAllBtn.disabled = busy || totalPlacedCount === 0;
    }
  }

  private openClearAllDialog(): void {
    if (this.isGalleryMode || !this.exhibition || this.autoHanging || this.clearingAll) return;
    const placementIds = collectAllPlacementIds(this.placementsByArtwork);
    if (placementIds.length === 0) return;

    openClearAllConfirmDialog({
      placedCount: placementIds.length,
      t: this.t,
      onConfirm: () => {
        void this.handleClearAllArtworks();
      },
    });
  }

  private async handleClearAllArtworks(): Promise<void> {
    if (this.isGalleryMode || !this.exhibition || this.autoHanging || this.clearingAll) return;
    const existingIds = collectAllPlacementIds(this.placementsByArtwork);
    if (existingIds.length === 0) return;

    this.clearingAll = true;
    this.updateClearButton();
    this.updateAssistantButton();

    try {
      const result = await api.deleteAllPlacements(this.exhibition.id);
      const idsToRemove = new Set([...existingIds, ...(result.deletedIds ?? [])]);
      for (const id of idsToRemove) {
        this.engine?.removePlacement(id);
      }
      this.placementsByArtwork.clear();
      this.selectPlacement(null);

      if (!this.closed) {
        this.refreshArtworkOptions();
        this.showStatus(
          this.t('backoffice.editor.clearedAllStatus', {
            count: result.deletedCount ?? existingIds.length,
          }),
        );
      }
    } catch (err) {
      if (!this.closed) {
        this.showStatus(this.t('backoffice.editor.removeError', { details: String(err) }), 8000);
      }
    } finally {
      this.clearingAll = false;
      if (!this.closed) {
        this.updateClearButton();
        this.updateAssistantButton();
      }
    }
  }

  private async handleClearArtwork(artworkId: string): Promise<void> {
    if (!artworkId) return;
    const placementIds = [...(this.placementsByArtwork.get(artworkId) ?? [])];
    if (placementIds.length === 0) return;

    const artwork = this.artworks.find((a) => a.id === artworkId);
    try {
      await Promise.all(placementIds.map((id) => api.deletePlacement(id)));
      for (const id of placementIds) {
        this.engine?.removePlacement(id);
      }
      this.placementsByArtwork.delete(artworkId);
      if (this.selectedPlacement && placementIds.includes(this.selectedPlacement.id)) {
        this.selectPlacement(null);
      }
      this.refreshArtworkOptions();

      this.showStatus(
        this.t('backoffice.editor.clearedStatus', {
          count: placementIds.length,
          title: String(artwork?.title ?? artworkId),
        }),
      );
    } catch (err) {
      this.showStatus(this.t('backoffice.editor.removeError', { details: String(err) }), 8000);
    }
  }

  private refreshDecorationOptions(): void {
    const select = this.dialog?.querySelector<HTMLSelectElement>('[data-decoration-select]');
    if (!select) return;
    select.innerHTML = this.decorations
      .map(
        (d) =>
          `<option value="${d.id}" ${d.id === this.selectedDecorationId ? 'selected' : ''}>${escapeHtml(String(d.name))} (${escapeHtml(String(d.type))} · ×${String(d.scale ?? 1)})</option>`,
      )
      .join('');
    this.updateDecorationAngleBadge();
  }

  private async handleRemovePlacement(placement: ResolvedPlacement): Promise<void> {
    try {
      await api.deletePlacement(placement.id);
      this.engine?.removePlacement(placement.id);
      if (this.selectedPlacement?.id === placement.id) {
        this.selectPlacement(null);
      }

      const remaining = (this.placementsByArtwork.get(placement.artworkId) ?? []).filter((id) => id !== placement.id);
      if (remaining.length === 0) {
        this.placementsByArtwork.delete(placement.artworkId);
      } else {
        this.placementsByArtwork.set(placement.artworkId, remaining);
      }
      this.refreshArtworkOptions();

      this.showStatus(
        this.t('backoffice.editor.removedStatus', {
          title: placement.artwork.title,
        }),
      );
    } catch (err) {
      this.showStatus(this.t('backoffice.editor.removeError', { details: String(err) }), 8000);
    }
  }

  private async handleRemoveDecorationPlacement(placement: ResolvedDecorationPlacement): Promise<void> {
    if (isInheritedDecorationPlacement(this.isGalleryMode, placement)) {
      this.showStatus(
        this.t('backoffice.editor.inheritedDecorationStatus', { name: placement.decoration.name }),
      );
      return;
    }

    try {
      if (this.isGalleryMode) {
        await api.deleteGalleryDecorationPlacement(placement.id);
      } else {
        await api.deleteDecorationPlacement(placement.id);
      }
      this.engine?.removeDecorationPlacement(placement.id);
      if (this.selectedDecorationPlacement?.id === placement.id) {
        this.selectDecorationPlacement(null);
      }
      this.showStatus(
        this.t('backoffice.editor.decorationRemovedStatus', {
          name: placement.decoration.name,
        }),
      );
    } catch (err) {
      this.showStatus(this.t('backoffice.editor.removeError', { details: String(err) }), 8000);
    }
  }

  private async handleSurfacePick(pick: SurfacePickResult): Promise<void> {
    if (this.mode === 'decorations') {
      if (!this.selectedDecorationId) {
        this.showStatus(this.t('backoffice.editor.noDecorations'));
        return;
      }
      const dec = this.decorations.find((d) => d.id === this.selectedDecorationId);
      if (!dec) return;

      const decSpec = this.toDecorationSpec(dec);
      const rotRad = Number(((this.decorationRotationDeg * Math.PI) / 180).toFixed(4));

      // Decals, video projections, and 3D wall texts can be placed onto both walls and floors
      if (decSpec.type === 'decal' || decSpec.type === 'video' || decSpec.type === 'text_mesh') {
        if (pick.placementType !== 'wall' && pick.placementType !== 'floor') return;
        const decalData = {
          decorationId: dec.id,
          position: {
            x: Number(pick.position.x.toFixed(4)),
            y: Number(pick.position.y.toFixed(4)),
            z: Number(pick.position.z.toFixed(4)),
          },
          rotation: { x: 0, y: rotRad, z: 0 },
          surfaceNormal: pick.normal
            ? {
                x: Number(pick.normal.x.toFixed(4)),
                y: Number(pick.normal.y.toFixed(4)),
                z: Number(pick.normal.z.toFixed(4)),
              }
            : pick.placementType === 'floor'
              ? { x: 0, y: 1, z: 0 }
              : { x: 0, y: 0, z: 1 },
          scaleOverride: 1,
        };
        try {
          const created = this.isGalleryMode || !this.exhibition
            ? await api.createGalleryDecorationPlacement(this.gallery.id, {
                galleryId: this.gallery.id,
                ...decalData,
              })
            : await api.createDecorationPlacement(this.exhibition.id, {
                exhibitionId: this.exhibition.id,
                ...decalData,
              });
          const resolved = this.resolveDecorationPlacement(created, this.isGalleryMode ? 'gallery' : 'exhibition');
          if (resolved) {
            await this.engine?.addOrUpdateDecorationPlacement(resolved);
            this.selectDecorationPlacement(resolved);
          }
          this.showStatus(
            this.t('backoffice.editor.decorationPlacedStatus', {
              name: String(dec.name),
              x: pick.position.x,
              z: pick.position.z,
            }),
          );
        } catch (err) {
          this.showStatus(this.t('backoffice.editor.placeError', { details: String(err) }), 8000);
        }
        return;
      }

      if (pick.placementType !== 'floor') return;
      const clamped = this.engine?.clampDecorationPosition(
        pick.position.x,
        pick.position.z,
        decSpec,
        rotRad,
        1,
      );

      if (clamped?.blocked) {
        this.showStatus(this.t('backoffice.editor.decorationBlockedStatus', { name: String(dec.name) }));
        return;
      }

      const finalX = clamped ? clamped.x : pick.position.x;
      const finalZ = clamped ? clamped.z : pick.position.z;

      const floorDecData = {
        decorationId: dec.id,
        position: { x: finalX, y: 0, z: finalZ },
        rotation: { x: 0, y: rotRad, z: 0 },
        scaleOverride: 1,
      };

      try {
        const created = this.isGalleryMode || !this.exhibition
          ? await api.createGalleryDecorationPlacement(this.gallery.id, {
              galleryId: this.gallery.id,
              ...floorDecData,
            })
          : await api.createDecorationPlacement(this.exhibition.id, {
              exhibitionId: this.exhibition.id,
              ...floorDecData,
            });
        const resolved = this.resolveDecorationPlacement(created, this.isGalleryMode ? 'gallery' : 'exhibition');
        if (resolved) {
          await this.engine?.addOrUpdateDecorationPlacement(resolved);
          this.selectDecorationPlacement(resolved);
        }
        const statusKey = clamped?.snappedToCorner
          ? 'backoffice.editor.decorationCornerSnappedStatus'
          : 'backoffice.editor.decorationPlacedStatus';
        this.showStatus(
          this.t(statusKey, {
            name: String(dec.name),
            x: finalX,
            z: finalZ,
          }),
        );
      } catch (err) {
        this.showStatus(this.t('backoffice.editor.placeError', { details: String(err) }), 8000);
      }
      return;
    }

    if (!this.selectedArtworkId) {
      this.showStatus(this.t('backoffice.editor.noArtworks'));
      return;
    }

    const artwork = this.artworks.find((a) => a.id === this.selectedArtworkId);
    if (!artwork) return;

    const editionSize = Math.max(1, Number(artwork.editionSize ?? 1));
    const currentCount = this.getPlacedCount(artwork.id);
    if (currentCount >= editionSize) {
      this.showStatus(
        this.t('backoffice.editor.editionLimitReached', {
          title: String(artwork.title),
          max: editionSize,
        }),
      );
      return;
    }

    const placementType =
      artwork.kind === 'sculpture' && pick.placementType === 'floor'
        ? artwork.defaultPedestalId
          ? 'pedestal'
          : 'floor'
        : pick.placementType;

    let finalPosition = pick.position;
    if (placementType === 'wall') {
      const previewBounds = computeArtworkPreviewBounds(
        buildArtworkPreviewSpec(artwork, this.frames, this.pedestals),
      );
      const wallHeightMeters = pick.wallHeightMeters ?? this.engine?.getWallHeightMeters() ?? 4.6;
      finalPosition = computeAlignedArtworkPosition(
        {
          x: pick.position.x,
          y: pick.position.y,
          z: pick.position.z,
          rotationY: pick.rotation.y,
        },
        previewBounds.outerHeight,
        wallHeightMeters,
        this.guideGrid,
      );
    }

    if (!this.exhibition) return;

    try {
      const created = await api.createPlacement(this.exhibition.id, {
        exhibitionId: this.exhibition.id,
        artworkId: artwork.id,
        placementType,
        position: finalPosition,
        rotation: pick.rotation,
        surfaceMeshName: pick.surfaceMeshName,
      });

      const resolved = this.resolvePlacement(created);
      if (resolved) {
        await this.engine?.addOrUpdatePlacement(resolved);
        if (artwork.kind === 'sculpture') {
          this.selectPlacement(resolved);
        }
      }

      const list = this.placementsByArtwork.get(artwork.id) ?? [];
      list.push(created.id);
      this.placementsByArtwork.set(artwork.id, list);
      this.refreshArtworkOptions({ preferUnhungAfterPlace: true });

      this.showStatus(
        this.t('backoffice.editor.placedStatus', {
          title: String(artwork.title),
          surface: pick.surfaceMeshName,
          x: finalPosition.x,
          y: finalPosition.y,
          z: finalPosition.z,
        }),
      );
    } catch (err) {
      this.showStatus(this.t('backoffice.editor.placeError', { details: String(err) }), 8000);
    }
  }

  private buildPayload(
    placements: ApiEntity[],
    galleryDecPlacements: ApiEntity[],
    exhibitionDecPlacements: ApiEntity[],
  ): ExhibitionPayload {
    const defaultMeta = {
      spawnPosition: { x: 0, y: 1.65, z: 5 },
      spawnRotationY: Math.PI,
      wallMeshPrefix: 'wall_',
      floorMeshPrefix: 'floor_',
      colliderMeshPrefix: 'collider_',
    };

    const galleryDecorations: DecorationSpec[] = this.decorations.map((d) => this.toDecorationSpec(d));
    const resolvedGalleryDecs = galleryDecPlacements
      .map((dp) => this.resolveDecorationPlacement(dp, 'gallery'))
      .filter((dp): dp is ResolvedDecorationPlacement => dp !== null);
    const resolvedExhibitionDecs = exhibitionDecPlacements
      .map((dp) => this.resolveDecorationPlacement(dp, 'exhibition'))
      .filter((dp): dp is ResolvedDecorationPlacement => dp !== null);

    return {
      exhibition: {
        id: this.exhibition?.id ?? this.gallery.id,
        slug: String(this.exhibition?.slug ?? this.gallery.slug ?? ''),
        title: String(this.exhibition?.title ?? this.gallery.name ?? ''),
        subtitle: String(this.exhibition?.subtitle ?? ''),
        description: String(this.exhibition?.description ?? ''),
        startsAt: (this.exhibition?.startsAt as string | null) ?? null,
        endsAt: (this.exhibition?.endsAt as string | null) ?? null,
        posterUrl: null,
        themeConfig: (this.exhibition?.themeConfig ?? {}) as ExhibitionPayload['exhibition']['themeConfig'],
        sceneConfig: (this.exhibition?.sceneConfig ?? {
          guidedTourEnabled: true,
          autostartTour: false,
          guidedTourSpeed: 1.2,
          guidedTourDwellSeconds: 5,
          tourOrderMode: 'room_clockwise',
        }) as ExhibitionPayload['exhibition']['sceneConfig'],
      },
      gallery: {
        id: this.gallery.id,
        name: String(this.gallery.name ?? ''),
        slug: String(this.gallery.slug ?? ''),
        modelType: (this.gallery.modelType as 'procedural' | 'gltf') ?? 'procedural',
        proceduralConfig: (this.gallery.proceduralConfig as ExhibitionPayload['gallery']['proceduralConfig']) ?? null,
        modelAssetUrl: this.gallery.modelAssetId ? `/api/assets/${String(this.gallery.modelAssetId)}/file` : null,
        modelMetadata: (this.gallery.modelMetadata ?? defaultMeta) as ExhibitionPayload['gallery']['modelMetadata'],
      },
      placements: placements
        .map((p) => this.resolvePlacement(p))
        .filter((p): p is ExhibitionPayload['placements'][number] => p !== null),
      galleryDecorations,
      decorationPlacements: [...resolvedGalleryDecs, ...resolvedExhibitionDecs],
    };
  }

  private toDecorationSpec(d: ApiEntity): DecorationSpec {
    return {
      id: d.id,
      name: String(d.name ?? ''),
      type: (d.type as DecorationSpec['type']) ?? 'procedural',
      proceduralKind: (d.proceduralKind as DecorationSpec['proceduralKind']) ?? null,
      modelAssetUrl: d.modelAssetId ? `/api/assets/${String(d.modelAssetId)}/file` : null,
      textureAssetUrl: d.textureAssetId ? `/api/assets/${String(d.textureAssetId)}/file` : null,
      videoAssetUrl: d.videoAssetId ? `/api/assets/${String(d.videoAssetId)}/file` : null,
      videoLoop: d.videoLoop === undefined ? true : Boolean(d.videoLoop),
      videoMuted: d.videoMuted === undefined ? true : Boolean(d.videoMuted),
      videoAutoplay: d.videoAutoplay === undefined ? true : Boolean(d.videoAutoplay),
      decalWidthMeters: Number(d.decalWidthMeters ?? 1.2),
      decalHeightMeters: Number(d.decalHeightMeters ?? 1.2),
      decalOpacity: Number(d.decalOpacity ?? 1),
      decalTintColor: String(d.decalTintColor ?? '#ffffff'),
      textContent: typeof d.textContent === 'string' ? d.textContent : null,
      textFont: typeof d.textFont === 'string' ? d.textFont : null,
      textSize: Number(d.textSize ?? 0.45),
      textDepth: Number(d.textDepth ?? 0.06),
      textResolution: Number(d.textResolution ?? 8),
      materialConfig: (d.materialConfig as DecorationSpec['materialConfig']) ?? null,
      hotspotConfig: (d.hotspotConfig as DecorationSpec['hotspotConfig']) ?? null,
      collidable:
        d.collidable === undefined
          ? d.type !== 'decal' && d.type !== 'video' && d.type !== 'text_mesh'
          : Boolean(d.collidable),
      scale: Number(d.scale ?? 1),
      alignX: Number(d.alignX ?? 0.5),
      alignZ: Number(d.alignZ ?? 0.5),
      rotationYDeg: Number(d.rotationYDeg ?? 0),
    };
  }

  private resolveDecorationPlacement(
    dp: ApiEntity,
    source: 'gallery' | 'exhibition' = 'exhibition',
  ): ResolvedDecorationPlacement | null {
    const dec = this.decorations.find((d) => d.id === dp.decorationId);
    if (!dec) return null;
    return {
      id: dp.id,
      exhibitionId: dp.exhibitionId ? String(dp.exhibitionId) : this.exhibition?.id,
      galleryId: dp.galleryId ? String(dp.galleryId) : this.gallery.id,
      source,
      decorationId: String(dp.decorationId),
      position: dp.position as { x: number; y: number; z: number },
      rotation: dp.rotation as { x: number; y: number; z: number },
      surfaceNormal: (dp.surfaceNormal as { x: number; y: number; z: number } | null | undefined) ?? null,
      scaleOverride: Number(dp.scaleOverride ?? 1),
      hotspotOverride: (dp.hotspotOverride as ResolvedDecorationPlacement['hotspotOverride']) ?? null,
      decoration: this.toDecorationSpec(dec),
    };
  }

  private resolvePlacement(p: ApiEntity): ExhibitionPayload['placements'][number] | null {
    const artwork = this.artworks.find((a) => a.id === p.artworkId);
    if (!artwork) return null;
    const artist = this.artists.find((a) => a.id === artwork.artistId) ?? null;
    const frameId = p.disableFrame
      ? null
      : ((p.frameIdOverride as string | null) ?? (artwork.defaultFrameId as string | null));
    const pedestalId = p.disablePedestal
      ? null
      : ((p.pedestalIdOverride as string | null) ?? (artwork.defaultPedestalId as string | null));
    const frame = frameId ? (this.frames.find((f) => f.id === frameId) ?? null) : null;
    const pedestal = pedestalId ? (this.pedestals.find((ped) => ped.id === pedestalId) ?? null) : null;

    return {
      id: p.id,
      exhibitionId: String(p.exhibitionId),
      artworkId: String(p.artworkId),
      placementType: (p.placementType as 'wall' | 'floor' | 'pedestal') ?? 'wall',
      position: p.position as { x: number; y: number; z: number },
      rotation: p.rotation as { x: number; y: number; z: number },
      scaleOverride: Number(p.scaleOverride ?? 1),
      surfaceMeshName: (p.surfaceMeshName as string | null) ?? null,
      spotlightConfig: null,
      tourOrder: (p.tourOrder as number | null) ?? null,
      curatorialNote: (p.curatorialNote as string | null) ?? null,
      artwork: {
        ...(artwork as unknown as ExhibitionPayload['placements'][number]['artwork']),
        primaryAssetUrl: artwork.primaryAssetId ? `/api/assets/${String(artwork.primaryAssetId)}/file` : null,
        galleryAssetUrls: [],
      },
      artist: artist as unknown as ExhibitionPayload['placements'][number]['artist'],
      frame: frame as unknown as ExhibitionPayload['placements'][number]['frame'],
      pedestal: pedestal as unknown as ExhibitionPayload['placements'][number]['pedestal'],
    };
  }

  public dispose(): void {
    if (this.statusTimer !== null) {
      clearTimeout(this.statusTimer);
      this.statusTimer = null;
    }
    if (this.dialog && this.keydownHandler) {
      this.dialog.removeEventListener('keydown', this.keydownHandler);
      this.keydownHandler = null;
    }
    this.engine?.dispose();
    this.engine = null;
    if (this.dialog) {
      if (typeof this.dialog.close === 'function' && this.dialog.open) {
        this.closed = true;
        this.dialog.close();
      }
      this.dialog.remove();
      this.dialog = null;
    }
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
