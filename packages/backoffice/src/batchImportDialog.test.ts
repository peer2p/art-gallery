// @vitest-environment jsdom
import { createTranslator } from '@art-gallery/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  buildBatchArtworkPayload,
  deriveBatchTitleAndSlug,
  openBatchImportDialog,
  resolveBatchItemDimensions,
} from './batchImportDialog.js';

const t = createTranslator('en');

describe('batchImportDialog', () => {
  it('derives title without extension and valid slug', () => {
    expect(deriveBatchTitleAndSlug('Sonnenblumen am Meer.JPG')).toEqual({
      title: 'Sonnenblumen am Meer',
      slug: 'sonnenblumen-am-meer',
    });
    expect(deriveBatchTitleAndSlug('Bronze_Bust_01.glb')).toEqual({
      title: 'Bronze_Bust_01',
      slug: 'bronze-bust-01',
    });
  });

  it('applies frame only to paintings, pedestal only to sculptures, and leaves description empty', () => {
    const paintingPayload = buildBatchArtworkPayload({
      artistId: 'artist-1',
      title: 'Sunset',
      slug: 'sunset',
      kind: 'painting',
      medium: 'Oil on Canvas',
      widthCm: 100,
      heightCm: 75,
      primaryAssetId: 'asset-1',
      defaultFrameId: 'frame-1',
      defaultPedestalId: 'pedestal-1',
    });
    expect(paintingPayload.defaultFrameId).toBe('frame-1');
    expect(paintingPayload.defaultPedestalId).toBeNull();
    expect(paintingPayload.medium).toBe('Oil on Canvas');
    expect(paintingPayload.description).toBe('');

    const sculpturePayload = buildBatchArtworkPayload({
      artistId: 'artist-1',
      title: 'Bust',
      slug: 'bust',
      kind: 'sculpture',
      medium: '   ',
      widthCm: 100,
      heightCm: 80,
      primaryAssetId: 'asset-2',
      defaultFrameId: 'frame-1',
      defaultPedestalId: 'pedestal-1',
    });
    expect(sculpturePayload.defaultFrameId).toBeNull();
    expect(sculpturePayload.defaultPedestalId).toBe('pedestal-1');
    expect(sculpturePayload.medium).toBeNull();
    expect(sculpturePayload.description).toBe('');
  });

  it('resolves dimensions using image aspect ratio for paintings and default height for sculptures', () => {
    expect(
      resolveBatchItemDimensions({ kind: 'painting', naturalDimensions: { width: 1600, height: 1200 } }, 100),
    ).toEqual({ widthCm: 100, heightCm: 75 });

    expect(
      resolveBatchItemDimensions({ kind: 'sculpture', naturalDimensions: null }, 120),
    ).toEqual({ widthCm: 120, heightCm: 80 });
  });

  it('imports mixed image and 3D files in batch with frame/pedestal assignment and aspect ratio height', async () => {
    const uploadedCalls: Array<{ name: string; kind?: string; optimization?: unknown }> = [];
    const createdPayloads: Array<Record<string, unknown>> = [];
    const onImported = vi.fn();

    const dialog = openBatchImportDialog({
      artists: [{ id: 'artist-1', name: 'Clara Monet' }],
      frames: [{ id: 'frame-gold', name: 'Gold Frame' }],
      pedestals: [{ id: 'ped-marble', name: 'Marble Pedestal' }],
      initialArtistId: 'artist-1',
      t,
      onImported,
      readDimensions: async (file) => (file.name.endsWith('.jpg') ? { width: 2000, height: 1500 } : null),
      uploadAsset: async (file, kind, _name, optimization) => {
        uploadedCalls.push({ name: file.name, kind, optimization });
        return {
          id: `asset-${uploadedCalls.length}`,
          url: `/api/assets/asset-${uploadedCalls.length}/file`,
        };
      },
      createArtwork: async (payload) => {
        createdPayloads.push(payload);
        return { id: `art-${createdPayloads.length}`, ...payload };
      },
    });

    const mediumInput = dialog.querySelector<HTMLInputElement>('input[name="medium"]')!;
    const yearInput = dialog.querySelector<HTMLInputElement>('input[name="year"]')!;
    const saleStatusSelect = dialog.querySelector<HTMLSelectElement>('select[name="saleStatus"]')!;
    const frameSelect = dialog.querySelector<HTMLSelectElement>('select[name="defaultFrameId"]')!;
    const pedestalSelect = dialog.querySelector<HTMLSelectElement>('select[name="defaultPedestalId"]')!;
    mediumInput.value = 'Oil on Canvas';
    yearInput.value = '2023–2025';
    saleStatusSelect.value = 'for_sale';
    frameSelect.value = 'frame-gold';
    pedestalSelect.value = 'ped-marble';

    const fileInput = dialog.querySelector<HTMLInputElement>('[data-batch-file-input]')!;
    const imgFile = new File(['img-bytes'], 'Water Lilies.jpg', { type: 'image/jpeg' });
    const glbFile = new File(['glb-bytes'], 'Marble Torso.glb', { type: 'model/gltf-binary' });
    Object.defineProperty(fileInput, 'files', { value: [imgFile, glbFile], configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    await Promise.resolve();
    await Promise.resolve();

    const startBtn = dialog.querySelector<HTMLButtonElement>('[data-batch-start]')!;
    expect(startBtn.disabled).toBe(false);

    startBtn.click();
    await vi.waitFor(() => {
      expect(createdPayloads).toHaveLength(2);
    });

    expect(uploadedCalls[0]).toEqual({
      name: 'Water Lilies.jpg',
      kind: 'image',
      optimization: { format: 'webp', maxDim: 2048, quality: 90 },
    });
    expect(uploadedCalls[1]).toEqual({
      name: 'Marble Torso.glb',
      kind: 'model_gltf',
      optimization: undefined,
    });

    expect(createdPayloads[0]).toMatchObject({
      artistId: 'artist-1',
      title: 'Water Lilies',
      slug: 'water-lilies',
      kind: 'painting',
      year: '2023–2025',
      medium: 'Oil on Canvas',
      saleStatus: 'for_sale',
      description: '',
      widthCm: 100,
      heightCm: 75,
      defaultFrameId: 'frame-gold',
      defaultPedestalId: null,
    });

    expect(createdPayloads[1]).toMatchObject({
      artistId: 'artist-1',
      title: 'Marble Torso',
      slug: 'marble-torso',
      kind: 'sculpture',
      year: '2023–2025',
      medium: 'Oil on Canvas',
      saleStatus: 'for_sale',
      description: '',
      widthCm: 100,
      heightCm: 80,
      defaultFrameId: null,
      defaultPedestalId: 'ped-marble',
    });

    expect(onImported).toHaveBeenCalled();
    dialog.remove();
  });
});
