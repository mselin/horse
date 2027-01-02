# Research: rendering and performance

Research report from 2026-11-30, made against `main` at ebd099e; file:line references are as of that commit. The ranked list across all four areas is [`docs/IMPROVEMENTS.md`](../IMPROVEMENTS.md). Scratch scripts and captures mentioned below lived in a session scratch directory, written `<scratch>` here, which is not kept; each is described well enough to be rewritten.

## Scope

Research how RENDERING and PERFORMANCE could be improved. Rendering: shadows (current set-up vs cascaded shadow maps, PCSS/contact shadows under hooves), ambient occlusion (SSAO/GTAO/N8AO, baked AO from the SDF), anti-aliasing (MSAA vs SMAA/FXAA/TAA, and hair/grass aliasing), tone mapping (ACES vs AgX/Neutral in three.js r187) and the existing exposure/bloom set-up, sky and atmosphere (physically based sky, aerial perspective, clouds), and whether moving to three.js WebGPURenderer + TSL (compute for grass/hair, with WebGL2 fallback) is worth it now (browser support end of 2026, three.js maturity, risk). Performance: measure what you can — production bundle size (raw and gzip, per chunk), time to first frame, SDF bake time on first load vs IndexedDB-cached load, draw calls and triangles per quality level — and propose improvements (adaptive resolution / dynamic pixel ratio from frame time, grass LOD, hair LOD, frustum/distance culling, worker/OffscreenCanvas, faster bake, shipping a precomputed bake, code-splitting lil-gui and debug tools, compression, startup UX). For each proposal: what the code does now (file:line), impact (High/Medium/Low), effort (S under a day, M a few days, L a week+), risk (especially phones at `low` quality), where it lands, how to verify. Cite sources with URLs; mark anything you only saw as a search summary (not fetched) as "(search summary)".

## Findings

### Summary

- **First visit is dominated by the SDF bake.** It takes 6–12 s in a single worker, against about 0.2 s to download the JavaScript.
  - Shipping a quantised, meshopt-encoded precomputed bake measured **1.0 MiB gzip (low) / 2.1 MiB gzip (high)**. The current IndexedDB cache stores 6.3 / 14.4 MiB gzip of raw floats.
- **Per frame, the hair is the largest cost.** It is **49 % of all submitted triangles at `low`** (617,600 of 1,259,199), because every strand is drawn in both the colour pass and the shadow pass.
  - Strands are already a random subset per prefix, so hair LOD is almost free to build: `drawRange`, plus a thinner shadow-only copy.
- **Much of the rendering set-up is already well judged and should stay:**
  - MSAA 4× with alpha-to-coverage and pixel-coverage widening for hair and grass;
  - a single tight shadow box whose penumbra is already close to the physical sun penumbra;
  - Preetham sky with clouds plus height haze;
  - PMREM regenerated only when the time of day changes;
  - main-thread simulation that costs about 1 ms per frame.
- **Not recommended now:**
  - cascaded shadow maps (CSM), percentage-closer soft shadows (PCSS), and screen-space AO passes;
  - SMAA, FXAA or TAA;
  - OffscreenCanvas;
  - a WebGPU/TSL switch (verdict below).

### Current state (with file:line)

**Renderer** (`src/main.js`)
- `:53`: WebGLRenderer with `antialias: false`.
- `:54`: pixel ratio is `min(devicePixelRatio, Q.dpr)`. The quality table at `:39-43` sets low 1, medium 1.5, high 2.
- `:56-59`: ACESFilmic tone mapping, exposure 0.62, `PCFShadowMap`.
- Quality is chosen once at start (`:45-47`, `defaultQuality(support)`) and changed only by reload (`:464-469`).

**Post-processing** (`src/main.js`)
- `:77`: half-float scene target with `samples: 4` (MSAA).
- `:81`: UnrealBloomPass, with a capped high-pass at `:85-94`.
- `:96-115`: grade ShaderPass (grain, key).
- `:116`: OutputPass, which does the tone mapping and the sRGB conversion.
- `:121-128` `applyExposure()`: an incident-light meter (`World.meter`) times the EV slider. The bloom threshold and the bloom cap are divided by the exposure, so they follow screen brightness.

**Shadows** (`src/world/World.js`)
- `:191-204`: one DirectionalLight with an orthographic box of ±4 m and near/far 1–60.
  - `bias -0.0002`, `normalBias 0.025`, `radius 3`.
  - Map size 2048 at `low`, 4096 at medium and high.
- `:1004-1006`: the box follows the horse.
- Only the horse body and the hair cast shadows. Grass has `castShadow = false` (`:605`).
- In r187 `PCFShadowMap` takes 5 hardware-compared taps on a Vogel disk rotated by interleaved gradient noise (`node_modules/three/src/renderers/shaders/ShaderChunk/shadowmap_pars_fragment.glsl.js:127-184`).
- `PCFSoftShadowMap` has been removed and falls back to PCF (`node_modules/three/src/renderers/webgl/WebGLShadowMap.js:99-101`).

**Ambient occlusion**
- The horse's self-occlusion and curvature are baked from the SDF per vertex: `src/horse/bake.js:161-189`, with 6 field samples along the normal and a 7-tap Laplacian.
- They are used in the coat shader (`src/horse/coat.js:294-295`).
- The horse puts no occlusion on the ground or the grass. Those receive only the sun shadow (`World.js:373`, `:604`).
- The grass reacts to the horse only by bending away from it (`World.js:512-514`).

**Grass** (`src/world/World.js`)
- `:382-607`: one instanced draw.
  - Each blade has 9 vertices and 7 triangles (`:388-395`).
  - 30k / 60k / 90k blades give 210k / 420k / 630k triangles.
  - An inner dense tile (`nearTile`) sits inside an outer tile of 52 × 52 m (`R = 26`, `:384`).
- `:603`: `frustumCulled = false`.
- Hidden blades are collapsed in the vertex shader after the noise has been evaluated (`:474-491`).
- Far "combs" at `:609-737` add 40.5k / 81k / 121.5k triangles.
- Alpha-to-coverage plus one-pixel minimum width are at `:439-441`.

**Hair** (`src/horse/Hair.js`)
- `:445-448`: strand counts are mane 8500, forelock 700 and tail 11000, each × density (0.5, 0.8 or 1).
- Ribbons are expanded in the vertex shader from a float DataTexture that is updated every frame (`:414`, `:749`).
- Pixel-coverage widening plus alpha-to-coverage are at `:326-336` and `:616`.
- `castShadow = true` with a custom depth material (`:431-436`).
- Each strand picks its guide at random (`:225-226`). Any prefix of the index buffer is therefore a uniform random subset of the strands.

**Sky** (`src/world/World.js`)
- `:173-188`: three's Preetham `Sky` with turbidity 9, rayleigh 2.4 and the sun disc off.
  - Clouds are on: coverage 0.32, density 0.5, elevation 0.6.
- A skyGain patch, `FogExp2` (`:226`), and a custom height haze.
- `:281-282`: PMREM `fromScene` runs in `setTimeOfDay()` only, which is driven by the GUI slider (`main.js:454-457`).

**Bake and cache**
- `src/horse/Horse.js:12-42` `loadHorseMesh`: tries `cacheGet`; on a miss it bakes in one module worker (`src/horse/horse.worker.js`) and then calls `cachePut`. `cachePut` takes main-thread `.slice()` copies of every array.
- `src/horse/cache.js`:
  - `open()` (`:32-40`) opens IndexedDB again on every call.
  - `cachePut` clears the store before writing, so only one quality is ever cached.
- The World is built before the bake (`main.js:73`). The loading await is at `main.js:144`.
- After the bake: the horse and hair are built, hair settles for 90 steps (`:505-507`), and the first `composer.render()` follows.

**Build** (`vite.config.js`)
- base `./`, target es2022, worker format es.
- No `manualChunks`. lil-gui is imported statically (`main.js:10`).

### Measurements

The scratch scripts are in `<scratch>/render/`. They are not in the repository and may be cleaned up; each is described below so it can be rewritten. Browser runs used Playwright headless Chromium with SwiftShader (`--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`), the same flags as `tests/smoke.mjs`, against `npm run build && npx vite preview --port 4191 --strictPort --host 127.0.0.1`.

**SwiftShader is a CPU rasteriser.** Its frame times are relative at best and noisy (about ±30 % between runs). They say nothing about real GPU frame time. Bake time, bundle size, triangle and draw counts, and JavaScript CPU time are meaningful.

#### 1. Production bundle

Command: `npm run build`, then a gzip-9 / brotli-11 size walk over `dist/`.

