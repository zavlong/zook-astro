/**
 * Zook Astro: Early Space Age — Orbital Drydock WebGL2 Material Set
 *
 * Shared PBR & holographic snap-ring materials for both the live 3D assembly bay
 * and the single-pass offscreen 3D part thumbnail renderer.
 */

import * as THREE from 'three';

export interface DrydockMaterials {
  hullMat: THREE.MeshStandardMaterial;
  hullDarkMat: THREE.MeshStandardMaterial;
  trussMat: THREE.MeshStandardMaterial;
  gantryMat: THREE.MeshStandardMaterial;
  solarMat: THREE.MeshStandardMaterial;
  goldFoilMat: THREE.MeshStandardMaterial;
  cryoMat: THREE.MeshStandardMaterial;
  biodomeMat: THREE.MeshStandardMaterial;
  greenBioMat: THREE.MeshStandardMaterial;
  radiatorMat: THREE.MeshStandardMaterial;
  rtgMat: THREE.MeshStandardMaterial;
  cyanGlowMat: THREE.MeshBasicMaterial;
  amberGlowMat: THREE.MeshBasicMaterial;
  greenReactorMat: THREE.MeshBasicMaterial;
  violetGlowMat: THREE.MeshBasicMaterial;
  propTankMats: Record<string, THREE.MeshStandardMaterial>;
  accentMat: THREE.MeshStandardMaterial;
  accentGlowMat: THREE.MeshBasicMaterial;
  snapRingIdleMat: THREE.MeshBasicMaterial;
  snapRingCompatMat: THREE.MeshBasicMaterial;
  snapRingActiveMat: THREE.MeshBasicMaterial;
  ghostMat: THREE.MeshBasicMaterial;
  ghostWireMat: THREE.MeshBasicMaterial;
  guideDashMat: THREE.LineBasicMaterial;
  disposeAll: () => void;
}

