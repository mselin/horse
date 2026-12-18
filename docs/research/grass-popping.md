# Research: grass blades popping in and out of view

Research report from 2026-11-30, made against `main` at ccf667a (#20); file:line
references are as of that commit. The numbers come from
[`tools/grass-pop-check.mjs`](../../tools/grass-pop-check.mjs), which is in the
repository and can be rerun. The ranked list across all areas is
[`docs/IMPROVEMENTS.md`](../IMPROVEMENTS.md).

**Implemented** in #23 (`FADE_FN` in `src/world/World.js`), as
recommended here with a 3 m band. The measured results, including real renders,
are in [Implementation results](#implementation-results). "Today" in the rest of
this report means the shader before that change.

**Later**, the two wrap tiles were replaced by a chunked field on a world grid
(`grass-uniformity`); the tool was rewritten for it. See
[Chunked field](#chunked-field-later-grass-uniformity).

## Scope

The owner's request, verbatim: "most annoying thing wit the blades of grass is their sudden appearance and dissappearance in viewport. Research a method to fix that."

## Summary

- **Cause.** Every blade and every far comb is either fully drawn or not drawn at all.
  - Each fade in the grass compares a smoothstep of the camera distance with a random number per blade. These fades are:
    - the inner tile thinning out;
    - the field thinning by half from 9 to 24 m;
    - the ragged field edge;
    - the wrap-edge fade;
    - the combs taking over from the blades, their outer end, and their drop-out when seen from above.
  - As the camera moves, each blade crosses its own threshold and appears or vanishes in a single frame.
  - The fade looks smooth only when averaged over many blades. Each blade on its own pops.
- **Size.** In a CPU model of the shader on a 1920×1080 screen:
  - about 100 blades a frame appear or vanish in view at a trot chase (6,200 a second);
  - about 290 a frame at a gallop chase (17,400 a second, 3.5 M px/s, or 1.7 screens' worth of pixels a second).
  - 76–85 % of the blades' popped pixels come from the inner tile thinning out at 6.3–13.5 m, which is the mid-foreground. The far combs pop too: they make up 22–37 % of all popped pixels.
- **Recommended method: a per-blade cull distance with a fade band.**
  - From each blade's random number, work out the distance at which today's test would drop it.
  - Over a fixed 3 m band centred on that distance, shrink the blade's height into the ground, instead of switching it off.
  - Do the same for the far combs.
  - The fade is centred on today's switch point, so the field keeps the same density and cover. Only the single-frame switch goes away.
- **Measured result.** In the same model, with the fade:
  - zero pops in all five camera shots, at both 60 and 30 fps;
  - cover (summed blade area on screen) within 0.5 % of today;
  - 23–29 % more blades pass the cull. They are partly shrunk, so the extra cost is vertex work, not pixels.
- **How it fits the industry.**
  - **Unreal:** grass has a per-instance fade value for this (`PerInstanceFadeAmount`). Developers have used it to sink grass below the ground instead of dithering it out, and they report that dithered fades cost frame rate.
  - **Ghost of Tsushima:** reportedly blends its blade LODs by moving vertices rather than switching them.
  - All of these are search summaries; see [Sources](#sources).
- **Verified since, in the implementation** (see [Implementation results](#implementation-results)): real renders of a gallop and a trot chase, cover, and frame time in software WebGL. Still not measured: GPU and phone frame times.

## How the grass is culled today

Blades are built in `buildGrass` (`src/world/World.js:384`), and their visibility is decided in its vertex shader (World.js:486–513). A blade that is not drawn collapses its triangles off screen.

| Test | Where | Rule | Pops? |
| --- | --- | --- | --- |
| View early-out | World.js:490 | Base 1 m outside the view frustum (view space) | No. The blade is off screen when it switches, and the margin covers its height and lean. Measured: none |
| Wrap-edge fade | :503 | `wrap = smoothstep(0.86, 0.98, cheb / tileR)` (`cheb` = Chebyshev distance from the tile centre), one input of `thin` | No, as measured: the tiles sit 0.75 × half-size ahead of the camera, so the wrap edge is behind or far to the side |
| Inner tile thinning | :504 | `smoothstep(uRI·0.7, uRI·1.5, dcam)`: 6.3–13.5 m on medium, 5.3–11.3 m on low | **Yes, the main source** |
| Far thinning | :505 | `smoothstep(9, 24, dcam) · 0.55` | Yes |
| Blade test | :511 | `gone = wHash(aOff.xy·1.37) < thin \|\| fract(aMeta.w·61.7) > edge \|\| flower patch` | The binary switch itself |
| Ragged field edge (outer tile) | :508–509 | `edge = 1 − smoothstep(er − 0.25·uEdge, er, dcam)`; `er` wanders 0.75–0.97 × `uEdge` (31.9 m on medium) with ground-fixed noise; the random `aMeta.w` is per clump, so whole clumps drop out | Yes |
| Flower patches | :511 | `wNoise(wpos·0.15) < 0.55`, fixed to the ground | No |
| Comb take-over | :689–690 | `inner = smoothstep(er − 0.25·uEdge, er, dcam)` | Yes |
| Comb outer end and wrap | :693–694 | `outer = (1 − smoothstep(eo − 12, eo, dcam)) · (1 − smoothstep(0.88, 0.98, cheb / uRC))` | Yes (the end) |
| Comb from above | :697 | `steep = 1 − smoothstep(0.12, 0.25, camY / dcam)` | Yes, when the camera rises or comes closer |
| Comb test | :701 | `fract(rnd·61.7) > inner · outer · steep · (0.2 + 0.8·dens)` | The binary switch; `dens` is fixed to the ground and does not pop |

The height and width of a blade already vary smoothly with distance:

- `h *= mix(0.6, 1.0, edge)` (:520);
- the width grows with distance (:525);
- the combs shrink to 30 % toward their outer end (:702).

Only the on/off tests switch in one frame.

## Measuring it

`tools/grass-pop-check.mjs` copies the visibility tests from the shader into JavaScript:

- the blade and comb instances, from the same generator and the same `medium` preset;
- the wrap tiles led ahead of the camera, as in `update()`;
- the GLSL hash and noise, in float32 where the hash depends on it.

It runs five three-second camera paths, each with a straight-line camera:

| Shot | Camera |
| --- | --- |
| chase, trot 4 m/s | 6 m behind, 2 m up |
| side, canter 7 m/s | 4.2 m to the side, 0.9 m up |
| chase, gallop 13 m/s | 6 m behind, 2 m up, 1.8 m to the side |
| orbit 30°/s | 12 m out, 3 m up |
| camera rising 2→8 m | 14 m out, rising |

**What counts as a pop.** A pop is a blade or comb whose drawn share changes by more than 20 % between two frames while its base is in view. Each pop is weighted by the blade's size on screen: height × max(width, 1 px). The tool also names the test that switched.

**Cover** is the summed drawn area of all blades. Overlaps count twice, which is why it can exceed the screen.

**Run it:**

- `node tools/grass-pop-check.mjs hard` measures the shader as it was (the tables in this report);
- `node tools/grass-pop-check.mjs` measures the fade as shipped (it was `fade 3` when this report was written);
- `--band 2` sets another band width;
- `--fps 30` changes the frame rate;
- `--only gallop` picks the shots whose name contains the word.

A run of all five shots took 38 s here.

**What the model leaves out:**

- the horse, which hides some blades;
- the wind lean;
- the shadow and lighting.

It counts screen pixels and does not judge what is visible behind other blades. It is a model of the visibility logic, not a render.

### Today (hard on/off), 60 fps

| Shot | Blade pops/s | Popped px/s | Comb pops/s | Comb px/s | Blades drawn | Cover px | Popped px by cause |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| chase, trot 4 m/s | 6,212 | 836,302 | 420 | 254,869 | 12,808 | 4,911,317 | inner thinning 82 %, far thinning 10 %, ragged edge 8 % |
| side, canter 7 m/s | 2,467 | 562,812 | 223 | 236,082 | 11,853 | 27,606,789 | inner 81 %, ragged edge 10 %, far 9 % |
| chase, gallop 13 m/s | 17,445 | 3,452,934 | 1,560 | 998,465 | 11,940 | 8,636,052 | inner 85 %, far 9 %, ragged edge 7 % |
| orbit 30°/s | 2,747 | 293,712 | 248 | 173,589 | 11,767 | 2,350,485 | inner 76 %, far 12 %, ragged edge 12 % |
| camera rising 2→8 m | 0 | 0 | 381 | 224,487 | 10,655 | 2,502,462 | combs only: outer end, seen from above |

The cause shares are shares of the blades' popped pixels. For the combs:

- the take-over and the outer end dominate in the moving shots;
- the steep-view test dominates when the camera rises.

At 30 fps the numbers are the same within about 2 %, because the pops are per distance travelled, not per frame.

### With the fade over 3 m

| Shot | Blade pops/s | Comb pops/s | Blades drawn | vs today | Cover px | vs today |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| chase, trot 4 m/s | 0 | 0 | 15,843 | +24 % | 4,924,592 | +0.3 % |
| side, canter 7 m/s | 0 | 0 | 14,621 | +23 % | 27,624,564 | +0.1 % |
| chase, gallop 13 m/s | 0 | 0 | 14,701 | +23 % | 8,651,925 | +0.2 % |
| orbit 30°/s | 0 | 0 | 14,723 | +25 % | 2,360,992 | +0.4 % |
| camera rising 2→8 m | 0 | 0 | 13,729 | +29 % | 2,510,681 | +0.3 % |

At 30 fps the results are the same: zero pops in every shot, and the cover is within 0.5 % of today.

With a 2 m band:

- at 60 fps there are zero pops in every shot, with 15–19 % more blades drawn;
- at 30 fps the gallop crosses the 20 % threshold (43,900 "pops"/s): each blade changes by 13 m/s ÷ 30 fps ÷ 2 m = 22 % a frame.

That is a 4–5-frame fade rather than a pop. It shows where the margin is.

## The method

### One cull distance per blade

Today a blade with random value `r` drops out where `smoothstep(a, b, dcam) = r`. That is at the distance

    d(r) = a + (b − a) · isst(r),    isst(y) = 0.5 − sin(asin(1 − 2y) / 3)

where `isst` is the closed-form inverse of `smoothstep(0, 1, x) = 3x² − 2x³`.

Instead of testing `r < smoothstep(…)`, the shader works out `d(r)` and keeps a share of the blade:

    s = clamp((d − dcam) / B + 0.5, 0, 1)

That share falls linearly from 1 to 0 over B metres, centred on `d`. The blade is drawn at height `h · s`, so it grows out of the ground and sinks back into it. Its width stays the same, so its area is proportional to `s`.

Three rules keep the field looking as it does today:

- **Centred band.** The blade is half drawn exactly where today's test switches it. Summed over the blades, the cover is therefore the same as today: measured within 0.5 %.
- **Clamp at the ramp start.** `d` is clamped to at least `a + B/2`, so no blade starts fading before today's ramp begins. Without the clamp, the blades with the smallest `r` would be half-shrunk right where the field should be full.
- **Wrap fade stays in its band.** The wrap-edge fade keeps today's band, 0.86–0.98 of the tile half-size, and does not use a band in metres.
  - The inner tile's back edge is only 2.25 m behind the camera (9 m × (1 − 0.75)).
  - A 3 m band there shrank blades right beside the camera: the side view lost 21 % of its cover in an earlier test.

The ragged edge keeps its character. Its random number is per clump, so whole clumps still drop out first, and they do so where they do today. They take 3 m to go instead of one frame.

**Why the band is in metres and not in time.** A band in metres needs no per-blade state: it is a pure function of the camera position, as today's test is. The fade lasts B / v, the band divided by the camera speed:

| Pace | Speed | Fade time | Frames at 60 fps | Frames at 30 fps |
| --- | ---: | ---: | ---: | ---: |
| Trot | 4 m/s | 750 ms | 45 | 23 |
| Canter | 7 m/s | 430 ms | 26 | 13 |
| Gallop | 13 m/s | 230 ms | 14 | 7 |

The slowest case is the gallop at 30 fps, which a `low`-quality phone may run at. There a blade changes by at most 1/7 of its height per frame.

A fade by time is what engines with a visibility system keep per instance. The Decima engine has a GPU pass that stores LOD fade state ([Sources](#sources)). It would need transform feedback or a compute pass here, and it gains nothing while the camera moves continuously.

**Why shrink the height and not alpha or width:**

- Alpha goes through alpha to coverage on the 4× MSAA target. That gives only 4–5 coverage levels, so a fade would step and shimmer.
- Alpha is also already used: `vCov`, the share of a pixel a sub-pixel blade covers, goes to alpha (World.js:528, :615).
- Width falls below one pixel within a few metres and then turns into alpha too.
- Height is continuous, costs no fragment work, and behaves the same at any MSAA setting.

### Shader sketch: blades (replaces World.js:503–513)

```glsl
// in the vertex declarations, next to wHash / wNoise:
uniform float uFade;  // 3.0: metres over which a blade grows from or sinks into the ground
// the x at which smoothstep(0, 1, x) reaches y
float isst(float y) { return 0.5 - sin(asin(1.0 - 2.0 * clamp(y, 0.0, 1.0)) / 3.0); }
// the share of a blade left at dcam when today's on/off test would drop it at d
float fadeAt(float d, float dcam) { return clamp((d - dcam) / uFade + 0.5, 0.0, 1.0); }

// in the blade:
float hsh = wHash(aOff.xy * 1.37);
float hf = uFade * 0.5;
float er = uEdge * (0.97 - 0.22 * wNoise(wpos * 0.09));
float edge = aOff.w > 0.0 ? 1.0 - smoothstep(er - 0.25 * uEdge, er, dcam) : 1.0; // still shapes h and w
// each on/off test becomes the distance at which it would drop this blade
float s = clamp((0.92 + 0.06 * isst(hsh) - max(abs(rel.x), abs(rel.y)) / tileR) / 0.06, 0.0, 1.0); // wrap edge
if (aOff.w < 0.0) s = min(s, fadeAt(uRI * 0.7 + max(uRI * 0.8 * isst(hsh), hf), dcam));            // inner thinning
if (hsh < 0.55) s = min(s, fadeAt(9.0 + max(15.0 * isst(hsh / 0.55), hf), dcam));                  // far thinning
if (aOff.w > 0.0) s = min(s, fadeAt(er - 0.25 * uEdge + max(0.25 * uEdge * isst(1.0 - fract(aMeta.w * 61.7)), hf), dcam)); // ragged edge
// gone: fully faded, or outside the flower patches (fixed to the ground, so it does not pop)
if (s <= 0.0 || kind > 1.5 && wNoise(wpos * 0.15) < 0.55) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
// … then, where the height is set (:520):
h *= mix(0.6, 1.0, edge) * s;
```

### Shader sketch: far combs (replaces World.js:690–701)

```glsl
float rr = fract(rnd * 61.7);
float hf = uFade * 0.5;
float cheb = max(abs(rel.x), abs(rel.y));
// take-over from the blades: fades in where today's test would switch it on
float s = clamp((dcam - (er - 0.25 * uEdge + max(0.25 * uEdge * isst(rr), hf))) / uFade + 0.5, 0.0, 1.0);
s = min(s, fadeAt(eo - 12.0 + min(12.0 * isst(1.0 - rr), 12.0 - hf), dcam));             // outer end
s = min(s, clamp(((0.93 + 0.05 * isst(rr)) * uRC - cheb) / (0.05 * uRC), 0.0, 1.0));      // wrap edge
float ratio = cameraPosition.y / max(dcam, 0.5);
s = min(s, clamp((0.12 + 0.13 * isst(1.0 - rr) - ratio) / 0.03 + 0.5, 0.0, 1.0));         // seen from above
// the patch density is fixed to the ground, so it stays an on/off test, on a second random
// (fract(rnd * 13.3) is already the comb's width)
if (s <= 0.0 || fract(rnd * 29.7) > 0.2 + 0.8 * dens) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
// a comb's width follows its height, so scale by sqrt(s) to make its area follow s
float h = /* as today, :702 */ * sqrt(s);
```

**Notes on the sketch:**

- The steep-view fade is a band in the ratio camera height ÷ distance (0.03 wide), not in metres, because it changes when the camera rises.
- The grass casts no shadows (`castShadow = false`, World.js:627), so there is no depth shader to keep in step.
- The tool's default mode in `blade()` and `comb()` mirrors these formulas as shipped; the old tests stay as its `hard` mode. When the shader changes, update the tool to match it and rerun.

### Cost

- **Vertex work goes up.**
  - With B = 3 m, 23–29 % more blades pass the cull and run the whole vertex shader. On medium that is about 3,000 more blades × 9 vertices a frame; on `low` it is fewer.
  - The cost per vertex barely changes. The new code is one `asin` and one `sin` per test, against a vertex shader that already runs several noise lookups.
- **Fragment work stays about the same.** The cover, which is the drawn area, is within 0.5 % of today.
- **A 2 m band costs less** (15–19 % more blades drawn) and is clean at 60 fps, but borderline at 30 fps.
- **Recommendation:** keep 3 m on every preset; `low` is the preset most likely to run at 30 fps. If the phone frame time suffers, cut the blade count a little rather than the band.

## Alternatives considered

| Method | Result | Why not |
| --- | --- | --- |
| **Threshold-space fade**: `s = clamp((r − thin·(1+δ) + δ) / δ)`, a soft step around today's test in random-number space | δ 0.35: no pops at 60 fps, 17 % more blades | The fade length in metres depends on the ramp's slope: about 1.25 m where the smoothstep is steepest. At 30 fps the gallop had 42,900 pops/s with δ 0.35 and 30,500 with δ 0.6, both worse than today. Comb version (width 0.3): 2,230 comb pops/s at 30 fps |
| **Band in `thin` space** (interpolate the smoothstep) | Gallop still 840 k px/s | Same slope problem |
| **One-sided distance fade** (fade ends at today's switch) | No change in the number drawn | The cover near the camera drops, so the field looks thinner where it should not |
| **Dithered fade, alpha to coverage or hashed alpha** ([Wyman & McGuire 2017](https://research.nvidia.com/sites/default/files/pubs/2017-02_Hashed-Alpha-Testing/Wyman2017Hashed.pdf)) | Not built | 4× MSAA gives 4–5 levels, so the fade steps; it adds fragment work on the most overdrawn layer; Unreal users report lower frame rates with dithered grass fades |
| **Thin less, or later** | Not built | Each blade still switches in one frame; only the number of pops changes |
| **Per-instance fade state** (a time-based fade, as in the Decima engine) | Not built | Needs per-blade storage updated each frame (transform feedback or compute); a fade by distance gives the same result without state while the camera moves |

## Verification plan

For the implementation PR:

1. **Model.** Make the new shader the tool's default mode (done; the old tests are its `hard` mode). `node tools/grass-pop-check.mjs` and `--fps 30` must report 0 pops, with the cover within 1 % of today's table above.
2. **Render.** Capture a gallop chase at 60 fps with the wind frozen (fixed `uTime`) and the horse hidden, on `main` and on the branch. Diff consecutive frames: isolated blade-sized changes should disappear, and the grass should look the same density in still frames.
3. **Look.** Watch the fade in motion:
   - Does a 3 m band at 6–13 m read as grass thinning, or as blades visibly sinking?
   - An Unreal user reported that sinking reads oddly on steep slopes. The ground here is flat under the blades, so that should not apply, but check the hills' foot.
4. **Cost.** Use the perf overlay on `low` and `medium`, compared with `main` on the same view, ideally on a phone. The SwiftShader timings in CI are relative only.
5. **Checks.** `npm run test:motion`, `npm run build` and `npm run test:smoke`.

## Implementation results

Branch `grass-fade`, against `main` at 0ee4ea8. The shader follows [The method](#the-method) with B = 3 m (`uFade`, `FADE_FN` in `src/world/World.js`).

**Model** (`node tools/grass-pop-check.mjs` against `… hard`, medium, 1920×1080):

| Shot | Blade pops/s before (60 / 30 fps) | Comb pops/s before (60 / 30 fps) | Pops/s with the fade (60 / 30 fps) | Cover, fade against before | Blades drawn, fade against before |
| --- | --- | --- | --- | --- | --- |
| chase, trot 4 m/s | 6,212 / 6,197 | 420 / 419 | 0 / 0 | +0.27 % | +24 % |
| side, canter 7 m/s | 2,467 / 2,425 | 223 / 221 | 0 / 0 | +0.06 % | +23 % |
| chase, gallop 13 m/s | 17,445 / 17,328 | 1,560 / 1,554 | 0 / 0 | +0.18 % | +23 % |
| orbit 30°/s | 2,747 / 2,735 | 248 / 244 | 0 / 0 | +0.45 % | +25 % |
| camera rising 2→8 m | 0 / 0 | 381 / 381 | 0 / 0 | +0.33 % | +29 % |

**Real renders.** The model leaves out the horse, the wind and the depth test, so the shipped shader was also measured in the browser (software WebGL, medium, 1280×720, 30 fps, wind frozen, horse hidden):

- Each blade and comb is drawn in a colour that encodes its instance, into a target without multisampling; the ground and hills write depth only, so they hide what they would hide.
- Each frame is drawn twice from the same camera: once with the grass culled for this frame's camera position and once for the previous frame's. A blade that has 0 pixels in one render and at least 4 in the other appeared or vanished in that frame step; its pixel count is how much of it popped.

| 30 frames at 30 fps | `main`, gallop chase | `grass-fade`, gallop chase | `main`, trot chase | `grass-fade`, trot chase |
| --- | --- | --- | --- | --- |
| Appearances a second | 16,435 | 3,901 | 5,506 | 145 |
| Their pixels a second | 495,043 | 22,592 (−95 %) | 140,748 | 711 (−99.5 %) |
| Size: median / p90 / max | 23 / 61 / 403 px | 5 / 9 / 70 px | 20 / 49 / 305 px | 4 / 7 / 15 px |
| Blades changing by ≥ 20 px, a second | 11,216 | 1,851 | 3,099 | 24 |
| Blades visible a frame | 8,951 | 10,443 | 8,544 | 10,189 |
| Grass pixels a frame | 345,651 | 345,194 (−0.1 %) | 262,228 | 262,203 (−0.0 %) |

- On `main` the appearances are whole blades all across the mid-field and along the far edge. On the branch they are specks: the tips of growing blades that rise from behind nearer blades, which is what grass does when the camera moves.
- The same grass area is drawn. 17–19 % more blades are visible; the extra ones are partly grown.

**Look.** The fade must not change how the field looks, only how it moves:

- Still frames from four views (orbit, wide, far and behind; desktop medium, 1280×720) look the same on both. The mean difference is 3.4–4.3 of 255 and the lower half's brightness is equal within 0.1. The 2.4–3.6 % of pixels that differ by more than 24 are single blades: the partly grown extras, and blades standing a little lower near their fade distance.
- A 3-second gallop at 30 fps (the real app with the horse, wind and camera, 960×540) was rendered for `main` and the branch side by side, for watching. Frames taken from it show the same density and colour on both. The video was not judged in motion here; which blades pop is measured by the ID buffer above.
- The grass never reaches the hills. Blades and combs end at most about 58 m from the camera, and the hills begin 180 m from the horse (`buildHills`, which follows the horse), so the fade has no slope to deal with.

**Cost.** Measured in software WebGL (SwiftShader on 4 CPU cores, 1280×720), so the numbers are relative only:

- The grass alone takes about 2 % longer on medium and 7 % longer on `low`. That is with everything but the grass and the ground hidden, 10 renders a run, two alternating runs, at the default orbit and a chase view; on `low`, orbit went from 517 to 553 ms and chase from 486 to 518 ms.
- The whole frame on medium is unchanged within the run-to-run noise: 3,505 and 3,509 ms on `main`, 3,495 and 3,531 ms with the fade.
- Software WebGL runs the vertex shader on the CPU, so the extra, partly grown blades weigh more here than they would on a GPU. GPU and phone frame times are still to measure.

## Chunked field (later: `grass-uniformity`)

The wrap tiles above were replaced, so the tables before this section describe the field as it was. The owner saw the grass change from tall, dense blades to sparse tufts to a flat plain with distance. Measured at the default view (medium, 16 m from the horse, 1.8 m up): the blades covered 80 % of the ground at 6–8 m but 50 % at 14–17 m, and ended at about 30 m. About three quarters of the blades in the two tiles were behind the camera or outside the view.

**The field now** (`buildGrass`, `placeGrass` in `src/world/World.js`):

- One shuffled patch of 4 m × 4 m is laid on a world grid. Each square draws the first blades of the patch: all of them out to D0 = 8 m from the camera, then `P·D0/d`. A line of sight crosses ground in proportion to the distance, so cover along it stays about even. Blade rank i has its own cut-off distance, D0·P/(i + ½), with the same 3 m grow-in and sink-out as before (`FADE_FN`).
- The CPU draws `ceil(P·D0/(d − 1.5))` blades of a square whose nearest point is d away. That is never fewer than the shader keeps anywhere on it, so no blade is missing when the camera moves.
- Past 16 m, a cell of 2 × 2 squares is one mesh whose geometry holds each blade four times, once per square. Its blades are exactly those the four squares would draw, so nothing changes when a cell switches between one mesh and four.
- Squares out of the view frustum or past the ragged end are not drawn. Each square takes one of eight mirror and turn symmetries, so the 4 m patch does not repeat visibly.
- The blades and the far combs share one ragged end (`GRASS_END`), clump for clump.

**Pop model** (`node tools/grass-pop-check.mjs`, rewritten: it runs the real `placeGrass` on the CPU and copies the shader tests). It also counts "missed" blades, which the shader would draw but no placed square covers.

| Shot | Pops/s, medium 60 fps | Missed | Blade / comb pops/s, `hard` |
| --- | --- | --- | --- |
| chase, trot 4 m/s | 0 | 0 | 8,805 / 834 |
| side, canter 7 m/s | 0 | 0 | 3,065 / 242 |
| chase, gallop 13 m/s | 0 | 0 | 24,591 / 2,069 |
| orbit 30°/s | 0 | 0 | 4,101 / 371 |
| camera rising 2→8 m | 0 | 0 | 0 / 155 |

`low` and `high` at 30 fps also give 0 pops and 0 missed on every shot. Per frame on medium, 47–51 squares hold 71–77k blades, of which 27.5–32k are in view; the old tiles drew about 15.8k in view from 76k.

**Evenness** (luminance and the share of pixels the grass changes, per distance band, same view): mean luminance 104–133 in every band on all three qualities. On medium the grass covers 71–87 % from 6 to 40 m, 68 % at 40–48 m and 44 % at 48–58 m (combs), and 15 % at 58–70 m. The blades end raggedly at 26–31 / 37–44 / 45–53 m (`low` / `medium` / `high`, was 24–31 m on medium), the combs at about 50 / 70 / 85 m.

**Cost** (software WebGL, SwiftShader, 640×400; whole frame and grass alone = grass on minus off, medians of 6 × 8 frames; views: default, wide from 6 m up, and 12 m up):

| Quality, view, size | Whole frame, `main` → branch (ms) | Grass alone, `main` → branch (ms) |
| --- | --- | --- |
| `low`, default, 640×400 | 452 → 503 (+11 %) | 140 → 191 |
| `low`, wide | 419 → 475 (+13 %) | 82 → 141 |
| `low`, 12 m up | 404 → 478 (+18 %) | 95 → 165 |
| medium, default, 640×400 | 736 → 845 (+15 %) | 265 → 356 |
| medium, wide | 708 → 848 (+20 %) | 182 → 309 |
| medium, 12 m up | 675 → 755 (+12 %) | 198 → 269 |
| medium, default, 320×200 / 1280×800 | 624 → 702 (+13 %) / 1234 → 1297 (+5 %) | 230 → 306 / 405 → 478 |
| medium, wide, 320×200 / 1280×800 | 614 → 710 (+16 %) / 1042 → 1210 (+16 %) | 173 → 264 / 203 → 382 |

At the default view the increase is vertex work: the grass alone costs 73–91 ms more at every size from 320×200 to 1280×800, so at 1280×800 the whole frame is only 5 % slower. SwiftShader runs the vertex shader on the CPU and drops blades outside the view at the first test, so the old field paid little for the three quarters it did not show; the new one draws about twice as many blades in view. In the wide view the increase also grows with the size (91 → 179 ms), since blades now cover the 30–55 m band that was bare ground. Triangles submitted are about the same (medium +2 % at the default view and 2–5 % fewer in the others; `low` has 7–23 % more grass triangles), with 32–48 more draw calls, one per square; `placeGrass` takes about 0.01 ms a frame. GPU and phone frame times are still to measure (a GPU skips little of an off-screen instance, so it should gain less than SwiftShader shows); a cheaper blade for the 8 m cells (P5 in `render-perf.md`) would cut the vertex work further.

## Sources

Most pages could not be fetched from the research environment. These are marked "(search summary)": the claim is from a search engine's summary of the page, not from reading it.

- **Ghost of Tsushima**, "Procedural Grass in 'Ghost of Tsushima'", Eric Wohllaib, GDC 2021, [GDC Vault](https://gdcvault.com/play/1027214) (search summary; the talk is behind a login). Community breakdowns say:
  - blades come in a 15-vertex and a 7-vertex LOD;
  - near the switch the high LOD's vertices move onto the low one's shape, to limit popping;
  - far blades are twice as wide and half as many.

  Breakdowns: [hashnode write-up](https://hashnode.com/posts/grass-in-ghost-of-tsushima/6988d0e6fdb16120eae2f104), [LIRIS GDL slides 2025](https://projet.liris.cnrs.fr/origami/topics/gdl/gdl_talk_49/GDL26.03_2025.pdf) (search summaries). The slides list linear interpolation of geometry, and removing blades before the transition, as the two ways to hide the switch.
- **Unreal Engine** grass:
  - [`FGrassVariety` API](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/Landscape/FGrassVariety): a distance at which instances begin to fade out when the material uses `PerInstanceFadeAmount` (search summary).
  - [How do you fade foliage out when culling in the distance?](https://forums.unrealengine.com/t/how-do-you-fade-foliage-out-when-culling-in-the-distance/14364) (search summary). Developers there use that value to move the vertices below the ground, which gives "a growth-style fade", or to scale the instance down with world position offset. One notes that it can look like sinking on steep slopes.
  - [Dithered LOD transition on grass drops frame rate](https://forums.unrealengine.com/t/dithered-lod-transition-on-grass-drops-frame-rate/404938) (search summary).
- **Horizon Zero Dawn**:
  - [van Muijden, GPU-Based Procedural Placement, GDC 2017](https://www.guerrilla-games.com/media/News/Files/GDC2017_VanMuijden_GPUBasedProceduralPlacementInHorizonZeroDawn.pdf): placement that is deterministic and locally stable, with density turned into instances by dithering (search summary).
  - [Decima Engine: Visibility in Horizon Zero Dawn](https://www.slideshare.net/guerrillagames/decima-engine-visibility-in-horizon-zero-dawn): a GPU pass keeps an LOD fade state per object (search summary).
- **[GodotGrass](https://github.com/2Retr0/GodotGrass)** (fetched): a Ghost of Tsushima-style reimplementation, with fewer but wider blades far away.
- **Coverage-based fading:** [Wyman & McGuire, Hashed Alpha Testing, 2017](https://research.nvidia.com/sites/default/files/pubs/2017-02_Hashed-Alpha-Testing/Wyman2017Hashed.pdf) and [alpha to coverage](https://en.wikipedia.org/wiki/Alpha_to_coverage) (search summaries), for the dithered alternatives.
