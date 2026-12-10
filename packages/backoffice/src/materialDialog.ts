import {
  extractMaterialTexturePresetId,
  findFloorTexturePresetItem,
  findMaterialTexturePresetItem,
  findWallTexturePresetItem,
  formatFloorTextureFilenameToLabel,
  formatMaterialTextureFilenameToLabel,
  formatWallTextureFilenameToLabel,
  renderIcon,
  toMaterialTexturePresetRef,
  type FloorPreset,
  type FloorTexturePresetItem,
  type MaterialConfig,
  type MaterialTexturePresetItem,
  type Translator,
  type WallPreset,
  type WallTexturePresetItem,
} from '@art-gallery/shared';
import type { ApiEntity } from './api.js';
import { bindConditionalFieldGroups, enhanceFormAccessibility } from './formUx.js';

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function normalizeHexColor(value: string, fallback = '#ffffff'): string {
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

/**
 * Renders an accessible, legible color picker combining a visible color swatch
 * with a synchronized hex code text field.
 */
export function renderColorInput(name: string, value: string, fallback = '#ffffff'): string {
  const hex = normalizeHexColor(value, fallback);
  return `
    <div class="bo-color-control" data-color-control>
      <input class="bo-color-swatch" type="color" name="${escapeHtml(name)}" value="${escapeHtml(hex)}" data-color-swatch />
      <input class="bo-color-hex" type="text" value="${escapeHtml(hex)}" maxlength="7" spellcheck="false" autocomplete="off" data-color-hex aria-label="${escapeHtml(name)} hex" />
    </div>
  `;
}

/**
 * Synchronizes all `.bo-color-control` swatch <-> hex text inputs inside `root`.
 */
export function bindColorControls(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-color-control]').forEach((wrap) => {
    const swatch = wrap.querySelector<HTMLInputElement>('[data-color-swatch]');
    const hexInput = wrap.querySelector<HTMLInputElement>('[data-color-hex]');
    if (!swatch || !hexInput) return;

    swatch.addEventListener('input', () => {
      hexInput.value = swatch.value.toLowerCase();
    });

    hexInput.addEventListener('input', () => {
      const val = hexInput.value.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(val)) {
        swatch.value = val.toLowerCase();
      }
    });

    hexInput.addEventListener('blur', () => {
      const normalized = normalizeHexColor(hexInput.value, swatch.value);
      hexInput.value = normalized;
      swatch.value = normalized;
    });
  });
}

export interface PbrMaterialDialogOptions {
  label: string;
  value: Partial<MaterialConfig>;
  textures: ApiEntity[];
  wallTexturePresets?: WallTexturePresetItem[];
  floorTexturePresets?: FloorTexturePresetItem[];
  materialTexturePresets?: MaterialTexturePresetItem[];
  showFloorPreset?: boolean;
  showWallPreset?: boolean;
  t: Translator;
  onSave: (next: MaterialConfig) => void;
}

export function getTextureDisplayName(tex: {
  id: string;
  name?: unknown;
  originalFilename?: unknown;
}): string {
  const custom = typeof tex.name === 'string' ? tex.name.trim() : '';
  if (custom) return custom;
  return String(tex.originalFilename ?? tex.id);
}

function resolveTexturePreviewUrl(ref: string | null | undefined): string | null {
  const trimmed = ref?.trim();
  if (!trimmed) return null;
  const presetId = extractMaterialTexturePresetId(trimmed);
  if (presetId) {
    return `/api/assets/material-textures/${encodeURIComponent(presetId)}`;
  }
  return `/api/assets/${encodeURIComponent(trimmed)}/file`;
}

export interface MaterialPreviewSources {
  textures?: ApiEntity[];
  wallTexturePresets?: WallTexturePresetItem[];
  floorTexturePresets?: FloorTexturePresetItem[];
  materialTexturePresets?: MaterialTexturePresetItem[];
}

export interface MaterialAlbedoPreview {
  previewUrl: string | null;
  textureLabel: string | null;
}

/**
 * Resolves the effective albedo texture preview URL and human-readable texture
 * label for a PBR material, checking explicit albedo textures first, then floor
 * and wall texture presets.
 */
