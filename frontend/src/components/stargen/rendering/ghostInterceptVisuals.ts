/**
 * Zook Astro — Ghost Planet Intercept Marker & Transparent Orbit Cylinder Helpers
 *
 * Pure Three.js geometry/material builders shared by `SystemOrderPreview3D`
 * (hover order preview) and `SystemShips3D` (active in-transit flights).
 *
 * WebGPU r174 safe: uses only `MeshBasicMaterial` (no `LineDashedMaterial`),
 * disables `depthWrite` on all transparent layers, and overrides `raycast` to
 * a no-op so decorative markers never intercept clicks or hover events.
 */

import * as THREE from 'three';
import {
  sampleOrbitPoint3D,
  type System3DBlueprint,
  type System3DPlanetSpec,
} from '../generation/system3DLayoutGen';

const NOOP_RAYCAST = () => null;

export const GHOST_ACCENT_HEX = '#f5b84c';
export const GHOST_CORE_OPACITY = 0.28;
export const GHOST_WIRE_OPACITY = 0.34;
export const GHOST_RING_OPACITY = 0.78;
export const ORBIT_CYLINDER_OPACITY = 0.18;
export const ORBIT_ARC_MAX_SEGMENTS = 72;
export const ORBIT_TUBE_RADIAL_SEGMENTS = 16;

export interface GhostPlanetRig {
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  wireMat: THREE.MeshBasicMaterial;
  ringMat: THREE.MeshBasicMaterial;
  setAppearance: (colorHex: string, radius: number, opacityScale?: number) => void;
  dispose: () => void;
}

/**
 * Resolves a body key (`p:<zoneIdx>:<bodyIdx>` or `m:<zoneIdx>:<bodyIdx>:<moonIdx>`)
 * to its `System3DPlanetSpec` (for moons, returns the parent planet spec).
 */
export function findPlanetSpecByKey(
  blueprint: System3DBlueprint,
  bodyKey: string | null | undefined
): System3DPlanetSpec | null {
  if (!bodyKey) return null;
  const parts = bodyKey.split(':');
  if (parts.length < 3) return null;
  const kind = parts[0];
  if (kind !== 'p' && kind !== 'm') return null;
  const zoneIdx = Number(parts[1]);
  const bodyIdx = Number(parts[2]);
  if (!Number.isInteger(zoneIdx) || !Number.isInteger(bodyIdx)) return null;

  for (const zone of blueprint.zones) {
    if (zone.zoneIdx !== zoneIdx) continue;
    for (const planet of zone.planets) {
      if (planet.bodyIdx === bodyIdx) return planet;
    }
  }
  return null;
}

/**
 * Evaluates a planet's exact 3D star-relative scene coordinates at `arrivalTimeMonths`
 * using the same Keplerian orbital evaluation as `PlanetNode3D`.
 */
export function evaluatePlanetInterceptScenePos(
  spec: System3DPlanetSpec,
  arrivalTimeMonths: number
): [number, number, number] {
  const tYears = arrivalTimeMonths / 12;
  return sampleOrbitPoint3D(
    spec.orbitRadiusScene,
    spec.ecc,
    spec.incDeg,
    spec.omegaNodeDeg,
    spec.argPeriDeg,
    spec.initialMeanAnomaly + spec.angularSpeedRadPerYr * tYears
  );
}

/**
 * Extrudes closed/segmented 3D orbit line positions (`[x0,y0,z0, x1,y1,z1, ...]`)
 * vertically by `±halfHeight` to form a transparent open-ended orbital cylinder ribbon.
 * Falls back to a 64-segment circular ribbon when fewer than 6 floats are provided.
 */
