import { describe, expect, it } from 'vitest';
import {
  findFloorTexturePresetItem,
  floorPresetSchema,
  formatFloorTextureFilenameToLabel,
  isSupportedFloorTextureFilename,
} from './index.js';

describe('@art-gallery/shared floorTexturePresets', () => {
  it('accepts supported floor texture image extensions and rejects non-image files', () => {
    expect(isSupportedFloorTextureFilename('charcoal_tiles.webp')).toBe(true);
    expect(isSupportedFloorTextureFilename('warm_oak.jpg')).toBe(true);
    expect(isSupportedFloorTextureFilename('terrazzo_dark.JPEG')).toBe(true);
    expect(isSupportedFloorTextureFilename('white_resin.png')).toBe(true);
    expect(isSupportedFloorTextureFilename('floor.glb')).toBe(false);
    expect(isSupportedFloorTextureFilename('README.md')).toBe(false);
  });

  it('formats filenames into clean natural-language display labels', () => {
    expect(formatFloorTextureFilenameToLabel('charcoal_tiles.webp')).toBe('Charcoal Tiles');
    expect(formatFloorTextureFilenameToLabel('bleached-oak-runners.jpg')).toBe('Bleached Oak Runners');
    expect(formatFloorTextureFilenameToLabel('herringboneParquetOak.png')).toBe('Herringbone Parquet Oak');
  });

  it('matches both exact filenames and legacy extensionless stems', () => {
    const presets = [
      { id: 'charcoal_tiles.webp', filename: 'charcoal_tiles.webp', label: 'Charcoal Tiles' },
      { id: 'warm_oak.webp', filename: 'warm_oak.webp', label: 'Warm Oak' },
    ];
    expect(findFloorTexturePresetItem('warm_oak.webp', presets)?.id).toBe('warm_oak.webp');
    expect(findFloorTexturePresetItem('warm_oak', presets)?.id).toBe('warm_oak.webp');
    expect(findFloorTexturePresetItem('custom', presets)).toBeUndefined();
    expect(findFloorTexturePresetItem(null, presets)).toBeUndefined();
  });

  it('accepts arbitrary drop-in floor texture preset filenames in floorPresetSchema', () => {
    expect(floorPresetSchema.parse('custom')).toBe('custom');
    expect(floorPresetSchema.parse('charcoal_tiles')).toBe('charcoal_tiles');
    expect(floorPresetSchema.parse('custom_marble_floor.webp')).toBe('custom_marble_floor.webp');
    expect(() => floorPresetSchema.parse('   ')).toThrow();
  });
});
