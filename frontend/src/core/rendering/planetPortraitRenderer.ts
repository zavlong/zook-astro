/**
 * Zook Astro — Procedural Planet Globe, Fast Icon & Interior Cutaway Canvas Renderer
 *
 * Rendering layer: pure 2D Canvas renderers decoupled from React UI.
 */
import { RealisticPlanetBody } from '../data/starSystemData';
import { RealisticMoon, RealisticHydrosphere, RealisticStarNode } from '../../types/astrophysics';
import { formatSolventName } from '../astrophysics/classifier';
import { generatePlanetarySurfaceModel, renderSurfaceProjectedGlobeToCanvas, PlanetarySurfaceModel } from '../../components/stargen/surface/surfaceGenMath';
import { clamp, lerp, smoothstep, hash3 } from '../math/mathUtils';
import { renderFastPlanetIconToCanvas } from '../../components/stargen/fastPlanetIcon';

function noise3D(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);
  const fz = smoothstep(z - iz);

  const n000 = hash3(ix, iy, iz, seed);
  const n100 = hash3(ix + 1, iy, iz, seed);
  const n010 = hash3(ix, iy + 1, iz, seed);
  const n110 = hash3(ix + 1, iy + 1, iz, seed);
  const n001 = hash3(ix, iy, iz + 1, seed);
  const n101 = hash3(ix + 1, iy, iz + 1, seed);
  const n011 = hash3(ix, iy + 1, iz + 1, seed);
  const n111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const nx00 = lerp(n000, n100, fx);
  const nx10 = lerp(n010, n110, fx);
  const nx01 = lerp(n001, n101, fx);
  const nx11 = lerp(n011, n111, fx);

  const nxy0 = lerp(nx00, nx10, fy);
  const nxy1 = lerp(nx01, nx11, fy);

  return lerp(nxy0, nxy1, fz);
}

function fbm3D(x: number, y: number, z: number, seed: number, octaves = 5): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += amp * noise3D(x * freq, y * freq, z * freq, seed + i * 101);
    norm += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  return val / norm;
}

// Ridged multifractal for mountain chains, tectonic rifts, and Europa linea
function ridgedFbm3D(x: number, y: number, z: number, seed: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = noise3D(x * freq, y * freq, z * freq, seed + i * 137);
    const r = 1.0 - Math.abs(2.0 * n - 1.0);
    val += amp * r * r;
    norm += amp;
    amp *= 0.5;
    freq *= 2.12;
  }
  return val / norm;
}

const iconDataUrlCache = new Map<string, string>();

/**
 * Renders the planet or moon's 3D globe directly by projecting its generated planetary surface
 * (Satellite base + cloud & atmosphere overlay + outer/limb atmospheric glow) onto a 3D sphere.
 */
function renderPlanetGlobeToCanvas(
  gCanvas: HTMLCanvasElement,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  starColorHex: string,
  starTeff: number,
  _moonIndex = 0,
  transparentBg = false,
  rotYaw = 0,
  rotPitch = 0,
  _interactiveFast = false,
  includeSpriteRings = true,
  cachedModel?: PlanetarySurfaceModel | null
): PlanetarySurfaceModel {
  const isSmallIcon = _interactiveFast || gCanvas.width <= 72;
  const surfaceModel =
    cachedModel ||
    generatePlanetarySurfaceModel(
      planet,
      moon,
      null,
      [
        {
          Teff: starTeff || 5778,
          colorHex: starColorHex || '#fff4e6',
          radius: 1.0,
          lumNum: 1.0,
        } as RealisticStarNode,
      ],
      isSmallIcon
    );

  renderSurfaceProjectedGlobeToCanvas(gCanvas, surfaceModel, planet, moon, {
    activeLayer: 'satellite',
    showCloudsOverlay: true,
    showGrid: false,
    rotYaw,
    rotPitch,
    transparentBg,
    includeRings: includeSpriteRings && !moon,
    selectedCoords: null,
  });

  return surfaceModel;
}

/**
 * Draws an instant (<1ms) lightweight spherical globe preview with base color,
 * specular 3D limb gradient, atmosphere, and rings before the full surface model is drawn live.
 */
function renderFastGlobePreview(
  gCanvas: HTMLCanvasElement,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  starColorHex: string,
  moonIndex = 0
): void {
  renderFastPlanetIconToCanvas(
    gCanvas,
    planet,
    moon,
    starColorHex,
    moonIndex,
    !moon
  );
}

/**
 * Generates and caches a low-res procedural 3D planet/moon icon data URL (with transparent background)
 * for use on the 3D/2D Orbital Map, Linear System Overview, and Inspector tabs.
 */
export function getProceduralPlanetIconDataUrl(
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  starColorHex = '#fff4e6',
  starTeff = 5778,
  moonIndex = 0,
  size = 56,
  rotYaw = 0,
  rotPitch = 0,
  includeSpriteRings = true
): string {
  const isMoon = Boolean(moon);
  const magG = (isMoon ? moon?.magneticField?.surfaceFieldGauss : planet.magneticField?.surfaceFieldGauss) ?? 0;
  // Quantize yaw/pitch to ~0.22 rad (~12.5Â°) steps so 3D camera drags remain fast & cached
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
  if (size <= 64) {
    renderFastPlanetIconToCanvas(
      canvas,
      planet,
      moon,
      starColorHex,
      moonIndex,
      includeSpriteRings
    );
  } else {
    renderPlanetGlobeToCanvas(
      canvas,
      planet,
      moon,
      starColorHex,
      starTeff,
      moonIndex,
      true,
      qYaw,
      qPitch,
      true,
      includeSpriteRings
    );
  }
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

export { fbm3D, ridgedFbm3D, renderPlanetGlobeToCanvas, renderFastGlobePreview, renderInteriorComposition };
