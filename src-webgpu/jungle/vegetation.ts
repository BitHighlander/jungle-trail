import * as THREE from "three/webgpu";
import {
  abs,
  attribute,
  cos,
  float,
  mix,
  mx_fractal_noise_float,
  normalWorld,
  positionLocal,
  positionWorld,
  sin,
  smoothstep,
  time,
  uniform,
  uv,
  vec2,
  vec3,
} from "three/tsl";
// This is the deliberate reuse seam: the upstream procedural mesh builders are
// renderer-agnostic JavaScript and can feed WebGPU BufferGeometry unchanged.
// @ts-expect-error The preserved upstream JavaScript has no TypeScript declarations.
import { broadleaf, canopyPatch, deadVine, fern, litterMat, log, makeRng, palm, rootRun, sapling, sprig, thicket, tree, tussock, vine } from "../../src/world/plants.js";
import { JungleGround } from "./ground";

type SpeciesName =
  | "tree"
  | "canopy"
  | "subcanopy"
  | "palm"
  | "sapling"
  | "broadleaf"
  | "fern"
  | "tussock"
  | "sprig"
  | "litterMat"
  | "rootRun"
  | "log"
  | "thicket"
  | "vine"
  | "deadVine";

interface PlantGeometry {
  leaf: THREE.BufferGeometry | null;
  wood: THREE.BufferGeometry | null;
}

type SpeciesFactory = (
  rng: () => number,
  scale?: number,
  lod?: number,
  variant?: number,
) => PlantGeometry;

interface SpeciesConfig {
  count: number;
  variants: number;
  minTrail: number;
  maxTrail: number;
  minScale: number;
  maxScale: number;
  factoryScale: number;
  minHeight?: number;
  maxHeight?: number;
  tileSize?: number;
  factory: SpeciesFactory;
}

export interface PlantPlacement {
  species: SpeciesName;
  variant: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
}

export interface JungleVegetationStats {
  instances: number;
  trees: number;
  species: number;
  sourceVertices: number;
  batches: number;
}

export interface JungleWindState {
  enabled: boolean;
  weatherWindSpeed: number;
  strength: number;
  speed: number;
}

interface JungleWindNodes {
  strength: THREE.UniformNode<number>;
  speed: THREE.UniformNode<number>;
  angle: THREE.UniformNode<number>;
}