export function resolveMaterialAlbedoPreview(
  mat: Partial<MaterialConfig>,
  sources?: MaterialPreviewSources,
): MaterialAlbedoPreview {
  const albedoRef = mat.albedoTextureAssetId?.trim();
  if (albedoRef) {
    const matchedPreset = findMaterialTexturePresetItem(albedoRef, sources?.materialTexturePresets ?? []);
    if (matchedPreset) {
      return {
        previewUrl: `/api/assets/material-textures/${encodeURIComponent(matchedPreset.id)}`,
        textureLabel: matchedPreset.label,
      };
    }
    const rawPresetId = extractMaterialTexturePresetId(albedoRef);
    if (rawPresetId) {
      return {
        previewUrl: `/api/assets/material-textures/${encodeURIComponent(rawPresetId)}`,
        textureLabel: formatMaterialTextureFilenameToLabel(rawPresetId),
      };
    }
    const uploaded = (sources?.textures ?? []).find((tex) => tex.id === albedoRef);
    return {
      previewUrl: `/api/assets/${encodeURIComponent(albedoRef)}/file`,
      textureLabel: uploaded ? getTextureDisplayName(uploaded) : null,
    };
  }

  const floorPreset = mat.floorPreset?.trim();
  if (floorPreset && floorPreset !== 'custom') {
    const matched = findFloorTexturePresetItem(floorPreset, sources?.floorTexturePresets ?? []);
    const id = matched ? matched.id : floorPreset;
    return {
      previewUrl: `/api/assets/floor-textures/${encodeURIComponent(id)}`,
      textureLabel: matched ? matched.label : formatFloorTextureFilenameToLabel(floorPreset),
    };
  }

  const wallPreset = mat.wallPreset?.trim();
  if (wallPreset && wallPreset !== 'custom') {
    const matched = findWallTexturePresetItem(wallPreset, sources?.wallTexturePresets ?? []);
    const id = matched ? matched.id : wallPreset;
    return {
      previewUrl: `/api/assets/wall-textures/${encodeURIComponent(id)}`,
      textureLabel: matched ? matched.label : formatWallTextureFilenameToLabel(wallPreset),
    };
  }

  return { previewUrl: null, textureLabel: null };
}

/**
 * Formats a concise, human-readable summary for a material card:
 * albedo hex color plus the active texture name (when a texture is set).
 */
export function formatMaterialSummary(
  mat: Partial<MaterialConfig>,
  preview: MaterialAlbedoPreview,
): string {
  const color = normalizeHexColor(mat.albedoColor ?? '#ffffff');
  return preview.textureLabel ? `${color} · ${preview.textureLabel}` : color;
}

export interface MaterialSummaryCardOptions {
  slot: string;
  label: string;
  material: MaterialConfig;
  editLabel: string;
  sources?: MaterialPreviewSources;
  optionalCheck?: { name: string; checked: boolean };
}

/**
 * Renders a condensed PBR material summary card displaying the albedo color
 * swatch, optional albedo texture preview thumbnail, human-readable summary,
 * optional enable checkbox, and compact edit action button.
 */
