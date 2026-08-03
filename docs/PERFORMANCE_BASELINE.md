# WebGPU integration performance

Measured on 2026-08-02 in headless Chrome 150 using the Apple `metal-3`
WebGPU adapter. Each reported GPU value is the median of seven WebGPU timestamp
resolves. Presentation intervals are `requestAnimationFrame` intervals, not CPU
execution time.

## Jungle, 1920×1080

| mode | presentation p50 | p95 | aggregate GPU | draws | GPU memory |
|---|---:|---:|---:|---:|---:|
| baseline (static, no post) | 16.7 ms | 17.6 ms | 4.98 ms | 1,722 | 76.3 MB |
| DQ wind only | 16.7 ms | 25.1 ms | 5.76 ms | 1,722 | 76.3 MB |
| DQ post only, tier 3 | 16.9 ms | 25.1 ms | 15.70 ms | 1,737 | 173.5 MB |
| wind + tier-3 post | 16.9 ms | 25.1 ms | 12.96 ms | 1,737 | 173.5 MB |

The timestamp total sums every render context in the multi-pass graph. It is
useful for A/B attribution but is not an absolute frame-occupancy measurement;
the post total can exceed the presentation interval. This independently
confirms DQ's choice to drive adaptive post quality from median presentation
time rather than `resolveTimestampsAsync()`.

Wind adds no draws, programs, render targets, or memory. Its measured median
cost is about 0.8 ms at 1080p in this geometry-heavy view. Tier-3 post is the
material cost: 15 draws, 18 textures, 15 render targets, and roughly 97 MB at
1080p. The adaptive chain sheds bloom first, then moves SMAA to FXAA.

The jungle's larger integration risk remains CPU submission and pipeline
count: 1,465 spatial vegetation batches produce 1,722 visible draw calls and
1,745 programs. DQ integration should merge small adjacent understory buckets,
use explicit near/far tiers, and impose a draw-call budget before raising plant
density further.

## Resolution sweep

| mode | 1280×720 GPU | 1920×1080 GPU | 2560×1440 GPU |
|---|---:|---:|---:|
| baseline | 4.69 ms | 5.13 ms | 6.53 ms |
| wind + post | 6.07 ms | 10.08 ms | 10.55 ms* |

`*` The adaptive governor moved the last 1440p sample from tier 3 to tier 2
after a sustained presentation-budget miss. Fixed-tier comparisons are
available with `?adaptive=off`.

## Lost Cave asset slice

The locally mounted `LostCave_Atlas.glb` loads in 24–39 ms and renders as 46
meshes sharing one material. The runtime reports 71,698 uploaded vertices and
94,386 source triangles; shadow rendering raises the observed frame total to
about 182k triangles and 90 draws.

| mode | viewport | presentation p50 | aggregate GPU | draws | GPU memory |
|---|---|---:|---:|---:|---:|
| baseline | 1280×720 | 8.3 ms | 0.16 ms | 90 | 90.8 MB |
| baseline | 1920×1080 | 8.3 ms | 0.89 ms | 90 | 104.6 MB |
| tier-3 post | 1280×720 | 8.3 ms | 12.25 ms | 105 | 145.0 MB |
| tier-3 post | 1920×1080 | 8.3 ms | 10.80 ms | 105 | 194.9 MB |

The 880 KB compressed GLB is not a proxy for residency: its two 2048² maps
account for roughly 89 MB in the renderer's texture accounting. The atlas is a
good geometry/draw-call result, but texture residency plus full post is the cave
budget to watch.

## Reproducing

```sh
npm run bench:webgpu

DQ_ASSET_ROOT=/path/to/DegenQuest/projects/game/src/demo/public npm run dev
JUNGLE_URL=http://127.0.0.1:5173/webgpu.html \
  JUNGLE_BENCH_BIOME=lost-cave \
  JUNGLE_BENCH_MODES=baseline,integrated \
  npm run bench:webgpu
```

Benchmark modes are `baseline`, `wind`, `post`, `integrated`, and `adaptive`.
