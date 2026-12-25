/**
 * Zook Astro — Procedural Planetary Cityscape Panorama Renderer (Canvas2D)
 *
 * Pure rendering module: ZERO React, ZERO Three.js dependencies.
 */

import { getPlanetVisualColor } from '../../../core/data/starSystemHelpers';
import {
  type BeaconDot,
  type CityscapeRenderContext,
  type CityscapeScene,
  type ShuttleTrail,
  type StarDot,
  deriveSkyPalette,
  drawRidgeLine,
  fnv1a32,
  hexToRgb,
  lerpRgb,
  mulberry32,
  rgba,
} from './cityscapePalette';
import {
  drawBuildingLayer,
  drawGeodesicDomes,
  generateSkylineAndDomes,
} from './cityscapeBuildings';

export type { CityscapeRenderContext, CityscapeScene } from './cityscapePalette';

export function createCityscapeScene(
  ctx: CityscapeRenderContext,
  width: number,
  height: number
): CityscapeScene {
  const { report, planet, moon, starColorHex, districtSeed } = ctx;
  const isMoon = Boolean(moon);
  const body = moon || planet;
  const bodyClass = ((isMoon ? moon?.moonClass : planet.planetClass) || '').toLowerCase();
  const isNoSurface =
    !isMoon &&
    (planet.gasFrac >= 0.015 ||
      planet.massEarth >= 15 ||
      bodyClass.includes('gas giant') ||
      bodyClass.includes('ice giant') ||
      bodyClass.includes('supercritical') ||
      bodyClass.includes('steam'));
  const tempK = body.surfaceTempK ?? planet.T_eq ?? 288;
  const iceFrac = body.iceFrac ?? 0;
  const covPct = body.hydrosphere?.coveragePct ?? 0;
  const isIcy = !isNoSurface && (iceFrac >= 0.35 || tempK < 225 || bodyClass.includes('ice'));
  const isMolten =
    !isNoSurface &&
    (tempK >= 780 || bodyClass.includes('lava') || bodyClass.includes('molten'));
  const isOcean =
    !isNoSurface &&
    !isMolten &&
    (covPct >= 45 ||
      report.population.habitatMode.includes('Pelagic') ||
      report.population.habitatMode.includes('Archipelago') ||
      bodyClass.includes('ocean') ||
      bodyClass.includes('aquatic'));

  const seed = fnv1a32(
    `${report.stationName}|${report.designation}|${report.empire.id}|${districtSeed}`
  );
  const rng = mulberry32(seed);

  const staticBuffer = document.createElement('canvas');
  staticBuffer.width = Math.max(1, width);
  staticBuffer.height = Math.max(1, height);
  const g = staticBuffer.getContext('2d')!;

  const sky = deriveSkyPalette(planet, moon, starColorHex);
  const starRgb = hexToRgb(starColorHex || '#fff4e6');
  const empRgb = hexToRgb(report.empire.color || '#22d3ee');
  const surfRgb = hexToRgb(getPlanetVisualColor(planet) || '#475569');
  const des = report.designation;
  const horizonY = height * (isOcean ? 0.67 : 0.72);

  // 1. Atmospheric Sky Gradient
  const skyGrad = g.createLinearGradient(0, 0, 0, horizonY + 18);
  skyGrad.addColorStop(0, rgba(sky.zenith, 1));
  skyGrad.addColorStop(0.55, rgba(sky.mid, 1));
  skyGrad.addColorStop(1, rgba(sky.horizon, 1));
  g.fillStyle = skyGrad;
  g.fillRect(0, 0, width, height);

  // 2. Host Star Disc & Atmospheric Glow
  const sunX = width * (0.16 + rng() * 0.68);
  const sunY = height * (0.18 + rng() * 0.24);
  const sunR = Math.max(7, Math.min(20, height * 0.055));
  const sunHalo = g.createRadialGradient(sunX, sunY, sunR * 0.4, sunX, sunY, sunR * 6.5);
  sunHalo.addColorStop(0, rgba(lerpRgb(starRgb, [255, 255, 255], 0.55), 0.75));
  sunHalo.addColorStop(0.22, rgba(starRgb, 0.34));
  sunHalo.addColorStop(1, rgba(starRgb, 0));
  g.fillStyle = sunHalo;
  g.fillRect(0, 0, width, horizonY + 20);
  g.beginPath();
  g.arc(sunX, sunY, sunR, 0, Math.PI * 2);
  g.fillStyle = rgba(lerpRgb(starRgb, [255, 255, 255], 0.7), 0.95);
  g.fill();

  // 3. Sweeping Planetary Ring Arc
  if (!isMoon && planet.ringSystem) {
    g.save();
    g.translate(width * (0.45 + (rng() - 0.5) * 0.2), height * 1.15);
    g.rotate(-0.24 + (rng() - 0.5) * 0.14);
    for (let i = 0; i < 6; i++) {
      const rx = width * (0.72 + i * 0.045);
      const ry = height * (0.98 + i * 0.045);
      g.beginPath();
      g.ellipse(0, 0, rx, ry, 0, Math.PI * 1.08, Math.PI * 1.92);
      g.strokeStyle = rgba(lerpRgb(sky.horizon, [226, 232, 240], 0.6), 0.11 + (i % 2) * 0.08);
      g.lineWidth = 3 + (i % 3) * 2;
      g.stroke();
    }
    g.restore();
  }

  // 4. Parent Planet (if Moon) or Crescent Companion Moon
  if (isMoon || (planet.moons && planet.moons.length > 0)) {
    const mx = width * (sunX < width * 0.5 ? 0.68 + rng() * 0.16 : 0.16 + rng() * 0.18);
    const my = height * (0.2 + rng() * 0.16);
    const mr = isMoon ? Math.min(height * 0.26, 62) : Math.min(height * 0.11, 26);
    g.save();
    g.beginPath();
    g.arc(mx, my, mr, 0, Math.PI * 2);
    g.clip();
    const mGrad = g.createRadialGradient(
      mx - mr * 0.35,
      my - mr * 0.25,
      mr * 0.1,
      mx,
      my,
      mr * 1.1
    );
    const mCol = isMoon
      ? lerpRgb(surfRgb, sky.horizon, 0.3)
      : lerpRgb([148, 163, 184], sky.horizon, 0.35);
    mGrad.addColorStop(0, rgba(lerpRgb(mCol, [255, 255, 255], 0.32), 0.92));
    mGrad.addColorStop(0.65, rgba(mCol, 0.85));
    mGrad.addColorStop(1, rgba(sky.zenith, 0.92));
    g.fillStyle = mGrad;
    g.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
    const shadowDir = sunX < mx ? 1 : -1;
    g.beginPath();
    g.arc(mx + shadowDir * mr * 0.52, my + mr * 0.1, mr * 0.98, 0, Math.PI * 2);
    g.fillStyle = rgba(sky.zenith, 0.78);
    g.fill();
    g.restore();
  }

  // 5. Background Landscape / Clouds / Terrain Ridges
  if (isNoSurface) {
    for (let i = 0; i < 4; i++) {
      const cy = horizonY - 22 + i * 24;
      const bandCol = lerpRgb(
        surfRgb,
        i % 2 === 0 ? sky.horizon : sky.zenith,
        0.35 + i * 0.12
      );
      drawRidgeLine(g, width, cy, 18 + i * 5, rng, rgba(bandCol, 0.82), 0.35, height);
    }
  } else {
    const farRidgeCol = rgba(
      lerpRgb(isIcy ? [140, 185, 224] : isMolten ? [56, 26, 20] : surfRgb, sky.horizon, 0.58),
      0.88
    );
    const nearRidgeCol = rgba(
      lerpRgb(isIcy ? [52, 86, 124] : isMolten ? [34, 14, 12] : surfRgb, [10, 14, 24], 0.62),
      0.96
    );
    drawRidgeLine(g, width, horizonY, height * 0.2, rng, farRidgeCol, isIcy ? 1.5 : 0.9, height);
    if (!isOcean) {
      drawRidgeLine(
        g,
        width,
        horizonY + 12,
        height * 0.12,
        rng,
        nearRidgeCol,
        isIcy ? 1.7 : 1.05,
        height
      );
    }
    if (isMolten) {
      g.strokeStyle = 'rgba(255, 110, 28, 0.65)';
      g.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        let fx = width * (0.1 + rng() * 0.8);
        let fy = horizonY + 14 + rng() * 32;
        g.moveTo(fx, fy);
        for (let s = 0; s < 5; s++) {
          fx += (rng() - 0.5) * 44;
          fy += (rng() - 0.35) * 10;
          g.lineTo(fx, fy);
        }
        g.stroke();
      }
    }
  }

  const glowGrad = g.createLinearGradient(0, horizonY - 46, 0, horizonY + 26);
  glowGrad.addColorStop(0, rgba(empRgb, 0));
  glowGrad.addColorStop(0.65, rgba(lerpRgb(empRgb, [255, 224, 165], 0.45), 0.22));
  glowGrad.addColorStop(1, rgba(empRgb, 0));
  g.fillStyle = glowGrad;
  g.fillRect(0, horizonY - 46, width, 72);

  if (des === 'Capital') {
    const ex = width * (0.44 + (rng() - 0.5) * 0.16);
    g.strokeStyle = rgba(lerpRgb(empRgb, [255, 255, 255], 0.45), 0.48);
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(ex, 0);
    g.lineTo(ex, horizonY);
    g.stroke();
    g.strokeStyle = rgba(empRgb, 0.16);
    g.lineWidth = 8;
    g.stroke();
  }

  // 6. 3-Layer City Skyline + Domes
  const { buildings, domes } = generateSkylineAndDomes(report, rng);
  const beacons: BeaconDot[] = [];
  const layerParams = {
    g,
    width,
    height,
    horizonY,
    buildings,
    skyHorizon: sky.horizon,
    skyMid: sky.mid,
    empRgb,
    report,
    beacons,
  };

  drawBuildingLayer({ ...layerParams, layer: 0 });
  if (domes.length > 0) drawGeodesicDomes(g, domes, width, horizonY, empRgb);
  drawBuildingLayer({ ...layerParams, layer: 1 });
  drawBuildingLayer({ ...layerParams, layer: 2 });

  if (des === 'Mining Outpost' || des === 'Industrial Hub') {
    g.strokeStyle = '#94a3b8';
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(width * 0.12, horizonY + 10);
    g.lineTo(width * 0.36, horizonY - height * 0.34);
    g.stroke();
    const arc = g.createLinearGradient(width * 0.36, horizonY - height * 0.34, width * 0.54, 0);
    arc.addColorStop(0, 'rgba(56, 189, 248, 0.8)');
    arc.addColorStop(1, 'rgba(56, 189, 248, 0)');
    g.strokeStyle = arc;
    g.lineWidth = 1.8;
    g.beginPath();
    g.moveTo(width * 0.36, horizonY - height * 0.34);
    g.lineTo(width * 0.52, 0);
    g.stroke();
  }

  // 7. Foreground Ground Plane or Ocean Mirror Deck
  const groundRgb: [number, number, number] = isOcean
    ? lerpRgb(surfRgb, [6, 20, 42], 0.62)
    : isIcy
      ? [18, 34, 54]
      : isNoSurface
        ? lerpRgb(surfRgb, [10, 16, 30], 0.68)
        : [7, 11, 20];
  const gGrad = g.createLinearGradient(0, horizonY, 0, height);
  gGrad.addColorStop(0, rgba(lerpRgb(groundRgb, empRgb, 0.12), 0.96));
  gGrad.addColorStop(1, rgba([3, 6, 14], 1));
  g.fillStyle = gGrad;
  g.fillRect(0, horizonY, width, height - horizonY);

  if (isOcean || isIcy) {
    for (let i = 0; i < 42; i++) {
      const rx = rng() * width;
      const rw = 2 + rng() * 10;
      const rh = 10 + rng() * (height - horizonY - 12);
      g.fillStyle = rgba(lerpRgb(empRgb, [255, 224, 150], rng() * 0.7), 0.12 + rng() * 0.14);
      g.fillRect(rx, horizonY + 2, rw, rh * 0.72);
    }
  } else {
    g.strokeStyle = rgba(empRgb, 0.25);
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(0, horizonY + 4);
    g.lineTo(width, horizonY + 4);
    g.stroke();
  }

  const stars: StarDot[] = [];
  const starCount = Math.round(75 * sky.starVis);
  for (let i = 0; i < starCount; i++) {
    stars.push({
      x: rng(),
      y: rng() * (horizonY / height) * 0.78,
      r: 0.7 + rng() * 1.1,
      phase: rng() * Math.PI * 2,
      alpha: (0.35 + rng() * 0.65) * sky.starVis,
    });
  }

  const shuttles: ShuttleTrail[] = [];
  const shuttleCount = 4 + (des === 'Capital' || des === 'Industrial Hub' ? 3 : 0);
  for (let i = 0; i < shuttleCount; i++) {
    shuttles.push({
      y: 0.22 + rng() * 0.42,
      dir: rng() < 0.5 ? 1 : -1,
      speed: 0.045 + rng() * 0.085,
      phase: rng(),
      len: 18 + rng() * 24,
      color: rng() < 0.4 ? report.empire.color : '#fde68a',
    });
  }

  return {
    width,
    height,
    staticBuffer,
    stars,
    shuttles,
    beacons,
    hasWater: isOcean,
    horizonY,
    waterColor: rgba(lerpRgb(empRgb, [186, 230, 253], 0.55), 0.16),
    hasAurora: isIcy || (planet.magneticField?.hasActiveDynamo ?? false),
    auroraColor: isIcy ? '#34d399' : report.empire.color,
    empireColor: report.empire.color,
  };
}

