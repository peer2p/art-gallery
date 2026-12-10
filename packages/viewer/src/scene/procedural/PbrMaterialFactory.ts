import { Color3, PBRMaterial, Scene, Texture } from '@babylonjs/core';
import {
  extractMaterialTexturePresetId,
  type MaterialConfig,
} from '@art-gallery/shared';
import { isMobileOrIosBrowser } from '../ArtworkStreamManager.js';
import { computeSurfaceAnisotropy } from '../renderQuality.js';

/**
 * Resolves the server URL for a wall texture preset stored in assets/wall-textures/.
 * Returns null for "custom" or empty presets.
 */
export function resolveWallTextureUrl(
  wallPreset: string | null | undefined,
  apiBase = '',
): string | null {
  const trimmed = wallPreset?.trim();
  if (!trimmed || trimmed === 'custom') return null;
  return `${apiBase}/api/assets/wall-textures/${encodeURIComponent(trimmed)}`;
}

/**
 * Resolves the server URL for a floor texture preset stored in assets/floor-textures/.
 * Returns null for "custom" or empty presets.
 */
export function resolveFloorTextureUrl(
  floorPreset: string | null | undefined,
  apiBase = '',
): string | null {
  const trimmed = floorPreset?.trim();
  if (!trimmed || trimmed === 'custom') return null;
  return `${apiBase}/api/assets/floor-textures/${encodeURIComponent(trimmed)}`;
}

/**
 * Resolves the server URL for a material texture reference, which may either be
 * a material texture preset ("preset:<filename>" in assets/material-textures/)
 * or an uploaded custom texture asset UUID (/api/assets/<uuid>/file).
 */
export function resolveMaterialTextureUrl(
  textureRef: string | null | undefined,
  apiBase = '',
): string | null {
  const trimmed = textureRef?.trim();
  if (!trimmed) return null;
  const presetId = extractMaterialTexturePresetId(trimmed);
  if (presetId) {
    return `${apiBase}/api/assets/material-textures/${encodeURIComponent(presetId)}`;
  }
  return `${apiBase}/api/assets/${encodeURIComponent(trimmed)}/file`;
}

/**
 * Converts a color temperature in Kelvin (2400K - 7000K) to a normalized Babylon Color3.
 */
export function kelvinToColor3(kelvin: number): Color3 {
  const temp = Math.min(Math.max(kelvin, 1800), 10000) / 100;
  let r: number;
  let g: number;
  let b: number;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  return new Color3(
    Math.min(Math.max(r, 0), 255) / 255,
    Math.min(Math.max(g, 0), 255) / 255,
    Math.min(Math.max(b, 0), 255) / 255,
  );
}

function applyTextureTransform(tex: Texture, config: MaterialConfig, scene: Scene): void {
  // Force WRAP so tiled floor/wall presets repeat cleanly
  tex.wrapU = Texture.WRAP_ADDRESSMODE;
  tex.wrapV = Texture.WRAP_ADDRESSMODE;
  const maxAniso = scene.getEngine().getCaps().maxAnisotropy ?? 8;
  tex.anisotropicFilteringLevel = computeSurfaceAnisotropy(maxAniso || 8, isMobileOrIosBrowser());
  tex.uScale = config.uScale ?? config.uvScale ?? 1;
  tex.vScale = config.vScale ?? config.uvScale ?? 1;
  tex.uOffset = config.uOffset ?? 0;
  tex.vOffset = config.vOffset ?? 0;
  tex.wAng = ((config.rotationDeg ?? 0) * Math.PI) / 180;
}

/**
 * Builds a 100% PBRMaterial honoring custom uploaded textures, UV transform
 * (uScale, vScale, rotationDeg), clearcoat, and subsurface refraction/IOR.
 */
