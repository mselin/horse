# Handover

Working state for the next session. Rules: [`HANDOVER-PROTOCOL.md`](HANDOVER-PROTOCOL.md).
This repository has no separate design doc or roadmap: the design is
`README.md` → "How it works" (README.md:73) plus the "How the motion is
built" table in `docs/MOTION-NOTES.md`; the roadmap is the realism checklist
and "Known gaps" at the end of `docs/MOTION-NOTES.md`.

## Task

continue

Also research how the grass / praerie could look more realistic and then implement changes.

(Taken as: research how real-time renderers make grass and prairie look real, then apply the fitting techniques to the scene's grass, ground and distant hills in `src/world/World.js`, keeping phones and `low` quality fast.)

## Plan

1. Branch `grass` from `main` 8518724, record task and plan. Check: this file committed on the branch. **Done.**
2. Research: real-time grass techniques and what a dry late-summer prairie looks like. Check: findings with sources in `docs/handover/grass-research.md`, folded into Established. **Done.**
3. Baseline: screenshots of the current grass (desktop and Pixel; orbit and cinematic shots) and frame time. Check: images in the scratchpad, numbers here. **Done** (see Verification).
4. Implement in `src/world/World.js`: blades, clumps and species mix; colour; lighting; wind; ground and hills matched to the grass in the distance. Check: build passes, before/after screenshots look more real, frame time on `low` within about 10 % of the baseline. **Done.**
5. Verify: `npm run test:motion`, `npm run test:smoke`, html-validate if markup changes. Check: all pass. **Done** (no markup change).
6. Docs (README World item and perf note; this file; research folded into README, `docs/RESOURCES.md` §6 and Established, then deleted), push, PR. Check: PR open, All checks passed green; merge when the owner says "merge it". **PR [mselin/horse#15](https://github.com/mselin/horse/pull/15) open, waiting for checks.**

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

## Changes

- `horse`, branch `grass` (from `main` 8518724), PR [mselin/horse#15](https://github.com/mselin/horse/pull/15): grass, ground, hills and haze in `src/world/World.js` (a6d3f76); README World items; `docs/RESOURCES.md` §6 Grass and prairie (sources from the research).
- Merged before this task: #14 `mobile-controls` (merge commit 8518724).

## Verification

- `main` at 8518724 (#14): all checks and Publish succeeded; the live site serves the new markup.
- Baseline (scratch `grass-check.cjs`, `?nodemo&capture`, one frame a view, software GL; baseline build served from `dist-before` on :4181): views orbit, into (looking into the sun), behind, wide, far, cinematic c0/c2/c4. Looks: sparse thin blades on bare sandy ground (stubble, not prairie), dark brown blade bases read as burnt, a visible edge where the blades end at 26 m, pale sand-white hills (dunes), blades black against the sun with no glow.
- Baseline frame time (4 renders, readPixels sync; software GL, relative only): desktop 1280×720 `low` 2635 ms (no grass 2283), `medium` 4150 ms (no grass 3423); Pixel 7 `low` 2434 ms. Grass costs about 13 % on `low`, 18 % on `medium`.
- After (captures a5–a7, desktop `medium`, scratch `grass/sheet-a7.jpg`): golden clumps with seed heads, thatch ground, tawny hills (were grey #7B7E7B), no edge at 26 m, seed heads glow white against the sun; no page errors. Into-sun and chase shots are still washed out by bloom (pre-existing).
- Frame time after (a7, same method): desktop `low` 2662 ms (+1 %; no grass 2268), `medium` 4314 ms (+4 %), Pixel 7 `low` 2562 ms (+5 %). Inside the 10 % budget.
- Pixel 7 `low` orbit and shot 0: sparser near the camera (30k blades), thatch ground reads as grass; no errors.
- Midday (`setTimeOfDay(0.3)`): washed out to pale grey, but the baseline is the same (#95998A ground before, #A8AA96 after): exposure is tuned for the low sun. Not this task; listed as a candidate.
- `npm run test:motion` passed, `npm run build` ok, `npm run test:smoke` passed (no WebGL 2 message, computer canter, phone low quality + controls).
- Unverified: real GPUs and phones (software GL only); moving grass watched only as single frames.

## Dead ends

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

Wait for the PR's checks; merge (merge commit) when the owner says "merge it", then unsubscribe from the PR.

Candidates after this task, from the roadmap:
- Midday exposure: at time of day 0.3 the ground, grass and hills wash out to pale grey (before and after this task); the exposure / grade is tuned for the low sun.
- Grass leftovers from the research: back faces flip the width-rounding term (minor); a minimum pixel width for far blades; denser near-camera grass on `low`.
- Gallop trunk pitch: the footage's withers window rises about twice as much as ours (10.7% against 5.2%); needs a cleaner side-on gallop. Check a differential measure (withers minus croup) first.
- Quantise speed changes to the stride cycle.
- Pastern approaching horizontal at the gallop.
- The chase shot (cinematic shot 2) and into-sun views are washed out by bloom from the low sun, on desktop too.
- Turn on the forehand (pivot about the forefeet) when turning on the spot.
- Chewing, lip movement, skin twitches at rest, muscle bulging under load.
- Dual-quaternion skinning or corrective shapes for volume loss at stifle and elbow.
- Forelimb and pelvis in the reach model, so fast-end duty factors reach published values.

## Subagent files

- None open. `docs/handover/grass-research.md` (grass research) was folded into `docs/RESOURCES.md` §6, README and Established, and deleted.
