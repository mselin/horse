# Handover: trunk and muscle motion

Status: milestone 4.
- **A (stride-locked spine)** is built, measured and committed locally, with a head-steadying follow-up.
- **C (muscle bulge)** is built, measured and committed locally, with a fix that keeps it off the tail.
- **D and F** are designed, not built.

Branch `muscle-motion`, a worktree from main 6dd6a55. Commits, oldest first:
1. fc12c51 (A)
2. becbf64 (head)
3. ad13450 (this handover)
4. 7c8c948 (C)
5. 857aeef (C, dock fix)
6. this handover update

Nothing is pushed and no PR is open; the owner's "merge when green" rule waits until someone pushes this branch.

## Assignment

> one of the problems with this horse is that it's muscles do not move in unison, there should be more muscle movement, and it should flow naturally. now only e.g. leg muscles move, but back muscles do not move in unison.

## Findings

### 1. What deforms the trunk today

All of these are in `src/horse/Locomotion.js` unless another file is named. Line numbers in sections 1-3 are for main 6dd6a55, before the changes below.

- **The whole `body` bone moves rigidly** (:448-501): bob `y`, pitch, roll, sway, lean and breathing.
  - Roll is `p.roll * (loads.R - loads.L)` (:461), so the loaded side goes down.
  - Pitch is load-driven at walk and trot, and stride-locked (`rockPeak`) at canter and gallop (:457-460).
- **Spine flexion** (:503-511) is one signal, `lumbT = p.lumbar * cos(TAU*(phase-0.02))`.
  - It is split across three bones: `lumbar` Z 0.4, `pelvis` Z 0.6 and `thorax` Z -0.25.
  - The pelvis bends 1.25 x `lumb` relative to the thorax.
  - At walk and trot it runs once per stride. So one diagonal (or hind) lands flexed and the other extended, which is left-right asymmetric.
- **Lateral bend comes only from turning.**
  - The formula is `bend = yawRate*0.12 + 0.6*(rollT - roll)` (:505). On a straight line it is about 0 (measured below).
  - **Bug:** the `lumbar`/`pelvis` Y and the `thorax` Y all take the same sign (:506-511), so the front and back of the trunk yaw the same way. That is not a C-curve.
  - Measured in the body frame, trotting at steer 1 (yawRate 1.06, `mmwork/bend-sign.mjs`), neck0 moves 21 mm left and tail0 58 mm right.
  - The mid-trunk sits 9.5 mm left of the neck0-tail0 chord. So in a left turn the spine is slightly convex to the inside: counter-bent, and mostly a yaw of the trunk on its legs.
- **There is no axial rotation of any spine segment** (pelvis X rotation is only the idle hind-leg cock, :508).
- **The scapula rotates only in the sagittal plane**, following the hoof (:644).
  - `scap_*` is a child of `thorax` (`src/horse/rig.js:180`), so the thorax cannot move inside the shoulder sling.
- **Soft tissue is one vertical spring, `this.jiggle`** (:191, :484). It is pushed by the trunk's vertical acceleration.
  - It is applied in the coat vertex shader after skinning, masked to belly, flank and quarter (`src/horse/coat.js:422-430`), and set in `src/main.js:489`.
  - It is vertical only. It is 0 at walk, 5-10 mm at canter and gallop, and absent from `preview.js`.
  - There is no `customDepthMaterial`, so shadows ignore it.
- **No muscle bulge, contraction, skin slide or corrective shape exists anywhere.** `coat.js` VERT_MAIN only shapes the hair (:420).

### 2. Skin weights

Measured with `mmwork/weights.mjs`, which bakes and takes the mean weight per x-station.

- The trunk is bound by `SPINE_CHAIN` (`src/horse/anatomy.js:90-100`). Its knots are pelvis at x -1.2 and -0.62, lumbar at -0.32, body at -0.03, and thorax at 0.3 and 0.8.
- Weights come from `influence()`, which gives each node `r^2` (`src/horse/bake.js:328-382`). They are then smoothed for 14 iterations at 0.55 (`bake.js:55`) and cut to the top 4.
- The back is in effect **three rigid blocks**:
  - `body` x 0..0.25 (mid-barrel)
  - `lumbar` x -0.05..-0.3
  - `pelvis` x -0.3..-0.9
- `thorax` drives only the withers and chest.
- The shoulder and upper arm skin follows `scap_*`/`humerus_*` (x 0.3-0.7). The thigh and quarter skin follows `femur_*` (x -0.4..-0.9).
- **This is why only the legs seem to move.** The leg IK visibly moves the shoulder and quarter skin, while the barrel, back, loins and belly stay rigid on `body`/`lumbar`.

### 3. Trunk motion measured