export function buildOrbitCylinderGeometry(
  orbitPositions: Float32Array | null | undefined,
  halfHeight: number,
  fallbackRadius = 1
): THREE.BufferGeometry {
  const h = Math.max(0.05, Math.abs(halfHeight));
  let src = orbitPositions;

  if (!src || src.length < 6) {
    const segs = 64;
    const r = Math.max(0.1, fallbackRadius);
    src = new Float32Array(segs * 6);
    let ptr = 0;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      src[ptr++] = Math.cos(a0) * r;
      src[ptr++] = 0;
      src[ptr++] = Math.sin(a0) * r;
      src[ptr++] = Math.cos(a1) * r;
      src[ptr++] = 0;
      src[ptr++] = Math.sin(a1) * r;
    }
  }

  const segCount = Math.floor(src.length / 6);
  const positions = new Float32Array(segCount * 6 * 3);
  let out = 0;

  for (let i = 0; i < segCount; i++) {
    const base = i * 6;
    const x0 = src[base];
    const y0 = src[base + 1];
    const z0 = src[base + 2];
    const x1 = src[base + 3];
    const y1 = src[base + 4];
    const z1 = src[base + 5];

    // Triangle 1: (0, -h) -> (1, -h) -> (1, +h)
    positions[out++] = x0;
    positions[out++] = y0 - h;
    positions[out++] = z0;
    positions[out++] = x1;
    positions[out++] = y1 - h;
    positions[out++] = z1;
    positions[out++] = x1;
    positions[out++] = y1 + h;
    positions[out++] = z1;

    // Triangle 2: (0, -h) -> (1, +h) -> (0, +h)
    positions[out++] = x0;
    positions[out++] = y0 - h;
    positions[out++] = z0;
    positions[out++] = x1;
    positions[out++] = y1 + h;
    positions[out++] = z1;
    positions[out++] = x0;
    positions[out++] = y0 + h;
    positions[out++] = z0;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Creates the translucent WebGPU-safe material for the target planet's orbit tube.
 * Uses `FrontSide` so outward-wound tube faces never double-blend on themselves.
 */
export function createOrbitCylinderMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: GHOST_ACCENT_HEX,
    transparent: true,
    opacity: ORBIT_CYLINDER_OPACITY,
    side: THREE.FrontSide,
    depthWrite: false,
  });
}

/**
 * Pre-allocates a reusable 3D circular-tube BufferGeometry for zero-allocation
 * per-frame orbital cylinder arcs swept from `now` to the ghost planet intercept.
 */
export function createOrbitArcCylinderGeometry(
  maxSegments = ORBIT_ARC_MAX_SEGMENTS,
  radialSegments = ORBIT_TUBE_RADIAL_SEGMENTS
): THREE.BufferGeometry {
  const segs = Math.max(4, Math.floor(maxSegments));
  const radSegs = Math.max(6, Math.floor(radialSegments));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(segs * radSegs * 6 * 3), 3)
  );
  geo.userData = { maxSegments: segs, radialSegments: radSegs };
  geo.setDrawRange(0, 0);
  return geo;
}

/**
 * Updates a pre-allocated 3D curved transparent cylinder (circular cross-section tube)
 * in-place so it sweeps strictly from the planet's current position (`currentTimeMonths`)
 * forward to the ghost planet intercept (`arrivalTimeMonths`), stripping complete extra
 * orbits (`% 2π`).
 *
 * Uses parallel-transported orthonormal frames `(N, B, T)` with outward-facing CCW
 * winding `(a, d, b)` and `(d, c, b)` where `N × B = T`.
 *
 * Returns `true` when a visible tube was written, or `false` when collapsed/past.
 */
