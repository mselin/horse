# Research: look

Research report from 2026-11-30, made against `main` at ebd099e; file:line references are as of that commit. The ranked list across all four areas is [`docs/IMPROVEMENTS.md`](../IMPROVEMENTS.md). Scratch scripts and captures mentioned below lived in a session scratch directory, written `<scratch>` here, which is not kept; each is described well enough to be rewritten.

## Scope

Research how the horse's LOOK could be improved: coat and fur, mane/tail/facial hair, eyes, skin (muzzle, thin skin over veins), muscle and tendon definition, and skinning/deformation (volume loss at stifle and elbow under linear blend skinning). For each area: (1) describe what the project does now, with file:line evidence; (2) compare with current real-time techniques (games, film-to-realtime, papers) and with horse reference (coat colours, dapples, hair growth direction, wet/sweat, dust); (3) propose concrete improvements that fit this codebase (three.js r187 WebGL2, runs on phones at `low` quality, everything procedural). Rank each proposal by impact on realism (High/Medium/Low), effort (S = under a day, M = a few days, L = a week+), risk (perf on phones, regressions), and say where in the code it lands and how it could be verified (e.g. a capture comparison with the existing Playwright set-up on software GL). Cite sources with URLs; mark any source you only saw as a search summary (not fetched) as "(search summary)".

## Findings

A note on sources: in this session, WebFetch could not reach `users.cs.utah.edu`, `la.disneyresearch.com` or `en.wikipedia.org` (ENOTFOUND, outside the allowed network). Only github.com pages could be fetched. So every non-GitHub source below is marked "(search summary)". The three.js facts come from the local `node_modules/three` (version 0.187.0), which I read directly.

### Current state (code read; all paths are under `src/horse/` unless noted)

This section is the code as it was read at ebd099e. Two of its statements no longer hold (checked on 2026-12-26), and the status lines of the proposals further down say what was built since:

- The body has a depth material of its own (`createCoatDepthMaterial` in `coat.js`, set in `Horse.js`). It skins as the coat does and carries the jiggle. The muscles' swelling, the twitch, the nostrils' flare and the jaw are still not in the shadow pass.
- The coat has two hair lobes on top of its GGX lobe, a white R and a TRT tinted by the coat (`COAT_LIGHT` in `coat.js`; proposal 4).

**Mesh and attributes**
- The body is a Surface Nets bake of an SDF: a lofted trunk plus about 150 ellipsoids and round cones, joined with a polynomial smooth min (`sdf.js:12-20`).
- Cell size is 12 mm on `low`, 9 mm on medium and 7.5 mm on high (`src/main.js:40-42`). The head is meshed at about 0.36× the cell and stitched in (`bake.js:17-40`).
- At a 12 mm cell the body has 88,740 vertices (measured in `preview.html`).
- There are no UVs. Everything rides on per-vertex attributes: `mats` (coat/hoof/skin/points), `aoCurv`, `vein`, `tangent` (hair flow), `restPos`, and the top-4 skin weights (`Horse.js:72-85`).
- `low` quality also halves the hair (`hair: 0.5`), uses dpr 1 and a 2048 shadow map. The scene renders into a 4× MSAA half-float target (`src/main.js:40,77`).

**Coat** (`coat.js`; a MeshPhysicalMaterial patched in `onBeforeCompile`)
- **Colours.** There are seven genetics-named presets, each with body, dark, points, sheen, dapple, skin and hoof colours (`coat.js:19-27`).
  - The base colour mixes body and dark using a dorsal "topShade" term plus one fbm (`coat.js:217-219`).
  - The belly and inner legs are 10 % paler (`coat.js:221`).
- **Dapples.** One Worley F1 field at `rp*9` (cells of about 11 cm), with lighter centres and darker borders, masked to the trunk (`coat.js:121-131, 222-228`). Bay and chestnut get dapple 0.25 and 0.15; grey gets 1.0.
  - There is only one scale. Real grey dapples are largest on the barrel and quarters and get smaller, blending to solid colour, on the neck, legs and head. That size gradient is missing.
  - There are no reverse (dark-centre) dapples and no fading to white with age.
- **White markings.** Star, blaze (segment distance plus an fbm edge) and socks (column test plus a jagged top) are in place (`coat.js:137-142, 232-238`).
  - Skin under white is pink only where the `skin` material is (`coat.js:238`).
  - There is no pink skin under white hair on the coat area, and no pigment spots ("ermine") at the coronet.
- **Hair micro-detail.** Two procedural "shingle" strand layers (clumps at 6 mm, strands at 1.5 mm) are drawn triplanar in rest space along the baked flow tangent, and fade out by screen footprint (`coat.js:148-196, 240-262`).
  - They modulate albedo, occlusion, roughness, and a normal tilt along the strand cylinder (`coat.js:311-319`).
  - This is good, physically motivated work. It already does the "near" part of Yan-style fur reasonably well for a short coat.
- **Specular.** Roughness is 0.47, sheen 1.0 with sheenRoughness 0.38, and anisotropy 0.55 rotated 90 degrees so the highlight band runs across the hair (`coat.js:373-385`).
  - The sheen colour is the preset sheen × 0.55 (`coat.js:445-455`). Sheen and anisotropy are masked by AO, sweat and dirt (`coat.js:346-355`).
  - The rotation is correct. Per KHR_materials_anisotropy, the anisotropy direction is the direction the highlight stretches, and it uses αt = mix(α, 1, strength²) and αb = α.
  - There is one colourless specular lobe, with no second (TRT-like) coloured lobe.
  - Anisotropic GGX is symmetric under t → −t, so the highlight does not depend on whether you look with or against the lay of the coat.
- **Hair flow.** The tangent comes from per-primitive `hair` directions, smoothed over 6 iterations and projected onto the surface (`bake.js:82-83, 132-156`).
  - There is one forehead whorl (`bake.js:85-103`, `anatomy.js:702`).
  - There are no other whorls or partings: no flank/stifle "feather", crest parting, or chest and throat whorls.
- **Condition** is driven automatically (`src/main.js:473-493`).
  - Dust builds up with distance travelled. It uses a height mask, an fbm and a 70/m splatter on the lower legs and belly (`coat.js:269-277`).
  - Sweat builds with a sustained canter or gallop. Regional masks cover the neck, chest, girth, inner thigh and flank. Sweat darkens the coat ×0.66, sets roughness 0.2 and sets F90 to 1 (`coat.js:279-291, 306, 350, 369`).
  - Lather appears at high sweat (`coat.js:288-291`).
  - Missing: dried-sweat salt tide lines, gravity streaks, wet hair clumping into points (wet coat is only darker and glossier), and a mud-splash pattern driven by the gait.
