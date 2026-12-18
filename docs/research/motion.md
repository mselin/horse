# Research: motion

Research report from 2026-11-30, made against `main` at ebd099e; file:line references are as of that commit. The ranked list across all four areas is [`docs/IMPROVEMENTS.md`](../IMPROVEMENTS.md). Scratch scripts and captures mentioned below lived in a session scratch directory, written `<scratch>` here, which is not kept; each is described well enough to be rewritten.

## Scope

Research how the horse's MOTION could be improved. (1) For each item in "Known gaps" and the unchecked items of the "Realism checklist" in docs/MOTION-NOTES.md, find published data or techniques that would close it (equine biomechanics: Clayton, Back, Barrey, Hildebrand, Witte, Starke/Weller etc.; game/film procedural quadruped animation), and propose a concrete approach that fits the existing code (file:line where it lands), with impact (High/Medium/Low), effort (S under a day, M a few days, L a week+), risk, and how to verify it with the repo's own tools (`npm run test:motion`, `npm run gait-timing`, captures). (2) Survey wider approaches — motion matching, Mode-Adaptive Neural Networks for quadrupeds (Zhang et al. 2018), DeepPhase / periodic autoencoders (Starke 2022), physics-based or RL quadruped controllers, procedural animation talks — and judge honestly whether any fits a browser project with no mocap data and a GPL licence (datasets and their licences matter), or whether the procedural approach should stay and be refined. (3) Look for motion missing entirely: e.g. transitions (walk→trot→canter timing), turning (body lean, bend through the spine, lead changes), stopping/sliding stop, standing behaviour (weight shift, resting a hind leg, head down grazing, tail swish at flies, ear movement, breathing, chewing), terrain (slopes). Rank everything. Cite sources with URLs; mark anything you only saw as a search summary (not fetched) as "(search summary)".

## Findings

### Summary

