import { RealisticHydrosphere } from '../../types/astrophysics';
import { getThermalRegime } from './stellarClassification';
import {
  getHydrosphereClass,
  isSupercriticalWaterRegime,
} from './atmosphereClassification';

export {
  MK_TEFF_GRID,
  deriveMorganKeenanClass,
  getThermalRegime,
  type ThermalRegime,
} from './stellarClassification';

export {
  getOceanChemicalName,
  formatSolventName,
  deriveAtmosphereClassification,
  getHydrosphereClass,
} from './atmosphereClassification';

/**
 * Universal classification system for rocky planets and moons.
 */
export function formatRockyBodyClass(
  T: number,
  hydro: RealisticHydrosphere | null | undefined,
  isMoon: boolean,
  massEarth = 1.0,
  iceFrac = 0.0,
  pressureBar?: number | null,
  gases?: Record<string, number> | null,
  fallbackClass = ''
): string {
  if (isSupercriticalWaterRegime(T, hydro, pressureBar, fallbackClass)) {
    if (isMoon) {
      return T > 500 ? 'Steam Moon' : 'Supercritical Water Moon';
    }
    if (massEarth >= 10) return 'Water Giant';
    if (T > 500) return 'Steam World';
    return 'Supercritical Water World';
  }

  const temp = getThermalRegime(T);
  let tempClass = temp === 'Molten/Scorched' ? 'Scorched' : temp === 'Warm' ? 'Hot' : temp;

  let suffix = 'World';
  if (isMoon) {
    suffix = 'Moon';
  } else if (massEarth > 2.5) {
    suffix = 'Super-Earth';
  }

  const stateLower = hydro?.state?.toLowerCase() ?? '';
  const solventLower = hydro?.solvent?.toLowerCase() ?? '';
  const hasLiquid = Boolean(
    hydro &&
      hydro.solvent &&
      hydro.solvent !== 'None' &&
      !solventLower.includes('subsurface') &&
      (hydro.coveragePct === undefined || hydro.coveragePct > 0) &&
      !(stateLower.includes('subsurface') && !stateLower.startsWith('surface')) &&
      !stateLower.includes('no surface')
  );

  const is100Pct = Boolean(
    hasLiquid &&
      (hydro?.coveragePct === 100 ||
        hydro?.state?.includes('100%') ||
        hydro?.state?.includes('Global Surface Liquid'))
  );

  const isAirless =
    pressureBar === null ||
    pressureBar === 0 ||
    (typeof pressureBar === 'number' && pressureBar <= 0.001) ||
    (pressureBar === undefined && (fallbackClass.includes('Airless') || fallbackClass.includes('Vacuum')));

  const isThickCO2 = Boolean(
    (pressureBar !== null &&
      pressureBar !== undefined &&
      pressureBar >= 5.0 &&
      (gases?.CO2 ?? 0) >= 0.45) ||
      (pressureBar === undefined && (fallbackClass.includes('Venusian') || fallbackClass.includes('Dense CO2')))
  );

  const isHot = T >= 500;
  if (isThickCO2 && isHot && !hasLiquid) {
    return `Venusian ${suffix}`;
  }

  const isGreenhouse = isThickCO2 && !isHot;

  let hydroClass = '';
  if (hasLiquid) {
    hydroClass = getHydrosphereClass(hydro?.solvent);
  } else if (isAirless) {
    hydroClass = 'Airless';
  }

  let compClass = '';
  if (T > 800) {
    compClass = 'Molten';
  } else if (
    is100Pct ||
    (hydroClass === 'Aquatic' &&
      (iceFrac >= 0.015 || fallbackClass.includes('Ocean') || fallbackClass.includes('Pelagic')))
  ) {
    compClass = 'Ocean';
  } else {
    const isIcy =
      T < 273.15 &&
      (iceFrac >= 0.15 || fallbackClass.includes('Ice') || fallbackClass.includes('Icy'));
    compClass = isIcy ? 'Icy' : isMoon ? 'Rocky' : 'Terrestrial';
  }

  if (compClass === 'Molten' && hydroClass === 'Volcanic') hydroClass = '';
  if (compClass === 'Molten' && tempClass === 'Scorched') tempClass = '';
  if (tempClass === 'Frozen' && compClass === 'Icy') compClass = '';
  if ((hydroClass === 'Methane' || hydroClass === 'Ammonia') && compClass === 'Icy') compClass = '';
  if (hydroClass === 'Methane' && tempClass === 'Frozen') tempClass = '';

  const parts: string[] = [];
  if (tempClass) parts.push(tempClass);
  if (isGreenhouse) parts.push('Greenhouse');
  if (hydroClass) parts.push(hydroClass);
  if (compClass) parts.push(compClass);
  parts.push(suffix);

  return parts.join(' ');
}

export function resolvePlanetClass(
  currentClass: string,
  T: number,
  hydro: RealisticHydrosphere | null,
  massEarth = 1,
  iceFrac = 0,
  _isChth = false,
  hasEnv = false,
  pressureBar?: number | null,
  gases?: Record<string, number> | null
): string {
  let c = currentClass.split('/')[0].replace(/\s*\([^)]*\)/g, '').trim();
  c = c.replace(/^Sudarsky\s+/i, '');

  if (hasEnv || c.includes('Gas Giant') || c.includes('Hot Jupiter') || c.includes('Gas Dwarf')) {
    return c;
  }
  if (c.includes('Ice Giant') || c.includes('Neptune')) {
    return c;
  }

  if (isSupercriticalWaterRegime(T, hydro, pressureBar, c)) {
    if (massEarth >= 10) return 'Water Giant';
    if (T > 500) return 'Steam World';
    return 'Supercritical Water World';
  }

  return formatRockyBodyClass(T, hydro, false, massEarth, iceFrac, pressureBar, gases, c);
}

export function resolveMoonClass(
  currentClass: string,
  T: number,
  hydro: RealisticHydrosphere | null,
  iceFrac = 0,
  massEarth = 0.01,
  pressureBar?: number | null,
  gases?: Record<string, number> | null
): string {
  let c = currentClass.split('/')[0].replace(/\s*\([^)]*\)/g, '').trim();
  c = c.replace(/^Sudarsky\s+/i, '');

  if (isSupercriticalWaterRegime(T, hydro, pressureBar, c)) {
    if (T > 500) return 'Steam Moon';
    return 'Supercritical Water Moon';
  }

  return formatRockyBodyClass(T, hydro, true, massEarth, iceFrac, pressureBar, gases, c);
}