export function updateOrbitArcCylinderGeometry(
  geo: THREE.BufferGeometry,
  spec: System3DPlanetSpec,
  currentTimeMonths: number,
  arrivalTimeMonths: number,
  tubeRadius: number
): boolean {
  const dtYears = (arrivalTimeMonths - currentTimeMonths) / 12;
  if (!Number.isFinite(dtYears) || dtYears <= 1e-6) {
    geo.setDrawRange(0, 0);
    return false;
  }

  const rawDeltaM = spec.angularSpeedRadPerYr * dtYears;
  const deltaM = rawDeltaM % (Math.PI * 2);
  if (!Number.isFinite(deltaM) || Math.abs(deltaM) < 1e-4) {
    geo.setDrawRange(0, 0);
    return false;
  }

  const meta = geo.userData as { maxSegments?: number; radialSegments?: number } | undefined;
  const maxSegments = Math.max(4, Math.floor(meta?.maxSegments ?? ORBIT_ARC_MAX_SEGMENTS));
  const radSegs = Math.max(6, Math.floor(meta?.radialSegments ?? ORBIT_TUBE_RADIAL_SEGMENTS));
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  if (posAttr.count < 4 * radSegs * 6) {
    geo.setDrawRange(0, 0);
    return false;
  }

  const segs = Math.max(
    4,
    Math.min(maxSegments, Math.ceil((Math.abs(deltaM) / (Math.PI * 2)) * maxSegments))
  );
  const radius = Math.max(0.08, Math.abs(tubeRadius));
  const m0 = spec.initialMeanAnomaly + spec.angularSpeedRadPerYr * (currentTimeMonths / 12);

  // Sample spine points [0..segs]
  const spineCount = segs + 1;
  const spineX = new Float32Array(spineCount);
  const spineY = new Float32Array(spineCount);
  const spineZ = new Float32Array(spineCount);
  for (let i = 0; i <= segs; i++) {
    const pt = sampleOrbitPoint3D(
      spec.orbitRadiusScene,
      spec.ecc,
      spec.incDeg,
      spec.omegaNodeDeg,
      spec.argPeriDeg,
      m0 + deltaM * (i / segs)
    );
    spineX[i] = pt[0];
    spineY[i] = pt[1];
    spineZ[i] = pt[2];
  }

  // Precompute cos/sin lookup for the circular cross-section
  const cosT = new Float32Array(radSegs);
  const sinT = new Float32Array(radSegs);
  for (let k = 0; k < radSegs; k++) {
    const theta = (k / radSegs) * Math.PI * 2;
    cosT[k] = Math.cos(theta) * radius;
    sinT[k] = Math.sin(theta) * radius;
  }

  // Parallel-transported rings [0..segs] × [0..radSegs-1]
  const ringStride = radSegs * 3;
  const rings = new Float32Array(spineCount * ringStride);
  let prevNx = 0;
  let prevNy = 0;
  let prevNz = 0;

  for (let i = 0; i <= segs; i++) {
    const iPrev = i === 0 ? 0 : i - 1;
    const iNext = i === segs ? segs : i + 1;
    let tx = spineX[iNext] - spineX[iPrev];
    let ty = spineY[iNext] - spineY[iPrev];
    let tz = spineZ[iNext] - spineZ[iPrev];
    const tLen = Math.hypot(tx, ty, tz) || 1;
    tx /= tLen;
    ty /= tLen;
    tz /= tLen;

    let nx: number;
    let ny: number;
    let nz: number;
    if (i === 0) {
      const rx = Math.abs(ty) < 0.95 ? 0 : 1;
      const ry = Math.abs(ty) < 0.95 ? 1 : 0;
      const rz = 0;
      // N0 = normalize(refUp × T0)
      nx = ry * tz - rz * ty;
      ny = rz * tx - rx * tz;
      nz = rx * ty - ry * tx;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
    } else {
      // Project previous normal perpendicular to current tangent T[i]
      const dotNT = prevNx * tx + prevNy * ty + prevNz * tz;
      nx = prevNx - tx * dotNT;
      ny = prevNy - ty * dotNT;
      nz = prevNz - tz * dotNT;
      let nLen = Math.hypot(nx, ny, nz);
      if (nLen < 1e-6) {
        const rx = Math.abs(ty) < 0.95 ? 0 : 1;
        const ry = Math.abs(ty) < 0.95 ? 1 : 0;
        const rz = 0;
        nx = ry * tz - rz * ty;
        ny = rz * tx - rx * tz;
        nz = rx * ty - ry * tx;
        nLen = Math.hypot(nx, ny, nz) || 1;
      }
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
    }

    prevNx = nx;
    prevNy = ny;
    prevNz = nz;

    // Right-handed B = T × N so N × B = T
    const bx = ty * nz - tz * ny;
    const by = tz * nx - tx * nz;
    const bz = tx * ny - ty * nx;

    const px = spineX[i];
    const py = spineY[i];
    const pz = spineZ[i];
    const rBase = i * ringStride;
    for (let k = 0; k < radSegs; k++) {
      const c = cosT[k];
      const s = sinT[k];
      const idx = rBase + k * 3;
      rings[idx] = px + c * nx + s * bx;
      rings[idx + 1] = py + c * ny + s * by;
      rings[idx + 2] = pz + c * nz + s * bz;
    }
  }

  // Emit outward-facing CCW quads: (a, d, b) and (d, c, b)
  const arr = posAttr.array as Float32Array;
  let out = 0;
  for (let i = 0; i < segs; i++) {
    const r0 = i * ringStride;
    const r1 = (i + 1) * ringStride;
    for (let k = 0; k < radSegs; k++) {
      const kn = (k + 1) % radSegs;
      const a = r0 + k * 3;
      const d = r0 + kn * 3;
      const b = r1 + k * 3;
      const c = r1 + kn * 3;

      // Triangle 1: (a, d, b)
      arr[out++] = rings[a];
      arr[out++] = rings[a + 1];
      arr[out++] = rings[a + 2];
      arr[out++] = rings[d];
      arr[out++] = rings[d + 1];
      arr[out++] = rings[d + 2];
      arr[out++] = rings[b];
      arr[out++] = rings[b + 1];
      arr[out++] = rings[b + 2];

      // Triangle 2: (d, c, b)
      arr[out++] = rings[d];
      arr[out++] = rings[d + 1];
      arr[out++] = rings[d + 2];
      arr[out++] = rings[c];
      arr[out++] = rings[c + 1];
      arr[out++] = rings[c + 2];
      arr[out++] = rings[b];
      arr[out++] = rings[b + 1];
      arr[out++] = rings[b + 2];
    }
  }

  posAttr.needsUpdate = true;
  geo.setDrawRange(0, segs * radSegs * 6);
  return true;
}

