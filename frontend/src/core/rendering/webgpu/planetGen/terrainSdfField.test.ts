import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sdfFieldWgsl = readFileSync(resolve(__dirname, 'terrainSdfField.wgsl'), 'utf8');
const cloudFieldWgsl = readFileSync(resolve(__dirname, 'terrainCloudField.wgsl'), 'utf8');
const samplePlanetWgsl = readFileSync(resolve(__dirname, 'samplePlanet.wgsl'), 'utf8');
const cellNoiseWgsl = readFileSync(resolve(__dirname, 'planetCellNoise.wgsl'), 'utf8');
const cityFieldWgsl = readFileSync(resolve(__dirname, 'terrainCityField.wgsl'), 'utf8');

type Vec3 = [number, number, number];
const SDF_MAX_CAVE_CARVE_M = 42.0;
const SDF_MAX_OVERHANG_LIFT_M = 34.0;
const SDF_LIPSCHITZ_SCALE = 0.72;

const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smootherstep = (lo: number, hi: number, x: number): number => {
  const t = clamp((x - lo) / Math.max(1e-5, hi - lo), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const sminPoly = (a: number, b: number, k: number): number => {
  const kk = Math.max(k, 1e-5);
  const h = Math.max(kk - Math.abs(a - b), 0) / kk;
  return Math.min(a, b) - (h * h * h * kk) / 6;
};
const smaxPoly = (a: number, b: number, k: number): number => {
  const kk = Math.max(k, 1e-5);
  const h = Math.max(kk - Math.abs(a - b), 0) / kk;
  return Math.max(a, b) + (h * h * h * kk) / 6;
};

function pcgMixU32(vIn: number): number {
  let v = vIn >>> 0;
  v = (v ^ (v >>> 16)) >>> 0;
  v = Math.imul(v, 0x7feb352d) >>> 0;
  v = (v ^ (v >>> 15)) >>> 0;
  v = Math.imul(v, 0x846ca68b) >>> 0;
  return (v ^ (v >>> 16)) >>> 0;
}

function hash3f(ix: number, iy: number, iz: number, seed: number): number {
  const ux = Math.imul(ix | 0, 0x27d4eb2d) >>> 0;
  const uy = Math.imul(iy | 0, 0x165667b1) >>> 0;
  const uz = Math.imul(iz | 0, 0xd3a2646c) >>> 0;
  const s = Math.imul(seed >>> 0, 0x9e3779b9) >>> 0;
  return (pcgMixU32((ux ^ uy ^ uz ^ s) >>> 0) & 0x00ffffff) / 16777216;
}

interface PlanetCellPos { cell: [number, number, number]; frac: [number, number, number] }

function splitPlanetCell(aCell: [number, number, number], aFrac: [number, number, number], off: Vec3, shift: number): PlanetCellPos {
  const mCell: [number, number, number] = [0, 0, 0];
  const mFrac: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const lf = Math.floor(off[i]);
    const sum = aFrac[i] + (off[i] - lf);
    const carry = Math.floor(sum);
    mCell[i] = (aCell[i] + lf + carry) | 0;
    mFrac[i] = sum - carry;
  }
  if (shift === 0) return { cell: mCell, frac: mFrac };
  const remMask = (1 << shift) - 1;
  const invScale = 1 / (1 << shift);
  return {
    cell: [mCell[0] >> shift, mCell[1] >> shift, mCell[2] >> shift],
    frac: [
      ((mCell[0] & remMask) + mFrac[0]) * invScale,
      ((mCell[1] & remMask) + mFrac[1]) * invScale,
      ((mCell[2] & remMask) + mFrac[2]) * invScale,
    ],
  };
}

function noise3DPlanetCell(c: PlanetCellPos, seed: number): number {
  const [fx, fy, fz] = c.frac;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const [ix0, iy0, iz0] = c.cell;
  const ix1 = ix0 + 1, iy1 = iy0 + 1, iz1 = iz0 + 1;
  const nx00 = mix(hash3f(ix0, iy0, iz0, seed), hash3f(ix1, iy0, iz0, seed), ux);
  const nx10 = mix(hash3f(ix0, iy1, iz0, seed), hash3f(ix1, iy1, iz0, seed), ux);
  const nx01 = mix(hash3f(ix0, iy0, iz1, seed), hash3f(ix1, iy0, iz1, seed), ux);
  const nx11 = mix(hash3f(ix0, iy1, iz1, seed), hash3f(ix1, iy1, iz1, seed), ux);
  return mix(mix(nx00, nx10, uy), mix(nx01, nx11, uy), uz);
}

function computeExactSphereAltAndDirF32(dx: number, dy: number, dn: number, anchorDir: Vec3, east: Vec3, north: Vec3, R: number): [number, number, number, number] {
  const f = Math.fround;
  const rHorizSq = f(f(dx * dx) + f(dn * dn));
  const rPlusDy = f(R + dy);
  const rSum = f(f(Math.sqrt(f(f(rPlusDy * rPlusDy) + rHorizSq))) + R);
  const altM = f(f(rHorizSq + f(dy * f(f(2 * R) + dy))) / Math.max(rSum, 1));
  const invR = f(1 / Math.max(R, 1000));
  const kUp = f(1 + f(dy * invR));
  const vx = f(f(anchorDir[0] * kUp) + f(f(f(east[0] * dx) + f(north[0] * dn)) * invR));
  const vy = f(f(anchorDir[1] * kUp) + f(f(f(east[1] * dx) + f(north[1] * dn)) * invR));
  const vz = f(f(anchorDir[2] * kUp) + f(f(f(east[2] * dx) + f(north[2] * dn)) * invR));
  const len = Math.hypot(vx, vy, vz) || 1;
  return [vx / len, vy / len, vz / len, altM];
}

interface SdfCtxCpu {
  planetSeed: number; seaLevel: number; tectonicMode: number; gravity: number; rotationBands: number;
  anchorDir: Vec3; east: Vec3; north: Vec3; anchorCell: [number, number, number]; anchorFrac: [number, number, number];
  freezingK: number; hasLiquid: number; isNoSurface: number; pressureBar: number; isMolten: number;
}

function evalTerrainSdf3DCpu(
  localOffsetM: Vec3, altM: number, baseH: number, baseSlope: number, elev: number,
  tempK: number, moist: number, volumetricWeight: number, settlementClear: number, ctx: SdfCtxCpu
) {
  const dBase = altM - baseH;
  const effVol = ctx.isNoSurface > 0.5 ? 0 : clamp(volumetricWeight, 0, 1) * clamp(1 - settlementClear, 0, 1);
  if (effVol <= 0.005) return { dist: dBase, caveMask: 0, overhangMask: 0, lavaTubeGlow: 0 };
  const lipScale = mix(1, SDF_LIPSCHITZ_SCALE, smootherstep(0.005, 0.12, effVol));
  if (dBase > 105 || dBase < -150) return { dist: dBase * lipScale, caveMask: 0, overhangMask: 0, lavaTubeGlow: 0 };

  const seed = ctx.planetSeed >>> 0, aCell = ctx.anchorCell, aFrac = ctx.anchorFrac, seaLevel = ctx.seaLevel;
  const hasSea = ctx.hasLiquid > 0.5 && seaLevel > 0.001;
  let d = dBase, caveMask = 0, overhangMask = 0, lavaTubeGlow = 0;

  const n256 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, localOffsetM, 8), seed + 23017);
  const w0 = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, localOffsetM, 7), seed + 22109) - 0.5;
  const pWarped: Vec3 = [localOffsetM[0] + w0 * 18, localOffsetM[1] - w0 * 12.6, localOffsetM[2] + w0 * 15.3];
  const n64A = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, pWarped, 6), seed + 24509);
  const n64B = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, [pWarped[0] + 37, pWarped[1] - 53, pWarped[2] + 29], 6), seed + 24809);

  const slopeLedge = smootherstep(0.12, 0.36, baseSlope) * (1 - 0.5 * clamp(moist, 0, 1));
  const ledgeEnv = smootherstep(-18, -4, dBase) * (1 - smootherstep(6, 14, dBase));
  if (slopeLedge * ledgeEnv > 0.005) {
    const strataPhase = (altM + w0 * 6) * 0.24;
    d += (Math.sin(strataPhase) * 0.65 + Math.sin(strataPhase * 2.3 + 1.1) * 0.35) * 0.85 * slopeLedge * ledgeEnv * effVol;
  }

  const cliffActive = smootherstep(0.16, 0.42, baseSlope) * effVol;
  if (cliffActive > 0.005 && dBase > -36 && dBase < 46) {
    const pen = (1 - cliffActive) * 48;
    const dShelf = Math.max(Math.max(1.36 * (dBase - 9), 0.8 - dBase), (0.56 - n64A) * 18) + pen;
    const d0 = d; d = sminPoly(d, dShelf, 3.0);
    overhangMask = Math.max(overhangMask, smootherstep(0.05, 2.2, d0 - d));
    const dNotch = Math.min(Math.min(2.2 - dBase, 1.36 * (dBase + 6.5)), (n64A - 0.5) * 18) - pen;
    const d1 = d; d = smaxPoly(d, dNotch, 2.4);
    overhangMask = Math.max(overhangMask, smootherstep(0.05, 1.8, d - d1));
  }

  const spireActive = (hasSea ? smootherstep(seaLevel + 0.015, seaLevel + 0.06, elev) : 1) *
    smootherstep(0.06, 0.22, baseSlope) * (1 - smootherstep(0.52, 0.78, baseSlope)) * effVol;
  const needN32 = (spireActive > 0.005 && dBase > -12 && dBase < 102) ||
    (ctx.freezingK > 1 && ctx.isMolten < 0.5 && tempK < ctx.freezingK + 2 && dBase < 10 && dBase > -136);
  const n32A = needN32 ? noise3DPlanetCell(splitPlanetCell(aCell, aFrac, localOffsetM, 5), seed + 23459) : 0.5;
  if (spireActive > 0.005 && dBase > -12 && dBase < 102) {
    const dSpire = Math.max(Math.max((0.64 + clamp(dBase / 28, 0, 1) * 0.14 - n32A) * 11, 1.36 * (dBase - 24)), (0.6 - (1 - n256)) * 64) + (1 - spireActive) * 64;
    const d0 = d; d = sminPoly(d, dSpire, 3.0);
    overhangMask = Math.max(overhangMask, smootherstep(0.1, 2.5, d0 - d) * 0.75);
  }

  const cA = n64A - 0.5, cB = n64B - 0.5;
  if (dBase < 10 && dBase > -148) {
    const dKarstReg = (n256 - 0.38) * 64;
    const tunnelMetric = 0.75 * (Math.abs(cA) + Math.abs(cB)) + 0.25 * Math.hypot(cA, cB);
    const slopeMouth = smootherstep(0.14, 0.34, baseSlope);
    const dCaveVert = Math.min(Math.min(mix(-5, 2.5, slopeMouth) - dBase, 1.36 * (dBase + 36)), hasSea ? 1.36 * (altM + 8) : 1000);
    const dCaveVoid = Math.min(Math.min((mix(0.095, 0.155, slopeMouth) - tunnelMetric) * 16, dCaveVert), dKarstReg) - (1 - effVol) * 64;
    const d0 = d; d = smaxPoly(d, dCaveVoid, 2.6);
    caveMask = Math.max(caveMask, smootherstep(0.08, 1.8, d - d0));
  }

  if (hasSea && baseH > 6 && baseH < 42 && dBase < 16 && dBase > -142) {
    const archGate = (1 - smootherstep(0.005, 0.055, Math.abs(elev - seaLevel))) * smootherstep(8, 18, baseH) *
      (1 - smootherstep(28, 40, baseH)) * smootherstep(0.1, 0.28, baseSlope) * effVol;
    if (archGate > 0.005) {
      const archVert = Math.min(15 - altM, 1.36 * (altM + 2.5));
      const dArchVoid = Math.min(Math.min(archVert, (0.115 - Math.abs(cB)) * 18), 1.36 * (dBase + 34)) - (1 - archGate) * 64;
      const d0 = d; d = smaxPoly(d, dArchVoid, 2.4);
      const hit = smootherstep(0.08, 1.6, d - d0);
      caveMask = Math.max(caveMask, hit * 0.85); overhangMask = Math.max(overhangMask, hit);
    }
  }

  if ((ctx.isMolten > 0.5 || ctx.tectonicMode === 3 || ctx.pressureBar > 12) && dBase < 10 && dBase > -142) {
    const ltActive = (ctx.isMolten > 0.5 || ctx.tectonicMode === 3 ? 1 : 0.65) * effVol;
    if (ltActive > 0.005) {
      const dLtVert = Math.min(mix(-3.5, 2, smootherstep(0.16, 0.36, baseSlope)) - dBase, 1.36 * (dBase + 34));
      const dLtVoid = Math.min((0.135 - Math.hypot(cA, cB)) * 18, dLtVert) - (1 - ltActive) * 64;
      const d0 = d; d = smaxPoly(d, dLtVoid, 2.4);
      const hit = smootherstep(0.06, 1.6, d - d0);
      caveMask = Math.max(caveMask, hit);
      lavaTubeGlow = clamp((1 - smootherstep(0, 3.2, Math.abs(dLtVoid))) * hit * (0.35 + 0.65 * (1 - smootherstep(-22, -6, dBase))) * ltActive, 0, 1);
    }
  }

  if (ctx.freezingK > 1 && ctx.isMolten < 0.5 && tempK < ctx.freezingK + 2 && dBase < 10 && dBase > -136) {
    const icActive = (1 - smootherstep(ctx.freezingK - 6, ctx.freezingK + 2, tempK)) * smootherstep(0.08, 0.28, baseSlope) * effVol;
    if (icActive > 0.005) {
      const icA = n32A - 0.5;
      const icB = noise3DPlanetCell(splitPlanetCell(aCell, aFrac, [localOffsetM[0] - 33, localOffsetM[1] - 17, localOffsetM[2] + 47], 5), seed + 27407) - 0.5;
      const dIcVert = Math.min(mix(-2, 3, smootherstep(0.1, 0.3, baseSlope)) - dBase, 1.36 * (dBase + 32));
      const dIcVoid = Math.min((0.125 - (Math.abs(icA) * 0.85 + Math.abs(icB) * 0.65)) * 11, dIcVert) - (1 - icActive) * 64;
      const d0 = d; d = smaxPoly(d, dIcVoid, 2.2);
      const hit = smootherstep(0.06, 1.5, d - d0);
      caveMask = Math.max(caveMask, hit); overhangMask = Math.max(overhangMask, hit * 0.8);
    }
  }

  return { dist: d * lipScale, caveMask: clamp(caveMask, 0, 1), overhangMask: clamp(overhangMask, 0, 1), lavaTubeGlow: clamp(lavaTubeGlow, 0, 1) };
}

