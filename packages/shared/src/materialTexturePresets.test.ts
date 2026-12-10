import { describe, expect, it } from 'vitest';
import {
  extractMaterialTexturePresetId,
  findMaterialTexturePresetItem,
  formatMaterialTextureFilenameToLabel,
  isMaterialTexturePresetRef,
  isSupportedMaterialTextureFilename,
  materialConfigSchema,
  materialTexturePresetRefSchema,
  toMaterialTexturePresetRef,
} from './index.js';

describe('@art-gallery/shared materialTexturePresets', () => {
  it('accepts supported material texture image extensions and rejects non-image files', () => {
    expect(isSupportedMaterialTextureFilename('carrara_marble.webp')).toBe(true);
    expect(isSupportedMaterialTextureFilename('brushed_brass.jpg')).toBe(true);
    expect(isSupportedMaterialTextureFilename('walnut_wood.JPEG')).toBe(true);
    expect(isSupportedMaterialTextureFilename('frosted_glass.png')).toBe(true);
    expect(isSupportedMaterialTextureFilename('material.glb')).toBe(false);
    expect(isSupportedMaterialTextureFilename('README.md')).toBe(false);
  });

  it('formats filenames into clean natural-language display labels', () => {
    expect(formatMaterialTextureFilenameToLabel('carrara_marble.webp')).toBe('Carrara Marble');
    expect(formatMaterialTextureFilenameToLabel('brushed-stainless-steel.jpg')).toBe('Brushed Stainless Steel');
    expect(formatMaterialTextureFilenameToLabel('flutedReededGlass.png')).toBe('Fluted Reeded Glass');
  });

  it('encodes, detects, and extracts material texture preset references', () => {
    const ref = toMaterialTexturePresetRef('carrara_marble.webp');
    expect(ref).toBe('preset:carrara_marble.webp');
    expect(toMaterialTexturePresetRef(ref)).toBe('preset:carrara_marble.webp');
    expect(isMaterialTexturePresetRef(ref)).toBe(true);
    expect(isMaterialTexturePresetRef('11111111-1111-4111-8111-111111111111')).toBe(false);
    expect(isMaterialTexturePresetRef('preset:')).toBe(false);
    expect(isMaterialTexturePresetRef(null)).toBe(false);
    expect(extractMaterialTexturePresetId(ref)).toBe('carrara_marble.webp');
    expect(extractMaterialTexturePresetId('11111111-1111-4111-8111-111111111111')).toBeNull();
  });

  it('matches preset references, exact filenames, and extensionless stems', () => {
    const presets = [
      { id: 'carrara_marble.webp', filename: 'carrara_marble.webp', label: 'Carrara Marble' },
      { id: 'brushed_brass.webp', filename: 'brushed_brass.webp', label: 'Brushed Brass' },
    ];
    expect(findMaterialTexturePresetItem('preset:carrara_marble.webp', presets)?.id).toBe('carrara_marble.webp');
    expect(findMaterialTexturePresetItem('brushed_brass.webp', presets)?.id).toBe('brushed_brass.webp');
    expect(findMaterialTexturePresetItem('brushed_brass', presets)?.id).toBe('brushed_brass.webp');
    expect(findMaterialTexturePresetItem('missing.webp', presets)).toBeUndefined();
    expect(findMaterialTexturePresetItem(null, presets)).toBeUndefined();
  });

  it('validates material preset refs and UUIDs in materialConfigSchema', () => {
    expect(materialTexturePresetRefSchema.parse('preset:carrara_marble.webp')).toBe('preset:carrara_marble.webp');
    expect(() => materialTexturePresetRefSchema.parse('preset:../secret.webp')).toThrow();
    expect(() => materialTexturePresetRefSchema.parse('preset:.hidden.webp')).toThrow();
    expect(() => materialTexturePresetRefSchema.parse('preset:sub/dir.webp')).toThrow();

    const parsed = materialConfigSchema.parse({
      albedoColor: '#ffffff',
      albedoTextureAssetId: 'preset:carrara_marble.webp',
      bumpTextureAssetId: 'preset:fluted_reeded_glass.webp',
      normalTextureAssetId: '11111111-1111-4111-8111-111111111111',
    });
    expect(parsed.albedoTextureAssetId).toBe('preset:carrara_marble.webp');
    expect(parsed.bumpTextureAssetId).toBe('preset:fluted_reeded_glass.webp');
    expect(parsed.normalTextureAssetId).toBe('11111111-1111-4111-8111-111111111111');
  });
});
