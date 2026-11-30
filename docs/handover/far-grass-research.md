# Far grass research (subagent handover)

## Assignment

"Check how to fake or make grass look realistic in distance too."

Context: research only, for the three.js prairie in `src/world/World.js`. The question is how real-time renderers make grass look real from where the blades end (~26 m) out to the horizon and the hills, and which cheap changes fit this codebase (budget about +10 % frame time on `low`).

## Findings

Line numbers refer to `src/world/World.js` as it stands now (662 lines, mtime 2026-11-30 00:38). That file changed while this research ran, so line numbers in older notes are out of date.

Every external source is marked "(search summary only)" unless it says "(read)". The network only reached github.com, and even there only top-level repository pages. All other hosts failed DNS (see Verification).

### 0. What the scene does now, and what it looks like

- **Ground** (`buildGround`, L240-306): a single 3000 m quad. The colour shader runs at L253-285.
  - Between 6 and 38 m, `far` (L261) swaps the thatch/dirt/straw detail for a flat "canopy" colour (L274-281).
  - Beyond ~38 m only three things vary:
    - `big`: a ~80 m wFbm, L275;
    - `patchN`: ~12 m patches, L256;
    - `gust`: ~14 m bands, L283-284.
  - There is no texture at the 0.3-10 m scale, so the far plain is a smooth wash.
  - Every pixel evaluates about 17 value-noise lookups. Within 38 m the bump adds 15 more (3 × wFbm, L290-298).
- **Ground lighting** (`CANOPY_LIGHT`, L76-93): wrapped irradiance `0.3 + 0.5 N·L` (L82), a forward glow (L84-85) and the hotspot `wHot` (L40). It has no dependence on view angle beyond those.
- **Blades** (`buildGrass`, L313-520): two square tiles wrapped around the focus, R = 26 (L315) and RI = 9 (L316).
  - Blades thin to 55 % between 9 and 24 m (L410-411) and get 2.2 × wider (L427), the Ghost of Tsushima trick.
  - From 18 to 25 m from the focus they shrink to zero height (`edge` L412, `h *= edge` L423), so the field ends in a ring of stubs.
  - Seed stems are 5-7 mm wide (L426), about 11 mm after widening.
  - The material is opaque Lambert (L370), so the 4× MSAA of the composer target (main.js L74) is the only AA.
- **Hills** (`buildHills`, L522-564): RingGeometry 180-1400 m, 160 × 24 segments (L523), about 50 m between vertices. Height is a sum of sines (L533-535).
  - Lighting is three.js default Lambert. They do not use CANOPY_LIGHT.
  - Colour is two fbm lookups (L554-557). The dark `scrub` term (L555) is a stretched noise that does not follow the terrain.
  - Haze uses `HAZE_K 0.3` (L549); the ground uses 0.55 (L100).
  - The hills follow the focus (L629); the ground snaps to 50 m in world space (L628).
- **Haze** (L97-113): `fogF = 1 - exp(-depth·0.0021·K)` (L106), with the colour depending on direction toward or away from the sun.
  - The plain at 300 m gets fogF 0.29.
  - A hill at 500 m gets fogF 0.27.
  - So the plain in front of a hill is hazier than the hill.
- **Sky**: the sky has clouds (`cloudCoverage 0.32`, L135-139), but nothing casts their shadows on the land.

