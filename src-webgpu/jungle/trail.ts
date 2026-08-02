import * as THREE from "three/webgpu";
import { clamp, smoothstep } from "./noise";

const CONTROL: ReadonlyArray<readonly [number, number]> = [
  [0, 24], [0, 0], [5, -30], [-9, -58], [-6, -90],
  [9, -118], [21, -148], [13, -180], [-4, -208], [-3, -240],
  [11, -270], [7, -300], [1, -330], [0, -358], [0, -378],
];

export interface TrailQuery {
  dist: number;
  t: number;
  side: number;
  index: number;
}

interface TrailSample {
  x: number;
  z: number;
  s: number;
  t: number;
  tx: number;
  tz: number;
}

export class Trail {
  readonly samples: TrailSample[] = [];
  readonly length: number;
  private readonly cellSize = 8;
  private readonly gx0: number;
  private readonly gz0: number;
  private readonly width: number;
  private readonly height: number;
  private readonly grid: number[][];

  constructor() {
    const curve = new THREE.CatmullRomCurve3(
      CONTROL.map(([x, z]) => new THREE.Vector3(x, 0, z)),
      false,
      "catmullrom",
      0.5,
    );
    const count = 900;
    let distance = 0;
    let previous = curve.getPoint(0);
    for (let i = 0; i <= count; i++) {
      const u = i / count;
      const point = curve.getPoint(u);
      const tangent = curve.getTangent(u);
      distance += point.distanceTo(previous);
      this.samples.push({ x: point.x, z: point.z, s: distance, t: 0, tx: tangent.x, tz: tangent.z });
      previous = point;
    }
    this.length = distance;
    for (const sample of this.samples) sample.t = sample.s / distance;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const sample of this.samples) {
      minX = Math.min(minX, sample.x);
      maxX = Math.max(maxX, sample.x);
      minZ = Math.min(minZ, sample.z);
      maxZ = Math.max(maxZ, sample.z);
    }
    const pad = 96;
    this.gx0 = Math.floor((minX - pad) / this.cellSize);
    this.gz0 = Math.floor((minZ - pad) / this.cellSize);
    this.width = Math.ceil((maxX + pad) / this.cellSize) - this.gx0 + 1;
    this.height = Math.ceil((maxZ + pad) / this.cellSize) - this.gz0 + 1;
    this.grid = Array.from({ length: this.width * this.height }, () => []);
    this.samples.forEach((sample, index) => {
      const x = Math.floor(sample.x / this.cellSize) - this.gx0;
      const z = Math.floor(sample.z / this.cellSize) - this.gz0;
      this.grid[z * this.width + x].push(index);
    });
  }

  nearest(x: number, z: number, out: TrailQuery = { dist: 0, t: 0, side: 0, index: 0 }): TrailQuery {
    const cx = Math.floor(x / this.cellSize) - this.gx0;
    const cz = Math.floor(z / this.cellSize) - this.gz0;
    let best = Infinity;
    let bestIndex = -1;
    let found = false;
    for (let radius = 0; radius <= 24; radius++) {
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (radius > 0 && Math.abs(dz) !== radius && Math.abs(dx) !== radius) continue;
          const gx = cx + dx;
          const gz = cz + dz;
          if (gx < 0 || gz < 0 || gx >= this.width || gz >= this.height) continue;
          for (const index of this.grid[gz * this.width + gx]) {
            const sample = this.samples[index];
            const distanceSq = (sample.x - x) ** 2 + (sample.z - z) ** 2;
            if (distanceSq < best) {
              best = distanceSq;
              bestIndex = index;
            }
          }
        }
      }
      if (found) break;
      if (bestIndex >= 0) found = true;
    }
    if (bestIndex < 0) return { dist: 999, t: 0, side: 999, index: 0 };
    const sample = this.samples[bestIndex];
    out.dist = Math.sqrt(best);
    out.t = sample.t;
    out.index = bestIndex;
    out.side = sample.tz * (x - sample.x) - sample.tx * (z - sample.z);
    return out;
  }

  pointAt(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    const scaled = clamp(t, 0, 1) * (this.samples.length - 1);
    const index = Math.min(this.samples.length - 2, Math.floor(scaled));
    const mix = scaled - index;
    const a = this.samples[index];
    const b = this.samples[index + 1];
    return target.set(a.x + (b.x - a.x) * mix, 0, a.z + (b.z - a.z) * mix);
  }

  widthAt(t: number): number {
    let width = 1;
    width -= smoothstep(0.18, 0.55, t) * 0.42;
    width += smoothstep(0.62, 0.80, t) * 0.45;
    width += smoothstep(0.80, 0.95, t) * 3.1;
    return width;
  }

  clearing(t: number): number {
    return smoothstep(0.78, 0.90, t);
  }
}
