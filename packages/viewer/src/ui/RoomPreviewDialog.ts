import QRCode from 'qrcode';
import {
  renderAlert,
  renderIcon,
  type ExhibitionThemeConfig,
  type Translator,
} from '@art-gallery/shared';
import {
  buildAndroidSceneViewerUrl,
  buildArtworkArDeepLink,
  detectArCapabilities,
  type ArCapabilities,
} from '../scene/arSupport.js';
import { exportPlacementToUsdzBlob } from '../scene/usdzExporter.js';
import { WebXrArSession } from '../scene/WebXrArSession.js';
import type { ResolvedPlacement } from '../types.js';
import { applyExhibitionTheme, enableDialogLightDismissFallback } from './dialogUtils.js';
import {
  ROOM_PRESETS,
  RoomStagingCanvas,
  WALL_COLOR_SWATCHES,
  type RoomPresetId,
} from './RoomStagingCanvas.js';

export type RoomPreviewTab = 'staging' | 'ar';

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export class RoomPreviewDialog {
  private readonly dialog: HTMLDialogElement;
  private stagingCanvas: RoomStagingCanvas | null = null;
  private currentPlacement: ResolvedPlacement | null = null;
  private stagingControlsBound = false;
  private arSession: WebXrArSession | null = null;
  private usdzObjectUrl: string | null = null;
  private activeTab: RoomPreviewTab = 'staging';

  constructor(
    private readonly apiBase: string,
    private readonly t: Translator,
    theme?: ExhibitionThemeConfig,
    private readonly exhibitionSlug?: string,
    private readonly onClose?: () => void,
  ) {
    this.dialog = document.createElement('dialog');
    this.dialog.className = 'ag-room-dialog';
    this.dialog.setAttribute('closedby', 'any');
    this.dialog.setAttribute('aria-labelledby', 'ag-room-dialog-title');
    enableDialogLightDismissFallback(this.dialog);

    if (theme) {
      applyExhibitionTheme(this.dialog, theme);
    }

    this.dialog.addEventListener('close', () => {
      this.cleanupSession();
      this.onClose?.();
    });

    document.body.appendChild(this.dialog);
  }

  public async open(placement: ResolvedPlacement, initialTab: RoomPreviewTab = 'staging'): Promise<void> {
    this.cleanupSession();
    this.currentPlacement = placement;
    this.activeTab = initialTab;

    const { artwork } = placement;
    const dimensionsText = `${artwork.widthCm} × ${artwork.heightCm}${artwork.kind === 'sculpture' ? ` × ${artwork.depthCm}` : ''} cm`;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const arDeepLink =
      this.exhibitionSlug && origin
        ? buildArtworkArDeepLink(origin, this.exhibitionSlug, artwork.slug, 'ar')
        : typeof window !== 'undefined'
          ? window.location.href
          : '';

    const [capabilities, qrSvg] = await Promise.all([
      detectArCapabilities(),
      arDeepLink
        ? QRCode.toString(arDeepLink, { type: 'svg', margin: 1, width: 176 }).catch(() => '')
        : Promise.resolve(''),
    ]);

    this.renderDialogMarkup(placement, dimensionsText, capabilities, qrSvg, arDeepLink);

    if (typeof this.dialog.showModal === 'function') {
      this.dialog.showModal();
    } else {
      this.dialog.setAttribute('open', '');
    }
    this.dialog.querySelector<HTMLElement>('#ag-room-dialog-title')?.focus({ preventScroll: true });

    this.bindArControls(placement, capabilities, arDeepLink);
    this.bindTabControls();
    this.switchTab(initialTab);
  }

  public dispose(): void {
    this.cleanupSession();
    this.closeDialog();
    this.dialog.remove();
  }

  private closeDialog(): void {
    if (!this.dialog.open && !this.dialog.hasAttribute('open')) return;
    if (typeof this.dialog.close === 'function') {
      this.dialog.close();
    } else {
      this.dialog.removeAttribute('open');
    }
  }

  private cleanupSession(): void {
    this.stagingCanvas?.dispose();
    this.stagingCanvas = null;
    this.currentPlacement = null;
    this.stagingControlsBound = false;
    if (this.arSession) {
      void this.arSession.dispose();
      this.arSession = null;
    }
    if (this.usdzObjectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(this.usdzObjectUrl);
      this.usdzObjectUrl = null;
    }
  }

  private renderDialogMarkup(
    placement: ResolvedPlacement,
    dimensionsText: string,
    capabilities: ArCapabilities,
    qrSvg: string,
    arDeepLink: string,
  ): void {
    const { artwork } = placement;
    const isGlbSculpture =
      artwork.kind === 'sculpture' &&
      Boolean(artwork.primaryAssetUrl) &&
      /\.(glb|gltf)$/i.test(artwork.primaryAssetUrl ?? '');
    const absoluteGlbUrl =
      isGlbSculpture && artwork.primaryAssetUrl
        ? artwork.primaryAssetUrl.startsWith('http')
          ? artwork.primaryAssetUrl
          : `${this.apiBase || (typeof window !== 'undefined' ? window.location.origin : '')}${artwork.primaryAssetUrl}`
        : null;
    const sceneViewerUrl =
      capabilities.androidDevice && absoluteGlbUrl
        ? buildAndroidSceneViewerUrl(absoluteGlbUrl, artwork.title, arDeepLink)
        : null;

    this.dialog.innerHTML = `
      <div class="ag-room-shell">
        <header class="ag-room-header">
          <div class="ag-room-header-title">
            <h2 id="ag-room-dialog-title" tabindex="-1">${escapeHtml(this.t('viewer.room.dialogTitle', { title: artwork.title }))}</h2>
            <span class="ag-room-scale-badge">
              ${renderIcon('ruler', { size: 13 })}
              ${escapeHtml(this.t('viewer.room.scaleBadge', { width: artwork.widthCm, height: artwork.heightCm }))}
            </span>
          </div>
          <div class="ag-room-header-right">
            <div class="ag-room-tabs" role="tablist">
              <button type="button" role="tab" class="ag-room-tab" data-room-tab="staging" aria-selected="true">
                ${renderIcon('armchair', { size: 15 })} ${escapeHtml(this.t('viewer.room.tabStaging'))}
              </button>
              <button type="button" role="tab" class="ag-room-tab" data-room-tab="ar" aria-selected="false">
                ${renderIcon('scan', { size: 15 })} ${escapeHtml(this.t('viewer.room.tabAr'))}
              </button>
            </div>
            <button type="button" class="ag-icon-btn" data-room-close aria-label="${escapeHtml(this.t('common.close'))}" title="${escapeHtml(this.t('common.close'))}">
              ${renderIcon('x', { size: 16 })}
            </button>
          </div>
        </header>

        <div class="ag-room-panel ag-room-panel--staging" role="tabpanel" data-room-panel="staging">
          <div class="ag-room-stage-col">
            <div class="ag-room-canvas-wrap">
              <canvas class="ag-room-canvas" data-room-canvas></canvas>
              <span class="ag-room-drag-hint">${renderIcon('move', { size: 13 })} ${escapeHtml(this.t('viewer.room.dragHint'))}</span>
            </div>
            <div class="ag-room-stage-footer">
              <button type="button" class="ag-btn ag-btn--secondary" data-room-reset-pos>
                ${renderIcon('refresh-cw', { size: 14 })} ${escapeHtml(this.t('viewer.room.resetPosition'))}
              </button>
              <button type="button" class="ag-btn ag-btn--primary" data-room-download>
                ${renderIcon('download', { size: 15 })} ${escapeHtml(this.t('viewer.room.downloadBtn'))}
              </button>
            </div>
          </div>

          <aside class="ag-room-controls">
            ${
              artwork.kind === 'video'
                ? renderAlert({
                    variant: 'info',
                    compact: true,
                    message: this.t('viewer.ar.videoNotSupportedNote'),
                  })
                : ''
            }
            <section class="ag-room-control-group">
              <h3>${escapeHtml(this.t('viewer.room.presetsLabel'))}</h3>
              <div class="ag-room-preset-grid">
                ${ROOM_PRESETS.map(
                  (preset, idx) => `
                    <button type="button" class="ag-room-preset-btn${idx === 0 ? ' is-active' : ''}" data-room-preset="${preset.id}">
                      <span>${escapeHtml(this.t(preset.labelKey))}</span>
                      <small>${preset.wallWidthCm} cm</small>
                    </button>
                  `,
                ).join('')}
              </div>
            </section>

            <section class="ag-room-control-group" data-room-wall-color-group>
              <h3>${escapeHtml(this.t('viewer.room.wallColorLabel'))}</h3>
              <div class="ag-room-swatches">
                ${WALL_COLOR_SWATCHES.map(
                  (swatch, idx) => `
                    <button
                      type="button"
                      class="ag-room-swatch${idx === 0 ? ' is-active' : ''}"
                      data-wall-color="${swatch.hex}"
                      style="background:${swatch.hex}"
                      aria-label="${escapeHtml(this.t(swatch.labelKey))}"
                      title="${escapeHtml(this.t(swatch.labelKey))}"
                    ></button>
                  `,
                ).join('')}
                <input type="color" class="ag-room-color-picker" data-wall-color-picker value="${ROOM_PRESETS[0].defaultWallColor}" aria-label="${escapeHtml(this.t('viewer.room.wallColorLabel'))}" />
              </div>
            </section>

            <section class="ag-room-control-group">
              <h3>${escapeHtml(this.t('viewer.room.uploadTitle'))}</h3>
              <label class="ag-btn ag-btn--secondary ag-room-upload-label">
                ${renderIcon('upload', { size: 15 })} ${escapeHtml(this.t('viewer.room.uploadBtn'))}
                <input type="file" accept="image/*" hidden data-room-file-input />
              </label>
              <p class="ag-room-micro-hint">${escapeHtml(this.t('viewer.room.uploadPrivacyHint'))}</p>
            </section>

            <section class="ag-room-control-group" data-room-custom-scale hidden>
              <h3>${escapeHtml(this.t('viewer.room.wallWidthLabel'))}</h3>
              <div class="ag-room-slider-row">
                <input type="range" min="80" max="800" step="5" value="300" data-wall-width-range />
                <span class="ag-room-slider-val" data-wall-width-val>300 cm</span>
              </div>
              <p class="ag-room-micro-hint">${escapeHtml(this.t('viewer.room.wallWidthHint'))}</p>
              <div class="ag-room-calibrate-box">
                <button type="button" class="ag-btn ag-btn--secondary" data-room-calibrate-toggle>
                  ${renderIcon('ruler', { size: 14 })} <span>${escapeHtml(this.t('viewer.room.calibrateBtn'))}</span>
                </button>
                <div class="ag-room-calibrate-steps" data-room-calibrate-panel hidden>
                  <p class="ag-room-micro-hint" data-room-calibrate-msg>${escapeHtml(this.t('viewer.room.calibrateStep1'))}</p>
                  <div class="ag-room-calibrate-input-row" data-room-calibrate-apply-row hidden>
                    <label>
                      <span>${escapeHtml(this.t('viewer.room.calibrateLengthLabel'))}</span>
                      <input type="number" min="10" max="600" value="200" data-room-calibrate-cm />
                    </label>
                    <button type="button" class="ag-btn ag-btn--accent" data-room-calibrate-apply>
                      ${escapeHtml(this.t('viewer.room.calibrateApply'))}
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <section class="ag-room-control-group">
              <h3>${escapeHtml(this.t('viewer.room.shadowLabel'))}</h3>
              <input type="range" min="0" max="100" value="65" data-room-shadow-range />
              <label class="ag-room-checkbox">
                <input type="checkbox" checked data-room-show-dims />
                <span>${escapeHtml(this.t('viewer.room.showDimensions'))}</span>
              </label>
              <label class="ag-room-checkbox">
                <input type="checkbox" data-room-show-caption />
                <span>${escapeHtml(this.t('viewer.room.showCaption'))}</span>
              </label>
            </section>
          </aside>
        </div>

        <div class="ag-room-panel ag-room-panel--ar" role="tabpanel" data-room-panel="ar" hidden>
          <div class="ag-ar-grid">
            <div class="ag-ar-card">
              <h3>${renderIcon('scan', { size: 18 })} ${escapeHtml(this.t('viewer.ar.heading'))}</h3>
              <p class="ag-ar-dims-note">${escapeHtml(this.t('viewer.ar.dimensionsNote', { dimensions: dimensionsText }))}</p>
              ${
                artwork.kind === 'video'
                  ? renderAlert({
                      variant: 'info',
                      compact: true,
                      message: this.t('viewer.ar.videoNotSupportedNote'),
                    })
                  : ''
              }

              <div class="ag-ar-actions">
                ${
                  capabilities.webXrAr
                    ? `<button type="button" class="ag-btn ag-btn--primary" data-ar-launch-webxr>
                        ${renderIcon('camera', { size: 16 })} ${escapeHtml(this.t('viewer.ar.launchWebXr'))}
                      </button>
                      <p class="ag-room-micro-hint">${escapeHtml(this.t('viewer.ar.webXrHint'))}</p>`
                    : ''
                }

                ${
                  capabilities.iosQuickLook
                    ? `<a class="ag-btn ag-btn--primary" rel="ar" href="#" data-ar-quicklook-link hidden>
                        <img alt="" width="1" height="1" style="display:none;" />
                        ${renderIcon('box', { size: 16 })} ${escapeHtml(this.t('viewer.ar.openQuickLook'))}
                      </a>
                      <p class="ag-room-micro-hint">${escapeHtml(this.t('viewer.ar.quickLookHint'))}</p>`
                    : ''
                }

                ${
                  sceneViewerUrl
                    ? `<a class="ag-btn ag-btn--primary" href="${escapeHtml(sceneViewerUrl)}" data-ar-sceneviewer-link>
                        ${renderIcon('box', { size: 16 })} ${escapeHtml(this.t('viewer.ar.openSceneViewer'))}
                      </a>`
                    : ''
                }

                <button type="button" class="ag-btn ag-btn--secondary" data-ar-download-usdz>
                  ${renderIcon('download', { size: 15 })} ${escapeHtml(this.t('viewer.ar.downloadUsdz'))}
                </button>
              </div>
              <p class="ag-ar-status" data-ar-status aria-live="polite"></p>
            </div>

            <div class="ag-ar-card ag-ar-card--qr">
              <h3>${renderIcon('smartphone', { size: 18 })} ${escapeHtml(this.t('viewer.ar.qrTitle'))}</h3>
              ${
                qrSvg
                  ? `<div class="ag-share-qr-box ag-ar-qr-box">${qrSvg}</div>`
                  : ''
              }
              <p class="ag-room-micro-hint">${escapeHtml(this.t('viewer.ar.qrHint'))}</p>
              ${
                arDeepLink
                  ? `<button type="button" class="ag-btn ag-btn--secondary" data-ar-copy-link>
                      ${renderIcon('copy', { size: 14 })} <span>${escapeHtml(this.t('viewer.ar.copyArLink'))}</span>
                    </button>`
                  : ''
              }
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private bindTabControls(): void {
    this.dialog.querySelector('[data-room-close]')?.addEventListener('click', () => this.closeDialog());

    const tabs = Array.from(this.dialog.querySelectorAll<HTMLButtonElement>('[data-room-tab]'));
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const target = tab.dataset.roomTab as RoomPreviewTab | undefined;
        if (target) this.switchTab(target);
      });
      tab.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          const nextTab: RoomPreviewTab = this.activeTab === 'staging' ? 'ar' : 'staging';
          this.switchTab(nextTab);
          this.dialog.querySelector<HTMLButtonElement>(`[data-room-tab="${nextTab}"]`)?.focus();
        }
      });
    });
  }

  private switchTab(tab: RoomPreviewTab): void {
    this.activeTab = tab;
    this.dialog.querySelectorAll<HTMLButtonElement>('[data-room-tab]').forEach((btn) => {
      const active = btn.dataset.roomTab === tab;
      btn.setAttribute('aria-selected', String(active));
      btn.classList.toggle('is-active', active);
    });
    this.dialog.querySelectorAll<HTMLElement>('[data-room-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.roomPanel !== tab;
    });
    if (tab === 'staging' && !this.stagingControlsBound && this.currentPlacement) {
      this.stagingControlsBound = true;
      this.bindStagingControls(this.currentPlacement);
    }
  }

  private bindStagingControls(placement: ResolvedPlacement): void {
    const canvas = this.dialog.querySelector<HTMLCanvasElement>('[data-room-canvas]');
    if (!canvas) return;
    this.stagingCanvas = new RoomStagingCanvas(canvas, placement, this.apiBase);

    const wallColorGroup = this.dialog.querySelector<HTMLElement>('[data-room-wall-color-group]');
    const customScaleGroup = this.dialog.querySelector<HTMLElement>('[data-room-custom-scale]');
    const colorPicker = this.dialog.querySelector<HTMLInputElement>('[data-wall-color-picker]');
    const wallWidthRange = this.dialog.querySelector<HTMLInputElement>('[data-wall-width-range]');
    const wallWidthVal = this.dialog.querySelector<HTMLElement>('[data-wall-width-val]');

    const updateActivePresetUi = (presetId: RoomPresetId) => {
      this.dialog.querySelectorAll<HTMLButtonElement>('[data-room-preset]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.roomPreset === presetId);
      });
      const isCustom = presetId === 'custom';
      if (wallColorGroup) wallColorGroup.hidden = isCustom;
      if (customScaleGroup) customScaleGroup.hidden = !isCustom;
    };

    this.dialog.querySelectorAll<HTMLButtonElement>('[data-room-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const presetId = btn.dataset.roomPreset as RoomPresetId;
        this.stagingCanvas?.setPreset(presetId);
        updateActivePresetUi(presetId);
        const state = this.stagingCanvas?.getState();
        if (state && colorPicker) colorPicker.value = state.wallColor;
      });
    });

    this.dialog.querySelectorAll<HTMLButtonElement>('[data-wall-color]').forEach((swatch) => {
      swatch.addEventListener('click', () => {
        const hex = swatch.dataset.wallColor;
        if (!hex) return;
        this.stagingCanvas?.setWallColor(hex);
        if (colorPicker) colorPicker.value = hex;
        this.dialog.querySelectorAll<HTMLButtonElement>('[data-wall-color]').forEach((s) => {
          s.classList.toggle('is-active', s === swatch);
        });
      });
    });

    colorPicker?.addEventListener('input', () => {
      this.stagingCanvas?.setWallColor(colorPicker.value);
      this.dialog.querySelectorAll<HTMLButtonElement>('[data-wall-color]').forEach((s) => {
        s.classList.remove('is-active');
      });
    });

    const fileInput = this.dialog.querySelector<HTMLInputElement>('[data-room-file-input]');
    fileInput?.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file || !this.stagingCanvas) return;
      const loaded = await this.stagingCanvas.loadCustomRoomFile(file);
      if (loaded) {
        updateActivePresetUi('custom');
      }
    });

    wallWidthRange?.addEventListener('input', () => {
      const cm = Number(wallWidthRange.value) || 300;
      this.stagingCanvas?.setCustomWallWidthCm(cm);
      if (wallWidthVal) wallWidthVal.textContent = `${cm} cm`;
    });

    // 2-Point Ruler Calibration
    let calibrating = false;
    const calToggleBtn = this.dialog.querySelector<HTMLButtonElement>('[data-room-calibrate-toggle]');
    const calPanel = this.dialog.querySelector<HTMLElement>('[data-room-calibrate-panel]');
    const calMsg = this.dialog.querySelector<HTMLElement>('[data-room-calibrate-msg]');
    const calApplyRow = this.dialog.querySelector<HTMLElement>('[data-room-calibrate-apply-row]');
    const calCmInput = this.dialog.querySelector<HTMLInputElement>('[data-room-calibrate-cm]');
    const calApplyBtn = this.dialog.querySelector<HTMLButtonElement>('[data-room-calibrate-apply]');

    const resetCalibrationUi = () => {
      calibrating = false;
      this.stagingCanvas?.setCalibrationMode(false);
      if (calPanel) calPanel.hidden = true;
      if (calApplyRow) calApplyRow.hidden = true;
      const span = calToggleBtn?.querySelector('span');
      if (span) span.textContent = this.t('viewer.room.calibrateBtn');
    };

    calToggleBtn?.addEventListener('click', () => {
      if (calibrating) {
        resetCalibrationUi();
        return;
      }
      calibrating = true;
      if (calPanel) calPanel.hidden = false;
      if (calApplyRow) calApplyRow.hidden = true;
      if (calMsg) calMsg.textContent = this.t('viewer.room.calibrateStep1');
      const span = calToggleBtn.querySelector('span');
      if (span) span.textContent = this.t('viewer.room.calibrateCancel');

      this.stagingCanvas?.setCalibrationMode(true, (pts) => {
        if (pts.length === 1) {
          if (calMsg) calMsg.textContent = this.t('viewer.room.calibrateStep2');
          if (calApplyRow) calApplyRow.hidden = true;
        } else if (pts.length >= 2) {
          if (calApplyRow) calApplyRow.hidden = false;
        }
      });
    });

    calApplyBtn?.addEventListener('click', () => {
      const refCm = Number(calCmInput?.value ?? 200);
      const computed = this.stagingCanvas?.applyCalibrationReference(refCm);
      if (computed !== null && computed !== undefined) {
        if (wallWidthRange) wallWidthRange.value = String(computed);
        if (wallWidthVal) wallWidthVal.textContent = `${computed} cm`;
        resetCalibrationUi();
      }
    });

    const shadowRange = this.dialog.querySelector<HTMLInputElement>('[data-room-shadow-range]');
    shadowRange?.addEventListener('input', () => {
      this.stagingCanvas?.setShadowIntensity((Number(shadowRange.value) || 0) / 100);
    });

    const showDims = this.dialog.querySelector<HTMLInputElement>('[data-room-show-dims]');
    showDims?.addEventListener('change', () => {
      this.stagingCanvas?.setShowDimensions(showDims.checked);
    });

    const showCaption = this.dialog.querySelector<HTMLInputElement>('[data-room-show-caption]');
    showCaption?.addEventListener('change', () => {
      this.stagingCanvas?.setShowCaption(showCaption.checked);
    });

    this.dialog.querySelector('[data-room-reset-pos]')?.addEventListener('click', () => {
      this.stagingCanvas?.resetArtworkPosition();
    });

    this.dialog.querySelector('[data-room-download]')?.addEventListener('click', () => {
      if (!this.stagingCanvas) return;
      const dataUrl = this.stagingCanvas.exportPngDataUrl();
      if (!dataUrl) return;
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `${placement.artwork.slug || 'artwork'}-room-preview.png`;
      link.click();
    });
  }

  private bindArControls(
    placement: ResolvedPlacement,
    capabilities: ArCapabilities,
    arDeepLink: string,
  ): void {
    const statusEl = this.dialog.querySelector<HTMLElement>('[data-ar-status]');
    const quickLookLink = this.dialog.querySelector<HTMLAnchorElement>('[data-ar-quicklook-link]');
    const downloadUsdzBtn = this.dialog.querySelector<HTMLButtonElement>('[data-ar-download-usdz]');
    const launchWebXrBtn = this.dialog.querySelector<HTMLButtonElement>('[data-ar-launch-webxr]');

    const ensureUsdzUrl = async (): Promise<string | null> => {
      if (this.usdzObjectUrl) return this.usdzObjectUrl;
      if (statusEl) statusEl.textContent = this.t('viewer.ar.preparingModel');
      try {
        const blob = await exportPlacementToUsdzBlob(placement, this.apiBase);
        this.usdzObjectUrl = URL.createObjectURL(blob);
        if (statusEl) statusEl.textContent = this.t('viewer.ar.modelReady');
        return this.usdzObjectUrl;
      } catch {
        if (statusEl) statusEl.textContent = this.t('viewer.ar.modelError');
        return null;
      }
    };

    if (capabilities.iosQuickLook && quickLookLink) {
      void ensureUsdzUrl().then((url) => {
        if (url) {
          quickLookLink.href = url;
          quickLookLink.download = `${placement.artwork.slug || 'artwork'}.usdz`;
          quickLookLink.hidden = false;
        }
      });
    }

    downloadUsdzBtn?.addEventListener('click', async () => {
      const url = await ensureUsdzUrl();
      if (!url) return;
      const a = document.createElement('a');
      a.href = url;
      a.download = `${placement.artwork.slug || 'artwork'}.usdz`;
      a.click();
    });

    launchWebXrBtn?.addEventListener('click', async () => {
      if (this.arSession) {
        await this.arSession.dispose();
      }
      this.arSession = new WebXrArSession(
        placement,
        this.apiBase,
        this.t('viewer.ar.webXrExit'),
        this.t('viewer.ar.webXrActiveHint'),
        {
          onStatusChange: (status) => {
            if (status === 'error' && statusEl) {
              statusEl.textContent = this.t('viewer.ar.webXrError');
            }
          },
        },
      );
      await this.arSession.start();
    });

    const copyBtn = this.dialog.querySelector<HTMLButtonElement>('[data-ar-copy-link]');
    copyBtn?.addEventListener('click', async () => {
      if (!arDeepLink) return;
      try {
        await navigator.clipboard.writeText(arDeepLink);
      } catch {
        // Ignore clipboard errors in restricted contexts
      }
      const span = copyBtn.querySelector('span');
      if (span) {
        span.textContent = this.t('viewer.ar.copiedArLink');
        setTimeout(() => {
          span.textContent = this.t('viewer.ar.copyArLink');
        }, 2000);
      }
    });
  }
}
