# Reference footage: what was measured and what changed

The gaits were checked frame by frame against footage of real horses:

- 18 clips from the documentary *Wild Horses of Australia*, the owner's pick of
  reference footage (YouTube `lgV1CB8Zhf4`).
- 4 green-screen stock clips (YouTube `UR_3cgjCnBA`).
- 14 phone clips of a bay Thoroughbred mare doing laps of her paddock, filmed
  from a pony (`fast-racehorse-doing-laps-…-seg01..14`): bucks, a half-rear,
  leaps, head tosses, grazing and an alert stance.

The footage is third-party material used as motion reference only. It is
**not** part of this repository's code or assets and is not covered by its
licence. The clips sit on the separate `video-snippets` branch and are never
merged into `main`. That branch's `video/README.md` labels every clip:

- its shots with time ranges
- gait, view and camera
- whether it plays in real time or in slow motion
- what it is good for

Only the measurements below come into the project.

## Method

1. **Labelling.** Cuts were found with ffmpeg scene detection, then every
   shot was checked by eye from timestamped contact sheets.
2. **Tracking.** In side-on shots, a bay or chestnut horse is found by colour
   in each frame and cropped around its centre, so a camera that tracks
   imperfectly doesn't matter.
3. **Stride period.** The period comes from how closely the horse's
   silhouette matches itself a given number of frames later (the first clear
   minimum).
   - Walk at 1.0 Hz and trot at about 1.56 Hz are real time.
   - Canters at 1.0–1.15 Hz can only be slow motion, about 2×.
   - In slow-motion shots only *phases* (fractions of a stride) are used,
     never absolute times.
4. **Footfalls.** Touchdown and lift-off of each leg were read by eye from
   enlarged consecutive frames of one stride.
5. **Rocking.** The heights of the nose, withers and croup were taken from
   the silhouette in every frame over about 5 strides, then averaged by stride
   phase. Our horse is rendered without mane and tail for this, so both
   silhouettes run from nose to buttock.
6. **Our horse, same way.** `tools/gait-timing.mjs` gives the procedural
   gaits' footfalls, pitch and head motion. `preview.html?gait=…` with
   `window.__step(dt)` captures frames that go through the same silhouette
   measurement.

All phases below run from the **trailing hind's touchdown** (0) through one
stride (1). The leading leg is called right, so the footfall order is LH, RH,
LF, RF.

## Canter: working canter, young brumby, side-on (`wha-02m25s…`)

| | Footage | Before | After (5.0 m/s) |
| --- | --- | --- | --- |
| Footfalls: RH, LF, RF touchdown | 0.13, 0.17, 0.38 | 0.15, 0.19, 0.35 | 0.13, 0.17, 0.38 |
| Duty factor (share of the stride a hoof is down) | ≈ 0.46 (leading fore 0.38 → 0.86) | 0.24–0.26 at the app's 6.8 m/s: the leg-reach limit cut it far below the 0.36 asked for | 0.39–0.41 (0.42–0.45 at 4.6 m/s) |
| All four hooves off the ground | ≈ 0.14–0.16 of the stride | 0.39 | 0.22 (0.18 at 4.6 m/s) |
| Forehand highest | ≈ 0.7, late in the leading fore's stance | ≈ 0.2: opposite phase | 0.72 |
| Forehand lowest | ≈ 0.05, as the trailing hind lands | ≈ 0.65 | ≈ 0.2 |
| Head lowest relative to the withers | ≈ 0.7 | ≈ 0.25 | ≈ 0.7 as first reported; really 0.83 (a measurement bug, see the second pass below) |
| Croup height | nearly level: the trunk rocks about the hindquarters | large bounce | bounce reduced |

The old canter spent about 40% of every stride in the air with short,
stabbing stances. It looked floaty and bouncy next to the real horse, and its
rocking ran backwards.

## Canter, second pass: rocking, neck, hind swing and leads

The other canter clips were checked for a second side-on horse, but none
gives clean strides: the herd on the ridge (`wha-18m00s…`) overlaps
throughout, the grey (`wha-22m49s…`) crosses the frame behind logs in about
one stride, and the close bays (`wha-18m32s…`) fill the frame. The young bay
in `wha-02m25s…` stays the reference. Its five strides were compared with
ours phase by phase, side by side, and by silhouette.

