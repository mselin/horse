# Research: drawing grass and landscape to long distances

Research report from 2026-12-22, made against `main` at 87ca54e (#45); file:line references are as
of that commit, and links into this repository are pinned to it. It surveys how games and web
projects draw grass and open ground out to the horizon, sets that against what
[`src/world/World.js`](../../src/world/World.js) does, and ranks what could be changed. Nothing here
is implemented and no code was changed for it. The ranked list across all areas is
[`docs/IMPROVEMENTS.md`](../IMPROVEMENTS.md).

## Scope

The owner's request of 2026-12-22: "Next lets research for grass and other outside environment
drawing. Somehow many games seem to have a good way of dealing how to draw to long distances, lets
research that topic."

Five areas were researched: grass and ground cover at distance; terrain and far-field geometry;
atmosphere and image stability (haze, shadows, anti-aliasing, depth); web implementations in
three.js and WebGL, with their licences; and the present scene, read from the code and from one
smoke-test frame.

Limits of this report:

- Only github.com could be read in full from the research environment. Talks on shipped games and
  most papers are known from search summaries only, and are marked.
- Nothing new was measured. The scene figures are the repository's earlier measurements plus one
  software-rendered `low` frame; there is no real GPU, no phone and no moving camera behind them.
- Every byte cost is an estimate; `npm run test:size` gives the real number.
- The working notes behind the report (five files, about 490 kB) are not in the repository. Where
  the text says "the notes" or "the scene notes", it means those files. Two comparison tables from
  them are kept in the [appendix](#appendix-surveyed-web-projects).

## Summary

**No surveyed game or web project draws grass blades to the horizon: every one stops its blades
between about 50 m and 290 m and makes the terrain itself read as grass before the blades run out.**
Long draw distance is therefore a hand-over, not a longer blade range: blades thin in a fixed order
and shrink into the ground, the ground reaches the blades' average colour first, per-blade contrast
(normals, colour variation, root darkening) fades by world distance, and haze that ends at the sky's
own colour hides where the geometry stops. The horse scene already implements most of the near half
of this recipe, including a view-angle gap term on the ground that no surveyed source has. Its
weakness is the band between the blades' end (26–53 m, by quality tier) and the hills (180 m–1.4
km): in the one usable screenshot the mean colour carries across but fine contrast falls from 9–12.5
to 0.4–0.5 within about 60 image rows, the far "comb" cards add almost no measurable texture, and
the hills read as pale domes. The two top-ranked proposals are shader-only edits that fit the
roughly 1.9 kB of JavaScript budget left on main: fade the blades' own colour variation into the
canopy colour before they end, and give the far plain low-frequency structure that survives the
pixel footprint. Three things are unknown and should be measured before any larger work: shimmer in
motion (no video exists), frame time on a real GPU or phone (never measured), and why the hills look
paler than the haze formula predicts. The only change that would give the far field more screen
area, real relief on a ring-shaped terrain mesh, is also the most expensive and needs a deliberate
budget raise.

## Reading the marks

This report keeps the trust marks of the research notes it is built on. A linked claim with no mark
was read in full on GitHub by the notes' researchers (source code, engine documentation, or a paper
mirrored in a repository) or, for the horse repository, read in the local checkout. **(search
summary)** marks a claim known only from a web-search result summary; the page itself was not read,
so its wording and numbers are unconfirmed. **(inference)** marks arithmetic or judgement made by
the notes' researchers, and **(this report's inference)** marks arithmetic, code reading or
judgement added during synthesis; neither is a source's finding. Repository links point at
[mselin/horse](https://github.com/mselin/horse): `src/` lines are pinned to main at `87ca54e`, where
`src/world/World.js` is identical to the branch `firefox-fixes` at `2dacae4` that the scene notes
describe; README and handover lines that differ on main are pinned to the branch. Main additionally
has adaptive resolution
([src/adaptive.js](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/adaptive.js#L15))
and the 254 kB budget, and its `src/main.js` line numbers sit about three lines below the branch's.

## Every surveyed system stops its blades within 290 m and paints the ground as grass

### Blades thin and simplify in three or four steps, then end

The published systems agree on the shape of the chain and roughly on its distances. GodotGrass draws
5 m tiles to a 200 m radius in five rings: full density under 12 m, half under 40 m, a quarter under
70 m with a low-vertex blade, a tenth under 100 m and one fiftieth out to 200 m
([GodotGrass](https://github.com/2Retr0/GodotGrass)). threejs-grass uses four levels written as
distance, density and segments, `{8,1,5}`, `{25,0.25,3}`, `{60,0.06,2}` and `{120,0.03,1}`, with a
200 m maximum distance that "fades over the last 15%" ([threejs-grass
README](https://github.com/AskAlice/threejs-worldgen/blob/main/packages/grass/README.md)).
DrusnielGrass draws segmented blades to 6 m and one-triangle blades from 7 to 16 m, cross-fades to
patches at 20–36 m, hands over to impostors at 46–62 m, and fades the impostors into the terrain at
272–288 m ([DrusnielGrass](https://github.com/danielsobrado/DrusnielGrass)). Quick_Grass, a three.js
`WebGLRenderer` project, uses 10 m patches of 3,072 blades, swaps to a one-segment blade at 15 m and
**ends all grass at 100 m** ([Quick_Grass
constants](https://github.com/simondevyoutube/Quick_Grass/blob/6b56164272f213e353a4045d1439d071d5a968cd/src/base/render/grass-component.js#L27-L38)).
terra's presets run from 20,000 blades within 50 m ("mobile") to 500,000 within 175 m ([terra
app.ts](https://github.com/spacejack/terra/blob/ed8d04dfc52874fbd1489ac7a39638092619a618/src/app.ts#L17-L21)),
and a Unity mobile example draws one camera-facing triangle per blade to 125 m on an Adreno 612 and
75 m on an Adreno 506 ([NiloCat
example](https://github.com/ColinLeung-NiloCat/UnityURP-MobileDrawMeshInstancedIndirectExample)).
Read together, the boundaries cluster at about 8–15 m (fewer segments), 25–40 m (density down to a
quarter or less), 40–60 m (single triangles, quads or cards) and 100–280 m (grass ends and terrain
carries it) **(inference)**.

Large commercial games appear to follow the same chain, but the evidence here is thin and none of it
was read at the source. Far Cry 5's terrain talk is summarised as "The last LOD highlighted here
only needs to have much simpler grass quads that match the terrain height and color" **(search
summary)** ([GDC 2018
slides](https://media.gdcvault.com/gdc2018/presentations/TerrainRenderingFarCry5.pdf)). A lecture
deck describes a 15-vertex near blade, a 7-vertex far blade and far grass replaced by a terrain
texture **(search summary; the snippet does not name the game, and the notes attribute it to Ghost
of Tsushima)** ([lecture
deck](https://projet.liris.cnrs.fr/origami/topics/gdl/gdl_talk_49/GDL26.03_2025.pdf)). Boulanger's
paper and thesis use blade geometry near, lit slices in the middle band and a ground texture far
away **(search summary)** ([Boulanger et al.](https://inria.hal.science/inria-00087776v1)). The
notes could not read metre distances for Horizon Zero Dawn, Far Cry 5, The Witcher 3, Battlefield,
Ghost of Tsushima or Genshin Impact, so nothing below rests on them.

### Two kinds of fade survive forward rendering without temporal anti-aliasing

How a blade leaves matters more than where. The first workable mechanism is **shrinking the blade's
height to zero**, so its triangles degenerate and nothing is discarded or blended: Quick_Grass
scales blade height down from 15 m to 100 m and uses no alpha fade ([Quick_Grass vertex
shader](https://github.com/simondevyoutube/Quick_Grass/blob/6b56164272f213e353a4045d1439d071d5a968cd/public/shaders/grass-lighting-model-vsh.glsl#L55-L68)).
The second is **removing blades in a fixed random order while widening the survivors**: "blades are
removed one by one in a fixed random order. Thinning never pops and never reshuffles. Remaining
blades get wider so coverage stays constant." ([threejs-grass
README](https://github.com/AskAlice/threejs-worldgen/blob/main/packages/grass/README.md)).
GodotGrass also widens blades with distance to make up for falling density
([GodotGrass](https://github.com/2Retr0/GodotGrass)), and the Unity mobile example widens them to
hide sub-pixel flicker ([NiloCat
example](https://github.com/ColinLeung-NiloCat/UnityURP-MobileDrawMeshInstancedIndirectExample)).
terra fades blade alpha instead ([terra grass
shader](https://github.com/spacejack/terra/blob/ed8d04dfc52874fbd1489ac7a39638092619a618/public/shader/grass.frag.glsl#L21-L24)).
The third family, dithered or hashed cross-fades, is what Unity's URP uses for LOD cross-fade
([LODCrossFade.hlsl](https://github.com/Unity-Technologies/Graphics/blob/master/Packages/com.unity.render-pipelines.universal/ShaderLibrary/LODCrossFade.hlsl)),
and Godot's manual says its dither fade is noisy without temporal anti-aliasing ([Godot visibility
ranges](https://github.com/godotengine/godot-docs/blob/master/tutorials/3d/visibility_ranges.rst));
three.js's own `LOD` object has no cross-fade at all
([LOD.js](https://github.com/mrdoob/three.js/blob/r187/src/objects/LOD.js)). Shrink-to-zero and
fixed-order removal are the two that suit a forward renderer with MSAA and no temporal pass
**(inference)**, and the horse scene already uses both.

Where one blade shape replaces another, two rules recur. Quick_Grass blends the detailed blade's
shape, colour and normal into the simple blade's between 7.5 and 15 m, before the mesh swap at 15 m,
so the swap itself changes nothing visible ([Quick_Grass vertex
shader](https://github.com/simondevyoutube/Quick_Grass/blob/6b56164272f213e353a4045d1439d071d5a968cd/public/shaders/grass-lighting-model-vsh.glsl#L55-L68)).
DrusnielGrass states the second rule outright: "Density changes and representation changes must not
share a boundary. Stacking them makes a single radius carry every discontinuity at once."
([DrusnielGrass](https://github.com/danielsobrado/DrusnielGrass)).

### The ground turns grass-coloured first; the blades end second

Every project that hides its grass edge does it in the same order. terra changes its ground from
dirt to grass between 0.2 and 0.65 of its grass-fog distance ([terra terrain
shader](https://github.com/spacejack/terra/blob/ed8d04dfc52874fbd1489ac7a39638092619a618/public/shader/terrain.frag.glsl#L45-L52))
and fades blades later, so the ground is already about three quarters grass-coloured when the first
blade begins to fade **(inference)**; its readme says the result "looks better than my original
approach which had much more noticable pop-in when silhouetted against the sky" ([terra
readme](https://github.com/spacejack/terra/blob/ed8d04dfc52874fbd1489ac7a39638092619a618/readme.md#L47-L51)).
The same author's earlier poaceae spells the idea out: "I used two types of fog, applied to both the
grass and the textured ground plane. First we fade to a grass colour, so that the blades and ground
blend into a common colour, obscuring the back edges of the square patch. Then I apply a more
distant atmospheric fog…" ([poaceae
readme](https://github.com/spacejack/poaceae/blob/3b34ef4e642af14fe30e97c67733afc614229fbf/readme.md#L84)).
Quick_Grass shades its terrain as grass from 50 to 100 m and fades blade-root occlusion from 25 to
50 m ([Quick_Grass terrain
shader](https://github.com/simondevyoutube/Quick_Grass/blob/6b56164272f213e353a4045d1439d071d5a968cd/public/shaders/terrain-lighting-model-vsh.glsl#L53-L65)).
GodotGrass's ground is nearly black under the near grass and reaches the blades' far colour at 100 m
through the same light function as the blades ([GodotGrass](https://github.com/2Retr0/GodotGrass)).
threejs-grass fades its soil toward the meadow colour as density falls: "Otherwise a dark band shows
through the thinning." ([threejs-grass
README](https://github.com/AskAlice/threejs-worldgen/blob/main/packages/grass/README.md)). None of
the surveyed sources uses a view-angle gap fraction for how much ground shows between blades
**(inference)**; the horse scene's Beer–Lambert term is ahead of them on this point.

### Per-blade contrast must fade by world distance, not by layer

Geometry is the smaller half of the mismatch between layers; shading is the larger. Unity-Grass
reports that "Even with temporal anti-aliasing the grass can be very grainy and aliased at
distance", and answers by blending blade normals to the surface normal, fading root occlusion with
distance and blending distant terrain colour to the grass tip colour
([Unity-Grass](https://github.com/cainrademan/Unity-Grass)). GodotGrass mixes both albedo and normal
toward one uniform value with distance, commenting "Color becomes more uniform as distance
increases" ([GodotGrass](https://github.com/2Retr0/GodotGrass)). folio-2025 goes furthest: its
blades take the terrain's own colour node and an up-pointing normal ([folio-2025
Grass.js](https://github.com/brunosimon/folio-2025/blob/70764a94756cc4de564e493c8ba46c4b5fe03ed1/sources/Game/World/Grass.js#L131-L137)).
DrusnielGrass measured what happens otherwise: one layer shaded per vertex came out "22.8% darker"
than its per-fragment neighbour and showed as a ring, which produced the rule "Shading schedules are
keyed to world distance, never to a LOD boundary. A blade at a given distance must be lit the same
way whichever layer draws it." ([DrusnielGrass](https://github.com/danielsobrado/DrusnielGrass)).
The web survey condenses this into two working principles, both **(inference)**: a far field whose
blades all return nearly the ground's colour cannot shimmer even if it aliases geometrically, and
individual blades are worth drawing only while they are wider than about a pixel. For crop rows,
threejs-grass applies the same thought to the ground: canopy rows are "filtered by the pixel
footprint, so they fade to their average instead of shimmering" ([threejs-grass
README](https://github.com/AskAlice/threejs-worldgen/blob/main/packages/grass/README.md)).

What limits a phone is not settled by these sources. threejs-grass caps pixel ratio at 1.5 "because
grass is fill-rate heavy" ([threejs-grass
README](https://github.com/AskAlice/threejs-worldgen/blob/main/packages/grass/README.md)) and one
web grass write-up found overdraw, not triangle count, to be the bottleneck **(search summary)**
([blog](https://aleksandargjoreski.dev/blog/growing-my-grass-shader/)), while the author of
webgl-flowers found vertex shading to be the bottleneck on low-end Android **(search summary)**
([article](https://dev.to/keaukraine/efficient-webgl-vegetation-rendering-4g2g)). No surveyed web
project publishes phone frame times or measures far-row shimmer **(inference)**, so this scene has
to measure its own.

## One static ring mesh reaches the horizon, and sky-coloured haze hides where it ends

### Doubling rings with a vertex-shader morph are the simplest terrain that works

For a height computed in the vertex shader, the simplest proven design is Trigger Rally's. All rings
live in one static indexed geometry drawn in **one call** (`numLayers = 10`, `ringWidth = 7`); cell
size doubles per ring, each ring snaps to twice its own cell size so vertices never slide across the
surface, odd vertices morph onto the coarser grid between 1.5 and 2 ring widths, and only two
uniform arrays change per frame ([Trigger Rally
terrain.js](https://github.com/CodeArtemis/TriggerRally/blob/gh-pages/server/public/scripts/client/terrain.js)).
lod-terrain (MIT, three.js) does the same per tile with a morph region of 0.3 of a tile, at one draw
call per tile
([edgemorph.glsl](https://github.com/felixpalmer/lod-terrain/blob/master/js/shaders/edgemorph.glsl)),
and widens the normal's finite-difference step with the grid spacing
([terrain.vert](https://github.com/felixpalmer/lod-terrain/blob/master/js/shaders/terrain.vert)).
The CDLOD paper's guidance is that the morph "usually covers the last 15%-30% of every LOD range"
([CDLOD paper](https://github.com/fstrugar/CDLOD/blob/master/cdlod_paper_latest.pdf)). O3DE's manual
notes that "First LOD distance impacts the total triangle count more than the total rendering
distance" ([O3DE terrain world
renderer](https://github.com/o3de/o3de.org/blob/development/content/docs/user-guide/components/reference/terrain/world-renderer.md)):
far rings are nearly free in vertices and the far field's cost is per pixel **(inference)**.
Terrain3D computes normals in the fragment shader so that lighting does not change when the mesh
level does ([Terrain3D shader
design](https://github.com/TokisanGames/Terrain3D/blob/main/doc/docs/shader_design.md)). Quadtrees,
GPU-driven culling, tessellation, virtual texturing and hierarchical LOD are overkill for one
procedural plain **(inference)**, and a three.js octahedral impostor bakes a 2048 px atlas of 16×16
views, which sits exactly on the texture ceiling of Firefox's resist-fingerprinting mode
([octahedral-impostor](https://github.com/agargaro/octahedral-impostor)).

For what lies beyond the mesh, Terrain3D lists the three options games use: "An HDR skybox with
mountains built into it", "Mesh mountains made in blender", or "Thick fog obscuring the horizon,
with the camera far clip set just beyond the fog", adding that "Commercial games have used all of
these methods. The first two are the most expensive" ([Terrain3D
performance](https://github.com/TokisanGames/Terrain3D/blob/main/doc/docs/performance.md)). The
horse scene already combines the second and third.

### At eye height a far pixel is centimetres wide and hundreds of metres long

The geometry of a low camera over a plain decides what can be seen at all, and all of it is the
notes' own derivation **(inference)**. A pixel of angular size θ seen from height h covers about d·θ
across the view and d²·θ/h along it; with h = 1.7 m and θ ≈ 0.05° that is roughly **9 cm × 5 m at
100 m and 0.9 m × 520 m at 1 km**. Any isotropic footprint test such as `fwidth` sees the long axis
and removes ground detail early, so what survives at distance is variation tens to hundreds of
metres across, plus the silhouette. The same geometry limits the screen area on offer: ground at
distance d lies atan(h/d) below the horizon, so everything from 100 m to infinity occupies about 20
pixel rows of a 1080-row, 50° view, and the edge of a plane 1.4 km in radius lies 0.07° below the
true horizon against about 0.05° per pixel. A flat plane of a few kilometres is therefore
indistinguishable from an infinite one, extending it buys nothing visible, and "gently rolling
terrain helps greatly because each rise lifts ground into view at a steeper angle" **(inference)**.
Noise should lose each octave through a continuous derivative-based fade, which cannot pop, where a
stepped octave count can **(inference)**, the approach of Quilez's band-limiting article **(search
summary)** ([Quilez](https://iquilezles.org/articles/bandlimiting/)). What the eye uses for depth in
such a view is the texture gradient and aerial perspective, in which distant objects appear "paler,
less detailed, and usually bluer" **(search summary)** ([Wikipedia: Aerial
perspective](https://en.wikipedia.org/wiki/Aerial_perspective)).

### Fog hides the far edge only if it ends at the sky's own colour

three.js's `FogExp2` is one colour and one density applied in the material shader
([fog_fragment](https://github.com/mrdoob/three.js/blob/r187/src/renderers/shaders/ShaderChunk/fog_fragment.glsl.js));
when the scene is drawn to a render target, as it is here, the fog is mixed in linear light and tone
mapping follows in the output pass
([WebGLPrograms.js](https://github.com/mrdoob/three.js/blob/r187/src/renderers/webgl/WebGLPrograms.js)).
Engines add four things to that. Filament integrates exponential height fog in closed form and adds
a start distance, a maximum opacity, a fog colour taken from the image-based light and a sun
in-scattering lobe ([Filament
surface_fog.fs](https://github.com/google/filament/blob/main/shaders/src/surface_fog.fs)). Unity's
HDRP takes the fog colour from a blurred mip of the sky
([AtmosphericScattering.hlsl](https://github.com/Unity-Technologies/Graphics/blob/master/Packages/com.unity.render-pipelines.high-definition/Runtime/Lighting/AtmosphericScattering/AtmosphericScattering.hlsl))
and warns what happens when fog and sky disagree: "Otherwise, a discrepancy occurs between the fog
on the Scene's GameObjects and on the skybox." ([HDRP fog
reference](https://github.com/Unity-Technologies/Graphics/blob/master/Packages/com.unity.render-pipelines.high-definition/Documentation~/fog-volume-override-reference.md)).
Godot's aerial perspective "tints the fog color according to the sky color to better blend the sky
with the background... This can be used in large open world levels to provide a better sense of
depth, or to avoid color discontinuities between the sky and fog colors" ([Godot environment
manual](https://github.com/godotengine/godot-docs/blob/master/tutorials/3d/environment_and_post_processing.rst)).
Bevy separates extinction from in-scattering colour, adds a directional lobe with a default exponent
of 8, and documents Koschmieder's relation `V = -ln(Ct) / beta` for choosing density from a
visibility range ([Bevy
fog.rs](https://github.com/bevyengine/bevy/blob/main/crates/bevy_pbr/src/fog.rs)).

Koschmieder turns "how far can one see" into a number: at a 2 % contrast threshold, a 1 km range
needs β = 3.9e-3 per metre, 2 km needs 2.0e-3, 5 km needs 7.8e-4 and 10 km needs 3.9e-4
**(inference, computed from the cited relation)**. Meteorology calls visibility under 1 km fog, 1–2
km mist and 2–5 km haze **(search summary)** ([Wikipedia:
Visibility](https://en.wikipedia.org/wiki/Visibility)). Two rules follow, both **(inference)**:
because a sky dome is clamped at the horizon, the colour that terrain must converge to is the sky's
colour along the flattened view direction, and geometry must continue until fog is about 95–98 %
opaque or be faded out by force. Cesium separates the two jobs, culling tiles that are in full fog
while scaling the visible density with a separate `visualDensityScalar` ([Cesium
Fog.js](https://github.com/CesiumGS/cesium/blob/main/packages/engine/Source/Scene/Fog.js)). The
physically based alternative is Hillaire's sky-view lookup table of 192×108 texels
([RenderSkyCommon.hlsl](https://github.com/sebh/UnrealEngineSkyAtmosphere/blob/master/Resources/RenderSkyCommon.hlsl));
a 64×64 sky-view table took 0.036 ms on a GTX 1060 in one implementation
([AtmosphereRenderer](https://github.com/AirGuanZ/AtmosphereRenderer/blob/master/README.md)), cheap
enough to rebuild on a time-of-day change, though no phone figure exists.

### Shadows, anti-aliasing and depth all favour removing detail over filtering it

Distant lighting has little room in WebGL2. Bevy's cascade code states "Currently only support one
cascade in WebGL 2" ([Bevy
cascade.rs](https://github.com/bevyengine/bevy/blob/main/crates/bevy_light/src/cascade.rs)), and
three.js adds one shadow-coordinate varying per shadow-casting light
([shadowmap_pars_vertex](https://github.com/mrdoob/three.js/blob/7e89746a687bb88271253698fa108b1dd59825d0/src/renderers/shaders/ShaderChunk/shadowmap_pars_vertex.glsl.js#L21-L24)),
which is how its cascaded-shadow helper spends varyings
([CSM.js](https://github.com/mrdoob/three.js/blob/7e89746a687bb88271253698fa108b1dd59825d0/examples/jsm/csm/CSM.js#L61-L147)).
The cheap substitute is to light the far field with a projected pattern: HDRP casts cloud shadows as
a cookie on the sun light ([HDRP cloud
layer](https://github.com/Unity-Technologies/Graphics/blob/master/Packages/com.unity.render-pipelines.high-definition/Documentation~/cloud-layer-volume-override-reference.md)),
and the far canopy's shading should carry its mean self-shadowing in the shading formula itself
**(inference)**. For image stability, Godot's manual says MSAA does not help alpha-scissor or
specular aliasing, that alpha-to-coverage is effective "without introducing any blurriness", and
that FXAA or SMAA 1x "will not do much against specular aliasing" ([Godot
anti-aliasing](https://github.com/godotengine/godot-docs/blob/master/tutorials/3d/3d_antialiasing.rst));
three.js implements alpha-to-coverage in its alpha-test chunk
([alphatest_fragment](https://github.com/mrdoob/three.js/blob/r187/src/renderers/shaders/ShaderChunk/alphatest_fragment.glsl.js))
and it works only on a multisampled target
([Material.js](https://github.com/mrdoob/three.js/blob/7e89746a687bb88271253698fa108b1dd59825d0/src/materials/Material.js#L401-L409)).
The order of preference without a temporal pass is: do not rasterise sub-pixel blades, hold a
one-pixel minimum width with alpha-to-coverage, use 4× MSAA, and only then scale resolution
**(inference)**.

Depth precision is governed by the near plane, not the far plane ([Godot rendering
limitations](https://github.com/godotengine/godot-docs/blob/master/tutorials/3d/3d_rendering_limitations.rst)).
A 24-bit buffer resolves about z²/(near·2²⁴), which with a 0.1 m near plane is 6 mm at 100 m, 0.6 m
at 1 km and 1.2 m at 1.4 km **(inference)**. Reversed depth needs the optional `EXT_clip_control`
extension
([WebGLCapabilities.js](https://github.com/mrdoob/three.js/blob/r187/src/renderers/webgl/WebGLCapabilities.js))
and logarithmic depth writes `gl_FragDepth` in every fragment
([logdepthbuf_fragment](https://github.com/mrdoob/three.js/blob/r187/src/renderers/shaders/ShaderChunk/logdepthbuf_fragment.glsl.js)),
so moving the near plane is the cheap fix. Banding in smooth sky gradients is treated by dithering
in the last pass ([Filament
inline_dithering.fs](https://github.com/google/filament/blob/main/shaders/src/inline_dithering.fs));
three.js's `dithering` flag acts in the material shader, ahead of any post-processing chain
([dithering_pars_fragment](https://github.com/mrdoob/three.js/blob/r187/src/renderers/shaders/ShaderChunk/dithering_pars_fragment.glsl.js)),
and its output shader has none
([OutputShader.js](https://github.com/mrdoob/three.js/blob/r187/examples/jsm/shaders/OutputShader.js)).

## The scene's near field matches practice; its gap is a contrast cliff at 26–53 m and a flat band out to 1.4 km

### Most of the near-field recipe is already in the code

The blade layer ([`buildGrass`,
World.js:446-838](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L446-L838))
already does what the best sources do. It keeps full density to 8 m and then thins as 8 m/distance
in a fixed rank order
([World.js:606-614](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L606-L614)),
which is threejs-grass's fixed-order removal; it widens surviving blades with distance
([World.js:633-634](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L633-L634))
as GodotGrass does; it holds a one-pixel minimum width and converts the lost width to
alpha-to-coverage
([World.js:635-638](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L635-L638),
[material at
:754](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L754));
it grows and sinks blades over a 3 m fade instead of discarding them
([World.js:45-55](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L45-L55)),
which is Quick_Grass's shrink; it ends at a noise-ragged edge
([World.js:57-63](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L57-L63));
and it converges blade normals toward up, 85 % of the way by 26 m
([World.js:693](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L693)).
Chunks outside the view are culled on the CPU ([`placeGrass`,
World.js:787-837](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L787-L837)),
so coverage is spent where the camera looks. The blades end at 26–31, 37–44 and 45–53 m on `low`,
`medium` and `high`
([grass-popping.md:349](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/docs/research/grass-popping.md#L349)).

Behind them the ground shader ([`buildGround`,
World.js:355-442](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L355-L442))
paints a canopy colour through a Beer–Lambert gap fraction of the view angle, turns fully to canopy
over 6–38 m
([World.js:377](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L377)),
fades each of three noise octaves by `fwidth`, and receives cloud shadows that ramp in from 40 to
120 m
([World.js:421](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L421)).
Camera-facing "comb" cards carry upright texture from the blade end out to a ragged edge at about
50, 70 and 85 m by tier ([`buildFarGrass`,
World.js:840-986](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L840-L986),
[grass-popping.md:349](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/docs/research/grass-popping.md#L349)).
A ring of hills from 180 m to 1.4 km
([World.js:996](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L996))
follows the camera, with silhouette fins on its skyline
([World.js:1069-1185](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L1069-L1185)),
a device with no precedent in the surveyed web projects **(inference)**. Every surface layer shares
one haze function, a height-thinned exponential with a sun lobe and two colours ([`HAZE`,
World.js:165-185](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L165-L185)),
under a Preetham sky
([World.js:235](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L235)).
All width and footprint filters are in pixel units, so they follow main's adaptive resolution
without change **(this report's inference)**.

### The measurements show a texture cliff, not a colour step

The owner's complaint of 2026-12-18 names the problem: "Is there better way to improve uniformity
and drawing distance of grass? Now the lines and different sets of grass do feel too different in
different distances." ([HANDOVER.md at
dade4fe](https://github.com/mselin/horse/blob/dade4fe140d7d91edb164c42aacea598949e0d92/docs/HANDOVER.md#L13)).
That led to the present chunked field; the notes found no record of whether the owner accepted the
result. The repository's own cover measurement on `medium` is **71–87 % from 6 to 40 m, 68 % at
40–48 m, 44 % at 48–58 m (combs) and 15 % at 58–70 m**
([grass-popping.md:349](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/docs/research/grass-popping.md#L349)).

The remaining evidence is one still frame, the phone screenshot the smoke test writes at `low` in
software WebGL
([tests/smoke.mjs:191-216](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/tests/smoke.mjs#L191-L216));
the file is untracked, and every figure in this paragraph is the notes' own measurement of it
**(inference)**. Mean colour carries across the blade end almost exactly, RGB 136,114,67 in the
blades against 141,120,75 in the smooth strip behind, but luminance standard deviation falls from 35
to 11 and fine contrast from 9–12.5 to 0.4–0.5 within about 60 image rows. The comb band measures
0.5–1.2, against 0.4–0.8 for sky and hills: "the combs add almost no visible texture". The hills
average 149,142,130 against a low sky of 148,152,151 and read as pale, bare domes. The same frame
shows no sky banding (row-to-row step at most 0.5/255) and no visible edge to the ground plane, and
from about 40 m to the hills the whole plain is a strip of roughly 38 of 839 CSS rows at standing
height. No video exists, so shimmer in motion has never been measured.

### Reading the code on main explains the cliff and leaves the hills unexplained

Four observations come from reading `World.js` on main for this report, and all are **(this report's
inference)**. First, only the blades' normals converge with distance: their colour variation
(per-blade tip, mid and root colours, seed heads, and a 20 % darkening inside the clump) stays at
full strength to the last blade
([World.js:716-740](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L716-L740)).
The recipe "remove per-blade contrast with distance" is therefore half implemented, which matches
the measured cliff: colour agrees on both sides of the edge and variance does not. Second, the
hand-over order is already right on every tier. The ground's canopy ramp is in fixed metres (6–38
m), so on `medium` and `high` the ground is fully canopy before the blades end, and on `low` it is
68–88 % complete where the blades end at 26–31 m, close to terra's three quarters. Third, the hills
use the plain's own canopy palette ([`hillColor`,
World.js:202-221](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L202-L221))
and, being high, receive less haze than ground at the same distance (the height term is about 0.73
for a point 100 m up), so neither palette nor the haze formula explains their pale grey-beige; the
scene notes estimate the look would need about 70 % haze where the formula gives 11–61 %
**(inference)**. The cause is untraced (traced since:
[low contrast, not light or haze](#what-was-built-next-proposals-3-4-and-5)). Fourth, the haze's ground-level coefficient is 0.0021 × 0.32
≈ 6.7e-4 per metre
([World.js:288](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L288),
[:178](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L178)),
a Koschmieder range of about 5.8 km at 2 % contrast, while the geometry ends at 1.4 km where haze is
61 % **(inference)**; the ground alone is forced to full haze between 1,000 and 1,400 m
([World.js:179-181](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L179-L181))
and the hills are not.

### The limits leave room for shader edits and little else

Main's size check allows 254,000 bytes of gzipped JavaScript against about 252.1 kB used
([tools/size-check.mjs](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/tools/size-check.mjs#L11-L18)),
and the project's rule is to raise the budget on purpose in the pull request that needs it
([README.md:439 on the
branch](https://github.com/mselin/horse/blob/2dacae404155a333d4bb46b0b806bac174e11131/README.md#L439)).
Firefox's resist-fingerprinting mode reports 8 varying vectors and 2048 px textures and
renderbuffers
([WebGLContextValidate.cpp](https://github.com/mozilla-firefox/firefox/blob/a05ab036b550f8363ea85944026437dd178abae0/dom/canvas/WebGLContextValidate.cpp#L50-L71)),
where WebGL2 otherwise guarantees 15 varying vectors ([Khronos conformance
test](https://github.com/KhronosGroup/WebGL/blob/39443210f7f81db4773eb104facadfb85d05dfa4/sdk/tests/deqp/functional/gles3/es3fIntegerStateQueryTests.js#L1700-L1731));
the repository measured the same caps in Firefox 162
([HANDOVER.md:27](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/docs/HANDOVER.md#L27)).
The blade program declares 12 varyings, at least 9 rows, and so fails there, while the ground uses
about 5 rows and the combs, hills and fins about 6 each **(inference; packing is
driver-dependent)**; under that mode "the grass fails to build and is left out" ([README.md:142-146
on the
branch](https://github.com/mselin/horse/blob/2dacae404155a333d4bb46b0b806bac174e11131/README.md#L142-L146)).
Counted since: the blades needed 10 rows, the ground 6, the combs and the hills 7 and the fins 8, by
a packing that is Firefox's own and not the driver's
([below](#the-varying-rows-of-each-program)).
There is no compute stage, and without `WEBGL_multi_draw`, which Firefox lacks **(search summary)**
([MDN](https://developer.mozilla.org/docs/Web/API/WEBGL_multi_draw)), a three.js `BatchedMesh`
issues one draw per instance
([WebGLRenderer.js](https://github.com/mrdoob/three.js/blob/7e89746a687bb88271253698fa108b1dd59825d0/src/renderers/WebGLRenderer.js#L1318-L1339)).
The frame is forward-rendered into a 4× MSAA half-float target
([main.js:125](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/main.js#L125))
with no anti-aliasing pass before the output pass
([main.js:171](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/main.js#L171)).
The only frame totals on record, 44 draw calls and 1.26, 2.16 and 2.87 million triangles with the
far layers at "~0 %" of frame time, come from a software rasteriser and an older grass field
([render-perf.md:217-242 on the
branch](https://github.com/mselin/horse/blob/2dacae404155a333d4bb46b0b806bac174e11131/docs/research/render-perf.md#L217-L242));
no real GPU or phone has been timed, and the target phones are undecided
([IMPROVEMENTS.md:254](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/docs/IMPROVEMENTS.md#L254)).

## Proposals

**A measurement step, then nine ranked proposals: two shader edits first, relief last.** The ranking
weighs how directly a change addresses the owner's stated complaint and the measured weak spots
against its cost in bundle bytes, varyings, fill rate and risk, and it places evidence-gathering
first because three later decisions depend on numbers nobody has. Every byte figure in the table is
**this report's unmeasured estimate**; `npm run test:size` gives the real number. Layer names and
line ranges are those of the scene notes, valid on main and on the branch alike because `World.js`
is identical on both.

| Rank | Proposal | Rests on | Where it would change | Cost against the limits | How to check |
|---|---|---|---|---|---|
| 0 | **Build a far-field evidence set before changing anything.** Fixed camera stations (standing, 12 m and 25 m up) on all three tiers and several times of day; a short frame sequence with a moving camera; frame time on one real GPU and one phone. | The gaps above: no video, no timing on a real GPU or phone, and target phones still undecided ([IMPROVEMENTS.md:254](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/docs/IMPROVEMENTS.md#L254)); no surveyed web project measures shimmer or publishes phone frame times **(inference)**. | [tests/smoke.mjs](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/tests/smoke.mjs#L191-L216) (extra stations and a sequence), a metric script under `tools/`, results under `docs/research/`; timings read from the overlay on key F ([src/stats.js](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/stats.js)). | No shipped bytes: tests and tools are outside the bundle. Costs CI time and one manual phone session. | It is the check: per-band cover, luminance standard deviation and fine contrast per station, plus frame-to-frame luminance difference per distance band as the shimmer measure. |
| 1 | **Fade the blades' own colour contrast into the canopy colour before they end.** Scale per-blade colour variation, seed-head colour and clump darkening down with distance, completing before the nearest ragged end. | [Unity-Grass](https://github.com/cainrademan/Unity-Grass), [GodotGrass](https://github.com/2Retr0/GodotGrass), [folio-2025](https://github.com/brunosimon/folio-2025/blob/70764a94756cc4de564e493c8ba46c4b5fe03ed1/sources/Game/World/Grass.js#L131-L137), and [DrusnielGrass](https://github.com/danielsobrado/DrusnielGrass)'s distance-keyed shading rule; the measured cliff. | Blade layer, fragment colour at [World.js:716-740](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L716-L740), driven by the existing distance ramp in `vGUp.x` ([:693](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L693)) and the patch value in `vGUp.z`; the ramp's far end should follow the tier's reach uniform instead of a fixed 26 m **(this report's inference)**. | No new varying (essential: the blade program is already over 8 rows). A few arithmetic operations per blade fragment. About 0.1–0.25 kB. | The contrast curve from proposal 0 becomes a ramp instead of 9–12.5 to 0.4–0.5 in about 60 rows; blade geometry is untouched, so the pop model ([grass-popping.md](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/docs/research/grass-popping.md#L282-L323)) is unaffected; smoke baselines are renewed on purpose. |
| 2 | **Give the far plain structure that survives the footprint.** Add brightness and hue variation hundreds of metres across, in the hills' vocabulary (bluestem stands, greener draws), each term under the existing derivative fade; let cloud shadows carry the largest scale. | Footprint arithmetic **(inference)**; [Terrain3D macro variation](https://github.com/TokisanGames/Terrain3D/blob/main/src/shaders/macro_variation.glsl); O3DE's detail-to-macro fade ([O3DE](https://github.com/o3de/o3de.org/blob/development/content/docs/user-guide/components/reference/terrain/world-renderer.md)); HDRP's cloud-shadow cookie ([HDRP](https://github.com/Unity-Technologies/Graphics/blob/master/Packages/com.unity.render-pipelines.high-definition/Documentation~/cloud-layer-volume-override-reference.md)). | Ground layer, canopy colour and cloud terms at [World.js:399-422](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L399-L422), reusing the functions of [`hillColor`](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L202-L221). | No varyings (ground uses about 5 rows). One or two more noise evaluations per ground fragment; fill cost unmeasured. About 0.2–0.4 kB. | Luminance standard deviation beyond the blade end rises from 11 at the standing and raised stations while the shimmer measure does not; colour at the 180 m join with the hills still matches. Most of the gain shows from raised cameras, since at standing height the band is only some 20–38 rows. |
| 3 | **Test the comb layer against its absence; retire it or rework it.** | Measured cover of 44 % then 15 % and fine contrast of 0.5–1.2; DrusnielGrass's coverage results (78.3 to 87.1 % in its mid band) ([DrusnielGrass](https://github.com/danielsobrado/DrusnielGrass)); Far Cry 5's last LOD of simple terrain-coloured quads **(search summary)** ([slides](https://media.gdcvault.com/gdc2018/presentations/TerrainRenderingFarCry5.pdf)). | Comb layer, [`buildFarGrass`, World.js:840-986](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L840-L986). | Removal returns bytes (those lines gzip to about 3.4 kB standing alone; the saving inside the bundle is smaller and unmeasured) and one draw of about 76,000–222,000 triangles (instance counts from the notes × 9, **this report's inference**). A rework toward 70 % cover costs fill rate instead. | A/B frames with combs hidden at every station and tier; per-band cover and contrast; low grazing views are the risk, since upright cards are what the flat ground cannot show. Earlier dead ends to avoid are on record ([HANDOVER.md:100 on the branch](https://github.com/mselin/horse/blob/2dacae404155a333d4bb46b0b806bac174e11131/docs/HANDOVER.md#L100)). |
| 4 | **Take the haze colours from the sky instead of hand-set constants.** When the time of day changes, sample the sky's horizon colour toward and away from the sun and set the two haze colours from it. | Godot's aerial perspective ([manual](https://github.com/godotengine/godot-docs/blob/master/tutorials/3d/environment_and_post_processing.rst)); HDRP's sky-mip fog and its discrepancy warning ([reference](https://github.com/Unity-Technologies/Graphics/blob/master/Packages/com.unity.render-pipelines.high-definition/Documentation~/fog-volume-override-reference.md)); Filament's fog colour from the environment ([surface_fog.fs](https://github.com/google/filament/blob/main/shaders/src/surface_fog.fs)). | Haze, `setTimeOfDay` at [World.js:344-345](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L344-L345), which already rebuilds the environment map from the sky; `HAZE_FRAGMENT` itself stays as it is. | No per-fragment cost and no varyings in this form; about 0.2–0.4 kB. The per-ray form (an environment lookup in every fragment) adds a texture fetch to the fill-bound blades and is not the first choice. Float read-back support varies by device, so the present constants stay as fallback **(this report's inference)**. | At each time-of-day preset and eight azimuths, compare the last ground row and the hill crests with the sky row just above them. The one existing frame shows no visible edge, so the expected gain is robustness at other sun angles, which is untested today. |
| 5 | **Trace why the hills look like pale domes, then set the haze amount on purpose.** | Haze arithmetic above **(inference)**; Bevy's Koschmieder helper and split extinction and in-scattering ([fog.rs](https://github.com/bevyengine/bevy/blob/main/crates/bevy_pbr/src/fog.rs)); Cesium's separate visual density ([Fog.js](https://github.com/CesiumGS/cesium/blob/main/packages/engine/Source/Scene/Fog.js)). | Hill layer material at [World.js:1024-1066](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L1024-L1066); haze density and factor at [:288](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L288) and [:178](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L178). The tracing step is a throwaway branch with haze, cloud shadow and canopy lighting switched off in turn. | Tracing ships nothing. The fix is likely constants, up to about 0.3 kB if extinction and in-scattering are split. | Hill colour against distance compared with the formula's 11 % at 180 m to 61 % at 1.4 km; then the horizon comparison of proposal 4. |
| 6 | **Raise the camera's near plane from 0.05 m.** | Godot's limits page ([doc](https://github.com/godotengine/godot-docs/blob/master/tutorials/3d/3d_rendering_limitations.rst)) and the depth arithmetic **(inference)**: at 1.4 km a 24-bit step is about 2.3 m with near at 0.05 m and 0.4 m with near at 0.3 m **(this report's arithmetic)**. | [src/main.js:118 on main](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/main.js#L118) (`:115` on the branch); the orbit's minimum distance is 0.3 m ([:325](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/main.js#L325)). | Zero bytes, zero GPU cost. | Orbit to the minimum distance and look for clipping on the horse; if any appears, settle for 0.1–0.15 m. Watch fins against hills from a moving camera before and after. Preventive: no depth fighting is on record. |
| 7 | **Fit the blade program into 8 varying rows.** | Firefox's caps ([source](https://github.com/mozilla-firefox/firefox/blob/a05ab036b550f8363ea85944026437dd178abae0/dom/canvas/WebGLContextValidate.cpp#L50-L71)); the notes' varying counts **(inference)**. | Blade layer varyings at [World.js:567](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L567) and [:700](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L700): pack the scalar varyings into spare vector components and derive fog depth from the view position **(this report's inference)**. | Roughly byte-neutral, but it edits the most heavily tuned shader for a small audience; it is also the precondition for any later blade-side feature in that mode. | Firefox with resist-fingerprinting on loads without the present notice of two grass shader errors ([HANDOVER.md:85 on the branch](https://github.com/mselin/horse/blob/2dacae404155a333d4bb46b0b806bac174e11131/docs/HANDOVER.md#L85)); a guard counting varying rows in the generated shader; smoke difference of zero elsewhere. |
| 8 | **Cheaper far blade, morphed before the swap and kept off the 16 m density boundary.** | [Quick_Grass](https://github.com/simondevyoutube/Quick_Grass/blob/6b56164272f213e353a4045d1439d071d5a968cd/public/shaders/grass-lighting-model-vsh.glsl#L55-L68) (MIT) morphs first and swaps second; [DrusnielGrass](https://github.com/danielsobrado/DrusnielGrass)'s rule against stacked boundaries; the repository's own finding that a 3-triangle blade at the 16 m switch shifts blades by 1–1.6 px ([render-perf.md:398 on the branch](https://github.com/mselin/horse/blob/2dacae404155a333d4bb46b0b806bac174e11131/docs/research/render-perf.md#L398)). | Blade layer geometry and vertex shader ([World.js:446-838](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L446-L838)); the open remainder of the repository's P5 ([IMPROVEMENTS.md](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/docs/IMPROVEMENTS.md)). | About 0.5–1 kB, so probably a budget raise. Worth doing only if proposal 0 shows a phone is bound by vertex work, not by fill. | Pop model and per-instance pixel counts from the ID buffer ([grass-popping.md](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/docs/research/grass-popping.md#L282-L323)); triangle count and phone frame time before and after. |
| 9 | **Real relief: one static mesh of doubling rings with the height in the vertex shader, replacing the flat quad and the hill ring.** | [Trigger Rally](https://github.com/CodeArtemis/TriggerRally/blob/gh-pages/server/public/scripts/client/terrain.js); [lod-terrain](https://github.com/felixpalmer/lod-terrain) (MIT); the [CDLOD](https://github.com/fstrugar/CDLOD/blob/master/cdlod_paper_latest.pdf) morph band; [Terrain3D](https://github.com/TokisanGames/Terrain3D/blob/main/doc/docs/shader_design.md)'s fragment normals; rolling ground lifts the far field into view **(inference)**. | Ground and hill layers ([World.js:355-442](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L355-L442), [:990-1066](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L990-L1066)), and everything that assumes a flat plain: blade and comb placement, the horse's footing, the shadow box and the CPU-built skyline fins. | Several kB, hence a deliberate budget raise; about 1,400 triangles per ring **(inference)**, trivial beside the blades. The widest regression surface of any proposal. | Draw calls and triangles on the overlay; a walk-and-orbit test for vertices sliding under the camera; hooves stay on the ground; frame time from proposal 0. |

Proposals 1, 2, 4 and 6 together come to roughly 1 kB by these estimates and fit the remaining 1.9
kB only if the estimates hold; proposal 3 may return bytes, 7 is about neutral, and 8 and 9 each
need the budget raised in their own pull request. Proposals 1 and 2 are ranked first because they
act on the two measured defects with no varyings and no new draw calls, and because the owner's
complaint is about layers that "feel too different in different distances", which is contrast, not
reach. Proposal 3 follows because it may pay for the others. Proposals 4 and 5 are ranked below them
only because the single frame available shows no fault at the horizon; a second time of day could
change that.

Several things the sources offer should stay off the list. Extending blade reach to 100–200 m treats
the wrong variable: GodotGrass, which does it, admits "LOD swapping is very noticable due to the
tiled nature of the system" ([GodotGrass](https://github.com/2Retr0/GodotGrass)), blades at 100 m
are under a pixel wide **(inference)**, and the scene's own combs show how little sparse far
geometry adds. Dithered or hashed fades are static noise without a temporal pass ([Godot visibility
ranges](https://github.com/godotengine/godot-docs/blob/master/tutorials/3d/visibility_ranges.rst),
[three.js
alphaHash](https://github.com/mrdoob/three.js/blob/r187/src/renderers/shaders/ShaderChunk/alphahash_pars_fragment.glsl.js)),
and FXAA or SMAA do not treat sub-pixel detail ([Godot
anti-aliasing](https://github.com/godotengine/godot-docs/blob/master/tutorials/3d/3d_antialiasing.rst)).
Cascaded shadows, impostor atlases, logarithmic depth, froxel fog and volumetric clouds cost
varyings, texture size or fill that the limits do not have **(inference)**. A final-pass dither is
unnecessary while the measured sky step stays at or under 0.5/255, and a Hillaire sky-view table
remains what the repository already calls it, optional and "Only if a physically based sky is a
goal" ([render-perf.md,
P13](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/docs/research/render-perf.md#L516-L521)).
The research confirms the repository's earlier rejections of shells, parallax mapping, impostors and
post-process anti-aliasing
([IMPROVEMENTS.md](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/docs/IMPROVEMENTS.md));
no surveyed source uses shells or fins for far grass **(inference)**.

### Added when filing: the environment map lights the far layers

This was checked in the installed three.js r187 while the report was being filed; it is not from the
research notes. In r187 a `MeshLambertMaterial` takes diffuse light from `scene.environment`: the
renderer hands Lambert materials the scene's environment
([WebGLRenderer.js:2228](https://github.com/mrdoob/three.js/blob/r187/src/renderers/WebGLRenderer.js#L2228)),
[`lights_fragment_maps`](https://github.com/mrdoob/three.js/blob/r187/src/renderers/shaders/ShaderChunk/lights_fragment_maps.glsl.js#L13-L21)
adds its irradiance for `LAMBERT`, and
[`lights_fragment_end`](https://github.com/mrdoob/three.js/blob/r187/src/renderers/shaders/ShaderChunk/lights_fragment_end.glsl.js#L4-L10)
passes the sum to `RE_IndirectDiffuse`, which the world's own light functions keep
([World.js:128-132](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L128-L132)).
The world builds that environment from the sky and sets its intensity to 0.35
([World.js:350-352](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L350-L352)),
and the ground, blades, combs, hills and fins are all Lambert
([World.js:361](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L361),
[:754](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L754),
[:874](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L874),
[:1020](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L1020),
[:1121](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/src/world/World.js#L1121)).
So every far layer is lit by the sky's environment map on top of the hemisphere light, and the
handover's note that "Lambert ignores `scene.environment`"
([HANDOVER.md:78](https://github.com/mselin/horse/blob/87ca54ebaad3fbbb1314f987fadb0f83ee3e2480/docs/HANDOVER.md#L78))
no longer holds. Whether this is what lifts the hills toward the sky's colour is untested: nothing
was rendered. It is the first switch to try in the tracing step of proposal 5: set
`environmentIntensity` to 0 and compare the hills.

## What was built: proposals 0, 1, 2 and 6

Added on 2026-12-23, after the report, from work in this repository. Every number here is from
`node tools/far-field-check.mjs` on software WebGL at 1280 × 720; frame times on a real GPU and on a
phone are still unmeasured.

**Proposal 0, the evidence set.** The tool renders 54 stations (three qualities, three times of day,
1.6 m, 12 m and 25 m up, toward and away from the sun) and twelve short sequences (six with the
camera still, six at 12 m/s), and prints per
band of ground distance the luminance, its standard deviation (`sd`), the spread of the balance of
red and green (`tint`), contrast at one, four and sixteen pixels (`fine`, `mid`, `coarse`) and the
frame-to-frame change with the camera still and at 12 m/s (`still`, `run`). Two runs give the same
numbers to the last digit. `--hide blades,combs` takes a layer out, `--heading` adds views.
On `main` it showed the edge the report describes. `fine` at low sun, 12 m up, away from the sun:

| Quality | 16–24 m | 24–32 m | 32–45 m | 45–60 m |
| --- | --- | --- | --- | --- |
| `low` | 15.67 | 7.31 | 0.42 | 0.37 |
| `medium` | 18.97 | 16.33 | 9.33 | 0.66 |
| `high` | 20.98 | 18.18 | 22.20 | 3.35 |

**Proposal 1, the blade fade.** Over 0.4 to 0.82 of the blades' reach a blade's own colour and light
now go over to what the ground under it shows: the ground, the far clumps and the blades share the
functions for the canopy's colour and its light. The same table after it:

| Quality | 16–24 m | 24–32 m | 32–45 m | 45–60 m |
| --- | --- | --- | --- | --- |
| `low` | 10.63 | 2.14 | 0.42 | 0.37 |
| `medium` | 16.53 | 8.15 | 1.63 | 0.66 |
| `high` | 18.71 | 12.39 | 6.43 | 1.00 |

In the last blade band on `medium` the frame-to-frame change falls from 0.29 to 0.05 with the camera
still and from 11.87 to 2.88 at 12 m/s; no band of any station got worse. Two things the report did
not know:

- **The blades leaked into the canvas alpha.** three.js creates the context with `alpha: true`, and
  a material with `alphaToCoverage` is not drawn as opaque, so the blades' coverage went out as
  alpha and the page's background showed through, added on top. The far blade field was 13 to 19
  levels too bright at eye height. The `grade` pass now writes alpha 1. Of the fall in `fine` at
  34 m (`medium`, 12 m up) from 17.50 to 2.07, the alpha fix alone gives 12.36.
- **Evidence for proposal 3.** Hiding the combs shows that they darken the ground by 6 to 12 levels
  over 38 to 58 m at eye height and by at most 1 from above. They are a tone layer more than a
  texture layer.

The colour code a blade needs for this rides in the fourth component of an existing varying
(`vGUp.w`), so the count of varying rows did not grow. It cost 0.8 kB.

**Proposal 2, structure for the far plain.** One world-fixed field, `wLand` (three octaves of noise;
cells of 250, 121 and 58 m), is 1 in a stand of bronze bluestem and −1 in a greener swale, and
`wLandCol` tints with the colours the hills already use for both. The ground, the far clumps and
every blade take it, so no ring around the camera is left untinted; on the ground it fades out where
a pixel covers more than 20 to 70 m, and it runs up onto the foot of the hills, fading over 180 to
320 m of their radius, so a stand does not end in a line where the plain meets them. Eight headings
on `medium` at two times of day, before and after:

| Band | Luminance | `sd` | `tint` | `coarse` |
| --- | --- | --- | --- | --- |
| 60–90 m | 136.9 → 135.6 | 12.43 → 12.36 | 0.69 → 0.74 | 2.86 → 2.85 |
| 90–180 m | 134.9 → 128.8 | 11.85 → 12.77 | 0.69 → 0.95 | 2.00 → 1.91 |
| 180–400 m | 136.4 → 131.1 | 11.29 → 11.49 | 0.82 → 1.05 | 1.72 → 1.61 |

The spread of colour at 90 to 180 m rises by 38 % and of luminance by 8 %, and that band is about
6 levels darker. `coarse` does not move: a block of 16 pixels cannot see a pattern this broad, which
is why the `tint` column was added. Over the full set no band's contrast or frame-to-frame change
rises, and the bands out to 45 m are the same to two decimals. The largest step in colour between
neighbouring rows from 120 to 400 m, the measure of an edge at the hills' foot, went from a mean of
16.7 to 15.1 at eye height and from 17.0 to 15.4 from 12 m. `grass-pop-check` prints the same output
as before. Two settings were tried and dropped: a first offset of the noise left four of the eight
45° sectors around the start without a stand or a swale, and a pattern of half the size was
compared by eye and not kept. The cloud shadows were left alone. It cost 0.4 kB, so 0.7 kB of the budget is left.

**Proposal 6, the near plane: not done.** Between a near plane of 0.05, 0.1 and 0.15 m the far views
differ in 5 to 140 of 921,600 pixels, so 0.05 m shows no depth fault to cure. At 0.45 m from the
middle of the horse, which the orbit allows, 0.1 m changes 33 % of the pixels and 0.15 m 72 %: the
near plane cuts the horse open. It stays at 0.05 m.

## What was built next: proposals 3, 4 and 5

Added on 2026-12-23, from the next round of work in this repository. The numbers are from
`node tools/far-field-check.mjs` and from linear-light frames rendered for the purpose, on software
WebGL at 1280 × 720, on `medium` unless a row says otherwise. Frame times on a real GPU and on a
phone are still unmeasured.

**Proposal 3, the far clumps against their absence: they stay.** The full station set was run with
the clumps and with `--hide combs`. At eye height they carry the upright texture on past the
blades. `fine`, with the clumps and without them:

| Quality | Band | With | Without |
| --- | --- | --- | --- |
| `low` | 32–45 m | 4.7–6.6 | 2.9–4.4 |
| `medium` | 45–60 m | 5.2–7.6 | 2.5–4.6 |
| `medium` | 60–90 m | 1.1–2.5 | 0.3–0.7 |
| `high` | 60–90 m | 4.0–6.2 | 1.2–2.2 |

They also step the luminance up more gently behind the blades (`medium`, away from the low sun,
32–45 / 45–60 / 60–90 m: 118 / 128 / 133 with them, 119 / 135 / 132 without), and without them the
frames show a smooth band from about 45 m on. From 12 m and 25 m up they change nothing that shows,
which is by design: they give way to the ground there. No code changed and no bytes came back.

**Proposal 5, the pale hills: a shadow side.** The trace switched the environment light, the haze
and the hills off in turn, at a 10°, 43° and 60° sun and 25°, 90° and 155° off the sun. Haze is 13
to 39 % of a hill pixel (most are 13 to 21 %), which is what the formula says, and adds about a
third in luminance at low sun. Of the hills' own light the environment map gives 35 to 70 %, the
hemisphere light 4 to 8 % and the sun 26 to 62 %, so the
[lead from filing](#added-when-filing-the-environment-map-lights-the-far-layers) holds: the
environment map does light the hills. But the hills are not brighter than the last of the plain
(linear luminance at low sun, 25° off it: 0.32–0.34 against 0.41; at a 60° sun, 155° off it:
0.48–0.49 against 0.58). "Pale" was low contrast, not too much light or haze: the canopy's light
keeps 0.3 of the sun on every slope (`irr = 0.3 + 0.5 * …` in `wCanopyLit`), so a slope turned from
the sun was lit nearly like one facing it, and the hills shaded as smooth domes. Now the sun's share
falls to nothing as the smooth slope turns from the sun (over n·l from 0.2 to −0.1), on the slopes
and on the fringe standing on them (`HILL_SHADE` in `src/world/World.js`). In the frames the hills
show relief at a 10° sun at all three bearings, and next to nothing changes at 43° and 60°. Three
other trials were not kept: clumps on the slopes, hill-on-hill shadows worked out per vertex, and a
shadow side taken from the bumped normal instead of the smooth slope. The bundle did not grow. Still
open: under a high sun the hills' own pattern, blurred shapes 14 to 100 m across, reads as soft
blobs.

**Proposal 4, the haze against the sky: the sun glow follows the real angle to the sun.** The sky
just above the hill crests was compared with the haze colour at seven times of day (the sun 10° to
60° up, morning and afternoon) and eight bearings off the sun. The hills form the skyline in every
view that was looked at, so the join that matters is crest against sky. Away from the sun the haze
has the sky's hue (red over blue, haze against the sky 3 px above the crests: 0.68 against 0.68 and
0.69 at a 23° sun, 135° and 180° off it; 0.62 against 0.64 at a 43° sun) and is as bright as that
sky or up to 1.7 times darker (sky over haze luminance 0.80 to 1.70, from 90° to 270° off the sun
at the four sun heights). Far ridges therefore end blue-grey under a paler sky. That was left
alone: it is what tells the eye how far away a ridge is.

The fault was toward the sun under a high sun. The glow was taken from the compass bearing alone,
so it kept its full strength however high the sun stood: a sandy haze (red over blue 1.47 at a 43°
sun and 1.46 at 60°) under a blue-white sky (0.59 and 0.74), and the hills below the sun looked
like another material. The glow now uses the angle between the view ray and the sun itself,
`pow(saturate(dot(view, sun)), 3.0)`: on a level ray toward the sun that is 0.95 at a 10° sun, 0.77
at 23°, 0.39 at 43° and 0.12 at 60°. Red over blue on the hill crests, before → after:

| Sun height | Toward the sun | 45° off it | 90° off it |
| --- | --- | --- | --- |
| 10° | 2.98 → 2.97 | 1.81 → 1.80 | 1.31 → 1.31 |
| 23° | 3.91 → 3.86 | 1.62 → 1.58 | 1.18 → 1.18 |
| 43° | 2.20 → 2.02 | 1.36 → 1.28 | 0.96 → 0.97 |
| 60° | 1.49 → 0.98 | 1.06 → 0.85 | 0.74 → 0.74 |

The low-sun glow stays, and at midday the hills under the sun are the grey-olive of the others. The
shader got shorter and the bundle did not grow (253.3 kB of 254.0 kB, as before). What the proposal
asked for, sampling the sky for the haze's two colours, was not done: the horizon sky is brighter
than the haze at most bearings, so matching it would make the hills pale again, and it costs bytes.

With this, proposals 0 to 6 are settled. Proposal 7 came next (the section below), and 8 and 9 wait
for the owner's decisions on the budget and on flat or rolling ground.

## What was built after that: proposal 7

Added on 2026-12-25. The rows are counted by `tests/support/varying-rows.mjs` from the shader sources
that the built page hands to WebGL (`?nodemo`, on `medium` unless a line says otherwise), in Chromium
on software WebGL that was told `MAX_VARYING_VECTORS` is 8. The count was checked against Firefox 162
on Linux with `privacy.resistFingerprinting` on, under a virtual display. Nothing here was run on a
real graphics card, on macOS, or in LibreWolf, Mullvad Browser or Tor Browser.

**The grass now draws where the browser reports 8 varying vectors, and no pixel changed elsewhere.**
The blade program needed 10 rows and needs 8. The horse there still wore a plain coat then, without
its markings: the coat program needed 12. It fits since the day after
([The coat in 8 rows](#the-coat-in-8-rows)).

### The varying rows of each program

**The rule is Firefox's own and does not depend on the driver.** A varying vector is a row of four
numbers. Before Firefox links a program it lists the varyings that the vertex shader declares and
both shaders statically use, adds the built-in inputs that the fragment shader uses (`gl_FragCoord`
as a `vec4`, `gl_FrontFacing` as a `bool`, `gl_PointCoord` as a `vec2`), and asks ANGLE's packer
whether the list fits in the rows it reports
([`CanLinkTo` in WebGLShaderValidator.cpp](https://github.com/mozilla-firefox/firefox/blob/76881a5ec75f46263b00a2feb9d2d513c922b342/dom/canvas/WebGLShaderValidator.cpp#L362-L464)).
The packer ([VariablePacker.cpp](https://github.com/google/angle/blob/b96aa213020821979fe859d8ac7f5e76e4ab674d/src/compiler/translator/VariablePacker.cpp#L205-L333),
in the order of [`VariableSortOrder`](https://github.com/google/angle/blob/b96aa213020821979fe859d8ac7f5e76e4ab674d/src/common/utilities.cpp#L795-L890))
follows appendix A.7 of the GLSL ES 1.00 specification. A `vec4` takes a whole row. A `vec3` takes a
row and leaves one column, which only single numbers can fill. Two `vec2` share a row. Single
numbers go into the gaps that are left. So the sum of the components does not decide it: 8 `vec3`
and 8 `float` fit in 8 rows, and 5 `vec3` with 7 `vec2`, 29 components, do not.
The packer was read in ANGLE's own repository; Firefox builds its own copy of ANGLE, and the small
programs below are what ties the count to Firefox 162.

**What each program needed before the change.** The page builds 48 programs, the same with and
without the reported limit except for the coat's two:

| Program | Rows | What fills them |
|---|---|---|
| Blades of the field (two programs, and a second build of each) | 10 | `vGInfo`, `vGUp` and the shadow coordinate (`vec4`), `gl_FragCoord`; `vGFace`, `vGRound`, `vWPos`, `vViewPosition`, and three.js's `vWorldPosition` and `vNormal` (`vec3`); `vGH`, `vCov`, `vFogDepth`, `gl_FrontFacing` |
| Fringe of grass on the hills' skyline (the fins) | 8 | 2 `vec4`, 5 `vec3`, 6 single numbers |
| Hills, and the clumps of the far field (the combs) | 7 | 2 `vec4`, 5 `vec3`, 4 single numbers |
| Ground | 6 | 2 `vec4`, 4 `vec3`, 2 single numbers |
| Mane and tail (with tangents) | 7 | |
| Hair cards | 6 | |
| The horse's other materials | 4 to 5 | |
| Sky | 4 | |
| Lines | 2 | |
| Dust, depth, the environment map's two passes, post-processing | 1 | |
| An unlit material | 0 | |
| The coat, where the browser reports the real limit | 12 | the plain coat that the page took at a limit under 15 needed 4 |

By rows: one program with 0, 16 with 1, 2 with 2, 9 with 4, 4 with 5, 4 with 6, 6 with 7, 2 with 8
and 4 with 10. Firefox 162 refused exactly the four programs counted at 10, with "Statically used
varyings do not fit within packing limits", linked the other 44, and the page raised its notice.

**Two of the blades' ten rows carried values that nothing read.** Both came from three.js's Lambert
material, and both were removed in `src/world/World.js` without a new varying:

- `vNormal`. The blade shader builds its own normal from `vGFace` and `vGRound` and overwrote the one
  that
  [`normal_fragment_begin`](https://github.com/mrdoob/three.js/blob/r187/src/renderers/shaders/ShaderChunk/normal_fragment_begin.glsl.js)
  had made from `vNormal`. Its own lines now stand in place of that chunk, so the fragment shader no
  longer reads `vNormal`, and a varying the fragment shader does not read takes no row.
- `vWorldPosition`. With the scene's environment set, three.js's
  [`envmap_fragment`](https://github.com/mrdoob/three.js/blob/r187/src/renderers/shaders/ShaderChunk/envmap_fragment.glsl.js)
  works out a reflection vector from `vWorldPosition` and uses it only for a cube map. The
  environment here is the prefiltered one (`ENVMAP_TYPE_CUBE_UV`), which lights a Lambert material by
  its normal alone, so the vector was dropped unused. The blade shader now leaves that chunk out.

Neither removal changes what a pixel is computed from. The smoke test's two frames match their
baselines (mean difference about 0.5 of 255 in two runs, where the limit is 2), and the page's
JavaScript is 253.3 kB of 254.0 kB, as before. No frame was compared pixel for pixel with the one before the
change: the frames carry film grain and wind.

**After the change nothing needs more than 8 rows.** One program with 0, 16 with 1, 2 with 2, 9 with
4, 4 with 5, 4 with 6, 6 with 7 and 6 with 8, and the same on `low` and `high`. The blade
program holds 4 `vec4`, 4 `vec3` and 4 single numbers: 8 rows with all 32 components taken. Firefox
162 with resist fingerprinting on links all 48 programs, raises no notice and draws the grass.

**The count was tested against Firefox at the edge of the limit.** 47 small programs were linked in
the same Firefox, most of them in twos, one that needs exactly 8 rows and one with a number more:
rows of `vec4`, `vec3` with `float`, `vec2`, mixes of the three, matrices, arrays, each built-in
input, and the blade program's own list. Firefox and the count agree on 46. A varying the fragment
shader never reads takes no row, nor does one inside an `#ifdef` that is off; one read only in a
function that nobody calls does take its row. The one difference is a varying named only in the body
of a macro that nobody uses: the count says 9 rows and Firefox links the program. There the count is
above Firefox's, never below it in these tests, and on the 48 programs of the page it gave Firefox's
verdict for every one, before the change and after it.

**What keeps it so.** The smoke test has a fourth pass: a browser that reports 8 varying vectors.
The page must raise no notice, and no program it builds may be counted above 8 rows (until the coat
fitted, it also had to take the plain coat). Chromium links a program at any reported limit, which
is why the rows are counted. With the
limit set to 7 in a copy of the test, the pass failed and named the six programs at 8 rows. CI does
not run Firefox.

**What is left.**

- The blade program has no room: one more `float` makes 9 rows, so a new varying has to take the
  place of an old one. Working out the world position in the fragment shader from the view position
  would free `vWPos` and with it room for a `vec2` or three single numbers; it was not done.
- The ground, the combs, the hills and the fins still carry `vWorldPosition` for the same chunk, and
  leaving the chunk out should free that row in each; it was not tried. They do light by `vNormal`.
  None is short of room: the fins are counted at 8 rows and would still take a `vec3`, a `vec2` or
  three single numbers.
- The coat needed 12 rows (5 `vec4`, 6 `vec3`, a `vec2` and 2 single numbers). That was done next:

### The coat in 8 rows

Added on 2026-12-26. Counted and run as above: Chromium on software WebGL for the count and the
frames, Firefox 162 on Linux with `privacy.resistFingerprinting` on, under a virtual display, for the
proof. Nothing here was run on a real graphics card, on macOS, or in LibreWolf, Mullvad Browser or
Tor Browser.

**The horse wears its full coat where the browser reports 8 varying vectors, and the plain coat is
gone from the code.** With the coat's own varyings in three.js r187's physical shader the program
needed 12 rows: 5 `vec4` (`vMats`, `vRestT`, `vVein`, the shadow coordinate, `gl_FragCoord`), 6
`vec3` (`vViewPosition`, `vRest`, `vRestN`, `vNormal`, `vTangent`, `vBitangent`), the `vec2`
`vAoCurv`, and `vFogDepth` and `gl_FrontFacing`. Four edits in `src/horse/coat.js` take a row each:

| Edit | Rows | What a pixel is computed from |
|---|---|---|
| Occlusion and curvature ride in the fourth component of `vRest` and `vRestN`; `vAoCurv` is gone | 11 | the same values |
| No `vBitangent`: [`normal_fragment_begin`](https://github.com/mrdoob/three.js/blob/r187/src/renderers/shaders/ShaderChunk/normal_fragment_begin.glsl.js) takes `normalize( cross( normal, vTangent ) )` | 10 | the cross product at the pixel, where three.js interpolates the one it took at the vertices. three.js also turns it by the sign of the tangent's fourth component, which here is the hair flow's coherence and never negative |
| No `gl_FragCoord`: the soft shadow in [`shadowmap_pars_fragment`](https://github.com/mrdoob/three.js/blob/r187/src/renderers/shaders/ShaderChunk/shadowmap_pars_fragment.glsl.js) turns its five samples by `rand( vViewPosition.xy / vViewPosition.z )` | 9 | another dither pattern of the same grain |
| No `vDirectionalShadowCoord`: the shadow matrix is a uniform, and [`lights_fragment_begin`](https://github.com/mrdoob/three.js/blob/r187/src/renderers/shaders/ShaderChunk/lights_fragment_begin.glsl.js) works the coordinate out from the view position and the normal | 8 | the same coordinate, worked out at the pixel |

What is left is 5 `vec4` (`vMats`, `vRest`, `vRestN`, `vRestT`, `vVein`), 3 `vec3` (`vViewPosition`,
`vNormal`, `vTangent`) and the two single numbers: 8 rows with 31 of the 32 components taken, so the
coat has room for one more single number and for nothing else. `gl_FrontFacing` stays: a draft that
took the facing from the view position and the normal was not needed.

**The dither is seeded by a hash, not by three.js's noise.** three.js turns the samples by
interleaved gradient noise of the pixel's position. That noise is made for steps of one whole pixel:
on a step that makes 3.556 times the step a whole number, it gives one value all along a row. A seed
made from the view position's ratio steps by an amount that depends on the canvas's height, which
the window and the adaptive resolution change. A draft multiplied the ratio by 2,000, and its rows
would have repeated at heights near 612, 700, 816, 979, 1,224, 1,632 and 2,449 px. That was worked
out from the noise's formula and not seen: at 960×540 the draft measured like the final build.
three.js's `rand` multiplies a sine by 43,758 before it takes the fraction. With the camera's 38°
field of view, one pixel's step moves that product by up to about 180 sideways and 1,100 up and down
on a canvas 2,160 px high, and by more on a smaller one.

**In Firefox 162 with resist fingerprinting all 48 programs link, the coat's two among them, and no
notice is raised.** The frame shows the chestnut coat with the blaze and the sock. By rows: one
program with 0, 16 with 1, 2 with 2, 7 with 4, 4 with 5, 4 with 6, 6 with 7 and 8 with 8, the same on
`low` and `high`, and the same where the browser reports the real limit: the page no longer builds a
different coat at a small limit.

**Where the limit is the real one, under 0.6 % of a close-up's pixels change, along the dithered
edge of the horse's own shadow.** The build before the change (`grass-8-rows`, `c7c198d`) against
the build after it, in Chromium at 960×540, the horse standing, film grain off, hair hidden and
flies off (`?quality=high&sim=1.5&gait=0&cam=cinematic&freeze&still&flies=0`). A pixel differs if any
channel does; the differences are in steps of 255:

| View | Pixels that differ | By more than 2 | By more than 8 | Largest | The same build twice |
|---|---|---|---|---|---|
| Whole horse, standing | 0.034 % | 0.008 % | 0 % | 7 | identical |
| Shoulder and barrel (`shot=6`) | 0.357 % | 0.173 % | 0.017 % | 21 | identical |
| Hindquarters, `sweat=0.5` (`shot=8`) | 0.515 % | 0.198 % | 0.021 % | 22 | identical |
| Fore legs and hooves, `dirt=0.6` (`shot=7`) | 0.214 % | 0.070 % | 0.002 % | 12 | identical |
| Eye (`shot=5`) | 2.511 % | 0.341 % | 0.145 % | 65 | 3.238 % differ, 1.101 % by more than 2, largest 65 |

The pixels that differ do so by 1.9 to 3.2 steps on average. Enlarged crops of the shoulder and the
hindquarters show the shadow's edge with the same shape and grain before and after, and no bands.
The eye view does not repeat on one build, so its row says nothing either way. The smoke test's two
frames match their unchanged baselines (mean difference 0.51 and 0.48 of 255, limit 2). The page's
JavaScript is 253.4 kB of 254.0 kB, from 253.3 kB.

**What keeps it so.** The fourth pass of the smoke test now also fails if the coat's program is not
among those counted (it is the only one with the varying `vVein`). Each of the three changed chunks
replaces words of three.js r187. If a later three.js words one differently, the replacement does
nothing and the varying is back: with the bitangent's replacement made not to match, the coat's two
programs were counted at 9 rows. The one replacement that leaves no varying behind is the shadow
coordinate's in `lights_fragment_begin`; without it the shader names a varying that is no longer
declared and cannot compile, which was not tried.

**Not measured.** The cost of the two matrix products and the cross product per pixel of the coat,
the dither's look on a real graphics card and at 4K, and the page in LibreWolf, Mullvad Browser and
Tor Browser.

## The floor: the ground between the tufts (2026-12-31, `grassy-ground`)

The owner's goal of 2026-12-30 is "fully visible grassy fields". Set against it, the page as it
loads did not show a grassy field. At every quality level the horse stood among straw-coloured tufts
on bare brown ground; from a camera 7 m up the field was stubble on sand, and the plain beyond the
blades a flat tan. The numbers above never caught it, because they measure how even the field is
from near to far, not what it looks like.

**The cause.** The ground's shader painted the floor in the colour of the sunlit tops of the grass
(`wCanopy`) wherever the view grazed it: a Beer-Lambert gap fraction, `exp(-1.1 · dens / view.y)`,
which at eye height and half density leaves 12 % of the floor at 6 m. That is right where the
ground stands for a whole canopy. Near the camera it is wrong twice: the blades that would do the hiding are there as
geometry, with dark bases, and what shows between them is then the brightest thing in view. Under
it the floor was thatch at (0.38-0.54, 0.28-0.41, 0.12-0.19), about twice as bright as the blades'
bases at (0.16-0.24, 0.15-0.2, 0.06-0.08).

**What was built.**

- The floor is a mat of short grass over litter in the colours of the blades' lower halves: litter
  under thick grass, the short green grass alone (`wTurf`) where the field stands thin or moist.
  Close up it has tufts a hand across and fibres, three sets of fine streaks 60° apart that fade
  by the size of a pixel on the ground before they could shimmer.
- The canopy colour comes in by the gap fraction only over 5 to 24 m from the camera. Nearer, the
  floor is all floor. It is no longer forced at distance either: seen from above, the floor shows
  between the tops at any distance.
- Where the grass grows thin, the canopy colour is `wTurf` too (it was the gold, darkened to
  0.72). So a thin patch is the same green lawn near and far.
- The blades are green low down everywhere, not only in moist patches (0.7 of the moist green).
  Their tips keep the straw and gold: a prairie that is ripening, not cured.

Nothing was added to the geometry, and no varying: the smoke test still counts 48 programs and at
most 8 rows.

**Measured** (`node tools/far-field-check.mjs --quality medium --time 0.045`, eye height, `main`
at 42a4875 beside this branch; L is the mean luminance of a band of ground distance, 0 to 255):

| Band, m | L toward the sun | Colour toward the sun | L away from the sun | `fine` toward the sun |
|---|---|---|---|---|
| 3-8 | 106 → 84 | 130 104 58 → 99 83 43 | 121 → 105 | 22.61 → 20.96 |
| 8-16 | 122 → 110 | 148 120 72 → 131 109 63 | 128 → 120 | 35.03 → 34.74 |
| 16-24 | 130 → 123 | 154 128 82 → 144 122 76 | 126 → 119 | 32.40 → 32.90 |
| 24-32 | 149 → 143 | 173 147 98 → 164 142 92 | 122 → 116 | 21.00 → 22.13 |
| 32-45 | 152 → 148 | 176 150 98 → 169 148 94 | 118 → 116 | 11.53 → 12.22 |
| 60-90 | 162 → 156 | 186 160 106 → 175 156 100 | 133 → 131 | 1.07 → 1.57 |
| 180-400 | 134 → 133 | 152 132 93 → 151 132 93 | 121 → 121 | 0.24 → 0.25 |

- The near field is darker and greener, the far field is as it was, and `fine` shows no new step
  between two bands: no layer got an edge.
- The price is a steeper run of brightness from the feet to the far field at eye height: the
  brightest band over the nearest was 1.53 toward the sun and 1.10 away from it, and is 1.86 and
  1.25. That is the shaded floor seen between resolved tufts against sunlit tops seen from afar,
  and it is how a meadow looks from standing height; whether it is too much is for the owner's eye.
- From 25 m up, looking toward the sun, the plain at 45 to 90 m is darker too (L 134 → 118 and
  143 → 130): from above, the floor now shows there.
- Performance (`node tools/perf-check.mjs dist --against` the build of `main`, twice): draw calls
  and triangles in a ratio of 1.00 in all six scenes both times. Frame time in software 1.06,
  0.80, 0.87, 0.79, 1.20, 1.02 and then 1.04, 1.01, 0.95, 1.13, 0.97, 1.08; script time 0.98, 1.07,
  0.97, 0.87, 1.16, 0.99 and then 1.01, 1.03, 1.11, 1.01, 1.03, 1.01. The one scene marked slower
  in the first run (`high`, standing) was 0.97 in the second. The script is 245.9 kB gzipped, as
  before.
- The look was judged from frames drawn in software at 1280 × 720 and 390 × 844: the page as it
  loads at each quality level, and five more cameras (from 0.5 to 7 m up) at the default time of
  day, at noon and in the evening. No real screen has shown it yet.

**Tried and dropped.**

- The floor's new colours with the canopy still forced past 38 m: a camera 7 m up carries a green
  disc around with it, gold beyond.
- The gap fraction alone at every distance, with the thin patches' canopy still gold: dark green
  blobs on the far plain wherever the grass is thin, like ponds.

### Short grass where the field stands thin (2026-12-31, `short-grass`)

A thin patch still had few tufts on its lawn, and the horse starts in one. Where the density
pattern fell under 0.02, the blade shader dropped six of every ten blades and seed stems and drew
the rest at half height, in the straw of the tall grass: sparse dry tufts on green.

Now every ordinary blade stays. Where the field stands thin the blades are short, down to 0.3 of
their full height (it was 0.5), and green to the tip. Only the seed stems thin out as before, so a
few dry stems stand over a short sward, as on grazed ground. A blade that was not drawn was still
sent to the graphics card and collapsed there, so this adds no triangles.

- Performance (`--against` the build of `main` at a8b476f): draw calls and triangles in a ratio
  of 1.00 in all six scenes; frame time in software 0.99, 0.98, 0.94, 0.85, 0.98, 0.90; script
  time 0.99, 1.02, 0.87, 0.99, 0.97, 0.88. The script is 246.0 kB gzipped (245.9 before).
- `node tools/far-field-check.mjs --quality medium --time 0.045`: past 45 m no band's mean
  luminance moves in any of the six views. Nearer, at eye height and away from the sun, the
  8-16 m band goes from L 120 to 114 and `fine` from 36.85 to 33.59, and the 16-24 m band from
  L 119 to 113 and 33.23 to 30.57: the grass of middling density is shorter too (0.65 of full
  height at half density, it was 0.75), and shows more of its green.
- Judged from the page as it loads at each quality level and from five more cameras, in software.

### Woods on the hills (2026-12-31, `hill-woods`)

The hills were pale all over and read as dunes, and the scene had no tree. Both places the scene
may come to match keep their trees off the open grass: snow gums ring the frost plain from the foot
of every slope, and in North Dakota juniper stands on the north slopes and ash in the draws
([`setting.md`](setting.md)). So the first trees stand on the hills, where both want them, and
they are shading and not geometry: the page's script had 8 kB of its budget left.

- **Where they stand.** Each vertex of the hills carries, beside its fold, how well trees do
  there: nothing on the plain (from a height of 3 m, in full from 14 m), more in a draw and on a
  slope turned from the noon sun. `WOODS` (0.35, by eye) is how wooded the hills are: it leaves
  the sunward slopes and the crests in grass. It is the one number to raise for a wooded rim and
  to lower for a slope with a few junipers.
- **The edge and the crowns.** In the fragment shader trees stand where that figure passes a
  threshold. Two noises move the threshold: the one that already varies the grass's colour, over
  some 100 m, which makes the woods' edge ragged, and one 8 m across, the crowns, which decides
  tree by tree at the edge, so that the edge is single trees and not a line. The crown noise is
  the crown's colour too, dark between crowns and olive on top, and it fades to its mean where a
  crown would be smaller than a pixel. It is the mean of two lookups, one of them by height: by
  the map position alone the crowns smeared into streaks down a steep slope.
- **The skyline.** The fringe on the skylines was 5.5 m high, for bushes. It is 13 m now, a
  tree's height by eye, and over the woods its lumps reach that height, so a wooded skyline is a
  line of crowns. The strips are the same in number.
- **A ruled line on one hill.** With a low sun one hill had a straight line up its slope, lit on
  one side and shaded on the other. It was the seam of the ring the hills are made of: the first
  and last columns of vertices lie on one line, and `computeVertexNormals()` gave each the normal
  of its own side. Under the evening sun (time of day 0.93) the direct light at the same point,
  333 m and 485 m out, was 1.00 on one column and 0.40 and 0.32 on the other. The normals now come
  from the height's own slope, and the line is gone.

What was measured, on the build of `hill-woods` against the build of `main` at 44e9566:

- Performance (`--against`, three runs): draw calls and triangles in a ratio of 1.00 in all six
  scenes, every run. Frame time in software 1.01, 1.06, 1.01, 0.99, 1.01, 0.90, then 0.96, 1.27,
  1.00, 0.97, 1.04, 1.15, then 1.00, 0.98, 1.01, 0.99, 0.96, 0.97: 1.02 on average, with one
  scene marked slower in one run and not in the other two. Script time 0.93, 0.97, 0.99, 0.87,
  1.08, 1.12, then 1.01, 0.86, 0.95, 0.96, 0.94, 0.96, then 1.04, 1.00, 1.01, 0.97, 0.56, 0.97.
  A first form gave the woods a noise of their own for the edge, three more lookups a pixel: its
  frames in software came to 1.06 on average over four runs, so the edge shares a noise now. The
  script is 246.2 kB gzipped (246.0 before).
- `node tools/far-field-check.mjs --quality medium --time 0.045`: nearer than 180 m no band's
  mean luminance moves by more than 1 and no `fine` by more than 0.12. On the hills toward the
  sun, at eye height, the spread of the 180-400 m band goes from 13.5 to 15.4 and of the
  400-1400 m band from 15.5 to 17.1.
- Judged from the page as it loads at each quality level, and from five more cameras at noon
  and in the evening, in software.

**What this leaves** of the goals: the plain past the blades is still tan at eye height. The
woods are a far sight only: no tree stands near enough to show a trunk, and where near trees may
stand hangs on the place (snow gums stand at the edge of the grass, cottonwoods never do). The
shape of the hills, how wooded they are, the trees' colours and the plain's wait for the owner's
choice of place ([`setting.md`](setting.md)), since a frost plain under snow gums and a prairie
under buttes want different ones.

## Conclusion

The scene does not have a draw-distance problem. It has a contrast schedule that stops at the
normals: colour is matched across the blade edge and variance is not, so the eye finds the edge
anyway. That reframing is the main result, because it moves the first fixes out of geometry, where
every option costs bytes, varyings or fill, and into a few lines of two fragment shaders. It also
sets expectations: on a flat plain at standing height everything past 100 m is some twenty rows of
pixels, so the far field can be made coherent in tone and structure but cannot be made large without
relief.

The decision that belongs to the owner is therefore whether a flat prairie is the intended subject.
If it is, proposals 0 to 6 finish the far field within or near the present budget. If rolling ground
is wanted, proposal 9 is a rebuild of the ground, hills and everything standing on them, and should
start from measured phone timings instead of from the single software-rendered frame that all of
today's far-field evidence rests on. The surveyed projects publish neither shimmer measurements nor
phone frame times, so the evidence set of proposal 0 would put this repository ahead of its sources
on exactly the two questions they leave open.

## Open questions

- **Flat prairie or rolling ground?** If the flat plain is the subject, proposals 0 to 6 finish the
  far field near the present budget. Rolling ground is proposal 9: a rebuild of the ground, the
  hills and everything standing on them, with a budget raise.
- **Is the present field even enough close up?** The chunked field answered the complaint of
  2026-12-18, and no record says whether the result was accepted. The proposals here act on the band
  behind the blades, not on the first 30 m.
- **Target phones.** Still undecided (also in
  [`IMPROVEMENTS.md`](../IMPROVEMENTS.md#open-questions-for-the-owner)). Proposals 0 and 8 need at
  least one named device.
- **Budget.** Proposals 1 and 2 took 1.2 kB, and 0.7 kB of the 254 kB is left; proposals 3, 4, 5
  and 7 took none. Proposals 8 and 9 need a raise of the limit in `tools/size-check.mjs`.

## Appendix: surveyed web projects

These two tables are copied from the working notes. Each row links the file on GitHub that the notes
cite for it, at a pinned commit; "by arithmetic" and similar remarks are the notes' own.

### Grass projects

| Project (licence) | Renderer | Blades or instances | Vertices per blade | Field size | Camera following | Level of detail | Field end | Ground beyond the blades | Source |
|---|---|---|---|---|---|---|---|---|---|
| spacejack/terra (CC BY-NC 4.0; grass and terrain files MIT) | three.js, raw shaders, WebGL1 level | 20,000 (mobile) to 500,000 (gamerig), 1 draw | 20 (4 segments, two faces) | square of side 2R, R = 50 to 175 | one patch wrapped in the vertex shader, centred one radius ahead of the camera | none | alpha fade 1.1R to 1.6R; fog to 20R | terrain texture goes dirt to grass 0.4R to 1.3R; shared light map | [grass.ts](https://github.com/spacejack/terra/blob/ed8d04dfc52874fbd1489ac7a39638092619a618/src/grass.ts#L14-L120), [app.ts](https://github.com/spacejack/terra/blob/ed8d04dfc52874fbd1489ac7a39638092619a618/src/app.ts#L17-L21), [grass.frag](https://github.com/spacejack/terra/blob/ed8d04dfc52874fbd1489ac7a39638092619a618/public/shader/grass.frag.glsl#L21-L24), [terrain.frag](https://github.com/spacejack/terra/blob/ed8d04dfc52874fbd1489ac7a39638092619a618/public/shader/terrain.frag.glsl#L45-L52) |
| spacejack/poaceae (CC BY-NC 4.0) | three.js | 20,000 to 300,000, 1 draw | 20 | square of side 2R, R = 50 to 200 | same wrapped patch | none | "grass fog" to a common colour by 2R, atmospheric fog to 10R | flat textured plane with the same two fogs | [app.ts](https://github.com/spacejack/poaceae/blob/3b34ef4e642af14fe30e97c67733afc614229fbf/ts/app.ts#L16-L20), [grass.ts](https://github.com/spacejack/poaceae/blob/3b34ef4e642af14fe30e97c67733afc614229fbf/ts/grass.ts#L109-L114), [world.ts](https://github.com/spacejack/poaceae/blob/3b34ef4e642af14fe30e97c67733afc614229fbf/ts/world.ts#L46-L47) |
| simondevyoutube/Quick_Grass (MIT) | three.js r156, WebGL2 | 3072 per 10 m patch, patches within 100 m, 1 draw per visible patch | 28 near, 8 far (6 or 1 segments, two faces) | radius 100 m | pooled patch grid snapped to 10 m, CPU distance and frustum test per cell | segments 6 to 1 at 15 m with a shader morph before the swap; height to zero at 100 m; density constant | blades shrink to nothing | terrain vertex colour goes blade-root to blade-tip colour 50 to 100 m, occlusion fades 25 to 50 m; far blade normals bent toward up | [grass-component.js](https://github.com/simondevyoutube/Quick_Grass/blob/6b56164272f213e353a4045d1439d071d5a968cd/src/base/render/grass-component.js#L27-L279), [grass vsh](https://github.com/simondevyoutube/Quick_Grass/blob/6b56164272f213e353a4045d1439d071d5a968cd/public/shaders/grass-lighting-model-vsh.glsl#L55-L182), [terrain vsh](https://github.com/simondevyoutube/Quick_Grass/blob/6b56164272f213e353a4045d1439d071d5a968cd/public/shaders/terrain-lighting-model-vsh.glsl#L53-L65) |
| brunosimon/folio-2025 (MIT) | three.js r187, WebGPURenderer, TSL, no compute for grass | 78,400, 1 draw | 3 | square sized to the visible ground area | wrapped with `mod` in the vertex node | same count, bigger blades when the area grows | fog tied to the visible area; no horizon in view | blades use the terrain's own colour node and an up normal | [Grass.js](https://github.com/brunosimon/folio-2025/blob/70764a94756cc4de564e493c8ba46c4b5fe03ed1/sources/Game/World/Grass.js#L12-L201), [View.js](https://github.com/brunosimon/folio-2025/blob/70764a94756cc4de564e493c8ba46c4b5fe03ed1/sources/Game/View.js#L213-L275) |
| al-ro grass (no licence) | three.js | 100,000 desktop, 10,000 mobile, 1 draw | 10 (alpha-mapped plane, `discard`) | box of width 215 (60 on mobile) | wrapped in the vertex shader around the origin | none | hard edge plus analytic fog | same height function in both shaders; ground colour equals blade-root hue | [grass.js](https://github.com/al-ro/al-ro.github.io/blob/8ccd05f02a8555acc2ec82cb9c85c807093935b3/projects/grass/grass.js#L22-L45), [wrap](https://github.com/al-ro/al-ro.github.io/blob/8ccd05f02a8555acc2ec82cb9c85c807093935b3/projects/grass/grass.js#L402-L411) |
| Nitash-Biswas/grass-shader-glsl (no licence) | three.js r177, React Three Fiber | 200,000 default ("400,000+" claimed), one InstancedMesh per 4-unit patch | 39 near, 15 far (7 or 3 segments, non-indexed) | static 60 x 60 | none | per-patch geometry swap at 20 units with hysteresis and a shader morph | hard edge | plain black plane | [Grass.jsx](https://github.com/Nitash-Biswas/grass-shader-glsl/blob/c50ba69e44ed238cca816c3eb8776bd39ae2d3f9/src/components/Grass.jsx#L12-L52), [README](https://github.com/Nitash-Biswas/grass-shader-glsl/blob/c50ba69e44ed238cca816c3eb8776bd39ae2d3f9/README.md#L74-L82) |
| thebenezer/FluffyGrass (MIT) | three.js r159 | 8,000 clump meshes, 1 draw | model from a GLB (count not stated) | small island | none | none | `FogExp2` 0.02 | single flat colour | [main.ts](https://github.com/thebenezer/FluffyGrass/blob/34745a1028067e90591bd388df60117edbefa23a/src/main.ts#L25-L73), [GrassMaterial.ts](https://github.com/thebenezer/FluffyGrass/blob/34745a1028067e90591bd388df60117edbefa23a/src/GrassMaterial.ts#L52-L57) |
| James-Smyth/three-grass-demo (MIT) | three.js | 100,000 merged on the CPU, 1 draw | 5 | circle of radius 15 | none | none | hard edge | none | [index.js](https://github.com/James-Smyth/three-grass-demo/blob/086fe4fcc178e174e6f06bf21de07847e3f84819/src/index.js#L8-L160) |
| keaukraine/webgl-flowers (MIT) | raw WebGL2 | 339 + 157 instances of pre-modelled grass patch meshes, 1 draw per visible tile and mesh type | model (count not stated) | 400 x 400 in 16 tiles | none (static), tile frustum culling | density setting draws a prefix of each tile's instance range | static scene; edge treatment not examined | not examined | [Renderer.ts](https://github.com/keaukraine/webgl-flowers/blob/350d2aff9a5be469fd982266b7160b86b4de21a4/src/Renderer.ts#L121-L128), [Utils.ts](https://github.com/keaukraine/webgl-flowers/blob/350d2aff9a5be469fd982266b7160b86b4de21a4/src/Utils.ts#L36-L128) |
| IceCreamYou/THREE.Terrain grass (MIT) | three.js | crossed billboards (4 per tuft by default) | 3 crossed quads | terrain-wide scatter, drawn within `maxDistance` | CPU compaction of the instance buffer when the camera moves | none (in or out) | hard cut-off | terrain texture blend uses the same altitude and slope weights as placement | [grass.js](https://github.com/IceCreamYou/THREE.Terrain/blob/c26841268bec85115040fde1a310a277dd9368bf/src/grass.js#L338-L345), [LOD](https://github.com/IceCreamYou/THREE.Terrain/blob/c26841268bec85115040fde1a310a277dd9368bf/src/grass.js#L596-L653) |

### Terrain and far-field projects

| Project (licence) | Method | Draw calls | Distance treatment | Source |
|---|---|---|---|---|
| felixpalmer/lod-terrain (MIT) | nested shells of tiles, each shell twice as coarse, one shared grid geometry, world-space vertex snapping and edge morph in the vertex shader | one per tile (76 at defaults, by arithmetic) | distance fog 300 to 1000 plus a height fog term in the fragment shader | [terrain.js](https://github.com/felixpalmer/lod-terrain/blob/4f8db08c1385d59f05a5b4e720d9705e666fc4b4/js/app/terrain.js#L36-L84), [terrain.vert](https://github.com/felixpalmer/lod-terrain/blob/4f8db08c1385d59f05a5b4e720d9705e666fc4b4/js/shaders/terrain.vert#L13-L77), [terrain.frag](https://github.com/felixpalmer/lod-terrain/blob/4f8db08c1385d59f05a5b4e720d9705e666fc4b4/js/shaders/terrain.frag#L75-L84) |
| spacejack/terra terrain (MIT-marked file) | one camera-following grid of up to 262,144 indices snapped to whole cells, height from a texture | 1 | linear fog to 20R | [terrain.ts](https://github.com/spacejack/terra/blob/ed8d04dfc52874fbd1489ac7a39638092619a618/src/terrain.ts#L14-L68) |
| jwagner/terrain (no licence) | CDLOD quadtree | "quite a lot of draw calls" (author) | analytic height fog integrated along the view ray | [README](https://github.com/jwagner/terrain/blob/ccdf275046531f2e4b2b46739b4b5846e8ad4166/README.rst), [terrain.js](https://github.com/jwagner/terrain/blob/ccdf275046531f2e4b2b46739b4b5846e8ad4166/src/engine/terrain.js#L195-L283), [atmosphere.glsl](https://github.com/jwagner/terrain/blob/ccdf275046531f2e4b2b46739b4b5846e8ad4166/shaders/atmosphere.glsl#L14-L19) |
| felixpalmer/procedural-gl-js (MPL-2.0) | map tiles chosen by a small GPU picking pass, skirts against cracks | per tile | exponential distance fog `uFogIntensity * (1 - exp(-dist * uFogDropoff))` | [picking.js](https://github.com/felixpalmer/procedural-gl-js/blob/1ff6e97313da000e677947cc03ab8375738ea9ab/src/picking.js#L26-L36), [mapTile.js](https://github.com/felixpalmer/procedural-gl-js/blob/1ff6e97313da000e677947cc03ab8375738ea9ab/src/geometry/mapTile.js#L36-L42), [fog.glsl](https://github.com/felixpalmer/procedural-gl-js/blob/1ff6e97313da000e677947cc03ab8375738ea9ab/shaders/fog.glsl#L12-L15) |
| nwpointer/three-landscape (MIT) | splat material with pre-rendered, mip-mapped far diffuse and normal maps blended in by depth | 1 | far maps replace the layer stack | [TerrainMaterial.tsx](https://github.com/nwpointer/three-landscape/blob/dab559a10a3db4fceba57e2dbf433d0d79e6bcbc/package/src/three/TerrainMaterial.tsx#L272-L297) |
| three.js `webgl_geometry_terrain` (MIT) | one `PlaneGeometry(7500, 7500, 255, 255)` with a texture generated on the CPU | 1 | `FogExp2(0xefd1b5, 0.0025)` | [example](https://github.com/mrdoob/three.js/blob/7e89746a687bb88271253698fa108b1dd59825d0/examples/webgl_geometry_terrain.html#L49-L81) |

## Sources

Every source is linked where it is used above, and
[`docs/RESOURCES.md`](../RESOURCES.md#drawing-to-long-distances-research-of-2026-12-22) §6 lists
them with one line each. By the licences the notes recorded (in the appendix), code could be taken
into this GPL-3.0 project with attribution from the MIT projects: Quick_Grass, folio-2025,
lod-terrain, THREE.Terrain, three-landscape, webgl-flowers, FluffyGrass, three-grass-demo and the
MIT-marked grass and terrain files of terra. procedural-gl-js is MPL-2.0, a per-file copyleft whose
terms need reading before any of its files are combined with this code. From poaceae and the rest of
terra (CC BY-NC 4.0), and from al-ro's grass, grass-shader-glsl and jwagner/terrain (no licence),
only ideas can be used. Nothing has been copied from any of them, and each repository's licence file
should be read again before anything is.
