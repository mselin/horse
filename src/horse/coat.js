// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Coat: the material of the horse's skinned body mesh, and the material that
// draws its shadow.
//
// What it is for. createCoatMaterial gives three's MeshPhysicalMaterial
// extended with
//   * coat colour presets (bay, dark bay, chestnut, black, dapple grey,
//     palomino, buckskin), each dappled by a strength of its own
//   * "points" (black lower legs / ear rims / mane line) from the baked mask
//   * white markings (star, blaze, socks) placed on the rest-pose skin
//   * hair micro-detail: triplanar-scattered, tapered hair strands that overlap
//     like shingles and follow the baked hair-flow field, plus coarser hair
//     clumps; both fade out with distance so they never shimmer
//   * superficial veins (baked closest-point field + a fine noise network)
//     as a screen-space bump, more prominent with exertion
//   * dust/dirt build-up and splatter, sweat (dark, glossy, clumped) and lather
//   * anisotropic highlights across the hair, sheen, baked SDF AO & curvature
//   * hair lobes on the flow tangent lifted off the skin (the coat looks
//     different with and against the lay), light lost between strands
//   * muzzle skin: wrapped diffuse with a warm scatter, sparse short hairs,
//     moist nostril rims and lip line
//   * hoof horn with growth rings and pigment stripes
//   * in the vertex shader: muscles that swell and sharpen as they work, a
//     skin twitch at a fly, the nostrils' flare, the lower jaw (jaw.js), soft
//     tissue that lags the trunk, and skinning about centres of rotation
//     (cor.js)
// createCoatDepthMaterial gives the material that draws the same mesh into
// the shadow map. setCoat changes a coat's colours. COATS and MANE_COLORS
// hold the colours by name.
//
// How it is loaded. src/horse/Horse.js imports createCoatMaterial,
// createCoatDepthMaterial and COATS. It makes the coat for the body's skinned
// mesh, sets the depth material as the mesh's customDepthMaterial, and hands
// the bones' rotations to the uniform uBoneQ. The material keeps its uniforms in userData.uniforms, and
// that is where the others reach them. src/main.js writes the markings there
// (applyMarkings) and, every frame, the condition (dirt, sweat, veins, hair
// detail) and the motion it reads from its Locomotion (jiggle, muscles,
// twitch, the breath for the nostrils' flare, the jaw). It lists the keys of
// COATS in its panel and calls setCoat when one is chosen. main.js and
// src/preview.js take the colour they give Hair.js from MANE_COLORS, and
// preview.js sets some of the uniforms from the address (?blaze, ?flare,
// ?jaw, ?bulge).
//
// The idea. three builds a material's shader from named chunks.
// onBeforeCompile puts a piece of GLSL after the chunk it extends, puts one in
// the place of <aomap_fragment> and has cor.js swap the skinning chunks. The
// rest of three's physically based shader stays in use, three chunks of it
// with a few words changed: as three writes it, the shader hands more values
// from the vertex stage to the fragment stage than Firefox allows when it
// resists fingerprinting. The pieces are the template strings below the
// functions: the vertex shader's first, each side in the order in which it
// runs, and the three changed chunks last. Colour and relief are worked out per
// fragment from the rest position, in metres (x forward, y up, z to the right
// side), and from the values that bake.js stores per vertex: the material
// mix, occlusion and curvature, the hair flow, the nearest vein, the muscle
// group and the sharp normal. There is no texture and there are no texture
// coordinates. So a marking or a strand keeps its place on the skin in every
// pose, and each layer of detail fades out by the size of a pixel on the skin
// before it can alias.
//
// What it leaves out. The coat ends at the mesh's edge: no shell or fin pass
// softens the outline (docs/research/look.md, item 9). The dapples have one
// size over the whole trunk, and there is no grey ageing, sooty shading or
// pangaré (item 12). Sweat darkens, glosses and clumps the coat and works up
// lather, but leaves no streaks and no dried salt lines (item 14). The
// muzzle's skin is not mottled (item 8). A white marking shows pink skin only
// where the skin is bare, not under white hair. The nostrils' flare and the
// jaw move vertices and leave the normals as they are. The depth material has
// the skinning and the jiggle, not the muscles' swelling, the twitch, the
// flare or the jaw. The mane, forelock and tail are Hair.js, the
// lashes and whiskers FacialHairs.js, the eyes Eyes.js.

import * as THREE from 'three';
import { HEAD, headPt, BONE_DEFS } from './rig.js';
import { NOSTRIL } from './sculpt.const.js';
import { corShader } from './cor.js';
import { JAW_GLSL } from './jaw.js';

// The coats by name. body and dark are the two colours the shader mixes for
// the hair (COLOR_MAIN), points the colour of the baked points mask, skin the
// bare skin and hoof the horn. sheen tints the material's sheen (setCoat) and
// dapple is the strength of the dapples, from 0 to 1. Horse.js also reads
// body and skin, for the eyelids, which it draws outside this shader.
export const COATS = {
  bay: { body: '#6a3317', dark: '#3a190b', points: '#0f0b0a', sheen: '#c08a6a', dapple: 0.25, skin: '#1d1918', hoof: '#2a2522' },
  'dark bay': { body: '#3d1b0c', dark: '#1f0e07', points: '#0c0908', sheen: '#9a6c54', dapple: 0.15, skin: '#1b1817', hoof: '#26211f' },
  chestnut: { body: '#86401f', dark: '#5a2812', points: '#6e3318', sheen: '#f0b48a', dapple: 0.15, skin: '#3a2a26', hoof: '#3a302a' },
  black: { body: '#16110f', dark: '#0d0a09', points: '#0b0908', sheen: '#7b7a86', dapple: 0.05, skin: '#161413', hoof: '#201c1a' },
  'dapple grey': { body: '#a9a6a1', dark: '#5e5b58', points: '#3a3836', sheen: '#f2efe8', dapple: 1.0, skin: '#2a2626', hoof: '#3a3432' },
  palomino: { body: '#c48f45', dark: '#8f5f28', points: '#b07c38', sheen: '#ffe0a8', dapple: 0.3, skin: '#3a2e2a', hoof: '#5a4a3a' },
  buckskin: { body: '#b0844a', dark: '#6e4a22', points: '#100c0a', sheen: '#f0cc96', dapple: 0.2, skin: '#1d1918', hoof: '#2a2522' },
};

// The colour of the mane, forelock and tail that goes with each coat, under
// the same names. Nothing in this module reads it: src/main.js and
// src/preview.js hand it to Hair.js.
export const MANE_COLORS = {
  bay: '#0c0908',
  'dark bay': '#0a0807',
  chestnut: '#6a2e14',
  black: '#0a0807',
  'dapple grey': '#b9b5ae',
  palomino: '#efe3c4',
  buckskin: '#0c0908',
};