export function renderMaterialSummaryCard(opts: MaterialSummaryCardOptions): string {
  const { slot, label, material, editLabel, sources, optionalCheck } = opts;
  const color = normalizeHexColor(material.albedoColor ?? '#ffffff');
  const preview = resolveMaterialAlbedoPreview(material, sources);
  const summary = formatMaterialSummary(material, preview);
  return `
    <div class="bo-material-card" data-mat-card="${escapeHtml(slot)}">
      <div class="bo-material-card-head">
        <div class="bo-material-swatches">
          <span
            class="bo-material-chip"
            data-mat-chip="${escapeHtml(slot)}"
            style="background:${escapeHtml(color)}"
            title="${escapeHtml(color)}"
          ></span>
          <img
            class="bo-material-tex-preview"
            data-mat-tex-preview="${escapeHtml(slot)}"
            alt="${escapeHtml(preview.textureLabel ?? '')}"
            ${preview.previewUrl ? `src="${escapeHtml(preview.previewUrl)}"` : 'hidden'}
            ${preview.textureLabel ? `title="${escapeHtml(preview.textureLabel)}"` : ''}
          />
        </div>
        <div class="bo-material-card-info">
          ${
            optionalCheck
              ? `<label class="bo-material-card-title"><input type="checkbox" name="${escapeHtml(optionalCheck.name)}" ${optionalCheck.checked ? 'checked' : ''} /> <span>${escapeHtml(label)}</span></label>`
              : `<div class="bo-material-card-title">${escapeHtml(label)}</div>`
          }
          <div class="bo-material-card-meta" data-mat-meta="${escapeHtml(slot)}" title="${escapeHtml(summary)}">${escapeHtml(summary)}</div>
        </div>
      </div>
      <input type="hidden" name="${escapeHtml(slot)}MaterialJson" value="${escapeHtml(JSON.stringify(material))}" />
      <button
        type="button"
        class="bo-btn bo-btn--secondary bo-btn--sm bo-material-edit-btn"
        data-edit-material="${escapeHtml(slot)}"
        title="${escapeHtml(editLabel)}"
        aria-label="${escapeHtml(editLabel)}"
      >${renderIcon('sliders', { size: 14 })}</button>
    </div>
  `;
}

/**
 * Updates an existing `.bo-material-card` DOM node in place after editing a
 * material or applying a gallery preset.
 */
export function updateMaterialSummaryCard(
  root: ParentNode,
  slot: string,
  material: MaterialConfig,
  sources?: MaterialPreviewSources,
): void {
  const color = normalizeHexColor(material.albedoColor ?? '#ffffff');
  const preview = resolveMaterialAlbedoPreview(material, sources);
  const summary = formatMaterialSummary(material, preview);

  const hidden = root.querySelector<HTMLInputElement>(`input[name="${slot}MaterialJson"]`);
  if (hidden) hidden.value = JSON.stringify(material);

  const chip = root.querySelector<HTMLElement>(`[data-mat-chip="${slot}"]`);
  if (chip) {
    chip.style.background = color;
    chip.title = color;
  }

  const texPreview = root.querySelector<HTMLImageElement>(`[data-mat-tex-preview="${slot}"]`);
  if (texPreview) {
    if (preview.previewUrl) {
      texPreview.src = preview.previewUrl;
      texPreview.hidden = false;
      texPreview.alt = preview.textureLabel ?? '';
      texPreview.title = preview.textureLabel ?? '';
    } else {
      texPreview.removeAttribute('src');
      texPreview.hidden = true;
      texPreview.alt = '';
      texPreview.removeAttribute('title');
    }
  }

  const metaEl = root.querySelector<HTMLElement>(`[data-mat-meta="${slot}"]`);
  if (metaEl) {
    metaEl.textContent = summary;
    metaEl.title = summary;
  }
}