For the silhouette, the horse's length is taken from nose to buttock. Ours is
rendered without mane and tail so it is cut the same way as the bay, whose
black tail and mane fall outside the colour mask. The "head" window now
takes only pixels above the chest: a fore hoof reaching forward under the
nose had been pulled into it. Footage: 5 strides; ours: 3 strides at 5.0 m/s.

| | Footage | Before | After |
| --- | --- | --- | --- |
| Withers region, rise and fall (% of body length) | 14.2 | 8.8 | 12.5 |
| Croup, rise and fall (% of body length) | 3.9 | 3.1 | 3.1 |
| Trunk pitch (skeleton) | — (published pelvic pitch range at the canter: 15–16°) | ±4.9° | ±7.8° |
| Head lowest against the withers (skeleton) | ≈ 0.7 (silhouette) | 0.83, ±4 cm | 0.68, ±18 cm |
| Head against the neck, silhouette (% of body length, lowest at) | 9.1 at 0.7 | 2.2 at 0.8 | 7.0 at 0.6–0.9 |
| Head against the neck, silhouette, fitted to the stride (± % of body length, highest at) | ±3.2 at 0.30 | — | ±3.5 at 0.26 |
| Neck and head | neck low, nose well out in front | neck upright, face near vertical | neck low, nose out |
| Hind hooves at 0.7 | extended far behind the buttock, soles up | already under the hip | extended behind the buttock |
| Leading fore | lands well ahead of the other fore | lands level with it | lands 10 cm ahead |

The silhouette's head window covers the whole head, so its reading changes
with the angle the face is carried at as well as with its height. The
skeleton figures (`npm run gait-timing`) say where the head really is.

The head-against-the-neck figure for ours was first given here as 4.2. That
does not reproduce: measured again on the committed code, with the same
capture settings, it reads 7.0. The footage's larger peak-to-peak comes mostly
from noise: there are only five strides, and they differ a lot from one another.
Fitted with a sine at the stride frequency, all frames together, the head
swings ±3.2% of body length in the footage and ±3.5% in ours, highest at 0.30
and 0.26. So the canter head swing already matches the footage, and no
parameter was changed for it.

Changes:

- **Rocking about the hindquarters.** The canter pitch is ±7.8° (was ±4.9°),
  about a point 0.34 m behind the trunk's centre, over the loins, so the
  withers rise and fall about three times as much as the croup.
- **Neck and head.** The neck is carried lower and swings down as the
  forehand rises (nod 0.4 rad, was 0.16), and the face opens, nose out.
- **Hind swing.** After lift-off the hind keeps moving back for about a
  third of its swing, as far as the leg can reach with the hoof raised, then
  folds forward fast. The hoof lifts 22 cm (was 16).
- **Leads.** Canter and gallop now have a lead. On a turn the horse strikes
  off on the inside lead with the outside hind as the first beat, and when
  the turn reverses it makes a flying change in the air. The leading fore
  lands 5 cm further forward and the trailing fore 5 cm further back, after
  Back et al. 1997 (see `RESOURCES.md`). The hinds use their full reach at
  the canter, so they have no room for the same shift.
- **Unchanged:** footfall timing, duty factor (0.39–0.41 at 5.0 m/s) and
  suspension (0.22).

## Gallop: bay, side-on, long lens over red desert (`wha-00m57s…`)

The bay is tracked by darkness, because its coat colour matches the sand;
the silhouette's upper part keeps its own shadow out. Identical gathered
poses come every 11 frames: **2.27 strides per second, real time**, a
typical gallop rate.

| | Footage | Before | After (13.5 m/s) |
| --- | --- | --- | --- |
| Stride frequency | 2.27 Hz | 2.25 Hz | 2.25 Hz |
| Suspension | one, legs gathered under the body; short, ≈ 0.15–0.25 of the stride (11 frames a stride limit the precision) | 0.35 | 0.32 (0.25 at 10 m/s) |
| Duty factor | — (published at race speed: ≈ 0.2–0.25) | 0.19–0.20 | 0.22–0.23 (0.28–0.29 at 10 m/s) |
| Forehand highest | ≈ 0.8 | 0.68 (set by analogy with the canter) | 0.78 |
| Head lowest relative to the withers | ≈ 0.8 | — | 0.6–0.7, with a third of the footage's swing; 0.7–0.9 with the footage's swing after the second pass (below) |
| Neck and head | neck long and low, nose pushed out in front, face well off vertical | neck lowered but the head tucked, face near vertical | neck long and low, head opened, nose out |