- **Keep the procedural system and refine it.** No learned method fits this project. Every candidate either has no horse data, or its code or data is licensed for non-commercial use only, which cannot be shipped in a GPL-3.0-or-later project. Physics and RL controllers cost a lot in a browser and would add little that the eye can see.
- **Five quick wins** (each S or S–M, and each checked numerically by the repo's tools):
  1. Raise the gallop trunk pitch and make it depend on speed. Ours swings through 7°; the published range is 12.6° at 9 m/s and 19.8° at 17 m/s.
  2. Lean into turns at the physical angle about a ground-level axis. Ours leans at 55% of it; measured horses lean to within about 1°.
  3. Spread the gallop footfalls with speed, so the aerial time stays constant and the overlaps between legs reach zero at top speed.
  4. Gate acceleration by the hind legs' load and braking by the fores', so that speed changes lock to the stride.
  5. Bring the pastern near horizontal at the gallop.
- **The largest piece of missing motion** is the acceleration and braking posture (pitch-then-power, a halt with the hindquarters under), then standing life (a response to flies, skin twitch, ears driven by attention, grazing, chewing) and pivot turns.
- **Already good, and to be left alone:**
  - the gait thresholds
  - canter timing and pitch
  - gallop stride frequency and fore duty at speed
  - trot and walk timing
  - flying changes onto the inside lead
  - the bend through the spine on circles
  - the resting breath rate
  - the square halt

### 1. Current state, with evidence

**What is already good** (measured with the repo's tools and the scratch probe; see Verification):

| Area | Ours | Reference | Evidence |
| --- | --- | --- | --- |
| Walk→trot threshold | up at 2.3 m/s, down at 1.9 m/s | Froude 0.35 ≈ 2.1 m/s for a 1.27 m hip (Griffin et al. 2004, search summary) | gaits.js:175–176, rig.js:57 (hip height) |
| Walk | 0.91 Hz, duty 0.59/0.56, over-track about 12 cm at 1.8 m/s | duty ≈0.6, 0.8–1.1 Hz | gaits.js:25–52 |
| Trot | 1.57 Hz, duty 0.42/0.41, airborne 0.13, tracks up (−0.1 cm), withers 7.7 cm | duty 0.35–0.45, 1.5–2.0 Hz; COM about 5.3 cm (Buchner 2000, search summary). Withers above the COM is plausible. | gaits.js:55–82 |
| Canter | at 4.6 m/s: duty 0.45/0.42, airborne 0.18, pitch ±7.8° peaking at 0.72, head lowest at 0.68 | footage: duty ≈0.46, suspension 0.15, pitch ±7.8°, head lowest at ≈0.7 (docs/VIDEO-REFERENCE.md); published pelvic pitch range 15–16° | gaits.js:85–130, Locomotion.js:440–445 |
| Gallop stride frequency | 2.15–2.33 Hz over 10–16 m/s | footage 2.27 Hz | gaits.js:134 |
| Gallop fore duty at top speed | 0.19 at 16 m/s | 0.19 (0.17–0.23) at 17 m/s (Wilson/Witte SICB abstract, search summary) | measured, gait-timing |
| Leads | inside lead on turns, flying change in one suspension | — | Locomotion.js:266–290, :332–346; `test:motion` confirms the left lead on the left turn, with 1 change |
| Spine bend on circles | 4.0° (trot, 6.5 m radius), 5.1° (canter, 6.7 m) | 5–6° inside bend on a circle of about 9 m (Springer 2023, search summary); +3.6–3.75° (Byström 2021, search summary) | Locomotion.js:479 |
| Resting breath | 15.3/min (sin(time·1.6)) | 8–16/min normal (search summary) | Locomotion.js:460 |
| Halt | ends square: each leg steps back to within 7 cm of its neutral spot before `standing` | trained horses halt square | Locomotion.js:311–319 |
| Tail swish at rest | every 3–9 s (7–20/min) | 29–37/min under fly pressure, far fewer without (search summary) | Locomotion.js:672 |

**Measured gaps** (from the probe and the tools, unless noted):

| Gap | Ours | Reference | Code |
| --- | --- | --- | --- |
| Lean in turns | 7.2° at trot (ideal 12.8°), 11.9° at canter (ideal 20.7°): 55% of ideal | measured lean is about 1° below ideal (Brocklehurst, Weller & Pfau 2014, search summary) | Locomotion.js:448 (`* 0.55`); docs/MOTION-NOTES.md:181 wrongly claims tan θ ≈ v·ω/g |
| Gallop trunk pitch | ±3.5° (7° range) at 10 m/s, fixed | range 12.6° at 9 m/s rising to 19.8° at 17 m/s (search summary); footage withers window 10.7% against our 5.2% (docs/HANDOVER.md:109) | gaits.js:147 |
| Gallop aerial time | 0.116 s at 10, 0.142 s at 13.5, 0.163 s at 16 m/s (airborne share 0.25 → 0.38) | aerial time independent of speed, overlap falling to zero at top speed (Witte, Hirst & Wilson 2006, search summary); footage suspension 0.15–0.25 of the stride at 2.27 Hz | gaits.js:137 (fixed phases) |
| Acceleration and braking pitch (done in `accel-brake-posture`, see P4) | mean pitch +0.64° accelerating, −0.26° braking, −0.07° steady | horses pitch on acceleration; acceleration is pitch-limited at low speed and power-limited at high speed (Williams et al. 2009, search summary) | Locomotion.js:445 has no acceleration term; :253 uses a constant 3.0/4.2 m/s² |
| Turn on the spot | 94° in 4 s, root moves 0.00 m (spins about its own origin) | turns pivot about the forefeet or under the chest (RDR2, GDC 2021, search summary), or about the haunches | Locomotion.js:368–372 |
| Lateral acceleration cap | ≈3.7 m/s² at any speed above 2.9 m/s | 5.5 m/s² polo on grass, up to about 8 m/s² on sand; horses slow into turns (Tan & Wilson 2011, search summary) | Locomotion.js:257–258 |
| Fast canter duty | 0.29/0.27 at 7.5 m/s (model target 0.37), airborne 0.32 | duty falls with speed, but not this far (Takahashi 2023, search summary; values not in hand) | reach cap at Locomotion.js:240–243 and :299–307 |
| Gallop pastern | fetlockExt 0.5 gives a pastern about 30° from horizontal | near horizontal; fetlock dorsal angle about 97–106° (search summary); distal spring compresses 127 mm (McGuigan & Wilson 2003, search summary) | gaits.js:141, Locomotion.js:602–606 |
| Gallop slip | 4.0 cm at end of stance (limit 6 cm) | 0 | MOTION-NOTES.md:188 |
| Halts | walk 1.5 s / 0.4 m; trot 1.6 s / 1.7 m / 8 footfalls; canter 2.1 s / 3.0 m; gallop 3.8 s / 21.6 m / 28 footfalls | trained horses halt from trot in about one stride (Tans, Nauwelaerts & Clayton 2009, search summary). The distances are fine for a free horse; the problem is the posture (see P4). | Locomotion.js:253, :311 |

### 2. Ranked proposals

Ranking weighs visible gain on the live page (the demo cycles through the gaits and the user can steer, src/main.js:401–410, :556–561) against effort and risk.

| # | Proposal | Impact | Effort | Risk | Closes |
| --- | --- | --- | --- | --- | --- |
| P1 | Gallop trunk pitch, speed-dependent | High | S | Low–Med | HANDOVER "Next"; footage gap |
| P2 | Lean at the physical angle, about the ground | High | S | Low–Med | MOTION-NOTES:181 (a false ✓) |
| P3 | Gallop footfalls spread with speed (constant aerial time) | High | S–M | Med | footage/Witte gap |
| P4 | Acceleration and braking posture; speed-dependent acceleration limit | High | M | Med | missing motion (stopping) |
| P5 | Speed changes gated by the hind and fore loads (stride-locked) | Medium | S | Low | MOTION-NOTES:136 |
| P6 | Standing life: flies, skin twitch, stomp, ears by attention, weight shift, breath | Medium–High | M | Low | MOTION-NOTES:178; missing standing behaviour |
| P7 | Grazing posture and chewing | Medium | M–L | Med | MOTION-NOTES:175 |
| P8 | Pivot turns (forehand or haunches) | Medium | M | Med | MOTION-NOTES:183 |
| P9 | Pastern near horizontal at the gallop | Medium | S | Low–Med | MOTION-NOTES:163 |
| P10 | Reach model: scapula pivot, pelvis, pitch at touchdown | Medium | M | Med | MOTION-NOTES:185, :187 |
| P11 | Turn speed limit and slowing into turns | Low–Med | S | Low | missing (turning) |
| P12 | Gallop end-of-stance slide | Low–Med | S | Low | MOTION-NOTES:188 |
| P13 | Muscle bulge under load; skinning volume | Low–Med | M–L | Med | MOTION-NOTES:177, :189 |
| P14 | Sliding stop and rollback (showcase moves) | Low | M | Med | missing (sliding stop) |
| P15 | Slopes | Low (ground near the horse is flat) | L | Med | missing (terrain) |

#### P1. Gallop trunk pitch: larger, and growing with speed (High, S, risk Low–Medium)

- **Status.** Done in `motion-quick-wins`: `pitch` 0.095 at the slow end, `pitchFast` 0.165 at the fast end, give ±6.6/8.4/9.6° at 10/13.5/16 m/s with the peak at 0.78. `nod` rises from 0.5 to `nodFast` 0.7 with speed, so the head keeps swinging ±19–20 cm against the base of the neck (it fell to ±17 cm at 16 m/s with the bigger pitch alone). The withers silhouette against `seg03` was not re-measured.
- **Evidence.**
  - Ours is ±3.5° at 10 m/s (gait-timing), from `pitch: 0.055` rad (gaits.js:147). The spring gain is about 1.1.
  - The Wilson/Witte SICB abstract gives a trunk pitch range of 12.6° at 9 m/s rising to 19.8° at 17 m/s, that is ±6.3° to ±9.9° (https://sicb.org/?p=32717, search summary).
  - The side-on footage agrees: the withers window rises 10.7% against our 5.2% (docs/HANDOVER.md:109, docs/VIDEO-REFERENCE.md).
- **Approach.**
  1. Add `pitchFast` to the gallop (gaits.js:147) and to NUMERIC_KEYS (gaits.js:178–182).
  2. Use `lerp(p.pitch, p.pitchFast ?? p.pitch, sv)` in `pitchT` (Locomotion.js:445). `sv` is already computed at :299.
  3. Start values: pitch ≈ 0.10 at the slow end and pitchFast ≈ 0.155. With the spring gain these give about ±6.3° and ±9.9°.
  4. Keep `rockPeak` 0.58 (the footage phase).
  5. Then re-check the head. The note at gaits.js:156–161 says the trunk's pitch can cancel the neck's swing, so `nod` (:149) may need to rise from 0.45 to keep the head swinging 13% of body length against the withers.
  6. Per docs/HANDOVER.md:109, check withers minus croup on `seg03` before settling on the value.
- **Risk.** The forelimbs reach further at the high point, so the gallop IK maximum (12.8 cm now) and slip (4.0 cm) may rise. Watch them.
- **Verify.**
  - `npm run gait-timing`: pitch ±6–7° at 10 m/s and about ±9–10° at 16 m/s, peak still at about 0.78, head lowest still at about 0.8–0.9.
  - `npm run test:motion`: gallop ik max and slip stay within LIMITS.
  - Capture: side-on gallop, mirrored (`ffmpeg -vf hflip`), measured against `seg03` with the silhouette script.
  - Tune live with `?gp=pitch:0.1,nod:0.5` (src/preview.js:108).

#### P2. Lean into turns at the physical angle, about a ground-level axis (High, S, risk Low–Medium)

- **Status.** Done in `motion-quick-wins` as proposed (approach 1–4): the lean is 95 % of atan(v·ω/g) (12.2° against 12.8° on the trot circle, 19.7° against 20.7° at full steer) and the trunk rolls about the ground. Mean reach error on turns fell from 4.7 to 1.3 cm (trot), 4.3 to 1.6 (canter) and 3.5 to 2.2 (gallop); the abduction clamp is not reached. The outside hooves swing higher by their lateral offset × sin θ so the outside fore clears the ground. No capture from behind yet.
- **Evidence.**
  - `leanT = -clamp(v·ω/g, ±0.5)·0.55` (Locomotion.js:448). It is linear in v·ω/g and scaled by 0.55.
  - Measured: 7.2° against an ideal of 12.8° at a 6.5 m trot circle, and 11.9° against 20.7° at a 6.7 m canter circle.
  - Brocklehurst, Weller & Pfau 2014 (Vet J 199) found horses lean 1.1° (trot) and 0.8° (canter) less than the ideal atan(v²/(r·g)); young horses lean 2.9° more (https://rvc-repository.worktribe.com/output/1406550, https://madbarn.com/research/effect-of-turn-direction-on-body-lean-angle-in-the-horse-in-trot-and-canter, both search summary).
  - docs/MOTION-NOTES.md:181 marks "tan θ ≈ v·ω/g" as done, which the code does not do.
- **Approach.**
  1. Set `leanT = -Math.atan(v * this.yawRate / 9.81) * 0.95` (Locomotion.js:448).
  2. Rotate about the ground, not about the body's origin. The body now rolls about its own origin (Locomotion.js:472), so the feet, still planned at `restToe.z` (:384), sit outside the leg line. The leg's abduction is clamped to ±0.25 rad (14°, :607), which at 20° of lean would leave the hooves short of their targets.
  3. To roll about a ground axis, add a lateral shift of `-H·sin(lean)` and a drop of `H·(1−cos(lean))` to the body position (:469–471, the same trick as `pivotLift`), where H is the body's rest height above the ground. The legs then lean with the trunk, as in photographs of horses on tight circles, and their abduction stays near zero.
  4. Correct docs/MOTION-NOTES.md:181 at the same time.
- **Risk.** At the 3.7 m/s² cap the lean reaches 20.7°, which is visually strong. P11 interacts with it.
- **Verify.**
  - Probe, or extend tools/motion-check.mjs with it: lean ≈ atan(v·ω/g) − 1° on the trot and canter turns.
  - `npm run test:motion`: the steer plan's ik mean and max and its slip stay within LIMITS. Watch the leg-roll clamp: ik max should not jump on turns.
  - Capture: a canter circle seen from behind.

#### P3. Gallop footfalls spread with speed: constant aerial time, overlaps reaching zero (High, S–M, risk Medium)

- **Status.** Done in `gallop-footfalls`, on the real hind duty (about 0.18 at 16 m/s; the hind part of P10 found no more reach without changing the trunk motion, see P10's Status), as approach 3 allows. The gallop has `phaseFast { LH: 0, RH: 0.16, LF: 0.335, RF: 0.52 }`, and the footfall table runs from `phase` to it by `sv` (`ph` in `Locomotion.js`), read by the flying-change search and the per-leg retiming. `p.phase` (blendGait) is not read anywhere, so blendGait was left alone. `npm run gait-timing`: airborne 0.244 / 0.289 / 0.290 / 0.289 of the stride at 10 / 13.5 / 16 / 17 m/s (0.25 / 0.32 / 0.38 / 0.38 before); at 16 m/s LF 0.33–0.52, RF 0.51–0.71, LH 0–0.18, RH 0.16–0.34, overlaps LH→RH 0.03, RH→LF 0.01, LF→RF 0.02. At 1/600 s steps there is exactly one suspension a stride at every speed from 9 to 17 m/s, 113–124 ms long (116 → 163 ms before). The table's last values were set so both overlaps stay just above zero at 17 m/s: the duty there is 0.19 / 0.18, so a later RF (0.53–0.55) opened a 1–8 ms second suspension between LF and RF. Over 12 start phases the IK maxima are unchanged except the braking from 16 to 10 m/s (median 11.4 cm, was 10.3; max 15.9, was 15.7; steady 10 m/s 9.2 against 9.0) and 16 m/s (18.5, was 18.7); leads change once on every phase. `npm run test:motion`: gallop IK max 10.8 cm (9.5), slip 3.3 cm (3.3), one flying change. Rocking (`rockPeak`, `nodPeak`) is unchanged: it comes from footage at about 14 m/s.
- **Evidence.**
  - The phases are fixed at LH 0, RH 0.12, LF 0.33, RF 0.46 (gaits.js:137). As duty falls, the aerial time grows: 0.116 s at 10 m/s, 0.142 s at 13.5 and 0.163 s at 16 (airborne share 0.25 → 0.38).
  - Witte, Hirst & Wilson 2006 (JEB 209:4389) found the aerial time independent of speed, with stance overlaps between successive limbs falling to zero at top speed (https://cob.silverchair.com/jeb/article-pdf/209/21/4389/1541743/4389.pdf, https://madbarn.com/research/effect-of-speed-on-stride-parameters-in-racehorses-at-gallop-in-field-conditions, search summary).
  - The footage suspension is 0.15–0.25 of a 2.27 Hz stride, at most about 0.11 s.
- **Approach.**
  1. Add `phaseFast` to the gallop and lerp the phase targets by `sv`, as `dutyFast` is lerped. blendGait (gaits.js:185–198) already blends phases on the circle, so add the same lerp there and where the phase targets are read for retiming (Locomotion.js:352).
  2. Derivation: hold 0.116 s of aerial time at 16 m/s (2.33 Hz, an aerial share of 0.27), with fore duty 0.19 and hind duty 0.21 (published at 17 m/s). The last lift-off must then fall at 0.73, which gives `phaseFast ≈ { LH: 0, RH: 0.14, LF: 0.35, RF: 0.54 }`. Overlaps come out at LH→RH 0.07, RH→LF 0.00 and LF→RF 0.00, as Witte reports.
  3. Without the hind duty of 0.21 a second suspension opens between the hinds and the fores, which a horse's transverse gallop does not have. The hind duty is reach-capped at 0.18 now, so P3 should land with or after the hind part of P10. Failing that, lower the gallop's `dutyFast.H` target and keep RH→LF at zero by moving LF earlier.
- **Risk.** Retiming at gallop speeds; the flying-change search (:332–346) assumes the current pattern. Check that changes still find a suspension.
- **Verify.**
  - `npm run gait-timing`: airborne share 0.25 at 10, about 0.26 at 13.5 and about 0.27 at 16 m/s (constant in seconds); duty about 0.19/0.21 at 16.
  - `npm run test:motion`: the flying change still happens; gallop slip within limits.

#### P4. Acceleration and braking posture, with a speed-dependent acceleration limit (High, M, risk Medium)

- **Status.** Done in `accel-brake-posture`, in `Locomotion.js` (`POSTURE`). Speeding up is limited to `min(4.5, 20 / max(v, 1))` m/s² (1.5 at 13.5 m/s) and braking stays at 4.2; `speedGate` still pulses both by leg load. `aLong` is the un-gated stride-mean rate through a critically damped 1.2 Hz spring, so the posture eases in and out without overshoot and without the stride's pulses (the load-driven pitch already shows those). Speeding up tips the trunk nose-up about the hips, 0.012 rad per m/s², and lowers the neck 0.035 rad per m/s². Braking tips it nose-up about the shoulders, 0.011 rad per m/s², so the croup sinks; the hinds land 0.02 m per m/s² further under and the neck rises. Each leg's reach follows the posture (its top joint's height), or the raised shoulders put the fores' landing out of reach (canter IK max 14.4 cm without it). The rebound in the last stride of a halt (step 5) was left out: the posture easing out over about half a second already reads as settling. Measured (scratch probe, pitch in the root frame): walk to canter 1.23 s (1.7), mean pitch +2.5° (+0.3°); standing start to canter 1.67 s (2.28), +2.4°; canter to gallop 3.38 s (2.07), +1.5°; canter to halt pitch +2.8° (−0.9°), croup 33 mm below its steady height (16 mm above), withers 22 mm above (15 mm below), hinds landing 15 cm further forward; halts still end standing. `npm run test:motion`: canter IK max 10.3 cm (9.2), gallop 9.5 (13.9), trunk acceleration max 36.7 m/s² (31.6; limit 60).
- **Evidence.**
  - Speed ramps at a constant 3.0 m/s² up and 4.2 m/s² down (Locomotion.js:253).
  - `pitchT` (:445) has no longitudinal term. Measured mean pitch: +0.64° accelerating, −0.26° braking.
  - Williams et al. 2009, "Pitch then power" (Biol Lett 5:610, https://rvc-repository.worktribe.com/output/1427991, search summary): at low speed, acceleration is limited by the body pitching nose-up as the forehand unloads; at higher speed, by muscle power.
  - Sliding-stop and halt studies (Fröger & Peham, https://ojs.ub.uni-konstanz.de/cpa/article/view/3420/3220, search summary) show the hinds doing the braking, planted under the body.
  - RDR2 builds separate acceleration and deceleration cycles for the same reason (GDC 2021, https://gdcvault.com/play/1027230/AI-Summit-Making-the-Believable, search summary).
- **Approach.**
  1. **Limit.** Replace the constant `accel` with `a_up(v) = min(a0, Pm / max(v, 1))`, with a0 ≈ 4–4.5 m/s² (pitch-limited) and Pm chosen so that `a_up(13.5)` ≈ 1.5 m/s². These are tuning values: Williams 2009 gives the shape, not these numbers. Braking stays near 4 m/s².
  2. **Pitch.** Low-pass the longitudinal acceleration (`this.aLong`) and add `kA · aLong` to `pitchT` (:445). The forehand rises when accelerating; start at kA ≈ 0.012 rad per m/s², about 2° at 3 m/s².
  3. **Accelerating.** The neck lowers and extends forward (neck carriage at :488–516).
  4. **Braking.**
     - The hinds land further under, through `stanceShift.H` in `wantCentre` (:381).
     - The croup drops: rotate about the hindquarters as `rockPivot` does (:467–469).
     - The head and neck rise.
     - Net trunk pitch is croup-down, which reads as "sitting", not as falling onto the forehand.
  5. **Final stride of a halt** (`stopping`, :311): keep the existing square-halt logic and add a short rebound of the trunk spring.
- **Risk.** The pitch spring (:450, 2.6 Hz, ζ 0.5) may overshoot on gait-change jolts. Keep kA modest, and let acceleration ramp, not step.
- **Verify.**
  - Probe: mean pitch of +2° or more while accelerating from walk to canter; croup lower than the withers' steady offset in the halt.
  - `npm run test:motion`: trunk acceleration max stays under 60 m/s² (31.5 now); halts still end standing.
  - Capture: side-on halts from trot and canter, and a start into canter. docs/VIDEO-REFERENCE.md has no halts measured yet; see Open questions.

#### P5. Speed changes locked to the stride by leg loads (Medium, S, risk Low)

- **Status.** Done in `motion-quick-wins`: `speedGate` is the previous frame's hind (speeding up) or fore (slowing) load over its stride mean, faded in from 1 to 3 m/s and by `gaitBlend`, because from a standstill and across a gait change the loads say little about the stride. At the gallop dv/dt runs 2–10 m/s² in hind stance and −6 in fore stance (flat 3 on `main`); time to a target speed is within 0.1–0.2 s of before; trunk acceleration median 31.6 (31.1), max 46.6 over 12 start phases (limit 60).
- **Evidence.** docs/MOTION-NOTES.md:136: "Speed changes are not yet quantised to the stride cycle, as RDR2 does." RDR2 quantises because it blends clips: speed and gait changes are synced to the phase so the clips do not pop (GDC 2021, search summary). Here the legs are procedural, so the physical version is both simpler and truer: the hinds propel in their stance and the fores brake in theirs.
- **Approach.** At Locomotion.js:253–254, multiply the per-frame speed step by a gate. When speeding up the gate is `loads.H / meanH`; when slowing down it is `loads.F / meanF`. Both use the previous frame's loads, since loads are computed later, at :389–422. The mean rate stays the same, but speed changes come in pulses within each stride, which reads strongly at canter and gallop. Keep the existing intra-stride `surge` (:367) separate.
- **Risk.** Low. At the walk the gate is close to 1 all the time.
- **Verify.**
  - Probe: the speed trace against phase shows steps in hind stance.
  - `npm run test:motion`: trunk acceleration max and slip are unchanged within LIMITS.
  - The checklist item at MOTION-NOTES:136 can then be ticked.

#### P6. Standing life: flies, skin twitch, stomps, ears driven by attention, weight shift, breath (Medium–High, M, risk Low)

- **Status.** Done in `standing-life`, in `Locomotion.js` (`updateFlies`) with the skin twitch in `coat.js`. One fly pressure `loco.flies` (0–1, default 0.25; the panel's **Flies** slider or `?flies=`) drives fly landings as a Poisson process at 69·flies a minute. Each is answered by a swish aimed at its side (0.54, queued into bouts), a skin twitch (0.41), a stomp (0.033) or a head turn to the flank (0.023); 1.5 swishes a minute come without flies. Over 120 simulated minutes at flies 1 that gives 35.3 swishes, 24.1 twitches, 2.4 stomps and 1.5 flank turns a minute (published 37, 28, 2.3 and 1.6; a twitch is skipped while the last one still ripples). The stomp lifts a fore or the cocked hind about 9 cm with the toe fixed, flexing the carpus or hock, and slams it down on the same spot in 0.08 s. The twitch is three 6–8 cm ripples crossing at odd angles at 11–14 a second over an oval patch of the shoulder, ribs or flank, 1.5 mm in all, with their normal tilt (key `horse-coat-v9`): concentric rings read as a raindrop and one set of parallel ridges as ribs. The ear on the fly's side flicks back for 0.2 s, and the head turns right round to the flank (yaw 2.1). After 20 s at rest the horse dozes, less deeply with flies about (1.0 at flies 0, 0.82 at 0.25, 0.30 at 1): the neck lowers, the lids half close, the breath slows and deepens, and the ears move less, turn back a little and droop sideways; a turn to the flank wakes it. The breath is 12 a minute at rest (was 15.3). The resting hind changes every 30–120 s: the weight comes back onto it for a second and the hips level first. `npm run test:motion` stands 60 s at flies 1 (seeded) and fails if any of the four reactions never comes up or a stomp lifts short; the stand keeps the ik maximum at 0.7 cm and slip at 0.
- **Evidence.** These already exist:
  - an idle hind cock after 3 s, with its side picked at random per standing period (Locomotion.js:427–433)
  - a tail swish every 3–9 s, 1.1 s long (:672)
  - head yaw at random targets (:701)
  - ears at random targets every 0.6–3.1 s (:715)
  - breath at 15.3/min (:460)

  Published fly-response rates (all search summary):
  - tail swish 29.4/min and skin shiver 13.8/min when insects are present (https://animalethics.ku.dk/new-publications/2022/insect-repelling-behaviour-in-horses/)
  - 37 swishes, 28 skin twitches, 1.6 head turns to the flank and 2.3 stomps a minute under fly pressure (https://extension.umn.edu/horse-care-and-management/fly-control-around-horses)
  - Konik horses: https://resolve.cambridge.org/core/journals/animal-welfare/article/protective-behaviour-of-konik-horses-in-response-to-insect-harassment/F091DCB38B2AA52B20C469C6D695B6F9

  The stay apparatus lets a standing horse rest one hind leg and switch between them (https://en.wikipedia.org/wiki/Stay_apparatus, search summary). EquiFACS codes ear actions such as forward, rotated and flattened (https://ar5iv.labs.arxiv.org/html/2102.08983, search summary).
- **Approach.** One "fly pressure" scalar (0–1, a scene option), driving Poisson events in bouts:
  - **Swish.** Swish bouts at the published rates, scaled by pressure, sometimes aimed left or right at a flank, at Locomotion.js:672.
  - **Skin twitch** (panniculus) in the coat.js skinning hook (:420–432). This is a short (about 0.3 s), localised, fast ripple along the normal over a shoulder or flank patch, masked by rest position as `uJiggle` is. It needs a uniform for its centre and time. The ripple frequency is a tuning value; no source was found.
  - **Stomp.** Lift one leg 5–10 cm and set it down hard on the same spot, reusing the swing machinery with zero travel. Add it near the standing logic (:311–319).
  - **Head to flank.** About 1.5 times a minute, a fast head-look target to the flank (:701).
  - **Ears** (:715). They follow the head-look target (both forward), flick back for 0.2 s at a fly event, and droop sideways while the hind is cocked (dozing).
  - **Weight shift.** Switch the cocked hind every 30–120 s (a tuning value), with a visible shift onto the other hip first: the pelvis roll already exists at :482.
  - **Breath.** Drop to about 12/min at rest (ω ≈ 1.26 at :460), slower while dozing.
- **Risk.** Low. The stomp must not trip the standing slip check (it lands on the same spot).
- **Verify.**
  - `npm run test:motion`: the stand pass keeps ik max under 1 cm and slip at 0.
  - A scripted 120 s standing capture: count events per minute against the published rates.

#### P7. Grazing posture and chewing (Medium, M–L, risk Medium)

- **Status.** Done in `grazing`, with option (a): a shader jaw, no jaw bone (`src/horse/jaw.js`, uniform `uJaw` in `coat.js`; the chin whiskers follow through `aJaw` in `FacialHairs.js`). The graze posture itself came earlier with the freeform actions. Numbers used (all search summary): bites 37–58 a minute, fewer on taller sward (https://uknowledge.uky.edu/igc/1993/session37/1); 84 chews a minute on pasture and 69 on hay from a chew sensor (https://www.pubmed.gov/32303328/), taken here as all jaw cycles, bites included; "a step or two every 3 to 8 seconds" (https://horsecognition.blogspot.com/2013/09/grazing-in-motion.html, informal); the jaw opens towards the balancing side and closes towards the chewing side, 4–30 mm sideways, about 12 mm on average (Bonin, MSU thesis 2001, https://d.lib.msu.edu/etd/31113/FULL_TEXT/download). `Actions.graze` runs jaw cycles at 1.4 Hz. With the muzzle down and no step under way a cycle is a bite (55 %, but never more than two chews in a row: plain coin flips gave 27–46 bites a minute depending on the seed): the jaw opens 0.05 rad, the lips part in front of the corner of the mouth, the muzzle dips and the head tears with a short lift and twist. Otherwise it is a rotary chew, 0.02 rad open and 0.025 rad sideways, switching side about every 12 cycles. The jaw turns about the temporomandibular joint in the head's frame; the upper lip near the mouth line turns with it, so the lips stay sealed while chewing (opening the slit alone showed its stair-step inner faces as a dark box and tore the corner). The neck lowers a little more when it swings sideways, or the muzzle lifts (it reached 8.4 cm). The fores stand staggered about 30 cm and a slow step comes every 3–8 s; breakover is eased off on a leg that will stay planted, so it no longer lifts its heel and snaps flat. Measured over 55 s for six seeds: 39–48 bites a minute, lip 3.4–5.4 cm above the ground at a bite, steps 4.3–9.0 s apart, stagger ±0.29–0.32 m, worst stance hoof move 3 mm a frame. Two finishing touches: the grass parts round the lowered head (blades near a capsule from the middle of the head to the muzzle lean away, those under it are pressed down; `uHeadG`/`uMuzG` in World.js, set by `Horse.occluders`), and the slit's inner faces are dark (`gCav` in coat.js), so a bite opens on a dark gap instead of lit stair-steps. Not done: licking, chewing away from grazing, a capture compared with grazing footage.
- **Evidence.**
  - There is no grazing posture and no jaw bone (src/horse/rig.js has no jaw or lip bone). MOTION-NOTES:175: "No chewing, lip movement or licking."
  - Chewing rates: 43–47 chews/min by sound recorders (https://agris.fao.org/search/en/records/68b6c33468d9e68067006d3a, search summary); 84 against 69 chews/min, depending on forage, by an automated chew sensor (https://madbarn.com/research/validation-and-implementation-of-an-automated-chew-sensor-based-remote-monitoring-device-as-tool-for-equine-grazing-research, search summary).
  - A search for published grazing-stance kinematics (one forelimb advanced, forelimb load share) found none. Head and neck lowering is known to flex the thoracic spine (https://madbarn.com/research/the-effect-of-head-and-neck-position-on-the-thoracolumbar-kinematics-in-the-unridden-horse, search summary), so the stance must come from footage.
- **Approach.**
  1. **Graze state.** Add a "graze" idle state in updateHeadLook (:701) that drives the neck cascade (:488–516) down until the muzzle reaches the grass. One fore steps 25–35 cm forward through a standing step. The thorax flexes slightly (:485).
  2. **Step-graze.** Every 10–30 s, a slow single step (tuning values).
  3. **Chewing, option (a), M.** Deform the lower jaw and lips in the coat.js vertex shader with a rest-position mask, as the nostril flare does (`uFlare`, coat.js:55–72): a lateral-rotary mandible motion at 45–85/min.
  4. **Chewing, option (b), L.** A jaw bone in rig.js with skin weights. The head is a separate mesh stitched to the body (docs/HANDOVER.md dead ends), so weights there are more work.
- **Risk.** The neck's range must reach the ground without kinking. Check that the neck springs' targets can sum to it.
- **Verify.**
  - Probe: muzzle height under 5 cm in the graze state.
  - `npm run test:motion`: the stand pass is unchanged.
  - Capture compared with a grazing clip (docs/VIDEO-REFERENCE.md lists behaviour clips not yet measured).

#### P8. Pivot turns about the forehand or haunches (Medium, M, risk Medium)

- **Evidence.**
  - At speed 0 with steer, the yaw rate is `0.35 · 1.3` rad/s (Locomotion.js:257–258), and the root rotates about its own origin (:368–372). The probe: 94° in 4 s, the root moved 0.00 m, 11 footfalls.
  - RDR2 pivots slow turns about the front feet or under the chest and adjusts laterally (GDC 2021, slides https://gta.com.ua/img/news/making-horses-rdr2-gdc2021.pdf, search summary).
  - In a canter pirouette (a turn about the haunches) the stride lengthens to 0.879 s against 0.629 s in collected canter (Burns & Clayton 1997, https://madbarn.com/research/comparison-of-the-temporal-kinematics-of-the-canter-pirouette-and-collected-canter, search summary).
- **Approach.**
  1. In the root-motion block (:368–372), when `v` is under about 0.5 m/s, translate the root each frame so the yaw turns about a pivot point `p` in root space, not about the origin: `pos += R(Δyaw)·(−p) + p`, in world space.
  2. The pivot is x ≈ +0.5 m (under the chest, for a forehand-led turn) by default, or x ≈ −0.7 m (the haunches) as an option, for rollbacks.
  3. The landing plans (:375–386) need a lateral term, so the outside legs cross over and the pivot-end legs step almost in place. Today `landRel.z` is always `restToe.z`.
- **Risk.** The crossing legs can collide. Keep the crossing small and let the IK's leg roll (:607) cover it.
- **Verify.**
  - Probe: the pivot point's world position moves under 5 cm during a 90° turn.
  - `npm run test:motion`: add a steer-at-zero-speed plan; stand and walk ik and slip stay within LIMITS.

#### P9. Pastern near horizontal at the gallop (Medium, S, risk Low–Medium)

- **Status.** Done in `motion-quick-wins`: gallop `fetlockExt` 0.65 at the slow end to `fetlockExtFast` 0.9 at the fast end, canter 0.5. Mid-stance dorsal fetlock angle 111/105/101° at 10/13.5/16 m/s (122° on `main`), fore pastern 23/16/9° from horizontal; canter 122° (129°). `bodyDrop` stays 0.12: 0.135 halved the mid-stance reach error but raised the gallop's robust maximum. The fetlock still follows the sin² shape, not `leg.load` (approach 4).
- **Evidence.** In stance, the fetlock extends by `fetlockExt · sin²(πs)` (Locomotion.js:602–606), with 0.5 at the gallop (gaits.js:141). From the rig's rest pastern (about 59° from horizontal, rig.js:45–53), that leaves the pastern about 30° from horizontal at mid-stance. Published values:
  - fetlock dorsal angles of about 97–106° at the gallop (Butcher & Ashley-Ross 2002, via https://ask.extension.org/kb/faq.php?id=112660, search summary)
  - a distal limb spring compressing 127 mm, with force linear in fetlock angle (McGuigan & Wilson 2003, JEB 206:1325, https://pubmed.ncbi.nlm.nih.gov/12624168, search summary)
  - distal hindlimb data: https://madbarn.com/research/distal-hindlimb-kinematics-of-galloping-thoroughbred-racehorses-on-dirt-and-synthetic-racetrack-surfaces (search summary)

  About 0.8 rad of extension gives roughly 13° from horizontal, a fetlock angle of about 103° and a fetlock drop of about 11 cm, consistent with the 127 mm spring.
- **Approach.**
  1. Make `fetlockExt` speed-dependent at the gallop: 0.6 at the slow end and 0.8–0.85 at the fast end, through a `fetlockExtFast`, the same pattern as P1.
  2. Canter: raise 0.38 (gaits.js:93) to about 0.5.
  3. Check that `bodyDrop` (gaits.js:152, 0.12) still matches the extra leg shortening. Otherwise the IK will straighten the upper leg instead.
  4. Because force is linear in fetlock angle, the fetlock can follow `leg.load` in place of a fixed sin² shape.
- **Risk.** LBS skinning at a hyperextended fetlock may pinch (see P13).
- **Verify.**
  - A per-leg fetlock angle print in a probe or in gait-timing: about 100–105° at mid-stance at 13.5 m/s.
  - `npm run test:motion`: gallop ik within LIMITS.
  - Capture: mid-stance stills at 1/8 speed against a gallop still.

#### P10. Reach model: scapular pivot, pelvis and pitch at touchdown (Medium, M, risk Medium)

- **Status.** Hind part measured in `gallop-footfalls`, no code. At steps of 1/240 s the hip joint moves only 0.6–1.7 cm forward of its rest place between hind touchdown and lift-off at the gallop (10, 13.5, 16 m/s) and the canter (7.5 m/s), so approach 2 has nothing to add: lumbar flexion moves the hip mostly down (0.164 m forward and 0.41 m down per radian), its spring puts peak flexion near hind lift-off, and with the gallop's `rockPivot` 0 the nose-down pitch then lifts the hip about 12 cm. The hind leg is already straight at touchdown (hoof-to-hip distance / leg length 1.00–1.02) and at 0.93–0.95 at lift-off; the longest stance it can span at 16 m/s is about 1.31 m, against 1.29 m used. Raising the hind cap's margin from 0.9 to 0.93 and 0.96 lifted the 16 m/s hind duty only to 0.19 and 0.19–0.20, with lift-off at full stretch. A hind duty of 0.21 therefore needs a different trunk motion: a gallop `rockPivot` like the canter's 0.34 (footage gives that pivot only for the canter, and the gallop's croup trace is too noisy, docs/VIDEO-REFERENCE.md), or the lumbar flexion's phase. The fore part (approach 1, the scapula) is still open; the gallop fore already matches the published 0.19.
- **Evidence.**
  - `legReach = sqrt(R² − h²) + reachBonus` with `h = pivot − drop − 0.055` (Locomotion.js:240–243). The pivots are fixed, and the bonuses are fore 0.13 and hind 0.03 (:107, :117).
  - Duty is capped at `Dmax = 2X·0.9·freq/v` (:299–307).
  - At a 7.5 m/s canter the result is duty 0.29/0.27 against a target of about 0.37, and stance travel of about 1.16 m against about 1.5 m.
  - At the gallop the fore already matches the published 0.19, but the hind (0.18) is below the published 0.21 (SICB abstract, search summary).
  - MOTION-NOTES:185 and :187 name the simplified forelimb and the absence of a moving pelvis as the cause.
- **Approach.**
  1. **Forelimb.** Compute the reach about the scapula's rotation centre (high on the scapula, above the shoulder joint), not about the shoulder joint. That gives a longer radius and more horizontal reach for the same angle, and the `scap` spring (:613) already rotates the scapula.
  2. **Hindlimb.** Add the hip's fore-aft excursion from lumbosacral flexion (`lumb`, :477–483) and from the trunk pitch about `rockPivot` at touchdown and lift-off: the hip is lower and further forward at hind touchdown in canter. Raise the hind bonus to match.
  3. Evaluate `h` at the phase of touchdown and of lift-off, not at the mean.
  4. Leave the gallop's fore alone, since it already matches.
- **Risk.** Medium. Longer stance means more IK stretch near lift-off, the source of P12's slide.
- **Verify.**
  - `npm run gait-timing`: canter 7.5 m/s duty about 0.33–0.37, airborne about 0.2–0.25; gallop 16 m/s hind duty about 0.21.
  - `npm run test:motion`: ik max and slip within LIMITS.

#### P11. Turn speed limit and slowing into turns (Low–Medium, S, risk Low)

- **Evidence.** `maxTurn = 1.3/max(1, 0.35v)` (Locomotion.js:257) fixes lateral acceleration at about 3.7 m/s², so a full-steer gallop at 13.5 m/s turns on a 49 m radius. Tan & Wilson 2011 (Proc R Soc B 278:2105, https://pmc.ncbi.nlm.nih.gov/articles/PMC3107634, search summary) found horses limited by grip, at about 5.5 m/s² on grass in polo and higher on sand, and that horses slow down to turn tighter.
- **Approach.** Raise the cap to about 5 m/s². When the steer is near full, lower the effective `targetSpeed` towards `sqrt(a_max · r_wanted)`, so a hard steer at the gallop slows the horse and tightens the turn. Lean follows automatically through P2 (atan(5/9.81) ≈ 27°), so cap the steer so that the lean stays under about 25°.
- **Verify.** `npm run test:motion`: the steer plan's ik and slip stay within LIMITS. Probe: lateral acceleration at most 5 m/s², and speed falls on hard steer.

#### P12. Gallop end-of-stance slide (Low–Medium, S, risk Low)

- **Evidence.** The gallop slips 4.0 cm at the end of stance (limit 6 cm). MOTION-NOTES:188 says the leg reaches its limit there. Foot-locking talks use a release threshold: when a planted foot cannot be held, release it early and let swing correct it, rather than dragging it (Heuvel, SIGGRAPH 2021 talk, https://history.siggraph.org/wp-content/uploads/2022/06/2021-Talks-Heuvel_The-Right-Foot-in-the-Wrong-Place.pdf, search summary).
- **Approach.** In the leg loop (Locomotion.js:526–584), end stance early (begin breakover and lift-off) when the IK target exceeds reach by more than about 1 cm late in stance. Count the shortened stance in the duty. Alternatively, let breakover's toe pivot (:526ff) absorb the last centimetres.
- **Verify.** `npm run test:motion`: gallop slip under 1.5 cm, and duty from gait-timing barely changes.

#### P13. Muscle bulge under load, and skinning volume (Low–Medium, M–L, risk Medium)

- **Evidence.** MOTION-NOTES:177 ("No muscle bulging under load") and :189 (LBS volume loss at the stifle and elbow). The coat shader already has a skinning hook with rest-position masks (coat.js:420–432).
- **Approach.**
  - **Bulge (M).** Pass the four `leg.load` values as a uniform. Push vertices along the normal by 3–6 mm under masks for the triceps, the quadriceps and the gluteals (tuning values).
  - **Corrective shapes (M).** Driven by stifle and elbow angles; the cheapest fix for the volume loss.
  - **Centre-of-rotation skinning (L).** Per-vertex centres precomputed offline, at LBS cost at runtime (Le & Hodgins 2016, https://la.disneyresearch.com/wp-content/uploads/Real-time-Skeletal-Skinning-with-Optimized-Centers-of-Rotation-Paper.pdf, search summary).
  - **Dual-quaternion skinning.** Needs a custom three.js shader (M–L) and bulges at the joints itself.
- **Verify.** Close-up captures of the stifle and elbow in deep flexion (trot swing, gallop). `npm run test:smoke` for shader compile.

#### P14. Sliding stop and rollback (Low, M, risk Medium)

- **Evidence.** In a sliding stop the hinds plant under and slide while the forelimbs keep stepping. Hoof decelerations are 23–54 m/s² (Fröger & Peham, search summary). In the Criollo "esbarrada", the fetlock reaches about 75° and the hock about 43° (https://www.mdpi.com/2076-2615/14/16/2410, search summary).
- **Approach.** An optional "slide" stop for canter and gallop:
  - hind stance with the toes allowed to slide (exempt from the slip check)
  - deep hock flexion in stance (Locomotion.js:639–658)
  - the forelimbs keep walking
  - then a rollback, which uses P8's haunch pivot

  This is a ranch or reining move, not a free horse's, so it ranks last but one.
- **Verify.** `npm run test:motion` with a slide plan and slip exemptions for the hinds; a side-on capture.

#### P15. Slopes (Low, L, risk Medium)

- **Evidence.** The ground near the horse is flat (src/main.js). On inclines the hindlimbs do more work and the posture changes (Parsons et al. 2008, https://rvc-repository.worktribe.com/output/1430520, search summary).
- **Approach.** Raycast the ground height in the landing plans (Locomotion.js:375–386) and the stance targets. Pitch the trunk to the local slope, add P4's acceleration posture on climbs, and lower the head going uphill.
- **Note.** Only worth it if the terrain gains slopes where the horse walks.
- **Verify.** A probe on a ramped height function; `npm run test:motion` with a height function.

### 3. Map of checklist items and known gaps to proposals

| docs/MOTION-NOTES.md | Status | Proposal |
| --- | --- | --- |
| :136 Speed changes not quantised to the stride | ✓ (`motion-quick-wins`) | P5 (and P4 for the limits) |
| :143 Walk and trot nod tuned by eye | ~ | No change proposed: amplitudes are plausible (nose 8.4 cm, poll 6.6 cm at walk; nose 10.4 cm, poll 8.7 cm at trot). Rhodin 2022 gives timing (https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9657284/, search summary) but no centimetre values were found. See Open questions. |
| :163 Pastern not near horizontal at the gallop | ✓ (`motion-quick-wins`) | P9 |
| :175 No chewing, lips or licking | ✓ chewing and lips (`grazing`); no licking | P7 |
| :177 No muscle bulging | ✗ | P13 |
| :178 No skin twitches | ✓ (`standing-life`) | P6 |
| :181 Lean "tan θ ≈ v·ω/g" ✓ | ✓ (`motion-quick-wins`, 95 %) | P2 |
| :183 No pivot about the forefeet | ✗ | P8 |
| :185 Hinds at the reach limit at the canter | ~ | P10 |
| :187 Reach caps the fast duty | gap (gallop hind: trunk motion, not reach; P10 Status) | P10 |
| :188 Gallop end-of-stance slide | gap | P12 |
| :189 LBS volume loss | closed by CoR skinning (`cor-skinning`, look 1) | P13 |
| Not on the checklist: gallop pitch | ✓ (`motion-quick-wins`) | P1 |
| Not on the checklist: gallop aerial time | ✓ (`gallop-footfalls`) | P3 |
| Not on the checklist: acceleration and braking posture | ✓ (`accel-brake-posture`) | P4 |

### 4. Motion missing entirely (part 3), ranked

1. **Acceleration and braking posture, and the halt's posture** (P4). Halts already end square and take sensible distances; what is missing is the posture on the way there.
2. **Standing life** (P6): bouts of response to flies, skin twitch, stomps, the head to the flank, ears driven by attention, alternating hind rest Done in `standing-life`.
3. **Turning.** The lean is too small (P2), the pivot is missing (P8) and there is no slowing into turns (P11). The bend through the spine and the lead changes are already good.
4. **Grazing and chewing** (P7). Done in `grazing`.
5. **Transitions.** They are already reasonable. Gait changes happen leg by leg within about a stride. The trot-to-canter strike-off makes the outside hind the first canter beat, with one or two trot beats possible first. Nauwelaerts, Aerts & Clayton 2013 describe the trot-to-canter transition as taking about 2.5 strides and initiated by the forelimbs (https://thehorse.com/150974/examining-the-trot-to-canter-transition-step-by-step/, search summary). That is consistent if "initiated" refers to the forelimb timing changing first. No proposal: worth a check against the paper if it can be read.
6. **Sliding stop** (P14).
7. **Slopes** (P15).

### 5. Survey: learned, data-driven and physics methods

The project is GPL-3.0-or-later (LICENSE, package.json). Anything shipped in it must allow redistribution and commercial use. CC BY-NC and "research or education only" terms do not.

| Approach | Code licence | Data and licence | Horse data? | Browser fit | Verdict |
| --- | --- | --- | --- | --- | --- |
| Mode-Adaptive Neural Networks (Zhang et al. 2018, doi 10.1145/3197517.3201366) in AI4Animation | "only for research or education purposes, and not freely available for commercial use or redistribution" (https://github.com/sebastianstarke/AI4Animation, fetched) | dog mocap, CC BY-NC 4.0 (fetched) | No (dog) | Inference is small (an MLP), so it is feasible in JS | No: licence, and no horse data |
| DeepPhase / periodic autoencoder (Starke et al. 2022, https://i.cs.hku.hk/~taku/deepphase.pdf, search summary) | AI4Animation terms | needs mocap | No | Feasible | No. The idea, a phase manifold per body part, is what Locomotion.js already does explicitly with per-leg cycles. |
| walk-the-dog (periodic phase manifolds across species, https://github.com/PeizhuoLi/walk-the-dog) | not checked | needs mocap | No | — | No: no horse data |
| Learned Motion Matching (https://github.com/orangeduck/Motion-Matching, fetched) | MIT | LaFAN1 data CC BY-NC-ND 4.0 (fetched) | Human | Motion matching needs a clip database | No database. The technique is reusable: inertialization for gait and posture changes. |
| PFERD horse mocap (https://github.com/Celiali/PFERD, fetched; Sci Data 11:497, doi 10.1038/s41597-024-03312-1) | CC BY-NC-SA 4.0 | C3D, FBX and hSMAL on Dataverse (doi:10.7910/DVN/2EXONE); terms not verified | Yes | Clips could drive motion matching | Not shippable (NC is incompatible with GPL). Possible offline use to measure numbers (duty, pitch, angles) if the Dataverse terms allow it, since measured facts are not the data itself. |
| VAREN horse body model (https://varen.is.tue.mpg.de/license.html, search summary) | non-commercial research | — | Shape model | — | No |
| Truebones animal mocap (https://truebones.gumroad.com/l/skZMC, search summary) | paid, no longer free | — | some | — | No |
| Vienna Horse Data Collection (https://horse.cs.uni-bonn.de/vhdc-home.html, search summary) | CC BY-SA 3.0, unverified (host blocked) | unverified | Yes | — | Doubtful: BY-SA 3.0 is not declared compatible with GPLv3 (4.0 is). Verify first. |
| Equine locomotion mocap (https://horselocomotion.c4279880.myzen.co.uk/horse_motion_capture_data_faq.html, search summary) | all rights reserved | — | Yes | — | No |
| Ponymation (learned from video, ECCV 2024, https://arxiv.org/abs/2312.13604, search summary) | unknown | video-derived | Yes | Heavy | No: research code, licence unknown |
| Physics controllers (Coros et al. 2011, https://www.cs.ubc.ca/~van/papers/2011-TOG-quadruped/index.html, search summary) | technique from a paper | no data needed | n/a | Needs an articulated-body simulator (WASM) at 120 Hz or more, and a lot of tuning | Not now. The visible gain is small against the current kinematics. |
| RL imitation (DeepMimic-style) | various | needs reference motion | No | Training offline; policy and simulator at runtime | No: no reference motion, and heavy |

**Verdict.** The procedural approach should stay. It already does what the learned methods would mainly bring: explicit per-leg phases, which is DeepPhase's main idea, and footfall timing tied to published numbers. A learned controller without horse data would be worse, and the horse datasets cannot be shipped under GPL. Four techniques are worth borrowing, all compatible with the current code:

- **Inertialization** (from motion matching): blend gait-parameter changes by decaying the offset instead of a linear cross-fade.
- **Phase-synced speed and gait changes** (RDR2): P5.
- **Stop matching and distance matching** (Paragon, via https://forums.unrealengine.com/t/distance-matching-locomotion-giving-it-a-shot/122622, search summary): plan the last strides of a halt to land square at a chosen spot. The square-halt logic already gets most of this.
- **A GRF-driven trunk**: let leg loads drive the trunk springs, as P4 and P5 do. This is the realistic middle ground between kinematics and physics.

## Changes

None, research only. Later, P1, P2, P5 and P9 were implemented in `motion-quick-wins` (see their Status lines), P4 in `accel-brake-posture`, P3 in `gallop-footfalls` and P6 in `standing-life`; the hind part of P10 was measured there and left without code.

## Verification

- **`npm run test:motion`** passes:

  | Gait | ik mean | ik max | slip |
  | --- | --- | --- | --- |
  | stand | 0.04 cm | 0.6 cm | 0 cm |
  | walk | 0.34 cm | 6.8 cm | 2.2 cm |
  | trot | 0.74 cm | 8.1 cm | 1.3 cm |
  | canter | 1.27 cm | 9.4 cm | 2.4 cm |
  | gallop | 1.65 cm | 12.8 cm | 4.0 cm |

  Trunk acceleration max is 31.5 m/s² (limit 60). The horse is on the left lead on the left turn, with 1 flying change. Limits are in tools/motion-check.mjs.
- **`npm run gait-timing`**:

  | Gait, speed | Freq | Duty F/H | Airborne | Other |
  | --- | --- | --- | --- | --- |
  | walk 1.6 | 0.91 Hz | 0.59/0.56 | — | hind −1.5 cm; withers 2.0 cm |
  | trot 3.8 | 1.57 Hz | 0.42/0.41 | 0.13 | tracking −0.1 cm; withers 7.7 cm |
  | canter 4.6 | — | 0.45/0.42 | 0.18 | pitch ±7.8° peaking at 0.72; head lowest at 0.68 |
  | canter 5.6 | — | 0.37/0.35 | 0.26 | — |
  | canter 7.5 | 1.81 Hz | 0.29/0.27 | 0.32 | — |
  | gallop 10 | 2.15 Hz | 0.29/0.28 | 0.25 | pitch ±3.5° at 0.78; head lowest at 0.88 |
  | gallop 13.5 | 2.25 Hz | 0.23/0.22 | 0.32 | — |
  | gallop 16 | 2.33 Hz | 0.19/0.18 | 0.38 | — |

  Aerial time follows from these: 0.116, 0.142 and 0.163 s at 10, 13.5 and 16 m/s.
- **Scratch probe**, at <scratch>/motion/probe.mjs. It is outside the repo and may be cleared. It drives `Locomotion` headless at 120 Hz with `buildSkeleton` and samples root, body and bone transforms. Recreate it from this description if needed.

  Halts (stop command to `standing`):

  | Halt from | Standing after | Footfalls | Distance |
  | --- | --- | --- | --- |
  | walk 1.8 | 1.51 s | 6 | 0.4 m |
  | trot 3.8 | 1.57 s | 8 | 1.7 m |
  | canter 5 | 2.13 s | 9 | 3.0 m |
  | gallop 13.5 | 3.83 s | 28 | 21.6 m |

  Turn on the spot (steer 1, speed 0, 4 s): 94° of yaw, the root moved 0.00 m, 11 footfalls.

  Mean trunk pitch: canter steady −0.07°, accelerating +0.64°; gallop steady 0.00°, braking −0.26°.

  Turns:

  | Turn | Yaw rate | Radius | Lean (ideal) | Bend |
  | --- | --- | --- | --- | --- |
  | trot 3.8, steer 0.6 | 0.59 rad/s | 6.5 m | 7.2° (12.8°) | 4.0° |
  | canter 5, steer 1 | 0.74 rad/s | 6.7 m | 11.9° (20.7°) | 5.1° |
  | gallop 13.5, steer 1 | — | 49 m | 11.9° (20.7°) | 1.9° |

  The lateral acceleration cap implied by Locomotion.js:257–258 is about 3.7 m/s².

  Vertical range: walk 1.6 nose 8.4 cm, poll 6.6 cm, withers 2.2 cm; trot 3.8 nose 10.4 cm, poll 8.7 cm, withers 7.7 cm.
- **Derived by hand from the rig** (rig.js:45–64) and gaits.js:141: gallop pastern about 30° from horizontal now; about 13° at fetlockExt 0.8.
- **Code read:**
  - src/horse/Locomotion.js (all), src/horse/gaits.js (all), src/horse/rig.js, src/horse/coat.js (vertex hooks), src/main.js (gait speeds, demo, steering), src/preview.js (`?gp=` tuning), tools/motion-check.mjs, tools/gait-timing.mjs
  - docs/MOTION-NOTES.md, docs/HANDOVER.md, docs/VIDEO-REFERENCE.md
- **Sources.** Journal hosts could not be fetched from this environment: www.ncbi.nlm.nih.gov, pmc.ncbi.nlm.nih.gov, cob.silverchair.com, sicb.org, ora.ox.ac.uk, madbarn.com, www.mdpi.com, arxiv.org and horse.cs.uni-bonn.de. Every journal number above therefore comes from search summaries and is marked so. Only the GitHub pages (AI4Animation, Motion-Matching, PFERD) were fetched.

## Open questions

1. **Canter duty at 7–8 m/s.** What duty do published data give there (Takahashi 2023, https://pmc.ncbi.nlm.nih.gov/articles/PMC10218737)? This decides how far P10 must go. The 0.37 target is the model's own `dutyFast`, not a published value.
2. **Gallop aerial time.** What exact value does Witte et al. 2006 give? P3 assumes our slow-end 0.116 s, which agrees with the footage's upper bound. Confirm it.
3. **Walk and trot nod in centimetres.** Are there head and withers amplitudes for sound horses, to close MOTION-NOTES:143? Rhodin 2022 and the Pfau/Buchner papers may have them.
4. **Gallop pitch.** Is the SICB "trunk pitch range" measured at the withers, the sacrum or a trunk segment? This decides whether P1 targets the body pitch or the withers' motion. Check withers minus croup on `seg03` per docs/HANDOVER.md:109.
5. **PFERD Dataverse terms** (doi:10.7910/DVN/2EXONE). Do they allow offline measurement and publishing the derived numbers?
6. **VHDC.** What are its licence and contents (host blocked)?
7. **Pivot point** (P8). Should the default pivot be the forehand (RDR2 style) or the haunches?
8. **Chewing** (P7). Is a jaw bone in the rig wanted, or is a shader deformation enough? Answered in `grazing`: a shader deformation is enough for chewing and biting; a bone would pay only for a wide opening such as a yawn, where the inside of the mouth shows.
9. **Fly pressure** (P6). Should it be a scene option (season or time of day) or always on at a low level? Answered in `standing-life`: always on at a low level (0.25), set by a panel slider or `?flies=`; tying it to the season or time of day is left open.
10. **Access.** Allowing the journal hosts (ncbi, silverchair, mdpi, madbarn, arxiv, sicb, ora) would let the marked numbers be checked against the papers before tuning.
