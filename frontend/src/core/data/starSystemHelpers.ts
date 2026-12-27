/**
 * Zook Astro — Star System Display, Color, Normalizer & DTO Mapper Helpers
 *
 * Pure lightweight lookup/formatting/conversion helpers kept client-side for
 * 3D rendering, tooltips, exports, and backward-compatible cache hydration.
 * Procedural star system generation runs on Go (`POST /api/stargen/generate`).
 */

import type {
  RealisticMoon,
  RealisticStarNode,
} from '../../types/astrophysics';
import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
  RealisticStarSystemResult,
  RealisticZoneInput,
} from './starSystemData';
import {
  deriveAtmosphereClassification,
  resolveMoonClass,
  resolvePlanetClass,
} from '../astrophysics/classifier';

export const STARGEN_BENCHMARK_PRESETS: Record<
  string,
  { label: string; sysMass: number; age: number; feh: number; forcedMult: 'auto' | '1' | '2' | '3' | '4' }
> = {
  sol: {
    label: 'Sol / 55 Cnc (1.0 M☉, 4.6 Gyr, 0.0 dex)',
    sysMass: 1.0,
    age: 4.6,
    feh: 0.0,
    forcedMult: '1',
  },
  kepler90: {
    label: 'Kepler-90 Caboose (1.2 M☉, 2.0 Gyr, +0.1 dex)',
    sysMass: 1.2,
    age: 2.0,
    feh: 0.1,
    forcedMult: '1',
  },
  trappist: {
    label: 'Low-Mass Trinary (0.22 M☉, 7.6 Gyr, 0.0 dex)',
    sysMass: 0.22,
    age: 7.6,
    feh: 0.0,
    forcedMult: '3',
  },
  '40eri': {
    label: '40 Eridani Triple w/ WD (2.3 M☉, 5.5 Gyr, -0.2 dex)',
    sysMass: 2.3,
    age: 5.5,
    feh: -0.2,
    forcedMult: '3',
  },
  hr8799: {
    label: 'HR 8799 Young Giants (1.6 M☉, 0.06 Gyr, +0.25 dex)',
    sysMass: 1.6,
    age: 0.06,
    feh: 0.25,
    forcedMult: '1',
  },
  halo: {
    label: 'Halo Subdwarf (0.85 M☉, 11.8 Gyr, -1.6 dex)',
    sysMass: 0.85,
    age: 11.8,
    feh: -1.6,
    forcedMult: '1',
  },
  smbh: {
    label: 'Sagittarius A* SMBH (1,000,000 M☉, 8.0 Gyr, +0.25 dex)',
    sysMass: 1000000,
    age: 8.0,
    feh: 0.25,
    forcedMult: 'auto',
  },
};

export function getStarRemnantType(
  cat?: string,
  spec?: string
): 'Neutron Star' | 'Black Hole' | 'White Dwarf' | null {
  const c = (cat || '').toLowerCase();
  const s = (spec || '').toLowerCase();
  if (c.includes('neutron') || s.includes('psr') || s.includes('ns')) return 'Neutron Star';
  if (c.includes('black hole') || s.includes('bh')) return 'Black Hole';
  if (c.includes('white dwarf') || s.startsWith('da') || s.startsWith('dc') || s.startsWith('wd') || c.includes('wd')) {
    return 'White Dwarf';
  }
  return null;
}

