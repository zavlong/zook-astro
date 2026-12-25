/**
 * Zook Astro — Orrery Planet & Moon Surface Texture Baker Web Worker
 *
 * Offloads `generatePlanetarySurfaceModel` and equirectangular texel baking off
 * the main UI thread, transferring `albedoBuf` & `dataBuf` zero-copy back to
 * `orreryPlanetTextures.ts`.
 */

import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
} from '../../../core/data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import {
  evaluateSurfaceMapBilinear,
  evaluateSurfaceMapTexel,
  generatePlanetarySurfaceModel,
} from '../surface/surfaceGenMath';
import { sampleCityLightValue } from './cityLightsTextureGen';

const SRC_WIDTH = 360;
const SRC_HEIGHT = 180;
const LO_WIDTH = 360;
const LO_HEIGHT = 180;
const HI_PLANET_WIDTH = 720;
const HI_PLANET_HEIGHT = 360;
const HI_MOON_WIDTH = 512;
const HI_MOON_HEIGHT = 256;

export interface OrreryTextureWorkerInMessage {
  requestId: number;
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  zone?: RealisticPlanetaryZone | null;
  stars?: RealisticStarNode[] | null;
  highRes: boolean;
}

export type OrreryTextureWorkerOutMessage =
  | {
      type: 'ok';
      requestId: number;
      albedoBuf: Uint8Array;
      dataBuf: Uint8Array;
      hasBump: boolean;
      width: number;
      height: number;
      highRes: boolean;
    }
  | { type: 'error'; requestId: number; message: string };

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function sampleGridBilinear(grid: Float32Array, gx: number, gy: number): number {
  const xFloor = Math.floor(gx);
  let x0 = xFloor % SRC_WIDTH;
  if (x0 < 0) x0 += SRC_WIDTH;
  const x1 = (x0 + 1) % SRC_WIDTH;
  const y0 = Math.max(0, Math.min(SRC_HEIGHT - 1, Math.floor(gy)));
  const y1 = Math.max(0, Math.min(SRC_HEIGHT - 1, y0 + 1));
  const fx = gx - xFloor;
  const fy = Math.max(0, Math.min(1, gy - y0));

  const r0 = y0 * SRC_WIDTH;
  const r1 = y1 * SRC_WIDTH;
  const v00 = grid[r0 + x0];
  const v10 = grid[r0 + x1];
  const v01 = grid[r1 + x0];
  const v11 = grid[r1 + x1];
  return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
}

const workerScope = self as unknown as {
  postMessage: (msg: OrreryTextureWorkerOutMessage, transfer?: Transferable[]) => void;
  onmessage: ((ev: MessageEvent<OrreryTextureWorkerInMessage>) => void) | null;
};

