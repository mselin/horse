# Grass / prairie realism research (horse scene)

Status: COMPLETE (2026-11-29).

World.js was being rewritten by someone else while this research ran (last seen at 22:47). The recommendations are
checked against that working copy: items it already has are marked DONE, and the rest are still open.

## Assignment (verbatim)

Research how the grass / prairie in the horse scene (/home/user/horse, three.js r187, WebGL2) could look more realistic, with techniques that fit its existing instanced-blade grass and stay fast on phones (30 000 blades on `low` quality, software-ish mobile GPUs). Produce a prioritised list of concrete changes with shader-level detail (formulas, typical constants, colours), each with its source and its rough cost.

## Findings

Only github.com could be fetched. al-ro.github.io, hashnode.com and cainrademan.github.io failed DNS (not on the
allowlist), so those are "from search summary" or were read through their GitHub source.

**F1. Ghost of Tsushima** (GDC 2021, Eric Wohllaib), https://gdcvault.com/play/1027214 (from search summary).
- Cubic Bezier blade: position and normal come from the curve. 15 verts at high LOD, 7 at low.
- The normal is offset along the width. Edge-on blades are stretched horizontally in view space.
- Voronoi clumps drive height and facing. Far away: fewer but wider blades, and short grass folds into two blades.
- About 83k blades in ~2.5 ms (a secondhand figure).

**F2. GodotGrass**, https://github.com/2Retr0/GodotGrass, grass.gdshader and ground.gdshader (fetched).
- Thickening: `pow(1-abs(dot(N, normalize(blade-cam))), 4)*abs(x)` added to view-space x.
- Widening: `x *= 1 + min(pow(0.033*d, 4), 75)`.
- Normals: yawed by `mix(-0.12,0.12,uv.x)*PI`, then blended toward up with distance.
- Colour: base (0.05,0.2,0.01), tip (0.5,0.5,0.1), `mix(base,tip,h^4)`. AO: `mix(0.1,1,h*h)`.
- SSS: `max(-dot(V,L),0)*0.5`, colour (1,0.75,0.1). Diffuse: `pow(4,N·L)/4`. Anisotropic specular 0.85.
- Ground albedo goes from `base*0.05` near to `mix(base,tip,0.5)*0.5` far, blended by `min((0.01*d)^2, 1)`.

**F3. Unity-Grass** (Cain Rademan), https://github.com/cainrademan/Unity-Grass (README fetched).
- 15-vertex Bezier blade and Voronoi clump parameters.
- Rounded normals that blend to the terrain normal far away, which stops specular sparkle.
- Edge-on blades re-rotated toward the camera. AO by blade length, faded with distance.
- **Distant terrain colour is blended toward the grass-top colour** so the field looks dense.

**F4. al-ro grass** (three.js), https://github.com/al-ro/al-ro.github.io/blob/master/projects/grass/grass.js (fetched).
- Constants: ambient 0.7, diffuse 1.5, translucency 1.5, specular 0.5, shininess 256.
- Back faces: `-N·L*1.5` plus forward scatter `pow(dot(-V,L),16)`. Base AO: `mix(0.35*vec3(.1,.25,.02), col, h)`.
- **The ground is dark grass colour, so the gaps read as grass.** 100k blades on desktop, 10k on mobile.

**F5. SimonDev Quick_Grass** (three.js), https://github.com/simondevyoutube/Quick_Grass, public/shaders/grass-lighting-
model-vsh.glsl and -fsh.glsl (fetched).
- Thickening: `k = easeOut(1-vdn,4)*smoothstep(0,.2,vdn)`, `mv.x += k*(xSide-.5)*width*.5`.
- Normals: rotated ±0.3π across the width, blended 0.25 toward up.
- Colour: base (.02,.075,.01), tip (.65,.8,.25)–(.8,.9,.4), gradient `easeIn(h,4)`.
- AO: `mix(mix(1,.25,density),1,easeIn(h,2))`. Wrap diffuse: `(N·L+.5)/1.5`. Backlight: `saturate((V·-L+.5)/1.5)*.5`.

**F6. Others** (from search summary).
- BotW: no official breakdown. A V-shaped multi-blade model gives more volume per instance, and far cards pop
  (https://publish.obsidian.md/xybre/3.+Reference/Creative/Development/Gamedev/Visuals/Shaders+-+Grass+and+Foliage;
  MIT re-creation daniel-ilett/shaders-botw-grass).
