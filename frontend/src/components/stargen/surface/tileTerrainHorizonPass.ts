/**
 * tileTerrainHorizonPass.ts
 * Infinite horizon perspective plane pass + depth-discontinuity edge AA for tileTerrainRasterizer
 */

import { FLAG_WATER, FLAG_LAVA, FLAG_ICE_SPEC } from './terrainNoise';
import type { RasterizeTileTerrainOptions } from './tileTerrainRasterizer';

export function rasterizeHorizonPlaneAndAA(opts: RasterizeTileTerrainOptions): void {
  const {
    ctx,
    offCanvas,
    zBuffer,
    colorBuffer,
    imageData: imgData,
    width: W,
    height: H,
    texData,
    lighting,
    camera,
    atmosphere,
  } = opts;

  const { TEX_RES, texR, texG, texB, texBumpX, texBumpZ, texFlags, texCloudShadow, MIP_RES, mipR, mipG, mipB, mipBumpX, mipBumpZ } = texData;
  const { lx, ly, lz, halfX, halfY, halfZ, isNight, cloudShadowStrength } = lighting;
  const { cx, cy, scale, camDist, sinY, cosY, sinP, cosP } = camera;
  const { hasAtmosphere, atmoDensityFactor, hazeRgb, isTholinWorldSpec } = atmosphere;

  const nightDim = isNight ? 0.36 : 1.0;
  const texMax = TEX_RES - 1;
  const invScaleDist = 1.0 / (scale * camDist);
  const mipMax = MIP_RES - 1;

  for (let py = 0; py < H; py++) {
    const vs = (cy - (py + 0.5)) * invScaleDist;
    const denom = sinP - vs * cosP;
    if (denom <= 0.0015) continue;

    const z1 = (-vs * camDist) / denom;
    const camDepth = camDist - z1 * cosP;
    if (camDepth <= 1.15) continue;

    const rowOffset = py * W;
    const wxBase = z1 * sinY;
    const wzBase = z1 * cosY;
    const dwx = camDepth * invScaleDist * cosY;
    const dwz = -camDepth * invScaleDist * sinY;

    const mipBlend = Math.max(0, Math.min(1, (camDepth - 3.6) / 4.2));
    const bumpAtten = Math.max(0.15, 1.0 - Math.max(0, (camDepth - 3.4) / 7.5));

    const baseFog = atmoDensityFactor > 0 ? Math.max(0, Math.min(1, (camDepth - 2.9) / 8.5)) * atmoDensityFactor : 0;
    const horizonFade = Math.max(0, Math.min(1, (camDepth - 5.5) / 18.0));
    const totalFog = Math.min(0.96, baseFog + horizonFade * (1 - baseFog) * (hasAtmosphere ? 0.92 : 0.75));

    let wx = wxBase + (0.5 - cx) * dwx;
    let wz = wzBase + (0.5 - cx) * dwz;

    for (let px = 0; px < W; px++) {
      const pIdx = rowOffset + px;
      if (zBuffer[pIdx] === 1e9) {
        const twx = (((wx + 1) * 0.5) % 2 + 2) % 2;
        const signX = twx <= 1 ? 1 : -1;
        const fxMir = (twx <= 1 ? twx : 2 - twx) * 2 - 1;
        const twz = (((wz + 1) * 0.5) % 2 + 2) % 2;
        const signZ = twz <= 1 ? 1 : -1;
        const fzMir = (twz <= 1 ? twz : 2 - twz) * 2 - 1;

        const uNorm = fxMir * 0.5 + 0.5;
        const vNorm = fzMir * 0.5 + 0.5;

        const tu = Math.max(0, Math.min(texMax - 0.001, uNorm * texMax));
        const tv = Math.max(0, Math.min(texMax - 0.001, vNorm * texMax));
        const iu = tu | 0;
        const iv = tv | 0;
        const fu = tu - iu;
        const fv = tv - iv;
        const sfu = fu * fu * (3 - 2 * fu);
        const sfv = fv * fv * (3 - 2 * fv);

        const ti00 = iv * TEX_RES + iu;
        const ti10 = ti00 + 1;
        const ti01 = ti00 + TEX_RES;
        const ti11 = ti01 + 1;

        const tw00 = (1 - sfu) * (1 - sfv);
        const tw10 = sfu * (1 - sfv);
        const tw01 = (1 - sfu) * sfv;
        const tw11 = sfu * sfv;

        let r = texR[ti00] * tw00 + texR[ti10] * tw10 + texR[ti01] * tw01 + texR[ti11] * tw11;
        let g = texG[ti00] * tw00 + texG[ti10] * tw10 + texG[ti01] * tw01 + texG[ti11] * tw11;
        let b = texB[ti00] * tw00 + texB[ti10] * tw10 + texB[ti01] * tw01 + texB[ti11] * tw11;

        let bx =
          (texBumpX[ti00] * tw00 + texBumpX[ti10] * tw10 + texBumpX[ti01] * tw01 + texBumpX[ti11] * tw11) *
          (1 / 64) *
          signX;
        let bz =
          (texBumpZ[ti00] * tw00 + texBumpZ[ti10] * tw10 + texBumpZ[ti01] * tw01 + texBumpZ[ti11] * tw11) *
          (1 / 64) *
          signZ;

        if (mipBlend > 0.01) {
          const mtu = Math.max(0, Math.min(mipMax - 0.001, uNorm * mipMax));
          const mtv = Math.max(0, Math.min(mipMax - 0.001, vNorm * mipMax));
          const miu = mtu | 0;
          const miv = mtv | 0;
          const mfu = mtu - miu;
          const mfv = mtv - miv;
          const mi00 = miv * MIP_RES + miu;
          const mi10 = mi00 + 1;
          const mi01 = mi00 + MIP_RES;
          const mi11 = mi01 + 1;
          const mw00 = (1 - mfu) * (1 - mfv);
          const mw10 = mfu * (1 - mfv);
          const mw01 = (1 - mfu) * mfv;
          const mw11 = mfu * mfv;
          const mr = mipR[mi00] * mw00 + mipR[mi10] * mw10 + mipR[mi01] * mw01 + mipR[mi11] * mw11;
          const mg = mipG[mi00] * mw00 + mipG[mi10] * mw10 + mipG[mi01] * mw01 + mipG[mi11] * mw11;
          const mb = mipB[mi00] * mw00 + mipB[mi10] * mw10 + mipB[mi01] * mw01 + mipB[mi11] * mw11;
          const mbx =
            (mipBumpX[mi00] * mw00 + mipBumpX[mi10] * mw10 + mipBumpX[mi01] * mw01 + mipBumpX[mi11] * mw11) *
            (1 / 64) *
            signX;
          const mbz =
            (mipBumpZ[mi00] * mw00 + mipBumpZ[mi10] * mw10 + mipBumpZ[mi01] * mw01 + mipBumpZ[mi11] * mw11) *
            (1 / 64) *
            signZ;
          r = r * (1 - mipBlend) + mr * mipBlend;
          g = g * (1 - mipBlend) + mg * mipBlend;
          b = b * (1 - mipBlend) + mb * mipBlend;
          bx = bx * (1 - mipBlend) + mbx * mipBlend;
          bz = bz * (1 - mipBlend) + mbz * mipBlend;
        }

        const f00 = texFlags[ti00];
        const f10 = texFlags[ti10];
        const f01 = texFlags[ti01];
        const f11 = texFlags[ti11];
        const lavaW =
          ((f00 & FLAG_LAVA) ? tw00 : 0) +
          ((f10 & FLAG_LAVA) ? tw10 : 0) +
          ((f01 & FLAG_LAVA) ? tw01 : 0) +
          ((f11 & FLAG_LAVA) ? tw11 : 0);

        if (lavaW < 0.99) {
          const rawR = r;
          const rawG = g;
          const rawB = b;

          const mnx = bx * 0.42 * bumpAtten;
          const mny = 1.0;
          const mnz = bz * 0.42 * bumpAtten;
          const invN = 1.0 / (Math.hypot(mnx, mny, mnz) || 1);
          const nx = mnx * invN;
          const ny = mny * invN;
          const nz = mnz * invN;

          const ndotl = Math.max(0, nx * lx + ny * ly + nz * lz);
          const cShad =
            (texCloudShadow[ti00] * tw00 +
              texCloudShadow[ti10] * tw10 +
              texCloudShadow[ti01] * tw01 +
              texCloudShadow[ti11] * tw11) *
            (1 / 255) *
            cloudShadowStrength;
          const shadowAtten = 1.0 - cShad;
          const diff = (0.28 + 0.80 * ndotl * shadowAtten) * nightDim;
          r *= diff;
          g *= diff;
          b *= diff;

          if (!isNight) {
            const waterW =
              ((f00 & FLAG_WATER) ? tw00 : 0) +
              ((f10 & FLAG_WATER) ? tw10 : 0) +
              ((f01 & FLAG_WATER) ? tw01 : 0) +
              ((f11 & FLAG_WATER) ? tw11 : 0);
            const iceW =
              ((f00 & FLAG_ICE_SPEC) ? tw00 : 0) +
              ((f10 & FLAG_ICE_SPEC) ? tw10 : 0) +
              ((f01 & FLAG_ICE_SPEC) ? tw01 : 0) +
              ((f11 & FLAG_ICE_SPEC) ? tw11 : 0);
            if (waterW + iceW > 0.01) {
              const ndoth = Math.max(0, nx * halfX + ny * halfY + nz * halfZ);
              const isTholinSpec = waterW < 0.5 && isTholinWorldSpec;
              const specPow =
                waterW * (Math.pow(ndoth, 24) * 0.58) +
                iceW * (Math.pow(ndoth, 16) * (isTholinSpec ? 0.18 : 0.30));
              const spec = specPow * shadowAtten;
              r += (isTholinSpec ? 245 : 230) * spec;
              g += (isTholinSpec ? 185 : 244) * spec;
              b += (isTholinSpec ? 120 : 255) * spec;
            }
          }

          if (totalFog > 0) {
            r = r * (1 - totalFog) + hazeRgb[0] * totalFog;
            g = g * (1 - totalFog) + hazeRgb[1] * totalFog;
            b = b * (1 - totalFog) + hazeRgb[2] * totalFog;
          }

          if (lavaW > 0.01) {
            r = r * (1 - lavaW) + rawR * lavaW;
            g = g * (1 - lavaW) + rawG * lavaW;
            b = b * (1 - lavaW) + rawB * lavaW;
          }
        }

        const ir = r < 0 ? 0 : r > 255 ? 255 : r | 0;
        const ig = g < 0 ? 0 : g > 255 ? 255 : g | 0;
        const ib = b < 0 ? 0 : b > 255 ? 255 : b | 0;
        colorBuffer[pIdx] = (255 << 24) | (ib << 16) | (ig << 8) | ir;
      }
      wx += dwx;
      wz += dwz;
    }
  }

  for (let py = 1; py < H - 1; py++) {
    const row = py * W;
    for (let px = 1; px < W - 1; px++) {
      const idx = row + px;
      const c0 = colorBuffer[idx];
      if (c0 === 0) continue;
      const z0 = zBuffer[idx];
      const zU = zBuffer[idx - W];
      const zD = zBuffer[idx + W];
      const zL = zBuffer[idx - 1];
      const zR = zBuffer[idx + 1];

      if (
        Math.abs(z0 - zU) > 0.08 ||
        Math.abs(z0 - zD) > 0.08 ||
        Math.abs(z0 - zL) > 0.08 ||
        Math.abs(z0 - zR) > 0.08
      ) {
        const cU = colorBuffer[idx - W] || c0;
        const cD = colorBuffer[idx + W] || c0;
        const cL = colorBuffer[idx - 1] || c0;
        const cR = colorBuffer[idx + 1] || c0;
        const rAvg = ((c0 & 255) * 4 + (cU & 255) + (cD & 255) + (cL & 255) + (cR & 255)) >> 3;
        const gAvg = (((c0 >> 8) & 255) * 4 + ((cU >> 8) & 255) + ((cD >> 8) & 255) + ((cL >> 8) & 255) + ((cR >> 8) & 255)) >> 3;
        const bAvg = (((c0 >> 16) & 255) * 4 + ((cU >> 16) & 255) + ((cD >> 16) & 255) + ((cL >> 16) & 255) + ((cR >> 16) & 255)) >> 3;
        const a0 = (c0 >>> 24) & 255;
        const aU = (cU >>> 24) & 255;
        const aAvg = (a0 * 3 + aU) >> 2;
        colorBuffer[idx] = (aAvg << 24) | (bAvg << 16) | (gAvg << 8) | rAvg;
      }
    }
  }

  const offCtx = offCanvas.getContext('2d');
  if (offCtx) {
    offCtx.putImageData(imgData, 0, 0);
    ctx.drawImage(offCanvas, 0, 0);
  }
}