function renderTextureSelect(
  name: string,
  currentId: string | null | undefined,
  textures: ApiEntity[],
  noneLabel: string,
  materialPresetOpts?: {
    presets: MaterialTexturePresetItem[];
    customGroupLabel: string;
    presetsGroupLabel: string;
  },
): string {
  if (!materialPresetOpts) {
    return `
      <select name="${escapeHtml(name)}">
        <option value="">${escapeHtml(noneLabel)}</option>
        ${textures
          .map(
            (tex) =>
              `<option value="${escapeHtml(tex.id)}" ${currentId === tex.id ? 'selected' : ''}>${escapeHtml(getTextureDisplayName(tex))}</option>`,
          )
          .join('')}
      </select>
    `;
  }

  const { presets, customGroupLabel, presetsGroupLabel } = materialPresetOpts;
  const matchedPreset = findMaterialTexturePresetItem(currentId, presets);
  const selectedValue = matchedPreset ? toMaterialTexturePresetRef(matchedPreset.id) : (currentId ?? '');
  const presetOptions: MaterialTexturePresetItem[] = [...presets];
  const rawPresetId = extractMaterialTexturePresetId(selectedValue);
  if (rawPresetId && !presetOptions.some((item) => item.id === rawPresetId)) {
    presetOptions.unshift({
      id: rawPresetId,
      filename: rawPresetId,
      label: formatMaterialTextureFilenameToLabel(rawPresetId),
    });
  }
  const previewUrl = resolveTexturePreviewUrl(selectedValue);

  const customOptionsHtml =
    textures.length > 0
      ? `<optgroup label="${escapeHtml(customGroupLabel)}">${textures
          .map(
            (tex) =>
              `<option value="${escapeHtml(tex.id)}" ${selectedValue === tex.id ? 'selected' : ''}>${escapeHtml(getTextureDisplayName(tex))}</option>`,
          )
          .join('')}</optgroup>`
      : '';

  const presetOptionsHtml =
    presetOptions.length > 0
      ? `<optgroup label="${escapeHtml(presetsGroupLabel)}">${presetOptions
          .map((preset) => {
            const ref = toMaterialTexturePresetRef(preset.id);
            return `<option value="${escapeHtml(ref)}" ${selectedValue === ref ? 'selected' : ''}>${escapeHtml(preset.label)}</option>`;
          })
          .join('')}</optgroup>`
      : '';

  return `
    <div class="bo-wall-preset-picker">
      <select name="${escapeHtml(name)}" data-material-texture-select="${escapeHtml(name)}">
        <option value="">${escapeHtml(noneLabel)}</option>
        ${customOptionsHtml}
        ${presetOptionsHtml}
      </select>
      <img
        class="bo-wall-preset-preview"
        data-material-texture-preview="${escapeHtml(name)}"
        alt=""
        ${previewUrl ? `src="${escapeHtml(previewUrl)}"` : 'hidden'}
      />
    </div>
  `;
}

function parseOptionalNumber(raw: FormDataEntryValue | null): number | undefined {
  if (raw === null) return undefined;
  const trimmed = String(raw).trim();
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : undefined;
}

export function extractMaterialFromFormData(
  fd: FormData,
  showFloorPreset = false,
  showWallPreset = false,
): MaterialConfig {
  const uScale = Math.max(0.01, Number(fd.get('uScale') || 1));
  const vScale = Math.max(0.01, Number(fd.get('vScale') || 1));
  const bumpTextureAssetId = String(fd.get('bumpTextureAssetId') || '') || null;
  const glossRaw = parseOptionalNumber(fd.get('glossiness'));

  const config: MaterialConfig = {
    albedoColor: normalizeHexColor(String(fd.get('albedoColor') || '#ffffff'), '#ffffff'),
    emissiveColor: fd.get('enableEmissiveColor') === 'on'
      ? normalizeHexColor(String(fd.get('emissiveColor') || '#000000'), '#000000')
      : null,
    emissiveIntensity: parseOptionalNumber(fd.get('emissiveIntensity')) ?? 1,
    ambientColor: fd.get('enableAmbientColor') === 'on'
      ? normalizeHexColor(String(fd.get('ambientColor') || '#000000'), '#000000')
      : null,
    reflectivityColor: fd.get('enableReflectivityColor') === 'on'
      ? normalizeHexColor(String(fd.get('reflectivityColor') || '#ffffff'), '#ffffff')
      : null,
    clearCoatTintColor: fd.get('enableClearCoatTintColor') === 'on'
      ? normalizeHexColor(String(fd.get('clearCoatTintColor') || '#ffffff'), '#ffffff')
      : null,
    roughness: Math.min(Math.max(Number(fd.get('roughness') ?? 0.6), 0), 1),
    metallic: Math.min(Math.max(Number(fd.get('metallic') ?? 0), 0), 1),
    glossiness: glossRaw !== undefined ? Math.min(Math.max(glossRaw, 0), 1) : null,
    environmentIntensity: Math.min(Math.max(Number(fd.get('environmentIntensity') ?? 1), 0), 2),
    directIntensity: Math.min(Math.max(Number(fd.get('directIntensity') ?? 1), 0), 2),
    alpha: Math.min(Math.max(Number(fd.get('alpha') ?? 1), 0), 1),
    albedoTextureAssetId: String(fd.get('albedoTextureAssetId') || '') || null,
    bumpTextureAssetId,
    normalTextureAssetId: bumpTextureAssetId,
    bumpLevel: Math.min(Math.max(Number(fd.get('bumpLevel') ?? 1), 0), 4),
    roughnessTextureAssetId: String(fd.get('roughnessTextureAssetId') || '') || null,
    ambientTextureAssetId: String(fd.get('ambientTextureAssetId') || '') || null,
    emissiveTextureAssetId: String(fd.get('emissiveTextureAssetId') || '') || null,
    uvScale: uScale,
    uScale,
    vScale,
    rotationDeg: Math.min(Math.max(Number(fd.get('rotationDeg') ?? 0), 0), 360),
    uOffset: Number(fd.get('uOffset') ?? 0),
    vOffset: Number(fd.get('vOffset') ?? 0),
    clearCoatIntensity: Math.min(Math.max(Number(fd.get('clearCoatIntensity') ?? 0), 0), 1),
    clearCoatRoughness: Math.min(Math.max(Number(fd.get('clearCoatRoughness') ?? 0.16), 0), 1),
    clearCoatIndexOfRefraction: Math.min(Math.max(Number(fd.get('clearCoatIndexOfRefraction') ?? 1.5), 1), 2.5),
    refractionIntensity: Math.min(Math.max(Number(fd.get('refractionIntensity') ?? 0), 0), 1),
    indexOfRefraction: Math.min(Math.max(Number(fd.get('indexOfRefraction') ?? 1.5), 1), 2.5),
    ...(showFloorPreset ? { floorPreset: (String(fd.get('floorPreset') || 'custom') as FloorPreset) } : {}),
    ...(showWallPreset ? { wallPreset: (String(fd.get('wallPreset') || 'custom') as WallPreset) } : {}),
  };

  return config;
}

