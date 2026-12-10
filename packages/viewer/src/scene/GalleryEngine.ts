import {
  AbstractMesh,
  Color3,
  Color4,
  Engine,
  FreeCameraMouseInput,
  HighlightLayer,
  LinesMesh,
  Mesh,
  MeshBuilder,
  PositionGizmo,
  RotationGizmo,
  ScaleGizmo,
  Scene,
  SceneLoader,
  StandardMaterial,
  TransformNode,
  UniversalCamera,
  UtilityLayerRenderer,
  Vector3,
  type WebXRDefaultExperience,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import type {
  ArtworkTitleTextConfig,
  DecorationHotspotConfig,
  ProceduralGalleryConfig,
  TourOrderMode,
  Vector3 as Vec3Dto,
} from '@art-gallery/shared';
import type { DecorationSpec, ExhibitionPayload, ResolvedDecorationPlacement, ResolvedPlacement } from '../types.js';
import { renderPlacementInScene } from './ArtworkRenderer.js';
import {
  ArtworkStreamManager,
  isMobileOrIosBrowser,
  snapshotBabylonCamera,
} from './ArtworkStreamManager.js';
import {
  computeDistributedDecorationPositions,
  renderDecorationInScene,
} from './DecorationRenderer.js';
import {
  clampDecorationToRoomAndWalls,
  computeAlignedArtworkPosition,
  computeArtworkPreviewBounds,
  computeRotatedHalfExtents,
  DEFAULT_REFERENCE_LINES,
  getProceduralDecorationFootprint,
  stepRotationDeg,
  wallSegmentToObstacle,
  type ArtworkAlignMode,
  type ArtworkPreviewBounds,
  type ArtworkPreviewSpec,
  type ClampedDecorationPosition,
  type GuideGridOptions,
  type WallObstacle,
} from './PlacementHelpers.js';
import { buildArchitecture } from './procedural/ArchitectureBuilder.js';
import { generateFloorPlan, type FloorPlan } from './procedural/FloorPlanGenerator.js';
import { applyEngineRenderQuality } from './renderQuality.js';
import { isVrSupported } from './vrSupport.js';
import { buildLightingRig, type LightingRigHandle } from './procedural/LightingRig.js';
import {
  CameraTourController,
  computeArtworkViewpoint,
  DEFAULT_EYE_HEIGHT_METERS,
  sortPlacementsForTour,
  type CameraPose,
  type GuidedTourConfig,
  type GuidedTourState,
} from './CameraTourController.js';
import {
  CameraIntroController,
  computeIntroStartPosition,
  DEFAULT_INTRO_DURATION_SECONDS,
  type IntroStartOptions,
} from './SceneIntro.js';
import {
  DEFAULT_AUTO_HANG_OPTIONS,
  normalizeMediumKey,
  planAutoHanging,
  type AutoHangArtworkCandidate,
  type AutoHangContext,
  type AutoHangOptions,
  type AutoHangPlanResult,
  type AutoHangSortOrder,
  type AutoHangVerticalAlign,
  type ExistingWallPlacement,
  type PlannedWallPlacement,
} from './AutoHangPlanner.js';

export {
  clampDecorationToRoomAndWalls,
  computeAlignedArtworkPosition,
  computeArtworkPreviewBounds,
  computeRotatedHalfExtents,
  DEFAULT_AUTO_HANG_OPTIONS,
  DEFAULT_REFERENCE_LINES,
  getProceduralDecorationFootprint,
  normalizeMediumKey,
  planAutoHanging,
  stepRotationDeg,
  wallSegmentToObstacle,
  type ArtworkAlignMode,
  type ArtworkPreviewBounds,
  type ArtworkPreviewSpec,
  type AutoHangArtworkCandidate,
  type AutoHangContext,
  type AutoHangOptions,
  type AutoHangPlanResult,
  type AutoHangSortOrder,
  type AutoHangVerticalAlign,
  type ClampedDecorationPosition,
  type ExistingWallPlacement,
  type GuideGridOptions,
  type PlannedWallPlacement,
  type WallObstacle,
};

export type EditCategory = 'artworks' | 'decorations';
export type DecorationToolMode = 'select' | 'place';
export type GizmoMode = 'position' | 'rotation' | 'scale';

export interface DecorationTransformUpdate {
  position?: Vec3Dto;
  rotation?: Vec3Dto;
  scaleOverride?: number;
}

export interface PlacementTransformUpdate {
  position?: Vec3Dto;
  rotation?: Vec3Dto;
  scaleOverride?: number;
}

export interface SurfacePickResult {
  placementType: 'wall' | 'floor';
  position: Vec3Dto;
  rotation: Vec3Dto;
  normal?: Vec3Dto;
  surfaceMeshName: string;
  wallHeightMeters?: number;
}

export const TOUCH_LOOK_SENSITIVITY_RAD_PER_PX = 0.0042;
export const MAX_CAMERA_PITCH_RAD = Math.PI * 0.42;

/**
 * Applies a 1-finger touch drag delta (in CSS pixels) to camera pitch (`x`) and yaw (`y`).
 * By default (`invert = false`), swiping turns the camera in the swipe direction (swipe up -> look up,
 * swipe right -> look right). When `invert = true`, swiping drags the scene instead.
 */
export function applyTouchLookDelta(
  current: { x: number; y: number },
  deltaX: number,
  deltaY: number,
  invert = false,
  sensitivity = TOUCH_LOOK_SENSITIVITY_RAD_PER_PX,
): { x: number; y: number } {
  const sign = invert ? -1 : 1;
  const nextX = Math.max(
    -MAX_CAMERA_PITCH_RAD,
    Math.min(MAX_CAMERA_PITCH_RAD, current.x + sign * deltaY * sensitivity),
  );
  const nextY = current.y + sign * deltaX * sensitivity;
  return { x: nextX, y: nextY };
}

export interface GalleryEngineCallbacks {
  onSelectPlacement?: (placement: ResolvedPlacement) => void;
  onSelectEditPlacement?: (placement: ResolvedPlacement) => void;
  onTransformPlacement?: (placement: ResolvedPlacement, update: PlacementTransformUpdate) => void;
  onRemovePlacement?: (placement: ResolvedPlacement) => void;
  onSelectDecorationPlacement?: (placement: ResolvedDecorationPlacement) => void;
  onMoveDecorationPlacement?: (placement: ResolvedDecorationPlacement, position: Vec3Dto) => void;
  onTransformDecorationPlacement?: (placement: ResolvedDecorationPlacement, update: DecorationTransformUpdate) => void;
  onRemoveDecorationPlacement?: (placement: ResolvedDecorationPlacement) => void;
  onSelectHotspot?: (hotspot: DecorationHotspotConfig) => void;
  onSurfacePick?: (pick: SurfacePickResult) => void;
  onGuidedTourStateChange?: (state: GuidedTourState, currentIndex: number) => void;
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
  skirtingMaterial: { albedoColor: '#3f3f46', roughness: 0.55, metallic: 0.05, uvScale: 1 },
  trackRailsEnabled: true,
  shadowsEnabled: true,
  bloomEnabled: true,
  toneMapping: 'aces',
};

export class GalleryEngine {
  private readonly engine: Engine;
  private readonly scene: Scene;
  private readonly camera: UniversalCamera;
  private readonly onResize = () => applyEngineRenderQuality(this.engine);
  private readonly onContextMenu = (event: MouseEvent) => event.preventDefault();
  private cleanupPointerListeners: (() => void) | null = null;
  private lightingRig: LightingRigHandle | null = null;
  private xrExperience: WebXRDefaultExperience | null = null;
  private floorMeshes: AbstractMesh[] = [];
  private wallMeshes: AbstractMesh[] = [];
  private placementNodes = new Map<string, TransformNode>();
  private decorationNodes = new Map<string, TransformNode>();
  private placements: ResolvedPlacement[] = [];
  private decorationPlacements: ResolvedDecorationPlacement[] = [];
  private artworkTitleText: ArtworkTitleTextConfig | null = null;
  private editMode = false;
  private editCategory: EditCategory = 'artworks';
  private decorationToolMode: DecorationToolMode = 'select';
  private gizmoMode: GizmoMode = 'position';
  private hotspotHighlightLayer: HighlightLayer | null = null;
  private utilityLayer: UtilityLayerRenderer | null = null;
  private positionGizmo: PositionGizmo | null = null;
  private rotationGizmo: RotationGizmo | null = null;
  private scaleGizmo: ScaleGizmo | null = null;
  private isDraggingGizmo = false;
  private currentPlan: FloorPlan | null = null;
  private wallObstacles: WallObstacle[] = [];
  private wallHeightMeters = 4.6;
  private guideGridOptions: GuideGridOptions = {
    enabled: false,
    alignMode: 'eye_level',
    referenceLineMeters: DEFAULT_REFERENCE_LINES.eye_level,
    gridStepMeters: 0.25,
    snapHorizontal: true,
  };
  private guideGridMeshes: LinesMesh[] = [];
  private artworkPreviewSpec: ArtworkPreviewSpec | null = null;
  private artworkPreviewBounds: ArtworkPreviewBounds | null = null;
  private artworkPreviewNode: TransformNode | null = null;
  private artworkPreviewMat: StandardMaterial | null = null;
  private lastHoverArtworkSurface: {
    placementType: 'wall' | 'floor';
    x: number;
    y: number;
    z: number;
    rotationY: number;
    wallHeightMeters: number;
  } | null = null;
  private decorationPreviewSpec: DecorationSpec | null = null;
  private decorationPreviewRotDeg = 0;
  private decorationPreviewNode: TransformNode | null = null;
  private decorationPreviewMat: StandardMaterial | null = null;
  private lastHoverFloorPoint: { x: number; z: number } | null = null;
  private selectedDecorationPlacementId: string | null = null;
  private selectedPlacementId: string | null = null;
  private selectionRingMesh: Mesh | null = null;
  private readonly tourController: CameraTourController;
  private readonly introController = new CameraIntroController();
  private readonly streamingEnabled: boolean;
  private readonly artworkStreamManager: ArtworkStreamManager;
  private isBulkLoading = false;
  private pendingIntroStart: { x: number; y: number; z: number } | null = null;
  private disposed = false;
  private guidedTourConfig: GuidedTourConfig = { speed: 1.2, dwellSeconds: 5 };
  private tourOrderMode: TourOrderMode = 'room_clockwise';
  private invertTouchControls = false;
  private spawnPosition: { x: number; y: number; z: number } = { x: 0, y: 1.65, z: 0 };
  private spawnRotationY = 0;
  private readonly onManualKeyDown = (event: KeyboardEvent) => {
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const isNavKey =
      event.code === 'KeyW' ||
      event.code === 'KeyA' ||
      event.code === 'KeyS' ||
      event.code === 'KeyD' ||
      event.code === 'ArrowUp' ||
      event.code === 'ArrowDown' ||
      event.code === 'ArrowLeft' ||
      event.code === 'ArrowRight';
    if (!isNavKey) return;
    if (this.tourController.isAnimating() || this.introController.isActive()) {
      this.interruptAutomatedCamera();
    }
  };
  private callbacks: GalleryEngineCallbacks;
  private apiBase: string;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    callbacks: GalleryEngineCallbacks = {},
    apiBase = '',
  ) {
    this.callbacks = callbacks;
    this.apiBase = apiBase;
    this.tourController = new CameraTourController({
      onTourStateChange: (state, index) => {
        this.callbacks.onGuidedTourStateChange?.(state, index);
      },
    });
    // Disable preserveDrawingBuffer & alpha so Windows 11 / Chromium ANGLE (D3D11)
    // uses the tear-free DXGI Flip-Model / DirectComposition swapchain instead of per-frame copies.
    this.engine = new Engine(
      canvas,
      true,
      {
        preserveDrawingBuffer: false,
        alpha: false,
        desynchronized: false,
        powerPreference: 'high-performance',
        stencil: true,
      },
      true,
    );
    applyEngineRenderQuality(this.engine);
    this.scene = new Scene(this.engine);
    // GalleryEngine runs its own throttled hover picking and manages canvas cursor state directly;
    // disable Babylon's redundant per-move picking pass and internal cursor resets (which would
    // otherwise overwrite our cursor between throttled hover picks).
    this.scene.skipPointerMovePicking = true;
    this.scene.doNotHandleCursors = true;
    this.streamingEnabled = isMobileOrIosBrowser();
    this.artworkStreamManager = new ArtworkStreamManager(this.scene);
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
    // Replace Babylon's default FreeCameraTouchInput with our custom 1-finger touch-look drag
    // in setupPointerInteractions so touch drag rotates smoothly while tap-to-walk & tap-to-select still work.
    this.camera.inputs.removeByType('FreeCameraTouchInput');
    this.camera.attachControl(this.canvas, false);
    this.camera.speed = 0.13;
    this.camera.angularSensibility = 3500;
    this.camera.minZ = 0.1;
    this.camera.maxZ = 250;
    this.camera.checkCollisions = true;
    this.camera.applyGravity = true;
    this.camera.ellipsoid = new Vector3(0.45, 0.85, 0.45);
    this.camera.keysUp.push(87); // W
    this.camera.keysDown.push(83); // S
    this.camera.keysLeft.push(65); // A
    this.camera.keysRight.push(68); // D

    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onManualKeyDown);
    this.setupPointerInteractions();
    this.canvas.focus();

    this.scene.onBeforeRenderObservable.add(() => {
      if (this.streamingEnabled && !this.isBulkLoading && this.artworkStreamManager.shouldUpdateNow()) {
        this.artworkStreamManager.update(snapshotBabylonCamera(this.camera));
      }

      if (this.introController.isActive()) {
        this.camera.applyGravity = false;
        this.camera.cameraDirection.setAll(0);
        this.camera.cameraRotation.setAll(0);

        const dtSec = Math.max(0, this.engine.getDeltaTime() / 1000);
        const nextPose = this.introController.step(dtSec);
        if (nextPose) {
          this.camera.position.set(nextPose.position.x, nextPose.position.y, nextPose.position.z);
          this.camera.rotation.set(nextPose.pitch, nextPose.yaw, 0);
        }
        if (!this.introController.isActive()) {
          this.camera.applyGravity = true;
        }
        return;
      }

      if (!this.tourController.isAnimating()) {
        this.camera.applyGravity = true;
        return;
      }
      this.camera.applyGravity = false;
      this.camera.cameraDirection.setAll(0);
      this.camera.cameraRotation.setAll(0);

      const dtSec = Math.max(0, this.engine.getDeltaTime() / 1000);
      const nextPose = this.tourController.step(dtSec, this.getCameraPose());
      if (nextPose) {
        this.camera.position.set(nextPose.position.x, nextPose.position.y, nextPose.position.z);
        this.camera.rotation.set(nextPose.pitch, nextPose.yaw, 0);
      }
      if (!this.tourController.isAnimating()) {
        this.camera.applyGravity = true;
      }
    });

    window.addEventListener('resize', this.onResize);
    this.engine.runRenderLoop(() => this.scene.render());
  }

  public setEditMode(enabled: boolean): void {
    this.editMode = enabled;
    if (enabled) {
      this.setDynamicNodesFrozen(false);
    } else {
      this.disposeGuideGrid();
      this.disposeArtworkPreview();
      this.disposeDecorationPreview();
      this.setSelectedDecorationPlacement(null);
      this.setDynamicNodesFrozen(true);
      this.lightingRig?.refreshShadows();
    }
  }

  private freezeNodeMeshes(node: TransformNode, frozen: boolean): void {
    if (frozen) {
      node.computeWorldMatrix(true);
    }
    for (const mesh of node.getChildMeshes()) {
      if (frozen) {
        mesh.computeWorldMatrix(true);
        mesh.freezeWorldMatrix();
      } else {
        mesh.unfreezeWorldMatrix();
      }
    }
  }

  private setDynamicNodesFrozen(frozen: boolean): void {
    for (const node of this.placementNodes.values()) {
      this.freezeNodeMeshes(node, frozen);
    }
    for (const node of this.decorationNodes.values()) {
      this.freezeNodeMeshes(node, frozen);
    }
  }

  public setEditCategory(category: EditCategory): void {
    this.editCategory = category;
    if (category !== 'artworks') {
      this.disposeArtworkPreview();
      this.setSelectedPlacement(null);
    } else if (this.artworkPreviewSpec) {
      if (!this.artworkPreviewNode) {
        this.rebuildArtworkPreviewMesh();
      }
      if (this.lastHoverArtworkSurface) {
        this.updateArtworkPreviewAt(this.lastHoverArtworkSurface);
      }
    }
    if (category !== 'decorations') {
      this.disposeDecorationPreview();
      this.setSelectedDecorationPlacement(null);
    } else if (this.decorationPreviewSpec && this.lastHoverFloorPoint) {
      this.updateDecorationPreviewAt(this.lastHoverFloorPoint.x, this.lastHoverFloorPoint.z);
    }
  }

  public setGuideGrid(options: GuideGridOptions): void {
    this.guideGridOptions = { ...options };
    this.rebuildGuideGrid();
    if (
      this.editMode &&
      this.editCategory === 'artworks' &&
      this.artworkPreviewNode?.isEnabled() &&
      this.lastHoverArtworkSurface
    ) {
      this.updateArtworkPreviewAt(this.lastHoverArtworkSurface);
    }
  }

  public setArtworkPreview(spec: ArtworkPreviewSpec | null): void {
    this.artworkPreviewSpec = spec;
    if (!spec || this.editCategory !== 'artworks') {
      this.artworkPreviewBounds = null;
      this.disposeArtworkPreview();
      return;
    }
    this.artworkPreviewBounds = computeArtworkPreviewBounds(spec);
    this.rebuildArtworkPreviewMesh();
    if (this.lastHoverArtworkSurface) {
      this.updateArtworkPreviewAt(this.lastHoverArtworkSurface);
    }
  }

  public getWallHeightMeters(): number {
    return this.wallHeightMeters;
  }

  public getAutoHangContext(): AutoHangContext {
    const existingWallPlacements: ExistingWallPlacement[] = this.placements
      .filter((p) => p.placementType === 'wall')
      .map((p) => {
        const bounds = computeArtworkPreviewBounds({
          kind: p.artwork.kind === 'sculpture' ? 'sculpture' : 'painting',
          widthCm: Number(p.artwork.widthCm ?? 80),
          heightCm: Number(p.artwork.heightCm ?? 80),
          depthCm: Number(p.artwork.depthCm ?? 2),
          frame: p.frame
            ? {
                type: p.frame.type === 'gltf' ? 'gltf' : 'procedural',
                profileWidthCm: Number(p.frame.profileWidthCm ?? 0),
                profileDepthCm: Number(p.frame.profileDepthCm ?? 0),
                matboardWidthCm: Number(p.frame.matboardWidthCm ?? 0),
                paddingCm: Number(p.frame.paddingCm ?? 0),
              }
            : null,
        });
        return {
          id: p.id,
          artworkId: p.artworkId,
          medium: p.artwork.medium ?? null,
          position: p.position,
          rotation: p.rotation,
          surfaceMeshName: p.surfaceMeshName ?? null,
          outerWidthMeters: bounds.outerWidth * (p.scaleOverride || 1),
        };
      });

    return {
      floorPlan: this.currentPlan,
      existingWallPlacements,
      spawnPosition: { ...this.spawnPosition },
      spawnRotationY: this.spawnRotationY,
      wallHeightMeters: this.wallHeightMeters,
    };
  }

  public resize(): void {
    applyEngineRenderQuality(this.engine);
  }

  public setDecorationToolMode(mode: DecorationToolMode): void {
    this.decorationToolMode = mode;
    if (mode === 'select') {
      this.disposeDecorationPreview();
    } else if (this.editMode && this.editCategory === 'decorations' && this.decorationPreviewSpec) {
      this.setSelectedDecorationPlacement(null);
      if (this.decorationPreviewSpec.type === 'gltf' || this.decorationPreviewSpec.type === 'procedural') {
        this.rebuildDecorationPreviewMesh();
        if (this.lastHoverFloorPoint) {
          this.updateDecorationPreviewAt(this.lastHoverFloorPoint.x, this.lastHoverFloorPoint.z);
        }
      }
    }
  }

  public setDecorationPreview(spec: DecorationSpec | null, rotationYDeg: number): void {
    this.decorationPreviewSpec = spec;
    this.decorationPreviewRotDeg = stepRotationDeg(rotationYDeg, 0);
    if (!spec || this.editCategory !== 'decorations' || this.decorationToolMode !== 'place') {
      this.disposeDecorationPreview();
      return;
    }
    if (spec.type === 'decal' || spec.type === 'video' || spec.type === 'text_mesh') {
      this.disposeDecorationPreview();
      return;
    }
    this.rebuildDecorationPreviewMesh();
    if (this.lastHoverFloorPoint) {
      this.updateDecorationPreviewAt(this.lastHoverFloorPoint.x, this.lastHoverFloorPoint.z);
    }
  }

  public setGizmoMode(mode: GizmoMode): void {
    this.gizmoMode = mode;
    if (this.selectedDecorationPlacementId || this.selectedPlacementId) {
      this.attachActiveGizmoToSelected();
    }
  }

  private detachAllGizmos(): void {
    if (this.positionGizmo) this.positionGizmo.attachedNode = null;
    if (this.rotationGizmo) this.rotationGizmo.attachedNode = null;
    if (this.scaleGizmo) this.scaleGizmo.attachedNode = null;
  }

  private attachActiveGizmoToSelected(): void {
    this.detachAllGizmos();
    if (!this.editMode) return;

    let node: TransformNode | undefined;
    if (this.editCategory === 'decorations' && this.selectedDecorationPlacementId) {
      node = this.decorationNodes.get(this.selectedDecorationPlacementId);
    } else if (this.editCategory === 'artworks' && this.selectedPlacementId) {
      node = this.placementNodes.get(this.selectedPlacementId);
    }
    if (!node) return;

    if (!this.utilityLayer) {
      this.utilityLayer = new UtilityLayerRenderer(this.scene);
    }

    const onDragStart = () => {
      this.isDraggingGizmo = true;
    };

    const finishDrag = () => {
      setTimeout(() => {
        this.isDraggingGizmo = false;
      }, 50);
    };

    if (this.gizmoMode === 'position') {
      if (!this.positionGizmo) {
        this.positionGizmo = new PositionGizmo(this.utilityLayer);
        this.positionGizmo.scaleRatio = 0.85;
        this.positionGizmo.updateGizmoRotationToMatchAttachedMesh = false;
        this.positionGizmo.onDragStartObservable.add(onDragStart);
        this.positionGizmo.onDragEndObservable.add(() => {
          finishDrag();
          if (this.selectedPlacementId) {
            const selPlacement = this.placements.find((p) => p.id === this.selectedPlacementId);
            const selNode = this.placementNodes.get(this.selectedPlacementId);
            if (!selPlacement || !selNode) return;
            const nextPos: Vec3Dto = {
              x: Number(selNode.position.x.toFixed(4)),
              y: Number(Math.max(0, selNode.position.y).toFixed(4)),
              z: Number(selNode.position.z.toFixed(4)),
            };
            selNode.position.y = nextPos.y;
            selPlacement.position = nextPos;
            if (this.selectionRingMesh) {
              this.selectionRingMesh.position.x = nextPos.x;
              this.selectionRingMesh.position.z = nextPos.z;
            }
            this.callbacks.onTransformPlacement?.(selPlacement, { position: nextPos });
            this.lightingRig?.refreshShadows();
            return;
          }
          const selId = this.selectedDecorationPlacementId;
          if (!selId) return;
          const selPlacement = this.decorationPlacements.find((p) => p.id === selId);
          const selNode = this.decorationNodes.get(selId);
          if (!selPlacement || !selNode) return;
          const nextPos: Vec3Dto = {
            x: Number(selNode.position.x.toFixed(4)),
            y: Number(Math.max(0, selNode.position.y).toFixed(4)),
            z: Number(selNode.position.z.toFixed(4)),
          };
          selNode.position.y = nextPos.y;
          selPlacement.position = nextPos;
          if (this.selectionRingMesh) {
            this.selectionRingMesh.position.x = nextPos.x;
            this.selectionRingMesh.position.z = nextPos.z;
          }
          this.callbacks.onMoveDecorationPlacement?.(selPlacement, nextPos);
          this.callbacks.onTransformDecorationPlacement?.(selPlacement, { position: nextPos });
          this.lightingRig?.refreshShadows();
        });
      }
      this.positionGizmo.attachedNode = node;
    } else if (this.gizmoMode === 'rotation') {
      if (!this.rotationGizmo) {
        this.rotationGizmo = new RotationGizmo(this.utilityLayer);
        this.rotationGizmo.scaleRatio = 0.85;
        this.rotationGizmo.updateGizmoRotationToMatchAttachedMesh = false;
        const handleRotDragEnd = () => {
          finishDrag();
          if (this.selectedPlacementId) {
            const selPlacement = this.placements.find((p) => p.id === this.selectedPlacementId);
            const selNode = this.placementNodes.get(this.selectedPlacementId);
            if (!selPlacement || !selNode) return;
            const euler = selNode.rotationQuaternion ? selNode.rotationQuaternion.toEulerAngles() : selNode.rotation;
            const nextRot: Vec3Dto = {
              x: Number(euler.x.toFixed(4)),
              y: Number(euler.y.toFixed(4)),
              z: Number(euler.z.toFixed(4)),
            };
            selNode.rotationQuaternion = null;
            selNode.rotation.set(nextRot.x, nextRot.y, nextRot.z);
            selPlacement.rotation = nextRot;
            this.callbacks.onTransformPlacement?.(selPlacement, { rotation: nextRot });
            this.lightingRig?.refreshShadows();
            return;
          }
          const selId = this.selectedDecorationPlacementId;
          if (!selId) return;
          const selPlacement = this.decorationPlacements.find((p) => p.id === selId);
          const selNode = this.decorationNodes.get(selId);
          if (!selPlacement || !selNode) return;
          const euler = selNode.rotationQuaternion ? selNode.rotationQuaternion.toEulerAngles() : selNode.rotation;
          const nextRot: Vec3Dto = {
            x: Number(euler.x.toFixed(4)),
            y: Number(euler.y.toFixed(4)),
            z: Number(euler.z.toFixed(4)),
          };
          selNode.rotationQuaternion = null;
          selNode.rotation.set(nextRot.x, nextRot.y, nextRot.z);
          selPlacement.rotation = nextRot;
          this.callbacks.onTransformDecorationPlacement?.(selPlacement, { rotation: nextRot });
          this.lightingRig?.refreshShadows();
        };
        this.rotationGizmo.onDragStartObservable.add(onDragStart);
        this.rotationGizmo.onDragEndObservable.add(handleRotDragEnd);
      }
      this.rotationGizmo.attachedNode = node;
    } else if (this.gizmoMode === 'scale') {
      if (!this.scaleGizmo) {
        this.scaleGizmo = new ScaleGizmo(this.utilityLayer);
        this.scaleGizmo.scaleRatio = 0.85;
        this.scaleGizmo.onDragStartObservable.add(onDragStart);
        this.scaleGizmo.onDragEndObservable.add(() => {
          finishDrag();
          if (this.selectedPlacementId) {
            const selPlacement = this.placements.find((p) => p.id === this.selectedPlacementId);
            const selNode = this.placementNodes.get(this.selectedPlacementId);
            if (!selPlacement || !selNode) return;
            const scaleTarget =
              selNode.getChildTransformNodes(true).find((n) => n.name === `sculpture_pivot_${this.selectedPlacementId}`) ??
              selNode;
            const avgScale =
              (Math.abs(scaleTarget.scaling.x) + Math.abs(scaleTarget.scaling.y) + Math.abs(scaleTarget.scaling.z)) / 3;
            const nextScaleOverride = Number(Math.max(0.05, Math.min(20, avgScale)).toFixed(4));
            scaleTarget.scaling.setAll(nextScaleOverride);
            selPlacement.scaleOverride = nextScaleOverride;
            this.callbacks.onTransformPlacement?.(selPlacement, { scaleOverride: nextScaleOverride });
            this.lightingRig?.refreshShadows();
            return;
          }
          const selId = this.selectedDecorationPlacementId;
          if (!selId) return;
          const selPlacement = this.decorationPlacements.find((p) => p.id === selId);
          const selNode = this.decorationNodes.get(selId);
          if (!selPlacement || !selNode) return;
          const avgScale = (Math.abs(selNode.scaling.x) + Math.abs(selNode.scaling.y) + Math.abs(selNode.scaling.z)) / 3;
          const isRootScaled =
            selPlacement.decoration.type === 'procedural' && !selPlacement.decoration.modelAssetUrl;
          const baseScale = isRootScaled ? Math.max(0.01, selPlacement.decoration.scale || 1) : 1;
          const prevOverride = selPlacement.scaleOverride || 1;
          const computed = isRootScaled ? avgScale / baseScale : prevOverride * avgScale;
          const nextScaleOverride = Number(Math.max(0.05, Math.min(50, computed)).toFixed(4));
          selPlacement.scaleOverride = nextScaleOverride;
          this.callbacks.onTransformDecorationPlacement?.(selPlacement, { scaleOverride: nextScaleOverride });
          this.lightingRig?.refreshShadows();
        });
      }
      const scaleNode =
        this.editCategory === 'artworks' && this.selectedPlacementId
          ? node.getChildTransformNodes(true).find((n) => n.name === `sculpture_pivot_${this.selectedPlacementId}`) ?? node
          : node;
      this.scaleGizmo.attachedNode = scaleNode;
    }
  }

  public setSelectedDecorationPlacement(placementId: string | null): void {
    this.selectedPlacementId = null;
    this.selectedDecorationPlacementId = placementId;
    this.selectionRingMesh?.dispose();
    this.selectionRingMesh = null;
    this.detachAllGizmos();

    if (!placementId) return;
    const placement = this.decorationPlacements.find((p) => p.id === placementId);
    if (!placement) return;

    this.attachActiveGizmoToSelected();

    const fp = getProceduralDecorationFootprint(placement.decoration.proceduralKind);
    const scale = Math.max(0.01, (placement.decoration.scale || 1) * (placement.scaleOverride || 1));
    const radius = Math.max(fp.width, fp.depth) * scale * 0.55 + 0.14;
    const ring = MeshBuilder.CreateTorus(
      'editor_dec_selection_ring',
      { diameter: radius * 2, thickness: 0.045, tessellation: 36 },
      this.scene,
    );
    ring.position = new Vector3(placement.position.x, 0.03, placement.position.z);
    const mat = new StandardMaterial('editor_dec_selection_mat', this.scene);
    mat.diffuseColor = new Color3(0.96, 0.62, 0.04);
    mat.emissiveColor = new Color3(0.96, 0.62, 0.04);
    mat.disableLighting = true;
    ring.material = mat;
    ring.isPickable = false;
    this.selectionRingMesh = ring;
  }

  public setSelectedPlacement(placementId: string | null): void {
    this.selectedDecorationPlacementId = null;
    this.selectedPlacementId = placementId;
    this.selectionRingMesh?.dispose();
    this.selectionRingMesh = null;
    this.detachAllGizmos();

    if (!placementId) return;
    const placement = this.placements.find((p) => p.id === placementId);
    if (!placement) return;

    this.attachActiveGizmoToSelected();

    const scale = Math.max(0.05, placement.scaleOverride || 1);
    const scW = Math.max(0.3, placement.artwork.widthCm / 100) * scale;
    const scD = Math.max(0.3, placement.artwork.depthCm / 100) * scale;
    const pedW = placement.pedestal ? placement.pedestal.widthCm / 100 : 0;
    const pedD = placement.pedestal ? placement.pedestal.depthCm / 100 : 0;
    const radius = Math.max(scW, scD, pedW, pedD) * 0.55 + 0.14;
    const ring = MeshBuilder.CreateTorus(
      'editor_placement_selection_ring',
      { diameter: radius * 2, thickness: 0.045, tessellation: 36 },
      this.scene,
    );
    ring.position = new Vector3(placement.position.x, 0.03, placement.position.z);
    const mat = new StandardMaterial('editor_placement_selection_mat', this.scene);
    mat.diffuseColor = new Color3(0.96, 0.62, 0.04);
    mat.emissiveColor = new Color3(0.96, 0.62, 0.04);
    mat.disableLighting = true;
    ring.material = mat;
    ring.isPickable = false;
    this.selectionRingMesh = ring;
  }

  public clampDecorationPosition(
    x: number,
    z: number,
    decoration: DecorationSpec,
    rotationYRad: number,
    scaleOverride = 1,
  ): ClampedDecorationPosition {
    const baseFootprint =
      decoration.type === 'procedural'
        ? getProceduralDecorationFootprint(decoration.proceduralKind)
        : { width: 0.9, depth: 0.9 };
    const finalScale = Math.max(0.01, (decoration.scale || 1) * (scaleOverride || 1));
    const { halfX, halfZ } = computeRotatedHalfExtents(
      baseFootprint.width,
      baseFootprint.depth,
      finalScale,
      rotationYRad,
    );
    const rooms = this.currentPlan?.rooms ?? [];
    return clampDecorationToRoomAndWalls(x, z, halfX, halfZ, rooms, this.wallObstacles);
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
      this.currentPlan = null;
      this.wallHeightMeters = roomConfig.heightMeters ?? 4.6;
      this.wallObstacles = this.wallMeshes
        .map((m) => {
          m.computeWorldMatrix(true);
          const bb = m.getBoundingInfo()?.boundingBox;
          if (!bb) return null;
          return {
            minX: bb.minimumWorld.x,
            maxX: bb.maximumWorld.x,
            minZ: bb.minimumWorld.z,
            maxZ: bb.maximumWorld.z,
          };
        })
        .filter((o): o is WallObstacle => o !== null);
      this.lightingRig = buildLightingRig(fallbackPlan, roomConfig, [], this.camera, this.scene);
    } else {
      const plan = generateFloorPlan(roomConfig);
      this.currentPlan = plan;
      this.wallHeightMeters = roomConfig.heightMeters ?? 4.6;
      this.wallObstacles = plan.walls
        .filter((w) => w.side === 'partition')
        .map((w) => wallSegmentToObstacle(w));
      const built = buildArchitecture(plan, roomConfig, this.scene, this.apiBase);
      this.floorMeshes = built.floorMeshes;
      this.wallMeshes = built.wallMeshes;
      for (const mesh of built.allMeshes) {
        mesh.computeWorldMatrix(true);
        if (!mesh.infiniteDistance) {
          mesh.freezeWorldMatrix();
        }
      }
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
            undefined,
            {
              targetMeshes: [...this.wallMeshes, ...this.floorMeshes],
              apiBase: this.apiBase,
              hotspot: dec.hotspotConfig ?? null,
            },
          );
          if (dec.type !== 'decal') {
            for (const m of node.getChildMeshes()) this.lightingRig?.addShadowCaster(m);
          }
          this.freezeNodeMeshes(node, !this.editMode);
          this.decorationNodes.set(`auto_${dec.id}_${i}`, node);
        }
      }
    }

    const spawn = exhibition.sceneConfig.spawnPositionOverride ?? defaultSpawn;
    const rotY = exhibition.sceneConfig.spawnRotationYOverride ?? defaultRotY;
    this.spawnPosition = { x: spawn.x, y: spawn.y, z: spawn.z };
    this.spawnRotationY = rotY;
    this.tourOrderMode = exhibition.sceneConfig.tourOrderMode ?? 'room_clockwise';
    this.invertTouchControls = exhibition.sceneConfig.invertTouchControls === true;
    this.artworkTitleText = exhibition.sceneConfig.artworkTitleText ?? null;
    this.introController.cancel();
    this.pendingIntroStart = null;
    this.camera.position = new Vector3(spawn.x, spawn.y, spawn.z);
    this.camera.rotation = new Vector3(0, rotY, 0);

    this.isBulkLoading = true;
    try {
      await Promise.all(payload.placements.map((placement) => this.addOrUpdatePlacement(placement)));

      this.decorationPlacements = [...(payload.decorationPlacements ?? [])];
      // Render solid decorations first so surface-projected decorations (text_mesh, decal, video)
      // can project onto existing furniture/decorations (e.g., reception desks) on load.
      const solidDecorations = this.decorationPlacements.filter(
        (dp) => dp.decoration.type === 'gltf' || dp.decoration.type === 'procedural',
      );
      const projectedDecorations = this.decorationPlacements.filter(
        (dp) => dp.decoration.type !== 'gltf' && dp.decoration.type !== 'procedural',
      );
      await Promise.all(solidDecorations.map((dp) => this.addOrUpdateDecorationPlacement(dp)));
      await Promise.all(projectedDecorations.map((dp) => this.addOrUpdateDecorationPlacement(dp)));
    } finally {
      this.isBulkLoading = false;
    }
    this.lightingRig?.refreshShadows();

    const rawWalkSpeed = exhibition.sceneConfig.walkSpeed;
    const walkSpeedMps =
      typeof rawWalkSpeed === 'number' && Number.isFinite(rawWalkSpeed)
        ? Math.max(0.3, Math.min(5, rawWalkSpeed))
        : 1.3;
    this.camera.speed = walkSpeedMps * 0.1;

    const rawSpeed = exhibition.sceneConfig.guidedTourSpeed;
    const tourSpeed =
      typeof rawSpeed === 'number' && Number.isFinite(rawSpeed)
        ? Math.max(0, rawSpeed)
        : exhibition.sceneConfig.guidedTourEnabled === false
          ? 0
          : 1.2;
    const rawDwell = exhibition.sceneConfig.guidedTourDwellSeconds;
    const dwellSeconds =
      typeof rawDwell === 'number' && Number.isFinite(rawDwell) ? Math.max(0, rawDwell) : 5;
    const rawTurnSpeed = exhibition.sceneConfig.guidedTourTurnSpeedDegPerSec;
    const turnSpeedDegPerSec =
      typeof rawTurnSpeed === 'number' && Number.isFinite(rawTurnSpeed)
        ? Math.max(10, Math.min(120, rawTurnSpeed))
        : 32;
    const rawTurnArc = exhibition.sceneConfig.guidedTourTurnArcMeters;
    const turnArcMeters =
      typeof rawTurnArc === 'number' && Number.isFinite(rawTurnArc)
        ? Math.max(0, Math.min(2.5, rawTurnArc))
        : 0.6;
    this.guidedTourConfig = { speed: tourSpeed, dwellSeconds, turnSpeedDegPerSec, turnArcMeters };
    this.rebuildTourViewpoints();
    if (this.streamingEnabled) {
      this.artworkStreamManager.setTourOrder(this.getSortedTourPlacements().map((p) => p.id));
      this.artworkStreamManager.update(snapshotBabylonCamera(this.camera), true);
    }

    if (this.guideGridOptions.enabled) {
      this.rebuildGuideGrid();
    }
  }

  /**
   * Waits for Babylon textures, shaders, and materials to finish preparing,
   * plus two rendered frames so the first revealed frame is free of pop-in or shader hitching.
   * Bounded by `timeoutMs` so a slow or broken asset never blocks the reveal.
   */
  public async waitUntilReady(timeoutMs = 4500): Promise<void> {
    if (this.disposed) return;

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(done, Math.max(250, timeoutMs));
      this.scene.whenReadyAsync().then(done, done);
    });

    if (this.disposed) return;

    await new Promise<void>((resolve) => {
      let frames = 0;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(fallbackTimer);
        if (observer) {
          this.scene.onAfterRenderObservable.remove(observer);
        }
        resolve();
      };
      const fallbackTimer = setTimeout(finish, 350);
      const observer = this.scene.onAfterRenderObservable.add(() => {
        frames += 1;
        if (frames >= 2) {
          finish();
        }
      });
    });
  }

  /**
   * Positions the camera slightly behind the exhibition spawn point (clamped inside room bounds)
   * before the loading curtain lifts, preparing for a smooth entry step-in glide.
   */
  public prepareEntryIntro(options?: IntroStartOptions): void {
    const startPos = computeIntroStartPosition(
      this.spawnPosition,
      this.spawnRotationY,
      this.currentPlan?.rooms ?? [],
      this.wallObstacles,
      options,
    );
    this.pendingIntroStart = startPos;
    this.camera.position.set(startPos.x, startPos.y, startPos.z);
    this.camera.rotation.set(0, this.spawnRotationY, 0);
  }

  /**
   * Starts the subtle entry step-in glide from the prepared start position to `spawnPosition`.
   */
  public playEntryIntro(durationSec = DEFAULT_INTRO_DURATION_SECONDS): boolean {
    const fromPos = this.pendingIntroStart ?? this.getCameraPose().position;
    this.pendingIntroStart = null;
    this.tourController.stopAll();
    return this.introController.start(fromPos, this.spawnPosition, this.spawnRotationY, durationSec);
  }

  private isSurfaceProjectableDecorationArmed(): boolean {
    const t = this.decorationPreviewSpec?.type;
    return (
      this.editMode &&
      this.editCategory === 'decorations' &&
      this.decorationToolMode === 'place' &&
      (t === 'decal' || t === 'video' || t === 'text_mesh')
    );
  }

  private syncHotspotHighlight(node: TransformNode, hotspot: DecorationHotspotConfig | null | undefined): void {
    const hlColor = hotspot?.enabled && hotspot.highlightColor ? hotspot.highlightColor.trim() : '';
    const meshes = node.getChildMeshes().filter((m): m is Mesh => m instanceof Mesh);
    if (this.hotspotHighlightLayer) {
      for (const m of meshes) {
        this.hotspotHighlightLayer.removeMesh(m);
      }
    }
    if (!hlColor || meshes.length === 0) return;
    try {
      if (!this.hotspotHighlightLayer) {
        this.hotspotHighlightLayer = new HighlightLayer('hotspotHighlightLayer', this.scene);
      }
      const color = Color3.FromHexString(hlColor);
      for (const m of meshes) {
        this.hotspotHighlightLayer.addMesh(m, color);
      }
    } catch {
      // Ignore invalid color or headless NullEngine without stencil support
    }
  }

  private getProjectionTargetMeshes(excludePlacementId?: string): AbstractMesh[] {
    const targets: AbstractMesh[] = [...this.wallMeshes, ...this.floorMeshes];
    for (const dp of this.decorationPlacements) {
      if (excludePlacementId && dp.id === excludePlacementId) continue;
      if (dp.decoration.type === 'gltf' || dp.decoration.type === 'procedural') {
        const node = this.decorationNodes.get(dp.id);
        if (node) targets.push(...node.getChildMeshes());
      }
    }
    return targets;
  }

  public async addOrUpdateDecorationPlacement(placement: ResolvedDecorationPlacement): Promise<void> {
    this.decorationNodes.get(placement.id)?.dispose();
    const idx = this.decorationPlacements.findIndex((p) => p.id === placement.id);
    if (idx >= 0) {
      this.decorationPlacements[idx] = placement;
    } else {
      this.decorationPlacements.push(placement);
    }
    const rotY = Number.isFinite(placement.rotation?.y)
      ? placement.rotation.y
      : ((placement.decoration.rotationYDeg ?? 0) * Math.PI) / 180;
    const node = await renderDecorationInScene(
      placement.id,
      placement.decoration,
      placement.position,
      rotY,
      placement.scaleOverride,
      this.scene,
      placement.id,
      {
        surfaceNormal: placement.surfaceNormal ?? null,
        targetMeshes: this.getProjectionTargetMeshes(placement.id),
        apiBase: this.apiBase,
        hotspot: placement.hotspotOverride ?? placement.decoration.hotspotConfig ?? null,
        fullRotation: placement.rotation ?? null,
      },
    );
    if (placement.decoration.type !== 'decal' && placement.decoration.type !== 'video' && placement.decoration.type !== 'text_mesh') {
      for (const m of node.getChildMeshes()) this.lightingRig?.addShadowCaster(m);
    }
    this.syncHotspotHighlight(node, placement.hotspotOverride ?? placement.decoration.hotspotConfig ?? null);
    this.freezeNodeMeshes(node, !this.editMode);
    this.decorationNodes.set(placement.id, node);
    if (!this.isBulkLoading) {
      this.lightingRig?.refreshShadows();
    }
    if (this.selectedDecorationPlacementId === placement.id) {
      this.setSelectedDecorationPlacement(placement.id);
    }
  }

  public removeDecorationPlacement(placementId: string): void {
    this.decorationNodes.get(placementId)?.dispose();
    this.decorationNodes.delete(placementId);
    this.decorationPlacements = this.decorationPlacements.filter((p) => p.id !== placementId);
    if (this.selectedDecorationPlacementId === placementId) {
      this.setSelectedDecorationPlacement(null);
    }
    this.lightingRig?.refreshShadows();
  }

  public async addOrUpdatePlacement(placement: ResolvedPlacement): Promise<void> {
    this.artworkStreamManager.unregister(placement.id);
    this.placementNodes.get(placement.id)?.dispose();
    const existingIdx = this.placements.findIndex((p) => p.id === placement.id);
    if (existingIdx >= 0) {
      this.placements[existingIdx] = placement;
    } else {
      this.placements.push(placement);
    }
    const node = await renderPlacementInScene(placement, this.scene, () => {}, {
      apiBase: this.apiBase,
      artworkTitleText: this.artworkTitleText,
      deferTextureLoad: this.streamingEnabled,
      onStreamablePainting: this.streamingEnabled
        ? (handle) => {
            this.artworkStreamManager.register({
              ...handle,
              position: placement.position,
              placeholderColor: Color3.FromHexString(placement.artwork.canvasColor || '#e8e4dc'),
            });
          }
        : undefined,
    });
    for (const childMesh of node.getChildMeshes()) {
      const isShadowHelper =
        childMesh.name.includes('_glass') ||
        childMesh.name.startsWith('sold_dot_') ||
        childMesh.name.startsWith('artwork_shadow_') ||
        childMesh.name.startsWith('artwork_title_text_');
      if (isShadowHelper) continue;
      childMesh.receiveShadows = true;
      this.lightingRig?.addShadowCaster(childMesh);
    }
    this.freezeNodeMeshes(node, !this.editMode);
    this.placementNodes.set(placement.id, node);
    if (!this.isBulkLoading) {
      this.lightingRig?.refreshShadows();
    }
    if (this.streamingEnabled && !this.isBulkLoading) {
      this.artworkStreamManager.setTourOrder(this.getSortedTourPlacements().map((p) => p.id));
      this.artworkStreamManager.update(snapshotBabylonCamera(this.camera), true);
    }
  }

  public removePlacement(placementId: string): void {
    if (this.selectedPlacementId === placementId) {
      this.setSelectedPlacement(null);
    }
    this.artworkStreamManager.unregister(placementId);
    this.placementNodes.get(placementId)?.dispose();
    this.placementNodes.delete(placementId);
    this.placements = this.placements.filter((p) => p.id !== placementId);
    this.lightingRig?.refreshShadows();
  }

  public getSortedTourPlacements(): ResolvedPlacement[] {
    return sortPlacementsForTour(this.placements, {
      mode: this.tourOrderMode,
      floorPlan: this.currentPlan,
      spawnPosition: this.spawnPosition,
      spawnRotationY: this.spawnRotationY,
    });
  }

  public focusPlacement(placementId: string): void {
    this.introController.cancel();
    if (this.streamingEnabled) {
      this.artworkStreamManager.prioritizePlacement(placementId);
    }
    const sorted = this.getSortedTourPlacements();
    const idx = sorted.findIndex((p) => p.id === placementId);
    const placement = idx >= 0 ? sorted[idx] : this.placements.find((p) => p.id === placementId);
    if (!placement) return;

    const vp = computeArtworkViewpoint(
      placement,
      this.currentPlan?.rooms ?? [],
      this.wallObstacles,
      { fovRad: this.camera.fov },
    );
    this.tourController.startFocusTransition(
      this.getCameraPose(),
      vp.viewPosition,
      { yaw: vp.viewYaw, pitch: vp.viewPitch },
      idx >= 0 ? idx : undefined,
    );
  }

  public resetToStart(): void {
    this.introController.cancel();
    this.tourController.stopAll();
    this.tourController.startFocusTransition(
      this.getCameraPose(),
      { ...this.spawnPosition },
      { yaw: this.spawnRotationY, pitch: 0 },
    );
  }

  public isGuidedTourAvailable(): boolean {
    return this.tourController.isTourAvailable();
  }

  public getGuidedTourState(): GuidedTourState {
    return this.tourController.getTourState();
  }

  public startGuidedTour(startIndex?: number): boolean {
    this.introController.cancel();
    return this.tourController.startTour(this.getCameraPose(), startIndex);
  }

  public pauseGuidedTour(): void {
    this.tourController.pauseTour();
    this.camera.applyGravity = true;
  }

  public resumeGuidedTour(): boolean {
    return this.tourController.resumeTour(this.getCameraPose());
  }

  public toggleGuidedTour(): GuidedTourState {
    const state = this.tourController.getTourState();
    if (state === 'playing') {
      this.pauseGuidedTour();
    } else if (state === 'paused') {
      this.resumeGuidedTour();
    } else {
      this.startGuidedTour();
    }
    return this.tourController.getTourState();
  }

  private getCameraPose(): CameraPose {
    return {
      position: {
        x: this.camera.position.x,
        y: this.camera.position.y,
        z: this.camera.position.z,
      },
      pitch: this.camera.rotation.x,
      yaw: this.camera.rotation.y,
    };
  }

  private interruptAutomatedCamera(): void {
    this.introController.cancel();
    if (this.tourController.getTourState() === 'playing') {
      this.tourController.pauseTour();
    }
    this.tourController.cancelFocusTransition();
    this.camera.applyGravity = true;
  }

  private rebuildTourViewpoints(): void {
    const sorted = this.getSortedTourPlacements();
    const rooms = this.currentPlan?.rooms ?? [];
    const viewpoints = sorted.map((p) =>
      computeArtworkViewpoint(p, rooms, this.wallObstacles, { fovRad: this.camera.fov }),
    );
    this.tourController.configure(viewpoints, this.guidedTourConfig, this.currentPlan);
  }

  public async enableVR(): Promise<boolean> {
    if (!(await isVrSupported())) return false;
    try {
      if (!this.xrExperience) {
        this.xrExperience = await this.scene.createDefaultXRExperienceAsync({
          floorMeshes: this.floorMeshes,
          disableDefaultUI: true,
        });
      }
      await this.xrExperience.baseExperience.enterXRAsync('immersive-vr', 'local-floor');
      return true;
    } catch {
      return false;
    }
  }

  private clearSceneContent(): void {
    this.artworkStreamManager.clear();
    this.tourController.stopAll();
    this.camera.applyGravity = true;
    this.disposeGuideGrid();
    this.disposeArtworkPreview();
    this.disposeDecorationPreview();
    this.lastHoverArtworkSurface = null;
    this.lastHoverFloorPoint = null;
    this.setSelectedDecorationPlacement(null);
    this.lightingRig?.dispose();
    this.lightingRig = null;
    this.hotspotHighlightLayer?.dispose();
    this.hotspotHighlightLayer = null;
    this.positionGizmo?.dispose();
    this.positionGizmo = null;
    this.rotationGizmo?.dispose();
    this.rotationGizmo = null;
    this.scaleGizmo?.dispose();
    this.scaleGizmo = null;
    this.utilityLayer?.dispose();
    this.utilityLayer = null;
    for (const node of this.placementNodes.values()) node.dispose();
    this.placementNodes.clear();
    for (const node of this.decorationNodes.values()) node.dispose();
    this.decorationNodes.clear();
    this.decorationPlacements = [];
    this.currentPlan = null;
    this.wallObstacles = [];
    for (const mesh of [...this.scene.meshes]) mesh.dispose();
    for (const light of [...this.scene.lights]) light.dispose();
    this.floorMeshes = [];
    this.wallMeshes = [];
  }

  private disposeGuideGrid(): void {
    for (const line of this.guideGridMeshes) line.dispose();
    this.guideGridMeshes = [];
  }

  private rebuildGuideGrid(): void {
    this.disposeGuideGrid();
    if (!this.guideGridOptions.enabled || !this.currentPlan) return;

    const displayWalls = this.currentPlan.walls.filter((w) => w.isDisplayWall);
    if (displayWalls.length === 0) return;

    const gridLines: Vector3[][] = [];
    const accentLines: Vector3[][] = [];
    const majorStep = Math.max(0.25, this.guideGridOptions.gridStepMeters * 2);

    for (const seg of displayWalls) {
      const tangentX = Math.cos(seg.rotationY);
      const tangentZ = -Math.sin(seg.rotationY);
      const normalX = Math.sin(seg.rotationY);
      const normalZ = Math.cos(seg.rotationY);
      const sides = seg.side === 'partition' ? [1, -1] : [1];
      const halfL = seg.length / 2;
      const offsetDist = seg.thickness / 2 + 0.012;

      for (const sideSign of sides) {
        const baseX = seg.centerX + normalX * sideSign * offsetDist;
        const baseZ = seg.centerZ + normalZ * sideSign * offsetDist;

        // Vertical grid lines along wall length
        for (let u = -Math.floor(halfL / majorStep) * majorStep; u <= halfL - 0.01; u += majorStep) {
          if (Math.abs(u) > halfL - 0.01) continue;
          const x = baseX + tangentX * u;
          const z = baseZ + tangentZ * u;
          gridLines.push([new Vector3(x, 0.05, z), new Vector3(x, seg.height - 0.05, z)]);
        }

        // Horizontal grid lines along wall height
        for (let y = majorStep; y < seg.height - 0.05; y += majorStep) {
          gridLines.push([
            new Vector3(baseX - tangentX * halfL, y, baseZ - tangentZ * halfL),
            new Vector3(baseX + tangentX * halfL, y, baseZ + tangentZ * halfL),
          ]);
        }

        // Highlighted alignment reference line
        const refY =
          this.guideGridOptions.alignMode === 'wall_center'
            ? seg.height / 2
            : this.guideGridOptions.alignMode === 'free' || this.guideGridOptions.alignMode === 'grid'
              ? null
              : this.guideGridOptions.referenceLineMeters;

        if (refY !== null && refY > 0.05 && refY < seg.height - 0.05) {
          const accentOffset = seg.thickness / 2 + 0.016;
          const ax = seg.centerX + normalX * sideSign * accentOffset;
          const az = seg.centerZ + normalZ * sideSign * accentOffset;
          accentLines.push([
            new Vector3(ax - tangentX * halfL, refY, az - tangentZ * halfL),
            new Vector3(ax + tangentX * halfL, refY, az + tangentZ * halfL),
          ]);
        }
      }
    }

    if (gridLines.length > 0) {
      const mesh = MeshBuilder.CreateLineSystem('editor_guide_grid', { lines: gridLines }, this.scene);
      mesh.color = new Color3(0.32, 0.56, 0.88);
      mesh.alpha = 0.42;
      mesh.isPickable = false;
      this.guideGridMeshes.push(mesh);
    }

    if (accentLines.length > 0) {
      const refMesh = MeshBuilder.CreateLineSystem('editor_guide_ref_line', { lines: accentLines }, this.scene);
      refMesh.color = new Color3(0.96, 0.62, 0.04);
      refMesh.alpha = 0.92;
      refMesh.isPickable = false;
      this.guideGridMeshes.push(refMesh);
    }
  }

  private disposeArtworkPreview(): void {
    this.artworkPreviewNode?.dispose();
    this.artworkPreviewNode = null;
    this.artworkPreviewMat?.dispose();
    this.artworkPreviewMat = null;
  }

  private rebuildArtworkPreviewMesh(): void {
    this.disposeArtworkPreview();
    if (!this.artworkPreviewSpec || !this.artworkPreviewBounds) return;

    const bounds = this.artworkPreviewBounds;
    const root = new TransformNode('editor_art_preview_root', this.scene);
    const mat = new StandardMaterial('editor_art_preview_mat', this.scene);
    mat.diffuseColor = new Color3(0.12, 0.58, 0.96);
    mat.emissiveColor = new Color3(0.12, 0.58, 0.96);
    mat.alpha = 0.16;
    mat.disableLighting = true;
    mat.backFaceCulling = false;

    const w = bounds.outerWidth;
    const h = bounds.outerHeight;
    const d = bounds.outerDepth;
    const hw = w / 2;
    const hh = h / 2;

    if (this.artworkPreviewSpec.kind === 'painting') {
      const zBack = 0.006;
      const zFront = zBack + d;

      const box = MeshBuilder.CreateBox(
        'editor_art_preview_box',
        { width: w, height: h, depth: d },
        this.scene,
      );
      box.position.z = (zBack + zFront) / 2;
      box.material = mat;
      box.isPickable = false;
      box.parent = root;

      const c000 = new Vector3(-hw, -hh, zBack);
      const c100 = new Vector3(hw, -hh, zBack);
      const c110 = new Vector3(hw, hh, zBack);
      const c010 = new Vector3(-hw, hh, zBack);
      const c001 = new Vector3(-hw, -hh, zFront);
      const c101 = new Vector3(hw, -hh, zFront);
      const c111 = new Vector3(hw, hh, zFront);
      const c011 = new Vector3(-hw, hh, zFront);

      const crossArm = Math.min(0.08, Math.min(w, h) * 0.18);
      const zCross = zFront + 0.002;
      const outerEdges: Vector3[][] = [
        [c000, c100],
        [c100, c110],
        [c110, c010],
        [c010, c000],
        [c001, c101],
        [c101, c111],
        [c111, c011],
        [c011, c001],
        [c000, c001],
        [c100, c101],
        [c110, c111],
        [c010, c011],
        [new Vector3(-crossArm, 0, zCross), new Vector3(crossArm, 0, zCross)],
        [new Vector3(0, -crossArm, zCross), new Vector3(0, crossArm, zCross)],
      ];

      const wire = MeshBuilder.CreateLineSystem(
        'editor_art_preview_wireframe',
        { lines: outerEdges },
        this.scene,
      );
      wire.color = new Color3(0.12, 0.58, 0.96);
      wire.alpha = 0.95;
      wire.isPickable = false;
      wire.parent = root;

      if (bounds.hasFrame) {
        const ihw = bounds.innerWidth / 2;
        const ihh = bounds.innerHeight / 2;
        const innerLines: Vector3[][] = [
          [new Vector3(-ihw, -ihh, zCross), new Vector3(ihw, -ihh, zCross)],
          [new Vector3(ihw, -ihh, zCross), new Vector3(ihw, ihh, zCross)],
          [new Vector3(ihw, ihh, zCross), new Vector3(-ihw, ihh, zCross)],
          [new Vector3(-ihw, ihh, zCross), new Vector3(-ihw, -ihh, zCross)],
        ];
        const innerWire = MeshBuilder.CreateLineSystem(
          'editor_art_preview_inner_wireframe',
          { lines: innerLines },
          this.scene,
        );
        innerWire.color = new Color3(0.96, 0.62, 0.04);
        innerWire.alpha = 0.8;
        innerWire.isPickable = false;
        innerWire.parent = root;
      }
    } else {
      const hd = d / 2;
      const yMin = 0.005;
      const yMax = h;

      const box = MeshBuilder.CreateBox(
        'editor_art_preview_box',
        { width: w, height: h, depth: d },
        this.scene,
      );
      box.position.y = h / 2;
      box.material = mat;
      box.isPickable = false;
      box.parent = root;

      const b0 = new Vector3(-hw, yMin, -hd);
      const b1 = new Vector3(hw, yMin, -hd);
      const b2 = new Vector3(hw, yMin, hd);
      const b3 = new Vector3(-hw, yMin, hd);
      const t0 = new Vector3(-hw, yMax, -hd);
      const t1 = new Vector3(hw, yMax, -hd);
      const t2 = new Vector3(hw, yMax, hd);
      const t3 = new Vector3(-hw, yMax, hd);

      const wire = MeshBuilder.CreateLineSystem(
        'editor_art_preview_wireframe',
        {
          lines: [
            [b0, b1],
            [b1, b2],
            [b2, b3],
            [b3, b0],
            [t0, t1],
            [t1, t2],
            [t2, t3],
            [t3, t0],
            [b0, t0],
            [b1, t1],
            [b2, t2],
            [b3, t3],
          ],
        },
        this.scene,
      );
      wire.color = new Color3(0.12, 0.58, 0.96);
      wire.alpha = 0.95;
      wire.isPickable = false;
      wire.parent = root;

      if (bounds.pedestalHeight > 0) {
        const py = bounds.pedestalHeight;
        const p0 = new Vector3(-hw, py, -hd);
        const p1 = new Vector3(hw, py, -hd);
        const p2 = new Vector3(hw, py, hd);
        const p3 = new Vector3(-hw, py, hd);
        const pedLine = MeshBuilder.CreateLineSystem(
          'editor_art_preview_pedestal_line',
          {
            lines: [
              [p0, p1],
              [p1, p2],
              [p2, p3],
              [p3, p0],
            ],
          },
          this.scene,
        );
        pedLine.color = new Color3(0.96, 0.62, 0.04);
        pedLine.alpha = 0.85;
        pedLine.isPickable = false;
        pedLine.parent = root;
      }
    }

    root.setEnabled(false);
    this.artworkPreviewNode = root;
    this.artworkPreviewMat = mat;
  }

  private updateArtworkPreviewAt(surface: {
    placementType: 'wall' | 'floor';
    x: number;
    y: number;
    z: number;
    rotationY: number;
    wallHeightMeters: number;
  }): void {
    if (!this.artworkPreviewSpec || !this.artworkPreviewBounds || !this.artworkPreviewNode) return;

    if (this.artworkPreviewSpec.kind === 'painting') {
      if (surface.placementType !== 'wall') {
        this.artworkPreviewNode.setEnabled(false);
        return;
      }
      const aligned = computeAlignedArtworkPosition(
        {
          x: surface.x,
          y: surface.y,
          z: surface.z,
          rotationY: surface.rotationY,
        },
        this.artworkPreviewBounds.outerHeight,
        surface.wallHeightMeters,
        this.guideGridOptions,
      );
      this.artworkPreviewNode.position = new Vector3(aligned.x, aligned.y, aligned.z);
      this.artworkPreviewNode.rotation = new Vector3(0, surface.rotationY, 0);
      this.artworkPreviewNode.setEnabled(true);
      return;
    }

    if (surface.placementType !== 'floor') {
      this.artworkPreviewNode.setEnabled(false);
      return;
    }
    this.artworkPreviewNode.position = new Vector3(surface.x, 0, surface.z);
    this.artworkPreviewNode.rotation = new Vector3(0, 0, 0);
    this.artworkPreviewNode.setEnabled(true);
  }

  private disposeDecorationPreview(): void {
    this.decorationPreviewNode?.dispose();
    this.decorationPreviewNode = null;
    this.decorationPreviewMat?.dispose();
    this.decorationPreviewMat = null;
  }

  private rebuildDecorationPreviewMesh(): void {
    this.disposeDecorationPreview();
    if (!this.decorationPreviewSpec) return;

    const baseFp =
      this.decorationPreviewSpec.type === 'procedural'
        ? getProceduralDecorationFootprint(this.decorationPreviewSpec.proceduralKind)
        : { width: 0.9, depth: 0.9 };
    const scale = Math.max(0.01, this.decorationPreviewSpec.scale || 1);
    const w = baseFp.width * scale;
    const d = baseFp.depth * scale;

    const root = new TransformNode('editor_dec_preview_root', this.scene);
    const mat = new StandardMaterial('editor_dec_preview_mat', this.scene);
    mat.diffuseColor = new Color3(0.15, 0.65, 0.95);
    mat.emissiveColor = new Color3(0.15, 0.65, 0.95);
    mat.alpha = 0.35;
    mat.disableLighting = true;

    const footprint = MeshBuilder.CreateBox(
      'editor_dec_preview_box',
      { width: w, height: 0.06, depth: d },
      this.scene,
    );
    footprint.position.y = 0.035;
    footprint.material = mat;
    footprint.isPickable = false;
    footprint.parent = root;

    // Facing arrow indicator along local +Z so 45° rotation steps are immediately clear
    const arrow = MeshBuilder.CreateBox(
      'editor_dec_preview_dir',
      { width: Math.min(0.22, w * 0.35), height: 0.08, depth: Math.min(0.32, d * 0.45) },
      this.scene,
    );
    arrow.position = new Vector3(0, 0.05, d / 2 + 0.12);
    arrow.material = mat;
    arrow.isPickable = false;
    arrow.parent = root;

    root.rotation.y = (this.decorationPreviewRotDeg * Math.PI) / 180;
    root.setEnabled(false);

    this.decorationPreviewNode = root;
    this.decorationPreviewMat = mat;
  }

  private updateDecorationPreviewAt(rawX: number, rawZ: number): void {
    if (!this.decorationPreviewSpec || !this.decorationPreviewNode || !this.decorationPreviewMat) return;
    const rotRad = (this.decorationPreviewRotDeg * Math.PI) / 180;
    const clamped = this.clampDecorationPosition(rawX, rawZ, this.decorationPreviewSpec, rotRad, 1);

    this.decorationPreviewNode.position = new Vector3(clamped.x, 0, clamped.z);
    this.decorationPreviewNode.rotation.y = rotRad;
    this.decorationPreviewNode.setEnabled(true);

    if (clamped.blocked) {
      this.decorationPreviewMat.diffuseColor = new Color3(0.9, 0.2, 0.2);
      this.decorationPreviewMat.emissiveColor = new Color3(0.9, 0.2, 0.2);
    } else if (clamped.snappedToCorner) {
      this.decorationPreviewMat.diffuseColor = new Color3(0.13, 0.77, 0.37);
      this.decorationPreviewMat.emissiveColor = new Color3(0.13, 0.77, 0.37);
    } else {
      this.decorationPreviewMat.diffuseColor = new Color3(0.15, 0.65, 0.95);
      this.decorationPreviewMat.emissiveColor = new Color3(0.15, 0.65, 0.95);
    }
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
    let activeTouchId: number | null = null;
    let lastTouchX = 0;
    let lastTouchY = 0;
    let touchDidDrag = false;
    let lastHoverPickAt = 0;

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
      if (evt.button === 2 && (this.tourController.isAnimating() || this.introController.isActive())) {
        // Right-mouse drag manually rotates the camera -> pause guided tour / cancel focus or intro move
        this.interruptAutomatedCamera();
      }
      if (!isInteractionEvent(evt)) return;
      if (this.introController.isActive()) {
        this.interruptAutomatedCamera();
      }
      isPointerDown = true;
      downX = evt.clientX;
      downY = evt.clientY;
      if (evt.pointerType === 'touch' && activeTouchId === null) {
        activeTouchId = evt.pointerId;
        lastTouchX = evt.clientX;
        lastTouchY = evt.clientY;
        touchDidDrag = false;
      }
    };

    const onPointerMove = (evt: PointerEvent) => {
      if (evt.pointerType === 'touch' && activeTouchId === evt.pointerId) {
        const deltaX = evt.clientX - lastTouchX;
        const deltaY = evt.clientY - lastTouchY;
        lastTouchX = evt.clientX;
        lastTouchY = evt.clientY;

        if (!touchDidDrag && Math.hypot(evt.clientX - downX, evt.clientY - downY) > 6) {
          touchDidDrag = true;
          if (this.tourController.isAnimating() || this.introController.isActive()) {
            this.interruptAutomatedCamera();
          }
        }

        if (touchDidDrag) {
          const nextRot = applyTouchLookDelta(
            { x: this.camera.rotation.x, y: this.camera.rotation.y },
            deltaX,
            deltaY,
            this.invertTouchControls,
          );
          this.camera.rotation.x = nextRot.x;
          this.camera.rotation.y = nextRot.y;
        }
        return;
      }

      if (isPointerDown) return;
      const now = performance.now();
      const minHoverIntervalMs = this.editMode ? 33 : 65;
      if (now - lastHoverPickAt < minHoverIntervalMs) return;
      lastHoverPickAt = now;

      const hoverPick = pickAtClient(evt.clientX, evt.clientY);
      const pickedMesh = hoverPick?.pickedMesh ?? null;

      if (this.editMode && this.editCategory === 'decorations') {
        const hoveredDec = findDecorationPlacementId(pickedMesh);
        if (this.decorationToolMode === 'select') {
          this.decorationPreviewNode?.setEnabled(false);
          this.canvas.style.cursor = hoveredDec ? 'pointer' : 'default';
          return;
        }
        const surfaceProjectArmed = this.isSurfaceProjectableDecorationArmed();
        if (hoveredDec) {
          const decPlacement = this.decorationPlacements.find((p) => p.id === hoveredDec);
          const isSolidDec =
            decPlacement &&
            (decPlacement.decoration.type === 'gltf' || decPlacement.decoration.type === 'procedural');
          if (surfaceProjectArmed && isSolidDec) {
            this.canvas.style.cursor = 'crosshair';
            this.decorationPreviewNode?.setEnabled(false);
            return;
          }
          this.canvas.style.cursor = 'pointer';
          this.decorationPreviewNode?.setEnabled(false);
          return;
        }
        if (surfaceProjectArmed && hoverPick?.hit && pickedMesh && hoverPick.pickedPoint) {
          const isWallOrFloor = this.wallMeshes.includes(pickedMesh) || this.floorMeshes.includes(pickedMesh);
          this.canvas.style.cursor = isWallOrFloor ? 'crosshair' : 'default';
          this.decorationPreviewNode?.setEnabled(false);
          return;
        }
        if (hoverPick?.hit && pickedMesh && hoverPick.pickedPoint && this.floorMeshes.includes(pickedMesh)) {
          this.canvas.style.cursor = 'crosshair';
          this.lastHoverFloorPoint = { x: hoverPick.pickedPoint.x, z: hoverPick.pickedPoint.z };
          this.updateDecorationPreviewAt(hoverPick.pickedPoint.x, hoverPick.pickedPoint.z);
        } else {
          this.canvas.style.cursor = 'default';
          this.decorationPreviewNode?.setEnabled(false);
        }
        return;
      }

      if (this.editMode && this.editCategory === 'artworks') {
        const hoveredPlacement = findPlacementId(pickedMesh);
        if (hoveredPlacement) {
          this.canvas.style.cursor = 'pointer';
          this.artworkPreviewNode?.setEnabled(false);
          return;
        }
        if (this.artworkPreviewSpec && hoverPick?.hit && pickedMesh && hoverPick.pickedPoint) {
          const isWall = this.wallMeshes.includes(pickedMesh);
          const isFloor = this.floorMeshes.includes(pickedMesh);
          if (this.artworkPreviewSpec.kind === 'painting' && isWall) {
            const normal = hoverPick.getNormal(true) ?? new Vector3(0, 0, 1);
            const rotY = Math.atan2(normal.x, normal.z);
            const wallSegment = this.currentPlan?.walls.find((w) => w.id === pickedMesh.name);
            const surface = {
              placementType: 'wall' as const,
              x: hoverPick.pickedPoint.x,
              y: hoverPick.pickedPoint.y,
              z: hoverPick.pickedPoint.z,
              rotationY: rotY,
              wallHeightMeters: wallSegment?.height ?? this.wallHeightMeters,
            };
            this.lastHoverArtworkSurface = surface;
            this.updateArtworkPreviewAt(surface);
            this.canvas.style.cursor = 'crosshair';
            return;
          }
          if (this.artworkPreviewSpec.kind === 'sculpture' && isFloor) {
            const surface = {
              placementType: 'floor' as const,
              x: hoverPick.pickedPoint.x,
              y: 0,
              z: hoverPick.pickedPoint.z,
              rotationY: 0,
              wallHeightMeters: this.wallHeightMeters,
            };
            this.lastHoverArtworkSurface = surface;
            this.updateArtworkPreviewAt(surface);
            this.canvas.style.cursor = 'crosshair';
            return;
          }
        }
        this.canvas.style.cursor = 'default';
        this.artworkPreviewNode?.setEnabled(false);
        return;
      }

      const hoveredPlacement = findPlacementId(pickedMesh);
      let hoveredHotspot = false;
      if (pickedMesh) {
        let cur: { metadata?: Record<string, unknown>; parent?: unknown } | null = pickedMesh as unknown as {
          metadata?: Record<string, unknown>;
          parent?: unknown;
        };
        while (cur) {
          const hs = cur.metadata?.decorationHotspot as DecorationHotspotConfig | undefined;
          if (hs && hs.enabled) {
            hoveredHotspot = true;
            break;
          }
          cur = (cur.parent as typeof cur) ?? null;
        }
      }
      this.canvas.style.cursor = hoveredPlacement || hoveredHotspot ? 'pointer' : 'default';
    };

    const onPointerLeave = () => {
      this.artworkPreviewNode?.setEnabled(false);
      this.decorationPreviewNode?.setEnabled(false);
    };

    const onPointerUp = (evt: PointerEvent) => {
      isPointerDown = false;
      if (evt.pointerType === 'touch' && activeTouchId === evt.pointerId) {
        activeTouchId = null;
      }
    };

    const onPointerCancel = (evt: PointerEvent) => {
      isPointerDown = false;
      if (activeTouchId === evt.pointerId) {
        activeTouchId = null;
      }
    };

    // Handle left-click / tap on the native 'click' event so opening <dialog closedby="any">
    // via showModal() cannot be immediately light-dismissed by the same click's trailing event.
    const onClick = (evt: MouseEvent) => {
      if (evt.button !== 0 || this.isDraggingGizmo) return;
      if (touchDidDrag) {
        touchDidDrag = false;
        return;
      }

      const dx = evt.clientX - downX;
      const dy = evt.clientY - downY;
      // Ignore drags; only treat short clicks/taps as selection
      if (Math.hypot(dx, dy) > 8) return;

      const pick = pickAtClient(evt.clientX, evt.clientY);
      if (!pick?.hit || !pick.pickedMesh || !pick.pickedPoint) return;

      const mesh = pick.pickedMesh;
      if (!this.editMode) {
        let cur: { metadata?: Record<string, unknown>; parent?: unknown } | null = mesh as unknown as {
          metadata?: Record<string, unknown>;
          parent?: unknown;
        };
        while (cur) {
          const hs = cur.metadata?.decorationHotspot as DecorationHotspotConfig | undefined;
          if (hs && hs.enabled) {
            this.interruptAutomatedCamera();
            this.callbacks.onSelectHotspot?.(hs);
            return;
          }
          cur = (cur.parent as typeof cur) ?? null;
        }
      }

      const decorationPlacementId = findDecorationPlacementId(mesh);
      if (decorationPlacementId && this.editMode) {
        if (this.editCategory === 'decorations') {
          const decPlacement = this.decorationPlacements.find((p) => p.id === decorationPlacementId);
          if (decPlacement) {
            const isSolidDec =
              decPlacement.decoration.type === 'gltf' || decPlacement.decoration.type === 'procedural';
            // Allow projecting a decal, video, or 3D text onto any solid decoration (e.g. reception desk)
            if (this.isSurfaceProjectableDecorationArmed() && isSolidDec) {
              const normal = pick.getNormal(true, true) ?? new Vector3(0, 0, 1);
              const isHorizontal = Math.abs(normal.y) > 0.7;
              const rotY = isHorizontal ? 0 : Math.atan2(normal.x, normal.z);
              this.callbacks.onSurfacePick?.({
                placementType: isHorizontal ? 'floor' : 'wall',
                position: {
                  x: Number(pick.pickedPoint.x.toFixed(3)),
                  y: Number(pick.pickedPoint.y.toFixed(3)),
                  z: Number(pick.pickedPoint.z.toFixed(3)),
                },
                rotation: { x: 0, y: Number(rotY.toFixed(3)), z: 0 },
                normal: {
                  x: Number(normal.x.toFixed(4)),
                  y: Number(normal.y.toFixed(4)),
                  z: Number(normal.z.toFixed(4)),
                },
                surfaceMeshName: mesh.name,
                wallHeightMeters: this.wallHeightMeters,
              });
              return;
            }
            if (this.callbacks.onSelectDecorationPlacement) {
              this.callbacks.onSelectDecorationPlacement(decPlacement);
            } else {
              this.callbacks.onRemoveDecorationPlacement?.(decPlacement);
            }
          }
        }
        return;
      }

      const placementId = findPlacementId(mesh);
      if (placementId) {
        const placement = this.placements.find((p) => p.id === placementId);
        if (placement) {
          if (this.editMode) {
            if (this.editCategory === 'artworks') {
              if (placement.artwork.kind === 'sculpture' && this.callbacks.onSelectEditPlacement) {
                this.callbacks.onSelectEditPlacement(placement);
              } else {
                this.callbacks.onRemovePlacement?.(placement);
              }
            }
          } else {
            this.interruptAutomatedCamera();
            this.callbacks.onSelectPlacement?.(placement);
          }
        }
        return;
      }

      const isWall = this.wallMeshes.includes(mesh);
      const isFloor = this.floorMeshes.includes(mesh);

      if (this.editMode && (isWall || isFloor)) {
        if (this.editCategory === 'decorations' && this.decorationToolMode === 'select') {
          return;
        }
        const normal = pick.getNormal(true) ?? new Vector3(0, 0, 1);
        const rotY = isWall ? Math.atan2(normal.x, normal.z) : 0;
        const wallSegment = isWall ? this.currentPlan?.walls.find((w) => w.id === mesh.name) : undefined;
        this.callbacks.onSurfacePick?.({
          placementType: isWall ? 'wall' : 'floor',
          position: {
            x: Number(pick.pickedPoint.x.toFixed(3)),
            y: isWall ? Number(pick.pickedPoint.y.toFixed(3)) : 0,
            z: Number(pick.pickedPoint.z.toFixed(3)),
          },
          rotation: { x: 0, y: Number(rotY.toFixed(3)), z: 0 },
          normal: {
            x: Number(normal.x.toFixed(4)),
            y: Number(normal.y.toFixed(4)),
            z: Number(normal.z.toFixed(4)),
          },
          surfaceMeshName: mesh.name,
          wallHeightMeters: wallSegment?.height ?? this.wallHeightMeters,
        });
        return;
      }

      // Guest click-to-move on floor (great for mobile & casual visitors)
      if (!this.editMode && isFloor) {
        const dest = {
          x: pick.pickedPoint.x,
          y: Math.max(pick.pickedPoint.y + DEFAULT_EYE_HEIGHT_METERS, DEFAULT_EYE_HEIGHT_METERS),
          z: pick.pickedPoint.z,
        };
        this.tourController.startFocusTransition(this.getCameraPose(), dest);
      }
    };

    this.canvas.addEventListener('pointerdown', onPointerDown);
    this.canvas.addEventListener('pointermove', onPointerMove);
    this.canvas.addEventListener('pointerup', onPointerUp);
    this.canvas.addEventListener('pointercancel', onPointerCancel);
    this.canvas.addEventListener('pointerleave', onPointerLeave);
    this.canvas.addEventListener('click', onClick);

    this.cleanupPointerListeners = () => {
      this.canvas.removeEventListener('pointerdown', onPointerDown);
      this.canvas.removeEventListener('pointermove', onPointerMove);
      this.canvas.removeEventListener('pointerup', onPointerUp);
      this.canvas.removeEventListener('pointercancel', onPointerCancel);
      this.canvas.removeEventListener('pointerleave', onPointerLeave);
      this.canvas.removeEventListener('click', onClick);
    };
  }

  public getScene(): Scene {
    return this.scene;
  }

  public onAfterRender(callback: () => void): () => void {
    const observer = this.scene.onAfterRenderObservable.add(callback);
    return () => {
      if (observer) {
        this.scene.onAfterRenderObservable.remove(observer);
      }
    };
  }

  public getLiveCameraPose(): { x: number; y: number; z: number; ry: number } {
    return {
      x: this.camera.position.x,
      y: this.camera.position.y,
      z: this.camera.position.z,
      ry: this.camera.rotation.y,
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.artworkStreamManager.dispose();
    this.introController.cancel();
    this.tourController.stopAll();
    this.disposeGuideGrid();
    this.disposeArtworkPreview();
    this.disposeDecorationPreview();
    this.setSelectedDecorationPlacement(null);
    this.lightingRig?.dispose();
    this.lightingRig = null;
    this.hotspotHighlightLayer?.dispose();
    this.hotspotHighlightLayer = null;
    this.positionGizmo?.dispose();
    this.positionGizmo = null;
    this.rotationGizmo?.dispose();
    this.rotationGizmo = null;
    this.scaleGizmo?.dispose();
    this.scaleGizmo = null;
    this.utilityLayer?.dispose();
    this.utilityLayer = null;
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onManualKeyDown);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.cleanupPointerListeners?.();
    this.cleanupPointerListeners = null;
    this.scene.dispose();
    this.engine.dispose();
  }
}
