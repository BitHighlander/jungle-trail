import * as THREE from "three/webgpu";
import {
  Fn,
  float,
  length,
  pass,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { film } from "three/addons/tsl/display/FilmNode.js";
import { fxaa } from "three/addons/tsl/display/FXAANode.js";
import { smaa } from "three/addons/tsl/display/SMAANode.js";

export type DqPostTier = 1 | 2 | 3;

export interface DqPostSettings {
  tier: DqPostTier;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  grain: number;
  vignette: number;
  vignetteSmoothness: number;
}

export interface DqPostContext {
  pipeline: THREE.PostProcessing;
  settings: DqPostSettings;
  render: () => void;
  dispose: () => void;
}

const DEFAULT_SETTINGS: DqPostSettings = {
  tier: 3,
  bloomStrength: 0.12,
  bloomRadius: 0.36,
  bloomThreshold: 0.76,
  grain: 0.018,
  vignette: 0.28,
  vignetteSmoothness: 0.56,
};

/**
 * Standalone adapter for DQ's WebGPU post chain. Water-specific fog and the
 * pre-tonemap colour grade are intentionally omitted; SMAA/FXAA, bloom, film,
 * vignette, ordering, and quality tiers match the game integration seam.
 */
export function createDqPostProcessing(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  overrides: Partial<DqPostSettings> = {},
): DqPostContext {
  const settings = { ...DEFAULT_SETTINGS, ...overrides };
  const pipeline = new THREE.PostProcessing(renderer);
  const scenePass = pass(scene, camera);
  const disposables: Array<{ dispose: () => void }> = [scenePass];
  let output: THREE.Node = scenePass.getTextureNode("output");

  if (settings.tier === 1) {
    output = fxaa(output);
  } else {
    const smaaPass = smaa(output);
    disposables.push(smaaPass);
    output = smaaPass;
  }

  if (settings.tier === 3) {
    const bloomPass = bloom(output);
    bloomPass.strength = uniform(settings.bloomStrength);
    bloomPass.radius = uniform(settings.bloomRadius);
    bloomPass.threshold = uniform(settings.bloomThreshold);
    disposables.push(bloomPass);
    output = output.add(bloomPass);
  }

  output = film(output, uniform(settings.grain));
  const vignetteInput = output;
  const vignetteIntensity = uniform(settings.vignette);
  const vignetteSmoothness = uniform(settings.vignetteSmoothness);
  output = Fn(() => {
    const centered = uv().sub(vec2(0.5));
    const distance = length(centered).mul(2);
    const edge = smoothstep(float(1).sub(vignetteSmoothness), float(1), distance);
    const darkening = float(1).sub(edge.mul(vignetteIntensity));
    return vignetteInput.mul(vec3(darkening));
  })();

  // DQ renders to an opaque game canvas. Pinning alpha avoids transparent
  // foliage/post history blending against stale canvas contents.
  pipeline.outputNode = vec4(vec3(output), 1);

  return {
    pipeline,
    settings,
    render: () => pipeline.render(),
    dispose: () => {
      pipeline.dispose();
      for (const disposable of disposables) disposable.dispose();
    },
  };
}

/** Median-window version of DQ's adaptive post governor. */
export class DqAdaptivePostQuality {
  private warmup = 4;
  private window = 2;
  private cooldown = 0;
  private samples: number[] = [];

  constructor(public tier: DqPostTier = 3) {}

  update(
    deltaSeconds: number,
    frameMilliseconds: number,
    targetFps: number,
  ): DqPostTier | null {
    if (this.warmup > 0) {
      this.warmup -= deltaSeconds;
      return null;
    }
    if (this.cooldown > 0) {
      this.cooldown -= deltaSeconds;
      return null;
    }
    if (frameMilliseconds > 0) this.samples.push(frameMilliseconds);
    this.window -= deltaSeconds;
    if (this.window > 0) return null;
    this.window = 2;
    if (this.samples.length === 0) return null;
    const sorted = this.samples.splice(0).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const budget = 1000 / Math.max(1, targetFps);
    let next = this.tier;
    if (median > budget && next > 1) next = (next - 1) as DqPostTier;
    else if (median < budget * 0.6 && next < 3) next = (next + 1) as DqPostTier;
    if (next === this.tier) return null;
    this.tier = next;
    this.cooldown = 3;
    return next;
  }
}