export function resolveHostStarForBody(
  planet?: RealisticPlanetBody | null,
  zone?: RealisticPlanetaryZone | RealisticZoneInput | null,
  stars?: RealisticStarNode[] | null
): {
  starTeff: number;
  starColorHex: string;
  starRadius: number;
  starLum: number;
  star?: RealisticStarNode;
} {
  if (planet?.hostStarTeff) {
    const matchingStar = stars?.find(
      (s) => (planet.hostStarLabel && s.label === planet.hostStarLabel) || s.Teff === planet.hostStarTeff
    );
    return {
      starTeff: planet.hostStarTeff,
      starColorHex: matchingStar?.colorHex || planet.hostStarColorHex || '#fff4e6',
      starRadius: matchingStar?.radius || 1.0,
      starLum: matchingStar?.lumNum || 1.0,
      star: matchingStar,
    };
  }
  if (zone?.starTeff) {
    const matchingStar = stars?.find(
      (s) => (zone.starLabel && s.label === zone.starLabel) || s.Teff === zone.starTeff
    );
    return {
      starTeff: zone.starTeff,
      starColorHex: matchingStar?.colorHex || zone.starColorHex || '#fff4e6',
      starRadius: matchingStar?.radius || 1.0,
      starLum: matchingStar?.lumNum || 1.0,
      star: matchingStar,
    };
  }
  if (zone?.title) {
    const starMatch = zone.title.match(/^Star\s+([A-D])/);
    if (starMatch && stars) {
      const found = stars.find((s) => s.label === starMatch[1]);
      if (found) {
        return {
          starTeff: found.Teff,
          starColorHex: found.colorHex,
          starRadius: found.radius,
          starLum: found.lumNum,
          star: found,
        };
      }
    }
  }
  const primary = stars?.[0];
  return {
    starTeff: primary?.Teff || 5778,
    starColorHex: primary?.colorHex || '#fff4e6',
    starRadius: primary?.radius || 1.0,
    starLum: primary?.lumNum || 1.0,
    star: primary,
  };
}

