# Horse

A realistic Thoroughbred, **sculpted, rigged, groomed and animated entirely in
code**, running in the browser with three.js / WebGL2. No external meshes,
textures or motion capture are used.

**Live: https://mselin.github.io/horse/**

![Gallop, side tracking shot](docs/screenshots/gallop-side.jpg)

| | |
| --- | --- |
| ![Standing](docs/screenshots/standing.jpg) | ![Gallop toward camera](docs/screenshots/gallop-front.jpg) |

![Eye and muzzle close-ups](docs/screenshots/head.jpg)

Gallop cycle (gathered → extended), procedural:

![Gallop cycle](docs/screenshots/gallop-cycle.jpg)

*Screenshots come from a headless software renderer (SwiftShader), with no
GPU anti-aliasing for the hair. A real GPU renders cleaner hair edges.*

## Run

```bash
npm install
npm run dev
```

Open the printed URL. The page loads the horse's mesh in a Web Worker, which
starts while the page is still building the scene; the shaders compile while
the mesh loads. The worker first fetches the mesh baked for this sculpt and
quality at build time (`bake/<sculpt>-<cell>-<format>.bin`, 1.6–3.3 MiB). Without one,
as on the dev server until `npm run bake` has run, or after a sculpt change,
it bakes the mesh itself (a few seconds) and caches it in IndexedDB, keeping
the three most recently used meshes, so later loads and switching quality back
and forth skip the bake until the sculpt changes. `?bakefile=0` skips the file.

`npm run build` bakes the mesh for every quality into `public/bake/`
(`tools/bake.mjs`; about 20 s, and only again when the sculpt or the bake's
code changes), then produces a static site in `dist/`. The build also runs
`src/horse/sculpt.const.js` and gives the page what that module works out,
the sculpt's name and the frame of a nostril, as literals (`vite.config.js`).
So the built page's own script carries neither the sculpt nor the code that
evaluates it: those load only in the worker, and only when it has to bake.
The build stops if either is in the page's script again.

The page's own icon is `public/favicon.svg`, an original drawing of a chestnut
head, with `favicon-32.png` and a 180 px `apple-touch-icon.png` for browsers
and home screens that do not take SVG icons. Without it a browser asks for
the host's `/favicon.ico`, which on GitHub Pages is the user site's icon.

### Controls

| Key | Action |
| --- | --- |
| W / S (↑ / ↓) | Next / previous gait |
| 1 – 5 | Stand, walk, trot, canter, gallop |
| A / D (← / →) | Steer |
| Space | Halt |
| M | Slow motion: 1×, 2×, 4×, 8×, 16× |
| F | Performance stats |
| C | Camera: orbit / cinematic / side tracking |
| H | Hide UI |
| E | Freeform: the horse does as it pleases (below) |
| G | Graze (again: lift the head); a ridden horse halts first |
| B / L | Buck / leap (at canter or gallop; from a stand, a kick / a rear) |
| K / R | Kick out / rear (the horse stops for it) |
| T | Toss the head |

At canter and gallop the horse leads with the legs on the inside of a turn,
and the HUD shows which lead it is on. Steer the other way and it changes
lead in the air, in one stride.

On a phone or tablet the page shows on-screen controls instead:

| Button | Action |
| --- | --- |
| ‹ / › (hold) | Steer |
| ˄ / ˅ | Faster / slower (next / previous gait) |
| ■ | Halt |
| camera, slow motion | Same as C and M; the caption shows the current setting |
| freeform | Same as E |
| action | Something that suits the moment: a buck or leap in the canter, a toss or shake on the move, graze, kick, rear, shake or toss at a stand |
| screen | Full screen, where the browser allows it |
| controls | Hide or show the HUD and the buttons |

Drag to orbit and pinch to zoom. The controls appear on touch screens, or at
the first touch on a computer with one; `?touch=1` shows them anywhere and
`?touch=0` never. The panel starts closed on touch screens. On a portrait
screen the cinematic cameras stand further back, so the horse still fits
across the screen.

