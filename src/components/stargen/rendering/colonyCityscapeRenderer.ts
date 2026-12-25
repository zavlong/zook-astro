/**
 * Zook Astro — Procedural Planetary Cityscape Panorama Renderer (Canvas2D)
 *
 * Pure rendering module: ZERO React, ZERO Three.js dependencies.
 * Generates a deterministic, world-authentic sci-fi colony skyline driven by
 * the host world's atmosphere, star spectrum, rings/moons, surface/solvent,
 * habitat mode, colony designation, urbanization, and empire phenotype/color.
 */

import type { ColonyStatusReport } from '../../../core/generation/colonyStatsGen';
import type { RealisticPlanetBody } from '../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../types/astrophysics';
import { getPlanetVisualColor } from '../../../core/generation/realisticStarGen';

export interface CityscapeRenderContext {
  report: ColonyStatusReport;
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  starColorHex: string;
  districtSeed: number;
}

interface StarDot {
  x: number;
  y: number;
  r: number;
  phase: number;
  alpha: number;
}

interface ShuttleTrail {
  y: number;
  dir: 1 | -1;
  speed: number;
  phase: number;
  len: number;
  color: string;
}

interface BeaconDot {
  x: number;
  y: number;
  phase: number;
  color: string;
}

interface BuildingSpec {
  layer: 0 | 1 | 2;
  x: number; // normalized [0..1]
  w: number; // normalized
  h: number; // normalized
  style: 'tower' | 'needle' | 'ziggurat' | 'organic' | 'crystal' | 'monolith' | 'pylon' | 'silo' | 'gantry' | 'observatory';
  accent: boolean;
  windowsSeed: number;
  hasBridgeToNext?: boolean;
}

interface DomeSpec {
  x: number;
  r: number; // normalized width fraction
  isAgri: boolean;
  hasTower: boolean;
}

export interface CityscapeScene {
  width: number;
  height: number;
  staticBuffer: HTMLCanvasElement;
  stars: StarDot[];
  shuttles: ShuttleTrail[];
  beacons: BeaconDot[];
  hasWater: boolean;
  horizonY: number;
  waterColor: string;
  hasAurora: boolean;
  auroraColor: string;
  empireColor: string;
}

function fnv1a32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const c = (hex || '#38bdf8').replace('#', '');
  const f = c.length === 3 ? `${c[0]}${c[0]}${c[1]}${c[1]}${c[2]}${c[2]}` : c;
  const n = parseInt(f, 16);
  if (Number.isNaN(n)) return [56, 189, 248];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgba(rgb: [number, number, number], a: number): string {
  return `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${a.toFixed(3)})`;
}

