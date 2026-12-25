import * as THREE from 'three';
import {
  createInstancedStarfield,
  type InstancedStarfieldResult,
} from '../../core/rendering/webgpu';
import { createNebulaCloudTexture, createStarTexture } from '../home/spaceTextures';

export interface ArchitectNebula {
  mesh: THREE.Mesh;
  baseRotSpeed: number;
  orbitSpeed: number;
  orbitRadius: number;
  orbitAngle: number;
}

export interface ArchitectBackgroundBundle {
  starfield: InstancedStarfieldResult;
  nebulaGroup: THREE.Group;
  nebulaClouds: ArchitectNebula[];
  dispose: () => void;
}

const DENSE_CLUSTERS = [
  { x: 20, z: 15, r: 16, col: 0xffedd5 },
  { x: -22, z: -18, r: 14, col: 0xfef08a },
  { x: 32, z: -25, r: 18, col: 0xfcd34d },
  { x: -28, z: 24, r: 16, col: 0xffedd5 },
  { x: 85, z: 65, r: 20, col: 0x38bdf8 },
  { x: -90, z: -70, r: 18, col: 0x60a5fa },
  { x: 135, z: -95, r: 22, col: 0x38bdf8 },
  { x: -130, z: 110, r: 20, col: 0x93c5fd },
  { x: 70, z: -125, r: 16, col: 0xf43f5e },
  { x: -75, z: 135, r: 18, col: 0xf43f5e },
  { x: 170, z: 85, r: 24, col: 0xffffff },
  { x: -175, z: -80, r: 22, col: 0xfef08a },
];

const CLOUD_DEFS = [
  { key: 'gold', scale: 220, dist: 30, color: 0xffd28a, opacity: 0.10 },
  { key: 'violet', scale: 240, dist: 50, color: 0xc084fc, opacity: 0.08 },
  { key: 'magenta', scale: 260, dist: 120, color: 0xf43f5e, opacity: 0.09 },
  { key: 'cyan', scale: 260, dist: 140, color: 0x38bdf8, opacity: 0.09 },
  { key: 'violet', scale: 270, dist: 200, color: 0x9333ea, opacity: 0.07 },
  { key: 'cyan', scale: 280, dist: 240, color: 0x0284c7, opacity: 0.07 },
  { key: 'gold', scale: 230, dist: 160, color: 0xfbbf24, opacity: 0.08 },
  { key: 'magenta', scale: 250, dist: 220, color: 0xfb7185, opacity: 0.06 },
] as const;