export function drawCityscapeFrame(
  ctx: CanvasRenderingContext2D,
  scene: CityscapeScene,
  timeSec: number
): void {
  const { width, height } = scene;
  ctx.drawImage(scene.staticBuffer, 0, 0, width, height);

  if (scene.hasAurora) {
    ctx.save();
    ctx.globalAlpha = 0.09 + 0.04 * Math.sin(timeSec * 0.7);
    const aurGrad = ctx.createLinearGradient(0, 0, width, scene.horizonY * 0.55);
    aurGrad.addColorStop(0, 'rgba(52, 211, 153, 0)');
    aurGrad.addColorStop(0.5, scene.auroraColor);
    aurGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = aurGrad;
    ctx.beginPath();
    ctx.moveTo(0, scene.horizonY * 0.34);
    for (let i = 0; i <= 12; i++) {
      const px = (i / 12) * width;
      const py = scene.horizonY * 0.22 + Math.sin(timeSec * 0.9 + i * 0.75) * 14;
      ctx.lineTo(px, py);
    }
    ctx.lineTo(width, scene.horizonY * 0.48);
    ctx.lineTo(0, scene.horizonY * 0.48);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  for (let i = 0; i < scene.stars.length; i++) {
    const s = scene.stars[i];
    const twinkle = 0.55 + 0.45 * Math.sin(timeSec * 2.1 + s.phase);
    ctx.fillStyle = `rgba(241, 245, 249, ${(s.alpha * twinkle).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(s.x * width, s.y * height, s.r, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < scene.shuttles.length; i++) {
    const sh = scene.shuttles[i];
    const t = ((timeSec * sh.speed + sh.phase) % 1.2) - 0.1;
    const x = sh.dir === 1 ? t * width : (1 - t) * width;
    const y = sh.y * height;
    const grad = ctx.createLinearGradient(x - sh.dir * sh.len, y, x, y);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(1, sh.color);
    ctx.strokeStyle = grad;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x - sh.dir * sh.len, y);
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - 1, y - 1, 2.2, 2.2);
  }

  for (let i = 0; i < scene.beacons.length; i++) {
    const b = scene.beacons[i];
    const pulse = Math.pow(0.5 + 0.5 * Math.sin(timeSec * 3.8 + b.phase), 3);
    if (pulse < 0.25) continue;
    ctx.fillStyle = b.color;
    ctx.globalAlpha = pulse * 0.9;
    ctx.beginPath();
    ctx.arc(b.x, b.y, 1.8 + pulse * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  if (scene.hasWater) {
    ctx.fillStyle = scene.waterColor;
    for (let i = 0; i < 6; i++) {
      const ry = scene.horizonY + 8 + i * ((height - scene.horizonY - 12) / 6);
      const rx = ((Math.sin(timeSec * 0.8 + i * 1.9) * 0.5 + 0.5) * 0.4 + 0.1) * width;
      ctx.fillRect(rx, ry, width * (0.14 + (i % 2) * 0.08), 1.4);
    }
  }
}
