import { beforeEach, describe, expect, it } from 'vitest';
import type { ColonyStatusReport, SectorEmpire } from '../data/empireData';
import type { RealisticPlanetBody } from '../data/starSystemData';
import {
  clearSpawnedColonyCache,
  computeSystemEconomyTotal,
  extractPlanetEnvFromBody,
  getOrSpawnColony,
  mapDesignationToColonyRole,
  resolveSpeciesHomeworldProfile,
} from '../economy';
import { reconcileReportWithSpawnedColony, type ColonyClaimInput } from './useColonyStatusReport';

function makeEmpire(): SectorEmpire {
  return {
    id: 'emp-valok',
    name: 'Valok Sovereignty',
    color: '#e3a849',
    phenotype: { id: 'humanoid', name: 'Humanoid' } as unknown as SectorEmpire['phenotype'],
    government: { id: 'republic', name: 'Republic' } as unknown as SectorEmpire['government'],
    ethics: [],
  } as unknown as SectorEmpire;
}

function makePlanet(): RealisticPlanetBody {
  return {
    kind: 'planet',
    a: 0.28,
    massEarth: 1.0,
    radiusEarth: 1.0,
    gravityG: 1.0,
    densityGcm3: 5.5,
    rockFrac: 0.8,
    iceFrac: 0.2,
    gasFrac: 0,
    surfaceTempK: 290,
    T_eq: 255,
    pressureBar: 1.0,
    planetClass: 'Temperate Aquatic Terrestrial World',
    atmosphereType: 'Nitrogen-Oxygen (Earth-like)',
    gases: { N2: 0.78, O2: 0.21, CO2: 0.0004 },
    hydrosphere: { solvent: 'H2O', coveragePct: 70, liqKm: 3.5, crustKm: 30, state: 'Liquid Oceans' },
  } as unknown as RealisticPlanetBody;
}

function makeLegacyReport(total: number, totalFormatted: string, orbitalCrew: number): ColonyStatusReport {
  return {
    stationName: 'Valok Sovereign Station',
    population: {
      total,
      totalFormatted,
      orbitalCrew,
      orbitalCrewFormatted: `${Math.round(orbitalCrew / 1e6)}M`,
      habitabilityPct: 91,
      growthRatePct: 1.2,
      stabilityPct: 80,
      moralePct: 78,
      urbanizationPct: 60,
      habitatMode: 'Surface Cities',
    },
    tech: {
      techLevel: 4.0,
      tierRoman: 'IV',
      kardashevIndex: '0.82',
      totalRp: 42,
      physicsRp: 14,
      engineeringRp: 14,
      societyRp: 14,
      breakthroughs: [],
    },
  } as unknown as ColonyStatusReport;
}

describe('reconcileReportWithSpawnedColony', () => {
  beforeEach(() => {
    clearSpawnedColonyCache();
  });

  it('replaces legacy backend population & habitability with authoritative SpawnedColony values', () => {
    const planet = makePlanet();
    const empire = makeEmpire();
    const claimInfo: ColonyClaimInput = {
      empire,
      key: 'SYS-1_z0_p7',
      designation: 'Capital',
    };
    const legacy = makeLegacyReport(27_100_000_000, '27.1B', 50_000_000);

    const reconciled = reconcileReportWithSpawnedColony(legacy, claimInfo, planet, null);

    const env = extractPlanetEnvFromBody(planet, null);
    const species = resolveSpeciesHomeworldProfile(empire);
    const role = mapDesignationToColonyRole('Capital', env);
    const cacheKey = `${claimInfo.key}|${claimInfo.empire.id}|${claimInfo.designation}`;
    const spawned = getOrSpawnColony(cacheKey, {
      id: cacheKey,
      role,
      planet: env,
      speciesHomeworld: species,
      techLevel: 0.4,
    });
    const sysTotal = computeSystemEconomyTotal([spawned]);

    expect(reconciled.population.total).toBe(spawned.population);
    expect(reconciled.population.total).toBe(sysTotal.totalPopulation);
    expect(reconciled.population.totalFormatted).toBe(spawned.populationFormatted);
    expect(reconciled.population.habitabilityPct).toBe(Math.round(spawned.habitability * 100));
    expect(reconciled.population.orbitalCrew).toBe(50_000_000);
    expect(reconciled.population.orbitalCrewFormatted).toBe('50M');
  });

  it('clamps oversized legacy orbitalCrew below total on low-pop stations', () => {
    const planet = makePlanet();
    const empire = makeEmpire();
    const claimInfo: ColonyClaimInput = {
      empire,
      key: 'SYS-2_z0_p3',
      designation: 'Mining Outpost',
    };
    const legacy = makeLegacyReport(450_000_000, '450M', 50_000_000);

    const reconciled = reconcileReportWithSpawnedColony(legacy, claimInfo, planet, null);

    expect(reconciled.population.total).toBeLessThan(20_000_000);
    expect(reconciled.population.orbitalCrew).toBe(
      Math.max(100, Math.round(reconciled.population.total * 0.12))
    );
    expect(reconciled.population.orbitalCrew).toBeLessThan(reconciled.population.total);
    expect(reconciled.population.orbitalCrewFormatted).not.toBe('50M');
  });
});