export function sanitizeRealisticSystem(
  sys: RealisticStarSystemResult | null | undefined
): RealisticStarSystemResult | null {
  if (!sys) return null;
  if (!sys.hierarchy) {
    sys.hierarchy = { archName: 'Single Star', stars: [], splits: [], zones: [] };
  } else {
    if (!Array.isArray(sys.hierarchy.stars)) sys.hierarchy.stars = [];
    if (!Array.isArray(sys.hierarchy.splits)) sys.hierarchy.splits = [];
    if (!Array.isArray(sys.hierarchy.zones)) sys.hierarchy.zones = [];
  }
  if (!Array.isArray(sys.zones)) {
    sys.zones = [];
    return sys;
  }
  for (const zone of sys.zones) {
    if (!zone) continue;
    if (!Array.isArray(zone.bodies)) zone.bodies = [];
    for (const body of zone.bodies) {
      if (!body || body.kind !== 'planet') continue;
      if (!Array.isArray(body.moons)) body.moons = [];
      if (!body.gases || typeof body.gases !== 'object') body.gases = {};
      body.e ??= 0;
      body.gasFrac ??= 0;
      body.iceFrac ??= 0;
      body.rockFrac ??= 0;
      body.greenhouseK ??= 0;
      body.axialTiltDeg ??= 0;
      body.rotationHours ??= 24;
      body.orbitalPeriodDays ??= 365;
      body.planetClass ||= 'Terrestrial World';
      body.atmosphereType ||= 'Airless';
      for (const m of body.moons) {
        if (m && (!m.gases || typeof m.gases !== 'object')) m.gases = {};
      }
      const hasEnv = body.gasFrac >= 0.015 || body.massEarth >= 12;
      const Teq = body.T_eq ?? 255;
      const Tatm = body.T_atm ?? Teq;
      const Tsurf = body.surfaceTempK ?? Tatm;
      const hasSubcriticalLiquid =
        (body.hydrosphere?.coveragePct ?? 0) > 0 &&
        body.hydrosphere?.solvent !== 'Supercritical H2O';
      const hasSubcriticalAtmo =
        body.pressureBar !== null &&
        body.pressureBar !== undefined &&
        body.pressureBar > 0 &&
        body.pressureBar < 220.6 &&
        Tsurf < 647.1;

      if (
        !hasEnv &&
        (hasSubcriticalLiquid || hasSubcriticalAtmo) &&
        (body.planetClass?.includes('Supercritical') || body.atmosphereType?.includes('Supercritical'))
      ) {
        body.planetClass = resolvePlanetClass(
          body.planetClass,
          Tsurf,
          body.hydrosphere,
          body.massEarth,
          body.iceFrac,
          body.planetClass.includes('Chthonian'),
          false,
          body.pressureBar,
          body.gases
        );
        body.atmosphereType = deriveAtmosphereClassification(body.pressureBar, body.gases, false, false);
      }

      const isAlreadySupercritical =
        !hasSubcriticalLiquid &&
        !hasSubcriticalAtmo &&
        (body.hydrosphere?.solvent === 'Supercritical H2O' ||
          Boolean(body.hydrosphere?.state?.includes('Supercritical')) ||
          body.planetClass?.includes('Supercritical') ||
          body.planetClass?.includes('Steam'));

      if (
        !hasEnv &&
        !isAlreadySupercritical &&
        body.massEarth >= 0.25 &&
        body.iceFrac >= 0.04 &&
        (Teq >= 310 || Tsurf >= 647.1 || (Tsurf >= 273.15 && !hasSubcriticalLiquid))
      ) {
        const grav = Math.max(0.05, body.gravityG || 1.0);
        const rE = Math.max(0.1, body.radiusEarth || 1.0);
        const totW = Math.max(80, Math.round(rE * 6371 * (1 - Math.pow(1 - Math.max(0.02, body.iceFrac), 0.42))));
        const scK = Math.min(Math.round(totW * 0.32), Math.round(420 / grav));
        const siK = Math.round((totW - scK) * 0.7);
        body.pressureBar = null;
        body.greenhouseK = 0;
        body.surfaceTempK = Tatm;
        body.gases = { H2O: 0.88, CO2: 0.09, N2: 0.03 };
        body.hydrosphere = {
          state: 'Continuous Supercritical Fluid -> Superionic Ice XVIII (No Surface)',
          solvent: 'Supercritical H2O',
          biosphere: null,
          liqKm: 0,
          scKm: scK,
          iceKm: Math.max(0, totW - scK - siK),
          siKm: siK,
        };
        body.planetClass = resolvePlanetClass(
          'Supercritical Water World',
          body.surfaceTempK,
          body.hydrosphere,
          body.massEarth,
          body.iceFrac,
          false,
          false,
          body.pressureBar,
          body.gases
        );
        body.atmosphereType = deriveAtmosphereClassification(body.pressureBar, body.gases, false, true);
      } else if (
        !hasEnv &&
        !isAlreadySupercritical &&
        body.iceFrac > 0 &&
        Tsurf >= 273.15 &&
        (!body.hydrosphere || (body.hydrosphere.coveragePct ?? 0) === 0)
      ) {
        body.iceFrac = 0;
        body.rockFrac = +(1 - body.gasFrac).toFixed(4);
        const rE = +Math.max(0.08, Math.pow(body.massEarth, 0.279) * 0.98).toFixed(3);
        body.radiusEarth = rE;
        body.densityGcm3 = +(5.514 * (body.massEarth / Math.pow(rE, 3))).toFixed(2);
        body.gravityG = +(body.massEarth / Math.pow(rE, 2)).toFixed(2);
        body.planetClass = resolvePlanetClass(
          body.planetClass,
          Tsurf,
          body.hydrosphere,
          body.massEarth,
          body.iceFrac,
          body.planetClass.includes('Chthonian'),
          false,
          body.pressureBar,
          body.gases
        );
      }

      if (Array.isArray(body.moons)) {
        for (const m of body.moons) {
          const mT = m.surfaceTempK ?? m.T_atm ?? m.T_eq ?? 200;
          if (m.iceFrac > 0 && mT >= 273.15 && (!m.hydrosphere || (m.hydrosphere.coveragePct ?? 0) === 0)) {
            m.iceFrac = 0;
            m.rockFrac = 1;
            const rmE = Math.max(0.0005, 0.98 * Math.pow(m.massEarth, 0.275));
            m.radiusEarth = +rmE.toFixed(4);
            m.radiusKm = Math.max(8, Math.round(rmE * 6371));
            m.densityGcm3 = +((5.514 * m.massEarth) / Math.pow(rmE, 3)).toFixed(2);
            m.gravityG = +(m.massEarth / (rmE * rmE)).toFixed(3);
            m.moonClass = resolveMoonClass(m.moonClass, mT, m.hydrosphere, m.iceFrac, m.massEarth, m.pressureBar, m.gases);
          }
        }
      }
    }
  }
  return sys;
}