function evalTerrainSdfNormalCpu(
  localOffsetM: Vec3, altM: number, baseH: number, baseSlope: number, baseGradEN: [number, number],
  elev: number, tempK: number, moist: number, eps: number, volW: number, clear: number, ctx: SdfCtxCpu
): Vec3 {
  const bLen = Math.hypot(-baseGradEN[0], 1, baseGradEN[1]);
  const baseN: Vec3 = [-baseGradEN[0] / bLen, 1 / bLen, baseGradEN[1] / bLen];
  if (ctx.isNoSurface > 0.5 || clamp(volW, 0, 1) * clamp(1 - clear, 0, 1) <= 0.005) return baseN;
  const e = Math.max(eps, 0.02);
  let gx = 0, gy = 0, gz = 0;
  for (let ti = 0; ti < 4; ti++) {
    const kx = ti === 0 || ti === 3 ? 1 : -1;
    const ky = ti >= 2 ? 1 : -1;
    const kz = ti === 1 || ti === 3 ? 1 : -1;
    const dx = kx * e, dy = ky * e, dn = -kz * e;
    const off: Vec3 = [
      localOffsetM[0] + ctx.east[0] * dx + ctx.anchorDir[0] * dy + ctx.north[0] * dn,
      localOffsetM[1] + ctx.east[1] * dx + ctx.anchorDir[1] * dy + ctx.north[1] * dn,
      localOffsetM[2] + ctx.east[2] * dx + ctx.anchorDir[2] * dy + ctx.north[2] * dn,
    ];
    const dk = evalTerrainSdf3DCpu(off, altM + dy, baseH + baseGradEN[0] * dx + baseGradEN[1] * dn, baseSlope, elev, tempK, moist, volW, clear, ctx).dist;
    gx += kx * dk; gy += ky * dk; gz += kz * dk;
  }
  const len = Math.hypot(gx, gy, gz);
  return len < 1e-6 ? baseN : [gx / len, gy / len, gz / len];
}