Measured with `mmwork/trunk-angles.mjs`, which forces each gait in Node and records 2 strides at 240 Hz. Literature values are ranges of motion; they are listed under section 4.

| Gait | Quantity | Model now | Real horse |
| --- | --- | --- | --- |
| walk 1.6 m/s | flexion-extension, pelvis vs thorax | 2.2 deg p2p | 4 deg thoracolumbar, about 7 deg per vertebra caudal to T10 |
| walk | lateral bending | 0.3 deg | up to 5.6 deg (cranial thoracic and pelvic), under 4 deg T17-L5 |
| walk | axial rotation | 0 relative; whole body 3 deg p2p | 4 deg at T6 rising to 13 deg at the pelvis |
| trot 3.8 | flexion-extension | 2.95 deg, once per stride | 2.8-4.9 deg, twice per stride |
| trot | lateral bending | 0 | 1.9-3.6 deg |
| trot | axial rotation | 0; whole body 0.14 deg | 4.6-5.8 deg (3.1-3.3 at T10-T13) |
| canter 6.8 | flexion-extension | 13.2 deg | 15.8 deg maximum |
| canter | lateral bending | 0 | 5.2 deg |
| canter | axial rotation | 0; whole body 1.3 deg | 7.8 deg |
| gallop 13.5 | flexion-extension | 18.4 deg | no data found |

So flexion is about right at trot and canter, though its trot pattern is wrong. Lateral bending and axial rotation, which are what make a back look alive, are essentially missing.

### 4. Literature

All of these are **web search summaries**. Fetching the full texts failed: `pmc.ncbi.nlm.nih.gov` and `mdpi.com` are not on this environment's network allowlist (ENOTFOUND), and they would need to be allowed to check the numbers.

- **Faber et al. 2000, Am J Vet Res 61:399 (walk, 1.6 m/s, bone-fixed markers, T6-S3 and tubera coxae).**
  - Flexion-extension about 7 deg caudal to T10.
  - Lateral bending up to 5.6 deg (cranial thoracic and pelvic), under 4 deg T17-L5.
  - Axial rotation rises from 4 deg at T6 to 13 deg at the pelvis.
  - Lateral bending and axial rotation each have one peak and one trough per stride.
- **Faber et al. 2001, Am J Vet Res 62:757 (trot, 4 m/s).** Via the Madbarn summary:
  - flexion-extension 2.8-4.9 deg
  - lateral bending 1.9-3.6 deg, one peak and one trough per stride
  - axial rotation 4.6-5.8 deg (T10 3.1, T13 3.3)
  - flexion-extension and axial rotation follow a "double sinusoidal" pattern.
- **Faber et al. 2001, Equine Vet J Suppl 33:145 (canter, 7.3 m/s).** Maximum ranges are flexion-extension 15.8 +/- 1.3 deg, lateral bending 5.2 +/- 0.7 deg and axial rotation 7.8 +/- 1.2 deg.
- **Audigie et al. 1999, Equine Vet J Suppl 30:210 (trot).**
  - The back extends in the first half of each diagonal stance and flexes in the second half; each angle moves less than 4 deg.
  - The timing is very repeatable. The trunk muscles mainly limit the motion rather than drive it.
- **A 2023 unridden-horse study (cited in the summaries).** Thoracolumbar flexion-extension is 4 deg at walk and 9 deg at canter, and pelvic pitch is 7 deg at walk and 15-16 deg at canter. Lateral bending and pelvic yaw are lowest at trot. On a 9 m circle the back bends 4-6 deg toward the inside.
- **EMG.**
  - Longissimus: unilateral activity dominates cranially and at walk, which points to lateral bending (Wakeling 2007).
  - The ipsilateral longissimus stabilises the column (Kienapfel 2018).
  - Onset and offset move earlier with speed (Robert, Valette & Denoix 2001).
  - Triceps long head: active from mid-swing to early stance; the lateral head from late swing to early or mid stance (Tokuriki 1989).
  - Supra- and infraspinatus: active in early to mid stance of the ipsilateral fore (Aoki/Tokuriki 1984).
  - Gluteus medius: active in hind stance; the trailing hind at canter shows more activity and retraction (2023 UCLan study).
  - Biceps femoris and semitendinosus: stance and propulsion, and they rise steeply uphill.
  - Splenius: active bilaterally in the diagonal stance at canter, for pitching.
- **Skin slide (van Weeren 1990).** At walk, skin over the distal scapula slides 1-4 cm, and over the greater trochanter 13-17 cm. Trot is of the same magnitude.
- **Reasoned, not sourced.**
  - At walk the pelvis tips toward the swinging hind's side, because the stance hind carries its hip and the other side hangs free (riders describe the back dropping on the side of the stepping hind).
  - The back is concave toward the swinging hind, which carries that hip forward, while the barrel swings toward the stance side.

