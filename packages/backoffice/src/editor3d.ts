import { GalleryEngine, type SurfacePickResult } from '@art-gallery/viewer/engine';
import type {
  DecorationSpec,
  ExhibitionPayload,
  ResolvedDecorationPlacement,
  ResolvedPlacement,
} from '@art-gallery/viewer/types';
import type { Translator } from '@art-gallery/shared';
import { api, type ApiEntity } from './api.js';

type EditorMode = 'artworks' | 'decorations';

export function sortArtistsByName(artists: ApiEntity[]): ApiEntity[] {
  return [...artists].sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''), undefined, { sensitivity: 'base' }));
}

export function filterArtworksByArtist(artworks: ApiEntity[], artistId: string): ApiEntity[] {
  if (!artistId) return artworks;
  return artworks.filter((a) => String(a.artistId ?? '') === artistId);
}

export function pickInitialArtistId(artists: ApiEntity[], artworks: ApiEntity[]): string {
  const sorted = sortArtistsByName(artists);
  const firstWithWorks = sorted.find((artist) => artworks.some((a) => String(a.artistId ?? '') === artist.id));
  return firstWithWorks?.id ?? sorted[0]?.id ?? '';
}

export class PlacementEditor3D {
  private engine: GalleryEngine | null = null;
  private mode: EditorMode = 'artworks';
  private selectedArtistId = '';
  private selectedArtworkId = '';
  private selectedDecorationId = '';
  private placementsByArtwork = new Map<string, string[]>();

  constructor(
    private readonly container: HTMLElement,
    private readonly exhibition: ApiEntity,
    private readonly gallery: ApiEntity,
    private readonly artworks: ApiEntity[],
    private readonly artists: ApiEntity[],
    private readonly frames: ApiEntity[],
    private readonly pedestals: ApiEntity[],
    private readonly decorations: ApiEntity[],
    private readonly t: Translator,
    private readonly onBack: () => void,
  ) {}

