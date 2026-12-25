/**
 * Gas giant & ice giant atmospheric, interior layer & bulk element geochemistry.
 */

import type { RealisticPlanetBody } from '../../../../core/data/starSystemData';
import type {
  InteriorLayerRow,
  PlanetaryChemistryProfile,
  SurfaceChemicalRow,
} from './planetaryChemistryTypes';
import { normalizeElements, normalizeRows, seededNoise } from './planetaryChemistryTypes';

export function deriveGasGiantChemistryProfile(params: {
  planet: RealisticPlanetBody;
  isMoon: boolean;
  isIceGiant: boolean;
  seed: number;
  rockFrac: number;
  iceFrac: number;
  gasFrac: number;
  radiusKm: number;
  Tsurf: number;
  coreTempK: number;
}): PlanetaryChemistryProfile {
  const {
    planet,
    isMoon,
    isIceGiant,
    seed,
    rockFrac,
    iceFrac,
    gasFrac,
    radiusKm,
    Tsurf,
    coreTempK,
  } = params;

  const n1 = seededNoise(seed, 1);
  const n2 = seededNoise(seed, 2);
  const n3 = seededNoise(seed, 3);
  const n4 = seededNoise(seed, 4);

  const sClass = !isMoon
    ? planet.sudarskyClass ||
      (Tsurf >= 1400 ? 'V' : Tsurf >= 900 ? 'IV' : Tsurf >= 350 ? 'III' : Tsurf >= 150 ? 'II' : 'I')
    : 'I';

  let surfaceRows: SurfaceChemicalRow[] = [];
  if (sClass === 'V' || Tsurf >= 1200) {
    surfaceRows = normalizeRows([
      { name: 'Hydrogen & Helium Gas', formula: 'H₂ / He', pct: 80 + n1 * 3, color: '#f97316' },
      { name: 'Vaporized Rock Clouds', formula: 'SiO₂ / MgO', pct: 11 + n2 * 2, color: '#fb923c' },
      { name: 'Molten Iron Droplets', formula: 'Fe', pct: 6 + n3, color: '#dc2626' },
      { name: 'Carbon Monoxide & Metal Oxides', formula: 'CO / TiO', pct: 3 + n4, color: '#fde047' },
    ]);
  } else if (sClass === 'IV' || Tsurf >= 750) {
    surfaceRows = normalizeRows([
      { name: 'Hydrogen & Helium Gas', formula: 'H₂ / He', pct: 83 + n1 * 3, color: '#818cf8' },
      { name: 'Sodium & Potassium Vapor', formula: 'Na / K', pct: 8 + n2 * 1.5, color: '#a855f7' },
      { name: 'Water Vapor & Carbon Monoxide', formula: 'H₂O / CO', pct: 6 + n3, color: '#60a5fa' },
      { name: 'Sulfide Clouds', formula: 'Na₂S', pct: 3 + n4, color: '#c084fc' },
    ]);
  } else if (isIceGiant) {
    surfaceRows = normalizeRows([
      { name: 'Hydrogen & Helium Gas', formula: 'H₂ / He', pct: 77 + n1 * 3, color: '#38bdf8' },
      { name: 'Methane Clouds & Gas', formula: 'CH₄', pct: 13 + n2 * 2, color: '#06b6d4' },
      { name: 'Ammonia & Sulfide Ice Clouds', formula: 'NH₃ / H₂S', pct: 7 + n3, color: '#bae6fd' },
      { name: 'Ethane & Hydrocarbon Haze', formula: 'C₂H₆', pct: 3 + n4, color: '#e0f2fe' },
    ]);
  } else if (sClass === 'II' || (Tsurf >= 150 && Tsurf < 350)) {
    surfaceRows = normalizeRows([
      { name: 'Hydrogen & Helium Gas', formula: 'H₂ / He', pct: 81 + n1 * 3, color: '#60a5fa' },
      { name: 'Water Clouds & Ice', formula: 'H₂O', pct: 11 + n2 * 2, color: '#f8fafc' },
      { name: 'Ammonia Clouds', formula: 'NH₃', pct: 5 + n3, color: '#cbd5e1' },
      { name: 'Methane Gas', formula: 'CH₄', pct: 3 + n4, color: '#93c5fd' },
    ]);
  } else {
    surfaceRows = normalizeRows([
      { name: 'Hydrogen & Helium Gas', formula: 'H₂ / He', pct: 82 + n1 * 3, color: '#f59e0b' },
      { name: 'Ammonia Ice Clouds', formula: 'NH₃', pct: 9 + n2 * 1.5, color: '#fef3c7' },
      { name: 'Sulfur & Ammonium Clouds', formula: 'NH₄SH / S', pct: 5 + n3, color: '#d97706' },
      { name: 'Deep Water Clouds', formula: 'H₂O', pct: 4 + n4, color: '#bae6fd' },
    ]);
  }

  const corePct = +(rockFrac * 100).toFixed(1);
  const mantlePct = +(iceFrac * 100).toFixed(1);
  const envPct = +(Math.max(1, 100 - corePct - mantlePct)).toFixed(1);

  const d1 = Math.round(radiusKm * (isIceGiant ? 0.2 : 0.24));
  const d2 = Math.round(radiusKm * (isIceGiant ? 0.76 : 0.84));

  const interiorRows: InteriorLayerRow[] = isIceGiant
    ? [
        {
          layerName: 'Upper Atmosphere',
          depthRangeKm: `0 – ${d1.toLocaleString()} km`,
          massPct: envPct,
          composition: 'Hydrogen, Helium & Methane (H₂, He, CH₄)',
          state: 'Dense Gas',
          color: '#38bdf8',
        },
        {
          layerName: 'Icy Fluid Mantle',
          depthRangeKm: `${d1.toLocaleString()} – ${d2.toLocaleString()} km`,
          massPct: mantlePct,
          composition: 'Hot Compressed Water, Ammonia & Methane (H₂O, NH₃, CH₄)',
          state: 'High-Pressure Fluid',
          color: '#0284c7',
        },
        {
          layerName: 'Rocky & Metal Core',
          depthRangeKm: `${d2.toLocaleString()} – ${radiusKm.toLocaleString()} km`,
          massPct: corePct,
          composition: 'Silicate Rock, Iron & Nickel (SiO₂, Fe, Ni)',
          state: 'Solid Rock & Metal',
          color: '#64748b',
        },
      ]
    : [
        {
          layerName: 'Outer Gas Envelope',
          depthRangeKm: `0 – ${d1.toLocaleString()} km`,
          massPct: +(envPct * 0.25).toFixed(1),
          composition: 'Hydrogen & Helium Gas (H₂, He)',
          state: 'Dense Gas',
          color: '#f59e0b',
        },
        {
          layerName: 'Metallic Hydrogen Layer',
          depthRangeKm: `${d1.toLocaleString()} – ${d2.toLocaleString()} km`,
          massPct: +(envPct * 0.75 + mantlePct * 0.5).toFixed(1),
          composition: 'Liquid Metallic Hydrogen & Helium (H, He)',
          state: 'Liquid Metal',
          color: '#fbbf24',
        },
        {
          layerName: 'Central Core',
          depthRangeKm: `${d2.toLocaleString()} – ${radiusKm.toLocaleString()} km`,
          massPct: +(corePct + mantlePct * 0.5).toFixed(1),
          composition: 'Rock, Iron & Heavy Ices (SiO₂, Fe, H₂O)',
          state: 'Dense Solid Core',
          color: '#94a3b8',
        },
      ];

  const bulkElements = normalizeElements([
    { symbol: 'H', name: 'Hydrogen', pct: gasFrac * 74 + iceFrac * 11, color: '#38bdf8' },
    { symbol: 'He', name: 'Helium', pct: gasFrac * 24, color: '#fbbf24' },
    { symbol: 'O', name: 'Oxygen', pct: iceFrac * 52 + rockFrac * 32, color: '#60a5fa' },
    { symbol: 'C', name: 'Carbon', pct: iceFrac * 18 + gasFrac * 1.1, color: '#a855f7' },
    { symbol: 'N', name: 'Nitrogen', pct: iceFrac * 11 + gasFrac * 0.5, color: '#818cf8' },
    { symbol: 'Fe', name: 'Iron', pct: rockFrac * 36 + iceFrac * 4, color: '#f97316' },
    { symbol: 'Si', name: 'Silicon', pct: rockFrac * 32 + iceFrac * 4, color: '#94a3b8' },
  ]);

  return {
    surfaceTitle: 'Upper Cloud & Atmosphere Composition',
    coreMassPct: corePct,
    coreTempK,
    volcanismLevel: 'None',
    volcanismDesc: 'No solid surface (convective gas envelope)',
    tectonicsLevel: 'None',
    tectonicsDesc: 'No solid crust (fluid interior)',
    surfaceRows,
    interiorRows,
    bulkElements,
  };
}
