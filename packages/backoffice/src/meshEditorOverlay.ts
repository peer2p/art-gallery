import { renderIcon, type Translator } from '@art-gallery/shared';
import type { MeshEditorElement } from 'mesheditor';
import { showToast } from './toast.js';

export type MeshEditorContextKind = 'sculpture' | 'decoration' | 'gallery' | 'skybox';
export type MeshEditorMode = 'create' | 'edit';

export interface OpenMeshEditorOverlayOptions {
  contextKind: MeshEditorContextKind;
  mode: MeshEditorMode;
  /** Human-readable entity name (e.g. sculpture title, decoration name, gallery name). */
  entityName?: string;
  /** Staged local file to open directly in edit mode (takes precedence over `sourceUrl`). */
  sourceFile?: File | null;
  /** Remote asset URL (e.g. `/api/assets/:id/file`) to fetch and open in edit mode. */
  sourceUrl?: string | null;
  t: Translator;
  /** Called when the user saves from Mesh Editor with the exported binary `.glb` File. */
  onSave: (file: File) => Promise<void>;
  /** Optional callback invoked after the overlay closes. */
  onClose?: () => void;
  /** Optional loader override for unit tests. */
  loadMeshEditor?: () => Promise<void>;
  /** Optional fetch override for unit tests. */
  fetchFn?: typeof fetch;
}

export interface MeshEditorOverlayHandle {
  dialog: HTMLDialogElement;
  close: () => void;
}

export interface RenderMeshEditorActionsOptions {
  /** Whether an existing model (server asset or staged file) is available to edit. */
  hasExistingModel: boolean;
  /** Unique slot identifier for binding inside a form (e.g. 'sculpture', 'decoration', 'gallery'). */
  slot: MeshEditorContextKind;
  t: Translator;
  /** Optional `data-artwork-for` or `data-dec-for` conditional attribute string. */
  conditionalAttr?: string;
}

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Sanitizes an entity name into a safe `.glb` filename stem.
 */
export function buildModelFilename(entityName: string | undefined, fallbackStem: string): string {
  const cleaned = (entityName ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const stem = cleaned || fallbackStem;
  return `${stem}.glb`;
}

/**
 * Ensures exported filenames always carry the `.glb` extension expected by the server.
 */
export function normalizeGlbFilename(rawFilename: string | undefined, fallbackFilename: string): string {
  const trimmed = (rawFilename ?? '').trim();
  const base = trimmed || fallbackFilename;
  const withoutExt = base.replace(/\.(glb|gltf|obj|stl|ply|babylon)$/i, '');
  const safeStem = withoutExt.trim() || fallbackFilename.replace(/\.glb$/i, '') || 'model';
  return `${safeStem}.glb`;
}

async function readLeadingBytes(blob: Blob, length: number): Promise<Uint8Array> {
  const slice = blob.slice(0, length);
  if (typeof slice.arrayBuffer === 'function') {
    return new Uint8Array(await slice.arrayBuffer());
  }
  if (typeof FileReader !== 'undefined') {
    return new Promise<Uint8Array>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
      reader.onerror = () => reject(reader.error ?? new Error('Failed to read blob header'));
      reader.readAsArrayBuffer(slice);
    });
  }
  return new Uint8Array(0);
}

/**
 * Detects whether a fetched model blob is JSON `.gltf` vs binary `.glb` by inspecting
 * its content-type or leading bytes (`glTF` magic header vs `{`).
 */
export async function detectModelExtension(blob: Blob, contentType?: string | null): Promise<'.glb' | '.gltf'> {
  const mime = (contentType ?? blob.type ?? '').toLowerCase();
  if (mime.includes('gltf+json')) {
    return '.gltf';
  }
  try {
    const bytes = await readLeadingBytes(blob, 4);
    // Binary GLB magic: "glTF" (0x67 0x6C 0x54 0x46)
    if (bytes.length >= 4 && bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46) {
      return '.glb';
    }
    // JSON GLTF starts with '{' (0x7B) or whitespace before '{'
    const textPrefix = new TextDecoder().decode(bytes).trimStart();
    if (textPrefix.startsWith('{')) {
      return '.gltf';
    }
  } catch {
    // Fall back to .glb if header inspection is unavailable
  }
  return '.glb';
}

export function getMeshEditorContextLabel(contextKind: MeshEditorContextKind, t: Translator): string {
  if (contextKind === 'sculpture') return t('backoffice.meshEditor.contextSculpture');
  if (contextKind === 'decoration') return t('backoffice.meshEditor.contextDecoration');
  if (contextKind === 'skybox') return t('backoffice.meshEditor.contextSkybox');
  return t('backoffice.meshEditor.contextGallery');
}

export function getMeshEditorDefaultName(contextKind: MeshEditorContextKind, t: Translator): string {
  if (contextKind === 'sculpture') return t('backoffice.meshEditor.defaultNameSculpture');
  if (contextKind === 'decoration') return t('backoffice.meshEditor.defaultNameDecoration');
  if (contextKind === 'skybox') return t('backoffice.meshEditor.defaultNameSkybox');
  return t('backoffice.meshEditor.defaultNameGallery');
}

