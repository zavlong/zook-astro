/**
 * Zook Astro — Procedural Planet Globe, Fast Icon & Interior Cutaway Canvas Renderer
 *
 * Rendering layer: pure 2D Canvas renderers decoupled from React UI.
 */
import { RealisticPlanetBody } from '../data/starSystemData';
import { RealisticMoon, RealisticHydrosphere } from '../../types/astrophysics';
import { formatSolventName } from '../astrophysics/classifier';
import { clamp } from '../math/mathUtils';
import { renderFastPlanetIconToCanvas } from '../../components/stargen/fastPlanetIcon';

const iconDataUrlCache = new Map<string, string>();

/**
 * Generates and caches a fast procedural planet/moon icon data URL (with transparent background)
 * for use on the 2D Orbital Map, Linear System Overview, and Inspector tabs.
 */
export function getProceduralPlanetIconDataUrl(
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  starColorHex = '#fff4e6',
  _starTeff = 5778,
  moonIndex = 0,
  size = 56,
  rotYaw = 0,
  rotPitch = 0,
  includeSpriteRings = true
): string {
  const isMoon = Boolean(moon);
  const magG = (isMoon ? moon?.magneticField?.surfaceFieldGauss : planet.magneticField?.surfaceFieldGauss) ?? 0;
  const qYaw = Math.round(rotYaw / 0.22) * 0.22;
  const qPitch = Math.round(rotPitch / 0.22) * 0.22;
  const key = [
    isMoon ? `m_${moon?.id}_${moon?.moonClass}_${moon?.surfaceTempK}` : `p_${planet.a}_${planet.massEarth}_${planet.planetClass}_${planet.surfaceTempK}`,
    isMoon ? moon?.hydrosphere?.coveragePct : planet.hydrosphere?.coveragePct,
    isMoon ? moon?.spinState : planet.spinState,
    includeSpriteRings ? planet.rings || 'norings' : 'nospriterings',
    magG.toFixed(2),
    starColorHex,
    size,
    qYaw.toFixed(2),
    qPitch.toFixed(2),
  ].join('|');

  const cached = iconDataUrlCache.get(key);
  if (cached) return cached;

  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  renderFastPlanetIconToCanvas(canvas, planet, moon, starColorHex, moonIndex, includeSpriteRings);
  const url = canvas.toDataURL('image/png');
  if (iconDataUrlCache.size > 800) {
    iconDataUrlCache.clear();
  }
  iconDataUrlCache.set(key, url);
  return url;
}