// The coat's material in the named colours. Its uniforms stand in
// userData.uniforms for Horse.js and the page to write. The shader pieces
// further down go in when three compiles it.
export function createCoatMaterial(coatName = 'chestnut') {
  // The base colour is white: COLOR_MAIN replaces the diffuse colour. The
  // sheen colour stands only until setCoat below. Roughness, sheen and
  // anisotropy are those of clean, dry hair: the shader changes them per
  // fragment (ROUGH_MAIN, LIGHTS_MAIN).
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.47,
    metalness: 0,
    sheen: 1.0,
    sheenRoughness: 0.38,
    sheenColor: new THREE.Color('#9a6c54'),
    anisotropy: 0.55,
    anisotropyRotation: Math.PI / 2, // highlight band runs across the hair direction
    clearcoat: 0.0,
    specularIntensity: 0.7,
  });

  // The uniforms. The depth material shares uJiggle, uBoneQ and uLbs.
  // Positions are in rest space, in metres. uStar is the star's centre (xyz)
  // and radius (w), and uBlazeA and uBlazeB are the ends of the line the blaze
  // follows down the face: headPt gives them from the head's frame (rig.js).
  // uSocks holds the height of each sock's top (m). uBlaze is 1 with a blaze
  // and 0 without. uDetail, uDirt, uSweat and uVeins run from 0 to 1, as the
  // page's sliders do. uBulge is 15 mm, tuned by eye: 10 mm was hard to see at
  // canter and 20 mm outlines the hamstring sharply
  // (docs/research/muscles.md). src/main.js replaces the markings set here by
  // its own. src/preview.js keeps them, but for ?blaze.
  const u = {
    uBody: { value: new THREE.Color() },
    uDark: { value: new THREE.Color() },
    uPoints: { value: new THREE.Color() },
    uSkin: { value: new THREE.Color() },
    uHoof: { value: new THREE.Color() },
    uHoofPale: { value: new THREE.Color('#b9a586') },
    uWhite: { value: new THREE.Color('#e9e4dc') },
    uDirtColor: { value: new THREE.Color('#7d6a52') },
    uDapple: { value: 0.2 },
    uStar: { value: new THREE.Vector4(...headPt(0.215, -0.072), 0.034) },
    uBlaze: { value: 1.0 },
    uBlazeA: { value: new THREE.Vector3(...headPt(0.24, -0.072)) },
    uBlazeB: { value: new THREE.Vector3(...headPt(0.6, 0.02)) },
    uSocks: { value: new THREE.Vector4(0, 0, 0.27, 0) }, // heights: LF, RF, LH, RH (0 = none)
    uDetail: { value: 1.0 },
    uDirt: { value: 0.15 },
    uSweat: { value: 0.0 },
    uVeins: { value: 0.5 },
    uJiggle: { value: new THREE.Vector3() },
    uFlare: { value: 0 },
    uJaw: { value: new THREE.Vector3() },
    uMuscle: { value: new Float32Array(20) }, // activation per muscle group and side (muscles.js), load per leg
    uBulge: { value: 0.015 }, // metres of swelling at full activation
    uTwitch: { value: new THREE.Vector4() },
    uBoneQ: { value: new Float32Array(BONE_DEFS.length * 4) }, // bone rotations (cor.js; Horse fills them)
    uLbs: { value: 0 }, // 1: linear blend skinning instead of centres of rotation (?lbs)
    uNosO: { value: new THREE.Vector3(...NOSTRIL.O) },
    uNosN: { value: new THREE.Vector3(...NOSTRIL.n) },
    uNosL: { value: new THREE.Vector3(...NOSTRIL.L) },
    uNosW: { value: new THREE.Vector3(...NOSTRIL.W) },
    uHeadJ: { value: new THREE.Vector3(...HEAD.joint) },
    uHeadU: { value: new THREE.Vector3(...HEAD.u) },
    uHeadV: { value: new THREE.Vector3(...HEAD.v) },
  };
  mat.userData.uniforms = u;
  setCoat(mat, coatName);

  // three calls this when it compiles the material's shader. The pieces go
  // into three's shader by the name of the chunk, here in the order of three's
  // shader: the first list directly after the chunk it names, the second in
  // the chunk's place. AO_MAIN takes the place of <aomap_fragment>, and
  // SHADOW_PARS, NORMAL_BEGIN and LIGHTS_BEGIN are three's own chunks,
  // changed. corShader then swaps three's skinning chunks for the skinning
  // about centres of rotation (cor.js), and JIGGLE follows that.
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = corShader(
      withPieces(shader.vertexShader, { common: VERT_PARS, beginnormal_vertex: NORMAL_BULGE, begin_vertex: VERT_MAIN, skinning_vertex: JIGGLE }),
      BONE_DEFS.length,
    );
    shader.fragmentShader = withPieces(
      shader.fragmentShader,
      {
        common: FRAG_PARS,
        lights_physical_pars_fragment: COAT_LIGHT,
        color_fragment: COLOR_MAIN,
        roughnessmap_fragment: ROUGH_MAIN,
        normal_fragment_maps: NORMAL_MAIN,
        lights_physical_fragment: LIGHTS_MAIN,
      },
      {
        shadowmap_pars_fragment: SHADOW_PARS,
        normal_fragment_begin: NORMAL_BEGIN,
        lights_fragment_begin: LIGHTS_BEGIN,
        aomap_fragment: AO_MAIN,
      },
    );
  };
  // The key under which three keeps the compiled program, in place of the text
  // of onBeforeCompile. Its number goes up with a change to the pieces.
  mat.customProgramCacheKey = () => 'horse-coat-v12';
  return mat;
}

// Sets a material's colours to those of the named coat: at creation, and when
// the page's panel changes the coat. A name that is not in COATS gives the
// bay. The sheen is the coat's sheen colour at 0.55 of its strength.
export function setCoat(mat, name) {
  const c = COATS[name] ?? COATS.bay;
  const u = mat.userData.uniforms;
  u.uBody.value.set(c.body);
  u.uDark.value.set(c.dark);
  u.uPoints.value.set(c.points);
  u.uSkin.value.set(c.skin);
  u.uHoof.value.set(c.hoof);
  u.uDapple.value = c.dapple;
  mat.sheenColor.set(c.sheen).multiplyScalar(0.55);
}

// The horse's shadow: three's depth material with the coat's skinning (centres
// of rotation) and jiggle, sharing its uniforms, so the shadow map holds the
// surface the coat draws (the default depth material skins linearly, and
// self-shadowing at the joints would then miss by up to a few centimetres).
// The muscles' swelling, the twitch, the nostrils' flare and the jaw are not
// in it.
export function createCoatDepthMaterial(coat) {
  const u = coat.userData.uniforms;
  const mat = new THREE.MeshDepthMaterial();
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uJiggle: u.uJiggle, uBoneQ: u.uBoneQ, uLbs: u.uLbs });
    // The two declarations are what JIGGLE reads: VERT_PARS has them for the
    // coat.
    shader.vertexShader = corShader(
      withPieces(shader.vertexShader, { common: 'uniform vec3 uJiggle;\nattribute vec3 restPos;', skinning_vertex: JIGGLE }),
      BONE_DEFS.length,
    );
  };
  mat.customProgramCacheKey = () => 'horse-coat-depth-v1';
  return mat;
}

// Three's shader source with the pieces in it. A piece in `after` goes in
// directly after the chunk of three's that it is listed under, and a piece in
// `instead` takes that chunk's place.
function withPieces(source, after, instead = {}) {
  for (const [chunk, piece] of Object.entries(after)) source = source.replace(`#include <${chunk}>`, `#include <${chunk}>\n${piece}`);
  for (const [chunk, piece] of Object.entries(instead)) source = source.replace(`#include <${chunk}>`, piece);
  return source;
}