**Measured on `a7-desktop-medium-wide.jpg`** (1280 × 720 capture; PIL; 8-row bands with the horse's columns 460-820 left out):

| region | mean luminance (0-255) | std dev within band |
|---|---|---|
| blade field, rows 320-456 (about 8-25 m) | 101-112 | 16-38 |
| flat ground past the blades, rows 256-312 | 109-125 | 6-10 |
| right hill just above its foot, rows 236-248 | 81-86 | n/a |
| plain just below the right hill's foot, rows 258-266 | 122-129 | n/a |
| left hill above its foot, row 244 | 106 | n/a |
| plain below the left hill, row 258 | 116 | n/a |
| sky in the valley gap, row 236 | 172 | n/a |
| ground at the horizon in the gap, row 248 | 132 | n/a |

- **The band at 26 m is a contrast edge, not a brightness edge.** Mean luminance matches within about 5 %, but the texture contrast drops by 2-4 × at the blades' edge. Fixing that means adding texture variance, not changing colour.
- **The hill foot is a visible seam**, a jump of 10-50 % depending on which way the slope faces. Two things add up there: Lambert shading on the hills against wrapped canopy shading on the plain, and the different HAZE_K values.
- **Pixel scale** (fov 38°, main.js L67):
  - desktop at 1080 px tall: 6.4e-4 rad/px, so 1.5 cm/px at 24 m;
  - portrait phone at DPR 1 (~850 px): 7.8e-4 rad/px;
  - landscape phone at DPR 1 (~390 px): 1.8e-3 rad/px, so 4.2 cm/px at 24 m.

  On a landscape phone a widened blade base (~5 cm) at the edge is about 1 px, and seed stems are a quarter of a pixel.
- **The far view is grazing.** With the eye at 1.5-2 m, the ground is seen at 2-4° elevation at 26-50 m.
  - A pixel there covers about d² · pxAngle / eyeHeight of ground along the view: 0.4 m at 30 m and 1.7 m at 60 m on desktop.
  - So below ~1 m, detail along the depth axis cannot be resolved beyond ~40 m.
  - Grass 0.6 m tall at 40 m is still 23 px tall on desktop, though. Real grass at 26-60 m has clear vertical structure that a flat shaded ground cannot produce. That is why some geometry option (R8) remains on the list.

### (a) Far fin cards or shells beyond 26 m

- **What it is:**
  - Shells are stacked semi-transparent layers parallel to the ground.
  - Fins are vertical cards; Lengyel adds them at silhouettes.
  - Cards, or "comb" clumps, are low-poly stand-ins for several blades each.
- **Who uses it:**
  - Lengyel, Praun, Finkelstein, Hoppe, "Real-time fur over arbitrary surfaces", I3D 2001: shells plus silhouette fins. Shells only work near a normal view; thin strands alias. https://hhoppe.com/proj/fur/ (search summary only)
  - Bakay, Lalonde, Heidrich, "Real-time animated grass", EG 2002 short paper: shells for grass, with wind shearing the shells. https://diglib.eg.org/handle/10.2312/egs20021030 (search summary only)
  - Perbet & Cani, "Animating Prairies in Real-Time", I3D 2001: geometry near, volumetric textures in the middle distance, 2D texture far, blended as the camera moves. https://researchportal.ip-paris.fr/en/publications/animating-prairies-in-real-time/ (search summary only)
  - Boulanger, Pattanaik, Bouatouch, "Rendering Grass in Real Time with Dynamic Lighting", IEEE CG&A 29(1), 2009 (SIGGRAPH 2006 sketch): geometry near, lit volume slices in the middle, a density-managed transition. https://history.siggraph.org/learning/rendering-grass-terrains-in-real-time-with-dynamic-lighting-by-boulanger-pattanaik-and-bouatouch (search summary only)
  - Frostbite (Andersson, SIGGRAPH 2007 "Terrain Rendering in Frostbite"): undergrowth of low-poly meshes generated around the viewer, drawn with alpha-to-coverage. https://www.ea.com/frostbite/news/terrain-rendering-in-frostbite-using-procedural-shader-splatting (search summary only)
  - A Godot grass series, part 4 (2025): impostor chunks cut triangles to about a tenth; past them, only the ground plane is made to look grassy. https://hexaquo.at/pages/grass-rendering-series-part-4-level-of-detail-tricks-for-infinite-plains-of-grass-in-godot/ (search summary only; DNS failed)
  - GPU Gems 3 ch. 4 (fins extruded at the silhouette). https://developer.nvidia.com/gpugems/GPUGems3/gpugems3_ch04.html (search summary only)
- **How it would look here:**
  - Shells are the wrong tool. Beyond 26 m the view is 2-4° above the ground, where shells show as stacked lines.
  - Vertical cards or combs out to ~60 m are what is needed. They give vertical texture and occlusion, and break the stub ring.
  - Beyond ~60-80 m a clump is a few pixels and shading can take over.
- **Cost:**
  - Desktop: trivial.
  - Phone `low`: about 3000 comb clumps × 11 vertices ≈ 33k vertices, roughly +12 % of the blade vertex work (30k × 9 = 270k). This is R8.

### (b) Parallax or relief on the ground

- **What it is:** parallax occlusion or relief mapping marches a height field per pixel. Habel's "Instant Animated Grass" composites a grid of implicit vertical billboards front to back in the fragment shader.
- **Who uses it:**
  - POM is a high-tier feature in CryEngine and in Unity's terrain samples. It does not change silhouettes. https://www.cryengine.com/docs/static/engines/cryengine-3/categories/1114113/pages/1048772 and https://en.wikipedia.org/wiki/Parallax_occlusion_mapping (search summary only)
  - Habel, Wimmer, Jeschke, "Instant Animated Grass", WSCG 2007: no silhouettes, and the viewer cannot enter the grass. https://www.cg.tuwien.ac.at/research/publications/2007/Habel_2007_IAG/ (search summary only)
- **How it would look here:**
  - POM is poor here. At 3° a 0.6 m layer is about 11 m deep along the ray, so it needs 20-30 steps, and it still leaves a flat outline.
  - Habel slices (front-to-back with an early exit after 4-6 slices) would give real parallax from 26 to ~100 m. That is roughly 12 extra noise lookups per pixel and medium risk.
  - A one-tap fake also works: sample the clump noise again, offset ~0.3 m along the view, and darken where the offset sample is higher ("gap behind a clump top"). That costs one noise and is low risk, but it is untested.
- **Cost:**
  - POM: too expensive on phones, and not worth it on desktop.
  - Habel slices: desktop experiment only.
  - The one-tap fake can be folded into R2.

### (c) View-dependent canopy BRDF (grazing, sheen, hotspot)

- **What it is:** a vegetation canopy is not Lambertian.
  - The RPV model (Rahman-Pinty-Verstraete) has a "bowl" term `(cosθi·cosθv·(cosθi+cosθv))^(k-1)` with k < 1. A canopy looks brighter at grazing view, because sunlit tops hide the shaded gaps.
  - It also has a Henyey-Greenstein term (slight backscatter) and a hotspot (shadow hiding).
  - Turfgrass optics: blades leaning away from the viewer look lighter, blades leaning toward look darker. The same mechanism makes mowing stripes and wind waves.
- **Who uses it:**
  - Eradiate's RPV BSDF defaults are k = 0.78, g = −0.1, ρ0 = 0.183, described as "typical of grassland in the visible" and taken from Rahman et al. 1993 Table 1. https://eradiate.readthedocs.io/en/latest/rst/reference_api/generated/autosummary/eradiate.scenes.bsdfs.RPVBSDF.html (search summary only). The values were not checked against the table.
  - JRC FAPAR RPV model page. https://fapar.jrc.ec.europa.eu/_www/models.php (search summary only)
  - Turf light reflection and mowing patterns. https://turf.umn.edu/light-reflection-and-mowing-patterns (search summary only)
  - GDL 2025 grass talk: specular aliasing on far blades is fixed by blending normals toward a global normal and lowering gloss with distance (this codebase already does this at L512). https://projet.liris.cnrs.fr/origami/topics/gdl/gdl_talk_49/GDL26.03_2025.pdf (search summary only; DNS failed)
- **How it would look here:**
  - The hotspot (L40) and forward glow (L84) already exist.
  - Missing: the bowl term. Hill slopes facing the camera would read darker and more mottled, and slopes seen edge-on brighter and smoother (a velvet look). That is the main cue that separates a grassy hill from bare sand.
  - On the flat plain, the term would brighten the ground toward the horizon by about 10 %.
  - The wind-wave sign depends on whether the wind blows toward or away from the viewer.
- **Cost:** one `pow` per pixel. Free on both phone and desktop. This is R5, and the wave sign is in R4.

### (d) Silhouette fringe along ridges and the horizon

- **What it is:** grass on a skyline is not a clean mesh edge. It is a 1-3 px fuzzy fringe, and it glows when the sun is behind it.
- **Who uses it:**
  - Lengyel's silhouette fins and the GPU Gems 3 fins, as in (a) (search summary only).
  - Ghost of Tsushima and other open-world games draw real grass on near ridges. No published trick for far skylines was found (search summary only).
- **How it would look here:**
  - The hill skylines are smooth sine curves.
  - Shading alone cannot pick out the skyline: at a crest, N·V ≈ 0, just as on the far plain. So a shader-only rim would also light up the whole plain toward the sun.
  - The workable option is geometry. The hills follow the focus (L629), so the skyline seen from the centre is nearly fixed. Find it once (per azimuth, the maximum elevation angle) and stand a strip of fins on it, with noisy coverage at the top and a backlit glow colour. At 1 km a 2.5 m fringe is about 4 px.
- **Cost:** about 1500 triangles, trivial on both. Fill is a thin strip. This is R9.

### (e) Large-scale colour, travelling wind waves, cloud shadows

- **What it is:** at a distance, prairie is read through big structure:
  - stands of different grasses: bronze or rust bluestem, golden Indiangrass, pale switchgrass;
  - darker draws and creek lines with brush or trees, paler crests, and in the Flint Hills, limestone benches running along the contours;
  - wind waves as bright bands travelling downwind;
  - cloud shadows sliding over the hills.
- **Who uses it:**
  - Ghost of Tsushima: one wind system shared by grass, trees, cloth and particles, with gusts from moving height maps ("vorticles", Rockenbeck GDC 2021). https://gdcvault.com/play/1027350/Blowing-from-the-West-Simulating and https://gamedeveloper.com/design/using-vorticles-to-simulate-wind-in-i-ghost-of-tsushima-i- (search summary only)
  - Far Cry 5: terrain-driven vegetation (moisture, flow), oriented by a wind vector map. https://www.advances.realtimerendering.com/s2018/The%20Challenges%20of%20Rendering%20an%20Open%20World%20in%20Far%20Cry%205%20 (search summary only)
  - Horizon Zero Dawn: GPU procedural placement driven by terrain data (density from slope and moisture-like maps). https://www.guerrilla-games.com/read/gpu-based-procedural-placement-in-horizon-zero-dawn (search summary only)
  - Unreal community practice: the landscape colour shifts toward the grass colour with distance, matched in brightness as well as hue. https://forums.unrealengine.com/t/how-to-make-a-landscape-with-grass-in-the-far-distance-looks-realistic/111356 and https://forums.unrealengine.com/t/why-is-grass-darker-farther-away/475385 (search summary only)
  - Real prairie (Flint Hills, Konza): cloud shadows, contour benches, wooded draws, and wind rhythm are the defining look. https://www.nps.gov/articles/000/flint-hills-tallgrasses.htm and https://www.nationalgeographic.com/photo-of-the-day/media-spotlight/kansas-flint-hills-prairie (search summary only)
- **How it would look here:**
  - Hills: today the dark streaks (L555) ignore the terrain. Tying dark grass and brush to the folds and pale grass to the crests would make the hills read as landforms covered in grass.
  - Wind: the gust at L283 is isotropic, about 14 m, and has the same sign from every view. It disappears on the hills.
  - Clouds: shadows on the hills are the single strongest cue of scale, and the sky already has clouds.
- **Cost:**
  - Cloud shadows: 3 noise lookups per ground pixel; on the hills they can be done per vertex.
  - Wave layer: 1 noise.
  - Terrain-tied hill colour: about 3 noises, plus a one-time CPU pass.
  - All cheap on both phone and desktop. These are R1, R3 and R4.

### (f) AA and minimum pixel width for far blades

- **What it is:** a blade narrower than a pixel flickers in and out of the MSAA samples ("crawling"). The fix is the "phone-wire" trick:
  - clamp the width in the vertex shader to at least ~1 px;
  - carry `coverage = trueWidth / clampedWidth`;
  - output it as alpha with alpha-to-coverage, or fade toward the background.

  Alpha-tested cards also thin out at a distance because of mip alpha; hashed alpha testing (Wyman 2017) is an alternative.
- **Who uses it:**
  - Humus "phone-wire AA", and line-rendering notes. https://martindevans.github.io/EphemerisNotes/ImplementationDetails/Rendering/LineGridRendering (search summary only)
  - Alpha to coverage. https://en.wikipedia.org/wiki/Alpha_to_coverage (search summary only)
  - Wyman & McGuire, "Hashed Alpha Testing", 2017. https://research.nvidia.com/sites/default/files/pubs/2017-02_Hashed-Alpha-Testing/Wyman2017Hashed.pdf (search summary only)
  - Frostbite undergrowth with A2C, as in (a).
- **How it works here (checked in the installed three r187 source):**
  - `node_modules/three/src/renderers/webgl/WebGLPrograms.js` L272 defines OPAQUE only if `material.alphaToCoverage === false`. So with `alphaToCoverage: true` the shader alpha reaches the output.
  - WebGLState turns on SAMPLE_ALPHA_TO_COVERAGE for such materials.
  - The composer target is `samples: 4` (main.js L74), so A2C gives 5 coverage levels.
- **How it would look here:** the edge-on widening (L450-453) already stops whole blades from vanishing. But seed stems (L426) and the upper half of blades at 15-26 m are below 1 px on landscape phones and around 1 px on desktop.
- **Cost:** a few ALU per vertex; A2C is fixed-function. Free on desktop, and most useful on phones. This is R7.

### (g) The transition from blades to ground without a visible band

- **What it is:**
  - Match colour and brightness.
  - End the blade field with a stochastic, noisy edge instead of a ring.
  - Thin the blades while widening the survivors instead of shrinking them.
  - Keep texture contrast going past the edge.
- **Who uses it:**
  - Ghost of Tsushima: far blades twice as wide and half as many. https://gdcvault.com/play/1027214 and https://advances.realtimerendering.com/s2021/jpatry_advances2021/index.html (search summary only)
  - Unreal: PerInstanceFadeAmount with dithered fade, and the landscape colour matched to the grass. https://forums.unrealengine.com/t/how-do-you-fade-foliage-out-when-culling-in-the-distance/14364 (search summary only)
  - Serious Sam 4 (Croteam, GDC 2019): grass takes its colour from the terrain's splatted albedo in the vertex shader, and there is a separate far albedo. https://gpuopen.com/gdc-presentations/2019/gdc-2019-agtd2-4-million-acres-serious-sam-4.pdf (search summary only; DNS failed)
  - GDL 2025 slides: remove blades before the LOD switch, and blend by moving vertices (search summary only).
  - Jahrmann & Wimmer 2013: "almost every method still uses a texture-based technique for far grass". https://www.cg.tuwien.ac.at/research/publications/2013/JAHRMANN-2013-IGR/JAHRMANN-2013-IGR-paper.pdf (search summary only)
- **How it would look here:**
  - Colour already matches (measured above), so that part is done.
  - What shows is (1) the stub ring from `h *= edge` (L423) on a near-circle (L412), and (2) the contrast drop (sd 16-38 down to 6-10).
  - Footprint-filtered clump noise in three octaves would carry contrast out to ~90 m on desktop (~65 m on phone) without shimmer. A ragged, thinning edge would hide the ring.
- **Cost:** about 3 noise lookups per far ground pixel, which a near-only branch pays back (see the R2 budget). One noise per blade vertex. This is R2.

### (h) Aerial perspective tuned for grass

- **What it is:**
  - Extinction plus in-scatter that depends on distance and height (haze thins with altitude).
  - The same density for every surface, so the haze does not change at the hill foot.
  - The far edge of the world fading into the horizon colour.
- **Who uses it:** every open-world game; Frostbite and Unreal have height fog. The Koschmieder visibility relation V ≈ 3.912/β is textbook (no URL; general knowledge).
- **How it would look here:**
  - The fog density gives β ≈ 1.2e-3/m on the ground (visibility ~3.4 km). That fits a hazy late-summer day.
  - The problem is consistency. The plain uses K 0.55 (L100) and the hills 0.3 (L549), so at 300-500 m the plain is hazier than the hill rising out of it. That adds to the seam measured at the hill foot.
  - A shared height-dependent haze makes valleys a little hazier than crests and removes the seam.
- **Cost:** a few ALU. Free. This is R6.

### Games without usable far-grass detail

- **RDR2:** the grass tech is not published. Only frame studies were found. https://imgeself.github.io/posts/2020-06-19-graphics-study-rdr2 (search summary only)
- **BotW / TotK:** only community recreations were found (a cel-shaded style, dense near tufts, colour carried by the terrain). https://forums.unrealengine.com/t/botw-grass-style/437647 (search summary only)

### Real tallgrass prairie (late summer, from photo descriptions)

- **Dominant grasses** (NPS Flint Hills): big bluestem (bronze to purple-red stems, "turkey foot" heads), Indiangrass (golden plumes), little bluestem (rust-orange in fall, fluffy silvery seeds) and switchgrass (yellow, airy panicles).
- **Structure:**
  - Stands are patchy, with fairly crisp edges.
  - Draws are darker and woodier.
  - Hillsides show horizontal benches.
- **Light:**
  - The canopy glows when backlit.
  - The hotspot is visible down-sun.
  - Wind shows as moving bands of lighter colour.
  - Cloud shadows roll over the hills, which is the most repeated element in Flint Hills photography.

Sources (all search summary only): https://www.nps.gov/articles/000/flint-hills-tallgrasses.htm, https://americanlandscapegallery.com/tallgrass-prairie-details, https://www.mickeyshannon.com/gallery/flint-hills-photography, https://extension.illinois.edu/blogs/garden-scoop/2018-10-25-fall-color-native-grasses-and-their-ornamental-uses.

## Recommendations

Ranked by look gain per cost. R1-R7 are shader or JS changes; R8 and R9 are the geometry options. Costs are estimates from counting value-noise lookups (one `wNoise` ≈ 4 hashes plus 3 mixes, about 40 ALU). None were measured. Measure each change with `?quality=low&stats` (PerfStats, F key) before and after.

**Budget summary (noise lookups per pixel):**

| surface | now | after R1-R6 | note |
|---|---|---|---|
| ground pixel beyond 38 m | 17 | 16 | the near-only branch in R2 saves 8 |
| ground pixel within 38 m | 32 | 22-26 | if the bump uses screen derivatives (R2b) |
| hill pixel | 10 | ~12 | the clouds move to the hill vertices |
| blade vertex | ~6 | ~7 | |

So R1-R7 should land around +0-3 % frame time on `low`. R8 adds about +10-12 % of the blade vertex work. Together they come close to the +10 % budget, so do R8 last and only if the band still shows.

### R1. Make the hills read as grass, not dunes (biggest visible problem)

- **Where:** `buildHills()` L522-564: the height loop L528-537, the material L539-561.
- **What:**
  - (1) Use CANOPY_LIGHT on the hills, with `gCover = 1`. With R5 this gives wrapped light and a velvet look.
  - (2) Tie colour to the terrain: draws dark, green and brushy; crests pale; stands of bronze bluestem; faint contour benches. This replaces the stretched `scrub` noise (L555).
  - (3) Add 10-40 m normal detail. The 50 m mesh cannot carry it, and its absence is what makes the hills look like sand.
  - (4) Run the same wind bands as the plain, in world space.

JS, in the height loop (L528-538):

```js
// height as a function, so the folds can be measured (same formula as now)
const hAt = (x, z) => {
  const d = Math.hypot(x, z), a = Math.atan2(z, x);
  const rise = THREE.MathUtils.smoothstep(d, 180, 600);
  const h = rise * (40 + 70 * Math.max(0, Math.sin(a * 3 + ph[0])) + 35 * Math.sin(a * 7 + ph[1]) + 18 * Math.sin(a * 17 + ph[2])) *
    (0.6 + 0.4 * Math.sin(d * 0.006 + a * 2));
  return Math.max(0, h) - 1;
};
const fold = new Float32Array(pos.count);
for (let i = 0; i < pos.count; i++) {
  const x = pos.getX(i), z = pos.getZ(i), e = 30;
  pos.setY(i, hAt(x, z));
  // > 0 in draws, < 0 on spurs and crests (metres of hollow over 30 m; about ±2-8 m here)
  fold[i] = ((hAt(x + e, z) + hAt(x - e, z) + hAt(x, z + e) + hAt(x, z - e)) / 4 - hAt(x, z)) / 6;
}
geo.setAttribute('aFold', new THREE.BufferAttribute(fold, 1));
```

Shader (sketch; hills also get `this.fieldUniforms`, plus `uniform float uTime; uniform vec2 uWind;` in both stages):

```glsl
// vertex, after worldpos_vertex: vFold = aFold; vCloud = wCloud(vWPos);   (R3: per vertex, clouds are ~800 m)
// fragment, color_fragment (replaces L553-558):
float n  = wFbm(vHP.xz * 0.01);
float sp = wFbm3(vHP.xz * 0.03 + 11.0);                                  // stands, ~35 m
vec3 c = mix(vec3(0.4, 0.3, 0.13), vec3(0.56, 0.43, 0.2), smoothstep(0.3, 0.7, n)); // the plain's canopy (L276)
c = mix(c, vec3(0.42, 0.22, 0.11), smoothstep(0.58, 0.72, sp) * 0.45);   // bronze bluestem stands
float draw = smoothstep(0.1, 0.7, vFold + 0.4 * (sp - 0.5));
c = mix(c, vec3(0.13, 0.14, 0.05), draw * 0.7);                          // draws: denser, greener, brush
c = mix(c, vec3(0.62, 0.52, 0.32), smoothstep(0.3, 0.9, -vFold) * 0.25); // crests: short, pale
c *= 1.0 + 0.08 * smoothstep(0.75, 0.95, sin(vHP.y * 0.6 + n * 5.0)) * (1.0 - draw); // contour benches
vec2 sw2 = vec2(dot(vWPos.xz, uWind), dot(vWPos.xz, vec2(-uWind.y, uWind.x)));
float g2 = smoothstep(0.4, 0.8, wNoise(sw2 * vec2(0.025, 0.007) - vec2(uTime * 0.15, 0.0))); // ~6 m/s
float lean = dot(uWind, normalize(vWPos.xz - cameraPosition.xz));
c *= 1.0 + g2 * (0.05 + 0.1 * lean);
gCover = 1.0; gFar = 1.0; gCloud = vCloud;
diffuseColor.rgb = c;

// normal_fragment_maps: 10-40 m relief, slopes from screen derivatives
// (three's perturbNormalArb, bumpmap_pars_fragment); one fbm, not three
float hb = wFbm3(vHP.xz * 0.035) * 8.0;
vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
float det = dot(sx, r1);
normal = normalize(abs(det) * normal - sign(det) * (dFdx(hb) * r1 + dFdy(hb) * r2));
```

Also add `.replace('#include <lights_lambert_pars_fragment>', CANOPY_LIGHT)`.

- **Gain:** large. Hills stop reading as sand and share the plain's vocabulary. The shading jump at the hill foot (10-50 % now) shrinks, because both surfaces use the same lighting.
- **Cost:** about +2 noises per hill pixel (scrub −5, stands +3, bump +3, wave +1), plus a one-time CPU pass over about 4000 vertices. Under 1 % on both phone and desktop.
- **Risk:** low.
  - Benches and draw colours need tuning by eye.
  - The derivative bump can show 2 × 2-pixel faceting at grazing crests. If it does, lower the amplitude.
  - Shaded slopes get lighter, because the wrapped irradiance does not fall to 0.

### R2. Keep canopy texture going past the blades, and end the field raggedly

- **Where:**
  - ground colour L253-285;
  - blade vertex L412, L414, L423, L427.
- **What:**
  - (a) Add footprint-filtered clump noise at about 1.2, 3 and 9 m. Each octave fades once it falls below about 3 px, so it never shimmers. The 2-4 × contrast drop measured at the edge becomes a gradual falloff, and the 9 m octave carries texture to ~90 m on desktop (~65 m on phone).
  - (b) Branch the near-only detail. Thatch, dirt and straws (n2, n3, streak, straw: L258-259, L262-273) do not matter where `far == 1`, because `gCover = 1` and `c = canopy` (L280-281). Skipping them saves 8 noise lookups per far pixel, which pays for R2a, R3 and R4.
  - (c) Make the blade edge ragged, world-anchored and thinning, instead of a ring of stubs.

```glsl
// ground color_fragment: move camD/far (L260-261) above n2, then
vec3 c = vec3(0.0);
if (far < 1.0) { /* L258-259, L262-273 unchanged */ }
...                                   // L274-281 unchanged
// after L281: clumps and stands, each octave faded before it drops below ~3 px
vec2 fw = fwidth(wp);
float fp = max(fw.x, fw.y);           // ground metres per pixel (along the view at grazing angles)
float cl = (wNoise(wp * 0.8  + 3.1) - 0.5) * (1.0 - smoothstep(0.12, 0.35, fp * 0.8))
         + (wNoise(wp * 0.33 + 9.7) - 0.5) * (1.0 - smoothstep(0.12, 0.35, fp * 0.33)) * 0.8
         + (wNoise(wp * 0.11 + 1.3) - 0.5) * (1.0 - smoothstep(0.12, 0.35, fp * 0.11)) * 0.6;
c *= 1.0 + 0.5 * cl * smoothstep(12.0, 26.0, camD);   // target std dev ~15 at mean ~110, as in the blade field
```

The octaves fade at about 19-32 m, 29-50 m and 51-87 m on desktop (eye 1.5 m), and at about 0.75 × those distances on phone.

```glsl
// blade vertex
float er = uR * (0.97 - 0.28 * wNoise(wpos * 0.09));                   // edge radius wanders 18-25 m
float edge = aOff.w > 0.0 ? 1.0 - smoothstep(er - 0.3 * uR, er, dc) : 1.0;          // L412
bool gone = wHash(aOff.xy * 1.37) < thin || wHash(aOff.xy * 2.91) > edge || ...;      // L414: thin out, not shrink
h *= mix(0.6, 1.0, edge);                                                             // L423
w *= (1.0 + smoothstep(6.0, 22.0, dcam) * 1.2) * mix(1.6, 1.0, edge);                 // L427: survivors widen
```

- **R2b (optional saving):** replace the 3 × wFbm finite-difference bump (L290-298, 15 noise lookups) with the one-fbm derivative bump shown in R1. That saves about 10 lookups per near pixel. It is a slight change in look close to the camera, so check the 2 × 2-pixel faceting.
- **Gain:** large for the band at 26 m, which is the most visible LOD seam in the screenshots.
- **Cost:** with the branch, about −1 noise per far pixel and +3 per near pixel; +1 noise per blade vertex. Net ≈ 0 on phone and desktop.
- **Risk:**
  - Low for the ground.
  - Medium-low for the edge. Blades can pop where the hash crosses `edge` as the focus moves, but the 0.6-1.0 height ramp softens it.
  - A 2 × 2-pixel branch boundary at `far = 1` is invisible, because the canopy colour is the same on both sides.

### R3. Cloud shadows on the plain and the hills

- **Where:**
  - a new `CLOUD_FN` string next to GROUND_FN (L32-41);
  - globals in CANOPY_LIGHT (L79) and a factor at L86;
  - ground colour block (L253-285);
  - hill vertex shader (R1).

  Do not put the function inside GROUND_FN. The blades include GROUND_FN (L395, L474) and do not declare these uniforms.

```glsl
// CLOUD_FN (after HAZE_PARS and GROUND_FN; needs uSunDirW, uTime, uWind)
float wCloud(vec3 p) {
  vec2 q = p.xz + uSunDirW.xz / max(uSunDirW.y, 0.1) * (1500.0 - p.y);  // where the sun ray meets the cloud layer
  float n = wFbm3(q * 0.0012 + uWind * (uTime * 0.012));                // ~800 m clouds drifting ~10 m/s
  return 1.0 - 0.6 * smoothstep(0.55, 0.7, n);                          // tune coverage against Sky cloudCoverage 0.32 (L136)
}
// CANOPY_LIGHT, after L79: float gCloud = 1.0;  and at L86: directDiffuse += gCloud * wHot(...) * ...
// ground, after camD: gCloud = camD > 40.0 ? mix(1.0, wCloud(vWPos), smoothstep(40.0, 120.0, camD)) : 1.0;
```

- **Gain:** large for scale and life. Moving shadows on the hills are the most typical prairie image.
- **Cost:** 3 noise lookups per far ground pixel (paid by the R2 branch). Per vertex on the hills. Free on desktop, under 1 % on phone.
- **Risk:** low-medium.
  - The near field (blades, horse, ground within 40 m) never goes into shadow, which is why the 40-120 m fade exists. A shadow edge that sweeps toward the viewer will fade out instead of passing over. See Open questions for the full fix (dim `sun.intensity` from the same noise at the horse).
  - World-space shadows slide over the follow-cam hills at the horse's speed. At 500 m and more this is small.

### R4. Wind waves that carry to the horizon

- **Where:** ground L282-284 (the hills are in R1).
- **What:** keep the near gust exactly as it is, because it matches the blades (L429 against L283). Far away, add a second layer: bigger, slower bands stretched across the wind, and make the lighter/darker sign depend on whether the wind leans the grass away from or toward the viewer (turf optics).

```glsl
float gust = smoothstep(0.3, 0.85, wNoise(wp * 0.07 - uWind * uTime * 0.45));   // unchanged (matches L429)
vec2 sw2 = vec2(dot(wp, uWind), dot(wp, vec2(-uWind.y, uWind.x)));
float g2 = smoothstep(0.4, 0.8, wNoise(sw2 * vec2(0.025, 0.007) - vec2(uTime * 0.15, 0.0)));
float lean = dot(uWind, normalize(wp - cameraPosition.xz));          // +1: grass leans away from the viewer
c *= 1.0 + 0.16 * gust * gCover + far * (0.04 + 0.1 * lean) * (gust + g2);
```

- **Gain:** medium. The plain and the hills move as one "sea of grass", and the look changes as the camera orbits.
- **Cost:** 1 noise lookup. Free on both.
- **Risk:** low. Too strong, and it reads as cloud shadow, so keep it under about 15 %.

### R5. A canopy BRDF for the far field: the RPV bowl

- **Where:** `CANOPY_LIGHT` L76-87 (used by the ground, and by the hills after R1).
- **What:** brighter at grazing view and darker facing the viewer. This is k ≈ 0.78 from the grassland RPV defaults, softened and normalised to 1 at the blades' edge (N·V ≈ 0.06), so the near ground keeps its tuned look.

```glsl
float gCover;
float gFar = 0.0;     // 1 where the ground stands for distant grass, and on the hills
float gCloud = 1.0;
void RE_Direct_Lambert(...) {
  vec3 c = material.diffuseColor;
  float irr = 0.3 + 0.5 * saturate(dot(geometryNormal, directLight.direction));
  float fwd = pow(saturate(dot(-geometryViewDir, directLight.direction)), 5.0) * 1.6;
  float cv = saturate(dot(geometryNormal, geometryViewDir));
  // 1.0 at cv 0.06, 0.82 at cv 0.3 (a hill facing you), 1.10 at the horizon
  float bowl = mix(1.0, pow(cv + 0.1, -0.22) * 0.668, gFar);
  vec3 e = irr * c * bowl + (c * c * 2.2 + c * 0.25) * fwd * 0.8 * gCover;
  reflectedLight.directDiffuse += gCloud * wHot(geometryViewDir, directLight.direction) * directLight.color * BRDF_Lambert(e);
}
// ground: gFar = far;   hills: gFar = 1.0;
```

- **Gain:** medium. Hill slopes get the velvet look (facing slopes mottled and darker, edge-on slopes smooth and bright).
- **Cost:** one `pow`. Free.
- **Risk:** low.
  - Do not add a shader-only "rim" for backlit crests. At grazing view the whole flat plain has N·V ≈ 0 too, so it would glow. Leave that to R9.
  - The RPV parameters come from a search summary and were not checked against the paper.

### R6. Aerial perspective that is the same for plain and hills

- **Where:**
  - `HAZE_FRAGMENT` L103-113;
  - drop `#define HAZE_K 0.3` at L549, or set both to one value (about 0.45).
- **What:** one haze density for every surface, thinning with height (scale height ~250 m), and the world's far edge (ground and ring end at 1.4-1.5 km) fading fully into haze.

```glsl
float y0 = max(cameraPosition.y, 0.0), y1 = max(vWPos.y, 0.0), dy = y1 - y0;
float hd = abs(dy) > 1.0 ? (exp(-y0 / 250.0) - exp(-y1 / 250.0)) * 250.0 / dy : exp(-y0 / 250.0); // mean density on the ray
float fogF = 1.0 - exp(-vFogDepth * fogDensity * HAZE_K * hd);
fogF = max(fogF, smoothstep(1000.0, 1400.0, length(vWPos.xz - cameraPosition.xz)));
```

With K = 0.45:
- plain at 300 m: 0.25;
- hill foot at 500 m: about 0.37, the same as the plain beside it;
- hill at 1 km and 50 m height: 0.56 (0.47 now).

- **Gain:** medium. The hill foot stops looking pasted on, and valleys get a little hazier than crests.
- **Cost:** a few ALU. Free.
- **Risk:** low-medium. The hills get a little hazier at 1 km than they are now, so judge by eye; the owner tuned the hills to stay visible.
- **Note on the valley gap:** the ground at the horizon (L≈132) is about 20 % darker than the sky just above (L≈172). Some step is physically right. If it should be softer, raise `uHazeSky` toward the Sky's horizon radiance (L226). That is a tuning question, not a code question.

### R7. Sub-pixel blades: at least 1 px, coverage via alpha-to-coverage

- **Where:**
  - material L370;
  - `grassUniforms` L371-378;
  - blade vertex after L427;
  - fragment L507;
  - `update()` L616-650.

```js
// L370
const mat = new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide, alphaToCoverage: true });
// grassUniforms: uPx: { value: 1e-3 }
// update(): the size of one pixel per metre of distance (fov eases per shot, so set every frame)
this.grassUniforms.uPx.value = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / this.renderer.domElement.height;
```

```glsl
// vertex, after L427 (declare uniform float uPx; varying float vCov;)
float wMin = uPx * dcam;              // world width of one pixel at this blade
vCov = position.x == 0.0 ? 1.0 : min(w / max(wMin, 1e-5), 1.0);
w = max(w, wMin);
// fragment, after L507
diffuseColor.a = max(vCov, 0.25);     // A2C: 4 samples, 5 levels
```

- **Gain:**
  - Desktop: small to medium (less crawling of seed stems and tips at 10-26 m while the wind blows).
  - Landscape phones at DPR 1: medium to large, because most far blades are under 1 px there.
- **Cost:** a few ALU per vertex, and a little more fill from the 1 px minimum. A2C is close to free with MSAA on both desktop and mobile tilers.
- **Risk:** low-medium.
  - A2C can show a fine stipple. The `max(vCov, 0.25)` floor limits that.
  - On a context without MSAA, A2C does nothing and blades draw opaque, as now.
  - Check that nothing downstream reads scene alpha. Bloom and OutputPass ignore it.
  - Alternative without A2C: blend the blade colour toward the ground canopy colour by `1 - vCov`. That needs the canopy colour (`big`, L275) per blade, which is 5 more noise lookups per vertex.

### R8. Geometry option: a far ring of comb clumps from 22 to ~60 m

- **Where:** a new mesh built in `buildGrass()` (or a `buildFarGrass()` called from L189), updated in `update()` next to L620.
- **What:**
  - Each instance is a "comb": 5 spikes from one base strip, 11 vertices and 5 triangles, about 1 m wide and 0.5-1.0 m tall. It faces the camera around Y.
  - Instances are mod-wrapped in a square tile (half-size 64 m) around the focus, as the blades are (L400-402).
  - Instances inside the R2 edge radius `er` or past ~60 m (ragged too) collapse off-screen, as at L416.
  - Wind uses the same gust formula as L429.
  - Colour is the canopy palette (L276-277) evaluated per vertex, so it matches the ground exactly, with a darker base and lighter tips.
  - Instance counts: about 3000 on `low` and 6000-9000 on medium/high (scale with `Q.grass`).
- **Gain:** the 26-60 m band gets real vertical texture and occlusion, about 15-23 px tall on desktop. This is the only option that truly removes the band. Beyond ~60 m R2's texture takes over.
- **Cost:**
  - About 33k vertices on `low`, roughly +12 % of the blade vertex work.
  - The collapsed instances in the tile's hole and corners waste about 40 % of vertex invocations, but each costs only the early return.
  - Fill is small; small triangles cost more on mobile.
  - Estimated +4-8 % frame time on `low`.
- **Risk:** medium.
  - It needs its own small shader.
  - The comb silhouette can look repetitive. Vary the spike heights per instance hash.
  - It must match the blades' colour where it overlaps them at 22-26 m.

### R9. Geometry option: a grass fringe on the hill skylines

- **Where:** `buildHills()` after L538, as a child mesh of `this.hills`, so it follows the focus.
- **What:**
  - For each of 720 azimuths, march d from 180 to 1400 m and keep the point with the largest elevation angle `atan((h - 1.6) / d)` seen from the centre. That point is the skyline.
  - Stand a 2-3 m tall quad strip there, facing the centre.
  - Fragment: coverage noise along the top edge (A2C or alpha test), the hill colour, and a backlit glow `c*c*2.2*fwd` when the sun is behind.
- **Gain:** small to medium. Skylines lose the CG mesh edge and glow at golden hour.
- **Cost:** about 1440 triangles and a thin strip of fill. Free on both.
- **Risk:**
  - Medium-low. The camera orbits up to about 10 m from the focus, which shifts the skyline by a negligible amount at 500 m or more.
  - Nearer ridges in front of the skyline do not get a fringe.

### Not recommended

- **Shells:** wrong for a 2-4° view.
- **Parallax occlusion mapping:** too many steps at grazing angles, and no silhouette.
- **Octahedral impostors:** meant for trees, not a continuous grass canopy.
- **Habel implicit slices:** possible as a desktop-only experiment after R2 and R8, if the band still shows.

## Changes

none (research only)

## Verification

**Read:**
- `src/world/World.js`, in full twice. The second read was the current 662-line version; it had changed during the research, and all line numbers above come from it.
- `src/main.js`: QUALITY L36-39, renderer L50-54, camera L67, composer target with `samples: 4` L74, bloom L78, stats L180/L374.
- `docs/RESOURCES.md` §6 (sources already used, not repeated here as findings).
- `docs/HANDOVER-PROTOCOL.md`.
- three r187 sources in `node_modules/three`:
  - `WebGLPrograms.js` L272 (OPAQUE is off when `alphaToCoverage` is set);
  - the alphatest and opaque chunks;
  - WebGLState's alpha-to-coverage toggle;
  - Sky.js cloud uniforms.
- Screenshots in the session scratchpad (`a7-desktop-medium-wide.jpg`, `sheet-a7.jpg`, `a7-pixel-low-orbit.jpg`). I measured luminance and contrast with PIL (table in Findings §0).
- github.com/simondevyoutube/Quick_Grass and github.com/GarrettGunnell/Grass: top-level file lists only (read); neither had far-field specifics.

**Not read:**
- Every other source in this file was seen only as a search summary. hexaquo.at, projet.liris.cnrs.fr, gpuopen.com and alexlaverty.github.io failed DNS from this session.
- `gh api` returned 403 for repositories not attached to the session. I did not attach any, because this is research only.
- No paper PDFs were read: Boulanger, Habel, Lengyel, Perbet & Cani, Jahrmann, Rahman 1993.

**Not done:**
- No code was run or changed.
- All GLSL/JS sketches above are untested.
- All costs are estimates from noise-lookup counts, not measurements.
- The RPV numbers (k 0.78, g −0.1) come from the Eradiate documentation summary, not the original table.

## Open questions

1. **Cloud shadows near the horse (R3):** should the near field go into shadow too? The full fix evaluates the same `wCloud` in JS at the horse each frame, scales `this.sun.intensity` by it, and drops the 40-120 m fade. That needs a JS port of `wHash`/`wNoise`/`wFbm3`; float32 against float64 gives a small mismatch, which the smooth noise hides. Is the owner happy with "clouds only on the far field" as a first step?
2. **A2C or colour blend for sub-pixel blades (R7):** A2C is cheaper but can stipple. Should it be judged on a phone screenshot first?
3. **Geometry budget:** is about +5-8 % frame time on `low` for the comb ring (R8) acceptable, or should R8 run only on medium/high?
4. **Haze on the hills (R6):** the shared HAZE_K makes the hills at 1 km somewhat hazier (fogF 0.47 → 0.56). Should they stay as visible as now? If so, K ≈ 0.4 plus the height term.
5. **Hills follow the focus while the ground and clouds are world-fixed:** is that acceptable once R3/R4 put world-space patterns on the hills? Shadows and waves would drift over the hills at the horse's speed during a gallop.
6. **Long sessions (outside this task):** the noise arguments grow with `uTime` (L283, L429). After a few hours fp32 precision will coarsen the gust and cloud noise. Should time wrap?
