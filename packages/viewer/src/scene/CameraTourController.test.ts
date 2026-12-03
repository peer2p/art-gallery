import { NullEngine, Scene, UniversalCamera, Vector3 } from '@babylonjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { ResolvedPlacement } from '../types.js';
import type { WallObstacle } from './PlacementHelpers.js';
import type { FloorPlan, RoomRect } from './procedural/FloorPlanGenerator.js';
import {
  CameraTourController,
  computeArtworkViewpoint,
  computeLookRotation,
  computeRoomWaypoints,
  DEFAULT_EYE_HEIGHT_METERS,
  normalizeAngleDelta,
  smootherstep,
  sortPlacementsForTour,
  type CameraPose,
} from './CameraTourController.js';

function makePlacement(overrides: Partial<ResolvedPlacement> & { id: string }): ResolvedPlacement {
  return {
    id: overrides.id,
    exhibitionId: 'ex-1',
    artworkId: `art-${overrides.id}`,
    placementType: overrides.placementType ?? 'wall',
    position: overrides.position ?? { x: 0, y: 1.6, z: -5 },
    rotation: overrides.rotation ?? { x: 0, y: 0, z: 0 },
    scaleOverride: overrides.scaleOverride ?? 1,
    surfaceMeshName: overrides.surfaceMeshName ?? null,
    spotlightConfig: null,
    tourOrder: overrides.tourOrder ?? null,
    curatorialNote: null,
    artwork: overrides.artwork ?? {
      id: `art-${overrides.id}`,
      artistId: 'artist-1',
      title: `Work ${overrides.id}`,
      slug: `work-${overrides.id}`,
      kind: 'painting',
      description: '',
      year: '2026',
      medium: 'Oil',
      edition: null,
      tags: [],
      widthCm: 100,
      heightCm: 80,
      depthCm: 3,
      primaryAssetUrl: null,
      galleryAssetUrls: [],
      saleStatus: 'not_for_sale',
      priceCents: null,
      currency: 'EUR',
      showPrice: false,
      externalBuyUrl: null,
      inquiryEnabled: false,
      likesCount: 0,
    },
    artist: null,
    frame: overrides.frame ?? null,
    pedestal: overrides.pedestal ?? null,
  };
}