// The shader pieces follow: the vertex shader's four, then the fragment
// shader's seven, then the three chunks of three's own that are changed.
//
// Vertex shader, declarations (after three's <common>). The uniforms are the
// motion that the page drives and the frames of the head and of the nostril.
// The attributes are the bake's values per vertex (bake.js): mats, the
// material mix (coat, hoof, skin, points); aoCurv, the occlusion and the
// curvature; restPos, a copy of the rest position (m); sharp, the sharp
// normal's tilt along and across the hair flow and the depth of the groove
// (m); vein, the nearest point on a vein (xyz, m) and that vein's radius (w,
// m; 0 where none is near); muscle, the muscle group with its mask and the
// mask's gradient. The varyings hand the rest-space values to the fragment
// shader, which paints in rest space. The occlusion rides in the w of vRest
// and the curvature in the w of vRestN: a vec2 of their own would take one
// more row of varyings, and the rows are counted (see the changed chunks at
// the end). The jaw's functions (jaw.js) stand last, below the uniforms they
// read.
const VERT_PARS = /* glsl */ `
uniform vec3 uJiggle;
uniform float uFlare;
uniform vec3 uJaw; // lower jaw: open, side, lips parted (rad; jaw.js)
uniform vec3 uHeadJ, uHeadU, uHeadV;
uniform vec3 uNosO, uNosN, uNosL, uNosW;
uniform vec4 uMuscle[5]; // 0-15 muscle groups, 16-19 load on LF RF LH RH (Locomotion.js)
uniform float uBulge;
uniform vec4 uTwitch; // skin twitch: rest x, y; side × depth (m); time (s) (Locomotion.updateFlies)
attribute vec4 mats;
attribute vec4 muscle;
attribute vec2 aoCurv;
attribute vec3 restPos;
attribute vec3 sharp;
attribute vec4 vein;
varying vec4 vMats;
varying vec4 vRest;
varying vec4 vRestN;
varying vec4 vRestT; // rest flow; w: its coherence (bake.js)
varying vec4 vVein;
${JAW_GLSL}
`;

// Vertex shader, the normal (after three's <beginnormal_vertex>, in rest
// space). three skins the normal before <begin_vertex>, so what tilts the
// normal runs here, before the normal is skinned; the position follows in
// VERT_MAIN. Three stages, in this order.
// The skin twitch at a fly (panniculus): three ripples 6–8 cm long cross at
// odd angles over an oval patch of the trunk on one side, at about 10 to 14 a
// second, so the skin shivers rather than showing stripes (one set of
// parallel ridges read as ribs); their slope tilts the normal so the quiver
// catches the light.
// Muscle bulge: the vertex's muscle group (muscles.js) swells along the
// normal by its activation on this side (left 0-7, right 8-15, blended across
// the midline over ±3 cm, so the long muscle of the back has no seam:
// docs/research/muscles.md), and the baked gradient of the group's mask tilts
// the normal so the swelling shades.
// Then the sharp normal (bake.js sharpNormals): the normal tilts toward that of
// the sculpt with crisp muscle boundaries, by 0.55 and up to 1 with the tension
// (the muscle group's activation or the load on the leg, whichever is higher),
// so definition comes and goes with the stride; the groove darkens the AO
// (VERT_MAIN). A fore leg's load counts ahead of x 0.1 to 0.3 m and below y
// 1.3 to 1.5 m, a hind leg's behind x -0.45 to -0.25 m
// (docs/research/look.md, item 2). Tilting here, before skinning, keeps the
// hair frame (tangent) square to the shading normal.
const NORMAL_BULGE = /* glsl */ `
float muscleLift = 0.0, tension = 0.0;
if (uTwitch.z != 0.0) {
  vec2 dq = position.xy - uTwitch.xy, e = dq * vec2(5.0, 7.0);
  float m = abs(uTwitch.z) / 3.0 * exp(-dot(e, e)) * smoothstep(0.2, 0.5, normal.z * sign(uTwitch.z));
  const vec2 k1 = vec2(70.0, 45.0), k2 = vec2(-30.0, 95.0), k3 = vec2(-85.0, -20.0);
  vec3 a = vec3(dot(dq, k1), dot(dq, k2), dot(dq, k3)) - vec3(70.0, 85.0, 60.0) * uTwitch.w;
  vec3 c = m * cos(a);
  muscleLift = m * (sin(a.x) + sin(a.y) + sin(a.z));
  objectNormal = normalize(objectNormal - vec3(c.x * k1 + c.y * k2 + c.z * k3, 0.0));
}
{
  float m = fract(muscle.x) * 1.001;
  if (m > 0.001) {
    int g = int(muscle.x);
    int r = g + 8;
    float a = mix(uMuscle[g >> 2][g & 3], uMuscle[r >> 2][r & 3], smoothstep(-0.03, 0.03, position.z));
    float h = a * uBulge;
    objectNormal = normalize(objectNormal - h * muscle.yzw);
    muscleLift += h * m;
    tension = a;
  }
}
{
  vec4 ld = uMuscle[4];
  float sd = smoothstep(-0.03, 0.03, position.z), x = position.x;
  float fore = mix(ld.x, ld.y, sd) * smoothstep(0.1, 0.3, x) * (1.0 - smoothstep(1.3, 1.5, position.y));
  tension = max(tension, max(fore, mix(ld.z, ld.w, sd) * (1.0 - smoothstep(-0.45, -0.25, x))));
#ifdef USE_TANGENT
  vec3 T = tangent.xyz;
  objectNormal = normalize(objectNormal + (0.55 + 0.45 * tension) * (sharp.x * T + sharp.y * cross(normal, T)));
  objectTangent = normalize(T - objectNormal * dot(T, objectNormal));
#endif
}
`;

// Vertex shader, the position (after three's <begin_vertex>, in rest space,
// before skinning). The vertex moves out along the normal by the lift that
// NORMAL_BULGE worked out for the muscles and the twitch.
// The nostrils flare in the nostril's frame (anatomy.js NOSTRIL: O the centre
// of the opening, n the way it faces, L and W its long and short axes, size
// its half-length and half-width in metres; the right side's, mirrored here
// for the left). A ring round the rim of the opening moves away from the
// centre: at uFlare 1 by up to 4 mm along L, 5.5 mm along W and 1.5 mm along
// n. The ring runs from 0.3 to 2.4 of the opening's size, strongest on the
// rim, and falls off with the distance from the opening's plane (to 1/e at
// 2 cm).
// The lower jaw turns by jaw.js. Then the varyings: the baked occlusion is
// darkened in the grooves between muscles, by 15 % and up to 30 % under full
// tension. A groove 4 mm deep gets none of that and one of 30 mm all of it
// (docs/research/look.md, item 2). A mesh without tangents gets a flow toward
// the tail (-x) at full coherence.
const VERT_MAIN = /* glsl */ `
transformed += normal * muscleLift;
// nostril flare: the rim of each nostril moves out radially round the
// opening (rest space, before skinning; mirrored for the left side)
if (uFlare > 0.001) {
  vec3 m = vec3(1.0, 1.0, position.z < 0.0 ? -1.0 : 1.0);
  vec3 q = position - uNosO * m;
  vec3 L = uNosL * m, W = uNosW * m, N = uNosN * m;
  vec2 e = vec2(dot(q, L) / ${NOSTRIL.size[0].toFixed(4)}, dot(q, W) / ${NOSTRIL.size[1].toFixed(4)});
  float rho = length(e);
  float d = dot(q, N);
  float ring = smoothstep(0.3, 1.0, rho) * (1.0 - smoothstep(1.0, 2.4, rho)) * exp(-d * d / 0.0004);
  vec2 dir = e / max(rho, 1e-4);
  transformed += uFlare * ring * (L * dir.x * 0.004 + W * dir.y * 0.0055 + N * 0.0015);
}
// the lower jaw turns about the TMJ (jaw.js); normals are left as they are
if (uJaw.x != 0.0 || uJaw.y != 0.0) transformed += jawMove(position, jawWeights(position));
vMats = mats;
vRest = vec4(restPos, aoCurv.x * (1.0 - (0.15 + 0.15 * tension) * smoothstep(0.004, 0.03, sharp.z)));
vRestN = vec4(normal, aoCurv.y);
vVein = vein;
#ifdef USE_TANGENT
vRestT = tangent;
#else
vRestT = vec4(-1.0, 0.0, 0.0, 1.0);
#endif
`;