function evalRoadClearanceCpu(dir3D: Vec3, a: Vec3, b: Vec3, halfW: number, padRad: number): number {
  if (halfW <= 0) return 0;
  const outerR = (halfW + Math.max(padRad, 0)) * 1.5;
  const ab: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ab2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
  const t = ab2 < 1e-12 ? 0 : clamp(((dir3D[0] - a[0]) * ab[0] + (dir3D[1] - a[1]) * ab[1] + (dir3D[2] - a[2]) * ab[2]) / ab2, 0, 1);
  const px = a[0] + ab[0] * t, py = a[1] + ab[1] * t, pz = a[2] + ab[2] * t;
  const pl = Math.hypot(px, py, pz) || 1;
  const dist = Math.hypot(dir3D[0] - px / pl, dir3D[1] - py / pl, dir3D[2] - pz / pl);
  if (dist >= outerR) return 0;
  const innerR = Math.max(halfW * 0.85, 0);
  return 1 - smootherstep(innerR, Math.max(innerR + 1e-6, outerR), dist);
}

function computeCloudShellBoundsCpu(gravity: number, rotationBands: number, pressureBar: number, isNoSurface: number): [number, number, number, number] {
  if (pressureBar < 0.02 && isNoSurface < 0.5) return [0, 0, 0, 0];
  if (isNoSurface > 0.5) return [1200, 5400, 8800, 1.25];
  if (rotationBands < -0.5 || rotationBands >= 7.0 || pressureBar > 12.0) return [1400, 6800, 11200, 1.65];
  if (pressureBar > 3.0) return [900, 3600, 7400, 1.25];
  const invG = clamp(1 / clamp(gravity, 0.35, 2.8), 0.55, 1.45);
  return [
    clamp(1800 * invG, 1200, 3200),
    clamp(4800 * invG, 2600, 6500),
    clamp(9200 * invG, 5800, 13500),
    mix(0.55, 1.05, smootherstep(0.02, 0.85, pressureBar)),
  ];
}

