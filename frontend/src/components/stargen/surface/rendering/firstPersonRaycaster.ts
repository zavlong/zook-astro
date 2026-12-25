/**
 * First-Person 3D Sky, Drifting Cloud Deck & Front-to-Back Terrain Raycaster + AA Pass.
 */

import { PlanetarySurfaceModel } from '../surfaceGenMath';
import type { GoldbergPlanetaryTile } from '../goldbergTileGrid';
import { FLAG_WATER, FLAG_LAVA, FLAG_ICE_SPEC, hexToRgb } from '../terrainNoise';
import {
  foldMirror,
  foldMirrorWithSign,
  type FirstPersonCameraState,
  type FirstPersonTerrainData,
} from '../generation/firstPersonTerrainTypes';

export function renderFirstPersonTerrainPass(params: {
  W: number;
  H: number;
  timeSec: number;
  cam: FirstPersonCameraState;
  terrainData: FirstPersonTerrainData;
  surfaceModel: PlanetarySurfaceModel;
  activeTile: GoldbergPlanetaryTile;
  showClouds: boolean;
  timeOfDayDeg: number;
  hasAtmosphere: boolean;
  pBarAtmo: number;
  colorBuffer: Uint32Array;
  zDepthBuffer: Float32Array;
  crestCovBuffer: Float32Array;
  aaTempBuffer: Uint32Array;
}): {
  focalLen: number;
  clampedHorizon: number;
  sunAzimuth: number;
  sunAlt: number;
  radTOD: number;
  isNight: boolean;
} {
  const {
    W, H, timeSec, cam, terrainData, surfaceModel, activeTile, showClouds,
    timeOfDayDeg, hasAtmosphere, pBarAtmo, colorBuffer, zDepthBuffer, crestCovBuffer, aaTempBuffer,
  } = params;

  const {
    TEX_RES, heightMap, texR, texG, texB, normXMap, normZMap, flagsMap, cloudMap,
    MIP1_RES, mip1R, mip1G, mip1B, mip1NX, mip1NZ,
    MIP2_RES, mip2R, mip2G, mip2B, mip2NX, mip2NZ,
  } = terrainData;
  const texMax = TEX_RES - 1;
  const mip1Max = MIP1_RES - 1;
  const mip2Max = MIP2_RES - 1;

  const sinYaw = Math.sin(cam.yaw);
  const cosYaw = Math.cos(cam.yaw);

  const radTOD = (timeOfDayDeg * Math.PI) / 180;
  const sunAlt = Math.sin(radTOD);
  const isNight = sunAlt < -0.05;
  const isSunset = Math.abs(sunAlt) < 0.25;

  const sunAzimuth = Math.PI * 0.35;
  const lxRaw = Math.cos(radTOD) * Math.sin(sunAzimuth);
  const lyRaw = Math.max(0.12, sunAlt * 0.88 + 0.18);
  const lzRaw = Math.cos(radTOD) * Math.cos(sunAzimuth);
  const lLen = Math.hypot(lxRaw, lyRaw, lzRaw) || 1;
  const lx = lxRaw / lLen, ly = lyRaw / lLen, lz = lzRaw / lLen;

  const skyTopRgb = !hasAtmosphere ? [3, 5, 10] : isNight ? [4, 7, 17] : isSunset ? [24, 26, 56] : hexToRgb(surfaceModel.skyColorHex);
  const skyHorizonRgb = !hasAtmosphere ? [8, 12, 22] : isNight ? [12, 20, 38] : isSunset ? [212, 112, 58] : hexToRgb(surfaceModel.skyHorizonHex);

  const focalLen = 488;
  const horizonYFloat = H * 0.52 + Math.tan(cam.pitch) * focalLen;
  const clampedHorizon = Math.max(-H, Math.min(H * 2, Math.round(horizonYFloat)));
  const clampedHorizonFloat = Math.max(-H, Math.min(H * 2, horizonYFloat));

  const cloudRgb = surfaceModel.atmospherePalette.cloudRgb;
  const nightCloudMult = isNight ? 0.38 : isSunset ? 0.88 : 1.0;
  const cTopR = Math.min(255, Math.round(cloudRgb[0] * nightCloudMult + (isSunset ? 32 : 14)));
  const cTopG = Math.min(255, Math.round(cloudRgb[1] * nightCloudMult - (isSunset ? 10 : 0)));
  const cTopB = Math.min(255, Math.round(cloudRgb[2] * nightCloudMult - (isSunset ? 28 : 0)));
  const cBaseR = Math.round(cTopR * 0.64), cBaseG = Math.round(cTopG * 0.66), cBaseB = Math.round(cTopB * 0.72);

  const windDriftX = timeSec * 0.018;
  const windDriftZ = timeSec * 0.011;

  const rayDirX = new Float32Array(W);
  const rayDirZ = new Float32Array(W);
  for (let sx = 0; sx < W; sx++) {
    const camSpaceX = (sx - W * 0.5) / focalLen;
    const rx = sinYaw + cosYaw * camSpaceX;
    const rz = cosYaw - sinYaw * camSpaceX;
    const rInv = 1.0 / Math.hypot(rx, rz);
    rayDirX[sx] = rx * rInv;
    rayDirZ[sx] = rz * rInv;
  }

  const sampleCloudAndTexBilinear = (wx: number, wz: number) => {
    const tu = (foldMirror(wx) * 0.5 + 0.5) * texMax;
    const tv = (foldMirror(wz) * 0.5 + 0.5) * texMax;
    const iu = tu | 0, iv = tv | 0, fu = tu - iu, fv = tv - iv;
    const sfu = fu * fu * (3 - 2 * fu), sfv = fv * fv * (3 - 2 * fv);
    const i00 = iv * TEX_RES + iu, i10 = iu < texMax ? i00 + 1 : i00, i01 = iv < texMax ? i00 + TEX_RES : i00, i11 = iu < texMax && iv < texMax ? i01 + 1 : i01;
    const w00 = (1 - sfu) * (1 - sfv), w10 = sfu * (1 - sfv), w01 = (1 - sfu) * sfv, w11 = sfu * sfv;
    return {
      cVal: cloudMap[i00] * w00 + cloudMap[i10] * w10 + cloudMap[i01] * w01 + cloudMap[i11] * w11,
      r: texR[i00] * w00 + texR[i10] * w10 + texR[i01] * w01 + texR[i11] * w11,
      g: texG[i00] * w00 + texG[i10] * w10 + texG[i01] * w01 + texG[i11] * w11,
      b: texB[i00] * w00 + texB[i10] * w10 + texB[i01] * w01 + texB[i11] * w11,
    };
  };

  const skyEndRow = Math.min(H, Math.max(0, clampedHorizon + 2));
  const pal = surfaceModel.atmospherePalette;
  const tileAtmoRgb = hexToRgb(activeTile.biomeColor || surfaceModel.skyHorizonHex);

  for (let py = 0; py < H; py++) {
    const rowOff = py * W;
    const dyHorizon = clampedHorizonFloat - py;

    if (surfaceModel.isNoSurface && py >= clampedHorizon) {
      const tAbyssCurve = Math.pow(Math.max(0, Math.min(1, (py - clampedHorizonFloat) / Math.max(1, H - clampedHorizonFloat))), 0.78);
      const midAtmoR = (skyHorizonRgb[0] * 0.45 + pal.atmoRgb[0] * 0.35 + tileAtmoRgb[0] * 0.20) * nightCloudMult;
      const midAtmoG = (skyHorizonRgb[1] * 0.45 + pal.atmoRgb[1] * 0.35 + tileAtmoRgb[1] * 0.20) * nightCloudMult;
      const midAtmoB = (skyHorizonRgb[2] * 0.45 + pal.atmoRgb[2] * 0.35 + tileAtmoRgb[2] * 0.20) * nightCloudMult;
      const deepR = (pal.bandDarkRgb[0] * 0.58 + pal.atmoRgb[0] * 0.28) * nightCloudMult;
      const deepG = (pal.bandDarkRgb[1] * 0.58 + pal.atmoRgb[1] * 0.28) * nightCloudMult;
      const deepB = (pal.bandDarkRgb[2] * 0.58 + pal.atmoRgb[2] * 0.28) * nightCloudMult;

      const ar = Math.max(0, Math.min(255, (midAtmoR + (deepR - midAtmoR) * tAbyssCurve) | 0));
      const ag = Math.max(0, Math.min(255, (midAtmoG + (deepG - midAtmoG) * tAbyssCurve) | 0));
      const ab = Math.max(0, Math.min(255, (midAtmoB + (deepB - midAtmoB) * tAbyssCurve) | 0));
      const baseAbyssPixel = (255 << 24) | (ab << 16) | (ag << 8) | ar;

      const dyDown = py - clampedHorizonFloat;
      if (showClouds && dyDown > 2) {
        const subDist1 = (0.16 * focalLen) / dyDown;
        const subDist2 = (0.42 * focalLen) / dyDown;
        if (subDist1 > 0.04 && subDist1 < 4.2) {
          const fade1 = Math.max(0, Math.min(1, 1.0 - (subDist1 - 0.3) / 3.9));
          const fade2 = subDist2 < 4.8 ? Math.max(0, Math.min(1, 1.0 - (subDist2 - 0.5) / 4.3)) : 0;
          for (let sx = 0; sx < W; sx++) {
            let pr = ar, pg = ag, pb = ab;
            if (fade2 > 0.02) {
              const s2 = sampleCloudAndTexBilinear(cam.x + rayDirX[sx] * subDist2 - windDriftX * 0.7, cam.z + rayDirZ[sx] * subDist2 + windDriftZ * 0.5);
              if (s2.cVal > 18) {
                const a2 = Math.min(0.78, s2.cVal * (1 / 255) * 0.72 * fade2);
                pr = (pr * (1 - a2) + (s2.r * 0.68 + pal.bandDarkRgb[0] * 0.32) * nightCloudMult * a2) | 0;
                pg = (pg * (1 - a2) + (s2.g * 0.68 + pal.bandDarkRgb[1] * 0.32) * nightCloudMult * a2) | 0;
                pb = (pb * (1 - a2) + (s2.b * 0.68 + pal.bandDarkRgb[2] * 0.32) * nightCloudMult * a2) | 0;
              }
            }
            const s1 = sampleCloudAndTexBilinear(cam.x + rayDirX[sx] * subDist1 + windDriftX * 1.1, cam.z + rayDirZ[sx] * subDist1 + windDriftZ * 0.8);
            if (s1.cVal > 10) {
              const cNorm1 = s1.cVal * (1 / 255);
              const a1 = Math.min(0.88, cNorm1 * 0.84 * fade1);
              const shade1 = 0.55 + 0.45 * cNorm1;
              pr = (pr * (1 - a1) + (s1.r * 0.75 + cTopR * 0.25) * shade1 * a1) | 0;
              pg = (pg * (1 - a1) + (s1.g * 0.75 + cTopG * 0.25) * shade1 * a1) | 0;
              pb = (pb * (1 - a1) + (s1.b * 0.75 + cTopB * 0.25) * shade1 * a1) | 0;
            }
            colorBuffer[rowOff + sx] = (255 << 24) | (Math.max(0, Math.min(255, pb)) << 16) | (Math.max(0, Math.min(255, pg)) << 8) | Math.max(0, Math.min(255, pr));
          }
          continue;
        }
      }
      colorBuffer.fill(baseAbyssPixel, rowOff, rowOff + W);
      continue;
    }

    const tCurve = Math.pow(clampedHorizonFloat > 0 ? Math.max(0, Math.min(1, py / clampedHorizonFloat)) : 1.0, 1.35);
    const sr = (skyTopRgb[0] + (skyHorizonRgb[0] - skyTopRgb[0]) * tCurve) | 0;
    const sg = (skyTopRgb[1] + (skyHorizonRgb[1] - skyTopRgb[1]) * tCurve) | 0;
    const sb = (skyTopRgb[2] + (skyHorizonRgb[2] - skyTopRgb[2]) * tCurve) | 0;
    const baseSkyPixel = (255 << 24) | (sb << 16) | (sg << 8) | sr;

    if (showClouds && hasAtmosphere && surfaceModel.cloudOpacity > 0.015 && py < skyEndRow && dyHorizon > 3) {
      const cloudDist = ((0.42 - cam.y) * focalLen) / dyHorizon;
      if (cloudDist > 0.05 && cloudDist < 3.8) {
        const distFade = Math.max(0, Math.min(1, 1.0 - (cloudDist - 0.4) / 3.4));
        const cloudAlphaScale = Math.min(0.88, surfaceModel.cloudOpacity * 0.85) * distFade;
        for (let sx = 0; sx < W; sx++) {
          const sc = sampleCloudAndTexBilinear(cam.x + rayDirX[sx] * cloudDist + windDriftX, cam.z + rayDirZ[sx] * cloudDist + windDriftZ);
          if (sc.cVal > 12) {
            const cNorm = sc.cVal * (1 / 255);
            const alpha = Math.min(0.86, cNorm * cloudAlphaScale);
            const shade = 0.45 + 0.55 * cNorm;
            const cr = surfaceModel.isNoSurface ? ((sc.r * 0.55 + cTopR * 0.45) * shade) | 0 : (cBaseR + (cTopR - cBaseR) * shade) | 0;
            const cg = surfaceModel.isNoSurface ? ((sc.g * 0.55 + cTopG * 0.45) * shade) | 0 : (cBaseG + (cTopG - cBaseG) * shade) | 0;
            const cb = surfaceModel.isNoSurface ? ((sc.b * 0.55 + cTopB * 0.45) * shade) | 0 : (cBaseB + (cTopB - cBaseB) * shade) | 0;
            colorBuffer[rowOff + sx] = (255 << 24) | (((sb * (1 - alpha) + cb * alpha) | 0) << 16) | (((sg * (1 - alpha) + cg * alpha) | 0) << 8) | ((sr * (1 - alpha) + cr * alpha) | 0);
          } else {
            colorBuffer[rowOff + sx] = baseSkyPixel;
          }
        }
        continue;
      }
    }
    colorBuffer.fill(baseSkyPixel, rowOff, rowOff + W);
  }

  if (!surfaceModel.isNoSurface) {
    zDepthBuffer.fill(1e9);
    crestCovBuffer.fill(1.0);

    const verticalScale = 0.6;
    const nightDim = isNight ? 0.36 : 1.0;
    const cloudShadowStrength = showClouds ? Math.min(0.45, surfaceModel.cloudOpacity * 0.52) : 0;
    const atmoHazeStrength = hasAtmosphere ? Math.min(0.85, 0.22 + surfaceModel.cloudOpacity * 0.45 + Math.min(0.25, pBarAtmo * 0.04)) : 0.08;
    const isTholinWorldSpec =
      surfaceModel.seaPalette.solventKey === 'NH3-H2O' ||
      surfaceModel.seaPalette.solventKey === 'CH4-C2H6' ||
      surfaceModel.compositionPalette.compositionLabel.includes('Tholin');
    const camYScaled = cam.y * verticalScale;

    const shadeWorldPoint = (wx: number, wz: number, zDist: number, rdx: number, rdz: number) => {
      const fxFold = foldMirrorWithSign(wx), fzFold = foldMirrorWithSign(wz);
      const uNorm = fxFold.val * 0.5 + 0.5, vNorm = fzFold.val * 0.5 + 0.5;
      const tu = uNorm * texMax, tv = vNorm * texMax;
      const iu = tu | 0, iv = tv | 0, fu = tu - iu, fv = tv - iv;
      const sfu = fu * fu * (3 - 2 * fu), sfv = fv * fv * (3 - 2 * fv);
      const i00 = iv * TEX_RES + iu, i10 = iu < texMax ? i00 + 1 : i00, i01 = iv < texMax ? i00 + TEX_RES : i00, i11 = iu < texMax && iv < texMax ? i01 + 1 : i01;
      const w00 = (1 - sfu) * (1 - sfv), w10 = sfu * (1 - sfv), w01 = (1 - sfu) * sfv, w11 = sfu * sfv;

      let r = texR[i00] * w00 + texR[i10] * w10 + texR[i01] * w01 + texR[i11] * w11;
      let g = texG[i00] * w00 + texG[i10] * w10 + texG[i01] * w01 + texG[i11] * w11;
      let b = texB[i00] * w00 + texB[i10] * w10 + texB[i01] * w01 + texB[i11] * w11;
      let rawNx = normXMap[i00] * w00 + normXMap[i10] * w10 + normXMap[i01] * w01 + normXMap[i11] * w11;
      let rawNz = normZMap[i00] * w00 + normZMap[i10] * w10 + normZMap[i01] * w01 + normZMap[i11] * w11;

      if (zDist > 0.28) {
        const mtu1 = uNorm * mip1Max, mtv1 = vNorm * mip1Max, miu1 = mtu1 | 0, miv1 = mtv1 | 0, mfu1 = mtu1 - miu1, mfv1 = mtv1 - miv1;
        const mi00 = miv1 * MIP1_RES + miu1, mi10 = miu1 < mip1Max ? mi00 + 1 : mi00, mi01 = miv1 < mip1Max ? mi00 + MIP1_RES : mi00, mi11 = miu1 < mip1Max && miv1 < mip1Max ? mi01 + 1 : mi01;
        const mw00 = (1 - mfu1) * (1 - mfv1), mw10 = mfu1 * (1 - mfv1), mw01 = (1 - mfu1) * mfv1, mw11 = mfu1 * mfv1;
        let mr = mip1R[mi00] * mw00 + mip1R[mi10] * mw10 + mip1R[mi01] * mw01 + mip1R[mi11] * mw11;
        let mg = mip1G[mi00] * mw00 + mip1G[mi10] * mw10 + mip1G[mi01] * mw01 + mip1G[mi11] * mw11;
        let mb = mip1B[mi00] * mw00 + mip1B[mi10] * mw10 + mip1B[mi01] * mw01 + mip1B[mi11] * mw11;
        let mnx = mip1NX[mi00] * mw00 + mip1NX[mi10] * mw10 + mip1NX[mi01] * mw01 + mip1NX[mi11] * mw11;
        let mnz = mip1NZ[mi00] * mw00 + mip1NZ[mi10] * mw10 + mip1NZ[mi01] * mw01 + mip1NZ[mi11] * mw11;

        if (zDist > 0.82) {
          const tMip2 = Math.min(1, (zDist - 0.82) / 0.85);
          const mtu2 = uNorm * mip2Max, mtv2 = vNorm * mip2Max, miu2 = mtu2 | 0, miv2 = mtv2 | 0, mfu2 = mtu2 - miu2, mfv2 = mtv2 - miv2;
          const m2i00 = miv2 * MIP2_RES + miu2, m2i10 = miu2 < mip2Max ? m2i00 + 1 : m2i00, m2i01 = miv2 < mip2Max ? m2i00 + MIP2_RES : m2i00, m2i11 = miu2 < mip2Max && miv2 < mip2Max ? m2i01 + 1 : m2i01;
          const m2w00 = (1 - mfu2) * (1 - mfv2), m2w10 = mfu2 * (1 - mfv2), m2w01 = (1 - mfu2) * mfv2, m2w11 = mfu2 * mfv2;
          mr = mr * (1 - tMip2) + (mip2R[m2i00] * m2w00 + mip2R[m2i10] * m2w10 + mip2R[m2i01] * m2w01 + mip2R[m2i11] * m2w11) * tMip2;
          mg = mg * (1 - tMip2) + (mip2G[m2i00] * m2w00 + mip2G[m2i10] * m2w10 + mip2G[m2i01] * m2w01 + mip2G[m2i11] * m2w11) * tMip2;
          mb = mb * (1 - tMip2) + (mip2B[m2i00] * m2w00 + mip2B[m2i10] * m2w10 + mip2B[m2i01] * m2w01 + mip2B[m2i11] * m2w11) * tMip2;
          mnx = mnx * (1 - tMip2) + (mip2NX[m2i00] * m2w00 + mip2NX[m2i10] * m2w10 + mip2NX[m2i01] * m2w01 + mip2NX[m2i11] * m2w11) * tMip2;
          mnz = mnz * (1 - tMip2) + (mip2NZ[m2i00] * m2w00 + mip2NZ[m2i10] * m2w10 + mip2NZ[m2i01] * m2w01 + mip2NZ[m2i11] * m2w11) * tMip2;
        }
        const tMip1 = Math.min(1, (zDist - 0.28) / 0.54);
        r = r * (1 - tMip1) + mr * tMip1; g = g * (1 - tMip1) + mg * tMip1; b = b * (1 - tMip1) + mb * tMip1;
        rawNx = rawNx * (1 - tMip1) + mnx * tMip1; rawNz = rawNz * (1 - tMip1) + mnz * tMip1;
      }

      const f00 = flagsMap[i00], f10 = flagsMap[i10], f01 = flagsMap[i01], f11 = flagsMap[i11];
      const lavaBlend = ((f00 & FLAG_LAVA) !== 0 ? w00 : 0) + ((f10 & FLAG_LAVA) !== 0 ? w10 : 0) + ((f01 & FLAG_LAVA) !== 0 ? w01 : 0) + ((f11 & FLAG_LAVA) !== 0 ? w11 : 0);
      const waterBlend = ((f00 & FLAG_WATER) !== 0 ? w00 : 0) + ((f10 & FLAG_WATER) !== 0 ? w10 : 0) + ((f01 & FLAG_WATER) !== 0 ? w01 : 0) + ((f11 & FLAG_WATER) !== 0 ? w11 : 0);

      if (lavaBlend > 0.5) {
        const pulse = Math.sin(wx * 45 + wz * 45 + timeSec * 3.5) * 18;
        return { r: Math.min(255, r + pulse), g: Math.min(255, Math.max(0, g + pulse * 0.8)), b };
      }

      const distNormAtten = 1.0 / (1.0 + Math.max(0, zDist - 0.35) * 0.85);
      let nx = rawNx * (1 / 42) * fxFold.sign * distNormAtten;
      let nz = rawNz * (1 / 42) * fzFold.sign * distNormAtten;
      const isWater = waterBlend > 0.5;
      if (isWater) {
        const waterWaveFade = Math.max(0.15, 1.0 - zDist * 0.38);
        nx += Math.sin(wx * 75 + wz * 45 + timeSec * 2.4) * 0.26 * waterWaveFade;
        nz += Math.cos(wx * 48 - wz * 68 - timeSec * 1.9) * 0.26 * waterWaveFade;
      } else if (zDist < 0.65) {
        const fade1 = 1.0 - zDist * (1 / 0.65), w1 = fade1 * fade1;
        const p1 = wx * 145.0 + wz * 95.0 + Math.sin(wz * 58.0 - wx * 42.0) * 1.2;
        const s1 = Math.sin(p1), c1 = Math.cos(p1);
        let s2 = 0, c2 = 0;
        if (zDist < 0.28) {
          const fade2 = 1.0 - zDist * (1 / 0.28), w2 = fade2 * fade2;
          const p2 = wx * 290.0 - wz * 235.0 + Math.cos(wx * 125.0 + wz * 110.0) * 0.9;
          s2 = Math.sin(p2) * w2; c2 = Math.cos(p2) * w2;
        }
        nx += c1 * 0.14 * w1 + c2 * 0.08;
        nz += s1 * 0.12 * w1 - s2 * 0.08;
        const microDelta = s1 * 4.2 * w1 + s2 * 2.6;
        r += microDelta * 1.04; g += microDelta * 0.98; b += microDelta * 0.90;
      }

      const invN = 1.0 / Math.hypot(nx, 1.0, nz);
      const nnx = nx * invN, nny = invN, nnz = nz * invN;
      const ndotl = Math.max(0, nnx * lx + nny * ly + nnz * lz);

      const ctu = (foldMirror(wx + windDriftX + 0.06) * 0.5 + 0.5) * texMax;
      const ctv = (foldMirror(wz + windDriftZ - 0.05) * 0.5 + 0.5) * texMax;
      const ciu = ctu | 0, civ = ctv | 0, cfu = ctu - ciu, cfv = ctv - civ;
      const ci00 = civ * TEX_RES + ciu, ci10 = ciu < texMax ? ci00 + 1 : ci00, ci01 = civ < texMax ? ci00 + TEX_RES : ci00, ci11 = ciu < texMax && civ < texMax ? ci01 + 1 : ci01;
      const cVal = cloudMap[ci00] * (1 - cfu) * (1 - cfv) + cloudMap[ci10] * cfu * (1 - cfv) + cloudMap[ci01] * (1 - cfu) * cfv + cloudMap[ci11] * cfu * cfv;
      const shadowAtten = 1.0 - cVal * (1 / 255) * cloudShadowStrength;

      const diff = (0.30 + 0.78 * ndotl * shadowAtten) * nightDim;
      r *= diff; g *= diff; b *= diff;

      if (!isNight && (isWater || (f00 & FLAG_ICE_SPEC) !== 0)) {
        const halfX = lx - rdx, halfY = ly + 0.25, halfZ = lz - rdz;
        const hInv = 1.0 / Math.hypot(halfX, halfY, halfZ);
        const ndoth = Math.max(0, nnx * halfX * hInv + nny * halfY * hInv + nnz * halfZ * hInv);
        const isTholinSpec = !isWater && isTholinWorldSpec;
        const spec = (isWater ? Math.pow(ndoth, 22) * 0.65 : Math.pow(ndoth, 14) * (isTholinSpec ? 0.18 : 0.32)) * shadowAtten * distNormAtten;
        r += (isTholinSpec ? 245 : 235) * spec; g += (isTholinSpec ? 185 : 245) * spec; b += (isTholinSpec ? 120 : 255) * spec;
      }

      const fog = Math.min(1, Math.pow(zDist / 2.65, 1.35) * atmoHazeStrength);
      return { r: r * (1 - fog) + skyHorizonRgb[0] * fog, g: g * (1 - fog) + skyHorizonRgb[1] * fog, b: b * (1 - fog) + skyHorizonRgb[2] * fog };
    };

    for (let sx = 0; sx < W; sx++) {
      const rdx = rayDirX[sx], rdz = rayDirZ[sx];
      let maxY = H - 1, zDist = 0.010, dz = 0.00095;
      let prevProjY = H, prevZDist = zDist, prevR = skyHorizonRgb[0], prevG = skyHorizonRgb[1], prevB = skyHorizonRgb[2], hasPrev = false;

      while (zDist < 2.65 && maxY >= 0) {
        const wx = cam.x + rdx * zDist, wz = cam.z + rdz * zDist;
        const tu = (foldMirror(wx) * 0.5 + 0.5) * texMax, tv = (foldMirror(wz) * 0.5 + 0.5) * texMax;
        const iu = tu | 0, iv = tv | 0, fu = tu - iu, fv = tv - iv;
        const sfu = fu * fu * (3 - 2 * fu), sfv = fv * fv * (3 - 2 * fv);
        const i00 = iv * TEX_RES + iu, i10 = iu < texMax ? i00 + 1 : i00, i01 = iv < texMax ? i00 + TEX_RES : i00, i11 = iu < texMax && iv < texMax ? i01 + 1 : i01;
        const hSample = (heightMap[i00] * (1 - sfu) * (1 - sfv) + heightMap[i10] * sfu * (1 - sfv) + heightMap[i01] * (1 - sfu) * sfv + heightMap[i11] * sfu * sfv) * verticalScale;
        const projY = clampedHorizonFloat - ((hSample - camYScaled) * focalLen) / zDist;
        const topY = Math.max(0, Math.floor(projY));

        if (topY <= maxY) {
          const cur = shadeWorldPoint(wx, wz, zDist, rdx, rdz);
          const span = maxY - topY + 1, projDenom = Math.max(0.35, prevProjY - projY);
          const useSubSpanDetail = hasPrev && span > 2 && zDist < 0.65 && prevProjY > projY;
          const topCoverage = Math.max(0.12, Math.min(1.0, topY + 1.0 - projY));

          for (let py = maxY; py >= topY; py--) {
            let pr = cur.r, pg = cur.g, pb = cur.b, pzHit = zDist;
            if (hasPrev && prevProjY > projY) {
              const tSpan = Math.max(0, Math.min(1, (py + 0.5 - projY) / projDenom));
              pzHit = zDist + (prevZDist - zDist) * tSpan;
              if (useSubSpanDetail) {
                const sub = shadeWorldPoint(cam.x + rdx * pzHit, cam.z + rdz * pzHit, pzHit, rdx, rdz);
                pr = sub.r; pg = sub.g; pb = sub.b;
              } else if (span > 1) {
                pr = cur.r + (prevR - cur.r) * tSpan; pg = cur.g + (prevG - cur.g) * tSpan; pb = cur.b + (prevB - cur.b) * tSpan;
              }
            }
            const pIdx = py * W + sx;
            colorBuffer[pIdx] = (255 << 24) | ((pb < 0 ? 0 : pb > 255 ? 255 : pb | 0) << 16) | ((pg < 0 ? 0 : pg > 255 ? 255 : pg | 0) << 8) | (pr < 0 ? 0 : pr > 255 ? 255 : pr | 0);
            zDepthBuffer[pIdx] = pzHit;
            if (py === topY) crestCovBuffer[pIdx] = topCoverage;
          }
          maxY = topY - 1; prevProjY = projY; prevZDist = zDist; prevR = cur.r; prevG = cur.g; prevB = cur.b; hasPrev = true;
        } else if (!hasPrev) {
          prevProjY = projY; prevZDist = zDist;
        }
        zDist += dz; dz += 0.000044;
      }
    }

    aaTempBuffer.set(colorBuffer);
    for (let py = 1; py < H - 1; py++) {
      const row = py * W;
      for (let px = 1; px < W - 1; px++) {
        const idx = row + px, z0 = zDepthBuffer[idx];
        if (z0 >= 1e8) continue;
        const zU = zDepthBuffer[idx - W], zD = zDepthBuffer[idx + W], zL = zDepthBuffer[idx - 1], zR = zDepthBuffer[idx + 1];
        const isUpperCrest = zU - z0 > 0.045;
        const isSideEdge = Math.abs(z0 - zL) > 0.045 || Math.abs(z0 - zR) > 0.045 || zD - z0 > 0.045;
        if (isUpperCrest || isSideEdge) {
          const c0 = aaTempBuffer[idx], cU = aaTempBuffer[idx - W], cD = aaTempBuffer[idx + W], cL = aaTempBuffer[idx - 1], cR = aaTempBuffer[idx + 1];
          let r0 = c0 & 255, g0 = (c0 >> 8) & 255, b0 = (c0 >> 16) & 255;
          if (isUpperCrest) {
            const bgW = (1.0 - crestCovBuffer[idx]) * 0.65;
            r0 = r0 * (1 - bgW) + (cU & 255) * bgW;
            g0 = g0 * (1 - bgW) + ((cU >> 8) & 255) * bgW;
            b0 = b0 * (1 - bgW) + ((cU >> 16) & 255) * bgW;
          }
          const rS = (r0 * 4 + (cU & 255) + (cD & 255) + (cL & 255) + (cR & 255) + 4) >> 3;
          const gS = (g0 * 4 + ((cU >> 8) & 255) + ((cD >> 8) & 255) + ((cL >> 8) & 255) + ((cR >> 8) & 255) + 4) >> 3;
          const bS = (b0 * 4 + ((cU >> 16) & 255) + ((cD >> 16) & 255) + ((cL >> 16) & 255) + ((cR >> 16) & 255) + 4) >> 3;
          colorBuffer[idx] = (255 << 24) | (bS << 16) | (gS << 8) | rS;
        }
      }
    }
  }

  return { focalLen, clampedHorizon, sunAzimuth, sunAlt, radTOD, isNight };
}
