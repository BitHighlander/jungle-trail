# DegenQuest integration lab

The standalone demo now exercises four DQ-shaped seams without importing the
game runtime or publishing DQ assets into the MIT fork.

## What is live

- **Movement:** DQ's 4.5 m/s walk, camera-relative WASD, sprint, 1.2 m jump,
  first/third-person wheel zoom, drag look, and terrain-sampled spring arm. The
  lab uses `GroundSampler` in place of DQ island height and Rapier casts.
- **Wind:** source plant `aFlex` attributes drive coherent world-space TSL
  bending. DQ's weather normalization and eased `windStrength`/`windSpeed`
  targets drive the shared node materials.
- **Post:** the DQ order—SMAA/FXAA, bloom, film grain, vignette—with the same
  three quality tiers. Water-specific post and the currently disabled
  pre-tonemap grade remain outside this slice.
- **Biomes:** a small registry switches between the procedural Jungle Trail and
  a Lost Cave atlas inspection mode. This is the seed for more biome recipes,
  not a second world-definition source of truth.

## Asset boundary

`LostCave_Atlas.glb` stays in DQ. Vite exposes one allowlisted local URL only
when `DQ_ASSET_ROOT` is set. No DQ binary is copied into Git, the build, or the
public fork.

```sh
DQ_ASSET_ROOT=/path/to/DegenQuest/projects/game/src/demo/public npm run dev
```

Then choose **Lost Cave Asset Atlas** in the biome selector. The current GLB is
an optimized gallery of 45 exported regions, not an authored room. Its ground
sampler is flat and intentionally does not claim wall, floor, or nav collision
parity; this slice de-risks WebGPU loading, materials, lighting, post, residency,
and draw cost. A gameplay cave slice should next consume an exported
collision/nav proxy or the 14-module `lostcave_kit.glb` pipeline used by DQ's
dungeon builder.

## Integration decision

The port is applicable to DQ because both sides now use Three r184,
`three/webgpu`, TypeScript, TSL node materials, and deterministic CPU world
authority. The reusable pieces are the geometry builders, placement plan,
ground contract, wind graph, and benchmark harness. The demo shell, flat cave
ground, lights, and avatar proxy are lab-only.

Before merging into DQ:

1. Replace the lab ground with the DQ biome/terrain adapter and its exclusion
   masks.
2. Feed the wind adapter from live `weatherProfile` values.
3. Use DQ's existing `PlayerCamera` and Rapier boom cast; retain this lab only as
   the isolated regression case.
4. Apply vegetation LOD/batch budgets before copying the dense placement tier.
5. Establish per-biome budgets for draws, decoded texture memory, build time,
   and p95 presentation time.
