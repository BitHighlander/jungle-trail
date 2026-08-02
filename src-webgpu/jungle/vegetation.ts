import * as THREE from "three/webgpu";
import {
  attribute,
  float,
  mix,
  mx_fractal_noise_float,
  normalWorld,
  positionWorld,
  smoothstep,
  uv,
  vec3,
} from "three/tsl";
// This is the deliberate reuse seam: the upstream procedural mesh builders are
// renderer-agnostic JavaScript and can feed WebGPU BufferGeometry unchanged.
// @ts-expect-error The preserved upstream JavaScript has no TypeScript declarations.
import { broadleaf, canopyPatch, fern, litterMat, log, makeRng, palm, rootRun, sapling, sprig, tree, tussock } from "../../src/world/plants.js";
import { JungleGround } from "./ground";

type SpeciesName =
  | "tree"
  | "canopy"
  | "palm"
  | "sapling"
  | "broadleaf"
  | "fern"
  | "tussock"
  | "sprig"
  | "litterMat"
  | "rootRun"
  | "log";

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
}

const SPECIES: Readonly<Record<SpeciesName, SpeciesConfig>> = {
  tree: {
    count: 54,
    variants: 3,
    minTrail: 4.6,
    maxTrail: 30,
    minScale: 0.68,
    maxScale: 1.18,
    factoryScale: 0.72,
    factory: tree as SpeciesFactory,
  },
  canopy: {
    count: 54,
    variants: 3,
    minTrail: 0,
    maxTrail: 24,
    minScale: 0.82,
    maxScale: 1.32,
    factoryScale: 1.08,
    minHeight: 15,
    maxHeight: 21,
    factory: canopyPatch as SpeciesFactory,
  },
  palm: {
    count: 82,
    variants: 3,
    minTrail: 2.25,
    maxTrail: 17,
    minScale: 0.72,
    maxScale: 1.28,
    factoryScale: 0.92,
    factory: palm as SpeciesFactory,
  },
  sapling: {
    count: 140,
    variants: 4,
    minTrail: 1.7,
    maxTrail: 19,
    minScale: 0.72,
    maxScale: 1.32,
    factoryScale: 0.9,
    factory: sapling as SpeciesFactory,
  },
  broadleaf: {
    count: 320,
    variants: 5,
    minTrail: 1.15,
    maxTrail: 13,
    minScale: 0.72,
    maxScale: 1.38,
    factoryScale: 0.96,
    factory: broadleaf as SpeciesFactory,
  },
  fern: {
    count: 440,
    variants: 5,
    minTrail: 1.05,
    maxTrail: 14,
    minScale: 0.68,
    maxScale: 1.3,
    factoryScale: 0.86,
    factory: fern as SpeciesFactory,
  },
  tussock: {
    count: 150,
    variants: 4,
    minTrail: 1.05,
    maxTrail: 13,
    minScale: 0.65,
    maxScale: 1.32,
    factoryScale: 0.88,
    factory: tussock as SpeciesFactory,
  },
  sprig: {
    count: 240,
    variants: 3,
    minTrail: 0.9,
    maxTrail: 12,
    minScale: 0.72,
    maxScale: 1.5,
    factoryScale: 1,
    factory: sprig as SpeciesFactory,
  },
  litterMat: {
    count: 900,
    variants: 4,
    minTrail: 1.0,
    maxTrail: 15,
    minScale: 0.72,
    maxScale: 1.48,
    factoryScale: 0.9,
    factory: litterMat as SpeciesFactory,
  },
  rootRun: {
    count: 38,
    variants: 3,
    minTrail: 0.25,
    maxTrail: 2.0,
    minScale: 0.7,
    maxScale: 1.22,
    factoryScale: 0.9,
    factory: rootRun as SpeciesFactory,
  },
  log: {
    count: 22,
    variants: 3,
    minTrail: 2.4,
    maxTrail: 18,
    minScale: 0.65,
    maxScale: 1.12,
    factoryScale: 0.82,
    factory: log as SpeciesFactory,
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

function createLeafMaterial(): THREE.MeshStandardNodeMaterial {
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
  return material;
}

function createWoodMaterial(): THREE.MeshStandardNodeMaterial {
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
  return material;
}

/**
 * WebGPU presentation layer over the source project's procedural meshes.
 * Geometry generation stays CPU-side; only materials and rendering are new.
 */
export class JungleVegetation {
  readonly root = new THREE.Group();
  readonly stats: JungleVegetationStats;

  constructor(ground: JungleGround, seed = 7717) {
    this.root.name = "webgpu-jungle-vegetation";
    const placements = createVegetationPlan(ground, seed);
    const leafMaterial = createLeafMaterial();
    const woodMaterial = createWoodMaterial();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const size = new THREE.Vector3();
    const matrix = new THREE.Matrix4();
    const yAxis = new THREE.Vector3(0, 1, 0);
    let sourceVertices = 0;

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

        const addPart = (
          geometry: THREE.BufferGeometry | null,
          material: THREE.MeshStandardNodeMaterial,
          part: "leaf" | "wood",
        ): void => {
          if (!geometry) return;
          sourceVertices += geometry.getAttribute("position").count;
          const mesh = new THREE.InstancedMesh(geometry, material, instances.length);
          mesh.name = `${species}-${variant}-${part}`;
          instances.forEach((placement, index) => {
            position.set(placement.x, placement.y, placement.z);
            quaternion.setFromAxisAngle(yAxis, placement.yaw);
            const width = placement.scale * (0.9 + ((index * 17) % 13) / 65);
            size.set(width, placement.scale, width);
            matrix.compose(position, quaternion, size);
            mesh.setMatrixAt(index, matrix);

            const hue = ((variant * 0.037 + index * 0.011) % 0.11) - 0.055;
            const isLitter = species === "litterMat" || species === "log";
            const color = part === "leaf"
              ? new THREE.Color().setHSL(
                isLitter ? 0.13 + hue * 0.25 : 0.285 + hue,
                isLitter ? 0.22 : 0.18,
                0.72 + (index % 5) * 0.025,
              )
              : new THREE.Color().setHSL(0.085 + hue * 0.2, 0.14, 0.72 + (index % 4) * 0.02);
            mesh.setColorAt(index, color);
          });
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
          mesh.castShadow = part === "wood" || species === "canopy"
            || species === "broadleaf" || species === "fern";
          mesh.receiveShadow = true;
          mesh.frustumCulled = true;
          this.root.add(mesh);
        };

        addPart(plant.leaf, leafMaterial, "leaf");
        addPart(plant.wood, woodMaterial, "wood");
      }
    }

    this.stats = {
      instances: placements.length,
      trees: placements.filter((placement) => placement.species === "tree").length,
      species: SPECIES_ORDER.length,
      sourceVertices,
    };
  }
}
