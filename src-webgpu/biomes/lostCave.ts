import * as THREE from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import type { GroundSampler } from "../jungle/contracts";

export interface LostCaveStats {
  meshes: number;
  materials: number;
  vertices: number;
  triangles: number;
  loadMilliseconds: number;
}

export interface LostCaveRuntime {
  root: THREE.Group;
  ground: GroundSampler;
  spawn: THREE.Vector3;
  lookAt: THREE.Vector3;
  stats: LostCaveStats;
}

class LostCaveGround implements GroundSampler {
  heightAt(): number {
    return 0.04;
  }

  normalAt(_x: number, _z: number, target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(0, 1, 0);
  }
}

/**
 * Loads the compact DQ atlas through the local Vite allowlist. The GLB remains
 * in the DQ workspace and is never copied into or published from this fork.
 */
export async function loadLostCave(): Promise<LostCaveRuntime> {
  const started = performance.now();
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  let gltf;
  try {
    gltf = await loader.loadAsync("/__dq_assets/lost-cave-atlas.glb");
  } catch (error) {
    throw new Error(
      "Lost Cave is not mounted. Start with DQ_ASSET_ROOT=/path/to/projects/game/src/demo/public npm run dev",
      { cause: error },
    );
  }

  const atlas = gltf.scene;
  atlas.name = "dq-lost-cave-atlas";
  const materials = new Set<THREE.Material>();
  let meshes = 0;
  let vertices = 0;
  let triangles = 0;
  atlas.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const geometry = mesh.geometry as THREE.BufferGeometry;
    vertices += geometry.getAttribute("position")?.count ?? 0;
    triangles += geometry.index
      ? geometry.index.count / 3
      : (geometry.getAttribute("position")?.count ?? 0) / 3;
    const meshMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of meshMaterials) materials.add(material);
  });

  atlas.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(atlas);
  const center = bounds.getCenter(new THREE.Vector3());
  atlas.position.set(-center.x, -bounds.min.y, -center.z);
  atlas.updateMatrixWorld(true);

  const root = new THREE.Group();
  root.name = "dq-lost-cave-asset-gallery";
  root.add(atlas);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(76, 76),
    new THREE.MeshStandardMaterial({ color: 0x100e0b, roughness: 1, metalness: 0 }),
  );
  floor.name = "lost-cave-gallery-floor";
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.035;
  floor.receiveShadow = true;
  root.add(floor);
  root.updateMatrixWorld(true);

  return {
    root,
    ground: new LostCaveGround(),
    spawn: new THREE.Vector3(0, 0.04, 33),
    lookAt: new THREE.Vector3(0, 2.4, 0),
    stats: {
      meshes,
      materials: materials.size,
      vertices,
      triangles: Math.round(triangles),
      loadMilliseconds: performance.now() - started,
    },
  };
}