- **AO and curvature.** SDF AO (6 samples) plus ground contact, and Laplacian curvature (`bake.js:161-189`). These are applied to albedo (`coat.js:293-298`) and to indirect light (`coat.js:357-371`).
- **Silhouette.** The coat edge is a hard polygon edge with no fins or shells, so the outline reads as rubber at mid-distance (`docs/screenshots/standing.jpg`, `gallop-side.jpg`, and my captures).
- **No body depth material.** The body has no `customDepthMaterial`. Only `Hair.js:435` sets one. So the vertex-shader jiggle (`coat.js:422-431`) and the nostril flare are not in the shadow pass. Any new vertex deformation below has to add one.

**Veins and thin skin** (already good)
- Veins are baked as Catmull-Rom curves snapped to the skin, with meander and taper (`bake.js:257-324`). There are ten named vessels (`anatomy.js:674-695`).
- They are drawn as a bell-profile normal bump, plus a ridged-noise network on the belly, inner legs and face. Both scale with exertion (`coat.js:320-343`, `src/main.js:486`).
- This is ahead of most real-time horses.

**Muzzle and skin**
- The muzzle is a `skin`/`points` material mix (`anatomy.js:556-564`), shaded as flat dark skin with roughness 0.42 (`coat.js:301-309`). Nostril flare is animated (`coat.js:56-68`).
- Missing: a subsurface or wrap term, sparse short hairs on the muzzle, mottling, a moist sheen at the nostril rim and lips, and wrinkle detail at the lip corners.
- In `view=muzzle`, the muzzle reads as a smooth, untextured dark gradient. The nostril shape is good.

**Muscle and tendon definition**
- Definition comes purely from the SDF sculpt. Named muscles are ellipsoids and round cones blended with smin k 0.06–0.12 (`anatomy.js:237-523`), so the separations are soft.
- Curvature only modulates albedo by ±30 % (`coat.js:297`).
- Tendons are round cones on the cannons (`anatomy.js:350-351, 461-462`).
- There is no dynamic bulge (MOTION-NOTES: "No muscle bulging under load"). The only soft tissue is an additive belly/flank/quarter jiggle (`coat.js:423-431`).

**Skinning**
- The body is a three.js `SkinnedMesh` with 41 bones (`Horse.js:49-64, 91-98`, `rig.js:196`), using plain linear blend skinning.
- I read the r187 chunks directly: `skinning_vertex` sums `boneMat * skinVertex * weight`, and `skinnormal_vertex` blends the matrices.
- Weights come from the sculpt primitives' bone bindings as `(1-(d-dmin)/wk)^2`, smoothed over 14 iterations (`bake.js:52-81, 328-382`).
  - The stifle ellipsoid is split 60/40 femur/tibia (`anatomy.js:301`).
  - The elbow is split 35/65 humerus/radius, with the olecranon on the radius (`anatomy.js:438-439`).
- There are no dual quaternions, no correctives and no delta mush.
- What the captures show (gallop, t = 2.0 and 2.12):
  - The leading foreleg's elbow pinches into a notch that is narrower than the forearm (`view=legs`, t 2.12).
  - The near hind's stifle-to-gaskin bend reads as a bent tube with a flat crease at the flank fold (`view=rq34` and `view=side`, t 2.12).
  - The loss is moderate rather than grotesque, but it is the first thing that reads "CG" in motion.

**Mane and tail** (`Hair.js`)
- Verlet guides run on the CPU (mane 12 points, forelock 10, tail 20). They are uploaded as a float texture and expanded on the GPU into camera-facing ribbons.
- There are about 20 k strands at density 1 and about 10 k on `low` (`Hair.js:445-448`).
- Strands have a minimum pixel width, with coverage feeding alpha-to-coverage (`Hair.js:329-336, 616`).
- Shading is a custom `RE_Direct_Hair` with R, TRT and TT lobes (`Hair.js:637-660`), with root and interior darkening and tip lightening (`Hair.js:687-691`).
- A shadow-casting depth material expands toward the sun (`Hair.js:435, 750`).
- Missing:
  - self-shadowing inside the mane and tail (there is only a fixed root-darkening ramp; since `hair-self-shadow` a strand loses the sun by the hair before it, see proposal 6)
  - colour variation along the strand beyond the 8 % tip lightening
  - flyaways
  - coat hair at the edge of the mane
- On screen the mane reads as a thin brush at the gallop (`gallop-side.jpg`).

**Facial hair** (`FacialHairs.js`)
- Eyelashes (56 upper and 18 lower per eye), 7 supraorbital tactile hairs per eye, up to 110 muzzle whiskers, and 90 ear-tuft hairs per ear.
- All are `THREE.LineSegments` with `LineBasicMaterial` (`FacialHairs.js:158-209`): unlit, 1 px wide at any distance, untapered, and faded out with camera distance (`FacialHairs.js:212-217`). The ear hair is pale `#b9a48c` (`FacialHairs.js:182`).
- In `view=muzzle` and `view=eyeclose`, the whiskers and lashes read as uniform black pen lines.

**Eyes** (`Eyes.js`)
- The eyeball is a sphere with a canvas iris: radial fibres, a limbal ring, a horizontal pupil and corpora nigra (`Eyes.js:41-42, 221-291`).
- The cornea is an additive black clearcoat cap (`Eyes.js:45-56`). It gives reflections only: no refraction, no iris parallax, and no wet meniscus or tear line at the lid margin.
- The lid shell uses coat/skin vertex colours (`Eyes.js:57-58`). There is a caruncle and third eyelid (`Eyes.js:60-61, 88-93`), plus blink and droop (`Eyes.js:162-176`).
- In `view=eyeclose`:
  - The iris has a big specular highlight but reads flat.
  - The lid margin is reddish. On a horse without white face markings the lid margin is normally dark, pigmented skin.

### Already good (keep)

- **Veins over thin skin** that rise with exertion, baked from named vessels. Few real-time horses have this.
- **The coat's hair micro-detail.** At mid-distance (`view=legs`, `view=hindlegs`) it reads as a short coat: footprint-faded, flow-aligned, and feeding normal, roughness and AO.
- **Auto-driven condition:** dust, sweat and lather tied to the gait history.
- **Mane and tail lighting.** Marschner-style R/TT/TRT lobes on alpha-to-coverage ribbons with shadow casting. This is the right architecture; only volume and self-shadowing are missing.
- **Eye anatomy.** Horizontal pupil, corpora nigra, third eyelid, blink and droop are all there.
- **Nostril flare and soft-tissue jiggle.**
- **White socks.** They look fluffy and right (`view=hindlegs`).

### Proposals (ranked)

Ranking is impact on realism first, then cost. "Phone" means `low` quality: a 12 mm cell, about 89 k vertices and dpr 1.