export function openPbrMaterialDialog(opts: PbrMaterialDialogOptions): void {
  const {
    label,
    value,
    textures,
    wallTexturePresets = [],
    floorTexturePresets = [],
    materialTexturePresets = [],
    showFloorPreset = false,
    showWallPreset = false,
    t,
    onSave,
  } = opts;
  const dialog = document.createElement('dialog');
  dialog.className = 'bo-material-dialog';
  dialog.setAttribute('closedby', 'any');

  const noneLabel = t('backoffice.material.noTexture');
  const materialPresetSelectOpts = {
    presets: materialTexturePresets,
    customGroupLabel: t('backoffice.material.customTexturesGroup'),
    presetsGroupLabel: t('backoffice.material.materialPresetsGroup'),
  };
  const bumpId = value.bumpTextureAssetId ?? value.normalTextureAssetId ?? null;
  const rawFloorPreset = value.floorPreset ?? 'custom';
  const matchedFloorPreset = findFloorTexturePresetItem(rawFloorPreset, floorTexturePresets);
  const selectedFloorPreset = matchedFloorPreset ? matchedFloorPreset.id : rawFloorPreset;
  const floorPresetOptions: FloorTexturePresetItem[] = [...floorTexturePresets];
  if (
    selectedFloorPreset &&
    selectedFloorPreset !== 'custom' &&
    !floorPresetOptions.some((item) => item.id === selectedFloorPreset)
  ) {
    floorPresetOptions.unshift({
      id: selectedFloorPreset,
      filename: selectedFloorPreset,
      label: formatFloorTextureFilenameToLabel(selectedFloorPreset),
    });
  }
  const rawWallPreset = value.wallPreset ?? 'custom';
  const matchedWallPreset = findWallTexturePresetItem(rawWallPreset, wallTexturePresets);
  const selectedWallPreset = matchedWallPreset ? matchedWallPreset.id : rawWallPreset;
  const wallPresetOptions: WallTexturePresetItem[] = [...wallTexturePresets];
  if (
    selectedWallPreset &&
    selectedWallPreset !== 'custom' &&
    !wallPresetOptions.some((item) => item.id === selectedWallPreset)
  ) {
    wallPresetOptions.unshift({
      id: selectedWallPreset,
      filename: selectedWallPreset,
      label: formatWallTextureFilenameToLabel(selectedWallPreset),
    });
  }

  dialog.innerHTML = `
    <form class="bo-material-form" method="dialog">
      <div class="bo-material-header">
        <h2>${escapeHtml(t('backoffice.material.dialogTitle', { label }))}</h2>
        <button type="button" class="bo-btn bo-btn--secondary" data-close-mat>${escapeHtml(t('common.close'))}</button>
      </div>

      <div class="bo-material-body">
        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.material.colorsGroup'))}</legend>
          <div class="bo-row">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.material.albedoColor'))}</label>
              ${renderColorInput('albedoColor', value.albedoColor ?? '#ffffff')}
            </div>
            <div class="bo-field">
              <label><input type="checkbox" name="enableEmissiveColor" ${value.emissiveColor ? 'checked' : ''} /> ${escapeHtml(t('backoffice.material.emissiveColor'))}</label>
              <div data-depends-on="enableEmissiveColor">${renderColorInput('emissiveColor', value.emissiveColor ?? '#000000', '#000000')}</div>
            </div>
            <div class="bo-field" data-depends-on="enableEmissiveColor">
              <label>${escapeHtml(t('backoffice.material.emissiveIntensity'))}</label>
              <input name="emissiveIntensity" type="number" min="0" max="5" step="any" value="${String(value.emissiveIntensity ?? 1)}" />
            </div>
          </div>
          <div class="bo-row">
            <div class="bo-field">
              <label><input type="checkbox" name="enableAmbientColor" ${value.ambientColor ? 'checked' : ''} /> ${escapeHtml(t('backoffice.material.ambientColor'))}</label>
              <div data-depends-on="enableAmbientColor">${renderColorInput('ambientColor', value.ambientColor ?? '#000000', '#000000')}</div>
            </div>
            <div class="bo-field">
              <label><input type="checkbox" name="enableReflectivityColor" ${value.reflectivityColor ? 'checked' : ''} /> ${escapeHtml(t('backoffice.material.reflectivityColor'))}</label>
              <div data-depends-on="enableReflectivityColor">${renderColorInput('reflectivityColor', value.reflectivityColor ?? '#ffffff', '#ffffff')}</div>
            </div>
            <div class="bo-field">
              <label><input type="checkbox" name="enableClearCoatTintColor" ${value.clearCoatTintColor ? 'checked' : ''} /> ${escapeHtml(t('backoffice.material.clearCoatTintColor'))}</label>
              <div data-depends-on="enableClearCoatTintColor">${renderColorInput('clearCoatTintColor', value.clearCoatTintColor ?? '#ffffff', '#ffffff')}</div>
            </div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.material.texturesGroup'))}</legend>
          ${
            showFloorPreset
              ? `<div class="bo-row">
                  <div class="bo-field">
                    <label>${escapeHtml(t('backoffice.galleries.floorPreset'))}</label>
                    <div class="bo-wall-preset-picker">
                      <select name="floorPreset" data-floor-preset-select>
                        <option value="custom" ${selectedFloorPreset === 'custom' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.floorPresetCustom'))}</option>
                        ${floorPresetOptions
                          .map(
                            (preset) =>
                              `<option value="${escapeHtml(preset.id)}" ${selectedFloorPreset === preset.id ? 'selected' : ''}>${escapeHtml(preset.label)}</option>`,
                          )
                          .join('')}
                      </select>
                      <img
                        class="bo-wall-preset-preview"
                        data-floor-preset-preview
                        alt=""
                        ${
                          selectedFloorPreset && selectedFloorPreset !== 'custom'
                            ? `src="/api/assets/floor-textures/${encodeURIComponent(selectedFloorPreset)}"`
                            : 'hidden'
                        }
                      />
                    </div>
                  </div>
                </div>`
              : ''
          }
          ${
            showWallPreset
              ? `<div class="bo-row">
                  <div class="bo-field">
                    <label>${escapeHtml(t('backoffice.galleries.wallPreset'))}</label>
                    <div class="bo-wall-preset-picker">
                      <select name="wallPreset" data-wall-preset-select>
                        <option value="custom" ${selectedWallPreset === 'custom' ? 'selected' : ''}>${escapeHtml(t('backoffice.galleries.wallPresetCustom'))}</option>
                        ${wallPresetOptions
                          .map(
                            (preset) =>
                              `<option value="${escapeHtml(preset.id)}" ${selectedWallPreset === preset.id ? 'selected' : ''}>${escapeHtml(preset.label)}</option>`,
                          )
                          .join('')}
                      </select>
                      <img
                        class="bo-wall-preset-preview"
                        data-wall-preset-preview
                        alt=""
                        ${
                          selectedWallPreset && selectedWallPreset !== 'custom'
                            ? `src="/api/assets/wall-textures/${encodeURIComponent(selectedWallPreset)}"`
                            : 'hidden'
                        }
                      />
                    </div>
                  </div>
                </div>`
              : ''
          }
          <div class="bo-row">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.material.albedoTexture'))}</label>
              ${renderTextureSelect('albedoTextureAssetId', value.albedoTextureAssetId, textures, noneLabel, materialPresetSelectOpts)}
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.material.bumpTexture'))}</label>
              ${renderTextureSelect('bumpTextureAssetId', bumpId, textures, noneLabel, materialPresetSelectOpts)}
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.material.bumpLevel'))}</label>
              <input name="bumpLevel" type="number" min="0" max="4" step="any" value="${String(value.bumpLevel ?? 1)}" />
            </div>
          </div>
          <div class="bo-row">
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.material.roughnessTexture'))}</label>
              ${renderTextureSelect('roughnessTextureAssetId', value.roughnessTextureAssetId, textures, noneLabel)}
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.material.ambientTexture'))}</label>
              ${renderTextureSelect('ambientTextureAssetId', value.ambientTextureAssetId, textures, noneLabel)}
            </div>
            <div class="bo-field">
              <label>${escapeHtml(t('backoffice.material.emissiveTexture'))}</label>
              ${renderTextureSelect('emissiveTextureAssetId', value.emissiveTextureAssetId, textures, noneLabel)}
            </div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.material.uvGroup'))}</legend>
          <div class="bo-row">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.floorUScale'))}</label><input name="uScale" type="number" min="0.01" step="any" value="${String(value.uScale ?? value.uvScale ?? 1)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.floorVScale'))}</label><input name="vScale" type="number" min="0.01" step="any" value="${String(value.vScale ?? value.uvScale ?? 1)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.floorRotationDeg'))}</label><input name="rotationDeg" type="number" min="0" max="360" step="any" value="${String(value.rotationDeg ?? 0)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.material.uOffset'))}</label><input name="uOffset" type="number" step="any" value="${String(value.uOffset ?? 0)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.material.vOffset'))}</label><input name="vOffset" type="number" step="any" value="${String(value.vOffset ?? 0)}" /></div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.material.surfaceGroup'))}</legend>
          <div class="bo-row">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.material.roughness'))}</label><input name="roughness" type="number" min="0" max="1" step="any" value="${String(value.roughness ?? 0.6)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.material.metallic'))}</label><input name="metallic" type="number" min="0" max="1" step="any" value="${String(value.metallic ?? 0)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.material.glossiness'))}</label><input name="glossiness" type="number" min="0" max="1" step="any" value="${value.glossiness !== null && value.glossiness !== undefined ? String(value.glossiness) : ''}" /></div>
          </div>
          <div class="bo-row">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.material.environmentIntensity'))}</label><input name="environmentIntensity" type="number" min="0" max="2" step="any" value="${String(value.environmentIntensity ?? 1)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.material.directIntensity'))}</label><input name="directIntensity" type="number" min="0" max="2" step="any" value="${String(value.directIntensity ?? 1)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.material.alpha'))}</label><input name="alpha" type="number" min="0" max="1" step="any" value="${String(value.alpha ?? 1)}" /></div>
          </div>
        </fieldset>

        <fieldset class="bo-fieldset">
          <legend>${escapeHtml(t('backoffice.material.coatRefractionGroup'))}</legend>
          <div class="bo-row">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.floorClearCoat'))}</label><input name="clearCoatIntensity" type="number" min="0" max="1" step="any" value="${String(value.clearCoatIntensity ?? 0)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.material.clearCoatRoughness'))}</label><input name="clearCoatRoughness" type="number" min="0" max="1" step="any" value="${String(value.clearCoatRoughness ?? 0.16)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.material.clearCoatIor'))}</label><input name="clearCoatIndexOfRefraction" type="number" min="1" max="2.5" step="any" value="${String(value.clearCoatIndexOfRefraction ?? 1.5)}" /></div>
          </div>
          <div class="bo-row">
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.floorRefraction'))}</label><input name="refractionIntensity" type="number" min="0" max="1" step="any" value="${String(value.refractionIntensity ?? 0)}" /></div>
            <div class="bo-field"><label>${escapeHtml(t('backoffice.galleries.floorIor'))}</label><input name="indexOfRefraction" type="number" min="1" max="2.5" step="any" value="${String(value.indexOfRefraction ?? 1.5)}" /></div>
          </div>
        </fieldset>
      </div>

      <div class="bo-material-footer">
        <button type="button" class="bo-btn bo-btn--secondary" data-close-mat>${escapeHtml(t('common.cancel'))}</button>
        <button type="submit" class="bo-btn bo-btn--primary">${renderIcon('check', { size: 15 })} ${escapeHtml(t('backoffice.material.apply'))}</button>
      </div>
    </form>
  `;

  document.body.appendChild(dialog);
  bindColorControls(dialog);
  enhanceFormAccessibility(dialog);
  bindConditionalFieldGroups(dialog);

  const floorPresetSelect = dialog.querySelector<HTMLSelectElement>('[data-floor-preset-select]');
  const floorPresetPreview = dialog.querySelector<HTMLImageElement>('[data-floor-preset-preview]');
  if (floorPresetSelect && floorPresetPreview) {
    floorPresetSelect.addEventListener('change', () => {
      const val = floorPresetSelect.value;
      if (val && val !== 'custom') {
        floorPresetPreview.src = `/api/assets/floor-textures/${encodeURIComponent(val)}`;
        floorPresetPreview.hidden = false;
      } else {
        floorPresetPreview.removeAttribute('src');
        floorPresetPreview.hidden = true;
      }
    });
  }

  const wallPresetSelect = dialog.querySelector<HTMLSelectElement>('[data-wall-preset-select]');
  const wallPresetPreview = dialog.querySelector<HTMLImageElement>('[data-wall-preset-preview]');
  if (wallPresetSelect && wallPresetPreview) {
    wallPresetSelect.addEventListener('change', () => {
      const val = wallPresetSelect.value;
      if (val && val !== 'custom') {
        wallPresetPreview.src = `/api/assets/wall-textures/${encodeURIComponent(val)}`;
        wallPresetPreview.hidden = false;
      } else {
        wallPresetPreview.removeAttribute('src');
        wallPresetPreview.hidden = true;
      }
    });
  }

  dialog.querySelectorAll<HTMLSelectElement>('[data-material-texture-select]').forEach((selectEl) => {
    const fieldName = selectEl.dataset.materialTextureSelect;
    if (!fieldName) return;
    const previewEl = dialog.querySelector<HTMLImageElement>(`[data-material-texture-preview="${fieldName}"]`);
    if (!previewEl) return;
    selectEl.addEventListener('change', () => {
      const url = resolveTexturePreviewUrl(selectEl.value);
      if (url) {
        previewEl.src = url;
        previewEl.hidden = false;
      } else {
        previewEl.removeAttribute('src');
        previewEl.hidden = true;
      }
    });
  });

  const cleanup = () => dialog.remove();
  dialog.addEventListener('close', cleanup);
  dialog.querySelectorAll('[data-close-mat]').forEach((btn) => {
    btn.addEventListener('click', () => dialog.close());
  });

  const form = dialog.querySelector<HTMLFormElement>('.bo-material-form');
  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const next = extractMaterialFromFormData(fd, showFloorPreset, showWallPreset);
    onSave(next);
    dialog.close();
  });

  dialog.showModal();
}
