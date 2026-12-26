// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Assembles the baked mesh, the skeleton and the eyes into a three.js object.
//
// What it is for. The page needs the horse as one object in the scene: a
// skinned mesh with the coat's material, bound to the bones that the motion
// turns, with the eyes on the head. The module also gets the mesh the object
// is made from: from the cache, from the file the build baked, or from a bake.
//
// How it is loaded. src/main.js calls loadHorseMesh while the renderer and
// the world are set up, and makes one Horse of the result. src/preview.js
// calls bakeInWorker and makes a Horse the same way. Three checks in tools/
// (motion-check, freeform-check, gait-timing) import buildSkeleton alone: they
// need the bones and no mesh.
//
// The idea. The main thread never bakes. A worker (horse.worker.js) downloads
// the mesh or bakes it, and the main thread looks it up in the cache
// (cache.js). The baked arrays become the geometry's attributes as they are,
// under the names the coat's shader reads (coat.js). The bones are made from
// the rig's list (rig.js) in its order, which is the order of the baked skin
// indices. The skin follows the bones by centres of rotation (cor.js).
//
// What it leaves out. The mane, the tail, the lashes and the whiskers: Hair.js
// and FacialHairs.js take the finished Horse and build on it. The motion:
// Locomotion.js turns the bones. The coat's look is coat.js, and the bake is
// bake.js, which in the page only the worker loads.
//
// The order: getting the mesh (loadHorseMesh, bakeInWorker), where the horse
// hides the sky from the ground, the Horse, and buildSkeleton, which the
// Horse's constructor calls.

import * as THREE from 'three';
import { BONE_DEFS, headPt } from './rig.js';
import { createCoatMaterial, createCoatDepthMaterial, COATS } from './coat.js';
import { BoneRotations } from './cor.js';
import { Eyes } from './Eyes.js';
import { sculptKey, cacheGet, cacheWarm, cacheLikely, cacheHint } from './cache.js';
import { bakeFile } from './bakefile.js';

// The horse mesh: from the IndexedDB cache, or from a worker that downloads
// the file the build baked (bakefile.js) or, failing that, bakes the mesh and
// stores it. When this browser has probably stored it (a localStorage hint),
// look it up first; otherwise start the worker at once and look it up
// alongside, dropping the worker if the lookup finds it after all. The result's
// source says which it was: 'cache', 'file' or 'bake'.
export async function loadHorseMesh(cell, onProgress, { useCache = true, useFile = true } = {}) {
  const file = useFile ? new URL(bakeFile(sculptKey(cell)), document.baseURI).href : null;
  const key = useCache ? sculptKey(cell) : null;
  if (!key) return bakeInWorker(cell, onProgress, { file });
  cacheWarm();
  const found = (hit) => {
    cacheHint(key, true);
    onProgress && onProgress(1, 'Loaded from cache');
    hit.source = 'cache';
    return hit;
  };
  if (cacheLikely(key)) {
    const hit = await cacheGet(key);
    if (hit) return found(hit);
    cacheHint(key, false);
    return bakeInWorker(cell, onProgress, { key, file });
  }
  const ctl = new AbortController();
  const bake = bakeInWorker(cell, onProgress, { key, file, signal: ctl.signal });
  const hit = await cacheGet(key);
  if (!hit) return bake;
  ctl.abort();
  bake.catch(() => {}); // the aborted worker rejects; nobody waits for it
  return found(hit);
}