const SPECIES: Readonly<Record<SpeciesName, SpeciesConfig>> = {
  tree: {
    count: 100,
    variants: 3,
    minTrail: 4.6,
    maxTrail: 45,
    minScale: 0.7,
    maxScale: 1.28,
    factoryScale: 0.78,
    tileSize: 40,
    factory: tree as SpeciesFactory,
  },
  canopy: {
    count: 180,
    variants: 3,
    minTrail: 0,
    maxTrail: 35,
    minScale: 0.82,
    maxScale: 1.32,
    factoryScale: 1.08,
    minHeight: 15,
    maxHeight: 21,
    tileSize: 32,
    factory: canopyPatch as SpeciesFactory,
  },
  subcanopy: {
    count: 350,
    variants: 3,
    minTrail: 2.5,
    maxTrail: 30,
    minScale: 0.72,
    maxScale: 1.38,
    factoryScale: 0.56,
    minHeight: 4.5,
    maxHeight: 11,
    tileSize: 28,
    factory: canopyPatch as SpeciesFactory,
  },
  palm: {
    count: 300,
    variants: 3,
    minTrail: 2.25,
    maxTrail: 24,
    minScale: 0.72,
    maxScale: 1.28,
    factoryScale: 0.92,
    factory: palm as SpeciesFactory,
  },
  sapling: {
    count: 650,
    variants: 4,
    minTrail: 1.7,
    maxTrail: 26,
    minScale: 0.72,
    maxScale: 1.32,
    factoryScale: 0.9,
    factory: sapling as SpeciesFactory,
  },
  broadleaf: {
    count: 1_400,
    variants: 5,
    minTrail: 1.15,
    maxTrail: 20,
    minScale: 0.72,
    maxScale: 1.38,
    factoryScale: 0.96,
    factory: broadleaf as SpeciesFactory,
  },
  fern: {
    count: 1_800,
    variants: 5,
    minTrail: 1.05,
    maxTrail: 22,
    minScale: 0.68,
    maxScale: 1.3,
    factoryScale: 0.86,
    factory: fern as SpeciesFactory,
  },
  tussock: {
    count: 700,
    variants: 4,
    minTrail: 1.05,
    maxTrail: 20,
    minScale: 0.65,
    maxScale: 1.32,
    factoryScale: 0.88,
    factory: tussock as SpeciesFactory,
  },
  sprig: {
    count: 1_600,
    variants: 3,
    minTrail: 0.9,
    maxTrail: 18,
    minScale: 0.72,
    maxScale: 1.5,
    factoryScale: 1,
    factory: sprig as SpeciesFactory,
  },
  litterMat: {
    count: 2_200,
    variants: 4,
    minTrail: 1.0,
    maxTrail: 22,
    minScale: 0.72,
    maxScale: 1.48,
    factoryScale: 0.9,
    factory: litterMat as SpeciesFactory,
  },
  rootRun: {
    count: 100,
    variants: 3,
    minTrail: 0.25,
    maxTrail: 2.0,
    minScale: 0.7,
    maxScale: 1.22,
    factoryScale: 0.9,
    factory: rootRun as SpeciesFactory,
  },
  log: {
    count: 35,
    variants: 3,
    minTrail: 2.4,
    maxTrail: 18,
    minScale: 0.65,
    maxScale: 1.12,
    factoryScale: 0.82,
    factory: log as SpeciesFactory,
  },
  thicket: {
    count: 1_000,
    variants: 3,
    minTrail: 13,
    maxTrail: 52,
    minScale: 0.9,
    maxScale: 2.35,
    factoryScale: 1,
    tileSize: 36,
    factory: thicket as SpeciesFactory,
  },
  vine: {
    count: 160,
    variants: 3,
    minTrail: 2.5,
    maxTrail: 26,
    minScale: 0.72,
    maxScale: 1.35,
    factoryScale: 0.82,
    minHeight: 7,
    maxHeight: 18,
    tileSize: 32,
    factory: vine as SpeciesFactory,
  },
  deadVine: {
    count: 220,
    variants: 3,
    minTrail: 2,
    maxTrail: 30,
    minScale: 0.7,
    maxScale: 1.45,
    factoryScale: 0.9,
    minHeight: 8,
    maxHeight: 20,
    tileSize: 32,
    factory: deadVine as SpeciesFactory,
  },
};

const SPECIES_ORDER = Object.keys(SPECIES) as SpeciesName[];

/**
 * Deterministic, renderer-independent placement plan. Plants are sampled in a
 * corridor around the trail instead of over the whole terrain so this slice
 * pays only for geometry that contributes to the walkable view.
 */