### 5. Reference footage

Contact sheets are in `mmwork/sheets/`. These are descriptions only; no files were copied into the repository. The green-screen clips are AI-generated and were not used.

- **Gallop: racehorse `seg07` from 3.8 s.**
  - 30 fps, every frame, about 13 frames per stride (2.3 Hz).
  - Gathered phase (hinds under the belly, fores folded; frames 3-5, 16-18, 28-29):
    - the loins arch and the croup shortens and rounds
    - the belly line tucks up and a crease runs down the flank behind the last rib
    - the triceps bunches behind the elbow, and the shoulder stands more upright.
  - Extended phase (fores reaching, hinds pushing back; frames 7-10, 20-23):
    - the back lengthens and flattens, and the ribs show as light stripes (serratus and intercostals)
    - a hard hamstring contour (biceps femoris and semitendinosus) bulges behind the thigh
    - the shoulder blade tips forward, and a brachiocephalicus ridge runs from the jaw to the point of the shoulder as the fore reaches
    - the triceps goes long and flat.
  - Every region changes shape every stride. Nothing on the trunk stays still.
- **Canter: racehorse `seg06` from 1.8 s.**
  - 30 fps, about 15 frames per stride.
  - It shows the same alternation, softer: the back rounds as the leading hind comes under, and lengthens through the leading fore's stance.
  - The flank fold appears and disappears, and the shoulder highlight moves with the scapula.
- **Walk: `wha-03m50s` from 5.0 s, close side-on dark bay.**
  - 25 fps, about 25 frames per stride.
  - The clearest view of the trunk. The crease behind the triceps and elbow, over the ribs, slides fore and aft and deepens with each fore stride.
  - The shoulder highlight rotates, and the neck base (brachiocephalicus and serratus cervicis) swells as the fore protracts.
  - The barrel swings, and the withers rise and fall against the crest.
- **Rear view, canter: racehorse `seg09` from 3.5 s.** The croup rolls and the two quarters alternate in height. The hindquarter mass bulges on the pushing side.

### 6. Techniques that fit this engine

The engine constraints: a 41-bone SkinnedMesh baked in a worker, a coat shader via onBeforeCompile, WebGL2, and it must run on phones.

| Technique | Cost | Payoff | Risk |
| --- | --- | --- | --- |
| **A. Stride-locked spine motion** on the existing bones: girdle yaw, roll and flexion driven by leg phase | No bake, no shader, no cache bump. About 20 lines of CPU per frame | The largest. The back, loins, croup and withers move with every step in the right phase | IK reach at the hips (the pelvis roll moves the hip joints about 2 cm); motion-check covers it |
| **B. More spine bones** (T13, L3) and re-weighting | Bake change, cache `v` bump, rig and Hair root changes, 2 more bones | A smoother twist along the loins | Medium: touches the rig, the weights, Hair.js and the IK parents. A gives most of this already, because the lumbar takes 40 % |
| **C. Per-muscle bulge**: a baked per-vertex muscle id and mask plus the mask's surface gradient (1 vec4 = 16 B/vertex), `uniform vec4 uMuscle[4]` (16 values) | Bake: one accumulation in `influence()` plus a gradient pass. GPU: about 15 ALU/vertex, 1 attribute. Cache `v` 6 to 7 | Visible contraction: the triceps, hamstrings, gluteals, longissimus and brachiocephalicus swell and shade in phase | Seams where two groups meet (as built: the mask rises over 6 cm from each group's rim). Bulges stay out of the shadow pass |
| **D. Thoracic sling**: the thorax sinks between the scapulae in fore stance (offset `scap_*` by the opposite of a thorax drop) | No bake. A few lines | The withers dip and the shoulder skin slides over the ribs | Small. Watch the IK reach of the fores |
| **E. Skin slide over the scapula and trochanter** | A vertex-shader offset along the surface, masked, from scap/femur angle uniforms | Realistic, but subtle at these sizes | Swimming textures, with dapples and hair direction. Low priority |
| **F. Directional jiggle**: extend `uJiggle` to 3D, add a lateral spring from the sway and roll accelerations, and add the walk | Shader unchanged (it is already a vec3); CPU only | The belly sways at walk | Small |
| Corrective blend shapes | Need authored shapes, and a morph texture per shape | | Not practical with an SDF bake. Rejected |

## Recommended design

### A. Stride-locked spine (built: see Changes)

`src/horse/Locomotion.js` trunk section; new gait keys in `src/horse/gaits.js`, added to `NUMERIC_KEYS`.