// Vertex shader, after the skinning (three's <skinning_vertex>, replaced by
// cor.js): soft tissue. The belly and the flanks lag the trunk's vertical
// motion (main.js sets uJiggle from Locomotion's jiggle, a spring that
// bounces after footfalls). The belly moves by all of it, the flank by half
// and the quarter by a quarter, each in a soft-edged region of the rest
// pose. The shadow does the same (createCoatDepthMaterial).
const JIGGLE = /* glsl */ `
{
  vec3 rp = restPos;
  float belly = (1.0 - smoothstep(0.9, 1.12, rp.y)) * (1.0 - smoothstep(0.1, 0.42, abs(rp.x + 0.05))) * (1.0 - smoothstep(-0.4, 0.05, normal.y));
  float flank = (1.0 - smoothstep(1.0, 1.3, rp.y)) * smoothstep(-0.75, -0.45, rp.x) * (1.0 - smoothstep(-0.35, -0.2, rp.x)) * 0.5;
  float quarter = (1.0 - smoothstep(1.05, 1.25, rp.y)) * (1.0 - smoothstep(-0.8, -0.6, rp.x)) * (1.0 - smoothstep(0.05, 0.3, abs(rp.y - 1.1))) * 0.25;
  transformed += uJiggle * max(belly, max(flank, quarter));
}
`;

// Fragment shader, declarations (after three's <common>): the uniforms, the
// rest-space varyings and the functions the later pieces call. The g* globals
// carry what main() works out per fragment to the light loop (COAT_LIGHT),
// which three calls with arguments of its own. hash13, hash12 and hash22 are
// hashes, vnoise is value noise on unit cells and fbm its sum over four
// octaves: called on the rest position times a factor, they give a pattern
// with that many cells a metre. dapples gives the distance to the nearest of
// one random point per unit cell. segDist is the distance to a line segment,
// for the blaze. legSock is one sock: a vertical column where the leg stands
// (full within 9 cm of its axis, none beyond 12 cm), white up to the given
// height, with a ragged top (noise of up to ±1.25 cm, soft over ±1.2 cm).
// strandField and strandsTri draw the hair's strands and say how in the
// string (docs/research/look.md, item 3). bumpNormal turns a height in metres
// into a tilted normal from the height's screen derivatives, so veins and
// lather need no texture.
const FRAG_PARS = /* glsl */ `
uniform vec3 uBody, uDark, uPoints, uSkin, uHoof, uHoofPale, uWhite, uDirtColor;
uniform float uDapple, uBlaze, uDetail, uDirt, uSweat, uVeins;
uniform vec4 uStar, uSocks;
uniform vec3 uBlazeA, uBlazeB;
uniform vec3 uNosO, uNosN, uNosL, uNosW;
uniform vec3 uHeadJ, uHeadU, uHeadV;
varying vec4 vMats;
varying vec4 vRest;
varying vec4 vRestN;
varying vec4 vRestT;
varying vec4 vVein;

// per-fragment values handed from main() to the light loop (RE_Direct_Coat)
float gHair = 0.0;     // weight of the hair lobes (hairy, not wet or dirty)
float gStrand = 1.0;   // per-strand lobe breakup (close range)
float gGapOcc = 1.0;   // light lost in the gaps between strands (close range)
float gSkin = 0.0;     // bare skin: wrapped diffuse
float gCav = 0.0;      // inside the mouth slit
float gWrap = 0.0;     // how far the light wraps (by curvature)
vec3 gHairT = vec3(0.0); // view-space hair flow, root to tip, in the surface

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x),
                 mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x),
                 mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; }
  return s;
}
float dapples(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  float d1 = 9.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = vec3(hash13(i + g), hash13(i + g + 17.1), hash13(i + g + 41.7));
    vec3 r = g + o - f;
    d1 = min(d1, dot(r, r));
  }
  return sqrt(d1);
}
float segDist(vec3 p, vec3 a, vec3 b) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}
float legSock(vec3 p, vec2 col, float h) {
  if (h <= 0.0) return 0.0;
  float inCol = 1.0 - smoothstep(0.09, 0.12, length(p.xz - col));
  float edge = h + 0.025 * (fbm(p * 30.0) - 0.5);
  return inCol * (1.0 - smoothstep(edge - 0.012, edge + 0.012, p.y));
}

// ---- hair strands ---------------------------------------------------------
// Scatter one tapered strand per cell (5x5 neighbourhood). The strand whose
// tip is nearest wins (tips lie over the roots of the next row of hair, like
// shingles). Each strand has its own length (0.75-1.25x, so it never reaches
// past the neighbourhood when L <= 3.2), width (0.75-1.25x) and a turn of up
// to about 10 degrees off the flow, so the field does not read as wood grain.
// Returns (coverage, signed across coordinate, random, along 0..1).
vec4 strandField(vec2 p, vec2 dir, float L, float W) {
  vec2 c0 = floor(p);
  vec4 res = vec4(0.0, 0.0, 0.5, 0.0);
  float best = -1.0;
  for (int j = -2; j <= 2; j++) {
    for (int i = -2; i <= 2; i++) {
      vec2 c = c0 + vec2(float(i), float(j));
      vec2 d = p - c - hash22(c);
      vec2 v = hash22(c + 41.7);
      vec2 sd = normalize(dir + vec2(-dir.y, dir.x) * (v.x - 0.5) * 0.35);
      float a = dot(d, sd) / (L * (0.75 + 0.5 * v.y)) + 0.5;
      if (a < 0.0 || a > 1.0) continue;
      float w = W * (0.75 + 0.5 * fract(v.x * 7.31 + v.y)) * (1.0 - 0.7 * a * a);
      float b = dot(d, vec2(-sd.y, sd.x));
      float cov = 1.0 - smoothstep(0.5 * w, w, abs(b));
      float k = cov * (0.3 + a);
      if (k > best) { best = k; res = vec4(cov, b / w, hash12(c + 17.31), a); }
    }
  }
  return res;
}
// Triplanar in rest space (mm). The hair direction is projected into each
// plane, so orientation is exact everywhere with no parameterisation or seams.
// The across value is signed relative to B = N x T so the strand's cylinder
// shading is consistent.
vec4 strandsTri(vec3 P, vec3 N, vec3 T, float L, float W) {
  vec3 B = cross(N, T);
  vec3 w = pow(abs(N), vec3(8.0));
  w /= (w.x + w.y + w.z);
  vec4 acc = vec4(0.0);
  if (w.x > 0.03) {
    vec2 d = normalize(T.zy + vec2(1e-5));
    vec4 r = strandField(P.zy, d, L, W);
    r.y *= sign(dot(vec3(0.0, d.x, -d.y), B) + 1e-6);
    acc += w.x * r;
  }
  if (w.y > 0.03) {
    vec2 d = normalize(T.xz + vec2(1e-5));
    vec4 r = strandField(P.xz, d, L, W);
    r.y *= sign(dot(vec3(-d.y, 0.0, d.x), B) + 1e-6);
    acc += w.y * r;
  }
  if (w.z > 0.03) {
    vec2 d = normalize(T.xy + vec2(1e-5));
    vec4 r = strandField(P.xy, d, L, W);
    r.y *= sign(dot(vec3(-d.y, d.x, 0.0), B) + 1e-6);
    acc += w.z * r;
  }
  return acc;
}

// Mikkelsen-style bump from a scalar height (metres) via screen derivatives.
vec3 bumpNormal(vec3 n, float h) {
  vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
  float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  vec3 b = abs(det) * n - grad;
  return dot(b, b) > 1e-30 ? normalize(b) : n; // det is 0 where the surface is seen edge-on
}
`;

