# Research: the back and the muscles in motion

Research report from 2026-12-02, made against `main` at 6dd6a55. The file:line references under "Before" are as of that commit; the rest name functions, which stay put. Scratch scripts and captures lived in a session scratch directory, written `<scratch>` here, which is not kept; each is described well enough to be rewritten. What was built is summarised in [MOTION-NOTES](../MOTION-NOTES.md) ("Back" and "Muscles").

## Scope

> one of the problems with this horse is that it's muscles do not move in unison, there should be more muscle movement, and it should flow naturally. now only e.g. leg muscles move, but back muscles do not move in unison.

## Before

### What moved the trunk

- **The whole `body` bone moved rigidly** (`Locomotion.js:448-501`): bob, pitch, roll (loaded side down), sway, lean and breathing.
- **Spine flexion was one signal**, `p.lumbar * cos(TAU*(phase-0.02))`, split across `lumbar` 0.4, `pelvis` 0.6 and `thorax` −0.25 (:503-511). At walk and trot it ran once a stride, so one diagonal landed flexed and the other extended: a left-right asymmetry.
- **Lateral bend came only from turning**, and it had the wrong sign: the lumbar, pelvis and thorax all yawed the same way. Trotting in a left turn the mid-trunk sat 9.5 mm to the left of the neck-to-tail chord, so the back was slightly counter-bent.
- **No spine segment rotated about its own axis.** The scapulae rotated only in the sagittal plane, and they hang from the thorax (`rig.js:180`), so the thorax could not move inside the shoulder sling.
- **Soft tissue was one vertical spring** (`this.jiggle`), masked to belly, flank and quarter in the coat shader: 0 at walk, 5–10 mm at canter and gallop.
- **No muscle changed shape anywhere.** The coat's vertex code only shaped the hair.

### Skin weights

The trunk is bound along `SPINE_CHAIN` (`anatomy.js:90-100`), weighted by `influence()` (`bake.js:328-382`), smoothed 14 times and cut to four bones. Measured per x-station, the back is in effect **three rigid blocks**: `body` (x 0..0.25, mid-barrel), `lumbar` (−0.05..−0.3) and `pelvis` (−0.3..−0.9); `thorax` drives only the withers and chest. The shoulder and quarter skin follows the leg bones. **This is why only the legs seemed to move**: the IK moved the shoulder and quarter skin, while the barrel, back, loins and belly rode rigidly on two bones.

### Trunk motion against published ranges

Forced gaits in Node, two strides at 240 Hz, peak to peak in degrees.

| Gait | Quantity | Model before | Real horse |
| --- | --- | --- | --- |
| walk 1.6 m/s | flexion, pelvis vs thorax | 2.2 | 4 thoracolumbar, about 7 per vertebra caudal to T10 |
| walk | lateral bending | 0.3 | up to 5.6 (cranial thoracic and pelvic), under 4 T17–L5 |
| walk | axial rotation | 0 (whole body 3) | 4 at T6 rising to 13 at the pelvis |
| trot 3.8 | flexion | 2.95, once a stride | 2.8–4.9, twice a stride |
| trot | lateral bending | 0 | 1.9–3.6 |
| trot | axial rotation | 0 (whole body 0.14) | 4.6–5.8 (3.1–3.3 at T10–T13) |
| canter 6.8 | flexion | 13.2 | 15.8 maximum |
| canter | lateral bending | 0 | 5.2 |
| canter | axial rotation | 0 (whole body 1.3) | 7.8 |

Flexion was about right at trot and canter, though the trot's pattern was wrong. Lateral bending and axial rotation, which are what make a back look alive, were missing.

## Literature

All of these are **search summaries**: the full texts on `pmc.ncbi.nlm.nih.gov` and `mdpi.com` could not be fetched from the session's network.