A demo tour cycles through the gaits until you press a key, tap a button or
steer. **Freeform** (E, the panel's checkbox, the touch button or `?free`)
leaves the horse to itself: it grazes, rests, wanders, trots, canters laps
with bucks and leaps in them, sprints now and then, kicks out and rears, as
the mood takes it and as much as its energy allows; the HUD shows what it is
up to. **Random gaits** (the panel's checkbox under Freeform, or
`?gaitevery=10-30`) makes it change gait at random instead, every so often
within the range you set on the two sliders (5 s to 1 min; one number, as in
`?gaitevery=20`, for a fixed interval): each change goes to one of the other
four gaits, standing included, whatever its energy, and it still grazes,
bucks, kicks and rears where the gait allows. Ticking it turns freeform on.
Riding (a gait key or steering) takes the reins back. The action keys
work at any time, in freeform and the demo too; a request the horse cannot
take yet (a buck before the canter is reached) waits a few seconds. The panel has
coat colours, white markings, time of day, mesh detail, a skeleton view, a
slow-motion slider (1–16×) and **Flies** (0–1, `?flies=`; 0.25 by default): how
many flies bother the horse while it stands, swishing, twitching its skin,
stomping and turning its head to its flank at the rates published for horses
under fly pressure. The motion and the hair are simulated every frame
rather than played back, so slow motion stays smooth at any factor: 8× is
like 480 fps footage, 16× like the high-speed cameras used for racing replays,
and it shows hoof contact and limb folding clearly.

**Hoofbeats** (the panel's checkbox under Movement; off at first, since
browsers play sound only after a click or a key) are synthesised as each
hoof lands: a band-passed clop, a knock around 200 Hz that laptop and phone
speakers can play, and a low thump, louder the faster the gait,
lower and longer in slow motion, and panned to the side of the screen the hoof
is on. **Volume %** sets their level (70 % by default, about 6–9 dB above the
earlier fixed level, 40 % about that level) and is remembered on the device; a
limiter keeps 100 % from clipping when hooves land together.

The performance overlay (F, or the panel's checkbox; off by default) shows,
in the manner of MangoHud: frame rate and 1% low, frame time with a graph,
JavaScript and GPU time per frame (GPU time where the browser offers timer
queries), the GPU's name, render resolution and quality, draw calls,
triangles, shader programs, geometries and textures, JavaScript memory
(Chromium), and the horse's vertex, hair-strand and grass counts.

**Adaptive resolution** (on by default; the checkbox under Light & render,
`?adaptive=0` to start without it) lowers the render resolution in steps of
10 %, to no less than 60 % of the quality level's pixel ratio, while the frame
rate stays under 45 per second, and raises it again when the frame rate
reaches 57. It judges 2 s of frames at a time and waits out the hitch of each
resize. A step down that doesn't raise the frame rate by 5 % (a phone's power
saving capping it at 30, or a busy main thread rather than the graphics card)
is undone and adapting stops; so it does when a step up proves too slow for the
second time. The overlay shows the resolution in use (`· 80 % res`). The
fixed-frame modes the tests use (`?still`, `?capture`, `?sim`, `?freeze`)
leave it off.

URL options: `?quality=low|medium|high`, `?coat=bay`, `?cam=cinematic`, `?nodemo`, `?free`, `?slow=1..16`,
`?flies=0..1`, `?dirt=0..1`, `?sweat=0..1`, `?stats`, `?touch=0|1`, `?adaptive=0`, `?nohairlod` (every hair
strand at any distance), `?lbs` (plain linear blend skinning, to compare).
Close-up camera shots: `?cam=cinematic&shot=5` (eye), `6` (shoulder), `7`
(fore legs), `8` (hindquarters), `9` (muzzle). The orbit camera zooms in to
30 cm.

### Browsers and devices

The page needs WebGL 2 and module workers. Current Chrome, Edge, Firefox and
Safari have both, on computers, phones and tablets (iPhone and iPad: iOS 16.4
or later). A browser that lacks one, or has WebGL 2 turned off, gets a message
in the loader saying what is missing, instead of a blank page or a loader that
never finishes; so does a bake that fails or a graphics context that is lost.
Where the GPU cannot render to half-float targets, the scene renders to 8-bit
ones. Phones, tablets and devices that report 4 GB of memory or less start at
`low` quality; `?quality=` overrides it. The performance overlay shows the
browser and the quality in use.

The drawing size stays within the GPU's reported limits (the smallest of its
largest texture, renderbuffer and viewport): the pixel ratio is lowered on a
wide window rather than asking for buffers the GPU refuses, which drew a black
screen. Firefox with resist fingerprinting on (and LibreWolf, Mullvad Browser
and Tor Browser) reports small limits in place of the real ones: 2048 pixels,
and 8 varying vectors where WebGL 2 promises 15 or more. Every shader of the
page fits in the 8, the coat and the grass exactly, and the smoke test counts
them. As three.js writes its physical shader the coat would need 12, so three
of three.js's chunks are changed for it (the end of `src/horse/coat.js`). In
such a browser the performance overlay says "smallest limits". A shader that
fails to build leaves its object out and raises a notice in the loader, with
the driver's log and a button to see the scene anyway. The bloom and grade
passes drop NaN and infinite pixels, and the coat caps its specular light, so
one bad pixel cannot spread into a block.

## How it works

