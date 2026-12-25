/**
 * Zook Astro — Star System DTO Converters (Architect & 3D Sector Sim)
 *
 * Pure DTO mappers decoupling surviving UI views from deleted TS generators.
 */

import {
  type ArchitectSystem,
  type CelestialBody,
  type CelestialMoon,
  calculatePlanetSize,
  computeRadialDistances,
} from '../../types/architect';
import type {
  PlanetArchetype,
  StarSystem,
  StellarEvolutionState,
} from '../../types/astrophysics';
import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
  RealisticStarSystemResult,
} from './starSystemData';
import type { RealisticStarNode } from '../../types/astrophysics';
import { getStarColorRGB } from '../astrophysics/colors';
import { calculateMSLifetimeGyr, calculateStellarEvolution } from '../astrophysics/evolution';
import { formatGasesSummary, getPlanetVisualColor } from './starSystemHelpers';

export function convertZoneBodiesToPlanetArchetypes(zone: RealisticPlanetaryZone): PlanetArchetype[] {
  const planetBodies = zone.bodies.filter((b): b is RealisticPlanetBody => b.kind === 'planet');
  return planetBodies.map((b, idx) => ({
    id: idx + 1,
    name: `Planet ${String.fromCharCode(98 + idx).toUpperCase()}`,
    a0: b.a,
    currentA: b.a,
    ecc: b.e,
    incDeg: b.incDeg ?? 0,
    massEarth: b.massEarth,
    radiusEarth: b.radiusEarth,
    albedo: b.albedo,
    greenhouse: b.greenhouseK,
    type: b.planetClass,
    atmosphere: formatGasesSummary(b.gases, b.atmosphereType),
    color: getPlanetVisualColor(b),
    angle: ((idx * 1.6180339) % 1) * Math.PI * 2,
    isEngulfed: false,
    status: 'Active',
    a_birth: b.a_birth,
    migrationHistory: b.migrationHistory,
    densityGcm3: b.densityGcm3,
    rockFrac: b.rockFrac,
    iceFrac: b.iceFrac,
    gasFrac: b.gasFrac,
    T_eq: b.T_eq,
    T_atm: b.T_atm,
    surfaceTempK: b.surfaceTempK,
    muMin: b.muMin,
    pressureBar: b.pressureBar,
    sudarskyClass: b.sudarskyClass,
    atmosphereType: b.atmosphereType,
    gases: b.gases,
    hydrosphere: b.hydrosphere,
    rings: b.rings,
    rocheLimitRp: b.rocheLimitRp,
    moons: b.moons,
    rotationHours: b.rotationHours,
    spinState: b.spinState,
    axialTiltDeg: b.axialTiltDeg,
    omegaNodeDeg: b.omegaNodeDeg,
    argPeriDeg: b.argPeriDeg,
    magneticField: b.magneticField,
  }));
}

export function mapRealisticStarToArchitectClass(st: RealisticStarNode): string {
  if (st.category.includes('Black Hole')) return 'pc_black_hole';
  if (st.category.includes('Neutron')) return 'pc_neutron_star';
  if (st.category.includes('White Dwarf')) return 'pc_white_dwarf';
  const sp = st.spectralType.charAt(0);
  if (sp === 'O' || sp === 'B') return 'pc_b_star';
  if (sp === 'A') return 'pc_a_star';
  if (sp === 'F') return 'pc_f_star';
  if (sp === 'G') return 'pc_g_star';
  if (sp === 'K') return 'pc_k_star';
  return 'pc_m_star';
}

export function mapRealisticPlanetToArchitectClass(b: RealisticPlanetBody): string {
  const pc = b.planetClass;
  if (pc.includes('Gas Giant') || pc.includes('Hot Jupiter')) return 'pc_gas_giant';
  if (pc.includes('Ice Giant') || pc.includes('Neptune') || pc.includes('Gas Dwarf')) return 'pc_ice_giant';
  if (pc.includes('Molten') || pc.includes('Lava') || b.surfaceTempK >= 800) return 'pc_molten';
  if (
    pc.includes('Toxic') || pc.includes('Venusian') || pc.includes('Supercritical') ||
    pc.includes('Sulfuric') || pc.includes('Sulfurous') || pc.includes('Carbonic') ||
    pc.includes('Ammonia') || pc.includes('Methane') || pc.includes('Titan')
  ) {
    return 'pc_toxic';
  }
  if (pc.includes('Aquatic Ocean') || pc.includes('Water Ocean') || pc.includes('Pelagic') || pc.includes('Water World')) {
    return 'pc_ocean';
  }
  if ((pc.includes('Aquatic') && (pc.includes('Temperate') || pc.includes('Warm'))) || pc.includes('Habitable') || pc.includes('Terrestrial')) {
    if (b.surfaceTempK > 302) return 'pc_tropical';
    if (b.surfaceTempK < 278) return 'pc_arctic';
    return 'pc_continental';
  }
  if (pc.includes('Frozen') || pc.includes('Icy')) return 'pc_frozen';
  if (pc.includes('Airless') || pc.includes('Martian') || b.T_eq < 180) return 'pc_barren_cold';
  return 'pc_barren';
}

