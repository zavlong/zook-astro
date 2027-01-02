import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { RealisticPlanetBody } from '../../../data/starSystemData';
import { createCubeSphereGeometry } from './cubeSphereGeometry';
import {
  buildPlanetParamsForBody,
  classifyBiomeFromGpuSample,
  computeFreezingPointForIceCapSize,
  derivePlanetVisualPalette,
} from './planetParamsBuilder';
import { PLANET_TECTONIC_MODE } from './planetParams';
import { createTSLAtlasPlanetMaterial } from './tslAtlasPlanetMaterial';

const EARTH_LIKE_BODY: RealisticPlanetBody = {
  a: 1.0,
  e: 0.017,
  inc: 0,
  massEarth: 1.0,
  radiusEarth: 1.0,
  gravityG: 1.0,
  densityGcm3: 5.51,
  rockFrac: 0.99,
  iceFrac: 0.01,
  gasFrac: 0,
  planetClass: 'Temperate Terrestrial World',
  T_eq: 255,
  surfaceTempK: 288,
  pressureBar: 1.0,
  axialTiltDeg: 23.44,
  rotationHours: 24,
  spinState: 'Prograde',
  orbitalPeriodDays: 365.25,
  gases: { N2: 0.78, O2: 0.21, CO2: 0.0004 },
  hydrosphere: {
    solvent: 'H2O',
    coveragePct: 71,
    liqKm: 3.7,
    crustKm: 0,
    biosphere: 'Complex Multicellular',
  },
} as unknown as RealisticPlanetBody;

const GAS_GIANT_BODY: RealisticPlanetBody = {
  ...EARTH_LIKE_BODY,
  a: 5.2,
  massEarth: 318,
  radiusEarth: 11.2,
  gravityG: 2.53,
  gasFrac: 0.9,
  planetClass: 'Gas Giant',
  surfaceTempK: 165,
  pressureBar: 1000,
  hydrosphere: null,
} as unknown as RealisticPlanetBody;

