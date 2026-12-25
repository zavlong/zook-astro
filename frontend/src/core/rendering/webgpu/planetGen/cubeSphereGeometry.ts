/**
 * Zook Astro — Stage 3 Cube-Sphere Geometry (Seamless `texture_2d_array` Support)
 *
 * Generates the 6 cube-sphere faces (`0=+X, 1=-X, 2=+Y, 3=-Y, 4=+Z, 5=-Z`) using
 * the EXACT same `cubeFaceToDir3D(face, u, v)` basis as `generateTile.wgsl`.
 *
 * Because each face has strictly independent vertices with continuous `uv` in
 * `[0..1]²` and a constant `aFace` (`0..5`) attribute, there are zero cross-face
 * triangles — enabling native `textureSample(atlasTex, sampler, atlasUV, layer)`
 * with full trilinear mipmapping and zero derivative seams at cube edges.
 */

import * as THREE from 'three';

function cubeFaceToDir3D(face: number, u: number, v: number): [number, number, number] {
  let x = 0;
  let y = 0;
  let z = 0;
  switch (face) {
    case 0: x = 1; y = v; z = -u; break;  // +X
    case 1: x = -1; y = v; z = u; break;  // -X
    case 2: x = u; y = 1; z = -v; break;  // +Y
    case 3: x = u; y = -1; z = v; break;  // -Y
    case 4: x = u; y = v; z = 1; break;   // +Z
    default: x = -u; y = v; z = -1; break; // -Z
  }
  const invLen = 1 / (Math.hypot(x, y, z) || 1);
  return [x * invLen, y * invLen, z * invLen];
}

export function createCubeSphereGeometry(
  radius = 1.0,
  segmentsPerFace = 24
): THREE.BufferGeometry {
  const segs = Math.max(2, Math.floor(segmentsPerFace));
  const vertsPerRow = segs + 1;
  const vertsPerFace = vertsPerRow * vertsPerRow;
  const totalVerts = vertsPerFace * 6;
  const trisPerFace = segs * segs * 2;
  const totalIndices = trisPerFace * 3 * 6;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const faces = new Float32Array(totalVerts);
  const indices = new Uint32Array(totalIndices);

  let vCursor = 0;
  let iCursor = 0;

  for (let f = 0; f < 6; f++) {
    const faceStart = vCursor;
    for (let iy = 0; iy <= segs; iy++) {
      const fv = iy / segs;
      const v = fv * 2 - 1;
      for (let ix = 0; ix <= segs; ix++) {
        const fu = ix / segs;
        const u = fu * 2 - 1;
        const [nx, ny, nz] = cubeFaceToDir3D(f, u, v);

        const pIdx = vCursor * 3;
        positions[pIdx + 0] = nx * radius;
        positions[pIdx + 1] = ny * radius;
        positions[pIdx + 2] = nz * radius;

        normals[pIdx + 0] = nx;
        normals[pIdx + 1] = ny;
        normals[pIdx + 2] = nz;

        const uIdx = vCursor * 2;
        uvs[uIdx + 0] = fu;
        uvs[uIdx + 1] = fv;

        faces[vCursor] = f;
        vCursor += 1;
      }
    }

    // Standard CCW outward winding verified per cube face
    for (let iy = 0; iy < segs; iy++) {
      for (let ix = 0; ix < segs; ix++) {
        const a = faceStart + iy * vertsPerRow + ix;
        const b = a + 1;
        const c = a + vertsPerRow;
        const d = c + 1;

        indices[iCursor++] = a;
        indices[iCursor++] = b;
        indices[iCursor++] = d;

        indices[iCursor++] = a;
        indices[iCursor++] = d;
        indices[iCursor++] = c;
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aFace', new THREE.BufferAttribute(faces, 1));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  return geo;
}

/** Shared high-resolution cube-sphere for Orrery planets & Surface Explorer globe. */
export const UNIT_CUBESPHERE_HIGH = createCubeSphereGeometry(1.0, 24);

/** Shared medium-resolution cube-sphere for Orrery moons. */
export const UNIT_CUBESPHERE_MED = createCubeSphereGeometry(1.0, 16);
