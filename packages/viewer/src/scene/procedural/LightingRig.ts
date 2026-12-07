import {
  AbstractMesh,
  Camera,
  Color3,
  DefaultRenderingPipeline,
  DirectionalLight,
  HemisphericLight,
  ImageProcessingConfiguration,
  RenderTargetTexture,
  SSAO2RenderingPipeline,
  Scene,
  ShadowGenerator,
  SpotLight,
  Vector3,
} from '@babylonjs/core';
import type { ProceduralGalleryConfig } from '@art-gallery/shared';
import type { FloorPlan } from './FloorPlanGenerator.js';
import { kelvinToColor3 } from './PbrMaterialFactory.js';
import { isMobileOrIosBrowser } from '../ArtworkStreamManager.js';
import { configurePipelineAntialiasing } from '../renderQuality.js';

export interface LightingRigHandle {
  shadowGenerator: ShadowGenerator | null;
  addShadowCaster: (mesh: AbstractMesh) => void;
  /** Re-renders the static shadow map once on the next frame (after scene/edit mutations). */
  refreshShadows: () => void;
  dispose: () => void;
}

function isIosBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  return navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1;
}

/**
 * Sets up physically-motivated museum lighting:
 * - Studio IBL environment for realistic PBR floor & metal reflections
 * - Soft ambient fill (HemisphericLight)
 * - Angled skylight/key DirectionalLight with soft PCF shadows
 * - Budgeted warm/neutral gallery SpotLights along key halls
 * - ACES Filmic Tone Mapping + subtle Bloom via DefaultRenderingPipeline
 */
