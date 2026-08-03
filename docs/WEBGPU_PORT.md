# WebGPU port

This fork keeps the upstream WebGL experience runnable at `/` and develops a
side-by-side WebGPU/TSL implementation at `/webgpu.html`.

## Baseline

- Upstream: `StarKnightt/jungle-trail`
- Baseline commit: `998b89d7c52fdf51e0f96615742e45e05063e8d6`
- Reference renderer: Three.js r170 `WebGLRenderer`
- Port renderer: Three.js r184 `WebGPURenderer`
- Reference captures: `media/01-trailhead.jpg` through `media/05-falls.jpg`

The upstream page and media remain unchanged so every porting slice can be
compared against the same cameras and authored result.

## Running both renderers

```sh
# Native WebGPU/TSL port
npm run dev
# open http://localhost:5173/webgpu.html

# Original r170 WebGL reference, from another terminal
npm run serve -- 8100
# open http://localhost:8100
```

The production build intentionally contains only `webgpu.html`. The original
page remains an unbundled reference because running it through Vite would
resolve its imports against the port's newer Three.js dependency rather than
its pinned r170 import map.

## Porting rules

1. Use TypeScript, `three/webgpu`, TSL and node materials in the port.
2. Do not use `onBeforeCompile` or shader-chunk string replacement.
3. Keep deterministic seeds and CPU authority for ground and placement.
4. Put world-specific behavior behind `GroundSampler` and `PlacementMask`.
5. Validate each vertical slice with tests, screenshots and performance data.
6. Keep DegenQuest source out of this MIT fork; integration happens through adapters.

## Milestones

- [x] WebGPU/Vite/TypeScript scaffold
- [x] Deterministic trail and terrain geometry
- [x] Native TSL terrain material
- [ ] GPU-baked or pre-baked jungle surface textures
- [x] Procedural plant geometry reused from the renderer-independent source builders
- [x] Native WebGPU instancing for fifteen source species, including canopy, litter, vines and deadfall
- [x] Tile-bucketed vegetation with per-batch frustum and shadow-distance culling
- [ ] Vegetation quality tiers and distance LOD switching
- [ ] TSL canopy transmittance and sun shafts
- [x] DQ-compatible TSL weather wind across flexible plant geometry
- [x] DQ post-processing chain and adaptive quality governor
- [x] DQ-style playable movement and terrain camera spring arm
- [x] Biome registry with local-only DQ Lost Cave asset mount
- [ ] Atmosphere, water and final reference-camera parity

## First integration seam

`src-webgpu/jungle/contracts.ts` is the boundary intended for a future game
adapter. The standalone demo owns its terrain today; a game can later supply
the same height, normal, density and exclusion queries without importing the
demo shell.

## Current validation

- `npm run typecheck`
- `npm test` — deterministic ground, trail relief, geometry attributes, vegetation placement and trail clearance
- `npm run build:webgpu`
- `npm run bench:webgpu` — repeatable baseline, wind-only, post-only and
  integrated resolution sweeps with WebGPU timestamps and renderer memory.
- Headless Chrome native-WebGPU smoke: 10,797 plant instances, 102 canopy trees
  and 1,465 spatial batches across fifteen reused source species, with no page
  or console errors. See [PERFORMANCE_BASELINE.md](./PERFORMANCE_BASELINE.md).
