import { describe, expect, it } from 'vitest';
import {
  derivePhysicalAtmosphereColors,
  evalStarSpectralTint,
} from './planetAtmosphereColor';

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

describe('planetAtmosphereColor', () => {
  it('shifts star spectral tint monotonically from M-dwarf warm red to A-star blue', () => {
    const m = evalStarSpectralTint(3100);
    const k = evalStarSpectralTint(4600);
    const g = evalStarSpectralTint(5778);
    const a = evalStarSpectralTint(8800);

    expect(m[0]).toBeGreaterThan(m[2]);
    expect(g[0]).toBeCloseTo(1.0, 2);
    expect(g[1]).toBeCloseTo(1.0, 2);
    expect(g[2]).toBeCloseTo(1.0, 2);
    expect(a[2]).toBeGreaterThan(a[0]);
    expect(m[2] / m[0]).toBeLessThan(k[2] / k[0]);
    expect(k[2] / k[0]).toBeLessThan(g[2] / g[0]);
    expect(g[2] / g[0]).toBeLessThan(a[2] / a[0]);
  });

  it('returns airless vacuum sky for zero/trace pressure worlds', () => {
    const vac = derivePhysicalAtmosphereColors({
      pressureBar: 0.0005,
      gases: { CO2: 1.0 },
      starTeff: 5778,
    });
    expect(vac.atmosphereOpacity).toBe(0);
    expect(vac.skyZenithHex).toBe('#020308');
    expect(vac.atmoRgb).toEqual([0, 0, 0]);
  });

  it('varies sky and limb hue strongly across gas compositions', () => {
    const earth = derivePhysicalAtmosphereColors({
      pressureBar: 1.0,
      gases: { N2: 0.78, O2: 0.21, CO2: 0.0004 },
      hasLiquid: true,
      starTeff: 5778,
    });
    const earthZen = hexToRgb(earth.skyZenithHex);
    expect(earthZen[2]).toBeGreaterThan(earthZen[0]);

    const mars = derivePhysicalAtmosphereColors({
      pressureBar: 0.08,
      gases: { CO2: 0.95, N2: 0.03, Ar: 0.02 },
      hasLiquid: false,
      starTeff: 5778,
    });
    const marsZen = hexToRgb(mars.skyZenithHex);
    expect(marsZen[0]).toBeGreaterThan(marsZen[2]);

    const venus = derivePhysicalAtmosphereColors({
      pressureBar: 90,
      gases: { CO2: 0.96, N2: 0.035, SO2: 0.005 },
      surfaceTempK: 735,
      hasLiquid: false,
      starTeff: 5778,
    });
    const venusHor = hexToRgb(venus.skyHorizonHex);
    expect(venusHor[0]).toBeGreaterThan(venusHor[2]);
    expect(venusHor[1]).toBeGreaterThan(venusHor[2]);

    const methane = derivePhysicalAtmosphereColors({
      pressureBar: 2.0,
      gases: { H2: 0.75, He: 0.15, CH4: 0.10 },
      surfaceTempK: 260,
      hasLiquid: true,
      starTeff: 5778,
    });
    const ch4Atmo = hexToRgb(methane.atmoHex);
    expect(ch4Atmo[2]).toBeGreaterThan(ch4Atmo[0]);
    expect(ch4Atmo[1]).toBeGreaterThan(ch4Atmo[0]);

    const titan = derivePhysicalAtmosphereColors({
      pressureBar: 1.45,
      gases: { N2: 0.94, CH4: 0.06 },
      surfaceTempK: 94,
      hasLiquid: true,
      starTeff: 5778,
    });
    const titanZen = hexToRgb(titan.skyZenithHex);
    expect(titanZen[0]).toBeGreaterThan(titanZen[2]);

    const ammonia = derivePhysicalAtmosphereColors({
      pressureBar: 1.8,
      gases: { N2: 0.80, NH3: 0.16, CH4: 0.04 },
      surfaceTempK: 224,
      solventKey: 'NH3-H2O',
      hasLiquid: true,
      starTeff: 5778,
    });
    const nh3Zen = hexToRgb(ammonia.skyZenithHex);
    expect(nh3Zen[0]).toBeGreaterThan(nh3Zen[2]);
    expect(ammonia.skyZenithHex).not.toBe(earth.skyZenithHex);

    const molten = derivePhysicalAtmosphereColors({
      pressureBar: 0.12,
      gases: { SiO: 0.48, Na_K: 0.22, O2: 0.25, Fe_Mg: 0.05 },
      surfaceTempK: 1450,
      isMoltenWorld: true,
      starTeff: 5778,
    });
    expect(molten.skyHorizonHex).not.toBe(earth.skyHorizonHex);
  });

  it('brightens and shifts sky scattering with increasing atmospheric pressure', () => {
    const thin = derivePhysicalAtmosphereColors({
      pressureBar: 0.08,
      gases: { N2: 0.78, O2: 0.21, CO2: 0.01 },
      hasLiquid: true,
      starTeff: 5778,
    });
    const oneBar = derivePhysicalAtmosphereColors({
      pressureBar: 1.0,
      gases: { N2: 0.78, O2: 0.21, CO2: 0.01 },
      hasLiquid: true,
      starTeff: 5778,
    });
    const thick = derivePhysicalAtmosphereColors({
      pressureBar: 18.0,
      gases: { N2: 0.78, O2: 0.21, CO2: 0.01 },
      hasLiquid: true,
      starTeff: 5778,
    });
    const tZ = hexToRgb(thin.skyZenithHex);
    const oZ = hexToRgb(oneBar.skyZenithHex);
    const kZ = hexToRgb(thick.skyZenithHex);
    expect(oZ[2]).toBeGreaterThan(tZ[2]);
    expect(thick.atmosphereOpacity).toBeGreaterThan(oneBar.atmosphereOpacity);
    expect(oneBar.atmosphereOpacity).toBeGreaterThan(thin.atmosphereOpacity);
    // Thick pressure boosts red/green relative to blue as blue attenuates higher aloft
    expect(kZ[0] / Math.max(1, kZ[2])).toBeGreaterThan(oZ[0] / Math.max(1, oZ[2]));
  });

  it('shifts Earth-like and Gas Giant atmospheres by host star spectral type', () => {
    const earthM = derivePhysicalAtmosphereColors({ pressureBar: 1.0, gases: { N2: 0.78, O2: 0.21 }, hasLiquid: true, starTeff: 3100 });
    const earthG = derivePhysicalAtmosphereColors({ pressureBar: 1.0, gases: { N2: 0.78, O2: 0.21 }, hasLiquid: true, starTeff: 5778 });
    const earthA = derivePhysicalAtmosphereColors({ pressureBar: 1.0, gases: { N2: 0.78, O2: 0.21 }, hasLiquid: true, starTeff: 8800 });

    const rM = hexToRgb(earthM.skyHorizonHex);
    const rG = hexToRgb(earthG.skyHorizonHex);
    const rA = hexToRgb(earthA.skyHorizonHex);
    expect(rM[0] / Math.max(1, rM[2])).toBeGreaterThan(rG[0] / Math.max(1, rG[2]));
    expect(rG[0] / Math.max(1, rG[2])).toBeGreaterThan(rA[0] / Math.max(1, rA[2]));

    const ggM = derivePhysicalAtmosphereColors({ pressureBar: 10, isGasGiant: true, surfaceTempK: 140, starTeff: 3100 });
    const ggA = derivePhysicalAtmosphereColors({ pressureBar: 10, isGasGiant: true, surfaceTempK: 140, starTeff: 8800 });
    expect(ggM.atmoHex).not.toBe(ggA.atmoHex);
  });
});