function renderInteriorComposition(
  canvas: HTMLCanvasElement,
  rockF: number,
  iceF: number,
  gasF: number,
  hydro: RealisticHydrosphere | null | undefined,
  isGasGiant: boolean,
  isSupercritical: boolean
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Deep space backdrop
  ctx.fillStyle = '#050810';
  ctx.fillRect(0, 0, w, h);

  // Subtle coordinate grid lines
  ctx.strokeStyle = 'rgba(51, 65, 85, 0.2)';
  ctx.lineWidth = 0.5;
  for (let x = 16; x < w; x += 26) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 16; y < h; y += 26) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Cross section center & radius
  const cx = Math.round(w * 0.3);
  const cy = Math.round(h * 0.5);
  const R = Math.round(Math.min(w, h) * 0.4);

  // Calculate layer fractions
  const coreFraction = isGasGiant ? 0.22 : clamp(Math.sqrt(Math.max(0.08, rockF)) * 0.44, 0.2, 0.58);
  const rCore = Math.max(12, Math.round(R * coreFraction));

  const totalSolid = Math.max(0.01, rockF + iceF);
  const rockRatio = rockF / totalSolid;
  const mantleFraction = isGasGiant
    ? 0.46
    : clamp(coreFraction + (1 - coreFraction) * rockRatio * 0.88, coreFraction + 0.14, 0.94);
  const rMantle = Math.max(rCore + 8, Math.round(R * mantleFraction));

  const hasOcean = Boolean(
    hydro &&
    hydro.solvent &&
    (hydro.coveragePct === undefined || hydro.coveragePct > 0 || hydro.liqKm > 0 || hydro.scKm > 0)
  );
  const hasIce = iceF >= 0.04;
  const rIce = hasIce
    ? Math.max(rMantle + 5, Math.round(R * (isSupercritical || hasOcean ? 0.86 : 0.94)))
    : rMantle;
  const rOcean = hasOcean || isSupercritical ? Math.round(R * 0.98) : rIce;
  const rGas = R;

  // Layer 5: Atmosphere / Gas Envelope
  if (gasF > 0.02 || isGasGiant || isSupercritical) {
    const gasGrad = ctx.createRadialGradient(cx, cy, rOcean, cx, cy, rGas + 5);
    gasGrad.addColorStop(0, 'rgba(56, 189, 248, 0.55)');
    gasGrad.addColorStop(0.65, 'rgba(99, 102, 241, 0.25)');
    gasGrad.addColorStop(1, 'rgba(99, 102, 241, 0)');
    ctx.fillStyle = gasGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, rGas + 5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Layer 4: Hydrosphere / Ocean / Supercritical Envelope
  if (hasOcean || isSupercritical) {
    const s = (hydro?.solvent || '').toLowerCase();
    let col1 = '#0284c7';
    let col2 = '#0369a1';
    if (s.includes('magma') || s.includes('silicate') || s.includes('volcanic')) {
      col1 = '#f97316';
      col2 = '#c2410c';
    } else if (s.includes('methane') || s.includes('ch4')) {
      col1 = '#eab308';
      col2 = '#ca8a04';
    } else if (s.includes('ammonia') || s.includes('nh3')) {
      col1 = '#14b8a6';
      col2 = '#0f766e';
    } else if (isSupercritical || s.includes('supercritical')) {
      col1 = '#38bdf8';
      col2 = '#4f46e5';
    }
    const oceanGrad = ctx.createRadialGradient(cx, cy, rIce, cx, cy, rOcean);
    oceanGrad.addColorStop(0, col2);
    oceanGrad.addColorStop(1, col1);
    ctx.fillStyle = oceanGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, rOcean, 0, Math.PI * 2);
    ctx.fill();
  }

  // Layer 3: Ice Shell / High-Pressure Ice Mantle
  if (hasIce) {
    const iceGrad = ctx.createRadialGradient(cx, cy, rMantle, cx, cy, rIce);
    if (isSupercritical) {
      iceGrad.addColorStop(0, '#312e81');
      iceGrad.addColorStop(0.5, '#0284c7');
      iceGrad.addColorStop(1, '#38bdf8');
    } else {
      iceGrad.addColorStop(0, '#0369a1');
      iceGrad.addColorStop(0.5, '#38bdf8');
      iceGrad.addColorStop(1, '#bae6fd');
    }
    ctx.fillStyle = iceGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, rIce, 0, Math.PI * 2);
    ctx.fill();
  }

  // Layer 2: Silicate Rock Mantle
  const mantleGrad = ctx.createRadialGradient(cx, cy, rCore, cx, cy, rMantle);
  mantleGrad.addColorStop(0, '#581c87');
  mantleGrad.addColorStop(0.2, '#78350f');
  mantleGrad.addColorStop(0.7, '#92400e');
  mantleGrad.addColorStop(1, '#b45309');
  ctx.fillStyle = mantleGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, rMantle, 0, Math.PI * 2);
  ctx.fill();

  // Layer 1: Metallic Iron-Nickel Core
  const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rCore);
  coreGrad.addColorStop(0, '#fef08a');
  coreGrad.addColorStop(0.45, '#f97316');
  coreGrad.addColorStop(1, '#991b1b');
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, rCore, 0, Math.PI * 2);
  ctx.fill();

  // 3D Spherical Relief Overlay
  const sphereShade = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.35, R * 0.05, cx, cy, R);
  sphereShade.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
  sphereShade.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
  sphereShade.addColorStop(1, 'rgba(0, 0, 0, 0.6)');
  ctx.fillStyle = sphereShade;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();

  // Concentric Shell Boundary Rings
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
  ctx.beginPath();
  ctx.arc(cx, cy, rCore, 0, Math.PI * 2);
  ctx.stroke();

  if (hasIce) {
    ctx.beginPath();
    ctx.arc(cx, cy, rMantle, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.stroke();

  // Callout Legend on the right side
  const lx = Math.round(w * 0.58);
  const layers: { label: string; sub: string; color: string }[] = [];

  if (gasF > 0.02 || isGasGiant) {
    layers.push({
      label: 'Gas Envelope',
      sub: `${(gasF * 100).toFixed(1)}% Vol`,
      color: '#818cf8',
    });
  }
  if (hasOcean || isSupercritical) {
    layers.push({
      label: isSupercritical ? 'Supercritical H2O' : formatSolventName(hydro?.solvent) || 'Hydrosphere',
      sub: isSupercritical
        ? hydro?.scKm
          ? `${hydro.scKm} km Fluid`
          : 'Fluid Envelope'
        : hydro?.liqKm
        ? `${hydro.liqKm} km depth`
        : `${hydro?.coveragePct ?? 100}% cov`,
      color: '#38bdf8',
    });
  }
  if (hasIce) {
    layers.push({
      label: isSupercritical
        ? 'Superionic Ice XVIII'
        : hasOcean && !hydro?.state?.toLowerCase().includes('subsurface')
        ? 'Deep Ice VI/VII'
        : 'Ice Shell',
      sub: `${(iceF * 100).toFixed(1)}% ${isSupercritical ? 'H2O' : 'Ice'}`,
      color: '#7dd3fc',
    });
  }
  layers.push({
    label: 'Silicate Mantle',
    sub: `${(rockF * 100).toFixed(1)}% Rock`,
    color: '#d97706',
  });
  layers.push({
    label: 'Metallic Core',
    sub: 'Fe-Ni Alloy',
    color: '#ef4444',
  });

  const startY = Math.max(18, Math.round(cy - (layers.length * 24) / 2 + 10));
  layers.forEach((l, i) => {
    const ly = startY + i * 26;
    ctx.fillStyle = l.color;
    ctx.beginPath();
    ctx.arc(lx, ly - 3, 3.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f1f5f9';
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(l.label, lx + 7, ly - 2);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '8px monospace';
    ctx.fillText(l.sub, lx + 7, ly + 8);
  });
}

export { renderInteriorComposition };
