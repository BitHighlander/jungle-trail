import * as THREE from "three/webgpu";
import "./style.css";
import { biomeUrl, requestedBiome, type LabBiomeId } from "./biomes/registry";
import type { LostCaveStats } from "./biomes/lostCave";
import { DqLabPlayer } from "./dq/playerController";
import {
  createDqPostProcessing,
  DqAdaptivePostQuality,
  type DqPostContext,
  type DqPostTier,
} from "./dq/postProcessing";
import type { GroundSampler } from "./jungle/contracts";
import { JungleGround } from "./jungle/ground";
import { buildJungleTerrain } from "./jungle/terrain";
import { createJungleTerrainMaterial } from "./jungle/terrainMaterial";
import { JungleVegetation } from "./jungle/vegetation";

interface LabFeatures {
  biome: LabBiomeId;
  postProcessing: boolean;
  adaptivePost: boolean;
  postTier: DqPostTier | 0;
  wind: boolean;
}

declare global {
  interface Window {
    __jungleLab?: {
      renderer: THREE.WebGPURenderer;
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera;
      controls: DqLabPlayer;
      ground: GroundSampler;
      vegetation: JungleVegetation | null;
      lostCave: LostCaveStats | null;
      features: LabFeatures;
      readonly gpuFrameMs: number | null;
      resolveGpuTiming: () => Promise<number | null>;
    };
  }
}

