/** Small, deterministic integer hash to seeded RNG. Ported from the MIT upstream. */
export function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  };
}

function permutation(seed: number): Uint8Array {
  const rng = makeRng(seed);
  const source = new Uint8Array(256);
  for (let i = 0; i < source.length; i++) source[i] = i;
  for (let i = source.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [source[i], source[j]] = [source[j], source[i]];
  }
  const full = new Uint8Array(512);
  for (let i = 0; i < full.length; i++) full[i] = source[i & 255];
  return full;
}

const gradients = [1, 1, -1, 1, 1, -1, -1, -1, 1, 0, -1, 0, 0, 1, 0, -1];

export class Noise2D {
  private readonly p: Uint8Array;

  constructor(seed = 1337) {
    this.p = permutation(seed);
  }

  sample(x: number, y: number): number {
    const px = Math.floor(x);
    const py = Math.floor(y);
    const X = px & 255;
    const Y = py & 255;
    const xf = x - px;
    const yf = y - py;
    const u = xf ** 3 * (xf * (xf * 6 - 15) + 10);
    const v = yf ** 3 * (yf * (yf * 6 - 15) + 10);
    const grad = (hash: number, dx: number, dy: number): number => {
      const h = (hash & 7) * 2;
      return gradients[h] * dx + gradients[h + 1] * dy;
    };
    const aa = this.p[this.p[X] + Y];
    const ab = this.p[this.p[X] + Y + 1];
    const ba = this.p[this.p[X + 1] + Y];
    const bb = this.p[this.p[X + 1] + Y + 1];
    const x1 = lerp(grad(aa, xf, yf), grad(ba, xf - 1, yf), u);
    const x2 = lerp(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u);
    return lerp(x1, x2, v) * 1.4;
  }

  fbm(x: number, y: number, octaves = 5, gain = 0.5, lacunarity = 2): number {
    let sum = 0;
    let amplitude = 0.5;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amplitude * this.sample(x, y);
      norm += amplitude;
      x *= lacunarity;
      y *= lacunarity;
      amplitude *= gain;
    }
    return sum / norm;
  }

  ridged(x: number, y: number, octaves = 5, gain = 0.5, lacunarity = 2): number {
    let sum = 0;
    let amplitude = 0.5;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amplitude * (1 - Math.abs(this.sample(x, y)));
      norm += amplitude;
      x *= lacunarity;
      y *= lacunarity;
      amplitude *= gain;
    }
    return (sum / norm) * 2 - 1;
  }
}

export const clamp = (value: number, low: number, high: number): number =>
  value < low ? low : value > high ? high : value;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export function smoothstep(low: number, high: number, value: number): number {
  const t = clamp((value - low) / (high - low), 0, 1);
  return t * t * (3 - 2 * t);
}
