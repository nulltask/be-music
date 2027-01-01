[Japanese version](./player-performance.ja.md)

# Browser player performance and measurement

This specification covers the browser measurement harness in `scripts/performance/` and the worker benchmark in `scripts/bench/browser-workers/`. Rendering controls are defined in [Browser player](./player-browser.md#renderer-and-performance-controls); worker scheduling and fallback are defined in [ADR 0010](./adr/0010-browser-task-pool.md).

## Rendering contracts

Published gameplay frames can be retained by bindings and skin callbacks. Each draw creates its HUD snapshot and published collections; Canvas and DOM share the HUD calculation within that draw. Later draws do not overwrite previously published snapshots.

`packages/player-browser/src/stage/draw-label.ts` caches a label by its owner and original input values. The cache uses weak ownership and preserves the complete label text. `skins/pixi-kit/particle-layer.ts` draws a skin's points as instanced quads: each point is four floats (`x, y`, half size, packed colour) written into one typed array per layer and uploaded as it is, with no per-point object or upload loop. A point under a device pixel across grows to one pixel and fades by the area it gained, because the player's texture for a Pixi skin is not multisampled: on an integrated GPU, 4x MSAA under the built-in skins' additive particles cost about a quarter of the frame. Lines follow the same rule without the fade: `skins/pixi-kit/skin-graphics.ts` widens a stroke or a thin rectangle that falls under a device pixel to one pixel, so no side of a frame drops out. The charge cloud's WebGPU particles are drawn as indexed quads in one plain draw, the shader finding each particle from the vertex index: as tens of thousands of four-vertex instances they left most of an integrated GPU's vertex lanes idle. Pixi's `ParticleContainer` is avoided there because its generated upload code assigns to undeclared variables, boxing doubles onto the global object for every particle every frame.

Changing a Pixi `Graphics` tessellates its shapes again and rebuilds the draw list, while moving, scaling, tinting or fading one does neither. The built-in play screen therefore keeps its notes, lanes and HUD as shapes that `skins/pixi-kit/retained-shapes.ts` builds once and places each frame, and `clearGraphics` in `skins/pixi-kit/pools.ts` leaves an empty `Graphics` alone. LR2 and beatoraja elements keep their sprites and texts between frames in the same way.

Lua callbacks are evaluated without a general result-memoization cache.

## Gameplay profiles

Install the workspace dependencies and the Playwright browsers to measure (`pnpm exec playwright install chromium webkit`). Name the skin directories to measure in `PERF_SKINS`, separated by commas, and run:

```bash
PERF_SKINS=/path/to/skin PERF_OUTPUT=tmp/performance/current pnpm exec playwright test -c scripts/performance/browser.config.ts
```

The harness builds the player with source maps, serves it on a dedicated free port, creates temporary fixtures and removes them afterward. It runs one browser worker with a 1280 × 720 viewport. The fixture has 1,024 notes over 64 measures at 150 BPM. For each directory in `PERF_SKINS` it captures the load, from the drop of the files to the skin on screen, then the select screen, then AUTO play past chart time 5 seconds. The play is captured three times; each capture lasts 15 seconds.

Without `PERF_SKINS`, the harness plays the four families instead: Synesthesia with full effects, Native DOM/Canvas, stock LR2 (`PERF_LR2_FILES`, the stock `LR2files` directory) and ModernChic (`PERF_MODERN_CHIC`, its directory). It then drops 300 chart copies and scrolls 150 entries at 50 ms intervals. `PERF_FAMILIES` selects a comma-separated subset of `built-in,native,lr2,beatoraja` and omits those collection scenarios; it may be combined with `PERF_SKINS`.

| Variable                          | Effect                                                                                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `PERF_BROWSER=webkit`             | Measures Playwright's WebKit instead of its Chromium build.                                                                                |
| `PERF_CHANNEL=chrome`             | Measures the installed Chrome.                                                                                                             |
| `PERF_RENDERER=webgpu`            | Measures WebGPU instead of the default WebGL 2.                                                                                            |
| `PERF_VIEWPORT=1920x1080`         | Changes the viewport.                                                                                                                      |
| `PERF_SECONDS=5`, `PERF_TRIALS=1` | Change the length of a capture and the number of play captures.                                                                            |
| `PERF_CPU_THROTTLE=4`             | Slows the page's CPU to a quarter of this machine's speed, which approximates a low-spec machine; the GPU is not throttled. Chromium only. |
| `PERF_FRAMES_ONLY=1`              | Leaves out the CPU and allocation profilers and their overhead. Use frame-only runs to judge frame rates.                                  |

Every capture records animation-frame intervals, CPU samples, the count and total pause time of minor and major GC on the page's main thread, and a screenshot. Chromium adds the time in JavaScript, allocations sampled at 16 KiB intervals, and the heap and buffer memory left after a full GC. Allocation sampling includes objects collected by minor and major GC; it measures cumulative allocations rather than retained heap. WebKit has no allocation sampler, so there the GC time stands in for it. The interval sampler starts at the first animation callback and stops before profiler shutdown. Playwright DOM snapshot tracing is disabled because it adds work to each scripted input. The harness asserts that no browser errors occur.

The output contains per-capture JSON and PNG files, `.cpuprofile` files for both browsers, `.heapprofile` files for Chromium, and `summary.json`; the figures are printed as a table at the end. Set two runs side by side with:

```bash
node scripts/performance/compare.ts tmp/performance/before tmp/performance/after
```

Keep source maps from `packages/app-play/dist/assets/` beside the profiles before another build replaces them. Use separate output directories and the same browser, hardware, assets and settings for comparisons. Profiling adds overhead; CPU samples and allocation differences alone do not establish an FPS improvement.

`node scripts/performance/frame-labels.ts` runs the label microbenchmark: five trials of one million formatted or cached calls after warm-up. Use it as a diagnostic alongside gameplay profiles.

## Worker benchmark

Production dispatches chart import, ZIP expansion, WSOLA, Ogg Vorbis decoding and loudness metering to the shared worker pool. Single-play preparation and fingerprint/submission preparation stay local. The benchmark runs the first three and the two local operations, to measure dispatch overhead as well as parallel throughput.

```bash
node --conditions=source scripts/bench/browser-workers/prepare.ts "/path/to/GdbG BMS Package 2022"
pnpm exec vp build --config scripts/bench/browser-workers/vite.config.ts
node scripts/bench/browser-workers/run.ts
BENCH_STARTUP_ONLY=1 BENCH_OUTPUT=tmp/bench/browser-workers-startup.json node scripts/bench/browser-workers/run.ts
```

Chrome must be installed. The preparation step writes `/tmp/be-music-browser-manifest.json`. `BENCH_MANIFEST`, `BENCH_OUTPUT` and `BENCH_REPETITIONS` configure input and output; `BENCH_BASE_REF` selects the baseline loader and must also be set during the build. The default baseline is `59b0324bb^`, so the local Git history must contain that revision. The default output is `tmp/bench/browser-workers-real.json`.

Compare output equivalence before interpreting timings. Worker timings include cloning, queueing, result transfer and main-thread reconstruction. Timer-callback gaps measure scheduling delay; they are not click latency or INP. Keep cold startup measurements separate from warmed repeated samples. Machine-specific results belong in generated measurement output, not in the runtime contract.