export function getPlanetVisualColor(b: RealisticPlanetBody): string {
  if (b.customPalette?.landLowHex && /^#[0-9a-fA-F]{6}$/.test(b.customPalette.landLowHex)) {
    return b.customPalette.landLowHex;
  }
  if (b.gasFrac >= 0.15) {
    if (b.sudarskyClass === 'I') return '#f59e0b';
    if (b.sudarskyClass === 'II') return '#93c5fd';
    if (b.sudarskyClass === 'III') return '#3b82f6';
    if (b.sudarskyClass === 'IV') return '#6366f1';
    if (b.sudarskyClass === 'V') return '#ef4444';
    return '#a78bfa';
  }
  if (b.planetClass.includes('Lava') || b.planetClass.includes('Molten')) return '#f97316';
  if (b.planetClass.includes('Sulfuric Acid') || b.hydrosphere?.solvent === 'H2SO4') return '#a3e635';
  if (b.planetClass.includes('SO2 Ocean') || b.hydrosphere?.solvent === 'SO2') return '#facc15';
  if (b.planetClass.includes('CO2 Ocean') || b.hydrosphere?.solvent === 'CO2') return '#2dd4bf';
  if (b.planetClass.includes('Cryo-Ammonia') || b.hydrosphere?.solvent === 'NH3-H2O') return '#818cf8';
  if (b.planetClass.includes('Titan') || b.hydrosphere?.solvent === 'CH4-C2H6') return '#fbbf24';
  if (b.planetClass.includes('Habitable') && !b.planetClass.includes('Pelagic')) return '#10b981';
  if (b.hydrosphere) return '#0ea5e9';
  if (b.planetClass.includes('Venusian') || b.planetClass.includes('Toxic')) return '#eab308';
  if (b.iceFrac >= 0.25) return '#67e8f9';
  return '#d97706';
}

export function getMoonVisualColor(m: RealisticMoon): string {
  if (m.moonClass.includes('SO2-Ocean') || m.hydrosphere?.solvent === 'SO2') return '#facc15';
  if (m.moonClass.includes('Sulfuric Acid') || m.hydrosphere?.solvent === 'H2SO4') return '#a3e635';
  if (m.moonClass.includes('CO2-Ocean') || m.hydrosphere?.solvent === 'CO2') return '#2dd4bf';
  if (m.moonClass.includes('Cryo-Ammonia') || m.hydrosphere?.solvent === 'NH3-H2O') return '#818cf8';
  if (m.moonClass.includes('Volcanic') || m.moonClass.includes('Io')) return '#f97316';
  if (m.moonClass.includes('Habitable')) return '#10b981';
  if (m.moonClass.includes('Titan')) return '#fbbf24';
  if (m.moonClass.includes('Europa') || m.hydrosphere) return '#38bdf8';
  if (m.iceFrac >= 0.25) return '#67e8f9';
  if (m.moonClass.includes('Captured')) return '#94a3b8';
  return '#cbd5e1';
}

export function formatGasesSummary(gases: Record<string, number>, atmosphereType: string): string {
  const keys = Object.keys(gases);
  if (keys.length === 0) return atmosphereType || 'Vacuum';
  const top = keys.slice(0, 4).map((k) => `${k} ${(gases[k] * 100).toFixed(0)}%`).join(', ');
  return `${top} (${atmosphereType})`;
}

export {
  convertZoneBodiesToPlanetArchetypes,
  mapRealisticStarToArchitectClass,
  mapRealisticPlanetToArchitectClass,
  convertRealisticToArchitectSystem,
  convertRealisticToSectorStarSystem,
} from './starSystemConverters';
