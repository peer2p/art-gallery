import { Color3, Frustum, Texture, type Camera, type Mesh, type PBRMaterial, type Plane, type Scene } from '@babylonjs/core';
import { computeArtworkAnisotropy } from './renderQuality.js';

export interface ArtworkStreamConfig {
  /** Maximum number of simultaneous full/high-resolution painting textures kept in GPU memory. */
  maxActiveHighRes: number;
  /** Maximum number of concurrent texture downloads/decodes in flight. */
  maxConcurrentLoads: number;
  /** Optional max width query parameter (?w=...) appended to /api/assets/:id/file URLs. */
  maxTextureWidthPx: number | null;
  /** Maximum distance (meters) at which visible artworks are promoted to high-res. */
  highResDistanceM: number;
  /** Distance (meters) beyond which out-of-view artworks are proactively evicted. */
  evictDistanceM: number;
  /** Number of upcoming artworks in tour order to preload ahead of the visitor. */
  preloadNextInTour: number;
  /** Minimum interval (ms) between automatic update evaluations. */
  updateIntervalMs: number;
}

export interface StreamableTextureLike {
  dispose: () => void;
}

export type StreamTextureFactory = (
  url: string,
  onLoad: () => void,
  onError: () => void,
) => StreamableTextureLike;

export interface StreamableArtworkRegistration {
  placementId: string;
  position: { x: number; y: number; z: number };
  mesh: Pick<Mesh, 'isInFrustum'>;
  material: Pick<PBRMaterial, 'albedoTexture' | 'albedoColor'>;
  highResUrl: string;
  thumbnailUrl: string | null;
  placeholderColor?: Color3;
}

export interface StreamCameraState {
  position: { x: number; y: number; z: number };
  forward: { x: number; y: number; z: number };
  frustumPlanes?: Plane[] | null;
}

export interface ArtworkStreamStats {
  totalRegistered: number;
  activeHighRes: number;
  loadingHighRes: number;
  activeThumbnails: number;
  evictions: number;
  loadsCompleted: number;
}

interface ManagedArtworkEntry extends StreamableArtworkRegistration {
  placeholderColor: Color3;
  tourIndex: number;
  state: 'low' | 'loading' | 'high';
  highResTexture: StreamableTextureLike | null;
  thumbnailTexture: StreamableTextureLike | null;
  thumbnailLoaded: boolean;
  lastVisibleAt: number;
  loadGeneration: number;
}

export const MOBILE_STREAM_CONFIG: ArtworkStreamConfig = {
  maxActiveHighRes: 6,
  maxConcurrentLoads: 2,
  maxTextureWidthPx: 1024,
  highResDistanceM: 14,
  evictDistanceM: 20,
  preloadNextInTour: 2,
  updateIntervalMs: 250,
};

export const DESKTOP_STREAM_CONFIG: ArtworkStreamConfig = {
  maxActiveHighRes: 64,
  maxConcurrentLoads: 4,
  maxTextureWidthPx: null,
  highResDistanceM: 250,
  evictDistanceM: 500,
  preloadNextInTour: 64,
  updateIntervalMs: 300,
};

/**
 * Detects mobile/iOS browsers where WebKit enforces strict WebGL/GPU memory limits.
 */
export function isMobileOrIosBrowser(
  nav: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'> | undefined = typeof navigator !== 'undefined'
    ? navigator
    : undefined,
): boolean {
  if (!nav) return false;
  const ua = nav.userAgent || '';
  if (/iPad|iPhone|iPod|Android|Mobile/i.test(ua)) return true;
  return nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1;
}

/**
 * Appends `?w=<maxWidthPx>` to internal `/api/assets/<id>/file` URLs for adaptive texture sizing.
 */
