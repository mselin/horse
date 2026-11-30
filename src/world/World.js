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

// Lighting for thin grass blades (replaces Lambert's direct term): diffuse on
// the lit side, light through the blade from behind, a bright forward glow
// when looking toward the sun, and a faint waxy sheen. directLight.color
// already carries the shadow.
const GRASS_LIGHT = /* glsl */ `
varying vec3 vViewPosition;
struct LambertMaterial { vec3 diffuseColor; float specularStrength; };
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
  reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert(material.diffuseColor) * mix(0.5, 1.0, smoothstep(0.0, 0.6, vGH));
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
void RE_Direct_Lambert(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  vec3 c = material.diffuseColor;
  float irr = 0.3 + 0.5 * saturate(dot(geometryNormal, directLight.direction));
  // looking toward the sun, the grass glows with the light coming through it (as the blades do)
  float fwd = pow(saturate(dot(-geometryViewDir, directLight.direction)), 5.0) * 1.6;
  vec3 e = irr * c + (c * c * 2.2 + c * 0.25) * fwd * 0.8 * gCover;
  reflectedLight.directDiffuse += wHot(geometryViewDir, directLight.direction) * directLight.color * BRDF_Lambert(e);
}
void RE_IndirectDiffuse_Lambert(const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert(material.diffuseColor);
}
#define RE_Direct RE_Direct_Lambert
#define RE_IndirectDiffuse RE_IndirectDiffuse_Lambert
`;

// Fog for the ground and hills: the haze colour depends on the view direction
// (bluish sky away from the sun, warm glow toward it). Needs vWPos.
const HAZE_PARS = /* glsl */ `
uniform vec3 uSunDirW, uHazeSky, uHazeSun;
#ifndef HAZE_K
#define HAZE_K 0.55
#endif
`;
const HAZE_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  {
    float fogF = 1.0 - exp(-vFogDepth * fogDensity * HAZE_K);
    vec3 vd = normalize(vWPos - cameraPosition);
    float toSun = saturate(dot(normalize(vec3(vd.x, 0.0, vd.z)), normalize(vec3(uSunDirW.x, 0.0, uSunDirW.z))));
    vec3 haze = mix(uHazeSky, uHazeSun, pow(toSun, 3.0));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, haze, fogF);
  }
