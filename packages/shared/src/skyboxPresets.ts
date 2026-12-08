export type SkyboxAssetKind = 'image' | 'gltf';

export interface SkyboxPresetItem {
  /** Exact filename inside assets/skybox/ (used as the stored skyboxPreset identifier) */
  id: string;
  filename: string;
  kind: SkyboxAssetKind;
  /** Natural-language label derived dynamically from the filename */
  label: string;
}

export const SKYBOX_IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
export const SKYBOX_MODEL_EXTENSIONS = new Set(['.glb', '.gltf']);
export const SKYBOX_ALLOWED_EXTENSIONS = new Set([
  ...SKYBOX_IMAGE_EXTENSIONS,
  ...SKYBOX_MODEL_EXTENSIONS,
]);

/**
 * Returns true if the given filename has a supported 3D glTF/GLB extension.
 */
export function isSkyboxModelFilename(filename: string): boolean {
  const lower = filename.trim().toLowerCase();
  return lower.endsWith('.glb') || lower.endsWith('.gltf');
}

/**
 * Returns true if the given filename has a supported skybox image or 3D model extension.
 */
export function isSupportedSkyboxFilename(filename: string): boolean {
  const lower = filename.trim().toLowerCase();
  for (const ext of SKYBOX_ALLOWED_EXTENSIONS) {
    if (lower.endsWith(ext)) return true;
  }
  return false;
}

/**
 * Transforms a skybox filename (camelCase, PascalCase, snake_case, kebab-case, or spaced)
 * into a clean natural-language display label without requiring hardcoded translation maps.
 * Examples:
 * - "clear_sunny_sky.jpg" -> "Clear Sunny Sky"
 * - "clouds_over sea.jpg" -> "Clouds Over Sea"
 * - "cyberCityNight.glb" -> "Cyber City Night"
 */
export function formatSkyboxFilenameToLabel(filename: string): string {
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