- **Drive.** Per leg, `wave(l) = cos(TAU*(l.psi - duty[l.key]/2))`. It is +1 at mid-stance and -1 half a stride later.
  - `hindW = 0.5*(wave(LH) - wave(RH))*mv`
  - `foreW = 0.5*(wave(LF) - wave(RF))*mv`
  - Both are pure sinusoids at walk and trot. At canter and gallop they follow the lead automatically.
- **Girdle yaw (lateral bending).** Each girdle yaws to carry its swinging limb's side forward. Since +Y turns the nose left, this gives:
  - pelvis chain Y = `spineYawH * hindW`, split lumbar 0.4 and pelvis 0.6
  - thorax Y = `spineYawF * foreW`
  - At trot the diagonal pairs make this a C-curve, concave toward the swinging hind. At walk it is a wave running forward.
- **Girdle roll (axial rotation).** The swinging side drops; +X puts the right side down. So:
  - pelvis chain X = `spineRollH * hindW`, split lumbar 0.4 and pelvis 0.6
  - thorax X = `spineRollF * foreW`
- **Flexion.**
  - Walk and trot: twice per stride, extended at each hind's mid-stance (Audigie) and flexed between: `-p.lumbar * cos(2*TAU*(LH.psi - duty.H/2))`.
  - Canter and gallop: keep the current once-per-stride term.
  - Cross-fade between them with `canterMix = clamp(2 - p.surgeHarm, 0, 1)` (named so because `asym` is already taken in `update()`, :284).
- **Turn bend fix.** The thorax Y takes `+bend`, and the lumbar and pelvis take `-bend`, so a left turn bends the spine concave left.
- **Head steadying.** The thorax yaw turns the whole neck, so the first three neck segments turn back against it (`steady`, :566).
- **Amplitude targets** (world p2p): see the table in section 3. The tuned values and the measured result are in Changes and Verification.

### C. Muscle bulge (built: see Changes)

What was built, and where it departs from the first design.

1. **Groups** (`src/horse/muscles.js`): 8 groups, matched to anatomy nodes by name.

   | Group | Anatomy nodes |
   | --- | --- |
   | longissimus | `longissimus` |
   | gluteal | `gluteal` |
   | hamstring | `bicepsFemoris`, `semitendinosus` |
   | quadriceps | `quadriceps`, `tensorFascia` |
   | triceps | `triceps` |
   | shoulder | `shoulder` |
   | neck | `brachiocephalicus`, `serratusCervicis` |
   | pectoral | `pectoral`, `deepPectoral` |

   `splenius` is left out of the neck group. It forms the crest, carries the mane, and works with the head's pitch rather than the fore's protraction, so the neck window would drive it at the wrong time.
