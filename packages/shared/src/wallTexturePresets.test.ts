import { describe, expect, it } from 'vitest';
import {
  findWallTexturePresetItem,
  formatWallTextureFilenameToLabel,
  isSupportedWallTextureFilename,
  wallPresetSchema,
} from './index.js';

describe('@art-gallery/shared wallTexturePresets', () => {
  it('accepts supported wall texture image extensions and rejects non-image files', () => {
    expect(isSupportedWallTextureFilename('plaster_matte.webp')).toBe(true);
    expect(isSupportedWallTextureFilename('raw_concrete.jpg')).toBe(true);
    expect(isSupportedWallTextureFilename('travertine.JPEG')).toBe(true);
    expect(isSupportedWallTextureFilename('linen_wall.png')).toBe(true);
    expect(isSupportedWallTextureFilename('dome.glb')).toBe(false);
    expect(isSupportedWallTextureFilename('README.md')).toBe(false);
  });

  it('formats filenames into clean natural-language display labels', () => {
    expect(formatWallTextureFilenameToLabel('plaster_matte.webp')).toBe('Plaster Matte');
    expect(formatWallTextureFilenameToLabel('board-formed-concrete.jpg')).toBe('Board Formed Concrete');
    expect(formatWallTextureFilenameToLabel('venetianPlasterWarm.png')).toBe('Venetian Plaster Warm');
  });

  it('matches both exact filenames and legacy extensionless stems', () => {
    const presets = [
      { id: 'plaster_matte.webp', filename: 'plaster_matte.webp', label: 'Plaster Matte' },
      { id: 'raw_concrete.webp', filename: 'raw_concrete.webp', label: 'Raw Concrete' },
    ];
    expect(findWallTexturePresetItem('raw_concrete.webp', presets)?.id).toBe('raw_concrete.webp');
    expect(findWallTexturePresetItem('raw_concrete', presets)?.id).toBe('raw_concrete.webp');
    expect(findWallTexturePresetItem('custom', presets)).toBeUndefined();
    expect(findWallTexturePresetItem(null, presets)).toBeUndefined();
  });

  it('accepts arbitrary drop-in wall texture preset filenames in wallPresetSchema', () => {
    expect(wallPresetSchema.parse('custom')).toBe('custom');
    expect(wallPresetSchema.parse('raw_concrete')).toBe('raw_concrete');
    expect(wallPresetSchema.parse('travertine_honed.webp')).toBe('travertine_honed.webp');
    expect(() => wallPresetSchema.parse('   ')).toThrow();
  });
});