function lerpRgb(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function deriveSkyPalette(
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  starColorHex: string
): { zenith: [number, number, number]; mid: [number, number, number]; horizon: [number, number, number]; starVis: number } {
  const body = moon || planet;
  const pBar = body.pressureBar ?? 0;
  const gases = body.gases || {};
  const star = hexToRgb(starColorHex || '#fff4e6');

  if (pBar < 0.008) {
    return {
      zenith: [2, 4, 12],
      mid: [6, 10, 24],
      horizon: lerpRgb([18, 26, 46], star, 0.14),
      starVis: 1.0,
    };
  }

  const fCO2 = gases.CO2 ?? 0;
  const fCH4 = gases.CH4 ?? 0;
  const fSO2 = (gases.SO2 ?? 0) + (gases.H2S ?? 0) + (gases.H2SO4 ?? 0);
  const fN2 = gases.N2 ?? 0;

  let z: [number, number, number] = [10, 20, 48];
  let m: [number, number, number] = [24, 52, 92];
  let h: [number, number, number] = [120, 165, 208];

  if (fSO2 > 0.18) {
    z = [28, 22, 10];
    m = [76, 58, 18];
    h = [184, 152, 74];
  } else if (fCH4 > 0.08 && fN2 > 0.4) {
    z = [26, 16, 12];
    m = [86, 46, 22];
    h = [196, 126, 62];
  } else if (fCH4 > 0.08) {
    z = [6, 24, 38];
    m = [16, 72, 96];
    h = [86, 178, 198];
  } else if (fCO2 > 0.35) {
    z = pBar > 4 ? [36, 22, 10] : [28, 14, 16];
    m = pBar > 4 ? [96, 62, 26] : [86, 42, 34];
    h = pBar > 4 ? [208, 156, 86] : [188, 112, 82];
  }

  // Push toward atmospheric twilight so city lights gleam warmly!
  z = lerpRgb(z, [4, 8, 20], 0.55);
  m = lerpRgb(m, [8, 16, 34], 0.38);
  h = lerpRgb(h, star, 0.24);
  const starVis = Math.max(0.18, Math.min(0.92, 1.0 - Math.min(1, pBar / 2.2) * 0.62));
  return { zenith: z, mid: m, horizon: h, starVis };
}

function drawRidgeLine(
  ctx: CanvasRenderingContext2D,
  w: number,
  baseY: number,
  amp: number,
  rng: () => number,
  color: string,
  jagged = 1.0,
  closeBottomY = 0
) {
  ctx.beginPath();
  ctx.moveTo(0, closeBottomY || baseY + 120);
  const steps = 42;
  let h = 0.4;
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * w;
    h += (rng() - 0.5) * 0.55 * jagged;
    h = Math.max(0.05, Math.min(1.0, h));
    const ridgePeak = Math.sin((i / steps) * Math.PI * (2.5 + jagged)) * 0.25 + 0.25;
    const y = baseY - (h * 0.72 + ridgePeak * 0.28) * amp;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, closeBottomY || baseY + 120);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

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
  const hydro = body.hydrosphere;
  const covPct = hydro?.coveragePct ?? 0;
  const isIcy = !isNoSurface && (iceFrac >= 0.35 || tempK < 225 || bodyClass.includes('ice'));
  const isMolten = !isNoSurface && (tempK >= 780 || bodyClass.includes('lava') || bodyClass.includes('molten'));
  const isOcean =
    !isNoSurface &&
    !isMolten &&
    (covPct >= 45 ||
      report.population.habitatMode.includes('Pelagic') ||
      report.population.habitatMode.includes('Archipelago') ||
      bodyClass.includes('ocean') ||
      bodyClass.includes('aquatic'));

  const seed = fnv1a32(`${report.stationName}|${report.designation}|${report.empire.id}|${districtSeed}`);
  const rng = mulberry32(seed);

  const staticBuffer = document.createElement('canvas');
  staticBuffer.width = Math.max(1, width);
  staticBuffer.height = Math.max(1, height);
  const g = staticBuffer.getContext('2d')!;

  const sky = deriveSkyPalette(planet, moon, starColorHex);
  const starRgb = hexToRgb(starColorHex || '#fff4e6');
  const empRgb = hexToRgb(report.empire.color || '#22d3ee');
  const surfRgb = hexToRgb(getPlanetVisualColor(planet) || '#475569');
  const phen = report.empire.phenotype.id;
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
    const my = height * (0.20 + rng() * 0.16);
    const mr = isMoon ? Math.min(height * 0.26, 62) : Math.min(height * 0.11, 26);
    g.save();
    g.beginPath();
    g.arc(mx, my, mr, 0, Math.PI * 2);
    g.clip();
    const mGrad = g.createRadialGradient(mx - mr * 0.35, my - mr * 0.25, mr * 0.1, mx, my, mr * 1.1);
    const mCol = isMoon ? lerpRgb(surfRgb, sky.horizon, 0.3) : lerpRgb([148, 163, 184], sky.horizon, 0.35);
    mGrad.addColorStop(0, rgba(lerpRgb(mCol, [255, 255, 255], 0.32), 0.92));
    mGrad.addColorStop(0.65, rgba(mCol, 0.85));
    mGrad.addColorStop(1, rgba(sky.zenith, 0.92));
    g.fillStyle = mGrad;
    g.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
    // Crescent shadow
    const shadowDir = sunX < mx ? 1 : -1;
    g.beginPath();
    g.arc(mx + shadowDir * mr * 0.52, my + mr * 0.1, mr * 0.98, 0, Math.PI * 2);
    g.fillStyle = rgba(sky.zenith, 0.78);
    g.fill();
    g.restore();
  }

  // 5. Background Landscape / Clouds / Terrain Ridges
  if (isNoSurface) {
    // Multi-layered gas giant cloud deck beneath hovering aerostat city
    for (let i = 0; i < 4; i++) {
      const cy = horizonY - 22 + i * 24;
      const bandCol = lerpRgb(surfRgb, i % 2 === 0 ? sky.horizon : sky.zenith, 0.35 + i * 0.12);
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
    drawRidgeLine(g, width, horizonY, height * 0.20, rng, farRidgeCol, isIcy ? 1.5 : 0.9, height);
    if (!isOcean) {
      drawRidgeLine(g, width, horizonY + 12, height * 0.12, rng, nearRidgeCol, isIcy ? 1.7 : 1.05, height);
    }
    if (isMolten) {
      // Glowing magma fissures along volcanic valley floor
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

  // Horizon city glow haze
  const glowGrad = g.createLinearGradient(0, horizonY - 46, 0, horizonY + 26);
  glowGrad.addColorStop(0, rgba(empRgb, 0));
  glowGrad.addColorStop(0.65, rgba(lerpRgb(empRgb, [255, 224, 165], 0.45), 0.22));
  glowGrad.addColorStop(1, rgba(empRgb, 0));
  g.fillStyle = glowGrad;
  g.fillRect(0, horizonY - 46, width, 72);

  // Orbital Elevator Tether on Capital worlds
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

  // 6. Generate 3-Layer City Skyline
  const urbanFactor = Math.max(0.35, report.population.urbanizationPct / 100);
  const needsDomes =
    report.population.habitatMode.includes('Dome') ||
    report.population.habitatMode.includes('Thermal Vault') ||
    des === 'Agri-World' ||
    des === 'Research Station' ||
    des === 'Military Station';
  const isIndustrial = des === 'Industrial Hub' || des === 'Mining Outpost';
  const isMilitary = des === 'Military Station';

  const pickStyle = (): BuildingSpec['style'] => {
    if (isMilitary && rng() < 0.62) return rng() < 0.5 ? 'ziggurat' : 'monolith';
    if (isIndustrial && rng() < 0.48) return rng() < 0.5 ? 'silo' : 'gantry';
    if (des === 'Research Station' && rng() < 0.42) return 'observatory';
    if (phen === 'lithoid') return rng() < 0.65 ? 'crystal' : 'ziggurat';
    if (phen === 'plantoid' || phen === 'fungoid') return rng() < 0.6 ? 'organic' : 'needle';
    if (phen === 'synthetic') return rng() < 0.65 ? 'monolith' : 'tower';
    if (phen === 'energy') return rng() < 0.6 ? 'pylon' : 'needle';
    const r = rng();
    return r < 0.34 ? 'tower' : r < 0.58 ? 'needle' : r < 0.8 ? 'ziggurat' : 'monolith';
  };

  const buildings: BuildingSpec[] = [];
  for (let layer = 0 as 0 | 1 | 2; layer <= 2; layer = (layer + 1) as 0 | 1 | 2) {
    const count = Math.round((layer === 0 ? 18 : layer === 1 ? 14 : 10) * (0.65 + urbanFactor * 0.55));
    const maxH = (layer === 0 ? 0.22 : layer === 1 ? 0.34 : 0.46) * (0.72 + urbanFactor * 0.45);
    for (let i = 0; i < count; i++) {
      const centerBias = 1 - Math.abs((i + 0.5) / count - 0.5) * 1.45;
      const x = Math.max(0.02, Math.min(0.98, (i + 0.15 + rng() * 0.7) / count));
      const w = (layer === 0 ? 0.018 : layer === 1 ? 0.026 : 0.036) * (0.65 + rng() * 1.05);
      const h = Math.max(0.06, maxH * (0.35 + rng() * 0.65) * (0.55 + Math.max(0, centerBias) * 0.65));
      buildings.push({
        layer,
        x,
        w,
        h,
        style: pickStyle(),
        accent: rng() < 0.38,
        windowsSeed: Math.floor(rng() * 1e6),
        hasBridgeToNext: layer >= 1 && rng() < 0.24,
      });
    }
  }

  // Generate domes if applicable
  const domes: DomeSpec[] = [];
  if (needsDomes) {
    const dCount = des === 'Agri-World' ? 4 : des === 'Research Station' ? 2 : 3;
    for (let i = 0; i < dCount; i++) {
      domes.push({
        x: 0.18 + (i / Math.max(1, dCount - 1)) * 0.64 + (rng() - 0.5) * 0.08,
        r: (0.055 + rng() * 0.045) * (des === 'Agri-World' ? 1.15 : 1.0),
        isAgri: des === 'Agri-World',
        hasTower: rng() < 0.75,
      });
    }
  }

  const beacons: BeaconDot[] = [];

  // Draw buildings layer by layer
  const drawLayer = (layer: 0 | 1 | 2) => {
    const baseY = horizonY + layer * 4;
    const bodyBaseRgb: [number, number, number] =
      layer === 0
        ? lerpRgb(sky.horizon, [15, 23, 42], 0.72)
        : layer === 1
        ? lerpRgb(sky.mid, [9, 14, 28], 0.78)
        : [7, 11, 22];

    const lb = buildings.filter((b) => b.layer === layer).sort((a, b) => a.x - b.x);
    lb.forEach((b, idx) => {
      const bx = b.x * width;
      const bw = Math.max(10, b.w * width);
      const bh = Math.max(14, b.h * height);
      const topY = baseY - bh;
      const bRng = mulberry32(b.windowsSeed);

      // Building silhouette
      g.fillStyle = rgba(bodyBaseRgb, layer === 0 ? 0.85 : 0.96);
      if (b.style === 'needle') {
        g.beginPath();
        g.moveTo(bx - bw * 0.5, baseY);
        g.lineTo(bx - bw * 0.22, topY + bh * 0.25);
        g.lineTo(bx, topY - bh * 0.18);
        g.lineTo(bx + bw * 0.22, topY + bh * 0.25);
        g.lineTo(bx + bw * 0.5, baseY);
        g.closePath();
        g.fill();
        beacons.push({ x: bx, y: topY - bh * 0.18, phase: bRng() * 6.28, color: report.empire.color });
      } else if (b.style === 'crystal') {
        g.beginPath();
        g.moveTo(bx - bw * 0.48, baseY);
        g.lineTo(bx - bw * 0.56, topY + bh * 0.35);
        g.lineTo(bx - bw * 0.08, topY);
        g.lineTo(bx + bw * 0.54, topY + bh * 0.28);
        g.lineTo(bx + bw * 0.42, baseY);
        g.closePath();
        g.fill();
      } else if (b.style === 'organic') {
        g.beginPath();
        g.moveTo(bx - bw * 0.58, baseY);
        g.quadraticCurveTo(bx - bw * 0.32, topY + bh * 0.3, bx, topY);
        g.quadraticCurveTo(bx + bw * 0.32, topY + bh * 0.3, bx + bw * 0.58, baseY);
        g.closePath();
        g.fill();
      } else if (b.style === 'ziggurat') {
        const tiers = 3;
        for (let t = 0; t < tiers; t++) {
          const frac = 1 - t * 0.24;
          const th = bh / tiers;
          g.fillRect(bx - (bw * frac) / 2, baseY - th * (t + 1), bw * frac, th + 1);
        }
      } else if (b.style === 'silo') {
        g.fillRect(bx - bw * 0.45, topY + bh * 0.14, bw * 0.9, bh * 0.86);
        g.beginPath();
        g.ellipse(bx, topY + bh * 0.14, bw * 0.45, bw * 0.22, 0, Math.PI, Math.PI * 2);
        g.fill();
      } else if (b.style === 'gantry') {
        g.fillRect(bx - bw * 0.48, topY, 3, bh);
        g.fillRect(bx + bw * 0.48 - 3, topY, 3, bh);
        g.fillRect(bx - bw * 0.55, topY + 6, bw * 1.1, 4);
        g.strokeStyle = rgba(bodyBaseRgb, 0.95);
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(bx - bw * 0.45, topY + 10);
        g.lineTo(bx + bw * 0.45, baseY - 10);
        g.moveTo(bx + bw * 0.45, topY + 10);
        g.lineTo(bx - bw * 0.45, baseY - 10);
        g.stroke();
      } else if (b.style === 'observatory') {
        g.fillRect(bx - bw * 0.44, topY + bh * 0.28, bw * 0.88, bh * 0.72);
        g.beginPath();
        g.arc(bx, topY + bh * 0.28, bw * 0.44, Math.PI, Math.PI * 2);
        g.fill();
        // Telemetry spire beam
        const beam = g.createLinearGradient(bx, topY - 48, bx, topY + 8);
        beam.addColorStop(0, 'rgba(56, 189, 248, 0)');
        beam.addColorStop(1, 'rgba(56, 189, 248, 0.45)');
        g.fillStyle = beam;
        g.fillRect(bx - 1.5, topY - 48, 3, 52);
      } else {
        g.fillRect(bx - bw * 0.5, topY, bw, bh);
        if (b.style === 'pylon') {
          g.strokeStyle = rgba(empRgb, 0.7);
          g.lineWidth = 2;
          g.beginPath();
          g.ellipse(bx, topY - 5, bw * 0.36, 3.5, 0, 0, Math.PI * 2);
          g.stroke();
        }
      }

      // Skybridge between neighboring towers
      if (b.hasBridgeToNext && lb[idx + 1] && Math.abs(lb[idx + 1].x - b.x) < 0.08) {
        const nx = lb[idx + 1].x * width;
        const ny = baseY - Math.min(bh, lb[idx + 1].h * height) * 0.55;
        g.strokeStyle = rgba(lerpRgb(empRgb, [226, 232, 240], 0.35), 0.55);
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(bx, ny);
        g.lineTo(nx, ny);
        g.stroke();
      }

      // Illuminated window grid
      const winCol =
        des === 'Agri-World'
          ? 'rgba(134, 239, 172, 0.72)'
          : des === 'Research Station'
          ? 'rgba(125, 211, 252, 0.72)'
          : des === 'Mining Outpost'
          ? 'rgba(251, 191, 36, 0.72)'
          : rgba(lerpRgb([255, 218, 138], empRgb, b.accent ? 0.45 : 0.08), 0.78);
      if (b.style !== 'gantry' && layer >= 1) {
        const cols = Math.max(2, Math.floor(bw / 5.5));
        const rows = Math.max(3, Math.floor(bh / 7));
        g.fillStyle = winCol;
        for (let r = 1; r < rows - 1; r++) {
          if (bRng() < 0.25) continue;
          for (let c = 0; c < cols; c++) {
            if (bRng() < 0.56) continue;
            const wx = bx - bw * 0.36 + (c / Math.max(1, cols - 1)) * bw * 0.72;
            const wy = topY + bh * 0.16 + (r / rows) * bh * 0.74;
            g.fillRect(wx, wy, 2.2, 2.4);
          }
        }
      }

      // Empire accent stripe
      if (b.accent && layer >= 1) {
        g.fillStyle = rgba(empRgb, 0.72);
        g.fillRect(bx - bw * 0.44, topY + 2, bw * 0.88, 2);
      }
      if (layer === 2 && bRng() < 0.35) {
        beacons.push({
          x: bx,
          y: topY,
          phase: bRng() * Math.PI * 2,
          color: des === 'Mining Outpost' ? '#f59e0b' : report.empire.color,
        });
      }
    });
  };

  drawLayer(0);

  // Inter-dome translucent geodesic domes in midground
  if (domes.length > 0) {
    domes.forEach((d) => {
      const dx = d.x * width;
      const dr = d.r * width;
      const domeGrad = g.createRadialGradient(dx - dr * 0.25, horizonY - dr * 0.45, 2, dx, horizonY, dr);
      if (d.isAgri) {
        domeGrad.addColorStop(0, 'rgba(134, 239, 172, 0.48)');
        domeGrad.addColorStop(0.55, 'rgba(16, 185, 129, 0.24)');
        domeGrad.addColorStop(1, 'rgba(6, 78, 59, 0.42)');
      } else {
        domeGrad.addColorStop(0, rgba(lerpRgb(empRgb, [224, 242, 254], 0.6), 0.36));
        domeGrad.addColorStop(0.7, rgba(empRgb, 0.12));
        domeGrad.addColorStop(1, 'rgba(15, 23, 42, 0.42)');
      }
      g.beginPath();
      g.arc(dx, horizonY + 4, dr, Math.PI, Math.PI * 2);
      g.closePath();
      g.fillStyle = domeGrad;
      g.fill();
      g.strokeStyle = d.isAgri ? 'rgba(167, 243, 208, 0.55)' : rgba(lerpRgb(empRgb, [255, 255, 255], 0.4), 0.5);
      g.lineWidth = 1.4;
      g.stroke();

      // Geodesic rib lines
      g.lineWidth = 0.8;
      g.strokeStyle = 'rgba(226, 232, 240, 0.22)';
      for (const f of [-0.5, 0, 0.5]) {
        g.beginPath();
        g.ellipse(dx, horizonY + 4, Math.max(2, Math.abs(f) * dr), dr, 0, Math.PI, Math.PI * 2);
        g.stroke();
      }
    });
  }

  drawLayer(1);
  drawLayer(2);

  // Mass-driver launch rail for Mining Outpost / Industrial Hub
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

  // Subtle city-light reflections in ocean or polished landing deck
  if (isOcean || isIcy) {
    for (let i = 0; i < 42; i++) {
      const rx = rng() * width;
      const rw = 2 + rng() * 10;
      const rh = 10 + rng() * (height - horizonY - 12);
      g.fillStyle = rgba(lerpRgb(empRgb, [255, 224, 150], rng() * 0.7), 0.12 + rng() * 0.14);
      g.fillRect(rx, horizonY + 2, rw, rh * 0.72);
    }
  } else {
    // Glowing roadway / landing pad strips
    g.strokeStyle = rgba(empRgb, 0.25);
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(0, horizonY + 4);
    g.lineTo(width, horizonY + 4);
    g.stroke();
  }

  // Animated overlay seeds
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

  // Subtle aurora shimmer at high latitudes / icy worlds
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

  // Twinkling stars
  for (let i = 0; i < scene.stars.length; i++) {
    const s = scene.stars[i];
    const twinkle = 0.55 + 0.45 * Math.sin(timeSec * 2.1 + s.phase);
    ctx.fillStyle = `rgba(241, 245, 249, ${(s.alpha * twinkle).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(s.x * width, s.y * height, s.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Animated shuttle traffic light-trails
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

  // Pulsing spire beacons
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

  // Water shimmer ripples
  if (scene.hasWater) {
    ctx.fillStyle = scene.waterColor;
    for (let i = 0; i < 6; i++) {
      const ry = scene.horizonY + 8 + i * ((height - scene.horizonY - 12) / 6);
      const rx = ((Math.sin(timeSec * 0.8 + i * 1.9) * 0.5 + 0.5) * 0.4 + 0.1) * width;
      ctx.fillRect(rx, ry, width * (0.14 + (i % 2) * 0.08), 1.4);
    }
  }
}