export function convertRealisticToArchitectSystem(
  res: RealisticStarSystemResult,
  zoneIndex = 0,
  customName?: string
): ArchitectSystem {
  const h = res.hierarchy;
  const zone = res.zones[zoneIndex] || res.zones[0];
  const primaryStar = h.stars[0];
  const secondaryStar = h.stars[1];
  const isCircumbinary = zone?.title.includes('Circumbinary');
  const hierarchyMode: 'single' | 'circumbinary' | 's_type_binary' =
    h.stars.length === 1 ? 'single' : isCircumbinary ? 'circumbinary' : 's_type_binary';
  const sysBaseName = customName || res.step1.name || `AstroGen-${res.roll} (${primaryStar.spectralType.split(' ')[0]})`;

  const bodies: CelestialBody[] = (zone ? zone.bodies : []).map((b, idx) => {
    if (b.kind === 'belt') {
      return { id: `belt_${idx + 1}`, name: b.role.split('(')[0].trim(), sma: b.a, type: 'belt', size: 4, speed: 1.0, moons: [] };
    }
    const pClass = mapRealisticPlanetToArchitectClass(b);
    const pSize = calculatePlanetSize(b.radiusEarth, b.massEarth);
    const moons: CelestialMoon[] = (b.moons || []).map((m, mIdx) => {
      let mType = 'pc_barren_cold';
      if (m.moonClass.includes('Titan') || m.moonClass.includes('SO2-Ocean') || m.moonClass.includes('Sulfuric Acid') || m.moonClass.includes('CO2-Ocean') || m.moonClass.includes('Cryo-Ammonia')) {
        mType = 'pc_toxic';
      } else if (m.moonClass.includes('Volcanic') || m.moonClass.includes('Io')) mType = 'pc_molten';
      else if (m.moonClass.includes('Habitable')) mType = m.hydrosphere?.state.includes('Global Surface Liquid') ? 'pc_ocean' : 'pc_continental';
      else if (m.moonClass.includes('Europa') || m.moonClass.includes('Icy') || m.moonClass.includes('Triton')) mType = 'pc_frozen';
      else if (m.moonClass.includes('Rocky')) mType = m.T_eq < 180 ? 'pc_barren_cold' : 'pc_barren';
      return {
        id: `m_${idx + 1}_${mIdx + 1}`,
        name: `${sysBaseName.split(' ')[0]} ${String.fromCharCode(98 + idx)}-${mIdx + 1}`,
        size: Math.max(4, Math.min(12, Math.round((m.radiusKm / 6371) * 16))),
        dist: Math.max(2.5, Math.min(14, +(m.a_Rp * 0.25).toFixed(1))),
        type: mType,
        moons: [],
      };
    });
    return {
      id: `p_${idx + 1}`,
      name: `${sysBaseName.split(' ')[0]} ${String.fromCharCode(98 + idx)} (${b.planetClass.split('(')[0].trim()})`,
      sma: b.a,
      type: pClass,
      size: pSize,
      speed: +(1.0 / Math.sqrt(Math.max(0.05, b.a))).toFixed(2),
      ring: Boolean(b.rings),
      moons,
    };
  });

  const archSys: ArchitectSystem = {
    id: `stargen_system_${res.roll}`,
    _galaxyId: `stargen_${res.roll}`,
    hierarchy: hierarchyMode,
    scaling: { scale: 50, exponent: 0.667, offset: 0 },
    star: {
      name: `${sysBaseName.split(' ')[0]} A`,
      class: mapRealisticStarToArchitectClass(primaryStar),
      size: Math.max(15, Math.min(40, Math.round(28 * Math.pow(primaryStar.mass, 0.25)))),
    },
    ...(secondaryStar ? {
      star2: {
        name: `${sysBaseName.split(' ')[0]} B`,
        class: mapRealisticStarToArchitectClass(secondaryStar),
        size: Math.max(12, Math.min(35, Math.round(24 * Math.pow(secondaryStar.mass, 0.25)))),
        dist: isCircumbinary ? 14 : 220,
      },
    } : {}),
    bodies,
  };
  return computeRadialDistances(archSys);
}

