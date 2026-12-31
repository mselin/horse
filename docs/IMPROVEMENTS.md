# Improvements: what to build next

A ranked list of improvements across the horse's look, its motion, rendering and
performance, and the DevOps and security side. It was written on 2026-11-30
against `main` at ebd099e (#18), so every file:line below is as of that
commit.

Each item links to its full write-up in one of the reports in
[`docs/research/`](research/). Those write-ups give the evidence, exact code
changes, the verification plan and the sources:

| Report | Covers |
| --- | --- |
| [`look.md`](research/look.md) | coat, mane and tail, facial hair, eyes, muzzle, skinning, muscles |
| [`motion.md`](research/motion.md) | MOTION-NOTES gaps measured against published data; missing behaviours; learned and physics methods |
| [`render-perf.md`](research/render-perf.md) | bundle, bake, startup, draw calls and triangles; shadows, AO, AA, tone mapping, sky; WebGPU |
| [`devops.md`](research/devops.md) | the repository, Actions, dependencies, supply chain, Pages headers, CSP, CI quality |
| [`grass-popping.md`](research/grass-popping.md) | grass blades and far combs popping in and out of view (added later, against `main` at ccf667a): measured, with a fix (done in #23) |
| [`far-field.md`](research/far-field.md) | how games and web projects carry grass and open ground to the horizon, set against this scene (added 2026-12-22, against `main` at 87ca54e): a measurement step and nine ranked proposals, none implemented. The report ranks them 0 to 9; the ratings in the tables below were set when it was filed |
| [`setting.md`](research/setting.md) | a real place with wild horses for the scene to match (added 2026-12-31): seven places ranked, what the two leading ones would ask the scene to show, and the scene now against them. Every fact is from search summaries |

**How to read the ratings.** Impact / Effort / Risk.
- Effort: S is a day or less, M a few days, L a week or more.
- Risk is the chance of a visible regression or a broken build.

**Caveats.**
- Journal and most vendor pages could not be fetched from the research
  environment. Those sources are cited from search summaries and marked as such
  in the reports.
- All captures and timings come from software WebGL (SwiftShader), not a real
  GPU or phone. Frame times are relative.

## Owner-only actions (settings, not code)

These need an admin of the repository. They are not code changes, so no PR
can make them. Exact commands are in the linked sections.

| # | Action | Why | Detail |
| --- | --- | --- | --- |
| O1 | Take the `video-snippets` branch out of the public repository: keep a private copy, delete the branch, ask GitHub Support to purge the cached commits (4a58b5e, 2c19ab4, b7baeae). Add `*.webm`/`*.mp4` to `.gitignore` | 22 third-party clips, about 166 MB, are public under a GPL repository. This is a legal and licence exposure, not just hygiene | [devops 1](research/devops.md#1-take-the-video-snippets-footage-out-of-the-public-repository) |
| O2 | Turn on Dependabot alerts and security updates | Both are off today, so a vulnerable dependency raises no alert | [devops 3](research/devops.md#3-dependabot-turn-on-alerts-and-security-updates-and-watch-npm-with-a-cooldown) |
| O3 | Ruleset 27807252: drop the admin bypass (`always`) or set it to `pull_request`; require signed commits; allow merge commits only. Then turn off squash and rebase in the repository settings | Today an admin, or any token acting as one, can push straight to `main` or merge on red without a trace, so README.md:270-272 is not true | [devops 4](research/devops.md#4-make-the-ruleset-mean-what-the-readme-says) |
| O4 | Turn on CodeQL default setup (JavaScript/TypeScript and Actions) | Free static analysis of the site code and the workflow | [devops 5](research/devops.md#5-turn-on-codeql-default-setup-javascripttypescript-and-actions) |
| O5 | Turn on private vulnerability reporting (goes with a `SECURITY.md`, tier 1 below) | Gives reporters a private channel | [devops 9](research/devops.md#9-securitymd-and-private-vulnerability-reporting) |
| O6 | Check Pages "Enforce HTTPS", the `github-pages` environment's branch policy (`main` only), and the Actions settings (allowed actions, default token read-only, PR approval) | The research token got 403 on these, so they are unverified | [devops open questions](research/devops.md#open-questions) |
| O7 | Optional: delete the stale `feature/procedural-horse` branch | Fully merged, nothing on it | [devops 14](research/devops.md#14-small-hygiene-items-one-pr) |

## Tier 1: quick wins (S, low risk)

Each is a small PR. The order inside the tier is the suggested build order
(see also [Suggested first PRs](#suggested-first-prs)).

### DevOps and security

| Item | Impact | Where | Verify |
| --- | --- | --- | --- |
| **CI hardening PR** (done in `ci-hardening`; the deploy job keeps one retry, and three.js gets its own Dependabot PR). Deploy the `dist/` that was tested, from a deploy-only Pages job that never runs `npm` (today the Pages job runs `npm ci` and the build with `pages: write` + `id-token: write`, ci.yml:69-114). Do not cancel `main` deploys (`cancel-in-progress` only for PRs, ci.yml:12-14). `npm ci --ignore-scripts`, `npm audit signatures`, html-validate pinned in devDependencies (it floats today, ci.yml:29). Node from `.nvmrc` (24) via `node-version-file`, `engines >=22.12`. A bundle-size budget `test:size` (JS 240,000 / CSS 4,000 B gzip; today 225.6 kB / 1.8 kB). `dependabot.yml` for npm (monthly, 7/14-day cooldown, grouped). `SECURITY.md` | High (supply chain) | `.github/workflows/ci.yml`; target file in [devops Appendix A](research/devops.md#appendix-a-target-githubworkflowsciyml-proposals-2-7-8-10-12), linted clean with actionlint and zizmor; new `tools/size-check.mjs`, `.nvmrc`, `.github/dependabot.yml`, `SECURITY.md` | The PR's own run, then the first `main` deploy; actionlint |
| **Content-Security-Policy and referrer policy as `<meta>`** (done in `csp-hygiene`, with the strict `style-src 'self'`: lil-gui's stylesheet is loaded as a file, the CSS budget raised to 6,000 B; the smoke test also asserts the policy and fails on any `securitypolicyviolation`), generated at build time by a small Vite plugin: `default-src 'none'; script-src 'self' <hashes>; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'` | Medium (defence in depth) | `vite.config.js` (`cspMeta()` plugin); both HTML entry points | Already tried during research: the smoke test passes with 0 violations, and removing `blob:` makes it fail. See the CSP note under [interactions](#where-proposals-interact) |
| **Hygiene PR** (done: the licence, ci.yml comment and README table in #21; `rolldownOptions` (same `dist/` byte for byte) and `stats.js` without `innerHTML` in `csp-hygiene`; deleting the stale branch is O7): lockfile licence says MIT (package-lock.json:10) against GPL-3.0-or-later; `build.rollupOptions` → `rolldownOptions` (deprecated in Vite 8); the stale comment at ci.yml:54-55; the README CI table (it says only "All checks passed" is required; both it and "Build and browser smoke test" are); `stats.js` `innerHTML` → `textContent` | Low | see [devops 14](research/devops.md#14-small-hygiene-items-one-pr) | `npm run build`, CI |
| **Keep the smoke test's screenshots** as a CI artifact on every run (visual regression, step 1) | Medium: today a broken shader or lighting change passes CI if it logs no error | `tests/smoke.mjs`, an `upload-artifact` step | Download the artifact from the PR run |

### Motion

| Item | Impact | Where | Verify |
| --- | --- | --- | --- |
| **Lean into turns at the physical angle, about the ground** ([P2](research/motion.md#p2-lean-into-turns-at-the-physical-angle-about-a-ground-level-axis-high-s-risk-lowmedium)) (done in `motion-quick-wins`: 95 % of the ideal angle; the mean reach error on turns fell from 4.7 to 1.3 cm at the trot, 4.3 to 1.6 at the canter and 3.5 to 2.2 at the gallop; the outside hooves swing higher by their width × sin θ; the abduction clamp was not needed). Before: `leanT = -clamp(v·ω/g, ±0.5) × 0.55` (Locomotion.js:448), 7.2° where physics gives 12.8°, and the roll is about the trunk, so the hooves slide sideways. Use `atan(v·ω/g)` × ~0.95 and roll about the ground (shift the trunk by −H·sin θ, lower it by H(1 − cos θ), :469-471); widen the leg abduction clamp (±0.25, :607) if needed | High | `src/horse/Locomotion.js` | `npm run test:motion` (slip, reach); a turn capture from the front. Source: Brocklehurst, Weller & Pfau 2014 |
| **Gallop trunk pitch larger, growing with speed** ([P1](research/motion.md#p1-gallop-trunk-pitch-larger-and-growing-with-speed-high-s-risk-lowmedium)) (done in `motion-quick-wins`: `pitch` 0.095 → `pitchFast` 0.165 gives ±6.6/8.4/9.6° at 10/13.5/16 m/s, peak at 0.78; `nod` 0.5 → `nodFast` 0.7 keeps the head swing at ±19–20 cm; the fast-end keys are a `FAST_KEYS` map in gaits.js). Before: ours is ±3.5° (`pitch: 0.055`, gaits.js:147); published ±6.3° at 9 m/s to ±9.9° at 17 m/s. Add `pitchFast` (≈ 0.155, slow end ≈ 0.10) to the gallop and NUMERIC_KEYS (gaits.js:178-182), lerp it in `pitchT` (Locomotion.js:445); re-check `nod` 0.45 | High | `src/horse/gaits.js`, `src/horse/Locomotion.js` | `npm run gait-timing` (pitch ±6–7° at 10 m/s, ±9–10° at 16 m/s), `npm run test:motion`; tune with `?gp=pitch:0.1,nod:0.5`. Source: Wilson/Witte SICB abstract (search summary) |
| **Speed changes locked to the stride by leg loads** ([P5](research/motion.md#p5-speed-changes-locked-to-the-stride-by-leg-loads-medium-s-risk-low)) (done in `motion-quick-wins`: the gate fades in from 1 to 3 m/s and over a gait change, where the loads say little about the stride; time to a target speed within 0.1–0.2 s of before): step speed up only while the hinds carry load and down while the fores do | Medium | Locomotion.js:253-254 | `npm run test:motion` (trunk acceleration spikes), watch a walk → gallop → halt |
| **Pastern near horizontal at the gallop** ([P9](research/motion.md#p9-pastern-near-horizontal-at-the-gallop-medium-s-risk-lowmedium)) (done in `motion-quick-wins`: gallop `fetlockExt` 0.65 → `fetlockExtFast` 0.9, canter 0.5; fetlock 111/105/101° at 10/13.5/16 m/s, pastern 23/16/9° from horizontal; `bodyDrop` kept at 0.12): before, the pastern stays about 30° from horizontal; a speed-dependent `fetlockExtFast` (0.6 → 0.8–0.85) brings it to about 13°, with the fetlock following the leg's load (McGuigan & Wilson 2003) | Medium | `fetlockExt` gaits.js:141 (canter :93), Locomotion.js:602-606; check `bodyDrop` gaits.js:152 | `npm run gait-timing`, a hind-leg capture at mid-stance |

### Look

| Item | Impact | Where | Verify |
| --- | --- | --- | --- |
| **Close-range coat strands** that break the tile or wood-grain look ([look 3](research/look.md#3-close-range-coat-strands-break-the-tilewood-grain-look-medium--s--low)) (done in `look-shaders`: per-strand length, width and a turn of up to 10°; the gaps take light more than colour; a finest octave below about 0.3 mm a pixel; every octave fades by pixel footprint, so nothing switches on a dolly-in) | Medium | `src/horse/coat.js:148-262` | Captures `view=eyeclose\|hindlegs\|muzzle\|side`; a dolly-in to check nothing pops at the octave switch |
| **Lay-aware coat specular**: a highlight shifted along the hair lay and a coloured second lobe ([look 4](research/look.md#4-lay-aware-coat-specular-shifted-r-lobe-and-a-coloured-trt-lobe-medium--s--low)) (done in `look-shaders`: `RE_Direct_Coat` adds Kajiya-Kay R and tinted TRT lobes on the flow lifted 15°, GGX cut by 45 % on hair; flipping the lay now changes the render, mean diff 0.15 against 0.05 noise). Before, flipping the lay changed nothing | Medium | coat.js L346-355, L373-385 | `view=q34` with the lay flipped by a debug uniform must now differ; front- and back-lit pairs |
| **Facial hairs** lit, tapered and faded by coverage ([look 5](research/look.md#5-facial-hairs-as-lit-tapered-coverage-faded-strands-medium--sm--low)) (done in `look-shaders`: Kajiya-Kay lit lines, dark root to pale tip, white in a blaze; alpha = hair width / pixel size, tapering to 40 %; no distance fade) | Medium | `src/horse/FacialHairs.js:32-40`, `:158-209` | `view=muzzle\|eyeclose` |
| **Muzzle skin**: wrap diffuse, fine hairs, moist rim, mottling ([look 8](research/look.md#8-muzzle-skin-wrap-diffuse-fine-hairs-moist-rim-mottling-medium--s--low)) (done in `look-shaders` except the mottling: wrap diffuse round the terminator, sparse short hairs, moist nostril rims and lip line) | Medium | coat.js:301-309; anatomy.js:556-564 | `view=muzzle` |
| **A line across the upper neck** (seen 2026-12-30 in the mane's close-ups for `hair-self-shadow`, before and after that change: a thin line from the crest down behind the jaw, in front light and in side light. Probably where the head's finer mesh joins the body's at x = 1.0, `HEAD_CUT_X`; not confirmed) | Low–Med | `src/horse/bake.js`, `src/horse/stitch.js` | The main page at `?quality=high&nodemo&still&freeze`, the camera at the near side of the head and neck, the sun at 20° and at 90° of azimuth |

### Rendering and performance

| Item | Impact | Where | Verify |
| --- | --- | --- | --- |
| **Grass that grows and sinks instead of popping** (done in #23; `FADE_FN` in `src/world/World.js`) ([grass-popping](research/grass-popping.md#implementation-results)): each blade's on/off test becomes the distance at which it would switch, and the blade's height fades over 3 m centred on it; the same for the far combs (height × √s). Model: 0 pops at 60 and 30 fps (2,400–17,400 blade pops/s before), cover within 0.5 %, 23–29 % more blades through the vertex shader. Real renders (ID buffer, medium, 30 fps): popped pixels per second −95 % at a gallop chase and −99.5 % at a trot; what is left is tips rising from behind nearer blades. Cost in software WebGL: the grass alone +2 % on medium and +7 % on `low`; the whole frame on medium unchanged within noise | High (the owner's top complaint about the grass) | `src/world/World.js` `FADE_FN`, `buildGrass`, `buildFarGrass` | `node tools/grass-pop-check.mjs` (0 pops; `hard` for the old tests); GPU and phone frame time still to measure |
| **Overlap startup work** (done in `startup-hair-lod`; `src/horse/cache.js`, `horse.worker.js`, `loadHorseMesh` in `Horse.js`, `compileScene` in `src/main.js`) ([P3](research/render-perf.md#p3-overlap-startup-work-indexeddb-speculative-worker-async-shader-compile-worker-side-cache-write)): one IndexedDB connection opened before the renderer; the bake worker starts at once unless a `localStorage` hint says the mesh is cached; the worker writes the cache itself and keeps the 3 most recently used meshes; shaders compile with `compileAsync` while the mesh loads. Software WebGL, 4 cores, 2 rounds: cold first frame 0.4–1.0 s earlier on average (the bake still dominates), ready → first frame 1.0–1.15 s → 0.35–0.45 s; warm loads unchanged within noise (2.6–3.0 s). `main` re-baked on 2 of 6 warm loads (the page-thread cache write was cut off), the branch on none; switching quality and back loads from the cache | Medium–High (warm and cold start) | `src/main.js`, `src/horse/cache.js`, `src/horse/horse.worker.js` | The scratch `load.mjs` timing; GPU and phone timing still to measure, where parallel shader compile should gain more |
| **Hair LOD by screen size, and a thinner shadow-only hair** (done in `startup-hair-lod`; `lodRange`, `Hair.lod`, `makeMesh` in `src/horse/Hair.js`; `?nohairlod` turns it off) ([P2](research/render-perf.md#p2-hair-lod-by-screen-size-plus-a-thinner-shadow-only-hair)): once a strand is under 0.6 px, only the first k strands are drawn (at least a quarter), widened by 1/k with their coverage kept, the last 4 % fading; the shadow map draws 35 % of the strands through `onBeforeShadow`, widened. Shadow hair −64 % on every quality (low 308,800 → 112,468 triangles); at the default view 79 % of the strands are drawn and the frame's triangles fall 17–20 % (low 1,309,299 → 1,048,561, high 3,077,561 → 2,551,239); at 20 m 29 %. Captures match by eye at every quality and distance; close-ups draw every strand | High on GPU-bound devices (S–M) | `src/horse/Hair.js` | `render/hairlod.mjs` (scratch) triangle counts and captures; GPU and phone frame time still to measure |
| **Contact occlusion of the horse on the ground and grass** (done in `contact-occlusion`; `OCC_FN` in `src/world/World.js`, `occluders()` in `Horse.js`: three trunk spheres, a head sphere and four leg cylinders darken the ambient light of the ground and grass within 3.5 m) ([P6](research/render-perf.md#p6-analytic-contact-occlusion-of-the-horse-on-the-ground-and-grass)): analytic sphere/capsule AO from the hooves and belly (Quílez; McGuire). Grounds the "floating hooves" | Medium (S–M) | `src/world/World.js` ground and grass shaders (World.js:373, :604); sphere and capsule uniforms from the horse's bones | Captures of hooves on the ground standing and at the walk |
| **Far-field evidence set** ([far-field 0](research/far-field.md#proposals)) (done in `far-field`, except the timings: `node tools/far-field-check.mjs` renders 54 stations and 12 short sequences on software WebGL and prints luminance, colour spread, three scales of contrast and frame-to-frame change per band of ground distance; two runs give the same numbers to the last digit. Frame time on a real GPU and a phone is still unmeasured; [results](research/far-field.md#what-was-built-proposals-0-1-2-and-6)): fixed camera stations (standing, 12 m and 25 m up) on all three qualities and at several times of day, a short sequence from a moving camera, and frame time on one real GPU and one phone. It ships nothing; the far-field items below are judged with it | High (three later decisions rest on numbers nobody has) | `tests/smoke.mjs` (stations and a sequence), a metric script under `tools/`, results under `docs/research/`; timings from the overlay on key F (`src/stats.js`) | Per distance band: cover, luminance standard deviation and fine contrast per station, and frame-to-frame luminance difference as the shimmer measure |
| **Fade the blades' own colour contrast into the canopy colour before they end** ([far-field 1](research/far-field.md#proposals)) (done in `far-field`: over 0.4–0.82 of the reach a blade's colour and light go over to what the ground under it shows, through functions the ground, the far clumps and the blades share; on the way the blades' coverage turned out to leak into the canvas alpha, which the `grade` pass now closes. Fine contrast in the last blade band, medium, 12 m up: 9.33 → 1.63, frame-to-frame change under a moving camera 11.87 → 2.88, no band worse; 0.8 kB; [results](research/far-field.md#what-was-built-proposals-0-1-2-and-6)): per-blade colour variation, seed-head colour and clump darkening scale down with distance and finish before the nearest ragged end, as the normals already do. No new varying; about 0.1–0.25 kB (estimate) | High (the owner's complaint that the layers "feel too different in different distances") | `src/world/World.js` blade fragment colour (World.js:716-740), driven by the ramp in `vGUp.x` (:693), whose far end should follow the quality's reach instead of a fixed 26 m | Fine contrast becomes a ramp instead of falling from 9–12.5 to 0.4–0.5 within about 60 rows; `node tools/grass-pop-check.mjs` unchanged; smoke baselines renewed on purpose |
| **Give the far plain low-frequency structure** ([far-field 2](research/far-field.md#proposals)) (done in `far-field`: one world-fixed field, `wLand`, puts stands of bronze bluestem and greener swales 60–250 m across on the ground, the far clumps, the blades and the foot of the hills. At 90–180 m the spread of colour rises by 38 % and of luminance by 8 %, shimmer and the near field are unchanged; 0.4 kB. The cloud shadows were left as they are; [results](research/far-field.md#what-was-built-proposals-0-1-2-and-6)): brightness and hue variation hundreds of metres across, in the hills' vocabulary (bluestem stands, greener draws), each term under the existing derivative fade; cloud shadows carry the largest scale. About 0.2–0.4 kB (estimate) | Medium–High (most of it shows from raised cameras; at standing height the band is 20–38 pixel rows) | `src/world/World.js` ground canopy colour and cloud terms (World.js:399-422), reusing `hillColor` (:202-221) | Luminance standard deviation past the blade end rises from 11 while the shimmer measure does not; the colour still matches the hills at the 180 m join |
| **Haze colours from the sky** ([far-field 4](research/far-field.md#proposals)) (done in `far-horizon` as a narrower change: the haze's sun glow now follows the real angle to the sun instead of the compass bearing, so under a high sun the hills below it are no longer sandy (red over blue on the crests toward a 60° sun 1.49 → 0.98) and the low-sun glow stays. The two colours are not sampled from the sky: away from the sun the haze already has the sky's hue, and the horizon sky is brighter than the haze at most bearings, so matching it would pale the hills. No bytes; [results](research/far-field.md#what-was-built-next-proposals-3-4-and-5)): when the time of day changes, sample the sky's horizon colour toward and away from the sun and set the two haze colours from it; the present constants stay as the fallback. About 0.2–0.4 kB (estimate) | Medium (the one frame there is shows no fault; the gain is at other sun angles) | `setTimeOfDay` in `src/world/World.js` (World.js:344-345) | At each time-of-day preset and eight azimuths, the last ground row and the hill crests against the sky row above them |
| **Raise the camera's near plane from 0.05 m** ([far-field 6](research/far-field.md#proposals)) (measured in `far-field` and **not done**: far views differ in at most 140 of 921,600 pixels between 0.05, 0.1 and 0.15 m, so 0.05 m shows no depth fault to cure, while at 0.1 m a close orbit already cuts the horse open; [results](research/far-field.md#what-was-built-proposals-0-1-2-and-6)): a 24-bit depth step at 1.4 km is about 2.3 m with the near plane at 0.05 m and 0.4 m with it at 0.3 m (arithmetic, not measured) | Low (preventive; no depth fighting is on record) | `src/main.js:118`; the orbit's minimum distance is 0.3 m (:325) | Orbit to the minimum distance and look for clipping on the horse (settle for 0.1–0.15 m if any shows); watch the hill fins from a moving camera before and after |
| **The floor between the tufts reads as grass** (the owner's goal of 2026-12-30, "fully visible grassy fields"; done in `grassy-ground`: the floor is a mat of short green grass over litter in the colours of the blades' lower halves, the canopy colour comes in only over 5 to 24 m from the camera, thin patches are the same lawn near and far, and the blades are green low down; no geometry added; [results](research/far-field.md#the-floor-the-ground-between-the-tufts-2026-12-31-grassy-ground)) | High (on load the field read as tufts on sand) | `GROUND_FN`, `buildGround` and the blades' colour in `src/world/World.js` | `node tools/far-field-check.mjs` on both builds; `node tools/perf-check.mjs dist --against` the build of `main`; the page as it loads at each quality level |
| **Trees: woods on the hills** (the owner's goal of 2026-12-30, "trees"; done in `hill-woods`: trees in the draws and on the slopes turned from the midday sun, with a ragged edge of single trees and crowns on the skylines, as shading and the skyline's fringe, no geometry added; and a ruled line of light and shade up one hill, the seam of the hills' mesh, is gone; [results](research/far-field.md#woods-on-the-hills-2026-12-31-hill-woods)) | High (the hills read as dunes, and the scene had no tree) | `HILL_COLOR`, `buildHills` and `buildHillFins` in `src/world/World.js` | `node tools/perf-check.mjs dist --against` the build of `main`, three runs; `node tools/far-field-check.mjs` on both builds; the page as it loads at each quality level, and at noon and in the evening |
| **Birds: an eagle soaring over the plain** (the owner's goal of 2026-12-30, "maybe birds, hares and other species"; done in `soaring-eagle`: one flat shape of 26 triangles on a banked circle 150 m out, in the sky of the page as it loads; one draw call; [as built](research/setting.md#the-scene-now-against-the-two)) | Medium (the plain had no animal but the horse; both candidate places have a large eagle) | `src/world/Eagle.js`, made and moved by `World` | `node tools/perf-check.mjs --against` the build of `main`, three runs; the bird close up from three sides and in the page as it loads, on a computer and a phone; its heading, bank and speed over ten minutes of flight |

## Tier 2: bigger steps (M)

| Item | Area | Impact / Effort / Risk | Where | Why now, and what to watch |
| --- | --- | --- | --- | --- |
| **Ship a precomputed, quantised bake** per quality ([P1](research/render-perf.md#p1-ship-a-precomputed-quantised-bake-for-each-quality)) (done in `precomputed-bake`, with our own codec rather than meshopt: 16-bit channels predicted from earlier neighbours, gzip, 1.4 MiB `low` to 3.0 MiB `high`, no WebAssembly; `tools/bake.mjs`, `src/horse/bakefile.js`). Proposed: meshopt-encoded, 1.0 MiB (`low`) to 2.1 MiB (`high`) gzip, replaces the 6–12 s first-visit bake | render | High / M / Low–Med | new `scripts/bake.mjs` → `public/bake/`; `src/horse/Horse.js:12-42`; keep the worker bake as the fallback | Generate in CI, in the build job before the smoke test (see [interactions](#where-proposals-interact)). Pixel-compare against the worker bake |
| **Centres-of-rotation skinning** ([look 1](research/look.md#1-optimized-centres-of-rotation-cor-skinning-high--m--risk-lowmed), Le & Hodgins 2016) instead of linear blend: no collapse at the elbow and stifle, no DQS bulge. Closes the MOTION-NOTES known gap on skinning (done in `cor-skinning`: `src/horse/cor.js`, p\* baked as an 8-bit offset, `?lbs` for A/B in one page; carpus at a 79° bend 0.885 → 0.994 of its rest distance, hind fetlock 0.879 → 0.943) | look, motion | High / M / Low–Med | `bake.js` after the weights (L328-382), `Horse.js:72-85`, `coat.js` L415-431, a body `customDepthMaterial`; bump `cache.js:16` | Elbow and stifle captures at `gallop&t=2.0`; distance-to-bone ratio by `applyBoneTransform` |
| **Sharp-SDF normals plus load tension** ([look 2](research/look.md#2-sharper-muscle-and-tendon-shading-from-a-sharp-sdf-normal-bake-plus-load-tension-medhigh--sm--low)): a second SDF gradient per vertex with the muscle blend sharpened (smin k × 0.35) gives a shading normal and groove depth, like a baked normal map; a per-leg `uTension` from the stance phase raises the definition under load (done in `sdf-normals`: the per-leg load rides in `uMuscle` 16–19) | look | Med–High / S–M / Low | `bake.js` around L161-189; `coat.js` `NORMAL_MAIN` L311-319 and AO L293-298; bump `cache.js:16` | The silhouette must stay pixel-identical; only shading changes |
| **Acceleration and braking posture** ([P4](research/motion.md#p4-acceleration-and-braking-posture-with-a-speed-dependent-acceleration-limit-high-m-risk-medium)): acceleration limited by pitch at low speed and power at high speed, `a_up(v) = min(a0, Pm / max(v, 1))`; pitch with acceleration; hinds under and croup down when braking (Williams et al. 2009) (done in `accel-brake-posture`: walk to canter pitch +2.5°, croup 33 mm down braking from canter) | motion | High / M / Med | Locomotion.js:253, :445 | `npm run test:motion`; a standing-start capture |
| **Gallop footfalls spread with speed** ([P3](research/motion.md#p3-gallop-footfalls-spread-with-speed-constant-aerial-time-overlaps-reaching-zero-high-sm-risk-medium)): constant aerial time (about 0.116 s, Witte, Hirst & Wilson 2006), `phaseFast` ≈ {LH 0, RH 0.14, LF 0.35, RF 0.54}. Needs the hind half of the reach model (P10) for hind duty 0.21 (done in `gallop-footfalls` on the real hind duty, 0.18: `phaseFast` {LH 0, RH 0.16, LF 0.335, RF 0.52}, one suspension a stride of 113–124 ms from 9 to 17 m/s, was 116 → 163 ms) | motion | High / S–M / Med | gaits.js:137, :185; Locomotion.js:352 | `npm run gait-timing` (aerial time flat with speed) |
| **Standing life** ([P6](research/motion.md#p6-standing-life-flies-skin-twitch-stomps-ears-driven-by-attention-weight-shift-breath-mediumhigh-m-risk-low)): flies, skin twitch, stomps, ears driven by attention, weight shift, breath (done in `standing-life`: one fly pressure, 0.25 by default, drives swishes, twitches, stomps and turns to the flank at the published rates; dozing, ear flicks, breath 12/min, the resting hind changes every 30–120 s) | motion | Med–High / M / Low | Locomotion.js:427-433 (hind cock), :672 (swish), :701 (head), :715 (ears); skin twitch in the coat.js skinning hook | Watch 60 s of standing; nothing repeats on a short period. One "fly pressure" option drives the published rates |
| **Adaptive pixel ratio** from frame time ([P4](research/render-perf.md#p4-adaptive-pixel-ratio-from-frame-time)), PerformanceMonitor-style with hysteresis; hair LOD as a second knob (done in `hoofbeats-and-resolution`: 0.6–1 × the quality's pixel ratio, a step down that gains under 5 % is undone; hair LOD follows the resolution by itself; not yet tried on a real phone) | render | High (weak phones, 4K) / M / Med | new `src/adaptive.js`; main.js:54 | Perf overlay on a real phone; no oscillation |
| **Mane and tail self-shadowing** ([look 6](research/look.md#6-mane-and-tail-self-shadowing-analytic-first-then-an-opacity-map-medhigh--s-then-m--low-then-med)): analytic first, then an opacity map (the analytic step done in `hair-self-shadow`, 2026-12-30: a strand loses the sun by its depth in its own lock and, in the tail, in the whole bundle, so the tail has a lit side and a dark side. Open: the opacity map, for locks that shade each other and for the rim glow of back-lit hair) | look | Med–High / S then M / Low then Med | `hairPoint`, `GuideGroup.bundleDepth`, `Hair.light` and `RE_Direct_Hair` in `src/horse/Hair.js` | Mane captures front- and back-lit |
| **Mane and tail volume**, flyaways and colour along the strand ([look 11](research/look.md#11-mane-and-tail-volume-flyaways-colour-along-the-strand-medium--s--low)) | look | Medium / S / Low | Hair.js:445-448, :687-691 | Mane and tail captures |
| **Eye**: iris parallax and refraction, wet lid line, pigmented margin ([look 7](research/look.md#7-eye-iris-parallax-and-refraction-wet-lid-line-pigmented-margin-medium--sm--low)) | look | Medium / S–M / Low | `src/horse/Eyes.js:36-62` | `view=eyeclose` from three angles |
| **Visual regression, step 2** ([devops 11](research/devops.md#11-visual-regression-keep-a-screenshot-of-every-run-first-then-compare)): compare the smoke screenshots against stored baselines with a tolerance (done in `screenshot-baselines`: the computer and phone frames without overlays, 4×4 and 8×8 block averages, against `tests/baselines/`; a coat 12 levels lighter fails, film grain and an ear flick do not; candidates go to the artifact and, as base64, to the log, and `tools/baselines-from-log.mjs` makes baselines from a CI log) | devops | Medium / M / Low–Med | `tests/smoke.mjs` | Deliberately change a colour on a branch: CI must fail |
| **Chunked grass with frustum culling** and a cheaper far blade ([P5](research/render-perf.md#p5-grass-chunked-outer-tile-with-frustum-culling-and-a-cheaper-far-blade)). Partly done in `grass-evenness`; chunks done in `grass-uniformity`: 4 m squares on a world grid, density falling as 1/d past 8 m, squares out of view skipped. Medium blades now reach 37–44 m (was 24–31) and look even from near to far; SwiftShader frames are 11–20 % slower and GPU cost is unmeasured. Still open: a cheaper blade for the far squares | render | Medium / M / Low–Med | `src/world/World.js` `buildGrass` | Triangles and frame time looking away from the horse |
| **Test the far combs against their absence**, then retire or rework them ([far-field 3](research/far-field.md#proposals)) (measured in `far-horizon`: **they stay**. At eye height they carry the upright texture on past the blades, `fine` on `medium` at 45–60 m 5.2–7.6 with them and 2.5–4.6 without, and without them a smooth band starts at about 45 m; from 12 m and 25 m up they change nothing that shows. Nothing changed in the code; [results](research/far-field.md#what-was-built-next-proposals-3-4-and-5)) | world | Medium / S–M / Med | `buildFarGrass` (World.js:840-986) | They cover 44 % and then 15 % of their band and add almost no measurable texture; `far-field-check.mjs --hide combs` shows them darkening the ground by 6–12 levels over 38–58 m at eye height and by at most 1 from above. Removal returns bytes and one draw of about 76,000–222,000 triangles (estimate). Low grazing views are the risk: upright cards are what the flat ground cannot show. The evidence set exists now (`--hide blades,combs`) |
| **Trace why the hills look like pale domes**, then set the haze amount on purpose ([far-field 5](research/far-field.md#proposals)) (done in `far-horizon`: haze is 13–39 % of a hill pixel, as the formula says, and the hills are not brighter than the last of the plain. They lacked contrast: every slope kept 0.3 of the sun, so they shaded as smooth domes. A slope turned from the sun now loses the sun's share, which gives the hills relief at low sun; the haze amount stays as it is. No bytes; [results](research/far-field.md#what-was-built-next-proposals-3-4-and-5)) | world | Medium / S–M / Low | Hill material (World.js:1024-1066); haze at :288 and :178 | The haze formula gives 11 % at 180 m to 61 % at 1.4 km, and the hills look paler than that. First switch to try: `scene.environmentIntensity = 0`, because in three.js r187 the environment map lights Lambert materials ([lead](research/far-field.md#added-when-filing-the-environment-map-lights-the-far-layers), untested). The tracing itself ships nothing |
| **Fit the blade program into 8 varying rows** ([far-field 7](research/far-field.md#proposals)) (done in `grass-8-rows`: the blades needed 10 rows, two of them for varyings whose values three.js's chunks dropped unread. With those two chunks out the program needs exactly 8, and Firefox 162 with resist fingerprinting links all 48 programs of the page where it refused 4. No pixel is computed differently and no bytes were added. The smoke test now counts the rows of every program as a browser that reports 8; [results](research/far-field.md#what-was-built-after-that-proposal-7)) | render | Low–Med / M / Med | Blade fragment shader (World.js:903-921); the count in tests/support/varying-rows.mjs | Firefox with resist-fingerprinting allows 8 and the grass was left out there; it is also the precondition for any later blade-side feature in that mode. The program has no room left: a new varying has to take the place of an old one |
| **Fit the coat into 8 varying rows** ([far-field, the coat in 8 rows](research/far-field.md#the-coat-in-8-rows)) (done in `coat-8-rows`: the coat needed 12 rows and needs 8. Occlusion and curvature ride in two free fourth components, the bitangent is a cross product at the pixel, the soft shadow's dither is seeded from the view position, and the shadow coordinate is worked out at the pixel. Firefox 162 with resist fingerprinting links all 48 programs and draws the markings, and the plain coat is removed. Where the limit is the real one, under 0.6 % of a close-up's pixels change, along the dithered edge of the horse's own shadow) | look | Low–Med / M–L / Med | The three changed chunks at the end of src/horse/coat.js; the count in tests/support/varying-rows.mjs | Firefox with resist fingerprinting drew a plain coat, without markings, sweat and dirt. The coat has one free component left. Three chunks of three.js r187 are changed by their wording, so an upgrade of three.js has to look at them: the smoke test fails if one no longer matches |

## Tier 3: large or later

| Item | Area | Rating | Note |
| --- | --- | --- | --- |
| SDF-projected pose correctives ([look 10](research/look.md#10-sdf-projected-pose-correctives-and-muscle-bulge-high--l--med) = [motion P13](research/motion.md#p13-muscle-bulge-under-load-and-skinning-volume-lowmedium-ml-risk-medium)) | look, motion | High / L / Med | After CoR skinning; one item, not two. The muscle bulge part is done ([research/muscles.md](research/muscles.md)) |
| Silhouette fuzz, a "fin-lite" shell pass ([look 9](research/look.md#9-silhouette-fuzz-a-fin-lite-shell-pass-medhigh--m--risk-med-on-phones)) | look | Med–High / M / Med on phones | `medium`/`high` only, after hair LOD and adaptive DPR give headroom |
| Reach model: scapular pivot, pelvis, pitch at touchdown ([P10](research/motion.md#p10-reach-model-scapular-pivot-pelvis-and-pitch-at-touchdown-medium-m-risk-medium)) | motion | Medium / M / Med | Closes the duty-factor known gap. The hind half was measured in `gallop-footfalls`: the hip barely moves fore-aft in hind stance, so the gallop's hind duty (0.18 against 0.21) needs a different trunk motion, not a better reach estimate. The fore half (scapula) is open |
| Grazing posture and chewing ([P7](research/motion.md#p7-grazing-posture-and-chewing-medium-ml-risk-medium)) (done in `grazing`: a shader jaw in place of a jaw bone, `src/horse/jaw.js`; bites, rotary chews and steps between bites at the published rates; the grass parts round the lowered muzzle) | motion | Medium / M–L / Med | Lips stay sealed while chewing and part only at a bite, on a dark gap; no licking |
| Pivot turns about the forehand or haunches ([P8](research/motion.md#p8-pivot-turns-about-the-forehand-or-haunches-medium-m-risk-medium)) | motion | Medium / M / Med | |
| Turn speed limit, slowing into turns ([P11](research/motion.md#p11-turn-speed-limit-and-slowing-into-turns-lowmedium-s-risk-low)) | motion | Low–Med / S / Low | Lateral acceleration cap about 3.7 m/s²; pairs well with P2 |
| Gallop end-of-stance slide ([P12](research/motion.md#p12-gallop-end-of-stance-slide-lowmedium-s-risk-low)) | motion | Low–Med / S / Low | The other known gap |
| Sliding stop and rollback ([P14](research/motion.md#p14-sliding-stop-and-rollback-low-m-risk-medium)), slopes ([P15](research/motion.md#p15-slopes-low-l-risk-medium)) | motion | Low / M–L / Med | |
| Coat colours, whorls, sweat ([look 12](research/look.md#12-coat-colour-region-scaled-dapples-grey-ageing-sooty-and-pangaré-lowmed--s--low), [13](research/look.md#13-more-whorls-and-partings-and-optional-quarter-marks-lowmed--s--low), [14](research/look.md#14-sweat-clumping-streaks-dried-salt-lines-foam-where-skin-rubs-lowmed--s--low)) | look | Low–Med / S / Low | Cheap, but only after the coat itself (look 3, 4) is right |
| Faster bake: several workers, cheaper per-vertex passes ([P7](research/render-perf.md#p7-faster-bake-multiple-workers-and-cheaper-per-vertex-passes)) | render | Medium (High without P1) / M–L / Low | Mostly redundant once the bake ships precomputed |
| Prairie behind the loader ([P8](research/render-perf.md#p8-render-the-prairie-behind-the-loader)); tone-mapping A/B ([P9](research/render-perf.md#p9-tone-mapping-ab-switch-aces-agx-neutral)); shadow radius at `low` ([P10](research/render-perf.md#p10-shadow-fine-tuning-radius-at-low-and-possibly-a-tighter-box)); coalesce PMREM rebuilds ([P11](research/render-perf.md#p11-coalesce-pmrem-rebuilds-while-the-time-of-day-slider-is-dragged)); bundle hygiene, lazy lil-gui ([P12](research/render-perf.md#p12-bundle-and-caching-hygiene)); Hillaire sky ([P13](research/render-perf.md#p13-optional-hillaire-sky-view-lut-instead-of-preetham)) | render | Low–Med / S–M | Each a small PR when wanted; tone mapping needs the owner's eye |
| Signed build provenance ([devops 12](research/devops.md#12-signed-build-provenance-for-the-published-files)), OpenSSF Scorecard ([devops 13](research/devops.md#13-openssf-scorecard)) | devops | Low / S | After the CI hardening PR |
| Hill skyline fringe for ridges running toward the camera | world | Low / S–M | From the earlier roadmap; not re-researched |
| Cheaper far blade, morphed before the swap and kept off the 16 m density boundary ([far-field 8](research/far-field.md#proposals); the open rest of render P5) | render | Low–Med / M / Med | About 0.5–1 kB (estimate), so a budget raise. Only if the evidence set shows a phone bound by vertex work, not by fill |
| Real relief: one static mesh of doubling rings with the height in the vertex shader, in place of the flat quad and the hill ring ([far-field 9](research/far-field.md#proposals)) | world | High / L / High | The only change that gives the far field more screen area. Several kB, so a deliberate budget raise, and it touches blade and comb placement, the horse's footing, the shadow box and the skyline fins. Only if the owner wants rolling ground; start from measured phone timings |

## Where proposals interact

- **CSP and the shipped bake.** The meshopt decoder that the precomputed bake
  needs instantiates WebAssembly (checked in
  `node_modules/three/examples/jsm/libs/meshopt_decoder.module.js`). With a CSP
  in place, `script-src` then needs `'wasm-unsafe-eval'`. This is expected
  but not tested; the smoke test would catch it. Not needed after all: the
  bake ships in our own format (`src/horse/bakefile.js`), inflated by the
  browser's `DecompressionStream`, so the CSP is unchanged. The files are
  about 40 % larger than meshopt's estimate (16 bits for every channel, where
  the estimate had 8 for some); 16 bits keep mats, veins and AO free of
  banding.
- **CSS budget and a strict `style-src`.** One CSP option drops
  `'unsafe-inline'` for styles by loading lil-gui's stylesheet as a file
  (`injectStyles: false`). That file is 3,234 B gzip, which with today's
  1.8 kB would break the 4,000 B CSS budget; raise it to about 6,000 B if
  that option lands. Done in `csp-hygiene`: CSS 4.5 of 6.0 kB. Loading the
  file also showed that `src/style.css` had targeted `.lil-gui.root`, a class
  lil-gui 0.21 no longer sets (it is `.lil-root`), so the panel's brown theme
  had never applied; it does now.
- **JS budget.** The meshopt decoder adds about 7.5 KiB; a lazy lil-gui saves
  about 7.7 KiB. The 240,000 B budget has room for both. In
  `precomputed-bake` the decoder is 2.4 kB in the worker, and the worker
  loads the bake, the anatomy and the cache code (17 kB) only when there is
  no file; the budget counts all chunks, so it went to 245,000 B, while a
  visit that gets the file downloads about 224.6 kB.
- **Screenshots before look work.** Look changes are mostly shader changes,
  which pass CI unseen today. Land the smoke screenshots (tier 1) before the
  look batch, and the baseline compare before CoR skinning (CoR was compared
  with `?lbs` in one page instead; the committed baselines came after it, in
  `screenshot-baselines`).
- **Bake in CI.** The precomputed bake belongs in the build job, before the
  smoke test and the upload that the CI hardening PR introduces, generated
  rather than committed. Every bake-changing item (CoR skinning, sharp-SDF
  normals, correctives, whorls) regenerates it and bumps `v` in
  src/horse/cache.js:16.
- **Hair is shared.** Hair LOD and the shadow-only hair (render P2) change
  what the mane self-shadowing (look 6) and the silhouette fuzz (look 9)
  build on. Do render P2 first. Adaptive DPR (render P4) can use the hair LOD
  factor as a second knob.
- **One muscle item.** Look 10 and motion P13 are the same work; CoR
  skinning (look 1, done) closed the skinning known gap in MOTION-NOTES. The
  bulge itself is built (a baked muscle map driven per stride, see
  [research/muscles.md](research/muscles.md)); the pose correctives remain.
- **Gallop timing.** Motion P3 was built on the real hind duty (the hind half
  of P10 found no more reach without a different trunk motion). A change to
  the gallop's trunk motion or hind duty must keep the footfall overlaps at
  17 m/s above zero (`npm run gait-timing`), or a second suspension opens.
  P1 (pitch) changes the reach the IK sees, so re-run `npm run test:motion`
  limits after it.

## Suggested first PRs

The grass-popping fix ([grass-popping](research/grass-popping.md)) is done
(#23).

1. CI hardening (deploy the tested `dist/`, `--ignore-scripts`, signatures,
   pinned html-validate, `.nvmrc`, size budget, Dependabot config,
   `SECURITY.md`), with the owner actions O1–O6 alongside (done, #21).
2. CSP `<meta>` and the hygiene items (done, #25).
3. Smoke-test screenshots as artifacts (done, #26).
4. Motion quick wins: lean (P2, and fix MOTION-NOTES), gallop pitch (P1),
   load-gated speed steps (P5), pastern (P9) (done, #28).
5. Startup overlap (render P3) and hair LOD with shadow hair (render P2)
   (done, #32).
6. Look shader batch: coat strands, lay-aware specular, facial hairs,
   muzzle (look 3, 4, 5, 8) (done in `look-shaders`; muzzle mottling left).
7. Precomputed bake (render P1) (done in `precomputed-bake`, with our own
   codec, so no `'wasm-unsafe-eval'`).
8. CoR skinning and sharp-SDF normals (look 1, 2), with screenshot baselines
   (CoR done in `cor-skinning`, compared against `?lbs` in one page; the
   normals and load tension done in `sdf-normals`, compared against `main`
   with the silhouette pixel-identical; the baselines done in
   `screenshot-baselines`).
9. Acceleration and braking posture (motion P4), then gallop footfalls with
   the hind reach model (P3 with P10) (posture done in `accel-brake-posture`;
   footfalls done in `gallop-footfalls`, the hind reach measured and left to a
   trunk-motion change).
10. Standing life (motion P6) and contact occlusion (render P6) (standing
    life done in `standing-life`; contact occlusion done in
    `contact-occlusion`, subtle by design because the scene's ambient light is
    a small share; phone GPU ms still unmeasured).
11. Grazing and chewing (motion P7) (done in `grazing`, with a shader jaw
    rather than a jaw bone).
12. Far field ([far-field](research/far-field.md#proposals)): the evidence set first (proposal 0), then
    the blade contrast fade and the far-plain structure (1 and 2) judged
    against it (done in `far-field`; the near plane (6) was measured and
    left at 0.05 m; frame times on a real GPU and a phone are still open).

## Found while the source was restyled

On 2026-12-25 every module got its opening prose and the order of its
explanation (`.claude/rules/source-style.md`). That change altered no
statement (`tools/same-code.mjs` shows it), so what the reading turned up was
listed here and not fixed. The defects and the left-over code were dealt
with the day after, in `restyle-findings`; the structure and the numbers
below are open. Places are given by name, not by line.

### Likely defects (fixed in `restyle-findings`)

| Item | Where | What was wrong, and what was done |
| --- | --- | --- |
| **The trunk was outside the mesh's cache key** | `anatomy.js`, `sculptKey` in `cache.js`, `tools/bake.mjs` | `sculptKey` hashes each node's `def`, and the trunk's `Loft` node had none: a change to the trunk's stations changed neither the baked file's name nor the IndexedDB key, so a browser that held a mesh under the key kept the old trunk. The trunk now has a `def` (its stations and options), a station made one centimetre wider changes all three keys, and the bake refuses a node without one. The keys changed once with this, so every browser fetches the mesh again; the mesh itself is the same |
| **The scapula's spring stepped by a fixed 1/60 s** | `solveLeg` in `Locomotion.js` | Every other spring took the frame's `dt`. The near fore's scapular swing at a gallop was 39.4° at 30 frames a second, 48.0° at 60 and 48.7° at 144; with `dt` it is within 0.4° of 48.0° at all three. At a trot it was 19.6°, 22.4° and 23.3°, and is within 0.3° of 22.4°. At 60 frames a second nothing changes, and `tools/motion-check.mjs`, which steps at 60, prints the same report |
| **`--json` printed a line of text after the report** | `tools/motion-check.mjs` | `motion check passed` followed the JSON, so the output did not parse. With `--json` the line is left out: the exit code says the same |
| **The copy's tile-wrap fade sat half a band out** | `comb()` in `tools/grass-pop-check.mjs` | `ramp()` centres a fade on its edge and the shader in `buildFarGrass()` starts this one there. The copy now does as the shader. The tool prints the same output as before in both of its modes: on its five camera paths the tile wrap decides no comb |
| **A factor turned the wrong way in the sweat's chest region** | `COLOR_MAIN` in `coat.js` (`float chest`) | The region's far edge along the body was written as `smoothstep(0.8, 0.85, rp.x)` where its neighbours have the edge turned round (the neck, the girth and the flank each end with `1.0 - smoothstep(...)`; when the line was first written, in 3d6c648, they had the edges in falling order and this one in rising order). So the region was 0.05 m² at the very front of the breast, and the shoulder stayed dry between a wet neck and a wet girth. Turned round it is 0.49 m² over the shoulder and the side of the chest (7.7 % of the skin). It shows only on a sweating horse: frames of the dry horse are the same to the bit, at `sweat=1` 0.6 % of a whole-horse frame's pixels change and 37 % of the shoulder close-up's |
| **"From EMG" above the hamstrings' window** | `muscles.js` | The comment now gives the gallop footage as that window's source and UCLan 2023 for the gluteal, as `docs/research/muscles.md` does |
| **Stale statements about the baked file** | `docs/research/render-perf.md`, "P1" | Dated corrections stand under the status lines: format 3, 8 to 16 bits a channel, today's file sizes, and what really waits for the worker's bake |
| **"Current state" was behind the code** | `docs/research/look.md` | A dated note at its head names the two statements that no longer hold (the body's depth material, the coat's hair lobes) |

Still as it was: the file and line references in this document's "Where"
columns and in the research reports are those of the commits they were
written against (each report says which).

### Left over (deleted in `restyle-findings`)

What was set or exported and read by nothing is gone, each after a search
over `src`, `tools` and `tests`: the values in `Locomotion.js`, `gaits.js`
(the blended `phase`, which only fed the next blend), `Hair.js`,
`FacialHairs.js` (`cross`, `setColor`), `jaw.js` (the JavaScript `jawMove`),
`World.js`, `rig.js` (`WITHERS_HEIGHT`) and `Actions.js` (the getter
`stepping`), the `Torus` primitive of `sdf.js`, and the `export` on 20 names
that only their own module uses. The
unused-code analyzer listed 24 unused exports and lists one. The page's
JavaScript went from 253.4 kB to 253.2 kB: 253.5 kB with the fixes alone,
and 0.3 kB less without the values that were set and never read. The build
had already dropped the exports that nothing imported.

Left on purpose:

- `OP_INT` in `sdf.js`. No node uses it, but it names the third branch of the field's evaluator.
- `index.html`: the caption `#tcTrick` is never written by `src/touch.js` and always reads "go". That may be meant.
- The analyzer also lists 14 class members: the eight actions that `Actions.js` calls by name, `param` of the three primitives, `Eyes.update`, `Eyes.toFrame` and `BoneRotations.skinPoint`. All are called, in ways it cannot follow.

### Structure

| Item | Where | What |
| --- | --- | --- |
| **One home for the copied helpers** (S to M) | `rng` in `Eyes.js`, `Hair.js`, `FacialHairs.js`; `mulberry` in `World.js` and `tools/grass-pop-check.mjs`; the pivots `SHOULDER` and `HIP` in `Actions.js` and `Locomotion.js`; the mouth line of `jaw.js` repeated in `FacialHairs.js`; `octNormal` and `basis` repeated inline in `decodeBake` (`bakefile.js`) | Move them to `src/util/` (`.gates/helper-dirs`) and import them. It is a code change, so it wants the smoke test and the size budget. It also frees the places below |
| **Places the restyle could not reorder** | `turnAbout` in `Locomotion.js`; `transferWeights` and the one-line comment in the occlusion loop of `bake.js`; `rng` in the three modules above; `mulberry` in `World.js`; the noise functions in `tools/grass-pop-check.mjs`; one comment line in `Actions.js` | The duplication gate counted them as new clones though no statement changed (below). They stand where the base had them, or where the gate accepts them, and each module's opening gives the order as it is |
| **The duplication gate reads a move as a new clone** (owner's call: it is a guardrail) | `tools/gates/run`, `.gates/jscpd.json` | jscpd's baseline knows a clone by the tokens of its two fragments. A comment or a blank line added inside a match shorter than five lines, a duplicated function that moves, or other functions reordered between two matching places changes which tokens are reported, and the gate fails a change that altered no code. Read from jscpd's source and tried on copies of `bake.js`. A gate that compared the duplicated lines' count, or took `tools/same-code.mjs` as proof for a change of comments and order only, would not |
| **The sculpt shipped twice** (done in `sculpt-out-of-page`, 2026-12-30) | `src/horse/sculpt.const.js`, `cache.js`, `coat.js`, `vite.config.js` | The main bundle carried the whole of `anatomy.js` and `sdf.js`, because the page took the nostril's frame from the sculpt and hashed the sculpt for the mesh's key, and the worker's build had its own copy. Now the build runs `sculpt.const.js` and the page gets the sculpt's name and the nostril's frame as literals; the key of a mesh is that name and the cell size. The page's JavaScript went from 253.2 kB to 245.1 kB, so the budget has 8.9 kB of room. The development server's page still builds the sculpt, as it must to bake one that was just edited. The build stops if the sculpt is in the page's script again ([render P1](research/render-perf.md)) |
| **`Horse.js` holds two ideas** (M) | `Horse.js` | It gets the mesh (`loadHorseMesh`, `bakeInWorker`) and it assembles the horse (`Horse`, `buildSkeleton`). The rule gives one idea to a module, and the split is a code change |
| **218 comment lines ship inside shader strings** | `World.js` 120, `coat.js` 72, `Hair.js` 20, `FacialHairs.js` 5, `cor.js` 1 | They count against the size budget (8.1 kB is left: the sculpt went out of the page's script and the hair's own shadow came in). Moving the long ones beside the strings, or stripping GLSL comments in the build, wins some of it back. It changes the strings, so it was left out of the restyle |
| **No test for `tools/same-code.mjs`** | `tools/` | It was run by hand on every module. A case with a moved function, a moved `const` and a changed literal would hold it |
| **`tools/size-check.mjs` is not restyled** | `tools/size-check.mjs` | It is a guardrail path (`.blast-radius-critical`), so its restyle is a pull request of its own for the owner |
| **`preview.js` reaches into the eyes** | `preview.js`, `Eyes.js` | `?blink=` writes `horse.eyes.blink.next`, `.t` and `.amp` directly. A method on `Eyes` would say what it does |

### Numbers with no recorded origin

Where a document or a commit says that a number was measured, taken from a
source or tuned by eye, the comment beside it now says so and names the
document. Many numbers have no such record: the presets' colours and the
material's defaults in `coat.js`, the stiffness, damping and collider sizes in
`Hair.js`, the landmarks and band widths in `jaw.js`, the blink's hold and the
saccades in `Eyes.js`, the sky's settings and the hills' heights in
`World.js`, the limiter and the envelopes in `audio.js`, the devices' numbers
in `tools/adaptive-check.mjs`. Their comments give the unit and what the
number does, and nothing about where it came from. The owner knows which were
tuned by eye; one pass with that knowledge closes the gap.

## Keep as it is

The reports checked these against current practice and recommend no change:

- **Rendering:** one shadow box, MSAA 4× with alpha-to-coverage hair, no
  SSAO or N8AO (the baked AO and the planned analytic contact AO cover it),
  the Preetham sky with the shared haze, PMREM rebuilt only on change, no
  OffscreenCanvas, 44 draw calls
  ([render-perf](research/render-perf.md#what-is-already-good-keep)).
- **Look:** veins over thin skin that rise with exertion; the coat's hair
  micro-detail at mid-distance; dust, sweat and lather driven by the gait
  history; Marschner-style hair lobes on alpha-to-coverage ribbons; the eye
  anatomy (horizontal pupil, corpora nigra, third eyelid); nostril flare and
  soft-tissue jiggle; the white socks
  ([look](research/look.md#already-good-keep)).
- **DevOps:** SHA-pinned actions on their latest releases, a read-only
  default token, `persist-credentials: false`, job timeouts, a reproducible
  build (byte-identical to the live site), no third-party requests at run
  time, secret scanning with push protection, every commit on `main`
  verified. Not recommended: SRI (same-origin files), CODEOWNERS (one owner),
  Renovate (its extras do not pay with 4 direct dependencies), Lighthouse CI
  (on software WebGL it would score SwiftShader, not the app).
  Permissions-Policy, X-Frame-Options and HSTS cannot be set on GitHub Pages
  ([devops](research/devops.md#considered-and-not-recommended-or-already-good)).

## Verdicts

- **WebGPU and TSL: not now; look again in the second half of 2027.**
  - Firefox on Android and Samsung's Xclipse GPUs do not ship WebGPU yet.
  - Every `onBeforeCompile` material (coat, hair, grass, ground, hills) would
    need rewriting in TSL, which is L+ effort.
  - It adds about 111 KiB gzip, and the measured gains for this scene are
    small. The node API is still changing.
  - A cheap trial when the time comes: the grass alone through
    `WebGLNodesHandler`.
  - Detail: [render-perf verdict](research/render-perf.md#verdict-webgpurenderer--tsl).
- **Learned motion: keep the locomotion procedural.**
  - The usable systems and data are non-commercial or research-only, so they
    cannot ship in a GPL project. That covers AI4Animation/MANN/DeepPhase,
    its dog data, LaFAN1, PFERD, VAREN, and the hSMAL model. The VHDC
    dataset's CC BY-SA 3.0 claim is unverified.
  - Borrow the techniques instead: inertialization, phase-synced speed
    changes, stop and distance matching, a ground-reaction-driven trunk.
  - Detail: [motion survey](research/motion.md#5-survey-learned-data-driven-and-physics-methods).

## Open questions for the owner

- **Target devices.** Which phones must run `low` at 30 fps? This sets the
  budget for hair LOD, adaptive DPR and silhouette fuzz.
- **Bake files.** Ship them, generated in CI (recommended), or commit them?
- **Look.** Is silhouette fuzz acceptable on `medium`/`high` only? CoR
  skinning or DQS? Coat colour presets? Tack (bridle, saddle) at some point?
- **Tone mapping.** Keep ACES at exposure 0.62, or A/B AgX and Neutral and
  pick by eye?
- **The hair's own shadow.** Are the two densities right to your eye
  (`BUNDLE_DENSITY` and `LOCK_DENSITY` in `Hair.js`)? The tail now has a dark
  side and gets about half the direct light it had, on average.
- **Repository.** Delete the footage branch and ask for the cache purge
  (O1)? Bypass mode for the ruleset (O3)? Should local commits be signed?
- **Which place should the scenery match?** The research recommends the
  northern high plains of Kosciuszko National Park (treeless snow-grass
  plains ringed by snow gums; brumbies with Thoroughbred blood), then the
  South Unit of Theodore Roosevelt National Park (mixed-grass plateau and
  badlands), which the scene as it stands is nearer to. The shape and cover
  of the hills, the grass's palette, the trees and the smaller animals wait
  for it ([setting](research/setting.md#the-choice)).
- **May the script's size budget be raised for trees and animals?** 7.3 kB
  of 254 kB is left (`tools/size-check.mjs`).
- **Flat prairie or rolling ground?** On a flat plain at standing height
  everything past 100 m is about twenty rows of pixels. Far-field proposals
  0 to 6 make that band coherent in tone and structure; only real relief
  (proposal 9, a rebuild with a budget raise) makes it larger.
- **Network access for future research sessions.** Journal hosts, docs.github.com,
  vite.dev, hstspreload.org and tuf-repo-cdn.sigstore.dev were not reachable;
  allowing them would let sources be read in full instead of from search
  summaries.

Each report also lists its own open questions:
[look](research/look.md#open-questions),
[motion](research/motion.md#open-questions),
[render-perf](research/render-perf.md#open-questions),
[devops](research/devops.md#open-questions),
[far-field](research/far-field.md#open-questions).
