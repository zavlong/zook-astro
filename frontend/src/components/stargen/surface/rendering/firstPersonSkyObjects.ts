/**
 * First-Person 3D Celestial Sky Objects (Stars, Limb-Darkened Host Star, Moons) &
 * Interactive Neighbor Goldberg Tile Horizon Beacons.
 */

import { getStarSpectralPalette } from '../../../../core/data/starPaletteData';
import type { PlanetarySurfaceModel } from '../surfaceGenMath';
import type { GoldbergPlanetaryTile } from '../goldbergTileGrid';
import type { FirstPersonNeighborEntry } from '../generation/firstPersonTerrainTypes';

export interface HorizonBeaconRect {
  x: number;
  y: number;
  w: number;
  h: number;
  tile: GoldbergPlanetaryTile;
}

export function renderFirstPersonSkyAndBeacons(params: {
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  camYaw: number;
  focalLen: number;
  clampedHorizon: number;
  sunAzimuth: number;
  sunAlt: number;
  radTOD: number;
  isNight: boolean;
  hasAtmosphere: boolean;
  pBarAtmo: number;
  surfaceModel: PlanetarySurfaceModel;
  neighborTiles: FirstPersonNeighborEntry[];
}): HorizonBeaconRect[] {
  const {
    ctx, W, H, camYaw, focalLen, clampedHorizon, sunAzimuth, sunAlt, radTOD,
    isNight, hasAtmosphere, pBarAtmo, surfaceModel, neighborTiles,
  } = params;

  const projectSkyAzAlt = (azRad: number, altRad: number) => {
    const dAz = ((azRad - camYaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    if (Math.abs(dAz) > Math.PI * 0.48) return null;
    return {
      sx: W * 0.5 + Math.tan(dAz) * focalLen,
      sy: clampedHorizon - Math.tan(altRad) * focalLen,
    };
  };

  if (!hasAtmosphere || isNight || pBarAtmo < 0.08) {
    const bgStarColors = ['#93c5fd', '#e0f2fe', '#fef9c3', '#fde047', '#fdba74', '#fca5a5'];
    const starCount = isNight || !hasAtmosphere ? 150 : 60;
    for (let i = 0; i < starCount; i++) {
      const sAz = (i * 2.39996) % (Math.PI * 2);
      const sAlt = 0.05 + ((i * 0.713) % 0.85);
      const sp = projectSkyAzAlt(sAz, sAlt);
      if (sp && sp.sy > 0 && sp.sy < clampedHorizon - 4) {
        ctx.fillStyle = bgStarColors[i % bgStarColors.length];
        ctx.globalAlpha = 0.35 + ((i * 19) % 65) / 100;
        const sz = i % 3 === 0 ? 1.6 : 1.0;
        ctx.fillRect(sp.sx, sp.sy, sz, sz);
      }
    }
    ctx.globalAlpha = 1.0;
  }

  if (!isNight) {
    const sunPos = projectSkyAzAlt(sunAzimuth + Math.cos(radTOD) * 0.8, Math.max(0.05, sunAlt * 0.75));
    if (sunPos && sunPos.sy < clampedHorizon + 20) {
      const starRad = Math.max(6.5, surfaceModel.starAngularDiameterDeg * 16);
      const starPal = getStarSpectralPalette({ Teff: surfaceModel.starTeff, colorHex: surfaceModel.starColorHex });

      const glare = ctx.createRadialGradient(sunPos.sx, sunPos.sy, starRad * 0.45, sunPos.sx, sunPos.sy, starRad * 5.5);
      glare.addColorStop(0, starPal.coreHex);
      glare.addColorStop(0.22, starPal.baseHex);
      glare.addColorStop(0.55, `${starPal.limbHex}55`);
      glare.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = glare;
      ctx.beginPath();
      ctx.arc(sunPos.sx, sunPos.sy, starRad * 5.5, 0, Math.PI * 2);
      ctx.fill();

      const discGrad = ctx.createRadialGradient(sunPos.sx - starRad * 0.2, sunPos.sy - starRad * 0.2, starRad * 0.08, sunPos.sx, sunPos.sy, starRad);
      discGrad.addColorStop(0, starPal.coreHex);
      discGrad.addColorStop(0.62, starPal.baseHex);
      discGrad.addColorStop(1, starPal.limbHex);

      ctx.save();
      ctx.beginPath();
      ctx.arc(sunPos.sx, sunPos.sy, starRad, 0, Math.PI * 2);
      ctx.fillStyle = discGrad;
      ctx.fill();
      ctx.clip();

      if (starPal.isBrownDwarf) {
        ctx.save();
        ctx.translate(sunPos.sx, sunPos.sy);
        ctx.rotate(-0.14);
        const bands = [
          { y: -0.68, h: 0.20, col: starPal.penumbraHex, alpha: 0.78 },
          { y: -0.34, h: 0.22, col: starPal.umbraHex, alpha: 0.72 },
          { y: -0.05, h: 0.16, col: starPal.faculaeHex, alpha: 0.42 },
          { y: 0.18, h: 0.24, col: starPal.penumbraHex, alpha: 0.80 },
          { y: 0.54, h: 0.20, col: starPal.umbraHex, alpha: 0.74 },
        ];
        for (const bd of bands) {
          ctx.fillStyle = bd.col;
          ctx.globalAlpha = bd.alpha;
          ctx.fillRect(-starRad * 1.2, bd.y * starRad, starRad * 2.4, bd.h * starRad);
        }
        ctx.restore();
        ctx.globalAlpha = 1.0;
      } else if (!starPal.isCompactRemnant && starPal.spotCoverage > 0.1) {
        const spotRot = radTOD * 0.18;
        const spots = [
          { dx: -0.28, dy: -0.18, r: 0.15, tilt: 0.25 },
          { dx: -0.11, dy: -0.22, r: 0.095, tilt: 0.2 },
          { dx: 0.32, dy: 0.22, r: 0.13, tilt: -0.3 },
          { dx: 0.45, dy: 0.18, r: 0.08, tilt: -0.25 },
        ];
        for (const sd of spots) {
          const sx = sunPos.sx + (sd.dx * Math.cos(spotRot) - sd.dy * 0.25 * Math.sin(spotRot)) * starRad;
          const sy = sunPos.sy + sd.dy * starRad;
          const sr = Math.max(1.1, sd.r * starRad * Math.min(1.25, 0.75 + starPal.spotCoverage * 0.3));
          ctx.fillStyle = starPal.faculaeHex; ctx.globalAlpha = 0.35;
          ctx.beginPath(); ctx.ellipse(sx, sy, sr * 1.45, sr * 1.1, sd.tilt, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = starPal.penumbraHex; ctx.globalAlpha = 0.82;
          ctx.beginPath(); ctx.ellipse(sx, sy, sr, sr * 0.76, sd.tilt, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = starPal.umbraHex; ctx.globalAlpha = 0.94;
          ctx.beginPath(); ctx.ellipse(sx, sy, sr * 0.52, sr * 0.4, sd.tilt, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1.0;
      }
      ctx.restore();
    }
  }

  surfaceModel.moonsInSky.forEach((m) => {
    const mPos = projectSkyAzAlt((m.azimuthDeg * Math.PI) / 180, (m.altitudeDeg * Math.PI) / 180);
    if (mPos && mPos.sy > 0 && mPos.sy < clampedHorizon - 6) {
      const rPx = Math.max(3.5, m.angularDiameterDeg * 15);
      ctx.save();
      ctx.fillStyle = m.visualColor;
      ctx.beginPath(); ctx.arc(mPos.sx, mPos.sy, rPx, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(5, 10, 20, 0.78)';
      ctx.beginPath(); ctx.arc(mPos.sx + rPx * (1 - m.phase * 2), mPos.sy, rPx, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  });

  const beacons: HorizonBeaconRect[] = [];
  ctx.save();
  ctx.font = 'bold 10px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < neighborTiles.length; i++) {
    const nb = neighborTiles[i];
    const bPos = projectSkyAzAlt((nb.azimuthDeg * Math.PI) / 180, 0.08);
    if (!bPos || bPos.sx < 45 || bPos.sx > W - 45) continue;

    const beaconY = Math.max(38, Math.min(H - 55, clampedHorizon - 28));
    const label = `${nb.compass} • ${nb.tile.biomeName}`;
    const tw = ctx.measureText(label).width + 18;
    const th = 18;
    const bx = bPos.sx - tw * 0.5;
    const by = beaconY - th * 0.5;

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(bPos.sx, beaconY + th * 0.5); ctx.lineTo(bPos.sx, Math.min(H - 20, beaconY + 24)); ctx.stroke();

    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    ctx.strokeStyle = nb.tile.biomeColor || '#38bdf8';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(bx, by, tw, th, 4); ctx.fill(); ctx.stroke();

    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(label, bPos.sx, beaconY);
    beacons.push({ x: bx, y: by, w: tw, h: th, tile: nb.tile });
  }
  ctx.restore();

  return beacons;
}
