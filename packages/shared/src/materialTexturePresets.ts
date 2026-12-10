export interface MaterialTexturePresetItem {
  /** Exact filename inside assets/material-textures/ */
  id: string;
  filename: string;
  /** Natural-language label derived dynamically from the filename */
  label: string;
}

export const MATERIAL_TEXTURE_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

/**
 * Prefix used inside MaterialConfig texture reference fields (albedoTextureAssetId,
 * bumpTextureAssetId, normalTextureAssetId) to distinguish a built-in material preset
 * from an uploaded custom texture asset UUID.
 */
export const MATERIAL_TEXTURE_PRESET_PREFIX = 'preset:';

/**
 * Returns true if the given filename has a supported material texture image extension.
 */
export function isSupportedMaterialTextureFilename(filename: string): boolean {
  const lower = filename.trim().toLowerCase();
  for (const ext of MATERIAL_TEXTURE_IMAGE_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

/**
 * Transforms a material texture filename (camelCase, PascalCase, snake_case, kebab-case, or spaced)
 * into a clean natural-language display label without requiring hardcoded translation maps.
 * Examples:
 * - "carrara_marble.webp" -> "Carrara Marble"
 * - "brushed-brass.jpg" -> "Brushed Brass"
 * - "flutedReededGlass.png" -> "Fluted Reeded Glass"
 */
export function formatMaterialTextureFilenameToLabel(filename: string): string {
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
 * Encodes a material texture preset filename/id into a MaterialConfig texture reference string.
 */
export function toMaterialTexturePresetRef(presetId: string): string {
  const trimmed = presetId.trim();
  if (trimmed.startsWith(MATERIAL_TEXTURE_PRESET_PREFIX)) return trimmed;
  return `${MATERIAL_TEXTURE_PRESET_PREFIX}${trimmed}`;
}

/**
 * Returns true if a MaterialConfig texture reference points to a material texture preset.
 */
export function isMaterialTexturePresetRef(
  value: string | null | undefined,
): value is `${typeof MATERIAL_TEXTURE_PRESET_PREFIX}${string}` {
  return (
    typeof value === 'string' &&
    value.startsWith(MATERIAL_TEXTURE_PRESET_PREFIX) &&
    value.length > MATERIAL_TEXTURE_PRESET_PREFIX.length
  );
}

/**
 * Extracts the raw preset filename/id from a material texture preset reference,
 * or returns null if the value is not a material preset reference.
 */
export function extractMaterialTexturePresetId(value: string | null | undefined): string | null {
  if (!isMaterialTexturePresetRef(value)) return null;
  const id = value.slice(MATERIAL_TEXTURE_PRESET_PREFIX.length).trim();
  return id || null;
}

/**
 * Resolves a stored material texture preset identifier (either "preset:carrara_marble.webp",
 * a full filename like "carrara_marble.webp", or an extensionless stem like "carrara_marble")
 * to a matching preset item from the discovered list.
 */
export function findMaterialTexturePresetItem(
  presetRefOrId: string | null | undefined,
  presets: readonly MaterialTexturePresetItem[],
): MaterialTexturePresetItem | undefined {
  if (!presetRefOrId) return undefined;
  const raw = isMaterialTexturePresetRef(presetRefOrId)
    ? extractMaterialTexturePresetId(presetRefOrId)
    : presetRefOrId.trim();
  if (!raw) return undefined;
  const exact = presets.find((item) => item.id === raw);
  if (exact) return exact;
  const normalizedStem = raw.replace(/\.[^.]+$/, '').toLowerCase();
  return presets.find((item) => item.filename.replace(/\.[^.]+$/, '').toLowerCase() === normalizedStem);
}
