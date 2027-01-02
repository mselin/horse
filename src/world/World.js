// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// The world around the horse: sky, sun, ground, grass, hills and dust.
//
// What it is for. One class, World, makes everything in the scene around the
// horse: the sky, the sun with its shadow, the environment map that lights the
// scene from the sky, the haze, the ground, the instanced blades of grass that
// move in the wind near the camera, the fan-shaped clumps past them, a ring of
// hills and the dust the hooves raise. It also holds the time of day, meters
// the light for the exposure, and keeps the eagle of Eagle.js in its sky, the
// herd of Bison.js on its plain, the small birds of Birds.js near the horse and
// the hare of Hare.js in its grass.
//
// How it is loaded. src/main.js makes one World with the grass density and
// reach of the chosen quality and the size of the shadow map. Each frame it
// calls update(). Its time-of-day slider calls setTimeOfDay(), and its footfall
// callback calls emitDust(). It reads meter for the exposure, sunDir for the
// hair and grassDrawn for the statistics. It hands the vectors of occUniforms
// and grassHead to Horse.occluders(), which fills them each frame.
// tools/grass-pop-check.mjs runs placeGrass() on a stand-in, and
// tools/far-field-check.mjs reaches the page's World through window.__app.
//
// The idea. Nothing is loaded: no texture and no model. Ground, blades, clumps
// and hills are three.js Lambert materials whose shaders are patched in
// onBeforeCompile, and the look comes from noise over the ground plane in world
// metres. The ground, the blades and the clumps take the same noise
// (GROUND_FN), so they agree on where the field is golden, thin, moist or
// bronze, and they hand over to one another without an edge: blades near the
// camera, clumps past them, then the ground as the tops of the grass seen from
// afar. The hills take the same colours and light, and all of it lies under one
// haze. Grass grows out of the ground and sinks into it instead of popping
// (docs/research/grass-popping.md). docs/research/far-field.md has what was
// measured and built for the far field.
//
// How it is laid out. First the constants of the light, then the pieces of GLSL
// that the materials are put together from: GROUND_FN, FADE_FN, GRASS_END,
// GRASS_LIGHT, CANOPY_LIGHT, OCC_FN, HAZE_PARS, HAZE_FRAGMENT, CLOUD_FN,
// HILL_SHADE and HILL_COLOR. Then the class: the constructor with the sky, the
// sun, the environment and the haze, then setTimeOfDay(), buildGround(),
// buildGrass() with grassChunk() and placeGrass(), buildFarGrass(),
// buildHills() with hillVertex() and buildHillFins(), buildDust() with
// emitDust(), and update().
// Last come mulberry() and addSkyGain(), which the class calls.
//
// What it leaves out. The plain is flat. The hills are a backdrop: they move
// with the focus, so the horse never reaches them. The only shadow map is the
// sun's, a square of 8 m around the horse. The ground and the blades receive
// it, and nothing made here casts into it: the horse and its hair do. The
// module does not set the exposure: src/main.js does, from meter.

import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { Birds } from './Birds.js';
import { Bison } from './Bison.js';
import { Eagle } from './Eagle.js';
import { Hare } from './Hare.js';

// The light. The sun's height gives the strength of the sun in the three.js
// Sky. That strength at the default time of day is the reference for the sky
// gain, the light level and the meter that setTimeOfDay() works out.

// Sun elevation in degrees for a time of day (0 = sunrise, 0.5 = noon,
// 1 = sunset): 2 at either end, 60 at noon.
const sunElevation = (t) => Math.sin(Math.PI * t) * 58 + 2;
// Its compass bearing in degrees, from the +z axis toward +x. The low sun of
// the default time stands ahead of the horse's first heading, so that its
// light rakes the flanks.
const sunAzimuth = (t) => 70 + t * 100;
// The sun's strength in the three.js Sky (Sky.js sunIntensity: EE 1000, cutoff
// π/1.95, steepness 1.5) for the cosine of the sun's zenith angle.
const skySunE = (cosZenith) => 1000 * Math.max(0, 1 - Math.exp(-(Math.PI / 1.95 - Math.acos(cosZenith)) / 1.5));
// How far the exposure follows the light (1 = fully, 0 = fixed exposure). At
// 0.4 the ground at noon is about 10 % brighter on screen than at the default
// time. With 0.8 noon is darker than dawn, and with 0 it stays near the tone
// curve's shoulder.
const METER_SLOPE = 0.4;
// The sun's strength at the default low sun (t 0.045), which is the reference:
// the sky and the exposure are tuned by eye there, so the sky gain, the light
// level and the meter are all 1 at that time.
const SKY_E0 = skySunE(Math.sin(THREE.MathUtils.degToRad(sunElevation(0.045))));

// The pieces of GLSL follow. Each is a string that the materials of the class
// put into their shaders.

// Noise over the ground plane, and the look of the grass seen from afar. The
// ground, the blades, the far clumps and the hills all include it. wHash,
// wNoise, wFbm and wFbm3 are a hash and the value noise built on it, in one,
// five and three octaves. wHot is the hotspot: the field is brighter where the
// view runs straight down-sun. wTurf is the short green grass of the floor.
// wBig, wCanopy, wLand, wLandCol and wClump give the colour of the grass seen
// from afar, and wCanopyLit gives its light. The comments inside the string
// say what each returns.
const GROUND_FN = /* glsl */ `
float wHash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float wNoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(wHash(i), wHash(i+vec2(1,0)), f.x), mix(wHash(i+vec2(0,1)), wHash(i+vec2(1,1)), f.x), f.y); }
float wFbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*wNoise(p); p*=2.07; a*=0.5; } return s; }
// three octaves, scaled to the same mean as wFbm: cheaper, for the grass patches
float wFbm3(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<3;i++){ s+=a*wNoise(p); p*=2.07; a*=0.5; } return s * 1.107; }
// brighter where the view is straight down-sun (the shadow-hiding hotspot)
float wHot(vec3 v, vec3 l){ float cg = dot(v, l); return 1.0 + 0.3 / (1.0 + sqrt(max(1.0 - cg, 0.0) / max(1.0 + cg, 1e-4)) / 0.06); }
// The grass seen from afar, as the far ground, the far clumps and the last of the blades
// show it. wBig: where it stands golden in big patches. wTurf: the short green grass of the
// floor. wCanopy: its colour, wTurf where it grows thin and greener where it is moist
// (patchN: wFbm3(wp * 0.08), as the blades have it).
float wBig(vec2 wp){ return smoothstep(0.3, 0.7, wFbm(wp * 0.012 + 7.0)); }
vec3 wTurf(float n){ return mix(vec3(0.17, 0.2, 0.065), vec3(0.27, 0.28, 0.1), n); }
vec3 wCanopy(float big, float patchN){
  vec3 c = mix(wTurf(0.5), mix(vec3(0.4, 0.3, 0.13), vec3(0.56, 0.43, 0.2), big), smoothstep(0.15, 0.5, patchN));
  return mix(c, vec3(0.19, 0.22, 0.07), smoothstep(0.55, 0.8, patchN) * 0.5);
}
// The lie of the land, hundreds of metres across, as on the hills: 1 in a stand of bronze
// bluestem, -1 in a greener swale. The ground, the far clumps and the blades all take it.
float wLand(vec2 wp){ float m = wFbm3(wp * 0.004 + 42.5); return smoothstep(0.56, 0.68, m) - smoothstep(0.4, 0.28, m); }
vec3 wLandCol(vec3 c, float l){ return mix(mix(c, vec3(0.42, 0.22, 0.11), 0.45 * max(l, 0.0)), vec3(0.13, 0.14, 0.05), 0.5 * max(-l, 0.0)); }
// wClump: clumps and stands of 1-9 m in it, lighter and darker (-0.6..0.6); each size fades
// out before it gets smaller than a few pixels, so it never shimmers (fp: the ground a pixel
// spans, in metres).
float wClump(vec2 wp, float fp){
  return (wNoise(wp * 0.8 + 3.1) - 0.5) * (1.0 - smoothstep(0.12, 0.35, fp * 0.8))
       + (wNoise(wp * 0.33 + 9.7) - 0.5) * (1.0 - smoothstep(0.12, 0.35, fp * 0.33)) * 0.8
       + (wNoise(wp * 0.11 + 1.3) - 0.5) * (1.0 - smoothstep(0.12, 0.35, fp * 0.11)) * 0.6;
}
// wCanopyLit: the sunlight it sends back (before the Lambert 1/pi), standing for a tangle of
// straw and grass rather than flat earth: its blades face every way, so a low sun still
// lights it and a high sun lights it a little less than bare ground.
// far: 1 where the surface stands for a whole canopy seen from afar; glow: scales the glow toward the sun
vec3 wCanopyLit(vec3 c, vec3 n, vec3 v, vec3 l, float far, float glow){
  float nlUp = saturate(dot(n, l));
  vec3 sv = v - n * dot(v, n);
  vec3 lt = l - n * dot(l, n);
  float lh = length(lt);
  float ca = dot(sv, lt) / max(length(sv) * lh, 1e-4);
  float nlV = lh * (0.25 + 0.3925 * ca + 0.1425 * ca * ca);
  float kUp = pow(1.0 - saturate(dot(v, n)), 2.0);
  float irr = 0.3 + 0.5 * mix(nlUp, nlV, kUp);
  // looking toward the sun, the grass glows with the light coming through it (as the blades do)
  float fwd = pow(saturate(dot(-v, l)), 5.0) * 1.6;
  // a canopy is brighter seen edge-on than from above (the "bowl" of grassland
  // reflectance models): 1 at the angle the blades end, 0.82 on a slope facing
  // the viewer, 1.1 at the horizon
  float bowl = mix(1.0, pow(saturate(dot(n, v)) + 0.1, -0.22) * 0.668, far);
  return irr * c * bowl + (c * c * 2.2 + c * 0.25) * fwd * 0.8 * glow;
}
`;

// Grass and far combs grow out of the ground and sink into it instead of
// popping (docs/research/grass-popping.md). Each one gets its own distance for
// every thinning test: isst() inverts smoothstep(0, 1, x), so a random r gives
// the distance at which a smoothstep ramp would reach it, and the field thins
// along the same curve as a hard cut. fadeAt() is the share of the height left
// at camera distance dcam for a cut at d: it falls linearly over uFade metres
// centred on d (3 m: 7 frames at 30 fps at a gallop).
const FADE_FN = /* glsl */ `
uniform float uFade;
float isst(float y){ return 0.5 - sin(asin(1.0 - 2.0 * clamp(y, 0.0, 1.0)) / 3.0); }
float fadeAt(float d, float dcam){ return clamp((d - dcam) / uFade + 0.5, 0.0, 1.0); }
`;

// Where the blades end: a ragged line fixed to the ground at 0.82-0.97 of
// uEdge, with a band of GRASS_BAND * uEdge before it over which whole clumps
// sink (blades) or come up (combs), each at its own distance. Both shaders
// share it, so the combs take over clump for clump; the CPU's chunk counts rely
// on no blade being left past 0.97 * uEdge.
const GRASS_END = /* glsl */ `
#define GRASS_BAND 0.15
float grassEnd(vec2 wpos){ return uEdge * (0.97 - 0.15 * wNoise(wpos * 0.09)); }
`;

