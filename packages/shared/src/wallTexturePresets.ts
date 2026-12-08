export interface WallTexturePresetItem {
  /** Exact filename inside assets/wall-textures/ (used as the stored wallPreset identifier) */
  id: string;
  filename: string;
  /** Natural-language label derived dynamically from the filename */
  label: string;
}

export const WALL_TEXTURE_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

/**
 * Returns true if the given filename has a supported wall texture image extension.
 */
export function isSupportedWallTextureFilename(filename: string): boolean {
  const lower = filename.trim().toLowerCase();
  for (const ext of WALL_TEXTURE_IMAGE_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

/**
 * Transforms a wall texture filename (camelCase, PascalCase, snake_case, kebab-case, or spaced)
 * into a clean natural-language display label without requiring hardcoded translation maps.
 * Examples:
 * - "plaster_matte.webp" -> "Plaster Matte"
 * - "raw_concrete.jpg" -> "Raw Concrete"
 * - "venetianPlasterWarm.png" -> "Venetian Plaster Warm"
 */
export function formatWallTextureFilenameToLabel(filename: string): string {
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
 * Resolves a stored wallPreset identifier (either a full filename like "raw_concrete.webp"
 * or a legacy stem like "raw_concrete") to a matching preset item from the discovered list.
 */
export function findWallTexturePresetItem(
  wallPreset: string | null | undefined,
  presets: readonly WallTexturePresetItem[],
): WallTexturePresetItem | undefined {
  if (!wallPreset || wallPreset === 'custom') return undefined;
  const exact = presets.find((item) => item.id === wallPreset);
  if (exact) return exact;
  const normalizedStem = wallPreset.replace(/\.[^.]+$/, '').toLowerCase();
  return presets.find((item) => item.filename.replace(/\.[^.]+$/, '').toLowerCase() === normalizedStem);
}