| # | Proposal | Impact | Effort | Risk |
|---|---|---|---|---|
| 1 | Optimized-centres-of-rotation (CoR) skinning | High | M | Low–Med |
| 2 | Sharper muscle and tendon shading from a "sharp SDF" normal bake, plus load tension | Med–High | S–M | Low |
| 3 | Close-range coat strands: break the tile/wood-grain look | Medium | S | Low |
| 4 | Lay-aware coat specular (shifted R lobe and a coloured TRT lobe) | Medium | S | Low |
| 5 | Facial hairs as lit, tapered, coverage-faded strands | Medium | S–M | Low |
| 6 | Mane and tail self-shadowing (analytic first, then an opacity map) | Med–High | S then M | Low / Med |
| 7 | Eye: iris parallax and refraction, wet lid line, pigmented margin | Medium | S–M | Low |
| 8 | Muzzle skin: wrap diffuse, fine hairs, moist rim, mottling | Medium | S | Low |
| 9 | Silhouette fuzz (a "fin-lite" shell pass) | Med–High | M | Med (phones) |
| 10 | SDF-projected pose correctives and muscle bulge | High | L | Med |
| 11 | Mane and tail volume, flyaways, colour along the strand | Medium | S | Low |
| 12 | Coat colour: region-scaled dapples, grey ageing, sooty and pangaré | Low–Med | S | Low |
| 13 | More whorls and partings, and optional quarter marks | Low–Med | S | Low |
| 14 | Sweat: clumping, streaks, dried salt lines, foam where skin rubs | Low–Med | S | Low |

#### 1. Optimized-centres-of-rotation (CoR) skinning (High / M / risk Low–Med)

**Status: done in `cor-skinning`.** The bake (`centresOfRotation` in `bake.js`, after the top-4 weights) takes p\* as the paper's similarity-weighted mean of the surface, with vertex areas in place of triangles (σ = 0.1). For speed, vertices are first clustered by their weights in steps of 1/40, and clusters are merged per bone pair by their weights on that pair. This takes 0.9 s (`low`) to 2.1 s (`high`) of the bake. 66,616 of 88,740 vertices (`low`) get a centre away from themselves. The file stores p\* as an 8-bit offset from the vertex (format 2, +0.09 to +0.16 MiB; error 1.8 mm, which moves the skin by at most 0.29 × that at a 90° bend). At run time `src/horse/cor.js` replaces three's `skinbase`, `skinnormal` and `skinning` chunks, with the coat's jiggle kept after it. The bone quaternions come from the CPU (`BoneRotations`, 41 × vec4 `uBoneQ`, updated in `onBeforeRender` and `onBeforeShadow`), because a branch-free matrix-to-quaternion in the shader loses its sign near a half turn. The body has a `customDepthMaterial` with the same skinning, and the mane and tail roots (`Hair.skinRoots`) are skinned the same way on the CPU. `?lbs` (main page and preview) switches back to plain linear blend skinning for A/B in one page.

Measured as the posed/rest distance between vertices shared by a parent and child bone and the joint (median; vertices under 0.85), at `gallop&t=2.0` and `2.12`, LBS → CoR:
- carpus, 79° bend: 0.885 → 0.994 (37 % → 0 %)
- elbow, 56°: 0.942 → 0.990 (15 % → 5.5 %)
- fore pastern, 55°: 0.923 → 0.965
- hind fetlock, 69°: 0.879 → 0.943 (25 % → 0 %)
- hip, 59°: 0.906 → 1.007
- poll, 58–64°: 0.92–0.94 → 0.97–0.98
- ear base, 54°: 0.852 → 1.024 (49 % → 11 %)

In the captures (`legs`, `hindlegs`, `rq34`, close-ups on each joint, LBS and CoR from one page), the carpus is round where LBS pinched it, the elbow crease is smaller and the hind fetlock fuller; the shadows follow the skin, the mane roots stay on the crest, and the whole-body views are otherwise unchanged. At the elbow the lowest 5 % read 0.72 with LBS and 0.84 with CoR. On a radius bent only 2° they read 0.5–0.65 with either skinning, so part of that tail is the measure (vertices very close to the joint), not the skinning. Frame time on a phone is unmeasured; the cost is a 4-quaternion blend per vertex and a 41-vec4 upload per draw.

**What.** Replace LBS with the skinning of Le & Hodgins (2016).
- Each vertex gets a precomputed centre of rotation p\*.
- At run time: v' = q(v − p\*) + LBS(p\*), where q is the normalised, sign-aligned blend of the bone rotation quaternions.
- This keeps LBS's behaviour where there is no twist or bend, but does not collapse at the elbow or stifle. It also avoids the joint bulging that dual quaternion skinning (DQS) shows (Kavan et al. 2007/2008).
- Per vertex it costs one 4-quaternion blend more than LBS, which is cheap on phones.

**Where in the code.**
- `bake.js` (after the weights, L328-382): compute p\* per vertex.
  - The paper's p\* is a similarity-weighted average of triangle centroids, which is O(V·T) if done naively. Instead, cluster the vertices by top-2 bones and quantised weight (for example steps of 0.05) and compute one p\* per cluster.
  - Only vertices with max weight < 0.98 need it; for the rest, p\* is irrelevant.
- Add a `cor` vec3 attribute in `Horse.js:72-85`.
- Upload one quaternion per bone per frame: 41 vec4, as a uniform array or a 41×1 DataTexture.
- In `coat.js` `onBeforeCompile` (L415-431), replace `#include <skinning_vertex>` and `<skinnormal_vertex>`, keeping the jiggle after it.
- Add a body `customDepthMaterial` with the same chunk; today the shadow pass uses plain LBS.
- Bump `cache.js:16` `v: 6` because the bake output changes.

**Fallback.** Plain DQS (S–M) is well documented and already done in three.js by others. It bulges at large flexion, which the horse's stifle and hock reach at the gallop. A DQS/LBS blend per vertex is a middle ground.

**Verify.**
- (a) Before and after captures with the scratch Playwright script on software GL (see Verification): `view=legs|hindlegs|rq34|side` at `gait=gallop&t=2.0` and `t=2.12` with `nohair`. Look at the elbow notch and the stifle crease.
- (b) A number. In `page.evaluate`, use `SkinnedMesh.applyBoneTransform` (present in r187) for vertices whose top-2 weights straddle femur/tibia or humerus/radius (0.2–0.8). Compare their distance to the bone axis between rest and pose. The ratio should rise from below 1 toward 1.
- (c) Run `npm run test:smoke`, and compare frame time with the perf overlay on a phone.

**Sources.**
- Le & Hodgins 2016, https://la.disneyresearch.com/publication/skinning-with-optimized-cors/ (search summary). Fetch failed: host not allowed.
- Kavan et al. DQS, https://users.cs.utah.edu/~ladislav/kavan07skinning/kavan07skinning.pdf and https://users.cs.utah.edu/~ladislav/kavan08geometric/kavan08geometric.pdf (search summary).
- three.js forum DQS thread, https://discourse.threejs.org/t/having-a-hard-time-figuring-out-tsl-for-webgpu-support-dqs-implementation/84845 (search summary).
- r187 `skinning_vertex.glsl.js` and `skinnormal_vertex.glsl.js`, read locally.