Changes:

- **More reach at the gallop.** The trunk settles 12 cm (was 9 cm), the
  legs' natural compression at speed, and the fast-end duty factor is
  0.23–0.24.
- **Rocking timing.** The rocking and the neck swing are aimed later in the
  stride (`rockPeak` 0.58, `nodPeak` 0.5), so both peak at about 0.8, as
  measured.
- **Head and neck.**
  - Neck carriage is lower at the gallop, and the nod is larger.
  - The head now cancels the neck's static lowering in full and opens at
    speed. Before, lowering the neck dragged the face toward vertical.

Note: the 0.78 and 0.83 first given for the head were wrong.
`tools/gait-timing.mjs` read the head's position before the neck had been
updated for the frame. Measured again by silhouette, the head of our gallop
swings against the neck by 4.4% of body length, lowest at 0.6–0.7; in the
footage it swings 12.6%, lowest at 0.7–0.9. The second pass below fixes
this.

### Gallop, second pass: neck swing

Measured the same way on both: the silhouette is traced (ours rendered with
`?nohair` and mirrored to face left like the footage), and heights are
binned by stride phase from the trailing hind's touchdown, in % of the
nose-to-buttock length. "Withers" is the top of the outline 30–40% of the
way back from the nose; "head" is the mean height of the front 8%.

| At 13.5 m/s | Footage | Before (`nod` 0.2, `nodPeak` 0.5) | After (`nod` 0.45, `nodPeak` 0.6) |
| --- | --- | --- | --- |
| Head above withers, swing | 12.6% | 4.1% | 13.1% |
| Head above withers, lowest | 0.7–0.9 | 0.6–0.7 | 0.7–0.9 (lowest at 0.8) |
| Withers, swing (highest) | 10.7% (0.7–0.9) | 6.5% (0.7–0.8) | 5.2% (0.7–0.9) |
| Nose against the base of the neck (skeleton, `npm run gait-timing`) | — | ±3.3 cm, low at 0.48 | ±18 cm, low at 0.88 |

- **Why the swing was small.** As the forehand rises, the trunk's pitch
  lifts the head, which sits far ahead of the withers, and the neck's
  stride swing lowers it. At `nod` 0.2 the two nearly cancelled, so the
  head moved with the withers. The swing grows quickly with `nod`
  (skeleton: 2.6%, 11.5% and 20.5% of body length at 0.2, 0.4 and 0.6).
  0.45 matches the footage and is close to the canter's 0.4.
- **Timing.** `nodPeak` 0.6 puts the head's low point at 0.8, in the
  middle of the footage's 0.7–0.9, with the forehand highest at 0.78 as
  before.
- **Phase-aligned pairs** show the same thing: the neck is raised over the
  first third of the stride and lowest through the leading fore's stance
  and lift-off, as in the footage.
- **At other speeds** the swing stays close: ±20 cm at 10 m/s and ±17 cm at
  16 m/s (skeleton).
- **Unchanged:** trunk pitch (±3.5°), footfall timing, duty factor and
  suspension.
- **Still apart:** the footage's "withers" window rises about twice as
  much as ours. On a horse galloping with its neck stretched, that window
  lies on the upper neck as much as on the withers, and the croup trace of
  this clip is too noisy to tell how much of the rise is trunk pitch, so
  the pitch was left as it is.
- **Later (`motion-quick-wins`):** the pitch was raised to the published
  range (Wilson/Witte, ±6.3° at 9 m/s to ±9.9° at 17 m/s): ±6.6° at
  10 m/s, ±8.4° at 13.5 m/s and ±9.6° at 16 m/s, peak still at 0.78.
  The neck's swing grows with speed (`nod` 0.5 → `nodFast` 0.7), so the
  head still swings ±19–20 cm against the base of the neck across the
  range, lowest at 0.88. The withers silhouette was not re-measured.
- **Later (`gallop-footfalls`):** the footfalls spread as the stances
  shorten, so the suspension stays about 0.12 s at every speed (Witte et
  al. 2006) instead of growing with it: 0.29 of the stride at 13.5 m/s
  (was 0.32), 0.24 at 10 m/s, 0.29 at 16–17 m/s (was 0.38). That is
  closer to the footage's 0.15–0.25, but still above it; the duty factor
  is unchanged.

