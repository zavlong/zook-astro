import { RealisticHydrosphere } from '../../types/astrophysics';

export function getOceanChemicalName(solvent?: string | null): string {
  if (!solvent) return 'Aqueous';
  const s = solvent.toLowerCase();
  if (s.includes('supercritical')) return 'Supercritical Aqueous';
  if (s.includes('brine') || s.includes('perchlorate') || s.includes('nacl')) return 'Aqueous';
  if (s.includes('nh3') || s.includes('ammonia')) return 'Ammonia';
  if (s.includes('ch4') || s.includes('c2h6') || s.includes('hydrocarbon') || s.includes('methane')) return 'Methane';
  if (s.includes('h2so4') || s.includes('sulfuric')) return 'Sulfuric Acid';
  if (s.includes('so2')) return 'SO2';
  if (s.includes('co2')) return 'CO2';
  if (s.includes('magma') || s.includes('silicate') || s.includes('lava')) return 'Magma';
  if (s.includes('h2o') || s.includes('water')) return 'Aqueous';
  return solvent;
}

export function formatSolventName(solvent?: string | null): string {
  if (!solvent) return 'None';
  const s = solvent.toLowerCase();
  if (s.includes('perchlorate')) return 'Brine Water (H2O + Perchlorates)';
  if (s.includes('brine') || s.includes('nacl') || s.includes('mgso4')) return 'Brine Water (H2O + Salts)';
  if (s.includes('nh3') || s.includes('ammonia')) return 'Ammonia';
  if (s.includes('ch4') || s.includes('c2h6') || s.includes('hydrocarbon') || s.includes('methane')) return 'Methane';
  if (s.includes('h2so4') || s.includes('sulfuric')) return 'Sulfuric Acid';
  if (s.includes('so2') || s.includes('sulfurous')) return 'SO2';
  if (s.includes('co2') || s.includes('carbonic')) return 'CO2';
  if (s.includes('magma') || s.includes('silicate') || s.includes('lava') || s.includes('volcanic')) return 'Magma';
  if (s.includes('supercritical')) return 'Supercritical Water';
  if (s.includes('h2o') || s.includes('water') || s.includes('aqueous') || s.includes('aquatic')) return 'Water';
  return solvent;
}

const GAS_CRITICAL_PRESSURES: Record<string, number> = {
  CO2: 73.8,
  H2O: 220.6,
  SO2: 78.8,
  NH3: 113.3,
  CH4: 46.0,
  N2: 33.9,
  O2: 50.4,
  H2: 13.0,
  He: 2.27,
  H2SO4: 80.0,
};

export function deriveAtmosphereClassification(
  pressureBar: number | null | undefined,
  gases?: Record<string, number> | null,
  isGasGiant = false,
  isSupercritical = false
): string {
  if (isGasGiant) {
    if (gases?.CH4_NH3_H2O || gases?.CH4) return 'Primary Neptunian Envelope';
    return 'Primary Jovian Envelope';
  }
  if (
    isSupercritical ||
    (gases?.H2O && gases.H2O >= 0.4 && (pressureBar === null || (pressureBar ?? 0) >= 200))
  ) {
    const dominant = gases?.CO2 && gases.CO2 >= 0.15 ? 'H2O-CO2' : 'H2O';
    return `Supercritical ${dominant} Envelope`;
  }
  if (
    (pressureBar === null || pressureBar === undefined || pressureBar <= 0) &&
    (!gases || Object.keys(gases).length === 0)
  ) {
    return 'Vacuum';
  }
  if (pressureBar === null || pressureBar === undefined || pressureBar <= 0) {
    return 'Continuous Fluid Envelope';
  }

  let prominentChem = '';
  let dominantGas = '';
  if (gases) {
    const sorted = Object.entries(gases)
      .filter(([, frac]) => frac >= 0.005)
      .sort((a, b) => b[1] - a[1]);

    if (sorted.length > 0) {
      dominantGas = sorted[0][0];
      if (sorted.length >= 2 && sorted[1][1] >= 0.08) {
        prominentChem = `${sorted[0][0]}-${sorted[1][0]}`;
      } else {
        prominentChem = sorted[0][0];
      }
    }
  }

  if (!prominentChem) {
    prominentChem = 'Gas';
  }

  const pCrit = GAS_CRITICAL_PRESSURES[dominantGas] ?? 75.0;
  let regime = 'Moderate';
  if (pressureBar >= pCrit) {
    regime = 'Supercritical';
  } else if (pressureBar > 5.0) {
    regime = 'Thick';
  } else if (pressureBar < 0.5) {
    regime = 'Thin';
  }

  return `${regime} ${prominentChem} Atmosphere`;
}

export function getHydrosphereClass(solvent?: string | null): string {
  if (!solvent) return '';
  const s = solvent.toLowerCase();
  if (s.includes('nh3') || s.includes('ammonia')) return 'Ammonia';
  if (s.includes('ch4') || s.includes('c2h6') || s.includes('hydrocarbon') || s.includes('methane')) return 'Methane';
  if (s.includes('h2so4') || s.includes('sulfuric')) return 'Sulfuric';
  if (s.includes('so2') || s.includes('sulfurous')) return 'Sulfurous';
  if (s.includes('co2') || s.includes('carbonic')) return 'Carbonic';
  if (s.includes('magma') || s.includes('silicate') || s.includes('lava') || s.includes('volcanic')) return 'Volcanic';
  if (s.includes('h2o') || s.includes('water') || s.includes('aqueous') || s.includes('aquatic')) return 'Aquatic';
  return '';
}

export function isSupercriticalWaterRegime(
  T: number,
  hydro: RealisticHydrosphere | null | undefined,
  pressureBar: number | null | undefined,
  fallbackClass: string
): boolean {
  const hasSubcriticalSurfaceLiquid = Boolean(
    hydro &&
      hydro.solvent &&
      hydro.solvent !== 'Supercritical H2O' &&
      !hydro.solvent.toLowerCase().includes('supercritical') &&
      !hydro.state?.toLowerCase().includes('supercritical') &&
      (hydro.coveragePct ?? 0) > 0 &&
      T < 647.1
  );
  const isSubcriticalAtmosphere =
    pressureBar !== null &&
    pressureBar !== undefined &&
    pressureBar > 0 &&
    pressureBar < 220.6 &&
    T < 647.1;

  if (hasSubcriticalSurfaceLiquid || isSubcriticalAtmosphere) {
    return false;
  }

  return Boolean(
    hydro?.solvent === 'Supercritical H2O' ||
      hydro?.state?.includes('Supercritical') ||
      fallbackClass.includes('Supercritical') ||
      fallbackClass.includes('Water Giant') ||
      fallbackClass.includes('Steam World') ||
      fallbackClass.includes('Steam Moon')
  );
}
