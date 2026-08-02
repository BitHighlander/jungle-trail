import * as THREE from "three/webgpu";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import "./style.css";
import { JungleGround } from "./jungle/ground";
import { buildJungleTerrain } from "./jungle/terrain";
import { createJungleTerrainMaterial } from "./jungle/terrainMaterial";
import { JungleVegetation } from "./jungle/vegetation";

async function main(): Promise<void> {
  const host = document.getElementById("app");
  const status = document.getElementById("status");
  if (!host || !status) throw new Error("WebGPU demo shell is missing");

  const renderer = new THREE.WebGPURenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;
  renderer.shadowMap.enabled = true;
  host.appendChild(renderer.domElement);
  await renderer.init();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x14261b);
  scene.fog = new THREE.FogExp2(0x263729, 0.0165);

  const ground = new JungleGround();
  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.08, 900);
  const eye = ground.trail.pointAt(0.01);
  const look = ground.trail.pointAt(0.075);
  camera.position.set(eye.x, ground.heightAt(eye.x, eye.z) + 1.75, eye.z);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(look.x, ground.heightAt(look.x, look.z) + 1.25, look.z);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.update();

  const started = performance.now();
  const terrain = buildJungleTerrain(ground, 1);
  const mesh = new THREE.Mesh(terrain.geometry, createJungleTerrainMaterial());
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  scene.add(mesh);

  const vegetation = new JungleVegetation(ground);
  scene.add(vegetation.root);

  const sun = new THREE.DirectionalLight(0xffe3ad, 1.95);
  sun.position.set(-45, 90, 35);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 180;
  sun.shadow.camera.left = -70;
  sun.shadow.camera.right = 70;
  sun.shadow.camera.top = 70;
  sun.shadow.camera.bottom = -70;
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(0x9fb5a3, 0x67533b, 1.82));
  scene.add(new THREE.AmbientLight(0x718a73, 0.34));

  await renderer.compileAsync(scene, camera);
  status.textContent = `Native WebGPU jungle · ${vegetation.stats.instances.toLocaleString()} plants · ${vegetation.stats.trees} canopy trees · ${vegetation.stats.species} source species · ${vegetation.stats.batches} culled batches · ${(performance.now() - started).toFixed(0)} ms build`;

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });
}

main().catch((error: unknown) => {
  console.error(error);
  const status = document.getElementById("status");
  if (status) status.textContent = `WebGPU port failed: ${error instanceof Error ? error.message : String(error)}`;
});
