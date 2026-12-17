// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Open-range environment: physical sky + sun, IBL, fog, procedural ground,
// instanced wind-blown grass that follows the horse, distant hills and dust.

import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

// Sun elevation in degrees for a time of day (0 = sunrise, 0.5 = noon, 1 = sunset).
const sunElevation = (t) => Math.sin(Math.PI * t) * 58 + 2;
// The sun's strength in the three.js Sky (Sky.js sunIntensity: EE 1000, cutoff
// π/1.95, steepness 1.5) for the cosine of the sun's zenith angle.
const skySunE = (cosZenith) => 1000 * Math.max(0, 1 - Math.exp(-(Math.PI / 1.95 - Math.acos(cosZenith)) / 1.5));
// The default low sun (t 0.045) is the reference: there the sky and the exposure
// were tuned by eye, so its look stays as it was.
// How far the exposure follows the light (1 = fully, 0 = fixed exposure). At 0.4
// the ground at noon is about 10 % brighter on screen than at the default time:
// 0.8 made noon darker than dawn, 0 kept it near the tone curve's shoulder.
const METER_SLOPE = 0.4;
const SKY_E0 = skySunE(Math.sin(THREE.MathUtils.degToRad(sunElevation(0.045))));
// Adds a gain to a Sky's output. The Sky's radiance grows about as sunE^1.5 with the
// sun's height, much faster than the light on the ground: at noon it was more than
// five times the sunlit grass, where a clear sky is about one to two times.
function addSkyGain(sky) {
  const m = sky.material;
  m.uniforms.skyGain = { value: 1 };
  const fs = m.fragmentShader
    .replace('void main() {', 'uniform float skyGain;\nvoid main() {')
    .replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( texColor * skyGain, 1.0 );');
  if (!fs.includes('texColor * skyGain')) console.warn('Sky shader changed: no sky gain');
  m.fragmentShader = fs;
}

const GROUND_FN = /* glsl */ `
float wHash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float wNoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(wHash(i), wHash(i+vec2(1,0)), f.x), mix(wHash(i+vec2(0,1)), wHash(i+vec2(1,1)), f.x), f.y); }
float wFbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<5;i++){ s+=a*wNoise(p); p*=2.07; a*=0.5; } return s; }
// three octaves, scaled to the same mean as wFbm: cheaper, for the grass patches
float wFbm3(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<3;i++){ s+=a*wNoise(p); p*=2.07; a*=0.5; } return s * 1.107; }
// brighter where the view is straight down-sun (the shadow-hiding hotspot)
float wHot(vec3 v, vec3 l){ float cg = dot(v, l); return 1.0 + 0.3 / (1.0 + sqrt(max(1.0 - cg, 0.0) / max(1.0 + cg, 1e-4)) / 0.06); }
`;

// Grass and far combs grow out of the ground and sink into it instead of popping
// (docs/research/grass-popping.md). Each one gets its own distance for every thinning
// test: isst() inverts smoothstep(0, 1, x), so a random r gives the distance at which a
// smoothstep ramp would reach it, and the field thins along the same curve as a hard cut.
// fadeAt() is the share of the height left at camera distance dcam for a cut at d: it
// falls linearly over uFade metres centred on d (3 m: 7 frames at 30 fps at a gallop).
const FADE_FN = /* glsl */ `
uniform float uFade;
float isst(float y){ return 0.5 - sin(asin(1.0 - 2.0 * clamp(y, 0.0, 1.0)) / 3.0); }
float fadeAt(float d, float dcam){ return clamp((d - dcam) / uFade + 0.5, 0.0, 1.0); }
`;

// Lighting for thin grass blades (replaces Lambert's direct term): diffuse on
// the lit side, light through the blade from behind, a bright forward glow
// when looking toward the sun, and a faint waxy sheen. directLight.color
// already carries the shadow.
const GRASS_LIGHT = /* glsl */ `
varying vec3 vViewPosition;
struct LambertMaterial { vec3 diffuseColor; float specularStrength; };
float gAO = 1.0; // sky light the horse leaves (contactAO)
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
  float sun = vGUp.y * wHot(geometryViewDir, directLight.direction);
  reflectedLight.directDiffuse += sun * directLight.color * (BRDF_Lambert(lit + through * (back + fwd) * thinTip) + sheen);
}
void RE_IndirectDiffuse_Lambert(const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  // less of the sky reaches the base of the clump
  reflectedLight.indirectDiffuse += gAO * irradiance * BRDF_Lambert(material.diffuseColor) * mix(0.5, 1.0, smoothstep(0.0, 0.6, vGH));
}
#define RE_Direct RE_Direct_Lambert
#define RE_IndirectDiffuse RE_IndirectDiffuse_Lambert
`;

