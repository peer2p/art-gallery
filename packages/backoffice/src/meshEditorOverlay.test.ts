// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '@art-gallery/shared';
import {
  buildModelFilename,
  detectModelExtension,
  normalizeGlbFilename,
  openMeshEditorOverlay,
  renderMeshEditorActions,
  syncMeshEditorActionButtons,
} from './meshEditorOverlay.js';

const t = createTranslator('en');

function flushPromises(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('meshEditorOverlay utilities', () => {
  it('builds safe .glb filenames from entity names', () => {
    expect(buildModelFilename('Bronze Bust #2', 'sculpture')).toBe('bronze-bust-2.glb');
    expect(buildModelFilename('   ', 'gallery')).toBe('gallery.glb');
    expect(buildModelFilename(undefined, 'decoration')).toBe('decoration.glb');
  });

  it('normalizes exported filenames to .glb', () => {
    expect(normalizeGlbFilename('statue_edited.glb', 'sculpture.glb')).toBe('statue_edited.glb');
    expect(normalizeGlbFilename('bench.gltf', 'decoration.glb')).toBe('bench.glb');
    expect(normalizeGlbFilename('my_mesh', 'gallery.glb')).toBe('my_mesh.glb');
    expect(normalizeGlbFilename('', 'gallery.glb')).toBe('gallery.glb');
  });

  it('detects binary GLB vs JSON GLTF blobs', async () => {
    const glbBytes = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 0x02, 0x00, 0x00, 0x00]);
    const glbBlob = new Blob([glbBytes], { type: 'application/octet-stream' });
    expect(await detectModelExtension(glbBlob)).toBe('.glb');

    const gltfBlob = new Blob(['{"asset":{"version":"2.0"}}'], { type: 'application/octet-stream' });
    expect(await detectModelExtension(gltfBlob)).toBe('.gltf');

    const mimeBlob = new Blob(['{}'], { type: 'model/gltf+json' });
    expect(await detectModelExtension(mimeBlob, 'model/gltf+json')).toBe('.gltf');
  });

  it('renders and syncs Mesh Editor action buttons for create vs edit state', () => {
    const host = document.createElement('div');
    host.innerHTML = renderMeshEditorActions({
      slot: 'sculpture',
      hasExistingModel: false,
      conditionalAttr: 'data-artwork-for="sculpture"',
      t,
    });

    const container = host.querySelector<HTMLElement>('[data-mesh-editor-actions="sculpture"]')!;
    const editBtn = container.querySelector<HTMLButtonElement>('[data-mesh-editor-open="edit"]')!;
    const createLabel = container.querySelector<HTMLElement>('[data-mesh-editor-create-label]')!;

    expect(container.dataset.artworkFor).toBe('sculpture');
    expect(editBtn.hidden).toBe(true);
    expect(createLabel.textContent).toBe(t('backoffice.meshEditor.createAction'));

    syncMeshEditorActionButtons(container, true, t);
    expect(editBtn.hidden).toBe(false);
    expect(createLabel.textContent).toBe(t('backoffice.meshEditor.newAction'));

    syncMeshEditorActionButtons(container, false, t);
    expect(editBtn.hidden).toBe(true);
    expect(createLabel.textContent).toBe(t('backoffice.meshEditor.createAction'));
  });
});

