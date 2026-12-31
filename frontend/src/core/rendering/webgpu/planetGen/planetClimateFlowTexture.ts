/**
 * Zook Astro — Spherical Winds & Currents Overlay Texture Builder (Globe 3D)
 *
 * Samples the solved 6-face `66×66` cube-sphere wind/SST anomaly field from
 * `PlanetClimateSim.readbackWindField()` and paints crisp directional chevrons
 * onto a transparent equirectangular `CanvasTexture` aligned strictly to
 * `THREE.SphereGeometry` UV coordinates so the Surface 3D Globe shows the exact
 * same wind belts & warm/cold ocean currents as the 2D Map overlay.
 */

import * as THREE from 'three';
import { CLIMATE_GRID_ALLOC, CLIMATE_GRID_INNER } from './planetClimateSim';
import type { PlanetParams } from './planetParams';
import { getSharedPlanetAtlas } from './sharedPlanetGpu';

function sampleCubeFieldBilinear(
  data: Float32Array,
  dx: number,
  dy: number,
  dz: number
): [number, number, number, number] {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const az = Math.abs(dz);
  let face = 4;
  let sc = 0;
  let tc = 0;
  let ma = 1;
  if (ax >= ay && ax >= az) {
    ma = ax;
    if (dx > 0) {
      face = 0;
      sc = -dz;
      tc = dy;
    } else {
      face = 1;
      sc = dz;
      tc = dy;
    }
  } else if (ay >= ax && ay >= az) {
    ma = ay;
    if (dy > 0) {
      face = 2;
      sc = dx;
      tc = -dz;
    } else {
      face = 3;
      sc = dx;
      tc = dz;
    }
  } else {
    ma = az;
    if (dz > 0) {
      face = 4;
      sc = dx;
      tc = dy;
    } else {
      face = 5;
      sc = -dx;
      tc = dy;
    }
  }

  const fu = ((sc / ma) * 0.5 + 0.5) * CLIMATE_GRID_INNER + 0.5;
  const fv = ((tc / ma) * 0.5 + 0.5) * CLIMATE_GRID_INNER + 0.5;
  const ix0 = Math.max(0, Math.min(CLIMATE_GRID_ALLOC - 2, Math.floor(fu)));
  const iy0 = Math.max(0, Math.min(CLIMATE_GRID_ALLOC - 2, Math.floor(fv)));
  const fx = Math.max(0, Math.min(1, fu - ix0));
  const fy = Math.max(0, Math.min(1, fv - iy0));

  const faceOffset = face * CLIMATE_GRID_ALLOC * CLIMATE_GRID_ALLOC * 4;
  const stride = CLIMATE_GRID_ALLOC * 4;
  const i00 = faceOffset + iy0 * stride + ix0 * 4;
  const i10 = i00 + 4;
  const i01 = i00 + stride;
  const i11 = i01 + 4;

  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (let c = 0; c < 4; c++) {
    const a = data[i00 + c] * (1 - fx) + data[i10 + c] * fx;
    const b = data[i01 + c] * (1 - fx) + data[i11 + c] * fx;
    out[c] = a * (1 - fy) + b * fy;
  }
  return out;
}

/**
 * Matches `THREE.SphereGeometry` parameterization:
 *   x = -cos(phi) * sin(theta), y = cos(theta), z = sin(phi) * sin(theta)
 *   where phi = u * 2*PI and theta = (1 - v) * PI = (py / H) * PI.
 */
function sphereUvToDir(u: number, canvasPyNorm: number): [number, number, number] {
  const phi = u * Math.PI * 2;
  const theta = canvasPyNorm * Math.PI;
  const sinT = Math.sin(theta);
  return [-Math.cos(phi) * sinT, Math.cos(theta), Math.sin(phi) * sinT];
}

function buildGlobeFlowCanvas(
  windData: Float32Array,
  hasOcean: boolean
): HTMLCanvasElement {
  const W = 1024;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.clearRect(0, 0, W, H);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const rows = 16;
  const cellH = H / rows;

  for (let r = 0; r < rows; r++) {
    const pyNorm = (r + 0.5) / rows;
    const theta = pyNorm * Math.PI;
    const lat = Math.PI * 0.5 - theta;
    const cosLat = Math.max(0.18, Math.cos(lat));
    const cols = Math.max(6, Math.round(32 * cosLat));
    const cy = (r + 0.5) * cellH;

    for (let c = 0; c < cols; c++) {
      const u = (c + 0.5) / cols;
      const cx = u * W;
      const [dx, dy, dz] = sphereUvToDir(u, pyNorm);
      const [wE, wN, sstAnom, landMask] = sampleCubeFieldBilinear(windData, dx, dy, dz);
      const spd = Math.hypot(wE, wN);
      if (spd < 0.04) continue;

      // Tangent-basis alignment with SphereGeometry increasing u (dphi > 0):
      //   d/dphi = (sin(phi)*sin(theta), 0, cos(phi)*sin(theta)) = cross((0,1,0), d) = East!
      // Wait: canvas +y goes SOUTH (increasing theta), so North is -y on canvas.
      const dirX = wE / spd;
      const dirY = -(wN / spd);
      // Scale horizontal extent by 1/cosLat on equirectangular canvas so chevrons stay round on the sphere!
      const lenPx = Math.min(cellH * 0.36, cellH * (0.20 + Math.min(spd, 1.2) * 0.14));
      const headLen = lenPx * 0.56;
      const headWing = lenPx * 0.36;

      const isOcean = hasOcean && landMask < 0.52;
      const anomMag = isOcean ? Math.abs(sstAnom) : 0;
      const anomBlend = anomMag > 1.5 ? Math.min(1, (anomMag - 1.5) / 4.5) : 0;
      const alpha = Math.min(0.92, 0.42 + Math.min(1, spd / 0.45) * 0.36 + anomBlend * 0.14);

      if (anomBlend > 0.15) {
        if (sstAnom > 0) {
          ctx.strokeStyle = `rgba(255, 133, 66, ${alpha.toFixed(2)})`;
        } else {
          ctx.strokeStyle = `rgba(61, 214, 255, ${alpha.toFixed(2)})`;
        }
      } else {
        ctx.strokeStyle = `rgba(230, 245, 255, ${alpha.toFixed(2)})`;
      }

      ctx.lineWidth = Math.max(1.8, 2.2 + anomBlend * 0.8);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1 / cosLat, 1);

      const x0 = -dirX * lenPx;
      const y0 = -dirY * lenPx;
      const x1 = dirX * lenPx;
      const y1 = dirY * lenPx;
      const px = -dirY;
      const py = dirX;

      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1 * 0.82, y1 * 0.82);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x1 - dirX * headLen + px * headWing, y1 - dirY * headLen + py * headWing);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x1 - dirX * headLen - px * headWing, y1 - dirY * headLen - py * headWing);
      ctx.stroke();
      ctx.restore();
    }
  }
  return canvas;
}

export async function createGlobeClimateFlowTexture(
  params: PlanetParams,
  hasLiquid: boolean
): Promise<THREE.CanvasTexture | null> {
  if (params.tectonicMode === 4) return null;
  const atlas = await getSharedPlanetAtlas();
  if (!atlas) return null;
  const windData = await atlas.climateSim.readbackWindField(params);
  if (!windData) return null;
  const canvas = buildGlobeFlowCanvas(windData, hasLiquid && params.seaLevel > 0.001);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}