export function createDrydockMaterials(
  empireColor = '#4fa8ff',
  primaryHullHex = '#d4dde8',
  opts?: { liveSpace?: boolean }
): DrydockMaterials {
  const liveSpace = Boolean(opts?.liveSpace);
  const hullColor = new THREE.Color(primaryHullHex || '#d4dde8');
  const darkHullColor = primaryHullHex && primaryHullHex.toLowerCase() !== '#d4dde8'
    ? hullColor.clone().multiplyScalar(0.32)
    : new THREE.Color('#3b4b5f');
  const bounce = (c: THREE.Color | string, mult = 0.44) =>
    liveSpace ? { emissive: new THREE.Color(c).multiplyScalar(mult), emissiveIntensity: 0.72 } : {};

  const hullMat = new THREE.MeshStandardMaterial({
    color: hullColor,
    metalness: liveSpace ? 0.35 : 0.58,
    roughness: liveSpace ? 0.48 : 0.34,
    ...bounce(hullColor, 0.48),
  });
  const hullDarkMat = new THREE.MeshStandardMaterial({
    color: darkHullColor,
    metalness: liveSpace ? 0.45 : 0.78,
    roughness: liveSpace ? 0.46 : 0.32,
    ...bounce(darkHullColor, 0.52),
  });
  const trussMat = new THREE.MeshStandardMaterial({
    color: '#64748b',
    metalness: liveSpace ? 0.4 : 0.74,
    roughness: liveSpace ? 0.5 : 0.42,
    ...bounce('#64748b', 0.48),
  });
  const gantryMat = new THREE.MeshStandardMaterial({
    color: '#1e2d3f',
    metalness: 0.75,
    roughness: 0.45,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    color: '#1d4ed8',
    emissive: '#0f2966',
    emissiveIntensity: liveSpace ? 1.1 : 0.72,
    metalness: liveSpace ? 0.45 : 0.78,
    roughness: 0.2,
  });
  const goldFoilMat = new THREE.MeshStandardMaterial({
    color: '#d99b26',
    metalness: liveSpace ? 0.48 : 0.84,
    roughness: liveSpace ? 0.38 : 0.26,
    ...bounce('#d99b26', 0.42),
  });
  const cryoMat = new THREE.MeshStandardMaterial({
    color: '#e2f2fe',
    emissive: liveSpace ? '#38bdf8' : '#0c4a6e',
    emissiveIntensity: liveSpace ? 0.34 : 0.16,
    metalness: 0.28,
    roughness: 0.22,
  });
  const biodomeMat = new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#0284c7',
    emissiveIntensity: 0.35,
    metalness: 0.18,
    roughness: 0.14,
    transparent: true,
    opacity: 0.82,
  });
  const greenBioMat = new THREE.MeshStandardMaterial({
    color: '#34d399',
    emissive: '#059669',
    emissiveIntensity: 0.55,
    metalness: 0.15,
    roughness: 0.22,
    transparent: true,
    opacity: 0.84,
  });
  const radiatorMat = new THREE.MeshStandardMaterial({
    color: '#f97316',
    emissive: '#ea580c',
    emissiveIntensity: 0.62,
    metalness: 0.45,
    roughness: 0.38,
    side: THREE.DoubleSide,
  });
  const rtgMat = new THREE.MeshStandardMaterial({
    color: '#7c2d12',
    emissive: '#f97316',
    emissiveIntensity: 0.58,
    metalness: 0.68,
    roughness: 0.34,
  });
  const cyanGlowMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.92,
  });
  const amberGlowMat = new THREE.MeshBasicMaterial({
    color: '#fbbf24',
    transparent: true,
    opacity: 0.94,
  });
  const greenReactorMat = new THREE.MeshBasicMaterial({
    color: '#4ade80',
    transparent: true,
    opacity: 0.95,
  });
  const violetGlowMat = new THREE.MeshBasicMaterial({
    color: '#c084fc',
    transparent: true,
    opacity: 0.94,
  });
  const propTankMats: Record<string, THREE.MeshStandardMaterial> = {
    gas: new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#0284c7', emissiveIntensity: 0.28, metalness: 0.45, roughness: 0.28 }),
    oxygen: new THREE.MeshStandardMaterial({ color: '#7dd3fc', emissive: '#0369a1', emissiveIntensity: 0.25, metalness: 0.42, roughness: 0.28 }),
    organics: new THREE.MeshStandardMaterial({ color: '#f59e0b', emissive: '#b45309', emissiveIntensity: 0.24, metalness: 0.45, roughness: 0.3 }),
    nobleGases: new THREE.MeshStandardMaterial({ color: '#eab308', emissive: '#a16207', emissiveIntensity: 0.28, metalness: 0.5, roughness: 0.26 }),
    antimatter: new THREE.MeshStandardMaterial({ color: '#c084fc', emissive: '#7e22ce', emissiveIntensity: 0.48, metalness: 0.52, roughness: 0.22 }),
  };
  const accentMat = new THREE.MeshStandardMaterial({
    color: empireColor,
    emissive: empireColor,
    emissiveIntensity: 0.22,
    metalness: 0.52,
    roughness: 0.36,
  });
  const accentGlowMat = new THREE.MeshBasicMaterial({
    color: empireColor,
    transparent: true,
    opacity: 0.9,
  });
  const snapRingIdleMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const snapRingCompatMat = new THREE.MeshBasicMaterial({
    color: '#10b981',
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const snapRingActiveMat = new THREE.MeshBasicMaterial({
    color: '#34d399',
    transparent: true,
    opacity: 0.98,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ghostMat = new THREE.MeshBasicMaterial({
    color: '#6ee7b7',
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const ghostWireMat = new THREE.MeshBasicMaterial({
    color: '#a7f3d0',
    wireframe: true,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const guideDashMat = new THREE.LineBasicMaterial({
    color: '#a7f3d0',
    transparent: true,
    opacity: 0.85,
  });

  const all: THREE.Material[] = [
    hullMat,
    hullDarkMat,
    trussMat,
    gantryMat,
    solarMat,
    goldFoilMat,
    cryoMat,
    biodomeMat,
    greenBioMat,
    radiatorMat,
    rtgMat,
    cyanGlowMat,
    amberGlowMat,
    greenReactorMat,
    violetGlowMat,
    ...Object.values(propTankMats),
    accentMat,
    accentGlowMat,
    snapRingIdleMat,
    snapRingCompatMat,
    snapRingActiveMat,
    ghostMat,
    ghostWireMat,
    guideDashMat,
  ];

  return {
    hullMat,
    hullDarkMat,
    trussMat,
    gantryMat,
    solarMat,
    goldFoilMat,
    cryoMat,
    biodomeMat,
    greenBioMat,
    radiatorMat,
    rtgMat,
    cyanGlowMat,
    amberGlowMat,
    greenReactorMat,
    violetGlowMat,
    propTankMats,
    accentMat,
    accentGlowMat,
    snapRingIdleMat,
    snapRingCompatMat,
    snapRingActiveMat,
    ghostMat,
    ghostWireMat,
    guideDashMat,
    disposeAll: () => {
      for (const m of all) m.dispose();
    },
  };
}
