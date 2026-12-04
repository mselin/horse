// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Mika Selin
// Skinning with optimised centres of rotation (Le & Hodgins 2016). Linear
// blend skinning averages the bones' matrices, which shrinks a limb where two
// bones bend apart (the elbow, the stifle) and twists it into a "candy
// wrapper". Here each vertex turns rigidly about its own centre p* (bake.js
// centresOfRotation) by the blended rotation of its bones, and only p* is
// moved by the blended matrices:
//   v' = q (v - p*) + sum_j w_j B_j p*,   q = normalise(sum_j ±w_j q_j)
// where q_j is bone j's rotation and the signs put every q_j on the side of the
// first (heaviest) bone's. Normals and tangents turn by q alone.
//
// The bones' rotations come from the CPU (BoneRotations), as a uniform array:
// taking them from the bone matrices in the shader would need a branch-free
// matrix-to-quaternion, which loses the signs near a half turn (the horse
// heading the other way from its bind pose).

import * as THREE from 'three';

// declarations, after <skinning_pars_vertex>; n is the bone count
export const corPars = (n) => /* glsl */ `
#ifdef USE_SKINNING
attribute vec3 cor;
uniform vec4 uBoneQ[${n}];
uniform float uLbs; // 1: plain linear blend skinning, for comparison (?lbs)
mat3 quatMat(vec4 q) {
  vec3 q2 = q.xyz * 2.0;
  float xx = q.x * q2.x, yy = q.y * q2.y, zz = q.z * q2.z;
  float xy = q.x * q2.y, xz = q.x * q2.z, yz = q.y * q2.z;
  float wx = q.w * q2.x, wy = q.w * q2.y, wz = q.w * q2.z;
  return mat3(1.0 - yy - zz, xy + wz, xz - wy, xy - wz, 1.0 - xx - zz, yz + wx, xz + wy, yz - wx, 1.0 - xx - yy);
}
#endif
`;

// replaces <skinbase_vertex>: the blended rotation (the depth shader has no
// <skinnormal_vertex>, so it is worked out here)
export const CORBASE = /* glsl */ `
#include <skinbase_vertex>
#ifdef USE_SKINNING
mat3 corR;
{
  vec4 q0 = uBoneQ[int(skinIndex.x)], q1 = uBoneQ[int(skinIndex.y)];
  vec4 q2 = uBoneQ[int(skinIndex.z)], q3 = uBoneQ[int(skinIndex.w)];
  vec4 q = skinWeight.x * q0;
  q += skinWeight.y * (dot(q1, q0) < 0.0 ? -q1 : q1);
  q += skinWeight.z * (dot(q2, q0) < 0.0 ? -q2 : q2);
  q += skinWeight.w * (dot(q3, q0) < 0.0 ? -q3 : q3);
  corR = quatMat(q / max(length(q), 1e-6));
}
#endif
`;

// replaces <skinnormal_vertex>
export const CORNORMAL = /* glsl */ `
#ifdef USE_SKINNING
{
  mat3 m;
  if (uLbs > 0.5) {
    mat4 skinMatrix = skinWeight.x * boneMatX + skinWeight.y * boneMatY + skinWeight.z * boneMatZ + skinWeight.w * boneMatW;
    m = mat3(bindMatrixInverse * skinMatrix * bindMatrix);
  } else m = mat3(bindMatrixInverse) * corR * mat3(bindMatrix);
  objectNormal = m * objectNormal;
  #ifdef USE_TANGENT
  objectTangent = m * objectTangent;
  #endif
}
#endif
`;

// replaces <skinning_vertex>: the blended matrices move p* (with ?lbs, p* is
// the vertex itself, which is linear blend skinning)
export const CORSKIN = /* glsl */ `
#ifdef USE_SKINNING
{
  vec4 skinVertex = bindMatrix * vec4(transformed, 1.0);
  vec4 c = uLbs > 0.5 ? skinVertex : bindMatrix * vec4(cor, 1.0);
  vec4 skinned = boneMatX * c * skinWeight.x + boneMatY * c * skinWeight.y + boneMatZ * c * skinWeight.z + boneMatW * c * skinWeight.w;
  skinned.xyz += corR * (skinVertex.xyz - c.xyz);
  transformed = (bindMatrixInverse * skinned).xyz;
}
#endif
`;

// Puts the chunks into a vertex shader that has three's skinning chunks.
export function corShader(vertexShader, n) {
  return vertexShader
    .replace('#include <skinning_pars_vertex>', '#include <skinning_pars_vertex>\n' + corPars(n))
    .replace('#include <skinbase_vertex>', CORBASE)
    .replace('#include <skinnormal_vertex>', CORNORMAL)
    .replace('#include <skinning_vertex>', CORSKIN);
}

const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
const Qs = new THREE.Quaternion(), A = new THREE.Vector3(), B = new THREE.Vector3();

// Each bone's rotation from its bind pose (bone.matrixWorld × boneInverse, as
// Skeleton.update builds the bone matrices), as quaternions in a flat array
// for the shader's uBoneQ; also skins single points on the CPU (the hair roots).
export class BoneRotations {
  constructor(skeleton) {
    this.skeleton = skeleton;
    this.q = new Float32Array(skeleton.bones.length * 4);
    this.lbs = false;
  }

  update() {
    const { bones, boneInverses } = this.skeleton;
    for (let i = 0; i < bones.length; i++) {
      M.multiplyMatrices(bones[i].matrixWorld, boneInverses[i]).decompose(P, Q, S);
      Q.toArray(this.q, i * 4);
    }
    return this;
  }

  // a rest-pose point p (Vector3) skinned like vertex v of the geometry
  // (skinIndex, skinWeight and cor arrays), into out; call update() first
  skinPoint(p, v, si, sw, cor, out) {
    const { bones, boneInverses } = this.skeleton;
    const c = this.lbs ? A.copy(p) : A.fromArray(cor, v * 3);
    out.set(0, 0, 0);
    let first = -1;
    Qs.set(0, 0, 0, 0);
    for (let j = 0; j < 4; j++) {
      const w = sw[v * 4 + j];
      if (w < 1e-4) continue;
      const b = si[v * 4 + j];
      M.multiplyMatrices(bones[b].matrixWorld, boneInverses[b]);
      out.addScaledVector(B.copy(c).applyMatrix4(M), w);
      const o = b * 4, q = this.q;
      if (first < 0) first = o;
      const s = q[o] * q[first] + q[o + 1] * q[first + 1] + q[o + 2] * q[first + 2] + q[o + 3] * q[first + 3] < 0 ? -w : w;
      Qs.set(Qs.x + s * q[o], Qs.y + s * q[o + 1], Qs.z + s * q[o + 2], Qs.w + s * q[o + 3]);
    }
    if (this.lbs || first < 0) return out;
    return out.add(B.subVectors(p, c).applyQuaternion(Qs.normalize()));
  }
}
