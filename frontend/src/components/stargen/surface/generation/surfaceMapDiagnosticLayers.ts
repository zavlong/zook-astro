/**
 * Diagnostic data-layer color evaluators (Topography, Temperature, Moisture, Plates)
 * for 2D & 3D planetary surface visualization.
 */

import type { PlanetarySurfaceModel } from '../data/surfaceModelData';

export function evaluateTopographyColor(
  surfaceModel: PlanetarySurfaceModel,
  idx: number,
  h: number,
  biomeId: number,
  volcVal: number,
  isLiquidSurface: boolean,
  isIceCell: boolean,
  isFrozenSeaIce: boolean,
  dhdx: number,
  dhdy: number
): [number, number, number] {
  const { seaLevelNormalized, seaPalette, floraPalette, compositionPalette, fractureGrid } =
    surfaceModel;
  const Lx = -0.62;
  const Ly = -0.48;
  const Lz = 0.62;
  let r = 0;
  let g = 0;
  let b = 0;

  if (isLiquidSurface) {
    const depthRatio =
      h < seaLevelNormalized
        ? Math.max(0, Math.min(1, (seaLevelNormalized - h) / Math.max(0.001, seaLevelNormalized)))
        : biomeId === 1 || biomeId === 25
        ? 0.42
        : biomeId === 0 || biomeId === 24
        ? 0.78
        : 0.14;
    r = Math.round(
      seaPalette.trenchRgb[0] +
        (seaPalette.shallowRgb[0] - seaPalette.trenchRgb[0]) * (1 - depthRatio) * 0.82
    );
    g = Math.round(
      seaPalette.trenchRgb[1] +
        (seaPalette.shallowRgb[1] - seaPalette.trenchRgb[1]) * (1 - depthRatio) * 0.82
    );
    b = Math.round(
      seaPalette.trenchRgb[2] +
        (seaPalette.shallowRgb[2] - seaPalette.trenchRgb[2]) * (1 - depthRatio) * 0.82
    );
  } else if (volcVal > 1.1) {
    r = 251;
    g = 191;
    b = 36;
  } else if (isIceCell) {
    const isTholinIce =
      seaPalette.solventKey === 'NH3-H2O' ||
      seaPalette.solventKey === 'CH4-C2H6' ||
      compositionPalette.compositionLabel.includes('Tholin');
    const altRatio = isFrozenSeaIce
      ? 0.02
      : Math.max(0, Math.min(1, (h - seaLevelNormalized) / Math.max(0.001, 1 - seaLevelNormalized)));
    const lowIce = isTholinIce ? [142, 74, 38] : [108, 162, 206];
    const midIce = isTholinIce ? [194, 114, 60] : [176, 218, 244];
    const highIce = isTholinIce ? [228, 156, 96] : [246, 250, 255];
    if (altRatio < 0.45) {
      const t = altRatio / 0.45;
      r = Math.round(lowIce[0] + (midIce[0] - lowIce[0]) * t);
      g = Math.round(lowIce[1] + (midIce[1] - lowIce[1]) * t);
      b = Math.round(lowIce[2] + (midIce[2] - lowIce[2]) * t);
    } else {
      const t = (altRatio - 0.45) / 0.55;
      r = Math.round(midIce[0] + (highIce[0] - midIce[0]) * t);
      g = Math.round(midIce[1] + (highIce[1] - midIce[1]) * t);
      b = Math.round(midIce[2] + (highIce[2] - midIce[2]) * t);
    }
    const crackVal = fractureGrid[idx];
    if (crackVal > 0.1) {
      const ct = Math.min(0.65, crackVal * 0.55);
      r = Math.round(r * (1 - ct) + (isTholinIce ? 92 : 48) * ct);
      g = Math.round(g * (1 - ct) + (isTholinIce ? 38 : 112) * ct);
      b = Math.round(b * (1 - ct) + (isTholinIce ? 18 : 162) * ct);
    }
  } else {
    const altRatio = Math.max(0, (h - seaLevelNormalized) / Math.max(0.001, 1 - seaLevelNormalized));
    const lowBase = floraPalette.hasAnyLife ? floraPalette.lowRgb : compositionPalette.lowlandRgb;
    const platBase = compositionPalette.plateauRgb;
    const mtnBase = compositionPalette.mountainRgb;
    const peakBase = compositionPalette.peakRgb;
    if (altRatio < 0.32) {
      const t = altRatio / 0.32;
      r = Math.round(lowBase[0] + (platBase[0] - lowBase[0]) * t);
      g = Math.round(lowBase[1] + (platBase[1] - lowBase[1]) * t);
      b = Math.round(lowBase[2] + (platBase[2] - lowBase[2]) * t);
    } else if (altRatio < 0.68) {
      const t = (altRatio - 0.32) / 0.36;
      r = Math.round(platBase[0] + (mtnBase[0] - platBase[0]) * t);
      g = Math.round(platBase[1] + (mtnBase[1] - platBase[1]) * t);
      b = Math.round(platBase[2] + (mtnBase[2] - platBase[2]) * t);
    } else {
      const t = (altRatio - 0.68) / 0.32;
      r = Math.round(mtnBase[0] + (peakBase[0] - mtnBase[0]) * t);
      g = Math.round(mtnBase[1] + (peakBase[1] - mtnBase[1]) * t);
      b = Math.round(mtnBase[2] + (peakBase[2] - mtnBase[2]) * t);
    }
  }
  const topoBump = isLiquidSurface ? 14 : 34;
  const nx = -dhdx * topoBump;
  const ny = -dhdy * topoBump;
  const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + 1.0);
  const NdotL = (nx * Lx + ny * Ly + Lz) * invLen;
  const topoShade = volcVal > 1.1 ? 1.0 : 0.94 + (NdotL - Lz) * 1.12;
  return [
    Math.max(0, Math.min(255, Math.round(r * topoShade))),
    Math.max(0, Math.min(255, Math.round(g * topoShade))),
    Math.max(0, Math.min(255, Math.round(b * topoShade))),
  ];
}