/** Builds the 140k-star Milky Way instanced starfield + drifting nebula clouds. */
export function createArchitectBackground(scene: THREE.Scene): ArchitectBackgroundBundle {
  const starTexture = createStarTexture();
  const nebulaTextures = {
    cyan: createNebulaCloudTexture('rgba(56, 189, 248, 0.25)', 'rgba(14, 116, 144, 0.10)', 'rgba(3, 105, 161, 0.02)'),
    magenta: createNebulaCloudTexture('rgba(244, 63, 94, 0.25)', 'rgba(168, 85, 247, 0.10)', 'rgba(91, 33, 182, 0.02)'),
    gold: createNebulaCloudTexture('rgba(251, 191, 36, 0.22)', 'rgba(217, 119, 6, 0.09)', 'rgba(180, 83, 9, 0.02)'),
    violet: createNebulaCloudTexture('rgba(192, 132, 252, 0.20)', 'rgba(126, 34, 206, 0.08)', 'rgba(59, 7, 100, 0.02)'),
  };

  const nebulaGroup = new THREE.Group();
  scene.add(nebulaGroup);

  const nebulaClouds: ArchitectNebula[] = [];
  const planeGeoCache = new Map<number, THREE.PlaneGeometry>();
  const nebulaMats: THREE.MeshBasicMaterial[] = [];

  CLOUD_DEFS.forEach((def, idx) => {
    const mat = new THREE.MeshBasicMaterial({
      map: nebulaTextures[def.key],
      color: new THREE.Color(def.color),
      transparent: true,
      opacity: def.opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    nebulaMats.push(mat);

    let geo = planeGeoCache.get(def.scale);
    if (!geo) {
      geo = new THREE.PlaneGeometry(def.scale, def.scale);
      planeGeoCache.set(def.scale, geo);
    }

    const plane = new THREE.Mesh(geo, mat);
    const angle = (idx / CLOUD_DEFS.length) * Math.PI * 2;
    plane.position.set(
      Math.cos(angle) * def.dist,
      (Math.random() - 0.5) * 12,
      Math.sin(angle) * def.dist
    );
    plane.rotation.x = Math.PI / 2 + (Math.random() - 0.5) * 0.1;
    plane.rotation.z = Math.random() * Math.PI * 2;
    nebulaGroup.add(plane);

    nebulaClouds.push({
      mesh: plane,
      baseRotSpeed: (Math.random() - 0.5) * 0.002,
      orbitSpeed: 0.006 / (1 + def.dist * 0.01),
      orbitRadius: def.dist,
      orbitAngle: angle,
    });
  });

  const starCount = 140000;
  const positions = new Float32Array(starCount * 3);
  const colors = new Float32Array(starCount * 3);
  const sizes = new Float32Array(starCount);
  const alphas = new Float32Array(starCount);
  const col = new THREE.Color();
  const white = new THREE.Color(0xffffff);
  const coreTint = new THREE.Color(0xfff7ed);

  for (let i = 0; i < starCount; i++) {
    let x = 0;
    let y = 0;
    let z = 0;
    let isBulge = false;
    const sectorRoll = Math.random();

    if (sectorRoll < 0.24) {
      const cl = DENSE_CLUSTERS[i % DENSE_CLUSTERS.length];
      const offset = Math.pow(Math.random(), 1.7) * cl.r;
      const angle = Math.random() * Math.PI * 2;
      x = cl.x + Math.cos(angle) * offset;
      z = cl.z + Math.sin(angle) * offset;
      y = (Math.random() - 0.5) * (cl.r * 0.45 * Math.exp(-offset / cl.r));
      col.setHex(cl.col);
      if (Math.random() < 0.25) col.lerp(white, 0.5);
    } else if (sectorRoll < 0.48) {
      isBulge = true;
      const dist = Math.pow(Math.random(), 1.7) * 52;
      const angle = Math.random() * Math.PI * 2;
      x = Math.cos(angle) * dist * 1.35;
      z = Math.sin(angle) * dist;
      y = (Math.random() - 0.5) * (16 * Math.exp(-dist / 30));
      const rType = Math.random();
      col.setHex(rType < 0.42 ? 0xfef08a : rType < 0.75 ? 0xfcd34d : 0xfb923c);
      if (dist < 18) col.lerp(coreTint, 0.75);
    } else if (sectorRoll < 0.88) {
      const armBase = (i % 4) * (Math.PI / 2);
      const dist = 20 + Math.pow(Math.random(), 0.65) * 420;
      const spiralAngle = Math.log(dist / 16) * 2.1 + armBase;
      const angle = spiralAngle + (Math.random() - 0.5) * (0.16 + dist * 0.0004);
      const r = Math.max(8, dist + (Math.random() - 0.5) * (6 + dist * 0.06));
      x = Math.cos(angle) * r;
      z = Math.sin(angle) * r;
      const scaleHeight = 4.0 * Math.exp(-r / 220) + 1.5;
      y = (Math.random() - 0.5) * scaleHeight * 2;
      const pType = Math.random();
      col.setHex(
        pType < 0.1
          ? 0xf43f5e
          : pType < 0.4
          ? 0x38bdf8
          : pType < 0.7
          ? 0xffffff
          : pType < 0.88
          ? 0xfef08a
          : 0xfb923c
      );
    } else {
      const dist = 12 + Math.pow(Math.random(), 0.7) * 440;
      const angle = Math.random() * Math.PI * 2;
      x = Math.cos(angle) * dist;
      z = Math.sin(angle) * dist;
      y = (Math.random() - 0.5) * (8.0 * Math.exp(-dist / 240) + 2.2);
      const dType = Math.random();
      col.setHex(dType < 0.55 ? 0xffffff : dType < 0.82 ? 0xbae6fd : 0xfef08a);
    }

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;

    const tierRoll = Math.random();
    let baseSize =
      tierRoll < 0.78
        ? 0.85 + Math.random() * 0.5
        : tierRoll < 0.95
        ? 1.5 + Math.random() * 0.8
        : 2.6 + Math.random() * 1.3;
    let alpha =
      tierRoll < 0.78
        ? 0.75 + Math.random() * 0.25
        : tierRoll < 0.95
        ? 0.88 + Math.random() * 0.12
        : 1.0;

    if (isBulge) {
      alpha = 1.0;
      baseSize *= 1.12;
    }
    sizes[i] = baseSize;
    alphas[i] = alpha;
  }

  const starfield = createInstancedStarfield({
    positions,
    colors,
    sizes,
    alphas,
    count: starCount,
    style: 'texture',
    map: starTexture,
    distanceScale: 240,
    minDistance: 1.0,
    minPixelSize: 0.7,
    maxPixelSize: 4.0,
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  scene.add(starfield.sprite);

  return {
    starfield,
    nebulaGroup,
    nebulaClouds,
    dispose: () => {
      starfield.dispose();
      planeGeoCache.forEach((g) => g.dispose());
      nebulaMats.forEach((m) => m.dispose());
      starTexture.dispose();
      Object.values(nebulaTextures).forEach((t) => t.dispose());
    },
  };
}
