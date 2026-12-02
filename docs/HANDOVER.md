# Handover

Working state for the next session. Rules: [`HANDOVER-PROTOCOL.md`](HANDOVER-PROTOCOL.md).
This repository has no separate design doc or roadmap: the design is
`README.md` → "How it works" (README.md:73) plus the "How the motion is
built" table in `docs/MOTION-NOTES.md`; the roadmap is the realism checklist
and "Known gaps" at the end of `docs/MOTION-NOTES.md`.

## Task

continue with improvements

(Picked: suggested first PR 4 in `docs/IMPROVEMENTS.md`, the motion quick wins: lean into turns at the physical angle about the ground (motion P2, and fix MOTION-NOTES), gallop trunk pitch larger and growing with speed (P1), speed changes locked to the stride by leg loads (P5), pastern near horizontal at the gallop (P9). Branch `motion-quick-wins` from `main` 0aea7ea. #26 (`smoke-screenshots`) stays open until the owner says "merge it". Owner-only settings O1–O7 are reported, never changed from here; no branch deletion.)

## Plan

0. Baseline (`main` 0aea7ea): `npm run test:motion` gait IK max walk 6.8, trot 8.1, canter 9.4, gallop 12.8 cm, slip max 4.0 cm (gallop), trunk accel 31.5; `npm run gait-timing` gallop pitch ±3.5° at 10/13.5/16 m/s, peak 0.78, head low 0.88/0.88/0.83. **Done.**
1. P2 lean: `leanT = -atan(v·ω/g)·0.95`; roll the trunk about the ground (shift it inward by H·sin θ, lower it by H(1 − cos θ)). Check: scratch turn probe shows the lean ≈ 0.95 × ideal on the trot and canter circles; turn IK error and lateral slip no worse than baseline; test:motion passes. **Done:** lean 95 % of ideal (trot 12.2° vs 12.8°, full steer 19.7° vs 20.7°, gallop 8.2° vs 8.6°); turn IK mean trot 4.72 → 1.32, canter 4.33 → 1.62, gallop 3.51 → 2.19 cm; outside hooves swing higher by w·sin θ so the outside fore clears (RF mid-swing IK 9.9/12.8 cm at steer 0.6/1); gallop lateral slip 0.7 → 1.2 cm; test:motion passes.
2. P1 gallop pitch: `pitchFast` in the gallop and NUMERIC_KEYS, lerped by `sv` in `pitchT`; re-check `nod`. Check: gait-timing ±6–7° at 10 m/s, ±9–10° at 16 m/s, peak near 0.78, head low 0.8–0.9; test:motion within LIMITS. **Done:** gallop `pitch` 0.095 → `pitchFast` 0.165, `nod` 0.5 → `nodFast` 0.7 (FAST_KEYS in gaits.js, lerped by `sv`): pitch ±6.6/8.4/9.6° at 10/13.5/16 m/s, peak 0.78; head swing ±19.7/18.7/18.8 cm, low at 0.88 (was ±19.9/18.0/17.2 at 0.88/0.88/0.83); test:motion canter 9.5, gallop 12.7, slip 3.3, accel 31.5.
3. P5 speed steps gated by the previous frame's hind (speeding up) or fore (slowing) loads. Check: speed rises in steps locked to the stride; time to reach a target speed about the same; trunk accel no worse. **Done:** `speedGate` (Locomotion.js, set after the loads, used by the next frame's speed step) = load/mean, × `clamp((v−1)/2)` × `gaitBlend`. Scratch `speed.mjs`: at the gallop dv/dt is 4.1/10.0/7.5/1.9 by phase tenth 0–0.3 speeding up (hind stance) and −6.1/−6.1/−6.6 at 0.4–0.6 slowing (fore stance), main flat 3.0; time to target 0.50/0.63/1.00/2.33/1.65/0.98 s vs main 0.50/0.72/0.98/2.20/1.57/1.22. Scratch `robust.mjs` (12 start offsets): trunk accel median 31.6 (main 31.1), max 46.6 (main 32.4, limit 60).
4. P9 `fetlockExtFast` (gallop 0.5 → ~0.82, canter 0.38 → 0.5), lerped by `this.sv`. Check: fetlock about 100–105° (pastern ~13° from horizontal) at mid-stance at 13.5 m/s; IK within LIMITS. **Done:** gallop `fetlockExt` 0.65 → `fetlockExtFast` 0.9, canter 0.5 (FAST_KEYS; `solveLeg` lerps by `this.sv`). Scratch `fetlock.mjs`, dorsal fetlock angle at mid-stance: gallop 111/105/101° at 10/13.5/16 m/s (main 122°), fore pastern 23/16/9° from horizontal (main 29–31°); canter 122° (main 129°). Fore mid-stance IK 0.4/0.8/1.2 cm, mean IK as main (2.55 vs 2.53 cm at 16 m/s). `bodyDrop` 0.135 halved the mid-stance IK but moved the robust gallop median 13.4 → 13.8: kept 0.12. Robust harness = step 3's figures; test:motion gallop 13.9, accel 31.6; gait-timing unchanged. Captures (scratch `pastern.cjs`): the fetlock sinks to a near-flat pastern at 16 m/s, skin follows cleanly.
5. Docs (MOTION-NOTES turning and speed lines, IMPROVEMENTS rows 64–67 and suggested PR 4, motion.md status, this file), PR. Check: green; merge when the owner says "merge it".