The source is written to be read. Each module opens with what it is for, how
it is run, the idea behind it and what it leaves out, and
[`src/main.js`](src/main.js), the page's entry module, gives the order in
which to read the others.

1. **Rig** (`src/horse/rig.js`): about 40 bones placed on anatomical landmarks
   for a 1.63 m Thoroughbred, using conformation proportions and measured
   standing joint angles.
2. **Sculpt** (`src/horse/anatomy.js`, `sdf.js`): a signed-distance sculpt
   made of
   - a lofted trunk through measured cross-sections (topline, underline,
     width), so the outline stays exact
   - about 150 anatomical forms layered on top: shoulder blade, triceps,
     pectorals, forearm extensors, biceps femoris, semitendinosus, gaskin,
     tendons, sesamoids, ergots, chestnuts, jowl, facial crest, ears with a
     hollow cup, and more
   - a detailed face: comma-shaped nostrils with an inner passage, the false
     nostril and a rolled alar fold laid onto the muzzle surface; upper and
     lower lips, mouth corners and chin; an almond eye opening cut from a
     skin shell around the globe, with rolled lid margins and a soft upper
     lid fold
   - smooth CSG to combine them

   Each form carries the bones it follows, its hair-flow direction and its
   material region.
3. **Bake** (`bake.js`, `mesher.js`, `stitch.js`): Surface Nets over a
   sparse grid (7.5–12 mm), with vertices projected back onto the surface.
   The head is meshed separately with a cell about a third of that size
   (3–4.3 mm), so the nostrils, lips and eyelids keep their shape, and zipped
   to the body across the upper neck into one watertight mesh. Skin weights
   come from how much each anatomical form contributes at a vertex, then
   diffused across the whole-body mesh; the head's finer vertices take theirs
   from it, so every joint bends the same at any quality level. Each vertex
   also gets a centre of rotation: the mean of the surface around it,
   weighted by how alike its skin weights are (Le & Hodgins 2016). At run
   time (`cor.js`) the vertex turns rigidly about that centre by the blended
   rotation of its bones, and only the centre follows the blended bone
   matrices. Linear blend skinning averages the matrices instead, which
   pinches the carpus, elbow, fetlocks and ear bases when they bend; with the
   centres they keep their volume. The shadow pass and the mane and tail
   roots skin the same way. Hair-flow
   tangents, ambient occlusion and curvature are baked from the distance
   field, and so is a muscle map: each vertex's muscle group (`muscles.js`)
   with a mask that rises over 6 cm from the group's edge and its slope.
   A second gradient of the field, with the blends between the big muscles
   made about three times tighter, gives a sharper normal and the depth of
   the groove between them, much like a normal map baked from a detailed
   model onto a smoother one; the mesh itself, and so the silhouette, stays
   that of the smooth field.
   The build runs the same bake in Node and ships it (`bakefile.js`): every
   channel quantised to 16 bits over its own range, each vertex predicted
   from the mean of its already written neighbours, the triangles coded
   against the last 32 vertices used, and the result gzipped, which the
   browser unpacks with `DecompressionStream` in about 0.2 s. The build
   decodes each file again and fails if any channel drifts past its limit
   (positions 40 µm, normals 0.09°).
4. **Coat** (`coat.js`, `FacialHairs.js`): physical material with
   - colour presets based on coat genetics, black points and white markings
     painted on the rest-pose skin
   - **hair micro-detail**: tapered hair strands, overlapping like shingles,
     scattered triplanar in skin space and oriented by the baked hair-flow
     field. Each strand has its own length, width and a small turn off the
     flow, so close up the coat does not read as wood grain; the gaps between
     strands mostly take light away rather than colour, and each strand
     varies a little in colour, gloss and highlight. A finer octave appears
     below about 0.3 mm a pixel and a coarser clump layer covers mid
     distances; all of them fade by pixel size so they never shimmer or pop.
     A whorl sits on the forehead.
   - **hair lighting**: on top of three's physical model, Kajiya-Kay hair
     lobes on the flow tangent lifted about 15° off the skin, as in
     `Hair.js`: a white highlight shifted toward the root and a broader one
     tinted by the coat shifted the other way. The coat therefore looks
     different with and against the lay, and the plain specular is lowered to
     keep the energy. Where the flow turns (whorls, partings) the baked
     flow coherence fades the lobes out
   - **muzzle**: light wraps round the terminator on the bare skin, wider in
     red, like light scattered under thin skin; sparse short hairs over it;
     moist, glossy nostril rims and lip line; the inner faces of the mouth
     slit are dark, so lips parted at a bite open on a dark gap
   - **veins**: the facial, jugular, spur, cephalic and saphenous veins are
     snapped onto the skin at bake time; a fine noise network covers the
     belly, inner legs and face. Both are bump-mapped and stand out more with
     exertion
   - **condition**: dust builds up on the lower legs and belly with distance
     travelled, with splatter. Sustained canter or gallop brings sweat, which
     darkens and glosses the coat and clumps the hair, plus lather between
     the hind legs, at the girth and along the neck. Sweat dries at rest
   - eyelashes, muzzle whiskers, tactile hairs over the eyes and pale tufts
     inside the ears, rooted on the lid margins, lip skin and ear cups. They
     are lit like hair by the scene's lights and shadows, run from a dark
     root to a paler tip (white on a blaze), and are drawn as 1-pixel lines
     whose opacity is the share of the pixel the hair covers: they taper
     toward the tip and thin out with distance instead of fading on a timer
   - **eyes** (`Eyes.js`): an eyeball with a horizontal pupil and
     *corpora nigra*, kept level with the ground; a separate clear cornea
     that carries the reflections a little above the iris; and the third
     eyelid in the inner corner
   - **working muscles**: eight groups on each side (longissimus, gluteals,
     hamstrings, quadriceps, triceps, shoulder, neck base and pectorals)
     swell by up to 15 mm in the vertex shader as they work, and the normal
     tilts with the swelling so the shading moves with it
   - **muscle definition**: the shading normal leans toward the baked sharp
     normal, more while the muscle works or its leg carries weight, and the
     grooves between muscles darken the occlusion, so the edges of the
     shoulder, forearm, stifle and gaskin show up under load and soften in
     the air
   - anisotropic highlights across the hair, sheen, baked occlusion and
     curvature
