// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  extractMaterialFromFormData,
  formatMaterialSummary,
  getTextureDisplayName,
  normalizeHexColor,
  renderMaterialSummaryCard,
  resolveMaterialAlbedoPreview,
  updateMaterialSummaryCard,
} from './materialDialog.js';

describe('@art-gallery/backoffice materialDialog', () => {
  it('normalizes 3-digit and 6-digit hex colors and falls back safely', () => {
    expect(normalizeHexColor('#ABC')).toBe('#aabbcc');
    expect(normalizeHexColor('  #1234EF ')).toBe('#1234ef');
    expect(normalizeHexColor('invalid', '#112233')).toBe('#112233');
  });

  it('extracts complete PBR material configuration including bump map, optional colors, and glossiness', () => {
    const fd = new FormData();
    fd.set('albedoColor', '#f5f4f0');
    fd.set('enableEmissiveColor', 'on');
    fd.set('emissiveColor', '#221100');
    fd.set('emissiveIntensity', '1.4');
    fd.set('enableAmbientColor', 'on');
    fd.set('ambientColor', '#101010');
    fd.set('albedoTextureAssetId', '11111111-1111-4111-8111-111111111111');
    fd.set('bumpTextureAssetId', '22222222-2222-4222-8222-222222222222');
    fd.set('bumpLevel', '2.5');
    fd.set('uScale', '4');
    fd.set('vScale', '6');
    fd.set('rotationDeg', '90');
    fd.set('roughness', '0.72');
    fd.set('metallic', '0.1');
    fd.set('glossiness', '0.35');
    fd.set('directIntensity', '1.2');
    fd.set('alpha', '0.95');
    fd.set('clearCoatIntensity', '0.4');
    fd.set('refractionIntensity', '0.15');
    fd.set('indexOfRefraction', '1.48');

    const mat = extractMaterialFromFormData(fd, false);
    expect(mat.albedoColor).toBe('#f5f4f0');
    expect(mat.emissiveColor).toBe('#221100');
    expect(mat.emissiveIntensity).toBe(1.4);
    expect(mat.ambientColor).toBe('#101010');
    expect(mat.reflectivityColor).toBeNull();
    expect(mat.bumpTextureAssetId).toBe('22222222-2222-4222-8222-222222222222');
    expect(mat.bumpLevel).toBe(2.5);
    expect(mat.uScale).toBe(4);
    expect(mat.vScale).toBe(6);
    expect(mat.rotationDeg).toBe(90);
    expect(mat.glossiness).toBe(0.35);
    expect(mat.directIntensity).toBe(1.2);
    expect(mat.alpha).toBe(0.95);
    expect(mat.clearCoatIntensity).toBe(0.4);
    expect(mat.refractionIntensity).toBe(0.15);
  });

  it('extracts floorPreset and wallPreset when enabled', () => {
    const floorFd = new FormData();
    floorFd.set('albedoColor', '#a87d50');
    floorFd.set('floorPreset', 'herringbone_parquet.webp');
    const floorMat = extractMaterialFromFormData(floorFd, true, false);
    expect(floorMat.floorPreset).toBe('herringbone_parquet.webp');
    expect(floorMat.wallPreset).toBeUndefined();

    const wallFd = new FormData();
    wallFd.set('albedoColor', '#9c968d');
    wallFd.set('wallPreset', 'travertine_honed.webp');
    const wallMat = extractMaterialFromFormData(wallFd, false, true);
    expect(wallMat.wallPreset).toBe('travertine_honed.webp');
    expect(wallMat.floorPreset).toBeUndefined();
  });

  it('prefers custom texture display name and falls back to originalFilename or id', () => {
    expect(
      getTextureDisplayName({
        id: 'tex-1',
        name: 'Warm Oak Planks',
        originalFilename: 'very_long_pbr_texture_download_4k_oak_planks_albedo_v2.png',
      }),
    ).toBe('Warm Oak Planks');
    expect(
      getTextureDisplayName({
        id: 'tex-2',
        name: '   ',
        originalFilename: 'plaster.png',
      }),
    ).toBe('plaster.png');
    expect(getTextureDisplayName({ id: 'tex-3', name: null, originalFilename: undefined })).toBe('tex-3');
  });

  it('extracts material texture preset references for albedo and bump maps', () => {
    const fd = new FormData();
    fd.set('albedoColor', '#ffffff');
    fd.set('albedoTextureAssetId', 'preset:carrara_marble.webp');
    fd.set('bumpTextureAssetId', 'preset:fluted_reeded_glass.webp');
    fd.set('bumpLevel', '1.75');

    const mat = extractMaterialFromFormData(fd, false, false);
    expect(mat.albedoTextureAssetId).toBe('preset:carrara_marble.webp');
    expect(mat.bumpTextureAssetId).toBe('preset:fluted_reeded_glass.webp');
    expect(mat.normalTextureAssetId).toBe('preset:fluted_reeded_glass.webp');
    expect(mat.bumpLevel).toBe(1.75);
  });

  it('resolves albedo texture preview URLs and labels across custom textures, material presets, floor presets, and wall presets', () => {
    const sources = {
      textures: [{ id: 'asset-123', name: 'Brushed Brass', originalFilename: 'brass.png' }],
      materialTexturePresets: [{ id: 'carrara_marble.webp', filename: 'carrara_marble.webp', label: 'Carrara Marble' }],
      floorTexturePresets: [{ id: 'warm_oak.webp', filename: 'warm_oak.webp', label: 'Warm Oak' }],
      wallTexturePresets: [{ id: 'plaster_matte.webp', filename: 'plaster_matte.webp', label: 'Plaster Matte' }],
    };

    expect(resolveMaterialAlbedoPreview({ albedoColor: '#ffffff', albedoTextureAssetId: 'asset-123' }, sources)).toEqual({
      previewUrl: '/api/assets/asset-123/file',
      textureLabel: 'Brushed Brass',
    });

    expect(
      resolveMaterialAlbedoPreview({ albedoColor: '#ffffff', albedoTextureAssetId: 'preset:carrara_marble.webp' }, sources),
    ).toEqual({
      previewUrl: '/api/assets/material-textures/carrara_marble.webp',
      textureLabel: 'Carrara Marble',
    });

    expect(resolveMaterialAlbedoPreview({ albedoColor: '#b89468', floorPreset: 'warm_oak.webp' }, sources)).toEqual({
      previewUrl: '/api/assets/floor-textures/warm_oak.webp',
      textureLabel: 'Warm Oak',
    });

    expect(resolveMaterialAlbedoPreview({ albedoColor: '#f5f4f0', wallPreset: 'plaster_matte.webp' }, sources)).toEqual({
      previewUrl: '/api/assets/wall-textures/plaster_matte.webp',
      textureLabel: 'Plaster Matte',
    });

    expect(resolveMaterialAlbedoPreview({ albedoColor: '#3f3f46' }, sources)).toEqual({
      previewUrl: null,
      textureLabel: null,
    });
  });

  it('formats human-readable material summaries without cryptic R/M/Tex abbreviations', () => {
    expect(formatMaterialSummary({ albedoColor: '#3f3f46', roughness: 0.45, metallic: 0.35 }, { previewUrl: null, textureLabel: null })).toBe(
      '#3f3f46',
    );
    expect(
      formatMaterialSummary(
        { albedoColor: '#D8C9B4', roughness: 0.42, metallic: 0.02 },
        { previewUrl: '/api/assets/floor-textures/warm_oak.webp', textureLabel: 'Warm Oak' },
      ),
    ).toBe('#d8c9b4 · Warm Oak');
  });

  it('renders and updates condensed material summary cards with albedo color chip and texture preview', () => {
    const sources = {
      textures: [{ id: 'tex-oak', name: 'Smoked Oak', originalFilename: 'oak.jpg' }],
      wallTexturePresets: [{ id: 'plaster_matte.webp', filename: 'plaster_matte.webp', label: 'Plaster Matte' }],
    };

    const html = renderMaterialSummaryCard({
      slot: 'accentWall',
      label: 'Accent Wall',
      material: { albedoColor: '#4f5d47', roughness: 0.85, metallic: 0, uvScale: 1, wallPreset: 'plaster_matte.webp' },
      editLabel: 'Configure PBR Material…',
      sources,
      optionalCheck: { name: 'enableAccentWallMaterial', checked: true },
    });

    expect(html).toContain('data-mat-card="accentWall"');
    expect(html).toContain('data-mat-chip="accentWall"');
    expect(html).toContain('data-mat-tex-preview="accentWall"');
    expect(html).toContain('/api/assets/wall-textures/plaster_matte.webp');
    expect(html).toContain('#4f5d47 · Plaster Matte');
    expect(html).not.toContain('R:');
    expect(html).not.toContain('M:');

    const container = document.createElement('div');
    container.innerHTML = html;

    updateMaterialSummaryCard(
      container,
      'accentWall',
      { albedoColor: '#223344', roughness: 0.5, metallic: 0.2, uvScale: 1, albedoTextureAssetId: 'tex-oak' },
      sources,
    );

    const img = container.querySelector<HTMLImageElement>('[data-mat-tex-preview="accentWall"]');
    const meta = container.querySelector<HTMLElement>('[data-mat-meta="accentWall"]');
    const hidden = container.querySelector<HTMLInputElement>('input[name="accentWallMaterialJson"]');
    expect(img?.hidden).toBe(false);
    expect(img?.getAttribute('src')).toBe('/api/assets/tex-oak/file');
    expect(meta?.textContent).toBe('#223344 · Smoked Oak');
    expect(JSON.parse(hidden?.value ?? '{}').albedoColor).toBe('#223344');

    // Removing texture hides the thumbnail again
    updateMaterialSummaryCard(
      container,
      'accentWall',
      { albedoColor: '#111111', roughness: 0.7, metallic: 0, uvScale: 1 },
      sources,
    );
    expect(img?.hidden).toBe(true);
    expect(img?.getAttribute('src')).toBeNull();
    expect(meta?.textContent).toBe('#111111');
  });
});
