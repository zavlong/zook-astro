/**
 * Zook Astro — 2D-Canvas Projected 3D Planetary Globe Renderer
 *
 * Rendering layer: projects a generated `PlanetarySurfaceModel` onto a 2D `<canvas>`
 * sphere with normal-mapped relief, rings, Fresnel atmospheric halo, and optional
 * Goldberg hex overlay. Zero generation of planetary models.
 */

import { RealisticPlanetBody } from '../../../../core/generation/realisticStarGen';
import { RealisticMoon } from '../../../../types/astrophysics';
import type { PlanetarySurfaceModel, SurfaceMapLayerType } from '../data/surfaceModelData';
import { evaluateSurfaceMapBilinear, evaluateSurfaceMapTexel } from '../surfaceGenMath';

function hash2D(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177);
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export interface RenderProjectedGlobeOptions {
  activeLayer?: SurfaceMapLayerType;
  showCloudsOverlay?: boolean;
  showGrid?: boolean;
  rotYaw?: number;
  rotPitch?: number;
  transparentBg?: boolean;
  includeRings?: boolean;
  selectedCoords?: { lat: number; lon: number } | null;
  goldbergOverlay?: {
    texelTileId: Uint16Array;
    cells: ReadonlyArray<{
      unitVec: [number, number, number];
      neighbors: number[];
      isPentagon: boolean;
    }>;
    selectedTileId?: number | null;
    hoveredTileId?: number | null;
  } | null;
}

/**
 * Projects the generated 360x180 planetary surface model onto a 3D sphere on a 2D canvas.
 */