// Runs the mesh worker. With a file URL it downloads that first and bakes only
// if it cannot. With a key a bake is also stored in the cache, before the
// arrays are handed over, and the worker closes once the write is done; the
// hint then records whether it was.
export function bakeInWorker(cell, onProgress, { key = null, file = null, signal = null } = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./horse.worker.js', import.meta.url), { type: 'module' });
    signal?.addEventListener('abort', () => {
      worker.terminate();
      reject(new Error('bake cancelled'));
    });
    worker.onmessage = (e) => {
      const d = e.data;
      if (d.type === 'progress') onProgress && onProgress(d.p, d.label);
      else if (d.type === 'nofile') console.info(`No baked horse file, baking it here (${d.reason})`);
      else if (d.type === 'done') resolve(Object.assign(d.result, { source: d.source }));
      else if (d.type === 'stored' && key) cacheHint(key, d.ok);
    };
    worker.onerror = (err) => {
      worker.terminate();
      reject(err);
    };
    worker.postMessage({ cell, key, file });
  });
}

// Contact occlusion (World.js contactAO): spheres for the trunk and the head,
// placed in rest space and carried by a bone; the legs as upright cylinders
// from the sole to the elbow or stifle. Rest measures of the trunk (y above
// 0.7): the underline at 0.88-0.97 m, the topline at 1.55-1.6 m, 0.25-0.28 m
// either side.
const OCC_SPHERES = [
  ['thorax', [0.45, 1.2, 0], 0.3],
  ['body', [-0.05, 1.2, 0], 0.3],
  ['pelvis', [-0.55, 1.2, 0], 0.3],
  ['head', headPt(0.3, 0.08), 0.13],
];
// The head parts the grass (World.js grass shader, uHeadG and uMuzG): a capsule
// from the middle of the head to the muzzle, carried by the head bone.
const GRASS_HEAD = [
  ['head', headPt(0.28, 0.08), 0.11],
  ['head', headPt(0.5, 0.09), 0.07],
];
// The legs' cylinders: the hoof's bone, and the bone whose joint is the top
// (the radius starts at the elbow, the tibia at the stifle). One for each
// entry of World.js's uOccL.
const OCC_LEGS = [
  ['fhoof_R', 'radius_R'],
  ['fhoof_L', 'radius_L'],
  ['hhoof_R', 'tibia_R'],
  ['hhoof_L', 'tibia_L'],
];
// Scratch vectors for occluders, which the page calls every frame.
const _o = new THREE.Vector3();
const _t = new THREE.Vector3();