#### 2. Sharper muscle and tendon shading from a "sharp SDF" normal bake, plus load tension (Med–High / S–M / Low)

**Status: done in `sdf-normals`.** `sharpNormals` in `bake.js` (after the AO and curvature) copies the field with the blend k × 0.35 on the muscle nodes (`SHARP_NODES`: the back, quarters, thigh, gaskin, shoulder, arm, forearm, chest and neck muscles). The copy shares the whole-body acceleration grid, which is safe because a smaller k only raises the field (worst difference against a full evaluation 1.3e-5 m). Vertices whose cell lists none of those nodes are skipped (47,990 of 88,740 on `low` are not). Each vertex stores the difference of the two unit gradients in its hair frame (T, B = N × T) and the groove, smoothed twice over the mesh. Tilt median 0.007, p99 0.36, max 0.78; groove p90 16 mm, max 34 mm, between the hamstrings at the midline. The file keeps both at 8 bits (format 3, +0.06 / +0.10 / +0.14 MiB on low / medium / high; 10 bits cost 0.13 MiB more on high for no visible gain). The bake takes 1.1 s more on `low` (single bake in Node: medium 10.7 → 11.7 s, high 12.7 → 14.2 s), at build time or when the file cannot be fetched. Unlike the plan, the tilt is applied in the vertex shader before skinning (`NORMAL_BULGE` in `coat.js`), not in `NORMAL_MAIN`: per-vertex is what the bake has anyway, and tilting there keeps the hair tangent square to the shading normal. There is no separate `uTension`: `Locomotion.muscle` grows to 20 values, and the last four (`uMuscle[4]`) are each leg's load, `sin²(πs)` in stance when moving, 0.4 a leg at a stand (less on a cocked hind) and none while an action lifts the leg, eased like the groups. A vertex's tension is its muscle group's activation or its limb's load, whichever is higher (fore from x 0.1–0.3 m below the withers, hind behind x −0.45 to −0.25 m). The normal leans 0.55 of the way toward the sharp normal, up to all of it under full tension, and the groove takes up to 15–30 % off the baked AO (`smoothstep(4 mm, 30 mm)`). Captures against `main` (`side`, `q34`, `hindlegs` and a shoulder close-up, standing and at a gallop t 2.0, same random seed): the horse's pixel mask is identical in all 8, nothing outside it changes, and the mean difference inside is 0.6–4.6 of 255 (p99 11–37). The edges of the triceps, the point of the shoulder, the forearm, the stifle and the gaskin read more clearly.

**What.** This is the procedural equivalent of baking a high-poly normal map onto a low-poly mesh.
- Keep the meshed geometry from the smooth SDF, so silhouettes and skinning are unchanged.
- At each vertex, evaluate the SDF gradient a second time with the muscle-to-muscle smin k scaled down (for example ×0.35). This gives a "sharp" normal and a groove depth (sharp minus smooth distance).
- In the fragment shader, tilt the shading normal toward the sharp normal and feed the groove into occlusion.
- Fit horses show their muscling through low fat at the forearm, chest, shoulder, loin, stifle and gaskin. That definition is exactly what reads as "athletic" at a distance, and today it is soft.
- Add a per-leg `uTension` (0..1) from the stance or load phase in `Locomotion.js`. It raises the normal tilt and groove contrast on that limb's muscles: triceps, the forearm extensors, the gluteal/biceps femoris line, and the gaskin. This makes definition flicker with the gait, as in real slow-motion footage.

**Where in the code.**
- `bake.js` after meshing (around L161-189, next to curvature): a second SDF evaluation with `k*0.35` for primitives tagged `muscle` in `anatomy.js`.
- Store the result as 2 floats (the tilt in the existing `tangent`/bitangent frame) plus the groove, packed into a new vec3 or into the spare channels of `aoCurv`.
- Apply it in `coat.js` `NORMAL_MAIN` (L311-319) and the AO (L293-298). Bump the cache version.

**Verify.**
- Before and after captures: `view=side|q34|hindlegs` standing and at a gallop (t 2.0).
- The silhouette must be pixel-identical; only the interior shading changes. Diff the alpha or edge masks of the two captures.
- Report the bake time from the status text: `low` currently bakes in the worker, and this adds roughly 4 SDF evaluations per vertex for the gradient.

**Sources.**
- Muscling assessment in conformation, https://extension.umn.edu/horse-care-and-management/conformation-horse (search summary).
- https://horsenetwork.com/2016/06/on-the-muscle/ (search summary).
- Horse muscle reference, https://open.lib.umn.edu/largeanimalanatomy/chapter/thoracic-limb-forelimb/ (search summary).

#### 3. Close-range coat strands: break the tile/wood-grain look (Medium / S / Low)

**Status: done in `look-shaders`.** Each strand has its own length (0.75–1.25×, kept below the neighbourhood the cell search covers), width (0.75–1.25×) and a turn of up to about 10° off the flow. The gaps between strands now mostly take light away (`gGapOcc`, more when the light grazes) and only a little colour; each strand varies a little in colour, gloss and highlight, with paler tips. A finest octave fades in below about 0.3 mm a pixel. Cell origins were not jittered: the varied lengths and turns already break the rows. Mean pixel difference against `main`: eyeclose 5–9.5, hindlegs 0.8–0.9 (out of 255). In the eyeclose captures the wood-grain rows are gone and the coat has a satin sheen. A dolly-in from 3 m to 0.12 m (14 steps on the eye, the hind legs and the muzzle) shows no switch: the coat goes from smooth to fine grain to separate strands, and the whiskers thin out evenly and are gone by about 1.8 m. Frame time in software WebGL is about 8–9 % higher (eyeclose 1,328 → 1,452 ms, q34 2,220 → 2,401 ms; relative only). Left as found: below about 0.2 m a few pale, chip-like glints show where the strands meet the surface at a grazing angle; `main` has them too.

**What.** In `view=eyeclose` and `view=hindlegs` the strand layer reads as parallel bark or wood-grain streaks and faint tiles.
- The cause is the regular cell grid along the flow, constant strand length and width, and albedo contrast carrying the effect.
- A real short coat seen from 20–50 cm is mostly specular streaks and fine shadowing, not albedo stripes.

**Changes.**
- Jitter cell origins per row with a hash.
- Vary length (0.6–1.4×) and width per strand, and rotate each strand ±10° about the flow.
- Lower the albedo contrast and move it into normal, roughness and occlusion.
- Add a third, finer octave only when the footprint is below about 0.3 mm.

**Where in the code.** `coat.js:148-196` (strand fields) and `coat.js:240-262` (fades and mixing).

**Verify.**
- Captures `view=eyeclose|hindlegs|muzzle` and `view=side`. Mid-distance must stay unchanged, because the fade thresholds are untouched.
- A dolly-in sequence (3 captures at increasing distance) to check that nothing pops at the octave switch.

**Sources.**
- Yan et al. fur (already in RESOURCES §5; not repeated).
- The general point that a short coat reads through specular breakup comes from the fur-reflectance papers cited there.

