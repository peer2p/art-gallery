// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  createEmptyInstanceTransferCounts,
  createTranslator,
  INSTANCE_EXPORT_FORMAT_VERSION,
  type InstanceImportResponse,
  type InstanceInspectResponse,
} from '@art-gallery/shared';
import { bindInstanceTransferCard, renderInstanceTransferCard } from './instanceTransferSection.js';

describe('instanceTransferSection', () => {
  it('triggers ZIP export download with operational flag', async () => {
    const t = createTranslator('en');
    const container = document.createElement('div');
    container.innerHTML = renderInstanceTransferCard(t);

    const blob = new Blob(['zip-bytes'], { type: 'application/zip' });
    const downloadInstanceExport = vi.fn().mockResolvedValue({
      blob,
      filename: 'art-gallery-instance-2026-12-06-000000.zip',
    });
    const triggerDownload = vi.fn();

    bindInstanceTransferCard(container, t, 'en', undefined, {
      downloadInstanceExport,
      inspectInstanceImport: vi.fn(),
      importInstanceArchive: vi.fn(),
      triggerDownload,
    });

    const opCheckbox = container.querySelector<HTMLInputElement>('[data-instance-export-operational]')!;
    opCheckbox.checked = true;

    const exportBtn = container.querySelector<HTMLButtonElement>('[data-instance-export-btn]')!;
    exportBtn.click();

    await vi.waitFor(() => {
      expect(downloadInstanceExport).toHaveBeenCalledWith(true);
      expect(triggerDownload).toHaveBeenCalledWith(blob, 'art-gallery-instance-2026-12-06-000000.zip');
    });
  });

  it('inspects selected archive, requires confirmation, and runs import', async () => {
    const t = createTranslator('de');
    const container = document.createElement('div');
    container.innerHTML = renderInstanceTransferCard(t);

    const inspection: InstanceInspectResponse = {
      manifest: {
        formatVersion: INSTANCE_EXPORT_FORMAT_VERSION,
        app: 'art-gallery',
        exportedAt: '2026-12-06T00:00:00.000Z',
        sourcePublicUrl: 'https://internal.gallery.local',
        includeOperational: false,
        counts: {
          ...createEmptyInstanceTransferCounts(),
          exhibitions: 2,
          galleries: 1,
          artists: 3,
          artworks: 8,
          assets: 10,
        },
        fileCount: 15,
        missingFiles: [],
      },
      archiveFileCount: 15,
      missingAssetFiles: [],
      warnings: [],
    };

    const importResult: InstanceImportResponse = {
      imported: true,
      counts: inspection.manifest.counts,
      filesRestored: 15,
      missingFiles: [],
      warnings: [],
    };

    const inspectInstanceImport = vi.fn().mockResolvedValue(inspection);
    const importInstanceArchive = vi.fn().mockResolvedValue(importResult);
    const onImported = vi.fn();

    bindInstanceTransferCard(container, t, 'de', onImported, {
      downloadInstanceExport: vi.fn(),
      inspectInstanceImport,
      importInstanceArchive,
      triggerDownload: vi.fn(),
    });

    const fileInput = container.querySelector<HTMLInputElement>('[data-instance-import-file]')!;
    const zipFile = new File(['PK'], 'instance.zip', { type: 'application/zip' });
    Object.defineProperty(fileInput, 'files', { value: [zipFile], configurable: true });
    fileInput.dispatchEvent(new Event('change'));

    await vi.waitFor(() => {
      expect(inspectInstanceImport).toHaveBeenCalledWith(zipFile);
      expect(container.querySelector('[data-instance-import-preview]')?.textContent).toContain(
        'https://internal.gallery.local',
      );
    });

    const importBtn = container.querySelector<HTMLButtonElement>('[data-instance-import-btn]')!;
    expect(importBtn.disabled).toBe(true);

    const confirmCheckbox = container.querySelector<HTMLInputElement>('[data-instance-import-confirm]')!;
    confirmCheckbox.checked = true;
    confirmCheckbox.dispatchEvent(new Event('change'));
    expect(importBtn.disabled).toBe(false);

    importBtn.click();

    await vi.waitFor(() => {
      expect(importInstanceArchive).toHaveBeenCalledWith(zipFile, { importOperational: false });
      expect(onImported).toHaveBeenCalledWith(importResult);
    });
  });
});
