import * as THREE from "three/webgpu";
import type { GroundSampler } from "./contracts";
import { clamp, lerp, Noise2D, smoothstep } from "./noise";
import { Trail, type TrailQuery } from "./trail";

export const JUNGLE_BOUNDS = { x0: -84, x1: 96, z0: 40, z1: -452 } as const;

export class JungleGround implements GroundSampler {
  readonly trail = new Trail();
  private readonly noise: Noise2D;
  private readonly detailNoise: Noise2D;
  private readonly pathHeights: Float32Array;
  private readonly query: TrailQuery = { dist: 0, t: 0, side: 0, index: 0 };

  constructor(seed = 20260801) {
    this.noise = new Noise2D(seed);
    this.detailNoise = new Noise2D(seed ^ 0x9e3779b9);
    this.pathHeights = this.buildPathProfile();
  }

  private buildPathProfile(): Float32Array {
    const heights = new Float32Array(this.trail.samples.length);
    for (let i = 0; i < this.trail.samples.length; i++) {
      const sample = this.trail.samples[i];
      const grade = lerp(8.4, 0.6, smoothstep(0, 0.88, sample.t));
      const roll = 1.7 * this.noise.fbm(sample.x * 0.02, sample.z * 0.02, 3, 0.5);
      heights[i] = lerp(grade + roll, 0.6, this.trail.clearing(sample.t));
    }
    for (let pass = 0; pass < 24; pass++) {
      for (let i = 1; i < heights.length - 1; i++) {
        heights[i] = (heights[i - 1] + heights[i] * 2 + heights[i + 1]) * 0.25;
      }
    }
    return heights;
  }

  private pathHeight(t: number): number {
    const scaled = clamp(t, 0, 1) * (this.pathHeights.length - 1);
    const index = Math.min(this.pathHeights.length - 2, Math.floor(scaled));
    return lerp(this.pathHeights[index], this.pathHeights[index + 1], scaled - index);
  }

  heightAt(x: number, z: number): number {
    const query = this.trail.nearest(x, z, this.query);
    const pathY = this.pathHeight(query.t);
    const halfWidth = this.trail.widthAt(query.t);
    const away = smoothstep(halfWidth + 0.4, halfWidth + 9, query.dist);
    const ridge = this.detailNoise.ridged(x * 0.03, z * 0.03, 5, 0.52) * 0.5 + 0.5;
    const shoulder = away * (0.55 + 1.9 * ridge);
    const macro = smoothstep(halfWidth, halfWidth + 8, query.dist)
      * 1.9 * this.noise.fbm(x * 0.016, z * 0.016, 4, 0.5);
    const detail = 0.62 * this.noise.fbm(x * 0.075, z * 0.075, 4, 0.5)
      + 0.26 * this.detailNoise.fbm(x * 0.19, z * 0.19, 3, 0.5);
    const rill = Math.max(0, this.detailNoise.ridged(x * 0.105, z * 0.105, 3, 0.55));
    const crease = -0.42 * rill * rill;
    const roots = 0.44 * Math.pow(Math.max(0, this.noise.ridged(x * 0.26, z * 0.26, 2, 0.5)), 1.6);
    const wild = pathY + shoulder + macro + detail + crease + roots;

    const normalized = clamp(query.dist / Math.max(0.01, halfWidth), 0, 1);
    const worn = pathY - 0.14 * (1 - normalized * normalized)
      + 0.035 * this.detailNoise.fbm(x * 0.7, z * 0.7, 2, 0.45);
    const verge = smoothstep(halfWidth * 0.78, halfWidth + 1.35, query.dist);
    return lerp(worn, wild, verge);
  }

  trailWeightAt(x: number, z: number): number {
    const query = this.trail.nearest(x, z, this.query);
    const width = this.trail.widthAt(query.t);
    return 1 - smoothstep(width * 0.72, width + 0.8, query.dist);
  }

  hollowAt(x: number, z: number): number {
    const height = this.heightAt(x, z);
    const average = (
      this.heightAt(x - 1, z) + this.heightAt(x + 1, z)
      + this.heightAt(x, z - 1) + this.heightAt(x, z + 1)
    ) * 0.25;
    return clamp((average - height) * 4, 0, 1);
  }

  normalAt(x: number, z: number, target = new THREE.Vector3()): THREE.Vector3 {
    const epsilon = 0.5;
    const left = this.heightAt(x - epsilon, z);
    const right = this.heightAt(x + epsilon, z);
    const down = this.heightAt(x, z - epsilon);
    const up = this.heightAt(x, z + epsilon);
    return target.set(left - right, epsilon * 2, down - up).normalize();
  }
}
