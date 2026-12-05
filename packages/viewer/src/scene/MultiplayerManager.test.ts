import { NullEngine, Scene, TransformNode } from '@babylonjs/core';
import { describe, expect, it } from 'vitest';
import {
  buildAvatarBodyMeshes,
  buildMultiplayerWsUrl,
  computeSpatialVoiceGain,
} from './MultiplayerManager.js';

describe('MultiplayerManager helpers', () => {
  it('builds WebSocket URLs from http/https API bases', () => {
    expect(buildMultiplayerWsUrl('https://gallery.example/', 'summer-2026')).toBe(
      'wss://gallery.example/ws/exhibition/summer-2026',
    );
    expect(buildMultiplayerWsUrl('http://localhost:3000', 'test-show')).toBe(
      'ws://localhost:3000/ws/exhibition/test-show',
    );
  });

  it('attenuates spatial voice gain smoothly with 3D distance', () => {
    expect(computeSpatialVoiceGain(0.5)).toBe(1);
    expect(computeSpatialVoiceGain(1.5)).toBe(1);
    expect(computeSpatialVoiceGain(7.75)).toBeCloseTo(0.525, 2);
    expect(computeSpatialVoiceGain(20)).toBe(0.05);
  });

  it('builds all 4 procedural avatar styles with non-pickable meshes', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);

    for (const style of ['minimal', 'visor', 'stylized', 'wooden_mannequin'] as const) {
      const root = new TransformNode(`test_${style}`, scene);
      buildAvatarBodyMeshes(`peer_${style}`, '#b45309', style, scene, root);
      const meshes = root.getChildMeshes();
      expect(meshes.length).toBeGreaterThanOrEqual(2);
      expect(meshes.every((m) => m.isPickable === false)).toBe(true);
    }

    scene.dispose();
    engine.dispose();
  });
});
