/**
 * Zook Astro — Instanced 3D Forest Renderer for Voxel Surface View
 *
 * Rendering layer: merges primitive tree modules into static module-level
 * BufferGeometries with baked vertical ambient-occlusion vertex colors, and
 * populates up to 6 GPU instancedMeshes (Broadleaf, Conifer, Rainforest Umbrella
 * trunks & canopies) lit naturally by the planet's star and atmospheric sky.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { RawForestInstanceBuffers } from '../data/voxelData';

interface GeoPart {
  geo: THREE.BufferGeometry;
  pos?: [number, number, number];
  rot?: [number, number, number];
  scale?: [number, number, number];
  aoBottom?: number;
  aoTop?: number;
}

/**
 * Merges indexed or non-indexed primitive parts into a single non-indexed
 * BufferGeometry with baked vertical AO vertex colors (RGB multiplier).
 */
function mergeGeometriesWithAO(parts: GeoPart[]): THREE.BufferGeometry {
  const posOut: number[] = [];
  const normOut: number[] = [];
  const colOut: number[] = [];
  const mat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const tPos = new THREE.Vector3();
  const tScale = new THREE.Vector3();
  const normMat = new THREE.Matrix3();
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();

  let minY = Infinity;
  let maxY = -Infinity;
  const partEntries: Array<{
    pos: Float32Array;
    norm: Float32Array;
    aoBottom: number;
    aoTop: number;
  }> = [];

  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
    g.computeVertexNormals();
    tPos.set(part.pos?.[0] ?? 0, part.pos?.[1] ?? 0, part.pos?.[2] ?? 0);
    euler.set(part.rot?.[0] ?? 0, part.rot?.[1] ?? 0, part.rot?.[2] ?? 0);
    quat.setFromEuler(euler);
    tScale.set(part.scale?.[0] ?? 1, part.scale?.[1] ?? 1, part.scale?.[2] ?? 1);
    mat.compose(tPos, quat, tScale);
    normMat.getNormalMatrix(mat);

    const pAttr = g.getAttribute('position') as THREE.BufferAttribute;
    const nAttr = g.getAttribute('normal') as THREE.BufferAttribute;
    const pArr = new Float32Array(pAttr.count * 3);
    const nArr = new Float32Array(nAttr.count * 3);

    for (let i = 0; i < pAttr.count; i++) {
      v.fromBufferAttribute(pAttr, i).applyMatrix4(mat);
      pArr[i * 3] = v.x;
      pArr[i * 3 + 1] = v.y;
      pArr[i * 3 + 2] = v.z;
      if (v.y < minY) minY = v.y;
      if (v.y > maxY) maxY = v.y;

      n.fromBufferAttribute(nAttr, i).applyMatrix3(normMat).normalize();
      nArr[i * 3] = n.x;
      nArr[i * 3 + 1] = n.y;
      nArr[i * 3 + 2] = n.z;
    }
    partEntries.push({
      pos: pArr,
      norm: nArr,
      aoBottom: part.aoBottom ?? 0.62,
      aoTop: part.aoTop ?? 1.12,
    });
    g.dispose();
    part.geo.dispose();
  }

  const ySpan = Math.max(0.01, maxY - minY);
  for (const entry of partEntries) {
    const count = entry.pos.length / 3;
    for (let i = 0; i < count; i++) {
      const x = entry.pos[i * 3];
      const y = entry.pos[i * 3 + 1];
      const z = entry.pos[i * 3 + 2];
      const nx = entry.norm[i * 3];
      const ny = entry.norm[i * 3 + 1];
      const nz = entry.norm[i * 3 + 2];
      posOut.push(x, y, z);
      normOut.push(nx, ny, nz);

      const hT = Math.max(0, Math.min(1, (y - minY) / ySpan));
      const upShade = 0.88 + 0.14 * Math.max(-0.5, ny);
      const ao = (entry.aoBottom + (entry.aoTop - entry.aoBottom) * hT) * upShade;
      colOut.push(ao, ao, ao);
    }
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(posOut, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normOut, 3));
  merged.setAttribute('color', new THREE.Float32BufferAttribute(colOut, 3));
  merged.computeBoundingSphere();
  return merged;
}

// ============================================================================
// MODULE-LEVEL STATIC TREE ARCHETYPE GEOMETRIES (Zero Per-Chunk Allocations)
// ============================================================================

