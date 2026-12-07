import {
  ArcRotateCamera,
  Color4,
  Engine,
  HemisphericLight,
  PointLight,
  Scene,
  Vector3,
} from '@babylonjs/core';
import type { ResolvedPlacement } from '../types.js';
import { renderPlacementInScene } from './ArtworkRenderer.js';
import { applyEngineRenderQuality } from './renderQuality.js';

/**
 * Renders a single artwork (with its 3D frame or pedestal) in an isolated
 * inspection canvas with ArcRotateCamera orbit & zoom.
 */
export class IsolatedArtworkViewer {
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly onResize = () => applyEngineRenderQuality(this.engine);

  constructor(canvas: HTMLCanvasElement, placement: ResolvedPlacement) {
    this.engine = new Engine(
      canvas,
      true,
      {
        preserveDrawingBuffer: false,
        alpha: false,
        desynchronized: false,
        powerPreference: 'high-performance',
      },
      true,
    );
    applyEngineRenderQuality(this.engine);
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.95, 0.94, 0.92, 1);

    const maxDim = Math.max(placement.artwork.widthCm, placement.artwork.heightCm) / 100;
    const targetY = placement.artwork.kind === 'sculpture' ? maxDim * 0.55 : 0;

    const camera = new ArcRotateCamera(
      'isolatedCamera',
      placement.artwork.kind === 'painting' ? Math.PI / 2 : Math.PI / 3,
      Math.PI / 2.15,
      Math.max(maxDim * 1.9, 1.4),
      new Vector3(0, targetY, 0),
      this.scene,
    );
    camera.attachControl(canvas, true);
    camera.minZ = 0.05;
    camera.lowerRadiusLimit = Math.max(maxDim * 0.7, 0.5);
    camera.upperRadiusLimit = Math.max(maxDim * 5, 6);
    camera.wheelDeltaPercentage = 0.02;

    const hemi = new HemisphericLight('isoHemi', new Vector3(0, 1, 0.5), this.scene);
    hemi.intensity = 0.95;

    const key = new PointLight('isoKey', new Vector3(2, 3, 3), this.scene);
    key.intensity = 0.85;

    const centered: ResolvedPlacement = {
      ...placement,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      scaleOverride: 1,
      spotlightConfig: null,
      pedestal: null, // Focus on the sculpture itself in isolated mode
    };

    void renderPlacementInScene(centered, this.scene, () => {}, { renderWallShadow: false });

    window.addEventListener('resize', this.onResize);
    this.engine.runRenderLoop(() => this.scene.render());
  }

  public dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.scene.dispose();
    this.engine.dispose();
  }
}
