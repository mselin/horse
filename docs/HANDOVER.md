# Handover

Working state for the next session. Rules: [`HANDOVER-PROTOCOL.md`](HANDOVER-PROTOCOL.md).
This repository has no separate design doc or roadmap: the design is
`README.md` → "How it works" (README.md:73) plus the "How the motion is
built" table in `docs/MOTION-NOTES.md`; the roadmap is the realism checklist
and "Known gaps" at the end of `docs/MOTION-NOTES.md`.

## Task

merge it

And then research for improvements

(#18 `grass-leftovers` merged as ebd099e. "Research for improvements" is taken as research only: no code changes. Survey the whole project (horse look, motion, rendering, performance, and the DevOps/security side: dependencies, CI, supply chain, site hardening), compare it with current techniques and published data, and leave a prioritised list of improvements with effort, risk and sources in the repo, so the owner can pick what to build next.)

## Plan

1. Branch `research-improvements` from `main` ebd099e, record task and plan. Check: this file committed on the branch. **Done.**
2. Research in parallel, one subagent per area, each with its own `docs/handover/<slug>.md`: (a) look (coat, hair, eyes, skin, muscles, skinning), (b) motion (known gaps, quadruped animation methods, secondary motion), (c) rendering and performance (shadows, AO, AA, atmosphere, WebGPU, mobile, bake/startup, bundle), (d) DevOps and security (dependencies, Actions, supply chain, Pages headers, CSP/SRI, regression tests in CI). Check: four files with findings, each tied to file:line in this repo and to sources. **Done.**
3. Synthesise into `docs/IMPROVEMENTS.md`: ranked by impact against effort and risk, each item with where it lands in the code, how to verify it, and sources; link it from README and the MOTION-NOTES roadmap. Check: doc written; subagent files folded in and deleted. **In progress.**
4. Update this file (Next = top candidate), push, PR. Check: PR open, All checks passed green; merge when the owner says "merge it".

## Established

- **Project:** a procedurally sculpted, rigged and animated horse in three.js/WebGL2, built entirely in code. GPL-3.0-or-later. Live at https://mselin.github.io/horse/ (README.md:1, LICENSE).
- **Pipeline** (README.md:73–197): rig on anatomical landmarks (`src/horse/rig.js`) → SDF sculpt (`anatomy.js`, `sdf.js`) → Surface Nets bake in a worker (`bake.js`, `mesher.js`), head meshed finer and zipped to the body (`stitch.js`; `HEAD_CUT_X` bake.js:17, `HEAD_CELL_SCALE` bake.js:20) → coat shader (`coat.js`) → locomotion (`gaits.js`, `Locomotion.js`) → hair (`Hair.js`) → world (`main.js`).
- **Bake cache:** IndexedDB, keyed by the sculpt; bump `v` (src/horse/cache.js:16, now 6) whenever bake output changes.
- **Gaits:** parameter tables in `src/horse/gaits.js` (canter :84, gallop :132, thresholds :171). Duty falls from `duty` to `dutyFast` across each gait's speed range. Canter/gallop are defined for the right lead; `rockPeak`, `nodPeak`, `rockPivot`, `hindLag`, `headOpen`, `leadReach` drive the asymmetric gaits.
- **Locomotion** (`src/horse/Locomotion.js`): per-leg cycles with catch-up in swing; leads via `role()` :204 (left lead = mirror table), strike-off anchor :283, flying change in a suspension :327, rocking pivot :470, hind follow-through :558, leg IK `solveLeg` :587 (hind hock opens with the stifle in stance).
- **Checks** (README.md:205): CI jobs Site checks (html-validate), Build and browser smoke test (`npm run test:motion`, `npm run build`, `npm run test:smoke`), All checks passed (required to merge), Publish the horse (Pages, `main` only). `main` is protected: PR only, no direct push.
- **Motion check limits** (tools/motion-check.mjs:14) and plan (:27); it also fails if a left-turn canter is not on the left lead.
- **Gait dropdown** (src/main.js:249, :314): bound to `gaitShown`, which `setGaitIndex` keeps current, with lil-gui `listen()`; it used to be bound to a throwaway `{ gait: 'Standing' }`, so keys, the demo tour and `?gait=` never showed in it. Keys pressed while the panel has focus are ignored by design (src/main.js:258).
- **Measuring tools in the repo:** `npm run gait-timing` (footfalls, duty, airborne share, pitch and head phase, tracking-up); `preview.html` with `?gait=…&speed=…`, `window.__step(dt)`, `?nohair`, `?gp=key:value,…` (README.md:220).
- **Reference footage:** 18 documentary clips + 4 green-screen clips on the `video-snippets` branch, labelled in its `video/README.md`. Third-party material: never merge into `main`; only measurements go into `docs/VIDEO-REFERENCE.md`. The repo is public; the owner was advised to move or delete that branch when done.
- **Working agreement in practice:** open a PR, wait for green, merge (merge commit) when the owner says "merge it". PRs are created with `gh api repos/mselin/horse/pulls` (GraphQL is blocked here) and merged with `gh api -X PUT …/pulls/N/merge -f merge_method=merge -f sha=<head>`. No model names in commits, PRs or code.
- **Mobile and browser support** (#14): `src/support.js` (WebGL 2, module workers, float targets, max texture, touch, phone/tablet, `deviceMemory`), `src/touch.js`, one `ACTIONS` table for keys and buttons (src/main.js). Phones, tablets and ≤4 GB devices start at `low` quality (`grass 30000`).
- **Grass before this task:** single-quad blades `PlaneGeometry(0.022, 0.34, 1, 4)` scattered evenly, two-colour gradient, two-sine wind, plain Lambert; ground a dirt/grass fbm plane; hills pale and fog-whitened. Read as stubble on sand.
- **Research** (sources in `docs/RESOURCES.md` §6; only github.com was fetchable, the rest is from search summaries): Ghost of Tsushima (GDC 2021: curved blades, rounded normals, clumps, edge-on thickening, fewer/wider far blades), GodotGrass, Unity-Grass, al-ro three.js grass (ground coloured like the grass so gaps read as grass; forward scatter `pow(dot(-V,L),n)`), Beer-Lambert sun penetration and gap fraction, the hotspot (opposition) effect, tallgrass prairie palette (bluestem bronze, turkeyfoot heads, silver seed heads).
- **Grass now** (`src/world/World.js` `buildGrass`): clumps (4–12 blades, 2 % flower clumps, 22 % seeding) of curved 9-vertex blades; an inner 9 m tile (55 % of the count, centred toward the camera) inside the 26 m outer tile; blades built in the `beginnormal_vertex` replacement (it runs before `begin_vertex`); hidden blades exit early (`gl_Position` off screen). Normal = face normal tilted by the bend, rounded across the width, blended to up with distance (fixes the old black back faces from DoubleSide). `GRASS_LIGHT` replaces `lights_lambert_pars_fragment`: wrapped diffuse, back and forward transmission, sheen, sun penetration `exp(-0.35·dens·(1-t)/sinSun)`, hotspot, sky AO at the base. Gusts are a travelling noise shared with the ground.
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

## Changes

- `horse`, branch `research-improvements` (from `main` ebd099e): docs only (this file; `docs/IMPROVEMENTS.md` to come).
- Last merged: #18 `grass-leftovers` (ebd099e): `World` takes `nearShare`/`nearTile` for the dense inner grass tile (`QUALITY.low` 0.7 / 7.5 m); blade normals reach the fragment shader as `vGFace` + `vGRound`, and only the face part flips on back faces. Earlier: #16 `exposure`, #17 `far-grass`; details in README "World" and `docs/RESOURCES.md` §6. Shared GLSL in `src/world/World.js`: `GROUND_FN`, `GRASS_LIGHT`, `CANOPY_LIGHT`, `HAZE_PARS`/`HAZE_FRAGMENT`, `CLOUD_FN`, `HILL_COLOR`; `applyExposure()` in `src/main.js` must follow `world.setTimeOfDay`.

## Verification

- `main` at ebd099e (#18): All checks passed before the merge.
- Frame time on software GL is relative only (desktop `low` ≈ 2.9 s, `medium` ≈ 4.7 s, Pixel 7 `low` ≈ 2.7 s for 4 renders of the `perf` view); per-change numbers are in the PRs (#15–#18).
- This task: nothing run yet.
- Unverified overall: real GPU (all captures use software GL); far grass in motion not watched in real time; most journal sources are search summaries only.

## Dead ends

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

Write `docs/IMPROVEMENTS.md` from the four files below (plan step 3); move the full reports to `docs/research/` as reference, fix MOTION-NOTES:181 (lean ✓ is wrong: Locomotion.js:448 scales by 0.55), link from README and MOTION-NOTES.

Candidates already on the roadmap (to be ranked in `docs/IMPROVEMENTS.md`):
- Hill skyline fringe for ridges that run toward the camera.
- Gallop trunk pitch (footage withers window rises 10.7 % against our 5.2 %; needs cleaner side-on footage; check withers minus croup first).
- Quantise speed changes to the stride cycle. Pastern near horizontal at the gallop. Turn on the forehand.
- Chewing, lip movement, skin twitches, muscle bulging. Dual-quaternion skinning or corrective shapes (stifle, elbow).
- Forelimb and pelvis in the reach model, so fast-end duty factors reach published values.

## Subagent files

- `docs/handover/research-look.md`: coat, hair, eyes, skin, muscles, skinning. **Done**, read: 14 proposals; top = CoR skinning (elbow notch, stifle crease visible in its gallop captures), sharp-SDF muscle normals; quick wins = coat strands, lay-aware coat specular, lit facial hairs, muzzle skin.
- `docs/handover/research-motion.md`: known gaps, learned/physics methods, missing behaviours. **Done**, read: keep procedural (MANN/DeepPhase/PFERD/LaFAN1 are NC, not GPL-shippable); 15 proposals, top = gallop pitch with speed (gaits.js:147), lean at atan(v·ω/g) about the ground (Locomotion.js:448 scales by 0.55, so MOTION-NOTES:181's ✓ is wrong — checked), constant gallop aerial time, accel/brake posture, load-gated speed changes.
- `docs/handover/research-render-perf.md`: shadows, AO, AA, tone mapping, sky, WebGPU; bundle, bake and startup measurements. **Done**, read: cold first frame 11.6/14.5/17.0 s (bake 7–13 s) vs warm 3.6–4.3 s; hair = 49 % of triangles at `low` (colour + shadow); 223 KiB gzip JS. Top = ship a quantised meshopt bake (1.0/2.1 MiB gzip), hair LOD + thin shadow hair, overlap startup (IndexedDB open 2 s idle, compileAsync), adaptive DPR. Keep shadows/MSAA+A2C/Preetham/baked AO; no WebGPU until H2 2027.
- `docs/handover/research-devops.md`: dependencies, Actions, supply chain, Pages headers/CSP, CI quality, repo hygiene. **Done**, read: 14 proposals; top = footage branch public (166 MB, legal), Pages job runs npm with the deploy token, Dependabot alerts off and npm unwatched, ruleset admin bypass `always`; a `<meta>` CSP tested with 0 violations; target ci.yml linted clean (actionlint, zizmor).
