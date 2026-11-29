# Handover

Working state for the next session. Rules: [`HANDOVER-PROTOCOL.md`](HANDOVER-PROTOCOL.md).
This repository has no separate design doc or roadmap: the design is
`README.md` → "How it works" (README.md:73) plus the "How the motion is
built" table in `docs/MOTION-NOTES.md`; the roadmap is the realism checklist
and "Known gaps" at the end of `docs/MOTION-NOTES.md`.

## Task

Do mobile controls and browser detections

(Taken as: on-screen touch controls for phones and tablets, a HUD that fits them, and checks for what the page needs (WebGL 2, module workers) so an unsupported browser gets a clear message instead of a blank page or a stuck loader; phones and low-memory devices start at low quality.)

## Plan

1. Branch `mobile-controls` from `main` d8463d7, record task and plan. Check: this file committed on the branch. **Done.**
2. Feature detection (`src/support.js`) and failure messages: WebGL 2, module workers, float render targets, IndexedDB (optional, with a timeout), touch / coarse pointer, `deviceMemory`; a classic boot script in `index.html` for browsers that cannot run the module at all, and for load errors. Phones and low-memory devices default to `quality=low` unless `?quality` is given. Check: stubbed WebGL 2 or a failing worker shows the message, no page errors; desktop unchanged. **Done.**
3. Touch controls (`src/touch.js`, markup in `index.html`): hold to steer, faster / slower, halt, camera, slow motion, hide UI; the same actions as the keys (input refactored into one action table); HUD shows touch hints instead of keys; safe areas; no page zoom or scroll. Check: in emulated Pixel and iPhone (Chromium), taps change gait, steer turns the horse, demo stops; screenshots portrait and landscape look right. **Done** (Pixel and iPhone). Added: portrait framing for the cinematic shots, panel starts closed on touch screens.
4. Smoke test: add a phone pass (auto low quality, touch controls work) and an unsupported-browser pass. Check: `npm run test:smoke` passes locally, and its time stays reasonable. **Done:** passes locally in 23 s (three passes; computer and phone share a browser profile, so the phone reuses the bake; the phone pass renders one frame, `?still`).
5. Docs (README controls, URL options, checks table; this file), push, PR. README **done** (touch-controls table, "Browsers and devices", `?touch`, smoke-test row). PR: see Changes. Check: PR open, All checks passed green; merge when the owner says "merge it".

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
- **App startup and input before this task** (`src/main.js`, as of `main` d8463d7): quality presets :26, default `medium` :28; renderer :35 (no WebGL 2 check, throws without one); composer target HalfFloat with 4× MSAA :50; keys :257 (W/S, 1–5, Space call `setGaitIndex` and stop the demo; C, M, F, H); steering reads the held `keys` set in `frame()`; `gui.close()` below 700 px wide. OrbitControls already orbit and pinch-zoom by touch. Vite builds for chrome111 / edge111 / firefox114 / safari16.4 (its `baseline-widely-available` default).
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

## Changes

- `horse`, branch `mobile-controls` (from `main` d8463d7), PR https://github.com/mselin/horse/pull/14:
  - `src/support.js` (new): `detectSupport()` (WebGL 2 / blocked, float targets, max texture, module workers, touch, phone/tablet, `deviceMemory`, `missing[]`), `defaultQuality()`, `describeMissing()`, `browserName()`.
  - `index.html`: `#problem` box in the loader; classic boot script `window.__problem(title, items, {note, actions})`, catches load errors and SyntaxErrors (too old); `nomodule` fallback; `#touch` controls markup; `.touchkeys` hint; `viewport-fit=cover`.
  - `src/touch.js` (new): `TouchControls` (click actions, hold-to-steer by pointer capture, hide/show, captions).
  - `src/main.js`: support gate and `halt()`; auto quality (`low` on phones, tablets, ≤4 GB); 8-bit render target without float; shadow size capped; context-lost and bake-failure messages; input as one `ACTIONS` table for keys and buttons; steering stops the demo; touch controls shown on touch screens, `?touch=0|1`, or the first touch; portrait screens move cinematic cameras back by 1/aspect (`shotReach`); orbit eases back to 38° fov; panel starts closed on touch screens.
  - `src/stats.js`: Browser row. `src/style.css`: problem box, touch controls, safe areas, small-screen HUD.
  - `tests/smoke.mjs`: passes 1 (no WebGL 2 → message), 2 (computer, as before, plus no touch controls), 3 (Pixel 7, `?still`: auto low, controls shown, a tap on faster stops the demo and raises the target speed, touch hints).
  - `README.md`: touch-controls table, "Browsers and devices", `?touch=0|1`, smoke-test description.
- Merged before this task: #13 `canter-head` (merge commit d8463d7), docs only.

## Verification

- `main` at d8463d7 (#13): all checks and Publish succeeded.
- Build passes; html-validate passes on `index.html`, `preview.html`.
- Scratch `mobile-check.cjs` against `vite preview` :4180 (software GL): nowebgl2, blocked, noworker (iPhone UA), badworker each show the right message, no page errors. Pixel 7: quality `low` (auto), controls shown, 3× faster → 5 m/s, slower → 3.8, held steer turns (yaw 0 → 0.22), camera/slow motion captions follow, hide leaves only "show", halt → 0, no errors.
- Scratch `frame-check.cjs` (persistent profile, reuses the bake): Pixel cinematic shots 0–4 fit in portrait after `shotReach`; iPhone, iPhone/Pixel landscape, iPad layouts look right. The chase shot (2) is washed out by the low sun on desktop too: existing, not from this branch.
- Desktop recheck (1280×720, `?nodemo&quality=low`): no touch controls, keys hint shown, W → 1.8, A held steers, no errors. html-validate 11.21.1 passes after the README/markup edits.
- iPhone 13 (emulated, Safari UA): auto low, controls shown, 3× faster → 5, slower → 3.8, held steer turns (yaw → 0.22), captions follow, hide leaves only "show", halt → 0, no errors.
- `npm run test:smoke`: passes in 23 s (no WebGL 2 message; computer canter, 88 740 vertices, dropdown Canter, no touch controls; phone low, demo on, faster 1.8 → 3.8, demo off, touch hints).
- Not verified: real phones and tablets (only Chromium device emulation); iOS Safari fullscreen, `gesturestart`, safe areas and memory limits.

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

Wait for All checks passed on the PR; merge (merge commit) when the owner says "merge it", then unsubscribe from its activity.

Candidates after this task, from the roadmap:
- Gallop trunk pitch: the footage's withers window rises about twice as much as ours (10.7% against 5.2%); needs a cleaner side-on gallop to separate trunk pitch from neck motion. The withers window's height also carries the camera's motion, so check a differential measure (withers minus croup) first.
- Quantise speed changes to the stride cycle.
- Pastern approaching horizontal at the gallop.
- The chase shot (cinematic shot 2) looks into the low morning sun and is washed out, on desktop too.
- Turn on the forehand (pivot about the forefeet) when turning on the spot.
- Chewing, lip movement, skin twitches at rest, muscle bulging under load.
- Dual-quaternion skinning or corrective shapes for volume loss at stifle and elbow.
- Forelimb and pelvis in the reach model, so fast-end duty factors reach published values.

## Subagent files

None.