  public async mount(): Promise<void> {
    this.selectedArtistId = pickInitialArtistId(this.artists, this.artworks);
    const initialArtworks = filterArtworksByArtist(this.artworks, this.selectedArtistId);
    this.selectedArtworkId = initialArtworks[0]?.id ?? '';
    this.selectedDecorationId = this.decorations[0]?.id ?? '';

    this.container.innerHTML = `
      <div class="bo-editor-shell">
        <div class="bo-editor-bar">
          <button type="button" class="bo-btn bo-btn--secondary" data-back>${escapeHtml(this.t('backoffice.editor.back'))}</button>
          <strong>${escapeHtml(this.t('backoffice.editor.heading', { title: String(this.exhibition.title ?? '') }))}</strong>
          <div class="bo-mode-toggle">
            <button type="button" class="bo-btn bo-btn--primary" data-mode="artworks">${escapeHtml(this.t('backoffice.editor.modeArtworks'))}</button>
            <button type="button" class="bo-btn bo-btn--secondary" data-mode="decorations">${escapeHtml(this.t('backoffice.editor.modeDecorations'))}</button>
          </div>
          <label class="bo-inline-label" data-artist-picker>
            ${escapeHtml(this.t('backoffice.editor.selectArtist'))}
            <select data-artist-select></select>
          </label>
          <label class="bo-inline-label" data-artwork-picker>
            ${escapeHtml(this.t('backoffice.editor.selectArtwork'))}
            <select data-artwork-select></select>
          </label>
          <button type="button" class="bo-btn bo-btn--danger" data-clear-artwork disabled>${escapeHtml(this.t('backoffice.editor.clearArtwork'))}</button>
          <label class="bo-inline-label" data-decoration-picker hidden>
            ${escapeHtml(this.t('backoffice.editor.selectDecoration'))}
            <select data-decoration-select></select>
          </label>
          <span class="bo-editor-hint">${escapeHtml(this.t('backoffice.editor.hint'))}</span>
        </div>
        <div class="bo-editor-stage">
          <canvas class="bo-editor-canvas"></canvas>
          <p class="bo-editor-status" aria-live="polite"></p>
        </div>
      </div>
    `;

    this.container.querySelector('[data-back]')?.addEventListener('click', () => {
      this.dispose();
      this.onBack();
    });

    const modeButtons = this.container.querySelectorAll<HTMLButtonElement>('[data-mode]');
    const artistPicker = this.container.querySelector<HTMLElement>('[data-artist-picker]');
    const artworkPicker = this.container.querySelector<HTMLElement>('[data-artwork-picker]');
    const clearArtworkBtn = this.container.querySelector<HTMLButtonElement>('[data-clear-artwork]');
    const decorationPicker = this.container.querySelector<HTMLElement>('[data-decoration-picker]');
    modeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.mode = (btn.dataset.mode as EditorMode) ?? 'artworks';
        modeButtons.forEach((b) => {
          b.className = b.dataset.mode === this.mode ? 'bo-btn bo-btn--primary' : 'bo-btn bo-btn--secondary';
        });
        const isArt = this.mode === 'artworks';
        if (artistPicker) artistPicker.hidden = !isArt;
        if (artworkPicker) artworkPicker.hidden = !isArt;
        if (clearArtworkBtn) clearArtworkBtn.hidden = !isArt;
        if (decorationPicker) decorationPicker.hidden = isArt;
      });
    });

    const statusEl = this.container.querySelector<HTMLParagraphElement>('.bo-editor-status');

    const artistSelect = this.container.querySelector<HTMLSelectElement>('[data-artist-select]');
    artistSelect?.addEventListener('change', () => {
      this.selectedArtistId = artistSelect.value;
      const filtered = filterArtworksByArtist(this.artworks, this.selectedArtistId);
      this.selectedArtworkId = filtered[0]?.id ?? '';
      this.refreshArtworkOptions();
    });

    const artSelect = this.container.querySelector<HTMLSelectElement>('[data-artwork-select]');
    artSelect?.addEventListener('change', () => {
      this.selectedArtworkId = artSelect.value;
      this.updateClearButton();
    });

    clearArtworkBtn?.addEventListener('click', () => {
      void this.handleClearSelectedArtwork(statusEl);
    });

    const decSelect = this.container.querySelector<HTMLSelectElement>('[data-decoration-select]');
    decSelect?.addEventListener('change', () => {
      this.selectedDecorationId = decSelect.value;
    });

    const canvas = this.container.querySelector<HTMLCanvasElement>('.bo-editor-canvas');
    if (!canvas) return;

    try {
      const [existingPlacements, existingDecorationPlacements] = await Promise.all([
        api.listPlacements(this.exhibition.id),
        api.listDecorationPlacements(this.exhibition.id),
      ]);

      this.placementsByArtwork.clear();
      for (const p of existingPlacements) {
        const artId = String(p.artworkId);
        const list = this.placementsByArtwork.get(artId) ?? [];
        list.push(p.id);
        this.placementsByArtwork.set(artId, list);
      }
      this.refreshArtistOptions();
      this.refreshArtworkOptions();
      this.refreshDecorationOptions();

      this.engine = new GalleryEngine(canvas, {
        onSurfacePick: (pick) => {
          void this.handleSurfacePick(pick, statusEl);
        },
        onRemovePlacement: (placement) => {
          void this.handleRemovePlacement(placement, statusEl);
        },
        onRemoveDecorationPlacement: (placement) => {
          void this.handleRemoveDecorationPlacement(placement, statusEl);
        },
      });
      this.engine.setEditMode(true);

      const payload = this.buildPayload(existingPlacements, existingDecorationPlacements);
      await this.engine.loadExhibition(payload);
    } catch (err) {
      if (statusEl) {
        statusEl.textContent = this.t('backoffice.editor.loadError', { details: String(err) });
      }
    }
  }

  private getPlacedCount(artworkId: string): number {
    return this.placementsByArtwork.get(artworkId)?.length ?? 0;
  }

  private refreshArtistOptions(): void {
    const select = this.container.querySelector<HTMLSelectElement>('[data-artist-select]');
    if (!select) return;
    const sorted = sortArtistsByName(this.artists);
    select.innerHTML = sorted
      .map((artist) => {
        const count = filterArtworksByArtist(this.artworks, artist.id).length;
        return `<option value="${artist.id}" ${artist.id === this.selectedArtistId ? 'selected' : ''}>${escapeHtml(String(artist.name))} (${count})</option>`;
      })
      .join('');
  }

  private refreshArtworkOptions(): void {
    const select = this.container.querySelector<HTMLSelectElement>('[data-artwork-select]');
    if (!select) return;
    const filtered = filterArtworksByArtist(this.artworks, this.selectedArtistId);
    if (filtered.length === 0) {
      this.selectedArtworkId = '';
      select.innerHTML = `<option value="" disabled selected>${escapeHtml(this.t('backoffice.editor.noArtworksForArtist'))}</option>`;
      this.updateClearButton();
      return;
    }

    if (!filtered.some((a) => a.id === this.selectedArtworkId)) {
      this.selectedArtworkId = filtered[0].id;
    }

    const placedTag = this.t('backoffice.editor.placedTag');
    select.innerHTML = filtered
      .map((a) => {
        const count = this.getPlacedCount(a.id);
        const editionSize = Math.max(1, Number(a.editionSize ?? 1));
        const prefix = count > 0 ? `[${count}/${editionSize} ${placedTag}] ` : `[0/${editionSize}] `;
        const workNo = a.workNumber ? `${String(a.workNumber)} · ` : '';
        return `<option value="${a.id}" ${a.id === this.selectedArtworkId ? 'selected' : ''}>${escapeHtml(prefix)}${escapeHtml(workNo)}${escapeHtml(String(a.title))} (${escapeHtml(String(a.kind))} · ${String(a.widthCm)}×${String(a.heightCm)} cm)</option>`;
      })
      .join('');
    this.updateClearButton();
  }

  private updateClearButton(): void {
    const btn = this.container.querySelector<HTMLButtonElement>('[data-clear-artwork]');
    if (!btn) return;
    const placedCount = this.selectedArtworkId ? this.getPlacedCount(this.selectedArtworkId) : 0;
    btn.disabled = placedCount === 0;
  }

  private async handleClearSelectedArtwork(statusEl: HTMLParagraphElement | null): Promise<void> {
    if (!this.selectedArtworkId) return;
    const placementIds = [...(this.placementsByArtwork.get(this.selectedArtworkId) ?? [])];
    if (placementIds.length === 0) return;

    const artwork = this.artworks.find((a) => a.id === this.selectedArtworkId);
    try {
      await Promise.all(placementIds.map((id) => api.deletePlacement(id)));
      for (const id of placementIds) {
        this.engine?.removePlacement(id);
      }
      this.placementsByArtwork.delete(this.selectedArtworkId);
      this.refreshArtworkOptions();

      if (statusEl) {
        statusEl.textContent = this.t('backoffice.editor.clearedStatus', {
          count: placementIds.length,
          title: String(artwork?.title ?? this.selectedArtworkId),
        });
      }
    } catch (err) {
      if (statusEl) statusEl.textContent = this.t('backoffice.editor.removeError', { details: String(err) });
    }
  }

  private refreshDecorationOptions(): void {
    const select = this.container.querySelector<HTMLSelectElement>('[data-decoration-select]');
    if (!select) return;
    select.innerHTML = this.decorations
      .map(
        (d) =>
          `<option value="${d.id}" ${d.id === this.selectedDecorationId ? 'selected' : ''}>${escapeHtml(String(d.name))} (${escapeHtml(String(d.type))} · ×${String(d.scale ?? 1)})</option>`,
      )
      .join('');
  }

  private async handleRemovePlacement(
    placement: ResolvedPlacement,
    statusEl: HTMLParagraphElement | null,
  ): Promise<void> {
    try {
      await api.deletePlacement(placement.id);
      this.engine?.removePlacement(placement.id);

      const remaining = (this.placementsByArtwork.get(placement.artworkId) ?? []).filter((id) => id !== placement.id);
      if (remaining.length === 0) {
        this.placementsByArtwork.delete(placement.artworkId);
      } else {
        this.placementsByArtwork.set(placement.artworkId, remaining);
      }
      this.refreshArtworkOptions();

      if (statusEl) {
        statusEl.textContent = this.t('backoffice.editor.removedStatus', {
          title: placement.artwork.title,
        });
      }
    } catch (err) {
      if (statusEl) statusEl.textContent = this.t('backoffice.editor.removeError', { details: String(err) });
    }
  }

  private async handleRemoveDecorationPlacement(
    placement: ResolvedDecorationPlacement,
    statusEl: HTMLParagraphElement | null,
  ): Promise<void> {
    try {
      await api.deleteDecorationPlacement(placement.id);
      this.engine?.removeDecorationPlacement(placement.id);
      if (statusEl) {
        statusEl.textContent = this.t('backoffice.editor.decorationRemovedStatus', {
          name: placement.decoration.name,
        });
      }
    } catch (err) {
      if (statusEl) statusEl.textContent = this.t('backoffice.editor.removeError', { details: String(err) });
    }
  }

  private async handleSurfacePick(pick: SurfacePickResult, statusEl: HTMLParagraphElement | null): Promise<void> {
    if (this.mode === 'decorations') {
      if (pick.placementType !== 'floor') return;
      if (!this.selectedDecorationId) {
        if (statusEl) statusEl.textContent = this.t('backoffice.editor.noDecorations');
        return;
      }
      const dec = this.decorations.find((d) => d.id === this.selectedDecorationId);
      if (!dec) return;

      try {
        const created = await api.createDecorationPlacement(this.exhibition.id, {
          exhibitionId: this.exhibition.id,
          decorationId: dec.id,
          position: { x: pick.position.x, y: 0, z: pick.position.z },
          rotation: { x: 0, y: ((Number(dec.rotationYDeg ?? 0) * Math.PI) / 180), z: 0 },
          scaleOverride: 1,
        });
        const resolved = this.resolveDecorationPlacement(created);
        if (resolved) {
          await this.engine?.addOrUpdateDecorationPlacement(resolved);
        }
        if (statusEl) {
          statusEl.textContent = this.t('backoffice.editor.decorationPlacedStatus', {
            name: String(dec.name),
            x: pick.position.x,
            z: pick.position.z,
          });
        }
      } catch (err) {
        if (statusEl) statusEl.textContent = this.t('backoffice.editor.placeError', { details: String(err) });
      }
      return;
    }

    if (!this.selectedArtworkId) {
      if (statusEl) statusEl.textContent = this.t('backoffice.editor.noArtworks');
      return;
    }

    const artwork = this.artworks.find((a) => a.id === this.selectedArtworkId);
    if (!artwork) return;

    const editionSize = Math.max(1, Number(artwork.editionSize ?? 1));
    const currentCount = this.getPlacedCount(artwork.id);
    if (currentCount >= editionSize) {
      if (statusEl) {
        statusEl.textContent = this.t('backoffice.editor.editionLimitReached', {
          title: String(artwork.title),
          max: editionSize,
        });
      }
      return;
    }

    const placementType =
      artwork.kind === 'sculpture' && pick.placementType === 'floor'
        ? artwork.defaultPedestalId
          ? 'pedestal'
          : 'floor'
        : pick.placementType;

    try {
      const created = await api.createPlacement(this.exhibition.id, {
        exhibitionId: this.exhibition.id,
        artworkId: artwork.id,
        placementType,
        position: pick.position,
        rotation: pick.rotation,
        surfaceMeshName: pick.surfaceMeshName,
      });

      const resolved = this.resolvePlacement(created);
      if (resolved) {
        await this.engine?.addOrUpdatePlacement(resolved);
      }

      const list = this.placementsByArtwork.get(artwork.id) ?? [];
      list.push(created.id);
      this.placementsByArtwork.set(artwork.id, list);
      this.refreshArtworkOptions();

      if (statusEl) {
        statusEl.textContent = this.t('backoffice.editor.placedStatus', {
          title: String(artwork.title),
          surface: pick.surfaceMeshName,
          x: pick.position.x,
          y: pick.position.y,
          z: pick.position.z,
        });
      }
    } catch (err) {
      if (statusEl) statusEl.textContent = this.t('backoffice.editor.placeError', { details: String(err) });
    }
  }

  private buildPayload(placements: ApiEntity[], decPlacements: ApiEntity[]): ExhibitionPayload {
    const defaultMeta = {
      spawnPosition: { x: 0, y: 1.65, z: 5 },
      spawnRotationY: Math.PI,
      wallMeshPrefix: 'wall_',
      floorMeshPrefix: 'floor_',
      colliderMeshPrefix: 'collider_',
    };

    const galleryDecorations: DecorationSpec[] = this.decorations.map((d) => this.toDecorationSpec(d));

    return {
      exhibition: {
        id: this.exhibition.id,
        slug: String(this.exhibition.slug ?? ''),
        title: String(this.exhibition.title ?? ''),
        subtitle: String(this.exhibition.subtitle ?? ''),
        description: String(this.exhibition.description ?? ''),
        startsAt: (this.exhibition.startsAt as string | null) ?? null,
        endsAt: (this.exhibition.endsAt as string | null) ?? null,
        posterUrl: null,
        themeConfig: (this.exhibition.themeConfig ?? {}) as ExhibitionPayload['exhibition']['themeConfig'],
        sceneConfig: (this.exhibition.sceneConfig ?? {
          guidedTourEnabled: true,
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
      decorationPlacements: decPlacements
        .map((dp) => this.resolveDecorationPlacement(dp))
        .filter((dp): dp is ResolvedDecorationPlacement => dp !== null),
    };
  }

  private toDecorationSpec(d: ApiEntity): DecorationSpec {
    return {
      id: d.id,
      name: String(d.name ?? ''),
      type: (d.type as 'gltf' | 'procedural') ?? 'procedural',
      proceduralKind: (d.proceduralKind as DecorationSpec['proceduralKind']) ?? null,
      modelAssetUrl: d.modelAssetId ? `/api/assets/${String(d.modelAssetId)}/file` : null,
      scale: Number(d.scale ?? 1),
      alignX: Number(d.alignX ?? 0.5),
      alignZ: Number(d.alignZ ?? 0.5),
      rotationYDeg: Number(d.rotationYDeg ?? 0),
    };
  }

  private resolveDecorationPlacement(dp: ApiEntity): ResolvedDecorationPlacement | null {
    const dec = this.decorations.find((d) => d.id === dp.decorationId);
    if (!dec) return null;
    return {
      id: dp.id,
      exhibitionId: String(dp.exhibitionId),
      decorationId: String(dp.decorationId),
      position: dp.position as { x: number; y: number; z: number },
      rotation: dp.rotation as { x: number; y: number; z: number },
      scaleOverride: Number(dp.scaleOverride ?? 1),
      decoration: this.toDecorationSpec(dec),
    };
  }

  private resolvePlacement(p: ApiEntity): ExhibitionPayload['placements'][number] | null {
    const artwork = this.artworks.find((a) => a.id === p.artworkId);
    if (!artwork) return null;
    const artist = this.artists.find((a) => a.id === artwork.artistId) ?? null;
    const frameId = p.disableFrame ? null : ((p.frameIdOverride as string | null) ?? (artwork.defaultFrameId as string | null));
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
    this.engine?.dispose();
    this.engine = null;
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