5. **Locomotion** (`gaits.js`, `Locomotion.js`):
   - Footfall timing, duty factors and stride frequencies come from the
     literature. At the gallop the footfalls spread as the stances shorten,
     so the suspension stays about 0.12 s at every speed.
   - Each leg runs its own cycle and re-times itself while in the air, so
     gaits change within about a stride.
   - Hooves plant in world space with breakover. Stance length adapts to
     speed, so the legs never have to reach past their length.
   - Swing is planned in the heading frame. The hoof follows through after
     lift-off, then reaches forward and retracts before landing. At canter
     and gallop the hind leg stays extended behind for about a third of its
     swing before folding forward, as in footage.
   - Two-bone IK uses a soft limit near full extension. The joint curves
     are C2-smooth. In stance the hind leg's stifle and hock open together, as
     the reciprocal apparatus links them in a real horse, so the leg lengthens
     at the start and end of a long stance.
   - The trunk (bounce, pitch, roll, sway and surge) is a set of springs
     driven by the load on each leg. The neck and tail are spring
     cascades, so motion travels along them with lag and overshoot.
   - The back moves with every step. Each girdle turns and rolls with its
     own pair of legs, carrying the swinging leg's side forward and letting
     it drop, so the spine bends and twists through the stride in the ranges
     published for horses on a treadmill; the loins flex twice a stride at
     walk and trot, most extended as each hind is at mid-stance. In turns the
     back bends concave to the inside. The first neck segments turn back
     against the withers' swing so the head keeps its line.
   - The muscles work in the same rhythm: each group follows its own leg
     through a window of the stride (the gluteals and hamstrings through the
     hind's push, the triceps from late swing into stance, the longissimus on
     the side the back bends towards and as the loins extend), scaled by the
     gait, and actions such as a kick or a rear work whole regions on both
     sides.
   - The head is stabilised. Breathing locks to the stride at canter and
     gallop, and the belly and flanks jiggle.
   - At the canter the trunk rocks about ±8° around a point over the loins,
     so the withers rise and fall three to four times as much as the croup.
     The neck is carried low with the nose out, and it swings down as the
     forehand rises, so the head moves less than the withers.
   - Speeding up and slowing down change the posture. The horse gathers
     speed at up to 4.5 m/s² from a stand and less the faster it goes, and
     brakes at 4.2 m/s². Speeding up, the forehand rises over the driving
     hinds and the neck stretches low; braking, the hinds step further
     under, the croup sinks and the head and neck come up.
   - Canter and gallop have a lead. On a turn the horse strikes off on the
     inside lead, with the outside hind as the first beat. When the turn
     reverses it makes a flying change: it waits for a moment with all four
     hooves off the ground, then retimes each leg so the new lead's
     footfalls start on the next stride. The leading fore reaches further
     forward than the trailing one.
   - The face moves too: the upper lids blink, in full and half blinks at
     the rate measured in relaxed horses, with an extra blink on large gaze
     shifts, and droop a little at a long rest; the upper lashes ride the
     lid. Standing, the horse answers flies: it swishes at the side a fly
     lands on, twitches the skin there (three short ripples crossing over a
     patch), stomps, turns its head to its flank and flicks an ear back.
     Left in peace it dozes: the neck lowers, the lids half close, the
     breath slows and the ears droop sideways, and it changes the resting
     hind every half minute to two minutes. The eyes make small saccades
     and lead the head into turns. The nostrils flare on each breath in, a little at rest and fully at the
     gallop or while blowing after work.
   - The canter's footfalls, duty factor, suspension, rocking, head and
     neck motion and hind-leg swing were measured frame by frame from
     documentary footage of brumbies and the gait matched to them: see [docs/VIDEO-REFERENCE.md](docs/VIDEO-REFERENCE.md).
     `node tools/gait-timing.mjs` prints the same measures for the
     procedural gaits.
   - **Actions** (`Actions.js`, `loco.perform(name)`) lay a pose on top of
     the gait, one at a time, blended in and out: graze and an alert look
     (postures that hold until ended; grazing bites, tears and chews at the
     published rates, sweeps the head slowly and steps now and then with the
     fores staggered), a head toss and a shake, a buck and a
     leap timed to the canter's footfalls (the buck starts at the first
     hind's lift-off, the croup rises 20–25° about the planted fore while
     the neck holds the poll near withers height), and
     a kick-out and a rear from a square stand. Their angles and timings
     were measured from paddock footage (`docs/VIDEO-REFERENCE.md`, "Play"),
     except the kick-out, which the footage does not show.
   - **Freeform** (`Freeform.js`): a small state machine of moods (graze,
     rest, wander, trot, canter laps, sprint, kick, rear) picks what comes
     next at random, weighted by what the horse was just doing, by an
     energy level that fast work drains and rest restores, and by how long
     each mood has not come up. Each mood sets a gait, steers a wandering
     route (laps circle one way, so the lead follows) and now and then asks
     for an action. With **random gaits** (`setGaitEvery([lo, hi])`) each
     gait lasts a random lo–hi seconds and the next is one of the other four,
     as likely each; the moods of that gait carry on (standing picks among
     graze, rest, kick and rear). `node tools/freeform-check.mjs` leaves it
     to itself for 20 simulated minutes with a seeded random source, then
     again with random gaits every 5–60 s.
   - See [docs/MOTION-NOTES.md](docs/MOTION-NOTES.md) for the analysis,
     the reference footage, and a realism checklist.