// Lighting for thin grass blades (replaces Lambert's direct term): diffuse on
// the lit side, light through the blade from behind, a bright forward glow
// when looking toward the sun, and a faint waxy sheen. directLight.color
// already carries the shadow. Over the far half of their reach the blades give
// this up for the ground's light (and its colour, in the blades' colour code):
// the field then loses its texture before it loses its blades, and no line
// shows where they end against the plain, which has none.
const GRASS_LIGHT = /* glsl */ `
varying vec3 vViewPosition;
struct LambertMaterial { vec3 diffuseColor; float specularStrength; };
float gAO = 1.0; // sky light the horse leaves (contactAO)
float gOwn = 1.0; // how much of its own colour and light a blade keeps: 0 where it is lit as the ground
float gFar = 0.0; // as the ground's (CANOPY_LIGHT)
void RE_Direct_Lambert(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  float nl = dot(geometryNormal, directLight.direction);
  vec3 c = material.diffuseColor;
  vec3 lit = saturate((nl + 0.25) / 1.25) * c;
  // transmitted light is tinted by the blade: deeper and more saturated
  vec3 through = c * c * 2.2 + c * 0.25;
  float back = saturate(-nl) * 0.55;
  float fwd = pow(saturate(dot(-geometryViewDir, directLight.direction)), 5.0) * 1.6;
  float thinTip = 0.35 + 0.65 * vGH;
  vec3 hv = normalize(directLight.direction + geometryViewDir);
  float sheen = pow(saturate(dot(geometryNormal, hv)), 20.0) * 0.12 * vGH;
  // vGUp.y: share of the sunlight that gets this far down into the grass
  vec3 e = vGUp.y * (BRDF_Lambert(lit + through * (back + fwd) * thinTip) + sheen);
  if (gOwn < 1.0) e = mix(BRDF_Lambert(wCanopyLit(c, geometryNormal, geometryViewDir, directLight.direction, gFar, 1.0)), e, gOwn);
  reflectedLight.directDiffuse += wHot(geometryViewDir, directLight.direction) * directLight.color * e;
}
void RE_IndirectDiffuse_Lambert(const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  // less of the sky reaches the base of the clump
  reflectedLight.indirectDiffuse += gAO * irradiance * BRDF_Lambert(material.diffuseColor) * (1.0 - 0.5 * gOwn * (1.0 - smoothstep(0.0, 0.6, vGH)));
}
#define RE_Direct RE_Direct_Lambert
#define RE_IndirectDiffuse RE_IndirectDiffuse_Lambert
`;

// Lighting for the ground and whatever else stands for the grass seen from afar
// (wCanopyLit in GROUND_FN).
const CANOPY_LIGHT = /* glsl */ `
varying vec3 vViewPosition;
struct LambertMaterial { vec3 diffuseColor; float specularStrength; };
float gCover = 1.0; // share of the view taken by grass rather than the soil and thatch under it
float gFar = 0.0; // 1 where the surface stands for a whole canopy seen from afar (far ground, hills)
float gCloud = 1.0; // sunlight left under the cloud shadows
float gGlow = 1.0; // scales the glow toward the sun (more where the grass stands thin against the sky)
float gAO = 1.0; // sky light the horse leaves (contactAO; near ground only)
void RE_Direct_Lambert(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  vec3 e = wCanopyLit(material.diffuseColor, geometryNormal, geometryViewDir, directLight.direction, gFar, gCover * gGlow);
  reflectedLight.directDiffuse += gCloud * wHot(geometryViewDir, directLight.direction) * directLight.color * BRDF_Lambert(e);
}
void RE_IndirectDiffuse_Lambert(const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  reflectedLight.indirectDiffuse += gAO * irradiance * BRDF_Lambert(material.diffuseColor);
}
#define RE_Direct RE_Direct_Lambert
#define RE_IndirectDiffuse RE_IndirectDiffuse_Lambert
`;

// Contact occlusion: the sky light the horse hides from the ground and the
// grass around it (it multiplies only their ambient term; the sun's shadow is
// the shadow map's). Each frame Horse.occluders() sets spheres for the trunk
// and the head and upright cylinders for the legs. Receivers count as level
// (normal up): for the grass, whose ambient light is mostly sky, that is near
// enough.
const OCC_FN = /* glsl */ `
uniform vec4 uOccS[4]; // spheres: centre, radius
uniform vec4 uOccL[4]; // legs: x and z of the hoof, heights of the sole and the top
#define OCC_LEG_R 0.055
float contactAO(vec3 p) {
  float far = length(p.xz - uOccS[1].xz);
  if (far > 3.5) return 1.0;
  float ao = 1.0;
  for (int i = 0; i < 4; i++) {
    // a sphere above the horizon of a level surface hides cos(elevation)·(r/l)² of its sky
    vec3 d = uOccS[i].xyz - p;
    float il2 = 1.0 / max(dot(d, d), 1e-4);
    ao *= 1.0 - clamp(d.y * sqrt(il2) * uOccS[i].w * uOccS[i].w * il2, 0.0, 1.0);
    // an upright cylinder: the share of the horizon it spans, times the
    // cosine-weighted share of the sky between the elevations of its ends
    vec4 g = uOccL[i];
    float dd = max(length(g.xy - p.xz), OCC_LEG_R * 1.1), dd2 = dd * dd;
    float h1 = max(g.z - p.y, 0.0), h2 = max(g.w - p.y, 0.0);
    ao *= 1.0 - asin(OCC_LEG_R / dd) / PI * (h2 * h2 / (h2 * h2 + dd2) - h1 * h1 / (h1 * h1 + dd2));
  }
  return mix(ao, 1.0, smoothstep(2.5, 3.5, far));
}
`;

// Fog for the grass, ground and hills: one density for all, thinning with
// height, and a colour that depends on the view direction (bluish sky away
// from the sun, warm glow toward it). Needs vWPos. HAZE_EDGE also fades the
// ground fully into the haze before its far edge.
const HAZE_PARS = /* glsl */ `
uniform vec3 uSunDirW, uHazeSky, uHazeSun;
`;
const HAZE_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  {
    // mean haze density along the view ray, for a haze that halves every ~100 m of height
    float y0 = max(cameraPosition.y, 0.0), y1 = max(vWPos.y, 0.0), dy = y1 - y0;
    float hd = abs(dy) > 1.0 ? (exp(-y0 / 150.0) - exp(-y1 / 150.0)) * 150.0 / dy : exp(-y0 / 150.0);
    float fogF = 1.0 - exp(-vFogDepth * fogDensity * 0.32 * hd);
#ifdef HAZE_EDGE
    fogF = max(fogF, smoothstep(1000.0, 1400.0, length(vWPos.xz - cameraPosition.xz)));
#endif
    // the glow follows the real angle to the sun, so it leaves the horizon as the sun climbs
    float toSun = saturate(dot(normalize(vWPos - cameraPosition), uSunDirW));
    vec3 haze = mix(uHazeSky, uHazeSun, pow(toSun, 3.0));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, haze, fogF);
  }