export function renderSurfaceProjectedGlobeToCanvas(
  canvas: HTMLCanvasElement,
  surfaceModel: PlanetarySurfaceModel,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  options: RenderProjectedGlobeOptions = {}
): { cx: number; cy: number; R: number } {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const activeBody = moon || planet;
  const isMoon = Boolean(moon);
  const includeRings = options.includeRings ?? !isMoon;
  const hasRings = Boolean(!isMoon && includeRings && (planet.rings || surfaceModel.hasRings));
  const transparentBg = options.transparentBg ?? false;
  const activeLayer = options.activeLayer ?? 'satellite';
  const showCloudsOverlay = options.showCloudsOverlay ?? true;
  const showGrid = options.showGrid ?? false;
  const rotYaw = options.rotYaw ?? 0;
  const rotPitch = options.rotPitch ?? 0;

  const cx = W * 0.5;
  const cy = H * 0.5;
  const R = Math.min(W, H) * (hasRings ? 0.34 : transparentBg ? 0.44 : 0.41);

  if (!ctx) return { cx, cy, R };

  const img = ctx.createImageData(W, H);
  const data = img.data;

  const isBlankSurfaceLayer =
    surfaceModel.isNoSurface &&
    (activeLayer === 'biomes' ||
      activeLayer === 'topography' ||
      activeLayer === 'moisture' ||
      activeLayer === 'plates');

  const isTidallyLockedPlanet = !isMoon && (planet.spinState || '').includes('1:1');
  const lx = isTidallyLockedPlanet ? -0.52 : -0.58;
  const ly = isTidallyLockedPlanet ? -0.18 : -0.32;
  const lz = isTidallyLockedPlanet ? 0.835 : 0.748;

  const cosYaw = Math.cos(rotYaw);
  const sinYaw = Math.sin(rotYaw);
  const cosPitch = Math.cos(rotPitch);
  const sinPitch = Math.sin(rotPitch);

  const laX = lx * cosYaw - lz * sinYaw;
  const laZ = lx * sinYaw + lz * cosYaw;
  const lCamX = laX;
  const lCamY = ly * cosPitch + laZ * sinPitch;
  const lCamZ = -ly * sinPitch + laZ * cosPitch;

  const tiltDeg = activeBody.axialTiltDeg ?? 0;
  const tiltRad = (Math.max(0, Math.min(90, tiltDeg)) * Math.PI) / 180;
  const cTilt = Math.cos(tiltRad * 0.38);
  const sTilt = Math.sin(tiltRad * 0.38);

  const ringTiltRad = ((22 + (surfaceModel.seed % 18)) * Math.PI) / 180;
  const sinT = Math.sin(ringTiltRad);
  const cosT = Math.cos(ringTiltRad);
  const rInner = R * (planet.ringSystem ? planet.ringSystem.innerRadiusRp : 1.24);
  const rOuter = R * (planet.ringSystem ? Math.min(2.25, planet.ringSystem.outerRadiusRp) : 1.88);
  const rnaX = -sinT * -sinYaw;
  const rnaZ = -sinT * cosYaw;
  const rNormX = rnaX;
  const rNormY = cosT * cosPitch + rnaZ * sinPitch;
  const rNormZ = -cosT * sinPitch + rnaZ * cosPitch;

  const pBar = activeBody.pressureBar;
  const hasAtmoGlow = surfaceModel.isNoSurface || (pBar !== null && pBar !== undefined && pBar > 0.005);
  const atmoGlowRgb: [number, number, number] = surfaceModel.isSupercritical
    ? [72, 162, 248]
    : surfaceModel.isNoSurface
    ? surfaceModel.atmospherePalette.bandLightRgb
    : surfaceModel.atmospherePalette.atmoRgb[0] +
        surfaceModel.atmospherePalette.atmoRgb[1] +
        surfaceModel.atmospherePalette.atmoRgb[2] >
      30
    ? surfaceModel.atmospherePalette.atmoRgb
    : [88, 172, 252];
  const atmoGlowStrength = surfaceModel.isNoSurface
    ? 0.85
    : hasAtmoGlow
    ? Math.min(0.88, Math.max(0.22, 0.25 + surfaceModel.cloudOpacity * 0.65))
    : 0;

  const starHex = (surfaceModel.starColorHex || '#fff4e6').replace('#', '');
  const starNum = parseInt(starHex, 16) || 0xfff4e6;
  const starR = (starNum >> 16) & 255;
  const starG = (starNum >> 8) & 255;
  const starB = starNum & 255;

  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const pIdx = (py * W + px) * 4;
      const dx = px - cx;
      const dy = py - cy;
      const distSq = dx * dx + dy * dy;
      const dist = Math.sqrt(distSq);

      let bgR = 5;
      let bgG = 8;
      let bgB = 16;
      if (!transparentBg) {
        const starHash = hash2D(px, py, surfaceModel.seed);
        if (starHash > 0.9978) {
          const br = Math.round(140 + 115 * ((starHash - 0.9978) / 0.0022));
          bgR = br;
          bgG = br;
          bgB = Math.min(255, br + 20);
        }
      }

      let ringAlpha = 0;
      let ringR = 0;
      let ringG = 0;
      let ringB = 0;
      let ringZ = 0;

      if (hasRings) {
        const nzPlane = Math.abs(rNormZ) < 0.04 ? (rNormZ >= 0 ? 0.04 : -0.04) : rNormZ;
        ringZ = -(dx * rNormX + dy * rNormY) / nzPlane;
        const r3d = Math.sqrt(dx * dx + dy * dy + ringZ * ringZ);
        if (r3d >= rInner && r3d <= rOuter) {
          const u = (r3d - rInner) / (rOuter - rInner);
          const band1 = Math.sin(u * 28 + (surfaceModel.seed % 7)) * 0.5 + 0.5;
          const band2 = Math.sin(u * 74 + 1.7) * 0.5 + 0.5;
          const cassiniGap = Math.abs(u - 0.62) < 0.045 ? 0.12 : 1.0;
          const tau = surfaceModel.ringTau || 0.45;
          const baseRingAlpha = Math.max(0.18, Math.min(0.68, 0.18 + 0.42 * Math.sqrt(Math.min(1.2, tau / 1.5))));
          ringAlpha = baseRingAlpha * (0.45 + 0.35 * band1 + 0.2 * band2) * cassiniGap * Math.sin(u * Math.PI);

          const dotL = dx * lCamX + dy * lCamY + ringZ * lCamZ;
          const perpSq = Math.max(0, r3d * r3d - dotL * dotL);
          const shadowFactor =
            dotL < 0 && perpSq < R * R * 0.96
              ? Math.max(0.12, Math.min(1.0, (Math.sqrt(perpSq) - R * 0.86) / (R * 0.12)))
              : 1.0;

          const isIcyRing = (planet.rings || '').includes('Icy') || (planet.rings || '').includes('Major');
          ringR = (isIcyRing ? 215 : 182) * (0.78 + 0.22 * band1) * shadowFactor;
          ringG = (isIcyRing ? 208 : 158) * (0.78 + 0.22 * band1) * shadowFactor;
          ringB = (isIcyRing ? 195 : 132) * (0.78 + 0.22 * band1) * shadowFactor;
        }
      }

      if (dist > R) {
        const haloDist = (dist - R) / (R * 0.18);
        let haloAlpha = 0;
        if (hasAtmoGlow && haloDist < 1.0 && !isBlankSurfaceLayer) {
          const sunSide = Math.max(0.18, Math.min(1.0, ((dx / dist) * lCamX + (dy / dist) * lCamY + 0.4) * 0.85));
          haloAlpha = Math.pow(1 - haloDist, 2.3) * sunSide * atmoGlowStrength * 0.78;
        }

        if (transparentBg) {
          const totA = Math.max(0, Math.min(1, haloAlpha + ringAlpha * (1 - haloAlpha)));
          if (totA <= 0.01) {
            data[pIdx + 3] = 0;
            continue;
          }
          const outR = (atmoGlowRgb[0] * haloAlpha + ringR * ringAlpha * (1 - haloAlpha)) / totA;
          const outG = (atmoGlowRgb[1] * haloAlpha + ringG * ringAlpha * (1 - haloAlpha)) / totA;
          const outB = (atmoGlowRgb[2] * haloAlpha + ringB * ringAlpha * (1 - haloAlpha)) / totA;
          data[pIdx] = Math.round(outR);
          data[pIdx + 1] = Math.round(outG);
          data[pIdx + 2] = Math.round(outB);
          data[pIdx + 3] = Math.round(totA * 255);
          continue;
        } else {
          if (haloAlpha > 0) {
            bgR = Math.round(bgR + (atmoGlowRgb[0] - bgR) * haloAlpha);
            bgG = Math.round(bgG + (atmoGlowRgb[1] - bgG) * haloAlpha);
            bgB = Math.round(bgB + (atmoGlowRgb[2] - bgB) * haloAlpha);
          }
          if (ringAlpha > 0) {
            bgR = Math.round(bgR + (ringR - bgR) * ringAlpha);
            bgG = Math.round(bgG + (ringG - bgG) * ringAlpha);
            bgB = Math.round(bgB + (ringB - bgB) * ringAlpha);
          }
          data[pIdx] = bgR;
          data[pIdx + 1] = bgG;
          data[pIdx + 2] = bgB;
          data[pIdx + 3] = 255;
          continue;
        }
      }

      const nx = dx / R;
      const ny = -dy / R;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));

      const y1 = ny * cosPitch - nz * sinPitch;
      const z1 = ny * sinPitch + nz * cosPitch;
      const wx = nx * cosYaw + z1 * sinYaw;
      const wy = y1;
      const wz = -nx * sinYaw + z1 * cosYaw;

      const sx = wx * cTilt - wy * sTilt;
      const sy = Math.max(-1, Math.min(1, wx * sTilt + wy * cTilt));
      const sz = wz;

      const latDeg = (Math.asin(sy) * 180) / Math.PI;
      const lonDeg = (Math.atan2(sx, sz) * 180) / Math.PI;

      const mapX = (((lonDeg + 180) % 360) + 360) % 360;
      const mapY = Math.max(0, Math.min(179.0, 90 - latDeg));

      const texel =
        W <= 72
          ? evaluateSurfaceMapTexel(
              surfaceModel,
              Math.floor(mapX),
              Math.floor(mapY),
              activeLayer,
              showCloudsOverlay,
              activeLayer !== 'satellite'
            )
          : evaluateSurfaceMapBilinear(
              surfaceModel,
              mapX,
              mapY,
              activeLayer,
              showCloudsOverlay,
              activeLayer !== 'satellite'
            );

      if (isBlankSurfaceLayer) {
        data[pIdx] = texel.r;
        data[pIdx + 1] = texel.g;
        data[pIdx + 2] = texel.b;
        data[pIdx + 3] = 255;
        continue;
      }

      const globeCraterMult =
        !surfaceModel.isNoSurface && !texel.isWater && surfaceModel.cloudOpacity < 0.35
          ? 0.85 + 0.32 * (surfaceModel.craterProminence || 1.0)
          : 1.0;
      const bumpScale =
        (surfaceModel.isNoSurface
          ? 8
          : texel.isWater && !(surfaceModel.isMoltenWorld || surfaceModel.seaPalette.solventKey === 'Silicate Magma')
          ? 0
          : 38) * globeCraterMult;
      const bNx = wx - texel.dhdx * bumpScale * 0.45;
      const bNy = wy + texel.dhdy * bumpScale * 0.45;
      const bNz = wz;
      const bLen = Math.sqrt(bNx * bNx + bNy * bNy + bNz * bNz) || 1;

      const ndotl = (bNx * lx + bNy * ly + bNz * lz) / bLen;
      const smoothNdotL = wx * lx + wy * ly + wz * lz;

      const isDataLayer = activeLayer !== 'satellite' && activeLayer !== 'clouds';
      const ambientMin = isDataLayer ? 0.58 : 0.08;
      const atmoScatter = hasAtmoGlow ? 0.16 : 0.04;
      const diff = isDataLayer
        ? Math.max(ambientMin, Math.min(1.08, 0.68 + 0.38 * ndotl))
        : Math.max(ambientMin, Math.min(1.06, (ndotl + atmoScatter) / (1 + atmoScatter)));

      let litR = texel.r * diff * (0.84 + 0.16 * (starR / 255));
      let litG = texel.g * diff * (0.84 + 0.16 * (starG / 255));
      let litB = texel.b * diff * (0.84 + 0.16 * (starB / 255));

      if (activeLayer === 'satellite' && texel.isWater && smoothNdotL > 0) {
        const hx = lCamX;
        const hy = -lCamY;
        const hz = lCamZ + 1.0;
        const hLen = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1;
        const ndoth = Math.max(0, (nx * hx + ny * hy + nz * hz) / hLen);
        const cloudAtten = showCloudsOverlay ? Math.max(0.1, 1.0 - surfaceModel.cloudOpacity * 0.75) : 1.0;
        const spec = Math.pow(ndoth, 22) * 0.65 * cloudAtten;
        litR += 235 * spec;
        litG += 245 * spec;
        litB += 255 * spec;
      }

      if (texel.isSelfLuminous) {
        litR = Math.max(litR, texel.r * 0.92);
        litG = Math.max(litG, texel.g * 0.92);
        litB = Math.max(litB, texel.b * 0.92);
      }

      if (hasAtmoGlow && (activeLayer === 'satellite' || activeLayer === 'clouds')) {
        const fresnel = Math.pow(1 - nz, 2.5);
        const sunRim = Math.max(0.22, Math.min(0.95, (smoothNdotL + 0.48) * 0.78));
        const limbStrength = fresnel * sunRim * atmoGlowStrength * 0.82;
        litR = litR + (atmoGlowRgb[0] - litR) * limbStrength;
        litG = litG + (atmoGlowRgb[1] - litG) * limbStrength;
        litB = litB + (atmoGlowRgb[2] - litB) * limbStrength;
      }

      if (showGrid) {
        const nearParallel = Math.abs(((latDeg + 90) % 30) - 15) > 14.35;
        const nearMeridian = Math.abs(((lonDeg + 180) % 60) - 30) > 29.25;
        const nearEquator = Math.abs(latDeg) < 0.65;
        const nearPrime = Math.abs(lonDeg) < 0.65;
        if (nearEquator || nearPrime) {
          litR = litR * 0.6 + 56 * 0.4;
          litG = litG * 0.6 + 189 * 0.4;
          litB = litB * 0.6 + 248 * 0.4;
        } else if (nearParallel || nearMeridian) {
          litR = litR * 0.82 + 255 * 0.18;
          litG = litG * 0.82 + 255 * 0.18;
          litB = litB * 0.82 + 255 * 0.18;
        }
      }

      if (options.goldbergOverlay && !isBlankSurfaceLayer) {
        const gb = options.goldbergOverlay;
        const seedIdx = Math.floor(mapY) * 360 + Math.floor(mapX);
        const seedId = gb.texelTileId[seedIdx] || 0;
        const cells = gb.cells;
        let bestId = seedId;
        const sv = cells[seedId].unitVec;
        let bestDot = sx * sv[0] + sy * sv[1] + sz * sv[2];
        let secondId = seedId;
        let secondDot = -2;

        const nbs = cells[seedId].neighbors;
        for (let i = 0; i < nbs.length; i++) {
          const cid = nbs[i];
          const cv = cells[cid].unitVec;
          const dot = sx * cv[0] + sy * cv[1] + sz * cv[2];
          if (dot > bestDot) {
            secondDot = bestDot;
            secondId = bestId;
            bestDot = dot;
            bestId = cid;
          } else if (dot > secondDot) {
            secondDot = dot;
            secondId = cid;
          }
        }
        if (bestId !== seedId) {
          const nbs2 = cells[bestId].neighbors;
          for (let i = 0; i < nbs2.length; i++) {
            const cid = nbs2[i];
            if (cid === bestId) continue;
            const cv = cells[cid].unitVec;
            const dot = sx * cv[0] + sy * cv[1] + sz * cv[2];
            if (dot > bestDot) {
              secondDot = bestDot;
              secondId = bestId;
              bestDot = dot;
              bestId = cid;
            } else if (dot > secondDot) {
              secondDot = dot;
              secondId = cid;
            }
          }
        }

        const gap = Math.max(0, bestDot - secondDot);
        const isSelTile = bestId === gb.selectedTileId;
        const isHovTile = bestId === gb.hoveredTileId;
        const isSelBorder = gap < 0.0028 && (isSelTile || secondId === gb.selectedTileId);
        const isHovBorder = gap < 0.0025 && (isHovTile || secondId === gb.hoveredTileId);

        if (isSelBorder) {
          litR = litR * 0.2 + 56 * 0.8;
          litG = litG * 0.2 + 189 * 0.8;
          litB = litB * 0.2 + 248 * 0.8;
        } else if (isHovBorder) {
          litR = litR * 0.25 + 250 * 0.75;
          litG = litG * 0.25 + 204 * 0.75;
          litB = litB * 0.25 + 21 * 0.75;
        } else if (gap < 0.0019) {
          const isPent = cells[bestId].isPentagon;
          const bAlpha = isPent ? 0.42 : 0.28;
          litR = litR * (1 - bAlpha) + (isPent ? 251 : 226) * bAlpha;
          litG = litG * (1 - bAlpha) + (isPent ? 191 : 232) * bAlpha;
          litB = litB * (1 - bAlpha) + (isPent ? 36 : 240) * bAlpha;
        } else if (isSelTile) {
          litR = litR * 0.86 + 56 * 0.14;
          litG = litG * 0.86 + 189 * 0.14;
          litB = litB * 0.86 + 248 * 0.14;
        } else if (isHovTile) {
          litR = litR * 0.9 + 250 * 0.1;
          litG = litG * 0.9 + 204 * 0.1;
          litB = litB * 0.9 + 21 * 0.1;
        }
      }

      if (ringAlpha > 0 && ringZ > 0) {
        litR = litR + (ringR - litR) * ringAlpha;
        litG = litG + (ringG - litG) * ringAlpha;
        litB = litB + (ringB - litB) * ringAlpha;
      }

      data[pIdx] = Math.max(0, Math.min(255, Math.round(litR)));
      data[pIdx + 1] = Math.max(0, Math.min(255, Math.round(litG)));
      data[pIdx + 2] = Math.max(0, Math.min(255, Math.round(litB)));
      data[pIdx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  if (options.selectedCoords && !isBlankSurfaceLayer) {
    const sLatRad = (options.selectedCoords.lat * Math.PI) / 180;
    const sLonRad = (options.selectedCoords.lon * Math.PI) / 180;
    const psx = Math.cos(sLatRad) * Math.sin(sLonRad);
    const psy = Math.sin(sLatRad);
    const psz = Math.cos(sLatRad) * Math.cos(sLonRad);

    const wx = psx * cTilt + psy * sTilt;
    const wy = -psx * sTilt + psy * cTilt;
    const wz = psz;

    const x1 = wx * cosYaw - wz * sinYaw;
    const z1 = wx * sinYaw + wz * cosYaw;
    const camNx = x1;
    const camNy = wy * cosPitch + z1 * sinPitch;
    const camNz = -wy * sinPitch + z1 * cosPitch;

    if (camNz > 0.05) {
      const mPx = cx + camNx * R;
      const mPy = cy - camNy * R;
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(mPx, mPy, 5.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(mPx, mPy, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return { cx, cy, R };
}

/**
 * Inverse-projects a 2D pixel click/hover (px, py) on the 3D Globe canvas into planetary (lat, lon) degrees.
 */
export function pickLatLonFromProjectedGlobe(
  px: number,
  py: number,
  cx: number,
  cy: number,
  R: number,
  rotYaw: number,
  rotPitch: number,
  axialTiltDeg = 0
): { lat: number; lon: number } | null {
  const dx = px - cx;
  const dy = py - cy;
  const distSq = dx * dx + dy * dy;
  if (distSq > R * R) return null;

  const nx = dx / R;
  const ny = -dy / R;
  const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));

  const cosYaw = Math.cos(rotYaw);
  const sinYaw = Math.sin(rotYaw);
  const cosPitch = Math.cos(rotPitch);
  const sinPitch = Math.sin(rotPitch);

  const y1 = ny * cosPitch - nz * sinPitch;
  const z1 = ny * sinPitch + nz * cosPitch;
  const wx = nx * cosYaw + z1 * sinYaw;
  const wy = y1;
  const wz = -nx * sinYaw + z1 * cosYaw;

  const tiltRad = (Math.max(0, Math.min(90, axialTiltDeg)) * Math.PI) / 180;
  const cTilt = Math.cos(tiltRad * 0.38);
  const sTilt = Math.sin(tiltRad * 0.38);

  const sx = wx * cTilt - wy * sTilt;
  const sy = Math.max(-1, Math.min(1, wx * sTilt + wy * cTilt));
  const sz = wz;

  const lat = Math.round((Math.asin(sy) * 180) / Math.PI);
  const lon = Math.round((Math.atan2(sx, sz) * 180) / Math.PI);
  return { lat: Math.max(-90, Math.min(90, lat)), lon: Math.max(-180, Math.min(180, lon)) };
}
