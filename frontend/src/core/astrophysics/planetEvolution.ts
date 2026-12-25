/**
 * Zook Astro — Real-Time Planetary Timeline Physics Evaluator
 *
 * Pure astrophysics formula used by 3D Sector Sim live evolution scrubber
 * (`CircumstellarView3D`, `PlanetDossier`, `ExpandedSolarSystemTheater`).
 */

import { SOLAR_FLUX_EARTH } from './constants';
import type {
  PlanetArchetype,
  PlanetPhysicsComputed,
  StellarEvolutionState,
} from '../../types/astrophysics';

export function computePlanetPhysics(
  planet: PlanetArchetype,
  starState: StellarEvolutionState,
  progenitorMass: number
): PlanetPhysicsComputed {
  const massRatio = progenitorMass / Math.max(0.08, starState.currentMass);
  const currentA = planet.a0 * massRatio;
  planet.currentA = currentA;

  const periodYrs = Math.sqrt(Math.pow(currentA, 3) / Math.max(0.08, starState.currentMass));
  const periodDays = periodYrs * 365.25;

  const eccFactor = Math.sqrt(Math.max(0.01, 1 - planet.ecc * planet.ecc));
  const fluxRatio = starState.L / (currentA * currentA * eccFactor);
  const fluxWm2 = SOLAR_FLUX_EARTH * fluxRatio;

  const teq =
    starState.Teff > 0
      ? 278.5 * Math.pow(fluxRatio, 0.25) * Math.pow(1 - planet.albedo, 0.25)
      : 0;

  let status = planet.status;
  let isEngulfed = false;
  const tsurf = teq + planet.greenhouse;

  if (starState.radiusAU >= currentA) {
    isEngulfed = true;
    status = 'Engulfed (Vaporized)';
  } else if (starState.isSupernova && starState.snShockRadiusAU >= currentA) {
    isEngulfed = true;
    status = 'Sterilized (Supernova Shock)';
  } else {
    isEngulfed = false;
    const isHabClass =
      planet.type.includes('Habitable') ||
      (currentA >= starState.rInHZ &&
        currentA <= starState.rOutHZ &&
        (planet.gasFrac || 0) < 0.05 &&
        tsurf >= 250 &&
        tsurf <= 345);
    if (isHabClass && currentA >= starState.rInHZ * 0.75 && currentA <= starState.rOutHZ * 1.35) {
      status = 'Candidate Habitable';
    } else if (currentA < starState.rInHZ) {
      status = currentA < starState.rInHZ * 0.4 || teq > 900 ? 'Scorched' : 'Runaway Greenhouse';
    } else if (currentA <= starState.rOutHZ * 1.6) {
      status = 'Cold Desert';
    } else {
      status = 'Deep Frozen';
    }
  }

  planet.isEngulfed = isEngulfed;
  planet.status = status;

  const finalTsurf = isEngulfed ? teq + 1500 : tsurf;
  const tsurfC = Math.round(finalTsurf - 273.15);
  const gravityG = (planet.massEarth / Math.pow(planet.radiusEarth, 2)).toFixed(2);
  const isTidallyLocked = planet.spinState
    ? planet.spinState.includes('Locked') || planet.spinState.includes('Resonance')
    : currentA < 0.22 * Math.pow(starState.currentMass, 1 / 3);

  return {
    currentA,
    periodDays,
    periodYrs,
    fluxWm2,
    fluxRatio,
    teq: Math.round(teq),
    tsurf: Math.round(finalTsurf),
    tsurfC,
    gravityG,
    isTidallyLocked,
    status,
    isEngulfed,
  };
}
