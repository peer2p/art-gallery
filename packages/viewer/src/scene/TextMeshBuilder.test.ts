import { NullEngine, Scene } from '@babylonjs/core';
import { describe, expect, it } from 'vitest';
import {
  buildArtworkTitleTextMesh,
  buildTextMeshDecoration,
  computeTitleHorizontalOffsetX,
  resolveTextMeshFontData,
  TEXT_MESH_FONT_OPTIONS,
} from './TextMeshBuilder.js';

describe('TextMeshBuilder', () => {
  it('resolves bundled fonts with fallback to Droid Sans Regular', () => {
    expect(TEXT_MESH_FONT_OPTIONS.length).toBe(3);
    expect(resolveTextMeshFontData('droid_sans_bold')).toBeDefined();
    expect(resolveTextMeshFontData('kenney_future')).toBeDefined();
    expect(resolveTextMeshFontData('unknown_font')).toBe(resolveTextMeshFontData('droid_sans_regular'));
  });

  it('builds a multi-line 3D text mesh decoration with configured PBR material', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    const node = buildTextMeshDecoration(
      'test_wall_text',
      {
        id: 'dec-1',
        name: 'Exhibition Title',
        type: 'text_mesh',
        proceduralKind: null,
        modelAssetUrl: null,
        textContent: 'LICHT\n& FORM',
        textFont: 'droid_sans_bold',
        textSize: 0.4,
        textDepth: 0.05,
        textResolution: 6,
        materialConfig: { albedoColor: '#b45309', roughness: 0.3, metallic: 0.7, uvScale: 1 },
        scale: 1,
        alignX: 0.5,
        alignZ: 0.5,
        rotationYDeg: 0,
      },
      { x: 0, y: 2.2, z: -4 },
      0,
      1,
      scene,
      { surfaceNormal: { x: 0, y: 0, z: 1 } },
    );

    const childMeshes = node.getChildMeshes();
    expect(childMeshes.length).toBe(2);
    expect(childMeshes[0].getTotalVertices()).toBeGreaterThan(0);
    expect(childMeshes[0].material).toBeTruthy();

    scene.dispose();
    engine.dispose();
  });

  it('computes horizontal alignment offsets for artwork title text', () => {
    // Reference width 1.2m, text width 0.4m -> viewer left is +X (+0.4), right is -X (-0.4)
    expect(computeTitleHorizontalOffsetX('left', 1.2, 0.4)).toBeCloseTo(0.4);
    expect(computeTitleHorizontalOffsetX('center', 1.2, 0.4)).toBe(0);
    expect(computeTitleHorizontalOffsetX('right', 1.2, 0.4)).toBeCloseTo(-0.4);
  });

  it('builds 3D artwork title text for wall, pedestal, and floor surfaces', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const config = {
      enabled: true,
      color: '#222226',
      font: 'droid_sans_regular',
      sizeCm: 6,
      depthCm: 1,
      resolution: 6,
      horizontalAlign: 'center' as const,
    };

    for (const surface of ['wall', 'pedestal', 'floor'] as const) {
      const node = buildArtworkTitleTextMesh(
        `title_${surface}`,
        {
          title: 'Untitled Study',
          config,
          referenceWidthMeters: 1.0,
          surface,
          position: { y: surface === 'floor' ? 0.004 : -0.5, z: 0.004 },
        },
        scene,
      );
      expect(node.getChildMeshes().length).toBe(1);
      expect(node.getChildMeshes()[0].getTotalVertices()).toBeGreaterThan(0);
    }

    scene.dispose();
    engine.dispose();
  });
});