## Established

- **Project:** a procedurally sculpted, rigged and animated horse in three.js/WebGL2, built entirely in code. GPL-3.0-or-later. Live at https://mselin.github.io/horse/ (README.md:1, LICENSE).
- **Pipeline** (README.md:73–197): rig on anatomical landmarks (`src/horse/rig.js`) → SDF sculpt (`anatomy.js`, `sdf.js`) → Surface Nets bake in a worker (`bake.js`, `mesher.js`), head meshed finer and zipped to the body (`stitch.js`; `HEAD_CUT_X` bake.js:17, `HEAD_CELL_SCALE` bake.js:20) → coat shader (`coat.js`) → locomotion (`gaits.js`, `Locomotion.js`) → hair (`Hair.js`) → world (`main.js`).
- **Bake cache:** IndexedDB, keyed by the sculpt; bump `v` (src/horse/cache.js:16, now 6) whenever bake output changes.
- **Gaits:** parameter tables in `src/horse/gaits.js` (canter :84, gallop :132, thresholds :171). Duty falls from `duty` to `dutyFast` across each gait's speed range. Canter/gallop are defined for the right lead; `rockPeak`, `nodPeak`, `rockPivot`, `hindLag`, `headOpen`, `leadReach` drive the asymmetric gaits.
- **Locomotion** (`src/horse/Locomotion.js`): per-leg cycles with catch-up in swing; leads via `role()` :204 (left lead = mirror table), strike-off anchor :283, flying change in a suspension :327, rocking pivot :470, hind follow-through :558, leg IK `solveLeg` :587 (hind hock opens with the stifle in stance).
- **Content-Security-Policy** (`vite.config.js` `CSP`, `cspMeta()`): written into `dist/index.html` after `<meta charset>` at build time, with the SHA-256 of each inline script (the error-handler and the `nomodule` script); the dev server has none. `worker-src` needs `blob:` for the module-worker probe (src/support.js:87). `style-src 'self'`: lil-gui is built with `injectStyles: false` (src/main.js:416) and its stylesheet is `@import`ed first in `src/style.css` (lil-gui's `exports` has no CSS entry, hence the `node_modules` path; it must come first because its `.autoPlace` rule has the same specificity as ours). Setting `el.style` from JS is not affected; `setAttribute('style')` and `<style>` would be.
- **lil-gui theme:** `src/style.css` targeted `.lil-gui.root`, but lil-gui 0.21 sets `.lil-root`, so the brown theme had never applied (panel showed lil-gui's default #1f1f1f). Fixed to `.lil-gui.lil-root`.
- **Checks** (README.md:205): CI jobs Site checks (html-validate), Build and browser smoke test (`npm run test:motion`, `npm run build`, `npm run test:smoke`), All checks passed, Publish the horse (Pages, `main` only). Ruleset 27807252 requires both "Build and browser smoke test" and "All checks passed"; admins can bypass it (`bypass_mode: always`), so "no direct push" holds only by practice (docs/research/devops.md "Current state").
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
- **Why midday and into-sun wash out** (scratch `probe.cjs`: scene rendered without post into a float target, luminance by region; desktop medium, orbit view unless noted):
  - Exposure is fixed (`toneMappingExposure` 0.62, src/main.js:54) while the light changes. Ground (lower half) log-average: 0.21 at t 0.045, 0.42 at 0.15, 0.53 at 0.3, 0.58 at 0.5, 0.33 at 0.85. So midday ground is 2.5× the default and lands on ACES's shoulder, which also desaturates it.
  - The sky grows much faster than the ground. Top-third log-average: 0.38, 1.18, 2.26, 3.12, 1.96, so sky/ground goes from 1.8 to 5.4. Into the sun the sky is 6.3 at 0.3 and 11 at 0.045 (p90 119 around the sun). The cause is the three.js Sky's radiance, which scales about with sunE^1.5. A real clear midday sky is roughly 1–2× sunlit grass.
  - The white veil over the horse into the sun (into, c2) is bloom: with bloom off the same frame is a clean backlit silhouette (scratch `exp/nobloom-*`). The high-pass passes the full pixel once it is above threshold 4 (`LuminosityHighPassShader`: `mix(black, texel, smoothstep(thr, thr+0.01, lum))`), so every sky pixel near the sun (9–200) blooms at full value.
  - Captures (lum.py, 0–255, sky = top third): orbit 0.045 L115 sat 0.41; orbit 0.15 L169 sat 0.21; orbit 0.3 L188 sat 0.11, sky sat 0.07; into 0.045 sky 70 % clipped; into 0.3 sky 92 % clipped, all sat 0.06; c2 ≈ 40 % of sky clipped at every time.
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

## Changes

- `horse`, branch `csp-hygiene` (from `main` bfc7bfa): `vite.config.js` (`rolldownOptions`, `CSP`, `cspMeta()`), `src/main.js` (`injectStyles: false`), `src/style.css` (lil-gui stylesheet `@import`, `.lil-root` theme fix), `src/stats.js` (`h()`/`row()` DOM builders, `replaceChildren`), `tests/smoke.mjs` (CSP violations via `exposeFunction` + `securitypolicyviolation`, policy and referrer asserted), `tools/size-check.mjs` (CSS 6,000 B), `.github/workflows/ci.yml` (comment), README "Checks and publishing", IMPROVEMENTS, devops.md §6/§14 status.
- Merged: #21 `ci-hardening` (bfc7bfa); #22 (0ee4ea8); #23 (f53445b).
- Shared GLSL in `src/world/World.js`: `FADE_FN`, `GROUND_FN`, `GRASS_LIGHT`, `CANOPY_LIGHT`, `HAZE_PARS`/`HAZE_FRAGMENT`, `CLOUD_FN`, `HILL_COLOR`; `applyExposure()` in `src/main.js` must follow `world.setTimeOfDay`.

## Verification

- `csp-hygiene`, locally: `npm run test:motion` passed; `npm run build`; `npm run test:size` js 226.7 of 240 kB, css 4.5 of 6.0 kB; `npx html-validate dist/index.html` clean; `npm run test:smoke` passed (0 violations in all three passes). Negative: `worker-src 'self'` only → three `worker-src blocked blob` violations, fail; one space added to the inline script in `dist/index.html` → `script-src-elem blocked inline`, exit 1.
- Look (scratch `csp/look.mjs`, `before/` = `main`, `after/` = branch, `?quality=low&stats&freeze`): stats overlay 15 rows, same structure and values (only the empty class's trailing space gone); GUI at the same place and width, now in the brown theme with `system-ui`; the injected `<style>` is gone, one stylesheet link; 0 errors.
- #21 on `main`: run 46623984753 green, deploy-only job published on the first try; the live site serves the grass-fade bundle.
- Grass fade (#23): 0 pops in the model at 30/60 fps; real renders 495,043 → 22,592 popped px/s at a gallop chase; grass cost +2 % (medium), +7 % (low) in software WebGL. Not verified: GPU and phone frame time; the side-by-side gallop video watched in motion (the owner has it).
- Not verified for the CSP: Firefox and Safari (CI runs Chromium only); the live page after deploy.

## Dead ends

- Grass popping: a fade in threshold space (`clamp((r − thin·(1+δ) + δ)/δ)`) is about 1.25 m long where the smoothstep is steepest, so at 30 fps the gallop still pops (42,900/s at δ 0.35); interpolating in `thin` space has the same problem. A wrap fade B metres wide shrank blades beside the camera (side cover −21 %). Applying one fade three times cubed it (a sim bug, not a method failure). A one-sided fade (ending at today's switch) thins the near field.
- Real-render pop check: the total of changed pixels between consecutive frames does not separate `main` from the fade (parallax changes most pixels anyway); per-instance pixel counts from an ID buffer do. In that patch the render-only `dcam` uses (width, 1 px minimum, light blend) must follow the render camera, not the cull camera, or every blade changes width between the two renders.
- Grass evenness: tight 4–12 clumps across the whole field read as tufts on sand from 10–20 m; a ground gap coefficient of 0.55 left too much bare ground showing; an outer tile of 17 m with the edge at 26 m left the high orbit's mid band bare; dropping the combs only at 0.25–0.5 (height/distance) still showed them as stars from the steep orbit.
- `low` near tile 6.5 m with 65 % of the blades: dense at the camera but visibly thin just behind the horse (thinning starts at 0.55 × the half-width from the tile centre).

- Skyline fins: brush heights straight from the hills' brush mask made flat-topped walls like rock ledges; lumps at 0.4/m made spires; crowns at 0.2/m with a square-root profile read as bushes.
- Far combs: lit with `GRASS_LIGHT` they came out darker than the ground (no bowl term, sun attenuated low in the clump), so their outer end showed as a dark ring; `CANOPY_LIGHT` with an up normal matches. A wide flat comb body (notches at 22–42 % of the height, base as wide as the comb) read as crowns on plinths, and its straight dark bottom edge against the lighter ground in front showed as flat slabs; a fan (narrow base) with a ground-coloured base fixed both.
- Hills: contour benches (`sin(height · 0.6)`) aliased into dotted, saw-toothed crests seen edge-on; removed. The fold divided by 6 was too weak to show draws (p5 −0.37, p95 0.24); /2.5 works. Haze K 0.45 with 150–250 m scale height left the hills grey. Far wind waves at ±28 % looked like flicker; ±8 % reads as wind.

- Refining the whole grid around the head doubled vertices and bake time; a separate head mesh stitched to the body replaced it.
- Zipping head and body by shortest rung diverged at the throat; merging the two boundary loops by angle works.
- A carved eyelid crease pitted the surface; removed.
- The green-screen clips are AI-generated (legs merge and multiply, no stride period): never measure them.
- Our captures face right and the footage faces left: mirror ours (`ffmpeg -vf hflip`) before `headbob.py`, or it measures the tail as the head.
- The no-reload Vite server (watching off) keeps serving the old modules after an edit: restart it before capturing, or pass the change with `?gp=`.
- The silhouette "head vs neck" measure swings with the face angle, so it is unreliable for tuning the canter nod; use the skeleton measure from `npm run gait-timing`. Its head window must exclude pixels below the chest, or a reaching fore hoof gets counted.
- "Lower the hip joint": the hip height (1.27 m) and segment lengths agree with published hindlimb data; the real cause was the hock being fixed in stance.
- In the smoke test's phone pass, a Playwright tap on the running page took 30–40 s: software WebGL renders the Pixel viewport at about 1.3 s a frame and every protocol call waits for the main thread. The pass loads `?still` (one frame) instead.
- Vite's dev server hot-reloads open pages on every edit, which kills Playwright captures; capture from a server with `hmr: false` and file watching off.
- Journal hosts (pmc.ncbi.nlm.nih.gov, research-portal.uu.nl, pub.epsilon.slu.se) cannot be fetched from this environment; papers are cited from search summaries and marked as such.
- Gallop trunk pitch: the only side-on gallop is `seg03` (desert). `wha-45m36s…` (snow gums) is mostly hidden by branches and 3/4; `wha-46m32s…` (alpine plain) is a distant herd, horses overlapping. Neither separates trunk pitch from neck motion.
- The footage-analysis scripts (colour tracking, stride period, silhouette heights, phase-aligned pairs) lived in a session scratchpad and are not in the repo; recreate them if a measurement pass needs them.

## Next

Open the `csp-hygiene` PR, wait for green; merge (merge commit) only when the owner says "merge it", then check the live page's `<meta http-equiv="Content-Security-Policy">`. Candidate next tasks: suggested first PR 3 in `docs/IMPROVEMENTS.md` (smoke-test screenshots as CI artifacts); GPU and phone frame time for the grass fade.

## Subagent files

None open. The four research files (look, motion, render-perf, devops) are folded into `docs/IMPROVEMENTS.md` and kept as reference in `docs/research/`; `docs/handover/` is empty.