- **Faber et al. 2000**, Am J Vet Res 61:399 (walk, 1.6 m/s, bone-fixed markers T6–S3 and tubera coxae): flexion about 7° caudal to T10; lateral bending up to 5.6°, under 4° T17–L5; axial rotation 4° at T6 rising to 13° at the pelvis. Bending and rotation each have one peak and one trough a stride.
- **Faber et al. 2001**, Am J Vet Res 62:757 (trot, 4 m/s; via a Madbarn summary): flexion 2.8–4.9°, lateral bending 1.9–3.6° with one peak and trough a stride, axial rotation 4.6–5.8° (T10 3.1°, T13 3.3°). Flexion and rotation follow a "double sinusoidal" pattern.
- **Faber et al. 2001**, Equine Vet J Suppl 33:145 (canter, 7.3 m/s): maximum ranges flexion 15.8 ± 1.3°, lateral bending 5.2 ± 0.7°, axial rotation 7.8 ± 1.2°.
- **Audigie et al. 1999**, Equine Vet J Suppl 30:210 (trot): the back extends in the first half of each diagonal stance and flexes in the second, each angle under 4°, very repeatably. The trunk muscles mainly limit the motion rather than drive it.
- **A 2023 unridden-horse study** (cited in the summaries): thoracolumbar flexion 4° at walk and 9° at canter, pelvic pitch 7° at walk and 15–16° at canter; bending and pelvic yaw lowest at trot; on a 9 m circle the back bends 4–6° to the inside.
- **EMG.**
  - Longissimus: unilateral activity dominates cranially and at walk, pointing to lateral bending (Wakeling 2007); the ipsilateral side stabilises the column (Kienapfel 2018); onset and offset move earlier with speed (Robert, Valette & Denoix 2001).
  - Triceps: the long head from mid-swing to early stance, the lateral head from late swing to early or mid stance (Tokuriki 1989).
  - Supra- and infraspinatus: early to mid stance of the same fore (Aoki and Tokuriki 1984).
  - Gluteus medius: in hind stance, more in the trailing hind at canter (UCLan 2023). Biceps femoris and semitendinosus: stance and propulsion, rising steeply uphill.
  - Splenius: both sides in the diagonal stance at canter, for pitching.
- **Skin slide** (van Weeren 1990): at walk the skin over the distal scapula slides 1–4 cm and over the greater trochanter 13–17 cm; trot is similar.
- **Reasoned, not sourced:** at walk the pelvis tips toward the swinging hind's side, since the stance hind carries its hip and the other side hangs free, and each girdle turns to carry the swinging leg's side forward.

## Reference footage

Contact sheets from the clips labelled in [VIDEO-REFERENCE.md](../VIDEO-REFERENCE.md); descriptions only, no frames kept. The green-screen clips are AI-generated and were not used.

- **Gallop** (racehorse seg07 from 3.8 s, 30 fps, about 13 frames a stride). Gathered phase: the loins arch, the croup shortens and rounds, the belly tucks up with a crease behind the last rib, the triceps bunches behind the elbow and the shoulder stands upright. Extended phase: the back lengthens and flattens and the ribs show; a hard hamstring contour bulges behind the thigh; the shoulder blade tips forward and a brachiocephalicus ridge runs from the jaw to the point of the shoulder; the triceps goes long and flat. Nothing on the trunk stays still.
- **Canter** (seg06 from 1.8 s): the same alternation, softer. The back rounds as the leading hind comes under and lengthens through the leading fore's stance; the flank fold comes and goes.
- **Walk** (wha-03m50s from 5.0 s, close side-on): the crease behind the elbow slides fore and aft and deepens with each fore stride; the shoulder highlight rotates; the neck base swells as the fore protracts; the barrel swings.
- **Canter from behind** (seg09 from 3.5 s): the croup rolls, the quarters alternate in height and bulge on the pushing side.

## Techniques that fit this engine

A 41-bone SkinnedMesh baked in a worker, a coat shader through `onBeforeCompile`, WebGL2, phones.

| Technique | Cost | Payoff | Status |
| --- | --- | --- | --- |
| **A. Stride-locked spine**: girdle yaw, roll and flexion driven by the legs' phases on the existing bones | No bake or shader change; about 20 lines a frame | The largest: back, loins, croup and withers move with every step | Built |
| B. More spine bones (T13, L3) and re-weighting | Bake, cache, rig and hair-root changes | A smoother twist along the loins | Not needed: A's lumbar share gives most of it |
| **C. Per-muscle bulge**: a baked group, mask and gradient (one vec4, 16 B a vertex), activations in `uniform vec4 uMuscle[4]` | One accumulation in `influence()` and a gradient pass; about 15 ALU a vertex | Visible contraction, shading in phase | Built |
| D. Thoracic sling: the thorax sinks between the scapulae in fore stance | A few lines | The withers dip and the shoulder skin slides over the ribs | Next |
| E. Skin slide over scapula and trochanter | A masked tangential offset in the shader | Subtle at these sizes; textures swim | Low priority |
| F. Directional jiggle: a lateral spring from sway and roll, also at walk | CPU only, the shader already takes a vec3 | The belly sways at walk | Next |
| Corrective blend shapes | Authored shapes and morph textures | | Rejected with an SDF bake |

## What was built

**A. Stride-locked spine** (`Locomotion.js`, trunk section; gait keys `spineYawF/H`, `spineRollF/H` in `gaits.js` `NUMERIC_KEYS`).