workerScope.onmessage = (ev: MessageEvent<OrreryTextureWorkerInMessage>) => {
  const { requestId, planet, moon, zone, stars, highRes } = ev.data;
  try {
    const isMoon = Boolean(moon);
    const width = highRes ? (isMoon ? HI_MOON_WIDTH : HI_PLANET_WIDTH) : LO_WIDTH;
    const height = highRes ? (isMoon ? HI_MOON_HEIGHT : HI_PLANET_HEIGHT) : LO_HEIGHT;
    const model = generatePlanetarySurfaceModel(planet, moon, zone, stars, !highRes);

    const pixelCount = width * height;
    const albedoBuf = new Uint8Array(pixelCount * 4);
    const dataBuf = new Uint8Array(pixelCount * 4);

    const hasBump = !model.isNoSurface;
    const isMolten = model.isMoltenWorld;
    const hasLiquid = model.hasLiquid;
    const seaLvl = model.seaLevelNormalized;
    const cloudOp = model.cloudOpacity;

    if (highRes) {
      for (let y = 0; y < height; y++) {
        const mapY = (y / height) * SRC_HEIGHT;
        const latRad = (0.5 - y / height) * Math.PI;
        const rowOff = y * width;
        for (let x = 0; x < width; x++) {
          const mapX = (x / width) * SRC_WIDTH;
          const lonRad = (x / width) * Math.PI * 2 - Math.PI;
          const pIdx = (rowOff + x) * 4;

          const texel = evaluateSurfaceMapBilinear(model, mapX, mapY, 'satellite', true, true);
          albedoBuf[pIdx] = clampByte(texel.r);
          albedoBuf[pIdx + 1] = clampByte(texel.g);
          albedoBuf[pIdx + 2] = clampByte(texel.b);
          albedoBuf[pIdx + 3] = 255;

          if (!hasBump) {
            dataBuf[pIdx] = 128;
            dataBuf[pIdx + 1] = 0;
            dataBuf[pIdx + 2] = 0;
            dataBuf[pIdx + 3] = 0;
          } else {
            const h = sampleGridBilinear(model.hypsometry, mapX, mapY);
            const cr = sampleGridBilinear(model.craterGrid, mapX, mapY);
            const fr = sampleGridBilinear(model.fractureGrid, mapX, mapY);
            const cl = sampleGridBilinear(model.cloudGrid, mapX, mapY);
            const vc = sampleGridBilinear(model.volcanoGrid, mapX, mapY);

            const bump = h + cr * 0.28 - fr * 0.38;
            const spec = !isMolten && hasLiquid && h < seaLvl ? clampByte((1 - cl * cloudOp) * 255) : 0;
            const emis = (isMolten && h <= seaLvl + 0.025) || vc > 1.0 ? 255 : 0;
            const bId =
              model.biomeGrid[Math.min(SRC_HEIGHT - 1, Math.floor(mapY)) * SRC_WIDTH + (Math.floor(mapX) % SRC_WIDTH)];
            const isGlacialIce = bId === 8 || bId === 13;
            const city = sampleCityLightValue(
              lonRad,
              latRad,
              h,
              seaLvl,
              hasLiquid,
              isMolten,
              cl * cloudOp,
              model.seed,
              model.isInvertedInsolation,
              isGlacialIce
            );

            dataBuf[pIdx] = clampByte(bump * 255);
            dataBuf[pIdx + 1] = spec;
            dataBuf[pIdx + 2] = emis;
            dataBuf[pIdx + 3] = clampByte(city * 255);
          }
        }
      }
    } else {
      for (let y = 0; y < LO_HEIGHT; y++) {
        const latRad = (0.5 - y / LO_HEIGHT) * Math.PI;
        const rowOff = y * LO_WIDTH;
        for (let x = 0; x < LO_WIDTH; x++) {
          const lonRad = (x / LO_WIDTH) * Math.PI * 2 - Math.PI;
          const idx = rowOff + x;
          const pIdx = idx * 4;

          const texel = evaluateSurfaceMapTexel(model, x, y, 'satellite', true, true);
          albedoBuf[pIdx] = clampByte(texel.r);
          albedoBuf[pIdx + 1] = clampByte(texel.g);
          albedoBuf[pIdx + 2] = clampByte(texel.b);
          albedoBuf[pIdx + 3] = 255;

          if (!hasBump) {
            dataBuf[pIdx] = 128;
            dataBuf[pIdx + 1] = 0;
            dataBuf[pIdx + 2] = 0;
            dataBuf[pIdx + 3] = 0;
          } else {
            const h = model.hypsometry[idx];
            const cr = model.craterGrid[idx];
            const fr = model.fractureGrid[idx];
            const cl = model.cloudGrid[idx];
            const bump = h + cr * 0.28 - fr * 0.38;
            const spec = !isMolten && hasLiquid && h < seaLvl ? clampByte((1 - cl * cloudOp) * 255) : 0;
            const emis = (isMolten && h <= seaLvl + 0.025) || model.volcanoGrid[idx] > 1.0 ? 255 : 0;
            const bId = model.biomeGrid[idx];
            const isGlacialIce = bId === 8 || bId === 13;
            const city = sampleCityLightValue(
              lonRad,
              latRad,
              h,
              seaLvl,
              hasLiquid,
              isMolten,
              cl * cloudOp,
              model.seed,
              model.isInvertedInsolation,
              isGlacialIce
            );

            dataBuf[pIdx] = clampByte(bump * 255);
            dataBuf[pIdx + 1] = spec;
            dataBuf[pIdx + 2] = emis;
            dataBuf[pIdx + 3] = clampByte(city * 255);
          }
        }
      }
    }

    workerScope.postMessage(
      { type: 'ok', requestId, albedoBuf, dataBuf, hasBump, width, height, highRes },
      [albedoBuf.buffer, dataBuf.buffer]
    );
  } catch (err) {
    workerScope.postMessage({
      type: 'error',
      requestId,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
