# Handover

Working state for the next session. Rules: [`HANDOVER-PROTOCOL.md`](HANDOVER-PROTOCOL.md).
This repository has no separate design doc or roadmap: the design is
`README.md` → "How it works" (README.md:73) plus the "How the motion is
built" table in `docs/MOTION-NOTES.md`; the roadmap is the realism checklist
and "Known gaps" at the end of `docs/MOTION-NOTES.md`.

## Task

continue with improvements

(Picked: suggested PR 5 in `docs/IMPROVEMENTS.md`: overlap the startup work (render P3) and hair level of detail with a thinner shadow-only hair (render P2). Branch `startup-hair-lod`, WIP 0645636 from `main` 6dd6a55, `main` ca74e08 (freeform #29, muscles #30) merged in. Merge only when the owner says "merge it". Owner-only settings O1–O7 are reported, never changed from here; no branch deletion.)

## Plan

0. Baseline on `main` (scratch `render/load.mjs`, `render/breakdown.mjs`). **Done.**
1. P3 startup: one memoised `IDBDatabase` opened before the renderer; the bake worker starts at once unless the `localStorage` hint lists the key; the worker writes the cache itself and keeps the 3 most recently used meshes; `compileScene()` (`renderer.compileAsync` with `composer.readBuffer` bound) while the mesh loads. Check: first frame no later than `main` warm, earlier cold; switching quality and back does not re-bake. **Done** (Verification).
2. P2a hair LOD (`lodRange`, `Hair.lod`): first k strands drawn, k = strand px / `LOD_PX` 0.6, at least `LOD_MIN` 0.25; the kept strands widen by 1/k and keep their coverage; the last `FADE` 4 % (at least 24) narrow to a pixel and fade. `?nohairlod` turns it off; stats show "N strands of M". Check: fewer triangles in wide shots, no visible change. **Done.**
3. P2b shadow hair in the same mesh: `onBeforeShadow`/`onAfterShadow` draw `SHADOW_SHARE` 0.35 of the strands, widened by the depth material's `uLod`. Check: shadow hair triangles down, shadows look the same. **Done.**
4. Docs (README loading, hair LOD, `?nohairlod`; IMPROVEMENTS P2/P3 rows; `docs/research/render-perf.md` status notes), PR. Check: green; merge when the owner says "merge it". **Done: PR #32; the owner said "merge both" (#31 and #32). #31 merged as `main` 8d7c602 and merged in here; merge #32 once this head is green.**

## Established

- **Project:** a procedurally sculpted, rigged and animated horse in three.js/WebGL2, built entirely in code. GPL-3.0-or-later. Live at https://mselin.github.io/horse/ (README.md:1, LICENSE).
- **Pipeline** (README.md:73–197): rig on anatomical landmarks (`src/horse/rig.js`) → SDF sculpt (`anatomy.js`, `sdf.js`) → Surface Nets bake in a worker (`bake.js`, `mesher.js`), head meshed finer and zipped to the body (`stitch.js`; `HEAD_CUT_X` bake.js:17, `HEAD_CELL_SCALE` bake.js:20) → coat shader (`coat.js`) → locomotion (`gaits.js`, `Locomotion.js`) → hair (`Hair.js`) → world (`main.js`).
- **Bake cache:** IndexedDB, keyed by the sculpt; bump `v` (src/horse/cache.js:16, now 7) whenever bake output changes.
- **Gaits:** parameter tables in `src/horse/gaits.js` (canter :84, gallop :132, thresholds :171). Duty falls from `duty` to `dutyFast` across each gait's speed range. Canter/gallop are defined for the right lead; `rockPeak`, `nodPeak`, `rockPivot`, `hindLag`, `headOpen`, `leadReach` drive the asymmetric gaits.
- **Locomotion** (`src/horse/Locomotion.js`): per-leg cycles with catch-up in swing; leads via `role()` :204 (left lead = mirror table), strike-off anchor :283, flying change in a suspension :327, rocking pivot :470, hind follow-through :558, leg IK `solveLeg` :587 (hind hock opens with the stifle in stance).
- **Turn lean** (Locomotion.js, `leanT`): `-atan(v·ω/g)·0.95`; the trunk rolls about the ground, shifted by H·sin θ and lowered by H(1 − cos θ), so the legs lean with it and their abduction stays near zero; positive lean is to the right (root z). Swing heights add the hoof's lateral offset × sin θ on the outside.
- **Speed across a gait's range:** `this.sv = clamp((v − speed[0])/(speed[1] − speed[0]))`. `FAST_KEYS` in gaits.js (`pitchFast`, `nodFast`, `fetlockExtFast`) run from the slow-end key to the fast-end one by `sv`; `blendGait` falls back to the slow key for gaits without one.
- **Speed gate (P5):** `speedGate` is set after the leg loads (per-leg `sin²(πs)`) and multiplies the next frame's speed step: hind load / stride mean when speeding up, fore load when slowing, faded in by `clamp((v − 1)/2)` × `gaitBlend`.
- **Motion maxima are single frames and depend on the start phase.** Compare with a 12-offset harness (median and max) and with 600 fps runs to tell dt artefacts from real reach limits; `npm run test:motion` alone is one phase.
- **Content-Security-Policy** (#25; `vite.config.js` `CSP`, `cspMeta()`): written into `dist/index.html` after `<meta charset>` at build time, with the SHA-256 of each inline script (the error-handler and the `nomodule` script); the dev server has none. `worker-src` needs `blob:` for the module-worker probe (src/support.js:87). `style-src 'self'`: lil-gui is built with `injectStyles: false` (src/main.js:416) and its stylesheet is `@import`ed first in `src/style.css` (lil-gui's `exports` has no CSS entry, hence the `node_modules` path; it must come first because its `.autoPlace` rule has the same specificity as ours). Setting `el.style` from JS is not affected; `setAttribute('style')` and `<style>` would be.
- **lil-gui theme:** `src/style.css` targeted `.lil-gui.root`, but lil-gui 0.21 sets `.lil-root`, so the brown theme had never applied (panel showed lil-gui's default #1f1f1f). Fixed to `.lil-gui.lil-root`.
- **Checks** (README.md:205): CI jobs Site checks (html-validate), Build and browser smoke test (`npm run test:motion`, `npm run build`, `npm run test:smoke`), All checks passed, Publish the horse (Pages, `main` only). Ruleset 27807252 requires both "Build and browser smoke test" and "All checks passed"; admins can bypass it (`bypass_mode: always`), so "no direct push" holds only by practice (docs/research/devops.md "Current state").
- **Smoke screenshots** (#26): `tests/smoke.mjs` writes `smoke-screenshots/*.png` (cleared at start) with `animations: 'disabled'`; CI uploads the directory as the `smoke-screenshots` artifact on every run (`if: always()`, 14 days, `overwrite: true` for re-runs). The `github-pages` artifact is separate. The zip host (`*.blob.core.windows.net`) is not reachable from this environment: read the upload step's log instead.
- **Motion check limits** (tools/motion-check.mjs:14) and plan (:27); it also fails if a left-turn canter is not on the left lead.
- **Gait dropdown** (src/main.js:249, :314): bound to `gaitShown`, which `setGaitIndex` keeps current, with lil-gui `listen()`; it used to be bound to a throwaway `{ gait: 'Standing' }`, so keys, the demo tour and `?gait=` never showed in it. Keys pressed while the panel has focus are ignored by design (src/main.js:258).
- **Measuring tools in the repo:** `npm run gait-timing` (footfalls, duty, airborne share, pitch and head phase, tracking-up); `preview.html` with `?gait=…&speed=…`, `window.__step(dt)`, `?nohair`, `?gp=key:value,…` (README.md:220).
- **Reference footage:** 18 documentary clips + 4 green-screen clips on the `video-snippets` branch, labelled in its `video/README.md`. Third-party material: never merge into `main`; only measurements go into `docs/VIDEO-REFERENCE.md`. The repo is public; the owner was advised to move or delete that branch when done.
- **Working agreement in practice:** open a PR, wait for green, merge (merge commit) when the owner says "merge it". PRs are created with `gh api repos/mselin/horse/pulls` (GraphQL is blocked here) and merged with `gh api -X PUT …/pulls/N/merge -f merge_method=merge -f sha=<head>`. No model names in commits, PRs or code.
- **Mobile and browser support** (#14): `src/support.js` (WebGL 2, module workers, float targets, max texture, touch, phone/tablet, `deviceMemory`), `src/touch.js`, one `ACTIONS` table for keys and buttons (src/main.js). Phones, tablets and ≤4 GB devices start at `low` quality (`grass 36000`).
- **Grass before this task:** single-quad blades `PlaneGeometry(0.022, 0.34, 1, 4)` scattered evenly, two-colour gradient, two-sine wind, plain Lambert; ground a dirt/grass fbm plane; hills pale and fog-whitened. Read as stubble on sand.
- **Research** (sources in `docs/RESOURCES.md` §6; only github.com was fetchable, the rest is from search summaries): Ghost of Tsushima (GDC 2021: curved blades, rounded normals, clumps, edge-on thickening, fewer/wider far blades), GodotGrass, Unity-Grass, al-ro three.js grass (ground coloured like the grass so gaps read as grass; forward scatter `pow(dot(-V,L),n)`), Beer-Lambert sun penetration and gap fraction, the hotspot (opposition) effect, tallgrass prairie palette (bluestem bronze, turkeyfoot heads, silver seed heads).
- **Grass now** (`src/world/World.js` `buildGrass`): clumps (2 % flower clumps, 22 % seeding) of curved 9-vertex blades in two world-anchored wrap tiles, both centred 0.75 × their half-size ahead of the camera (horizontal view direction; on the camera when looking straight down; `update()`). Inner tile `nearTile` 9 m (low 7.5) holds `nearShare` of the blades (medium 0.45, high 0.43, low 0.6) in tight bunches of 4–12; outer tile `farTile` 22 m (low 17) in loose groups of 2–6. Counts: low 36k, medium 76k, high 115k (main.js:40). Every fade goes by distance from the camera (`dcam`): inner thinning past 0.7–1.5 × nearTile, a fade before each tile's wrap edge, 55 % thinning from 9–24 m, ragged end at `uEdge` = 1.45 × farTile (24–31 m on medium). Blades outside the view (1 m margin, view space) and hidden blades exit the vertex shader early. Blades built in the `beginnormal_vertex` replacement (it runs before `begin_vertex`). Normal = face normal tilted by the bend, rounded across the width, blended to up with distance. `GRASS_LIGHT` replaces `lights_lambert_pars_fragment`: wrapped diffuse, back and forward transmission, sheen, sun penetration `exp(-0.35·dens·(1-t)/sinSun)`, hotspot, sky AO at the base. Gusts are a travelling noise shared with the ground.
- **Far combs** (`buildFarGrass`): own tile RC 36 m centred 27 m ahead; take over from `uEdge` to `uReach` 58 m (ragged both ends); dropped where the camera looks down steeply (`cameraPosition.y / dcam` 0.12–0.25), where they showed as flat stars.
- **Grass fade** (`FADE_FN` World.js:45–55, blades :516–530, combs :710–726; `docs/research/grass-popping.md` "Implementation results"): each blade and comb test is now the distance `d` at which it used to switch (`isst` = inverse smoothstep), and its height is × `fadeAt(d, dcam)` (combs × sqrt), a linear fade over `uFade` = 3 m centred on `d`, never starting before the ramp does (`hf`). The wrap fade keeps its 0.06·R band; the comb steep-view test fades over 0.03 in height/distance; the comb patch-density and flower tests stay hard. Render-only uses of `dcam` (width, 1 px minimum, light blend) are unchanged. Before: every test was binary, 6,200 blade pops/s at a trot chase and 17,400 at a gallop in the model, 76–85 % of the popped px from the inner thinning at 6.3–13.5 m.
- **Coverage rule of thumb:** visible cover ∝ density × blade width × height / sin(view elevation). Tight clumps on a sparse lattice read as tufts on sand from above; loose groups and a ground that takes the canopy colour (`gap = exp(-1.1·dens/viewY)`, clump texture from 3 m) read as even cover.
- **Ground and hills now:** ground = thatch streaks along the wind, dirt only in the thinnest patches, close-up straw; it turns into a grass-canopy colour by the view-angle gap fraction and with distance (`gCover`), glows toward the sun like the blades (`CANOPY_LIGHT`). One haze (`HAZE_FRAGMENT`, toward-sun tint, `HAZE_K` 0.55, hills 0.3) on grass, ground and hills, so there is no step where the blades end. `wFbm3` (3 octaves) for the patch noise, which grass and ground must share.
- **Exposure** (#16): the sky's radiance scales about with sunE^1.5, so with a fixed exposure midday sky/ground reached 5.4 and bloom veiled the horse into the sun; exposure now follows the light, bloom is capped.
- **Actions overlay** (`Actions.js`): each frame `update()` fills `o` (neck, neckReach, neckYaw, faceW/face, head, headRoll, pitch about (px, py), neckHold, drop, tail, ears, earsFwd, speedCap, noCock) and per leg `air`/`airT`/`airJ`/`kick`; Locomotion adds them. Signs: + pitch = nose up; + neck raises the head; − tail raises it; + ears back, −0.3 forward; carpus − flexes, hock + flexes, fetlock + extends. Postures (graze, alert) fade over `FALL` and queue the next request; one-offs cannot be interrupted. Kick/rear wait for a square stand (speedCap 0); buck/leap need canter or gallop, arm until the first hind (buck) or fore (leap) lift-off, and below 1.5 m/s turn into kick/rear. Buck pitch starts at the second hind's lift-off (earlier it slid the leading fore); `neckHold` lets the neck base cancel the trunk pitch at once, since the neck springs lag it.
- **Back** (`Locomotion.js` trunk section): `wave(l) = cos(TAU*(psi - duty/2))`; `hindW`/`foreW` = half the left-minus-right waves × `mv`; girdle yaw and roll followers at 7 Hz (lumbar 0.4 and pelvis 0.6 of the hind, thorax all of the fore); flexion twice a stride at walk and trot, once at canter and gallop; `steady` turns neck0–2 back against the thorax yaw. Gait keys `spineYawF/H`, `spineRollF/H`, `muscleGain` are in `NUMERIC_KEYS`. Signs are reasoned (search summaries only).
- **Muscles** (`muscles.js`, `bake.js`, `coat.js`): 8 groups, the `muscle` vec4 attribute = (group + 0.999·mask, gradient); `MUSCLE_LEAD` 0.15, `MUSCLE_RISE` 6 cm; no share on skin > 30 % tail. Shader `uMuscle vec4[4]` (left 0–7, right 8–15), `uBulge` 15 mm, `NORMAL_BULGE` after `beginnormal_vertex`; program key `horse-coat-v4`. `muscleTargets()` sin² windows × `muscleGain·mv`, eased 25/s; `Actions.js` `mHind/mFore/mBack/mNeck` are a floor on both sides. `preview.html?bulge=`.
- **Head-swing measurements** (gallop #11, canter #13): figures and method in `docs/VIDEO-REFERENCE.md`. Only differential measures (head above withers) are camera-independent; footage withers height carries camera motion.
- **Scratch tools** (this session's scratchpad `/tmp/claude-0/-home-user/d50c5ecc-…/scratchpad`, not in the repo): `tools/csil.sh name [gp] [speed]` does the same for the canter (25 frames a stride, contact from the LH stance flags); `tools/strides.py` (same arguments as `headbob.py`) fits the stride sine per stride and over all frames; `tools/gsil.sh name [gp] [speed]` captures our gallop at 25 fps (11 frames a stride, `?nohair`, mirrored) and runs `tools/headbob.py`; `heights.mjs gait speed key=val…` gives skeleton heights by phase; the no-reload Vite server is `vite.nohmr.mjs` on port 5174.
- **History** (`git log --first-parent main`):
  - #1 procedural Thoroughbred (sculpt, rig, gaits, mane/tail, scene)
  - #2 GPL licence
  - #3 flowing motion (sprung trunk, swing retraction, leg-by-leg gait changes)
  - #4 head and face (separate fine head mesh, nostrils, lips, eyes, blinks)
  - #5 footage-measured gaits (canter timing and rocking)
  - #6 slow motion (1–16×), gallop from footage, performance overlay
  - #7 trot tracks up, hind-leg artefact removed
  - #8 hock opens with the stifle in stance; longer walk stride
  - #9 canter rocking about the hindquarters, low neck, hind follow-through, leads and flying changes; gait-timing head-position fix
  - #10 handover docs
  - #11 gallop neck swings as far as in the footage (`nod` 0.45, `nodPeak` 0.6)
  - #12 Gait dropdown follows the gait; smoke test checks it
  - #13 canter head swing re-measured: already matches the footage (docs only)
  - #14 touch controls, browser and device checks, auto low quality on phones
  - #15 prairie grass: clumped curved blades, light through the grass, ground, hills and haze to match
  - #16 exposure follows the light (sky gain, incident-light meter, capped bloom); distant grass (ragged field edge, 1 px blades, canopy ground, cloud shadows, hills with draws and brush, one haze)
  - #17 far grass: comb clumps out to about 55 m, grass and bush fringe on the hill skylines (merge e9dde0c)
  - #18 grass back faces rounded outward; fuller near grass on `low` (merge ebd099e)
  - #19 improvement research (`docs/IMPROVEMENTS.md`, `docs/research/`); #20 grass keyed to the camera (ccf667a); #22 grass-popping research (0ee4ea8); #23 grass grows in and sinks instead of popping (f53445b)
  - #21 CI hardening (bfc7bfa): tested `dist/` deployed by a deploy-only Pages job; its first `main` run 46623984753 deployed on the first try
  - #25 CSP and referrer `<meta>`, lil-gui stylesheet as a file and its theme fixed, `stats.js` without `innerHTML`, `rolldownOptions` (0aea7ea)
  - #28 motion quick wins: turn lean at the physical angle about the ground, gallop pitch with speed, speed steps with the stride, flatter gallop pastern (7fac9de)
  - #26 smoke-test screenshots as a CI artifact

## Changes

- `horse`, `startup-hair-lod`: 0645636 WIP `cache.js` (memoised connection, `used` store, KEEP 3, `cacheWarm`, `cacheReady`, `cachePut`, `cacheLikely`/`cacheHint`, `FIELDS` exported) and `horse.worker.js`; merge of `main` ca74e08; 70a467c loader bakes and looks up the cache side by side; next commit: `src/main.js` (`meshP` early, `compileScene`, `hair.lodOn`, stats), `src/horse/Hair.js` (LOD and shadow LOD), `src/stats.js` (Hair row "N strands of M"), README, IMPROVEMENTS, render-perf.
- `horse`, `freeform-gaits` (side task, owner's request "Freeform mode should also have option to randomly change gait at selected intervals, say from 5s to 1m."): 172441b, PR #31 merged (`main` 8d7c602) and merged into this branch with no conflicts.
- Merged: #30 back and muscles (ca74e08), #29 freeform (30cc18f), #28 motion quick wins (7fac9de), #26 smoke screenshots, #25 CSP (0aea7ea), #21 CI hardening (bfc7bfa), #22 (0ee4ea8), #23 (f53445b).
- `video-snippets` 4903fd2: `video/README.md` labels the 14 `fast-racehorse-doing-laps` clips.
- Shared GLSL in `src/world/World.js`: `FADE_FN`, `GROUND_FN`, `GRASS_LIGHT`, `CANOPY_LIGHT`, `HAZE_PARS`/`HAZE_FRAGMENT`, `CLOUD_FN`, `HILL_COLOR`; `applyExposure()` in `src/main.js` must follow `world.setTimeOfDay`.

## Verification

- Headless Chromium, software WebGL (SwiftShader, no parallel shader compile), 4 cores, 1280×720. Times are relative only.
- P3 A/B, 2 rounds (`p5/load-ab.jsonl`, `render/load-sum.py`), first frame `main` → branch: cold low 9.3/10.2 → 9.5/9.1 s, medium 13.2/14.2 → 12.9/12.5 s, high 16.7/15.5 → 15.8/15.3 s; warm cache hits 2.7–3.0 s on both. Ready → first frame cold 1.0–1.15 s → 0.35–0.45 s. Worker start 1.3–1.6 s → 90 ms; IndexedDB open 210–340 → 75–95 ms. `main` missed its cache on 2 of 6 warm loads, the branch on none.
- Quality switch (`render/load-seq.mjs`, one profile): low → medium → low → medium bakes only on the first visit to each; warm switch first frame 2.8 s (low), 3.2 s (medium). (`render/qswitch.mjs` showed 15 s: an artefact of no `&still` and rAF polling.)
- Hair LOD at low (`render/hairlod.mjs`): full hair 617,600 triangles (colour 308,800, shadow 308,800); with the LOD the shadow is 112,468; default view (d 7.12 m) k 0.82/0.59/0.79, 8,005 of 10,100 strands, frame 1,309,299 → 1,048,561 triangles (−20 %), 2804 vs 3243 ms; 12 m 4,794 strands, 2324 vs 2639 ms; 20 m 2,919 strands, 2122 vs 2419 ms; close-up all strands, same time within noise. Medium (`p5/hairlod-mh.jsonl`): shadow hair 494,080 → 179,914, default view 12,709 of 16,160 strands, frame 2,293,167 → 1,872,303 triangles (−18 %); high: 617,600 → 224,810, 15,882 of 20,200, 3,077,561 → 2,551,239 (−17 %). Frame ms on medium and high: −13 to −26 % at 12 m, within noise at the default view (the no-hair frame varies by up to 14 % between pages).
- Looks: the same by eye at every quality and distance (`tools/abcrop.py`, pixels off by > 10: 207–741 of 921,600); hair shadows from four sides in one page (`render/hairshadow.mjs`) differ by at most 77 pixels.
- `npm run test:motion` passes (walk 0.45/7.2, trot 0.55/7.4, canter 1.19/9.2, gallop 1.72/13.9 cm; freeform unchanged); `npm run test:smoke` passes; `npm run test:size` js 234.6 of 240 kB gzip (`main` 232.8), css 4.5 of 6. After merging `main` 8d7c602: build ok, js 235.1 of 240, test:motion passes both freeform runs (plain unchanged; random gaits 39 changes, 6.2–58.6 s).
- Not verified: GPU and phone frame time and shader compile time; real-browser IndexedDB timing.

## Dead ends

- Hair LOD that boosts `vHairCover` by count/k instead of widening: overlapping strands of one alpha share one alpha-to-coverage mask, so the tail and mane at 12 m read denser and more solid than without the LOD.
- Comparing whole frames across page loads: film grain (`grade uTime`) differs; compare within one page.
- Speed gate without the fade-in from 1–3 m/s: a walk start from a standstill lurches (the loads are near zero before the first stance). A plain strength multiplier (k = 0.6) in place of the fade keeps the lurch and weakens the steps.
- Gallop `bodyDrop` 0.135 with the deeper fetlock: halves the mid-stance reach error but raises the robust gallop median 13.4 → 13.8 cm and the 13.5 m/s max; kept 0.12.
- Tuning from a single `test:motion` run: maxima move by several cm with the start phase; use the robust harness.
- Grass popping: a fade in threshold space (`clamp((r − thin·(1+δ) + δ)/δ)`) is about 1.25 m long where the smoothstep is steepest, so at 30 fps the gallop still pops; a one-sided fade thins the near field. Real-render pop checks need per-instance pixel counts from an ID buffer, not frame differences.
- Grass evenness: tight 4–12 clumps across the field read as tufts on sand from 10–20 m; far combs lit with `GRASS_LIGHT` showed a dark ring; hills' contour benches aliased.
- Refining the whole grid around the head doubled bake time; a separate stitched head mesh replaced it. A carved eyelid crease pitted the surface.
- The green-screen clips are AI-generated: never measure them. Mirror our captures (`ffmpeg -vf hflip`) before `headbob.py`.
- The no-reload Vite server (watching off) keeps serving old modules after an edit: restart it before capturing, or pass the change with `?gp=`. Vite's hot reload kills Playwright captures; capture from a server with `hmr: false`.
- The silhouette "head vs neck" measure swings with the face angle; use the skeleton measure from `npm run gait-timing`.
- "Lower the hip joint": the real cause was the hock being fixed in stance.
- Smoke test phone pass: taps on the running page take 30–40 s in software WebGL; it loads `?still`.
- Journal hosts cannot be fetched from here; papers are cited from search summaries and marked as such.
- Gallop trunk pitch from footage: only `seg03` is side-on; the other gallop clips cannot separate pitch from neck motion.

## Next

Wait for green on the merge commit, then merge PR #32 (the owner said "merge both"). Candidate next tasks: P1 precomputed bake, P6 contact occlusion, P4 adaptive pixel ratio (`docs/IMPROVEMENTS.md`).

## Subagent files

- None open.