/**
 * Renders the compact Mesh Editor action bar placed directly beneath a 3D model file dropzone.
 */
export function renderMeshEditorActions(opts: RenderMeshEditorActionsOptions): string {
  const condAttr = opts.conditionalAttr ? ` ${opts.conditionalAttr}` : '';
  return `
    <div class="bo-mesh-editor-actions" data-mesh-editor-actions="${escapeHtml(opts.slot)}"${condAttr}>
      <button
        type="button"
        class="bo-btn bo-btn--secondary bo-btn--sm"
        data-mesh-editor-open="edit"
        ${opts.hasExistingModel ? '' : 'hidden'}
      >
        ${renderIcon('shapes', { size: 14 })}
        <span>${escapeHtml(opts.t('backoffice.meshEditor.editAction'))}</span>
      </button>
      <button
        type="button"
        class="bo-btn bo-btn--secondary bo-btn--sm"
        data-mesh-editor-open="create"
      >
        ${renderIcon('plus', { size: 14 })}
        <span data-mesh-editor-create-label>${escapeHtml(
          opts.t(opts.hasExistingModel ? 'backoffice.meshEditor.newAction' : 'backoffice.meshEditor.createAction'),
        )}</span>
      </button>
    </div>
  `;
}

/**
 * Updates visibility and labels of the Mesh Editor action buttons when a file is staged or cleared.
 */
export function syncMeshEditorActionButtons(
  actionsContainer: HTMLElement | null,
  hasExistingModel: boolean,
  t: Translator,
): void {
  if (!actionsContainer) return;
  const editBtn = actionsContainer.querySelector<HTMLButtonElement>('[data-mesh-editor-open="edit"]');
  const createLabel = actionsContainer.querySelector<HTMLElement>('[data-mesh-editor-create-label]');
  if (editBtn) {
    editBtn.hidden = !hasExistingModel;
  }
  if (createLabel) {
    createLabel.textContent = t(
      hasExistingModel ? 'backoffice.meshEditor.newAction' : 'backoffice.meshEditor.createAction',
    );
  }
}

let meshEditorLoadPromise: Promise<void> | null = null;

async function defaultLoadMeshEditor(): Promise<void> {
  if (!meshEditorLoadPromise) {
    meshEditorLoadPromise = (async () => {
      await import('mesheditor');
      if (typeof customElements !== 'undefined' && typeof customElements.whenDefined === 'function') {
        await customElements.whenDefined('mesh-editor');
      }
    })().catch((err) => {
      meshEditorLoadPromise = null;
      throw err;
    });
  }
  return meshEditorLoadPromise;
}

/**
 * Removes Mesh Editor's auto-injected global `<style id="mesh-editor-styles">` once the
 * overlay closes so its global `*` and `html, body` rules do not affect the light backoffice UI.
 */
function removeInjectedMeshEditorStyles(): void {
  if (typeof document === 'undefined') return;
  document.getElementById('mesh-editor-styles')?.remove();
}

/**
 * Opens a thin fullscreen native `<dialog>` overlay hosting the `<mesh-editor>` web component.
 * Displays only a compact top bar with Back button and editing context; all 3D modeling,
 * loading, and saving happen directly inside Mesh Editor.
 */