export function convertRealisticToSectorStarSystem(res: RealisticStarSystemResult, zoneIndex = 0): StarSystem {
  const zone = res.zones[zoneIndex] || res.zones[0];
  const primary = res.hierarchy.stars[0];
  const progenitorMass = Math.max(0.08, zone ? zone.mass : primary.mass);
  const starAgeGyr = res.step1.age;

  if (res.step1.sysMass > 999999) {
    const starState: StellarEvolutionState = {
      phase: 'Supermassive Black Hole',
      spectralMK: 'SMBH',
      spectralDesc: 'Supermassive Black Hole (10^6 M☉ relativistic nucleus)',
      ageGyr: res.step1.age,
      ageText: `${res.step1.age.toFixed(1)} Gyr`,
      L: 1250000,
      Teff: 85000,
      currentMass: res.step1.sysMass,
      radiusRsun: 4.24,
      radiusAU: +(4.24 * 0.00465).toFixed(5),
      radiusKm: 2950000,
      rInHZ: 1100,
      rOutHZ: 2400,
      snowLineAU: 2800,
      isPulsating: false,
      isSupernova: false,
      isPlanetaryNebula: false,
      nebulaRadiusAU: 0,
      snShockRadiusAU: 0,
      isRemnant: true,
      remnantType: 'Black Hole',
    };
    return {
      id: 9000 + res.roll,
      name: res.step1.name || `STARGEN-${String(res.roll).padStart(3, '0')}`,
      x: 0, y: 0, z: 0,
      progenitorMass: res.step1.sysMass,
      starAgeGyr: res.step1.age,
      progressPct: 100.0,
      starState,
      colorData: { r: 192, g: 132, b: 252, glow: 'rgba(192, 132, 252, 0.45)', hex: '#c084fc', cat: 'remnant' },
      planets: [],
      hasHZPlanet: false,
      metallicityDex: res.step1.feh,
      systemArchName: res.hierarchy.archName,
      zoneArchetype: 'D',
      diskMassEarth: zone?.diskMassEarth || 1380,
      companionStars: res.hierarchy.stars.slice(1),
      binarySplits: res.hierarchy.splits,
    };
  }

  const tMS_Gyr = calculateMSLifetimeGyr(progenitorMass);
  const progressPct = Math.min(100.0, (starAgeGyr / tMS_Gyr) * 50.0);
  const starState = calculateStellarEvolution(progenitorMass, progressPct);
  if (res.step1.customStellarConfig?.enabled && primary) {
    const matchedStar = res.hierarchy.stars.find((s) => zone?.title.includes(`Star ${s.label}`)) || primary;
    const effL = zone ? zone.lum : matchedStar.lumNum;
    starState.L = effL;
    starState.Teff = matchedStar.Teff;
    starState.currentMass = zone ? zone.mass : matchedStar.mass;
    starState.radiusRsun = matchedStar.radius;
    starState.radiusAU = +(matchedStar.radius * 0.00465047).toFixed(5);
    starState.radiusKm = Math.round(matchedStar.radius * 695700);
    starState.spectralMK = matchedStar.spectralType;
    starState.phase = matchedStar.category;
    starState.rInHZ = +(0.95 * Math.sqrt(Math.max(1e-6, effL))).toFixed(3);
    starState.rOutHZ = +(1.67 * Math.sqrt(Math.max(1e-6, effL))).toFixed(3);
    starState.snowLineAU = +(2.7 * Math.sqrt(Math.max(1e-6, effL))).toFixed(3);
    starState.isRemnant =
      matchedStar.category.includes('White Dwarf') ||
      matchedStar.category.includes('Neutron') ||
      matchedStar.category.includes('Black Hole');
  }
  const colorData = getStarColorRGB(starState.Teff, starState.phase);
  const planets = zone ? convertZoneBodiesToPlanetArchetypes(zone) : [];
  const hasHZPlanet = planets.some((p) => (p.a0 >= starState.rInHZ && p.a0 <= starState.rOutHZ) || p.type.includes('Habitable'));

  return {
    id: 9000 + res.roll,
    name: `STARGEN-${String(res.roll).padStart(3, '0')}`,
    x: 0, y: 0, z: 0,
    progenitorMass,
    starAgeGyr,
    progressPct,
    starState,
    colorData,
    planets,
    hasHZPlanet,
    metallicityDex: res.step1.feh,
    systemArchName: res.hierarchy.archName,
    zoneArchetype: zone?.archetype,
    diskMassEarth: zone?.diskMassEarth,
    companionStars: res.hierarchy.stars.slice(1),
    binarySplits: res.hierarchy.splits,
  };
}
