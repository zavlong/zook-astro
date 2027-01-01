import { describe, expect, it } from 'vitest';
import {
  buildNebulaSplatData,
  type GslPlanetaryMorphology,
} from './gslNebulaWorker';
import { resolveNebulaSplatBudget } from './gslNebulaController';
import type { SectorNebulaBlob, SectorNebulaDustLane } from '../../../../core/data/sectorData';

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

describe('gslNebulaWorker JWST/Hubble micro-splat 3DGS generators', () => {
  const morphologies: GslPlanetaryMorphology[] = ['ring', 'bipolar', 'cats-eye', 'crab-snr'];

  for (const morphology of morphologies) {
    it(`builds deterministic finite multi-band 3DGS buffers for planetary '${morphology}'`, () => {
      const params = {
        mode: 'planetary' as const,
        morphology,
        count: 1000,
        seed: 4242,
        radius: 620,
        innerColorHex: '#38bdf8',
        outerColorHex: '#ec4899',
        accentColorHex: '#f59e0b',
      };

      const a = buildNebulaSplatData(params);
      const b = buildNebulaSplatData(params);

      assertValidSplatBuffers(a, 1000);
      expect(a.centers).toEqual(b.centers);
      expect(a.scales).toEqual(b.scales);
      expect(a.colors).toEqual(b.colors);
      expect(a.quaternions).toEqual(b.quaternions);
      expect(a.opacities).toEqual(b.opacities);

      let maxAbsX = 0, maxAbsY = 0, maxAbsZ = 0;
      let oiiiCount = 0, halphaCount = 0, siiCount = 0, darkDustCount = 0;
      for (let i = 0; i < 1000; i++) {
        const i3 = i * 3;
        maxAbsX = Math.max(maxAbsX, Math.abs(a.centers[i3]));
        maxAbsY = Math.max(maxAbsY, Math.abs(a.centers[i3 + 1]));
        maxAbsZ = Math.max(maxAbsZ, Math.abs(a.centers[i3 + 2]));

        const r = a.colors[i3], g = a.colors[i3 + 1], bl = a.colors[i3 + 2];
        const luma = r * 0.299 + g * 0.587 + bl * 0.114;
        if (luma < 0.05) darkDustCount++;
        if (bl > 0.65 && g > 0.55 && r < 0.55) oiiiCount++;
        if (r > 0.65 && g < 0.52) halphaCount++;
        if (r > 0.72 && g > 0.50 && bl < 0.45) siiCount++;
      }

      expect(maxAbsX).toBeGreaterThan(220);
      expect(maxAbsY).toBeGreaterThan(220);
      expect(maxAbsZ).toBeGreaterThan(220);

      // Authentic multi-band O-III / H-alpha / S-II ionization strata across every morphology.
      expect(oiiiCount).toBeGreaterThan(40);
      expect(halphaCount).toBeGreaterThan(60);
      expect(siiCount).toBeGreaterThan(40);
      expect(darkDustCount).toBeGreaterThan(15);
    });
  }

  it('enforces micro-splat sizing invariants (0.16x-0.28x legacy blob radii) at WebGPU density', () => {
    // Legacy 150k planetary baseline at R=620: mean sx ~13.8, mean sy ~6.8, mean sz ~5.1.
    const planetary = buildNebulaSplatData({
      mode: 'planetary',
      morphology: 'ring',
      count: 800_000,
      seed: 104729,
      radius: 620,
      innerColorHex: '#22d3ee',
      outerColorHex: '#f43f5e',
      accentColorHex: '#fbbf24',
    });

    let sumSx = 0, sumSy = 0, sumSz = 0, sumAspect = 0;
    const step = 16; // deterministic stride sample (50,000 splats)
    let sampled = 0;
    for (let i = 0; i < 800_000; i += step) {
      const i3 = i * 3;
      const sx = planetary.scales[i3], sy = planetary.scales[i3 + 1], sz = planetary.scales[i3 + 2];
      sumSx += sx; sumSy += sy; sumSz += sz;
      sumAspect += sx / Math.max(1e-4, sy);
      sampled++;
    }
    const meanSx = sumSx / sampled;
    const meanSy = sumSy / sampled;
    const meanSz = sumSz / sampled;
    const meanAspect = sumAspect / sampled;

    // 0.16x..0.28x of legacy planetary (~13.8 / ~6.8 / ~5.1):
    expect(meanSx).toBeGreaterThanOrEqual(2.2);
    expect(meanSx).toBeLessThanOrEqual(4.2);
    expect(meanSy).toBeGreaterThanOrEqual(0.8);
    expect(meanSy).toBeLessThanOrEqual(1.9);
    expect(meanSz).toBeGreaterThanOrEqual(0.6);
    expect(meanSz).toBeLessThanOrEqual(1.5);
    expect(meanAspect).toBeGreaterThan(2.5);

    // Legacy 180k sector baseline at worldR=110: mean sx ~1.92, mean sy ~1.02, mean sz ~0.85.
    const sector = buildNebulaSplatData({
      mode: 'sector',
      count: 500_000,
      seed: 882377,
      worldRadius: 110,
      hasDenseNebula: true,
      baseColorHex: '#0ea5e9',
    });

    let sSumSx = 0, sSumSy = 0, sSumSz = 0, sCount = 0;
    for (let i = 0; i < 500_000; i += 10) {
      const i3 = i * 3;
      sSumSx += sector.scales[i3];
      sSumSy += sector.scales[i3 + 1];
      sSumSz += sector.scales[i3 + 2];
      sCount++;
    }
    const sMeanSx = sSumSx / sCount;
    const sMeanSy = sSumSy / sCount;
    const sMeanSz = sSumSz / sCount;

    // At 500k (dScale=1.168), strictly within micro-splat envelope (~0.20x-0.30x legacy).
    expect(sMeanSx).toBeGreaterThanOrEqual(0.32);
    expect(sMeanSx).toBeLessThanOrEqual(0.66);
    expect(sMeanSy).toBeGreaterThanOrEqual(0.14);
    expect(sMeanSy).toBeLessThanOrEqual(0.28);
    expect(sMeanSz).toBeGreaterThanOrEqual(0.11);
    expect(sMeanSz).toBeLessThanOrEqual(0.24);
  });

  it('generates swirling helical magnetic bipolar jets, bow-shock plumes, and layered dark waist', () => {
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

    // Check equatorial waist dark dust torus (u in [0.42, 0.68)).
    const waistStart = Math.floor(count * 0.42);
    const waistEnd = Math.floor(count * 0.68);
    let waistDarkDust = 0;
    let waistBrightRim = 0;
    for (let i = waistStart; i < waistEnd; i++) {
      const i3 = i * 3;
      const luma = data.colors[i3] * 0.299 + data.colors[i3 + 1] * 0.587 + data.colors[i3 + 2] * 0.114;
      expect(Math.abs(data.centers[i3 + 1])).toBeLessThan(R * 0.30);
      if (luma < 0.045) {
        waistDarkDust++;
        expect(data.opacities[i]).toBeGreaterThanOrEqual(0.40);
      } else {
        waistBrightRim++;
      }
    }
    expect(waistDarkDust).toBeGreaterThan(400);
    expect(waistBrightRim).toBeGreaterThan(400);

    // Check swirling helical magnetic jets (u in [0.68, 0.88)): strong azimuthal tangent swirl.
    const jetStart = Math.floor(count * 0.68);
    const jetEnd = Math.floor(count * 0.88);
    let swirlSum = 0;
    let jetRadialSum = 0;
    let jetSamples = 0;
    for (let i = jetStart; i < jetEnd; i++) {
      const i3 = i * 3;
      const i4 = i * 4;
      const px = data.centers[i3], pz = data.centers[i3 + 2];
      const rad = Math.hypot(px, pz);
      if (rad < 1e-3) continue;
      // Local +X axis of splat from unit quaternion (qx, qy, qz, qw).
      const qx = data.quaternions[i4], qy = data.quaternions[i4 + 1];
      const qz = data.quaternions[i4 + 2], qw = data.quaternions[i4 + 3];
      const tx = 1 - 2 * (qy * qy + qz * qz);
      const tz = 2 * (qx * qz - qw * qy);
      const azDot = Math.abs(tx * (-pz / rad) + tz * (px / rad));
      swirlSum += azDot;
      jetRadialSum += rad;
      jetSamples++;
    }
    const meanAzimuthalSwirl = swirlSum / Math.max(1, jetSamples);
    const meanJetRadius = jetRadialSum / Math.max(1, jetSamples);
    expect(meanAzimuthalSwirl).toBeGreaterThan(0.45); // Helical wrap, not straight vertical cone!
    expect(meanJetRadius).toBeGreaterThan(R * 0.06);

    // Check bow-shock dispersal plumes (u in [0.88, 1.0)) flare widely at polar tips.
    const plumeStart = Math.floor(count * 0.88);
    let maxPlumeR = 0;
    let maxPlumeY = 0;
    for (let i = plumeStart; i < count; i++) {
      const i3 = i * 3;
      maxPlumeR = Math.max(maxPlumeR, Math.hypot(data.centers[i3], data.centers[i3 + 2]));
      maxPlumeY = Math.max(maxPlumeY, Math.abs(data.centers[i3 + 1]));
    }
    expect(maxPlumeR).toBeGreaterThan(R * 0.45);
    expect(maxPlumeY).toBeGreaterThan(R * 1.15);
  });

  it('builds Pillars-of-Creation dark Bok dust trunks (#070407) with luminous cyan/gold ionization rims', () => {
    const blobs: SectorNebulaBlob[] = [
      { cx: 320, cy: 300, rx: 140, ry: 100, rotation: 28, coreColor: '#f472b6', midColor: '#7c3aed', opacity: 0.72 },
      { cx: 410, cy: 360, rx: 120, ry: 95, rotation: -40, coreColor: '#38bdf8', midColor: '#0284c7', opacity: 0.65 },
    ];
    const dustLanes: SectorNebulaDustLane[] = [
      { x1: 220, y1: 260, cx: 350, cy: 330, x2: 470, y2: 390, strokeWidth: 28, opacity: 0.78 },
    ];

    const count = 2000;
    const data = buildNebulaSplatData({
      mode: 'sector',
      count,
      seed: 9001,
      worldRadius: 110,
      hasDenseNebula: true,
      baseColorHex: '#38bdf8',
      hexCenterX: 350,
      hexCenterY: 330,
      scale: 0.34,
      blobs,
      dustLanes,
    });

    assertValidSplatBuffers(data, count);

    const gasEnd = Math.floor(count * 0.56);
    const dustEnd = Math.floor(count * 0.82);

    let emissionCount = 0;
    let darkDustCount = 0;
    let minDustY = Infinity, maxDustY = -Infinity;
    let cyanRimCount = 0, goldRimCount = 0;

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const r = data.colors[i3], g = data.colors[i3 + 1], b = data.colors[i3 + 2];
      const luma = r * 0.299 + g * 0.587 + b * 0.114;
      const op = data.opacities[i];

      if (i < gasEnd) {
        emissionCount++;
        expect(luma).toBeGreaterThan(0.08);
        expect(op).toBeGreaterThanOrEqual(0.08);
        expect(op).toBeLessThanOrEqual(0.32);
      } else if (i < dustEnd) {
        darkDustCount++;
        expect(luma).toBeLessThan(0.045); // Deep charcoal #070407 Bok dust trunks
        expect(op).toBeGreaterThanOrEqual(0.35);
        expect(op).toBeLessThanOrEqual(0.72);
        minDustY = Math.min(minDustY, data.centers[i3 + 1]);
        maxDustY = Math.max(maxDustY, data.centers[i3 + 1]);
      } else {
        // Luminous cyan/gold ionization rim edges
        expect(luma).toBeGreaterThan(0.45);
        expect(op).toBeGreaterThanOrEqual(0.14);
        expect(op).toBeLessThanOrEqual(0.32);
        if (b > 0.65 && g > 0.70) cyanRimCount++;
        if (r > 0.70 && g > 0.65 && b < 0.55) goldRimCount++;
      }
    }

    expect(emissionCount).toBe(gasEnd);
    expect(darkDustCount).toBe(dustEnd - gasEnd);
    // Towering 3D Pillars-of-Creation trunk vertical relief.
    expect(maxDustY - minDustY).toBeGreaterThan(18);
    expect(cyanRimCount).toBeGreaterThan(60);
    expect(goldRimCount).toBeGreaterThan(60);
  });

  it('builds ambient ISM fallback in sector mode when no dense nebula blobs or dust lanes exist', () => {
    const data = buildNebulaSplatData({
      mode: 'sector',
      count: 600,
      seed: 1337,
      worldRadius: 110,
      hasDenseNebula: false,
      baseColorHex: '#60a5fa',
    });

    assertValidSplatBuffers(data, 600);

    let darkDustCount = 0;
    for (let i = 0; i < 600; i++) {
      const luma =
        data.colors[i * 3] * 0.299 +
        data.colors[i * 3 + 1] * 0.587 +
        data.colors[i * 3 + 2] * 0.114;
      if (luma < 0.05) darkDustCount++;
    }
    expect(darkDustCount).toBeGreaterThan(100);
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
