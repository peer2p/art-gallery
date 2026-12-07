import { Color3 } from '@babylonjs/core';
import { describe, expect, it, vi } from 'vitest';
import {
  ArtworkStreamManager,
  isMobileOrIosBrowser,
  resolveAdaptiveTextureUrl,
  type StreamableTextureLike,
} from './ArtworkStreamManager.js';

interface FakeTexture extends StreamableTextureLike {
  url: string;
  disposed: boolean;
  complete: () => void;
  fail: () => void;
}

function createFakeTextureFactory() {
  const created: FakeTexture[] = [];
  const factory = (url: string, onLoad: () => void, onError: () => void): FakeTexture => {
    const tex: FakeTexture = {
      url,
      disposed: false,
      dispose: () => {
        tex.disposed = true;
      },
      complete: () => onLoad(),
      fail: () => onError(),
    };
    created.push(tex);
    return tex;
  };
  return { created, factory };
}

function makeMaterial() {
  return {
    albedoTexture: null as unknown as never,
    albedoColor: Color3.White(),
  };
}

describe('ArtworkStreamManager', () => {
  it('appends ?w=<px> only to internal /api/assets/:id/file URLs', () => {
    expect(resolveAdaptiveTextureUrl('/api/assets/abc-123/file', 1024)).toBe('/api/assets/abc-123/file?w=1024');
    expect(resolveAdaptiveTextureUrl('https://gallery.example/api/assets/abc/file', 1024)).toBe(
      'https://gallery.example/api/assets/abc/file?w=1024',
    );
    expect(resolveAdaptiveTextureUrl('/api/assets/abc-123/file?w=512', 1024)).toBe('/api/assets/abc-123/file?w=512');
    expect(resolveAdaptiveTextureUrl('/api/assets/abc-123/file', null)).toBe('/api/assets/abc-123/file');
    expect(resolveAdaptiveTextureUrl('https://cdn.example/art.jpg', 1024)).toBe('https://cdn.example/art.jpg');
  });

  it('detects iOS, iPadOS, and Android mobile browsers', () => {
    expect(isMobileOrIosBrowser({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)', platform: 'iPhone', maxTouchPoints: 5 })).toBe(true);
    expect(isMobileOrIosBrowser({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 })).toBe(true);
    expect(isMobileOrIosBrowser({ userAgent: 'Mozilla/5.0 (Linux; Android 15)', platform: 'Linux', maxTouchPoints: 5 })).toBe(true);
    expect(isMobileOrIosBrowser({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 0 })).toBe(false);
  });

  it('loads thumbnails immediately and promotes only visible artworks respecting concurrency limits', () => {
    const { created, factory } = createFakeTextureFactory();
    let clock = 1000;
    const manager = new ArtworkStreamManager(
      null,
      {
        maxActiveHighRes: 4,
        maxConcurrentLoads: 2,
        maxTextureWidthPx: 1024,
        highResDistanceM: 12,
        evictDistanceM: 18,
        preloadNextInTour: 0,
      },
      { textureFactory: factory, now: () => clock },
    );

    const mat1 = makeMaterial();
    const mat2 = makeMaterial();
    const mat3 = makeMaterial();
    const matBehind = makeMaterial();

    // 3 artworks in front (+Z), 1 far behind (-Z)
    manager.register({
      placementId: 'p1',
      position: { x: 0, y: 1.6, z: 3 },
      mesh: { isInFrustum: () => true },
      material: mat1,
      highResUrl: '/api/assets/a1/file',
      thumbnailUrl: '/api/assets/a1/thumbnail',
    });
    manager.register({
      placementId: 'p2',
      position: { x: 0, y: 1.6, z: 6 },
      mesh: { isInFrustum: () => true },
      material: mat2,
      highResUrl: '/api/assets/a2/file',
      thumbnailUrl: '/api/assets/a2/thumbnail',
    });
    manager.register({
      placementId: 'p3',
      position: { x: 0, y: 1.6, z: 9 },
      mesh: { isInFrustum: () => true },
      material: mat3,
      highResUrl: '/api/assets/a3/file',
      thumbnailUrl: '/api/assets/a3/thumbnail',
    });
    manager.register({
      placementId: 'pBehind',
      position: { x: 0, y: 1.6, z: -25 },
      mesh: { isInFrustum: () => false },
      material: matBehind,
      highResUrl: '/api/assets/a4/file',
      thumbnailUrl: '/api/assets/a4/thumbnail',
    });

    // Complete all 4 lightweight thumbnails
    expect(created).toHaveLength(4);
    created.forEach((t) => t.complete());

    // Trigger camera update looking toward +Z
    manager.update({ position: { x: 0, y: 1.6, z: 0 }, forward: { x: 0, y: 0, z: 1 } }, true);

    // Concurrency limit = 2: only p1 & p2 (closest visible) start loading high-res with ?w=1024
    const highResLoads = created.slice(4);
    expect(highResLoads.map((t) => t.url)).toEqual([
      '/api/assets/a1/file?w=1024',
      '/api/assets/a2/file?w=1024',
    ]);
    expect(manager.getStats().loadingHighRes).toBe(2);

    // Finish p1 -> queue immediately pumps p3; pBehind is never loaded
    highResLoads[0].complete();
    expect(created.slice(4).map((t) => t.url)).toEqual([
      '/api/assets/a1/file?w=1024',
      '/api/assets/a2/file?w=1024',
      '/api/assets/a3/file?w=1024',
    ]);

    created[5].complete();
    created[6].complete();
    expect(manager.getStats().activeHighRes).toBe(3);
    expect(manager.getStats().loadingHighRes).toBe(0);
    expect(created.some((t) => t.url.includes('a4/file'))).toBe(false);

    manager.dispose();
  });

  it('preloads upcoming tour artworks and evicts least-recently-used out-of-view textures when over budget', () => {
    const { created, factory } = createFakeTextureFactory();
    let clock = 1000;
    const manager = new ArtworkStreamManager(
      null,
      {
        maxActiveHighRes: 2,
        maxConcurrentLoads: 2,
        maxTextureWidthPx: 1024,
        highResDistanceM: 12,
        evictDistanceM: 50,
        preloadNextInTour: 1,
      },
      { textureFactory: factory, now: () => clock },
    );

    const mats = [makeMaterial(), makeMaterial(), makeMaterial()];
    manager.register({
      placementId: 'w1',
      position: { x: 0, y: 1.6, z: 4 },
      mesh: { isInFrustum: () => true },
      material: mats[0],
      highResUrl: '/api/assets/1/file',
      thumbnailUrl: '/api/assets/1/thumbnail',
    });
    manager.register({
      placementId: 'w2',
      position: { x: 0, y: 1.6, z: -20 },
      mesh: { isInFrustum: () => false },
      material: mats[1],
      highResUrl: '/api/assets/2/file',
      thumbnailUrl: '/api/assets/2/thumbnail',
    });
    manager.register({
      placementId: 'w3',
      position: { x: 0, y: 1.6, z: -30 },
      mesh: { isInFrustum: () => false },
      material: mats[2],
      highResUrl: '/api/assets/3/file',
      thumbnailUrl: '/api/assets/3/thumbnail',
    });
    manager.setTourOrder(['w1', 'w2', 'w3']);

    // Finish thumbnails
    created.slice(0, 3).forEach((t) => t.complete());

    // Looking at w1 -> loads w1 (visible) AND preloads w2 (next in tour!)
    manager.update({ position: { x: 0, y: 1.6, z: 0 }, forward: { x: 0, y: 0, z: 1 } }, true);
    expect(created.slice(3).map((t) => t.url)).toEqual([
      '/api/assets/1/file?w=1024',
      '/api/assets/2/file?w=1024',
    ]);
    created[3].complete();
    created[4].complete();
    expect(manager.getStats().activeHighRes).toBe(2);

    // Move camera to face w3 (now w1 and w2 are out of view); budget=2 forces eviction of w2/w1
    clock += 1000;
    manager.update({ position: { x: 0, y: 1.6, z: -26 }, forward: { x: 0, y: 0, z: -1 } }, true);

    const w3Tex = created.find((t) => t.url === '/api/assets/3/file?w=1024');
    expect(w3Tex).toBeDefined();
    w3Tex?.complete();

    expect(manager.getStats().evictions).toBeGreaterThanOrEqual(1);
    expect(manager.getStats().activeHighRes).toBeLessThanOrEqual(2);
    // At least one old high-res texture was disposed and its material reverted to its thumbnail
    expect(created[3].disposed || created[4].disposed).toBe(true);

    manager.dispose();
    // Dispose releases all remaining textures
    expect(created.every((t) => t.disposed)).toBe(true);
  });

  it('prioritizes focused placements immediately via prioritizePlacement()', () => {
    const { created, factory } = createFakeTextureFactory();
    const manager = new ArtworkStreamManager(
      null,
      {
        maxActiveHighRes: 2,
        maxConcurrentLoads: 1,
        maxTextureWidthPx: null,
        highResDistanceM: 10,
        evictDistanceM: 20,
        preloadNextInTour: 0,
      },
      { textureFactory: factory },
    );

    const matFar = makeMaterial();
    manager.register({
      placementId: 'far-work',
      position: { x: 40, y: 1.6, z: 40 },
      mesh: { isInFrustum: () => false },
      material: matFar,
      highResUrl: '/api/assets/far/file',
      thumbnailUrl: null,
    });

    manager.update({ position: { x: 0, y: 1.6, z: 0 }, forward: { x: 0, y: 0, z: 1 } }, true);
    expect(created).toHaveLength(0);

    manager.prioritizePlacement('far-work');
    expect(created.map((t) => t.url)).toEqual(['/api/assets/far/file']);
    created[0].complete();
    expect(manager.getStats().activeHighRes).toBe(1);

    manager.dispose();
  });

  it('skips per-frame camera snapshots via shouldUpdateNow() when throttled or all artworks fit in budget', () => {
    const { created, factory } = createFakeTextureFactory();
    let clock = 1000;
    const manager = new ArtworkStreamManager(
      null,
      {
        maxActiveHighRes: 64,
        maxConcurrentLoads: 4,
        maxTextureWidthPx: null,
        highResDistanceM: 250,
        evictDistanceM: 500,
        preloadNextInTour: 64,
        updateIntervalMs: 300,
      },
      { textureFactory: factory, now: () => clock },
    );

    expect(manager.shouldUpdateNow()).toBe(false);

    manager.register({
      placementId: 'd1',
      position: { x: 0, y: 1.6, z: 4 },
      mesh: { isInFrustum: () => true },
      material: makeMaterial(),
      highResUrl: '/api/assets/d1/file',
      thumbnailUrl: null,
    });

    expect(manager.shouldUpdateNow()).toBe(true);
    manager.update({ position: { x: 0, y: 1.6, z: 0 }, forward: { x: 0, y: 0, z: 1 } }, true);

    // Throttled within 300ms
    clock += 100;
    expect(manager.shouldUpdateNow()).toBe(false);

    // After load completes and all entries fit in budget, shouldUpdateNow() stays false forever (zero desktop overhead)
    created[0].complete();
    clock += 500;
    expect(manager.shouldUpdateNow()).toBe(false);

    manager.dispose();
  });
});
