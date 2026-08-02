import * as THREE from "three/webgpu";
import {
  attribute,
  float,
  mix,
  mx_fractal_noise_float,
  normalWorld,
  positionWorld,
  smoothstep,
  vec3,
} from "three/tsl";

/** First native TSL surface: no ShaderMaterial and no onBeforeCompile hooks. */
export function createJungleTerrainMaterial(): THREE.MeshStandardNodeMaterial {
  const material = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const world = positionWorld;
  const macro = mx_fractal_noise_float(vec3(world.x, world.z, float(17)).mul(0.028), 4, 2, 0.52)
    .mul(0.5)
    .add(0.5);
  const fine = mx_fractal_noise_float(vec3(world.x, world.z, float(41)).mul(0.19), 3, 2, 0.5)
    .mul(0.5)
    .add(0.5);
  const trailWeight = attribute("trailWeight", "float").clamp(0, 1);
  const hollow = attribute("hollow", "float").clamp(0, 1);
  const slope = smoothstep(float(0.45), float(0.82), normalWorld.y).oneMinus();

  const dirt = mix(vec3(0.085, 0.062, 0.038), vec3(0.19, 0.13, 0.075), macro);
  const litter = mix(vec3(0.055, 0.075, 0.025), vec3(0.16, 0.19, 0.055), fine);
  const rock = mix(vec3(0.075, 0.08, 0.062), vec3(0.17, 0.18, 0.135), macro);
  const forestFloor = mix(litter, dirt.mul(0.72), hollow.mul(0.72));
  const ground = mix(forestFloor, rock, slope.mul(0.72));
  material.colorNode = mix(ground, dirt.mul(1.18), trailWeight);
  material.roughnessNode = mix(float(0.96), float(0.82), trailWeight.mul(0.45).add(hollow.mul(0.25)));
  return material;
}