// The horse as the scene holds it. group goes into the scene. The rest is
// what the motion, the hair and the page read: mesh, geometry, material,
// skeleton, bones (by name), boneRot and eyes. baked is the result of
// loadHorseMesh or bakeInWorker. plain asks for the plain coat (coat.js
// createCoatMaterial), for a browser in which the coat's shader does not fit.
export class Horse {
  constructor(baked, { coat, plain = false } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'Horse';

    // The baked arrays as vertex attributes, under the names the coat's shader
    // reads. restPos is a second copy of the rest positions: the shader reads
    // it beside position, and Hair.js and FacialHairs.js place hair from it.
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(baked.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(baked.normals, 3));
    g.setAttribute('tangent', new THREE.BufferAttribute(baked.tangent, 4));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(baked.skinIndex, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(baked.skinWeight, 4));
    g.setAttribute('mats', new THREE.BufferAttribute(baked.mats, 4));
    g.setAttribute('aoCurv', new THREE.BufferAttribute(baked.aoCurv, 2));
    g.setAttribute('vein', new THREE.BufferAttribute(baked.vein, 4));
    g.setAttribute('muscle', new THREE.BufferAttribute(baked.muscle, 4));
    g.setAttribute('restPos', new THREE.BufferAttribute(baked.positions.slice(), 3));
    g.setAttribute('cor', new THREE.BufferAttribute(baked.cor, 3));
    g.setAttribute('sharp', new THREE.BufferAttribute(baked.sharp, 3));
    g.setIndex(new THREE.BufferAttribute(baked.indices, 1));
    g.computeBoundingSphere();
    g.boundingSphere.radius += 1.5; // metres: room for animation
    this.geometry = g;

    const { bones, byName, skeleton } = buildSkeleton();
    this.bones = byName;
    this.skeleton = skeleton;

    // The skinned mesh. The root bone hangs under the mesh, so moving the
    // group moves the bones and the skin together.
    this.material = createCoatMaterial(coat, { plain });
    const mesh = new THREE.SkinnedMesh(g, this.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.add(bones[0]);
    mesh.bind(skeleton);
    // centres-of-rotation skinning (cor.js): the bones' rotations, taken
    // from the world matrices of this frame before the horse and its shadow
    // are drawn
    this.boneRot = new BoneRotations(skeleton);
    this.material.userData.uniforms.uBoneQ.value = this.boneRot.q;
    mesh.customDepthMaterial = createCoatDepthMaterial(this.material);
    mesh.onBeforeRender = mesh.onBeforeShadow = () => this.boneRot.update();
    this.mesh = mesh;
    this.group.add(mesh);

    // the eyes hang on the head bone (Eyes.js); their lids take the coat's
    // colours, which are set last for that reason
    this.eyes = new Eyes(this);
    this.setCoatColors(coat);
  }

  // the occluders for contact occlusion, in world space, from this frame's
  // bones (call after updateMatrixWorld): spheres (centre, radius) and legs
  // (hoof x, z, sole and top heights), as World.occUniforms takes them; and,
  // if given, the two ends of the head's capsule that parts the grass
  occluders(spheres, legs, grass) {
    // p is a point of the rest pose. A bone has no rest rotation (rig.js), so
    // p less the bone's rest position is the point in the bone's own frame.
    const place = (out) => ([name, p, r], i) => {
      const b = this.bones[name], rest = b.userData.rest;
      b.localToWorld(_o.set(p[0] - rest[0], p[1] - rest[1], p[2] - rest[2]));
      out[i].set(_o.x, _o.y, _o.z, r);
    };
    OCC_SPHERES.forEach(place(spheres));
    if (grass) GRASS_HEAD.forEach(place(grass));
    OCC_LEGS.forEach(([hoof, top], i) => {
      this.bones[hoof].getWorldPosition(_o);
      this.bones[top].getWorldPosition(_t);
      // the hoof's bone is at the coffin joint, 0.05 to 0.055 m above the
      // ground in the rest pose (rig.js): 0.05 m below it stands for the sole
      legs[i].set(_o.x, _o.z, _o.y - 0.05, _t.y);
    });
  }

  // linear blend skinning instead of centres of rotation, for comparison (?lbs)
  setLbs(on) {
    this.boneRot.lbs = on;
    this.material.userData.uniforms.uLbs.value = on ? 1 : 0;
  }

  // colours of the parts drawn outside the coat shader (the blinking lids)
  setCoatColors(name) {
    const c = COATS[name] ?? COATS.bay;
    this.eyes.setColors(c.body, c.skin);
  }
}

// The bones as three.js objects, from the rig's list (rig.js BONE_DEFS, in
// which a parent stands before its children). The rig gives each joint in the
// horse's rest space and no rest rotation, so a bone's position is its joint
// less its parent's. userData keeps both for the code that moves the bones or
// places things on them: rest, the joint in the horse's space, and restLocal,
// the bone's position at rest. Exported for the checks in tools/, which move
// the bones without a mesh.
export function buildSkeleton() {
  const bones = [];
  const byName = {};
  for (const def of BONE_DEFS) {
    const b = new THREE.Bone();
    b.name = def.name;
    const parent = def.parent ? byName[def.parent] : null;
    const pp = parent ? parent.userData.rest : [0, 0, 0];
    b.position.set(def.pos[0] - pp[0], def.pos[1] - pp[1], def.pos[2] - pp[2]);
    b.userData.rest = def.pos;
    b.userData.restLocal = b.position.clone();
    if (parent) parent.add(b);
    bones.push(b);
    byName[def.name] = b;
  }
  return { bones, byName, skeleton: new THREE.Skeleton(bones) };
}
