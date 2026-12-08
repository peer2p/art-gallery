export interface FloorTexturePresetItem {
  /** Exact filename inside assets/floor-textures/ (used as the stored floorPreset identifier) */
  id: string;
  filename: string;
  /** Natural-language label derived dynamically from the filename */
  label: string;
}

export const FLOOR_TEXTURE_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

/**
 * Returns true if the given filename has a supported floor texture image extension.
 */
export function isSupportedFloorTextureFilename(filename: string): boolean {
  const lower = filename.trim().toLowerCase();
  for (const ext of FLOOR_TEXTURE_IMAGE_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

/**
 * Transforms a floor texture filename (camelCase, PascalCase, snake_case, kebab-case, or spaced)
 * into a clean natural-language display label without requiring hardcoded translation maps.
 * Examples:
 * - "charcoal_tiles.webp" -> "Charcoal Tiles"
 * - "herringbone_parquet.jpg" -> "Herringbone Parquet"
 * - "bleachedOakRunners.png" -> "Bleached Oak Runners"
 */
export function formatFloorTextureFilenameToLabel(filename: string): string {
  const stem = filename.replace(/\.[^.]+$/, '');
  const spaced = stem
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!spaced) return filename;
  return spaced
    .split(' ')
    .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1) : ''))
    .join(' ');
}

/**
 * Resolves a stored floorPreset identifier (either a full filename like "charcoal_tiles.webp"
 * or a legacy stem like "charcoal_tiles") to a matching preset item from the discovered list.
 */
export function findFloorTexturePresetItem(
  floorPreset: string | null | undefined,
  presets: readonly FloorTexturePresetItem[],
): FloorTexturePresetItem | undefined {
  if (!floorPreset || floorPreset === 'custom') return undefined;
  const exact = presets.find((item) => item.id === floorPreset);
  if (exact) return exact;
  const normalizedStem = floorPreset.replace(/\.[^.]+$/, '').toLowerCase();
  return presets.find((item) => item.filename.replace(/\.[^.]+$/, '').toLowerCase() === normalizedStem);
}
