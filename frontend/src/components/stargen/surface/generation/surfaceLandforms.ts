/**
 * Discrete 3D spherical landform generators: impact craters, volcanic edifices,
 * and tectonic / cryotectonic ice & magma fractures.
 */

import { createPrng } from './surfaceMathUtils';

export interface SphericalCrater {
  cx: number;
  cy: number;
  cz: number;
  radiusRad: number;
  cosMaxRadius: number;
  depth: number;
  hasCentralPeak: boolean;
}

export interface SphericalVolcano {
  cx: number;
  cy: number;
  cz: number;
  coneRadiusRad: number;
  cosConeRadius: number;
  coneHeight: number;
}

export interface SphericalIceCrack {
  px: number;
  py: number;
  pz: number;
  ux: number;
  uy: number;
  uz: number;
  vx: number;
  vy: number;
  vz: number;
  planeOffset: number;
  arcHalfSpanRad: number;
  halfWidthRad: number;
  depth: number;
  warpAmp: number;
  warpFreq: number;
  warpPhase: number;
}

/**
 * Generates circular 3D impact craters on the unit sphere for airless and thin-atmosphere worlds.
 */
export function generateSphericalCraters(
  seed: number,
  pressureBar: number | null | undefined,
  isNoSurface: boolean,
  craterProminence = 1.0
): SphericalCrater[] {
  if (isNoSurface) return [];
  const pBar = pressureBar ?? 0;
  if (pBar >= 0.6) return [];

  const craterPrng = createPrng(seed ^ 0x9e3779b9);
  const retentionFactor = pBar < 0.01 ? 1.0 : Math.max(0.25, 1.0 - (pBar / 0.6) * 0.72);
  const count = Math.round((52 + 108 * craterProminence) * retentionFactor);
  const angularScale = Math.max(0.14, Math.min(0.56, 0.06 + 0.24 * craterProminence));
  const depthScale = Math.pow(craterProminence, 0.88);
  const craters: SphericalCrater[] = [];

  for (let i = 0; i < count; i++) {
    const u = craterPrng() * 2 - 1;
    const theta = craterPrng() * 2 * Math.PI;
    const rxy = Math.sqrt(Math.max(0, 1 - u * u));
    const cx = rxy * Math.cos(theta);
    const cy = u;
    const cz = rxy * Math.sin(theta);

    const sizeRoll = Math.pow(craterPrng(), 2.65);
    const minRad = (pBar < 0.01 ? 0.007 : 0.01) + 0.017 * angularScale;
    const maxRad = 0.21 * angularScale;
    const radiusRad = minRad + sizeRoll * (maxRad - minRad);
    const maxEffectRad = radiusRad * 1.28;
    const cosMaxRadius = Math.cos(maxEffectRad);

    const erosionScale = pBar < 0.01 ? 1.0 : 0.78;
    const depth = (0.068 + sizeRoll * 0.15) * erosionScale * depthScale;
    const hasCentralPeak = radiusRad > 0.042;

    craters.push({ cx, cy, cz, radiusRad, cosMaxRadius, depth, hasCentralPeak });
  }

  return craters;
}

/**
 * Generates discrete 3D volcanic shield/stratovolcano peaks with glowing central lava calderas
 * for worlds with active geology.
 */
export function generateSphericalVolcanoes(
  seed: number,
  hasActiveGeology: boolean,
  isExtremeVolcanic: boolean
): SphericalVolcano[] {
  if (!hasActiveGeology) return [];

  const volcPrng = createPrng(seed ^ 0x7f4a7c15);
  const count = isExtremeVolcanic ? 34 : 18;
  const volcanoes: SphericalVolcano[] = [];

  for (let i = 0; i < count; i++) {
    const u = (volcPrng() * 2 - 1) * 0.92;
    const theta = volcPrng() * Math.PI * 2;
    const rxy = Math.sqrt(Math.max(0, 1 - u * u));
    const cx = rxy * Math.cos(theta);
    const cy = u;
    const cz = rxy * Math.sin(theta);

    const coneRadiusRad = 0.042 + volcPrng() * 0.038;
    const coneHeight = 0.22 + volcPrng() * 0.18;

    volcanoes.push({
      cx,
      cy,
      cz,
      coneRadiusRad,
      cosConeRadius: Math.cos(coneRadiusRad),
      coneHeight,
    });
  }

  return volcanoes;
}

/**
 * Generates sweeping 3D tectonic fractures (Europa-like ice lineae on icy worlds, or
 * glowing magma rifts on molten worlds).
 */
export function generateSphericalSurfaceCracks(
  seed: number,
  hasCracks: boolean,
  isHighDensity: boolean
): SphericalIceCrack[] {
  if (!hasCracks) return [];

  const crackPrng = createPrng(seed ^ 0x517cc1b7);
  const count = isHighDensity ? 26 : 16;
  const cracks: SphericalIceCrack[] = [];

  for (let i = 0; i < count; i++) {
    const u = crackPrng() * 2 - 1;
    const theta = crackPrng() * Math.PI * 2;
    const rxy = Math.sqrt(Math.max(0, 1 - u * u));
    const px = rxy * Math.cos(theta);
    const py = u;
    const pz = rxy * Math.sin(theta);

    const refX = Math.abs(px) < 0.8 ? 1 : 0;
    const refY = Math.abs(px) < 0.8 ? 0 : 1;
    let ux = py * 0 - pz * refY;
    let uy = pz * refX - px * 0;
    let uz = px * refY - py * refX;
    const uLen = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1;
    ux /= uLen;
    uy /= uLen;
    uz /= uLen;

    const vx = py * uz - pz * uy;
    const vy = pz * ux - px * uz;
    const vz = px * uy - py * ux;

    const rot = crackPrng() * Math.PI * 2;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const rUx = ux * cosR + vx * sinR;
    const rUy = uy * cosR + vy * sinR;
    const rUz = uz * cosR + vz * sinR;
    const rVx = -ux * sinR + vx * cosR;
    const rVy = -uy * sinR + vy * cosR;
    const rVz = -uz * sinR + vz * cosR;

    const planeOffset = (crackPrng() - 0.5) * 0.45;
    const arcHalfSpanRad = 0.45 + crackPrng() * 1.15;
    const halfWidthRad = 0.012 + crackPrng() * 0.011;
    const depth = 0.1 + crackPrng() * 0.11;
    const warpAmp = 0.018 + crackPrng() * 0.032;
    const warpFreq = 2.5 + crackPrng() * 4.5;
    const warpPhase = crackPrng() * Math.PI * 2;

    cracks.push({
      px,
      py,
      pz,
      ux: rUx,
      uy: rUy,
      uz: rUz,
      vx: rVx,
      vy: rVy,
      vz: rVz,
      planeOffset,
      arcHalfSpanRad,
      halfWidthRad,
      depth,
      warpAmp,
      warpFreq,
      warpPhase,
    });
  }

  return cracks;
}
