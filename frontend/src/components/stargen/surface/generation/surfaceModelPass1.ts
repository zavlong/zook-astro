/**
 * Pass 1 of planetary surface synthesis: solid-surface tectonic plates, base topography,
 * craters, fractures, volcanoes, and hypsometric sea-level normalization.
 */

import { sphericalFbm } from './surfaceMathUtils';
import type { SurfaceModelBuildContext } from './surfaceModelContext';
import {
  evaluateNoSurfaceCell,
  interpolatePass1IconGrid,
} from './surfaceModelNoSurfacePass1';

export function runSurfaceModelTerrainPass(ctx: SurfaceModelBuildContext): number[] {
  const {
    width,
    height,
    pass1Step,
    iconFastMode,
    isNoSurface,
    platesCount,
    plateCenters,
    isDeepWaterOrIceShell,
    isWaterIceDominated,
    hasLiquid,
    coverageFrac,
    craters,
    craterProminence,
    surfaceCracks,
    volcanoes,
    seed,
    rawBaseElevGrid,
    craterDeltaGrid,
    crackDeltaGrid,
    volcDeltaGrid,
    craterGrid,
    fractureGrid,
    volcanoGrid,
    tectonicPlateGrid,
    hypsometry,
  } = ctx;

  let rawBaseMin = Infinity;
  let rawBaseMax = -Infinity;
  const fbmOct = (n: number) => (iconFastMode ? Math.max(2, n - 1) : n);
  const plateScores = new Float64Array(Math.max(1, platesCount));

  for (
    let y = 0;
    y < height;
    y = y < height - 1 && y + pass1Step >= height ? height - 1 : y + pass1Step
  ) {
    const lat = 90 - y;
    const latRad = (lat * Math.PI) / 180;
    const phi = ((90 - lat) * Math.PI) / 180;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);

    for (let x = 0; x < width; x += pass1Step) {
      const lon = x - 180;
      const idx = y * width + x;

      if (isNoSurface) {
        evaluateNoSurfaceCell(ctx, lat, lon, latRad, idx, fbmOct);
        continue;
      }

      const theta = (lon * Math.PI) / 180;
      const nx = sinPhi * Math.cos(theta);
      const ny = cosPhi;
      const nz = sinPhi * Math.sin(theta);

      let tectonicOffset = 0;
      if (platesCount > 0) {
        const boundaryWarpA = (sphericalFbm(lat * 1.15, lon * 1.15, seed + 211, fbmOct(3)) - 0.5) * 0.18;
        const boundaryWarpB = iconFastMode
          ? 0
          : (sphericalFbm(lat * 2.4, lon * 2.4, seed + 263, 2) - 0.5) * 0.05;
        let bestPlate = 0;
        let secondPlate = 0;
        let bestScore = -1e9;
        let secondScore = -1e9;

        for (let p = 0; p < platesCount; p++) {
          const pc = plateCenters[p];
          const pJitter =
            (sphericalFbm(lat * 1.05 + p * 19, lon * 1.05 - p * 23, seed + 101 + p * 37, fbmOct(3)) -
              0.5) *
            0.13;
          const score =
            nx * pc.cx + ny * pc.cy + nz * pc.cz + pJitter + boundaryWarpA * 0.35 + boundaryWarpB * 0.2;
          plateScores[p] = score;
          if (score > bestScore) {
            secondScore = bestScore;
            secondPlate = bestPlate;
            bestScore = score;
            bestPlate = p;
          } else if (score > secondScore) {
            secondScore = score;
            secondPlate = p;
          }
        }
        tectonicPlateGrid[idx] = bestPlate;

        if (!isDeepWaterOrIceShell) {
          let weightSum = 0;
          let blendedBuoyancy = 0;
          for (let p = 0; p < platesCount; p++) {
            const w = Math.exp((plateScores[p] - bestScore) * 5.2);
            weightSum += w;
            blendedBuoyancy += plateCenters[p].baseBuoyancy * w;
          }
          tectonicOffset = weightSum > 0 ? blendedBuoyancy / weightSum : plateCenters[bestPlate].baseBuoyancy;

          const p1 = plateCenters[bestPlate];
          const p2 = plateCenters[secondPlate];
          const borderDist = Math.max(0, bestScore - secondScore);
          const boundaryProximity = Math.exp(-Math.pow(borderDist / 0.12, 2));
          if (boundaryProximity > 0.01) {
            const dx = p2.cx - p1.cx;
            const dy = p2.cy - p1.cy;
            const dz = p2.cz - p1.cz;
            const dvx = p1.vx - p2.vx;
            const dvy = p1.vy - p2.vy;
            const dvz = p1.vz - p2.vz;
            const convergence = Math.max(-1, Math.min(1, dx * dvx + dy * dvy + dz * dvz));
            const rawFold = Math.max(
              0,
              1.0 - Math.abs(sphericalFbm(lat * 1.9, lon * 1.9, seed + 499, fbmOct(4)) - 0.5) * 3.2
            );
            const orogenyFold = rawFold * rawFold * (3.0 - 2.0 * rawFold);
            const signedSide =
              Math.tanh(borderDist / 0.075) * Math.tanh((p1.baseBuoyancy - p2.baseBuoyancy) * 8.0);
            const meanCont = (p1.isContinental ? 0.5 : 0) + (p2.isContinental ? 0.5 : 0);

            if (convergence > 0) {
              const symUplift = (0.04 + 0.07 * orogenyFold) * (0.45 + 0.55 * meanCont);
              const asymDip = signedSide * (0.045 + 0.035 * orogenyFold);
              tectonicOffset += boundaryProximity * convergence * (symUplift + asymDip);
            } else {
              const riftProfile = meanCont * -0.045 + (1.0 - meanCont) * (0.035 * orogenyFold);
              tectonicOffset += boundaryProximity * Math.abs(convergence) * riftProfile;
            }
          }
        }
      }

      let baseElev = 0;
      if (isDeepWaterOrIceShell) {
        const macroGlacial = sphericalFbm(lat * 0.75, lon * 0.75, seed + 19, fbmOct(4));
        const mesoGlacial = sphericalFbm(lat * 1.85, lon * 1.85, seed + 83, fbmOct(3));
        baseElev = macroGlacial * 0.72 + mesoGlacial * 0.28;
      } else {
        const macroContinents = sphericalFbm(lat * 0.85, lon * 0.85, seed, fbmOct(5));
        const mesoHills = sphericalFbm(lat * 2.3, lon * 2.3, seed + 73, fbmOct(4));
        const rawRidge = Math.max(
          0,
          1.0 - Math.abs(sphericalFbm(lat * 1.65, lon * 1.65, seed + 499, fbmOct(4)) - 0.5) * 3.4
        );
        const ridgeChains = rawRidge * rawRidge * (3.0 - 2.0 * rawRidge);
        baseElev = macroContinents * 0.64 + mesoHills * 0.24 + ridgeChains * 0.12 + tectonicOffset * 0.3;
        if (craters.length > 0) {
          const topoSmoothing = Math.max(0.45, Math.min(1.0, 1.02 / Math.pow(craterProminence, 0.48)));
          baseElev = 0.5 + (baseElev - 0.5) * topoSmoothing;
        }
      }

      rawBaseElevGrid[idx] = baseElev;
      if (baseElev < rawBaseMin) rawBaseMin = baseElev;
      if (baseElev > rawBaseMax) rawBaseMax = baseElev;

      if (craters.length > 0 && !isDeepWaterOrIceShell) {
        let craterDelta = 0;
        let craterIntensity = 0;
        for (let cIdx = 0; cIdx < craters.length; cIdx++) {
          const c = craters[cIdx];
          const dot = nx * c.cx + ny * c.cy + nz * c.cz;
          if (dot > c.cosMaxRadius) {
            const angDist = Math.acos(Math.min(1, Math.max(-1, dot)));
            const u = angDist / c.radiusRad;
            if (u < 0.85) {
              const bowlNorm = u / 0.85;
              let delta = -c.depth * (1.0 - Math.pow(bowlNorm, 2.2));
              if (c.hasCentralPeak && u < 0.24) {
                const peakNorm = 1.0 - u / 0.24;
                delta += c.depth * 0.58 * peakNorm * peakNorm;
                craterIntensity = Math.max(
                  craterIntensity,
                  peakNorm * 0.95 * Math.pow(craterProminence, 0.55)
                );
              } else {
                craterIntensity = Math.max(
                  craterIntensity,
                  (0.35 + bowlNorm * 0.45) * (c.depth / 0.14) * Math.pow(craterProminence, 0.5)
                );
              }
              craterDelta += delta;
            } else if (u < 1.28) {
              const rimFactor =
                u <= 1.0 ? (u - 0.85) / 0.15 : Math.pow(1.0 - (u - 1.0) / 0.28, 2);
              craterDelta += c.depth * 0.52 * rimFactor;
              craterIntensity = Math.max(
                craterIntensity,
                rimFactor * 1.15 * Math.pow(craterProminence, 0.6)
              );
            }
          }
        }
        craterDeltaGrid[idx] = craterDelta;
        craterGrid[idx] = Math.min(1.8, craterIntensity);
      }

      if (surfaceCracks.length > 0) {
        let crackDelta = 0;
        let crackIntensity = 0;
        for (let k = 0; k < surfaceCracks.length; k++) {
          const ic = surfaceCracks[k];
          const rawPlaneDist = nx * ic.px + ny * ic.py + nz * ic.pz - ic.planeOffset;
          if (Math.abs(rawPlaneDist) < ic.halfWidthRad * 2.5 + ic.warpAmp * 1.6) {
            const projU = nx * ic.ux + ny * ic.uy + nz * ic.uz;
            const projV = nx * ic.vx + ny * ic.vy + nz * ic.vz;
            const alpha = Math.atan2(projV, projU);
            const absAlpha = Math.abs(alpha);
            if (absAlpha < ic.arcHalfSpanRad) {
              const taper = Math.min(1.0, (ic.arcHalfSpanRad - absAlpha) / 0.2);
              const warp =
                ic.warpAmp * Math.sin(alpha * ic.warpFreq + ic.warpPhase) +
                ic.warpAmp * 0.45 * Math.cos(alpha * ic.warpFreq * 2.3 - ic.warpPhase);
              const d = Math.abs(rawPlaneDist - warp);
              const w = d / ic.halfWidthRad;
              if (w < 1.0) {
                const chasm = 1.0 - w;
                crackDelta -= ic.depth * taper * Math.pow(chasm, 1.5);
                crackIntensity = Math.max(crackIntensity, chasm * taper);
              } else if (w < 2.15) {
                const ridgeNorm = 1.0 - Math.abs(w - 1.38) / 0.77;
                if (ridgeNorm > 0) {
                  crackDelta += ic.depth * 0.36 * taper * ridgeNorm * ridgeNorm;
                }
              }
            }
          }
        }
        if (!iconFastMode) {
          const crevasseField = Math.abs(sphericalFbm(lat * 2.4, lon * 2.4, seed + 1319, 3) - 0.5);
          if (crevasseField < 0.018) {
            const fineIntensity = (1.0 - crevasseField / 0.018) * 0.65;
            crackDelta -= 0.065 * fineIntensity;
            crackIntensity = Math.max(crackIntensity, fineIntensity);
          }
        }
        crackDeltaGrid[idx] = crackDelta;
        fractureGrid[idx] = Math.min(1.5, crackIntensity);
      }

      if (volcanoes.length > 0) {
        let volcDelta = 0;
        let volcVal = 0;
        for (let vIdx = 0; vIdx < volcanoes.length; vIdx++) {
          const v = volcanoes[vIdx];
          const dot = nx * v.cx + ny * v.cy + nz * v.cz;
          if (dot > v.cosConeRadius) {
            const angDist = Math.acos(Math.min(1, Math.max(-1, dot)));
            const u = angDist / v.coneRadiusRad;
            if (u < 1.0) {
              if (u < 0.24) {
                const calderaNorm = u / 0.24;
                volcDelta += v.coneHeight * (0.76 + 0.24 * calderaNorm * calderaNorm);
                volcVal = Math.max(volcVal, 1.5 + (1.0 - calderaNorm) * 0.5);
              } else {
                const slopeNorm = 1.0 - (u - 0.24) / 0.76;
                volcDelta += v.coneHeight * Math.pow(slopeNorm, 1.55);
                volcVal = Math.max(volcVal, slopeNorm * 0.95);
              }
            }
          }
        }
        if (volcVal > 0) {
          volcDeltaGrid[idx] = volcDelta;
          volcanoGrid[idx] = volcVal;
        }
      }
    }
  }

  if (pass1Step > 1) {
    interpolatePass1IconGrid(ctx);
  }

  const allElevations: number[] = [];
  if (!isNoSurface) {
    const rawSpan = Math.max(0.05, rawBaseMax - rawBaseMin);
    for (let i = 0; i < width * height; i++) {
      const uNorm = Math.max(0, Math.min(1, (rawBaseElevGrid[i] - rawBaseMin) / rawSpan));
      const shaped =
        uNorm < 0.5
          ? 0.5 * Math.pow(uNorm * 2, 1.12)
          : 1.0 - 0.5 * Math.pow((1.0 - uNorm) * 2, 1.18);
      rawBaseElevGrid[i] = shaped;

      let elev = 0.05 + shaped * 0.88 + craterDeltaGrid[i] + crackDeltaGrid[i];
      if (volcanoGrid[i] > 0) {
        elev = Math.max(elev + volcDeltaGrid[i], 0.58 + volcDeltaGrid[i] * 0.82);
      }
      hypsometry[i] = Math.max(0.01, Math.min(0.99, elev));
      allElevations.push(hypsometry[i]);
    }
    allElevations.sort((a, b) => a - b);
  }

  if (isDeepWaterOrIceShell) {
    ctx.seaLevelNormalized = 0.5;
  } else if (isWaterIceDominated) {
    ctx.seaLevelNormalized = 0.38;
  } else if (!isNoSurface && hasLiquid && allElevations.length > 0) {
    const splitIndex = Math.min(
      allElevations.length - 1,
      Math.floor(allElevations.length * coverageFrac)
    );
    ctx.seaLevelNormalized = allElevations[splitIndex];
  }

  return allElevations;
}