#### 4. Lay-aware coat specular: shifted R lobe and a coloured TRT lobe (Medium / S / Low)

**Status: done in `look-shaders`.** `RE_Direct_Coat` (coat.js `COAT_LIGHT`) replaces `RE_Direct`. It calls three's `RE_Direct_Physical` with the GGX specular cut by 45 % on hair, then adds Kajiya-Kay R (`pow(1−h², 16)`, white, shifted toward the root) and TRT (`pow(1−h², 6)`, tinted by the coat, shifted the other way). Both lobes sit on the flow tangent lifted about 15° off the skin. The lobes are broad because the hairs of a short coat scatter about ±15° around the flow: an exponent of 50 put a white spot where the flow turns on the point of the shoulder. The baked flow coherence (bake.js, stored in `tangent.w`, whose sign is all three reads) fades the lobes and the anisotropy at whorls. The testable claim holds: `q34` against `q34` with the lay flipped differs by a mean of 0.15 (0.05 on `main`, which is render noise), along the back, quarters and neck. Front- and back-lit pairs (the `back` capture variant) were reviewed on chestnut, bay and grey and needed no retune. Sheen is kept for the fuzz.

**What.** Today the coat has a single anisotropic GGX lobe. It is symmetric under flipping the hair tangent, so the coat cannot look different with or against the lay. Real horses do look different, which is also why grooming patterns show.

**Changes.**
- Add a small Marschner/Karis-style term in a `RE_Direct` hook, using the flow tangent (which already exists as an attribute).
  - The R lobe is shifted toward the root by the cuticle tilt. The TRT lobe is shifted the other way, broader, and tinted by the base colour.
  - The Unreal excerpt uses R −2·shift, TT +shift, TRT +4·shift. Frostbite uses −α, α/2 and 3α/2 instead. Pick by eye.
- Reuse the lobe code already in `Hair.js:637-660`.
- Keep three's sheen for the fuzz and lower the GGX anisotropy weight so the total energy stays the same.

**Where in the code.** In `coat.js`, a `#include <lights_fragment_begin>` or `RE_Direct` override next to the existing sheen and anisotropy masks (L346-355), and the material defaults (L373-385).

**Verify.**
- A testable claim: render `view=q34` twice, the second time with the tangent sign flipped by a debug uniform. Today the two captures are identical. After the change they must differ along the back and quarters.
- Also make sun-azimuth pairs (front-lit and back-lit) and compare with reference photos of a chestnut in sun.

**Sources.**
- Karis 2016, https://blog.selfshadow.com/publications/s2016-shading-course/karis/s2016_pbs_epic_hair.pdf (search summary).
- Unreal shift multipliers via a secondary blog quoting the source, https://www.cnblogs.com/Heskey0/p/16539845.html (search summary, unverified).
- Frostbite 2019, https://www.advances.realtimerendering.com/s2019/hair_presentation_final.pdf (search summary).
- Marschner 2003, https://w1.graphics.cornell.edu/pubs/2003/MJC+03.pdf (search summary).
- Anisotropy definition, https://github.com/KhronosGroup/glTF/tree/main/extensions/2.0/Khronos/KHR_materials_anisotropy (fetched).

#### 5. Facial hairs as lit, tapered, coverage-faded strands (Medium / S–M / Low)

**Status: done in `look-shaders`, a variant of option (a).** The hairs stay `LineSegments` but use a `MeshStandardMaterial` with `onBeforeCompile` (`strandMaterial` in `FacialHairs.js`): a Kajiya-Kay `RE_Direct_Strand` on the segment tangent, lit by the scene's lights and shadows, with a dark root grading to a paler tip. Each line's alpha is the share of the pixel the hair covers: root width (lashes 0.16–0.24 mm, lower lashes 0.1–0.15, supraorbital 0.25–0.35, whiskers 0.26–0.38, ear locks 0.2–0.35) narrowing to 40 % at the tip, over the pixel size from the viewport height (`onBeforeRender`). So the hairs taper and thin out with distance; the distance fade is gone, and a hair group is skipped only once its thickest hair covers under 3 % of a pixel. Whiskers in the blaze take the blaze white, through the same `uBlaze` uniform as the coat. In the captures the whiskers no longer read as pen strokes, the lashes are soft, and the ear tufts are a pale fuzz instead of white scratches.

**What.** Swap the unlit `LineBasicMaterial` for a small custom shader. There are only about 450 hairs, so cost is negligible.

**Changes.**
- Option (a), for S: keep `LineSegments`, but add per-vertex colour and alpha so each hair tapers (root opaque, tip about 0.2). Add per-hair colour variation:
  - Whiskers: a dark root grading to a lighter or greyer tip.
  - Whiskers on a grey or white muzzle: pale.
  - Ear tufts: pale, as now.
  Add a Kajiya-Kay highlight using the segment tangent.
- Option (b), for M: expand the hairs to camera-facing ribbons with the min-pixel-width and coverage logic from `Hair.js:329-336`, and reuse `RE_Direct_Hair`.
  - Lashes get a thicker root (about 0.15 mm) and some curl. Supraorbital hairs get a slight curve instead of straight lines.
- Either way, replace the distance fade (`FacialHairs.js:212-217`) with coverage. Hairs fade because they get thinner than a pixel, not because of a fixed distance.

**Where in the code.** `FacialHairs.js:32-40` (`hairLine`, adding a per-vertex taper parameter) and the materials at `FacialHairs.js:158-209`.

**Verify.** Captures `view=eyeclose|muzzle|muzzleside|ear`, before and after. Whiskers should stop reading as pen strokes.

**Sources.**
- Kajiya-Kay and Marschner via Karis 2016 (above).
- Lit line rendering, https://martindevans.github.io/EphemerisNotes/ImplementationDetails/Rendering/LineGridRendering (search summary).

#### 6. Mane and tail self-shadowing: analytic first, then an opacity map (Med–High / S then M / Low then Med)

This overlaps with research-render-perf's shadow scope. Only the look side is given here.

**What.** Today only a fixed root-darkening ramp (`Hair.js:687-691`) stands in for light lost inside the lock. That is why the mane and tail read as a flat brush.

**Step S: analytic depth-in-lock.**
- Each strand is generated at an offset from its guide (the clump spread).
- Project that offset on the sun direction to get the hair thickness the light crosses.
- Multiply direct R and TRT by exp(−σ·depth). TT is attenuated less, giving a back-lit glow at the rim.

**Step M: deep opacity map** (Yuksel & Keyser 2008).
- Render a hair-only depth from the sun into a small RGBA target. Store three opacity layers at fixed offsets behind the first hair depth.
- Sample it in `RE_Direct_Hair`.
- This needs its own target: in r187 the PCF shadow map is bound as a `sampler2DShadow`, so raw depth cannot be read from it.