export function createPbrMaterial(
  name: string,
  config: MaterialConfig,
  scene: Scene,
  apiBase = '',
  isFloor = false,
): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  mat.albedoColor = Color3.FromHexString(config.albedoColor);
  mat.roughness = config.roughness;
  mat.metallic = config.metallic;
  if (typeof config.glossiness === 'number') {
    mat.microSurface = config.glossiness;
  }
  mat.environmentIntensity = config.environmentIntensity ?? 1;
  if (typeof config.directIntensity === 'number') {
    mat.directIntensity = config.directIntensity;
  }
  if (typeof config.alpha === 'number' && config.alpha < 1) {
    mat.alpha = config.alpha;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  }
  if (config.emissiveColor) {
    mat.emissiveColor = Color3.FromHexString(config.emissiveColor);
    mat.emissiveIntensity = config.emissiveIntensity ?? 1;
  }
  if (config.ambientColor) {
    mat.ambientColor = Color3.FromHexString(config.ambientColor);
  }
  if (config.reflectivityColor) {
    mat.reflectivityColor = Color3.FromHexString(config.reflectivityColor);
  }

  if (config.albedoTextureAssetId) {
    const albedoUrl = resolveMaterialTextureUrl(config.albedoTextureAssetId, apiBase);
    if (albedoUrl) {
      const tex = new Texture(albedoUrl, scene);
      applyTextureTransform(tex, config, scene);
      mat.albedoTexture = tex;
    }
  } else if (isFloor && config.floorPreset && config.floorPreset !== 'custom') {
    const floorTexUrl = resolveFloorTextureUrl(config.floorPreset, apiBase);
    if (floorTexUrl) {
      const floorTex = new Texture(floorTexUrl, scene);
      applyTextureTransform(floorTex, config, scene);
      mat.albedoTexture = floorTex;
      // Preserve floor texture preset colors without double-tinting from legacy fallback albedoColor
      mat.albedoColor = Color3.White();
    }
  } else if (!isFloor && config.wallPreset && config.wallPreset !== 'custom') {
    const wallTexUrl = resolveWallTextureUrl(config.wallPreset, apiBase);
    if (wallTexUrl) {
      const wallTex = new Texture(wallTexUrl, scene);
      applyTextureTransform(wallTex, config, scene);
      mat.albedoTexture = wallTex;
    }
  }

  const bumpAssetId = config.bumpTextureAssetId ?? config.normalTextureAssetId;
  if (bumpAssetId) {
    const bumpUrl = resolveMaterialTextureUrl(bumpAssetId, apiBase);
    if (bumpUrl) {
      const bump = new Texture(bumpUrl, scene);
      applyTextureTransform(bump, config, scene);
      bump.level = config.bumpLevel ?? 1;
      mat.bumpTexture = bump;
    }
  }

  if (config.roughnessTextureAssetId) {
    const roughTex = new Texture(`${apiBase}/api/assets/${config.roughnessTextureAssetId}/file`, scene);
    applyTextureTransform(roughTex, config, scene);
    mat.metallicTexture = roughTex;
    mat.useRoughnessFromMetallicTextureGreen = true;
  }

  if (config.ambientTextureAssetId) {
    const aoTex = new Texture(`${apiBase}/api/assets/${config.ambientTextureAssetId}/file`, scene);
    applyTextureTransform(aoTex, config, scene);
    mat.ambientTexture = aoTex;
  }

  if (config.emissiveTextureAssetId) {
    const emTex = new Texture(`${apiBase}/api/assets/${config.emissiveTextureAssetId}/file`, scene);
    applyTextureTransform(emTex, config, scene);
    mat.emissiveTexture = emTex;
  }

  const isMobile = isMobileOrIosBrowser();
  if ((config.clearCoatIntensity ?? 0) > 0) {
    if (isFloor && isMobile) {
      // Avoid double-specular clearCoat fragment shader cost across 40%+ of mobile screen pixels
      mat.roughness = Math.max(0.18, config.roughness * 0.85);
    } else {
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = config.clearCoatIntensity ?? 0;
      mat.clearCoat.roughness = config.clearCoatRoughness ?? 0.15;
      if (typeof config.clearCoatIndexOfRefraction === 'number') {
        mat.clearCoat.indexOfRefraction = config.clearCoatIndexOfRefraction;
      }
      if (config.clearCoatTintColor) {
        mat.clearCoat.isTintEnabled = true;
        mat.clearCoat.tintColor = Color3.FromHexString(config.clearCoatTintColor);
      }
    }
  }

  if ((config.refractionIntensity ?? 0) > 0) {
    mat.subSurface.isRefractionEnabled = true;
    mat.subSurface.refractionIntensity = config.refractionIntensity ?? 0;
    mat.subSurface.indexOfRefraction = config.indexOfRefraction ?? 1.5;
  }

  return mat;
}