## Trot: brumbies along a skyline, side-on (`wha-50m48s…`), real time

The horses overlap in most frames, so only one horse's near hind reads
cleanly for about one stride. It lands, stays down about 7 of the 16 frames
of the stride (duty ≈ 0.4) and lifts. That timing already matched ours
(duty 0.40–0.42, 1.57 strides a second, 13% airborne). The close trot in
`wha-17m30s…` is framed too tight: the hooves are out of shot.

Two things went beyond timing, so they were checked against published trot
kinematics and the footage's overall look, and measured on ours with
`npm run gait-timing`.

| At 3.8 m/s | Real working trot | Before | After |
| --- | --- | --- | --- |
| Hind hoof vs the print the fore on the same side just left | in it or a little past ("tracking up") | 18 cm short | in it (0.7 cm short); 8 cm past at 4.6 m/s |
| Withers travel per diagonal | ≈ 6–9 cm | 13 cm | 7.7 cm |
| Nose relative to the withers | small | 11.5 cm | 6.6 cm |

Changes:

- **Tracking up.** At the trot the hind stance sits further under the
  body and the fore stance a little further back. The trunk settles 6 cm
  (was 3 cm) to give the hind leg the reach.
- **Bounce.** Less vertical bounce at the trot.
- **Walk.** Tracking at the walk improved in two steps.
  - The same stance changes as the trot.
  - Later, slower and longer walk strides: 0.94 per second at 1.8 m/s, against
    1.0 for the smaller brumbies in the footage. The hind leg's stifle and hock
    now also open together in stance.
  - Result: at a medium walk (1.8 m/s) the hind hoof lands 12 cm past the fore
    print (published: 10–30 cm), and from about 1.6 m/s it lands in it or past.
  - An earlier note blamed a high hip joint in the rig. The rig's hip height
    and segment lengths agree with published hindlimb measurements, so it was
    left as it is (see `MOTION-NOTES.md`).

## Walk and trot

| | Footage | Model |
| --- | --- | --- |
| Walk stride frequency (`wha-03m50s…`, close dark bay, real time) | 1.0 Hz (smaller horses) | was 1.01 Hz at 1.6 m/s; now 0.94 Hz at the app's 1.8 m/s, a Thoroughbred's longer stride |
| Walk duty | — (published: ≈ 0.6) | was 0.54 front, 0.46 hind (reach-limited); now 0.59 / 0.56 at 1.6 m/s and 0.55 / 0.52 at 1.8 m/s (the longer stride trades a little stance for the over-track) |
| Trot stride frequency (`wha-17m30s…`, `wha-50m48s…`, real time) | ≈ 1.56 Hz | 1.57 Hz at 3.8 m/s: unchanged |
| Trot duty, airborne share | — (published: ≈ 0.4–0.45, short suspension) | was 0.41 front, 0.37 hind, 0.15 airborne; now 0.42 front, 0.40 hind, 0.13 airborne |

## What changed in the animation

- **Duty factor falls with speed within each gait.** `duty` holds at the
  slow end of the gait's speed range and `dutyFast` at the fast end.
- **The legs can sweep further in stance.**
  - The trunk settles lower as soon as the horse moves, which is how a
    loaded leg compresses. Before, this only grew with speed up to 10 m/s.
  - The reach model credits the shoulder blade's rotation and the pelvis
    rocking more: fore +13 cm, hind +9 cm, up from +10 and +2.
  - The motion check still passes: planted hooves slip at most 3.8 cm (3.6
    before), and peak vertical trunk acceleration is 39 m/s² (43 before).
- **Canter timing comes from the footage.**
  - Footfall offsets as measured.
  - The canter's speed range is now 4.2–8.5 m/s, and the app's canter
    speed is 5.0 m/s, a working canter (it was 6.8 m/s).
  - Gait thresholds moved to match: trot to canter at 4.8 m/s, canter
    back to trot at 4.3 m/s, canter to gallop at 9.0 m/s, and back at
    8.0 m/s.
- **Canter and gallop rock with the stride.**
  - The pitch and the neck swing are locked to the stride phase (`rockPeak`
    and `nodPeak` in `gaits.js`), so the forehand rises through the leading
    fore's stance and the head counter-swings.
  - Symmetric gaits keep the load-driven pitch.
  - The gallop uses the same rule, later measured from the desert gallop
    (below).
