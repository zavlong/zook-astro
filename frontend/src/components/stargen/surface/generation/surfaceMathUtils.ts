/**
 * Shared color conversion/perturbation and deterministic 2D/3D spherical noise utilities
 * used across planetary surface synthesis.
 */

export function rgbToHex(rgb: [number, number, number]): string {
  const [r, g, b] = rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16) || 0;
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function lerpRgbTuple(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  const u = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * u),
    Math.round(a[1] + (b[1] - a[1]) * u),
    Math.round(a[2] + (b[2] - a[2]) * u),
  ];
}

export function lerpHex(hexA: string, hexB: string, t: number): string {
  return rgbToHex(lerpRgbTuple(hexToRgbTuple(hexA), hexToRgbTuple(hexB), t));
}

/**
 * Slightly perturbs an RGB tuple in HSL + warmth space so each solid world or gas giant
 * has a subtly randomized, distinct color signature while remaining faithful to its physical class.
 */
export function perturbRgbSlightly(
  rgb: [number, number, number],
  hueShiftDeg: number,
  satScale: number,
  litScale: number,
  warmthOffset = 0
): [number, number, number] {
  const r0 = rgb[0] / 255;
  const g0 = rgb[1] / 255;
  const b0 = rgb[2] / 255;
  const max = Math.max(r0, g0, b0);
  const min = Math.min(r0, g0, b0);
  const l0 = (max + min) * 0.5;
  let h = 0;
  let s = 0;
  const d = max - min;
  if (d > 1e-5) {
    s = l0 > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r0) h = ((g0 - b0) / d + (g0 < b0 ? 6 : 0)) / 6;
    else if (max === g0) h = ((b0 - r0) / d + 2) / 6;
    else h = ((r0 - g0) / d + 4) / 6;
  }

  const h1 = (((h + hueShiftDeg / 360) % 1) + 1) % 1;
  const s1 = Math.max(0, Math.min(1, s * satScale));
  const l1 = Math.max(0.02, Math.min(0.98, l0 * litScale));

  let r1 = l1;
  let g1 = l1;
  let b1 = l1;
  if (s1 > 1e-5) {
    const hue2rgb = (p: number, q: number, tVal: number) => {
      let t = tVal;
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l1 < 0.5 ? l1 * (1 + s1) : l1 + s1 - l1 * s1;
    const p = 2 * l1 - q;
    r1 = hue2rgb(p, q, h1 + 1 / 3);
    g1 = hue2rgb(p, q, h1);
    b1 = hue2rgb(p, q, h1 - 1 / 3);
  }

  return [
    Math.max(0, Math.min(255, Math.round(r1 * 255 + warmthOffset))),
    Math.max(0, Math.min(255, Math.round(g1 * 255 + warmthOffset * 0.22))),
    Math.max(0, Math.min(255, Math.round(b1 * 255 - warmthOffset * 0.82))),
  ];
}

export function perturbHexSlightly(
  hex: string,
  hueShiftDeg: number,
  satScale: number,
  litScale: number,
  warmthOffset = 0
): string {
  return rgbToHex(
    perturbRgbSlightly(hexToRgbTuple(hex), hueShiftDeg, satScale, litScale, warmthOffset)
  );
}

/** Fast linear-congruential PRNG returning values in [0, 1). */
export function createPrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function hash2D(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177);
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

export function noise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const ux = x - ix;
  const uy = y - iy;
  const fx = ux * ux * ux * (ux * (ux * 6 - 15) + 10);
  const fy = uy * uy * uy * (uy * (uy * 6 - 15) + 10);

  const n00 = hash2D(ix, iy, seed);
  const n10 = hash2D(ix + 1, iy, seed);
  const n01 = hash2D(ix, iy + 1, seed);
  const n11 = hash2D(ix + 1, iy + 1, seed);

  const nx0 = n00 + (n10 - n00) * fx;
  const nx1 = n01 + (n11 - n01) * fx;
  return nx0 + (nx1 - nx0) * fy;
}

export function fbm2D(x: number, y: number, seed: number, octaves = 5): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += amp * noise2D(x * freq, y * freq, seed + i * 83);
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return val / norm;
}

/** 3D spherical FBM so maps wrap seamlessly across lon 180/-180 and poles. */
export function sphericalFbm(latDeg: number, lonDeg: number, seed: number, octaves = 5): number {
  const phi = ((90 - latDeg) * Math.PI) / 180;
  const theta = (lonDeg * Math.PI) / 180;
  const nx = Math.sin(phi) * Math.cos(theta);
  const ny = Math.cos(phi);
  const nz = Math.sin(phi) * Math.sin(theta);

  const s1 = fbm2D(nx * 2.5 + 10, ny * 2.5 + 10, seed, octaves);
  const s2 = fbm2D(ny * 2.5 + 20, nz * 2.5 + 20, seed + 107, octaves);
  const s3 = fbm2D(nz * 2.5 + 30, nx * 2.5 + 30, seed + 223, octaves);
  return (s1 + s2 + s3) / 3;
}
