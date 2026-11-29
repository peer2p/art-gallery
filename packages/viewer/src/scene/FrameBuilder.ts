import { Color3, Mesh, MeshBuilder, PBRMaterial, Scene, TransformNode, Vector3 } from '@babylonjs/core';
import type { FrameSpec } from '../types.js';

/**
 * Builds a procedural 3D frame around an artwork of exact physical size (widthCm x heightCm)
 * without stretching corner proportions.
 */
export function buildProceduralFrame(
  name: string,
  widthMeters: number,
  heightMeters: number,
  frame: FrameSpec,
  scene: Scene,
): TransformNode {
  const root = new TransformNode(name, scene);

  const matW = frame.matboardWidthCm / 100;
  const barW = frame.profileWidthCm / 100;
  const barD = frame.profileDepthCm / 100;
  const innerW = widthMeters + matW * 2;
  const innerH = heightMeters + matW * 2;
  const outerW = innerW + barW * 2;
  const outerH = innerH + barW * 2;

  const frameMat = new PBRMaterial(`${name}_mat`, scene);
  frameMat.albedoColor = Color3.FromHexString(frame.materialConfig.albedoColor);
  frameMat.roughness = frame.materialConfig.roughness;
  frameMat.metallic = frame.materialConfig.metallic;

  // Shadow-gap leaves a subtle recess between canvas and frame
  const gap = frame.profileShape === 'shadow_gap' ? 0.008 : 0;

  const top = MeshBuilder.CreateBox(
    `${name}_top`,
    { width: outerW + gap * 2, height: barW, depth: barD },
    scene,
  );
  top.position = new Vector3(0, innerH / 2 + barW / 2 + gap, barD / 2 - 0.005);
  top.material = frameMat;
  top.parent = root;

  const bottom = MeshBuilder.CreateBox(
    `${name}_bottom`,
    { width: outerW + gap * 2, height: barW, depth: barD },
    scene,
  );
  bottom.position = new Vector3(0, -(innerH / 2 + barW / 2 + gap), barD / 2 - 0.005);
  bottom.material = frameMat;
  bottom.parent = root;

  const left = MeshBuilder.CreateBox(
    `${name}_left`,
    { width: barW, height: innerH + gap * 2, depth: barD },
    scene,
  );
  left.position = new Vector3(-(innerW / 2 + barW / 2 + gap), 0, barD / 2 - 0.005);
  left.material = frameMat;
  left.parent = root;

  const right = MeshBuilder.CreateBox(
    `${name}_right`,
    { width: barW, height: innerH + gap * 2, depth: barD },
    scene,
  );
  right.position = new Vector3(innerW / 2 + barW / 2 + gap, 0, barD / 2 - 0.005);
  right.material = frameMat;
  right.parent = root;

  // Optional passepartout / matboard
  if (matW > 0.001) {
    const matboardMat = new PBRMaterial(`${name}_matboard_mat`, scene);
    matboardMat.albedoColor = Color3.FromHexString(frame.matboardColor);
    matboardMat.roughness = 0.92;
    matboardMat.metallic = 0;

    const backing = MeshBuilder.CreateBox(
      `${name}_matboard`,
      { width: innerW, height: innerH, depth: 0.006 },
      scene,
    );
    backing.position = new Vector3(0, 0, 0.003);
    backing.material = matboardMat;
    backing.parent = root;
  }

  // Optional subtle museum glass reflection
  if (frame.hasGlass) {
    const glassMat = new PBRMaterial(`${name}_glass_mat`, scene);
    glassMat.albedoColor = new Color3(0.95, 0.98, 1);
    glassMat.alpha = 0.08;
    glassMat.roughness = 0.05;
    glassMat.metallic = 0.1;

    const glass: Mesh = MeshBuilder.CreatePlane(
      `${name}_glass`,
      { width: innerW, height: innerH },
      scene,
    );
    glass.position = new Vector3(0, 0, barD - 0.004);
    glass.material = glassMat;
    glass.isPickable = false;
    glass.parent = root;
  }

  return root;
}