- **Smaller adjustments.** Lower neck carriage and a higher tail at the
  canter, as in the footage. Less vertical bounce at the canter, so the
  rocking dominates.

## Play: bucks, rears, tosses, grazing (`fast-racehorse-doing-laps-…`)

Real time, 30 fps, portrait 1080×1920, hand-held from a moving pony, so only
timings and shapes within one frame are measured, not travel. Times are in
seconds from the start of each file (each file opens with a lead-in that
repeats the end of the previous one; see `video/README.md`).

| Movement | Clip, time | Footage | Used for |
| --- | --- | --- | --- |
| Buck in canter | seg05 4.10–4.60, side-on | Head drops through the last canter stride (4.10–4.27). Both fores plant and prop (4.30); the hinds leave the ground and the croup rises (4.33). Hinds kicked back and up 4.37–4.47, peak 4.43; flexing down 4.50; landing under the body 4.57–4.60, then canter again. Hinds airborne ≈ 0.30 s, about one canter hind swing. | `buck` |
| Buck, peak pose | seg05 4.43 | Croup ≈ 20–25° above the withers (topline). One hind kicked out with the cannon nearly horizontal, hoof at ≈ ¾ hip height; the other hind hangs flexed. Fores braced, the leading one ≈ 25° forward of vertical. Poll at withers height, muzzle at the height of the point of shoulder. Tail flagged up and back. | `buck` pose |
| Half-rear | seg08 9.00–9.80, from behind | Hinds plant under the body at 9.00 after a few bounding strides; forehand rises 9.07–9.20; high 9.20–9.50 (trunk steep, forelegs folded, head high); coming down while turning left 9.60–9.73; fores land ≈ 9.80. Rise ≈ 0.2 s, hold ≈ 0.3 s, descent ≈ 0.25 s. | `rear` |
| Leap out of the rear | seg08 9.80–10.80, side-on | Head and neck low on landing (9.80–9.95), head rising and gathering (10.00–10.07). Leap 10.13–10.33: forehand rising, forelegs folded with the knees at chest height, trunk ≈ 25–30° nose-up, peak 10.2–10.3. Forelegs reach and the trunk levels 10.40–10.60; fores land 10.67–10.75, canter from 10.8. | `rear` with leap |
| Playful leap in canter | seg09 0.30–0.60 | One bounding stride: forehand up, forelegs tucked high, head high, tail up, then on in canter. | `leap` (same pose as above, from canter) |
| Head toss | seg09 1.67–2.07, canter toward camera | Head starts up and twisting 1.67; nose flung up and back with the neck arched up 1.77–1.93; back down 1.93–2.07. Up ≈ 0.1 s, hold ≈ 0.17 s, down ≈ 0.13 s; the stride carries on unchanged. | `toss` |
| Grazing | seg14 ≈ 6.0, seg03 ≈ 9 | Neck ≈ 45–50° below horizontal from the withers, face near vertical, muzzle on the ground; fores staggered, one ahead. Slow steps between bites. | `graze` |
| Alert | seg10 ≈ 1.5 | Neck ≈ 65–70° above horizontal, face ≈ 45° below horizontal, ears forward, square stance. | `alert` |

Freeform (`Freeform.js`) strings these together the way the footage does:
laps in canter with bucks, leaps and tosses in them, a rear with a leap out
of it, grazing and slow steps in between.

## The green-screen clips

The four green-screen clips were looked at frame by frame and **left out**.
They show the artefacts of generated video:

- legs merge, multiply and change length from one frame to the next
- hooves appear and vanish
- the horse never travels
- the leg motion has no regular stride period: the silhouette measurement
  finds none

Footfalls taken from them would not be a real horse's.

## Not yet measured

- Individual gallop footfall times: at 25 fps the gallop gives only 11
  frames a stride, and motion blur hides the contacts; high-speed footage
  would settle them.
- Hoof contact detail from the close-up hooves in `wha-18m32s…`: fetlock
  sink, heel-first landing.
- Behaviour: sparring in `wha-00m18s…`, a
  foal lying down in `wha-22m55s…`.
- A second side-on canter: the other canter clips have no horse clear of the
  herd for a full stride.
- Gallop trunk pitch: the desert gallop's croup trace is too noisy to
  separate trunk pitch from neck motion in the withers' rise.