/**
 * Builds the holographic ghost planet marker (translucent core sphere + amber wireframe
 * cage + equatorial ring) positioned at the planet's predicted future intercept point.
 */
export function createGhostPlanetRig(): GhostPlanetRig {
  const group = new THREE.Group();
  group.visible = false;
  group.renderOrder = 8;

  const coreGeo = new THREE.SphereGeometry(1, 28, 20);
  const coreMat = new THREE.MeshBasicMaterial({
    color: GHOST_ACCENT_HEX,
    transparent: true,
    opacity: GHOST_CORE_OPACITY,
    depthWrite: false,
  });
  const coreMesh = new THREE.Mesh(coreGeo, coreMat);
  coreMesh.renderOrder = 8;
  coreMesh.raycast = NOOP_RAYCAST;

  const wireGeo = new THREE.SphereGeometry(1.04, 14, 10);
  const wireMat = new THREE.MeshBasicMaterial({
    color: GHOST_ACCENT_HEX,
    wireframe: true,
    transparent: true,
    opacity: GHOST_WIRE_OPACITY,
    depthWrite: false,
  });
  const wireMesh = new THREE.Mesh(wireGeo, wireMat);
  wireMesh.renderOrder = 8;
  wireMesh.raycast = NOOP_RAYCAST;

  const ringGeo = new THREE.RingGeometry(1.38, 1.62, 36);
  const ringMat = new THREE.MeshBasicMaterial({
    color: GHOST_ACCENT_HEX,
    transparent: true,
    opacity: GHOST_RING_OPACITY,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.renderOrder = 8;
  ringMesh.raycast = NOOP_RAYCAST;

  group.add(coreMesh, wireMesh, ringMesh);

  return {
    group,
    coreMat,
    wireMat,
    ringMat,
    setAppearance(colorHex: string, radius: number, opacityScale = 1) {
      const s = Math.max(0, Math.min(1, opacityScale));
      coreMat.color.set(colorHex);
      coreMat.opacity = GHOST_CORE_OPACITY * s;
      wireMat.opacity = GHOST_WIRE_OPACITY * s;
      ringMat.opacity = GHOST_RING_OPACITY * s;
      group.scale.setScalar(Math.max(0.05, radius));
    },
    dispose() {
      coreGeo.dispose();
      coreMat.dispose();
      wireGeo.dispose();
      wireMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
    },
  };
}
