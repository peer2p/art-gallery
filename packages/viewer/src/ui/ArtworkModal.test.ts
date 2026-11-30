// @vitest-environment jsdom
import { createTranslator, type ExhibitionThemeConfig } from '@art-gallery/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { ArtworkModal } from './ArtworkModal.js';

describe('ArtworkModal theming', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('applies exhibition theme CSS variables to both modal dialogs on document.body', () => {
    const theme: ExhibitionThemeConfig = {
      primaryColor: '#2563eb',
      accentColor: '#d97706',
      backgroundColor: '#111827',
      surfaceColor: '#1f2937',
      textColor: '#f9fafb',
      buttonColor: '#374151',
      buttonTextColor: '#e5e7eb',
      fontFamilyHeading: 'Georgia, serif',
      fontFamilyBody: 'system-ui, sans-serif',
      fontStylesheetUrl: null,
      borderRadiusPx: 12,
      logoAssetId: null,
      customCss: '',
    };

    new ArtworkModal('', 'en', createTranslator('en'), theme);

    const dialog = document.body.querySelector('dialog.ag-dialog') as HTMLDialogElement | null;
    const iframeDialog = document.body.querySelector('dialog.ag-iframe-dialog') as HTMLDialogElement | null;

    expect(dialog).not.toBeNull();
    expect(iframeDialog).not.toBeNull();
    expect(dialog?.style.getPropertyValue('--ag-primary')).toBe('#2563eb');
    expect(dialog?.style.getPropertyValue('--ag-surface')).toBe('#1f2937');
    expect(dialog?.style.getPropertyValue('--ag-btn-bg')).toBe('#374151');
    expect(dialog?.style.getPropertyValue('--ag-btn-text')).toBe('#e5e7eb');
    expect(iframeDialog?.style.getPropertyValue('--ag-surface')).toBe('#1f2937');
    expect(iframeDialog?.style.getPropertyValue('--ag-btn-bg')).toBe('#374151');
  });
});
