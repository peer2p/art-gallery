import { Color3, DynamicTexture, PBRMaterial, Scene, Texture } from '@babylonjs/core';
import type { FloorPreset, MaterialConfig, WallPreset } from '@art-gallery/shared';
import { isMobileOrIosBrowser } from '../ArtworkStreamManager.js';
import { computeSurfaceAnisotropy } from '../renderQuality.js';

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
  // DynamicTexture defaults to CLAMP_ADDRESSMODE; force WRAP so tiled floor/wall presets repeat cleanly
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
  } else if (preset === 'herringbone_parquet') {
    // Classic European herringbone oak parquet
    ctx.fillStyle = '#a87d50';
    ctx.fillRect(0, 0, 512, 512);
    const cell = 64;
    for (let gy = -2; gy < 10; gy++) {
      for (let gx = -2; gx < 10; gx++) {
        const tone = ((gx * 13 + gy * 7 + 100) % 5) * 6;
        ctx.fillStyle = `rgb(${168 + tone}, ${126 + Math.round(tone * 0.8)}, ${82 + Math.round(tone * 0.5)})`;
        ctx.strokeStyle = 'rgba(72, 46, 24, 0.28)';
        ctx.lineWidth = 1.5;
        const isEven = (gx + gy) % 2 === 0;
        const x = gx * cell;
        const y = gy * cell;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(isEven ? Math.PI / 4 : -Math.PI / 4);
        ctx.fillRect(0, 0, cell * 1.42, cell * 0.45);
        ctx.strokeRect(0, 0, cell * 1.42, cell * 0.45);
        ctx.restore();
      }
    }
  } else if (preset === 'mosaic_parquet') {
    // Alternating 5-finger industrial mosaic oak parquet blocks
    ctx.fillStyle = '#a47240';
    ctx.fillRect(0, 0, 512, 512);
    const blockSize = 128;
    const fingers = 5;
    const fingerSize = blockSize / fingers;
    for (let by = 0; by < 4; by++) {
      for (let bx = 0; bx < 4; bx++) {
        const vertical = (bx + by) % 2 === 0;
        for (let f = 0; f < fingers; f++) {
          const tone = ((bx * 7 + by * 11 + f * 5) % 5) * 7;
          ctx.fillStyle = `rgb(${156 + tone}, ${110 + Math.round(tone * 0.75)}, ${62 + Math.round(tone * 0.45)})`;
          const fx = vertical ? bx * blockSize + f * fingerSize : bx * blockSize;
          const fy = vertical ? by * blockSize : by * blockSize + f * fingerSize;
          const fw = vertical ? fingerSize - 1 : blockSize - 1;
          const fh = vertical ? blockSize - 1 : fingerSize - 1;
          ctx.fillRect(fx, fy, fw, fh);
        }
      }
    }
  } else if (preset === 'terrazzo_dark') {
    // Dark charcoal terrazzo with mineral aggregate flecks
    ctx.fillStyle = '#4e5156';
    ctx.fillRect(0, 0, 512, 512);
    const chipColors = ['#d4d4d8', '#a1a1aa', '#71717a', '#27272a', '#c8b8a6', '#e4e4e7'];
    for (let i = 0; i < 480; i++) {
      const x = (i * 197 + (i % 7) * 23) % 512;
      const y = (i * 313 + (i % 11) * 19) % 512;
      const r = 2 + (i % 5);
      ctx.fillStyle = chipColors[i % chipColors.length];
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((i * 0.7) % Math.PI);
      ctx.scale(1, 0.65);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (preset === 'terrazzo_light') {
    // Light museum terrazzo with warm aggregate speckles
    ctx.fillStyle = '#d3cfc7';
    ctx.fillRect(0, 0, 512, 512);
    const chipColors = ['#8c867d', '#a8a298', '#5c5852', '#ebe8e1', '#b7a994'];
    for (let i = 0; i < 520; i++) {
      const x = (i * 173 + (i % 9) * 29) % 512;
      const y = (i * 277 + (i % 13) * 17) % 512;
      const r = 2 + (i % 4);
      ctx.fillStyle = chipColors[i % chipColors.length];
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((i * 0.9) % Math.PI);
      ctx.scale(1, 0.7);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else if (preset === 'slate_tiles') {
    // Staggered running-bond rectangular dark slate/basalt tiles
    ctx.fillStyle = '#393c40';
    ctx.fillRect(0, 0, 512, 512);
    const tileW = 256;
    const tileH = 128;
    for (let row = 0; row < 4; row++) {
      const offset = row % 2 === 0 ? 0 : tileW / 2;
      for (let col = -1; col < 3; col++) {
        const shade = ((row * 11 + col * 7 + 20) % 5) * 4;
        ctx.fillStyle = `rgb(${66 + shade}, ${70 + shade}, ${75 + shade})`;
        ctx.fillRect(col * tileW + offset + 3, row * tileH + 3, tileW - 6, tileH - 6);
      }
    }
  } else if (preset === 'striped_stone') {
    // Variegated longitudinal travertine & basalt stone bands
    const bandW = 64;
    const bandPalette = ['#8c8376', '#4a4641', '#a3998b', '#5d5750', '#968d7f', '#3f3c38', '#aea597', '#68625a'];
    for (let b = 0; b < 8; b++) {
      ctx.fillStyle = bandPalette[b % bandPalette.length];
      ctx.fillRect(b * bandW, 0, bandW, 512);
      ctx.strokeStyle = 'rgba(20, 18, 16, 0.25)';
      ctx.lineWidth = 2;
      ctx.strokeRect(b * bandW, 0, bandW, 512);
      for (let seg = 0; seg < 4; seg++) {
        const y = ((seg * 128 + b * 47) % 512);
        ctx.beginPath();
        ctx.moveTo(b * bandW, y);
        ctx.lineTo((b + 1) * bandW, y);
        ctx.stroke();
      }
    }
  } else if (preset === 'bleached_oak_runners') {
    // Pale bleached oak planks with crisp dark architectural ventilation runner strips
    ctx.fillStyle = '#d8cbb8';
    ctx.fillRect(0, 0, 512, 512);
    const plankW = 32;
    for (let col = 0; col < 16; col++) {
      const tone = ((col * 7) % 4) * 5;
      ctx.fillStyle = `rgb(${208 + tone}, ${194 + tone}, ${175 + tone})`;
      ctx.fillRect(col * plankW + 1, 0, plankW - 2, 512);
      ctx.strokeStyle = 'rgba(130, 114, 96, 0.16)';
      ctx.lineWidth = 1;
      const jointY = ((col * 139) % 420) + 40;
      ctx.beginPath();
      ctx.moveTo(col * plankW, jointY);
      ctx.lineTo((col + 1) * plankW, jointY);
      ctx.stroke();
    }
    // Parallel dark architectural floor runner strips
    for (const rx of [112, 384]) {
      ctx.fillStyle = '#5c5349';
      ctx.fillRect(rx, 0, 16, 512);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      for (let y = 0; y < 512; y += 8) {
        ctx.fillRect(rx + 2, y, 12, 2);
      }
    }
  } else if (preset === 'checkered_marble') {
    // Alternating dark charcoal & ivory marble tiles with subtle veining
    const tile = 128;
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        const isDark = (row + col) % 2 === 0;
        ctx.fillStyle = isDark ? '#3a3d42' : '#e6e2d8';
        ctx.fillRect(col * tile, row * tile, tile, tile);

        ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(60,55,48,0.08)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(col * tile + 12, row * tile + ((row * 31 + col * 19) % 70) + 10);
        ctx.lineTo(col * tile + 54, row * tile + 56);
        ctx.lineTo(col * tile + tile - 10, row * tile + tile - 18);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(25, 25, 28, 0.28)';
        ctx.lineWidth = 2;
        ctx.strokeRect(col * tile, row * tile, tile, tile);
      }
    }
  }

  tex.update();
  return tex;
}

function createProceduralWallTexture(
  name: string,
  preset: WallPreset,
  baseHex: string,
  scene: Scene,
): Texture | null {
  if (typeof document === 'undefined' || preset === 'custom') return null;

  const tex = new DynamicTexture(name, { width: 512, height: 512 }, scene, true);
  const ctx = tex.getContext();

  if (preset === 'raw_concrete') {
    // Board-formed architectural concrete with panel seams and tie holes
    ctx.fillStyle = baseHex || '#9c968d';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 360; i++) {
      const x = (i * 113) % 512;
      const y = (i * 191) % 512;
      const r = 6 + (i % 18);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(35,32,28,0.05)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Formwork panel joints
    ctx.strokeStyle = 'rgba(42, 38, 34, 0.24)';
    ctx.lineWidth = 2;
    for (let y = 0; y <= 512; y += 128) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
    for (let x = 0; x <= 512; x += 256) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 512);
      ctx.stroke();
    }
    // Recessed formwork tie-rod dimples
    ctx.fillStyle = 'rgba(38, 35, 32, 0.32)';
    for (const ty of [64, 192, 320, 448]) {
      for (const tx of [64, 192, 320, 448]) {
        ctx.beginPath();
        ctx.arc(tx, ty, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (preset === 'plaster_matte') {
    // Subtle hand-troweled museum plaster tinted with albedoColor
    ctx.fillStyle = baseHex || '#f5f4f0';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 220; i++) {
      const x = (i * 97) % 512;
      const y = (i * 157) % 512;
      const r = 16 + (i % 28);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.025)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (preset === 'painted_brick') {
    // Running-bond painted masonry brick courses with subtle mortar joints
    ctx.fillStyle = baseHex || '#f4f3ef';
    ctx.fillRect(0, 0, 512, 512);
    const brickH = 32;
    const brickW = 96;
    const rows = 512 / brickH;
    for (let r = 0; r < rows; r++) {
      const offset = r % 2 === 0 ? 0 : brickW / 2;
      const y = r * brickH;
      for (let c = -1; c < 7; c++) {
        const x = c * brickW + offset;
        const delta = ((r * 13 + c * 7 + 15) % 5) - 2;
        ctx.fillStyle = delta > 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.035)';
        ctx.fillRect(x + 2, y + 2, brickW - 4, brickH - 4);
      }
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
      for (let c = -1; c < 7; c++) {
        const x = c * brickW + offset;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + brickH);
        ctx.stroke();
      }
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
    applyTextureTransform(tex, config, scene);
    mat.albedoTexture = tex;
  } else if (isFloor && config.floorPreset && config.floorPreset !== 'custom') {
    const procTex = createProceduralFloorTexture(`${name}_proc`, config.floorPreset, config.albedoColor, scene);
    if (procTex) {
      applyTextureTransform(procTex, config, scene);
      mat.albedoTexture = procTex;
      // Preserve procedural texture colors without double-tinting
      mat.albedoColor = Color3.White();
    }
  } else if (!isFloor && config.wallPreset && config.wallPreset !== 'custom') {
    const procTex = createProceduralWallTexture(`${name}_wall_proc`, config.wallPreset, config.albedoColor, scene);
    if (procTex) {
      applyTextureTransform(procTex, config, scene);
      mat.albedoTexture = procTex;
      mat.albedoColor = Color3.White();
    }
  }

  const bumpAssetId = config.bumpTextureAssetId ?? config.normalTextureAssetId;
  if (bumpAssetId) {
    const bump = new Texture(`${apiBase}/api/assets/${bumpAssetId}/file`, scene);
    applyTextureTransform(bump, config, scene);
    bump.level = config.bumpLevel ?? 1;
    mat.bumpTexture = bump;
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