// Fragment shader, the colour (after three's <color_fragment>): what the
// surface is at this point of the rest pose (rp). Its stages, under the
// labels the string gives them:
//  * the masks: the baked material mix, hairy (coat or points, not hoof) and
//    flowCoh (the hair lies one way here)
//  * base coat colour: body toward dark over the back and with a slow noise
//    (3 a metre), the underside up to 10 % paler, dapples from cells of about
//    11 cm on the trunk; the points and the bare skin go over it
//  * white markings: star, blaze and socks, pink on bare skin
//  * hair micro-detail: strands in cells of 6 mm (clumps), 1.5 mm and 0.6 mm.
//    Each layer fades out as a pixel grows on the skin: between 3 and 9.6 mm
//    a pixel, 0.18 and 0.57 mm, and 0.09 and 0.3 mm. Sweat deepens the
//    clumps.
//  * muzzle: the bare skin beyond 38 to 43 cm along the face from the poll.
//    Short hairs in cells of 2.5 mm (a tenth of the skin covered once they
//    are under a pixel: docs/research/look.md, item 8), the moist nostril
//    (anatomy.js NOSTRIL) and lip line (the sculpt's mouth line,
//    b = 0.106 - 0.1 (a - 0.51) in the head frame, as in jaw.js)
//  * hoof horn: growth rings and pigment stripes, paler under a sock
//  * dust and dirt: on the lower legs and the underside, with spatter in
//    cells of 1/70 m (about 14 mm), and on the lowest 8 cm of the hoof
//  * sweat and lather: sweat on the neck, chest, girth, inner thighs and
//    flanks darkens the coat to 0.66 of its colour; lather forms from uSweat
//    0.55 upward where skin rubs
//  * baked occlusion and curvature, which shade the colour itself
// The mouth slit's inner faces (gCav: within 3-6 mm of the lip line, facing
// across it, or along it where the mesh steps, not out to the side; the front
// of the lips left out) are shaded like the inside of a mouth: dark albedo,
// little direct or ambient light. Lips parted at a bite then open on a dark
// gap, not on lit skin.
// The piece sets diffuseColor and the g* globals but gHairT. Its locals
// (hairy, flowCoh, hairTilt, moist, dirt, sweat, lather and others) stay in
// scope for the pieces after it, which three puts into the same main().
const COLOR_MAIN = /* glsl */ `
float mCoat = vMats.x, mHoof = vMats.y, mSkin = vMats.z, mPts = vMats.w;
vec3 rp = vRest.xyz;
vec3 rN = normalize(vRestN.xyz);
vec3 rT = normalize(vRestT.xyz - rN * dot(vRestT.xyz, rN) + 1e-6);
// the hair lobes and the anisotropic highlight need hair lying one way: they
// fade at whorls and where two directions meet, which would light up as spots
float flowCoh = smoothstep(0.7, 0.92, vRestT.w);
float hairy = clamp(mCoat + mPts, 0.0, 1.0) * (1.0 - clamp(mHoof * 1.5, 0.0, 1.0));

// ---- base coat colour ----
float topShade = smoothstep(1.2, 1.6, rp.y) * (1.0 - smoothstep(0.3, 0.75, rp.x));
float var1 = fbm(rp * 3.0);
vec3 coat = mix(uBody, uDark, clamp(0.55 * topShade + 0.35 * (var1 - 0.5) + 0.15, 0.0, 1.0));
// slightly paler belly, flanks and inner legs (counter-shading)
coat *= 1.0 + 0.1 * (1.0 - smoothstep(0.82, 1.05, rp.y)) * (1.0 - smoothstep(-0.5, 0.2, rN.y));
if (uDapple > 0.01) {
  float dp = dapples(rp * 9.0);
  float dap = smoothstep(0.35, 0.75, dp) * (1.0 - smoothstep(0.75, 1.1, dp));
  float dMask = smoothstep(0.75, 1.1, rp.y) * (1.0 - smoothstep(0.2, 1.2, rp.x));
  coat = mix(coat, uDark, uDapple * dMask * (1.0 - dap) * 0.55);
  coat = mix(coat, uBody * 1.12, uDapple * dMask * dap * 0.35);
}
vec3 col = mix(coat, uPoints, clamp(mPts * 1.15, 0.0, 1.0));
col = mix(col, uSkin, clamp(mSkin, 0.0, 1.0));

// ---- white markings ----
float star = 1.0 - smoothstep(max(uStar.w, 1e-4) * 0.75, max(uStar.w, 1e-4), length(rp - uStar.xyz) + 0.01 * (fbm(rp * 40.0) - 0.5));
float blaze = uBlaze * (1.0 - smoothstep(0.022, 0.032, segDist(rp, uBlazeA, uBlazeB) + 0.008 * (fbm(rp * 30.0) - 0.5)));
float socks = legSock(rp, vec2(0.48, -0.12), uSocks.x) + legSock(rp, vec2(0.48, 0.12), uSocks.y)
            + legSock(rp, vec2(-0.74, -0.115), uSocks.z) + legSock(rp, vec2(-0.74, 0.115), uSocks.w);
float white = clamp(max(max(star, blaze), socks), 0.0, 1.0);
col = mix(col, mix(uWhite, vec3(0.62, 0.48, 0.44), mSkin * 0.6), white * (1.0 - mHoof));

// ---- hair micro-detail ----
vec3 Pmm = rp * 1000.0;
float pxMM = length(fwidth(Pmm));               // millimetres per pixel
float fineFade = (1.0 - smoothstep(0.12, 0.38, pxMM / 1.5)) * hairy * uDetail;
float clumpFade = (1.0 - smoothstep(0.5, 1.6, pxMM / 6.0)) * hairy * uDetail;
float microFade = (1.0 - smoothstep(0.15, 0.5, pxMM / 0.6)) * hairy * uDetail;
float hairAlb = 1.0, hairOcc = 1.0, hairTilt = 0.0, hairGloss = 0.0, hairVar = 0.0, gapOcc = 1.0;
if (clumpFade > 0.001) {
  vec4 c = strandsTri(Pmm / 6.0, rN, rT, 3.0, 0.38);
  float wet = 1.0 + 1.5 * uSweat;
  hairAlb *= mix(1.0, 0.94 + 0.12 * c.z, clumpFade);
  hairOcc *= mix(1.0, mix(0.9, 1.0, c.x), clumpFade * min(1.0, wet));
  hairTilt += c.y * c.x * 0.22 * clumpFade * wet;
}
if (fineFade > 0.001) {
  vec4 f = strandsTri(Pmm / 1.5, rN, rT, 3.2, 0.1);
  // gaps between strands expose deeper, shadowed hair: mostly a loss of light
  // (gapOcc, applied to the light below), only a little in the colour. Each
  // strand varies a little in colour, gloss and highlight; tips slightly paler.
  hairAlb *= mix(1.0, (0.96 + 0.08 * f.z) * (1.0 + 0.04 * f.w * f.x), fineFade);
  gapOcc *= mix(1.0, mix(0.82, 1.03, f.x), fineFade);
  hairTilt += f.y * f.x * 0.5 * fineFade;
  hairGloss = f.x * fineFade;
  hairVar = (f.z - 0.5) * f.x * fineFade;
  gStrand = mix(1.0, (0.55 + 0.9 * f.z) * (0.5 + 0.8 * f.x), fineFade);
}
if (microFade > 0.001) {
  // finest octave, only below about 0.3 mm a pixel
  vec4 m = strandsTri(Pmm / 0.6, rN, rT, 3.0, 0.12);
  gapOcc *= mix(1.0, mix(0.9, 1.02, m.x), microFade);
  hairTilt += m.y * m.x * 0.3 * microFade;
}
col *= hairAlb * hairOcc * mix(1.0, gapOcc, 0.35);
hairOcc *= gapOcc;
gGapOcc = gapOcc;

// ---- muzzle: sparse short hairs over the skin, moist nostril rims and lips ----
vec3 hq = rp - uHeadJ;
float ha = dot(hq, uHeadU), hb = dot(hq, uHeadV);
float muzzle = clamp(mSkin, 0.0, 1.0) * smoothstep(0.38, 0.43, ha) * (1.0 - clamp(mHoof, 0.0, 1.0));
float moist = 0.0;
if (muzzle > 0.001) {
  float mFade = (1.0 - smoothstep(0.2, 0.6, pxMM / 2.5)) * uDetail;
  vec3 hairCol = mix(mix(coat, uPoints, clamp(mPts * 1.15 + 0.5, 0.0, 1.0)), uWhite * 0.9, white);
  float cov = 0.1;  // average cover once the hairs are below a pixel
  if (mFade > 0.001) {
    vec4 m = strandsTri(Pmm / 2.5, rN, rT, 1.5, 0.09);
    cov = mix(cov, m.x * step(m.z, 0.55) * (0.6 + 0.4 * m.w), mFade);
  }
  col = mix(col, hairCol, muzzle * smoothstep(0.55, 0.8, vRest.w) * cov);
  // nostril (mirrored for the left side): the rim and the opening are moist
  vec3 ms = vec3(1.0, 1.0, rp.z < 0.0 ? -1.0 : 1.0);
  vec3 nq = rp - uNosO * ms;
  vec2 ne = vec2(dot(nq, uNosL * ms) / ${NOSTRIL.size[0].toFixed(4)}, dot(nq, uNosW * ms) / ${NOSTRIL.size[1].toFixed(4)});
  float nd = dot(nq, uNosN * ms);
  float wetNos = (1.0 - smoothstep(1.0, 1.45, length(ne))) * exp(-nd * nd / 0.0002);
  // the lip line (head frame, as in FacialHairs.js)
  float lip = abs(hb - 0.106 + 0.1 * (ha - 0.51));
  float wetLip = (1.0 - smoothstep(0.003, 0.009, lip)) * smoothstep(0.43, 0.46, ha);
  // the slit's inner faces are dark (COLOR_MAIN)
  float inner = max(smoothstep(0.45, 0.8, abs(dot(rN, uHeadV))), (1.0 - smoothstep(0.3, 0.6, abs(rN.z))) * (1.0 - smoothstep(0.5, 0.53, ha)));
  gCav = muzzle * (1.0 - smoothstep(0.003, 0.006, lip)) * inner * smoothstep(0.43, 0.45, ha);
  moist = muzzle * max(wetNos, wetLip) * (1.0 - gCav);
  col *= 1.0 - 0.15 * moist;
  col = mix(col, vec3(0.09, 0.045, 0.04), 0.7 * gCav);
}

// ---- hoof horn: growth rings & pigment stripes ----
float stripes = fbm(vec3(atan(rp.z, rp.x + 1e-6) * 6.0, rp.y * 60.0, 0.0));
vec3 hoof = mix(uHoof, uHoofPale, clamp(socks * 1.5, 0.0, 1.0)) * (0.8 + 0.35 * stripes);
col = mix(col, hoof, clamp(mHoof, 0.0, 1.0));

// ---- dust & dirt ----
float lowLeg = (1.0 - smoothstep(0.06, 0.62, rp.y));
float under = (1.0 - smoothstep(0.86, 1.08, rp.y)) * (1.0 - smoothstep(-0.6, 0.1, rN.y));
float dn = fbm(rp * 16.0);
vec3 sc = floor(rp * 70.0);
float splat = step(0.82, hash13(sc)) * (1.0 - smoothstep(0.15, 0.45, length(fract(rp * 70.0) - 0.5 - (vec3(hash13(sc + 3.1), hash13(sc + 5.7), hash13(sc + 9.2)) - 0.5) * 0.4)));
float dirt = uDirt * clamp(lowLeg * (0.6 + 1.0 * dn) + under * 0.7 * dn + splat * (lowLeg + under * 0.6) * 0.9, 0.0, 1.0);
dirt = max(dirt, uDirt * mHoof * (1.0 - smoothstep(0.0, 0.08, rp.y)) * 0.8);
col = mix(col, uDirtColor * (0.85 + 0.3 * dn), dirt * 0.85);

// ---- sweat & lather ----
float neckZ = smoothstep(0.42, 0.6, rp.x) * smoothstep(1.2, 1.35, rp.y) * (1.0 - smoothstep(1.85, 1.98, rp.y)) * (1.0 - smoothstep(1.0, 1.12, rp.x));
float chest = smoothstep(0.3, 0.45, rp.x) * (1.0 - smoothstep(0.8, 0.85, rp.x)) * smoothstep(0.85, 1.0, rp.y) * (1.0 - smoothstep(1.3, 1.45, rp.y));
float girth = smoothstep(0.05, 0.15, rp.x) * (1.0 - smoothstep(0.35, 0.45, rp.x)) * (1.0 - smoothstep(1.05, 1.2, rp.y));
float innerThigh = (1.0 - smoothstep(-0.65, -0.55, rp.x)) * smoothstep(-1.0, -0.88, rp.x) * (1.0 - smoothstep(0.07, 0.13, abs(rp.z))) * smoothstep(0.7, 0.85, rp.y) * (1.0 - smoothstep(1.15, 1.3, rp.y));
float flank = smoothstep(-0.55, -0.35, rp.x) * (1.0 - smoothstep(-0.15, 0.1, rp.x)) * (1.0 - smoothstep(1.15, 1.35, rp.y));
float sweatRegion = clamp(max(max(neckZ, chest * 0.8), max(max(girth, innerThigh), flank * 0.6)), 0.0, 1.0);
float sweat = uSweat * clamp(sweatRegion * (0.45 + 0.8 * fbm(rp * 7.0 + 4.0)), 0.0, 1.0) * hairy;
col *= mix(1.0, 0.66, sweat);
float foamRegion = max(innerThigh, max(girth * 0.55, neckZ * smoothstep(1.6, 1.85, rp.y) * (1.0 - smoothstep(0.0, 0.03, abs(rp.z) - 0.05))));
// foam worked up where skin rubs: solid in the middle of the patch with a ragged
// edge and bubbles in it (scattered specks over the whole region read as mould)
float blob = smoothstep(0.38, 0.62, fbm(rp * 14.0)); // breaks the region's outline into patches
float foam = smoothstep(0.55, 0.9, uSweat) * foamRegion * (0.35 + 0.9 * blob) + 0.3 * (fbm(rp * 45.0) - 0.5);
float lather = smoothstep(0.25, 0.9, foam) * (0.6 + 0.15 * smoothstep(0.3, 0.7, fbm(rp * 120.0)));
col = mix(col, vec3(0.9, 0.88, 0.82), lather);

// ---- baked occlusion & curvature ----
float ao = vRest.w;
float curv = clamp(vRestN.w, -1.0, 1.0);
col *= mix(1.0, 0.55 + 0.45 * ao, 0.8);
col *= 1.0 + 0.3 * curv * mCoat;
diffuseColor.rgb = col;
gHair = hairy * flowCoh * (1.0 - clamp(dirt + lather, 0.0, 1.0)) * (1.0 - 0.5 * sweat);
gSkin = clamp(mSkin, 0.0, 1.0) * (1.0 - clamp(mHoof, 0.0, 1.0));
gWrap = mix(0.15, 0.45, clamp(curv, 0.0, 1.0));
`;