6. **Mane and tail** (`Hair.js`):
   - Simulated guide strands use Verlet physics:
     - roots are skinned to the body, and the shape is held toward the rest
       pose
     - wind gusts, air drag from the horse's own speed, flutter at speed
       and collision spheres act on them
   - About 10,000 to 20,000 rendered strands, by quality level, are
     expanded into camera-facing ribbons on the GPU. They taper to the tip,
     and roots and lock interiors are darker.
   - Shading uses a hair model (after Kajiya-Kay and Marschner):
     - a white primary highlight shifted toward the root
     - a secondary highlight tinted by the hair colour
     - light transmitted through backlit strands
     - its own shadow: a strand loses the sun by the hair that lies before
       it, within its lock and, in the tail, through the whole bundle. So
       the tail has a lit side and a dark side, and a lock a lit edge
   - Strands thinner than a pixel are drawn one pixel wide with matching
     coverage, so the hair stays silky at any distance instead of
     flickering.
   - Level of detail: once a strand would be under 0.6 px wide, fewer,
     wider strands are drawn with the same coverage, down to a quarter of
     them; the last few fade out instead of popping. The shadow map draws
     35 % of the strands, widened to match. At the default view this draws
     about 79 % of the strands and cuts the frame's triangles by 17–20 %
     on every quality; close-ups draw them all.
