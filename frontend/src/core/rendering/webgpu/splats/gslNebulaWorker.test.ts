import { describe, expect, it } from 'vitest';
import {
  buildNebulaSplatData,
  type GslPlanetaryMorphology,
} from './gslNebulaWorker';
import { resolveNebulaSplatBudget } from './gslNebulaController';
import type { SectorNebulaBlob, SectorNebulaDustLane } from '../../../../core/data/sectorData';

const SQRT3 = Math.sqrt(3);

function assertValidSplatBuffers(
  data: ReturnType<typeof buildNebulaSplatData>,
  expectedCount: number
) {
  expect(data.centers.length).toBe(expectedCount * 3);
  expect(data.scales.length).toBe(expectedCount * 3);
  expect(data.colors.length).toBe(expectedCount * 3);
  expect(data.quaternions.length).toBe(expectedCount * 4);
  expect(data.opacities.length).toBe(expectedCount);

  for (let i = 0; i < expectedCount; i++) {
    const i3 = i * 3;
    const i4 = i * 4;

    expect(Number.isFinite(data.centers[i3])).toBe(true);
    expect(Number.isFinite(data.centers[i3 + 1])).toBe(true);
    expect(Number.isFinite(data.centers[i3 + 2])).toBe(true);

    expect(data.scales[i3]).toBeGreaterThan(0);
    expect(data.scales[i3 + 1]).toBeGreaterThan(0);
    expect(data.scales[i3 + 2]).toBeGreaterThan(0);
    expect(Number.isFinite(data.scales[i3])).toBe(true);

    expect(data.colors[i3]).toBeGreaterThanOrEqual(0);
    expect(data.colors[i3]).toBeLessThanOrEqual(1);
    expect(data.colors[i3 + 1]).toBeGreaterThanOrEqual(0);
    expect(data.colors[i3 + 1]).toBeLessThanOrEqual(1);
    expect(data.colors[i3 + 2]).toBeGreaterThanOrEqual(0);
    expect(data.colors[i3 + 2]).toBeLessThanOrEqual(1);

    const qLen = Math.hypot(
      data.quaternions[i4],
      data.quaternions[i4 + 1],
      data.quaternions[i4 + 2],
      data.quaternions[i4 + 3]
    );
    expect(qLen).toBeCloseTo(1.0, 4);

    expect(data.opacities[i]).toBeGreaterThan(0);
    expect(data.opacities[i]).toBeLessThanOrEqual(1);
  }
}

function measureTierStats(
  data: ReturnType<typeof buildNebulaSplatData>,
  start: number,
  end: number,
  step = 1
) {
  let sumSx = 0, sumSy = 0, sumSz = 0, sumAspect = 0, sumOp = 0;
  let minSx = Infinity, maxSx = -Infinity;
  let minOp = Infinity, maxOp = -Infinity;
  let sampled = 0;
  for (let i = start; i < end; i += step) {
    const i3 = i * 3;
    const sx = data.scales[i3], sy = data.scales[i3 + 1], sz = data.scales[i3 + 2];
    const op = data.opacities[i];
    sumSx += sx; sumSy += sy; sumSz += sz;
    sumAspect += sx / Math.max(1e-5, sy);
    sumOp += op;
    minSx = Math.min(minSx, sx);
    maxSx = Math.max(maxSx, sx);
    minOp = Math.min(minOp, op);
    maxOp = Math.max(maxOp, op);
    sampled++;
  }
  const n = Math.max(1, sampled);
  return {
    count: Math.max(0, end - start),
    meanSx: sumSx / n,
    meanSy: sumSy / n,
    meanSz: sumSz / n,
    minSx,
    maxSx,
    meanAspect: sumAspect / n,
    meanOp: sumOp / n,
    minOp,
    maxOp,
  };
}