| File | Raw | gzip | brotli |
|---|---|---|---|
| `assets/main-*.js` | 770.6 KiB | 205.5 KiB | 169.0 KiB |
| `assets/horse.worker-*.js` | 36.0 KiB | 14.2 KiB | 12.4 KiB |
| `assets/*.css` | 5.1 KiB | 1.7 KiB | 1.5 KiB |
| `index.html` | 5.7 KiB | 2.0 KiB | 1.6 KiB |
| `LICENSE.txt` (not loaded) | 34.3 KiB | 11.8 KiB | – |
| **Total loaded** | ~818 KiB | ~223 KiB | ~184 KiB |

- Vite reports main as 789.08 kB with gzip 212.57 kB (decimal kB).
- Share of the bundle before minification, from a Rollup `renderedLength` plugin: three core 73 %, app 18 %, three addons 5 %, lil-gui 3 %.
- A trial split build with `manualChunks`:

  | Chunk | Raw | gzip |
  |---|---|---|
  | lil-gui | 29.9 KiB | 7.7 KiB (3.7 % of gzip) |
  | app | 149.8 KiB | 53.8 KiB |
  | three core plus addons | 591.3 KiB | 144.6 KiB |

- **Live site** (`curl -sI --compressed -H 'Accept-Encoding: br, gzip' https://mselin.github.io/horse/assets/main-ByeMN4PV.js`):
  - GitHub Pages serves **gzip only, never brotli**.
  - `cache-control: max-age=600` applies even to hashed assets.
  - main is 211,980 bytes on the wire and has the same hash as the local build. The worker is 14,510 bytes.
- **WebGPU build cost**, measured as two minimal app-mode Vite builds that only instantiate a renderer:

  | Build | Raw | gzip | brotli |
  |---|---|---|---|
  | `three` (WebGL) | 726.1 KiB | 181.3 KiB | 147.1 KiB |
  | `three/webgpu` | 1085.8 KiB | 292.5 KiB | 234.8 KiB |
  | `three/webgpu` + `three/tsl` | 1102.2 KiB | 298.4 KiB | – |

  **The WebGPU renderer adds about 111 KiB gzip (+61 %).**

#### 2. SDF bake time in Node

Command: a script that imports `bakeHorse` from `src/horse/bake.js` and times it at each cell size, on one thread of a Xeon at 2.1 GHz:

```
node bake-time.mjs 0.012 0.009 0.0075
```

| Quality (cell) | Total | Head | Body | Rigging | Shading | Vertices | Triangles | Raw arrays | gzip | brotli |
|---|---|---|---|---|---|---|---|---|---|---|
| low (0.012) | **6.15 s** | 1.05 s | 1.86 s | 1.64 s | 1.50 s | 88,740 | 177,704 | 10.84 MiB | 6.25 MiB | 5.78 MiB |
| medium (0.009) | **9.16 s** | 1.45 s | 3.10 s | 2.51 s | 2.01 s | 158,527 | 317,358 | 19.35 MiB | 10.91 MiB | 10.07 MiB |
| high (0.0075) | **11.73 s** | 1.84 s | 3.93 s | 3.47 s | 2.36 s | 211,450 | 423,210 | 25.82 MiB | 14.42 MiB | 13.22 MiB |

The cached format costs about 128 B per vertex: Float32 everywhere, Uint16 skin indices and Uint32 indices.

**CPU profile of the low bake** (`node --cpu-prof`, self time, with my compression code excluded):

| Function | Time | Share of bake |
|---|---|---|
| `evalList` (`src/horse/sdf.js:183`) | 2.94 s | 43 % |
| cone `eval` (`sdf.js:136`) | 0.85 s | 13 % |
| other field code (`smax`, `sample`, `buildAccel`) | ~0.25 s | |
| `smoothAttr` (`bake.js:234`) | 0.93 s | 14 % |
| `polygonize` (`mesher.js:15`) | 0.37 s | |
| `bakeVeins` (`bake.js:257`) | 0.32 s | |
| stitching (`stitch.js`) | ~0.27 s | |
| GC | 0.23 s | |

**About 58 % of the bake is SDF field evaluation.**

#### 3. Precomputed bake, quantised and meshopt-encoded

Command: `node quant.mjs 0.012 0.0075`. The script uses `meshoptimizer` from npm, installed only in the scratch folder.

Quantisation, 36 B per vertex:
- positions u16 × 3, relative to the AABB;
- normal octahedral i16 × 2;
- tangent octahedral i8 × 2 plus sign;
- skin indices u8 × 4;
- skin weights u8 × 4, summing to 255;
- mats (4), aoCurv (2) and vein (4) at u8 each.

Then `reorderMesh`, `encodeVertexBuffer` and `encodeIndexBuffer`.

| Quality | Raw float (gzip) | Quantised (gzip) | meshopt (raw) | meshopt + gzip | Maximum position error |
|---|---|---|---|---|---|
| low | 11,095 KiB (6,397) | 5,202 KiB (2,243) | 1,209 KiB | **1,006 KiB** | 0.019 mm |
| high | 26,435 KiB (14,762) | 12,393 KiB (5,077) | 2,628 KiB | **2,124 KiB** | 0.019 mm |

- The decoder `node_modules/three/examples/jsm/libs/meshopt_decoder.module.js` is 29.3 KiB raw and **7.5 KiB gzip**.
- The 8-bit quantisation of mats, vein and AO has **not** been checked visually; see Verification.

#### 4. Time to first frame, cold versus warm cache

Command: `node load.mjs low medium high`, at 1280×720 with a fresh profile per quality. The cold run is followed by a reload with the cache warm. Hooks record `getContext`, `new Worker`, `indexedDB.open`, the `#loadStage` text and `__ready` / `__stillDone`. All times are ms since navigation.

| Quality | DOMContentLoaded | Bake span (first stage → "Grooming") | `__ready` | First frame done, cold | First frame done, warm (cache hit) |
|---|---|---|---|---|---|
| low | 366 | 2,493 → 9,824 (7.3 s) | 10,454 | **11,582** | **4,079** (ready 3,068) |
| medium | – | 2,713 → 12,821 (10.1 s) | 13,224 | **14,522** | **3,780** (ready 2,667) |
| high | – | 2,495 → 15,282 (12.8 s) | 15,746 | **17,049** | **4,300** (ready 3,048) |

How the cold `low` start breaks down:
- module evaluation plus `new World` ≈ 300–400 ms (long tasks of 250 and 287 ms);
- **IndexedDB open ≈ 2.0–2.7 s with the main thread idle.** This was seen in both cold and warm runs; the `get` itself takes 25 ms;
- the worker is created at ≈ 2,345 ms, and the bake runs 7.3 s;
- horse, hair and the 90-step settle take ≈ 0.3–0.5 s;
- first `composer.render()` CPU ≈ 1.0–1.3 s. In the warm CPU profile, ≈ 0.96 s of that is program link and `getUniforms`, i.e. first-use shader compilation of about 30 programs.

The 2 s IndexedDB open may be specific to headless Chromium with a fresh profile; it is unverified on real devices.

An earlier repeat of `low` gave cold ready 8,620 / first frame 9,764 and warm 2,498 / 3,581, so expect about ±15 %.

#### 5. Draw calls and triangles per frame

Command: `node breakdown.mjs low medium high`. Each quality loads `?quality=Q&nodemo&still` at 1280×720. The script then runs `renderer.info.reset(); composer.render(); gl.readPixels(...)`, takes the median of 3, and repeats with parts switched off. All counts include the shadow pass and the post passes.

| Quality | Draw calls | Triangles per frame | Programs | Lines / points |
|---|---|---|---|---|
| low | 44 | **1,259,199** | 30 (41 after the toggles) | 1,680 / 1,500 |
| medium | 44 | **2,159,567** | 30 | same |
| high | 44 | **2,868,811** | 30 | same |

Triangles per object, as submitted. ×2 means the object is drawn in both the colour and the shadow pass.

| Object | low | medium | high |
|---|---|---|---|
| Hair: mane + forelock + tail (×2) | 93,500 + 6,300 + 209,000 = 308,800 ×2 = **617,600 (49 %)** | 494,080 ×2 = 988,160 (46 %) | 617,600 ×2 = 1,235,200 (43 %) |
| Horse body, SkinnedMesh (×2) | 177,704 ×2 = 355,408 (28 %) | 317,358 ×2 (29 %) | 423,210 ×2 (30 %) |
| Near grass blades | 210,000 (17 %) | 420,000 (19 %) | 630,000 (22 %) |
| Far grass combs | 40,500 | 81,000 | 121,500 |
| Hills, ground, eyes, fins, other | ~36k | ~36k | ~36k |

