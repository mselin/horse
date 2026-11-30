# Research: rendering and performance

Status: IN PROGRESS (skeleton written after the read-through; measurements next).

## Assignment

Research how RENDERING and PERFORMANCE could be improved. Rendering: shadows (current set-up vs cascaded shadow maps, PCSS/contact shadows under hooves), ambient occlusion (SSAO/GTAO/N8AO, baked AO from the SDF), anti-aliasing (MSAA vs SMAA/FXAA/TAA, and hair/grass aliasing), tone mapping (ACES vs AgX/Neutral in three.js r187) and the existing exposure/bloom set-up, sky and atmosphere (physically based sky, aerial perspective, clouds), and whether moving to three.js WebGPURenderer + TSL (compute for grass/hair, with WebGL2 fallback) is worth it now (browser support end of 2026, three.js maturity, risk). Performance: measure what you can — production bundle size (raw and gzip, per chunk), time to first frame, SDF bake time on first load vs IndexedDB-cached load, draw calls and triangles per quality level — and propose improvements (adaptive resolution / dynamic pixel ratio from frame time, grass LOD, hair LOD, frustum/distance culling, worker/OffscreenCanvas, faster bake, shipping a precomputed bake, code-splitting lil-gui and debug tools, compression, startup UX). For each proposal: what the code does now (file:line), impact (High/Medium/Low), effort (S under a day, M a few days, L a week+), risk (especially phones at `low` quality), where it lands, how to verify. Cite sources with URLs; mark anything you only saw as a search summary (not fetched) as "(search summary)".

## Findings

### Current state (read-through, not yet measured)

- Renderer: `src/main.js:53` WebGLRenderer, `antialias: false`; `:54` pixel ratio `min(devicePixelRatio, Q.dpr)` (low 1, medium 1.5, high 2, table at `:39-43`); `:56-59` ACESFilmic, exposure 0.62, PCFShadowMap.
- Post: `src/main.js:77` half-float MSAA target (`samples: 4`), `:81` UnrealBloomPass, `:85-94` capped high-pass, `:96-115` grade pass, `:116` OutputPass.
- Shadows: `src/world/World.js:191-204` one DirectionalLight, ortho box ±4 m following the horse (`:1005-1006`), map 2048 (low) / 4096.
- Grass: `src/world/World.js:382-607` instanced blades, all instances drawn, hidden ones collapsed in the vertex shader (`:491`), `frustumCulled = false` (`:603`). Far combs `:615-737`.
- Hair: `src/horse/Hair.js:445-448` strand counts (mane 8500, forelock 700, tail 11000 × density), ribbons from a float DataTexture uploaded every frame (`:414`, `:749`), castShadow (`:436`).
- Bake: `src/horse/bake.js:22` bakeHorse in one module worker (`src/horse/horse.worker.js`); cached in IndexedDB (`src/horse/cache.js`, one entry only, `st.clear()` before put).

### Measurements

(pending)

### Proposals

(pending)

## Changes

None, research only.

## Verification

(pending)

## Open questions

(pending)
