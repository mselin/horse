# Motion notes: analysis, references and checklist

How the horse's motion is built, what was measured, what changed, and what
reference material to compare it against.

## How the motion is built

| Layer | File | What it does |
| --- | --- | --- |
| Gait data | `src/horse/gaits.js` | For each gait: footfall phase of each leg, duty factor at the slow and fast end of the gait's speed range, stride frequency against speed, swing height, joint-flexion amplitudes, trunk and neck amplitudes, surge, and for canter and gallop the stride phase of the rocking. Values from the literature in `RESOURCES.md`; canter timing, rocking, neck motion and hind swing, and the gallop's rocking and neck swing, measured from footage (`VIDEO-REFERENCE.md`) |
| Leg timing | `Locomotion.js` | Each leg runs its own cycle. The current gait sets where each leg *should* be, and a leg only catches up or waits while it is in the air, so gaits change within about a stride, leg by leg, instead of cross-fading two footfall patterns |
| Leads | `Locomotion.js` | Canter and gallop are defined for the right lead; on the left lead each leg follows its mirror image's timing. The lead is picked from the turn as the horse strikes off, and the stride phase is anchored on the outside hind so it makes the first beat. A turn against the lead for half a second asks for a flying change: it waits for a suspension in which every leg can be retimed within limits, then sets each leg's swing rate so that it lands exactly on the new pattern. The leading fore lands 5 cm further forward and the trailing fore 5 cm further back |
| Stance | `Locomotion.js` | The hoof is planted in world space; breakover pivots it about the toe at the end of stance. Stance length adapts to speed so the stance never needs more reach than the leg has (stance time shortens with speed, swing time stays about constant, as in real horses) |
| Swing | `Locomotion.js` | Planned in the horse's heading frame, from lift-off to the planned landing. The fore-aft path is a cubic Hermite curve: the hoof follows through backward, swings forward, overshoots a little and **retracts** onto the landing spot. At canter and gallop the hind first keeps moving back for about a third of its swing, starting at the stance speed (so lift-off is smooth) and easing to rest, as far as the leg can reach with the hoof raised; then it swings forward fast. Lift is a C2-smooth bump |
| Legs | `Locomotion.js` | Planar two-bone IK (shoulder–elbow, hip–stifle) with the distal joints (carpus, hock, fetlock, coffin) folding on C2-smooth curves. Near full extension the reach is softened so a leg eases straight instead of snapping |
| Trunk | `Locomotion.js` | The loads on the legs drive second-order springs for bounce, pitch, roll and sway, so the trunk behaves like a sprung mass with lag and overshoot. At canter and gallop the pitch is locked to the stride instead: the forehand is lowest as the trailing hind lands and highest late in the leading fore's stance, as measured from footage. The canter rocks ±8° about a point 0.34 m behind the trunk's centre, so the croup moves about a third as much as the withers. The gallop pitch grows with speed, ±6.6° at 10 m/s to ±9.6° at 16 m/s. In turns the trunk leans in at the physical angle, rolling about the hooves rather than its own centre. A small forward surge happens within each stride |
| Back | `Locomotion.js` | The thorax follows the fores and the lumbar and pelvis the hinds: each girdle yaws to carry its swinging leg's side forward and rolls that side down, from the difference between the two legs' stride waves, through 7 Hz followers. At trot the diagonals bend the spine into a C, at walk the bend runs forward along the back. The loins flex twice a stride at walk and trot (most extended at each hind's mid-stance) and once at canter and gallop. In turns the back bends concave to the inside, and the first three neck segments turn back against the thorax so the head keeps its line. Research and measurements: [research/muscles.md](research/muscles.md) |
| Muscles | `muscles.js`, `bake.js`, `coat.js` | Eight groups a side, baked as a per-vertex group, mask and slope. Each group's activation is a window over its own leg's stride (the longissimus follows the bend and extension of the back), scaled by the gait and eased at 25/s; an action adds an effort per region on both sides. The coat shader swells the skin by up to 15 mm and tilts the normal with it |
| Neck and head | `Locomotion.js` | Five neck segments form a cascade of springs: each follows the one before with a little more lag, so a wave travels down the neck. The neck reacts to the trunk's vertical acceleration. The head is stabilised: it counter-rotates most of the neck and trunk pitch. At canter and gallop the neck is carried low with the face opened, and it swings down as the forehand rises |
| Tail | `Locomotion.js` | A cascade of springs in pitch and yaw: carried higher with speed, kicked by trunk bounce, swaying with the walk, swishing at the side a fly lands on |
| Soft tissue | `coat.js` (vertex shader) | The belly and flanks lag the trunk's vertical motion through a fast underdamped spring |
| Skinning | `cor.js`, `bake.js` | Each vertex turns rigidly about its own baked centre of rotation by the blended rotation of its bones, and only the centre follows the blended bone matrices (Le & Hodgins 2016), so bent joints keep their volume. The shadow pass and the mane and tail roots skin the same way; `?lbs` shows plain linear blend skinning |
| Breathing | `Locomotion.js` | Free at rest (12 a minute, slower while dozing) and at slow gaits; at canter and gallop, locked to one breath per stride |
| Nostrils | `coat.js` (vertex shader), `main.js` | Each breath in flares the nostrils: the rim moves out round the opening. A little at rest; fully at the gallop and while the horse is blowing after work |
| Eyes | `Eyes.js` | Upper-lid blinks: full and half blinks a few seconds apart (relaxed horses make about 8–9 full blinks a minute), an extra blink on large gaze shifts, lids drooping a little at a long rest and half closed while the horse dozes. Fast close (~85 ms), slower opening (~200 ms). The eyes make small saccades and lead the head into turns |
| Standing life | `Locomotion.js`, `coat.js` | One fly pressure (0–1, the **Flies** slider) sets how often flies land, as a Poisson process; each landing brings a swish at its side, a skin twitch (three crossing ripples over a patch, in the vertex shader), a stomp on the same spot or a turn of the head to the flank, at published rates, and flicks the ear on that side back. After 20 s at rest the horse dozes, less with flies about: the neck lowers, the lids half close, the breath slows and the ears droop sideways. One hind rests, changing every 30–120 s |
| Mane and tail hair | `Hair.js` | Verlet guide strands with shape matching, air drag from the horse's own speed, gusts and flutter, and collision spheres. Thousands of GPU-expanded strands follow the guides |
| Actions | `Actions.js` | One pose at a time laid over the gait and blended in and out: graze (bites, chewing and steps between bites) and alert (postures held until ended), head toss, shake, buck and leap (timed to the canter's footfalls), kick-out and rear (from a square stand). Angles and timings measured from paddock footage (`VIDEO-REFERENCE.md`, "Play") |
| Freeform | `Freeform.js` | Moods (graze, rest, wander, trot, laps, sprint, kick, rear) chosen at random, weighted by the last mood, an energy level and how long each mood has not come up. Each sets a gait and a route and asks for actions now and then. Random gaits (an option): each gait lasts a random lo–hi s (5–60 on the panel) and the next is one of the other four |

## Measurements (`npm run test:motion`)

`tools/motion-check.mjs` drives the locomotion headless on the real
skeleton through:

1. walk, trot, canter and gallop
2. turns both ways
3. a halt

CI fails if any limit is exceeded.

Before and after this pass, over the same sequence:

| Measure | Before | After |
| --- | --- | --- |
| Hoof vs its target, mean | 4.8 cm | ~1 cm (walk 0.3, trot 1.3, canter 1.3, gallop 2.2) |
| Hoof vs its target, worst | 90 cm (mid-swing at canter: the swing path was planned in world space and its predicted landing jumped) | 15 cm (gallop, at the soft reach limit) |
| Planted hoof slip, worst per frame | 8.5 cm | 3.6 cm (gallop, end of stance) |
| Trunk vertical acceleration, peak | 90 m/s² (kinked load signal) | 43 m/s² |
| Hoof angle acceleration, peak | ~5,500 rad/s² (piecewise blends; swing curves with infinite slope at lift-off) | ~1,600 rad/s² |

Causes found and fixed:

- **Swing bumps of the form `sin(π·w^p)` with p < 1** have infinite slope
  at lift-off. They were replaced by C2 smootherstep bumps.
- **Unreachable stance at canter and gallop.** Stance travel (`v · duty / f`)
  exceeded the leg's span, so legs snapped straight and hooves slid. The
  duty factor now adapts to the reach.
- **World-space swing paths** chased a predicted landing point, which jumped
  when speed or timing changed. Swing is now planned in the heading frame.
- **Velocity discontinuity at lift-off.** A planted hoof moves backward
  relative to the body at full speed, but the swing path started from rest.
  The Hermite swing path carries part of that velocity.
- **The trunk, neck and tail were computed directly**, with no inertia.
  They are now springs.
- **Gait changes cross-faded footfall patterns.** Legs now re-time
  themselves during their own swing.

### Against footage (`node tools/gait-timing.mjs`)

| Canter | Footage | Before | After |
| --- | --- | --- | --- |
| Duty factor | ≈ 0.46 | 0.24–0.26 (app speed 6.8 m/s) | 0.39–0.41 (app speed 5.0 m/s) |
| All hooves off the ground | ≈ 0.15 of the stride | 0.39 | 0.22 |
| Forehand highest | ≈ 0.7 of the stride | ≈ 0.2 | 0.72 |
| Head lowest (relative to the withers) | ≈ 0.7 | ≈ 0.25 | 0.83 (first reported as ≈ 0.7: a measurement bug); 0.68 after the second canter pass |
| Trunk pitch | — (published pelvic pitch range 15–16°) | ±4.9° | ±7.8° after the second canter pass |

| Gallop (13.5 m/s) | Footage | Before | After |
| --- | --- | --- | --- |
| Stride frequency | 2.27 Hz | 2.25 Hz | 2.25 Hz |
| All hooves off the ground | ≈ 0.15–0.25 | 0.35 | 0.32 |
| Forehand highest, head lowest against the neck | ≈ 0.8, ≈ 0.8 | 0.68, — | 0.78, 0.7–0.9 after the second pass (the head now swings against the neck as much as in the footage, 13.1% of body length against 12.6%; it swung a third as much before, and the 0.83 first reported came from a measurement bug) |
| Head carriage | neck long and low, nose out | face near vertical | neck long and low, nose out |

## Reference material

Gathered by a research pass using web searches. **[V]** means confirmed in
search results; **[GK]** means general knowledge, not confirmed. Some hosts
could not be fetched from the build environment.

### Gait footage

- **Owner's pick:** *Wild Horses of Australia*, https://www.youtube.com/watch?v=lgV1CB8Zhf4. 18 clips from it were labelled and measured frame by frame; the findings and what changed are in [`VIDEO-REFERENCE.md`](VIDEO-REFERENCE.md). The clips themselves stay off `main`.
- Britannica gallop clip, four-beat racing gallop: https://www.britannica.com/topic/gallop/images-videos [V]
- University of Nebraska slow-motion gaits with leg wraps, which make the footfall order easy to see: https://mediahub.unl.edu/media/24357 [V]
- American Museum of Natural History, walk, trot and gallop flipbooks: https://amnh.org/explore/ology/zoology/horse-gaits-flipbooks-walk-trot-and-gallop [V]
- Muybridge zoopraxiscope animations: https://archive.org/details/zoopraxiscope_animation. Plates on Wikimedia Commons: https://commons.wikimedia.org/wiki/Eadweard_Muybridge [V]
- Slow-motion racehorse footage (BBC Earth Unplugged): https://horseillustrated.com/horse-videos-editors-choice-videos-slow-mo-racehorse/amp [V]
- 1000 fps Phantom promo for ITV racing: https://eastcityfilms.com/champions-day [V]

### Games and research

- **Red Dead Redemption 2**, GDC 2021, "Making the Believable Horses of RDR II" (Tobias Kleanthous): https://gdcvault.com/play/1027230/AI-Summit-Making-the-Believable [V]
  - Turns pivot about the front feet with lateral adjustment.
  - Speed changes are synchronised to the stride cycle.
  - Stops are matched to the stride ("stop matching").
  - Euphoria drives physical reactions: https://gamingbolt.com/red-dead-redemption-2s-euphoria-engine-is-radically-overhauled-says-rockstar [V]
- **Kingdom Come: Deliverance II:** a real horse was motion-captured for the CGI trailer: https://www.gamesradar.com/games/rpg/if-you-liked-red-dead-redemption-2s-ultra-realistic-horses-kingdom-come-deliverance-2-devs-also-used-a-real-horse-in-the-motion-capture-studio [V]
- **The Witcher 3**, Roach's motion capture: https://www.techtimes.com/articles/146402/20160401/cd-projekt-red-explains-why-the-witcher-3s-horse-was-so-buggy.htm [V]
- **Zhang, Starke, Komura, Saito**, "Mode-Adaptive Neural Networks for Quadruped Motion Control", SIGGRAPH 2018, DOI 10.1145/3197517.3201366: learned quadruped locomotion from unlabelled motion capture [V]
- **Gwen Frey**, GDC 2017, quadruped foot sliding and blending: https://gamedeveloper.com/art/video-animating-pups-boars-other-quadrupeds-in-i-the-flame-in-the-flood-i- [V]
- **The Mane Quest**, critiques by an equestrian game developer:
  - resources: https://www.themanequest.com/blog/2024/9/6/horse-animation-guides-references-and-resources [V]
  - "8 common mistakes": https://themanequest.com/blog/2021/8/22/8-common-horse-mistakes-i-want-game-developers-to-stop-making [V]
  - Ghost of Tsushima: https://www.themanequest.com/blog/2023/5/1/the-horses-in-ghost-of-tsushima-wonderful-details-and-fundamental-problems [V]

### Film

- **Spirit: Stallion of the Cimarron.** Deb Bennett consulted, a live mustang was kept at the studio, and 3D cycles were traced for volume. Sources: https://www.cgw.com/Publications/CGW/2002/Volume-25-Issue-5-May-2002-/Free-Spirits.aspx [V]
- **The Lord of the Rings.** Horse motion capture fed the Massive crowd agents: https://cgw.com/Publications/CGW/2004/Volume-27-Issue-1-Jan-2004-/The-Big-and-the-Sm-agol.aspx [V]
- **War Horse.** About 200 Framestore shots include digital horses: https://www.framestore.com/work/war-horse [V]
- **Seabiscuit.** Real racing shot from a camera car, good live-action reference: https://www.cgw.com/Publications/CGW/2003/Volume-26-Issue-10-Oct-2003-/Making-Tracks.aspx [V]

### Animation craft

- Muybridge, *Animals in Motion* (Dover). Scan: https://ia601401.us.archive.org/35/items/animalsmotion00muyb/animalsmotion00muyb.pdf [V]
- Cathy Feraday Miller, "Animating Four-Legged Beasts". It treats the walk as two offset human walks, with the hips and chest as offset bouncing balls: https://gamedeveloper.com/art/animating-four-legged-beasts [V]
- Richard Williams, *The Animator's Survival Kit*, horse walk [GK]

## Realism checklist

✓ done · ~ partly · ✗ not yet

**Gait timing**
- ✓ Gait thresholds: walk to trot happens at Froude ≈ 0.35, about 2 m/s.
- ✓ Canter footfalls, duty (≈ 0.4–0.45 at a working canter) and a short suspension (≈ 0.2) match footage measured frame by frame.
- ✓ Duty factors fall with speed within each gait; the legs' stance reach no longer cuts them far below the target.
- ✓ Gallop stride frequency is about 2.2–2.3 Hz.
- ✓ The gallop's footfalls spread as its stances shorten, so its one suspension stays 113–124 ms from 9 to 17 m/s, as published (Witte et al. 2006: aerial time independent of speed), where it used to grow to 163 ms; each stance still begins as the one before it ends, so no second suspension opens. See docs/research/motion.md P3.
- ✓ Stance shortens with speed while swing stays about constant.
- ✓ Gait changes happen within about a stride, leg by leg. Striking off into canter, the outside hind makes the first canter beat; one or two trot beats may come first, depending on where in the trot stride the change falls.
- ✓ Speed changes come with the stride: the horse speeds up while its hinds push and slows while its fores brake. Each frame's speed step is scaled by that pair's load over its mean across the stride, so the mean rate is unchanged (RDR2 instead quantises speed changes to the stride because it blends clips).
- ✓ Speeding up and braking change the posture: speeding up (at most 4.5 m/s², falling as 20 / v at speed, so pitch-limited when slow and power-limited when fast, after Williams et al. 2009) tips the forehand up about the hips with the neck low and long; braking (4.2 m/s²) sinks the croup about the shoulders, the hinds land further under and the head and neck come up. Walk to canter averages +2.5° nose-up; braking from canter puts the croup 33 mm below its steady height. See docs/research/motion.md P4.

**Head and neck**
- ✓ The neck runs as a spring cascade with a stabilised head.
- ✓ The head nods once per stride at canter and gallop.
- ✓ At the canter the neck is carried low with the nose out and swings down as the forehand rises, so the head moves less in space than the withers. The head is lowest against the withers at 0.68 (footage ≈ 0.7). By silhouette it swings against the neck as far as in the footage: ±3.5% of body length over the stride against ±3.2%.
- ✓ At the gallop the head swings against the neck as much as in the gallop footage (13.1% of body length against 12.6% by silhouette), lowest at 0.7–0.9.
- ~ Nod amplitude at the walk and trot is tuned by eye; the references give no numbers in centimetres.
- ✓ The trot nod is symmetric. An uneven nod reads as lameness.

**Trunk and back**
- ✓ The trunk is sprung.
- ✓ Trot bounces twice per stride, lowest at mid-stance, the withers travelling ≈ 7.7 cm.
- ✓ At a working trot the hind hoof tracks up into the fore print (`npm run gait-timing`).
- ✓ At a medium walk (1.8 m/s, 0.94 strides/s) the hind hoof over-tracks the fore print by ≈ 12 cm; a slow walk lands a little short, as real horses do.
- ✓ In stance the hind leg's stifle and hock open together (the reciprocal apparatus), so the leg lengthens at the start and end of a long stance instead of the hoof falling short of its planted spot.
- ✓ Pitch dominates at canter, in the measured phase: forehand highest late in the leading fore's stance, lowest as the trailing hind lands, with the head counter-swinging.
- ✓ The canter rocks about the hindquarters: ±8° (published pelvic pitch range at the canter: 15–16°), the withers moving three to four times as much as the croup, as in footage.
- ✓ The gallop pitch grows with speed: ±6.6° at 10 m/s, ±8.4° at 13.5 m/s and ±9.6° at 16 m/s (published ±6.3° at 9 m/s to ±9.9° at 17 m/s), forehand highest at 0.78. The neck's swing grows with it, so the head still swings ±19–20 cm against the base of the neck.
- ✓ Most flexion at the gallop is lumbosacral.
- ✓ The back bends and twists with every step, not only in turns: girdle roll (thorax / pelvis) 4.5° / 12.2° at walk and 3.3° / 4.8° at trot, yaw 5.5° / 5.7° and 2.7° / 3.2° (published, Faber 2000 and 2001: roll 4° rising to 13° at walk, 3.1–5.8° at trot; bending up to 5.6° at walk and 1.9–3.6° at trot). Canter roll and yaw reach 7.8° and 4.7° (published 7.8° and 5.2°).
- ✓ At walk and trot the loins flex twice a stride, most extended at each hind's mid-stance (Audigie 1999), 4.7° and 3.1° (published 4° and 2.8–4.9°).
- ✓ In a turn the back bends concave to the inside (before, it was slightly counter-bent).
- ~ Which side drops and which way each girdle turns are reasoned, not sourced: the published papers were only seen as search summaries. Each is one sign in `gaits.js`.
- ✓ Breathing locks to the stride at canter and gallop.

**Hooves and swing**
- ✓ Landing is flat to slightly heel-first, never toe-first.
- ✓ Breakover pivots about the toe.
- ✓ The fetlock sinks under load.
- ✓ The carpus folds in swing, then the leg reaches forward and retracts before landing.
- ✓ At canter and gallop the hind stays extended behind for about a third of its swing, then folds forward fast.
- ✓ At the gallop the pastern sinks nearly flat in stance, deeper the faster: a dorsal fetlock angle of 111° at 10 m/s to 101° at 16 m/s at mid-stance (published 97–106°), the fore pastern 23° to 9° from horizontal.

**Tail**
- ✓ Carried higher with speed and kicked by trunk bounce.
- ✓ Sways side to side at the walk.
- ✓ Swishes at rest, at the fly's side and in bouts, about as often as published for the fly pressure set.

**Mane, face, ears and skin**
- ✓ The mane is simulated, with air drag from the horse's speed and flutter.
- ✓ The ears swivel independently and pin back at speed; one flicks back when a fly lands on its side, and both droop sideways while the horse dozes.
- ✓ The eyes blink, full and half, and lead head turns.
- ✓ The nostrils flare with each breath, more with effort.
- ✓ The jaw chews while the horse grazes: 84 jaw cycles a minute, a bite on 40–48 of them with the lips parted in front of the corner, rotary chews between them with the lips sealed and the chin whiskers moving with the jaw (a vertex deformation in the coat shader, `jaw.js`). The lips part on a dark gap (the slit's inner faces are shaded like the inside of a mouth), and the grass parts round the lowered muzzle (a capsule from the middle of the head to the muzzle in the grass shader).
- ✗ No licking, and no chewing away from grazing (hay, a bit).
- ✓ The belly and flanks jiggle after footfalls.
- ✓ The joints keep their volume as they bend (centres-of-rotation skinning): at a gallop the carpus keeps 0.99 of its rest distance across the joint, against 0.89 with linear blend skinning, the elbow 0.99 (0.94) and the hind fetlock 0.94 (0.88); the ear bases no longer pinch. Muscles still do not slide over the bones (pose correctives, look 10 in [IMPROVEMENTS.md](IMPROVEMENTS.md)).
- ✓ The muscles swell as they work, each in its window of its own leg's stride: the hamstrings and gluteals through the hind's push, the triceps and shoulder through the fore's stance, the longissimus on the concave side of the back. A kick or a rear works the hindquarters and back at a stand.
- ~ The swelling is a bulge only: muscles do not shorten, the skin does not crease at their ends (the flank fold, the crease behind the elbow), and shadows leave it out. The pectoral, neck and quadriceps windows are reasoned, not taken from EMG.
- ✓ The skin twitches where a fly lands: three short ripples cross over a patch of the shoulder, ribs or flank for about a third of a second.

**Turning**
- ✓ The horse leans into turns at 95 % of the physical angle tan θ = v·ω/g, and rolls about the hooves: the trunk moves inward and drops as it leans, so the planted hooves stay put, and the outside hooves swing higher to clear the ground.
- ✓ The neck bends into the turn.
- ✗ No pivot about the forefeet when turning on the spot.
- ✓ Canter and gallop on the inside lead in turns, with flying changes in one suspension.
- ~ The leading fore reaches further forward than the trailing one; the hinds are at their reach limit at the canter, so the same shift has no room there.

**Play and behaviour**
- ✓ The buck starts at the first hind's lift-off in the canter: the fores prop, the croup rises 20–25° above the withers about the planted fore, one hind kicks out with its cannon near horizontal and the other hangs flexed, and the neck holds the poll near withers height (footage: seg05 4.10–4.60).
- ✓ The head toss takes about 0.42 s (up 0.1 s, hold 0.17 s, down 0.13 s, as measured) and leaves the stride unchanged.
- ✓ Grazing carries the neck 45–50° below horizontal with the face near vertical: each bite takes the lip to 3–5 cm above the ground and tears with a short lift and twist, the head sweeps slowly from side to side, the fores stand staggered about 30 cm and a step or two comes every 4–9 s.
- ✓ A rear comes from a square stand and, in freeform, is often followed by laps that open with a leap, as in the footage.
- ✓ Freeform leaves the horse to itself: `tools/freeform-check.mjs` runs 20 simulated minutes (seeded) and every mood and action comes up, with no NaN and no hoof over 30 cm from its target; with random gaits every 5–60 s, every gait comes up and each change lands in the interval (up to about 3 s late while a buck or kick finishes).
- ~ The half-rear is timed from footage seen from behind only. The kick-out from a stand is not in the footage: its hinds take the buck's kicking pose and its timing is by eye.
- ✗ No lying down, rolling or sparring.

**Known gaps**
- Leg reach still caps the duty factor at the fast end of the canter and gallop a little below the published values. The rig's proportions are not the cause. Its hip joint height (1.27 m) and segment lengths agree with published hindlimb measurements: hindlimb length / hip-socket height = 108%, against 105% in a worked reference. What remains is the simplified forelimb (a straight column in stance) and the absence of a moving pelvis in the reach model. At the gallop the hind duty is 0.18 at 16 m/s (published 0.21 at 17 m/s): the hip moves only about 1 cm fore-aft through the hind stance, and the hind leg is already straight at touchdown, so more reach needs a different trunk motion (the trunk pivoting nearer the croup, as at the canter), not a better reach estimate (docs/research/motion.md P10).
- Planted hooves can still slide a few centimetres at the very end of stance at a full gallop, where the leg reaches its limit. At 16 m/s and 60 fps the leading fore's target is also out of reach for one frame just after lift-off (up to about 19 cm; 15 cm before the gallop pitch grew with speed): the leg straightens for that frame, and the hoof does not jump.

- The thorax does not sink between the shoulder blades in fore stance (the thoracic sling), and the belly does not sway sideways: both are cheap next steps in [research/muscles.md](research/muscles.md).

**Roadmap.** [IMPROVEMENTS.md](IMPROVEMENTS.md) ranks the next motion work against published data (motion P1–P15), together with the look, rendering and DevOps items. Full write-ups are in [research/motion.md](research/motion.md); the back and muscle work is in [research/muscles.md](research/muscles.md).