// Species 0: Broadleaf / Deciduous Canopy Tree
const BROADLEAF_TRUNK_GEO = mergeGeometriesWithAO([
  { geo: new THREE.CylinderGeometry(0.11, 0.24, 2.25, 7), pos: [0, 1.1, 0], aoBottom: 0.56, aoTop: 0.96 },
  { geo: new THREE.CylinderGeometry(0.06, 0.10, 1.15, 6), pos: [0.28, 2.2, 0.14], rot: [0.22, 0, -0.52], aoBottom: 0.72, aoTop: 0.95 },
  { geo: new THREE.CylinderGeometry(0.055, 0.095, 1.05, 6), pos: [-0.26, 2.1, -0.18], rot: [-0.26, 0, 0.48], aoBottom: 0.72, aoTop: 0.95 },
]);

const BROADLEAF_CANOPY_GEO = mergeGeometriesWithAO([
  { geo: new THREE.IcosahedronGeometry(1.18, 1), pos: [0, 3.15, 0], scale: [1.18, 0.88, 1.12], aoBottom: 0.58, aoTop: 1.14 },
  { geo: new THREE.IcosahedronGeometry(0.86, 1), pos: [0.85, 2.68, 0.42], scale: [1.05, 0.78, 1.0], aoBottom: 0.54, aoTop: 1.08 },
  { geo: new THREE.IcosahedronGeometry(0.82, 1), pos: [-0.82, 2.55, -0.45], scale: [1.0, 0.76, 1.02], aoBottom: 0.52, aoTop: 1.06 },
  { geo: new THREE.IcosahedronGeometry(0.76, 1), pos: [0.12, 3.72, -0.22], scale: [1.05, 0.82, 0.98], aoBottom: 0.70, aoTop: 1.16 },
]);

// Species 1: Conifer / Boreal Pine Tree
const CONIFER_TRUNK_GEO = mergeGeometriesWithAO([
  { geo: new THREE.CylinderGeometry(0.07, 0.21, 3.85, 7), pos: [0, 1.9, 0], aoBottom: 0.52, aoTop: 0.92 },
]);

const CONIFER_CANOPY_GEO = mergeGeometriesWithAO([
  { geo: new THREE.ConeGeometry(1.38, 1.85, 8), pos: [0, 2.0, 0], aoBottom: 0.54, aoTop: 1.02 },
  { geo: new THREE.ConeGeometry(1.12, 1.75, 8), pos: [0, 3.05, 0], rot: [0, 0.39, 0], aoBottom: 0.60, aoTop: 1.08 },
  { geo: new THREE.ConeGeometry(0.82, 1.55, 7), pos: [0, 4.05, 0], rot: [0, 0.78, 0], aoBottom: 0.66, aoTop: 1.12 },
  { geo: new THREE.ConeGeometry(0.52, 1.35, 7), pos: [0, 4.95, 0], aoBottom: 0.74, aoTop: 1.16 },
]);

// Species 2: Rainforest / Savannah Umbrella Tree
const UMBRELLA_TRUNK_GEO = mergeGeometriesWithAO([
  { geo: new THREE.CylinderGeometry(0.11, 0.28, 3.35, 7), pos: [0, 1.65, 0], aoBottom: 0.52, aoTop: 0.95 },
  { geo: new THREE.CylinderGeometry(0.06, 0.11, 1.35, 6), pos: [0.46, 3.25, 0.15], rot: [0.18, 0, -0.78], aoBottom: 0.70, aoTop: 0.94 },
  { geo: new THREE.CylinderGeometry(0.06, 0.11, 1.3, 6), pos: [-0.42, 3.2, -0.22], rot: [-0.22, 0, 0.74], aoBottom: 0.70, aoTop: 0.94 },
  { geo: new THREE.CylinderGeometry(0.055, 0.1, 1.25, 6), pos: [0.08, 3.15, -0.45], rot: [-0.72, 0, -0.1], aoBottom: 0.70, aoTop: 0.94 },
]);

const UMBRELLA_CANOPY_GEO = mergeGeometriesWithAO([
  { geo: new THREE.IcosahedronGeometry(1.45, 1), pos: [0, 3.85, 0], scale: [1.32, 0.44, 1.28], aoBottom: 0.56, aoTop: 1.15 },
  { geo: new THREE.IcosahedronGeometry(0.95, 1), pos: [1.18, 3.55, 0.35], scale: [1.22, 0.42, 1.1], aoBottom: 0.54, aoTop: 1.10 },
  { geo: new THREE.IcosahedronGeometry(0.92, 1), pos: [-1.12, 3.48, -0.38], scale: [1.18, 0.42, 1.12], aoBottom: 0.54, aoTop: 1.10 },
  { geo: new THREE.IcosahedronGeometry(0.88, 1), pos: [0.18, 3.45, -1.05], scale: [1.15, 0.40, 1.12], aoBottom: 0.54, aoTop: 1.08 },
  { geo: new THREE.IcosahedronGeometry(0.82, 1), pos: [-0.22, 2.38, 0.25], scale: [1.18, 0.38, 1.15], aoBottom: 0.50, aoTop: 0.96 },
]);