export function createVegetationPlan(ground: JungleGround, seed = 7717): PlantPlacement[] {
  const rng = makeRng(seed) as () => number;
  const placements: PlantPlacement[] = [];
  const ahead = new THREE.Vector3();
  const behind = new THREE.Vector3();
  const point = new THREE.Vector3();

  for (const species of SPECIES_ORDER) {
    const config = SPECIES[species];
    for (let i = 0; i < config.count; i++) {
      // Bias the first slice toward the trailhead while still extending far
      // enough to close the horizon behind the first few bends.
      const t = 0.006 + Math.pow(rng(), 1.14) * 0.46;
      ground.trail.pointAt(t, point);
      ground.trail.pointAt(Math.min(1, t + 0.002), ahead);
      ground.trail.pointAt(Math.max(0, t - 0.002), behind);
      const tx = ahead.x - behind.x;
      const tz = ahead.z - behind.z;
      const invLength = 1 / Math.max(0.0001, Math.hypot(tx, tz));
      const nx = -tz * invLength;
      const nz = tx * invLength;
      const side = rng() < 0.5 ? -1 : 1;
      const distance = config.minTrail
        + Math.pow(rng(), 1.48) * (config.maxTrail - config.minTrail);
      // Along-trail jitter prevents paired walls of plants on the two verges.
      const along = (rng() - 0.5) * (species === "tree" ? 9 : 4.5);
      const x = point.x + nx * distance * side + tx * invLength * along;
      const z = point.z + nz * distance * side + tz * invLength * along;
      const normal = ground.normalAt(x, z);
      if (normal.y < 0.56) {
        i--;
        continue;
      }
      const scale = config.minScale + rng() * (config.maxScale - config.minScale);
      const heightOffset = config.minHeight === undefined
        ? 0
        : config.minHeight + rng() * ((config.maxHeight ?? config.minHeight) - config.minHeight);
      placements.push({
        species,
        variant: Math.floor(rng() * config.variants),
        x,
        y: ground.heightAt(x, z) + heightOffset - (species === "tree" ? 0.08 : 0.025),
        z,
        yaw: rng() * Math.PI * 2,
        scale,
      });
    }
  }

  // Two close buttressed boles establish the scale of the corridor at first
  // glance. Random scatter alone can leave the opening frame without a nearby
  // trunk even though its average density is correct.
  for (const [t, side, distance, scale, variant] of [
    [0.028, -1, 5.2, 1.32, 1],
    [0.052, 1, 6.1, 1.46, 2],
  ] as const) {
    ground.trail.pointAt(t, point);
    ground.trail.pointAt(t + 0.002, ahead);
    ground.trail.pointAt(t - 0.002, behind);
    const tx = ahead.x - behind.x;
    const tz = ahead.z - behind.z;
    const invLength = 1 / Math.max(0.0001, Math.hypot(tx, tz));
    const x = point.x - tz * invLength * distance * side;
    const z = point.z + tx * invLength * distance * side;
    placements.push({
      species: "tree",
      variant,
      x,
      y: ground.heightAt(x, z) - 0.08,
      z,
      yaw: rng() * Math.PI * 2,
      scale,
    });
  }

  return placements;
}

function applyWind(
  material: THREE.MeshStandardNodeMaterial,
  wind: JungleWindNodes,
): void {
  const p = positionLocal;
  const flex = attribute("aFlex", "float").clamp(0, 1);
  const phase = p.x.mul(0.24).add(p.z.mul(0.31));
  const clock = time.mul(wind.speed.div(2));
  const gustPhase = clock.mul(0.21).sub(p.x.mul(0.03)).sub(p.z.mul(0.024));
  const gust = sin(gustPhase).mul(0.5).add(0.5).pow(2);
  const sway = sin(clock.mul(0.95).add(phase)).mul(0.6)
    .add(sin(clock.mul(2.13).add(phase.mul(1.7))).mul(0.26))
    .add(sin(clock.mul(4.6).add(phase.mul(3.1))).mul(0.11));
  const amplitude = flex.pow(2).mul(wind.strength).mul(gust.mul(0.9).add(0.22));
  const angle = wind.angle.mul(Math.PI / 180);
  const direction = vec2(cos(angle), sin(angle));
  const horizontal = sway.mul(amplitude);
  const shortening = abs(sway).mul(amplitude).mul(0.3);
  material.positionNode = p.add(vec3(
    direction.x.mul(horizontal),
    shortening.negate(),
    direction.y.mul(horizontal),
  ));
}

