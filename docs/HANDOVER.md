# Handover

Working state for the next session. Rules: [`HANDOVER-PROTOCOL.md`](HANDOVER-PROTOCOL.md).
This repository has no separate design doc or roadmap: the design is
`README.md` → "How it works" (README.md:73) plus the "How the motion is
built" table in `docs/MOTION-NOTES.md`; the roadmap is the realism checklist
and "Known gaps" at the end of `docs/MOTION-NOTES.md`.

## Task

continue with improvements

(Picked: suggested PR 8 in `docs/IMPROVEMENTS.md`, first half: centres-of-rotation skinning (look 1, Le & Hodgins 2016) instead of linear blend skinning. Sharp-SDF normals (look 2) and the screenshot baselines are left for later PRs. Branch `cor-skinning` from `main` d3a07ca. Merge only when the owner says "merge it". Owner-only settings are reported, never changed from here; no branch deletion.)

## Plan

1. Bake: a centre of rotation p* per vertex from the final top-4 weights (similarity-weighted mean of surface points, weights clustered for speed); `cor` in the bake result, the file format (bump `FORMAT`) and the cache (`v`). Check: `npm run bake` in limits, bake time reported. **Done:** CoR 0.9 s (low) / 2.1 s (high) of the bake; files 1.52 / 2.45 / 3.15 MiB; `cor` error 1.8e-3 m.
2. Shader: coat material replaces `skinning_vertex`/`skinnormal_vertex` with CoR (blended bone quaternions `uBoneQ`, sign-aligned, about p*); a body `customDepthMaterial` with the same skinning; `?lbs` (main and preview) switches back for A/B. Check: smoke passes, no NaN.
3. Hair roots (`Hair.js` `skinRoots`) skinned the same way, so the mane stays on the crest. Check: roots on the skin in a gallop capture.
4. Verify: distance-to-bone ratio at the elbow and stifle (rest vs pose, LBS vs CoR), captures `legs|hindlegs|rq34|side` at `gallop&t=2.0`/`2.12`, `test:smoke`, `test:motion`, `test:size`. Check: ratio closer to 1, no new artefacts.
5. Docs (README "How it works", IMPROVEMENTS row and PR 8, look.md status, MOTION-NOTES known gap), PR, checks green; merge on "merge it".

## Established