**Step S as built** (2026-12-30, `hair-self-shadow`; all of it in `src/horse/Hair.js`).
- **Within a lock**, as proposed. `hairPoint` takes the strand's offset from its blended guide along the direction the sunlight travels, adds the lock's radius there, and multiplies by `LOCK_DENSITY`, 28 /m. At the root the far side of a lock of the mane (radius 12 mm) keeps 0.51 of the sun and of the tail (20 mm) 0.33.
- **Through the tail as a whole**, which the proposal did not have. The lock term alone left the tail flat: the tail is 0.16–0.32 m through (measured in the page) and its locks are 4 cm. `GuideGroup.bundleDepth` takes the tail for a tube whose density falls off from its centre line as a bell curve, with a centre and a variance at 8 stations along the axis from the mean root to the mean tip, and gives each guide point the density summed along the ray toward the sun (a closed form, with tanh for the error function). `Hair.light` writes it, times `BUNDLE_DENSITY`, 12 /m, into the fourth number of the point's texel in the guide texture, which was free, and the strand blends it from its two guides. The mane and the forelock are sheets of locks, not bundles, and keep 0 there.
- **What the tail keeps of the sun**, standing, at its 920 guide points, with the sun in front (azimuth 20°, 35° up), at the side (90°, 30°) and behind (160°, 22°): the darkest point 0.03, 0.06 and 0.10, the median 0.44, 0.52 and 0.47, the mean 0.46, 0.50 and 0.51, the brightest 0.95 to 0.96. With the light straight across, the centre line keeps 0.44 at the dock and 0.25 where the tail is widest.
- **The light.** `exp(-depth)` reaches the fragment shader in `vHairLock.y` (the varying that carried how far out in its lock a strand lies is a `vec2` now), and `RE_Direct_Hair` multiplies the sun's light by it: the diffuse term and all three lobes. The light of the sky is not touched. TT is attenuated in full, not less as proposed: inside three's `RE_Direct` the only sun colour at hand already carries the body's shadow, and a tail behind the horse has to stay dark. So there is no rim glow yet, and with the sun behind the horse the frames before and after are nearly alike. That is step M's.
- **Steady.** A tube of discs with an edge was tried first: a point crossing the edge, and the radius moving with the points, made the depth of a point jump by up to 0.36 m at the trot and 1.48 m at the gallop from one frame to the next (60 Hz, 600 frames from the start of the page, the tail's first swing included). The bell-curve tube by the same measure: 0.10 m and 0.44 m. Once the gait has settled (after 1.5 s) the share of the sun a point keeps changes by at most 0.004 standing, 0.018 at the trot and 0.036 at the gallop from one frame to the next.
- **Cost.** `bundleDepth` takes 0.05–0.07 ms a frame (Chromium in the build container), the page's script grew by 0.8 kB gzip (245.1 to 245.9 kB), and the programs still fit 8 varying rows (the smoke test's fourth pass).
- **Seen** (the real scene on the dev server, `?quality=high&nodemo&still&freeze&flies=0&nohairlod`, three views under the three suns, before and after): with the sun in front or at the side the tail has a lit side and a dark side and reads as a rounded bundle with streaks of locks, where it was one even, saturated shape; side-lit, the mane's locks have a lit edge and a dark one and show as stripes; front-lit, the mane hardly changes. The tail is darker than it was: about half its direct light on average, and nothing was given back. Both densities are set by eye and are the owner's to judge.

**Where in the code.** For step M: `RE_Direct_Hair` and a pre-pass next to the shadow render in `src/main.js`.

**Verify.** `view=side|q34` with the sun behind the horse, with and without hair. The interior of the mane should darken and the rim should glow. Also check the phone frame time: step M adds one small draw (for example 512²) of about 10 k strands.

**Sources.**
- Yuksel & Keyser, https://www.cemyuksel.com/research/deepopacity/deepopacitymaps.pdf (search summary).
- Frostbite 2019 (above, search summary).
- Karis 2016 (above, search summary).

#### 7. Eye: iris parallax and refraction, wet lid line, pigmented margin (Medium / S–M / Low)

**What.**
- In the eyeball material, offset the iris lookup by the view direction refracted at the cornea: `refract(-V, N, 1.0/1.376)` scaled by an iris depth (anterior chamber depth) inside the limbus. Real-time eye shaders, including UE's eye model and Jimenez's, use the same idea.
- Make the highlight smaller and sharper (lower cornea roughness, or a smaller clearcoat cap) so the iris is not washed out.
- Add a thin tear meniscus along the lower lid: a narrow ribbon or tube along the lid edge with roughness about 0.05 and a strong specular.
- Colour the lid margin dark (pigmented skin), and pink only under a white face marking.

**Where in the code.** `Eyes.js:36-62` (eyeball material `onBeforeCompile`, cornea cap, lid material); lid vertex colours in `makeLidGeometry`.

**Verify.** `view=eyeclose` at three camera yaws (a small preview tweak, or `window.__step`). The pupil and corpora nigra must shift against the limbus between captures. The highlight area in pixels should drop.

**Sources.**
- Jimenez, "Next-Generation Character Rendering", https://www.scribd.com/document/438787655/Next-Gen-Character-Rendering (search summary).
- UE shading models, https://dev.epicgames.com/documentation/en-us/unreal-engine/shading-models-in-unreal-engine (search summary).
- Animal Logic eye refraction, https://animallogic.com/wp-content/uploads/2024/08/Eye_Refraction_Siggraph_Submission_.pdf (search summary).
- Horse eye structure, https://www.merckvetmanual.com/horse-owners/eye-disorders-of-horses/eye-structure-and-function-in-horses (search summary).

#### 8. Muzzle skin: wrap diffuse, fine hairs, moist rim, mottling (Medium / S / Low)

**Status: (a)–(c) done in `look-shaders`; (d) mottling not done.** Bare skin gets a wrapped diffuse, wider in red, only round the terminator (by the baked curvature), so the muzzle does not go pale all over. Sparse short hairs cover the skin, at about 10 % cover once they are below a pixel. The nostril rims and openings and the lip line are moist: roughness 0.2 and a little F90, from the nostril ellipse and the mouth line in the head frame. Mean pixel difference against `main`: muzzle 2.5–3.9, muzzleside 2–2.8. Checked on chestnut, dapple grey and bay with a blaze.

**What.**
- (a) A cheap pre-integrated or wrap diffuse on `skin` with a warm scatter tint, driven by the baked curvature already in `aoCurv` (Penner 2011). It matters most on pink skin under a blaze or snip, and is subtle on black skin.
- (b) Sparse, short, dark hairs over the muzzle. Reuse the strand field at about a quarter of the density with a skin-coloured base, instead of bare skin.
- (c) Moisture: roughness about 0.2 and a little F90 near the nostril rim and along the lip line, using the distance to the existing nostril and mouth anatomy.
- (d) An optional mottling preset for greys and Appaloosas, and for pink skin under white markings that reach the muzzle.