// Lighting for the ground, which stands for a tangle of straw and grass rather
// than flat earth: its blades face every way, so a low sun still lights it and
// a high sun lights it a little less than bare ground.
const CANOPY_LIGHT = /* glsl */ `
varying vec3 vViewPosition;
struct LambertMaterial { vec3 diffuseColor; float specularStrength; };
float gCover; // share of the view taken by grass rather than the soil and thatch under it
float gFar = 0.0; // 1 where the surface stands for a whole canopy seen from afar (far ground, hills)
float gCloud = 1.0; // sunlight left under the cloud shadows
float gGlow = 1.0; // scales the glow toward the sun (more where the grass stands thin against the sky)
float gAO = 1.0; // sky light the horse leaves (contactAO; near ground only)
void RE_Direct_Lambert(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  vec3 c = material.diffuseColor;
  float irr = 0.3 + 0.5 * saturate(dot(geometryNormal, directLight.direction));
  // looking toward the sun, the grass glows with the light coming through it (as the blades do)
  float fwd = pow(saturate(dot(-geometryViewDir, directLight.direction)), 5.0) * 1.6;
  // a canopy is brighter seen edge-on than from above (the "bowl" of grassland
  // reflectance models): 1 at the angle the blades end, 0.82 on a slope facing
  // the viewer, 1.1 at the horizon
  float bowl = mix(1.0, pow(saturate(dot(geometryNormal, geometryViewDir)) + 0.1, -0.22) * 0.668, gFar);
  vec3 e = irr * c * bowl + (c * c * 2.2 + c * 0.25) * fwd * 0.8 * gCover * gGlow;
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
    vec3 vd = normalize(vWPos - cameraPosition);
    float toSun = saturate(dot(normalize(vec3(vd.x, 0.0, vd.z)), normalize(vec3(uSunDirW.x, 0.0, uSunDirW.z))));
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

// The hills' colour at hill-local point hp (world point wpos, fold as aFold).
// brush: how much of the point is dark brush. Needs GROUND_FN, uTime, uWind.
const HILL_COLOR = /* glsl */ `
vec3 hillColor(vec2 hp, vec3 wpos, float fold, out float brush) {
  float n = wFbm(hp * 0.01);
  float sp = wFbm3(hp * 0.03 + 11.0);
  // the plain's canopy colours, with stands of bronze bluestem
  vec3 c = mix(vec3(0.4, 0.3, 0.13), vec3(0.56, 0.43, 0.2), smoothstep(0.3, 0.7, n));
  c = mix(c, vec3(0.42, 0.22, 0.11), smoothstep(0.58, 0.72, sp) * 0.45);
  // draws: denser, greener grass and brush; crests: short, pale grass
  float draw = smoothstep(0.1, 0.7, fold + 0.4 * (sp - 0.5));
  c = mix(c, vec3(0.13, 0.14, 0.05), draw * 0.7);
  // dark clumps of brush, thickest in the draws, which give the slopes their scale
  brush = smoothstep(0.62, 0.78, wNoise(hp * 0.07 + 5.0)) * (0.25 + 0.75 * draw);
  c = mix(c, vec3(0.07, 0.08, 0.03), brush * 0.8);
  c = mix(c, vec3(0.62, 0.52, 0.32), smoothstep(0.3, 0.9, -fold) * 0.25);
  // the far plain's wind waves, lighter where the grass leans away from the viewer
  vec2 sw2 = vec2(dot(wpos.xz, uWind), dot(wpos.xz, vec2(-uWind.y, uWind.x)));
  float g2 = smoothstep(0.4, 0.8, wNoise(sw2 * vec2(0.025, 0.007) - vec2(uTime * 0.15, 0.0)));
  float lean = dot(uWind, normalize(wpos.xz - cameraPosition.xz));
  return c * (1.0 + g2 * (0.02 + 0.06 * lean));
}
`;

export class World {
  constructor(renderer, scene, { grass = 76000, nearShare = 0.45, nearTile = 9, farTile = 22, shadowSize = 4096 } = {}) {
    this.opts = { grass, nearShare, nearTile, farTile, shadowSize };
    this.renderer = renderer;
    this.scene = scene;
    this.center = new THREE.Vector3();
    this.fwd = new THREE.Vector3();
    this.time = 0;

    // ---- sky & sun ----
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

    this.sun = new THREE.DirectionalLight('#ffd9a8', 3.2);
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

    // contact occlusion (OCC_FN): no occluders until Horse.occluders() fills them
    this.occUniforms = {
      uOccS: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
      uOccL: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
    };

    this.buildGround();
    this.buildGrass();
    this.buildFarGrass();
    this.buildHills();
    this.buildDust();
    this.setTimeOfDay(0.045);
  }

  // t: 0 = sunrise, 0.5 = noon, 1 = sunset
  setTimeOfDay(t) {
    this.tod = t;
    const elev = sunElevation(t); // degrees
    const az = 70 + t * 100; // low sun ahead of the default heading: raking light on the flanks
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
    // Sky and ambient follow the sun's strength more gently (sky radiance then grows
    // as sunE^0.5); the haze and fog colours, which stand for the sky near the
    // horizon, scale with it, so the hills still fade into the sky at noon.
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
    // Incident-light meter, as a photographer meters daylight: exposure falls as
    // the light rises, but not all the way, so noon still reads brighter than dawn.
    this.meter = Math.pow(this.light, -METER_SLOPE);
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
          // the thatch and soil only show near the camera: far away the canopy covers them
          if (far < 1.0) {
            float n2 = wFbm(wp * 0.9);
            float n3 = wNoise(wp * 9.0);
            // thatch lies along the wind in streaks
            float streak = wNoise(sw * vec2(3.0, 16.0));
            vec3 thatch = mix(vec3(0.38, 0.28, 0.12), vec3(0.54, 0.41, 0.19), n2) * (0.75 + 0.4 * streak);
            vec3 dirt = mix(vec3(0.27, 0.2, 0.12), vec3(0.36, 0.27, 0.16), n2);
            // a prairie floor is mostly thatch: bare soil only in the thinnest patches
            c = mix(dirt, thatch, smoothstep(-0.15, 0.25, dens + 0.3 * (n2 - 0.5)));
            c = mix(c, vec3(0.12, 0.15, 0.05), smoothstep(0.5, 0.75, patchN) * 0.45);
            c *= 0.88 + 0.24 * n3;
            // close up, loose straws lying along the wind (faded out before they would shimmer)
            float straw = wNoise(sw * vec2(14.0, 90.0));
            c *= mix(1.0, 0.78 + 0.44 * straw, 1.0 - smoothstep(3.0, 10.0, camD));
          }
          // seen from afar the ground is the tops of the grass: golden, in big patches
          float big = wFbm(wp * 0.012 + 7.0);
          vec3 canopy = mix(vec3(0.4, 0.3, 0.13), vec3(0.56, 0.43, 0.2), smoothstep(0.3, 0.7, big)) * mix(0.72, 1.0, dens);
          canopy = mix(canopy, vec3(0.19, 0.22, 0.07), smoothstep(0.55, 0.8, patchN) * 0.5);
          // how much of the soil shows between the blades: less at grazing angles (Beer-Lambert gap fraction)
          float gap = exp(-1.1 * dens / max(normalize(cameraPosition - vWPos).y, 0.03));
          gCover = max(1.0 - gap, far);
          c = mix(c, canopy, gCover);
          // past the blades, clumps and stands of 1-9 m keep the texture going;
          // each size fades out before it gets smaller than a few pixels, so it never shimmers
          vec2 fw = fwidth(wp);
          float fp = max(fw.x, fw.y);
          float cl = (wNoise(wp * 0.8 + 3.1) - 0.5) * (1.0 - smoothstep(0.12, 0.35, fp * 0.8))
                   + (wNoise(wp * 0.33 + 9.7) - 0.5) * (1.0 - smoothstep(0.12, 0.35, fp * 0.33)) * 0.8
                   + (wNoise(wp * 0.11 + 1.3) - 0.5) * (1.0 - smoothstep(0.12, 0.35, fp * 0.11)) * 0.6;
          c *= 1.0 + 0.5 * cl * smoothstep(3.0, 16.0, camD);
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

  // Prairie grass: instanced blades in clumps (bunchgrass), wrapped around the
  // camera. Two tiles, both a little ahead of it: a small dense one for the
  // foreground and a wide sparse one out to the edge, where the combs and then
  // the ground take over in the same colours.
  // Blades are curved and two-sided, with rounded normals, light that passes
  // through them, gusting wind and a few seed heads and flowers.
  buildGrass() {
    const COUNT = this.opts.grass;
    // Both tiles sit ahead of the camera by three quarters of their half-size, so most of
    // each is in view: the outer one (22 m) reaches about 38 m forward and 22 m to the
    // sides, which holds the blades' ragged end at 24-31 m from the camera (EDGE) across
    // the 63-degree view. Blades outside the view skip the vertex shader early.
    const R = this.opts.farTile; // outer tile half-size
    const EDGE = R * 1.45; // scale of the blades' reach from the camera
    const RI = this.opts.nearTile; // inner, denser tile
    const INNER = Math.floor(COUNT * this.opts.nearShare);
    // blade: rows of two vertices at t = 0, .35, .65, .85 and a tip at t = 1
    // (x across the blade -0.5..0.5, y = t); the rows near the top shape seed heads
    const ROWS = [0, 0.35, 0.65, 0.85];
    const vtx = [];
    const idx = [];
    for (const t of ROWS) vtx.push(-0.5, t, 0, 0.5, t, 0);
    vtx.push(0, 1, 0);
    for (let i = 0; i < ROWS.length - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 2);
    idx.push(ROWS.length * 2 - 2, ROWS.length * 2 - 1, ROWS.length * 2);

    // aOff: x, z, facing angle, height scale (negative: inner tile)
    // aMeta: lean x, lean z, kind + random (0 blade, 1 seed stem, 2 flower), clump random
    const off = new Float32Array(COUNT * 4);
    const meta = new Float32Array(COUNT * 4);
    const r = mulberry(11);
    let i = 0;
    while (i < COUNT) {
      const inner = i < INNER;
      const tile = inner ? RI : R;
      const cx = (r() * 2 - 1) * tile;
      const cz = (r() * 2 - 1) * tile;
      const flower = r() < 0.02;
      // near the camera, tight bunches of 4-12; further out, looser groups of 2-6 spread
      // over a stride, so the blades cover the ground evenly instead of standing in tufts
      const n = flower ? 1 + Math.floor(r() * 3) : inner ? 4 + Math.floor(r() * 9) : 2 + Math.floor(r() * 5);
      const spread = flower ? 0.06 : inner ? 0.05 + r() * 0.15 : 0.15 + r() * 0.3;
      const hClump = flower ? 0.55 + r() * 0.3 : 0.6 + r() * 0.7;
      const cr = flower ? Math.floor(r() * 3) / 3 + 0.01 : r(); // flowers: colour in thirds
      const seeding = r() < 0.45 ? 0.22 : 0.03; // share of stems gone to seed in this clump
      for (let k = 0; k < n && i < COUNT && i < INNER === inner; k++, i++) {
        const a = r() * Math.PI * 2;
        const d = Math.sqrt(r()) * spread;
        // blades fan out from the clump centre: outer ones lean further
        const la = a + (r() - 0.5) * 0.9;
        const lean = 0.06 + (0.2 + 0.45 * r()) * (d / spread);
        const kind = flower ? 2 : r() < seeding ? 1 : 0;
        off[i * 4] = cx + Math.cos(a) * d;
        off[i * 4 + 1] = cz + Math.sin(a) * d;
        off[i * 4 + 2] = la - Math.PI / 2 + (r() - 0.5) * 0.6; // flat face toward the lean
        off[i * 4 + 3] = hClump * (0.75 + r() * 0.5) * (kind === 1 ? 1.45 : 1) * (inner ? -1 : 1);
        meta[i * 4] = Math.cos(la) * lean * (kind ? 0.35 : 1);
        meta[i * 4 + 1] = Math.sin(la) * lean * (kind ? 0.35 : 1);
        meta[i * 4 + 2] = kind + r() * 0.98;
        meta[i * 4 + 3] = cr;
      }
    }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setIndex(idx);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vtx, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(vtx.length), 3));
    geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4));
    geo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(meta, 4));
    geo.instanceCount = COUNT;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    // alpha to coverage (the scene target has 4 samples): a blade narrower than a pixel
    // is drawn one pixel wide and covers only part of it, so far blades do not crawl
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide, alphaToCoverage: true });
    this.grassUniforms = {
      ...this.fieldUniforms,
      uCenter: { value: new THREE.Vector3() },
      uCenterI: { value: new THREE.Vector3() },
      uCenterC: { value: new THREE.Vector3() },
      uR: { value: R },
      uRI: { value: RI },
      uEdge: { value: EDGE },
      uHorse: { value: new THREE.Vector3() },
      uPx: { value: 1e-3 }, // width of a pixel per metre of distance, set each frame
      uFade: { value: 3 }, // metres over which a blade or comb grows in or sinks (FADE_FN)
    };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.grassUniforms, this.hazeUniforms, this.occUniforms);
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec4 aOff;
          attribute vec4 aMeta;
          uniform float uTime, uR, uRI, uEdge;
          uniform vec3 uCenter, uCenterI, uHorse;
          uniform vec2 uWind;
          uniform float uSunSin, uPx;
          varying float vGH, vCov;
          varying vec4 vGInfo;
          varying vec3 vGUp, vGFace, vGRound;
          varying vec3 vWPos;
          ${GROUND_FN}
          ${FADE_FN}`
        )
        // the whole blade is built here, before the normal is needed
        .replace(
          '#include <beginnormal_vertex>',
          `float tileR = aOff.w < 0.0 ? uRI : uR;
          vec2 tileC = aOff.w < 0.0 ? uCenterI.xz : uCenter.xz;
          vec2 rel = mod(aOff.xy - tileC + tileR, 2.0 * tileR) - tileR;
          vec2 wpos = tileC + rel;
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
          // all fades go by the distance from the camera, so the grass is densest in the
          // foreground wherever the camera is: the inner tile thins out over 0.7-1.5 of its
          // half-size, all blades by half from 9 to 24 m; fewer but wider blades far away.
          // Blades also thin out before their tile's wrap edge (behind the camera or far to the
          // side), so none pops when the tiles move with the camera. Each blade has its own
          // distance for each test (FADE_FN) and sinks into the ground over uFade metres there;
          // s is the share of its height that is left.
          float dcam = length(wpos - cameraPosition.xz);
          float hsh = wHash(aOff.xy * 1.37);
          float hf = 0.5 * uFade; // no fade starts before its ramp does
          // the wrap fade stays inside the old band, 0.86-0.98 of the half-size, so blades
          // beside the camera keep their height
          float s = clamp((0.92 + 0.06 * isst(hsh) - max(abs(rel.x), abs(rel.y)) / tileR) / 0.06, 0.0, 1.0);
          if (aOff.w < 0.0) s = min(s, fadeAt(uRI * 0.7 + max(uRI * 0.8 * isst(hsh), hf), dcam));
          if (hsh < 0.55) s = min(s, fadeAt(9.0 + max(15.0 * isst(hsh / 0.55), hf), dcam));
          // the outer tile ends raggedly: its edge wanders between 0.75 and 0.97 of uEdge (fixed
          // to the ground, so it does not swim), and toward it whole clumps sink rather than shrink
          float er = uEdge * (0.97 - 0.22 * wNoise(wpos * 0.09));
          float edge = aOff.w > 0.0 ? 1.0 - smoothstep(er - 0.25 * uEdge, er, dcam) : 1.0;
          if (aOff.w > 0.0) s = min(s, fadeAt(er - 0.25 * uEdge + max(0.25 * uEdge * isst(1.0 - fract(aMeta.w * 61.7)), hf), dcam));
          // a blade that is not drawn skips the rest (its triangles collapse off screen);
          // flowers only in a few patches (fixed to the ground, so that test stays hard)
          if (s <= 0.0 || kind > 1.5 && wNoise(wpos * 0.15) < 0.55) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
          // patches: bare ground where the noise is low, taller grass where it is high
          float patchN = wFbm3(wpos * 0.08);
          float dens = smoothstep(0.15, 0.5, patchN);
          float h = 0.45 * abs(aOff.w) * (0.5 + 0.5 * dens) * (0.75 + 0.5 * wNoise(wpos * 0.35));
          if (kind > 1.5) h = 0.42 * abs(aOff.w) * (0.8 + 0.4 * dens);
          if (dens < 0.02 && kind < 1.5 && rb < 0.6) h = 0.0;
          h *= mix(0.6, 1.0, edge) * s;
          // width profile: blades taper to a point; seed stems are thin with a spindle head; flowers a round head
          float w = 0.024 * (0.75 + 0.5 * rb) * (1.0 - pow(t, 1.4) * 0.9);
          if (kind > 0.5) w = t > 0.8 ? (kind > 1.5 ? 0.034 : 0.022) : (t > 0.6 ? 0.007 : 0.005);
          // fewer but wider blades far away, and wider still where the field thins at its edge
          w *= (1.0 + smoothstep(6.0, 22.0, dcam) * 1.2) * mix(1.6, 1.0, edge);
          // at least one pixel wide; the share of the pixel the blade really covers goes to alpha
          float wMin = uPx * dcam;
          vCov = min(w / max(wMin, 1e-5), 1.0);
          w = max(w, wMin);
          // wind: slow gusts roll across the field, each blade flutters a little
          float gust = smoothstep(0.3, 0.85, wNoise(wpos * 0.07 - uWind * uTime * 0.45));
          float flut = sin(uTime * (2.2 + rb * 1.6) + rb * 6.2832 + dot(wpos, uWind) * 0.9);
          vec2 bend = aMeta.xy + uWind * (0.1 + 0.4 * gust + 0.07 * flut) + vec2(-uWind.y, uWind.x) * flut * 0.07;
          // the horse pushes grass aside
          vec2 dh = wpos - uHorse.xz;
          bend += normalize(dh + 1e-4) * smoothstep(1.2, 0.25, length(dh)) * 0.9;
          float bl = length(bend);
          if (bl > 1.1) bend *= 1.1 / bl;
          // curved blade: offset grows with t^2, height drops to keep the length
          float ca = cos(aOff.z), sa = sin(aOff.z);
          vec2 across = vec2(ca, sa);
          vec2 face = vec2(-sa, ca);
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
          // x: far away, light the grass like the ground under it;
          // y: sunlight left at this height after passing through the grass above (Beer-Lambert)
          vGUp = vec3(0.25 + 0.6 * smoothstep(4.0, 26.0, dcam), exp(-0.35 * dens * (1.0 - t) / max(uSunSin, 0.1)), patchN);`
        )
        .replace('#include <begin_vertex>', 'vec3 transformed = gp;');
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying float vGH, vCov;
          varying vec4 vGInfo;
          varying vec3 vGUp, vGFace, vGRound;
          varying vec3 vWPos;
          ${HAZE_PARS}
          ${GROUND_FN}
          ${OCC_FN}`
        )
        .replace('#include <lights_lambert_pars_fragment>', GRASS_LIGHT)
        .replace('#include <fog_fragment>', HAZE_FRAGMENT)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float t = vGH;
          float kind = vGInfo.x, rb = vGInfo.y, cr = vGInfo.z;
          // cured prairie: straw to pale gold at the tips, olive-green low down in moist patches
          vec3 tip = mix(vec3(0.6, 0.45, 0.2), vec3(0.74, 0.6, 0.34), cr);
          vec3 mid = mix(vec3(0.4, 0.29, 0.12), vec3(0.5, 0.38, 0.18), rb);
          vec3 low = mix(vec3(0.16, 0.15, 0.06), vec3(0.24, 0.2, 0.08), cr);
          // about one clump in eight is bronze, like bluestem
          float bs = step(0.88, fract(cr * 7.31));
          tip = mix(tip, vec3(0.36, 0.15, 0.07), 0.35 * bs);
          mid = mix(mid, vec3(0.26, 0.07, 0.03), 0.3 * bs);
          vec3 col = mix(low, mix(mid, tip, smoothstep(0.35, 1.0, t)), smoothstep(0.0, 0.4, t));
          float green = smoothstep(0.5, 0.75, vGUp.z) * (0.4 + 0.6 * cr) * (1.0 - 0.75 * t);
          col = mix(col, vec3(0.13, 0.18, 0.04) * (0.8 + 0.4 * rb), green * 0.8);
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
          diffuseColor.rgb = col;
          diffuseColor.a = max(vCov, 0.25);
          gAO = contactAO(vWPos);`
        )
        .replace(
          '#include <normal_fragment_begin>',
          `#include <normal_fragment_begin>
          normal = normalize(vGFace * faceDirection + vGRound);
          normal = normalize(mix(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), vGUp.x));`
        );
    };
    this.grass = new THREE.Mesh(geo, mat);
    this.grass.frustumCulled = false;
    this.grass.receiveShadow = true;
    this.grass.castShadow = false;
    this.scene.add(this.grass);
  }

  // Past the blades: grass clumps as camera-facing "combs" (a low body with five
  // spikes), from where the blades drop out to a ragged edge at about 43-56 m. Seen
  // at a grazing angle, they give that band the upright, broken texture of grass,
  // which the flat ground cannot. They share the blades' tile wrap, ragged edge,
  // patches, wind and light, and take the colours of the ground's canopy, so they
  // melt into it where they end.
  buildFarGrass() {
    const COUNT = Math.round(this.opts.grass * 0.15);
    const RC = 36; // tile half-size, ahead of the camera like the blade tiles
    const REACH = 58; // scale of the clumps' reach from the camera (43-56 m)
    // a fan: narrow at the base, splayed at the tips, so no clump shows a long flat bottom edge.
    // x across, y = height share; z: -1 base corner, -2 notch, 0..4 spike tip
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
          // the blades' ragged edge (as in their shader): the clumps take over as the blades sink
          float er = uEdge * (0.97 - 0.22 * wNoise(wpos * 0.09));
          float s = clamp((dcam - (er - 0.25 * uEdge + max(0.25 * uEdge * isst(rr), hf))) / uFade + 0.5, 0.0, 1.0);
          // and end raggedly themselves, where the ground's clump texture carries on, and before
          // their tile's wrap edge (that fade inside its old band, 0.88-0.98 of the half-size)
          float eo = uReach * (0.96 - 0.22 * wNoise(wpos * 0.05 + 3.7));
          float cheb = max(abs(rel.x), abs(rel.y));
          s = min(s, fadeAt(eo - 12.0 + min(12.0 * isst(1.0 - rr), 12.0 - hf), dcam));
          s = min(s, clamp(((0.93 + 0.05 * isst(rr)) * uRC - cheb) / (0.05 * uRC), 0.0, 1.0));
          float outer = (1.0 - smoothstep(eo - 12.0, eo, dcam)) * (1.0 - smoothstep(0.88, 0.98, cheb / uRC));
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
          float big = wFbm(wpos * 0.012 + 7.0);
          vec3 canopy = mix(vec3(0.4, 0.3, 0.13), vec3(0.56, 0.43, 0.2), smoothstep(0.3, 0.7, big)) * mix(0.72, 1.0, dens);
          canopy = mix(canopy, vec3(0.19, 0.22, 0.07), smoothstep(0.55, 0.8, patchN) * 0.5);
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

  // Hills around the plain, following the camera focus. They are lit and
  // coloured like the plain's canopy: denser, greener grass and brush in the
  // draws, short pale grass on the crests, stands of bronze bluestem, a
  // 10-40 m relief the mesh is too coarse to carry, and the same wind waves
  // and cloud shadows as the far plain.
  buildHills() {
    const geo = new THREE.RingGeometry(180, 1400, 160, 24);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const r = mulberry(5);
    const ph = [r() * 10, r() * 10, r() * 10];
    const hAt = (x, z) => {
      const d = Math.hypot(x, z);
      const a = Math.atan2(z, x);
      const rise = THREE.MathUtils.smoothstep(d, 180, 600);
      const h =
        rise * (40 + 70 * Math.max(0, Math.sin(a * 3 + ph[0])) + 35 * Math.sin(a * 7 + ph[1]) + 18 * Math.sin(a * 17 + ph[2])) *
        (0.6 + 0.4 * Math.sin(d * 0.006 + a * 2));
      return Math.max(0, h) - 1;
    };
    // aFold: how far the ground lies below the mean of its surroundings 30 m away
    // (> 0 in draws and hollows, < 0 on spurs and crests), in units of 2.5 m: mostly -0.9 to 0.6
    const fold = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), e = 30;
      pos.setY(i, hAt(x, z));
      fold[i] = ((hAt(x + e, z) + hAt(x - e, z) + hAt(x, z + e) + hAt(x, z - e)) / 4 - hAt(x, z)) / 2.5;
    }
    geo.setAttribute('aFold', new THREE.BufferAttribute(fold, 1));
    geo.computeVertexNormals();
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    const pars = 'uniform float uTime;\nuniform vec2 uWind;\nvarying vec3 vHP;\nvarying vec3 vWPos;\nvarying float vFold;\nvarying float vCloud;\n' + HAZE_PARS + GROUND_FN;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.fieldUniforms, this.hazeUniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aFold;\n' + pars + CLOUD_FN)
        .replace(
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
          vec3 c = hillColor(vHP.xz, vWPos, vFold, brush);
          gCover = 1.0;
          gFar = 1.0;
          gCloud = vCloud;
          diffuseColor.rgb = c;`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          // 10-40 m relief from one noise, with slopes from screen derivatives (bump mapping
          // without a map); metres throughout, so the 8 m amplitude is a real height
          float hb = wFbm3(vHP.xz * 0.035) * 8.0;
          vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
          float det = dot(sx, r1);
          // faded out where the slope is seen edge-on, where it would flicker along the skyline
          float bk = smoothstep(0.05, 0.3, dot(normal, normalize(vViewPosition)));
          normal = normalize(abs(det) * normal - sign(det) * bk * (dFdx(hb) * r1 + dFdy(hb) * r2));`
        )
        .replace('#include <fog_fragment>', HAZE_FRAGMENT);
    };
    this.hills = new THREE.Mesh(geo, mat);
    this.scene.add(this.hills);
    this.hills.add(this.buildHillFins(geo, pars));
  }

  // A grass fringe on the hill skylines, as fins (Lengyel et al. 2001, for fur):
  // a strip standing on every convex edge of the hill mesh, shown only where that
  // edge is on the skyline seen from the camera and folded away everywhere else.
  // Its top is ragged (short grass, bushes where the hills have brush) and it
  // glows when the sun is behind it.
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
    const index = [];
    for (const e of edges.values()) {
      // inner edges only, off the flat plain, and convex: a concave edge is never on the skyline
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
          out.aFold.push(fold.getX(i));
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
    for (const [k, arr] of Object.entries(out)) fg.setAttribute(k, new THREE.Float32BufferAttribute(arr, k === 'aFold' || k === 'aTop' ? 1 : 3));
    fg.setIndex(index);
    this.hillFinCount = index.length / 6;
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide, alphaToCoverage: true });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.fieldUniforms, this.hazeUniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aFold, aTop;\nattribute vec3 aN1, aN2, aMid, aDir;\nvarying float vT, vSil;\n' + pars + CLOUD_FN)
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
          vT = mix(-0.4, 5.5 * vSil, aTop);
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
          vec3 c = hillColor(vHP.xz, vWPos, vFold, brush);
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
        // lit as the slope under it (no flip on the far side, no bump: it is faded out on the skyline too)
        .replace('#include <normal_fragment_maps>', 'normal = normalize(vNormal);')
        .replace('#include <fog_fragment>', HAZE_FRAGMENT);
    };
    return new THREE.Mesh(fg, mat);
  }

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
    this.dustUniforms = { uSunColor: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uScale: { value: 1 } };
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
          float a = smoothstep(0.5, 0.0, d) * vLife * 0.22;
          gl_FragColor = vec4(mix(vec3(0.55,0.45,0.33), uSunColor, 0.35), a); }`,
    });
    this.dust = new THREE.Points(geo, mat);
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);
  }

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

  update(dt, focus, horsePos, camera) {
    this.time += dt;
    this.fieldUniforms.uTime.value = this.time;
    if (this.sky.material.uniforms.time) this.sky.material.uniforms.time.value = this.time;
    // the grass follows the camera, not the horse: zoomed out, the camera would
    // otherwise stand where the field thins out. The blade tiles and the combs' tile
    // sit three quarters of their half-size ahead of it, so most of each is in view;
    // looking straight down, on it.
    const g = this.grassUniforms;
    const fwd = camera.getWorldDirection(this.fwd);
    fwd.y = 0;
    const fl = fwd.length();
    fwd.multiplyScalar(fl > 1e-4 ? (0.75 * THREE.MathUtils.smoothstep(fl, 0.1, 0.5)) / fl : 0);
    const cx = camera.position.x, cz = camera.position.z;
    g.uCenter.value.set(cx, 0, cz).addScaledVector(fwd, g.uR.value);
    g.uCenterI.value.set(cx, 0, cz).addScaledVector(fwd, g.uRI.value);
    g.uCenterC.value.set(cx, 0, cz).addScaledVector(fwd, this.combR);
    this.grassUniforms.uHorse.value.copy(horsePos);
    this.grassUniforms.uPx.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / this.renderer.domElement.height;
    // keep big meshes centred on the action
    this.ground.position.set(Math.round(focus.x / 50) * 50, 0, Math.round(focus.z / 50) * 50);
    this.hills.position.set(focus.x, 0, focus.z);
    this.sky.position.copy(camera.position);
    // shadow frustum follows the horse
    this.sun.position.copy(horsePos).addScaledVector(this.sunDir, 30);
    this.sun.target.position.copy(horsePos);
    // dust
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