describe('Stage 3 unified planet params builder, cube-sphere & TSL atlas material', () => {
  it('deterministically derives identical PlanetParams for the same body', () => {
    const p1 = buildPlanetParamsForBody(EARTH_LIKE_BODY);
    const p2 = buildPlanetParamsForBody(EARTH_LIKE_BODY);
    expect(p1).toEqual(p2);
    expect(p1.tectonicMode).toBe(PLANET_TECTONIC_MODE.TERRESTRIAL_PLATES);
    expect(p1.seaLevel).toBeGreaterThan(0.5);
    expect(p1.seaLevel).toBeLessThan(0.75);
    expect(p1.rotationBands).toBe(3.0);

    const gg = buildPlanetParamsForBody(GAS_GIANT_BODY);
    expect(gg.tectonicMode).toBe(PLANET_TECTONIC_MODE.GAS_ENVELOPE);
    expect(gg.seaLevel).toBe(0);
    expect(gg.maxElevationMeters).toBe(0);
    expect(gg.planetSeed).not.toBe(p1.planetSeed);

    const ggPal = derivePlanetVisualPalette(GAS_GIANT_BODY);
    expect(ggPal.isNoSurface).toBe(true);
    expect(ggPal.defaultCloudCoverage).toBe(0);

    // Relief scaling across Earth (10.5 km), Mars-like, very low-g moon, and high-g super-Earth
    expect(p1.maxElevationMeters).toBeGreaterThanOrEqual(9500);
    expect(p1.maxElevationMeters).toBeLessThanOrEqual(12000);

    const marsLike = buildPlanetParamsForBody({
      ...EARTH_LIKE_BODY,
      gravityG: 0.38,
      pressureBar: 0.006,
      surfaceTempK: 210,
      hydrosphere: null,
    } as unknown as RealisticPlanetBody);
    expect(marsLike.maxElevationMeters).toBeGreaterThanOrEqual(24000);
    expect(marsLike.maxElevationMeters).toBeLessThanOrEqual(42000);

    const lowGMoon = buildPlanetParamsForBody({
      ...EARTH_LIKE_BODY,
      gravityG: 0.16,
      pressureBar: 0,
      surfaceTempK: 180,
      hydrosphere: null,
    } as unknown as RealisticPlanetBody);
    expect(lowGMoon.maxElevationMeters).toBeLessThanOrEqual(42000);
    expect(lowGMoon.maxElevationMeters).toBeGreaterThanOrEqual(34000);

    const superEarth = buildPlanetParamsForBody({
      ...EARTH_LIKE_BODY,
      gravityG: 2.2,
    } as unknown as RealisticPlanetBody);
    expect(superEarth.maxElevationMeters).toBeLessThan(7000);
    expect(superEarth.maxElevationMeters).toBeGreaterThanOrEqual(4200);
  });

  it('guarantees ocean worlds have seaLevel > 1.0, are not falsely icy when temperate, and never return land', () => {
    const oceanWorld: RealisticPlanetBody = {
      ...EARTH_LIKE_BODY,
      planetClass: 'Temperate Aquatic Ocean World',
      surfaceTempK: 303,
      iceFrac: 0.05,
      hydrosphere: { solvent: 'H2O', coveragePct: 98, liqKm: 24, crustKm: 0, biosphere: 'Pelagic Fauna' },
    } as unknown as RealisticPlanetBody;
    const p = buildPlanetParamsForBody(oceanWorld);
    const pal = derivePlanetVisualPalette(oceanWorld);
    expect(p.seaLevel).toBeGreaterThan(1.0);
    expect(pal.isIcy).toBe(false);
    expect(pal.hasLiquid).toBe(true);
    const highest = classifyBiomeFromGpuSample(
      { elevation: 1.0, temperatureK: 303, moisture: 1.0, cloudDensity: 0.4 },
      p,
      pal
    );
    expect(highest.isOcean).toBe(true);
    expect(highest.biome).not.toContain('Shallow');
  });

  it('routes sulfuric, sulfurous (SO2), and Venusian worlds to TIDAL_VOLCANIC with isMolten=false and solid ice worlds to OCEAN_ICE_SHELL', () => {
    const sulfuricBody = {
      ...EARTH_LIKE_BODY,
      planetClass: 'Hot Sulfuric Marine World',
      surfaceTempK: 420,
      pressureBar: 3.5,
      hydrosphere: { solvent: 'H2SO4', coveragePct: 45, liqKm: 2, crustKm: 0 },
    } as unknown as RealisticPlanetBody;
    expect(buildPlanetParamsForBody(sulfuricBody).tectonicMode).toBe(PLANET_TECTONIC_MODE.TIDAL_VOLCANIC);
    expect(derivePlanetVisualPalette(sulfuricBody).isMolten).toBe(false);

    const so2Body = {
      ...EARTH_LIKE_BODY,
      planetClass: 'Volcanic SO2 Marine World',
      surfaceTempK: 290,
      pressureBar: 2.0,
      hydrosphere: { solvent: 'SO2', coveragePct: 35, liqKm: 1.5, crustKm: 0 },
    } as unknown as RealisticPlanetBody;
    expect(buildPlanetParamsForBody(so2Body).tectonicMode).toBe(PLANET_TECTONIC_MODE.TIDAL_VOLCANIC);
    expect(derivePlanetVisualPalette(so2Body).isMolten).toBe(false);

    const venusianBody = {
      ...EARTH_LIKE_BODY,
      planetClass: 'Venusian World',
      surfaceTempK: 735,
      pressureBar: 92,
      gases: { CO2: 0.96, N2: 0.035 },
      hydrosphere: null,
    } as unknown as RealisticPlanetBody;
    expect(buildPlanetParamsForBody(venusianBody).tectonicMode).toBe(PLANET_TECTONIC_MODE.TIDAL_VOLCANIC);
    expect(derivePlanetVisualPalette(venusianBody).isMolten).toBe(false);

    const dryIceWorld = {
      ...EARTH_LIKE_BODY,
      planetClass: 'Frozen Icy World',
      surfaceTempK: 120,
      iceFrac: 0.65,
      pressureBar: 0.001,
      hydrosphere: null,
    } as unknown as RealisticPlanetBody;
    expect(buildPlanetParamsForBody(dryIceWorld).tectonicMode).toBe(PLANET_TECTONIC_MODE.OCEAN_ICE_SHELL);
  });

  it('derives visual palettes and classifies 16-byte GPU samples consistently', () => {
    const params = buildPlanetParamsForBody(EARTH_LIKE_BODY);
    const pal = derivePlanetVisualPalette(EARTH_LIKE_BODY);
    expect(pal.hasLiquid).toBe(true);
    expect(pal.hasBiosphere).toBe(true);
    expect(pal.isNoSurface).toBe(false);

    const ocean = classifyBiomeFromGpuSample(
      { elevation: 0.25, temperatureK: 288, moisture: 1.0, cloudDensity: 0.3 },
      params,
      pal
    );
    expect(ocean.isOcean).toBe(true);

    const forest = classifyBiomeFromGpuSample(
      { elevation: params.seaLevel + 0.08, temperatureK: 295, moisture: 0.82, cloudDensity: 0.4 },
      params,
      pal
    );
    expect(forest.isOcean).toBe(false);
    expect(forest.biome).toContain('Forest');

    const ice = classifyBiomeFromGpuSample(
      { elevation: params.seaLevel + 0.12, temperatureK: 230, moisture: 0.5, cloudDensity: 0.1 },
      params,
      pal
    );
    expect(ice.biome).toContain('Ice');

    // Upper thermal barrenness thresholds on a living H2O world (freezingPointK = 273.15)
    expect(
      classifyBiomeFromGpuSample(
        { elevation: params.seaLevel + 0.08, temperatureK: 438, moisture: 0.85, cloudDensity: 0.81 },
        params,
        pal
      ).biome
    ).toBe('Scorched Barren Badlands');
    expect(
      classifyBiomeFromGpuSample(
        { elevation: params.seaLevel + 0.08, temperatureK: 360, moisture: 0.85, cloudDensity: 0.6 },
        params,
        pal
      ).biome
    ).toBe('Scorched Barren Plains');
    expect(
      classifyBiomeFromGpuSample(
        { elevation: params.seaLevel + 0.08, temperatureK: 338, moisture: 0.85, cloudDensity: 0.5 },
        params,
        pal
      ).biome
    ).toBe('Heat-Stressed Scrub');
    expect(
      classifyBiomeFromGpuSample(
        { elevation: params.seaLevel + 0.08, temperatureK: 305, moisture: 0.85, cloudDensity: 0.5 },
        params,
        pal
      ).biome
    ).toBe('Tropical Rainforest');
  });

  it('aligns H2SO4, SO2, Brine, and Perchlorate solvent palettes and M-dwarf flora hexes', () => {
    const sulfuric = derivePlanetVisualPalette({
      ...EARTH_LIKE_BODY,
      planetClass: 'Hot Sulfuric Terrestrial World',
      hydrosphere: { solvent: 'H2SO4', coveragePct: 40, liqKm: 2, crustKm: 0 },
    } as unknown as RealisticPlanetBody);
    expect(sulfuric.solventKey).toBe('H2SO4');
    expect(sulfuric.oceanDeepHex).toBe('#706212');
    expect(sulfuric.oceanShallowHex).toBe('#c6b224');
    expect(sulfuric.freezingPointK).toBe(263);

    const so2 = derivePlanetVisualPalette({
      ...EARTH_LIKE_BODY,
      hydrosphere: { solvent: 'SO2', coveragePct: 35, liqKm: 1.5, crustKm: 0 },
    } as unknown as RealisticPlanetBody);
    expect(so2.solventKey).toBe('SO2');
    expect(so2.oceanShallowHex).toBe('#eec21c');

    const brine = derivePlanetVisualPalette({
      ...EARTH_LIKE_BODY,
      hydrosphere: { solvent: 'Brine Water (H2O + NaCl)', coveragePct: 60, liqKm: 3, crustKm: 0 },
    } as unknown as RealisticPlanetBody);
    expect(brine.solventKey).toBe('Brine');
    expect(brine.freezingPointK).toBe(250);

    const mDwarf = derivePlanetVisualPalette(EARTH_LIKE_BODY, null, null, [
      { label: 'A', spectralType: 'M4V', Teff: 3200, colorHex: '#ff6644' } as never,
    ]);
    expect(mDwarf.floraHex).toBe('#5a2666');

    const ammonia = derivePlanetVisualPalette({
      ...EARTH_LIKE_BODY,
      planetClass: 'Cold Ammonia Terrestrial World',
      surfaceTempK: 205,
      iceFrac: 0.3,
      hydrosphere: {
        solvent: 'NH3-H2O',
        coveragePct: 55,
        liqKm: 3,
        crustKm: 0,
        biosphere: 'Cryo-Chemolithotrophs',
      },
    } as unknown as RealisticPlanetBody);
    expect(ammonia.solventKey).toBe('NH3-H2O');
    expect(ammonia.oceanDeepHex).toBe('#2c150e');
    expect(ammonia.oceanShallowHex).toBe('#6d3a24');
    expect(ammonia.floraHex).toBe('#1c1b1d');
    expect(ammonia.landLowHex).toBe('#4b3a30');
    expect(ammonia.landHighHex).toBe('#806756');
    expect(ammonia.iceHex).toBe('#e4e7ec');
    expect(ammonia.cloudHex).toBe('#dcd6cf');
    expect(ammonia.atmoHex).toMatch(/^#[0-9a-f]{6}$/i);
    const nh3N = parseInt(ammonia.atmoHex.slice(1), 16);
    expect((nh3N >> 16) & 255).toBeGreaterThan(nh3N & 255);
    expect(ammonia.freezingPointK).toBe(195);
  });

  it('shifts palette atmosphere colors by host star spectral type, pressure, and composition', () => {
    const earthG = derivePlanetVisualPalette(EARTH_LIKE_BODY, null, null, [
      { label: 'A', spectralType: 'G2V', Teff: 5778, colorHex: '#fff4e6' } as never,
    ]);
    const earthM = derivePlanetVisualPalette(EARTH_LIKE_BODY, null, null, [
      { label: 'A', spectralType: 'M4V', Teff: 3100, colorHex: '#ff8a5b' } as never,
    ]);
    const earthA = derivePlanetVisualPalette(EARTH_LIKE_BODY, null, null, [
      { label: 'A', spectralType: 'A2V', Teff: 8800, colorHex: '#cad8ff' } as never,
    ]);
    expect(earthM.skyZenithHex).not.toBe(earthG.skyZenithHex);
    expect(earthG.skyZenithHex).not.toBe(earthA.skyZenithHex);

    const thin = derivePlanetVisualPalette({ ...EARTH_LIKE_BODY, pressureBar: 0.08 });
    const dense = derivePlanetVisualPalette({ ...EARTH_LIKE_BODY, pressureBar: 12.0 });
    expect(thin.skyZenithHex).not.toBe(dense.skyZenithHex);
    expect(dense.atmosphereOpacity).toBeGreaterThan(thin.atmosphereOpacity);

    const dryCo2 = derivePlanetVisualPalette({
      ...EARTH_LIKE_BODY,
      gases: { CO2: 0.95, N2: 0.05 },
      hydrosphere: null,
    } as unknown as RealisticPlanetBody);
    const ch4Rich = derivePlanetVisualPalette({
      ...EARTH_LIKE_BODY,
      gases: { H2: 0.72, He: 0.16, CH4: 0.12 },
    } as unknown as RealisticPlanetBody);
    expect(dryCo2.atmoHex).not.toBe(earthG.atmoHex);
    expect(ch4Rich.atmoHex).not.toBe(dryCo2.atmoHex);
  });

  it('builds seamless 6-face cube-sphere geometry with unit normals and aFace in 0..5', () => {
    const geo = createCubeSphereGeometry(1.0, 8);
    const pos = geo.getAttribute('position');
    const nrm = geo.getAttribute('normal');
    const uv = geo.getAttribute('uv');
    const face = geo.getAttribute('aFace');

    expect(pos.count).toBe(6 * 9 * 9);
    const seenFaces = new Set<number>();
    for (let i = 0; i < pos.count; i++) {
      const len = Math.hypot(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
      expect(len).toBeCloseTo(1.0, 5);
      expect(uv.getX(i)).toBeGreaterThanOrEqual(0);
      expect(uv.getX(i)).toBeLessThanOrEqual(1);
      expect(uv.getY(i)).toBeGreaterThanOrEqual(0);
      expect(uv.getY(i)).toBeLessThanOrEqual(1);
      seenFaces.add(face.getX(i));
    }
    expect(Array.from(seenFaces).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
    geo.dispose();
  });

  it('shares a single cached TSL colorNode across instances bound to the same DataArrayTexture', () => {
    const arr = new THREE.DataArrayTexture(null, 386, 386, 16);
    arr.format = THREE.RGBAFormat;
    arr.type = THREE.HalfFloatType;

    const params = buildPlanetParamsForBody(EARTH_LIKE_BODY);
    const pal = derivePlanetVisualPalette(EARTH_LIKE_BODY);
    const h1 = createTSLAtlasPlanetMaterial({ atlasTexture: arr, params, palette: pal, hasAtlas: true });
    const h2 = createTSLAtlasPlanetMaterial({ atlasTexture: arr, displayLayer: 3, overlayFlags: 3 });

    expect(h1.material.isNodeMaterial).toBe(true);
    expect(h1.material.colorNode).toBe(h2.material.colorNode);

    h1.uniforms.displayLayer.value = 4;
    h1.uniforms.cloudCoverage.value = 0.35;
    h1.uniforms.overlayFlags.value = 3;
    expect(h1.material.userData.displayLayer).toBe(4);
    expect(h1.material.userData.cloudCoverage).toBe(0.35);
    expect(h1.material.userData.overlayFlags).toBe(3);

    h1.applyAtlasLayers([6, 7, 8, 9, 10, 11], params, pal);
    expect((h1.material.userData.layers0 as THREE.Vector4).x).toBe(6);
    expect((h1.material.userData.layers1 as THREE.Vector4).y).toBe(11);

    h1.dispose();
    h2.dispose();
    arr.dispose();
  });

  it('classifies Venusian worlds as shrouded global super-rotators and preserves tidal lock sign', () => {
    const venusian: RealisticPlanetBody = {
      ...EARTH_LIKE_BODY,
      planetClass: 'Venusian World',
      surfaceTempK: 560,
      pressureBar: 50,
      spinState: 'Retrograde',
      rotationHours: 5832,
      gases: { CO2: 0.96, N2: 0.035, SO2: 0.005 },
      hydrosphere: null,
    } as unknown as RealisticPlanetBody;
    const vp = buildPlanetParamsForBody(venusian);
    const vpal = derivePlanetVisualPalette(venusian);
    expect(vpal.defaultCloudCoverage).toBeGreaterThanOrEqual(0.95);
    expect(vpal.cloudHex).toBe('#efe2b8');
    expect(vp.rotationBands).toBeGreaterThanOrEqual(7.0);

    const lockedVenusian: RealisticPlanetBody = {
      ...venusian,
      spinState: '1:1 Tidally Locked',
      rotationHours: 120,
    } as unknown as RealisticPlanetBody;
    const lvp = buildPlanetParamsForBody(lockedVenusian);
    expect(lvp.rotationBands).toBeLessThanOrEqual(0.25);
    expect(lvp.rotationBands).toBeLessThan(-0.5);

    // Temperate liquid-water greenhouse worlds must NOT be shrouded as Venusian.
    const greenhouseAquatic: RealisticPlanetBody = {
      ...EARTH_LIKE_BODY,
      planetClass: 'Temperate Greenhouse Aquatic Terrestrial World',
      surfaceTempK: 384,
      pressureBar: 6.16,
      spinState: '1:1 Tidally Locked',
      rotationHours: 240,
      gases: { CO2: 0.65, N2: 0.30, H2O: 0.05 },
      hydrosphere: { solvent: 'H2O', coveragePct: 67, liqKm: 14, crustKm: 0, biosphere: 'Pelagic Flora' },
    } as unknown as RealisticPlanetBody;
    const gap = buildPlanetParamsForBody(greenhouseAquatic);
    const gapal = derivePlanetVisualPalette(greenhouseAquatic);
    expect(gap.rotationBands).toBe(0.0);
    expect(gapal.cloudHex).toBe('#f1f5f9');
    expect(gapal.defaultCloudCoverage).toBeLessThanOrEqual(0.86);
  });

  it('applies customPalette overrides without changing planetSeed and maps iceCapSize monotonically', () => {
    const baseParams = buildPlanetParamsForBody(EARTH_LIKE_BODY);
    const customized: RealisticPlanetBody = {
      ...EARTH_LIKE_BODY,
      customPalette: {
        landLowHex: '#b85f3c',
        landHighHex: '#733422',
        oceanDeepHex: '#102233',
        oceanShallowHex: '#2288aa',
        floraHex: '#7c3aed',
        iceHex: '#faf5ff',
        cloudHex: '#f5e6cc',
        atmoHex: '#d98a5f',
      },
      iceCapSize: 0,
    };
    const customParams = buildPlanetParamsForBody(customized);
    expect(customParams.planetSeed).toBe(baseParams.planetSeed);

    const palNone = derivePlanetVisualPalette(customized);
    expect(palNone.landLowHex).toBe('#b85f3c');
    expect(palNone.landHighHex).toBe('#733422');
    expect(palNone.oceanDeepHex).toBe('#102233');
    expect(palNone.oceanShallowHex).toBe('#2288aa');
    expect(palNone.floraHex).toBe('#7c3aed');
    expect(palNone.iceHex).toBe('#faf5ff');
    expect(palNone.cloudHex).toBe('#f5e6cc');
    expect(palNone.atmoHex).toBe('#d98a5f');
    expect(palNone.freezingPointK).toBe(0);
    expect(palNone.iceCapFrac).toBe(0);

    const palSnow = derivePlanetVisualPalette({ ...customized, iceCapSize: 1 });
    expect(palSnow.iceCapFrac).toBe(1);
    expect(palSnow.freezingPointK).toBeGreaterThan(288 * 1.4);

    // Invalid hex falls back cleanly to physics default
    const palBadHex = derivePlanetVisualPalette({
      ...EARTH_LIKE_BODY,
      customPalette: { landLowHex: 'not-a-hex' },
    });
    expect(palBadHex.landLowHex).toBe(derivePlanetVisualPalette(EARTH_LIKE_BODY).landLowHex);

    // Monotonicity across rotating, tidally locked, and high-obliquity worlds
    for (const [locked, obliq] of [
      [false, 23.4],
      [true, 0],
      [false, 75],
    ] as const) {
      const f15 = computeFreezingPointForIceCapSize(288, 0.15, locked, obliq);
      const f35 = computeFreezingPointForIceCapSize(288, 0.35, locked, obliq);
      const f70 = computeFreezingPointForIceCapSize(288, 0.70, locked, obliq);
      expect(f15).toBeLessThan(f35);
      expect(f35).toBeLessThan(f70);
    }
  });
});
