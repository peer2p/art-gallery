import {
  Color3,
  DynamicTexture,
  MeshBuilder,
  PBRMaterial,
  Scene,
  SceneLoader,
  SpotLight,
  Texture,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import type { ResolvedPlacement } from '../types.js';
import { buildProceduralFrame } from './FrameBuilder.js';
import { buildProceduralPedestal } from './PedestalBuilder.js';

function createDemoArtTexture(
  name: string,
  title: string,
  palette: [string, string, string],
  scene: Scene,
): DynamicTexture {
  const tex = new DynamicTexture(name, { width: 1024, height: 1024 }, scene, true);
  const ctx = tex.getContext();
  const [c1, c2, c3] = palette;

  const grad = ctx.createLinearGradient(0, 0, 1024, 1024);
  grad.addColorStop(0, c1);
  grad.addColorStop(0.55, c2);
  grad.addColorStop(1, c3);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);

  // Geometric abstract composition
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath();
  ctx.arc(360, 420, 260, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(17,17,17,0.22)';
  ctx.fillRect(480, 240, 340, 520);

  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 10;
  ctx.strokeRect(110, 110, 804, 804);

  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = 'bold 42px Georgia, serif';
  ctx.fillText(title, 150, 860);

  tex.update();
  return tex;
}

export async function renderPlacementInScene(
  placement: ResolvedPlacement,
  scene: Scene,
  _onSelect?: (placement: ResolvedPlacement) => void,
): Promise<TransformNode> {
  const root = new TransformNode(`placement_${placement.id}`, scene);
  root.position = new Vector3(placement.position.x, placement.position.y, placement.position.z);
  root.rotation = new Vector3(placement.rotation.x, placement.rotation.y, placement.rotation.z);
  root.scaling.setAll(placement.scaleOverride || 1);

  const { artwork } = placement;

  if (artwork.kind === 'painting') {
    const w = artwork.widthCm / 100;
    const h = artwork.heightCm / 100;
    const d = Math.max(artwork.depthCm / 100, 0.015);
    const zOffset = placement.frame?.matboardWidthCm ? 0.008 : 0.004;

    // Neutral stretcher backing box for 3D depth/sides
    const canvasBacking = MeshBuilder.CreateBox(
      `artwork_backing_${artwork.id}`,
      { width: w, height: h, depth: d },
      scene,
    );
    canvasBacking.position.z = d / 2 + zOffset;
    canvasBacking.parent = root;

    const backingMat = new PBRMaterial(`artwork_backing_mat_${artwork.id}`, scene);
    backingMat.albedoColor = Color3.FromHexString('#f3f1eb');
    backingMat.roughness = 0.88;
    backingMat.metallic = 0;
    canvasBacking.material = backingMat;

    // Front artwork plane facing +Z (rotation.y = Math.PI) so UVs are upright and unmirrored
    const canvasFront = MeshBuilder.CreatePlane(
      `artwork_${artwork.id}`,
      { width: w, height: h },
      scene,
    );
    canvasFront.position.z = d + zOffset + 0.001;
    canvasFront.rotation.y = Math.PI;
    canvasFront.parent = root;

    const artMat = new PBRMaterial(`artwork_mat_${artwork.id}`, scene);
    artMat.albedoColor = Color3.White();
    artMat.roughness = 0.62;
    artMat.metallic = 0;

    if (artwork.primaryAssetUrl) {
      artMat.albedoTexture = new Texture(artwork.primaryAssetUrl, scene);
    } else {
      artMat.albedoTexture = createDemoArtTexture(
        `demo_tex_${artwork.id}`,
        artwork.title,
        artwork.demoPalette ?? ['#1e3a5f', '#c86d51', '#f2d0a4'],
        scene,
      );
    }
    canvasFront.material = artMat;

    if (placement.frame && placement.frame.type === 'procedural') {
      const frameNode = buildProceduralFrame(`frame_${placement.id}`, w, h, placement.frame, scene);
      frameNode.parent = root;
    }

    // Subtle red dot indicator next to sold artworks (museum convention)
    if (artwork.saleStatus === 'sold') {
      const dot = MeshBuilder.CreateDisc(`sold_dot_${artwork.id}`, { radius: 0.018 }, scene);
      dot.position = new Vector3(w / 2 + 0.08, -h / 2 + 0.04, 0.005);
      dot.rotation.y = Math.PI;
      const dotMat = new PBRMaterial(`sold_dot_mat_${artwork.id}`, scene);
      dotMat.albedoColor = Color3.FromHexString('#dc2626');
      dotMat.emissiveColor = Color3.FromHexString('#991b1b');
      dotMat.roughness = 0.4;
      dotMat.metallic = 0;
      dot.material = dotMat;
      dot.parent = root;
    }
  } else {
    // Sculpture (optionally mounted on a pedestal)
    let baseOffsetY = 0;
    if (placement.placementType === 'pedestal' && placement.pedestal) {
      const pedMesh = buildProceduralPedestal(`pedestal_${placement.id}`, placement.pedestal, scene);
      pedMesh.parent = root;
      baseOffsetY = placement.pedestal.heightCm / 100;
    }

    const targetHeight = artwork.heightCm / 100;

    if (artwork.primaryAssetUrl) {
      try {
        const result = await SceneLoader.ImportMeshAsync('', '', artwork.primaryAssetUrl, scene);
        const container = new TransformNode(`sculpture_${artwork.id}`, scene);
        container.position.y = baseOffsetY;
        container.parent = root;
        for (const m of result.meshes) {
          if (!m.parent) m.parent = container;
        }
      } catch {
        // Fallback sculpture mesh if asset fails to load
        const fallback = createDemoSculptureMesh(`sculpture_${artwork.id}`, targetHeight, baseOffsetY, scene);
        fallback.parent = root;
      }
    } else {
      const demoMesh = createDemoSculptureMesh(`sculpture_${artwork.id}`, targetHeight, baseOffsetY, scene);
      demoMesh.parent = root;
    }
  }

  // Optional artwork spotlight
  if (placement.spotlightConfig?.enabled) {
    const spot = new SpotLight(
      `spot_${placement.id}`,
      new Vector3(0, 1.4, 1.4),
      new Vector3(0, -0.7, -0.7).normalize(),
      (placement.spotlightConfig.angleDeg * Math.PI) / 180,
      2,
      scene,
    );
    spot.intensity = placement.spotlightConfig.intensity;
    spot.diffuse = Color3.FromHexString(placement.spotlightConfig.colorHex);
    spot.parent = root;
  }

  // Tag all physical child meshes for reliable picking and FPS camera collisions
  for (const childMesh of root.getChildMeshes()) {
    const isHelper = childMesh.name.includes('_glass') || childMesh.name.startsWith('sold_dot_');
    if (isHelper) continue;
    childMesh.isPickable = true;
    childMesh.checkCollisions = true;
    childMesh.metadata = { ...(childMesh.metadata ?? {}), placementId: placement.id };
  }

  return root;
}

function createDemoSculptureMesh(name: string, targetHeight: number, baseOffsetY: number, scene: Scene) {
  const knot = MeshBuilder.CreateTorusKnot(
    name,
    { radius: targetHeight * 0.28, tube: targetHeight * 0.09, radialSegments: 96, tubularSegments: 24 },
    scene,
  );
  knot.position.y = baseOffsetY + targetHeight * 0.5;
  const bronzeMat = new PBRMaterial(`${name}_mat`, scene);
  bronzeMat.albedoColor = Color3.FromHexString('#9a7b4f');
  bronzeMat.metallic = 0.85;
  bronzeMat.roughness = 0.28;
  knot.material = bronzeMat;
  return knot;
}
