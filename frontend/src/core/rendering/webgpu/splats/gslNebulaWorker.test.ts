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

describe('gslNebulaWorker procedural 3DGS generators', () => {
  const morphologies: GslPlanetaryMorphology[] = ['ring', 'bipolar', 'cats-eye', 'crab-snr'];

  for (const morphology of morphologies) {
    it(`builds deterministic finite 3DGS buffers for planetary '${morphology}' morphology`, () => {
      const params = {
        mode: 'planetary' as const,
        morphology,
        count: 600,
        seed: 4242,
        radius: 620,
        innerColorHex: '#38bdf8',
        outerColorHex: '#ec4899',
        accentColorHex: '#f59e0b',
      };

      const a = buildNebulaSplatData(params);
      const b = buildNebulaSplatData(params);

      assertValidSplatBuffers(a, 600);
      expect(a.centers).toEqual(b.centers);
      expect(a.scales).toEqual(b.scales);
      expect(a.colors).toEqual(b.colors);
      expect(a.quaternions).toEqual(b.quaternions);
      expect(a.opacities).toEqual(b.opacities);

      // Verify genuine 3D volumetric extent (non-degenerate along all 3 axes).
      let maxAbsX = 0, maxAbsY = 0, maxAbsZ = 0;
      let darkDustCount = 0;
      for (let i = 0; i < 600; i++) {
        maxAbsX = Math.max(maxAbsX, Math.abs(a.centers[i * 3]));
        maxAbsY = Math.max(maxAbsY, Math.abs(a.centers[i * 3 + 1]));
        maxAbsZ = Math.max(maxAbsZ, Math.abs(a.centers[i * 3 + 2]));
        const luma =
          a.colors[i * 3] * 0.299 +
          a.colors[i * 3 + 1] * 0.587 +
          a.colors[i * 3 + 2] * 0.114;
        if (luma < 0.06) darkDustCount++;
      }

      expect(maxAbsX).toBeGreaterThan(200);
      expect(maxAbsY).toBeGreaterThan(200);
      expect(maxAbsZ).toBeGreaterThan(200);

      if (morphology === 'bipolar') {
        // Bipolar hourglass must include pinched equatorial dark absorption dust band.
        expect(darkDustCount).toBeGreaterThan(40);
      }
    });
  }

  it('builds sector emission gas & physically occluding dark Bok globule absorption dust lanes', () => {
    const blobs: SectorNebulaBlob[] = [
      {
        cx: 320,
        cy: 300,
        rx: 140,
        ry: 100,
        rotation: 28,
        coreColor: '#f472b6',
        midColor: '#7c3aed',
        opacity: 0.72,
      },
      {
        cx: 410,
        cy: 360,
        rx: 120,
        ry: 95,
        rotation: -40,
        coreColor: '#38bdf8',
        midColor: '#0284c7',
        opacity: 0.65,
      },
    ];
    const dustLanes: SectorNebulaDustLane[] = [
      {
        x1: 220,
        y1: 260,
        cx: 350,
        cy: 330,
        x2: 470,
        y2: 390,
        strokeWidth: 28,
        opacity: 0.78,
      },
    ];

    const data = buildNebulaSplatData({
      mode: 'sector',
      count: 800,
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

    assertValidSplatBuffers(data, 800);

    let emissionCount = 0;
    let darkDustCount = 0;
    let maxGasOpacity = 0;
    let minDustOpacity = 1;

    for (let i = 0; i < 800; i++) {
      const r = data.colors[i * 3];
      const g = data.colors[i * 3 + 1];
      const b = data.colors[i * 3 + 2];
      const luma = r * 0.299 + g * 0.587 + b * 0.114;
      const op = data.opacities[i];

      if (luma < 0.06) {
        darkDustCount++;
        minDustOpacity = Math.min(minDustOpacity, op);
        expect(op).toBeGreaterThanOrEqual(0.35);
        expect(op).toBeLessThanOrEqual(0.72);
      } else {
        emissionCount++;
        maxGasOpacity = Math.max(maxGasOpacity, op);
        expect(op).toBeGreaterThanOrEqual(0.08);
        expect(op).toBeLessThanOrEqual(0.32);
      }
    }

    expect(emissionCount).toBeGreaterThan(500);
    expect(darkDustCount).toBeGreaterThan(180);
    expect(maxGasOpacity).toBeLessThanOrEqual(0.32);
    expect(minDustOpacity).toBeGreaterThanOrEqual(0.35);
  });

  it('builds ambient ISM fallback in sector mode when no dense nebula blobs or dust lanes exist', () => {
    const data = buildNebulaSplatData({
      mode: 'sector',
      count: 400,
      seed: 1337,
      worldRadius: 110,
      hasDenseNebula: false,
      baseColorHex: '#60a5fa',
    });

    assertValidSplatBuffers(data, 400);

    let darkDustCount = 0;
    for (let i = 0; i < 400; i++) {
      const luma =
        data.colors[i * 3] * 0.299 +
        data.colors[i * 3 + 1] * 0.587 +
        data.colors[i * 3 + 2] * 0.114;
      if (luma < 0.06) darkDustCount++;
    }
    expect(darkDustCount).toBeGreaterThan(50);
  });

  it('resolves adaptive nebula splat budgets within planetary and sector bounds', () => {
    expect(resolveNebulaSplatBudget('planetary', 100_000, true)).toBe(60_000);
    expect(resolveNebulaSplatBudget('planetary', 4_000_000, true)).toBe(180_000);
    expect(resolveNebulaSplatBudget('planetary', 4_000_000, false)).toBeLessThanOrEqual(96_000);

    expect(resolveNebulaSplatBudget('sector', 100_000, true)).toBe(80_000);
    expect(resolveNebulaSplatBudget('sector', 4_000_000, true)).toBe(220_000);
    expect(resolveNebulaSplatBudget('sector', 4_000_000, false)).toBeLessThanOrEqual(116_000);
  });
});