export function resolveAdaptiveTextureUrl(url: string, maxWidthPx: number | null): string {
  if (!maxWidthPx || maxWidthPx <= 0 || !url) return url;
  if (!/\/api\/assets\/[^/]+\/file(?:$|\?)/.test(url)) return url;
  if (/[?&]w=\d+/.test(url)) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}w=${Math.round(maxWidthPx)}`;
}

/**
 * Extracts a lightweight camera snapshot (position, forward vector, frustum planes) from a Babylon Camera.
 */
export function snapshotBabylonCamera(camera: Camera): StreamCameraState {
  const pos = camera.position;
  const fwd = camera.getDirection({ x: 0, y: 0, z: 1 } as never);
  let frustumPlanes: Plane[] | null = null;
  try {
    const transform = camera.getScene().getTransformMatrix();
    frustumPlanes = Frustum.GetPlanes(transform);
  } catch {
    frustumPlanes = null;
  }
  return {
    position: { x: pos.x, y: pos.y, z: pos.z },
    forward: { x: fwd.x, y: fwd.y, z: fwd.z },
    frustumPlanes,
  };
}

/**
 * Manages frustum-aware, distance-prioritized artwork texture streaming with tour preloading,
 * bounded download concurrency, and LRU GPU texture disposal to prevent mobile Safari OOM crashes.
 */
export class ArtworkStreamManager {
  public readonly config: ArtworkStreamConfig;
  private readonly entries = new Map<string, ManagedArtworkEntry>();
  private readonly textureFactory: StreamTextureFactory;
  private readonly now: () => number;
  private pinnedPlacementId: string | null = null;
  private lastCameraState: StreamCameraState | null = null;
  private lastUpdateAt = 0;
  private inFlightHighRes = 0;
  private evictions = 0;
  private loadsCompleted = 0;
  private disposed = false;

  constructor(
    scene: Scene | null,
    config?: Partial<ArtworkStreamConfig>,
    deps?: {
      textureFactory?: StreamTextureFactory;
      now?: () => number;
    },
  ) {
    const base = isMobileOrIosBrowser() ? MOBILE_STREAM_CONFIG : DESKTOP_STREAM_CONFIG;
    this.config = { ...base, ...config };
    this.now = deps?.now ?? (() => Date.now());
    this.textureFactory =
      deps?.textureFactory ??
      ((url, onLoad, onError) => {
        if (!scene) {
          throw new Error('Scene is required for default Babylon texture factory');
        }
        const tex = new Texture(
          url,
          scene,
          false,
          true,
          Texture.TRILINEAR_SAMPLINGMODE,
          onLoad,
          () => onError(),
        );
        const maxAniso = scene.getEngine().getCaps().maxAnisotropy ?? 4;
        tex.anisotropicFilteringLevel = computeArtworkAnisotropy(maxAniso, isMobileOrIosBrowser());
        return tex;
      });
  }

  public register(reg: StreamableArtworkRegistration): void {
    if (this.disposed) return;
    this.unregister(reg.placementId);

    const entry: ManagedArtworkEntry = {
      ...reg,
      placeholderColor: reg.placeholderColor ?? Color3.FromHexString('#e8e4dc'),
      tourIndex: -1,
      state: 'low',
      highResTexture: null,
      thumbnailTexture: null,
      thumbnailLoaded: false,
      lastVisibleAt: 0,
      loadGeneration: 0,
    };
    this.entries.set(reg.placementId, entry);

    // Load lightweight 240px thumbnail immediately (~0.3 MB VRAM) so walls are never blank
    if (entry.thumbnailUrl) {
      const gen = entry.loadGeneration;
      try {
        const thumbTex = this.textureFactory(
          entry.thumbnailUrl,
          () => {
            if (this.disposed || entry.loadGeneration !== gen || !this.entries.has(entry.placementId)) {
              thumbTex.dispose();
              return;
            }
            entry.thumbnailLoaded = true;
            if (entry.state !== 'high') {
              entry.material.albedoTexture = thumbTex as never;
              entry.material.albedoColor = Color3.White();
            }
          },
          () => {
            if (entry.thumbnailTexture === thumbTex) {
              entry.thumbnailTexture = null;
            }
            thumbTex.dispose();
          },
        );
        entry.thumbnailTexture = thumbTex;
      } catch {
        entry.thumbnailTexture = null;
      }
    }
  }

  public unregister(placementId: string): void {
    const entry = this.entries.get(placementId);
    if (!entry) return;
    entry.loadGeneration += 1;
    if (entry.state === 'loading') {
      this.inFlightHighRes = Math.max(0, this.inFlightHighRes - 1);
    }
    if (entry.highResTexture) {
      if (entry.material.albedoTexture === (entry.highResTexture as never)) {
        entry.material.albedoTexture = null;
      }
      entry.highResTexture.dispose();
      entry.highResTexture = null;
    }
    if (entry.thumbnailTexture) {
      if (entry.material.albedoTexture === (entry.thumbnailTexture as never)) {
        entry.material.albedoTexture = null;
      }
      entry.thumbnailTexture.dispose();
      entry.thumbnailTexture = null;
    }
    this.entries.delete(placementId);
    if (this.pinnedPlacementId === placementId) {
      this.pinnedPlacementId = null;
    }
  }

  public setTourOrder(orderedPlacementIds: string[]): void {
    for (const entry of this.entries.values()) {
      entry.tourIndex = -1;
    }
    orderedPlacementIds.forEach((id, idx) => {
      const entry = this.entries.get(id);
      if (entry) entry.tourIndex = idx;
    });
  }

  public prioritizePlacement(placementId: string): void {
    this.pinnedPlacementId = placementId;
    if (this.lastCameraState) {
      this.update(this.lastCameraState, true);
    }
  }

  public shouldUpdateNow(): boolean {
    if (this.disposed || this.entries.size === 0) return false;
    // On desktop when all artworks fit in budget and are already loaded, skip per-frame work completely
    if (this.entries.size <= this.config.maxActiveHighRes) {
      let allHigh = true;
      for (const entry of this.entries.values()) {
        if (entry.state !== 'high') {
          allHigh = false;
          break;
        }
      }
      if (allHigh) return false;
    }
    return this.now() - this.lastUpdateAt >= this.config.updateIntervalMs;
  }

  public update(camera: StreamCameraState, force = false): void {
    if (this.disposed || this.entries.size === 0) return;

    const currentTime = this.now();
    if (!force && this.lastCameraState) {
      const elapsed = currentTime - this.lastUpdateAt;
      const dx = camera.position.x - this.lastCameraState.position.x;
      const dy = camera.position.y - this.lastCameraState.position.y;
      const dz = camera.position.z - this.lastCameraState.position.z;
      const movedSq = dx * dx + dy * dy + dz * dz;
      const fwdDot =
        camera.forward.x * this.lastCameraState.forward.x +
        camera.forward.y * this.lastCameraState.forward.y +
        camera.forward.z * this.lastCameraState.forward.z;
      if (elapsed < this.config.updateIntervalMs && movedSq < 0.16 && fwdDot > 0.99) {
        return;
      }
    }

    this.lastCameraState = camera;
    this.lastUpdateAt = currentTime;

    const evaluated = this.evaluateEntries(camera, currentTime);

    // 1. Proactively evict out-of-view artworks beyond evictDistanceM
    for (const item of evaluated) {
      if (item.entry.state === 'high' && item.tier === 0 && item.distance > this.config.evictDistanceM) {
        this.evictEntry(item.entry);
      }
    }

    // 2. Determine desired promotions (tier >= 1) sorted by highest tier, then closest distance
    const wantsLoad = evaluated
      .filter((item) => item.tier >= 1 && item.entry.state === 'low')
      .sort((a, b) => (b.tier !== a.tier ? b.tier - a.tier : a.distance - b.distance));

    for (const candidate of wantsLoad) {
      if (this.inFlightHighRes >= this.config.maxConcurrentLoads) break;

      const activeCount = this.countActiveOrLoadingHighRes();
      if (activeCount >= this.config.maxActiveHighRes) {
        const evicted = this.evictLowestPriorityEntry(evaluated, candidate.tier);
        if (!evicted) break;
      }

      this.startHighResLoad(candidate.entry);
    }
  }

  public clear(): void {
    for (const id of Array.from(this.entries.keys())) {
      this.unregister(id);
    }
    this.pinnedPlacementId = null;
    this.lastCameraState = null;
    this.inFlightHighRes = 0;
  }

  public dispose(): void {
    this.clear();
    this.disposed = true;
  }

  public getStats(): ArtworkStreamStats {
    let activeHighRes = 0;
    let loadingHighRes = 0;
    let activeThumbnails = 0;
    for (const entry of this.entries.values()) {
      if (entry.state === 'high') activeHighRes += 1;
      else if (entry.state === 'loading') loadingHighRes += 1;
      if (entry.thumbnailTexture) activeThumbnails += 1;
    }
    return {
      totalRegistered: this.entries.size,
      activeHighRes,
      loadingHighRes,
      activeThumbnails,
      evictions: this.evictions,
      loadsCompleted: this.loadsCompleted,
    };
  }

  private evaluateEntries(
    camera: StreamCameraState,
    currentTime: number,
  ): Array<{ entry: ManagedArtworkEntry; distance: number; inView: boolean; tier: number }> {
    const raw: Array<{ entry: ManagedArtworkEntry; distance: number; inView: boolean; tier: number }> = [];
    let anchorTourIndex = -1;
    let anchorDist = Infinity;

    for (const entry of this.entries.values()) {
      const dx = entry.position.x - camera.position.x;
      const dy = entry.position.y - camera.position.y;
      const dz = entry.position.z - camera.position.z;
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);

      const inView = this.isEntryInView(entry, camera, dx, dy, dz, distance);
      if (inView) {
        entry.lastVisibleAt = currentTime;
      }

      if (entry.placementId === this.pinnedPlacementId && entry.tourIndex >= 0) {
        anchorTourIndex = entry.tourIndex;
        anchorDist = -1;
      } else if (entry.tourIndex >= 0 && inView && distance < anchorDist) {
        anchorTourIndex = entry.tourIndex;
        anchorDist = distance;
      }

      let tier = 0;
      if (entry.placementId === this.pinnedPlacementId) {
        tier = 3;
        entry.lastVisibleAt = currentTime;
      } else if (inView && distance <= this.config.highResDistanceM) {
        tier = 2;
      } else if (distance <= this.config.highResDistanceM * 0.55) {
        // Immediate proximity preload so turning around feels instant
        tier = 1;
      }

      raw.push({ entry, distance, inView, tier });
    }

    // Boost upcoming artworks in tour order into Preload tier (Tier 1)
    if (anchorTourIndex >= 0 && this.config.preloadNextInTour > 0) {
      const tourEntriesCount = raw.filter((r) => r.entry.tourIndex >= 0).length;
      if (tourEntriesCount > 0) {
        const upcomingIndices = new Set<number>();
        for (let step = 1; step <= this.config.preloadNextInTour; step++) {
          upcomingIndices.add((anchorTourIndex + step) % tourEntriesCount);
        }
        for (const item of raw) {
          if (item.tier === 0 && upcomingIndices.has(item.entry.tourIndex)) {
            item.tier = 1;
          }
        }
      }
    }

    return raw;
  }

  private isEntryInView(
    entry: ManagedArtworkEntry,
    camera: StreamCameraState,
    dx: number,
    dy: number,
    dz: number,
    distance: number,
  ): boolean {
    if (distance < 1.2) return true;
    if (camera.frustumPlanes && camera.frustumPlanes.length >= 6 && typeof entry.mesh.isInFrustum === 'function') {
      try {
        return entry.mesh.isInFrustum(camera.frustumPlanes);
      } catch {
        // Fall through to view-cone check
      }
    }
    const invDist = 1 / Math.max(0.0001, distance);
    const dot =
      (dx * invDist) * camera.forward.x +
      (dy * invDist) * camera.forward.y +
      (dz * invDist) * camera.forward.z;
    // ~115° wide view cone so artworks entering the periphery start loading early
    return dot >= 0.42;
  }

  private countActiveOrLoadingHighRes(): number {
    let count = 0;
    for (const entry of this.entries.values()) {
      if (entry.state === 'high' || entry.state === 'loading') {
        count += 1;
      }
    }
    return count;
  }

  private evictLowestPriorityEntry(
    evaluated: Array<{ entry: ManagedArtworkEntry; distance: number; inView: boolean; tier: number }>,
    incomingTier: number,
  ): boolean {
    const candidates = evaluated
      .filter((item) => item.entry.state === 'high' && item.tier < incomingTier)
      .sort((a, b) => {
        if (a.tier !== b.tier) return a.tier - b.tier;
        if (a.entry.lastVisibleAt !== b.entry.lastVisibleAt) {
          return a.entry.lastVisibleAt - b.entry.lastVisibleAt;
        }
        return b.distance - a.distance;
      });

    if (candidates.length === 0) return false;
    this.evictEntry(candidates[0].entry);
    return true;
  }

  private evictEntry(entry: ManagedArtworkEntry): void {
    if (entry.state !== 'high' && !entry.highResTexture) return;
    entry.loadGeneration += 1;
    const oldTex = entry.highResTexture;
    entry.highResTexture = null;
    entry.state = 'low';

    if (entry.thumbnailTexture && entry.thumbnailLoaded) {
      entry.material.albedoTexture = entry.thumbnailTexture as never;
      entry.material.albedoColor = Color3.White();
    } else {
      entry.material.albedoTexture = null;
      entry.material.albedoColor = entry.placeholderColor;
    }

    oldTex?.dispose();
    this.evictions += 1;
  }

  private startHighResLoad(entry: ManagedArtworkEntry): void {
    entry.state = 'loading';
    entry.loadGeneration += 1;
    const gen = entry.loadGeneration;
    this.inFlightHighRes += 1;

    const url = resolveAdaptiveTextureUrl(entry.highResUrl, this.config.maxTextureWidthPx);

    const onFinish = () => {
      this.inFlightHighRes = Math.max(0, this.inFlightHighRes - 1);
      if (!this.disposed && this.lastCameraState) {
        this.update(this.lastCameraState, true);
      }
    };

    try {
      const tex = this.textureFactory(
        url,
        () => {
          if (this.disposed || entry.loadGeneration !== gen || !this.entries.has(entry.placementId)) {
            tex.dispose();
            onFinish();
            return;
          }
          entry.highResTexture = tex;
          entry.state = 'high';
          entry.material.albedoTexture = tex as never;
          entry.material.albedoColor = Color3.White();
          this.loadsCompleted += 1;
          onFinish();
        },
        () => {
          if (entry.loadGeneration === gen && entry.state === 'loading') {
            entry.state = 'low';
          }
          tex.dispose();
          onFinish();
        },
      );
      // Store reference immediately in case unregister/dispose happens before onLoad
      entry.highResTexture = tex;
    } catch {
      entry.state = 'low';
      onFinish();
    }
  }
}