**Where in the code.** `coat.js:301-309` (`ROUGH_MAIN`), the skin branch of the colour code around L232-238, and the skin weight from `anatomy.js:556-564`.

**Verify.** Captures `view=muzzle|muzzleside|muzzlefront` for `coat=chestnut`, `grey` and a blaze preset.

**Sources.**
- Penner 2011, https://www.slideshare.net/slideshow/penner-preintegrated-skin-rendering-siggraph-2011-advances-in-realtime-rendering-course/13966747 (search summary).
- https://simonstechblog.blogspot.com/2015/02/pre-integrated-skin-shading.html (search summary).
- Appaloosa skin, https://vectree.io/pdf/c/appaloosa-dermatological-characteristics (search summary).

#### 9. Silhouette fuzz, a "fin-lite" shell pass (Med–High / M / risk Med on phones)

**What.** The rubbery outline is the biggest mid-distance tell. Draw the body a second time:
- Push the vertices out about 2 mm along the normal.
- In the fragment shader, keep only grazing angles (|N·V| below about 0.35).
- Output strand coverage from the same flow-aligned strand field (`coat.js:148-196`) into alpha-to-coverage. MSAA is already 4× (`src/main.js:77`).
- This gives a fur edge like a fin without fin geometry.
- On phones, either skip it (use it on medium and up) or use a cheaper rim-only lighten/soften of the outer pixels in the main pass.

**Where in the code.** A second `Mesh` sharing the geometry and skeleton in `Horse.js:91-98`, with a material cloned from the coat's `onBeforeCompile` plus a `#define FUZZ_SHELL`. Gate it in the QUALITY table at `src/main.js:39-42`.

**Verify.**
- Captures `view=side|q34|back` with crops of the outline: back, rump and belly against the sky.
- Frame time on a phone and on desktop with the perf overlay. It costs a second skinned vertex pass of about 89 k vertices and adds overdraw on body pixels, which is cheap with early discard.
- Coordinate with research-render-perf (AA and hair aliasing).

**Sources.**
- Lengyel shells and fins (already in RESOURCES §6).
- NVIDIA "Fur (using Shells and Fins)", https://developer.download.nvidia.com/SDK/10.5/direct3d/Source/Fur/doc/FurShellsAndFins.pdf (search summary).
- On overdraw cost in games, https://forums.unrealengine.com/t/fur-shader/5738 (search summary).

#### 10. SDF-projected pose correctives and muscle bulge (High / L / Med)

**What.** This uses the fact that the horse is an SDF.

**At bake time:**
- For each driver joint (stifle, hock, elbow, carpus, shoulder, hip and poll), pose the rig at 1–2 key angles.
- Pose the SDF primitives rigidly with their bound bones; that gives the "true" posed surface.
- Skin the mesh with LBS (or CoR) and project each affected vertex onto the posed SDF's zero set with 2–3 Newton steps along the gradient. This is in the spirit of implicit skinning (Vaillant et al. 2013).
- Store the difference in rest space. This is a pose-space corrective (Lewis et al. 2000) with no artist in the loop.

**Muscle bulge:** the same pass, with selected muscle primitives (triceps, gluteals, gaskin) scaled by a contraction value.