function assertHexClamp(
  data: ReturnType<typeof buildNebulaSplatData>,
  count: number,
  worldRadius: number
) {
  const maxR = worldRadius * 0.80;
  const maxHalfW = maxR * (SQRT3 * 0.5);
  const tol = 1e-3;
  for (let i = 0; i < count; i++) {
    const ax = Math.abs(data.centers[i * 3]);
    const az = Math.abs(data.centers[i * 3 + 2]);
    expect(ax).toBeLessThanOrEqual(maxHalfW + tol);
    expect(az).toBeLessThanOrEqual(maxR + tol);
    expect(ax / SQRT3 + az).toBeLessThanOrEqual(maxR + tol);
  }
}

describe('gslNebulaWorker 4-scale volumetric JWST/Hubble 3DGS generators', () => {
  const morphologies: GslPlanetaryMorphology[] = ['ring', 'bipolar', 'cats-eye', 'crab-snr'];

  for (const morphology of morphologies) {
    it(`builds deterministic finite 4-scale + OB-star 3DGS buffers for planetary '${morphology}'`, () => {
      const count = 2000;
      const params = {
        mode: 'planetary' as const,
        morphology,
        count,
        seed: 4242,
        radius: 620,
        innerColorHex: '#38bdf8',
        outerColorHex: '#ec4899',
        accentColorHex: '#f59e0b',
      };

      const a = buildNebulaSplatData(params);
      const b = buildNebulaSplatData(params);

      assertValidSplatBuffers(a, count);
      expect(a.centers).toEqual(b.centers);
      expect(a.scales).toEqual(b.scales);
      expect(a.colors).toEqual(b.colors);
      expect(a.quaternions).toEqual(b.quaternions);
      expect(a.opacities).toEqual(b.opacities);

      const dustStart = Math.floor(count * 0.890);
      const starStart = Math.floor(count * 0.985);
      let maxAbsX = 0, maxAbsY = 0, maxAbsZ = 0;
      let oiiiCount = 0, halphaCount = 0, siiCount = 0;
      let smokyDustCount = 0, bokDustCount = 0, isotropicStarCount = 0;

      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        maxAbsX = Math.max(maxAbsX, Math.abs(a.centers[i3]));
        maxAbsY = Math.max(maxAbsY, Math.abs(a.centers[i3 + 1]));
        maxAbsZ = Math.max(maxAbsZ, Math.abs(a.centers[i3 + 2]));

        const r = a.colors[i3], g = a.colors[i3 + 1], bl = a.colors[i3 + 2];
        const luma = r * 0.299 + g * 0.587 + bl * 0.114;

        if (i >= starStart) {
          expect(a.scales[i3]).toBeCloseTo(a.scales[i3 + 1], 5);
          expect(a.scales[i3]).toBeCloseTo(a.scales[i3 + 2], 5);
          expect(luma).toBeGreaterThan(0.65);
          isotropicStarCount++;
        } else if (i >= dustStart) {
          if (luma < 0.045) bokDustCount++;
          else if (luma < 0.11) smokyDustCount++;
        } else {
          if (bl > 0.65 && g > 0.55 && r < 0.55) oiiiCount++;
          if (r > 0.65 && g < 0.52) halphaCount++;
          if (r > 0.72 && g > 0.50 && bl < 0.45) siiCount++;
        }
      }

      expect(maxAbsX).toBeGreaterThan(220);
      expect(maxAbsY).toBeGreaterThan(220);
      expect(maxAbsZ).toBeGreaterThan(220);

      // Authentic multi-band O-III / H-alpha / S-II emission, wispy bimodal dust (~9.5%: 60% smoky / 40% Bok), and pinpoint OB stars (~1.5%).
      expect(oiiiCount).toBeGreaterThan(150);
      expect(halphaCount).toBeGreaterThan(180);
      expect(siiCount).toBeGreaterThan(150);
      expect(smokyDustCount).toBeGreaterThan(85);
      expect(bokDustCount).toBeGreaterThan(50);
      expect(smokyDustCount + bokDustCount).toBe(starStart - dustStart);
      expect(isotropicStarCount).toBe(count - starStart);
    });
  }

  it('enforces the high-FPS 4-scale volumetric stack distribution (1.2% broad / 35.8% mid / 52.0% crisp / 9.5% wispy dust / 1.5% pinpoint OB stars) at WebGPU density', () => {
    const pCount = 800_000;
    const pR = 620;
    const planetary = buildNebulaSplatData({
      mode: 'planetary',
      morphology: 'ring',
      count: pCount,
      seed: 104729,
      radius: pR,
      innerColorHex: '#22d3ee',
      outerColorHex: '#f43f5e',
      accentColorHex: '#fbbf24',
    });

    const pBroadEnd = Math.floor(pCount * 0.012);
    const pMidEnd = Math.floor(pCount * 0.370);
    const pFineEnd = Math.floor(pCount * 0.890);
    const pDustEnd = Math.floor(pCount * 0.985);

    const pBroad = measureTierStats(planetary, 0, pBroadEnd, 4);
    const pMid = measureTierStats(planetary, pBroadEnd, pMidEnd, 16);
    const pFine = measureTierStats(planetary, pMidEnd, pFineEnd, 16);
    const pDust = measureTierStats(planetary, pFineEnd, pDustEnd, 16);
    const pStars = measureTierStats(planetary, pDustEnd, pCount, 4);

    // Exact tier share proportions preventing fullscreen overdraw
    expect(pBroad.count / pCount).toBeCloseTo(0.012, 3);
    expect(pMid.count / pCount).toBeCloseTo(0.358, 3);
    expect(pFine.count / pCount).toBeCloseTo(0.520, 3);
    expect(pDust.count / pCount).toBeCloseTo(0.095, 3);
    expect(pStars.count / pCount).toBeCloseTo(0.015, 3);

    // Tier 0: Broad atmospheric body (`0.036–0.076 R`, opacity `0.012–0.028`)
    expect(pBroad.minSx / pR).toBeGreaterThanOrEqual(0.035);
    expect(pBroad.meanSx / pR).toBeGreaterThanOrEqual(0.050);
    expect(pBroad.meanSx / pR).toBeLessThanOrEqual(0.062);
    expect(pBroad.minOp).toBeGreaterThanOrEqual(0.012 - 1e-4);
    expect(pBroad.maxOp).toBeLessThanOrEqual(0.028 + 1e-4);
    expect(pBroad.meanAspect).toBeGreaterThan(1.2);
    expect(pBroad.meanAspect).toBeLessThan(1.55);

    // Tier 1: Billowing mid cloud banks (`0.0080–0.0195 R`, opacity `0.028–0.088`)
    expect(pMid.maxSx / pR).toBeLessThan(0.022);
    expect(pMid.meanSx / pR).toBeGreaterThanOrEqual(0.012);
    expect(pMid.meanSx / pR).toBeLessThanOrEqual(0.016);
    expect(pMid.minOp).toBeGreaterThanOrEqual(0.028 - 1e-4);
    expect(pMid.maxOp).toBeLessThanOrEqual(0.088 + 1e-4);
    expect(pMid.meanAspect).toBeGreaterThan(pBroad.meanAspect);

    // Tier 2: Crisp JWST S-II / O-III shock filaments & knots (`0.0028–0.0084 R`, opacity `0.065–0.165`)
    expect(pFine.meanSx / pR).toBeGreaterThanOrEqual(0.0048);
    expect(pFine.meanSx / pR).toBeLessThanOrEqual(0.0066);
    expect(pFine.minOp).toBeGreaterThanOrEqual(0.065 - 1e-4);
    expect(pFine.maxOp).toBeLessThanOrEqual(0.165 + 1e-4);
    expect(pFine.meanAspect).toBeGreaterThan(pMid.meanAspect);

    // Tier 3: Wispy anisotropic dark dust (`0.08–0.36` opacity) + pinpoint isotropic OB stars (`aspect == 1.0`)
    expect(pDust.maxSx / pR).toBeLessThan(0.022);
    expect(pDust.minOp).toBeGreaterThanOrEqual(0.08 - 1e-4);
    expect(pDust.maxOp).toBeLessThanOrEqual(0.36 + 1e-4);
    expect(pDust.meanAspect).toBeGreaterThan(1.9);
    expect(pStars.meanAspect).toBeCloseTo(1.0, 4);
    expect(pStars.meanSx / pR).toBeLessThan(0.0028);

    // Count all broad splats (`sx >= 0.035 R`) across sampled population: must stay ~1.2% (zero overdraw spike)
    let broadOverdrawSampled = 0, totalSampled = 0;
    for (let i = 0; i < pCount; i += 16) {
      if (planetary.scales[i * 3] >= pR * 0.035) broadOverdrawSampled++;
      totalSampled++;
    }
    const broadFrac = broadOverdrawSampled / totalSampled;
    expect(broadFrac).toBeGreaterThan(0.009);
    expect(broadFrac).toBeLessThan(0.016);

    // Strict monotonic 4-scale cascade
    expect(pBroad.meanSx).toBeGreaterThan(pMid.meanSx * 3.5);
    expect(pMid.meanSx).toBeGreaterThan(pFine.meanSx * 2.2);
    expect(pFine.meanSx).toBeGreaterThan(pStars.meanSx * 2.2);

    // Verify matching high-FPS 4-scale cascade in Sector mode (`worldRadius = 110`)
    const sCount = 500_000;
    const sR = 110;
    const sector = buildNebulaSplatData({
      mode: 'sector',
      count: sCount,
      seed: 882377,
      worldRadius: sR,
      hasDenseNebula: true,
      baseColorHex: '#0ea5e9',
    });

    const sBroad = measureTierStats(sector, 0, Math.floor(sCount * 0.012), 4);
    const sMid = measureTierStats(sector, Math.floor(sCount * 0.012), Math.floor(sCount * 0.370), 16);
    const sFine = measureTierStats(sector, Math.floor(sCount * 0.370), Math.floor(sCount * 0.890), 16);
    const sDust = measureTierStats(sector, Math.floor(sCount * 0.890), Math.floor(sCount * 0.985), 16);
    const sStars = measureTierStats(sector, Math.floor(sCount * 0.985), sCount, 4);

    expect(sBroad.minSx / sR).toBeGreaterThanOrEqual(0.035);
    expect(sBroad.meanSx / sR).toBeGreaterThanOrEqual(0.052);
    expect(sBroad.meanSx / sR).toBeLessThanOrEqual(0.066);
    expect(sMid.meanSx / sR).toBeGreaterThanOrEqual(0.0125);
    expect(sMid.meanSx / sR).toBeLessThanOrEqual(0.0175);
    expect(sFine.meanSx / sR).toBeGreaterThanOrEqual(0.0052);
    expect(sFine.meanSx / sR).toBeLessThanOrEqual(0.0074);
    expect(sDust.minOp).toBeGreaterThanOrEqual(0.08 - 1e-4);
    expect(sDust.maxOp).toBeLessThanOrEqual(0.36 + 1e-4);
    expect(sDust.meanAspect).toBeGreaterThan(1.9);
    expect(sStars.meanAspect).toBeCloseTo(1.0, 4);
    expect(sStars.meanSx / sR).toBeLessThan(0.0030);
    expect(sBroad.meanSx).toBeGreaterThan(sMid.meanSx * 3.5);
    expect(sMid.meanSx).toBeGreaterThan(sFine.meanSx * 2.1);
    expect(sFine.meanSx).toBeGreaterThan(sStars.meanSx * 2.2);
  });

  it('keeps the Ring nebula interior cavity open and translucent surrounded by a crisp torus ring and radial cometary knots', () => {
    const count = 8000;
    const R = 620;
    const data = buildNebulaSplatData({
      mode: 'planetary',
      morphology: 'ring',
      count,
      seed: 77113,
      radius: R,
      innerColorHex: '#22d3ee',
      outerColorHex: '#f43f5e',
      accentColorHex: '#fbbf24',
    });

    assertValidSplatBuffers(data, count);

    const broadEnd = Math.floor(count * 0.012);
    const midEnd = Math.floor(count * 0.370);
    const fineEnd = Math.floor(count * 0.890);

    let cavityCount = 0, torusCount = 0;
    let cavityOpSum = 0, torusOpSum = 0;
    let fineInCavity = 0, radialKnotAlignSum = 0, radialKnotCount = 0;

    for (let i = 0; i < fineEnd; i++) {
      const i3 = i * 3;
      const px = data.centers[i3], pz = data.centers[i3 + 2];
      const rXZ = Math.hypot(px, pz);
      const op = data.opacities[i];

      if (rXZ < R * 0.42) {
        cavityCount++;
        cavityOpSum += op;
        if (i >= midEnd) fineInCavity++;
      } else if (rXZ >= R * 0.48 && rXZ <= R * 1.08) {
        torusCount++;
        torusOpSum += op;
      }

      // Check radial alignment of Tier 2 cometary knots (`tu < 0.58` inside `midEnd..fineEnd`)
      if (i >= midEnd && i < midEnd + Math.floor((fineEnd - midEnd) * 0.58) && rXZ > 1e-3) {
        const i4 = i * 4;
        const qx = data.quaternions[i4], qy = data.quaternions[i4 + 1];
        const qz = data.quaternions[i4 + 2], qw = data.quaternions[i4 + 3];
        const tx = 1 - 2 * (qy * qy + qz * qz);
        const tz = 2 * (qx * qz - qw * qy);
        radialKnotAlignSum += Math.abs(tx * (px / rXZ) + tz * (pz / rXZ));
        radialKnotCount++;
      }
    }

    // Verify cavity opacity attenuation on Tier 0/1 cavity slices (`opMod = 0.45`)
    const cavT1Count = Math.floor((midEnd - broadEnd) * 0.08);
    const cavT1Stats = measureTierStats(data, broadEnd, broadEnd + cavT1Count);
    const torusT1Stats = measureTierStats(data, broadEnd + cavT1Count, midEnd);
    expect(cavT1Stats.meanOp).toBeLessThan(torusT1Stats.meanOp * 0.82);

    // Interior cavity holds < 6% of emission splats while torus + knots dominate (> 80%)
    expect(cavityCount / fineEnd).toBeLessThan(0.06);
    expect(torusCount / fineEnd).toBeGreaterThan(0.80);
    expect(fineInCavity).toBeLessThan(30);
    expect(cavityOpSum / Math.max(1, cavityCount)).toBeLessThan((torusOpSum / Math.max(1, torusCount)) * 0.72);
    expect(radialKnotAlignSum / Math.max(1, radialKnotCount)).toBeGreaterThan(0.82);
  });

  it('builds billowing Butterfly/Carina hourglass bipolar lobes (zero corkscrew helix) with dark dust waist and OB stars', () => {
    const count = 4000;
    const R = 620;
    const data = buildNebulaSplatData({
      mode: 'planetary',
      morphology: 'bipolar',
      count,
      seed: 229147,
      radius: R,
      innerColorHex: '#22d3ee',
      outerColorHex: '#f97316',
      accentColorHex: '#a855f7',
    });

    const emissionEnd = Math.floor(count * 0.890);
    const starStart = Math.floor(count * 0.985);

    // Billowing hourglass wings across both poles: broad volumetric lobes, zero narrow polar corkscrew tube.
    let maxWingR = 0, maxWingY = 0;
    let midLobeRadSum = 0, midLobeRadSqSum = 0, midLobeCount = 0, tightAxisTubeCount = 0;
    let radialOutSum = 0, vertAlignSum = 0;
    let northCount = 0, southCount = 0;

    for (let i = 0; i < emissionEnd; i++) {
      const i3 = i * 3;
      const i4 = i * 4;
      const px = data.centers[i3], py = data.centers[i3 + 1], pz = data.centers[i3 + 2];
      const rad = Math.hypot(px, pz);
      maxWingR = Math.max(maxWingR, rad);
      maxWingY = Math.max(maxWingY, Math.abs(py));
      if (py > 0) northCount++;
      else southCount++;

      if (Math.abs(py) > R * 0.35 && Math.abs(py) < R * 0.95 && rad > 1e-3) {
        const rNorm = rad / R;
        midLobeRadSum += rNorm;
        midLobeRadSqSum += rNorm * rNorm;
        midLobeCount++;
        if (rad < R * 0.16) tightAxisTubeCount++;

        // Local +X axis from unit quaternion (qx, qy, qz, qw)
        const qx = data.quaternions[i4], qy = data.quaternions[i4 + 1];
        const qz = data.quaternions[i4 + 2], qw = data.quaternions[i4 + 3];
        const tx = 1 - 2 * (qy * qy + qz * qz);
        const ty = 2 * (qx * qy + qw * qz);
        const tz = 2 * (qx * qz - qw * qy);
        radialOutSum += Math.abs(tx * (px / rad) + tz * (pz / rad));
        vertAlignSum += Math.abs(ty);
      }
    }

    const nMid = Math.max(1, midLobeCount);
    const meanMidLobeRNorm = midLobeRadSum / nMid;
    const stdMidLobeRNorm = Math.sqrt(Math.max(0, midLobeRadSqSum / nMid - meanMidLobeRNorm * meanMidLobeRNorm));
    const tightTubeFrac = tightAxisTubeCount / nMid;
    const meanRadialOut = radialOutSum / nMid;
    const meanVertAlign = vertAlignSum / nMid;

    expect(maxWingR).toBeGreaterThan(R * 0.85);
    expect(maxWingY).toBeGreaterThan(R * 1.15);
    expect(northCount).toBeGreaterThan(1400);
    expect(southCount).toBeGreaterThan(1400);
    expect(meanMidLobeRNorm).toBeGreaterThan(0.45); // Broad billowing hourglass wings, not tight jet cone
    expect(stdMidLobeRNorm).toBeGreaterThan(0.12); // Volumetric 3D cloud thickness, not hollow wire helix
    expect(tightTubeFrac).toBeLessThan(0.06); // Zero narrow axial corkscrew jet column
    expect(meanVertAlign).toBeGreaterThan(0.42); // Outward polar billowing dominates
    expect(meanRadialOut).toBeGreaterThan(0.30); // Radial flaring sheets rather than pure azimuthal spiral

    // Tier 3 (0.890..0.985): ragged torn dark equatorial dust spokes with angular light gaps + Bok pillars
    let smokyWaist = 0, bokWaist = 0;
    let spokeCrestDust = 0, spokeGapDust = 0;
    const seedOff = (229147 & 1023) * 0.073;
    for (let i = emissionEnd; i < starStart; i++) {
      const i3 = i * 3;
      const luma = data.colors[i3] * 0.299 + data.colors[i3 + 1] * 0.587 + data.colors[i3 + 2] * 0.114;
      expect(Math.abs(data.centers[i3 + 1])).toBeLessThan(R * 0.50);
      const phi = Math.atan2(data.centers[i3 + 2], data.centers[i3]);
      if (Math.sin(phi * 5.0 + seedOff) >= 0) spokeCrestDust++;
      else spokeGapDust++;
      if (luma < 0.045) {
        bokWaist++;
        expect(data.opacities[i]).toBeGreaterThanOrEqual(0.18 - 1e-4);
        expect(data.opacities[i]).toBeLessThanOrEqual(0.36 + 1e-4);
      } else {
        smokyWaist++;
        expect(luma).toBeLessThan(0.11);
        expect(data.opacities[i]).toBeGreaterThanOrEqual(0.08 - 1e-4);
        expect(data.opacities[i]).toBeLessThanOrEqual(0.17 + 1e-4);
      }
    }
    expect(bokWaist).toBeGreaterThan(110);
    expect(smokyWaist).toBeGreaterThan(175);
    expect(spokeCrestDust).toBeGreaterThan(spokeGapDust * 1.4);
  });

  it('builds Pillars-of-Creation 4-scale sector clouds, luminous cyan/gold rims, Bok dust trunks, OB stars, and strict hex clamp', () => {
    const blobs: SectorNebulaBlob[] = [
      { cx: 320, cy: 300, rx: 140, ry: 100, rotation: 28, coreColor: '#f472b6', midColor: '#7c3aed', opacity: 0.72 },
      { cx: 410, cy: 360, rx: 120, ry: 95, rotation: -40, coreColor: '#38bdf8', midColor: '#0284c7', opacity: 0.65 },
    ];
    const dustLanes: SectorNebulaDustLane[] = [
      { x1: 220, y1: 260, cx: 350, cy: 330, x2: 470, y2: 390, strokeWidth: 28, opacity: 0.78 },
    ];

    const count = 4000;
    const worldRadius = 110;
    const data = buildNebulaSplatData({
      mode: 'sector',
      count,
      seed: 9001,
      worldRadius,
      hasDenseNebula: true,
      baseColorHex: '#38bdf8',
      hexCenterX: 350,
      hexCenterY: 330,
      scale: 0.34,
      blobs,
      dustLanes,
    });

    assertValidSplatBuffers(data, count);
    assertHexClamp(data, count, worldRadius);

    const broadEnd = Math.floor(count * 0.012);
    const midEnd = Math.floor(count * 0.370);
    const fineEnd = Math.floor(count * 0.890);
    const dustEnd = Math.floor(count * 0.985);

    let cyanRimCount = 0, goldRimCount = 0;
    let smokyDustCount = 0, bokDustCount = 0;
    let minDustY = Infinity, maxDustY = -Infinity;

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const r = data.colors[i3], g = data.colors[i3 + 1], b = data.colors[i3 + 2];
      const luma = r * 0.299 + g * 0.587 + b * 0.114;
      const op = data.opacities[i];

      if (i < broadEnd) {
        expect(luma).toBeGreaterThan(0.08);
        expect(op).toBeGreaterThanOrEqual(0.012 - 1e-4);
        expect(op).toBeLessThanOrEqual(0.028 + 1e-4);
      } else if (i < midEnd) {
        expect(luma).toBeGreaterThan(0.08);
        expect(op).toBeGreaterThanOrEqual(0.028 - 1e-4);
        expect(op).toBeLessThanOrEqual(0.088 + 1e-4);
      } else if (i < fineEnd) {
        // Luminous cyan/gold JWST ionization rims & ridges
        expect(luma).toBeGreaterThan(0.45);
        expect(op).toBeGreaterThanOrEqual(0.065 - 1e-4);
        expect(op).toBeLessThanOrEqual(0.165 + 1e-4);
        if (b > 0.65 && g > 0.70) cyanRimCount++;
        if (r > 0.70 && g > 0.65 && b < 0.55) goldRimCount++;
      } else if (i < dustEnd) {
        if (luma < 0.045) {
          bokDustCount++;
          expect(op).toBeGreaterThanOrEqual(0.18 - 1e-4);
          expect(op).toBeLessThanOrEqual(0.36 + 1e-4);
        } else {
          smokyDustCount++;
          expect(luma).toBeLessThan(0.11);
          expect(op).toBeGreaterThanOrEqual(0.08 - 1e-4);
          expect(op).toBeLessThanOrEqual(0.17 + 1e-4);
        }
        minDustY = Math.min(minDustY, data.centers[i3 + 1]);
        maxDustY = Math.max(maxDustY, data.centers[i3 + 1]);
      } else {
        // Embedded pinpoint OB star cores + halos
        expect(data.scales[i3]).toBeCloseTo(data.scales[i3 + 1], 5);
        expect(data.scales[i3]).toBeCloseTo(data.scales[i3 + 2], 5);
        expect(luma).toBeGreaterThan(0.65);
      }
    }

    expect(cyanRimCount).toBeGreaterThan(350);
    expect(goldRimCount).toBeGreaterThan(350);
    expect(smokyDustCount).toBeGreaterThan(175);
    expect(bokDustCount).toBeGreaterThan(110);
    // Towering 3D Pillars-of-Creation trunk vertical relief.
    expect(maxDustY - minDustY).toBeGreaterThan(18);
  });

  it('builds hex-clamped ambient ISM fallback in sector mode when no dense nebula blobs or dust lanes exist', () => {
    const count = 800;
    const worldRadius = 110;
    const data = buildNebulaSplatData({
      mode: 'sector',
      count,
      seed: 1337,
      worldRadius,
      hasDenseNebula: false,
      baseColorHex: '#60a5fa',
    });

    assertValidSplatBuffers(data, count);
    assertHexClamp(data, count, worldRadius);

    let smokyCount = 0, bokCount = 0;
    for (let i = Math.floor(count * 0.890); i < Math.floor(count * 0.985); i++) {
      const luma =
        data.colors[i * 3] * 0.299 +
        data.colors[i * 3 + 1] * 0.587 +
        data.colors[i * 3 + 2] * 0.114;
      if (luma < 0.045) bokCount++;
      else if (luma < 0.11) smokyCount++;
    }
    expect(bokCount).toBeGreaterThan(16);
    expect(smokyCount).toBeGreaterThan(28);
  });

  it('resolves WebGPU micro-splat budgets up to 1.2M cap and caps WebGL2 cleanly at 80k', () => {
    for (const mode of ['planetary', 'sector'] as const) {
      expect(resolveNebulaSplatBudget(mode, 2_000_000, true)).toBe(500_000);
      expect(resolveNebulaSplatBudget(mode, 4_000_000, true)).toBe(800_000);
      expect(resolveNebulaSplatBudget(mode, 12_000_000, true)).toBe(1_200_000);
      expect(resolveNebulaSplatBudget(mode, 20_000_000, true)).toBe(1_200_000);
      expect(resolveNebulaSplatBudget(mode, 50_000_000, true)).toBe(1_200_000);

      // Monotonic WebGPU ramp
      const b100k = resolveNebulaSplatBudget(mode, 100_000, true);
      const b1m = resolveNebulaSplatBudget(mode, 1_000_000, true);
      const b2m = resolveNebulaSplatBudget(mode, 2_000_000, true);
      const b4m = resolveNebulaSplatBudget(mode, 4_000_000, true);
      const b12m = resolveNebulaSplatBudget(mode, 12_000_000, true);
      expect(b100k).toBeLessThan(b1m);
      expect(b1m).toBeLessThan(b2m);
      expect(b2m).toBeLessThan(b4m);
      expect(b4m).toBeLessThan(b12m);

      // WebGL2 fallback capped cleanly at 80k across all targets
      expect(resolveNebulaSplatBudget(mode, 100_000, false)).toBe(40_000);
      expect(resolveNebulaSplatBudget(mode, 2_000_000, false)).toBeLessThanOrEqual(80_000);
      expect(resolveNebulaSplatBudget(mode, 4_000_000, false)).toBe(80_000);
      expect(resolveNebulaSplatBudget(mode, 12_000_000, false)).toBe(80_000);
      expect(resolveNebulaSplatBudget(mode, 20_000_000, false)).toBe(80_000);
    }
  });
});