function createLeafMaterial(wind: JungleWindNodes): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({
    roughness: 0.8,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const world = positionWorld;
  const leafUv = uv();
  const macro = mx_fractal_noise_float(vec3(world.x, world.y, world.z).mul(0.34), 3, 2, 0.5)
    .mul(0.5)
    .add(0.5);
  const tissue = mx_fractal_noise_float(vec3(leafUv.x, leafUv.y, float(23)).mul(17), 3, 2, 0.52)
    .mul(0.5)
    .add(0.5);
  const dead = attribute("aDead", "float").clamp(0, 1);
  const lightFacing = smoothstep(float(-0.35), float(0.72), normalWorld.y).mul(0.22);
  const liveDark = vec3(0.025, 0.105, 0.018);
  const liveLight = vec3(0.13, 0.32, 0.055);
  const live = mix(liveDark, liveLight, macro.mul(0.65).add(tissue.mul(0.35)))
    .mul(lightFacing.add(0.88));
  const deadDark = vec3(0.07, 0.042, 0.018);
  const deadLight = vec3(0.28, 0.14, 0.045);
  const senescent = mix(deadDark, deadLight, tissue.mul(0.7).add(macro.mul(0.3)));
  material.colorNode = mix(live, senescent, dead);
  material.roughnessNode = mix(float(0.68), float(0.93), tissue.mul(0.55).add(dead.mul(0.3)));
  applyWind(material, wind);
  return material;
}

function createWoodMaterial(wind: JungleWindNodes): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({
    roughness: 0.9,
    metalness: 0,
  });
  const world = positionWorld;
  const bark = mx_fractal_noise_float(vec3(world.x.mul(2.2), world.y.mul(0.42), world.z.mul(2.2)), 4, 2, 0.52)
    .mul(0.5)
    .add(0.5);
  const surface = attribute("aSurf", "vec2");
  const occlusion = surface.x.clamp(0.22, 1);
  const moss = surface.y.clamp(0, 1);
  const exposed = surface.y.negate().clamp(0, 1);
  const barkColor = mix(vec3(0.055, 0.032, 0.018), vec3(0.24, 0.145, 0.075), bark);
  const mossColor = mix(vec3(0.035, 0.075, 0.015), vec3(0.12, 0.20, 0.035), bark);
  const woodColor = mix(vec3(0.20, 0.12, 0.055), vec3(0.38, 0.25, 0.12), bark);
  material.colorNode = mix(mix(barkColor, mossColor, moss), woodColor, exposed).mul(occlusion);
  material.roughnessNode = mix(float(0.78), float(0.98), moss.mul(0.65).add(bark.mul(0.2)));
  applyWind(material, wind);
  return material;
}

/**
 * WebGPU presentation layer over the source project's procedural meshes.
 * Geometry generation stays CPU-side; only materials and rendering are new.
 */
export class JungleVegetation {
  readonly root = new THREE.Group();
  readonly stats: JungleVegetationStats;
  readonly wind: JungleWindState;
  private readonly windNodes: JungleWindNodes;

