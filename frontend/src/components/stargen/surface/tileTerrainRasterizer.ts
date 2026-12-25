/**
 * tileTerrainRasterizer.ts
 * Software CPU Z-Buffer Rasterizer with Per-Pixel Texturing, Bump-Mapping,
 * Infinite Horizon Perspective Plane & Depth-Discontinuity Antialiasing
 */

import { FLAG_WATER, FLAG_LAVA, FLAG_ICE_SPEC } from './terrainNoise';
import { rasterizeHorizonPlaneAndAA } from './tileTerrainHorizonPass';

export interface LocalVertex {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
}

export interface LocalTri {
  v0: number;
  v1: number;
  v2: number;
}

export interface ProjectedVertex {
  sx: number;
  sy: number;
  persp: number;
  depth: number;
}

export interface TileTextureData {
  TEX_RES: number;
  texR: Uint8Array;
  texG: Uint8Array;
  texB: Uint8Array;
  texBumpX: Int8Array;
  texBumpZ: Int8Array;
  texFlags: Uint8Array;
  texCloudShadow: Uint8Array;
  MIP_RES: number;
  mipR: Uint8Array;
  mipG: Uint8Array;
  mipB: Uint8Array;
  mipBumpX: Int8Array;
  mipBumpZ: Int8Array;
}

export interface RasterizeTileTerrainOptions {
  ctx: CanvasRenderingContext2D;
  offCanvas: HTMLCanvasElement;
  zBuffer: Float32Array;
  colorBuffer: Uint32Array;
  imageData: ImageData;
  width: number;
  height: number;
  triangles: LocalTri[];
  vertices: LocalVertex[];
  projVerts: ProjectedVertex[];
  texData: TileTextureData;
  lighting: {
    lx: number;
    ly: number;
    lz: number;
    halfX: number;
    halfY: number;
    halfZ: number;
    isNight: boolean;
    verticalExag: number;
    cloudShadowStrength: number;
  };
  camera: {
    cx: number;
    cy: number;
    scale: number;
    camDist: number;
    sinY: number;
    cosY: number;
    sinP: number;
    cosP: number;
  };
  atmosphere: {
    hasAtmosphere: boolean;
    atmoDensityFactor: number;
    hazeRgb: [number, number, number];
    isTholinWorldSpec: boolean;
  };
}

export function rasterizeTileTerrain(opts: RasterizeTileTerrainOptions): void {
  const {
    zBuffer,
    colorBuffer,
    width: W,
    height: H,
    triangles,
    vertices,
    projVerts,
    texData,
    lighting,
    atmosphere,
  } = opts;

  zBuffer.fill(1e9);
  colorBuffer.fill(0);

  const { TEX_RES, texR, texG, texB, texBumpX, texBumpZ, texFlags, texCloudShadow } = texData;
  const { lx, ly, lz, halfX, halfY, halfZ, isNight, verticalExag, cloudShadowStrength } = lighting;
  const { atmoDensityFactor, hazeRgb, isTholinWorldSpec } = atmosphere;

  const nightDim = isNight ? 0.36 : 1.0;
  const texMax = TEX_RES - 1;

  // ============================================================================
  // Step 3A: Rasterize 3D terrain triangles strictly inside active Goldberg tile
  // ============================================================================
  for (let i = 0; i < triangles.length; i++) {
    const tri = triangles[i];
    const v0 = vertices[tri.v0];
    const v1 = vertices[tri.v1];
    const v2 = vertices[tri.v2];

    const p0 = projVerts[tri.v0];
    const p1 = projVerts[tri.v1];
    const p2 = projVerts[tri.v2];

    const x0 = p0.sx;
    const y0 = p0.sy;
    const x1 = p1.sx;
    const y1 = p1.sy;
    const x2 = p2.sx;
    const y2 = p2.sy;

    const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const maxX = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const maxY = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
    if (minX > maxX || minY > maxY) continue;

    const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    // Cull back-facing / underside triangles
    if (area <= 0.05) continue;
    const invArea = 1.0 / area;

    // Convert vertex [-1, +1] into texture space [0, texMax]
    const u0 = (v0.x * 0.5 + 0.5) * texMax;
    const tv0 = (v0.z * 0.5 + 0.5) * texMax;
    const u1 = (v1.x * 0.5 + 0.5) * texMax;
    const tv1 = (v1.z * 0.5 + 0.5) * texMax;
    const u2 = (v2.x * 0.5 + 0.5) * texMax;
    const tv2 = (v2.z * 0.5 + 0.5) * texMax;

    const d0 = p0.depth;
    const d1 = p1.depth;
    const d2 = p2.depth;

    const dw1dx = (y2 - y0) * invArea;
    const dw2dx = (y0 - y1) * invArea;

    for (let py = minY; py <= maxY; py++) {
      const sy = py + 0.5;
      const dx0 = minX + 0.5 - x0;
      const dy0 = sy - y0;

      let w1 = (dx0 * (y2 - y0) - (x2 - x0) * dy0) * invArea;
      let w2 = ((x1 - x0) * dy0 - dx0 * (y1 - y0)) * invArea;
      const rowOffset = py * W;

      for (let px = minX; px <= maxX; px++) {
        const w0 = 1.0 - w1 - w2;
        if (w0 >= -0.002 && w1 >= -0.002 && w2 >= -0.002) {
          const depth = w0 * d0 + w1 * d1 + w2 * d2;
          const pIdx = rowOffset + px;

          if (depth < zBuffer[pIdx]) {
            zBuffer[pIdx] = depth;

            // Interpolate texture coordinates (u, v) and sample with Hermite smoothstep filtering
            const tu = Math.max(0, Math.min(texMax - 0.001, w0 * u0 + w1 * u1 + w2 * u2));
            const tv = Math.max(0, Math.min(texMax - 0.001, w0 * tv0 + w1 * tv1 + w2 * tv2));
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

            const bx =
              (texBumpX[ti00] * tw00 + texBumpX[ti10] * tw10 + texBumpX[ti01] * tw01 + texBumpX[ti11] * tw11) *
              (1 / 64);
            const bz =
              (texBumpZ[ti00] * tw00 + texBumpZ[ti10] * tw10 + texBumpZ[ti01] * tw01 + texBumpZ[ti11] * tw11) *
              (1 / 64);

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

              // Combine Gouraud-interpolated macro terrain normal with per-pixel texture bump normal
              const mnx = (w0 * v0.nx + w1 * v1.nx + w2 * v2.nx) * verticalExag + bx * 0.42;
              const mny = w0 * v0.ny + w1 * v1.ny + w2 * v2.ny;
              const mnz = (w0 * v0.nz + w1 * v1.nz + w2 * v2.nz) * verticalExag + bz * 0.42;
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
              const diff = (0.30 + 0.78 * ndotl * shadowAtten) * nightDim;

              r *= diff;
              g *= diff;
              b *= diff;

              // Smoothly interpolated specular highlights on water wave facets & crystalline ice facets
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

              // Distance-based atmospheric aerial perspective haze
              if (atmoDensityFactor > 0) {
                const distNorm = Math.max(0, Math.min(1, (depth - 2.9) / 1.75));
                const fog = distNorm * atmoDensityFactor;
                r = r * (1 - fog) + hazeRgb[0] * fog;
                g = g * (1 - fog) + hazeRgb[1] * fog;
                b = b * (1 - fog) + hazeRgb[2] * fog;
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
        }
        w1 += dw1dx;
        w2 += dw2dx;
      }
    }
  }

  rasterizeHorizonPlaneAndAA(opts);
}
