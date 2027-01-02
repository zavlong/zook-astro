import { describe, expect, it } from 'vitest';
import {
  classifyPlanetBiosphere,
  normalizeBiosphereDescription,
} from './planetBiosphereClass';

const BASE = {
  isNoSurface: false,
  isMolten: false,
  isIcy: false,
  isVenusianShroud: false,
  hasLiquid: true,
  pressureBar: 1.0,
  tempK: 288,
  freezingPointK: 273.15,
  solventKey: 'H2O',
};

describe('classifyPlanetBiosphere', () => {
  it('normalizes sterile, null, and object biosphere values', () => {
    expect(normalizeBiosphereDescription(null)).toBe('');
    expect(normalizeBiosphereDescription(undefined)).toBe('');
    expect(normalizeBiosphereDescription('')).toBe('');
    expect(normalizeBiosphereDescription('None')).toBe('');
    expect(normalizeBiosphereDescription('Barren / Sterile')).toBe('');
    expect(normalizeBiosphereDescription({ complexity: 'Complex' })).toBe('Complex');
    expect(normalizeBiosphereDescription({ complexity: 'None' })).toBe('');
  });

  it('returns none for sterile, gas giant, and molten worlds', () => {
    expect(classifyPlanetBiosphere({ ...BASE, biosphereRaw: null })).toEqual({
      tier: 'none',
      hasBiosphere: false,
      hasTerrestrialFlora: false,
      hasMarineFlora: false,
      isUnicellularOnly: false,
    });
    expect(classifyPlanetBiosphere({ ...BASE, biosphereRaw: 'Barren / Sterile' }).tier).toBe('none');
    expect(classifyPlanetBiosphere({ ...BASE, biosphereRaw: 'Complex', isNoSurface: true }).tier).toBe('none');
    expect(classifyPlanetBiosphere({ ...BASE, biosphereRaw: 'Complex', isMolten: true, tempK: 1100 }).tier).toBe('none');
  });

  it('classifies unicellular microbial and White Dwarf relic worlds with zero flora', () => {
    for (const desc of [
      'Active Unicellular Microbial (Archaean/Prokaryotic) Continental & Marine Biosphere',
      'Active Unicellular Radiotolerant Terrestrial & Marine Microbial Biosphere (High Radiation Crusts)',
      'Active Unicellular Deep-Water Microbial Biosphere (White Dwarf Relic)',
      'Chemosynthetic Subsurface Vent Life',
    ]) {
      const r = classifyPlanetBiosphere({ ...BASE, biosphereRaw: desc });
      expect(r.tier).toBe('microbial');
      expect(r.hasBiosphere).toBe(true);
      expect(r.hasTerrestrialFlora).toBe(false);
      expect(r.hasMarineFlora).toBe(false);
      expect(r.isUnicellularOnly).toBe(true);
    }
  });

  it('classifies pelagic, algal-mat, and iceberg-shelf worlds as marine-only', () => {
    for (const desc of [
      'Active Multicellular Pelagic Marine Biosphere',
      'Active Multicellular Pelagic & Benthic Marine Biosphere (Radiotolerant Terrestrial Algal Mats)',
      'Active Multicellular Deep-Pelagic Ocean Biosphere (Surface Unshielded / Radiation Filtered Below 30m)',
      'Active Multicellular Ammoniated (NH3-H2O) Marine & Floating H2O-Iceberg Shelf Biosphere',
    ]) {
      const r = classifyPlanetBiosphere({ ...BASE, biosphereRaw: desc });
      expect(r.tier).toBe('marine-only');
      expect(r.hasBiosphere).toBe(true);
      expect(r.hasTerrestrialFlora).toBe(false);
      expect(r.hasMarineFlora).toBe(true);
    }
  });

  it('blocks terrestrial flora on frozen ice, vacuum/Mars, Venusian, and methane worlds', () => {
    const complex = 'Active Multicellular Aerobic (O2-N2) Continental & Marine Biosphere';

    const frozen = classifyPlanetBiosphere({ ...BASE, biosphereRaw: complex, tempK: 255, isIcy: true });
    expect(frozen.hasTerrestrialFlora).toBe(false);

    const marsThin = classifyPlanetBiosphere({ ...BASE, biosphereRaw: complex, pressureBar: 0.01, hasLiquid: false });
    expect(marsThin.hasTerrestrialFlora).toBe(false);
    expect(marsThin.tier).toBe('microbial');

    const venus = classifyPlanetBiosphere({ ...BASE, biosphereRaw: complex, pressureBar: 90, isVenusianShroud: true, tempK: 735, hasLiquid: false });
    expect(venus.hasTerrestrialFlora).toBe(false);

    const titan = classifyPlanetBiosphere({ ...BASE, biosphereRaw: complex, solventKey: 'CH4-C2H6', tempK: 94, freezingPointK: 90.7 });
    expect(titan.hasTerrestrialFlora).toBe(false);
  });

  it('allows complex terrestrial flora on viable Earth-like and cryo-ammonia continental worlds', () => {
    const earth = classifyPlanetBiosphere({
      ...BASE,
      biosphereRaw: 'Active Multicellular Aerobic (O2-N2) Continental & Marine Biosphere',
    });
    expect(earth).toEqual({
      tier: 'terrestrial-complex',
      hasBiosphere: true,
      hasTerrestrialFlora: true,
      hasMarineFlora: true,
      isUnicellularOnly: false,
    });

    const nh3 = classifyPlanetBiosphere({
      ...BASE,
      biosphereRaw: 'Active Multicellular Ammoniated (NH3-H2O) Marine & Cryo-Continental Biosphere',
      solventKey: 'NH3-H2O',
      tempK: 224,
      freezingPointK: 195,
      isIcy: true,
      pressureBar: 1.8,
    });
    expect(nh3.tier).toBe('terrestrial-complex');
    expect(nh3.hasTerrestrialFlora).toBe(true);
    expect(nh3.hasMarineFlora).toBe(true);

    const boreal = classifyPlanetBiosphere({
      ...BASE,
      biosphereRaw: 'Active Multicellular Aerobic (O2-N2) Continental & Marine Biosphere',
      tempK: 260,
      pressureBar: 0.8,
      isIcy: false,
    });
    expect(boreal.tier).toBe('terrestrial-complex');
    expect(boreal.hasTerrestrialFlora).toBe(true);
    expect(boreal.hasMarineFlora).toBe(true);
  });
});
