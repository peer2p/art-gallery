import { describe, expect, it } from 'vitest';
import type { ProceduralGalleryConfig } from '@art-gallery/shared';
import { generateFloorPlan } from './procedural/FloorPlanGenerator.js';
import {
  DEFAULT_AUTO_HANG_OPTIONS,
  planAutoHanging,
  type AutoHangArtworkCandidate,
  type AutoHangContext,
  type ExistingWallPlacement,
} from './AutoHangPlanner.js';

const BASE_GALLERY_CONFIG: ProceduralGalleryConfig = {
  widthMeters: 12,
  depthMeters: 16,
  heightMeters: 4.4,
  wallMaterial: { albedoColor: '#f5f4f0', roughness: 0.85, metallic: 0, uvScale: 1 },
  floorMaterial: { albedoColor: '#6b7075', roughness: 0.28, metallic: 0.05, uvScale: 4 },
  ceilingMaterial: { albedoColor: '#fafafa', roughness: 0.9, metallic: 0, uvScale: 1 },
  lightingPreset: 'warm_museum',
  layoutType: 'single_hall',
  roomCount: 1,
};

function makeContext(
  overrides: Partial<ProceduralGalleryConfig> = {},
  existingWallPlacements: ExistingWallPlacement[] = [],
): AutoHangContext {
  const cfg: ProceduralGalleryConfig = { ...BASE_GALLERY_CONFIG, ...overrides };
  const plan = generateFloorPlan(cfg);
  return {
    floorPlan: plan,
    existingWallPlacements,
    spawnPosition: plan.spawnPosition,
    spawnRotationY: plan.spawnRotationY,
    wallHeightMeters: cfg.heightMeters,
  };
}

function makeArtwork(
  id: string,
  overrides: Partial<AutoHangArtworkCandidate> = {},
): AutoHangArtworkCandidate {
  return {
    id,
    title: `Artwork ${id}`,
    workNumber: id,
    year: '2024',
    medium: 'Oil on canvas',
    outerWidthMeters: 1.0,
    outerHeightMeters: 1.2,
    ...overrides,
  };
}