export function openMeshEditorOverlay(opts: OpenMeshEditorOverlayOptions): MeshEditorOverlayHandle {
  const { contextKind, mode, t, onSave, onClose } = opts;
  const loadMeshEditor = opts.loadMeshEditor ?? defaultLoadMeshEditor;
  const fetchFn = opts.fetchFn ?? fetch;

  const displayName = opts.entityName?.trim() || getMeshEditorDefaultName(contextKind, t);
  const contextLabel = getMeshEditorContextLabel(contextKind, t);
  const headingText =
    mode === 'edit'
      ? t('backoffice.meshEditor.titleEdit', { name: displayName })
      : t('backoffice.meshEditor.titleCreate', { name: displayName });
  const initialHint =
    mode === 'edit' ? t('backoffice.meshEditor.modeEditHint') : t('backoffice.meshEditor.modeCreateHint');
  const fallbackFilename = buildModelFilename(opts.entityName, contextKind);

  const dialog = document.createElement('dialog');
  dialog.className = 'bo-editor-dialog bo-mesh-editor-dialog';
  dialog.setAttribute('aria-labelledby', 'bo-mesh-editor-title');

  dialog.innerHTML = `
    <div class="bo-editor-shell bo-mesh-editor-shell">
      <header class="bo-editor-header">
        <div class="bo-editor-header-left">
          <button type="button" class="bo-btn bo-btn--secondary bo-btn--sm" data-mesh-editor-back autofocus>
            ${escapeHtml(t('backoffice.meshEditor.back'))}
          </button>
          <span class="bo-mesh-editor-context-badge">${escapeHtml(contextLabel)}</span>
          <h1 id="bo-mesh-editor-title" class="bo-editor-title">${escapeHtml(headingText)}</h1>
        </div>
        <div class="bo-editor-header-right">
          <span class="bo-editor-hint" data-mesh-editor-status>${escapeHtml(initialHint)}</span>
        </div>
      </header>
      <div class="bo-mesh-editor-stage" data-mesh-editor-stage>
        <div class="bo-mesh-editor-loading" data-mesh-editor-loading>
          <span>${escapeHtml(t('backoffice.meshEditor.loadingEditor'))}</span>
        </div>
      </div>
    </div>
  `;

  const stageEl = dialog.querySelector<HTMLElement>('[data-mesh-editor-stage]');
  const loadingEl = dialog.querySelector<HTMLElement>('[data-mesh-editor-loading]');
  const statusEl = dialog.querySelector<HTMLElement>('[data-mesh-editor-status]');
  const backBtn = dialog.querySelector<HTMLButtonElement>('[data-mesh-editor-back]');

  let closed = false;
  let saving = false;
  let editorEl: MeshEditorElement | null = null;

  const setStatus = (text: string) => {
    if (statusEl) statusEl.textContent = text;
  };

  const hideLoading = () => {
    if (loadingEl) loadingEl.hidden = true;
  };

  const cleanupAndClose = () => {
    if (closed) return;
    closed = true;
    if (editorEl) {
      editorEl.remove();
      editorEl = null;
    }
    removeInjectedMeshEditorStyles();
    if (dialog.open && typeof dialog.close === 'function') {
      dialog.close();
    } else {
      dialog.remove();
      onClose?.();
    }
  };

  dialog.addEventListener('close', () => {
    closed = true;
    if (editorEl) {
      editorEl.remove();
      editorEl = null;
    }
    removeInjectedMeshEditorStyles();
    dialog.returnValue = '';
    dialog.remove();
    onClose?.();
  });

  backBtn?.addEventListener('click', () => {
    cleanupAndClose();
  });

  document.body.appendChild(dialog);
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }

  const loadInitialModel = async (el: MeshEditorElement) => {
    if (mode !== 'edit') return;

    if (opts.sourceFile) {
      setStatus(t('backoffice.meshEditor.loadingModel'));
      await el.openModel(opts.sourceFile, opts.sourceFile.name);
      setStatus(initialHint);
      return;
    }

    if (opts.sourceUrl) {
      setStatus(t('backoffice.meshEditor.loadingModel'));
      const res = await fetchFn(opts.sourceUrl, { credentials: 'same-origin' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const ext = await detectModelExtension(blob, res.headers.get('content-type'));
      const loadName = fallbackFilename.replace(/\.glb$/i, ext);
      const file = new File([blob], loadName, {
        type: ext === '.gltf' ? 'model/gltf+json' : 'model/gltf-binary',
      });
      await el.openModel(file, file.name);
      setStatus(initialHint);
    }
  };

  void (async () => {
    try {
      await loadMeshEditor();
      if (closed || !stageEl) return;

      const el = document.createElement('mesh-editor') as MeshEditorElement;
      el.className = 'bo-mesh-editor-element';
      el.setAttribute('layout', 'stackpanel');
      el.setAttribute('grid', 'true');
      el.setAttribute('suppress-download', 'true');
      el.setAttribute('save-button-label', t('backoffice.meshEditor.saveToApp'));

      let readyHandled = false;
      const onReady = async () => {
        if (readyHandled || closed) return;
        readyHandled = true;
        hideLoading();
        try {
          await loadInitialModel(el);
        } catch (err) {
          if (closed) return;
          const details = err instanceof Error ? err.message : String(err);
          setStatus(initialHint);
          showToast({ variant: 'error', message: t('backoffice.meshEditor.loadError', { details }) });
        }
      };

      el.addEventListener('editor-ready', () => {
        void onReady();
      }, { once: true });

      el.addEventListener('model-saved', (event: Event) => {
        const customEvent = event as CustomEvent<{ blob: Blob; filename?: string }>;
        const detail = customEvent.detail;
        if (!detail?.blob || saving || closed) return;

        saving = true;
        setStatus(t('backoffice.meshEditor.saving'));
        const filename = normalizeGlbFilename(detail.filename, fallbackFilename);
        const file = new File([detail.blob], filename, { type: 'model/gltf-binary' });

        void (async () => {
          try {
            await onSave(file);
            if (!closed) {
              cleanupAndClose();
            }
          } catch (err) {
            saving = false;
            if (!closed) {
              setStatus(initialHint);
              const details = err instanceof Error ? err.message : String(err);
              showToast({ variant: 'error', message: t('backoffice.meshEditor.saveError', { details }) });
            }
          }
        })();
      });

      editorEl = el;
      stageEl.appendChild(el);

      // If the custom element mounted synchronously before our listener fired
      if (el.app) {
        void onReady();
      }
    } catch (err) {
      if (closed) return;
      hideLoading();
      const details = err instanceof Error ? err.message : String(err);
      setStatus(t('backoffice.meshEditor.loadError', { details }));
      showToast({ variant: 'error', message: t('backoffice.meshEditor.loadError', { details }) });
    }
  })();

  return {
    dialog,
    close: cleanupAndClose,
  };
}
