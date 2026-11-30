# Handover

Working state for the next session. Rules: [`HANDOVER-PROTOCOL.md`](HANDOVER-PROTOCOL.md).
This repository has no separate design doc or roadmap: the design is
`README.md` → "How it works" (README.md:73) plus the "How the motion is
built" table in `docs/MOTION-NOTES.md`; the roadmap is the realism checklist
and "Known gaps" at the end of `docs/MOTION-NOTES.md`.

## Task

Continue

(Taken as the next candidates left by the distant-grass task: research options R8 and R9 from `docs/RESOURCES.md` §6. R8: a ring of comb-shaped grass clumps from where the blades end (about 22 m) out to about 60 m, so that band gets vertical texture instead of reading as a flat painted ground. R9: a grass fringe standing on the hill skylines, so the hill tops read as grass against the sky. Built on branch `far-grass`, stacked on `exposure` (PR #16), which stays unmerged until the owner says "merge it".)

## Plan

1. Branch `far-grass` from `exposure` 3323221, record task and plan. Check: this file committed on the branch. **Done.**
2. R8 comb clumps 22–60 m in `src/world/World.js` (`buildFarGrass`). Check: wide/far/orbit captures at 0.045 and 0.3 show grass tufts in the 22–60 m band with no visible ring at either end and no shimmer between frames. **Done** (captures `comb4-*`; frame-to-frame change in the 35–60 m band 1.75 levels against 1.20 without the clumps, 22–35 m 4.6 against 4.4: wind, not shimmer).
3. R9 skyline fringe on the hills (strip on the skyline seen from the focus, ragged top, hill colour, backlight glow). Check: into-sun and wide captures show a fuzzy grass edge on the crests, no floating strips or seams. **Done** (captures `fin3-*`, `fin2-*`).
4. Verify: captures against `far5-*`, frame time on desktop low/medium and Pixel 7 low within about 10 % of `main` (2662 / 4314 / 2562 ms), `npm run test:motion`, `npm run test:smoke`. Check: numbers here, tests pass. **Done.**
5. Docs (README World bullets, `docs/RESOURCES.md` §6: R8/R9 out of the options list, this file), push, PR with base `main` noting it is stacked on #16. Check: PR open, All checks passed green; merge when the owner says "merge it". **In progress.**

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

## Changes

- `horse`, branch `far-grass` (from `exposure` 3323221; uncommitted parts go in the next push):
  - `src/world/World.js` `buildHillFins()` (child of `this.hills`): about 5100 fins, one per convex hill edge off the plain, each a quad with both face normals and the edge midpoint as attributes. The vertex shader unfolds a fin only where one face turns toward the camera and the other away (±2°, all four corners decide alike, so no torn triangles), turns it across the view and sinks it 0.4 m. Fragment: ragged top 0.5–1.8 m (finest octave faded by `fwidth`) plus rounded brush crowns up to 2.8 m over the hills' brush, alpha to coverage; colour from the shared `HILL_COLOR` (`hillColor()`, factored out of `buildHills`), lit as the slope (`CANOPY_LIGHT`, unflipped vertex normal) with `gGlow` (new, default 1) raising the backlit glow up the fringe.
  - `src/world/World.js` `buildFarGrass()`: 15 % of the blade count as instanced fan-shaped combs (narrow base, 5 splayed spikes of uneven height, one in four with a seed stalk), mod-wrapped in a 58 m half-size tile around the focus. Drawn from the blades' ragged edge (`er`, same noise) to a ragged outer edge (`eo` about 45–56 m), thinned in sparse patches (`dens`). Toward the outer edge they shrink and take the ground's canopy colour, so they leave no ring. Lit with `CANOPY_LIGHT` and an up normal (`gFar` as the ground, `gCover` 1, cloud shadows past 40 m), so they match the ground and show only as texture; the blades' gust wind.
- `horse`, branch `exposure` (from `main` 1235f78):
  - `src/world/World.js`: `addSkyGain` patches both Sky materials (`texColor * skyGain`); `setTimeOfDay` sets `skyGain = SKY_E0 / sunE` (sunE as in Sky.js, so sky radiance now grows about as sunE^0.5), `world.light = sqrt(sunE / SKY_E0)` (1 at t 0.045), scales fog, haze and the env ground by `light`, and sets the incident-light meter `world.meter = light^-0.4` (`METER_SLOPE`).
  - `src/world/World.js`, distant grass (uncommitted until the next push):
    - Hills (`buildHills`): ring 180–1400 m; a fold attribute (`aFold`, Laplacian of the height over ±30 m) darkens and greens draws and pales crests; brush clumps; spotted rust patches; a screen-derivative bump (no tangents) faded edge-on; RPV bowl canopy light (`gFar` 1, `gCover` 1). The contour benches were removed (they aliased into dotted crests).
    - Ground: the near detail (thatch, dirt, straw) only runs inside `far < 1`; clump-scale noise in three octaves, each faded by its screen footprint (`fwidth`), so the plain keeps texture past the blades without shimmer; wind waves to the horizon, brighter where the grass leans away from the camera.
    - Cloud shadows (`wCloud`): noise on a layer 1500 m up, projected along the sun, drifting with the wind; on the plain beyond 40 m and on the hills.
    - Haze: one height-dependent haze (K 0.32, scale height 150 m) for blades, ground and hills, plus a fade to sky at the hill ring's edge (`HAZE_EDGE`).
    - Blades: the outer tile ends raggedly (edge noise fixed to the ground, whole clumps drop out, wider and shorter toward the edge); at least 1 px wide, the covered share goes to alpha with alpha to coverage (`uPx`, set per frame).
  - `src/main.js`: `applyExposure()` sets `toneMappingExposure = 0.62 · meter · 2^ev`, the bloom threshold (2.48 / exposure) and cap (`LOOK.bloomCap` 2 / exposure), and the grade's `uKey` (shadow lift stays the same on screen); the bloom high-pass passes only the light over the threshold, capped; film grain divided by `uKey` too; the Exposure slider is in stops (-2…+2); `__app.applyExposure`, `__app.LOOK` for tuning. Callers of `world.setTimeOfDay` must call `applyExposure()` after it.
- Merged before this task: #15 `grass` (merge commit 1235f78), see History.

## Verification

- `main` at 1235f78 (#15): all checks and Publish succeeded.
- From #15 (grass): frame time on software GL, desktop `low` 2662 ms, `medium` 4314 ms, Pixel 7 `low` 2562 ms (4 renders, relative only).
- Exposure, captures (scratch `lum.py`, 0–255; ground = lower half, sky = top third), base → now with slope 0.4:
  - orbit 0.045 (default): unchanged, ground 103, sat 0.41.
  - orbit 0.15: ground 150 → 113, all sat 0.21 → 0.33. orbit 0.3: ground 167 → 112, sat 0.11 → 0.29, sky clipped 0.4 % → 0. orbit 0.5: ground 112, sat 0.27. orbit 0.85: ground 139 → 102, sky clipped 5.9 % → 0, sat 0.18 → 0.31.
  - into 0.3: sky clipped 92 % → 0, sat 0.06 → 0.25. c2 0.3: sky clipped 42 % → 0, sat 0.08 → 0.29. into 0.045: the bloom veil over the horse is gone (clean backlit silhouette); bloom cap 2 leaves a soft glow on the ridge under the sun (cap 0.25: no glow; 1: barely).
  - Built app (no overrides) reproduces these exactly; orbit 0.045 equals `main` (ground 103.1, sat 0.53).
  - Slope 0 put midday ground at 128 (hazy); 0.55 at 106 (dim); 0.8 made noon darker than dawn.
- Distant grass (scratch `grass-check.cjs`, desktop medium; `far4`/`far5` against `fin`, `farbase`, `m04`):
  - orbit 0.045 (default): same light and colour; hills now show draws, brush and crests instead of smooth dunes. into 0.045 / 0.3 and c2 0.3: no glow on the hills, no veil. wide 0.3: hills textured but still pale at midday (overhead sun, little shading).
  - 1 px blades (R7): band 10–26 m mean luminance unchanged (119.0 / 133.1), no stipple; mean pixel change 2–2.5 levels.
  - No shader errors in any capture; still frame 42 calls.
  - Frame time (4 renders, software GL) against #15: desktop low 2766 ms (+3.9 %), medium 4191 ms (−2.9 %), Pixel 7 low 2344 ms (−8.5 %).
- Far grass (`far-grass`): clumps as in step 2. Skyline fins: far 0.045 and wide 0.3 show a fuzzy grass edge and rounded bushes in the saddles; into 0.045/0.3, c2 0.3 clean; no seams, floating strips or shader errors; 44 calls, +10k triangles. Frame time, same machine, everything on against clumps and fins hidden: desktop low 2928–2980 against 2811–2910 ms (+2–4 %), medium 4377/4607 against 4371/4377 (0 to +5 %), Pixel 7 low 2558/2629 against 2517/2598 (+1.5 %). The machine ran about 5 % slower than when `main` was timed. `npm run test:motion` and `npm run test:smoke` pass.
- Unverified: real GPU (all captures use software GL); the far grass in motion (wind waves, cloud drift, blade crawl) was not watched in real time; the research sources are search summaries only; cloud shadows start at 40 m (none on the near field or the horse); the horse's flank is darker at noon (sun overhead, grazing light), judged acceptable.

## Dead ends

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

Open the PR for `far-grass` (base `main`, stacked on #16 `exposure`; its diff shrinks once #16 merges), subscribe, wait for green, merge only when the owner says "merge it". PR #16 is green and also waits for "merge it"; merge #16 first.

Candidates after this task, from the roadmap:
- Grass leftovers: back faces flip the width-rounding term (minor); denser near-camera grass on `low`.
- Gallop trunk pitch: the footage's withers window rises about twice as much as ours (10.7% against 5.2%); needs a cleaner side-on gallop. Check a differential measure (withers minus croup) first.
- Quantise speed changes to the stride cycle.
- Pastern approaching horizontal at the gallop.
- Turn on the forehand (pivot about the forefeet) when turning on the spot.
- Chewing, lip movement, skin twitches at rest, muscle bulging under load.
- Dual-quaternion skinning or corrective shapes for volume loss at stifle and elbow.
- Forelimb and pelvis in the reach model, so fast-end duty factors reach published values.

## Subagent files

- None open. The distant-grass research (`docs/handover/far-grass-research.md`) was folded into `docs/RESOURCES.md` §6 and the README, then deleted.