- **Project:** a procedurally sculpted, rigged and animated horse in three.js/WebGL2, built entirely in code. GPL-3.0-or-later. Live at https://mselin.github.io/horse/ (README.md:1, LICENSE).
- **Pipeline** (README.md:73–197): rig on anatomical landmarks (`src/horse/rig.js`) → SDF sculpt (`anatomy.js`, `sdf.js`) → Surface Nets bake in a worker (`bake.js`, `mesher.js`), head meshed finer and zipped to the body (`stitch.js`; `HEAD_CUT_X` bake.js:17, `HEAD_CELL_SCALE` bake.js:20) → coat shader (`coat.js`) → locomotion (`gaits.js`, `Locomotion.js`) → hair (`Hair.js`) → world (`main.js`).
- **Bake cache:** IndexedDB, keyed by the sculpt; bump `v` (src/horse/cache.js:25, 9) whenever bake output changes. `sculptKey` does not cover bake.js's code: `tools/bake.mjs` keeps a sha256 of bake.js, bakefile.js and their imports in `node_modules/.cache/horse-bake.json` and bakes every quality again when it changes.
- **Baked file** (`src/horse/bakefile.js`, format 2, `bake/<key>-2.bin`): header "HBK1", V, T, counts, f64 lo/step per channel; triangles as FIFO-32 codes; channels quantised (u16) and predicted from the integer mean of earlier neighbours, split in low/high byte planes; gzip 9, inflated by `DecompressionStream`. Files 1.52 / 2.45 / 3.15 MiB (low/medium/high; 1.43 / 2.32 / 2.99 before `cor`). Decode about 170 ms (high, Node). Worst errors: positions 1.9e-5 m, normals 1.0e-3, muscle gradient 1.5e-2; indices, skin indices, muscle groups exact.
- **CoR centres** (`centresOfRotation`, bake.js after the top-4 weights): clusters of like weights (1/40 steps), merged per bone pair by their weights on the pair; exp cut at 12σ². 66,616 of 88,740 vertices (low) move, mean offset 0.157 m, max 0.47 m. p* follows the ring of skin around a joint, so it changes between neighbours as fast as the position (median |Δp*|/|Δpos| 0.65 on edges): 12-bit offsets cost 444 KiB on high, 8-bit 163 KiB. An error δ in p* moves the skin by (Σw·R − q)·δ: ≤ 0.29 δ at a 90° bend, about 0 for one dominant bone.
- **Mesh source** (`window.__app.meshSource`): 'file' (worker fetch, not stored in IndexedDB), 'cache', 'bake' (worker bake, stored). The worker imports bake.js and cache.js lazily, so a visit with the file loads main + worker only (about 224.6 kB gzip).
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
- **Coat lighting (look-shaders):** `COAT_LIGHT` in coat.js replaces `RE_Direct` after `lights_physical_pars_fragment` (`#undef RE_Direct` / `#define RE_Direct RE_Direct_Coat`) and calls `RE_Direct_Physical` with the light dimmed by the gaps between strands and the GGX specular cut by 45 % on hair, then adds Kajiya-Kay R (`pow(1−h², 16)`, 0.03) and TRT (`pow(1−h², 6)`, 0.035, tinted) on the flow tangent lifted about 15° (`Th = normalize(T + 0.27 N)`). Short-coat hairs scatter about ±15° around the flow, so lobe exponents above about 20 are too sharp: exponent 50 made a white spot where the flow turns on the point of the shoulder (lobe debug `uDetail = 3`).
- **three r187 facts:** `PhysicalMaterial` has `diffuseColor`, `diffuseContribution`, `specularColorBlended`, `roughness`, `specularF90` …; the shadow is already in `directLight.color`. `tangent.w` is used only for its sign (bitangent handedness), so a positive w carries data: bake.js now stores the flow coherence there (≈1 almost everywhere; `flowCoh` fades the lobes and anisotropy where it drops). `projectionMatrix` is not declared in the fragment prefix: compute pixel size in the vertex shader.
- **Muzzle (look 8):** the head frame `a = dot(p − HEAD.joint, HEAD.u)`, `b = dot(…, HEAD.v)`; muzzle from a > 0.4; mouth line `|b − 0.106 + 0.1(a − 0.51)| < 0.008`; nostril ellipse from `uNosO/N/L/W` and `NOSTRIL.size`. Wrap scatter only near the terminator (`edge`), else the whole muzzle goes pale.
- **Facial hairs (look 5):** `strandMaterial` in `FacialHairs.js` is a `MeshStandardMaterial` on `LineSegments` with `RE_Direct_Strand` (Kajiya-Kay on the segment tangent). Line alpha = root width × taper (1 → 0.4 along `aHair.x`) / pixel size; pixel size `2·(−mvPosition.z)/(projectionMatrix[1][1]·uViewH)` in the vertex shader, `uViewH` from `renderer.getCurrentViewport()` in `onBeforeRender`. A group is skipped once its thickest hair covers < 3 % of a pixel (`update()`); there is no distance fade. Widths (mm at the root): lashes 0.16–0.24, lower 0.1–0.15, supraorbital 0.25–0.35, whiskers 0.26–0.38, ear locks 0.2–0.35.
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
  - #29 freeform mode: grazing, kicks, bucks at random (30cc18f); #30 back and muscles move with the legs (ca74e08)
  - #31 random freeform gait changes every 5 s–1 min (8d7c602); #32 startup overlap and mane/tail LOD (e9d2ccd)
  - #33 look shaders: coat strands, muzzle, facial hairs (7c3cfea); #27 Dependabot html-validate 11.22.1, playwright 1.65.1 (c5f05f6)
  - #34 precomputed bake per quality, own codec (d3a07ca)

## Changes