describe('@art-gallery/viewer CameraTourController', () => {
  it('matches Babylon.js UniversalCamera.setTarget() exact yaw and pitch across all directions', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const cam = new UniversalCamera('testCam', Vector3.Zero(), scene);

    const cases: Array<{ from: [number, number, number]; to: [number, number, number] }> = [
      { from: [0, 1.65, 2], to: [0, 1.65, 0] }, // facing -Z (north wall)
      { from: [0, 1.65, -2], to: [0, 1.65, 0] }, // facing +Z (south wall)
      { from: [-2, 1.65, 0], to: [0, 1.65, 0] }, // facing +X (east wall)
      { from: [2, 1.65, 0], to: [0, 1.65, 0] }, // facing -X (west wall)
      { from: [1.5, 1.65, 3], to: [-2, 2.35, -1] }, // angled & looking up
      { from: [-3, 1.65, -1], to: [1, 0.95, 2.5] }, // angled & looking down
    ];

    for (const c of cases) {
      cam.position.set(c.from[0], c.from[1], c.from[2]);
      cam.setTarget(new Vector3(c.to[0], c.to[1], c.to[2]));

      const computed = computeLookRotation(
        { x: c.from[0], y: c.from[1], z: c.from[2] },
        { x: c.to[0], y: c.to[1], z: c.to[2] },
      );

      expect(Math.abs(normalizeAngleDelta(computed.yaw - cam.rotation.y))).toBeLessThan(1e-3);
      expect(Math.abs(computed.pitch - cam.rotation.x)).toBeLessThan(1e-3);

      // Applying computed (pitch, yaw) directly must aim the camera's forward ray dead-center at `to`
      cam.rotation.set(computed.pitch, computed.yaw, 0);
      cam.computeWorldMatrix();
      const forward = cam.getDirection(Vector3.Forward()).normalize();
      const expectedDir = new Vector3(
        c.to[0] - c.from[0],
        c.to[1] - c.from[1],
        c.to[2] - c.from[2],
      ).normalize();
      expect(Vector3.Dot(forward, expectedDir)).toBeGreaterThan(0.999999);
    }

    scene.dispose();
    engine.dispose();
  });

  it('normalizes angle deltas to the shortest signed path across the +/-PI seam', () => {
    expect(normalizeAngleDelta(0)).toBeCloseTo(0, 6);
    expect(normalizeAngleDelta(Math.PI * 1.5)).toBeCloseTo(-Math.PI / 2, 6);
    expect(normalizeAngleDelta(-Math.PI * 1.5)).toBeCloseTo(Math.PI / 2, 6);
    expect(normalizeAngleDelta(Math.PI * 2)).toBeCloseTo(0, 6);
    // Turning from +170 deg to -170 deg should be +20 deg, not -340 deg
    const deg = Math.PI / 180;
    expect(normalizeAngleDelta(-170 * deg - 170 * deg)).toBeCloseTo(20 * deg, 6);
  });

  it('computes smootherstep easing cleanly with monotonic bounds', () => {
    expect(smootherstep(-0.5)).toBe(0);
    expect(smootherstep(0)).toBe(0);
    expect(smootherstep(0.5)).toBeCloseTo(0.5, 6);
    expect(smootherstep(1)).toBe(1);
    expect(smootherstep(2)).toBe(1);
  });

  it('computes strictly orthogonal viewpoints for paintings on all walls and clamps inside narrow rooms', () => {
    const hall: RoomRect = {
      id: 'room_0',
      centerX: 0,
      centerZ: 0,
      width: 6,
      depth: 10,
      height: 4.5,
      kind: 'hall',
    };

    // Painting on West wall (x = -3), facing +X (rotation.y = +PI/2)
    const westPainting = makePlacement({
      id: 'west',
      position: { x: -3, y: 1.75, z: 0 },
      rotation: { x: 0, y: Math.PI / 2, z: 0 },
    });
    const vpWest = computeArtworkViewpoint(westPainting, [hall]);

    // Camera stands directly in front along +X, at z = 0, looking strictly along -X (yaw = -PI/2)
    expect(vpWest.viewPosition.z).toBeCloseTo(0, 5);
    expect(vpWest.viewPosition.x).toBeGreaterThan(-3);
    expect(vpWest.viewPosition.x).toBeLessThan(3 - 0.54);
    expect(vpWest.viewPosition.y).toBeCloseTo(DEFAULT_EYE_HEIGHT_METERS, 5);
    expect(Math.abs(normalizeAngleDelta(vpWest.viewYaw - -Math.PI / 2))).toBeLessThan(1e-5);
    // Painting center (1.75m) is slightly above eye height (1.65m) -> pitch slightly negative (looking up)
    expect(vpWest.viewPitch).toBeLessThan(0);

    // Narrow corridor with partition obstacle 1.5m in front of the painting -> distance clamps safely
    const partition: WallObstacle = { minX: -1.4, maxX: -1.1, minZ: -2, maxZ: 2 };
    const vpClamped = computeArtworkViewpoint(westPainting, [hall], [partition]);
    expect(vpClamped.viewPosition.x).toBeLessThan(-1.4);
    expect(vpClamped.viewPosition.z).toBeCloseTo(0, 5);
    expect(Math.abs(normalizeAngleDelta(vpClamped.viewYaw - -Math.PI / 2))).toBeLessThan(1e-5);
  });

  it('computes centered vertical look target for sculptures on pedestals', () => {
    const sculpture = makePlacement({
      id: 'sculp-1',
      placementType: 'pedestal',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      artwork: {
        ...makePlacement({ id: 'tmp' }).artwork,
        kind: 'sculpture',
        widthCm: 50,
        heightCm: 80,
        depthCm: 50,
      },
      pedestal: {
        id: 'ped-1',
        name: 'Plinth',
        type: 'procedural',
        shape: 'box',
        widthCm: 60,
        depthCm: 60,
        heightCm: 100,
        materialConfig: { albedoColor: '#ffffff', roughness: 0.7, metallic: 0, uvScale: 1 },
      },
    });
    const vp = computeArtworkViewpoint(sculpture);
    // Pedestal 1.0m + half of 0.8m sculpture = 1.4m
    expect(vp.lookTarget.y).toBeCloseTo(1.4, 4);
  });

  it('routes multi-room walks through shared portals using BFS over FloorPlan connections', () => {
    const plan: FloorPlan = {
      layoutType: 'enfilade',
      rooms: [
        { id: 'room_0', centerX: 0, centerZ: 0, width: 10, depth: 10, height: 4, kind: 'hall' },
        { id: 'room_1', centerX: 0, centerZ: -10, width: 10, depth: 10, height: 4, kind: 'hall' },
      ],
      walls: [],
      connections: [['room_0', 'room_1']],
      spawnPosition: { x: 0, y: 1.65, z: 3 },
      spawnRotationY: Math.PI,
    };

    const wps = computeRoomWaypoints({ x: -3, z: 2 }, { x: 3, z: -12 }, plan);
    expect(wps.length).toBe(2);
    // First waypoint passes through shared portal seam at z = -5, x = 0
    expect(wps[0].x).toBeCloseTo(0, 3);
    expect(wps[0].z).toBeCloseTo(-5, 3);
    expect(wps[1]).toEqual({ x: 3, z: -12 });
  });

  it('runs smooth single-artwork focus transition arriving dead-center at orthogonal pose', () => {
    const p1 = makePlacement({
      id: 'p1',
      position: { x: 0, y: 1.65, z: -5 },
      rotation: { x: 0, y: 0, z: 0 }, // faces +Z
    });
    const vp1 = computeArtworkViewpoint(p1);
    const controller = new CameraTourController();
    controller.configure([vp1], { speed: 1.2, dwellSeconds: 5 });

    let pose: CameraPose = { position: { x: 4, y: 1.65, z: 4 }, yaw: 0.2, pitch: 0.1 };
    controller.startFocusTransition(pose, vp1.viewPosition, { yaw: vp1.viewYaw, pitch: vp1.viewPitch }, 0);
    expect(controller.isAnimating()).toBe(true);

    // Step through until finished (max 3 seconds at 60fps)
    for (let i = 0; i < 180 && controller.isAnimating(); i++) {
      const next = controller.step(1 / 60, pose);
      if (next) pose = next;
    }

    expect(controller.isAnimating()).toBe(false);
    expect(pose.position.x).toBeCloseTo(vp1.viewPosition.x, 4);
    expect(pose.position.y).toBeCloseTo(vp1.viewPosition.y, 4);
    expect(pose.position.z).toBeCloseTo(vp1.viewPosition.z, 4);
    expect(Math.abs(normalizeAngleDelta(pose.yaw - vp1.viewYaw))).toBeLessThan(1e-4);
    expect(pose.pitch).toBeCloseTo(vp1.viewPitch, 4);
  });

  it('disables guided tour when configured speed is 0', () => {
    const vp = computeArtworkViewpoint(makePlacement({ id: 'p1' }));
    const controller = new CameraTourController();
    controller.configure([vp], { speed: 0, dwellSeconds: 5 });

    expect(controller.isTourAvailable()).toBe(false);
    expect(controller.startTour({ position: { x: 0, y: 1.65, z: 0 }, yaw: 0, pitch: 0 })).toBe(false);
    expect(controller.getTourState()).toBe('idle');
  });

  it('executes full 4-phase human guided tour (turn -> walk -> turn orthogonal -> dwell -> next) and supports pause/resume from manual position', () => {
    const p1 = makePlacement({
      id: 'p1',
      tourOrder: 1,
      position: { x: -4, y: 1.65, z: 0 },
      rotation: { x: 0, y: Math.PI / 2, z: 0 }, // faces +X
    });
    const p2 = makePlacement({
      id: 'p2',
      tourOrder: 2,
      position: { x: 4, y: 1.65, z: 0 },
      rotation: { x: 0, y: -Math.PI / 2, z: 0 }, // faces -X
    });

    const sorted = sortPlacementsForTour([p2, p1]);
    expect(sorted.map((p) => p.id)).toEqual(['p1', 'p2']);

    const viewpoints = sorted.map((p) => computeArtworkViewpoint(p));
    const onStateChange = vi.fn();
    const onActiveArtwork = vi.fn();
    const controller = new CameraTourController({
      onTourStateChange: onStateChange,
      onActiveArtworkChange: onActiveArtwork,
    });
    controller.configure(viewpoints, { speed: 1.5, dwellSeconds: 2.0 });

    let pose: CameraPose = { position: { x: 0, y: 1.65, z: 4 }, yaw: 0, pitch: 0 };
    expect(controller.startTour(pose)).toBe(true);
    expect(controller.getTourState()).toBe('playing');

    const observedPhases = new Set<string>();
    observedPhases.add(controller.getPhase());

    // Step until we enter dwell at artwork 0 (p1)
    for (let i = 0; i < 600; i++) {
      const next = controller.step(0.05, pose);
      if (next) pose = next;
      observedPhases.add(controller.getPhase());
      if (controller.getPhase() === 'dwell' && controller.getCurrentIndex() === 0) break;
    }

    expect(observedPhases.has('turn_to_path')).toBe(true);
    expect(observedPhases.has('walk')).toBe(true);
    expect(observedPhases.has('turn_to_artwork')).toBe(true);
    expect(observedPhases.has('dwell')).toBe(true);
    expect(onActiveArtwork).toHaveBeenCalledWith('p1', 0);

    // At dwell, camera must be orthogonal to p1
    expect(pose.position.x).toBeCloseTo(viewpoints[0].viewPosition.x, 3);
    expect(pose.position.z).toBeCloseTo(viewpoints[0].viewPosition.z, 3);
    expect(Math.abs(normalizeAngleDelta(pose.yaw - viewpoints[0].viewYaw))).toBeLessThan(1e-3);

    // Simulate user opening detail modal / pressing WASD during dwell -> pauses tour
    controller.pauseTour();
    expect(controller.getTourState()).toBe('paused');
    expect(controller.step(0.05, pose)).toBeNull();

    // User manually walks to a different spot, then clicks Resume
    const manualPose: CameraPose = { position: { x: -1, y: 1.65, z: 2.5 }, yaw: 0.4, pitch: 0 };
    expect(controller.resumeTour(manualPose)).toBe(true);
    expect(controller.getTourState()).toBe('playing');
    // Because it was paused during dwell at p1, resuming advances to p2 from manualPose!
    expect(controller.getCurrentIndex()).toBe(1);

    pose = manualPose;
    for (let i = 0; i < 600; i++) {
      const next = controller.step(0.05, pose);
      if (next) pose = next;
      if (controller.getPhase() === 'dwell' && controller.getCurrentIndex() === 1) break;
    }

    expect(controller.getPhase()).toBe('dwell');
    expect(pose.position.x).toBeCloseTo(viewpoints[1].viewPosition.x, 3);
    expect(pose.position.z).toBeCloseTo(viewpoints[1].viewPosition.z, 3);
    expect(Math.abs(normalizeAngleDelta(pose.yaw - viewpoints[1].viewYaw))).toBeLessThan(1e-3);

    // Let full dwell duration elapse -> tour automatically wraps back to artwork 0 (p1)
    for (let i = 0; i < 60; i++) {
      const next = controller.step(0.05, pose);
      if (next) pose = next;
    }
    expect(controller.getCurrentIndex()).toBe(0);
    expect(controller.getPhase()).not.toBe('dwell');
  });

  it('continues toward the same artwork when paused mid-walk and resumed from a new manual position', () => {
    const p1 = makePlacement({
      id: 'p1',
      position: { x: 0, y: 1.65, z: -5 },
      rotation: { x: 0, y: 0, z: 0 },
    });
    const p2 = makePlacement({
      id: 'p2',
      position: { x: 5, y: 1.65, z: 0 },
      rotation: { x: 0, y: -Math.PI / 2, z: 0 },
    });

    const viewpoints = [computeArtworkViewpoint(p1), computeArtworkViewpoint(p2)];
    const controller = new CameraTourController();
    controller.configure(viewpoints, { speed: 1.2, dwellSeconds: 3 });

    let pose: CameraPose = { position: { x: 0, y: 1.65, z: 4 }, yaw: Math.PI, pitch: 0 };
    controller.startTour(pose);

    // Step until mid-walk toward p1
    for (let i = 0; i < 40; i++) {
      const next = controller.step(0.05, pose);
      if (next) pose = next;
      if (controller.getPhase() === 'walk') break;
    }
    expect(controller.getPhase()).toBe('walk');
    controller.pauseTour();

    // User manually sidesteps and resumes -> should still complete walking to artwork 0 (p1)
    const shiftedPose: CameraPose = { position: { x: 2, y: 1.65, z: 1 }, yaw: 0.8, pitch: 0 };
    controller.resumeTour(shiftedPose);
    expect(controller.getCurrentIndex()).toBe(0);

    pose = shiftedPose;
    for (let i = 0; i < 600; i++) {
      const next = controller.step(0.05, pose);
      if (next) pose = next;
      if (controller.getPhase() === 'dwell') break;
    }
    expect(controller.getPhase()).toBe('dwell');
    expect(pose.position.x).toBeCloseTo(viewpoints[0].viewPosition.x, 3);
    expect(pose.position.z).toBeCloseTo(viewpoints[0].viewPosition.z, 3);
  });

  it('blends turns smoothly into forward walking with calm angular velocity and no dead stops at corners', () => {
    // Two paintings side-by-side on the north wall (requires ~90 deg turn-out and ~90 deg turn-in)
    const p1 = makePlacement({
      id: 'p1',
      tourOrder: 1,
      position: { x: -2.5, y: 1.65, z: -5 },
      rotation: { x: 0, y: 0, z: 0 }, // faces +Z
    });
    const p2 = makePlacement({
      id: 'p2',
      tourOrder: 2,
      position: { x: 2.5, y: 1.65, z: -5 },
      rotation: { x: 0, y: 0, z: 0 }, // faces +Z
    });

    const viewpoints = [computeArtworkViewpoint(p1), computeArtworkViewpoint(p2)];
    const controller = new CameraTourController();
    controller.configure(viewpoints, { speed: 1.2, dwellSeconds: 0.2 });

    // Start already looking orthogonally at p1, then let tour advance to p2
    let pose: CameraPose = {
      position: { ...viewpoints[0].viewPosition },
      yaw: viewpoints[0].viewYaw,
      pitch: viewpoints[0].viewPitch,
    };
    controller.startTour(pose, 1);

    const dt = 1 / 60;
    let maxYawRateRadPerSec = 0;
    let framesMovingAndTurningSimultaneously = 0;

    for (let i = 0; i < 600; i++) {
      const prev = pose;
      const next = controller.step(dt, pose);
      if (!next) break;
      pose = next;

      const dYaw = Math.abs(normalizeAngleDelta(pose.yaw - prev.yaw));
      const yawRate = dYaw / dt;
      if (yawRate > maxYawRateRadPerSec) maxYawRateRadPerSec = yawRate;

      const moveDist = Math.hypot(pose.position.x - prev.position.x, pose.position.z - prev.position.z);
      if (moveDist > 0.002 && yawRate > 0.08) {
        framesMovingAndTurningSimultaneously++;
      }

      if (controller.getPhase() === 'dwell') break;
    }

    expect(controller.getPhase()).toBe('dwell');
    // Calm human turn rate: peak instantaneous yaw rate stays well below snappy robotic turns (< 1.4 rad/s)
    expect(maxYawRateRadPerSec).toBeLessThan(1.4);
    expect(maxYawRateRadPerSec).toBeGreaterThan(0.2);
    // Turning is genuinely integrated into forward walking for many frames
    expect(framesMovingAndTurningSimultaneously).toBeGreaterThan(40);
    // Still arrives dead-center and orthogonal at p2
    expect(pose.position.x).toBeCloseTo(viewpoints[1].viewPosition.x, 3);
    expect(pose.position.z).toBeCloseTo(viewpoints[1].viewPosition.z, 3);
    expect(Math.abs(normalizeAngleDelta(pose.yaw - viewpoints[1].viewYaw))).toBeLessThan(1e-3);
  });

  it('respects configurable turnSpeedDegPerSec and curved turnArcMeters on tight turns', () => {
    // Two artworks on opposite walls sharing the same viewing position -> 180 deg turn
    const p1 = makePlacement({
      id: 'a1',
      tourOrder: 1,
      position: { x: 0, y: 1.7, z: -2.0 },
      rotation: { x: 0, y: 0, z: 0 },
    });
    const p2 = makePlacement({
      id: 'a2',
      tourOrder: 2,
      position: { x: 0, y: 1.7, z: 2.0 },
      rotation: { x: 0, y: Math.PI, z: 0 },
    });
    const room = { id: 'room-0', centerX: 0, centerZ: 0, width: 10, depth: 10, height: 4.4, kind: 'hall' as const };
    const floorPlan = {
      layoutType: 'single_hall' as const,
      rooms: [room],
      connections: [],
      corridors: [],
      portals: [],
      walls: [],
      spawnPosition: { x: 0, y: 1.65, z: 0 },
      spawnRotationY: 0,
    };
    const viewpoints = [computeArtworkViewpoint(p1), computeArtworkViewpoint(p2)];

    const measureInPlaceTurnTime = (turnSpeedDegPerSec: number): number => {
      const c = new CameraTourController();
      c.configure(
        viewpoints,
        { speed: 1.2, dwellSeconds: 0.1, turnSpeedDegPerSec, turnArcMeters: 0 },
        floorPlan,
      );
      let pose: CameraPose = {
        position: { ...viewpoints[0].viewPosition },
        yaw: viewpoints[0].viewYaw,
        pitch: viewpoints[0].viewPitch,
      };
      c.startTour(pose, 1);
      let elapsed = 0;
      const dt = 0.05;
      while (elapsed < 20) {
        pose = c.step(dt, pose) ?? pose;
        elapsed += dt;
        if (c.getPhase() === 'dwell') break;
      }
      return elapsed;
    };

    const slowTime = measureInPlaceTurnTime(15);
    const fastTime = measureInPlaceTurnTime(90);
    expect(slowTime).toBeGreaterThan(fastTime * 2);

    // Enable turnArcMeters: 0.8 and verify the camera curves laterally instead of spinning on the spot
    const arcController = new CameraTourController();
    arcController.configure(
      viewpoints,
      { speed: 1.2, dwellSeconds: 0.1, turnSpeedDegPerSec: 32, turnArcMeters: 0.8 },
      floorPlan,
    );
    let arcPose: CameraPose = {
      position: { ...viewpoints[0].viewPosition },
      yaw: viewpoints[0].viewYaw,
      pitch: viewpoints[0].viewPitch,
    };
    arcController.startTour(arcPose, 1);
    let maxLateralDeviation = 0;
    for (let i = 0; i < 400; i++) {
      arcPose = arcController.step(0.05, arcPose) ?? arcPose;
      const distFromStart = Math.hypot(
        arcPose.position.x - viewpoints[0].viewPosition.x,
        arcPose.position.z - viewpoints[0].viewPosition.z,
      );
      if (distFromStart > maxLateralDeviation) maxLateralDeviation = distFromStart;
      if (arcController.getPhase() === 'dwell') break;
    }
    expect(arcController.getPhase()).toBe('dwell');
    expect(maxLateralDeviation).toBeGreaterThan(0.2);
  });
});
