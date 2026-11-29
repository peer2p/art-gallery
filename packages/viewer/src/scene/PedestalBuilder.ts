import { Color3, Mesh, MeshBuilder, PBRMaterial, Scene } from '@babylonjs/core';
import type { PedestalSpec } from '../types.js';

/**
 * Builds a procedural 3D pedestal (box or cylinder) with exact physical dimensions.
 * Origin sits at the floor (y = 0); top surface is at y = heightCm / 100.
 */
export function buildProceduralPedestal(name: string, pedestal: PedestalSpec, scene: Scene): Mesh {
  const w = pedestal.widthCm / 100;
  const d = pedestal.depthCm / 100;
  const h = pedestal.heightCm / 100;

  const mesh =
    pedestal.shape === 'cylinder'
      ? MeshBuilder.CreateCylinder(name, { diameter: w, height: h, tessellation: 36 }, scene)
      : MeshBuilder.CreateBox(name, { width: w, depth: d, height: h }, scene);

  mesh.position.y = h / 2;
  mesh.checkCollisions = true;

  const mat = new PBRMaterial(`${name}_mat`, scene);
  mat.albedoColor = Color3.FromHexString(pedestal.materialConfig.albedoColor);
  mat.roughness = pedestal.materialConfig.roughness;
  mat.metallic = pedestal.materialConfig.metallic;
  mesh.material = mat;

  return mesh;
}
