// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  bindArtworkAspectRatio,
  bindImageOptimizationControls,
  classifyArtworkFile,
  computeHeightFromAspectRatio,
  extractImageOptimizationFromFormData,
} from './artworkSizing.js';

describe('artworkSizing', () => {
  it('classifies 3D files as sculptures, video files as videos, and image files as paintings', () => {
    expect(classifyArtworkFile({ name: 'bronze-bust.glb', type: 'model/gltf-binary' })).toBe('sculpture');
    expect(classifyArtworkFile({ name: 'statue.GLTF', type: '' })).toBe('sculpture');
    expect(classifyArtworkFile({ name: 'installation.mp4', type: 'video/mp4' })).toBe('video');
    expect(classifyArtworkFile({ name: 'loop.WEBM', type: '' })).toBe('video');
    expect(classifyArtworkFile({ name: 'clip.mov', type: 'video/quicktime' })).toBe('video');
    expect(classifyArtworkFile({ name: 'sunset.jpg', type: 'image/jpeg' })).toBe('painting');
    expect(classifyArtworkFile({ name: 'portrait.webp', type: 'image/webp' })).toBe('painting');
  });

  it('computes height from width and image aspect ratio rounded to 0.1 cm', () => {
    expect(computeHeightFromAspectRatio(100, 2000, 1500)).toBe(75);
    expect(computeHeightFromAspectRatio(100, 1500, 2000)).toBe(133.3);
    expect(computeHeightFromAspectRatio(120, 1000, 1000)).toBe(120);
    expect(computeHeightFromAspectRatio(0, 1000, 1000)).toBeNull();
    expect(computeHeightFromAspectRatio(100, 0, 1000)).toBeNull();
  });

  it('extracts image optimization options from FormData with sensible defaults', () => {
    const fd = new FormData();
    fd.set('imageFormat', 'webp');
    fd.set('imageMaxDim', '4096');
    fd.set('imageQuality', '88');
    expect(extractImageOptimizationFromFormData(fd)).toEqual({
      format: 'webp',
      maxDim: 4096,
      quality: 88,
    });

    const fdOriginal = new FormData();
    fdOriginal.set('imageFormat', 'original');
    fdOriginal.set('imageMaxDim', '0');
    fdOriginal.set('imageQuality', '90');
    expect(extractImageOptimizationFromFormData(fdOriginal)).toEqual({
      format: 'original',
      maxDim: null,
      quality: 90,
    });
  });

  it('dynamically updates height when image is selected and width changes while aspect ratio is locked', async () => {
    const form = document.createElement('form');
    form.innerHTML = `
      <select name="kind">
        <option value="painting" selected>Painting</option>
        <option value="sculpture">Sculpture</option>
        <option value="video">Video</option>
      </select>
      <input name="widthCm" type="number" value="100" />
      <input name="heightCm" type="number" value="80" />
      <input name="keepAspectRatio" type="checkbox" checked />
      <input name="assetFile" type="file" />
    `;

    bindArtworkAspectRatio(form, {
      readDimensions: async () => ({ width: 2000, height: 1000 }),
    });

    const fileInput = form.querySelector<HTMLInputElement>('input[name="assetFile"]')!;
    const widthInput = form.querySelector<HTMLInputElement>('input[name="widthCm"]')!;
    const heightInput = form.querySelector<HTMLInputElement>('input[name="heightCm"]')!;
    const keepRatio = form.querySelector<HTMLInputElement>('input[name="keepAspectRatio"]')!;
    const kindSelect = form.querySelector<HTMLSelectElement>('select[name="kind"]')!;

    const imageFile = new File(['img'], 'landscape.jpg', { type: 'image/jpeg' });
    Object.defineProperty(fileInput, 'files', { value: [imageFile], configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    await Promise.resolve();

    expect(kindSelect.value).toBe('painting');
    expect(heightInput.value).toBe('50');

    // Updating width recalculates height while checkbox is checked
    widthInput.value = '160';
    widthInput.dispatchEvent(new Event('input'));
    expect(heightInput.value).toBe('80');

    // Unchecking stops live recalculation
    keepRatio.checked = false;
    keepRatio.dispatchEvent(new Event('change'));
    widthInput.value = '200';
    widthInput.dispatchEvent(new Event('input'));
    expect(heightInput.value).toBe('80');

    // Dropping a 3D file switches kind to sculpture
    const glbFile = new File(['glb'], 'statue.glb', { type: 'model/gltf-binary' });
    Object.defineProperty(fileInput, 'files', { value: [glbFile], configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    expect(kindSelect.value).toBe('sculpture');

    // Dropping an MP4 file switches kind to video and keeps it on video
    const mp4File = new File(['mp4'], 'reel.mp4', { type: 'video/mp4' });
    Object.defineProperty(fileInput, 'files', { value: [mp4File], configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    expect(kindSelect.value).toBe('video');
  });

  it('disables max resolution and quality controls when original format is chosen', () => {
    const container = document.createElement('div');
    container.innerHTML = `
      <select name="imageFormat">
        <option value="webp" selected>WebP</option>
        <option value="original">Original</option>
      </select>
      <select name="imageMaxDim"><option value="2048" selected>2048</option></select>
      <input name="imageQuality" type="number" value="90" />
    `;
    bindImageOptimizationControls(container);

    const format = container.querySelector<HTMLSelectElement>('select[name="imageFormat"]')!;
    const maxDim = container.querySelector<HTMLSelectElement>('select[name="imageMaxDim"]')!;
    const quality = container.querySelector<HTMLInputElement>('input[name="imageQuality"]')!;

    expect(maxDim.disabled).toBe(false);
    expect(quality.disabled).toBe(false);

    format.value = 'original';
    format.dispatchEvent(new Event('change'));
    expect(maxDim.disabled).toBe(true);
    expect(quality.disabled).toBe(true);
  });
});