#endif
`;

export class World {
  constructor(renderer, scene, { grass = 70000, shadowSize = 4096 } = {}) {
    this.opts = { grass, shadowSize };
    this.renderer = renderer;
    this.scene = scene;
    this.center = new THREE.Vector3();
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

    this.buildGround();
    this.buildGrass();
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
      Object.assign(sh.uniforms, this.fieldUniforms, this.hazeUniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nuniform float uTime;\nuniform vec2 uWind;\n' + HAZE_PARS + GROUND_FN)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          vec2 wp = vWPos.xz;
          // the same patch noise as the grass: bare where it is low, moist and greener where it is high
          float patchN = wFbm3(wp * 0.08);
          float dens = smoothstep(0.15, 0.5, patchN);
          float n2 = wFbm(wp * 0.9);
          float n3 = wNoise(wp * 9.0);
          float camD = length(wp - cameraPosition.xz);
          float far = smoothstep(6.0, 38.0, camD);
          // thatch lies along the wind in streaks
          vec2 sw = vec2(dot(wp, uWind), dot(wp, vec2(-uWind.y, uWind.x)));
          float streak = wNoise(sw * vec2(3.0, 16.0));
          vec3 thatch = mix(vec3(0.38, 0.28, 0.12), vec3(0.54, 0.41, 0.19), n2) * (0.75 + 0.4 * streak);
          vec3 dirt = mix(vec3(0.27, 0.2, 0.12), vec3(0.36, 0.27, 0.16), n2);
          // a prairie floor is mostly thatch: bare soil only in the thinnest patches
          vec3 c = mix(dirt, thatch, smoothstep(-0.15, 0.25, dens + 0.3 * (n2 - 0.5)));
          c = mix(c, vec3(0.12, 0.15, 0.05), smoothstep(0.5, 0.75, patchN) * 0.45);
          c *= 0.88 + 0.24 * n3;
          // close up, loose straws lying along the wind (faded out before they would shimmer)
          float straw = wNoise(sw * vec2(14.0, 90.0));
          c *= mix(1.0, 0.78 + 0.44 * straw, 1.0 - smoothstep(3.0, 10.0, camD));
          // seen from afar the ground is the tops of the grass: golden, in big patches
          float big = wFbm(wp * 0.012 + 7.0);
          vec3 canopy = mix(vec3(0.4, 0.3, 0.13), vec3(0.56, 0.43, 0.2), smoothstep(0.3, 0.7, big)) * mix(0.72, 1.0, dens);
          canopy = mix(canopy, vec3(0.19, 0.22, 0.07), smoothstep(0.55, 0.8, patchN) * 0.5);
          // how much of the soil shows between the blades: less at grazing angles (Beer-Lambert gap fraction)
          float gap = exp(-0.55 * dens / max(normalize(cameraPosition - vWPos).y, 0.03));
          gCover = max(1.0 - gap, far);
          c = mix(c, canopy, gCover);
          // gusts lay the grass over and show its paler side
          float gust = smoothstep(0.3, 0.85, wNoise(wp * 0.07 - uWind * uTime * 0.45));
          c *= 1.0 + 0.16 * gust * gCover;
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
  // camera focus. Two tiles: a small dense one around the horse and a wide
  // sparse one out to the edge, where the ground takes over in the same colours.
  // Blades are curved and two-sided, with rounded normals, light that passes
  // through them, gusting wind and a few seed heads and flowers.
  buildGrass() {
    const COUNT = this.opts.grass;
    const R = 26; // outer tile half-size around the camera focus
    const RI = 9; // inner, denser tile
    const INNER = Math.floor(COUNT * 0.55);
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
      const n = flower ? 1 + Math.floor(r() * 3) : 4 + Math.floor(r() * 9);
      const spread = flower ? 0.06 : 0.04 + r() * 0.12;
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
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide });
    this.grassUniforms = {
      ...this.fieldUniforms,
      uCenter: { value: new THREE.Vector3() },
      uCenterI: { value: new THREE.Vector3() },
      uR: { value: R },
      uRI: { value: RI },
      uHorse: { value: new THREE.Vector3() },
    };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.grassUniforms, this.hazeUniforms);
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec4 aOff;
          attribute vec4 aMeta;
          uniform float uTime, uR, uRI;
          uniform vec3 uCenter, uCenterI, uHorse;
          uniform vec2 uWind;
          uniform float uSunSin;
          varying float vGH;
          varying vec4 vGInfo;
          varying vec3 vGUp;
          varying vec3 vWPos;
          ${GROUND_FN}`
        )
        // the whole blade is built here, before the normal is needed
        .replace(
          '#include <beginnormal_vertex>',
          `float tileR = aOff.w < 0.0 ? uRI : uR;
          vec2 tileC = aOff.w < 0.0 ? uCenterI.xz : uCenter.xz;
          vec2 wpos = tileC + mod(aOff.xy - tileC + tileR, 2.0 * tileR) - tileR;
          float kind = floor(aMeta.z);
          float rb = fract(aMeta.z);
          float t = position.y;
          // fade: the inner tile thins out toward its edge, the outer one shortens;
          // fewer but wider blades far from the camera
          float dc = length(wpos - tileC);
          float dcam = length(wpos - cameraPosition.xz);
          float thin = aOff.w < 0.0 ? smoothstep(uRI * 0.55, uRI * 0.95, dc) : 0.0;
          thin = max(thin, smoothstep(9.0, 24.0, dcam) * 0.55);
          float edge = aOff.w > 0.0 ? 1.0 - smoothstep(uR * 0.7, uR * 0.97, dc) : 1.0;
          // flowers only in a few patches
          bool gone = wHash(aOff.xy * 1.37) < thin || edge <= 0.0 || kind > 1.5 && wNoise(wpos * 0.15) < 0.55;
          // a blade that is not drawn skips the rest (its triangles collapse off screen)
          if (gone) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
          // patches: bare ground where the noise is low, taller grass where it is high
          float patchN = wFbm3(wpos * 0.08);
          float dens = smoothstep(0.15, 0.5, patchN);
          float h = 0.45 * abs(aOff.w) * (0.5 + 0.5 * dens) * (0.75 + 0.5 * wNoise(wpos * 0.35));
          if (kind > 1.5) h = 0.42 * abs(aOff.w) * (0.8 + 0.4 * dens);
          if (dens < 0.02 && kind < 1.5 && rb < 0.6) h = 0.0;
          h *= edge;
          // width profile: blades taper to a point; seed stems are thin with a spindle head; flowers a round head
          float w = 0.024 * (0.75 + 0.5 * rb) * (1.0 - pow(t, 1.4) * 0.9);
          if (kind > 0.5) w = t > 0.8 ? (kind > 1.5 ? 0.034 : 0.022) : (t > 0.6 ? 0.007 : 0.005);
          w *= 1.0 + smoothstep(6.0, 22.0, dcam) * 1.2;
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
          // normal: across the flat face, tilted by the bend, rounded across the width
          vec3 bn = vec3(face.x, -2.0 * dot(bend, face) * t, face.y) + vec3(across.x, 0.0, across.y) * position.x * 1.4;
          vec3 objectNormal = normalize(bn);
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
          varying float vGH;
          varying vec4 vGInfo;
          varying vec3 vGUp;
          varying vec3 vWPos;
          ${HAZE_PARS}
          ${GROUND_FN}`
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
          diffuseColor.rgb = col;`
        )
        .replace(
          '#include <normal_fragment_begin>',
          `#include <normal_fragment_begin>
          normal = normalize(mix(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), vGUp.x));`
        );
    };
    this.grass = new THREE.Mesh(geo, mat);
    this.grass.frustumCulled = false;
    this.grass.receiveShadow = true;
    this.grass.castShadow = false;
    this.scene.add(this.grass);
  }

  buildHills() {
    const geo = new THREE.RingGeometry(180, 1400, 160, 24);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const r = mulberry(5);
    const ph = [r() * 10, r() * 10, r() * 10];
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const d = Math.hypot(x, z);
      const a = Math.atan2(z, x);
      const rise = THREE.MathUtils.smoothstep(d, 180, 600);
      const h =
        rise * (40 + 70 * Math.max(0, Math.sin(a * 3 + ph[0])) + 35 * Math.sin(a * 7 + ph[1]) + 18 * Math.sin(a * 17 + ph[2])) *
        (0.6 + 0.4 * Math.sin(d * 0.006 + a * 2));
      pos.setY(i, Math.max(0, h) - 1);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.hazeUniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHP;\nvarying vec3 vWPos;')
        .replace(
          '#include <worldpos_vertex>',
          '#include <worldpos_vertex>\nvHP = position;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;'
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vHP;\nvarying vec3 vWPos;\n#define HAZE_K 0.3\n' + HAZE_PARS + GROUND_FN)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          // cured grass in big patches, dark scrub in the folds
          float n = wFbm(vHP.xz * 0.01);
          float scrub = smoothstep(0.5, 0.75, wFbm(vHP.xz * vec2(0.03, 0.05) + 3.0));
          vec3 c = mix(vec3(0.3, 0.22, 0.09), vec3(0.42, 0.32, 0.15), n);
          c = mix(c, vec3(0.12, 0.12, 0.05), scrub * 0.7);
          diffuseColor.rgb = c;`
        )
        .replace('#include <fog_fragment>', HAZE_FRAGMENT);
    };
    this.hills = new THREE.Mesh(geo, mat);
    this.scene.add(this.hills);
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
    this.grassUniforms.uCenter.value.copy(focus);
    // the dense inner patch sits between the horse and the camera, where the
    // ground fills most of the frame
    const ci = this.grassUniforms.uCenterI.value.subVectors(camera.position, focus);
    ci.y = 0;
    ci.multiplyScalar(0.4).clampLength(0, 4).add(focus);
    this.grassUniforms.uHorse.value.copy(horsePos);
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