- Each leg's wave is `cos(TAU*(psi - duty/2))`, +1 at mid-stance. `hindW` and `foreW` are half the left-minus-right difference, times the moving factor; at canter and gallop they follow the lead by themselves.
- Each girdle yaws to carry its swinging side forward and rolls that side down: the lumbar takes 0.4 and the pelvis 0.6 of the hind signal, the thorax all of the fore's, through critically damped 7 Hz followers.
- Flexion runs twice a stride at walk and trot (extended at each hind's mid-stance) and keeps the once-a-stride term at canter and gallop, cross-faded by the gait's surge harmonic. The lumbar spring runs at 7 Hz at walk and trot so the faster signal survives.
- The turn bend now takes `+bend` on the thorax and `−bend` on the lumbar and pelvis. Without a correction the thorax yaw swung the head 84 mm at canter, so the first three neck segments turn back against it (−0.6, −0.35, −0.15).
- Canter and gallop gains are larger because the two hinds land close together and `hindW` only reaches about 0.4.

**C. Muscle bulge** (`muscles.js`, `bake.js`, `coat.js`; cache v7).

- **Groups**: longissimus; gluteal; hamstring (biceps femoris, semitendinosus); quadriceps (with tensor fasciae latae); triceps; shoulder; neck (brachiocephalicus, serratus cervicis); pectoral (superficial and deep). The splenius is left out: it forms the crest, carries the mane and works with the head's pitch, not the fore's protraction.
- **Bake**: `influence()` adds each node's weight into its group; the shares are smoothed and skin more than 30 % on the tail bones gets none (the gluteal mask had reached onto the dock, under 9 of the 46 tail hair roots). A vertex belongs to its leading group if it leads the runner-up by 0.15. The mask is the surface distance to the nearest non-member, through a smoothstep over 6 cm, then smoothed; a mask of the share difference instead made a flat plateau with all the shading in a 1–2 cm rim. The gradient is a least-squares slope over the one-ring, in the tangent plane.
- **Shader**: injected after `beginnormal_vertex`, since three.js skins the normal before `begin_vertex`. The activation blends left (0–7) into right (8–15) across the midline over ±3 cm, so the longissimus has no seam. The normal tilts by `h * gradient` and the vertex moves out by `h * mask`, with `h` up to `uBulge`, 15 mm (10 mm was hard to see at canter; 20 mm outlines the hamstring sharply).
- **Activations** (`muscleTargets`): a sin² window over each group's own leg's stride, then `muscleGain` (walk 0.4, trot 0.7, canter 1.0, gallop 1.2) times the moving factor, eased at 25/s (15/s lagged at the gallop).

  | Group | Window (s = stance, w = swing, as a fraction) | Source |
  | --- | --- | --- |
  | gluteal | w 0.85 to s 0.7 | gluteus medius in stance (UCLan 2023) |
  | hamstring | w 0.7 to s 0.8 | propulsion; gallop footage |
  | quadriceps | w 0.6 to s 0.35 | reasoned: braces the stifle for landing |
  | triceps | w 0.6 to s 0.55 | Tokuriki 1989 |
  | shoulder | s 0 to s 0.6 | Aoki and Tokuriki 1984 |
  | neck | s 0.85 to w 0.5 | reasoned: the brachiocephalicus protracts the fore |
  | pectoral | s 0.3 to s 1 | reasoned: retraction and support late in stance |
  | longissimus | the concave side's bend plus half the lumbar extension | Wakeling 2007 |

- **Actions** (`Actions.js`) set an effort per region, 0–1 on both sides, which the activations take as a floor; the gait's own drive is 0 at a stand, so without it a kick or a rear moved no muscle.

  | Action | Hind (gluteal, hamstring; quadriceps × 0.7) | Fore (triceps, shoulder; pectoral × 0.7) | Back | Neck base |
  | --- | --- | --- | --- | --- |
  | kick | the kick envelope | 0.8 × the pose | 0.6 × the kick | 0 |
  | rear | full | 0 | full | 0.6 |
  | buck | the second hind's | 0.8 × that | 0.6 × that | 0 |
  | leap | full | 0 | 0.5 | 0.6 at the top of the leap |

- `preview.html?bulge=0.02` sets the size, `?bulge=0` turns it off for a before-and-after.

## Verification

- **Girdle angles** (`<scratch>/girdles.mjs`: world angles in the heading frame, two strides at 240 Hz, peak to peak in degrees; re-measured on the final branch with the same results).

  | Gait | Roll thorax / pelvis | Yaw thorax / pelvis | Flexion pelvis vs thorax |
  | --- | --- | --- | --- |
  | walk 1.6 | 4.5 / 12.2 (target 4 / 13; was 3 whole-body) | 5.5 / 5.7 (target up to 5.6; was 0.3) | 4.7, twice a stride (target 4; was 2.2) |
  | trot 3.8 | 3.3 / 4.8 (target 3.1–3.3 / 4.6–5.8; was 0.14) | 2.7 / 3.2 (target 1.9–3.6; was 0) | 3.1, twice a stride (target 2.8–4.9; was 2.95 once) |
  | canter 6.8 | 2.6 / 7.8 (target 7.8) | 4.5 / 4.7 (target 5.2) | 13.2 (target 15.8; unchanged) |
  | gallop 13.5 | 1.8 / 4.7 | 2.4 / 3.1 | 18.4 (unchanged) |

  At trot the back is most extended (−1.4°) at each hind's mid-stance and flexed between, as Audigie describes. At walk the pelvis yaw peaks a quarter stride before the thorax's, so the bend runs forward as a wave.
- **Turn bend** (`<scratch>/bend-avg.mjs`: the mid-trunk's offset from the neck-to-tail chord, mean over 2 s, + concave left). Straight: 1.8, −0.3 and −0.5 mm at walk, trot and canter (ranges ±13–19 mm through the stride). Left turn: 37.1, 35.1 and 22.4 mm, concave to the inside (was −9.5 mm at trot).
- **Sway** (p2p mm, head / croup, before → after): walk 71 → 60 / 37 → 69, trot 5 → 20 / 2 → 35, canter 20 → 28 / 7 → 55, gallop 5 → 16 / 2 → 36.
- **Mask** (`<scratch>/muscle-mask.mjs` at 12 mm cells, 59042 vertices, 32470 in no group): each group has 875–5650 vertices above 0.9; gradients average about 13 /m. The mask is 0 under every mane and tail root at the desktop cell size.
- **Activations** (`<scratch>/muscle-act.mjs`): peaks 0.36–0.39 at walk, 0.53–0.68 at trot, 0.53–0.86 at canter and 0.57–0.96 at gallop. The two sides alternate half a stride apart at walk; at trot each hind's gluteal and hamstring work with the opposite fore's triceps and shoulder; the longissimus peaks on the concave side. From a stand a kick takes the gluteals and hamstrings to 1.0, the triceps and shoulder to 0.8 and the longissimus to 0.6; a rear the hinds and longissimus to 1.0 and the neck base to 0.6. With no action a standing horse stays at 0.
- **Captures** (headless `preview.html?...&nohair` with a seeded `Math.random`, so the difference images show only the change): with A the croup tips to each side in turn at walk and trot where it stayed level before, and the whole trunk, quarters and neck differ between before and after at canter, not only the legs. With C the gluteal and hamstring masses stand out in stance and are gone in swing, the triceps and shoulder come and go, and from above the longissimus swells on both sides of the spine with no seam.
- **Repository checks**: `npm run test:motion` passes (mean IK error up by at most 0.12 cm and its maximum by at most 0.2 cm, stance slip and trunk acceleration unchanged, 20 freeform minutes with no NaN); `node tools/gait-timing.mjs` is unchanged; `vite build` and the size check pass (js 232.8 of 240 kB gzip with freeform); the browser smoke test runs in CI.

## Open questions

- **Signs that are reasoned, not sourced**: the swinging side drops, and each girdle turns to carry the swinging leg's side forward. If the full texts show otherwise, flip `spineRollH/F` or `spineYawH/F` in `gaits.js`; nothing else depends on them.
- Faber's "double sinusoid" for trot rotation is probably a third harmonic on top of the first (a symmetric roll holds only odd harmonics); A has only the first. The walk flexion phase is not confirmed.
- The whole-body roll (loaded side down) and the girdle roll (swinging side down) partly cancel at the pelvis; with a published phase, the whole-body roll at walk may want to go.
- **Bulge size is taste**: 15 mm at full activation, about 6 mm at walk. Try `preview.html?gait=canter&speed=6&nohair&bulge=0.02`.
- **The hamstring group is large** and swells as one mass. Splitting the biceps femoris and semitendinosus, the latter a little later, needs a ninth group (`uMuscle` to `vec4[5]`).
- The pectoral, neck and quadriceps windows, and the action efforts, are reasoned; change them in `muscles.js` and `Actions.js`.
- **Shadows** leave out the bulge (no `customDepthMaterial`, as for the jiggle); at 15 mm it does not show.
- **The bulge is a swelling only**: muscles do not shorten and the skin does not crease at their ends. D (thoracic sling) and F (lateral jiggle) are the cheap next steps.