// Fragment shader, the roughness (after three's <roughnessmap_fragment>,
// which sets roughnessFactor to the material's 0.47). One material covers
// surfaces that shine differently, so each gets its own: hoof horn 0.32, bare
// skin 0.42, the points 0.12 above the coat. A strand's own gloss and its
// variation show at close range (hairGloss, hairVar). Moist skin and sweat
// take it to 0.2, dirt to 0.9, lather to 0.55. The result stays between 0.08
// and 1.
const ROUGH_MAIN = /* glsl */ `
roughnessFactor = mix(roughnessFactor, 0.32, clamp(vMats.y, 0.0, 1.0));
roughnessFactor = mix(roughnessFactor, 0.42, clamp(vMats.z, 0.0, 1.0));
roughnessFactor = mix(roughnessFactor, roughnessFactor + 0.12, clamp(vMats.w, 0.0, 1.0));
roughnessFactor -= 0.08 * hairGloss;                // individual hairs are glossy
roughnessFactor += 0.12 * hairVar;                   // ... some more than others
roughnessFactor = mix(roughnessFactor, 0.2, moist);  // moist nostrils and lips
roughnessFactor = mix(roughnessFactor, 0.2, sweat);  // wet coat
roughnessFactor = mix(roughnessFactor, 0.9, clamp(dirt, 0.0, 1.0));
roughnessFactor = mix(roughnessFactor, 0.55, lather); // wet foam: soft sheen, not chalk
roughnessFactor = clamp(roughnessFactor, 0.08, 1.0);
`;