  constructor(ground: JungleGround, seed = 7717, windEnabled = true) {
    this.root.name = "webgpu-jungle-vegetation";
    const placements = createVegetationPlan(ground, seed);
    this.wind = {
      enabled: windEnabled,
      weatherWindSpeed: 24,
      strength: windEnabled ? 0.25 : 0,
      speed: 2,
    };
    this.windNodes = {
      strength: uniform(this.wind.strength),
      speed: uniform(this.wind.speed),
      angle: uniform(38),
    };
    const leafMaterial = createLeafMaterial(this.windNodes);
    const woodMaterial = createWoodMaterial(this.windNodes);
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const size = new THREE.Vector3();
    const matrix = new THREE.Matrix4();
    const yAxis = new THREE.Vector3(0, 1, 0);
    const shadowOrigin = ground.trail.pointAt(0.03);
    let sourceVertices = 0;
    let batches = 0;

    for (const species of SPECIES_ORDER) {
      const config = SPECIES[species];
      for (let variant = 0; variant < config.variants; variant++) {
        const instances = placements.filter(
          (placement) => placement.species === species && placement.variant === variant,
        );
        if (instances.length === 0) continue;

        const geometrySeed = seed + species.length * 977 + variant * 7919;
        const plant = config.factory(
          makeRng(geometrySeed) as () => number,
          config.factoryScale,
          1,
          variant,
        );

        if (plant.leaf) sourceVertices += plant.leaf.getAttribute("position").count;
        if (plant.wood) sourceVertices += plant.wood.getAttribute("position").count;

        const tileSize = config.tileSize ?? 24;
        const buckets = new Map<string, { tx: number; tz: number; items: PlantPlacement[] }>();
        for (const placement of instances) {
          const tx = Math.floor(placement.x / tileSize);
          const tz = Math.floor(placement.z / tileSize);
          const key = `${tx},${tz}`;
          let bucket = buckets.get(key);
          if (!bucket) {
            bucket = { tx, tz, items: [] };
            buckets.set(key, bucket);
          }
          bucket.items.push(placement);
        }

        const addPart = (
          geometry: THREE.BufferGeometry | null,
          material: THREE.MeshStandardNodeMaterial,
          part: "leaf" | "wood",
          bucket: { tx: number; tz: number; items: PlantPlacement[] },
        ): void => {
          if (!geometry) return;
          const mesh = new THREE.InstancedMesh(geometry, material, bucket.items.length);
          mesh.name = `${species}-${variant}-${bucket.tx},${bucket.tz}-${part}`;
          bucket.items.forEach((placement, index) => {
            position.set(placement.x, placement.y, placement.z);
            quaternion.setFromAxisAngle(yAxis, placement.yaw);
            const tintIndex = Math.abs(Math.floor(placement.x * 31 + placement.z * 17 + index));
            const width = placement.scale * (0.9 + ((tintIndex * 17) % 13) / 65);
            size.set(width, placement.scale, width);
            matrix.compose(position, quaternion, size);
            mesh.setMatrixAt(index, matrix);

            const hue = ((variant * 0.037 + tintIndex * 0.011) % 0.11) - 0.055;
            const isLitter = species === "litterMat" || species === "log";
            const color = part === "leaf"
              ? new THREE.Color().setHSL(
                isLitter ? 0.13 + hue * 0.25 : 0.285 + hue,
                isLitter ? 0.22 : 0.18,
                0.72 + (tintIndex % 5) * 0.025,
              )
              : new THREE.Color().setHSL(0.085 + hue * 0.2, 0.14, 0.72 + (tintIndex % 4) * 0.02);
            mesh.setColorAt(index, color);
          });
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
          const tileX = (bucket.tx + 0.5) * tileSize;
          const tileZ = (bucket.tz + 0.5) * tileSize;
          const nearShadow = Math.hypot(tileX - shadowOrigin.x, tileZ - shadowOrigin.z) < 52;
          mesh.castShadow = nearShadow && (
            part === "wood" || species === "canopy" || species === "subcanopy"
            || species === "broadleaf" || species === "fern" || species === "palm"
          );
          mesh.receiveShadow = true;
          mesh.frustumCulled = true;
          mesh.computeBoundingBox();
          mesh.computeBoundingSphere();
          this.root.add(mesh);
          batches++;
        };

        for (const bucket of buckets.values()) {
          addPart(plant.leaf, leafMaterial, "leaf", bucket);
          addPart(plant.wood, woodMaterial, "wood", bucket);
        }
      }
    }

    this.stats = {
      instances: placements.length,
      trees: placements.filter((placement) => placement.species === "tree").length,
      species: SPECIES_ORDER.length,
      sourceVertices,
      batches,
    };
  }

  /**
   * DQ weather-to-grass response adapted to all flexible jungle geometry.
   * Weather wind speed is normalized to a calm..storm gust, then eased into
   * shader uniforms so a weather transition never snaps the canopy.
   */
  update(deltaSeconds: number): void {
    const gust = Math.min(1, Math.max(0, (this.wind.weatherWindSpeed - 14) / 26));
    const targetStrength = this.wind.enabled ? 0.08 + gust * 0.62 : 0;
    const targetSpeed = 1.5 + gust * 3;
    const ease = Math.min(1, deltaSeconds * 0.4);
    this.wind.strength += (targetStrength - this.wind.strength) * ease;
    this.wind.speed += (targetSpeed - this.wind.speed) * ease;
    this.windNodes.strength.value = this.wind.strength;
    this.windNodes.speed.value = this.wind.speed;
  }

  setWeatherWindSpeed(metersPerSecond: number): void {
    this.wind.weatherWindSpeed = Math.max(0, metersPerSecond);
  }

  setWindEnabled(enabled: boolean): void {
    this.wind.enabled = enabled;
  }
}
