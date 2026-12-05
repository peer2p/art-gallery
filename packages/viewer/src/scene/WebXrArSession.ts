import {
  Color3,
  Color4,
  Engine,
  FreeCamera,
  HemisphericLight,
  MeshBuilder,
  PointLight,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
  WebXRFeatureName,
  WebXRHitTest,
  type WebXRDefaultExperience,
} from '@babylonjs/core';
import type { ResolvedPlacement } from '../types.js';
import { renderPlacementInScene } from './ArtworkRenderer.js';
import { applyEngineRenderQuality } from './renderQuality.js';

export interface WebXrArSessionCallbacks {
  onStatusChange?: (status: 'starting' | 'active' | 'ended' | 'error') => void;
  onError?: (err: unknown) => void;
}

/**
 * Launches a dedicated Babylon.js WebXR `immersive-ar` session that allows the user
 * to detect a real-world surface via hit-testing and place the artwork at 1:1 physical scale.
 */
export class WebXrArSession {
  private readonly overlay: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private engine: Engine | null = null;
  private scene: Scene | null = null;
  private xr: WebXRDefaultExperience | null = null;
  private disposed = false;

  constructor(
    private readonly placement: ResolvedPlacement,
    private readonly apiBase: string,
    private readonly exitLabel: string,
    private readonly activeHint: string,
    private readonly callbacks: WebXrArSessionCallbacks = {},
  ) {
    this.overlay = document.createElement('div');
    this.overlay.className = 'ag-ar-session-overlay';
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'ag-ar-session-canvas';
    this.overlay.appendChild(this.canvas);

    const hud = document.createElement('div');
    hud.className = 'ag-ar-session-hud';
    const hintEl = document.createElement('span');
    hintEl.className = 'ag-ar-session-hint';
    hintEl.textContent = this.activeHint;
    const exitBtn = document.createElement('button');
    exitBtn.type = 'button';
    exitBtn.className = 'ag-btn ag-btn--secondary';
    exitBtn.textContent = this.exitLabel;
    exitBtn.addEventListener('click', () => {
      void this.dispose();
    });
    hud.append(hintEl, exitBtn);
    this.overlay.appendChild(hud);
  }

  public async start(): Promise<boolean> {
    if (this.disposed) return false;
    this.callbacks.onStatusChange?.('starting');
    document.body.appendChild(this.overlay);

    try {
      this.engine = new Engine(this.canvas, true, { alpha: true, preserveDrawingBuffer: false }, true);
      applyEngineRenderQuality(this.engine);
      this.scene = new Scene(this.engine);
      this.scene.clearColor = new Color4(0, 0, 0, 0);

      const camera = new FreeCamera('arCamera', new Vector3(0, 1.6, 0), this.scene);
      camera.minZ = 0.05;

      const hemi = new HemisphericLight('arHemi', new Vector3(0, 1, 0.3), this.scene);
      hemi.intensity = 1.0;
      const point = new PointLight('arKey', new Vector3(1.5, 2.5, 1.5), this.scene);
      point.intensity = 0.7;

      const artworkAnchor = new TransformNode('arArtworkAnchor', this.scene);
      artworkAnchor.setEnabled(false);

      const centered: ResolvedPlacement = {
        ...this.placement,
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scaleOverride: 1,
        spotlightConfig: null,
        pedestal: null,
      };
      const artworkNode = await renderPlacementInScene(centered, this.scene, () => {}, {
        renderWallShadow: false,
        apiBase: this.apiBase,
      });
      if (artworkNode) {
        artworkNode.parent = artworkAnchor;
      }

      const reticle = MeshBuilder.CreateTorus(
        'arReticle',
        { diameter: 0.22, thickness: 0.015, tessellation: 32 },
        this.scene,
      );
      const reticleMat = new StandardMaterial('arReticleMat', this.scene);
      reticleMat.emissiveColor = new Color3(1, 1, 1);
      reticleMat.disableLighting = true;
      reticle.material = reticleMat;
      reticle.isVisible = false;

      this.xr = await this.scene.createDefaultXRExperienceAsync({
        uiOptions: {
          sessionMode: 'immersive-ar',
          referenceSpaceType: 'local-floor',
        },
        optionalFeatures: true,
      });

      const fm = this.xr.baseExperience.featuresManager;
      const hitTest = fm.enableFeature(WebXRFeatureName.HIT_TEST, 'latest', {
        offsetRay: new Vector3(0, 0, -1),
      }) as WebXRHitTest | null;

      let lastHitPosition: Vector3 | null = null;
      hitTest?.onHitTestResultObservable.add((results) => {
        if (results.length > 0) {
          reticle.isVisible = true;
          const pos = new Vector3();
          results[0].transformationMatrix.decompose(undefined, undefined, pos);
          reticle.position.copyFrom(pos);
          lastHitPosition = pos;
        } else {
          reticle.isVisible = false;
        }
      });

      this.scene.onPointerDown = () => {
        if (!lastHitPosition || !this.xr) return;
        const heightOffset =
          this.placement.artwork.kind === 'sculpture'
            ? 0
            : Math.max(0.1, this.placement.artwork.heightCm / 200);
        artworkAnchor.position.set(lastHitPosition.x, lastHitPosition.y + heightOffset, lastHitPosition.z);

        const camPos = this.xr.baseExperience.camera.position;
        const dx = camPos.x - artworkAnchor.position.x;
        const dz = camPos.z - artworkAnchor.position.z;
        artworkAnchor.rotation.set(0, Math.atan2(dx, dz), 0);
        artworkAnchor.setEnabled(true);
      };

      this.xr.baseExperience.sessionManager.onXRSessionEnded.add(() => {
        void this.dispose();
      });

      this.engine.runRenderLoop(() => {
        this.scene?.render();
      });

      await this.xr.baseExperience.enterXRAsync('immersive-ar', 'local-floor');
      this.callbacks.onStatusChange?.('active');
      return true;
    } catch (err) {
      this.callbacks.onError?.(err);
      this.callbacks.onStatusChange?.('error');
      await this.dispose();
      return false;
    }
  }

  public async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    try {
      if (this.xr?.baseExperience) {
        await this.xr.baseExperience.exitXRAsync();
      }
    } catch {
      // Ignore XR exit error if session already closed
    }
    this.scene?.dispose();
    this.engine?.dispose();
    this.overlay.remove();
    this.callbacks.onStatusChange?.('ended');
  }
}
