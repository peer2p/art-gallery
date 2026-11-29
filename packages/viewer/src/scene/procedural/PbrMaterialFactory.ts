import { Color3, DynamicTexture, PBRMaterial, Scene, Texture } from '@babylonjs/core';
import type { FloorPreset, MaterialConfig } from '@art-gallery/shared';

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

function applyTextureTransform(tex: Texture, config: MaterialConfig): void {
  tex.uScale = config.uScale ?? config.uvScale ?? 1;
  tex.vScale = config.vScale ?? config.uvScale ?? 1;
  tex.uOffset = config.uOffset ?? 0;
  tex.vOffset = config.vOffset ?? 0;
  tex.wAng = ((config.rotationDeg ?? 0) * Math.PI) / 180;
}

function createProceduralFloorTexture(
  name: string,
  preset: FloorPreset,
  baseHex: string,
  scene: Scene,
): Texture | null {
  // Skip 2D canvas synthesis in headless Node/NullEngine environments
  if (typeof document === 'undefined' || preset === 'custom') return null;

  const tex = new DynamicTexture(name, { width: 512, height: 512 }, scene, true);
  const ctx = tex.getContext();

  if (preset === 'charcoal_tiles') {
    // Dark slate-grey museum tiles with crisp grout lines (Reference Image 2)
    ctx.fillStyle = '#4f545a';
    ctx.fillRect(0, 0, 512, 512);
    const tileSize = 128;
    for (let gy = 0; gy < 4; gy++) {
      for (let gx = 0; gx < 4; gx++) {
        const shade = ((gx * 7 + gy * 13) % 5) * 3;
        ctx.fillStyle = `rgb(${84 + shade}, ${88 + shade}, ${93 + shade})`;
        ctx.fillRect(gx * tileSize + 3, gy * tileSize + 3, tileSize - 6, tileSize - 6);
      }
    }
    ctx.strokeStyle = 'rgba(220, 224, 230, 0.25)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * tileSize, 0);
      ctx.lineTo(i * tileSize, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * tileSize);
      ctx.lineTo(512, i * tileSize);
      ctx.stroke();
    }
  } else if (preset === 'white_resin') {
    // Seamless satin-gloss museum epoxy resin (Reference Images 1, 3, 4)
    ctx.fillStyle = baseHex || '#f2f2ef';
    ctx.fillRect(0, 0, 512, 512);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    for (let i = 0; i < 40; i++) {
      const x = (i * 97) % 512;
      const y = (i * 151) % 512;
      ctx.beginPath();
      ctx.arc(x, y, 32, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (preset === 'polished_concrete') {
    ctx.fillStyle = '#c8c6c1';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 160; i++) {
      const x = (i * 73) % 512;
      const y = (i * 137) % 512;
      const r = 14 + (i % 28);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(60,60,60,0.05)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (preset === 'warm_oak') {
    ctx.fillStyle = '#b9936c';
    ctx.fillRect(0, 0, 512, 512);
    const plankH = 64;
    for (let row = 0; row < 8; row++) {
      const tone = ((row * 11) % 4) * 7;
      ctx.fillStyle = `rgb(${178 + tone}, ${140 + tone}, ${100 + tone})`;
      ctx.fillRect(0, row * plankH + 1, 512, plankH - 2);
      ctx.strokeStyle = 'rgba(80,55,30,0.22)';
      ctx.lineWidth = 2;
      ctx.strokeRect(0, row * plankH, 512, plankH);
      const seamX = ((row * 173) % 380) + 60;
      ctx.beginPath();
      ctx.moveTo(seamX, row * plankH);
      ctx.lineTo(seamX, (row + 1) * plankH);
      ctx.stroke();
    }
  }

  tex.update();
  return tex;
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
    const tex = new Texture(`${apiBase}/api/assets/${config.albedoTextureAssetId}/file`, scene);
    applyTextureTransform(tex, config);
    mat.albedoTexture = tex;
  } else if (isFloor && config.floorPreset && config.floorPreset !== 'custom') {
    const procTex = createProceduralFloorTexture(`${name}_proc`, config.floorPreset, config.albedoColor, scene);
    if (procTex) {
      applyTextureTransform(procTex, config);
      mat.albedoTexture = procTex;
      // Preserve procedural texture colors without double-tinting
      mat.albedoColor = Color3.White();
    }
  }

  const bumpAssetId = config.bumpTextureAssetId ?? config.normalTextureAssetId;
  if (bumpAssetId) {
    const bump = new Texture(`${apiBase}/api/assets/${bumpAssetId}/file`, scene);
    applyTextureTransform(bump, config);
    bump.level = config.bumpLevel ?? 1;
    mat.bumpTexture = bump;
  }

  if (config.roughnessTextureAssetId) {
    const roughTex = new Texture(`${apiBase}/api/assets/${config.roughnessTextureAssetId}/file`, scene);
    applyTextureTransform(roughTex, config);
    mat.metallicTexture = roughTex;
    mat.useRoughnessFromMetallicTextureGreen = true;
  }

  if (config.ambientTextureAssetId) {
    const aoTex = new Texture(`${apiBase}/api/assets/${config.ambientTextureAssetId}/file`, scene);
    applyTextureTransform(aoTex, config);
    mat.ambientTexture = aoTex;
  }

  if (config.emissiveTextureAssetId) {
    const emTex = new Texture(`${apiBase}/api/assets/${config.emissiveTextureAssetId}/file`, scene);
    applyTextureTransform(emTex, config);
    mat.emissiveTexture = emTex;
  }

  if ((config.clearCoatIntensity ?? 0) > 0) {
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

  if ((config.refractionIntensity ?? 0) > 0) {
    mat.subSurface.isRefractionEnabled = true;
    mat.subSurface.refractionIntensity = config.refractionIntensity ?? 0;
    mat.subSurface.indexOfRefraction = config.indexOfRefraction ?? 1.5;
  }

  return mat;
}