// Fragment shader, the normal (after three's <normal_fragment_maps>): the
// relief that is too fine for the mesh. With USE_TANGENT (three defines it
// here because the geometry has tangents and the material anisotropy), the
// roundness of each strand swings the normal across the hair (hairTilt from
// COLOR_MAIN, none under dirt), and the flow in view space is kept for the
// hair lobes (gHairT). Without it the lobes are off.
// Then one bump from a height in metres (bumpNormal). A vein is a bell-shaped
// ridge about the nearest baked vein, 0.45 of its radius high; the radius is
// 0.9 to 1.5 of the baked one with uVeins, and on the face the ridge is 65 %
// lower. A network of fine ridges (noise at 55 a metre) adds up to 0.6 mm on
// the belly, 0.48 mm on the inner legs and 0.22 mm on the face. All of it
// scales with uVeins and fades out between 1.5 and 5 mm a pixel. Lather
// stands up to 1.5 mm proud and fades out between 0.6 and 2 mm a pixel.
const NORMAL_MAIN = /* glsl */ `
#ifdef USE_TANGENT
{
  vec3 vT = normalize(vTangent);
  vec3 vB = normalize(cross(normal, vT));
  // each strand is a cylinder: its normal swings across the hair direction
  normal = normalize(normal + vB * hairTilt * (1.0 - clamp(dirt, 0.0, 1.0)));
  gHairT = normalize(vT - normal * dot(vT, normal) + 1e-6);
}
#else
gHair = 0.0;
#endif
{
  // superficial veins: baked nearest-vein point + a fine noise network
  float h = 0.0;
  float r = vVein.w * (0.9 + 0.6 * uVeins);
  if (r > 0.0) {
    // soft bell profile: a vein is a rounded ridge under the skin
    float d = length(rp - vVein.xyz) + 0.0006 * (vnoise(rp * 300.0) - 0.5);
    float x = d / r;
    // on the face they lie flatter under thin skin: lower and softer
    h = r * 0.45 * exp(-2.2 * x * x) * (1.0 - 0.65 * smoothstep(0.93, 1.03, rp.x));
  }
  vec3 wp = rp * 55.0 + vec3(fbm(rp * 9.0), fbm(rp * 9.0 + 7.0), 0.0) * 1.5;
  float rid = 1.0 - abs(vnoise(wp) * 2.0 - 1.0);
  float netMask = max((1.0 - smoothstep(0.85, 1.05, rp.y)) * (1.0 - smoothstep(0.1, 0.45, abs(rp.x + 0.05))),   // belly
                      (1.0 - smoothstep(0.55, 0.75, rp.y)) * (1.0 - smoothstep(0.09, 0.13, abs(abs(rp.z) - 0.02))) * 0.8); // inner legs
  float faceNet = smoothstep(1.0, 1.12, rp.x);                                                        // face
  // broad, low ridges on the face (fine sharp ones read as cracks there)
  h += mix(smoothstep(0.86, 1.0, rid) * 0.0006 * netMask, smoothstep(0.6, 1.0, rid) * 0.00022, faceNet);
  h *= uVeins * hairy;
  float fadeV = 1.0 - smoothstep(1.5, 5.0, length(fwidth(rp)) * 1000.0);
  // lather sits proud of the coat. One bump, outside any branch: screen
  // derivatives taken where neighbouring pixels branch apart are undefined,
  // and some drivers then return noise.
  float lh = 0.0;
  // (bubbles fade out once they are smaller than a pixel, where they alias)
  if (lather > 0.01) lh = lather * 0.0015 * fbm(rp * 300.0) * (1.0 - smoothstep(0.6, 2.0, length(fwidth(rp)) * 1000.0));
  normal = bumpNormal(normal, h * fadeV + lh);
}
`;

// Fragment shader, the material's values (after three's
// <lights_physical_fragment>, which fills in `material`): the highlights of
// clean, dry hair are taken off where they do not belong. The sheen stays on
// the coat and, weaker, on the points, dims in occluded folds and under
// sweat, and goes under dirt. Sweat and moist skin reflect more at grazing
// angles (specularF90 toward 1: all the way under full sweat, 0.6 of the way
// on moist skin). The anisotropy fades where the hair does not lie one way
// (flowCoh), under sweat and under dirt. alphaT is three's own formula once
// more: three worked it out from the anisotropy before this change.
const LIGHTS_MAIN = /* glsl */ `
#ifdef USE_SHEEN
material.sheenColor *= clamp(vMats.x + vMats.w * 0.6, 0.0, 1.0) * (0.6 + 0.4 * ao) * (1.0 - 0.7 * sweat) * (1.0 - clamp(dirt, 0.0, 1.0));
#endif
material.specularF90 = mix(material.specularF90, 1.0, max(sweat, 0.6 * moist));
#ifdef USE_ANISOTROPY
material.anisotropy *= flowCoh * (1.0 - 0.5 * sweat) * (1.0 - clamp(dirt, 0.0, 1.0));
material.alphaT = mix(pow2(material.roughness), 1.0, pow2(material.anisotropy));
#endif
`;