describe('openMeshEditorOverlay', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    document.head.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
    document.head.innerHTML = '';
  });

  it('opens fullscreen dialog in create mode with context top bar and saves exported GLB', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    const handle = openMeshEditorOverlay({
      contextKind: 'gallery',
      mode: 'create',
      entityName: 'Main Hall',
      t,
      onSave,
      onClose,
      loadMeshEditor: async () => {
        const injected = document.createElement('style');
        injected.id = 'mesh-editor-styles';
        injected.textContent = 'body { overflow: hidden; }';
        document.head.appendChild(injected);
      },
    });

    expect(handle.dialog.classList.contains('bo-mesh-editor-dialog')).toBe(true);
    expect(handle.dialog.querySelector('.bo-mesh-editor-context-badge')?.textContent).toBe(
      t('backoffice.meshEditor.contextGallery'),
    );
    expect(handle.dialog.querySelector('#bo-mesh-editor-title')?.textContent).toBe(
      t('backoffice.meshEditor.titleCreate', { name: 'Main Hall' }),
    );

    await flushPromises();

    const editorEl = handle.dialog.querySelector('mesh-editor') as HTMLElement & {
      openModel?: ReturnType<typeof vi.fn>;
    };
    expect(editorEl).not.toBeNull();
    expect(editorEl.getAttribute('layout')).toBe('stackpanel');
    expect(editorEl.getAttribute('suppress-download')).toBe('true');
    expect(editorEl.getAttribute('save-button-label')).toBe(t('backoffice.meshEditor.saveToApp'));
    expect(document.getElementById('mesh-editor-styles')).not.toBeNull();

    editorEl.openModel = vi.fn().mockResolvedValue(undefined);
    editorEl.dispatchEvent(new CustomEvent('editor-ready'));
    await flushPromises();

    expect(editorEl.openModel).not.toHaveBeenCalled();

    const savedBlob = new Blob([new Uint8Array([0x67, 0x6c, 0x54, 0x46])], {
      type: 'model/gltf-binary',
    });
    editorEl.dispatchEvent(
      new CustomEvent('model-saved', {
        detail: { blob: savedBlob, filename: 'hall_edited' },
      }),
    );
    await flushPromises();

    expect(onSave).toHaveBeenCalledTimes(1);
    const savedFile = onSave.mock.calls[0][0] as File;
    expect(savedFile).toBeInstanceOf(File);
    expect(savedFile.name).toBe('hall_edited.glb');
    expect(savedFile.type).toBe('model/gltf-binary');
    expect(document.getElementById('mesh-editor-styles')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('fetches remote asset URL in edit mode and passes a typed .glb File to openModel', async () => {
    const glbBytes = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 0x02, 0x00, 0x00, 0x00]);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(glbBytes, {
        status: 200,
        headers: { 'content-type': 'model/gltf-binary' },
      }),
    );

    const handle = openMeshEditorOverlay({
      contextKind: 'sculpture',
      mode: 'edit',
      entityName: 'Marble Torso',
      sourceUrl: '/api/assets/abc-123/file',
      t,
      onSave: vi.fn().mockResolvedValue(undefined),
      loadMeshEditor: async () => {},
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    await flushPromises();

    const editorEl = handle.dialog.querySelector('mesh-editor') as HTMLElement & {
      openModel?: ReturnType<typeof vi.fn>;
    };
    editorEl.openModel = vi.fn().mockResolvedValue(undefined);
    editorEl.dispatchEvent(new CustomEvent('editor-ready'));
    await flushPromises();

    expect(fetchMock).toHaveBeenCalledWith('/api/assets/abc-123/file', {
      credentials: 'same-origin',
    });
    expect(editorEl.openModel).toHaveBeenCalledTimes(1);
    const loadedFile = editorEl.openModel.mock.calls[0][0] as File;
    expect(loadedFile).toBeInstanceOf(File);
    expect(loadedFile.name).toBe('marble-torso.glb');

    handle.close();
  });

  it('loads a staged local File directly without fetching in edit mode', async () => {
    const stagedFile = new File(['glb-bytes'], 'custom-bench.glb', { type: 'model/gltf-binary' });
    const fetchMock = vi.fn();

    const handle = openMeshEditorOverlay({
      contextKind: 'decoration',
      mode: 'edit',
      entityName: 'Bench',
      sourceFile: stagedFile,
      sourceUrl: '/api/assets/should-not-fetch/file',
      t,
      onSave: vi.fn().mockResolvedValue(undefined),
      loadMeshEditor: async () => {},
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    await flushPromises();

    const editorEl = handle.dialog.querySelector('mesh-editor') as HTMLElement & {
      openModel?: ReturnType<typeof vi.fn>;
    };
    editorEl.openModel = vi.fn().mockResolvedValue(undefined);
    editorEl.dispatchEvent(new CustomEvent('editor-ready'));
    await flushPromises();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(editorEl.openModel).toHaveBeenCalledWith(stagedFile, 'custom-bench.glb');

    const backBtn = handle.dialog.querySelector<HTMLButtonElement>('[data-mesh-editor-back]')!;
    backBtn.click();
    expect(document.body.contains(handle.dialog)).toBe(false);
  });

  it('keeps overlay open if onSave rejects so user edits are not lost', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('Upload failed'));

    const handle = openMeshEditorOverlay({
      contextKind: 'decoration',
      mode: 'create',
      t,
      onSave,
      loadMeshEditor: async () => {},
    });

    await flushPromises();

    const editorEl = handle.dialog.querySelector('mesh-editor')!;
    editorEl.dispatchEvent(
      new CustomEvent('model-saved', {
        detail: { blob: new Blob(['glb']), filename: 'chair.glb' },
      }),
    );
    await flushPromises();

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(document.body.contains(handle.dialog)).toBe(true);

    handle.close();
  });
});