export function buildLightingRig(
  plan: FloorPlan,
  config: ProceduralGalleryConfig,
  shadowCasters: AbstractMesh[],
  camera: Camera,
  scene: Scene,
): LightingRigHandle {
  const preset = config.lightingPreset ?? 'warm_museum';
  const ambientBase =
    config.ambientIntensity ??
    (preset === 'dramatic_spot' ? 0.35 : preset === 'bright_white_cube' ? 0.85 : 0.65);

  const envIntensity = config.environmentIntensity ?? 0.85;
  scene.environmentIntensity = envIntensity;

  // Lightweight default studio environment for PBR reflections (browser WebGL only)
  const hasBrowserWebGL =
    typeof window !== 'undefined' &&
    typeof XMLHttpRequest !== 'undefined' &&
    scene.getEngine().getCaps().maxTextureSize > 0;

  let envHelper: ReturnType<Scene['createDefaultEnvironment']> = null;
  try {
    if (hasBrowserWebGL) {
      envHelper = scene.createDefaultEnvironment({
        createGround: false,
        createSkybox: false,
      });
    }
  } catch {
    // Headless or restricted WebGL environment
  }

  const hemi = new HemisphericLight('galleryHemiLight', new Vector3(0, 1, 0), scene);
  hemi.intensity = ambientBase;
  hemi.diffuse =
    preset === 'daylight' || preset === 'bright_white_cube'
      ? Color3.FromHexString('#f8fbff')
      : Color3.FromHexString('#fffaf2');
  hemi.groundColor = Color3.FromHexString('#c9c5be');

  // Center primary directional light over the floor plan so interior props cast crisp soft shadows
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let maxH = 4.6;
  for (const room of plan.rooms) {
    minX = Math.min(minX, room.centerX - room.width / 2);
    maxX = Math.max(maxX, room.centerX + room.width / 2);
    minZ = Math.min(minZ, room.centerZ - room.depth / 2);
    maxZ = Math.max(maxZ, room.centerZ + room.depth / 2);
    maxH = Math.max(maxH, room.height);
  }
  const planCenterX = Number.isFinite(minX) ? (minX + maxX) / 2 : 0;
  const planCenterZ = Number.isFinite(minZ) ? (minZ + maxZ) / 2 : 0;

  const elevRad = ((config.skylightSunElevationDeg ?? 58) * Math.PI) / 180;
  const azimRad = ((config.skylightSunAzimuthDeg ?? 34) * Math.PI) / 180;
  const dir = new Vector3(
    Math.cos(elevRad) * Math.sin(azimRad),
    -Math.sin(elevRad),
    Math.cos(elevRad) * Math.cos(azimRad),
  ).normalize();

  const keyLight = new DirectionalLight('galleryKeyLight', dir, scene);
  keyLight.position = new Vector3(planCenterX - 6, maxH + 10, planCenterZ - 6);
  keyLight.autoUpdateExtends = true;
  keyLight.autoCalcShadowZBounds = true;
  keyLight.intensity =
    config.keyLightIntensity ?? (preset === 'dramatic_spot' ? 0.9 : preset === 'daylight' ? 1.65 : 1.35);
  keyLight.diffuse =
    preset === 'daylight'
      ? Color3.FromHexString('#f7fbff')
      : kelvinToColor3(config.spotColorTempKelvin ?? 3800);

  let shadowGenerator: ShadowGenerator | null = null;
  const isIos = isIosBrowser();
  const isMobile = isIos || isMobileOrIosBrowser();
  if (config.shadowsEnabled ?? true) {
    const quality = config.shadowQuality ?? 'high';
    const requestedMapSize = quality === 'ultra' ? 4096 : quality === 'high' ? 2048 : quality === 'low' ? 512 : 1024;
    const mapSize = isMobile ? Math.min(requestedMapSize, 1024) : requestedMapSize;
    try {
      shadowGenerator = new ShadowGenerator(mapSize, keyLight);
      shadowGenerator.usePercentageCloserFiltering = true;
      shadowGenerator.filteringQuality = isMobile
        ? ShadowGenerator.QUALITY_LOW
        : quality === 'ultra'
          ? ShadowGenerator.QUALITY_HIGH
          : ShadowGenerator.QUALITY_MEDIUM;
      shadowGenerator.transparencyShadow = false;
      shadowGenerator.bias = 0.0004;
      shadowGenerator.normalBias = 0.008;
      shadowGenerator.setDarkness(config.shadowDarkness ?? 0.35);
      for (const caster of shadowCasters) {
        shadowGenerator.addShadowCaster(caster, true);
      }
      // Bake static gallery shadows once instead of re-rendering the entire shadow map every frame
      const shadowMap = shadowGenerator.getShadowMap();
      if (shadowMap) {
        shadowMap.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      }
    } catch {
      shadowGenerator = null;
    }
  }

  // Budgeted accent SpotLights per main hall (reduced on mobile to keep PBR fragment shaders fast)
  const spotColor = kelvinToColor3(config.spotColorTempKelvin ?? 3600);
  const spotIntensity = config.spotIntensity ?? 1.3;
  const spotAngle = ((config.spotAngleDeg ?? 52) * Math.PI) / 180;

  const maxHallSpots = isMobile ? 1 : 3;
  const hallRooms = plan.rooms.filter((r) => r.kind === 'hall').slice(0, maxHallSpots);
  for (const room of hallRooms) {
    const spot = new SpotLight(
      `hall_spot_${room.id}`,
      new Vector3(room.centerX, room.height - 0.3, room.centerZ + room.depth * 0.15),
      new Vector3(0, -0.75, -0.65).normalize(),
      spotAngle,
      1.8,
      scene,
    );
    spot.intensity = spotIntensity;
    spot.diffuse = spotColor;
    spot.range = Math.max(room.width, room.depth) * 1.4;
  }

  // Post-processing: ACES Filmic Tone Mapping + subtle Bloom (desktop only)
  let pipeline: DefaultRenderingPipeline | null = null;
  try {
    if (hasBrowserWebGL) {
      // Avoid 16-bit float HDR + 4x MSAA render targets on mobile/iOS Safari to stay within GPU memory/bandwidth budgets
      pipeline = new DefaultRenderingPipeline('galleryPipeline', !isMobile, scene, [camera]);
      const caps = scene.getEngine().getCaps();
      configurePipelineAntialiasing(pipeline, isMobile ? 1 : (caps.maxMSAASamples ?? 1));
      pipeline.imageProcessingEnabled = true;
      pipeline.imageProcessing.toneMappingEnabled = true;
      pipeline.imageProcessing.toneMappingType =
        (config.toneMapping ?? 'aces') === 'aces'
          ? ImageProcessingConfiguration.TONEMAPPING_ACES
          : ImageProcessingConfiguration.TONEMAPPING_STANDARD;
      pipeline.imageProcessing.exposure = config.exposure ?? (preset === 'bright_white_cube' ? 1.08 : 1.0);
      pipeline.imageProcessing.contrast = config.contrast ?? 1.08;

      if (!isMobile && (config.bloomEnabled ?? true)) {
        pipeline.bloomEnabled = true;
        pipeline.bloomThreshold = 0.88;
        pipeline.bloomWeight = 0.18;
        pipeline.bloomKernel = 32;
        pipeline.bloomScale = 0.5;
      }
    }
  } catch {
    pipeline = null;
  }

  // Optional Screen-Space Ambient Occlusion (SSAO2) for soft floor/wall/bench contact shadows (WebGL2 desktop only)
  let ssao: SSAO2RenderingPipeline | null = null;
  try {
    if (!isMobile && (config.ssaoEnabled ?? false) && hasBrowserWebGL && scene.getEngine().version >= 2) {
      ssao = new SSAO2RenderingPipeline('gallerySSAO', scene, { ssaoRatio: 0.5, blurRatio: 1 }, [camera]);
      ssao.radius = 1.6;
      ssao.totalStrength = config.ssaoStrength ?? 1.0;
      ssao.samples = 16;
      ssao.maxZ = 60;
    }
  } catch {
    ssao = null;
  }

  const refreshShadows = () => {
    const shadowMap = shadowGenerator?.getShadowMap();
    if (!shadowMap) return;
    shadowMap.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    shadowMap.resetRefreshCounter();
  };

  return {
    shadowGenerator,
    addShadowCaster: (mesh: AbstractMesh) => {
      shadowGenerator?.addShadowCaster(mesh, true);
    },
    refreshShadows,
    dispose: () => {
      ssao?.dispose();
      pipeline?.dispose();
      shadowGenerator?.dispose();
      envHelper?.dispose();
    },
  };
}