7. **World** (`src/world/World.js`):
   - physical sky with clouds and sky-based lighting
   - golden-hour sun with shadows following the horse
   - contact occlusion: spheres for the trunk and head and cylinders for
     the legs, set from the bones each frame, take away the sky light the
     horse hides from the ground and grass within 3.5 m, so the hooves and
     the shade under the belly sit on the ground
   - a dry late-summer prairie: grass blades in clumps, with seed heads and
     a few flowers; light shines through the blades and dims toward their
     base, and gusts sweep across the field. The blades lie on a grid of
     4 m squares fixed to the ground, each drawing the first blades of one
     shuffled patch: all of them out to 8 m from the camera, then fewer in
     proportion to the distance. A line of sight crosses more ground the
     further it reaches, so this keeps the cover about equally dense at
     every distance instead of thick in front and thin behind. Squares out
     of view are skipped, and past 16 m four squares are drawn as one.
     About 42k / 76k / 104k blades are drawn (`low` / `medium` / `high`),
     and blades are rounded across their width on both faces. The horse
     pushes the grass aside, and a grazing head parts it: blades near the
     lowered muzzle lean away and those under it are pressed down, so no
     blade stands through the face
   - the blades end raggedly at 26–31 / 37–44 / 45–53 m from the camera
     (`low` / `medium` / `high`): whole clumps sink, and small fan-shaped
     clumps come up in their place. Over the outer half of that reach a
     blade's own colour and light go over to what the ground under it
     shows, so the field has no edge where its texture stops. Blades
     thinner than a pixel are drawn one pixel wide with matching coverage
     (alpha to coverage), so far grass does not flicker
   - wherever the field thins out (past 8 m, at the ragged end, where the
     far clumps take over and where they end), each
     blade and clump has its own distance and grows out of the ground or
     sinks into it over 3 m there, so none appears or vanishes in a single
     frame as the camera moves (`docs/research/grass-popping.md`,
     `node tools/grass-pop-check.mjs`)
   - the ground under the blades is grass as well: a mat of short grass
     over litter, in the colours of the blades' lower halves, which are
     green, so the tufts stand in it and not on it. Where the field
     stands thin the blades are short and green to the tip, with a few
     dry seed stems over them
     (`docs/research/far-field.md`, "The floor"). Past the blades the
     ground carries on as grass: the canopy colour with clump texture
     filtered to the pixel size,
     canopy lighting that changes with the view angle, wind waves and
     drifting cloud shadows out to the horizon. Out to about 50 / 70 / 85 m
     from the camera, the fan-shaped clumps stand on it, so that band has upright
     texture too; seen from high above they give way to the ground
   - the lie of the land: stands of bronze bluestem and greener swales,
     hundreds of metres across and fixed to the ground, tint the ground,
     the far clumps and the blades alike and run up onto the foot of the
     hills. `node tools/far-field-check.mjs` measures how even the field is
     from near to far: contrast, colour spread and shimmer per band of
     ground distance (`docs/research/far-field.md`, "What was built")
   - the buttes of Theodore Roosevelt National Park in North Dakota around
     the plain, the place the scene is built to match
     (`docs/research/setting.md`): flat tops in grass at two levels, steep
     sides of bare clay in level beds, yellow-tan below and grey-brown
     above with dark seams; darker draws and brush, paler crests, a shadow
     side when the sun is low and the same cloud shadows; woods in the draws and
     on the slopes turned from the midday sun, with a ragged edge of single
     trees; and a fringe of grass, rounded bushes and tree crowns standing
     on their skylines (all of it shading and one strip of triangles along
     each skyline: `docs/research/far-field.md`, "Woods on the hills"); one
     haze for everything, thinner with height and warmer around the sun;
     hoof dust
   - a herd of eleven bison grazing 120 m off, bulls, cows and two calves,
     each five ellipsoids and the whole herd one mesh
     (`src/world/Bison.js`)
   - a western meadowlark on a dry stalk near the horse and two magpies
     over the grass, which fly from spot to spot and take off when the
     horse comes near (`src/world/Birds.js`)
   - an eagle soaring in circles over the plain: a flat shape of 26
     triangles with fingered wings held in a shallow V, banked as far as
     its turn asks (`src/world/Eagle.js`)
   - exposure follows the light like a camera's light meter, so midday
     keeps its colour instead of washing out; the sky brightens with the
     sun about as much as the ground does. The **Exposure** slider adds
     or removes stops on top of that.
   - post-processing: bloom on only the light above a threshold, capped,
     so the sky around a low sun glows without veiling the horse; warm
     grade, vignette and grain

See [docs/RESOURCES.md](docs/RESOURCES.md) for every reference used.
[docs/IMPROVEMENTS.md](docs/IMPROVEMENTS.md) ranks what to improve next (look, motion,
rendering and performance, DevOps and security); the full research reports
behind it are in [docs/research/](docs/research/).

## Swapping in a professional model

The animation drives bones by name (`scap_L`, `radius_R`, `hcannon_L`, …),
using planar IK in the parent frames. A sculpted and textured horse rigged to
the same bone names and rest pose can replace the procedural mesh. The
locomotion, hair and world code stay as they are.

## Checks and publishing

`.github/workflows/ci.yml` runs on every pull request and every push to `main`.
Every job installs with `npm ci --ignore-scripts`, so no package's install
scripts run, on the Node version in `.nvmrc`:

| Job | What it checks |
| --- | --- |
| Site checks | HTML against the standard, with html-validate (pinned in the lockfile); `npm audit signatures` checks every installed package's npm registry signature and, where published, its provenance |
| Build and browser smoke test | `npm run test:motion` and `npm run test:adaptive`, then `npm run build`, `npm run test:size`, `npm run test:smoke` and `npm run test:perf` (the performance check, below). **The size check** fails if the gzipped JavaScript or CSS, or the largest baked mesh, outgrows the budget in `tools/size-check.mjs`; raise it on purpose in the pull request that needs it. **The motion check** drives the locomotion headless through every gait, turns and a halt, and fails on reach error, planted-hoof slip, trunk acceleration spikes, NaNs, a horse that doesn't settle, or a canter on a left turn that isn't on the left lead, or if a minute standing among flies brings no swish, skin twitch, stomp or turn to the flank; then **the freeform check** leaves the horse in freeform for 20 simulated minutes (seeded) and fails on a NaN, a hoof over 30 cm from its target, or a mood or action that never came up, and runs again with random gaits every 5–60 s, where it fails on a gait that never came up or a gait change more than 0.5 s early or 10 s late. **The adaptive resolution check** (`tools/adaptive-check.mjs`) runs `src/adaptive.js` against simulated devices (a fast one, a slow graphics card, one at about a frame a second, a 30 fps cap, a busy main thread, a 120 Hz screen, a hidden tab, loads that rise, fall and swing) and fails if one ends up at the wrong resolution or never settles. **The smoke test** loads the built site in headless Chromium with software WebGL four times: without WebGL 2, where the loader must say why; on a computer, where the horse must come from the baked file, canters, renders a frame and checks that the Gait dropdown shows the canter and no touch controls are shown; and as a phone (Pixel 7), which must start at low quality with the on-screen controls, and a tap on faster must take over from the demo tour; it bakes the horse in its worker (`?bakefile=0`), and a reload must load it from IndexedDB; and as a browser that reports 8 varying vectors, as Firefox does with resist fingerprinting on, where the page must raise no notice, the coat's program must be among those it builds, and no shader program it builds may need more than 8 rows of varyings (Chromium links them at any limit, so `tests/support/varying-rows.mjs` counts the rows as Firefox does). It fails on any page or console error, on any Content-Security-Policy violation, and if the built page carries no policy. **Its frames** from the computer and the phone, without the HUD, panel and touch controls, are compared with `tests/baselines/*.png` after averaging 4×4 (phone 8×8) pixel blocks: a frame fails if its mean difference is above 2 of 255, or more than 2 % of its cells differ by more than 8, or more than 0.5 % by more than 24; film grain, an ear flick and grass in the wind stay well under that, a coat 12 levels lighter does not. A frame that fails leaves `<name>-candidate.png` and `<name>-diff.png` with the screenshots. **Its screenshots**, one per pass (and one from a pass that failed), are kept with every run, pass or fail, as the `smoke-screenshots` artifact for 14 days: open the run's Summary page to see the frame a pull request renders |
| Guard checks | The guardrails for coding agents (below): shellcheck on the hooks and tools, their own tests (`tools/test-kit`), `make check-fast`, and the gates on what the change adds to the JavaScript in `src/`, `tools/` and `tests/` (no duplicated code, unused code, new function over the complexity limit, unapproved suppression comment, or helper file outside the agreed directories). On a pull request also: it changes the acceptance tests and specs or the rest, not both; a commit made in a role stays in that role's lane; and a notice when it touches a guardrail, which the owner then merges |
| All checks passed | Succeeds only if every job above did. Merging requires it, and the ruleset also still requires Build and browser smoke test by name |
| Publish the horse | On `main` only, after all checks pass: deploys with GitHub Pages, to https://mselin.github.io/horse/, the very `dist/` the smoke test loaded. The job only deploys (no checkout, no npm), so no dependency code runs where a Pages token can be minted |

A pull request that changes the look on purpose brings new baselines with it.
They are rendered on the CI machine (its Chromium and software WebGL), not on
yours: push the change, let the smoke test fail, then copy the
`*-candidate.png` files from the run's `smoke-screenshots` artifact into
`tests/baselines/` without the `-candidate`, or write them from the job's log
(the smoke test prints each candidate as base64) with
`node tools/baselines-from-log.mjs <log file>`, and push again.
`UPDATE_BASELINES=1 npm run test:smoke` writes them from a local run. A
Playwright update brings another Chromium and may need new baselines too.

**The performance check.** `node tools/perf-check.mjs`, after a build, steps
the built page frame by frame, standing and at a gallop at each quality
level, and fails when a frame has more draw calls or triangles, or the
script takes more time, than the budget in the tool allows. With
`--against <other build>` it also prints this build beside another, which is
how a change is measured against `main` before it is merged. It takes about
a minute here; `make perf` builds and runs it, and CI runs it on every pull
request. It draws in software: no graphics card is at hand here or in CI, so
a real device's frame times come from the performance overlay (F).
`docs/research/render-perf.md`, section 7, has the
figures and the limits' reasons.

