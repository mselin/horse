// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Assembles the baked mesh, skeleton, eyes and hair into a three.js object.

import * as THREE from 'three';
import { BONE_DEFS } from './rig.js';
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

export class Horse {
  constructor(baked, { coat } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'Horse';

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
    g.boundingSphere.radius += 1.5; // room for animation
    this.geometry = g;

    const { bones, byName, skeleton } = buildSkeleton();
    this.bones = byName;
    this.skeleton = skeleton;

    this.material = createCoatMaterial(coat);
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

    this.eyes = new Eyes(this);
    this.setCoatColors(coat);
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
