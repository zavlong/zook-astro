import { SolventType, ThermalVent } from '../../core/celldesigner/types';
import { clamp, hash2 } from '../../core/math/mathUtils';

/** Seamless 2D value noise on a periodic tile of size `period`. */
function periodicNoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;

  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);

  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

const floorTileCache: Partial<Record<SolventType, HTMLCanvasElement>> = {};

/**
 * Generates and caches a seamless 512x512 textured ocean floor tile with
 * multi-octave relief shading, sediment ripples, and mineral grain.
 */
export function getOceanFloorTile(solvent: SolventType): HTMLCanvasElement {
  const cached = floorTileCache[solvent];
  if (cached) return cached;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const isAmmonia = solvent === 'ammonia';

  const heightMap = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / size) * 8;
      const ny = (y / size) * 8;
      // Multi-octave seamless fbm + sediment ripple waves
      const fbm =
        periodicNoise(nx, ny, 8, 101) * 0.52 +
        periodicNoise(nx * 2, ny * 2, 16, 202) * 0.28 +
        periodicNoise(nx * 4, ny * 4, 32, 303) * 0.14 +
        periodicNoise(nx * 8, ny * 8, 64, 404) * 0.06;

      const ripple = Math.sin((x + y * 0.45) * 0.085 + fbm * 4.5) * 0.12;
      heightMap[y * size + x] = fbm + ripple;
    }
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const h = heightMap[y * size + x];
      const hR = heightMap[y * size + ((x + 1) % size)];
      const hD = heightMap[((y + 1) % size) * size + x];
      // Directional relief normal shading (light from top-left)
      const slope = (h - hR) * 3.2 + (h - hD) * 3.2;
      const shade = clamp(0.68 + slope * 1.45 + (h - 0.5) * 0.55, 0.22, 1.35);
      const grain = (hash2(x, y, 777) - 0.5) * 14;

      const idx = (y * size + x) * 4;
      if (isAmmonia) {
        // Cryogenic clathrate / nitrogen-ice basalt floor
        const vein = h > 0.72 ? (h - 0.72) * 90 : 0;
        data[idx] = clamp(24 * shade + grain + vein * 0.5, 6, 95);
        data[idx + 1] = clamp(18 * shade + grain + vein * 0.9, 5, 85);
        data[idx + 2] = clamp(52 * shade + grain + vein * 1.6, 16, 155);
        data[idx + 3] = 255;
      } else {
        // Abyssal volcanic basalt & marine sediment ripples
        const mineral = h > 0.74 ? (h - 0.74) * 85 : 0;
        data[idx] = clamp(14 * shade + grain + mineral * 0.4, 4, 80);
        data[idx + 1] = clamp(34 * shade + grain + mineral * 0.85, 10, 115);
        data[idx + 2] = clamp(50 * shade + grain + mineral * 1.1, 16, 140);
        data[idx + 3] = 255;
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  floorTileCache[solvent] = canvas;
  return canvas;
}

/**
 * Draws a realistic rocky hydrothermal black-smoker / cryovolcanic chimney
 * with jagged mineral ridges, glowing inner fissure, and billowing plume.
 */
export function drawRealisticVent(
  ctx: CanvasRenderingContext2D,
  v: ThermalVent,
  time: number
) {
  const isCryo = v.kind === 'cryovolcanic';
  const seed = v.id;

  ctx.save();
  ctx.translate(v.x, v.y);

  // 1. Subtle seafloor mineral apron (soft irregular radial shadow/deposit)
  const apronGrad = ctx.createRadialGradient(0, 0, 14, 0, 0, v.radius * 0.95);
  apronGrad.addColorStop(0, isCryo ? 'rgba(34, 211, 238, 0.24)' : 'rgba(234, 88, 12, 0.24)');
  apronGrad.addColorStop(0.45, isCryo ? 'rgba(30, 58, 138, 0.22)' : 'rgba(41, 37, 36, 0.35)');
  apronGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = apronGrad;
  ctx.beginPath();
  ctx.arc(0, 0, v.radius * 0.95, 0, Math.PI * 2);
  ctx.fill();

  // 2. Jagged outer rocky mound (top-down semi-3D cone)
  const points = 14;
  ctx.beginPath();
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const r = 34 + hash2(i, seed, 51) * 18;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  const rockGrad = ctx.createLinearGradient(-40, -40, 40, 40);
  rockGrad.addColorStop(0, isCryo ? '#475569' : '#44403c');
  rockGrad.addColorStop(0.5, isCryo ? '#1e293b' : '#292524');
  rockGrad.addColorStop(1, '#0c0a09');
  ctx.fillStyle = rockGrad;
  ctx.fill();
  ctx.strokeStyle = isCryo ? 'rgba(148, 163, 184, 0.35)' : 'rgba(120, 113, 108, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 3. Elevated inner chimney rim (shifted slightly up-left for 2.5D height)
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r = 17 + hash2(i + 20, seed, 88) * 7;
    const px = -4 + Math.cos(a) * r;
    const py = -5 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = isCryo ? '#0f172a' : '#1c1917';
  ctx.fill();
  ctx.strokeStyle = isCryo ? 'rgba(103, 232, 249, 0.4)' : 'rgba(251, 146, 60, 0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 4. Glowing fissure core inside the vent throat
  const pulse = 0.8 + Math.sin(time * 3.5 + seed) * 0.2;
  const throatGrad = ctx.createRadialGradient(-4, -5, 1, -4, -5, 13 * pulse);
  throatGrad.addColorStop(0, isCryo ? '#cffafe' : '#fef08a');
  throatGrad.addColorStop(0.45, isCryo ? 'rgba(34, 211, 238, 0.75)' : 'rgba(249, 115, 22, 0.8)');
  throatGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = throatGrad;
  ctx.beginPath();
  ctx.arc(-4, -5, 14 * pulse, 0, Math.PI * 2);
  ctx.fill();

  // 5. Billowing rising mineral smoke / cryo-plume puffs
  for (let p = 0; p < 5; p++) {
    const cycle = ((time * 0.38 + p * 0.2 + hash2(p, seed, 12)) % 1);
    const sway = Math.sin(time * 1.8 + p * 1.7 + seed) * (8 + cycle * 18);
    const px = -4 + sway;
    const py = -6 - cycle * 42;
    const pr = 8 + cycle * 22;
    const alpha = (1 - cycle) * 0.28;
    ctx.fillStyle = isCryo
      ? `rgba(103, 232, 249, ${alpha.toFixed(3)})`
      : `rgba(87, 83, 78, ${(alpha * 1.2).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}