function makeBaseCtx(overrides: Partial<SdfCtxCpu> = {}): SdfCtxCpu {
  return {
    planetSeed: 4242, seaLevel: 0.45, tectonicMode: 0, gravity: 1.0, rotationBands: 3.0,
    anchorDir: [0, 1, 0], east: [1, 0, 0], north: [0, 0, -1],
    anchorCell: [1200, 637100, -840], anchorFrac: [0.35, 0.72, 0.18],
    freezingK: 273.15, hasLiquid: 1.0, isNoSurface: 0.0, pressureBar: 1.0, isMolten: 0.0,
    ...overrides,
  };
}

describe('WGSL module purity, symbol contracts & FXC AST hygiene', () => {
  it('terrainSdfField.wgsl and terrainCloudField.wgsl have zero bindings or stage entry points', () => {
    for (const src of [sdfFieldWgsl, cloudFieldWgsl]) {
      expect(src).not.toMatch(/@group\s*\(/);
      expect(src).not.toMatch(/@binding\s*\(/);
      expect(src).not.toMatch(/@vertex|@fragment|@compute/);
    }
  });

  it('keeps heavy call sites looped/single-call for fast Tint/DXC/FXC compilation', () => {
    expect((sdfFieldWgsl.match(/\bsamplePlanetDetailed\s*\(/g) ?? []).length).toBe(1);
    expect((cloudFieldWgsl.match(/\bsamplePlanetDetailed\s*\(/g) ?? []).length).toBe(0);
    expect((cloudFieldWgsl.match(/\bsamplePlanetCloudField\s*\(/g) ?? []).length).toBe(1);

    const normalBody = sdfFieldWgsl.slice(sdfFieldWgsl.indexOf('fn evalTerrainSdfNormal('));
    expect((normalBody.match(/\bevalTerrainSdfDistOnly\s*\(/g) ?? []).length).toBe(1);

    const sdf3dBody = sdfFieldWgsl.slice(sdfFieldWgsl.indexOf('fn evalTerrainSdf3D('), sdfFieldWgsl.indexOf('fn evalTerrainSdfDistOnly('));
    expect(sdf3dBody).not.toMatch(/\bfbm3DPlanetCell\s*\(/);
    expect(sdf3dBody).not.toMatch(/\bevalPlanetCellVoronoi3D\s*\(/);

    const shadowBody = cloudFieldWgsl.slice(cloudFieldWgsl.indexOf('fn evalCloudShadowTransmittance('));
    expect((shadowBody.match(/\bevalVolumetricCloudDensityFromBase\s*\(/g) ?? []).length).toBe(1);
    expect(shadowBody).not.toMatch(/\bevalVolumetricCloudDensity\s*\(/);
  });

  it('exports all required contract structs, functions, and padding constants without collisions', () => {
    for (const sym of [
      'const SDF_MAX_CAVE_CARVE_M', 'const SDF_MAX_OVERHANG_LIFT_M', 'const SDF_LIPSCHITZ_SCALE',
      'fn sminPoly(', 'fn smaxPoly(', 'fn computeExactSphereAltAndDir(',
      'struct SdfPlanetCtx', 'struct BaseTerrainEval', 'struct SdfSampleOut',
      'fn evalBaseTerrainHeight(', 'fn evalTerrainSdf3D(', 'fn evalTerrainSdfDistOnly(',
      'fn evalTerrainSdfNormal(', 'fn evalCityClearanceForPoint(', 'fn evalRoadClearanceForSeg(',
    ]) expect(sdfFieldWgsl).toContain(sym);

    for (const sym of [
      'fn computeCloudShellBoundsM(', 'fn sampleVolumetricCloudMacroField(',
      'fn evalVolumetricCloudDensityFromBase(', 'fn evalVolumetricCloudDensity(', 'fn evalCloudShadowTransmittance(',
    ]) expect(cloudFieldWgsl).toContain(sym);

    const combined = [samplePlanetWgsl, cellNoiseWgsl, cityFieldWgsl, sdfFieldWgsl, cloudFieldWgsl].join('\n');
    const decls = [...combined.matchAll(/^(?:fn|struct)\s+([A-Za-z0-9_]+)/gm)].map((m) => m[1]);
    expect(decls.length).toBe(new Set(decls).size);
  });
});

describe('Cancellation-free spherical altitude & smooth polynomial CSG', () => {
  it('computeExactSphereAltAndDir matches f64 altitude at sub-meter and 120 km scales', () => {
    const R = 637_100;
    for (const [dx, dy, dn] of [[0, 0.01, 0], [1.5, 2.25, -3.5], [15_000, 1200, -22_000], [120_000, -450, 35_000]] as Vec3[]) {
      const [ux, uy, uz, altF32] = computeExactSphereAltAndDirF32(dx, dy, dn, [0, 1, 0], [1, 0, 0], [0, 0, -1], R);
      const exactF64 = Math.hypot(R + dy, dx, dn) - R;
      expect(Math.abs(altF32 - exactF64)).toBeLessThan(Math.max(1e-3, Math.abs(exactF64) * 1e-5));
      expect(Math.hypot(ux, uy, uz)).toBeCloseTo(1.0, 5);
    }
  });

  it('sminPoly and smaxPoly satisfy exact duality, outer agreement, and midpoint C² blend', () => {
    for (const k of [0.5, 2.5, 4.0]) {
      for (const [a, b] of [[-5, 5], [2, 2], [-1.2, -0.4], [3.1, 1.9]]) {
        expect(smaxPoly(a, b, k)).toBeCloseTo(-sminPoly(-a, -b, k), 6);
        if (Math.abs(a - b) >= k) {
          expect(sminPoly(a, b, k)).toBeCloseTo(Math.min(a, b), 6);
          expect(smaxPoly(a, b, k)).toBeCloseTo(Math.max(a, b), 6);
        }
      }
      expect(sminPoly(4, 4, k)).toBeCloseTo(4 - k / 6, 6);
      expect(smaxPoly(4, 4, k)).toBeCloseTo(4 + k / 6, 6);
    }
  });
});

describe('3D SDF Lipschitz bounds, normals, padding envelopes & feature fidelity', () => {
  it('maintains Lipschitz-safe gradient |grad d| <= 1.05 across cliffs, caves, arches, lava tubes & ice caverns', () => {
    const regimes = [
      { ctx: makeBaseCtx(), baseH: 220, slope: 0.42, elev: 0.62, tempK: 288 },
      { ctx: makeBaseCtx(), baseH: 22, slope: 0.26, elev: 0.46, tempK: 290 },
      { ctx: makeBaseCtx({ isMolten: 1, tectonicMode: 3, hasLiquid: 0 }), baseH: 480, slope: 0.34, elev: 0.72, tempK: 920 },
      { ctx: makeBaseCtx({ freezingK: 273.15 }), baseH: 140, slope: 0.32, elev: 0.58, tempK: 255 },
    ];
    const eps = 0.25;
    let maxGrad = 0;
    for (const r of regimes) {
      for (let i = 0; i < 160; i++) {
        const off: Vec3 = [((i * 37.3) % 180) - 90, r.baseH + ((i * 19.7) % 66) - 38, ((i * 53.1) % 180) - 90];
        const altM = off[1];
        const dx = (evalTerrainSdf3DCpu([off[0] + eps, off[1], off[2]], altM, r.baseH, r.slope, r.elev, r.tempK, 0.35, 1, 0, r.ctx).dist -
          evalTerrainSdf3DCpu([off[0] - eps, off[1], off[2]], altM, r.baseH, r.slope, r.elev, r.tempK, 0.35, 1, 0, r.ctx).dist) / (2 * eps);
        const dy = (evalTerrainSdf3DCpu([off[0], off[1] + eps, off[2]], altM + eps, r.baseH, r.slope, r.elev, r.tempK, 0.35, 1, 0, r.ctx).dist -
          evalTerrainSdf3DCpu([off[0], off[1] - eps, off[2]], altM - eps, r.baseH, r.slope, r.elev, r.tempK, 0.35, 1, 0, r.ctx).dist) / (2 * eps);
        const dz = (evalTerrainSdf3DCpu([off[0], off[1], off[2] + eps], altM, r.baseH, r.slope, r.elev, r.tempK, 0.35, 1, 0, r.ctx).dist -
          evalTerrainSdf3DCpu([off[0], off[1], off[2] - eps], altM, r.baseH, r.slope, r.elev, r.tempK, 0.35, 1, 0, r.ctx).dist) / (2 * eps);
        maxGrad = Math.max(maxGrad, Math.hypot(dx, dy, dz));
      }
    }
    expect(maxGrad).toBeLessThanOrEqual(1.05);
  });

  it('strictly respects SDF_MAX_OVERHANG_LIFT_M and SDF_MAX_CAVE_CARVE_M without boundary jumps', () => {
    const ctx = makeBaseCtx({ isMolten: 1, tectonicMode: 3 });
    const baseH = 300;
    for (let i = 0; i < 60; i++) {
      expect(evalTerrainSdf3DCpu([i * 11.3, baseH + SDF_MAX_OVERHANG_LIFT_M, -i * 7.9], baseH + SDF_MAX_OVERHANG_LIFT_M, baseH, 0.45, 0.7, 250, 0.2, 1, 0, ctx).dist).toBeGreaterThan(0);
      expect(evalTerrainSdf3DCpu([i * 11.3, baseH - SDF_MAX_CAVE_CARVE_M, -i * 7.9], baseH - SDF_MAX_CAVE_CARVE_M, baseH, 0.45, 0.7, 250, 0.2, 1, 0, ctx).dist).toBeLessThan(0);
    }
    for (const edge of [34, -42, 105, -150]) {
      const a = evalTerrainSdf3DCpu([10, baseH + edge - 0.01, -10], baseH + edge - 0.01, baseH, 0.4, 0.65, 255, 0.3, 1, 0, ctx);
      const b = evalTerrainSdf3DCpu([10, baseH + edge + 0.01, -10], baseH + edge + 0.01, baseH, 0.4, 0.65, 255, 0.3, 1, 0, ctx);
      expect(Math.abs(b.dist - a.dist)).toBeLessThan(0.05);
    }
  });

  it('evalTerrainSdfNormal matches analytical heightfield normal and emits unit outward normals including overhang ceilings', () => {
    const ctx = makeBaseCtx();
    const nFlat = evalTerrainSdfNormalCpu([0, 200, 0], 200, 200, 0.2, [0.3, -0.4], 0.6, 288, 0.4, 0.25, 0, 0, ctx);
    const invLen = 1 / Math.hypot(-0.3, 1, -0.4);
    expect(nFlat[0]).toBeCloseTo(-0.3 * invLen, 5);
    expect(nFlat[1]).toBeCloseTo(1 * invLen, 5);
    expect(nFlat[2]).toBeCloseTo(-0.4 * invLen, 5);

    let foundDownwardNormal = false;
    for (let x = -80; x <= 80; x += 10) {
      for (let z = -80; z <= 80; z += 10) {
        const n = evalTerrainSdfNormalCpu([x, 201.5, z], 201.5, 200, 0.45, [0.1, 0], 0.65, 288, 0.2, 0.25, 1, 0, ctx);
        expect(Math.hypot(n[0], n[1], n[2])).toBeCloseTo(1, 4);
        if (n[1] < -0.1) foundDownwardNormal = true;
      }
    }
    expect(foundDownwardNormal).toBe(true);
  });

  it('produces volcanic lavaTubeGlow > 0 on volcanic worlds and glacial caverns only below freezingK + 2 K', () => {
    const volcCtx = makeBaseCtx({ isMolten: 1, tectonicMode: 3, hasLiquid: 0 });
    let maxGlow = 0;
    for (let x = -120; x <= 120; x += 8) {
      for (let z = -120; z <= 120; z += 8) {
        for (let dy = -26; dy <= -6; dy += 4) {
          maxGlow = Math.max(maxGlow, evalTerrainSdf3DCpu([x, 300 + dy, z], 300 + dy, 300, 0.38, 0.72, 950, 0.1, 1, 0, volcCtx).lavaTubeGlow);
        }
      }
    }
    expect(maxGlow).toBeGreaterThan(0.15);

    const coldCtx = makeBaseCtx({ freezingK: 273.15 });
    let coldDiff = 0;
    for (let x = -80; x <= 80; x += 8) {
      for (let z = -80; z <= 80; z += 8) {
        const warm = evalTerrainSdf3DCpu([x, 190, z], 190, 200, 0.32, 0.6, 280, 0.4, 1, 0, coldCtx);
        const cold = evalTerrainSdf3DCpu([x, 190, z], 190, 200, 0.32, 0.6, 255, 0.4, 1, 0, coldCtx);
        coldDiff = Math.max(coldDiff, Math.abs(cold.dist - warm.dist));
      }
    }
    expect(coldDiff).toBeGreaterThan(0.25);
  });
});

describe('Settlement cave clearance & cell-boundary continuity', () => {
  it('completely suppresses caves, overhangs, and lava glow when settlementClear === 1.0', () => {
    const ctx = makeBaseCtx({ isMolten: 1, tectonicMode: 3 });
    for (let dy = -30; dy <= 25; dy += 5) {
      const out = evalTerrainSdf3DCpu([17, 250 + dy, -29], 250 + dy, 250, 0.45, 0.7, 900, 0.2, 1.0, 1.0, ctx);
      expect(out.dist).toBeCloseTo(dy, 6);
      expect(out.caveMask).toBe(0);
      expect(out.overhangMask).toBe(0);
      expect(out.lavaTubeGlow).toBe(0);
    }
  });

  it('road clearance returns 1.0 on centerline, smoothly decays over padRad, and 0.0 outside', () => {
    const a: Vec3 = [0, 1, 0], b: Vec3 = [Math.sin(0.01), Math.cos(0.01), 0], mid: Vec3 = [Math.sin(0.005), Math.cos(0.005), 0];
    expect(evalRoadClearanceCpu(mid, a, b, 0.0004, 0.0003)).toBeCloseTo(1.0, 5);
    const edgeVal = evalRoadClearanceCpu([Math.sin(0.005), Math.cos(0.005) * Math.cos(0.0006), Math.sin(0.0006)], a, b, 0.0004, 0.0003);
    expect(edgeVal).toBeGreaterThan(0.05);
    expect(edgeVal).toBeLessThan(0.95);
    expect(evalRoadClearanceCpu([Math.sin(0.005), Math.cos(0.005) * Math.cos(0.005), Math.sin(0.005)], a, b, 0.0004, 0.0003)).toBe(0);
  });

  it('is 100% invariant across planet-cell boundaries and floating-origin anchor snaps', () => {
    const ctxA = makeBaseCtx({ anchorCell: [100, -64, 512], anchorFrac: [0.92, 0.05, 0.77] });
    const shift: Vec3 = [37.45, -18.8, 64.6];
    const cellB: [number, number, number] = [0, 0, 0], fracB: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      const total = ctxA.anchorCell[i] + ctxA.anchorFrac[i] + shift[i];
      cellB[i] = Math.floor(total); fracB[i] = total - cellB[i];
    }
    const ctxB = makeBaseCtx({ anchorCell: cellB, anchorFrac: fracB });
    const offA: Vec3 = [12.3, 185.4, -7.8];
    const offB: Vec3 = [offA[0] - shift[0], offA[1] - shift[1], offA[2] - shift[2]];
    const outA = evalTerrainSdf3DCpu(offA, 185.4, 200, 0.36, 0.62, 265, 0.35, 1.0, 0.0, ctxA);
    const outB = evalTerrainSdf3DCpu(offB, 185.4, 200, 0.36, 0.62, 265, 0.35, 1.0, 0.0, ctxB);
    expect(outA.dist).toBeCloseTo(outB.dist, 4);
    expect(outA.caveMask).toBeCloseTo(outB.caveMask, 4);
    expect(outA.overhangMask).toBeCloseTo(outB.overhangMask, 4);

    const cNeg = noise3DPlanetCell(splitPlanetCell([0, 0, 0], [0, 0, 0], [-0.01, 0, 0], 6), 991);
    const cPos = noise3DPlanetCell(splitPlanetCell([0, 0, 0], [0, 0, 0], [0.01, 0, 0], 6), 991);
    expect(Math.abs(cPos - cNeg)).toBeLessThan(1e-3);
  });
});

describe('Cloud shell altitude scaling & volumetric profile', () => {
  it('returns zero bounds for airless worlds and scales Earth-like clouds inversely with gravity in [1200..6500] m', () => {
    expect(computeCloudShellBoundsCpu(0.16, 1.0, 0.0, 0)).toEqual([0, 0, 0, 0]);
    expect(computeCloudShellBoundsCpu(1.0, 3.0, 0.015, 0)).toEqual([0, 0, 0, 0]);
    const earth = computeCloudShellBoundsCpu(1.0, 3.0, 1.0, 0);
    expect(earth[0]).toBeCloseTo(1800, 1);
    expect(earth[1]).toBeCloseTo(4800, 1);
    expect(earth[2]).toBeCloseTo(9200, 1);
    expect(earth[3]).toBeCloseTo(1.05, 2);
    expect(computeCloudShellBoundsCpu(0.35, 3.0, 0.8, 0)[1]).toBeLessThanOrEqual(6500);
    expect(computeCloudShellBoundsCpu(2.8, 3.0, 1.5, 0)[0]).toBeGreaterThanOrEqual(1200);
  });

  it('matches Venusian/Titan dense shroud, high-pressure stratus, and no-surface gas/ice giant regimes', () => {
    expect(computeCloudShellBoundsCpu(0.9, -1.0, 92.0, 0)).toEqual([1400, 6800, 11200, 1.65]);
    expect(computeCloudShellBoundsCpu(0.14, 7.5, 1.5, 0)).toEqual([1400, 6800, 11200, 1.65]);
    expect(computeCloudShellBoundsCpu(1.4, 3.0, 5.0, 0)).toEqual([900, 3600, 7400, 1.25]);
    expect(computeCloudShellBoundsCpu(2.5, 5.0, 0.0, 1)).toEqual([1200, 5400, 8800, 1.25]);
  });

  it('cloud cumulus vertical profile stays bounded and zero outside [cloudBaseM, cloudTopM]', () => {
    const b = computeCloudShellBoundsCpu(1.0, 3.0, 1.0, 0);
    const vert = (altM: number) => (altM < b[0] || altM > b[1] ? 0 : smootherstep(0, 0.16, (altM - b[0]) / (b[1] - b[0])) * (1 - smootherstep(0.42, 1, (altM - b[0]) / (b[1] - b[0]))));
    expect(vert(b[0] - 1)).toBe(0);
    expect(vert(b[1] + 1)).toBe(0);
    expect(vert(mix(b[0], b[1], 0.3))).toBeGreaterThan(0.9);
  });
});