**At run time:** add the weighted deltas in a `begin_vertex` hook before skinning. The weights are driven by joint angle and by `uTension` (from #2).

**Cost.** One vec4 (xyz plus a driver id) per vertex, about 1.4 MB. A second vec4 covers the overlap regions.

**Risks.**
- Bake time on phones: about 2 × 7 poses × several SDF evaluations per affected vertex. Only about 25 % of vertices are near a driver joint.
- The cache size grows.
- It must also be applied in the body depth material.

This is the "film-to-realtime" route that tools like Ziva RT take (with ML-trained correctives). Do #1 first: it fixes most of the volume loss, and #10 then adds anatomy (bulge, skin sliding) on top.

**Where in the code.** `bake.js` (new pass after the weights, L328-382), `horse.worker.js`, the `Horse.js:72-98` attributes, `coat.js:415-431`, joint-angle uniforms from `Locomotion.js`, and `cache.js:16`.

**Verify.** The same captures and axis-distance ratio as #1. Add a rest-pose identity check: the deltas must be zero at rest, so `view=side` standing is pixel-identical.

**Sources.**
- Lewis et al. 2000 PSD, https://www.scribblethink.org/Work/PSD/PSD.pdf (search summary).
- Vaillant et al. 2013 implicit skinning, https://imagine.inrialpes.fr/people/Damien.Rohmer/documents/publications/13_siggraph_implicit_skinning/13_siggraph_implicit_skinning.html (search summary).
- Direct Delta Mush (Le & Lewis 2019), https://www.ea.com/seed/news/siggraph2019-direct-delta-mush (search summary). This is an alternative smoothing-based fix, but it needs per-vertex 4×4 precompute per bone and is heavier on phones.
- Ziva and ML deformation, https://blog.unity.com/games/simulate-stylized-characters-with-ziva-vfx-and-machine-learning (search summary).

#### 11. Mane and tail volume, flyaways, colour along the strand (Medium / S / Low)

**What.**
- Widen the clump spread and the root zone so the mane has thickness. A horse's mane usually falls to one side.
- Give the tail a fanning "skirt" below the dock.
- Make 2–3 % of strands flyaways: longer, with random extra curvature, and lighter.
- On `low`, compensate for the halved strand count with slightly wider strands instead of fewer visible ones. Coverage already handles subpixel widths.
- Add a colour gradient along the length: sun-bleached ends, and optional flaxen for chestnuts.

**Where in the code.** `Hair.js:445-448` (counts and widths), strand generation, and `Hair.js:687-691` (colour along length).

**Verify.** `view=side|q34|back` at stand and gallop, with and without `nohair`, plus phone frame time (the strand count stays the same).

**Sources.**
- Frostbite 2019 and Karis 2016 (above, search summary).
- Mane reference, https://www.themanequest.com/blog/2021/8/22/8-common-horse-mistakes-i-want-game-developers-to-stop-making (search summary).

#### 12. Coat colour: region-scaled dapples, grey ageing, sooty and pangaré (Low–Med / S / Low)

**What.**
- Scale the dapple frequency by region: about 1.4× larger on the barrel and quarters, smaller on the shoulder and neck, fading out on the legs and head. Blend two scales.
- Add a `greyAge` slider for greys: dark steel → dapple grey (dapples peak in young adults) → light grey → flea-bitten (small dark flecks on white).
- Make bay and chestnut dapples very subtle, mostly as a sheen pattern rather than colour, and only in "condition".
- Add modifiers:
  - sooty: dark-tipped hairs along the topline
  - pangaré/mealy: a lighter muzzle, eye ring, flank and belly

**Where in the code.** `coat.js:19-27` (presets), L121-131 (dapples) and L217-228 (base colour). Expose the controls in the existing panel.

**Verify.** `view=side` per preset (`?coat=`), compared side by side with reference photos.

**Sources.**
- Grey progression, https://en.wikipedia.org/wiki/Gray_horse (search summary; fetch failed).
- Dapple reference, https://horseracingsense.com/dapple-gray-horses-facts-and-color/ (search summary).
- Bay dapples, https://forum.chronofhorse.com/t/calling-all-color-experts-will-my-dapple-bay-fade-with-age/789502 (search summary).
- Modifiers, https://colorgenetics.info/equine/modifiers (search summary).
- Pangaré, https://en.wikipedia.com/wiki/Pangare (search summary).

#### 13. More whorls and partings, and optional quarter marks (Low–Med / S / Low)

**What.**
- Turn `WHORL` (`anatomy.js:702`) into a list: forehead (exists), upper neck and throat, the crest parting line, chest between the forelegs, the flank/stifle "feather" (where the flank hair meets the stifle hair and the lay changes, rising toward the stifle), inner thigh and belly midline.
- Optional grooming "quarter marks" (a brushed checkerboard on the hindquarters for shows): flip the tangent inside a stencil. These only show once #4 makes the specular lay-aware.

**Where in the code.** `bake.js:85-103` (whorl handling) and `anatomy.js:702`, plus a cache bump. Quarter marks go in `coat.js` as a mask on the tangent.

**Verify.** Close captures at the stifle and flank (`view=hindlegs`, plus a new flank view if needed), and a debug render of the tangent as colour.

**Sources.**
- Whorl locations, https://en.wikipedia.org/wiki/Hair_whorl_(horse) (search summary; fetch failed).
- https://horseillustrated.com/horse-news-2015-05-what-your-horses-whorl-says-about-him/amp (search summary).

#### 14. Sweat: clumping, streaks, dried salt lines, foam where skin rubs (Low–Med / S / Low)

**What.**
- When wet, hairs clump into points. Raise the clump-layer contrast, occlusion and tilt with `sweat`, in addition to darkening and gloss.
- Gravity streaks: stretch the sweat masks downward with vertically stretched fbm.
- Foam (latherin) where skin rubs: between the hind legs, at the throat, and on the neck where reins would rub, if tack is ever added.
- Dried salt: keep a `uDried` state that rises as sweat falls after hard work. Draw pale, slightly matte tide lines along the old sweat boundary, plus a light dust that clings to areas that were wet.

**Where in the code.** `coat.js:279-291, 306, 350, 369`; `src/main.js:473-493` (the condition drivers; add a dried state).

**Verify.** `?sweat=0.6&dirt=0.5` captures, and a timed run (gallop, then a walk) captured at intervals to see the drying.

**Sources.**
- Sweat and latherin, https://askavet.com/blogs/news/vet-tips-why-horse-sweat-matters-foam-electrolytes-and-cooling-explained (search summary).
- https://madbarn.com/how-much-do-horses-sweat/ (search summary).
- https://www.vin.com/doc/?id=8697667 (search summary).

### Suggested order

1. #3, #4, #5 and #8 are small, safe, shader-only wins. Do them first, in one or two PRs.
2. Then #1 (CoR skinning) and #2 (sharp-SDF normals). These two do the most against the "rubber horse" look.
3. Then #6 and #11 for the mane and tail, and #7 for the eye.
4. #9 and #10 are the big ones. Take them on after the perf research reports the phone headroom.

## Changes

Research only at first. Proposals #3, #4, #5 and #8 (all but the mottling) were later done in `look-shaders`, #1 in `cor-skinning` and #2 in `sdf-normals`; see the status notes under each.

## Verification

**Code read:** `coat.js`, `Hair.js`, `FacialHairs.js`, `Eyes.js`, `Horse.js`, `anatomy.js`, `sdf.js`, `bake.js`, `cache.js`, `rig.js`, `src/main.js`, `src/preview.js`, `tests/smoke.mjs`, README "How it works", RESOURCES §2/§4/§5/§6, and MOTION-NOTES "Realism checklist" and "Known gaps". In three r187 (`node_modules/three`, version 0.187.0) I read the `skinning_vertex` and `skinnormal_vertex` chunks and confirmed `SkinnedMesh.applyBoneTransform`.

**Captures**
- Made with a scratch Playwright script on software GL, outside the repo: `<scratch>/look/cap.mjs`.
- Chromium ran with ANGLE/SwiftShader, the same flags as `tests/smoke.mjs`.
- Pages were `preview.html` on a Vite dev server (`preview.html` is not in the production build).
- The script waits for "verts" in the status text, then 8 s, then reads the canvas with `toDataURL`. `page.screenshot` timed out on software GL; `preview.js` sets `preserveDrawingBuffer`, so `toDataURL` works.
- Each capture took about 21–26 s at `cell=0.012` and 88,740 vertices.
- Images are in `<scratch>/look/cap/`:
  - `view_side_cell_0_012`, `view_eyeclose_cell_0_012`, `view_muzzle_cell_0_012`
  - `view_side_…_gait_gallop_t_2_0_nohair`, `view_side_…_t_2_12_nohair`
  - `view_hindlegs_…_t_2_0_nohair`, `view_legs_…_t_2_12_nohair`, `view_rq34_…_t_2_0_nohair`
- The same script, with before and after builds, is the suggested way to verify each proposal.

**Web**
- WebSearch works.
- WebFetch worked for github.com (KHR_materials_anisotropy).
- WebFetch failed with ENOTFOUND for `users.cs.utah.edu`, `la.disneyresearch.com` and `en.wikipedia.org`. So all paper and reference claims rest on search summaries, and they are marked so.
- The Unreal hair shift multipliers in #4 come from a secondary blog and are unverified.

## Open questions

1. **Bake-time budget on phones.** #1, #2, #10 and #13 all add work to the worker bake. What is the acceptable first-load time on a mid-range phone? The IndexedDB cache hides it after the first load.
2. **The extra body pass (#9).** Is it acceptable on medium and high only, with `low` keeping a cheaper in-pass rim soften?
3. **CoR versus DQS.** Should we go straight to CoR (#1), or ship DQS first and then CoR? DQS is simpler but bulges at the deep stifle and hock flexion of the gallop.
4. **Coat presets.** Does the owner want more genetics-accurate presets and modifiers (#12: grey age, sooty, pangaré, flea-bitten), or should the seven presets stay as they are?
5. **Tack.** Is tack (saddle or bridle) planned? It decides where lather and rub marks go (#14).
6. **Network access.** Could the research hosts (`users.cs.utah.edu`, `la.disneyresearch.com`, `en.wikipedia.org`, `blog.selfshadow.com`) be allowed? The papers behind #1, #4, #6 and #10 could then be read in full and the constants checked, including Unreal's hair shift multipliers.
7. **Scope with research-render-perf.** #6 (hair self-shadowing) and #9 (silhouette pass) touch that agent's scope (shadows, AA, hair aliasing). The synthesis into `docs/IMPROVEMENTS.md` should merge them, not list them twice.