#endif
`;

// Cloud shadows on the far field: where the ray toward the sun meets a cloud
// layer 1.5 km up, clouds about 800 m across drifting with the wind. Needs
// HAZE_PARS, GROUND_FN, uTime and uWind.
const CLOUD_FN = /* glsl */ `
float wCloud(vec3 p) {
  vec2 q = p.xz + uSunDirW.xz / max(uSunDirW.y, 0.1) * (1500.0 - p.y);
  float n = wFbm3(q * 0.0012 + uWind * (uTime * 0.012));
  return 1.0 - 0.5 * smoothstep(0.56, 0.7, n);
}
`;

// A slope turned from the sun lies in the hill's own shadow. Taken from the
// smooth slope, before the relief: that is too fine to carry a shadow edge. The
// canopy light alone keeps 0.3 of the sun on every slope, which lights the
// hills like smooth domes (docs/research/far-field.md, proposal 5).
const HILL_SHADE = 'gCloud *= smoothstep(-0.1, 0.2, dot(normal, directionalLights[0].direction));';

// The hills' colour at hill-local point hp (world point wpos, fw as aFold: the
// fold and how well trees do there; steep: 0 on level ground, 1 on a wall).
// brush: what stands on the point, 1 for dark brush and up to 4 for trees; the
// fringe on the skyline takes its height from it and the slopes their crowns'
// relief.
// The beds: the hills are the buttes of Theodore Roosevelt National Park,
// whose slopes are bare clay in level beds, yellow and tan below, greyer and
// browner above (docs/research/setting.md). A slope steeper than about 14
// degrees starts to show them and one over 28 degrees is all clay, less in a
// draw, where brush holds. One noise read by height alone makes the beds 2 to
// 10 m thick: its high values are dark seams of lignite and its low ones the
// red of baked clay. The height is shifted by up to 3 m over some 100 m, so
// that no bed is ruled. Colours, thicknesses and angles are by eye.
// The woods: trees stand where aFold.y passes a threshold, made ragged over
// some 100 m by the noise that already varies the grass's colour (n, whose
// mean is 0.48): a noise of the woods' own cost three more lookups a pixel.
// One noise 8 m across is the crowns: it decides tree by tree at the woods'
// edge, so that the edge is single trees and not a line, and it is each
// crown's colour, dark between crowns and olive on top. It is the mean of two
// lookups, one of them by height, or the crowns smear into streaks down a
// steep slope, and it fades to its mean where a crown would be smaller than a
// pixel. The colours are by eye (docs/research/far-field.md, "Woods on the
// hills"). Needs GROUND_FN, uTime, uWind.
const HILL_COLOR = /* glsl */ `
vec3 hillColor(vec2 hp, vec3 wpos, vec2 fw, float steep, out float brush) {
  float fold = fw.x;
  float n = wFbm(hp * 0.01);
  float sp = wFbm3(hp * 0.03 + 11.0);
  // the plain's canopy colours, with stands of bronze bluestem
  vec3 c = mix(vec3(0.4, 0.3, 0.13), vec3(0.56, 0.43, 0.2), smoothstep(0.3, 0.7, n));
  c = mix(c, vec3(0.42, 0.22, 0.11), smoothstep(0.58, 0.72, sp) * 0.45);
  // the plain's own stands and swales run up onto the foot of the hills, so none ends in a line there
  float lf = 1.0 - smoothstep(180.0, 320.0, length(hp));
  if (lf > 0.0) c = wLandCol(c, wLand(wpos.xz) * lf);
  // draws: denser, greener grass and brush; crests: short, pale grass
  float draw = smoothstep(0.1, 0.7, fold + 0.4 * (sp - 0.5));
  c = mix(c, vec3(0.13, 0.14, 0.05), draw * 0.7);
  // bare clay in level beds
  float y = wpos.y + 5.0 * (n - 0.48);
  float bed = wNoise(vec2(y * 0.3, 4.0));
  vec3 clay = mix(vec3(0.55, 0.42, 0.22), vec3(0.36, 0.33, 0.29), smoothstep(22.0, 45.0, y));
  clay = mix(clay, vec3(0.12, 0.1, 0.09), smoothstep(0.6, 0.68, bed) * 0.85);
  clay = mix(clay, vec3(0.46, 0.22, 0.13), smoothstep(0.3, 0.22, bed) * 0.6);
  float bare = smoothstep(0.03, 0.12, steep) * (1.0 - 0.6 * draw);
  c = mix(c, clay, bare);
  // dark clumps of brush, thickest in the draws, which give the slopes their scale
  brush = smoothstep(0.62, 0.78, wNoise(hp * 0.07 + 5.0)) * (0.25 + 0.75 * draw) * (1.0 - 0.7 * bare);
  c = mix(c, vec3(0.07, 0.08, 0.03), brush * 0.8);
  c = mix(c, vec3(0.62, 0.52, 0.32), smoothstep(0.3, 0.9, -fold) * 0.25);
  // woods
  float crown = 0.5 * (wNoise(hp * 0.13 + 2.0) + wNoise(vec2(hp.x - hp.y, wpos.y * 1.7) * 0.13 + 9.0));
  crown = mix(0.5, crown, 1.0 - smoothstep(1.2, 3.5, length(fwidth(hp))));
  float tree = smoothstep(0.4, 0.55, fw.y + 0.7 * (n - 0.48) + 0.7 * (crown - 0.5) - 0.25 * bare);
  c = mix(c, mix(vec3(0.04, 0.055, 0.03), vec3(0.17, 0.2, 0.1), smoothstep(0.3, 0.7, crown)), tree);
  brush += 3.0 * tree;
  // the far plain's wind waves, lighter where the grass leans away from the viewer
  vec2 sw2 = vec2(dot(wpos.xz, uWind), dot(wpos.xz, vec2(-uWind.y, uWind.x)));
  float g2 = smoothstep(0.4, 0.8, wNoise(sw2 * vec2(0.025, 0.007) - vec2(uTime * 0.15, 0.0)));
  float lean = dot(uWind, normalize(wpos.xz - cameraPosition.xz));
  return c * (1.0 + g2 * (0.02 + 0.06 * lean));
}
`;

// The world. The constructor makes the sky, the lights and the uniforms that
// the parts share. Each build method then adds one part to the scene.
export class World {
  constructor(renderer, scene, { grassDensity = 100, grassReach = 45, shadowSize = 4096 } = {}) {
    this.opts = { grassDensity, grassReach, shadowSize };
    this.renderer = renderer;
    this.scene = scene;
    this.fwd = new THREE.Vector3();
    this.time = 0;

    // The sky: the three.js Sky, with clouds where it has them. update() keeps
    // it around the camera, and setTimeOfDay() moves its sun.
    this.sky = new Sky();
    this.sky.scale.setScalar(4500);
    const su = this.sky.material.uniforms;
    su.turbidity.value = 9;
    su.rayleigh.value = 2.4;
    su.mieCoefficient.value = 0.006;
    su.mieDirectionalG.value = 0.82;
    // no hard sun disc: its radiance (~6e4) would bloom over the whole frame;
    // the Mie glow around the sun remains
    if (su.showSunDisc) su.showSunDisc.value = 0;
    addSkyGain(this.sky);
    if (su.cloudCoverage) {
      su.cloudCoverage.value = 0.32;
      su.cloudDensity.value = 0.5;
      su.cloudElevation.value = 0.6;
    }
    scene.add(this.sky);

    // The sun and its shadow map, whose camera spans 8 m: update() keeps it on
    // the horse. setTimeOfDay() sets the sun's colour and strength. The
    // hemisphere light is a weak fill.
    this.sun = new THREE.DirectionalLight();
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(shadowSize, shadowSize);
    const sc = this.sun.shadow.camera;
    sc.left = -4;
    sc.right = 4;
    sc.top = 4;
    sc.bottom = -4;
    sc.near = 1;
    sc.far = 60;
    this.sun.shadow.bias = -0.0002;
    this.sun.shadow.normalBias = 0.025;
    this.sun.shadow.radius = 3;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight('#bcd4ff', '#6b5236', 0.25);
    scene.add(this.hemi);

    // The light of the sky on everything: a second scene, with a Sky of its own
    // and a disc for the ground, which setTimeOfDay() renders into the scene's
    // environment map.
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envSky = new Sky();
    this.envSky.scale.setScalar(1000);
    // the sun disc carries enormous radiance: keep it out of the IBL (the
    // directional light provides the sun)
    if (this.envSky.material.uniforms.showSunDisc) this.envSky.material.uniforms.showSunDisc.value = 0;
    addSkyGain(this.envSky);
    this.envScene.add(this.envSky);
    this.envGroundColor = new THREE.Color('#5a4a35');
    const envGround = new THREE.Mesh(new THREE.CircleGeometry(900, 32), new THREE.MeshBasicMaterial({ color: this.envGroundColor.clone() }));
    this.envGround = envGround;
    envGround.rotation.x = -Math.PI / 2;
    envGround.position.y = -2;
    this.envScene.add(envGround);
    this.envTarget = null;

    // The haze. scene.fog gives the fog of three.js to every material that
    // takes it. The ground, the grass and the hills put HAZE_FRAGMENT in its
    // place, which keeps the fog's density (0.0021 × 0.32, about 6.7e-4 per
    // metre at ground level: docs/research/far-field.md) and takes its colours
    // from hazeUniforms.
    this.fogColor = new THREE.Color('#d8b991');
    scene.fog = new THREE.FogExp2(this.fogColor, 0.0021);
    // wind and time shared by the grass and the ground (waves roll across both)
    this.fieldUniforms = { uTime: { value: 0 }, uWind: { value: new THREE.Vector2(0.86, 0.5) }, uSunSin: { value: 1 } };
    // aerial perspective for the ground and hills: haze is bluish away from the
    // sun and warm toward it, so the hills fade into the sky behind them
    this.hazeUniforms = {
      uSunDirW: { value: new THREE.Vector3(0, 1, 0) },
      uHazeSky: { value: new THREE.Color() },
      uHazeSun: { value: new THREE.Color() },
    };

    // contact occlusion (OCC_FN): no occluders until Horse.occluders()
    // fills them
    this.occUniforms = {
      uOccS: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
      uOccL: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
    };

    // The parts, then the light of the default time of day (t 0.045).
    this.buildGround();
    this.buildGrass();
    this.buildFarGrass();
    this.buildHills();
    this.buildDust();
    this.eagle = new Eagle();
    this.bison = new Bison(mulberry(41));
    this.birds = new Birds(mulberry(53));
    this.hare = new Hare(mulberry(31));
    scene.add(this.eagle.mesh, this.bison.mesh, this.birds.mesh, this.hare.mesh);
    this.setTimeOfDay(0.045);
  }

  // Sets the light for a time of day t (0 = sunrise, 0.5 = noon, 1 = sunset):
  // where the sun stands, its colour and strength, the gain of the sky, the
  // colours of the fog and the haze, the meter for the exposure, and the
  // environment map, rendered again.
  setTimeOfDay(t) {
    const elev = sunElevation(t); // degrees
    const az = sunAzimuth(t);
    const phi = THREE.MathUtils.degToRad(90 - elev);
    const theta = THREE.MathUtils.degToRad(az);
    this.sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    this.envSky.material.uniforms.sunPosition.value.copy(this.sunDir);
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG', 'cloudCoverage', 'cloudDensity', 'cloudElevation'])
      if (this.envSky.material.uniforms[k]) this.envSky.material.uniforms[k].value = this.sky.material.uniforms[k].value;
    // warm low sun, whiter high sun
    const warm = THREE.MathUtils.clamp(1 - (elev - 4) / 40, 0, 1);
    this.sun.color.setRGB(1, 0.93 - 0.2 * warm, 0.84 - 0.36 * warm);
    this.sun.intensity = 1.2 + 2.6 * THREE.MathUtils.clamp(elev / 25, 0, 1);
    // Sky and ambient follow the sun's strength more gently (sky radiance then
    // grows as sunE^0.5); the haze and fog colours, which stand for the sky
    // near the horizon, scale with it, so the hills still fade into the sky at
    // noon.
    const sunE = Math.max(skySunE(this.sunDir.y), 1);
    const skyGain = Math.min(SKY_E0 / sunE, 1.5);
    this.sky.material.uniforms.skyGain.value = skyGain;
    this.envSky.material.uniforms.skyGain.value = skyGain;
    this.light = Math.sqrt(sunE / SKY_E0); // light level, 1 at the default time of day
    const hl = this.light;
    this.envGround.material.color.copy(this.envGroundColor).multiplyScalar(hl); // light bounced off the ground
    this.fogColor.setRGB((0.8 - 0.04 * warm) * hl, (0.74 - 0.06 * warm) * hl, (0.66 - 0.12 * warm) * hl);
    this.scene.fog.color.copy(this.fogColor);
    const hz = this.hazeUniforms;
    hz.uSunDirW.value.copy(this.sunDir);
    this.fieldUniforms.uSunSin.value = this.sunDir.y;
    hz.uHazeSky.value.setRGB((0.38 + 0.05 * warm) * hl, 0.5 * hl, (0.62 - 0.04 * warm) * hl);
    hz.uHazeSun.value.setRGB(1.05 * hl, (0.9 - 0.08 * warm) * hl, (0.72 - 0.2 * warm) * hl);
    // Incident-light meter, as a photographer meters daylight: exposure falls
    // as the light rises, but not all the way, so noon still reads brighter
    // than dawn.
    this.meter = Math.pow(this.light, -METER_SLOPE);
    // the environment map, from the sky and the ground as this time lights them
    if (this.envTarget) this.envTarget.dispose();
    this.envTarget = this.pmrem.fromScene(this.envScene, 0, 0.1, 2000);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.35;
  }

  // The ground under the grass: thatch (dead grass lying flat) where the grass
  // grows, dirt in the bare patches. Far away it stands in for the grass, so
  // it takes on the colour of the grass tops, with the gusts rolling across it.
  buildGround() {
    const geo = new THREE.PlaneGeometry(3000, 3000, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.fieldUniforms, this.hazeUniforms, this.occUniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nuniform float uTime;\nuniform vec2 uWind;\n#define HAZE_EDGE\n' + HAZE_PARS + GROUND_FN + CLOUD_FN + OCC_FN)
        // The colour. Near the camera it is the floor between the tufts: a mat
        // of short grass over litter, in the colours of the blades' lower
        // halves, so that the tufts stand in it and not on it. It is the short
        // green grass alone (wTurf) where the field stands thin, and close up
        // it has tufts a hand across and fibres, short blades and straws lying
        // every way: three sets of fine streaks that fade before they get finer
        // than a pixel. The floor used to be thatch and soil in the colour of
        // the sunlit tops, and from eye height the field read as tufts on sand
        // (docs/research/far-field.md, "The floor").
        // The colour of the grass tops (wCanopy), which the far blades and the
        // clumps take too, comes in where the view grazes the ground
        // (Beer-Lambert gap fraction), but only over 5 to 24 m from the camera:
        // nearer, the blades themselves do that hiding, and what shows between
        // them is the floor. Then come the clump texture, the gusts and the
        // waves, the cloud shadows from 40 m out and the contact occlusion.
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec2 wp = vWPos.xz;
          // the same patch noise as the grass: bare where it is low, moist and greener where it is high
          float patchN = wFbm3(wp * 0.08);
          float dens = smoothstep(0.15, 0.5, patchN);
          float camD = length(wp - cameraPosition.xz);
          float far = smoothstep(6.0, 38.0, camD);
          gFar = far;
          vec2 sw = vec2(dot(wp, uWind), dot(wp, vec2(-uWind.y, uWind.x)));
          vec3 c = vec3(0.0);
          vec2 fw = fwidth(wp);
          float fp = max(fw.x, fw.y);
          // the floor: litter under thick grass, short green grass where it is thin or moist
          float n2 = far < 1.0 ? mix(wFbm(wp * 0.9), 0.5, far) : 0.5;
          vec3 litter = mix(vec3(0.21, 0.18, 0.07), vec3(0.34, 0.27, 0.11), n2);
          c = mix(litter, wTurf(n2), max(1.0 - dens, 0.6 * smoothstep(0.5, 0.75, patchN)));
          // close up: its tufts and fibres
          if (far < 1.0) {
            c *= mix(0.8 + 0.4 * wNoise(wp * 9.0), 1.0, far);
            float fib = 0.0;
            vec2 q = wp;
            for (int i = 0; i < 3; i++) {
              q = mat2(0.5, 0.866, -0.866, 0.5) * q + 3.7;
              fib = max(fib, wNoise(q * vec2(8.0, 64.0)));
            }
            c *= mix(1.0, 0.55 + 0.8 * smoothstep(0.5, 0.95, fib), 1.0 - smoothstep(0.006, 0.02, fp));
          }
          // seen from afar the ground is the tops of the grass: golden, in big patches
          vec3 canopy = wLandCol(wCanopy(wBig(wp), patchN), wLand(wp) * (1.0 - smoothstep(20.0, 70.0, fp)));
          // how much of the floor shows between the blades (less at grazing angles)
          float gap = exp(-1.1 * dens / max(normalize(cameraPosition - vWPos).y, 0.03));
          gCover = (1.0 - gap) * smoothstep(5.0, 24.0, camD);
          c = mix(c, canopy, gCover);
          // past the blades, clumps and stands of 1-9 m keep the texture going
          c *= 1.0 + 0.5 * wClump(wp, fp) * smoothstep(3.0, 16.0, camD);
          // gusts lay the grass over and show its paler side (the same gusts as the blades);
          // far away, long slow waves across the wind as well, lighter where the grass
          // leans away from the viewer and darker where it leans toward them
          float gust = smoothstep(0.3, 0.85, wNoise(wp * 0.07 - uWind * uTime * 0.45));
          float g2 = smoothstep(0.4, 0.8, wNoise(sw * vec2(0.025, 0.007) - vec2(uTime * 0.15, 0.0)));
          float lean = dot(uWind, normalize(wp - cameraPosition.xz));
          c *= 1.0 + 0.16 * gust * gCover + far * (0.02 + 0.06 * lean) * (0.5 * gust + g2);
          // cloud shadows only far out, so the horse and the grass around it never go dark
          if (camD > 40.0) gCloud = mix(1.0, wCloud(vWPos), smoothstep(40.0, 120.0, camD));
          gAO = contactAO(vWPos);
          diffuseColor.rgb = c;`
        )
        // The normal: fine bumps near the camera only, since far away they
        // shimmer.
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          if (far < 0.99) {
            float e = 0.03;
            float h0 = wFbm(vWPos.xz * 6.0);
            float hx = wFbm((vWPos.xz + vec2(e, 0.0)) * 6.0);
            float hz = wFbm((vWPos.xz + vec2(0.0, e)) * 6.0);
            // fine bumps only near the camera: far away they shimmer
            vec3 bump = vec3(h0 - hx, 0.0, h0 - hz) * 1.4 * (1.0 - far);
            normal = normalize(normal + (viewMatrix * vec4(bump, 0.0)).xyz);
          }`
        )
        .replace('#include <lights_lambert_pars_fragment>', CANOPY_LIGHT)
        .replace('#include <fog_fragment>', HAZE_FRAGMENT);
    };
    this.ground = new THREE.Mesh(geo, mat);
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
  }

  // Prairie grass: instanced blades in clumps (bunchgrass) on a grid of chunks
  // fixed to the ground around the camera. Every chunk draws the same patch of
  // blades, turned or mirrored its own way, and only as many of them as its
  // distance needs: the full density out to D0, then falling as D0 / distance
  // to a ragged end, where the combs and then the ground take over in the same
  // colours. Only chunks in view are drawn, so the blades go where the camera
  // looks (tiles wrapped around the camera would spend three quarters of them
  // out of view or past their end).
  // Blades are curved and two-sided, with rounded normals, light that passes
  // through them, gusting wind and a few seed heads and flowers.
  buildGrass() {
    // The measures of the field (docs/research/grass-popping.md, "Chunked
    // field"): every blade of the patch is drawn out to D0 metres from the
    // camera, and past SPLIT metres four chunks are drawn as one mesh.
    const N0 = this.opts.grassDensity; // blades per square metre out to D0
    const REACH = this.opts.grassReach; // scale of the blades' reach from the camera
    const D0 = 8;
    const CS = 4; // chunk size (m); cells of 2 × 2 chunks past SPLIT m are drawn as one
    const SPLIT = 16;
    const P = Math.round(N0 * CS * CS); // blades in the patch
    // blade: rows of two vertices at t = 0, .35, .65, .85 and a tip at t = 1
    // (x across the blade -0.5..0.5, y = t); the rows near the top shape seed
    // heads
    const ROWS = [0, 0.35, 0.65, 0.85];
    const vtx = [];
    const idx = [];
    for (const t of ROWS) vtx.push(-0.5, t, 0, 0.5, t, 0);
    vtx.push(0, 1, 0);
    for (let i = 0; i < ROWS.length - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2);
    idx.push(ROWS.length * 2 - 2, ROWS.length * 2 - 1, ROWS.length * 2);

    // the patch, in tight bunches of 4-12: [x, z (0..CS), facing angle, height
    // scale, lean x, lean z, kind + random (0 blade, 1 seed stem, 2 flower),
    // clump random]
    const blades = [];
    const r = mulberry(11);
    while (blades.length < P) {
      const cx = r() * CS;
      const cz = r() * CS;
      const flower = r() < 0.02;
      const n = flower ? 1 + Math.floor(r() * 3) : 4 + Math.floor(r() * 9);
      const spread = flower ? 0.06 : 0.05 + r() * 0.15;
      const hClump = flower ? 0.55 + r() * 0.3 : 0.6 + r() * 0.7;
      const cr = flower ? Math.floor(r() * 3) / 3 + 0.01 : r(); // flowers: colour in thirds
      const seeding = r() < 0.45 ? 0.22 : 0.03; // share of stems gone to seed in this clump
      for (let k = 0; k < n && blades.length < P; k++) {
        const a = r() * Math.PI * 2;
        const d = Math.sqrt(r()) * spread;
        // blades fan out from the clump centre: outer ones lean further
        const la = a + (r() - 0.5) * 0.9;
        const lean = 0.06 + (0.2 + 0.45 * r()) * (d / spread);
        const kind = flower ? 2 : r() < seeding ? 1 : 0;
        blades.push([
          (((cx + Math.cos(a) * d) % CS) + CS) % CS,
          (((cz + Math.sin(a) * d) % CS) + CS) % CS,
          la - Math.PI / 2 + (r() - 0.5) * 0.6, // flat face toward the lean
          hClump * (0.75 + r() * 0.5) * (kind === 1 ? 1.45 : 1),
          Math.cos(la) * lean * (kind ? 0.35 : 1),
          Math.sin(la) * lean * (kind ? 0.35 : 1),
          kind + r() * 0.98,
          cr,
        ]);
      }
    }
    // in random order, so the first k blades are an even sample of the patch: a
    // blade's place is its rank u, and it drops out where the density falls
    // below u * N0
    for (let i = P - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [blades[i], blades[j]] = [blades[j], blades[i]];
    }
    // a cell of 2 × 2 chunks drawn as one takes their blades interleaved (each
    // four times, the shader places the copies), so it draws exactly what the
    // four chunks would: none changes when a cell switches between them
    const FADE = 3; // metres over which a blade or comb grows in or sinks (FADE_FN)
    const P8 = Math.min(P, Math.ceil((P * D0) / (SPLIT - FADE / 2)) + 1);
    const geoFor = (n, src) => {
      const off = new Float32Array(n * 4);
      const meta = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const b = blades[src(i)];
        off.set(b.slice(0, 4), i * 4);
        meta.set(b.slice(4), i * 4);
      }
      const geo = new THREE.InstancedBufferGeometry();
      geo.setIndex(idx);
      geo.setAttribute('position', new THREE.Float32BufferAttribute(vtx, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(vtx.length), 3));
      geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4));
      geo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(meta, 4));
      return geo;
    };
    const base4 = geoFor(P, (i) => i);
    const base8 = geoFor(P8 * 4, (i) => i >> 2);
    this.grassUniforms = {
      ...this.fieldUniforms,
      uCenterC: { value: new THREE.Vector3() },
      uEdge: { value: REACH },
      uP: { value: P },
      uD0: { value: D0 },
      uCS: { value: CS },
      uHorse: { value: new THREE.Vector3() },
      // The head parts the grass where it is down in it: a capsule from the
      // middle of the head to the muzzle (centre, radius at each end;
      // Horse.occluders() sets it, far off until then). Blades near it lean
      // away, those under it are pressed down to just below it. Only blades
      // that reach its underside within 0.7 m of the muzzle are touched, so
      // with the head up, or away from it, the field skips the test alike.
      uHeadG: { value: new THREE.Vector4(0, -9, 0, 0) },
      uMuzG: { value: new THREE.Vector4(0, -9, 0, 0) },
      uPx: { value: 1e-3 }, // width of a pixel per metre of distance, set each frame
      uFade: { value: FADE },
    };
    // Horse.occluders() fills these two
    this.grassHead = [this.grassUniforms.uHeadG.value, this.grassUniforms.uMuzG.value];
    // The shaders of a blade. The vertex shader builds the whole blade. It puts
    // the instance on the ground with its chunk's turn or mirroring and skips
    // it when it is out of view. It thins the field with distance and ends it
    // raggedly: s is the share of a blade's height that is left. It sets the
    // height from the patches: where the field stands thin the blades are
    // short, down to 0.3 of their height, and only the seed stems thin out, so
    // that a thin patch is a short sward and not a few dry tufts (0.3 by eye;
    // docs/research/far-field.md, "Short grass where the field stands thin").
    // It sets the width, which is at least one pixel: the
    // share of that pixel the blade covers goes to alpha. It bends the blade to
    // the wind, the horse and the head, and rounds the normal. Last it packs
    // the colour of the ground under the blade into vGUp.w, so the far blades
    // need no further varying. The program may need no more than 8 rows of
    // varyings, which is all that Firefox gives with resist fingerprinting
    // on, and it fills them to the last number: a new varying has to take the
    // place of an old one (docs/research/far-field.md, "The varying rows of
    // each program"; the smoke test counts them).
    const compile = (sh) => {
      Object.assign(sh.uniforms, this.grassUniforms, this.hazeUniforms, this.occUniforms);
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec4 aOff;
          attribute vec4 aMeta;
          uniform float uTime, uEdge, uP, uD0, uCS;
          uniform vec3 uHorse;
          uniform vec4 uHeadG, uMuzG;
          uniform vec2 uWind;
          uniform float uSunSin, uPx;
          varying float vGH, vCov;
          varying vec4 vGInfo;
          varying vec4 vGUp;
          varying vec3 vGFace, vGRound;
          varying vec3 vWPos;
          ${GROUND_FN}
          ${FADE_FN}
          ${GRASS_END}`
        )
        // the whole blade is built here, before the normal is needed
        .replace(
          '#include <beginnormal_vertex>',
          `// the chunk's corner on the ground is its model matrix's offset (taken off again below)
          vec2 morg = modelMatrix[3].xz;
          int iid = gl_InstanceID;
          vec2 corner = vec2(0.0);
          #ifdef CHUNK8
            // a cell of 2 × 2 chunks: each blade four times, once for each chunk
            int sub = iid & 3;
            iid >>= 2;
            corner = vec2(float(sub & 1), float(sub >> 1)) * uCS;
          #endif
          // each chunk turns or mirrors the patch its own way (one of eight, by its place on
          // the ground), so the repeats do not line up
          vec2 cell = floor((morg + corner) / uCS + 0.5);
          float sym = floor(wHash(cell * 0.173 + 0.31) * 8.0);
          float sx = mod(sym, 2.0) < 0.5 ? 1.0 : -1.0;
          float sz = mod(floor(sym * 0.5), 2.0) < 0.5 ? 1.0 : -1.0;
          mat2 sm = sym >= 4.0 ? mat2(0.0, sz, sx, 0.0) : mat2(sx, 0.0, 0.0, sz);
          vec2 wpos = morg + corner + 0.5 * uCS + sm * (aOff.xy - 0.5 * uCS);
          // outside the view, with a metre to spare for the blade's height and lean, it skips the rest
          vec4 vb = viewMatrix * vec4(wpos.x, 0.5, wpos.y, 1.0);
          float vw = -vb.z;
          if (vw < -1.0 || abs(vb.x) * projectionMatrix[0][0] > vw + projectionMatrix[0][0] || abs(vb.y) * projectionMatrix[1][1] > vw + projectionMatrix[1][1]) {
            gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
            return;
          }
          float kind = floor(aMeta.z);
          float rb = fract(aMeta.z);
          float t = position.y;
          // the field thins by distance from the camera: full density out to uD0, then as
          // uD0 / distance, which keeps about the same number of blades along a line of sight
          // (it crosses more ground further away). The patch is in random order, so its first
          // blades are an even sample: the blade of rank u (0..1) has its place out to uD0 / u,
          // and like every test here it sinks into the ground over uFade metres around that
          // distance (FADE_FN) instead of popping; s is the share of its height that is left
          float dcam = length(wpos - cameraPosition.xz);
          float hf = 0.5 * uFade; // no fade starts before its ramp does
          float s = fadeAt(uD0 * uP / (float(iid) + 0.5), dcam);
          // the field ends raggedly (GRASS_END), and toward the end whole clumps sink rather than shrink
          float er = grassEnd(wpos);
          float eb = GRASS_BAND * uEdge;
          float edge = 1.0 - smoothstep(er - eb, er, dcam);
          s = min(s, fadeAt(er - eb + max(eb * isst(1.0 - fract(aMeta.w * 61.7)), hf), dcam));
          // a blade that is not drawn skips the rest (its triangles collapse off screen);
          // flowers only in a few patches (fixed to the ground, so that test stays hard)
          if (s <= 0.0 || kind > 1.5 && wNoise(wpos * 0.15) < 0.55) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
          // patches: short grass where the noise is low, taller where it is high
          float patchN = wFbm3(wpos * 0.08);
          float dens = smoothstep(0.15, 0.5, patchN);
          float h = 0.45 * aOff.w * (0.75 + 0.5 * wNoise(wpos * 0.35)) * (kind > 0.5 ? 0.5 + 0.5 * dens : mix(0.3, 1.0, dens));
          if (kind > 1.5) h = 0.42 * aOff.w * (0.8 + 0.4 * dens);
          if (dens < 0.02 && kind > 0.5 && kind < 1.5 && rb < 0.6) h = 0.0;
          h *= mix(0.6, 1.0, edge) * s;
          // width profile: blades taper to a point; seed stems are thin with a spindle head; flowers a round head
          float w = 0.024 * (0.75 + 0.5 * rb) * (1.0 - pow(t, 1.4) * 0.9);
          if (kind > 0.5) w = t > 0.8 ? (kind > 1.5 ? 0.034 : 0.022) : (t > 0.6 ? 0.007 : 0.005);
          // fewer but wider blades far away, and wider still where the field thins at its end
          w *= (1.0 + smoothstep(6.0, 22.0, dcam) * 1.2) * mix(1.6, 1.0, edge);
          // at least one pixel wide; the share of the pixel the blade really covers goes to alpha
          float wMin = uPx * dcam;
          vCov = min(w / max(wMin, 1e-5), 1.0);
          w = max(w, wMin);
          // wind: slow gusts roll across the field, each blade flutters a little
          float gust = smoothstep(0.3, 0.85, wNoise(wpos * 0.07 - uWind * uTime * 0.45));
          float flut = sin(uTime * (2.2 + rb * 1.6) + rb * 6.2832 + dot(wpos, uWind) * 0.9);
          vec2 bend = sm * aMeta.xy + uWind * (0.1 + 0.4 * gust + 0.07 * flut) + vec2(-uWind.y, uWind.x) * flut * 0.07;
          // the horse pushes grass aside
          vec2 dh = wpos - uHorse.xz;
          bend += normalize(dh + 1e-4) * (1.0 - smoothstep(0.25, 1.2, length(dh))) * 0.9;
          // the head parts it (uHeadG)
          if (h > min(uHeadG.y - uHeadG.w, uMuzG.y - uMuzG.w) && distance(wpos, uMuzG.xz) < 0.7) {
            vec3 hd = uMuzG.xyz - uHeadG.xyz;
            float ht = clamp(dot(wpos - uHeadG.xz, hd.xz) / max(dot(hd.xz, hd.xz), 1e-4), 0.0, 1.0);
            vec3 hc = uHeadG.xyz + hd * ht;
            float hr = mix(uHeadG.w, uMuzG.w, ht);
            vec2 dm = wpos - hc.xz;
            float dd = length(dm);
            float low = hc.y - hr;
            float into = clamp((h - low) / 0.06, 0.0, 1.0);
            bend += dm / max(dd, 1e-3) * (1.0 - smoothstep(hr * 0.5, hr + 0.12, dd)) * into * 1.1;
            h = mix(h, min(h, max(low, 0.015) * 1.6), (1.0 - smoothstep(hr * 0.6, hr * 1.1, dd)) * into);
          }
          float bl = length(bend);
          if (bl > 1.1) bend *= 1.1 / bl;
          // curved blade: offset grows with t^2, height drops to keep the length
          float ca = cos(aOff.z), sa = sin(aOff.z);
          // a mirrored chunk would turn the triangles' front to the back: across is turned
          // round with it (the blade is the same either way), so the lit face stays in front
          vec2 face = sm * vec2(-sa, ca);
          vec2 across = sm * vec2(ca, sa) * (sym >= 4.0 ? -sx * sz : sx * sz);
          // seed and flower heads turn toward the camera, so they are never seen edge-on
          if (kind > 0.5 && t > 0.6) {
            face = normalize(cameraPosition.xz - wpos);
            across = vec2(-face.y, face.x);
          }
          float b2 = dot(bend, bend);
          vec3 gp = vec3(wpos.x, 0.0, wpos.y);
          gp.xz += across * position.x * w + bend * h * t * t;
          gp.y = h * t * (1.0 - 0.45 * b2 * t * t);
          // seen edge-on, a blade is widened across the screen so it does not vanish
          vec3 toCam = normalize(cameraPosition - vec3(wpos.x, 0.2, wpos.y));
          float edgeOn = pow(1.0 - abs(dot(vec3(face.x, 0.0, face.y), toCam)), 4.0);
          gp += vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * position.x * w * edgeOn * 1.2;
          // normal: across the flat face, tilted by the bend, rounded across the width.
          // The fragment shader flips only the face part on the back face, so the
          // rounding bulges outward on both sides (flipping all of it made the back hollow).
          vec3 nFace = vec3(face.x, -2.0 * dot(bend, face) * t, face.y);
          vec3 nRound = vec3(across.x, 0.0, across.y) * position.x * 1.4;
          vec3 objectNormal = normalize(nFace + nRound);
          vGFace = normalMatrix * nFace;
          vGRound = normalMatrix * nRound;
          vGH = t;
          vGInfo = vec4(kind, rb, aMeta.w, gust);
          vWPos = gp;
          // the ground's colour here, for the far blades that take it (the fragment shader): wBig
          // in 31 steps of 2, plus the ground's clump shading (0.7-1.3), in one number; the
          // lie of the land is added to it below, in steps of 64
          float gw = 1.0;
          if (dcam > 0.38 * uEdge) {
            // the ground a pixel spans here, as the ground's own shader finds it with fwidth:
            // pa across the line of sight, pl along it (longer, as it meets the ground at a low angle)
            vec3 cv = vec3(wpos.x, 0.0, wpos.y) - cameraPosition;
            float pa = uPx * length(cv), pl = pa * length(cv) / max(abs(cv.y), 0.05);
            vec2 cu = abs(cv.xz) / dcam;
            gw = 2.0 * floor(31.0 * wBig(wpos)) + 1.0 + 0.5 * wClump(wpos, max(pa * cu.y + pl * cu.x, pa * cu.x + pl * cu.y));
          }
          // and the lie of the land (wLand), for every blade, in 63 steps of 64
          gw += 64.0 * floor(31.0 * wLand(wpos) + 31.5);
          // x: far away, light the grass like the ground under it;
          // y: sunlight left at this height after passing through the grass above (Beer-Lambert)
          vGUp = vec4(0.25 + 0.6 * smoothstep(4.0, 26.0, dcam), exp(-0.35 * dens * (1.0 - t) / max(uSunSin, 0.1)), patchN, gw);`
        )
        .replace('#include <begin_vertex>', 'vec3 transformed = gp - vec3(morg.x, 0.0, morg.y);');
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uEdge;
          varying float vGH, vCov;
          varying vec4 vGInfo;
          varying vec4 vGUp;
          varying vec3 vGFace, vGRound;
          varying vec3 vWPos;
          ${HAZE_PARS}
          ${GROUND_FN}
          ${OCC_FN}`
        )
        .replace('#include <lights_lambert_pars_fragment>', GRASS_LIGHT)
        .replace('#include <fog_fragment>', HAZE_FRAGMENT)
        // The colour: a blade's own, from the base to the tip, with seed and
        // flower heads; short grass, where the field stands thin, is green to
        // the tip. Over 0.4 to 0.82 of the reach it gives way to the
        // colour of the ground under it, unpacked from vGUp.w. Alpha is the
        // share of the pixel the blade covers, and never under 0.25.
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float t = vGH;
          float kind = vGInfo.x, rb = vGInfo.y, cr = vGInfo.z;
          // ripening prairie: green low down, more so in moist patches, straw to pale gold at the tips
          vec3 tip = mix(vec3(0.6, 0.45, 0.2), vec3(0.74, 0.6, 0.34), cr);
          vec3 mid = mix(vec3(0.4, 0.29, 0.12), vec3(0.5, 0.38, 0.18), rb);
          vec3 low = mix(vec3(0.16, 0.15, 0.06), vec3(0.24, 0.2, 0.08), cr);
          // about one clump in eight is bronze, like bluestem
          float bs = step(0.88, fract(cr * 7.31));
          tip = mix(tip, vec3(0.36, 0.15, 0.07), 0.35 * bs);
          mid = mix(mid, vec3(0.26, 0.07, 0.03), 0.3 * bs);
          vec3 col = mix(low, mix(mid, tip, smoothstep(0.35, 1.0, t)), smoothstep(0.0, 0.4, t));
          float green = mix(0.7, 1.0, smoothstep(0.5, 0.75, vGUp.z)) * (0.4 + 0.6 * cr) * (1.0 - 0.75 * t);
          col = mix(col, vec3(0.13, 0.18, 0.04) * (0.8 + 0.4 * rb), green * 0.8);
          // short grass is green to the tip
          col = mix(col, mix(wTurf(0.3), vec3(0.27, 0.32, 0.1), t), (1.0 - smoothstep(0.15, 0.5, vGUp.z)) * (1.0 - 0.2 * rb));
          float gl = floor(vGUp.w / 64.0), gb = vGUp.w - 64.0 * gl;
          gl = gl / 31.0 - 1.0;
          col = wLandCol(col, gl);
          if (kind > 0.5) {
            vec3 stem = mix(vec3(0.42, 0.32, 0.15), vec3(0.58, 0.46, 0.24), rb);
            vec3 head = kind > 1.5
              ? (cr < 0.34 ? vec3(0.78, 0.55, 0.04) : cr < 0.67 ? vec3(0.3, 0.16, 0.42) : vec3(0.82, 0.78, 0.68))
              : rb < 0.55 ? mix(vec3(0.34, 0.23, 0.11), vec3(0.58, 0.45, 0.25), rb * 1.8)
              : rb < 0.7 ? vec3(0.3, 0.12, 0.07) : vec3(0.69, 0.65, 0.55);
            if (kind > 1.5) stem = vec3(0.16, 0.2, 0.06);
            col = mix(stem, head, step(0.79, t));
          }
          // darker in the clump, where little light reaches
          col *= mix(0.8, 1.0, smoothstep(0.0, 0.5, t));
          // gusts lay the blades over and show their paler sides
          col *= 1.0 + 0.18 * vGInfo.w * t;
          // from 0.4 of their reach to where the first of them end, the blades take the colour of
          // the ground they stand on and its light (GRASS_LIGHT)
          float camD = length(vWPos.xz - cameraPosition.xz);
          gOwn = 1.0 - smoothstep(0.4, 0.82, camD / uEdge);
          gFar = smoothstep(6.0, 38.0, camD);
          float cm = mod(gb, 2.0);
          diffuseColor.rgb = mix(wLandCol(wCanopy((gb - cm) / 62.0, vGUp.z), gl) * cm * (1.0 + 0.16 * vGInfo.w), col, gOwn);
          diffuseColor.a = max(vCov, 0.25);
          gAO = contactAO(vWPos);`
        )
        // The normal: the flat face flips on the back of the blade, the
        // rounding does not. It is turned toward straight up, further with
        // distance and fully where the blade takes the ground's light. These
        // lines stand in place of three.js's chunk, not after it: the chunk
        // read vNormal only for a value that they replaced, and a varying
        // the fragment shader does not read takes no row.
        .replace(
          '#include <normal_fragment_begin>',
          `float faceDirection = gl_FrontFacing ? 1.0 : -1.0;
          vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          vec3 normal = normalize(vGFace * faceDirection + vGRound + 1e-4 * upV);
          normal = normalize(mix(normal, upV, max(vGUp.x, 1.0 - gOwn)) + 1e-4 * upV);`
        )
        // The scene's environment lights a Lambert material by its normal
        // alone. three.js's chunk for a mirrored environment still works out
        // a reflection from vWorldPosition and then drops it: left out, that
        // varying takes no row either.
        .replace('#include <envmap_fragment>', '');
    };
    // alpha to coverage (the scene target has 4 samples): a blade narrower than
    // a pixel is drawn one pixel wide and covers only part of it, so far blades
    // do not crawl
    const makeMat = (cell) => {
      const m = new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide, alphaToCoverage: true });
      if (cell) m.defines = { CHUNK8: '' };
      m.onBeforeCompile = compile;
      return m;
    };
    // chunk meshes are taken from these pools each frame (placeGrass)
    this.grassField = { CS, SPLIT, P, P8, D0, REACH, FADE, base4, base8, mat4: makeMat(false), mat8: makeMat(true), pool4: [], pool8: [] };
    this.grassDrawn = 0;
    this.grassFrustum = new THREE.Frustum();
    this.grassBox = new THREE.Box3();
    this.grassMat4 = new THREE.Matrix4();
    this.grass = new THREE.Group();
    this.scene.add(this.grass);
  }

  // A chunk of grass: its own instance count over the shared patch buffers.
  grassChunk(cell) {
    const G = this.grassField;
    const base = cell ? G.base8 : G.base4;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setIndex(base.index);
    for (const k in base.attributes) geo.setAttribute(k, base.attributes[k]);
    const m = new THREE.Mesh(geo, cell ? G.mat8 : G.mat4);
    m.frustumCulled = false; // placed only when in view
    m.receiveShadow = true;
    this.grass.add(m);
    return m;
  }

  // Puts a chunk on every 4 m square in view within the blades' reach (one for
  // each 2 × 2 cell past SPLIT m), each drawing only the first blades of the
  // patch that are still there anywhere on it: rank u stays out to
  // D0 / u + FADE / 2 (none pops when its distance changes).
  placeGrass(camera) {
    const G = this.grassField;
    const { CS, SPLIT, P, P8, D0, FADE } = G;
    const hf = FADE / 2;
    const far = 0.97 * G.REACH + hf; // no blade is left past this
    camera.updateMatrixWorld();
    this.grassMat4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.grassFrustum.setFromProjectionMatrix(this.grassMat4);
    const cx = camera.matrixWorld.elements[12], cz = camera.matrixWorld.elements[14];
    const dist = (x, z, size) => Math.hypot(Math.max(x - cx, 0, cx - x - size), Math.max(z - cz, 0, cz - z - size));
    // in view, with a metre to spare for the blades' lean and 1.6 m for their
    // height
    const box = this.grassBox;
    const inView = (x, z, size) => {
      box.min.set(x - 1, 0, z - 1);
      box.max.set(x + size + 1, 1.6, z + size + 1);
      return this.grassFrustum.intersectsBox(box);
    };
    const count = (d) => (d - hf > D0 ? Math.ceil((P * D0) / (d - hf)) : P);
    const used = [0, 0];
    let drawn = 0;
    const place = (cell, x, z, n) => {
      const pool = cell ? G.pool8 : G.pool4;
      const m = pool[used[cell]] || (pool[used[cell]] = this.grassChunk(cell));
      used[cell]++;
      m.position.set(x, 0, z);
      m.geometry.instanceCount = n;
      m.visible = true;
      drawn += n;
    };
    const C8 = 2 * CS;
    for (let i = Math.floor((cx - far) / C8); i * C8 < cx + far; i++) {
      for (let k = Math.floor((cz - far) / C8); k * C8 < cz + far; k++) {
        const x = i * C8, z = k * C8;
        const d = dist(x, z, C8);
        if (d > far) continue;
        if (d >= SPLIT) {
          if (inView(x, z, C8)) place(1, x, z, 4 * Math.min(P8, count(d)));
          continue;
        }
        for (let q = 0; q < 4; q++) {
          const xs = x + (q & 1) * CS, zs = z + (q >> 1) * CS;
          const ds = dist(xs, zs, CS);
          if (ds <= far && inView(xs, zs, CS)) place(0, xs, zs, count(ds));
        }
      }
    }
    for (const cell of [0, 1]) {
      const pool = cell ? G.pool8 : G.pool4;
      for (let j = used[cell]; j < pool.length; j++) pool[j].visible = false;
    }
    this.grassDrawn = drawn;
  }

  // Past the blades: grass clumps as camera-facing "combs" (a low body with
  // five spikes), from where the blades drop out (medium: 37-44 m) to a ragged
  // edge of their own (medium: 53-69 m; low 38-49 m, high 65-84 m). Seen at a
  // grazing angle, they give that band the upright, broken texture of grass,
  // which the flat ground cannot. They share the blades' ragged end, patches
  // and wind, and take the light and the colours of the ground's canopy, so
  // they melt into it where they end. They lie in a square tile of their own,
  // which wraps around a point ahead of the camera (update() sets it).
  buildFarGrass() {
    const REACH = 1.6 * this.opts.grassReach; // scale of the clumps' reach from the camera: they end at 0.74-0.96 of it
    const RC = Math.round(0.6 * REACH); // tile half-size, 0.75 of it ahead of the camera
    const COUNT = Math.round(2.2 * 4 * RC * RC); // 2.2 per square metre
    // a fan: narrow at the base, splayed at the tips, so no clump shows a long
    // flat bottom edge. x across, y = height share; z: -1 base corner,
    // -2 notch, 0..4 spike tip
    const vtx = [-0.18, 0, -1, 0.18, 0, -1];
    for (const x of [-0.32, -0.11, 0.11, 0.32]) vtx.push(x, 0.3, -2);
    for (let k = 0; k < 5; k++) vtx.push(-0.4 + 0.2 * k, 1, k);
    // the body as a fan from the left base corner, then one triangle per spike
    const idx = [0, 1, 5, 0, 5, 4, 0, 4, 3, 0, 3, 2, 0, 2, 6, 2, 3, 7, 3, 4, 8, 4, 5, 9, 5, 1, 10];
    // aC: x, z, random, height scale
    const off = new Float32Array(COUNT * 4);
    const r = mulberry(23);
    for (let i = 0; i < COUNT; i++) {
      off[i * 4] = (r() * 2 - 1) * RC;
      off[i * 4 + 1] = (r() * 2 - 1) * RC;
      off[i * 4 + 2] = r();
      off[i * 4 + 3] = 0.6 + r() * 0.7;
    }
    this.combR = RC;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setIndex(idx);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vtx, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(vtx.length), 3));
    geo.setAttribute('aC', new THREE.InstancedBufferAttribute(off, 4));
    geo.instanceCount = COUNT;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    // The shaders of a clump. The vertex shader works out the whole clump, its
    // colour (vCC) included: where it comes up as the blades sink, where it
    // ends, its shape, the wind, and the ground's canopy colour with darker
    // depths and paler tips. The fragment shader hands that colour on to the
    // canopy light (CANOPY_LIGHT).
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.grassUniforms, this.hazeUniforms, { uRC: { value: RC }, uReach: { value: REACH } });
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec4 aC;
          uniform float uTime, uEdge, uRC, uReach, uSunSin;
          uniform vec3 uCenterC;
          uniform vec2 uWind;
          varying float vFar, vCloud;
          varying vec3 vCC, vWPos;
          ${HAZE_PARS}
          ${GROUND_FN}
          ${FADE_FN}
          ${GRASS_END}
          ${CLOUD_FN}`
        )
        .replace(
          '#include <beginnormal_vertex>',
          `vec2 rel = mod(aC.xy - uCenterC.xz + uRC, 2.0 * uRC) - uRC;
          vec2 wpos = uCenterC.xz + rel;
          float dcam = length(wpos - cameraPosition.xz);
          float rnd = aC.z;
          // like the blades, each clump has its own distance for each test and grows out of the
          // ground or sinks into it over uFade metres there (FADE_FN); s is the share left
          float rr = fract(rnd * 61.7);
          float hf = 0.5 * uFade;
          // the blades' ragged end (GRASS_END): the clumps come up as the blades sink
          float er = grassEnd(wpos);
          float eb = GRASS_BAND * uEdge;
          float s = clamp((dcam - (er - eb + max(eb * isst(rr), hf))) / uFade + 0.5, 0.0, 1.0);
          // and end raggedly themselves, where the ground's clump texture carries on, and before
          // their tile's wrap edge (that fade inside its old band, 0.88-0.98 of the half-size)
          float eo = uReach * (0.96 - 0.22 * wNoise(wpos * 0.05 + 3.7));
          float ob = 0.2 * uReach;
          float cheb = max(abs(rel.x), abs(rel.y));
          s = min(s, fadeAt(eo - ob + min(ob * isst(1.0 - rr), ob - hf), dcam));
          s = min(s, clamp(((0.93 + 0.05 * isst(rr)) * uRC - cheb) / (0.05 * uRC), 0.0, 1.0));
          float outer = (1.0 - smoothstep(eo - ob, eo, dcam)) * (1.0 - smoothstep(0.88, 0.98, cheb / uRC));
          // they are upright cards made to be seen at a grazing angle: looked down on, they show as
          // flat spiky cut-outs, so there they give way to the ground's canopy, each at its own
          // slope of the view (height / distance 0.12-0.25), fading over 0.03 of it
          s = min(s, clamp((0.12 + 0.13 * isst(1.0 - rr) - cameraPosition.y / max(dcam, 0.5)) / 0.03 + 0.5, 0.0, 1.0));
          float patchN = wFbm3(wpos * 0.08);
          float dens = smoothstep(0.15, 0.5, patchN);
          // fewer clumps in the thin patches (fixed to the ground, so a hard test on a second
          // random); one that is not drawn collapses off screen
          if (s <= 0.0 || fract(rnd * 29.7) > 0.2 + 0.8 * dens) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
          // its width follows its height, so with the square root its area follows s
          float h = 0.45 * aC.w * (0.5 + 0.5 * dens) * (0.75 + 0.5 * wNoise(wpos * 0.35)) * mix(0.3, 1.0, outer) * sqrt(s);
          float W = h * (1.0 + 0.8 * fract(rnd * 13.3));
          float x = position.x, t = position.y;
          // notches between the spikes: uneven, so the clump has no flat body edge
          if (position.z < -1.5) t = 0.06 + 0.22 * wHash(vec2(rnd * 13.0, x * 7.0));
          else if (position.z > -0.5) {
            // spikes: uneven, the outer ones shorter and splayed; one clump in four has a seed stalk
            float sh = wHash(vec2(rnd * 17.0, position.z));
            t = (0.45 + 0.55 * sh * sh) * (1.0 - 0.7 * abs(x));
            if (fract(rnd * 3.7) < 0.25 && abs(position.z - floor(fract(rnd * 5.3) * 5.0)) < 0.5) t = 1.35;
            x = x * (1.5 + 0.6 * fract(rnd * 11.1)) + (wHash(vec2(position.z, rnd * 29.0)) - 0.5) * 0.25;
          }
          // the blades' wind
          float gust = smoothstep(0.3, 0.85, wNoise(wpos * 0.07 - uWind * uTime * 0.45));
          float flut = sin(uTime * (2.2 + rnd * 1.6) + rnd * 6.2832 + dot(wpos, uWind) * 0.9);
          vec2 bend = uWind * (0.1 + 0.4 * gust + 0.07 * flut);
          vec2 toCam = normalize(cameraPosition.xz - wpos);
          vec2 across = vec2(toCam.y, -toCam.x);
          vec3 gp = vec3(wpos.x, 0.0, wpos.y);
          gp.xz += across * x * W + bend * h * t * t;
          // the base sits just under the ground, so no seam shows where they meet
          gp.y = t > 0.01 ? h * t * (1.0 - 0.45 * dot(bend, bend) * t * t) : -0.04;
          // lit as the ground's canopy (normal up, CANOPY_LIGHT), so the clumps match the ground
          // they stand on and show only as texture: darker deep in the clump, paler at the tips
          vec3 objectNormal = vec3(0.0, 1.0, 0.0);
          // the ground's canopy colour here; darker low in the clump, paler tips, one clump in eight bronze
          vec3 canopy = wLandCol(wCanopy(wBig(wpos), patchN), wLand(wpos));
          float cr = fract(rnd * 5.17);
          vec3 tip = mix(canopy * 1.2, mix(vec3(0.6, 0.45, 0.2), vec3(0.74, 0.6, 0.34), cr), 0.3);
          tip = mix(tip, vec3(0.36, 0.15, 0.07), 0.35 * step(0.88, fract(cr * 7.31)));
          // the base takes the colour of the canopy around it; darker inside the clump, paler tips
          float shade = t < 0.3 ? mix(0.95, 0.76, t / 0.3) : mix(0.76, 1.0, min((t - 0.3) / 0.3, 1.0));
          vec3 col = mix(canopy * shade, tip, smoothstep(0.55, 1.0, t))
              * (0.9 + 0.2 * fract(rnd * 3.3)) * (1.0 + 0.18 * gust * t);
          // toward the outer edge the clumps shrink and take the ground's colour, so they leave no ring
          vCC = mix(canopy, col, outer);
          vWPos = gp;
          vFar = smoothstep(6.0, 38.0, dcam);
          // under the cloud shadows, as on the far ground
          vCloud = dcam > 40.0 ? mix(1.0, wCloud(gp), smoothstep(40.0, 120.0, dcam)) : 1.0;`
        )
        .replace('#include <begin_vertex>', 'vec3 transformed = gp;');
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying float vFar, vCloud;
          varying vec3 vCC, vWPos;
          ${HAZE_PARS}
          ${GROUND_FN}`
        )
        .replace('#include <lights_lambert_pars_fragment>', CANOPY_LIGHT)
        .replace('#include <fog_fragment>', HAZE_FRAGMENT)
        .replace(
          '#include <color_fragment>',
          '#include <color_fragment>\ndiffuseColor.rgb = vCC;\ngCover = 1.0;\ngFar = vFar;\ngCloud = vCloud;'
        );
    };
    this.farGrass = new THREE.Mesh(geo, mat);
    this.farGrass.frustumCulled = false;
    this.scene.add(this.farGrass);
  }

  // Buttes around the plain, following the camera focus: flat tops in grass
  // at two levels over steep sides of bare, bedded clay, as the badlands
  // stand around the grass of Theodore Roosevelt National Park
  // (docs/research/setting.md, "The buttes as built"). Their grass is lit
  // and coloured like the plain's canopy: denser, greener grass and brush in
  // the draws, short pale grass on the crests, stands of bronze bluestem, a
  // 10-40 m relief the mesh is too coarse to carry, and the same wind waves
  // and cloud shadows as the far plain. The ring has 200 by 40 cells, some
  // 30 m a side, or a cliff 60 m wide would be one facet.
  buildHills() {
    const geo = new THREE.RingGeometry(180, 1400, 200, 40);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const r = mulberry(5);
    const ph = [r() * 10, r() * 10, r() * 10];
    // The height in metres at a point of the ring. raw is rounded hills:
    // nothing at 180 m from the centre, the full height from 600 m, in lobes
    // of three sizes around the ring. The buttes are those hills cut into
    // steps: a foot slope of 6 m, a bench 55 m up where the hill passed 46 m,
    // and a cap 90 m up where it passed 90 m, so that every top of a kind is
    // level with the others, as tops left by one hard bed are. The research
    // gives 30 to 150 m for such buttes; the two heights are by eye. A
    // thirtieth of the hill is left on top, so that no top is dead flat.
    // Where there is no hill, the ring lies a metre under the plain.
    const hAt = (x, z) => {
      const d = Math.hypot(x, z);
      const a = Math.atan2(z, x);
      const rise = THREE.MathUtils.smoothstep(d, 180, 600);
      const raw =
        rise * (40 + 70 * Math.max(0, Math.sin(a * 3 + ph[0])) + 35 * Math.sin(a * 7 + ph[1]) + 18 * Math.sin(a * 17 + ph[2])) *
        (0.6 + 0.4 * Math.sin(d * 0.006 + a * 2));
      const step = THREE.MathUtils.smoothstep;
      return 6 * step(raw, 2, 20) + 49 * step(raw, 28, 46) + 35 * step(raw, 72, 90) + 0.03 * Math.max(0, raw) - 1;
    };
    // aFold.x: how far the ground lies below the mean of its surroundings 30 m
    // away (> 0 in draws and hollows, < 0 on spurs and crests), in units of
    // 2.5 m: mostly -0.9 to 0.6.
    // aFold.y: how well trees do there (HILL_COLOR puts them where it passes
    // about 0.45). None on the plain: both places the scene may come to match
    // keep their trees off the open grass (docs/research/setting.md). Off it
    // they stand in the draws and on the slopes turned from the midday sun,
    // where the ground keeps its water. WOODS is how wooded the hills are:
    // 0.35 by eye, which leaves the sunward slopes and the crests in grass.
    // The slope counts up to 0.12 m a metre and the fold up to half a unit: on
    // a butte's side both run far past that, and the whole side was one block
    // of wood.
    const WOODS = 0.35;
    const noon = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2, THREE.MathUtils.degToRad(sunAzimuth(0.5)));
    const fold = new Float32Array(pos.count * 2);
    // The normals come from the height's own slope over the same 30 m, not
    // from the mesh's faces: the ring's first and last columns of vertices lie
    // on one line, and computeVertexNormals() gave the two different normals,
    // which a low sun showed as a ruled line up the slope with shade on one
    // side.
    const nor = geo.attributes.normal, n = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), e = 30;
      const h = hAt(x, z), hx = hAt(x + e, z) - hAt(x - e, z), hz = hAt(x, z + e) - hAt(x, z - e);
      pos.setY(i, h);
      n.set(-hx, 2 * e, -hz).normalize();
      nor.setXYZ(i, n.x, n.y, n.z);
      fold[2 * i] = ((hAt(x + e, z) + hAt(x - e, z) + hAt(x, z + e) + hAt(x, z - e)) / 4 - h) / 2.5;
      // the slope away from the noon sun, in metres a metre
      const away = (hx * noon.x + hz * noon.z) / (2 * e);
      fold[2 * i + 1] = THREE.MathUtils.smoothstep(h, 3, 14) * (WOODS + 2.2 * Math.min(away, 0.12) + 0.5 * Math.max(-0.5, Math.min(0.5, fold[2 * i])));
    }
    geo.setAttribute('aFold', new THREE.BufferAttribute(fold, 2));
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    const pars = 'uniform float uTime;\nuniform vec2 uWind;\nvarying vec3 vHP;\nvarying vec3 vWPos;\nvarying vec2 vFold;\nvarying float vCloud;\n' + HAZE_PARS + GROUND_FN;
    // The shaders of the hills. The vertex shader passes on the hill-local
    // point, the fold and the cloud shadow. The fragment shader takes the
    // colour from HILL_COLOR, shades the slopes turned from the sun
    // (HILL_SHADE), and then tilts the normal by a relief 10 to 40 m across and
    // 8 m high, which the mesh is too coarse to carry.
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = this.hillVertex(sh, 'attribute vec2 aFold;\n' + pars).replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vHP = position;
          vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vFold = aFold;
          // clouds are hundreds of metres across: per vertex is enough
          vCloud = wCloud(vWPos);`
      );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + pars + HILL_COLOR)
        .replace('#include <lights_lambert_pars_fragment>', CANOPY_LIGHT)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float brush;
          vec3 c = hillColor(vHP.xz, vWPos, vFold, 1.0 - dot(normalize(vNormal), viewMatrix[1].xyz), brush);
          gCover = 1.0;
          gFar = 1.0;
          gCloud = vCloud;
          diffuseColor.rgb = c;`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          ${HILL_SHADE}
          // 10-40 m relief from one noise, with slopes from screen derivatives (bump mapping
          // without a map); metres throughout, so the 8 m amplitude is a real height
          float hb = wFbm3(vHP.xz * 0.035) * 8.0;
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          // faded out where the slope is seen edge-on, where it would flicker along the skyline
          float bk = smoothstep(0.05, 0.3, dot(normal, normalize(vViewPosition)));
          vec3 bn = abs(det) * normal - sign(det) * bk * (dFdx(hb) * r1 + dFdy(hb) * r2);
          normal = dot(bn, bn) > 1e-30 ? normalize(bn) : normal;`
        )
        .replace('#include <fog_fragment>', HAZE_FRAGMENT);
    };
    this.hills = new THREE.Mesh(geo, mat);
    this.scene.add(this.hills);
    this.hills.add(this.buildHillFins(geo, pars), this.buildCottonwoods(hAt, pars));
  }

  // The cottonwoods along the river: a gallery of trees winding across the
  // flat, as along the Little Missouri in Theodore Roosevelt National Park
  // (docs/research/setting.md, "The cottonwoods as built"). It belongs to the
  // backdrop and moves with the hills.
  // The river's line is a bend seen from inside it: nearest at 270 m, its two
  // arms leaving between the buttes toward 176 and 228 degrees from the +x
  // axis, where the ground stays low all the way out, and swinging 6 % of
  // their distance to either side. The trees are two walls along that line,
  // 18 m apart, 24 m high, standing on the ground as hAt has it. The fragment
  // shader cuts the crowns out of a wall with alpha: tops 10 to 23.5 m high
  // (the research gives 18 to 24 m for a grown cottonwood) from one noise
  // 20 m long, a crown's width, and a finer one, and no trees at all along a
  // third of the river. Where a wall is seen so nearly end-on that a pixel
  // covers metres of it, the tops level out at their mean and the crowns at
  // one green: the noise showed there as spikes. The green is by eye: dark
  // inside the crowns, lighter on their tops.
  buildCottonwoods(hAt, pars) {
    const A0 = THREE.MathUtils.degToRad(176), A1 = THREE.MathUtils.degToRad(228), N = 160, TALL = 24;
    const pos = [], along = [], nor = [], index = [];
    for (const back of [0, 18]) {
      // the second wall's trees are other trees: its noise starts 1 km on
      let s = back * 55, px = 0, pz = 0;
      for (let i = 0; i <= N; i++) {
        const u = 0.04 + (0.92 * i) / N, a = A0 + (A1 - A0) * u;
        const r = Math.min(1400, ((270 + back) / Math.sin(Math.PI * u) ** 0.8) * (1 + 0.06 * Math.sin(a * 23)));
        const x = r * Math.cos(a), z = r * Math.sin(a), y = Math.max(0, hAt(x, z)) - 0.5;
        if (i) s += Math.hypot(x - px, z - pz);
        px = x;
        pz = z;
        pos.push(x, y, z, x, y + TALL, z);
        along.push(s, 0, s, TALL);
        // lit as a crown is: from above, and from the side it shows
        nor.push(-0.7 * Math.cos(a), 0.7, -0.7 * Math.sin(a), -0.7 * Math.cos(a), 0.7, -0.7 * Math.sin(a));
        const k = pos.length / 3;
        if (i) index.push(k - 4, k - 3, k - 2, k - 2, k - 3, k - 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    for (const [name, values, size] of [['position', pos, 3], ['normal', nor, 3], ['aAlong', along, 2]]) geo.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
    geo.setIndex(index);
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide, alphaToCoverage: true });
    const mine = 'varying vec2 vAlong;\n';
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = this.hillVertex(sh, 'attribute vec2 aAlong;\n' + mine + pars).replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvAlong = aAlong;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvCloud = wCloud(vWPos);'
      );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + mine + pars)
        .replace('#include <lights_lambert_pars_fragment>', CANOPY_LIGHT)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float stand = smoothstep(0.25, 0.4, wNoise(vec2(vAlong.x * 0.012, 3.0)));
          float near = 1.0 - smoothstep(1.0, 4.0, fwidth(vAlong.x));
          float top = stand * (16.5 + near * (11.0 * wNoise(vec2(vAlong.x * 0.05, 7.0)) + 2.5 * wNoise(vec2(vAlong.x * 0.3, 1.0)) - 6.5));
          float cov = saturate((top - vAlong.y) / max(fwidth(vAlong.y), 1e-3) + 0.5);
          if (cov < 0.01) discard;
          diffuseColor.a = cov;
          float lump = mix(0.5, smoothstep(0.25, 0.75, wNoise(vAlong * vec2(0.16, 0.22) + 5.0)), near);
          diffuseColor.rgb = mix(vec3(0.02, 0.035, 0.018), vec3(0.1, 0.14, 0.055), lump * smoothstep(0.0, 0.8, vAlong.y / max(top, 1.0)));
          gCover = 1.0;
          gFar = 1.0;
          gCloud = vCloud;`
        )
        .replace('#include <normal_fragment_maps>', 'normal = normalize(vNormal);')
        .replace('#include <fog_fragment>', HAZE_FRAGMENT);
    };
    return new THREE.Mesh(geo, mat);
  }

  // How the hills' two materials start: the field's and the haze's uniforms,
  // and the vertex shader with its declarations (pars) and the cloud shadow.
  hillVertex(sh, pars) {
    Object.assign(sh.uniforms, this.fieldUniforms, this.hazeUniforms);
    return sh.vertexShader.replace('#include <common>', '#include <common>\n' + pars + CLOUD_FN);
  }

  // A grass fringe on the hill skylines, as fins (Lengyel et al. 2001, for
  // fur): a strip standing on every convex edge of the hill mesh, shown only
  // where that edge is on the skyline seen from the camera and folded away
  // everywhere else. Its top is ragged (short grass, bushes where the hills
  // have brush) and it glows when the sun is behind it.
  buildHillFins(geo, pars) {
    const pos = geo.attributes.position, nor = geo.attributes.normal, fold = geo.attributes.aFold;
    const idx = geo.index.array;
    const P = (i, v = new THREE.Vector3()) => v.fromBufferAttribute(pos, i);
    const faceN = [];
    const edges = new Map();
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let f = 0; f < idx.length / 3; f++) {
      const i0 = idx[f * 3], i1 = idx[f * 3 + 1], i2 = idx[f * 3 + 2];
      P(i0, a); P(i1, b); P(i2, c);
      const n = b.sub(a).cross(c.sub(a)).normalize();
      if (n.y < 0) n.negate();
      faceN.push(n.clone());
      for (const [u, v, w] of [[i0, i1, i2], [i1, i2, i0], [i2, i0, i1]]) {
        const key = Math.min(u, v) * 65536 + Math.max(u, v);
        const e = edges.get(key);
        if (e) { e.f2 = f; e.w2 = w; } else edges.set(key, { u, v, f1: f, f2: -1 });
      }
    }
    const out = { position: [], normal: [], aFold: [], aTop: [], aN1: [], aN2: [], aMid: [], aDir: [] };
    const SIZE = { aFold: 2, aTop: 1 }; // numbers a vertex; the others are vectors of three
    const index = [];
    for (const e of edges.values()) {
      // inner edges only, off the flat plain, and convex: a concave edge is
      // never on the skyline
      if (e.f2 < 0 || Math.max(pos.getY(e.u), pos.getY(e.v)) < 0.5) continue;
      const n1 = faceN[e.f1], n2 = faceN[e.f2];
      if (n1.dot(P(e.w2, c).sub(P(e.u, a))) > -0.05) continue;
      P(e.u, a); P(e.v, b);
      const mid = a.clone().add(b).multiplyScalar(0.5), dir = b.clone().sub(a);
      const base = out.position.length / 3;
      for (const top of [0, 1]) {
        for (const i of [e.u, e.v]) {
          out.position.push(pos.getX(i), pos.getY(i), pos.getZ(i));
          out.normal.push(nor.getX(i), nor.getY(i), nor.getZ(i));
          out.aFold.push(fold.getX(i), fold.getY(i));
          out.aTop.push(top);
          out.aN1.push(n1.x, n1.y, n1.z);
          out.aN2.push(n2.x, n2.y, n2.z);
          out.aMid.push(mid.x, mid.y, mid.z);
          out.aDir.push(dir.x, dir.y, dir.z);
        }
      }
      index.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    }
    const fg = new THREE.BufferGeometry();
    for (const [k, arr] of Object.entries(out)) fg.setAttribute(k, new THREE.Float32BufferAttribute(arr, SIZE[k] ?? 3));
    fg.setIndex(index);
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide, alphaToCoverage: true });
    // The shaders of the fringe. The vertex shader finds how near the edge is
    // to the skyline (vSil), stands the strip up across the view, up to 13 m
    // high, and folds it away off the skyline. The fragment shader cuts the
    // ragged top out of the strip with alpha and colours it as the hill under
    // it: low and fine over brush, to the strip's full height and in crowns
    // over the woods. 13 m is a tree's height by eye, between the two
    // candidate places' trees (docs/research/setting.md).
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = this.hillVertex(sh, 'attribute float aTop;\nattribute vec2 aFold;\nattribute vec3 aN1, aN2, aMid, aDir;\nvarying float vT, vSil;\n' + pars)
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          // the hills only move, never turn: object-space normals are world normals
          vec3 toC = normalize(cameraPosition - (modelMatrix * vec4(aMid, 1.0)).xyz);
          float s1 = dot(aN1, toC), s2 = dot(aN2, toC);
          // 1 on the skyline (one face toward the camera, one away), fading out within 2 degrees of it
          vSil = smoothstep(-0.035, 0.0, max(s1, s2)) * (1.0 - smoothstep(0.0, 0.035, min(s1, s2)));
          // the fin stands across the view, so it never shows edge-on to the camera
          vec3 up = cross(aDir, toC);
          up = dot(up, up) > 1e-8 * dot(aDir, aDir) ? normalize(up) : vec3(0.0, 1.0, 0.0);
          if (up.y < 0.0) up = -up;
          vT = mix(-0.4, 13.0 * vSil, aTop);
          transformed += up * vT;`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          // the whole fin folds away together (every input here is the same for its four corners)
          if (vSil <= 0.0) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }`
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vHP = position;
          vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vFold = aFold;
          vCloud = wCloud(vWPos);`
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vT, vSil;\n' + pars + HILL_COLOR)
        .replace('#include <lights_lambert_pars_fragment>', CANOPY_LIGHT)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float brush;
          vec3 c = hillColor(vHP.xz, vWPos, vFold, 1.0 - dot(normalize(vNormal), viewMatrix[1].xyz), brush);
          // the fringe's height along the edge: short grass with a ragged top (its finest
          // octave faded out where it would be under a pixel), taller over the brush
          vec2 q = vHP.xz;
          float fw = length(fwidth(q));
          float fine = 1.0 - smoothstep(0.2, 0.5, fw * 1.7);
          float hg = 0.5 + 0.7 * wNoise(q * 0.6) + 0.6 * wNoise(q * 1.7 + 7.0) * fine;
          // brush in rounded crowns a few metres across, not a flat-topped wall
          float lump = 0.75 * wNoise(q * 0.2 + 3.0) + 0.25 * wNoise(q * 0.7 + 9.0) * fine;
          hg = (hg + brush * 2.8 * sqrt(saturate((lump - 0.15) / 0.6))) * vSil;
          float cov = saturate((hg - vT) / max(fwidth(vT), 1e-3) + 0.5);
          if (cov < 0.01) discard;
          diffuseColor.a = cov;
          float up = saturate(vT / max(hg, 0.1));
          gCover = 1.0;
          gFar = 1.0;
          gCloud = vCloud;
          // thin against the sky, the grass lets more of the sun through than the slope does
          gGlow = 1.0 + 1.5 * up;
          diffuseColor.rgb = c;`
        )
        // lit as the slope under it (no flip on the far side, no bump: it is
        // faded out on the skyline too)
        .replace('#include <normal_fragment_maps>', 'normal = normalize(vNormal);\n' + HILL_SHADE)
        .replace('#include <fog_fragment>', HAZE_FRAGMENT);
    };
    return new THREE.Mesh(fg, mat);
  }

  // Dust at the hooves: a fixed pool of 1500 points, written round and round
  // (dustHead), so the oldest puff is the first to be used again. Each point is
  // a soft round sprite in a dust colour tinted by the sun's. It grows and
  // fades as its life runs from 1 to 0, and it writes no depth.
  buildDust() {
    const MAX = 1500;
    this.dustMax = MAX;
    this.dustPos = new Float32Array(MAX * 3);
    this.dustVel = new Float32Array(MAX * 3);
    this.dustLife = new Float32Array(MAX);
    this.dustSize = new Float32Array(MAX);
    this.dustHead = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.dustPos, 3));
    geo.setAttribute('aLife', new THREE.BufferAttribute(this.dustLife, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.dustSize, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.dustUniforms = { uSunColor: { value: new THREE.Color() }, uScale: { value: 1 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.dustUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float aLife; attribute float aSize; varying float vLife; uniform float uScale;
        void main(){ vLife = aLife; vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = aSize * (1.0 + (1.0 - aLife) * 2.5) * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `
        varying float vLife; uniform vec3 uSunColor;
        void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c); if (d > 0.5 || vLife <= 0.0) discard;
          float a = (1.0 - smoothstep(0.0, 0.5, d)) * vLife * 0.22;
          gl_FragColor = vec4(mix(vec3(0.55,0.45,0.33), uSunColor, 0.35), a); }`,
    });
    this.dust = new THREE.Points(geo, mat);
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);
  }

  // A puff of dust at a footfall, for the footfall callback in src/main.js:
  // none below a speed of 2.5 m/s, then more with the speed, up to 14 points,
  // thrown up and scattered from the hoof at pos.
  emitDust(pos, speed) {
    if (speed < 2.5) return;
    const n = Math.min(14, Math.floor(speed * 0.9));
    for (let k = 0; k < n; k++) {
      const i = this.dustHead;
      this.dustHead = (this.dustHead + 1) % this.dustMax;
      this.dustPos[i * 3] = pos.x + (Math.random() - 0.5) * 0.15;
      this.dustPos[i * 3 + 1] = 0.03 + Math.random() * 0.05;
      this.dustPos[i * 3 + 2] = pos.z + (Math.random() - 0.5) * 0.15;
      this.dustVel[i * 3] = (Math.random() - 0.5) * 0.8;
      this.dustVel[i * 3 + 1] = 0.3 + Math.random() * 0.6;
      this.dustVel[i * 3 + 2] = (Math.random() - 0.5) * 0.8;
      this.dustLife[i] = 1;
      this.dustSize[i] = 40 + Math.random() * 60;
    }
  }

  // Once a frame. Moves the clocks of the wind and the clouds on, puts the
  // grass around the camera, keeps the ground, the hills and the sky centred
  // and the shadow on the horse, and moves the dust. focus is the point the
  // camera follows, horsePos the horse's place.
  update(dt, focus, horsePos, camera) {
    this.time += dt;
    this.fieldUniforms.uTime.value = this.time;
    if (this.sky.material.uniforms.time) this.sky.material.uniforms.time.value = this.time;
    // the grass follows the camera, not the horse: zoomed out, the camera would
    // otherwise stand where the field thins out. The blades are chunks fixed to
    // the ground and placed in view (placeGrass); the combs' tile sits three
    // quarters of its half-size ahead of the camera, so most of it is in view;
    // looking straight down, on it.
    const g = this.grassUniforms;
    const fwd = camera.getWorldDirection(this.fwd);
    fwd.y = 0;
    const fl = fwd.length();
    fwd.multiplyScalar(fl > 1e-4 ? (0.75 * THREE.MathUtils.smoothstep(fl, 0.1, 0.5)) / fl : 0);
    const cx = camera.position.x, cz = camera.position.z;
    g.uCenterC.value.set(cx, 0, cz).addScaledVector(fwd, this.combR);
    this.placeGrass(camera);
    this.grassUniforms.uHorse.value.copy(horsePos);
    this.grassUniforms.uPx.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / this.renderer.domElement.height;
    // keep big meshes centred on the action
    this.ground.position.set(Math.round(focus.x / 50) * 50, 0, Math.round(focus.z / 50) * 50);
    this.hills.position.set(focus.x, 0, focus.z);
    this.eagle.update(this.time, focus);
    this.bison.update(focus);
    this.birds.update(dt, focus, horsePos, camera);
    this.hare.update(dt, horsePos, camera);
    this.sky.position.copy(camera.position);
    // shadow frustum follows the horse
    this.sun.position.copy(horsePos).addScaledVector(this.sunDir, 30);
    this.sun.target.position.copy(horsePos);
    // the dust: a life of 1 runs out in about 1.8 s, as it slows and settles
    for (let i = 0; i < this.dustMax; i++) {
      if (this.dustLife[i] <= 0) continue;
      this.dustLife[i] -= dt * 0.55;
      this.dustVel[i * 3 + 1] -= dt * 0.15;
      this.dustPos[i * 3] += this.dustVel[i * 3] * dt;
      this.dustPos[i * 3 + 1] = Math.max(0.02, this.dustPos[i * 3 + 1] + this.dustVel[i * 3 + 1] * dt);
      this.dustPos[i * 3 + 2] += this.dustVel[i * 3 + 2] * dt;
      this.dustVel[i * 3] *= 0.98;
      this.dustVel[i * 3 + 2] *= 0.98;
    }
    this.dust.geometry.attributes.position.needsUpdate = true;
    this.dust.geometry.attributes.aLife.needsUpdate = true;
    this.dust.geometry.attributes.aSize.needsUpdate = true;
    this.dustUniforms.uSunColor.value.copy(this.sun.color);
    this.dustUniforms.uScale.value = this.renderer.domElement.height / 900;
  }
}

// Random numbers from a seed (the mulberry32 generator), so that the patch of
// blades, the combs and the hills come out the same on every load.
// tools/grass-pop-check.mjs has a copy, to make the same patch and combs.
function mulberry(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Adds a gain to a Sky's output, which setTimeOfDay() sets. The Sky's radiance
// grows about as sunE^1.5 with the sun's height, much faster than the light on
// the ground: without the gain it is more than five times the sunlit grass at
// noon, where a clear sky is about one to two times. The gain goes in by
// replacing two lines of the Sky's fragment shader, and the warning says so if
// a later three.js has changed them.
function addSkyGain(sky) {
  const m = sky.material;
  m.uniforms.skyGain = { value: 1 };
  const fs = m.fragmentShader
    .replace('void main() {', 'uniform float skyGain;\nvoid main() {')
    .replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( texColor * skyGain, 1.0 );');
  if (!fs.includes('texColor * skyGain')) console.warn('Sky shader changed: no sky gain');
  m.fragmentShader = fs;
}