- Acerola: a Unity series on instancing, culling and chunking; no constants found. James Smyth: only a secondhand
  mention (https://gbanga.com/?p=38138). Nitash: nothing found.
- Wind: world-position phase plus a squared low-frequency gust noise along the wind. Sources: Unity SRP Wind.hlsl, the
  Knowles SIGGRAPH 2015 poster
  (https://history.siggraph.org/wp-content/uploads/2022/10/2015-Poster-48-Knowles_Increasing-realism-of-animated-grass-in-real-time-game-environments.pdf),
  and https://captainproton42.github.io/2DGrassShaderDemo/.

**F7. Real dry late-summer prairie or steppe at low sun** (from search summary).
- Bluestems tint bronze, copper and red-purple from late summer
  (https://extension.illinois.edu/blogs/garden-scoop/2018-10-25-fall-color-native-grasses-and-their-ornamental-uses,
  https://extension.psu.edu/add-grasses-to-your-landscape-with-big-bluestem-and-little-bluestem,
  https://conps.org/big-and-little-bluestems-not-so-blue-in-fall).
- Turkeyfoot heads are purple-bronze, and Indiangrass plumes are gold. Stipa has silvery awns that fade to buff
  (https://wikiwand.com/en/Stipa_pennata, rhs.org.uk). Forbs: goldenrod (yellow), blazing star (purple), yarrow (white).
- Dry grass reflectance rises from blue to red, so R > G >> B
  (https://pubs.usgs.gov/of/2003/ofr-03-395/DESCRIPT/V/golden_dry_grass.gds480.html; no numbers obtained).
- Backlit grass and seed heads glow gold at the rim (https://gardeninggonewild.com/back-light-and-grasses/).

| Name | sRGB | Linear |
|---|---|---|
| Straw tip | #CCB27A | (.604,.445,.195) |
| Golden tan | #B8934F | (.479,.292,.078) |
| Olive mid | #8F8A55 | (.275,.254,.091) |
| Base green | #556B2F | (.091,.147,.028) |
| Dark olive base | #3E4A22 | (.048,.068,.016) |
| Seed brown | #5A4632 | (.102,.061,.032) |
| Bluestem copper | #8C4A2F | (.262,.068,.028) |
| Turkeyfoot bronze | #6B3F3A | (.147,.050,.042) |
| Feather silver | #D8D3C4 | (.687,.651,.552) |
| Soil under canopy | #4A3D2E | (.068,.047,.027) |
| Yellow / purple / white flower | #E3B43A / #8E5AA8 / #E8E4D8 | (.768,.456,.042) / (.270,.102,.392) / (.807,.776,.687) |

**F8. Canopy optics** (from search summary).
- Gap fraction: `P(θ) = exp(-G·Ω·LAI/cosθ)`, with G ≈ 0.5 for random leaf angles.
- Shortgrass peak LAI is 0.55 in a dry year (https://agris.fao.org/search/en/records/65df2e5263b8185d9cab657c).
- Hotspot: the canopy is brightest with the sun straight behind the viewer, because no shadows are visible
  (https://umb.edu/spectralmass/terra_aqua_modis/modis; Hapke form in
  https://ntrs.nasa.gov/api/citations/19970021464/downloads/19970021464.pdf).

**F9. Fog.** Inigo Quilez's "better fog", from memory (not fetched):
`mix((.5,.6,.7), (1,.9,.7), pow(max(dot(ray,sun),0),8))`. The Mie glow depends on the view–sun angle
(https://godotshaders.com/shader/freemans-sky-shader/).

**F10. Alpha-to-coverage** (https://en.wikipedia.org/wiki/Alpha_to_coverage, search summary).
- It needs MSAA; 4× gives 5 coverage levels, and it can band.
- r187 alphatest_fragment with A2C uses `smoothstep(aT, aT+fwidth(a), a)` and still discards at 0 (read in
  node_modules). Hashed alpha (https://research.nvidia.com/sites/default/files/pubs/2017-02_Hashed-Alpha-Testing/
  Wyman2017Hashed.pdf) was not fetched.
- discard defeats early-Z and hidden-surface removal on tile-based phone GPUs.

**F11. Analysis of this scene** (World.js, main.js and the r187 chunks).
- Coverage: the two tiles give ≈34 blades/m² within ±10 m and ≈6/m² beyond (`low`). A 10 m sight line through the
  outer tile hits few blades, so the mid-distance is mostly ground pixels, and the ground has to look like the canopy.
- Pixel width: a 2 cm blade is ≈12.5/d px wide at dpr 1 in a 390 px-tall landscape view (FOV 38°), or ≈27/d px in
  844 px portrait. The ×2.2 far widening gives only ≈1.1 px at 22 m in landscape.
- Colour match:
  - The blades seen at a grazing angle (≈.55 tip + .35 mid + .1 low, with AO) are linear (.46,.35,.15)–(.58,.46,.25).
  - The ground "canopy" is (.40,.30,.13)–(.56,.43,.20) × `mix(.72,1,dens)`: close, slightly darker.
  - Looking toward the sun, the blades get GRASS_LIGHT's forward lobe (up to ≈2.8× the Lambert peak in a ~30° cone),
    but the ground only gets Lambert, so the tile edge shows a step.
- Fog mismatch:
  - The ground and hills use HAZE_FRAGMENT: `1-exp(-0.55·ρ·d)`, mixed toward a sun-tinted haze.
  - The grass uses the stock FogExp2 `1-exp(-ρ²d²)` toward fogColor, with ρ = .0021.
  - At 30 m: ground 3.4 %, blades 0.4 %, in different colours.
- Vertex cost: 9 vertices × 30k = 270k vertices per frame, ≈29 wHash each (5-octave wFbm). All of it is constant per
  blade, and culled blades (h = 0) still run the whole shader.
- Ground fragment cost: about 27 value noises per pixel. The bump costs 3 × wFbm even where it is faded to 0.
- The shadow already multiplies directLight.color before RE_Direct, so translucency is shadowed. The sun is at
  ≈10.2° (sin .177).

## Recommendations (prioritised)

DONE in the working copy, keep:
- Face normals with bend tilt and rounding; up-blend 0.25→0.85.
- GRASS_LIGHT back, forward and sheen terms.
- Clumps with outward lean, two tiles, and far thinning and widening.
- Seed stems and flowers; gusts with brightening on grass and ground.
- Edge-on thickening ×1.2.
- Distance-blended ground canopy sharing the blades' patch thresholds.
- Sun-tinted haze on the ground and hills.

**R1. Match the ground to the blades toward the sun, and fog them the same way.** This removes the tile-edge step.
- (a) Ground forward glow. In buildGround, replace `#include <lights_lambert_pars_fragment>` with a copy of
  GRASS_LIGHT whose direct term is:
  ```glsl
  float nl = saturate(dot(geometryNormal, directLight.direction)); vec3 c = material.diffuseColor;
  float fwd = pow(saturate(dot(-geometryViewDir, directLight.direction)), 5.0) * 1.6;
  reflectedLight.directDiffuse += directLight.color * BRDF_Lambert(nl*c + (c*c*2.2 + c*0.25) * fwd * 0.8 * gCover);
  ```
  `gCover` is a global float set in color_fragment: `far` today, or `1-gap` from R4. The 0.8 is thinTip at the mean
  canopy height. Cost: ≈10 ALU per ground pixel.
- (b) Give the grass HAZE_FRAGMENT too.
  - In the vertex shader, add `varying vec3 vWPos;` and `vWPos = gp;`.
  - Add HAZE_PARS, give the grass material `this.hazeUniforms`, and replace `#include <fog_fragment>`.
  - Cost: ≈15 ALU per blade pixel.
- Source: F2/F3/F4 (the ground matches the grass) and F11.

**R2. Split the base darkening into sun penetration (direct) and sky AO (indirect).** This gives golden lit tips and
shaded bases at low sun.
- Vertex: `vGUp.y = exp(-uCanopyK * dens * (1.0 - t) / max(uSunSin, 0.1))`. vGUp.y is unused in the fragment shader
  today.
- Uniforms: uCanopyK = 0.35, and uSunSin = sunDir.y, set in setTimeOfDay.
- Fragment:
  - GRASS_LIGHT multiplies its direct term by vGUp.y.
  - RE_IndirectDiffuse multiplies by `mix(0.5, 1.0, smoothstep(0.0, 0.6, vGH))`.
  - Line 401's `mix(0.45,1,..)` softens to `mix(0.8,1,..)`.
- Values at a 10° sun: base 0.14, mid 0.37, t=.85 0.74. At noon the base is 0.67.
- Cost: 1 exp per vertex. Source: F8 (Beer–Lambert), plus the AO forms in F2/F3/F5.

**R3. Phone budget.** Do (a)–(c) first; the gains are estimates.
- (a) Early-out. Compute dcam, thin and the corner fade before any noise. If the blade is culled,
  `{ gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }`, which degenerates the triangle. This skips ≈30–40 % of the
  vertex work. The `dens < .02` test stays after the fbm.
- (b) A 3-octave wFbm3 for patchN in both grass and ground, so they still match. It saves 8 of ≈29 hashes per vertex
  and 8 per ground pixel.
- (c) Ground bump: wrap it in `if (far < 0.99)`. Better, use one wFbm with `dHdxy = vec2(dFdx(h0), dFdy(h0))` in a
  copy of r187's perturbNormalArb (it is only compiled under USE_BUMPMAP). Saves 10–15 noises per far pixel.
- (d) Minimum pixel width instead of the fixed ×2.2: `w *= clamp(1.3*dcam/(0.02*uPxPerM1), 1.0, 4.0)`, where
  `uPxPerM1 = bufferHeight/(2*tan(fov/2))`, set on resize. Less shimmer on landscape phones.
- (e) Only if vertex-bound: wpos changes only when an instance wraps, so per-blade noise could be cached on the CPU with
  addUpdateRange. This is a big refactor.

**R4. View-angle gap fraction instead of distance `far`** (optional ground upgrade). It also holds for a high camera
(up to 30 m away), which sees more soil.
- `float gap = exp(-0.55*dens/max(normalize(cameraPosition - vWPos).y, 0.03)); c = mix(canopy, c, gap);`
- Camera at 1.6 m: gap .58 straight down, .31 at 3 m, .03 at 10 m.
- Cost: 1 exp per pixel. Source: F8, with G·LAI = 0.5·1.1.

**R5. Flower and seed heads facing the camera.** Flat heads with random facing are edge-on about half the time. Before
gp, add `if (kind > 0.5 && t > 0.6) { across = vec2(-toC.y, toC.x); face = toC; }`, where
`toC = normalize(cameraPosition.xz - wpos)`. Cost: negligible. Source: F3.

**R6. Palette accents** (zero cost; F7 colours).
- Bluestem: `float bs = step(0.88, fract(cr*7.31));`, then `tip = mix(tip, vec3(.36,.15,.07), .35*bs)` and
  `mid = mix(mid, vec3(.26,.07,.03), .3*bs)`. About 12 % of clumps turn bronze.
- Seed heads by rb: 40 % straw-brown (as now), 30 % turkeyfoot (.15,.05,.04)*1.3, 30 % feather silver (.69,.65,.55).
  The pale heads then glow when backlit, through the existing `c*c*2.2 + .25c`.
- Keep the flowers rare and in patches, for example only where `wNoise(wpos*.15) > .6`.

**R7. Hotspot.** Multiply both the ground and the grass direct terms by:
```glsl
float cg = dot(geometryViewDir, directLight.direction);   // 1 = sun straight behind the viewer
float hot = 1.0 + 0.3 / (1.0 + sqrt(max(1.0-cg,0.0)/(1.0+cg)) / 0.06);  // Hapke-like, B0 .3, h .06 (by eye)
```
With the 10° sun behind a 1.6 m camera, the spot sits ≈9 m ahead. Cost: ≈8 ALU. Source: F8.

**R8. Minor:** DOUBLE_SIDED also flips the rounding term, so back faces read as cupped (fine for a leaf). To fix it,
pass the view-space `across*position.x*1.4` as a varying and add it after normal_fragment_begin.

**R9. Keep as is:**
- Opaque blades on the 4× MSAA target, with no alphaToCoverage. A2C is only for future alpha cards
  (`alphaToCoverage: true, alphaTest: .5`). Source: F10.
- Grass castShadow false: casting would be another 270k-vertex pass. receiveShadow is fine.

## Open questions

- Hosts to allow for full fetches: al-ro.github.io, hashnode.com and cainrademan.github.io (failed DNS), plus
  iquilezles.org and pubs.usgs.gov (not tried). The GoT figures are secondhand.
- The tips (.6–.74 linear) are at the bright end, and no GDS480 numbers were found. If albedo drops, retune exposure
  .62.
- The hotspot and haze constants, and G·LAI .55, are by eye: check screenshots facing the sun and facing away from it.
- No target phone or frame budget is known. Measure whether `low` is vertex- or fill-bound (hide the grass, disable the
  bump) before R3(e).
- World.js is still being edited: re-check line 401 and the injection points before applying anything.