`main` is protected by a ruleset. Every change goes in through a pull
request, and it can merge only once **All checks passed** is green. Pushing
straight to `main`, force-pushing and deleting the branch are blocked for
everyone except repository admins: the ruleset lets admins bypass it, so for
them these rules are a convention, not a guarantee. Closing that gap is owner
action O3 in [docs/IMPROVEMENTS.md](docs/IMPROVEMENTS.md).

The same checks run locally as `make` targets: `make check-fast` (seconds, no
network: the syntax of every module, the gait and adaptive-resolution checks,
the acceptance tests once a spec has any, and the gates whose analyzer is
installed), `make test`, `make check-full` (adds the HTML validator,
shellcheck, the tests of the hooks and tools, and the build with its size
budget), `make smoke` and `make perf`. `make gates-tools` installs the gates' two
analyzers, jscpd and Fallow, at the versions in the `Makefile`.

[AGENTS.md](AGENTS.md) holds the working agreements for coding agents (Claude
Code reads it through `CLAUDE.md`), and `.claude/rules/` how the source and
the tests are written. By those agreements an agent merges its own pull
request once every check has passed, the change is not high-risk and its
performance has been measured, and the owner merges the high-risk ones. `.claude/settings.json` and `.codex/` wire hooks to
those `make` targets: a check of each file after an edit, `make check-fast`
before a session stops, and a guard that keeps each of the three roles in
`.claude/agents/` (test author, implementer, reviewer) to its own files. The
hooks help a session, they do not hold it: an agent session can be started
without them, so everything that has to hold is checked again by **Guard
checks**. `tools/blast-radius origin/main...HEAD` prints `high` for a change
to a guardrail or to the acceptance tests and specs (the paths are in
`.blast-radius-critical`), and that is what high-risk means here.

A change that is meant to touch only comments and the order of functions can
show that it altered no code: `node tools/same-code.mjs` compares the
statements of every module under `src/`, `tools/` and `tests/` that differs
from `origin/main` (or from `--base <commit>`), or of the modules named on
its command line, and fails if any of them changed.

The built page carries a Content-Security-Policy and a referrer policy in
`<meta>` tags, because GitHub Pages cannot send headers. `vite.config.js`
writes them at build time: nothing loads from another site, scripts and
styles come only from the site's own files (the two small inline scripts in
`index.html` are allowed by their SHA-256 hashes, worked out from the final
HTML), and workers only from the site or a `blob:` URL. A new kind of
resource needs its directive there; the smoke test fails on any violation.
The development server runs without a policy.

Dependabot proposes updates for the pinned actions and the npm packages once
a month, each release at least a week old (three.js in its own pull
request). Security problems can be reported privately: see
[SECURITY.md](SECURITY.md).

`preview.html` is a development page for inspecting the sculpt
(`?view=side|front|back|top|q34|head|eyeclose|muzzle|ear…`, `?gait=gallop&t=2`,
`?blink=0..1` to hold the lids part-closed, `?flare=0..1` to hold the nostrils
flared, `?jaw=open,side,part` to hold the lower jaw open and to the side
and the lips parted (radians, e.g. `?jaw=0.05,0,0.025` for a bite), `?nohair`
to leave out mane and tail, `?bulge=0.02` to set the
muscle swelling in metres and `?bulge=0` to turn it off, `?blaze=0` to hide
the blaze, `?bakefile` to load the mesh from the built file rather than
bake it, `?lbs` to skin with plain linear blend skinning for comparison).
`window.__preview.shot(view, variant)` renders any of the views, or a
`[position, target]` pair, from one bake and returns a PNG data URL;
the variants are `flip` (hair lay reversed) and `back` (sun behind the
horse). With `?gait=…`,
`window.__step(dt)` advances the animation one frame and returns the image and
each leg's stance, for comparing against footage, and `?gp=nod:0.4,pitch:0.1`
overrides that gait's numeric parameters while tuning.

## Licence

Copyright (C) 2026 Mika Selin.

The horse engine and everything else in this repository, including the code, the documentation and the
screenshots in `docs/`, are free software: you can redistribute them and/or modify them under the terms of
the **GNU General Public License** as published by the Free Software Foundation, either **version 3** of
the License, or (at your option) any later version. See [`LICENSE`](LICENSE). SPDX identifier:
`GPL-3.0-or-later`.

There are no third-party assets: the horse, its coat, mane and tail, the eyes, the sky, the ground and the
grass are all generated by this code at run time. The published site bundles three.js and lil-gui, both MIT
licensed; their notices are in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) and are published with the
site, alongside the GPL text, at `LICENSE.txt` and `THIRD_PARTY_NOTICES.txt`. The works listed in
[`docs/RESOURCES.md`](docs/RESOURCES.md) were consulted and are cited, not included.