2. **Bake** (`src/horse/bake.js`).
   - **Shares.** `influence()` adds each node's `r^2` weight into its group, giving a share per group (:392, :406). The shares are copied through `origin[v]` and from the fine head pass like the other attributes, then smoothed 3 times at 0.5 (:96).
   - **Not on the dock.** Skin weighted more than 30 % to the tail bones gets no share (:97-103). It swings with the tail and carries the tail's hair roots.
   - **Mask (changed from the design).** A vertex belongs to its leading group only if that group leads the runner-up by `MUSCLE_LEAD` 0.15 (:26).
     - The mask is the surface distance to the nearest non-member vertex (Dial's bucket queue, 1 mm buckets, :437). It runs through a smoothstep over `MUSCLE_RISE` 6 cm (:27), and is then smoothed twice, with neighbours in another group counting as 0 (:469).
     - The first design, a mask of `(shareA - shareB) * 2`, made a flat plateau with all the shading in a 1-2 cm rim. The share changes quickly at group borders and hardly at all inside them.
   - **Gradient.** The gradient is a least-squares slope over the one-ring, projected onto the tangent plane (:486).
   - **Packing.** The result is one `muscle` vec4: `(group + 0.999 * mask, gradient)` (:503). Cache `v` 6 to 7.
3. **Shader** (`src/horse/coat.js`).
   - **Where the code goes.** It is injected after `#include <beginnormal_vertex>` (:446, the `NORMAL_BULGE` chunk at :63-76), not into VERT_MAIN. three.js skins `objectNormal` before `begin_vertex`, so a tilt made there would be lost.
   - **Activation.** `a` = the group's activation, blended between the left value (index 0-7) and the right one (8-15) by `smoothstep(-0.03, 0.03, z)`, so the longissimus has no seam on the midline. `h = a * uBulge`.
   - **Normal.** `objectNormal = normalize(objectNormal - h * gradient)`.
   - **Position.** VERT_MAIN moves the vertex out by `h * mask` along the rest normal (:79).
   - **Uniforms.** `uMuscle` is `vec4[4]` (16 floats, :432). `uBulge` defaults to 15 mm (:433); the design guessed 6 mm, but 10 mm was hard to see at canter. The program cache key is `horse-coat-v4`.
4. **Activations** (`muscleTargets`, `src/horse/muscles.js:59`).
   - **Windows.** Each group follows one leg on its own side: the fore for triceps, shoulder, neck and pectoral, the hind for the rest. Its window over that leg's stride is a sin^2 bump from a start point to an end point.
   - **Notation.** `s 0.3` means 30 % through stance and `w 0.6` means 60 % through swing. Windows wrap from swing into stance. The stride position is `psi`, not `leg.s`/`leg.w`, which hold their last value outside their own phase.

   | Group | Window | Source |
   | --- | --- | --- |
   | gluteal | w 0.85 to s 0.7 | stance propulsion (gluteus medius, 2023 UCLan) |
   | hamstring | w 0.7 to s 0.8 | propulsion; gallop footage |
   | quadriceps | w 0.6 to s 0.35 | reasoned: braces the stifle for landing |
   | triceps | w 0.6 to s 0.55 | Tokuriki 1989 |
   | shoulder | s 0 to s 0.6 | Aoki/Tokuriki 1984 |
   | neck | s 0.85 to w 0.5 | reasoned: the brachiocephalicus protracts the fore |
   | pectoral | s 0.3 to s 1 | reasoned: retraction and support in late stance |
   | longissimus | `min(1, max(0, concave side's bend) + 0.5 * extension)` | Wakeling 2007, unilateral with lateral bending |

   - **Longissimus inputs.** `back.bend` is the girdle yaw difference over its gait maximum, + when concave to the right; `back.ext` is the lumbar extension, 0..1 (`Locomotion.js:557-558`).
   - **Gain.** Each target is scaled by `muscleGain * mv`, so it is 0 at a halt. The gains are walk 0.4, trot 0.7, canter 1.0 and gallop 1.2; `muscleGain` is in `NUMERIC_KEYS`.
   - **Smoothing.** The design said a 10 Hz spring. Instead each value follows its target at a rate of 25/s (`Locomotion.js:560`); 15/s lagged visibly at the gallop.
5. **Drive.** `main.js:490` (`updateCondition`) and `preview.js:142`/`:166` copy `loco.muscle` into `uMuscle`. It is one line each, so there is no shared helper.
   - `preview.html?bulge=0.02` sets `uBulge`; `bulge=0` turns the bulge off, which is the "before" for comparisons.

### D and F (cheap follow-ups)

- **Thoracic sling.**
  - Lower `thorax` by about 12 mm x the fore load, and raise each `scap_*` by the same amount in thorax space, so the scapulae stay put.
  - Expect the withers to dip by about 1-1.5 cm in fore stance.
- **Jiggle.** Add a lateral component from `sway` acceleration and walk, and drive the `uJiggle.z` path in the existing shader.

## Changes

Local commits on `muscle-motion`, not pushed. A (fc12c51, becbf64) touches only `src/horse/Locomotion.js` and `src/horse/gaits.js`. C (7c8c948, 857aeef) adds the bake attribute, the shader and the cache `v` bump.

- **fc12c51 "Move the back with every step: stride-locked spine bend, twist and flex".**
  - `Locomotion.js` :183-188: four new springs `yawF`, `yawH`, `rollF`, `rollH`.
  - `Locomotion.js` :507-547: the spine block is replaced by the design in A.
    - `wave()` :515, `hindW`/`foreW` :517-518, the critically damped followers at 7 Hz :525-528.
    - The flexion cross-fade :534-538. The lumbar spring runs at 7 Hz in walk and trot (it was 3 Hz) so the twice-a-stride signal is not filtered out.
    - The turn bend :541. The old `0.6*(rollT - roll)` coupling is gone, and the lumbar and pelvis now take `-bend`.
    - The split: lumbar takes 0.4 and pelvis 0.6 of the hind yaw and roll; the thorax takes all of the fore yaw and roll.
  - `gaits.js`: new keys, added to `NUMERIC_KEYS` (:222) so they blend across gait changes. They are not in `FAST_KEYS`.

    | Gait | lumbar | spineYawF | spineYawH | spineRollF | spineRollH |
    | --- | --- | --- | --- | --- | --- |
    | walk (:43-50) | 0.035 (was 0.015) | 0.05 | 0.05 | 0.06 | 0.12 |
    | trot (:80-86) | 0.024 (was 0.02) | 0.025 | 0.03 | 0.03 | 0.045 |
    | canter (:116-123) | 0.09 | 0.07 | 0.11 | 0.06 | 0.18 |
    | gallop (:182-186) | 0.13 | 0.06 | 0.08 | 0.05 | 0.12 |

    The canter and gallop gains are larger because the two hinds land close together, so `hindW` only reaches about 0.4 there.
- **becbf64 "Keep the head's line while the withers swing under it".**
  - `Locomotion.js` :562-570: `steady = [-0.6, -0.35, -0.15, 0, 0]` times the filtered thorax yaw is added to the yaw of `neck0`-`neck2`, directly, with no spring (a spring at about 2 Hz would lag the stride and add sway).
  - Without it the head swung 84 mm side to side at canter.
- **7c8c948 "Muscles swell as they work through the stride".** As in design C above.
  - New: `src/horse/muscles.js` (75 lines: groups, windows, `muscleTargets`).
  - `bake.js`: `NODE_MUSCLE`, `MUSCLE_LEAD` and `MUSCLE_RISE` (:25-27); the `MUS` shares in `influence()` and through the head split (:60-89, :392, :406); `muscleAttr()` (:419-509).
  - `coat.js`: uniforms and attribute (:43-46), `NORMAL_BULGE` (:63-76), the lift (:79), defaults (:432-433), injection (:446) and the cache key (:468).
  - `cache.js`: `muscle` in `FIELDS`, `v: 7`.
  - The `muscle.buffer` transfer in `horse.worker.js`, the attribute in `Horse.js:81`, `muscleGain` in `gaits.js` (:52, :89, :127, :191, :228).
  - `Locomotion.js:199-202` (state) and `:554-561` (drive).
  - `main.js:490`; `preview.js:93-94`, `:142` and `:166`.
- **857aeef "Keep the croup's muscles off the dock".** `bake.js:28` and `:97-103`. The gluteal mask had reached onto the top of the dock, where 9 of the 46 tail hair roots sit (found by `mmwork/hair-roots-mask.mjs`).

## Verification

The A results below were measured at becbf64; the C results are at the end of this section and were measured at 857aeef.

- **Trunk angles** (`mmwork/girdles.mjs`: world angles relative to the heading frame, 2 strides at 240 Hz, p2p in degrees). Targets are the section 3 ranges.

  | Gait | Roll thorax / pelvis | Yaw thorax / pelvis | Flexion pelvis vs thorax |
  | --- | --- | --- | --- |
  | walk 1.6 | 4.5 / 12.2 (target 4 / 13; was about 3 whole-body only) | 5.5 / 5.7 (target up to 5.6; was 0.3) | 4.7, twice a stride (target 4; was 2.2) |
  | trot 3.8 | 3.3 / 4.8 (target 3.1-3.3 / 4.6-5.8; was 0.14) | 2.7 / 3.2 (target 1.9-3.6; was 0) | 3.1, twice a stride (target 2.8-4.9; was 2.95 once) |
  | canter 6.8 | 2.6 / 7.8 (target 7.8 max; was 1.3) | 4.5 / 4.7 (target 5.2; was 0) | 13.2 (target 15.8; unchanged) |
  | gallop 13.5 | 1.8 / 4.7 | 2.4 / 3.1 | 18.4 (unchanged) |

  - The phase table (`node girdles.mjs table`) shows, at trot, the back most extended (relative flexion -1.4 deg) at each hind's mid-stance and flexed between, as Audigie describes.
  - At walk the pelvis yaw peaks a quarter stride before the thorax yaw, so the bend runs forward along the back as a wave.
- **Turn bend** (`mmwork/bend-avg.mjs`: the mid-trunk's offset from the neck0-tail0 chord in the body frame, mean over 2 s; + is concave left). A left turn now bends the back concave to the inside; before the fix it was counter-bent (-9.5 mm at trot).

  | Gait | Straight: mean (range) | Left turn: mean (range) |
  | --- | --- | --- |
  | walk | 1.8 mm (-19 to 19) | 37.1 mm (16 to 54), yaw rate 1.30 |
  | trot | -0.3 mm (-13 to 13) | 35.1 mm (22 to 48), yaw rate 1.06 |
  | canter | -0.5 mm (-13 to 13) | 22.4 mm (9 to 35), yaw rate 0.62 |

- **Lateral sway** (`mmwork/head-sway.mjs`, p2p mm in the heading frame; before = the new gains set to 0).

  | Gait | Head before / after | Croup (tail0) before / after |
  | --- | --- | --- |
  | walk | 71 / 60 | 37 / 69 |
  | trot | 5 / 20 | 2 / 35 |
  | canter | 20 / 28 | 7 / 55 |
  | gallop | 5 / 16 | 2 / 36 |

- **`node tools/motion-check.mjs`: passed.** Per gait, the IK error mean and max (cm) and the stance slip max (cm), with the baseline in brackets:

  | Gait | IK error mean | IK error max | Stance slip max |
  | --- | --- | --- | --- |
  | walk | 0.45 (0.33) | 7.2 (7.0) | 2.2 (2.2) |
  | trot | 0.55 (0.54) | 7.4 (8.0) | 1.4 (1.4) |
  | canter | 1.19 (1.10) | 9.2 (9.2) | 2.5 (2.5) |
  | gallop | 1.72 (1.68) | 13.9 (13.9) | 3.2 (3.2) |

  The trunk acceleration max is 31.6 m/s² (unchanged). The lead on a left turn at canter is left, with 1 flying change.
- **`node tools/gait-timing.mjs`** ran. The footfall timings are unaffected; nothing in it reads the spine.
- **Build and size:** `vite build` then `node tools/size-check.mjs` passed (js 227.2 of 240 kB gzip).
- **Smoke test: passed.** `tests/smoke.mjs` hard-codes port 4173, which is outside the ports this session may use. So it was run as a copy piped to node with the port changed to 5301 (`sed 's/^const PORT = 4173;/const PORT = 5301;/' tests/smoke.mjs | node --input-type=module -`). The server stopped with it. Its screenshots are in `mmwork/smoke/`.
- **Headless captures** of `preview.html?gait=...&speed=...&nohair&view=...` through `window.__step`, served by the dev server on port 5300 (stopped afterwards). "Before" is the same build with `?gp=spineYawF:0,spineYawH:0,spineRollF:0,spineRollH:0` (and the old `lumbar` at walk and trot). The capture script is `mmwork/capture.mjs`; it advances `update()` in 1/120 s steps, because `update()` caps its step at 1/20 s.
  - `mmwork/cap2-walk-back.png` (top row before, bottom after, 12 frames a stride, croup crop): after, the croup visibly tips to each side in turn and the tail swings with it; before, the croup stays level.
  - `mmwork/cap2-trot-back.png`: the same, smaller, as expected.
  - `mmwork/cap2-walk-top.png`: from above the bend is only a few degrees and hard to see at this scale; the numbers above are the better check.
  - `mmwork/cap2-canter-side-after.png` (the `?gait=canter&speed=6&nohair` side view) and `mmwork/cap2-canter-rq34.png` (rear three-quarter, before over after).
  - `mmwork/diff-canter.png`: pixel differences between before and after at canter. The whole trunk, quarters and neck change, not only the legs.
  - Full frames are in `mmwork/cap2/<name>/f00-f11.png`. `mmwork/cap/` holds an earlier low-resolution run (the horse was too small to see); it is superseded.
- **What A does not fix.** On its own, A only moves the skin where the bones carry it; the muscles do not swell. C adds that.

### C (at 857aeef)

- **Mask** (`node mmwork/muscle-mask.mjs 0.012`, which bakes at 12 mm cells, 59042 vertices). 32470 vertices are in no group. The gradient is in 1/m, and `m` is the mask.

  | Group | m > 0.02 | m > 0.5 | m > 0.9 | gradient mean / max | x range (m) |
  | --- | --- | --- | --- | --- | --- |
  | longissimus | 2885 | 2170 | 1733 | 13.0 / 33 | -0.30..0.20 |
  | gluteal | 2958 | 2349 | 1957 | 12.8 / 30 | -0.92..-0.41 |
  | hamstring | 7456 | 6361 | 5650 | 12.6 / 61 | -1.01..-0.61 |
  | quadriceps | 3469 | 2405 | 1766 | 13.0 / 33 | -0.64..-0.40 |
  | triceps | 1915 | 1235 | 875 | 13.4 / 31 | 0.30..0.57 |
  | shoulder | 2587 | 1564 | 996 | 13.7 / 31 | 0.29..0.67 |
  | neck | 3863 | 2555 | 1784 | 13.2 / 33 | 0.56..1.07 |
  | pectoral | 1439 | 1000 | 754 | 13.1 / 29 | 0.37..0.76 |

- **Hair roots** (`node mmwork/hair-roots-mask.mjs 0.0075`, at the desktop cell size, using the same root picks as `Hair.findRoots`): the mask is 0 under all mane and tail roots. Before 857aeef, 9 of the 46 tail roots sat on the gluteal mask, at up to 0.99.
- **Activations** (`node mmwork/muscle-act.mjs`: Locomotion in Node, 17 samples a stride after settling).

  | Gait | Peak per group (left = right) | Phases checked |
  | --- | --- | --- |
  | walk 1.6 | 0.36-0.39 | Each hind's gluteal and hamstring rise through its stance and the quadriceps just before landing; the triceps runs from late swing into stance and the shoulder follows it. The two sides alternate, half a stride apart. |
  | trot 3.8 | 0.53-0.68 | The diagonal pairs work together: the left hind's gluteal and hamstring with the right fore's triceps and shoulder. The longissimus peaks on the concave side. |
  | canter 6.8 | 0.53-0.86 | The back is fully extended (ext 1.0) around 0.66 of the stride, with the longissimus at about 0.5 on both sides. |
  | gallop 13.5 | 0.57-0.96 | As at canter, faster. |

- **Captures.** They are headless, of `preview.html?...&nohair`, in `mmwork/`, served by the dev server on port 5300, which was stopped afterwards.
  - `capture.mjs` now seeds `Math.random`, so the head look, ears and blinks match between runs and the difference images show only the muscles.
  - Full frames are in `cap3/<run>/f00-f11.png`. The runs are `canter-side-b0`, `-b10` and `-b20` (`?bulge=` 0, 10 and 20 mm); `canter-rq34-b0`, `-b15` and `-b15t` (rear three-quarter, the last at 857aeef); and `trot-top-b0` and `-b15`.
  - `cap3-canter-hq.png`: the hindquarters through the stride, with 0 mm on top and 20 mm below. With the bulge, the gluteal and hamstring masses stand out in stance and are gone in swing.
  - `cap3-canter-fore.png`: the same for the forehand; the triceps and the shoulder come and go.
  - `cap3-canter-f02.png`, `-f06.png`, `-f09.png`, `cap3-rq34-f00.png`, `-f05.png`, `cap3-rq34t-f00.png` and `cap3-trottop-f03.png`, `-f09.png`: each is before, after and the amplified difference.
    - The difference images show the whole hindquarter, the shoulder, the neck base and the back changing.
    - From above, the longissimus swells along both sides of the spine with no seam on the midline.
    - 10 mm reads as subtle; 20 mm is clear and starts to outline the hamstring sharply. The default is 15 mm.
- **Checks.**
  - `node tools/motion-check.mjs` passed with the same numbers as A, as expected: C does not move bones.
  - `node tools/gait-timing.mjs` is unchanged.
  - `vite build` and `node tools/size-check.mjs` passed: js 228.7 of 240 kB gzip (227.2 before C).
  - The smoke test passed (piped copy on port 5301 as above): 88740 vertices, no NaN. Its screenshots were deleted afterwards.
- The scratch scripts are in `/tmp/claude-0/-home-user/d50c5ecc-39c2-52c2-9ddb-15987b4d7ed8/scratchpad/mmwork/`. For A: `girdles.mjs`, `bend-avg.mjs`, `head-sway.mjs`, `trunk-angles.mjs`, `weights.mjs`, `bend-sign.mjs` and `sheets/`. For C: `muscle-mask.mjs`, `muscle-act.mjs` and `hair-roots-mask.mjs`. Shared: `capture.mjs` (with a `q` object for extra query parameters), `cmp.py` and `strip.py`.

## Open questions

- Allow `pmc.ncbi.nlm.nih.gov` and `mdpi.com` (or provide PDFs) to confirm the Faber ranges and the phases.
- **Phases that are reasoned, not sourced:** the swinging side drops (roll), and each girdle turns to carry the swinging leg's side forward (yaw). If the full texts show the opposite, flip the sign of `spineRollH`/`spineRollF` or `spineYawH`/`spineYawF` in `gaits.js`; nothing else depends on it.
- Faber describes trot axial rotation as a "double sinusoid". By left-right symmetry a roll can only hold odd harmonics, so this is probably the first harmonic plus a third. A has only the first.
- The walk flexion phase is not confirmed.
- Should the head sway at walk be larger? Horses do swing their heads at walk; it is 60 mm now.
- The whole-body roll (`rollT`, :467, loaded side down) and the girdle roll (swinging side down) partly cancel at the pelvis. The pelvis still reaches 12 deg at walk, but if the full texts give a phase, the whole-body roll at walk may want to go.
- **Bulge size is a matter of taste.** It is 15 mm at full activation; try `preview.html?gait=canter&speed=6&nohair&bulge=0.02`. The walk gain (0.4) gives at most about 6 mm.
- **The hamstring group is large** (6361 vertices over the mask's half). It swells as one mass behind the thigh, and at 20 mm its rim reads as a sharp outline. Splitting `bicepsFemoris` and `semitendinosus` into two groups, with the semitendinosus a little later, would give more structure. That needs a 9th group, so `uMuscle` would grow to `vec4[5]` and the left/right offset would change from 8.
- **Windows not from EMG:** the pectoral, neck and quadriceps windows are reasoned from what each muscle does. Change them in `WINDOWS` (`muscles.js:33`); nothing else depends on them.
- **Shadows** do not include the bulge (there is no `customDepthMaterial`, as for the jiggle). At 15 mm it is not visible.
- **The bulge is a pure swelling.** A muscle that contracts also shortens, and real skin creases at the ends (the flank fold, the crease behind the elbow). Neither is modelled; D and F remain the cheap next steps.
