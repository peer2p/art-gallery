import type { ExhibitionThemeConfig } from '@art-gallery/shared';
import { describe, expect, it } from 'vitest';
import { applyExhibitionTheme } from './dialogUtils.js';

function createMockElement() {
  const props = new Map<string, string>();
  return {
    props,
    element: {
      style: {
        setProperty(name: string, value: string) {
          props.set(name, value);
        },
        removeProperty(name: string) {
          props.delete(name);
          return '';
        },
      },
    } as unknown as HTMLElement,
  };
}

describe('applyExhibitionTheme', () => {
  it('applies surface, button background, and button text CSS variables', () => {
    const { element, props } = createMockElement();
    const theme: ExhibitionThemeConfig = {
      primaryColor: '#111111',
      accentColor: '#b45309',
      backgroundColor: '#faf9f6',
      surfaceColor: '#1e293b',
      textColor: '#f8fafc',
      buttonColor: '#334155',
      buttonTextColor: '#ffffff',
      fontFamilyHeading: 'Georgia, serif',
      fontFamilyBody: 'system-ui, sans-serif',
      fontStylesheetUrl: null,
      borderRadiusPx: 8,
      logoAssetId: null,
      customCss: '',
    };

    applyExhibitionTheme(element, theme);

    expect(props.get('--ag-surface')).toBe('#1e293b');
    expect(props.get('--ag-btn-bg')).toBe('#334155');
    expect(props.get('--ag-btn-text')).toBe('#ffffff');
  });

  it('removes button CSS variables when legacy theme omits button colors', () => {
    const { element, props } = createMockElement();
    props.set('--ag-btn-bg', '#334155');
    props.set('--ag-btn-text', '#ffffff');

    const legacyTheme = {
      primaryColor: '#111111',
      accentColor: '#b45309',
      backgroundColor: '#faf9f6',
      surfaceColor: '#ffffff',
      textColor: '#18181b',
      fontFamilyHeading: 'Georgia, serif',
      fontFamilyBody: 'system-ui, sans-serif',
      borderRadiusPx: 8,
      customCss: '',
    } as ExhibitionThemeConfig;

    applyExhibitionTheme(element, legacyTheme);

    expect(props.has('--ag-btn-bg')).toBe(false);
    expect(props.has('--ag-btn-text')).toBe(false);
  });
});
