import {
  AbstractMesh,
  Animation,
  Color4,
  CubicEase,
  EasingFunction,
  Engine,
  FreeCameraMouseInput,
  Scene,
  SceneLoader,
  TransformNode,
  UniversalCamera,
  Vector3,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import type { ProceduralGalleryConfig, Vector3 as Vec3Dto } from '@art-gallery/shared';
import type { ExhibitionPayload, ResolvedDecorationPlacement, ResolvedPlacement } from '../types.js';
import { renderPlacementInScene } from './ArtworkRenderer.js';
import {
  computeDistributedDecorationPositions,
  renderDecorationInScene,
} from './DecorationRenderer.js';
import { buildArchitecture } from './procedural/ArchitectureBuilder.js';
import { generateFloorPlan } from './procedural/FloorPlanGenerator.js';
import { buildLightingRig, type LightingRigHandle } from './procedural/LightingRig.js';

export interface SurfacePickResult {
  placementType: 'wall' | 'floor';
  position: Vec3Dto;
  rotation: Vec3Dto;
  surfaceMeshName: string;
}

export interface GalleryEngineCallbacks {
  onSelectPlacement?: (placement: ResolvedPlacement) => void;
  onRemovePlacement?: (placement: ResolvedPlacement) => void;
  onRemoveDecorationPlacement?: (placement: ResolvedDecorationPlacement) => void;
  onSurfacePick?: (pick: SurfacePickResult) => void;
}

const DEFAULT_ROOM: ProceduralGalleryConfig = {
  widthMeters: 12,
  depthMeters: 16,
  heightMeters: 4.6,
  wallMaterial: { albedoColor: '#f5f4f0', roughness: 0.86, metallic: 0, uvScale: 1 },
  floorMaterial: {
    albedoColor: '#6b7075',
    roughness: 0.26,
    metallic: 0.04,
    uvScale: 6,
    uScale: 6,
    vScale: 8,
    rotationDeg: 0,
    refractionIntensity: 0,
    indexOfRefraction: 1.5,
    clearCoatIntensity: 0.35,
    clearCoatRoughness: 0.16,
    floorPreset: 'charcoal_tiles',
  },
  ceilingMaterial: { albedoColor: '#fafafa', roughness: 0.9, metallic: 0, uvScale: 1 },
  lightingPreset: 'warm_museum',
  layoutType: 'enfilade',
  roomCount: 2,
  ceilingStyle: 'skylight_beams',
  skirtingHeightCm: 10,
  skirtingColor: '#3f3f46',
  trackRailsEnabled: true,
  shadowsEnabled: true,
  bloomEnabled: true,
  toneMapping: 'aces',
};

export class GalleryEngine {
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly camera: UniversalCamera;
  private readonly onResize = () => this.engine.resize();
  private readonly onContextMenu = (event: MouseEvent) => event.preventDefault();
  private cleanupPointerListeners: (() => void) | null = null;
  private lightingRig: LightingRigHandle | null = null;
  private floorMeshes: AbstractMesh[] = [];
  private wallMeshes: AbstractMesh[] = [];
  private placementNodes = new Map<string, TransformNode>();
  private decorationNodes = new Map<string, TransformNode>();
  private placements: ResolvedPlacement[] = [];
  private decorationPlacements: ResolvedDecorationPlacement[] = [];
  private editMode = false;
  private callbacks: GalleryEngineCallbacks;
  private apiBase: string;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    callbacks: GalleryEngineCallbacks = {},
    apiBase = '',
  ) {
    this.callbacks = callbacks;
    this.apiBase = apiBase;
    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: true, stencil: true });
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.96, 0.95, 0.93, 1);
    this.scene.collisionsEnabled = true;
    this.scene.gravity = new Vector3(0, -0.15, 0);

    this.canvas.tabIndex = 0;

    this.camera = new UniversalCamera('visitorCamera', new Vector3(0, 1.65, 5.5), this.scene);
    this.camera.setTarget(new Vector3(0, 1.65, 0));
    const mouseInput = this.camera.inputs.attached.mouse as FreeCameraMouseInput | undefined;
    if (mouseInput) {
      // Right mouse button rotates camera; left mouse button is reserved for interaction
      mouseInput.buttons = [2];
    }
    this.camera.attachControl(this.canvas, false);
    this.camera.speed = 0.22;
    this.camera.angularSensibility = 3500;
    this.camera.minZ = 0.1;
    this.camera.checkCollisions = true;
    this.camera.applyGravity = true;
    this.camera.ellipsoid = new Vector3(0.45, 0.85, 0.45);
    this.camera.keysUp.push(87); // W
    this.camera.keysDown.push(83); // S
    this.camera.keysLeft.push(65); // A
    this.camera.keysRight.push(68); // D

    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    this.setupPointerInteractions();
    this.canvas.focus();

    window.addEventListener('resize', this.onResize);
    this.engine.runRenderLoop(() => this.scene.render());
  }

  public setEditMode(enabled: boolean): void {
    this.editMode = enabled;
  }

  public async loadExhibition(payload: ExhibitionPayload): Promise<void> {
    this.clearSceneContent();
    this.placements = payload.placements;

    const { gallery, exhibition } = payload;
    const roomConfig = gallery.proceduralConfig ?? DEFAULT_ROOM;
    let defaultSpawn = gallery.modelMetadata.spawnPosition;
    let defaultRotY = gallery.modelMetadata.spawnRotationY;

    if (gallery.modelType === 'gltf' && gallery.modelAssetUrl) {
      await this.loadGltfRoom(gallery.modelAssetUrl, gallery.modelMetadata);
      const fallbackPlan = generateFloorPlan({ ...roomConfig, layoutType: 'single_hall', roomCount: 1 });
      this.lightingRig = buildLightingRig(fallbackPlan, roomConfig, [], this.camera, this.scene);
    } else {
      const plan = generateFloorPlan(roomConfig);
      const built = buildArchitecture(plan, roomConfig, this.scene, this.apiBase);
      this.floorMeshes = built.floorMeshes;
      this.wallMeshes = built.wallMeshes;
      this.lightingRig = buildLightingRig(plan, roomConfig, built.shadowCasters, this.camera, this.scene);
      defaultSpawn = plan.spawnPosition;
      defaultRotY = plan.spawnRotationY;

      // Distribute configured procedural decorations across rooms
      const decMap = new Map((payload.galleryDecorations ?? []).map((d) => [d.id, d]));
      for (const rule of roomConfig.decorations ?? []) {
        const dec = decMap.get(rule.decorationId);
        if (!dec) continue;
        const transforms = computeDistributedDecorationPositions(
          plan,
          dec.alignX,
          dec.alignZ,
          rule.count,
          dec.rotationYDeg,
        );
        for (let i = 0; i < transforms.length; i++) {
          const tr = transforms[i];
          const node = await renderDecorationInScene(
            `auto_${dec.id}_${i}`,
            dec,
            tr.position,
            tr.rotationYRad,
            1,
            this.scene,
          );
          for (const m of node.getChildMeshes()) this.lightingRig?.addShadowCaster(m);
          this.decorationNodes.set(`auto_${dec.id}_${i}`, node);
        }
      }
    }

    const spawn = exhibition.sceneConfig.spawnPositionOverride ?? defaultSpawn;
    const rotY = exhibition.sceneConfig.spawnRotationYOverride ?? defaultRotY;
    this.camera.position = new Vector3(spawn.x, spawn.y, spawn.z);
    this.camera.rotation = new Vector3(0, rotY, 0);

    for (const placement of payload.placements) {
      await this.addOrUpdatePlacement(placement);
    }

    this.decorationPlacements = [...(payload.decorationPlacements ?? [])];
    for (const decPlacement of this.decorationPlacements) {
      await this.addOrUpdateDecorationPlacement(decPlacement);
    }
  }

  public async addOrUpdateDecorationPlacement(placement: ResolvedDecorationPlacement): Promise<void> {
    this.decorationNodes.get(placement.id)?.dispose();
    const idx = this.decorationPlacements.findIndex((p) => p.id === placement.id);
    if (idx >= 0) {
      this.decorationPlacements[idx] = placement;
    } else {
      this.decorationPlacements.push(placement);
    }
    const rotY = placement.rotation.y || ((placement.decoration.rotationYDeg ?? 0) * Math.PI) / 180;
    const node = await renderDecorationInScene(
      placement.id,
      placement.decoration,
      placement.position,
      rotY,
      placement.scaleOverride,
      this.scene,
      placement.id,
    );
    for (const m of node.getChildMeshes()) this.lightingRig?.addShadowCaster(m);
    this.decorationNodes.set(placement.id, node);
  }

  public removeDecorationPlacement(placementId: string): void {
    this.decorationNodes.get(placementId)?.dispose();
    this.decorationNodes.delete(placementId);
    this.decorationPlacements = this.decorationPlacements.filter((p) => p.id !== placementId);
  }

  public async addOrUpdatePlacement(placement: ResolvedPlacement): Promise<void> {
    this.placementNodes.get(placement.id)?.dispose();
    const existingIdx = this.placements.findIndex((p) => p.id === placement.id);
    if (existingIdx >= 0) {
      this.placements[existingIdx] = placement;
    } else {
      this.placements.push(placement);
    }
    const node = await renderPlacementInScene(placement, this.scene, () => {});
    for (const childMesh of node.getChildMeshes()) {
      childMesh.receiveShadows = true;
      this.lightingRig?.addShadowCaster(childMesh);
    }
    this.placementNodes.set(placement.id, node);
  }

  public removePlacement(placementId: string): void {
    this.placementNodes.get(placementId)?.dispose();
    this.placementNodes.delete(placementId);
    this.placements = this.placements.filter((p) => p.id !== placementId);
  }

  public focusPlacement(placementId: string): void {
    const placement = this.placements.find((p) => p.id === placementId);
    if (!placement) return;

    const target = new Vector3(placement.position.x, Math.max(placement.position.y, 1.55), placement.position.z);
    const forward = new Vector3(Math.sin(placement.rotation.y), 0, Math.cos(placement.rotation.y));
    const viewDist = Math.max(placement.artwork.widthCm, placement.artwork.heightCm) / 100 * 1.45 + 1.1;
    const dest = target.add(forward.scale(viewDist));
    dest.y = 1.65;

    this.animateCameraTo(dest, target);
  }

  public async enableVR(): Promise<boolean> {
    if (!navigator.xr) return false;
    try {
      await this.scene.createDefaultXRExperienceAsync({
        floorMeshes: this.floorMeshes,
      });
      return true;
    } catch {
      return false;
    }
  }

  private clearSceneContent(): void {
    this.lightingRig?.dispose();
    this.lightingRig = null;
    for (const node of this.placementNodes.values()) node.dispose();
    this.placementNodes.clear();
    for (const node of this.decorationNodes.values()) node.dispose();
    this.decorationNodes.clear();
    this.decorationPlacements = [];
    for (const mesh of [...this.scene.meshes]) mesh.dispose();
    for (const light of [...this.scene.lights]) light.dispose();
    this.floorMeshes = [];
    this.wallMeshes = [];
  }

  private async loadGltfRoom(
    url: string,
    meta: ExhibitionPayload['gallery']['modelMetadata'],
  ): Promise<void> {
    const result = await SceneLoader.ImportMeshAsync('', '', url, this.scene);
    for (const mesh of result.meshes) {
      mesh.checkCollisions = true;
      mesh.receiveShadows = true;
      if (mesh.name.startsWith(meta.floorMeshPrefix)) {
        this.floorMeshes.push(mesh);
      } else if (mesh.name.startsWith(meta.wallMeshPrefix)) {
        this.wallMeshes.push(mesh);
      } else if (mesh.name.startsWith(meta.colliderMeshPrefix)) {
        mesh.isVisible = false;
      }
    }
  }

  private setupPointerInteractions(): void {
    let downX = 0;
    let downY = 0;
    let isPointerDown = false;

    const findPlacementId = (mesh: AbstractMesh | null): string | undefined => {
      let current: { metadata?: unknown; parent?: unknown } | null = mesh;
      while (current) {
        const id = (current.metadata as { placementId?: string } | null)?.placementId;
        if (id) return id;
        current = (current.parent as { metadata?: unknown; parent?: unknown } | null) ?? null;
      }
      return undefined;
    };

    const findDecorationPlacementId = (mesh: AbstractMesh | null): string | undefined => {
      let current: { metadata?: unknown; parent?: unknown } | null = mesh;
      while (current) {
        const id = (current.metadata as { decorationPlacementId?: string } | null)?.decorationPlacementId;
        if (id) return id;
        current = (current.parent as { metadata?: unknown; parent?: unknown } | null) ?? null;
      }
      return undefined;
    };

    const isInteractionEvent = (evt: PointerEvent): boolean =>
      evt.pointerType === 'touch' || evt.button === 0;

    const pickAtClient = (clientX: number, clientY: number) => {
      const rect = this.canvas.getBoundingClientRect();
      return this.scene.pick(
        clientX - rect.left,
        clientY - rect.top,
        (m) => m.isPickable && m.isVisible,
      );
    };

    const onPointerDown = (evt: PointerEvent) => {
      this.canvas.focus();
      if (!isInteractionEvent(evt)) return;
      isPointerDown = true;
      downX = evt.clientX;
      downY = evt.clientY;
    };

    const onPointerMove = (evt: PointerEvent) => {
      if (isPointerDown) return;
      const hoverPick = pickAtClient(evt.clientX, evt.clientY);
      const hoveredPlacement = findPlacementId(hoverPick?.pickedMesh ?? null);
      this.canvas.style.cursor = hoveredPlacement ? 'pointer' : 'default';
    };

    const onPointerUp = () => {
      isPointerDown = false;
    };

    // Handle left-click / tap on the native 'click' event so opening <dialog closedby="any">
    // via showModal() cannot be immediately light-dismissed by the same click's trailing event.
    const onClick = (evt: MouseEvent) => {
      if (evt.button !== 0) return;

      const dx = evt.clientX - downX;
      const dy = evt.clientY - downY;
      // Ignore drags; only treat short clicks/taps as selection
      if (Math.hypot(dx, dy) > 8) return;

      const pick = pickAtClient(evt.clientX, evt.clientY);
      if (!pick?.hit || !pick.pickedMesh || !pick.pickedPoint) return;

      const mesh = pick.pickedMesh;
      const decorationPlacementId = findDecorationPlacementId(mesh);
      if (decorationPlacementId && this.editMode) {
        const decPlacement = this.decorationPlacements.find((p) => p.id === decorationPlacementId);
        if (decPlacement) {
          this.callbacks.onRemoveDecorationPlacement?.(decPlacement);
        }
        return;
      }

      const placementId = findPlacementId(mesh);
      if (placementId) {
        const placement = this.placements.find((p) => p.id === placementId);
        if (placement) {
          if (this.editMode) {
            this.callbacks.onRemovePlacement?.(placement);
          } else {
            this.callbacks.onSelectPlacement?.(placement);
          }
        }
        return;
      }

      const isWall = this.wallMeshes.includes(mesh);
      const isFloor = this.floorMeshes.includes(mesh);

      if (this.editMode && (isWall || isFloor)) {
        const normal = pick.getNormal(true) ?? new Vector3(0, 0, 1);
        const rotY = isWall ? Math.atan2(normal.x, normal.z) : 0;
        this.callbacks.onSurfacePick?.({
          placementType: isWall ? 'wall' : 'floor',
          position: {
            x: Number(pick.pickedPoint.x.toFixed(3)),
            y: isWall ? Number(Math.max(1.5, pick.pickedPoint.y).toFixed(3)) : 0,
            z: Number(pick.pickedPoint.z.toFixed(3)),
          },
          rotation: { x: 0, y: Number(rotY.toFixed(3)), z: 0 },
          surfaceMeshName: mesh.name,
        });
        return;
      }

      // Guest click-to-move on floor (great for mobile & casual visitors)
      if (!this.editMode && isFloor) {
        const dest = new Vector3(pick.pickedPoint.x, Math.max(pick.pickedPoint.y + 1.65, 1.65), pick.pickedPoint.z);
        this.animateCameraTo(dest);
      }
    };

    this.canvas.addEventListener('pointerdown', onPointerDown);
    this.canvas.addEventListener('pointermove', onPointerMove);
    this.canvas.addEventListener('pointerup', onPointerUp);
    this.canvas.addEventListener('click', onClick);

    this.cleanupPointerListeners = () => {
      this.canvas.removeEventListener('pointerdown', onPointerDown);
      this.canvas.removeEventListener('pointermove', onPointerMove);
      this.canvas.removeEventListener('pointerup', onPointerUp);
      this.canvas.removeEventListener('click', onClick);
    };
  }

  private animateCameraTo(destination: Vector3, lookAtTarget?: Vector3): void {
    const ease = new CubicEase();
    ease.setEasingMode(EasingFunction.EASINGMODE_EASEINOUT);

    Animation.CreateAndStartAnimation(
      'camMove',
      this.camera,
      'position',
      60,
      36,
      this.camera.position.clone(),
      destination,
      Animation.ANIMATIONLOOPMODE_CONSTANT,
      ease,
    );

    if (lookAtTarget) {
      this.camera.setTarget(lookAtTarget);
    }
  }

  public dispose(): void {
    this.lightingRig?.dispose();
    this.lightingRig = null;
    window.removeEventListener('resize', this.onResize);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.cleanupPointerListeners?.();
    this.cleanupPointerListeners = null;
    this.scene.dispose();
    this.engine.dispose();
  }
}
