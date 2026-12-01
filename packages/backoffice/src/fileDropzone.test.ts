// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '@art-gallery/shared';
import { bindFileDropzones, renderFileDropzone } from './fileDropzone.js';

describe('fileDropzone', () => {
  const t = createTranslator('en');

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('renders a WYSIWYG logo preview thumbnail and opens a lightbox preview dialog on click', () => {
    const wrap = document.createElement('div');
    wrap.innerHTML = renderFileDropzone({
      name: 'logoFile',
      accept: 'image/*',
      currentImageUrl: '/api/assets/logo-1/file',
      currentLabel: 'Meridian Gallery',
      previewVariant: 'logo',
      t,
    });
    document.body.appendChild(wrap);
    const cleanup = bindFileDropzones(wrap, t);

    const thumb = wrap.querySelector<HTMLImageElement>('[data-dropzone-thumb]');
    expect(thumb?.classList.contains('bo-dropzone-thumb--logo')).toBe(true);
    expect(thumb?.getAttribute('src')).toBe('/api/assets/logo-1/file');

    const previewBtn = wrap.querySelector<HTMLButtonElement>('[data-dropzone-preview-open]')!;
    previewBtn.click();

    const dialog = document.querySelector<HTMLDialogElement>('dialog.bo-image-preview-dialog');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('closedby')).toBe('any');
    expect(dialog?.querySelector('img')?.getAttribute('src')).toBe('/api/assets/logo-1/file');

    cleanup();
  });

  it('updates thumbnail preview when an image file is selected and revokes object URLs on cleanup', () => {
    const createObjUrl = vi.fn().mockReturnValue('blob:mock-preview');
    const revokeObjUrl = vi.fn();
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    Object.defineProperty(URL, 'createObjectURL', { value: createObjUrl, configurable: true, writable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjUrl, configurable: true, writable: true });

    try {
      const wrap = document.createElement('div');
      wrap.innerHTML = renderFileDropzone({
        name: 'textureFile',
        accept: 'image/*',
        required: true,
        t,
      });
      document.body.appendChild(wrap);
      const cleanup = bindFileDropzones(wrap, t);

      const input = wrap.querySelector<HTMLInputElement>('input[name="textureFile"]')!;
      const file = new File(['abc'], 'marble.png', { type: 'image/png' });
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      input.dispatchEvent(new Event('change', { bubbles: true }));

      expect(createObjUrl).toHaveBeenCalledWith(file);
      const previewWrap = wrap.querySelector<HTMLElement>('[data-dropzone-preview]')!;
      expect(previewWrap.hidden).toBe(false);
      expect(wrap.querySelector<HTMLImageElement>('[data-dropzone-thumb]')?.getAttribute('src')).toBe(
        'blob:mock-preview',
      );
      expect(wrap.querySelector<HTMLElement>('[data-dropzone-meta]')?.textContent).toContain('marble.png');

      cleanup();
      expect(revokeObjUrl).toHaveBeenCalledWith('blob:mock-preview');
    } finally {
      Object.defineProperty(URL, 'createObjectURL', { value: originalCreate, configurable: true, writable: true });
      Object.defineProperty(URL, 'revokeObjectURL', { value: originalRevoke, configurable: true, writable: true });
    }
  });
});
