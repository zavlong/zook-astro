/**
 * Skyline building & geodesic biodome generation and Canvas2D drawing helpers.
 */

import type { ColonyStatusReport } from '../../../core/data/empireData';
import {
  type BeaconDot,
  type BuildingSpec,
  type DomeSpec,
  lerpRgb,
  mulberry32,
  rgba,
} from './cityscapePalette';

export function generateSkylineAndDomes(
  report: ColonyStatusReport,
  rng: () => number
): { buildings: BuildingSpec[]; domes: DomeSpec[] } {
  const urbanFactor = Math.max(0.35, report.population.urbanizationPct / 100);
  const des = report.designation;
  const phen = report.empire.phenotype.id;
  const needsDomes =
    report.population.habitatMode.includes('Dome') ||
    report.population.habitatMode.includes('Thermal Vault') ||
    des === 'Agri-World' ||
    des === 'Research Station';
  const isIndustrial = des === 'Industrial Hub' || des === 'Mining Outpost';

  const pickStyle = (): BuildingSpec['style'] => {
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
    const count = Math.round(
      (layer === 0 ? 18 : layer === 1 ? 14 : 10) * (0.65 + urbanFactor * 0.55)
    );
    const maxH =
      (layer === 0 ? 0.22 : layer === 1 ? 0.34 : 0.46) * (0.72 + urbanFactor * 0.45);
    for (let i = 0; i < count; i++) {
      const centerBias = 1 - Math.abs((i + 0.5) / count - 0.5) * 1.45;
      const x = Math.max(0.02, Math.min(0.98, (i + 0.15 + rng() * 0.7) / count));
      const w = (layer === 0 ? 0.018 : layer === 1 ? 0.026 : 0.036) * (0.65 + rng() * 1.05);
      const h = Math.max(
        0.06,
        maxH * (0.35 + rng() * 0.65) * (0.55 + Math.max(0, centerBias) * 0.65)
      );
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

  return { buildings, domes };
}

export function drawBuildingLayer(params: {
  g: CanvasRenderingContext2D;
  layer: 0 | 1 | 2;
  width: number;
  height: number;
  horizonY: number;
  buildings: BuildingSpec[];
  skyHorizon: [number, number, number];
  skyMid: [number, number, number];
  empRgb: [number, number, number];
  report: ColonyStatusReport;
  beacons: BeaconDot[];
}): void {
  const { g, layer, width, height, horizonY, buildings, skyHorizon, skyMid, empRgb, report, beacons } =
    params;
  const des = report.designation;
  const baseY = horizonY + layer * 4;
  const bodyBaseRgb: [number, number, number] =
    layer === 0
      ? lerpRgb(skyHorizon, [15, 23, 42], 0.72)
      : layer === 1
        ? lerpRgb(skyMid, [9, 14, 28], 0.78)
        : [7, 11, 22];

  const lb = buildings.filter((b) => b.layer === layer).sort((a, b) => a.x - b.x);
  lb.forEach((b, idx) => {
    const bx = b.x * width;
    const bw = Math.max(10, b.w * width);
    const bh = Math.max(14, b.h * height);
    const topY = baseY - bh;
    const bRng = mulberry32(b.windowsSeed);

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
}

export function drawGeodesicDomes(
  g: CanvasRenderingContext2D,
  domes: DomeSpec[],
  width: number,
  horizonY: number,
  empRgb: [number, number, number]
): void {
  domes.forEach((d) => {
    const dx = d.x * width;
    const dr = d.r * width;
    const domeGrad = g.createRadialGradient(
      dx - dr * 0.25,
      horizonY - dr * 0.45,
      2,
      dx,
      horizonY,
      dr
    );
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
    g.strokeStyle = d.isAgri
      ? 'rgba(167, 243, 208, 0.55)'
      : rgba(lerpRgb(empRgb, [255, 255, 255], 0.4), 0.5);
    g.lineWidth = 1.4;
    g.stroke();

    g.lineWidth = 0.8;
    g.strokeStyle = 'rgba(226, 232, 240, 0.22)';
    for (const f of [-0.5, 0, 0.5]) {
      g.beginPath();
      g.ellipse(dx, horizonY + 4, Math.max(2, Math.abs(f) * dr), dr, 0, Math.PI, Math.PI * 2);
      g.stroke();
    }
  });
}