- Mean hair cost is 22, 18 and 38 triangles per strand: N = 12, 10 and 20 points per strand.
- **The shadow pass draws only horse and hair.** That is 486,504 triangles in 4 calls at low, and 39 % of all triangles.

Relative SwiftShader frame cost when a part is switched off. This is CPU rasterisation, so treat it as a rough ranking only. The no-bloom rows were inconsistent (+20 %, −36 %, +37 %), which shows the noise.

| Part switched off | low | medium | high |
|---|---|---|---|
| hair | −41 % | −30 % | −39 % |
| horse body | −18 % | −30 % | −17 % |
| near grass | −8 % | −18 % | −26 % |
| sun shadow | −7 % | −20 % | −10 % |
| far grass, hills | ~0 % | ~0 % | ~0 % |

#### 6. Main-thread simulation cost

Command: `node cpu.mjs low high`. It times 300 calls of each update inside the page after start. This is pure JavaScript CPU, so it is meaningful.

| Update | low | high |
|---|---|---|
| `hair.update` | **0.86 ms** (10,100 strands) | **0.88 ms** (20,200 strands) |
| `loco.update` + `updateMatrixWorld` | 0.06 ms | 0.06 ms |
| `world.update` | 0.005 ms | 0.003 ms |

The hair simulation runs on the guides only, so its cost does not depend on strand count. All simulation together is about 1 ms per frame on a 2.1 GHz Xeon; expect perhaps 3–5 ms on a mid-range phone (estimate).

#### 7. The performance check (2026-12-30 and 2026-12-31)

`node tools/perf-check.mjs` repeats sections 5 and 6 on the built page, the same way every time, and holds the result to a budget. Its opening comment says how it works. In short: it loads `?capture&quality=…&sim=…&gait=…&flies=0` at 640 × 360 and steps frames of 1/60 s through `window.__captureStep`, once with the horse standing (`sim=0.5&gait=0`) and once at a gallop (`sim=2&gait=4`), at each quality level. One frame passes uncounted, three are drawn and timed whole, and 24 more run with the context's draw calls turned into calls that do nothing ("dry" frames): the counts and the script's time are taken from those.