const SPECIES_GEOS: ReadonlyArray<{
  trunk: THREE.BufferGeometry;
  canopy: THREE.BufferGeometry;
}> = [
  { trunk: BROADLEAF_TRUNK_GEO, canopy: BROADLEAF_CANOPY_GEO },
  { trunk: CONIFER_TRUNK_GEO, canopy: CONIFER_CANOPY_GEO },
  { trunk: UMBRELLA_TRUNK_GEO, canopy: UMBRELLA_CANOPY_GEO },
];

const SHARED_TRUNK_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.94,
  metalness: 0.0,
});

const SHARED_CANOPY_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.82,
  metalness: 0.0,
  transparent: true,
  opacity: 0.68,
  depthWrite: false,
  side: THREE.FrontSide,
});

const SpeciesForestMeshGroup: React.FC<{
  speciesIdx: number;
  indices: number[];
  forest: RawForestInstanceBuffers;
}> = React.memo(({ speciesIdx, indices, forest }) => {
  const trunkRef = useRef<THREE.InstancedMesh | null>(null);
  const canopyRef = useRef<THREE.InstancedMesh | null>(null);
  const count = indices.length;
  const geos = SPECIES_GEOS[speciesIdx];

  useEffect(() => {
    const tMesh = trunkRef.current;
    const cMesh = canopyRef.current;
    if (!tMesh || !cMesh || count === 0) return;

    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const idx = indices[i];
      const pOff = idx * 3;
      const tOff = idx * 4;
      const scaleXZ = forest.transforms[tOff];
      const scaleY = forest.transforms[tOff + 1];
      const yaw = forest.transforms[tOff + 2];

      dummy.position.set(
        forest.positions[pOff],
        forest.positions[pOff + 1],
        forest.positions[pOff + 2]
      );
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(scaleXZ, scaleY, scaleXZ);
      dummy.updateMatrix();

      tMesh.setMatrixAt(i, dummy.matrix);
      cMesh.setMatrixAt(i, dummy.matrix);

      tmpCol.setRGB(
        forest.trunkColors[pOff],
        forest.trunkColors[pOff + 1],
        forest.trunkColors[pOff + 2]
      );
      tMesh.setColorAt(i, tmpCol);

      tmpCol.setRGB(
        forest.canopyColors[pOff],
        forest.canopyColors[pOff + 1],
        forest.canopyColors[pOff + 2]
      );
      cMesh.setColorAt(i, tmpCol);
    }

    tMesh.instanceMatrix.needsUpdate = true;
    cMesh.instanceMatrix.needsUpdate = true;
    if (tMesh.instanceColor) tMesh.instanceColor.needsUpdate = true;
    if (cMesh.instanceColor) cMesh.instanceColor.needsUpdate = true;
    tMesh.computeBoundingSphere();
    cMesh.computeBoundingSphere();
  }, [forest, indices, count]);

  if (count === 0) return null;

  return (
    <group>
      <instancedMesh
        key={`t-${speciesIdx}-${count}`}
        ref={trunkRef}
        args={[geos.trunk, SHARED_TRUNK_MAT, count]}
        frustumCulled={false}
        raycast={() => null}
      />
      <instancedMesh
        key={`c-${speciesIdx}-${count}`}
        ref={canopyRef}
        args={[geos.canopy, SHARED_CANOPY_MAT, count]}
        renderOrder={3}
        frustumCulled={false}
        raycast={() => null}
      />
    </group>
  );
});

export interface VoxelForest3DProps {
  forest: RawForestInstanceBuffers | null | undefined;
}

export const VoxelForest3D: React.FC<VoxelForest3DProps> = React.memo(({ forest }) => {
  const buckets = useMemo(() => {
    const b: [number[], number[], number[]] = [[], [], []];
    if (!forest || forest.count <= 0) return b;
    for (let i = 0; i < forest.count; i++) {
      const kind = Math.min(2, Math.max(0, Math.round(forest.transforms[i * 4 + 3])));
      b[kind].push(i);
    }
    return b;
  }, [forest]);

  if (!forest || forest.count <= 0) return null;

  return (
    <group>
      {buckets.map((indices, spIdx) =>
        indices.length > 0 ? (
          <SpeciesForestMeshGroup
            key={spIdx}
            speciesIdx={spIdx}
            indices={indices}
            forest={forest}
          />
        ) : null
      )}
    </group>
  );
});