describe('AutoHangPlanner', () => {
  it('hangs artworks with top edge aligned to hangingHeightMeters by default (2.5m)', () => {
    const ctx = makeContext();
    const artworks = [
      makeArtwork('a1', { outerHeightMeters: 1.0 }),
      makeArtwork('a2', { outerHeightMeters: 1.6 }),
    ];

    const res = planAutoHanging(artworks, ctx);
    expect(res.unplacedArtworkIds).toEqual([]);
    expect(res.placements).toHaveLength(2);

    const p1 = res.placements.find((p) => p.artworkId === 'a1')!;
    const p2 = res.placements.find((p) => p.artworkId === 'a2')!;
    // top edge = y + height/2 = 2.5
    expect(p1.position.y + 0.5).toBeCloseTo(2.5, 2);
    expect(p2.position.y + 0.8).toBeCloseTo(2.5, 2);
  });

  it('respects maxArtworksPerWall and distributes across walls', () => {
    const ctx = makeContext();
    const artworks = [
      makeArtwork('a1'),
      makeArtwork('a2'),
      makeArtwork('a3'),
      makeArtwork('a4'),
      makeArtwork('a5'),
    ];

    const res = planAutoHanging(artworks, ctx, { maxArtworksPerWall: 2 });
    expect(res.unplacedArtworkIds).toEqual([]);
    expect(res.placements).toHaveLength(5);

    const byWall = new Map<string, number>();
    for (const p of res.placements) {
      byWall.set(p.surfaceMeshName, (byWall.get(p.surfaceMeshName) ?? 0) + 1);
    }
    for (const count of byWall.values()) {
      expect(count).toBeLessThanOrEqual(2);
    }
    expect(byWall.size).toBe(3);
  });

  it('caps horizontal gap between adjacent artworks to maxSpacingMeters', () => {
    // Wide 20m hall so unconstrained even gap would far exceed 3.0m
    const ctx = makeContext({ widthMeters: 20, depthMeters: 20 });
    const artworks = [
      makeArtwork('a1', { outerWidthMeters: 1.0 }),
      makeArtwork('a2', { outerWidthMeters: 1.0 }),
    ];

    const res = planAutoHanging(artworks, ctx, {
      maxArtworksPerWall: 2,
      maxSpacingMeters: 3.0,
    });
    expect(res.placements).toHaveLength(2);
    const [p1, p2] = res.placements;
    expect(p1.surfaceMeshName).toBe(p2.surfaceMeshName);

    const centerDist = Math.hypot(p2.position.x - p1.position.x, p2.position.z - p1.position.z);
    const edgeGap = centerDist - 1.0; // both are 1.0m wide
    expect(edgeGap).toBeLessThanOrEqual(3.01);
    expect(edgeGap).toBeGreaterThanOrEqual(DEFAULT_AUTO_HANG_OPTIONS.minSpacingMeters - 0.01);
  });

  it('clusters by technique/medium and never mixes different techniques on the same wall', () => {
    const ctx = makeContext();
    const artworks = [
      makeArtwork('oil1', { medium: 'Oil on canvas' }),
      makeArtwork('oil2', { medium: 'oil on canvas ' }),
      makeArtwork('oil3', { medium: 'Oil on canvas' }),
      makeArtwork('wc1', { medium: 'Watercolor' }),
      makeArtwork('wc2', { medium: 'Watercolor' }),
    ];

    const res = planAutoHanging(artworks, ctx, {
      clusterByMedium: true,
      maxArtworksPerWall: 2,
    });
    expect(res.unplacedArtworkIds).toEqual([]);
    expect(res.placements).toHaveLength(5);

    const mediaByWall = new Map<string, Set<string>>();
    for (const p of res.placements) {
      const set = mediaByWall.get(p.surfaceMeshName) ?? new Set<string>();
      set.add(p.mediumKey);
      mediaByWall.set(p.surfaceMeshName, set);
    }
    for (const mediaSet of mediaByWall.values()) {
      expect(mediaSet.size).toBe(1);
    }
  });

  it('allows mixing techniques on the same wall when clusterByMedium is false', () => {
    const ctx = makeContext();
    const artworks = [
      makeArtwork('a1', { medium: 'Oil' }),
      makeArtwork('a2', { medium: 'Watercolor' }),
    ];

    const res = planAutoHanging(artworks, ctx, {
      clusterByMedium: false,
      maxArtworksPerWall: 2,
    });
    expect(res.placements).toHaveLength(2);
    expect(res.placements[0].surfaceMeshName).toBe(res.placements[1].surfaceMeshName);
  });

  it('enforces maxArtworksPerPassageWall on portal and corridor walls (including 0 to skip)', () => {
    const ctx = makeContext({
      layoutType: 'enfilade',
      roomCount: 2,
      corridorsBetweenRooms: true,
    });
    const artworks = Array.from({ length: 12 }, (_, i) => makeArtwork(`a${i + 1}`));

    const resSkip = planAutoHanging(artworks, ctx, {
      maxArtworksPerWall: 2,
      maxArtworksPerPassageWall: 0,
      clusterByMedium: false,
    });
    expect(resSkip.placements.every((p) => !p.isPassageWall)).toBe(true);

    const resLimitOne = planAutoHanging(artworks, ctx, {
      maxArtworksPerWall: 3,
      maxArtworksPerPassageWall: 1,
      clusterByMedium: false,
    });
    const passageCounts = new Map<string, number>();
    for (const p of resLimitOne.placements) {
      if (p.isPassageWall) {
        const key = `${p.surfaceMeshName}:${p.roomId}`;
        passageCounts.set(key, (passageCounts.get(key) ?? 0) + 1);
      }
    }
    for (const count of passageCounts.values()) {
      expect(count).toBeLessThanOrEqual(1);
    }
  });

  it('reverses wall traversal and left/right order when clockwise is false', () => {
    const ctx = makeContext();
    const artworks = [
      makeArtwork('a1', { workNumber: '01' }),
      makeArtwork('a2', { workNumber: '02' }),
      makeArtwork('a3', { workNumber: '03' }),
    ];

    const cw = planAutoHanging(artworks, ctx, { clockwise: true, maxArtworksPerWall: 2 });
    const ccw = planAutoHanging(artworks, ctx, { clockwise: false, maxArtworksPerWall: 2 });

    expect(cw.placements).toHaveLength(3);
    expect(ccw.placements).toHaveLength(3);
    // Starting wall differs between clockwise (west first from south spawn) and counter-clockwise (east first)
    expect(cw.placements[0].surfaceMeshName).not.toBe(ccw.placements[0].surfaceMeshName);
  });

  it('respects already-hung artworks on walls and avoids overlap', () => {
    const ctx = makeContext();
    // Pre-hang one artwork on the west wall (x = -6, z = 0, facing +X -> rotY = PI/2)
    const existing: ExistingWallPlacement = {
      id: 'existing-1',
      artworkId: 'old-art',
      medium: 'Oil on canvas',
      position: { x: -6, y: 1.9, z: 0 },
      rotation: { x: 0, y: Math.PI / 2, z: 0 },
      surfaceMeshName: 'wall_r0_west',
      outerWidthMeters: 1.2,
    };
    ctx.existingWallPlacements = [existing];

    const artworks = [
      makeArtwork('n1', { medium: 'Oil on canvas', outerWidthMeters: 1.0 }),
      makeArtwork('n2', { medium: 'Oil on canvas', outerWidthMeters: 1.0 }),
    ];

    const res = planAutoHanging(artworks, ctx, {
      maxArtworksPerWall: 2,
      minSpacingMeters: 0.6,
      maxSpacingMeters: 3.0,
    });

    expect(res.unplacedArtworkIds).toEqual([]);
    const onWest = res.placements.filter((p) => p.surfaceMeshName === 'wall_r0_west');
    // Only 1 additional artwork allowed on west wall because 1 is already hung and maxArtworksPerWall = 2
    expect(onWest).toHaveLength(1);
    // Must not overlap the existing artwork at z = 0 (half widths 0.6 + 0.5 + minSpacing 0.6 = 1.7m)
    expect(Math.abs(onWest[0].position.z - existing.position.z)).toBeGreaterThanOrEqual(1.69);
    // Must stay within maxSpacingMeters (3.0 + half widths 1.1 = 4.1m)
    expect(Math.abs(onWest[0].position.z - existing.position.z)).toBeLessThanOrEqual(4.15);
  });

  it('supports eye_level and bottom_line vertical alignments', () => {
    const ctx = makeContext();
    const artworks = [makeArtwork('a1', { outerHeightMeters: 1.0 })];

    const eye = planAutoHanging(artworks, ctx, {
      verticalAlign: 'eye_level',
      hangingHeightMeters: 1.55,
    });
    expect(eye.placements[0].position.y).toBeCloseTo(1.55, 2);

    const bottom = planAutoHanging(artworks, ctx, {
      verticalAlign: 'bottom_line',
      hangingHeightMeters: 1.1,
    });
    expect(bottom.placements[0].position.y).toBeCloseTo(1.6, 2);
  });

  it('skips partition walls when includePartitionWalls is false', () => {
    const ctx = makeContext({ partitionWalls: true });
    const artworks = Array.from({ length: 12 }, (_, i) => makeArtwork(`a${i + 1}`));

    const withoutPart = planAutoHanging(artworks, ctx, {
      includePartitionWalls: false,
      maxArtworksPerWall: 2,
      clusterByMedium: false,
    });
    expect(withoutPart.placements.every((p) => !p.surfaceMeshName.includes('partition'))).toBe(true);
    // 4 perimeter walls * 2 = 8 placed, 4 unplaced
    expect(withoutPart.placements).toHaveLength(8);
    expect(withoutPart.unplacedArtworkIds).toHaveLength(4);

    const withPart = planAutoHanging(artworks, ctx, {
      includePartitionWalls: true,
      maxArtworksPerWall: 2,
      clusterByMedium: false,
    });
    expect(withPart.placements.some((p) => p.surfaceMeshName.includes('partition'))).toBe(true);
    expect(withPart.placements).toHaveLength(12);
    expect(withPart.unplacedArtworkIds).toHaveLength(0);
  });

  it('returns all artworks as unplaced when floorPlan is null', () => {
    const res = planAutoHanging([makeArtwork('a1')], {
      floorPlan: null,
      existingWallPlacements: [],
      spawnPosition: { x: 0, y: 1.65, z: 0 },
      spawnRotationY: 0,
      wallHeightMeters: 4.4,
    });
    expect(res.placements).toEqual([]);
    expect(res.unplacedArtworkIds).toEqual(['a1']);
  });
});