export function evaluateTemperatureColor(T: number): [number, number, number] {
  if (T < 200) {
    const t = Math.max(0, Math.min(1, (T - 35) / 165));
    return [Math.round(14 + t * 24), Math.round(12 + t * 40), Math.round(68 + t * 112)];
  }
  if (T < 273.15) {
    const t = (T - 200) / 73.15;
    return [Math.round(38 + t * 88), Math.round(52 + t * 134), Math.round(180 + t * 50)];
  }
  if (T < 330) {
    const t = (T - 273.15) / 56.85;
    return [Math.round(126 + t * 119), Math.round(186 - t * 32), Math.round(230 - t * 195)];
  }
  const t = Math.min(1.0, (T - 330) / 220);
  return [Math.round(245 + t * 10), Math.round(154 - t * 124), Math.round(35 - t * 25)];
}

export function evaluateMoistureColor(
  surfaceModel: PlanetarySurfaceModel,
  idx: number,
  isWater: boolean
): [number, number, number] {
  const { seaPalette, hasLiquid } = surfaceModel;
  const moist = surfaceModel.moistureGrid[idx];
  if (isWater) {
    return [seaPalette.shallowRgb[0], seaPalette.shallowRgb[1], seaPalette.shallowRgb[2]];
  }
  if (!hasLiquid && moist < 0.35) {
    return [Math.round(196 - moist * 65), Math.round(148 - moist * 35), Math.round(78 + moist * 40)];
  }
  if (moist < 0.35) {
    const t = moist / 0.35;
    return [Math.round(204 - t * 54), Math.round(154 - t * 18), Math.round(74 + t * 28)];
  }
  if (moist < 0.65) {
    const t = (moist - 0.35) / 0.3;
    return [Math.round(150 - t * 92), Math.round(136 + t * 28), Math.round(102 + t * 36)];
  }
  const t = (moist - 0.65) / 0.35;
  return [Math.round(58 - t * 32), Math.round(164 - t * 28), Math.round(138 + t * 62)];
}

export function evaluateTectonicPlatesColor(
  surfaceModel: PlanetarySurfaceModel,
  width: number,
  gx: number,
  gy: number,
  idx: number,
  xLeft: number,
  xRight: number,
  yUp: number,
  yDown: number
): [number, number, number] {
  const pId = surfaceModel.tectonicPlateGrid[idx];
  const pLeft = surfaceModel.tectonicPlateGrid[gy * width + xLeft];
  const pRight = surfaceModel.tectonicPlateGrid[gy * width + xRight];
  const pUp = surfaceModel.tectonicPlateGrid[yUp * width + gx];
  const pDown = surfaceModel.tectonicPlateGrid[yDown * width + gx];
  const colors = [
    [212, 72, 68],
    [64, 142, 218],
    [218, 168, 52],
    [168, 74, 212],
    [58, 192, 198],
    [222, 118, 54],
    [142, 122, 96],
    [112, 128, 148],
    [92, 178, 104],
    [196, 92, 148],
  ];
  const cCenter = colors[Math.abs(pId) % colors.length];
  const cLeft = colors[Math.abs(pLeft) % colors.length];
  const cRight = colors[Math.abs(pRight) % colors.length];
  const cUp = colors[Math.abs(pUp) % colors.length];
  const cDown = colors[Math.abs(pDown) % colors.length];
  const diffCount =
    (pId !== pLeft ? 1 : 0) +
    (pId !== pRight ? 1 : 0) +
    (pId !== pUp ? 1 : 0) +
    (pId !== pDown ? 1 : 0);
  const avgR = cCenter[0] * 0.44 + (cLeft[0] + cRight[0] + cUp[0] + cDown[0]) * 0.14;
  const avgG = cCenter[1] * 0.44 + (cLeft[1] + cRight[1] + cUp[1] + cDown[1]) * 0.14;
  const avgB = cCenter[2] * 0.44 + (cLeft[2] + cRight[2] + cUp[2] + cDown[2]) * 0.14;
  if (diffCount > 0 && surfaceModel.platesCount > 0) {
    const glow = Math.min(0.32, diffCount * 0.11);
    return [
      Math.min(255, Math.round(avgR * (1 - glow) + 245 * glow)),
      Math.min(255, Math.round(avgG * (1 - glow) + 195 * glow)),
      Math.min(255, Math.round(avgB * (1 - glow) + 110 * glow)),
    ];
  }
  return [Math.round(avgR), Math.round(avgG), Math.round(avgB)];
}