async function main(): Promise<void> {
  const host = document.getElementById("app");
  const status = document.getElementById("status");
  const biomeSelect = document.getElementById("biome-select") as HTMLSelectElement | null;
  if (!host || !status || !biomeSelect) throw new Error("WebGPU demo shell is missing");

  const query = new URLSearchParams(window.location.search);
  const biome = requestedBiome();
  const postEnabled = query.get("post") !== "off";
  const adaptivePostEnabled = postEnabled && query.get("adaptive") !== "off";
  const windEnabled = query.get("wind") !== "off";
  biomeSelect.value = biome;
  biomeSelect.addEventListener("change", () => {
    window.location.assign(biomeUrl(biomeSelect.value as LabBiomeId));
  });

  const renderer = new THREE.WebGPURenderer({
    antialias: !postEnabled,
    trackTimestamp: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = biome === "lost-cave" ? 1.42 : 1.22;
  renderer.shadowMap.enabled = true;
  host.appendChild(renderer.domElement);
  await renderer.init();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(biome === "lost-cave" ? 0x050607 : 0x14261b);
  scene.fog = new THREE.FogExp2(
    biome === "lost-cave" ? 0x090b0d : 0x263729,
    biome === "lost-cave" ? 0.022 : 0.0165,
  );

  const started = performance.now();
  let ground: GroundSampler;
  let vegetation: JungleVegetation | null = null;
  let lostCave: LostCaveStats | null = null;
  let spawn: THREE.Vector3;
  let lookAt: THREE.Vector3;
  let contentSummary: string;

  if (biome === "lost-cave") {
    status.textContent = "loading local DQ Lost Cave atlas…";
    const { loadLostCave } = await import("./biomes/lostCave");
    const cave = await loadLostCave();
    ground = cave.ground;
    spawn = cave.spawn;
    lookAt = cave.lookAt;
    lostCave = cave.stats;
    scene.add(cave.root);
    contentSummary = `Lost Cave asset atlas · ${cave.stats.meshes} meshes · ${cave.stats.materials} material · ${cave.stats.triangles.toLocaleString()} source triangles · ${cave.stats.loadMilliseconds.toFixed(0)} ms asset load`;
  } else {
    const jungleGround = new JungleGround();
    ground = jungleGround;
    const terrain = buildJungleTerrain(jungleGround, 1);
    const terrainMesh = new THREE.Mesh(terrain.geometry, createJungleTerrainMaterial());
    terrainMesh.receiveShadow = true;
    terrainMesh.castShadow = true;
    scene.add(terrainMesh);

    vegetation = new JungleVegetation(jungleGround, 7717, windEnabled);
    scene.add(vegetation.root);
    spawn = jungleGround.trail.pointAt(0.01);
    lookAt = jungleGround.trail.pointAt(0.075);
    contentSummary = `${vegetation.stats.instances.toLocaleString()} plants · ${vegetation.stats.trees} canopy trees · ${vegetation.stats.species} source species · ${vegetation.stats.batches} culled batches`;
  }

  const camera = new THREE.PerspectiveCamera(
    58,
    window.innerWidth / window.innerHeight,
    0.08,
    900,
  );
  const player = new DqLabPlayer(camera, renderer.domElement, ground, spawn, lookAt);
  scene.add(player.root);

  const sun = new THREE.DirectionalLight(
    biome === "lost-cave" ? 0x9ab9d8 : 0xffe3ad,
    biome === "lost-cave" ? 2.7 : 1.95,
  );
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
  if (biome === "lost-cave") {
    scene.add(new THREE.HemisphereLight(0x7895ae, 0x36281e, 1.65));
    const caveGlow = new THREE.PointLight(0x48a8ff, 24, 32, 1.7);
    caveGlow.position.set(-8, 4, -4);
    const warmGlow = new THREE.PointLight(0xff9c45, 20, 28, 1.8);
    warmGlow.position.set(11, 3, 8);
    scene.add(caveGlow, warmGlow);
  } else {
    scene.add(new THREE.HemisphereLight(0x9fb5a3, 0x67533b, 1.82));
    scene.add(new THREE.AmbientLight(0x718a73, 0.34));
  }

  await renderer.compileAsync(scene, camera);
  const postGovernor = new DqAdaptivePostQuality(3);
  let post: DqPostContext | null = postEnabled
    ? createDqPostProcessing(renderer, scene, camera, { tier: postGovernor.tier })
    : null;
  const features: LabFeatures = {
    biome,
    postProcessing: postEnabled,
    adaptivePost: adaptivePostEnabled,
    postTier: post?.settings.tier ?? 0,
    wind: windEnabled && biome === "jungle",
  };
  const describeFeatures = () => [
    post ? `DQ post T${post.settings.tier}` : "post off",
    vegetation?.wind.enabled ? `DQ wind ${vegetation.wind.weatherWindSpeed.toFixed(0)} m/s` : "wind off",
    "DQ movement",
  ].join(" · ");
  const updateStatus = () => {
    status.textContent = `Native WebGPU ${contentSummary} · ${describeFeatures()} · ${(performance.now() - started).toFixed(0)} ms build`;
  };
  updateStatus();

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  let gpuFrameMs: number | null = null;
  let resolvingGpuTiming = false;
  const resolveGpuTiming = async (): Promise<number | null> => {
    if (resolvingGpuTiming) return gpuFrameMs;
    resolvingGpuTiming = true;
    try {
      const measured = await renderer.resolveTimestampsAsync();
      if (typeof measured === "number" && Number.isFinite(measured)) gpuFrameMs = measured;
      return gpuFrameMs;
    } finally {
      resolvingGpuTiming = false;
    }
  };

  window.__jungleLab = {
    renderer,
    scene,
    camera,
    controls: player,
    ground,
    vegetation,
    lostCave,
    features,
    get gpuFrameMs() { return gpuFrameMs; },
    resolveGpuTiming,
  };

  let previousTime = performance.now();
  renderer.setAnimationLoop((time) => {
    const frameMilliseconds = Math.min(100, time - previousTime);
    previousTime = time;
    const dt = frameMilliseconds / 1000;
    player.update(dt);
    vegetation?.update(dt);

    if (adaptivePostEnabled && post) {
      const nextTier = postGovernor.update(dt, frameMilliseconds, 60);
      if (nextTier) {
        post.dispose();
        post = createDqPostProcessing(renderer, scene, camera, { tier: nextTier });
        features.postTier = nextTier;
        updateStatus();
      }
    }

    if (post) post.render();
    else renderer.render(scene, camera);
  });
}

main().catch((error: unknown) => {
  console.error(error);
  const status = document.getElementById("status");
  if (status) status.textContent = `WebGPU lab failed: ${error instanceof Error ? error.message : String(error)}`;
});
