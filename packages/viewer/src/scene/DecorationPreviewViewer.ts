import {
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HemisphericLight,
  MeshBuilder,
  PBRMaterial,
  Scene,
  ShadowGenerator,
  Vector3,
} from '@babylonjs/core';
import type { DecorationSpec } from '../types.js';
import { renderDecorationInScene } from './DecorationRenderer.js';
import { applyEngineRenderQuality } from './renderQuality.js';

/**
 * Interactive 3D preview canvas for uploaded GLB or procedural decorations in the Backoffice.
 */
export class DecorationPreviewViewer {
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly onResize = () => applyEngineRenderQuality(this.engine);

  constructor(canvas: HTMLCanvasElement, decoration: DecorationSpec) {
    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: true }, true);
    applyEngineRenderQuality(this.engine);
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.95, 0.95, 0.94, 1);

    const camera = new ArcRotateCamera(
      'decorationPreviewCamera',
      Math.PI / 4,
      Math.PI / 2.6,
      3.2,
      new Vector3(0, 0.65, 0),
      this.scene,
    );
    camera.attachControl(canvas, true);
    camera.minZ = 0.05;
    camera.lowerRadiusLimit = 0.8;
    camera.upperRadiusLimit = 12;
    camera.wheelDeltaPercentage = 0.02;

    const hemi = new HemisphericLight('prevHemi', new Vector3(0, 1, 0), this.scene);
    hemi.intensity = 0.7;

    const key = new DirectionalLight('prevKey', new Vector3(0.45, -0.82, 0.35).normalize(), this.scene);
    key.position = new Vector3(-3, 6, -3);
    key.intensity = 1.4;
    key.autoUpdateExtends = true;
    key.autoCalcShadowZBounds = true;

    const floor = MeshBuilder.CreateDisc('prevFloor', { radius: 4.5, tessellation: 48 }, this.scene);
    floor.rotation.x = Math.PI / 2;
    const floorMat = new PBRMaterial('prevFloorMat', this.scene);
    floorMat.albedoColor = Color3.FromHexString('#ebeae6');
    floorMat.roughness = 0.7;
    floorMat.metallic = 0;
    floor.material = floorMat;
    floor.receiveShadows = true;

    let shadowGen: ShadowGenerator | null = null;
    try {
      shadowGen = new ShadowGenerator(1024, key);
      shadowGen.usePercentageCloserFiltering = true;
      shadowGen.bias = 0.0005;
    } catch {
      shadowGen = null;
    }

    const rotRad = ((decoration.rotationYDeg ?? 0) * Math.PI) / 180;
    void renderDecorationInScene('preview', decoration, { x: 0, y: 0, z: 0 }, rotRad, 1, this.scene).then(
      (node) => {
        for (const m of node.getChildMeshes()) {
          shadowGen?.addShadowCaster(m, true);
        }
      },
    );

    window.addEventListener('resize', this.onResize);
    this.engine.runRenderLoop(() => this.scene.render());
  }

  public dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.scene.dispose();
    this.engine.dispose();
  }
}