- `horse`, `cor-skinning` (from `main` d3a07ca): in progress.
- Merged #34 `precomputed-bake` (d3a07ca): new `src/horse/bakefile.js` (codec, `fetchBake`) and `tools/bake.mjs` (build step, `npm run bake`); `horse.worker.js` (file first, lazy bake/anatomy/cache imports, 'nofile'), `Horse.js` and `main.js` (`meshSource`, `?bakefile=0`), `preview.js` (`?bakefile`), `cache.js` (`sculptKey` rounds to 9 digits), `tests/smoke.mjs` (asserts the source per pass), `tools/size-check.mjs` (JS 245 kB, `BAKE_BUDGET` 3.6 MB), `package.json` (`build` bakes first), `.gitignore` (`public/bake/`), ci.yml comments; README run/bake/preview/CI sections, `docs/IMPROVEMENTS.md` P1 row, CSP and JS-budget notes, PR 7 done; `docs/research/render-perf.md` P1 status. 
- Merged: #33 look shaders (7c3cfea), #27 Dependabot (c5f05f6), #32 (e9d2ccd), #31 (8d7c602), #30 (ca74e08), #29 (30cc18f), #28 (7fac9de), #26, #25 (0aea7ea), #21 (bfc7bfa), #22 (0ee4ea8), #23 (f53445b).
- `video-snippets` 4903fd2: `video/README.md` labels the 14 `fast-racehorse-doing-laps` clips.
- Shared GLSL in `src/world/World.js`: `FADE_FN`, `GROUND_FN`, `GRASS_LIGHT`, `CANOPY_LIGHT`, `HAZE_PARS`/`HAZE_FRAGMENT`, `CLOUD_FN`, `HILL_COLOR`; `applyExposure()` in `src/main.js` must follow `world.setTimeOfDay`.

## Verification

- Headless Chromium, software WebGL (SwiftShader), 4 cores. Times are relative only.
- `npm run build` (bakes all three in about 20 s) ok; `test:size`: js 241.7 of 245 kB gzip, css 4.5 of 6, largest bake 2.99 of 3.43 MiB. `test:smoke` passes (computer 'file', 88,740 verts, NaN 0; phone 'bake' with `?bakefile=0`; reload 'cache'). `test:motion` passes.
- Pixel compare, `preview.html?nohair`, file vs bake in one page each (scratch `pb/px`): mean diff side 0.01, q34 0.01, head 0.05, eyeclose 0.18, muzzle 0.05, hindlegs 0.02; bake vs bake 0.0. The eyeclose difference is scattered single-pixel speckle (≤ 250 of 540,000 px > 16), no shape.
- Preview ready: file 2.5 s, bake 11.8–12.1 s. Cold first frame on the built site (scratch `pb/cold.mjs`, fresh profile, 640×360, 2 rounds, local server): file 4.1–4.5 s vs bake 10.7–10.9 s at `low`, 5.0–5.2 s vs 17.0–17.1 s at `high`.
- Unverified: Firefox and Safari sculpt keys (a mismatch only means they bake as before); whether Pages adds `content-encoding` to `.bin` (`fetchBake` takes either); real devices.

## Dead ends

- Sculpt key from unrounded numbers: `Math.pow(sin, 0.7)` in the eyelid radii (anatomy.js:636) differs in the last bit between Node 22 and Chromium, so the page asked for a file Node never baked (the smoke test caught it: computer pass 'bake'). `sculptKey` now rounds every number to 9 digits (cache.js); Node and Chromium agree on all three keys. Firefox and Safari are unchecked.
- Coat lobes: fading by the interpolated tangent length did not remove the shoulder spot, nor did the coherence in `tangent.w` (it is ≈1 there); the cause was the lobe exponent (see Established).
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

Plan step 2: in `src/horse/coat.js` `onBeforeCompile`, replace `skinbase_vertex` (blend `uBoneQ[int(skinIndex.*)]`, sign-aligned to the first, normalised; three r187 depth shaders have no `skinnormal`), `skinnormal_vertex` (normal and tangent: `mat3(bindMatrixInverse)·R·mat3(bindMatrix)`), `skinning_vertex` (CoR position in bind space, keep the jiggle); `uBoneQ` (vec4[41]) filled from `skeleton.boneMatrices` in `Horse.js` `onBeforeRender`/`onBeforeShadow`; a body `customDepthMaterial`; `?lbs`.

## Subagent files

- None open.