// Direct light (after three's <lights_physical_pars_fragment>, which defines
// RE_Direct: the #define at the end gives three's light loop this function in
// its place): three's physical model, plus
//  * hair lobes (Kajiya-Kay with Marschner's shifts, as in Hair.js) on the flow
//    tangent lifted about 15 degrees off the skin, so the coat looks different
//    with and against the lay: R shifted toward the root (white, sharp), TRT
//    the other way (broader, tinted by the coat). The GGX lobe is lowered on
//    hair, by 45 %, to keep about the same energy. R has exponent 16 and
//    weight 0.03, TRT exponent 6 and weight 0.035. The exponents are low
//    because the hairs of a short coat lie within about 15 degrees of the
//    flow: at 50 a white spot showed where the flow turns on the point of the
//    shoulder (docs/research/look.md, item 4).
//  * light lost in the gaps between strands, more when the light grazes, and
//    85 % of the light lost inside the mouth slit (gCav)
//  * wrapped diffuse on bare skin, wider in red: light scattered under thin
//    skin round the terminator (Penner-style, by curvature). The wrap is 0.15
//    to 0.45 with the baked curvature (gWrap), in full for red, 0.45 of it for
//    green and 0.3 for blue (docs/research/look.md, item 8).
// The cap of 1e3 on the direct specular keeps the page's half-float target
// from overflowing.
const COAT_LIGHT = /* glsl */ `
void RE_Direct_Coat(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal,
                    const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal,
                    const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  vec3 N = geometryNormal, L = directLight.direction, V = geometryViewDir;
  float NL = dot(N, L);
  IncidentLight dl = directLight;
  dl.color *= mix(1.0, gGapOcc, 1.0 - 0.6 * saturate(NL)) * (1.0 - 0.85 * gCav);
  PhysicalMaterial m = material;
  m.specularColorBlended *= 1.0 - 0.45 * gHair;
  RE_Direct_Physical(dl, geometryPosition, N, V, geometryClearcoatNormal, m, reflectedLight);
  if (gSkin > 0.001) {
    vec3 w = gWrap * vec3(1.0, 0.45, 0.3);
    vec3 wrapped = saturate((NL + w) / (1.0 + w));
    float edge = 1.0 - smoothstep(0.0, 0.5, NL);  // only round the terminator
    reflectedLight.directDiffuse += gSkin * edge * max(wrapped - saturate(NL), 0.0) * dl.color * BRDF_Lambert(material.diffuseContribution);
  }
  if (gHair > 0.001) {
    vec3 Th = normalize(gHairT + N * 0.27);
    vec3 Nh = normalize(N - Th * dot(N, Th));
    vec3 H = normalize(L + V);
    float h1 = dot(normalize(Th - Nh * 0.1), H);
    float h2 = dot(normalize(Th + Nh * 0.15), H);
    // broad lobes: the hairs of a short coat lie within about 15 degrees of the flow
    float r = pow(max(0.0, 1.0 - h1 * h1), 16.0);
    float trt = pow(max(0.0, 1.0 - h2 * h2), 6.0);
    float lit = smoothstep(-0.05, 0.3, NL) * (0.5 + 0.5 * saturate(NL));
    vec3 spec = 0.03 * r + 0.035 * trt * min(material.diffuseColor * 2.5, vec3(1.0));
    reflectedLight.directSpecular += gHair * gStrand * lit * spec * dl.color;
  }
  // a half-float target overflows to Inf past 65504 and bloom would spread it
  reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(1e3));
}
#undef RE_Direct
#define RE_Direct RE_Direct_Coat
`;

// Fragment shader, the ambient light (in place of three's <aomap_fragment>,
// which does nothing without an occlusion texture): the baked occlusion and
// the strands' own (hairOcc) dim the indirect light, and the inside of the
// mouth slit loses three quarters of what is left. The diffuse part, the
// clearcoat and the sheen take the factor once, the specular part its square.
// Sweat then raises the indirect specular, by up to 2.5 times at full sweat.
const AO_MAIN = /* glsl */ `
{
  float ambientOcclusion = ao * hairOcc * (1.0 - 0.75 * gCav);
  reflectedLight.indirectDiffuse *= ambientOcclusion;
  #if defined( USE_CLEARCOAT )
  clearcoatSpecularIndirect *= ambientOcclusion;
  #endif
  #if defined( USE_SHEEN )
  sheenSpecularIndirect *= ambientOcclusion;
  #endif
  reflectedLight.indirectSpecular *= ambientOcclusion * ambientOcclusion;
  // sweat adds a wet sheen, mostly visible in reflections
  reflectedLight.indirectSpecular *= 1.0 + 1.5 * sweat;
}
`;

// Three's own chunks, changed so that the coat's program hands the fragment
// shader no more than 8 rows of varyings (a row holds four numbers). WebGL 2
// promises 15 rows, but Firefox reports 8 when it resists fingerprinting, as
// LibreWolf, Mullvad Browser and Tor Browser always do, and refuses to link a
// program that needs more. As three writes it the coat needs 12
// (docs/research/far-field.md, "The varying rows of each program", has the
// rule and the count). Occlusion and curvature in the w of vRest and vRestN
// make it 11, and each chunk below saves one more: a varying the fragment
// shader does not read takes no row, even though the vertex shader still
// writes it. Each change replaces words of three r187. Should three reword a
// chunk, the replacement does nothing and the program needs more rows again:
// the smoke test counts them under a limit of 8 (tests/smoke.mjs, the
// smallest limits) and fails.
//
// The declarations of the shadows. The sun's shadow matrix comes in as a
// uniform in the place of the varying that carried the shadow coordinate
// (LIGHTS_BEGIN works the coordinate out). The soft shadow turns its five
// samples by a random angle per pixel, which three seeds with gl_FragCoord,
// and reading gl_FragCoord costs a row. The seed here is the direction from
// the eye to the fragment (x and y of the view position over its depth),
// which is as fixed to the pixel, and three's rand in the place of its
// interleaved gradient noise: that noise is made for whole pixel numbers and
// falls into stripes on some other steps, and rand does not. The shadow's edge
// keeps its grain, with other dots (docs/research/far-field.md has the
// measurement).
const SHADOW_PARS = THREE.ShaderChunk.shadowmap_pars_fragment
  .replace('varying vec4 vDirectionalShadowCoord', 'uniform mat4 directionalShadowMatrix')
  .replaceAll('interleavedGradientNoise( gl_FragCoord.xy )', 'rand( vViewPosition.xy / vViewPosition.z )');

// The start of the normal. three hands the bitangent over as a varying: the
// cross product of the normal and the tangent at each vertex, turned by the
// sign of the tangent's w, which here is the flow's coherence and always
// positive (bake.js). The fragment takes that cross product itself instead,
// as NORMAL_MAIN already does for the strands. The anisotropic highlight
// takes its direction from it.
const NORMAL_BEGIN = THREE.ShaderChunk.normal_fragment_begin.replaceAll(
  'normalize( vBitangent )',
  'normalize( cross( normal, vTangent ) )',
);

// The sun's light. The shadow coordinate is worked out per fragment, as
// three's vertex shader does it per vertex: the world position (the camera's
// position less the view position turned back into world space), moved along
// the world normal by the shadow's normal bias, times the shadow matrix. The
// two differ by rounding, far below the bias (2.5 cm, World.js).
const LIGHTS_BEGIN = THREE.ShaderChunk.lights_fragment_begin.replace(
  'vDirectionalShadowCoord[ i ]',
  'directionalShadowMatrix[ i ] * vec4( cameraPosition - vViewPosition * mat3( viewMatrix ) + inverseTransformDirection( nonPerturbedNormal, viewMatrix ) * directionalLightShadow.shadowNormalBias, 1 )',
);