**Why most frames are not drawn.** The first version (#58) drew all of its 19 frames a scene. A frame takes 0.7 to 1.5 s in software in the build container, and in CI's first run of it (the pull request of `agents-merge-rule`, a1cbecc) 2.5 to 5.5 s: the check took 8 min 44 s there, in a job that took two minutes before. What costs the time is geometry and not pixels: at `high`, standing, a frame took 1.2 to 1.5 s at 640 × 360 and still 0.8 to 1.0 s at 160 × 90, and a smaller window also changes what is counted (5,252 strands of hair in place of 7,943), because the hair's level of detail goes by size on the screen. A dry frame leaves the script all of its work, the renderer's culling, sorting, uniforms and counting included, and skips only the drawing. The counts are the same either way. Ten frames of the gallop at `high`, all drawn in one page and all but the first dry in another, had the same draw calls and the same blades of grass frame for frame; the strands of hair were one apart in three of the ten frames, which is how much two drawn runs of #58's version differed too. The check now takes about a minute in the container.

Recorded on `main` at 1f40a44, headless Chromium with SwiftShader on the build container's 4 cores (the third of four runs):

| Quality | Scene | Draw calls | Triangles | Strands | Blades | Script, ms | Script, units | Frame in software, ms |
|---|---|---|---|---|---|---|---|---|
| low | standing | 82 | 995,009 | 4,005 | 41,865 | 2.7 | 0.16 | 676 |
| low | gallop | 84 | 1,008,364 | 4,004 | 44,092 | 2.8 | 0.16 | 533 |
| medium | standing | 92 | 1,705,625 | 6,356 | 73,587 | 2.8 | 0.16 | 1,088 |
| medium | gallop | 94 | 1,734,690 | 6,367 | 77,758 | 2.9 | 0.16 | 1,033 |
| high | standing | 104 | 2,296,583 | 7,943 | 103,583 | 3.1 | 0.17 | 1,410 |
| high | gallop | 106 | 2,322,188 | 7,944 | 107,489 | 3.1 | 0.17 | 1,345 |

32 programs and 23 textures at every level. Counts are the greatest over the 27 counted frames, for all the passes of a frame, the shadow pass included. The gallop has a draw call more here than in #58's table (83, 93, 105) because more frames are counted, and a later one of them has it. The script's time is the middle dry frame's, summed over `loco.update` (0.2 to 0.3 ms), `hair.update` (0.9 to 1.4 ms), `world.update` (about 0.1 ms or less) and `composer.render` (1.4 to 2.0 ms, the script's side of drawing). A unit is the time of a fixed loop of arithmetic run before each frame, 16 to 19 ms here.

**What repeats and what does not.** Four runs of these sources:

- Draw calls, triangles, strands and blades: the same in all four, to the last triangle. (#58's version, with fewer frames, differed by a strand or two of hair at the gallop between runs.)
- Script time: 2.4 to 3.4 ms in a scene, and 0.15 to 0.19 units. With every frame drawn it was 2.8 to 5.0 ms and 0.16 to 0.30 units over five runs: a drawn frame makes the script wait on the drawing now and then, most in `composer.render` (2.0 to 2.5 ms then). Taking the calibration once a page instead of before every frame was worse again: it swung between 13.7 and 23.3 ms.
- Frame time in software: by up to a third from run to run (`low`, gallop: 533 to 726 ms; `high`, gallop: 1,339 to 1,649 ms), as the head of "Measurements" warns. It is printed and not limited.

**The limits** (`LIMITS` in the tool) follow from that:

| Quality | Draw calls | Triangles | Script, units |
|---|---|---|---|
| low | 92 | 1,110,000 | 0.32 |
| medium | 104 | 1,900,000 | 0.32 |
| high | 117 | 2,550,000 | 0.32 |

Draw calls and triangles have about a tenth of room over the table above, so that a change which adds to the scene has to raise the limit on purpose, with its measurement here. The script's limit is twice what the table records (it was 0.4 while every frame was drawn): it catches a loop that doubles the script's work, not a tenth more. CI's machines gave 0.17 to 0.19 units with every frame drawn, against 0.16 to 0.21 here in the same version, so the unit carries over. With the dry frames (the pull request of `agents-merge-rule` at 24340f1) the check takes 2 min 45 s there, the counts are the table's, the script takes 2.9 to 3.2 ms, 0.14 to 0.16 units at a calibration of 20.6 ms, and a drawn frame 2.5 to 5.3 s.

**What has been added since.** The hare (2027-01-02, `jackrabbit`): one draw call and 1,680 triangles while it is in view, and no program of its own, so 87 draw calls where the horse stands at `low`, 97 at `medium` and 109 at `high`; the check's gallop does not have it in view and is unchanged. `low` has 4 draw calls of room under its limit of 92. The limits stand. The cottonwoods (2027-01-01, `cottonwoods`): one draw call, 640 triangles and one program in every scene, so 86 and 88 draw calls at `low`, 96 and 98 at `medium`, 108 and 110 at `high`, and 36 programs; `low` has 4 draw calls of room under its limit of 92, `medium` 6 under 104 and `high` 7 under 117. The limits stand. The small birds (2027-01-01, `small-birds`): one draw call, 256 triangles and one program in every scene, so 85 and 87 draw calls at `low`, 95 and 97 at `medium`, 107 and 109 at `high`, and 35 programs; `low` has 5 draw calls of room under its limit of 92. Their points are written in script every frame, some 770 of them; script time against `main` averaged 1.03 over three runs. The limits stand. The bison (2026-12-31, `bison-herd`): one draw call, 3,520 triangles and one program in every scene, so 84 and 86 draw calls at `low`, 94 and 96 at `medium`, 106 and 108 at `high`, and 34 programs; `low` has 6 draw calls of room under its limit of 92. The limits stand. The buttes (2026-12-31, `roosevelt-place`): the hills' ring has 200 by 40 cells where it had 160 by 24, which is 14,754 triangles more in every scene (1,009,789 and 1,023,144 at `low`, 1,720,405 and 1,749,470 at `medium`, 2,311,363 and 2,336,968 at `high`), no draw call and no program; the limits stand. The eagle (2026-12-31, `soaring-eagle`): one draw call, 26 triangles and one program in every scene, so 83 and 85 draw calls at `low`, 93 and 95 at `medium`, 105 and 107 at `high`, and 33 programs. The limits stand: they have 7, 9 and 10 draw calls of room left.

**Two builds side by side** (`--against <other build>`): the builds take turns scene by scene, so that both meet the same machine, and the tool prints this build over the other. The first use was the three pull requests #55 to #57 against `main` at 72e0e65 before they were merged: draw calls and triangles in a ratio of 1.00 in all six scenes; frame time in software 1.10, 0.92, 1.02, 0.88, 1.01 and 0.93; script time 3.9 to 5.0 ms against 3.4 to 4.9 ms. Within it `hair.update` averaged 1.45 ms against 1.25 ms over the twelve scenes of two such runs, 0.2 ms more, with single scenes between 0.35 ms less and 0.56 ms more: the tail's bundle depth costs something of that order, and one scene cannot show it.

**What it cannot say.** Nothing here is a graphics card's frame time: neither this container nor CI has one. Triangles and draw calls bound a card's work from one side only; the pixels a shader fills and what it costs for each are seen only in the software frame time, loosely. The frame times of real devices come from the page's overlay (the F key) and belong under "Unverified without a real GPU or real devices" until someone records them.

### What is already good (keep)

- **Shadows.**
  - The ±4 m box gives 3.9 mm per texel at 2048 and 1.95 mm at 4096. Radius 3 makes a penumbra about 6 texels across: ≈ 23 mm at `low` and ≈ 12 mm at medium and high.
  - The sun subtends about 0.53°, so its penumbra is ≈ 0.0093 × the occluder–receiver distance: ≈ 12–14 mm for the belly 1.3–1.5 m above the ground. The current shadow is therefore physically about right at medium and high.
  - **CSM**: three's CSM (`examples/jsm/csm/CSM.js`) exists but only helps when many casters spread across a large view. Here the only casters are horse and hair, so it is not needed.
  - **PCSS**: it would only add contact hardening at the hooves, at roughly 2–3× the shadow-lookup cost. Not worth it; see P10 for a cheap tweak.
- **Anti-aliasing.**
  - The current approach is right for thin geometry: MSAA 4× on the half-float target, alpha-to-coverage on grass, hair and fins, and pixel-coverage widening (`Hair.js:326-336`, `World.js:439-441`).
  - SMAA and FXAA work on the resolved image and cannot rebuild sub-pixel strands.
  - three's `TAARenderPass` only accumulates jitter while the camera and scene are static; it has no reprojection, so it is useless for a galloping horse.
  - TRAA and TAAU exist only as TSL display nodes for WebGPURenderer.
  - Screen-space AO passes conflict with this set-up too (next point).
- **No screen-space AO.**
  - `GTAOPass`, `SAOPass` and `SSAOPass` render normals through `scene.overrideMaterial`. That replaces the vertex-shader-built grass and hair geometry, giving wrong or missing occluders. `GTAOPass.setGBuffer()` could take a custom G-buffer, but that means an extra pass over 1.3–2.9 M triangles.
  - N8AO's README says "hardware antialiasing does NOT work with ambient occlusion" and recommends SMAA ([N8AO](https://github.com/N8python/n8ao), fetched), which conflicts with MSAA plus alpha-to-coverage.
  - The horse's self-AO is already baked from the SDF, which is better quality than SSAO for a single creature. What is missing is the horse's occlusion of the ground (P6).
- **Sky and atmosphere.**
  - Preetham plus built-in clouds, `FogExp2` and the height haze cover the brief at almost no cost.
  - Physically based options are heavy here:
    - [takram three-geospatial atmosphere](https://github.com/takram-design-engineering/three-geospatial/tree/main/packages/atmosphere) (fetched): Bruneton precomputed LUTs, built for an ECEF/globe frame, and its effects need pmndrs `postprocessing`, which is a different composer from three's `EffectComposer`.
    - Hillaire's sky-view and aerial-perspective LUTs ([sebh/UnrealEngineSkyAtmosphere](https://github.com/sebh/UnrealEngineSkyAtmosphere), fetched, MIT) would be the right model if a physical sky is wanted. That is optional (P13).
- **PMREM** is regenerated only on time-of-day change (`World.js:281-282`), not per frame. There is a small issue with slider drags (P11).
- **Main thread**: about 1 ms of simulation per frame (Measurement 6). Moving rendering to a worker with OffscreenCanvas would add message plumbing for the HUD, lil-gui, input and audio and save almost nothing. Not recommended. (Safari 17+ supports WebGL in OffscreenCanvas per [web.dev](https://web.dev/articles/offscreen-canvas) (search summary).)
- **Draw calls** (44) are low; batching is not needed.

### Proposals (ranked)

Impact is the expected effect for users. Effort: S < 1 day, M a few days, L a week or more. For phone risk, "low" refers to the `low` quality preset.

#### P1. Ship a precomputed, quantised bake for each quality

- **Status: done** in `precomputed-bake` (`tools/bake.mjs`, `src/horse/bakefile.js`, `horse.worker.js`). Differences from the proposal and results:
  - **Our own codec, not meshopt**, so no WebAssembly and no `'wasm-unsafe-eval'` in the CSP. Every channel is quantised to 16 bits over its own range, each vertex is predicted from the mean of its already written neighbours (bytes split into low and high planes), triangles are coded against a 32-vertex FIFO, and the file is gzipped (level 9) and inflated with `DecompressionStream` in the worker. Files are **1.43 / 2.32 / 2.99 MiB** (low / medium / high), about 40 % larger than the meshopt estimate above, but with 16 bits for mats, vein and AO there is no banding to check. Worst errors: positions 19 µm, normals 0.06°; indices, skin indices and muscle groups exact. `tools/bake.mjs` decodes each file again and fails the build past its limits.
  - The build bakes in Node before `vite build` (about 20 s, one worker thread per quality) into `public/bake/<sculpt key>-<format>.bin` (format 2 since `cor-skinning` added the centres of rotation). The file is used only when the key matches, so a local sculpt change bakes as before. The decoded mesh is not written to IndexedDB: the file is in the HTTP cache, and decoding takes about 0.2 s.
  - `sculptKey` now rounds numbers to 9 digits: `Math.pow` in the eyelid radii differs in the last bit between Node and Chromium, and without rounding the page asked for a file Node never baked. Firefox and Safari are unchecked; a mismatch only means they bake.
  - Verified (software WebGL, 4 cores, `?still`, 640×360, fresh profile, server on the same machine, 2 rounds): cold first frame **4.1–4.5 s from the file against 10.7–10.9 s baking at `low`, 5.0–5.2 s against 17.0–17.1 s at `high`**. Add the download on a real link (about 1.2–2.5 s at 10 Mbit/s). `preview.html?nohair` from the file against a bake in the same page: mean pixel difference 0.01–0.18 of 255 across six views, scattered single pixels only. The smoke test now requires the computer pass to load the file, the phone pass (`?bakefile=0`) to bake and its reload to hit the cache.
  - JS per visit with the file is about 224.6 kB gzip (main + worker); the bake, anatomy and cache code (about 17 kB) loads only when the worker bakes.
  - **Corrections, 2026-12-26**, where later changes or a closer look overtook the lines above:
    - The file's format is 3, and a channel has 8 to 16 bits, not 16 throughout (`src/horse/bakefile.js`, "Precision" and `FORMAT`). The files are 1.58 / 2.55 / 3.29 MiB.
    - Only `bake.js` waits for the worker's bake (7.8 kB gzip). The sculpt (`anatomy.js`) and `cache.js` are in the main bundle as well: `coat.js` imports `NOSTRIL` from `anatomy.js`, and `Horse.js` imports `sculptKey` from `cache.js`, which hashes the whole sculpt. The worker's own copy of the sculpt is a chunk of 9.0 kB gzip, so the page carries about that much a second time for one hash and the frame of a nostril ([IMPROVEMENTS](../IMPROVEMENTS.md), "Found while the source was restyled").
  - **2026-12-30, `sculpt-out-of-page`: the sculpt is out of the page's script.** `src/horse/sculpt.const.js` works out a name for the sculpt (the hash that `sculptKey` made, without the cell size) and takes the nostril's frame; the build runs that module in Node and gives the page both as literals (`constModules` in `vite.config.js`). The key of a mesh is the name and the cell size, `affd09788405c8c-0.012` for `low` today, so the files are `bake/<sculpt>-<cell>-<format>.bin`. Results:
    - JavaScript 253.2 kB to 245.1 kB gzip (`tools/size-check.mjs`): the page's own script 232.7 to 225.2 kB, and what the worker loads only to bake 18.1 to 17.4 kB (the sculpt is inside the bake's chunk now, 16.4 kB, with `cache.js` 1.0 kB beside it). A visit that finds its file no longer builds the sculpt's 221 nodes on the main thread at load, nor hashes them (about 20 ms and 4 ms in Node, cold; not timed in a browser).
    - The built page does not work the name out in the browser any more, so a browser whose arithmetic differs from Node's cannot ask for a file that Node never baked: the doubt about Firefox and Safari above is gone for the built page. The dev server's page still works it out, and Chromium there gives Node's name and the same nostril frame to the last digit.
    - The three baked files are the same bytes as before under their new names. The build stops when `anatomy.js`, `sdf.js` or `bake.js` is in the page's script (`sculptStaysOut`), and when a `.const.js` module exports something JSON does not carry whole.
- **Impact: High** (first visit). **Effort: M.** **Risk: Low–Medium.**
- **Now**
  - Every first visit, and every quality switch (the cache holds one entry), bakes in a single worker: `src/horse/Horse.js:12-42`, `src/horse/cache.js`.
  - The bake span measured 7.3 / 10.1 / 12.8 s in the browser and 6.2 / 9.2 / 11.7 s in Node. On a phone it is likely 2–4× longer (estimate).
- **Proposal**
  - A Node build step runs the unchanged `bakeHorse()` (it already runs in Node; Measurement 2) for each quality. It writes `bake-<sculptKey>-<quality>.bin` with 36 B/vertex quantised attributes, meshopt-encoded.
  - `loadHorseMesh` first `fetch()`es the file for the current `sculptKey`. It decodes with three's bundled `meshopt_decoder.module.js` (7.5 KiB gzip), de-quantises into the existing Float32 layout so no shader changes are needed, and then uses the IndexedDB cache as now.
  - If the key does not match, for example while developing a sculpt change, it falls back to the worker bake.
  - Measured wire size is **1.0 MiB gzip at `low` and 2.1 MiB at `high`**, or 1.2 / 2.6 MiB if GitHub Pages does not gzip `.bin`. That is about 1 s on a 10 Mbit/s mobile link, against a 6–13 s bake.
- **Where**
  - New `scripts/bake.mjs`, run from the build or the deploy workflow; generated files go in `public/bake/`.
  - `Horse.js:12-42`; `cache.js`, which could also store the compact format.
- **Phone risk**
  - Mostly positive: the biggest gain is on slow CPUs.
  - Risks:
    - de-quantising 89k vertices costs some main-thread milliseconds; it can stay in the worker;
    - deploy size grows by about 4.5 MiB for three qualities;
    - visible banding if mats, vein or AO lose too much at 8 bits; use u16 for those if needed, at +4–8 B/vertex.
- **Verify**
  - Run `tests/smoke.mjs`, then `load.mjs` (cold first frame should be about 4 s here instead of 11.6–17 s).
  - Compare the `?still` screenshot of the decoded mesh against the baked one pixel by pixel.
  - Check `curl -sI --compressed` on the deployed `.bin` for `content-encoding`.
- **Sources**
  - [meshoptimizer](https://github.com/zeux/meshoptimizer) (fetched): "typically around 2-4x" vertex compression after quantisation, 3–6 GB/s native decode, index codec about 1–1.2 B per triangle.

#### P2. Hair LOD by screen size, plus a thinner shadow-only hair

- **Status: done** in `startup-hair-lod` (`lodRange`, `Hair.lod`, `makeMesh` in `src/horse/Hair.js`). Two changes from the proposal:
  - The LOD widens the strands it keeps and leaves their coverage alone, instead of boosting `vHairCover`. Overlapping strands of one alpha share one alpha-to-coverage mask, so a higher alpha read as denser, more solid hair in the 12 m captures; widening keeps the expected cover. A strand fading out narrows to a pixel, then fades.
  - The shadow hair is not a second mesh on a layer: `onBeforeShadow`/`onAfterShadow` set the same geometry's draw range to 35 % of the strands and the depth material's `uLod` widens them. No layer changes on the horse or the shadow camera.
  - Results (software WebGL, 1280×720):

    | Quality | Strands drawn: close-up / default / 12 m / 20 m | Shadow hair triangles | Frame triangles, default view |
    | --- | --- | --- | --- |
    | low | 10,100 / 8,005 / 4,794 / 2,919 of 10,100 | 308,800 → 112,468 | 1,309,299 → 1,048,561 (−20 %) |
    | medium | 16,160 / 12,709 / 7,631 / 4,651 of 16,160 | 494,080 → 179,914 | 2,293,167 → 1,872,303 (−18 %) |
    | high | 20,200 / 15,882 / 9,533 / 5,811 of 20,200 | 617,600 → 224,810 | 3,077,561 → 2,551,239 (−17 %) |

  - Frame time in software WebGL is noisy between page loads (the frame without hair varied by up to 14 %): on `low` −12 to −14 % at the default view, 12 m and 20 m; on medium and high −13 to −26 % at 12 m and within noise at the default view. GPU timing is still to do.
  - Captures with and without the LOD look the same at every quality and distance: 207–741 of 921,600 pixels differ by more than 10. The hair shadows from four sides differ by at most 77 pixels.
- **Impact: High** on GPU-bound devices. **Effort: S–M.** **Risk: Low.**
- **Now**
  - Every strand is drawn in the colour pass and again into the shadow map (`Hair.js:431-438`, `castShadow = true`, `frustumCulled = false`).
  - That is 617,600 triangles at `low`, 49 % of the frame, and the hair is the part whose removal cut frame cost the most (−30 to −41 %, relative).
- **Proposal**
  - **(a) Distance LOD.** Strands are assigned to guides at random (`Hair.js:225-226`), so the first *k* strands are a uniform subset. Each frame, call `geometry.setDrawRange(0, k·(N−1)·6)`, with *k* from the horse's projected height. `pixelK` is already computed at `Hair.js:701`.
    - Pass `count/k` to the shader to boost `vHairCover`; the existing coverage code at `:331-335` already handles one-pixel-wide strands.
    - In cinematic shots where the horse is about 1/3 of the screen, *k* could drop to 30–50 %.
  - **(b) Shadow hair.** Make a second `Mesh` per hair group that shares the same attributes, has its own `BufferGeometry` with a drawRange of about 1/3 and a width boost, and has `castShadow` only. Put it on layer 1 and set `sun.shadow.camera.layers` to layer 1 (r187 uses the shadow camera's layers when any non-zero layer is set: `node_modules/three/src/renderers/webgl/WebGLShadowMap.js:293`). Also enable layer 1 on the horse body, and keep the full hair on layer 0 only. Expected saving at `low` is about 200k of the 486k shadow-pass triangles.
- **Where**: `src/horse/Hair.js` (`makeMesh` at `:411-444`, `update` at `:700`); `src/world/World.js:191-204` for the layers.
- **Phone risk**: low. Fewer strands can make the mane look sparse up close, so keep *k* = 100 % above some screen height. The shadow hair's softer edge is hidden by PCF anyway.
- **Verify**
  - `breakdown.mjs` triangle counts.
  - Close-up and cinematic `?still&cam=cinematic&shot=N` screenshots before and after.
  - On a phone, the PerfStats panel (`F`): GPU ms comes from the timer query in `src/stats.js:34`.
- **Sources**: alpha-to-coverage and hashed-alpha references are already in `RESOURCES.md`.

#### P3. Overlap startup work: IndexedDB, speculative worker, async shader compile, worker-side cache write

- **Status: done** in `startup-hair-lod` (`src/horse/cache.js`, `horse.worker.js`, `loadHorseMesh` in `Horse.js`, `compileScene` in `src/main.js`). The worker starts at once unless a `localStorage` hint lists the key, rather than always; it writes the cache itself, keeps the 3 most recently used meshes and transfers the buffers after the write. `compileScene` binds `composer.readBuffer` so the programs compiled are the ones the first frame uses (linear output, no tone mapping). Results in software WebGL, 4 cores, 2 rounds: cold first frame 0.4–1.0 s earlier on average, ready → first frame 1.0–1.15 s → 0.35–0.45 s, worker start 1.3–1.6 s → 90 ms, IndexedDB open 210–340 → 75–95 ms; warm loads unchanged within noise, since SwiftShader has no `KHR_parallel_shader_compile`. `main` re-baked on 2 of 6 warm loads; the branch on none.
- **Impact: Medium–High** (warm and cold start). **Effort: S.** **Risk: Low.**
- **Now**
  - IndexedDB is first opened only after `new World` (`main.js:73` → `:144` → `cache.js:32-40`).
  - Here, opening it took 2.0–2.7 s with an idle main thread, cold and warm. The worker starts only after a cache miss.
  - The first frame spends ≈ 1 s compiling about 30 programs synchronously.
  - `cachePut` slices 11–26 MiB on the main thread.
  - The cache keeps one entry, so a GUI quality switch (`main.js:464-469`) always re-bakes.
- **Proposal**
  - (a) Call `cacheGet(key)` as the very first statement of `main.js`, before any `three` work, and await it later. Reuse one memoised `IDBDatabase`.
  - (b) On a cold start, start the worker straight away, in parallel with the lookup. Terminate it if the cache hits.
  - (c) While waiting, call `await renderer.compileAsync(scene, camera)` for the World materials (r187 `WebGLRenderer.js:1519`, uses `KHR_parallel_shader_compile`). Do the same for horse and hair right after they are built and before the first `composer.render()`.
  - (d) Let the worker write IndexedDB itself (IndexedDB is available in workers) and transfer the buffers without slicing.
  - (e) Keep up to 2–3 entries, evicting the least recently used.
- **Where**: `src/main.js:60-160`, `src/horse/Horse.js:12-42`, `src/horse/cache.js`, `src/horse/horse.worker.js`.
- **Phone risk**: low. The speculative worker uses a second core for at most the lookup time.
- **Verify**: `load.mjs` timeline. The warm first frame should lose the IndexedDB gap and about 1 s of compile. A Chrome performance trace on a real Android phone is needed to see whether the IndexedDB gap is real there.

#### P4. Adaptive pixel ratio from frame time

- **Status: done** in `hoofbeats-and-resolution` (`src/adaptive.js`, wired in `frame()` in `src/main.js`; `tools/adaptive-check.mjs` in CI). Differences from the proposal and results:
  - Fixed bands rather than ones from the screen's rate: step down below 45 fps, up at 57 or more, judged on the mean of 8 windows of 0.25 s (2 s), with 3 s of grace at start and 0.75 s after each resize. The rAF delta it reads is not clamped; a frame over 2 s (back from a hidden tab) starts it over.
  - Instead of guessing the screen's rate, each step down must raise the frame rate (the newest second before it against the 2 s after it) by 5 %, or it is undone and adapting stops. That covers a 30 fps power-saving cap and a busy main thread, where a lower resolution gains nothing. A step up that proves too slow is undone; the second time, adapting stops at the lower level (the flip-flop hold).
  - Range 0.6–1 × the quality level's pixel ratio; no going above it yet (the 1.25–1.5 on phones at `low` is still open).
  - Software WebGL (960×540, `low`, about 1 frame a second): 1 → 0.9 → 0.8 → 0.7 → 0.6 over 60 s, the canvas and the composer's targets resized together, then 0.6 gained under 5 % and it went back to 0.7 and stopped. No page errors.
  - Not yet seen on a real phone or a 4K laptop (the Verify line below).

- **Impact: High** for weak phones and for 4K or Retina laptops on `high`. **Effort: M.** **Risk: Medium.**
- **Now**
  - The pixel ratio is fixed at start (`main.js:54`, `:79`), and quality is a one-off guess (`support.js` `defaultQuality`). `low` is already at DPR 1.
  - Nothing reacts to a device that is too slow or too fast.
- **Proposal**
  - Use a monitor in the style of drei's `PerformanceMonitor`: average rAF frame time in 250 ms windows, decide after about 10 windows against an upper and lower FPS band, and change the factor in 0.1 steps. After a few flip-flops, stop and hold.
  - Map the factor to `renderer.setPixelRatio` and `composer.setPixelRatio`, between 0.6 × base and base. On phones at `low` with headroom, allow going up to 1.25–1.5.
  - Resize rarely, with ≥ 2 s hysteresis: every change reallocates the 4-sample half-float target and the bloom mip chain.
  - `uPx` and `pixelK` already read `domElement.height` each frame (`World.js:999`, `Hair.js:701`), so the coverage logic adapts by itself.
  - Optionally combine with P2's hair *k* as a second knob.
- **Where**: new small module, for example `src/adaptive.js`, called from `frame()` (`main.js:547-588`), reusing `PerfStats` frame stats (`src/stats.js`).
- **Phone risk**:
  - A resize causes a one-frame hitch.
  - On thermally throttled phones the factor may slide down over minutes, so set a floor.
  - Below DPR 0.75, hair and grass get coarse.
- **Verify**: log the factor changes. Test on a mid-range Android phone and on a 4K laptop. SwiftShader cannot test this meaningfully.
- **Sources**: [drei PerformanceMonitor docs](https://github.com/pmndrs/drei/blob/master/docs/performances/performance-monitor.mdx) (fetched).

#### P5. Grass: chunked outer tile with frustum culling, and a cheaper far blade

- **Status: chunks done** in `grass-uniformity` (`grassChunk`, `placeGrass` and `buildGrass` in `src/world/World.js`); the cheaper far blade is still open. Differences from the proposal and results (details in [grass-popping.md](grass-popping.md#chunked-field-later-grass-uniformity)):
  - The chunks sit on a fixed world grid (4 m squares, 8 m squares drawn as one past 16 m), not on the wrapped base tile, so there are no seams to split.
  - Density falls as 1/d past 8 m, so the field drew about 76k blades and now shows about twice as many in view, reaching 37–44 m on medium instead of 24–31 m.
  - Draw calls rose by 32–48 (one per square). Triangles submitted stayed about the same on medium (−5 to +2 %); `low` has 7–23 % more grass triangles.
  - SwiftShader frame time rose 11–20 %, because the old field dropped off-view blades cheaply at the first vertex test. GPU and phone times are unmeasured.
  - A 3-triangle blade at the 16 m switch would shift blades by 1–1.6 px (a small pop), so it was left for later.
- **Impact: Medium.** **Effort: M.** **Risk: Low–Medium.**
- **Now**
  - One draw of all blades, `frustumCulled = false` (`World.js:603`). The outer tile covers 52 × 52 m around the focus (`:384`), so most of it is behind the camera or off-screen.
  - Every blade runs 9 vertex-shader invocations, which evaluate several noise functions before the collapse at `:491`.
  - Switching near grass off cut 8 / 18 / 26 % of relative frame cost; that is the upper bound for this proposal.
- **Proposal**
  - At build time, sort the outer-tile instances into, for example, 4×4 chunks in base space. Make one `Mesh` per chunk, each with its own instanced attribute slice.
  - Per frame, compute each chunk's wrapped AABB on the CPU with the same `mod` as the shader (`:474`). Split chunks that straddle the seam. Set `visible` from a frustum test.
  - Give chunks entirely beyond about 12 m a 3-triangle blade (rows 0, 0.5 and the tip) instead of 7 triangles.
  - Expected: about 50–65 % fewer outer-tile vertices (estimate; depends on camera). Draw calls go from 44 to about 60.
  - Ghost of Tsushima does LOD and culling per tile in compute ([GDC Vault 1027214](https://gdcvault.com/play/1027214/) and [Advances 2021 slides](https://www.advances.realtimerendering.com/s2021/jpatry_advances2021.pdf), both search summary; host not reachable from here). The chunk approach is the WebGL2 equivalent.
- **Where**: `src/world/World.js:382-607` and `update()` at `:988`.
- **Phone risk**: wrap seams popping, and an LOD switch visible at 12 m; cross-fade by width. The extra draw calls are cheap.
- **Verify**: `breakdown.mjs` triangle counts per camera mode; screenshots while orbiting; check the ragged edge at 18–25 m is unchanged.

#### P6. Analytic contact occlusion of the horse on the ground and grass

- **Status: done** in `contact-occlusion` (`OCC_FN` and `occUniforms` in `src/world/World.js`, `occluders()` in `src/horse/Horse.js`). Differences from the proposal and results:
  - **Spheres for the body, cylinders for the legs.** Three trunk spheres (r 0.3 m, chest, belly and quarters at the rest height of 1.2 m, from the measured underline 0.88–0.97 m and topline 1.55–1.6 m) and one for the head (r 0.13 m) are placed in rest space and carried by their bones. Each leg is an upright cylinder (R 0.055 m) from the sole to the elbow or stifle, which covers the cannon and pastern rather than a dot at the hoof. A sphere above the horizon of a level receiver hides cos(elevation)·(r/l)² of the sky; a cylinder hides asin(R/d)/π of the horizon times the cosine-weighted sky share between the elevations of its ends. Receivers count as level.
  - **Only the ambient term.** `gAO` multiplies the indirect diffuse in `GRASS_LIGHT` and `CANOPY_LIGHT` (ground); far combs and hills keep 1. The haze is not changed.
  - **Range:** every fragment further than 3.5 m (horizontally) from the belly sphere returns at once; the effect fades out from 2.5 to 3.5 m, so there is no edge.
  - **Strength:** the scene's ambient is a 0.25 hemisphere light, about 25 % of the light on open ground at low sun and 6–8 % at noon. The physical sizes give about 17 % less sky under the belly and about 18 % next to a leg (5 % at 30 cm), so the darkening is subtle in sunlight and clearer inside the horse's own shadow. It was kept physical rather than boosted. Measured before and after in one session (high, cinematic shots, standing and gallop, sun 0.045 and 0.5): the hoof close-up drops 2–5 luminance levels on average (p99 up to 17), wide shots 0.1–0.65.
  - **Cost:** in SwiftShader, real occluders against occluders parked out of range (so every fragment takes the early-out) differ by −0.5 % to +2 %, inside the ±5 % noise. No separate `low` variant: 4 spheres and 4 cylinders behind a 3.5 m early-out is already the cheaper option the phone-risk note suggests. GPU ms on a real phone is still unmeasured.
- **Impact: Medium** (visual: grounding, "floating hooves"). **Effort: S–M.** **Risk: Low.**
- **Now**
  - The horse has baked self-AO (`bake.js:161-189`).
  - The ground and grass get only the directional shadow (`World.js:373`, `:604`) and the hemisphere and environment light. At a low sun, the shadow falls far from the hooves, so nothing darkens the ground right under them.
- **Proposal**
  - Each frame, upload about 8 spheres or capsules from the bone matrices as a `uniform vec4[8]`: belly, chest, quarters and 4 hooves or fetlocks.
  - In the ground and grass fragment shaders, multiply the *ambient* terms (hemisphere, env, the haze's sky part) by the product of the analytic sphere occlusions. Use Íñigo Quílez's closed form ([sphere AO](https://iquilezles.org/articles/sphereao), search summary; host not reachable from here). A capsule version is in McGuire's [AO Volumes](https://research.nvidia.com/sites/default/files/pubs/2010-06_Ambient-Occlusion-Volumes/McGuire10AOV.pdf) (search summary).
  - Cost is about 8 short evaluations per ground or grass fragment. It works with MSAA and alpha-to-coverage, needs no extra pass, and also covers the horse's occlusion of grass blades that the shadow does not cover.
- **Where**: `src/world/World.js` ground (`:290-375`) and grass (`:441-600`) shader patches; bone positions from `src/horse/Horse.js`.
- **Phone risk**: fragment cost on grass, which has heavy overdraw. Restrict it to fragments within about 2 m of the horse, or use 4 spheres at `low`.
- **Verify**: `?still&gait=0` (standing) and gallop screenshots at low sun and noon; GPU ms on a phone via PerfStats.

#### P7. Faster bake: multiple workers and cheaper per-vertex passes

- **Impact: Medium**, or High if P1 is not done. **Effort: M–L.** **Risk: Low.**
- **Now**
  - Single worker. Field evaluation is about 58 % of the bake, `smoothAttr` 14 %, and veins 5 % (Measurement 2).
  - Per vertex, AO, curvature and gradient cost about 19 full field evaluations (`bake.js:161-189`).
  - `smoothAttr` runs 14 iterations over all 41 bone weights.
  - `bakeVeins` is brute force over all segments for every vertex (`bake.js:256-322`).
- **Proposal**
  - (a) Split `polygonize` by z-slab, and split the per-vertex attribute loops by vertex range, across `min(hardwareConcurrency − 1, 4)` workers using transferables. The parts are independent apart from the stitch.
  - (b) Sample the AO and curvature taps from a cached grid, trilinearly, where the step is ≥ 1 cell.
  - (c) Make `smoothAttr` on weights sparse (top-8 bones per vertex).
  - (d) Add a uniform grid for the vein segments.
  - Expected 2–3× on 4 cores (estimate).
- **Where**: `src/horse/bake.js`, `src/horse/mesher.js`, `src/horse/horse.worker.js`, `src/horse/Horse.js` (worker pool).
- **Phone risk**: big.LITTLE cores, and thermal limits. Cap the worker count.
- **Verify**: `bake-time.mjs` for timing. Check the output is byte-identical or within tolerance against the single-thread bake: compare arrays, and diff `?still` screenshots.

#### P8. Render the prairie behind the loader

- **Impact: Medium** (perceived wait). **Effort: S–M.** **Risk: Low–Medium.**
- **Now**: an opaque `#loader` with a progress bar covers 7–13 s of bake (`index.html`, `main.js:136-157`), although the World already exists (`main.js:73`).
- **Proposal**
  - Run a light render loop of the World alone (sky, grass in the wind, slow camera drift) at about 15 fps behind a semi-transparent loader.
  - It also compiles the World's programs early (pairs with P3c).
  - Stop it before building the horse.
- **Where**: `src/main.js` loading section, `index.html` and CSS.
- **Phone risk**: the render competes with the bake worker for power and thermal budget, so the bake may slow down. Measure it, and at `low` render only a few frames or a still.
- **Verify**: `load.mjs` bake span with and without (it must not grow more than about 10 %); watch the result on a phone.

#### P9. Tone-mapping A/B switch (ACES, AgX, Neutral)

- **Impact: Low–Medium** (colour fidelity of the coats). **Effort: S.** **Risk: Low.**
- **Now**
  - `ACESFilmicToneMapping` at exposure 0.62 (`main.js:56-57`), with the bloom threshold and cap tied to the exposure (`:121-128`).
  - r187 ACES multiplies by `exposure / 0.6` (`node_modules/three/src/renderers/shaders/ShaderChunk/tonemapping_pars_fragment.glsl.js:62`); AgX and Neutral multiply by `exposure` (`:135` and the Neutral function).
- **Proposal**
  - Add `?tonemap=aces|agx|neutral`.
  - For AgX and Neutral, multiply `LOOK.exposure`, `LOOK.bloomThreshold` and `LOOK.bloomCap` by 1/0.6. That keeps the same scene-referred brightness and bloom onset, and `uKey` is unchanged.
  - What to expect:
    - **Neutral** keeps the base colour almost unchanged up to about 0.8 and avoids hue shifts. Chestnut and bay coats stay red-brown instead of drifting toward orange or yellow in the highlights ([Khronos PBR Neutral](https://github.com/KhronosGroup/ToneMapping/tree/main/PBR_Neutral), fetched).
    - **AgX** handles very bright sunsets more gracefully but desaturates.
  - Decide by eye across times of day and coats, then make the default one line.
- **Where**: `src/main.js:56-57`, `:121`.
- **Phone risk**: none (same cost).
- **Verify**: a screenshot grid of 3 tone maps × 3 times of day × 3 coats with `?still`.
- **Sources**: three.js forum "tone mapping overview" thread `discourse.threejs.org/t/tone-mapping-overview/75204` (search summary).

#### P10. Shadow fine-tuning: radius at `low`, and possibly a tighter box

- **Impact: Low.** **Effort: S.** **Risk: Low.**
- **Now**: `radius 3` at every quality (`World.js:203`). With the 2048 map at `low` that is a ≈ 23 mm penumbra, about twice the physical one. The ±4 m box (`:195-198`) is about 1.6× the horse's length.
- **Proposal**
  - Use `radius` 1.5–2 at `low` (same cost).
  - Optionally fit the box to the horse's light-space bounds each frame (bone positions plus the tail tip, plus a margin). That would give roughly 1.5–2× finer texels at the same map size, and could let `medium` use 2048.
- **Phone risk**: if the fit is too tight, the head or tail gets clipped at gallop. Test all gaits.
- **Verify**: hoof-contact close-up screenshots; `?shadow` debug if added.

#### P11. Coalesce PMREM rebuilds while the time-of-day slider is dragged

- **Impact: Low.** **Effort: S.** **Risk: Low.**
- **Now**: every `onChange` step of the slider (`main.js:454-457`) calls `setTimeOfDay` → `pmrem.fromScene` (`World.js:281-282`). That renders a cube and blurs it on every step.
- **Proposal**: set a dirty flag and rebuild at most once per animation frame, or on `onFinishChange`. Light and fog updates stay immediate.
- **Verify**: a performance trace while dragging on a phone.

#### P12. Bundle and caching hygiene

- **Impact: Low.** **Effort: S** (lazy lil-gui) to **M** (service worker). **Risk: Low.**
- **Now**: 223 KiB gzip loaded; lil-gui imported statically (`main.js:10`) and built unconditionally (`:415`); no service worker; GitHub Pages gives `max-age=600` on hashed files.
- **Proposal**
  - (a) Load lil-gui with `import('lil-gui')` after the first frame. It saves 7.7 KiB gzip (≈ 3.7 %) on the critical path; the GUI appears about 1 frame later.
  - (b) Optionally add a tiny service worker that serves `assets/*` (hashed) and the P1 bake files cache-first. Repeat visits then need no 304s, and the app works offline.
  - Brotli is not available on GitHub Pages (measured), so nothing can be gained there.
- **Verify**: `npm run build` chunk list; Lighthouse or WebPageTest on the deployed URL.

#### P13. Optional: Hillaire sky-view LUT instead of Preetham

- **Impact: Low** (sunset accuracy, aerial perspective of the hills). **Effort: M.** **Risk: Medium.**
- **Now**: Preetham `Sky` with clouds (`World.js:173-188`), plus `FogExp2` and height haze.
- **Proposal**
  - Only if a physically based sky is a goal. Compute a small sky-view LUT (for example 192×108) and an aerial-perspective LUT when the time of day changes. Sample them in the sky and in the haze and fog of the ground, grass and hills.
  - Keep the cloud layer, and feed the same LUT to the PMREM env scene.
- **Phone risk**: LUT generation cost on a time-of-day change; precision on half-float targets.
- **Verify**: a screenshot sequence across the day against the current sky.
- **Sources**: [sebh/UnrealEngineSkyAtmosphere](https://github.com/sebh/UnrealEngineSkyAtmosphere) (fetched).

### Verdict: WebGPURenderer + TSL

**Not now. Stay on WebGLRenderer through 2026. Re-evaluate in the second half of 2027.**

The reasons:

1. **Support still needs a full WebGL2 fallback.** Per the [gpuweb Implementation Status wiki](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status) (fetched; last edited Oct 2026):
   - **Shipping:**
     - Chrome: Windows, macOS and ChromeOS since 113; Android 12+ since 121 (ARM, Qualcomm, Intel GPUs); Imagination on Android 16+ since 139. Samsung Xclipse is still "TBD". Linux: Intel Gen12+ since 144, NVIDIA on Wayland since 147; other configurations behind a flag.
     - Safari 26: macOS, iOS, iPadOS and visionOS.
     - Firefox: Windows since 141; macOS on Apple Silicon since 145/147.
   - **Not shipping:**
     - Firefox on Android (behind a flag);
     - Firefox on Linux and on Intel Macs (Nightly only);
     - Windows on ARM in Chrome (behind a flag).
   - So every feature must also run on WebGPURenderer's WebGL2 backend. There:
     - compute is emulated with transform feedback (`WebGLBackend.js:928-992` in three dev);
     - storage textures are missing;
     - behaviour differs from the WebGPU path in places.
2. **Cost.** All custom shading is `onBeforeCompile` string patching of built-in materials: coat, grass, far combs, fins, hair and its depth material, ground, haze and sky gain. None of that runs in WebGPURenderer.
   - Every material would have to be rewritten as a TSL node material.
   - The post chain (capped high-pass bloom, grade, output) would have to be rebuilt with TSL `PostProcessing` (`BloomNode` and others).
   - That is an **L+ (several weeks)** rewrite with visual regressions to chase.
3. **Bundle.** It adds about 111 KiB gzip (+61 % for three), measured above.
4. **Gains are small for this app's bottlenecks.**
   - Startup is CPU bake time. WebGPU would only help with a GPU port of the SDF mesher, and that would still need the CPU path as a fallback; P1 gives the same win to everyone.
   - The per-frame cost is hair and grass vertices. P2 and P5 get most of the compute-culling and LOD benefit within WebGL2.
   - The attractive TSL nodes (GTAO, TRAA/TAAU, SSS shadows) mostly rely on MRT, which the WebGL2 path and `WebGLNodesHandler` do not provide.
5. **Maturity.** three's WebGPU/TSL API still changes between releases. The project pins r187.

**Low-risk way to learn, if wanted**
- r187's `examples/jsm/tsl/WebGLNodesHandler.js` lets TSL node materials run inside the existing WebGLRenderer, one material at a time.
- Its documented limits: no MRT, no VSM, no transmission, no WebGPU post stack, no storage textures, environment and fog must be disposed to update, and instanced geometry cannot be shared.
- Porting the grass material through it would show what TSL costs and buys without touching the renderer.

**Revisit when:**
- Firefox Android and Samsung Xclipse ship WebGPU;
- three's WebGPURenderer is the documented default;
- the app needs something only WebGPU gives, such as a GPU bake or a strand-hair compute simulation.

## Changes

The research itself changed no code. P2 and P3 were done later in `startup-hair-lod` (see their status notes).

## Verification

### What I ran

All runs were on this container: Linux, Xeon 2.1 GHz, no GPU, Chromium headless shell with SwiftShader. The scratch scripts are in `<scratch>/render/`.

- `npm run build`, with sizes per file (Measurement 1). Also two scratch Vite configs: a `manualChunks` split, and a `renderedLength` module report written by a `generateBundle` plugin.
- Minimal app-mode Vite builds of `three` versus `three/webgpu` (+ `three/tsl`) for the size comparison.
- `curl -sI --compressed` against the live GitHub Pages assets: gzip only, `max-age=600`, same hash as the local build.
- `node bake-time.mjs 0.012 0.009 0.0075` and `node --cpu-prof` on the low bake (Measurement 2).
- `node quant.mjs 0.012 0.0075` with `meshoptimizer` from npm, installed in the scratch folder only (Measurement 3).
- `npx vite preview --port 4191 --strictPort --host 127.0.0.1` from `/home/user/horse` (stopped afterwards), then:
  - `load.mjs` for the cold and warm timeline;
  - `idb.mjs` for IndexedDB timing and long tasks;
  - `startprof.mjs` for a CDP CPU profile of the warm start;
  - `breakdown.mjs` for calls, triangles and relative ms with parts switched off;
  - `cpu.mjs` for JavaScript CPU per update.
- Source checks inside `node_modules/three` (0.187.0): tone-mapping chunk, shadow-map chunk and `WebGLShadowMap.js`, `Sky.js` cloud uniforms, the postprocessing passes (GTAO, SAO, SSAO use `overrideMaterial`; TAA only when static), the TSL display nodes, and `WebGLNodesHandler.js` limits.
- A shallow clone of three.js dev at `0.187.0` for the WebGL backend's compute path.

### Unverified without a real GPU or real devices

- **All real frame times.**
  - SwiftShader numbers are CPU rasterisation, noisy (about ±30 %), and only a rough ranking. Its −41 % for hair does not mean −41 % on a phone GPU.
  - The 5–7 s long task after the first frame in headless runs is SwiftShader finishing the GPU work.
- **Whether the 2.0–2.7 s IndexedDB open happens on real browsers or phones.** It may be a headless or fresh-profile artefact. P3 is cheap either way. (After P3 the open took 75–95 ms in the same setup.)
- **Shader compile time on phones.** It was ≈ 1 s on SwiftShader; real Android drivers vary widely. P3's `compileAsync` gains most where the driver compiles in parallel, which SwiftShader does not.
- **The visual effect of the 8-bit quantisation in P1, and whether GitHub Pages gzips `.bin` files.**
- **The GPU frame time of P2, the visual and performance results of P4 and P5, and P6 on a real GPU** (its look and SwiftShader cost are measured in its Status). They need before and after screenshots, plus PerfStats GPU ms on a real phone (Android Chrome) and a laptop.
- **Bake time on phones.** Node on a Xeon gave 6–12 s; a phone CPU is likely 2–4× slower (estimate, not measured).

### Hygiene

- No tracked file changed. The only file written in the repository is this one; `dist/` is gitignored.
- The preview server on port 4191 and all Chromium instances I started were stopped before returning. Other sessions' servers on 4180, 4181 and 5190 were not touched.

## Open questions

1. **Target devices.** Which phones are the floor for `low`? P4 and P5 depend on whether the goal is "runs" or "runs at 60 fps" on, for example, a 3–4-year-old mid-range Android phone.
2. **Bake files in the deploy (P1).** Is it acceptable to ship about 4.5 MiB of generated `.bin` files with the deploy? Should they be generated in CI and not committed? How often does the sculpt still change? Each change invalidates the files, and the worker bake covers the gap.
3. **Tone mapping (P9).** Is a change of look acceptable at all, or is the current ACES grade signed off?
4. **Physical sky (P13).** Is a physically based sky and aerial perspective actually wanted, or is the current stylised Preetham plus haze the intended look?
5. **WebGPU as a learning goal.** If the owner wants WebGPU/TSL for its own sake, would a spike in a separate branch, porting the grass material via `WebGLNodesHandler`, be welcome?
6. **IndexedDB slowness.** Can someone with a real Android phone record a performance trace of a warm load, to confirm whether the IndexedDB open gap is real there?
