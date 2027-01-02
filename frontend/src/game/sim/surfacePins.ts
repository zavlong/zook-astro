/**
 * Zook Astro: Early Space Age — Unified `SurfacePin` Placement & Suitability Engine
 *
 * Pure headless TS (zero React, zero DOM, zero Three.js).
 * Reuses `planetFieldSampler.ts` exclusively — zero duplicated terrain math.
 * One `SurfacePin` data model drives both:
 *   - Auto-Queue (Macro Overview): picks highest-suitability spot avoiding `isManual` pins.
 *   - Manual Design (Direct 3D Terrain Edit View): locks player-placed hubs/brushes (`isManual: true, locked: true`).
 */

import type { CityLandmarkType, CityPoint } from '../../core/rendering/webgpu/planetGen/planetCityField';
import {
  MAX_ROAD_SEGMENTS,
  ROAD_TYPE_ARTERIAL,
  ROAD_TYPE_BRIDGE_ARCH,
  ROAD_TYPE_BRIDGE_TRUSS,
  ROAD_TYPE_BRIDGE_VIADUCT,
  ROAD_TYPE_CAUSEWAY,
  ROAD_TYPE_DIRT,
  ROAD_TYPE_DOMED_CORRIDOR,
  ROAD_TYPE_HIGHWAY,
  ROAD_TYPE_OXYGEN_PIPE,
  ROAD_TYPE_OXYGEN_UNDERGROUND,
  ROAD_TYPE_POWER_LINE,
  ROAD_TYPE_POWER_UNDERGROUND,
  ROAD_TYPE_STREET,
  ROAD_TYPE_TUNNEL,
  type RoadSegment,
} from '../../core/rendering/webgpu/planetGen/planetCityRoads';
import { compressSurfaceRadiusM } from '../../core/rendering/webgpu/planetGen/terrainFloatingOrigin';
import {
  createFieldContext,
  dirToLatLonDeg,
  generateFibonacciCapDirs,
  normalizeDir3,
  sampleContinuousPlanetField,
  type FieldContext,
} from './planetFieldSampler';
import { getEarthCityAnchorPopM } from './tileOverview';
import { computeCivicCoreVisualProfile } from './colonyProgression';
import {
  DEFAULT_CRATER_DOME_ROOF_M,
  DEFAULT_DOME_HEIGHT_M,
  findAvailableDomeForAutoQueue,
  isTileUninhabitableForOpenAir,
  requiresPressurizedDomeOnHostileTile,
} from './domeMechanics';
import { computeUtilityLineCost, doesTileRequireOxygenGrid } from './simCitySpatial';
import type {
  DistrictType,
  GameState,
  SurfaceBridgeStyle,
  SurfacePin,
  SurfacePinKind,
  SurfacePinSubVariant,
  SurfaceRoadCurveMode,
  SurfaceRoadElevationMode,
  SurfaceRoadKind,
  SurfaceRoadStroke,
  SurfaceUtilityKind,
  VoronoiCell,
  WorldBody,
} from './types';

export interface SurfacePinSpec {
  id: SurfacePinKind;
  label: string;
  shortLabel: string;
  category: 'hub' | 'brush';
  defaultRadiusRad: number;
  defaultRadiusM: number;
  baseMW: number;
  basePopCap: number;
  baseUpkeep: number;
  accentHex: string;
}

export const SURFACE_PIN_CATALOG: Record<SurfacePinKind, SurfacePinSpec> = {
  dome_core: {
    id: 'dome_core',
    label: 'Pressurized Dome',
    shortLabel: 'Dome',
    category: 'hub',
    defaultRadiusRad: 0.025,
    defaultRadiusM: 520,
    baseMW: -8,
    basePopCap: 0,
    baseUpkeep: 2.0,
    accentHex: '#38bdf8',
  },
  landing_pad: {
    id: 'landing_pad',
    label: 'Landing Pad (T1)',
    shortLabel: 'Pad',
    category: 'hub',
    defaultRadiusRad: 0.015,
    defaultRadiusM: 180,
    baseMW: -2,
    basePopCap: 15_000,
    baseUpkeep: 0.6,
    accentHex: '#38bdf8',
  },
  spaceport: {
    id: 'spaceport',
    label: 'Spaceport',
    shortLabel: 'Port',
    category: 'hub',
    defaultRadiusRad: 0.026,
    defaultRadiusM: 360,
    baseMW: -14,
    basePopCap: 80_000,
    baseUpkeep: 3.5,
    accentHex: '#f5b84c',
  },
  space_elevator: {
    id: 'space_elevator',
    label: 'Space Elevator',
    shortLabel: 'Elev',
    category: 'hub',
    defaultRadiusRad: 0.032,
    defaultRadiusM: 480,
    baseMW: -36,
    basePopCap: 150_000,
    baseUpkeep: 6.0,
    accentHex: '#22d3ee',
  },
  mining_rig: {
    id: 'mining_rig',
    label: 'Extraction Zone',
    shortLabel: 'Extraction',
    category: 'brush',
    defaultRadiusRad: 0.032,
    defaultRadiusM: 1100,
    baseMW: -12,
    basePopCap: 45_000,
    baseUpkeep: 2.2,
    accentHex: '#d99b52',
  },
  downtown_seed: {
    id: 'downtown_seed',
    label: 'Civic Core',
    shortLabel: 'Civic',
    category: 'hub',
    defaultRadiusRad: 0.028,
    defaultRadiusM: 620,
    baseMW: -18,
    basePopCap: 600_000,
    baseUpkeep: 4.0,
    accentHex: '#e2e8f0',
  },
  residential_brush: {
    id: 'residential_brush',
    label: 'Residential Zone',
    shortLabel: 'Residential',
    category: 'brush',
    defaultRadiusRad: 0.036,
    defaultRadiusM: 1100,
    baseMW: -6,
    basePopCap: 320_000,
    baseUpkeep: 1.4,
    accentHex: '#94a3b8',
  },
  industrial_brush: {
    id: 'industrial_brush',
    label: 'Industrial Zone',
    shortLabel: 'Industrial',
    category: 'brush',
    defaultRadiusRad: 0.036,
    defaultRadiusM: 1200,
    baseMW: -14,
    basePopCap: 55_000,
    baseUpkeep: 2.4,
    accentHex: '#f97316',
  },
  agriculture_brush: {
    id: 'agriculture_brush',
    label: 'Agriculture Zone',
    shortLabel: 'Agriculture',
    category: 'brush',
    defaultRadiusRad: 0.04,
    defaultRadiusM: 1350,
    baseMW: -3,
    basePopCap: 60_000,
    baseUpkeep: 0.8,
    accentHex: '#4fd6a2',
  },
  solar_brush: {
    id: 'solar_brush',
    label: 'Solar / Power Zone',
    shortLabel: 'Power',
    category: 'brush',
    defaultRadiusRad: 0.034,
    defaultRadiusM: 1150,
    baseMW: 28,
    basePopCap: 15_000,
    baseUpkeep: 0.6,
    accentHex: '#facc15',
  },
  university: {
    id: 'university',
    label: 'University / R&D',
    shortLabel: 'Uni',
    category: 'hub',
    defaultRadiusRad: 0.022,
    defaultRadiusM: 360,
    baseMW: -10,
    basePopCap: 140_000,
    baseUpkeep: 2.8,
    accentHex: '#60a5fa',
  },
  data_center: {
    id: 'data_center',
    label: 'Data Center',
    shortLabel: 'Data',
    category: 'hub',
    defaultRadiusRad: 0.018,
    defaultRadiusM: 300,
    baseMW: -16,
    basePopCap: 35_000,
    baseUpkeep: 2.6,
    accentHex: '#a78bfa',
  },
  trade_exchange: {
    id: 'trade_exchange',
    label: 'Trade Exchange',
    shortLabel: 'Trade',
    category: 'hub',
    defaultRadiusRad: 0.02,
    defaultRadiusM: 340,
    baseMW: -10,
    basePopCap: 120_000,
    baseUpkeep: 2.2,
    accentHex: '#facc15',
  },
  seaport: {
    id: 'seaport',
    label: 'Deepwater Seaport',
    shortLabel: 'Seaport',
    category: 'hub',
    defaultRadiusRad: 0.022,
    defaultRadiusM: 360,
    baseMW: -8,
    basePopCap: 120_000,
    baseUpkeep: 2.0,
    accentHex: '#14b8a6',
  },
  planetary_capital: {
    id: 'planetary_capital',
    label: 'Planetary Capital',
    shortLabel: 'Capital',
    category: 'hub',
    defaultRadiusRad: 0.025,
    defaultRadiusM: 420,
    baseMW: -14,
    basePopCap: 350_000,
    baseUpkeep: 3.5,
    accentHex: '#f5b84c',
  },
  alloy_foundry: {
    id: 'alloy_foundry',
    label: 'Alloy Foundry',
    shortLabel: 'Alloys',
    category: 'hub',
    defaultRadiusRad: 0.02,
    defaultRadiusM: 320,
    baseMW: -14,
    basePopCap: 60_000,
    baseUpkeep: 2.5,
    accentHex: '#fb923c',
  },
  electronics_fab: {
    id: 'electronics_fab',
    label: 'Electronics Fab',
    shortLabel: 'Elec',
    category: 'hub',
    defaultRadiusRad: 0.02,
    defaultRadiusM: 320,
    baseMW: -16,
    basePopCap: 75_000,
    baseUpkeep: 2.8,
    accentHex: '#38bdf8',
  },
  polymer_plant: {
    id: 'polymer_plant',
    label: 'Polymer Plant',
    shortLabel: 'Poly',
    category: 'hub',
    defaultRadiusRad: 0.02,
    defaultRadiusM: 320,
    baseMW: -11,
    basePopCap: 50_000,
    baseUpkeep: 2.1,
    accentHex: '#c084fc',
  },
  deep_mine: {
    id: 'deep_mine',
    label: 'Deep Core Mine',
    shortLabel: 'Mine',
    category: 'hub',
    defaultRadiusRad: 0.018,
    defaultRadiusM: 300,
    baseMW: -18,
    basePopCap: 45_000,
    baseUpkeep: 3.0,
    accentHex: '#a3e635',
  },
  fission_plant: {
    id: 'fission_plant',
    label: 'Nuclear Fission Plant',
    shortLabel: 'Fission',
    category: 'hub',
    defaultRadiusRad: 0.022,
    defaultRadiusM: 360,
    baseMW: 120,
    basePopCap: 0,
    baseUpkeep: 2.4,
    accentHex: '#a3e635',
  },
  fusion_plant: {
    id: 'fusion_plant',
    label: 'Fusion Power Plant',
    shortLabel: 'Fusion',
    category: 'hub',
    defaultRadiusRad: 0.024,
    defaultRadiusM: 390,
    baseMW: 420,
    basePopCap: 0,
    baseUpkeep: 3.2,
    accentHex: '#38bdf8',
  },
  oxygen_plant: {
    id: 'oxygen_plant',
    label: 'Oxygen / MOXIE Plant',
    shortLabel: 'O₂ Plant',
    category: 'hub',
    defaultRadiusRad: 0.020,
    defaultRadiusM: 320,
    baseMW: -12,
    basePopCap: 0,
    baseUpkeep: 1.8,
    accentHex: '#22d3ee',
  },
  floating_farm: {
    id: 'floating_farm',
    label: 'Floating Aqua-Farm',
    shortLabel: 'Float Farm',
    category: 'hub',
    defaultRadiusRad: 0.020,
    defaultRadiusM: 205,
    baseMW: -6,
    basePopCap: 0,
    baseUpkeep: 1.8,
    accentHex: '#34d399',
  },
  floating_residence: {
    id: 'floating_residence',
    label: 'Floating Habitat',
    shortLabel: 'Float Hab',
    category: 'hub',
    defaultRadiusRad: 0.021,
    defaultRadiusM: 215,
    baseMW: -10,
    basePopCap: 180_000,
    baseUpkeep: 2.8,
    accentHex: '#38bdf8',
  },
  floating_factory: {
    id: 'floating_factory',
    label: 'Floating Factory',
    shortLabel: 'Float Fab',
    category: 'hub',
    defaultRadiusRad: 0.022,
    defaultRadiusM: 220,
    baseMW: -16,
    basePopCap: 0,
    baseUpkeep: 3.4,
    accentHex: '#f59e0b',
  },
  oil_rig: {
    id: 'oil_rig',
    label: 'Offshore Oil Rig',
    shortLabel: 'Oil Rig',
    category: 'hub',
    defaultRadiusRad: 0.018,
    defaultRadiusM: 175,
    baseMW: -10,
    basePopCap: 0,
    baseUpkeep: 2.6,
    accentHex: '#fb923c',
  },
  tidal_platform: {
    id: 'tidal_platform',
    label: 'Tidal Power Platform',
    shortLabel: 'Tidal Gen',
    category: 'hub',
    defaultRadiusRad: 0.019,
    defaultRadiusM: 190,
    baseMW: 95,
    basePopCap: 0,
    baseUpkeep: 1.6,
    accentHex: '#22d3ee',
  },
};

export const SURFACE_PIN_LIST: readonly SurfacePinSpec[] = Object.values(SURFACE_PIN_CATALOG);

const FLOATING_WATER_PIN_KINDS: ReadonlySet<SurfacePinKind> = new Set([
  'floating_farm',
  'floating_residence',
  'floating_factory',
  'oil_rig',
  'tidal_platform',
]);

export function isFloatingWaterPinKind(kind: SurfacePinKind): boolean {
  return FLOATING_WATER_PIN_KINDS.has(kind);
}

export interface PinSuitabilityResult {
  score: number;
  suitable: boolean;
  reason: string;
  deltaMW: number;
  deltaPopCap: number;
  deltaUpkeep: number;
  sitingBonusPct?: number;
  sitingBonusReason?: string;
}

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function scorePinSuitability(
  dirInput: readonly [number, number, number],
  kind: SurfacePinKind,
  cell: VoronoiCell,
  body: WorldBody,
  fieldCtx?: FieldContext,
  opts?: { subVariant?: SurfacePinSubVariant }
): PinSuitabilityResult {
  const ctx = fieldCtx ?? createFieldContext(body, 2000);
  const s = sampleContinuousPlanetField(dirInput, ctx);
  const spec = SURFACE_PIN_CATALOG[kind];
  const hab = Math.max(0.05, cell.habitability ?? 0.25);
  const nDir = normalizeDir3(dirInput);
  const subVariant = opts?.subVariant ?? 'default';

  // Manual Terraform / Flatten pads immediately make leveled hills & craters buildable
  const isFlattened = Boolean(
    cell.terrainFlattens?.some(
      (pad) => Math.acos(Math.max(-1, Math.min(1, dot3(nDir, pad.localDir)))) <= pad.radiusRad * 1.1
    )
  );
  const coveringDome =
    kind !== 'dome_core'
      ? cell.surfacePins?.find(
          (p) =>
            p.kind === 'dome_core' &&
            !p.isDraft &&
            Math.acos(Math.max(-1, Math.min(1, dot3(nDir, p.localDir)))) <= p.radiusRad * 0.94
        )
      : undefined;
  const isInsideCraterDome = coveringDome?.subVariant === 'crater_dome';
  const effectiveFlatness = isFlattened
    ? Math.max(s.flatness, 0.88)
    : isInsideCraterDome
      ? Math.max(s.flatness, 0.55)
      : s.flatness;
  const effectiveSlope = isFlattened ? Math.min(s.slope, 0.08) : s.slope;

  let suitable = true;
  let score = 0.5;
  let reason = isFlattened ? 'Flattened pad' : coveringDome ? 'Inside Pressurized Dome (50% hab floor)' : 'Suitable terrain';
  let upkeepMult = coveringDome && doesTileRequireOxygenGrid(cell, body) ? 0.70 : 1.0;

  // Section 8: Single upgradeable Civic Core per tile; T1 Initial Outpost is allowed in vacuum without a dome.
  const hasExistingCivic =
    kind === 'downtown_seed' &&
    Boolean(cell.surfacePins?.some((p) => p.kind === 'downtown_seed' && !p.isDraft));
  if (hasExistingCivic) {
    return {
      score: 0,
      suitable: false,
      reason: 'Tile already has a Civic Core — upgrade it instead',
      deltaMW: spec.baseMW,
      deltaPopCap: 0,
      deltaUpkeep: spec.baseUpkeep,
    };
  }
  const placementCivicTier = kind === 'downtown_seed' ? 1 : undefined;

  // Non-industrial structures require an active Pressurized Dome on uninhabitable tiles
  if (
    isTileUninhabitableForOpenAir(cell, body) &&
    requiresPressurizedDomeOnHostileTile(kind, subVariant, { civicTier: placementCivicTier }) &&
    !coveringDome &&
    !isFloatingWaterPinKind(kind)
  ) {
    return {
      score: 0,
      suitable: false,
      reason:
        kind === 'agriculture_brush'
          ? 'Requires Pressurized Dome (or Hydroponic Greenhouses)'
          : 'Requires Pressurized Dome',
      deltaMW: spec.baseMW,
      deltaPopCap: Math.round(spec.basePopCap * (0.65 + hab * 0.7)),
      deltaUpkeep: Math.round(spec.baseUpkeep * (1 + (1 - hab) * 0.8) * 10) / 10,
    };
  }

  if (isFloatingWaterPinKind(kind)) {
    if (s.isIce) {
      suitable = false;
      score = 0;
      reason = 'Blocked: frozen ice (requires liquid water)';
    } else if (cell.isOcean || s.isWater) {
      suitable = true;
      score = 0.9;
      reason = 'Open liquid water';
    } else if (cell.isCoastal && ctx.hasOcean) {
      suitable = true;
      score = 0.78;
      reason = 'Coastal marine waters';
    } else {
      suitable = false;
      score = 0;
      reason = 'Requires coastal or ocean water';
    }
  } else if (kind === 'seaport' && !cell.isCoastal && !cell.isOcean) {
    suitable = false;
    score = 0;
    reason = 'Requires coastal or ocean tile';
  } else if (cell.isOcean) {
    if (cell.ownerFactionId !== null) {
      suitable = true;
      score = kind === 'seaport' ? 0.92 : 0.78;
      reason = kind === 'seaport' ? 'Deepwater floating harbor' : 'Floating marine platform';
    } else {
      suitable = false;
      score = 0;
      reason = 'Blocked: open water';
    }
  } else if (s.isWater && !ctx.isEarth && kind !== 'seaport') {
    suitable = false;
    score = 0;
    reason = 'Blocked: open water';
  } else if (kind === 'dome_core' && subVariant === 'crater_dome') {
    if (effectiveFlatness < 0.04) {
      suitable = false;
      score = 0.1;
      reason = 'Vertical cliff — flatten first';
    } else {
      score = Math.min(1, 0.55 + effectiveSlope * 0.45);
      reason = 'Crater Dome spans rim & basin';
      upkeepMult = 0.85;
    }
  } else if (kind === 'mining_rig' || kind === 'deep_mine') {
    score = Math.min(1, 0.35 + effectiveSlope * 0.7 + (cell.potentials?.ore ?? 0.4) * 0.4);
    reason = effectiveSlope > 0.14 ? 'High-grade ridge ore' : 'Standard regolith deposit';
  } else if (
    kind === 'dome_core' ||
    kind === 'spaceport' ||
    kind === 'downtown_seed' ||
    kind === 'university' ||
    kind === 'data_center' ||
    kind === 'trade_exchange' ||
    kind === 'seaport' ||
    kind === 'planetary_capital' ||
    kind === 'alloy_foundry' ||
    kind === 'electronics_fab' ||
    kind === 'polymer_plant' ||
    kind === 'fission_plant' ||
    kind === 'fusion_plant' ||
    kind === 'oxygen_plant'
  ) {
    if (effectiveFlatness < 0.22) {
      suitable = false;
      score = effectiveFlatness * 0.5;
      reason = `Too steep (flat ${Math.round(effectiveFlatness * 100)}%) — flatten or use Crater Dome`;
    } else if (kind === 'oxygen_plant') {
      const hasFeedstock = (cell.potentials?.ice ?? 0) >= 0.35 || (body.gases?.co2 ?? 0) >= 0.20;
      score = Math.min(1, effectiveFlatness * 0.65 + (hasFeedstock ? 0.38 : 0.22));
      reason = hasFeedstock
        ? 'Rich CO₂ / ice feedstock'
        : isFlattened
          ? 'Flattened pad'
          : s.isIce
            ? 'Ice electrolysis pad'
            : 'Firm ground';
    } else {
      score = effectiveFlatness * 0.7 + (s.isIce ? 0.05 : 0.3);
      reason = coveringDome
        ? 'Inside Pressurized Dome (50% hab floor)'
        : isFlattened
          ? 'Flattened pad'
          : s.isIce
            ? 'Flat icecap foundation'
            : 'Firm ground';
    }
  } else if (kind === 'agriculture_brush') {
    if (subVariant === 'hydroponic') {
      if (effectiveFlatness < 0.16) {
        suitable = false;
        score = 0.1;
        reason = 'Too steep for greenhouses — flatten first';
      } else {
        score = Math.min(1, 0.65 + effectiveFlatness * 0.3);
        reason = isFlattened ? 'Flattened hydroponics' : 'Enclosed hydroponic greenhouses';
      }
    } else if (
      !coveringDome &&
      (s.isIce ||
        doesTileRequireOxygenGrid(cell, body) ||
        body.pressureBar < 0.35 ||
        s.tempK < 268 ||
        s.tempK > 325)
    ) {
      suitable = false;
      score = 0;
      reason = 'Locked: hostile climate — use Hydroponic Greenhouses or a Dome';
    } else if (effectiveFlatness < 0.20) {
      suitable = false;
      score = 0.1;
      reason = 'Too steep for fields';
    } else {
      score = Math.min(1, (coveringDome ? 0.72 : s.moisture * 0.5 + hab * 0.4) + effectiveFlatness * 0.2);
      reason = coveringDome
        ? 'Pressurized dome interior'
        : isFlattened
          ? 'Flattened field'
          : s.moisture > 0.45
            ? 'Irrigable fertile basin'
            : 'Arid — needs hydroponics';
    }
  } else if (kind === 'solar_brush') {
    if (effectiveFlatness < 0.20) {
      suitable = false;
      score = 0.1;
      reason = 'Too rugged for arrays';
    } else {
      score = Math.min(1, s.solarFlux * 0.55 + effectiveFlatness * 0.35 + 0.1);
      reason = `Solar flux ${s.solarFlux.toFixed(2)}×`;
    }
  } else if (kind === 'industrial_brush') {
    if (effectiveFlatness < 0.20) {
      suitable = false;
      score = 0.1;
      reason = 'Too steep for factories';
    } else {
      score = Math.min(1, effectiveFlatness * 0.7 + (cell.potentials?.ore ?? 0.35) * 0.3);
      reason = isFlattened ? 'Flattened industrial yard' : 'Flat industrial yard grade';
    }
  } else {
    // residential_brush
    if (effectiveFlatness < 0.20) {
      suitable = false;
      score = 0.1;
      reason = 'Too steep for sprawl';
    } else {
      score = Math.min(1, effectiveFlatness * 0.65 + hab * 0.35);
      reason = isFlattened ? 'Flattened residential grade' : 'Buildable residential grade';
    }
  }

  // Localized siting output bonuses (+10% to +35%)
  let sitingBonusPct: number | undefined;
  let sitingBonusReason: string | undefined;
  if (suitable) {
    if (coveringDome && doesTileRequireOxygenGrid(cell, body)) {
      sitingBonusPct = 15;
      sitingBonusReason = 'Pressurized dome shelter';
    }
    if (kind === 'mining_rig' || kind === 'deep_mine') {
      const ore = cell.potentials?.ore ?? 0.4;
      if (effectiveSlope >= 0.10 || ore >= 0.60) {
        sitingBonusPct = Math.round(Math.min(35, Math.max(10, 10 + (effectiveSlope * 90 + Math.max(0, ore - 0.5) * 30))));
        sitingBonusReason = 'Ridge/crater ore seam';
      }
    } else if (kind === 'solar_brush') {
      if (effectiveFlatness >= 0.58 && s.solarFlux >= 0.68) {
        sitingBonusPct = Math.round(Math.min(35, Math.max(10, 10 + (s.solarFlux - 0.6) * 28 + (effectiveFlatness - 0.55) * 22)));
        sitingBonusReason = 'Flat high-flux solar plain';
      }
    } else if (kind === 'agriculture_brush') {
      if (subVariant === 'hydroponic') {
        const ice = cell.potentials?.ice ?? 0;
        if (ice >= 0.40 || s.moisture >= 0.35) {
          sitingBonusPct = Math.round(Math.min(25, Math.max(10, 10 + Math.max(ice, s.moisture) * 16)));
          sitingBonusReason = 'Rich water-ice feed';
        }
      } else if (s.moisture >= 0.42 && effectiveFlatness >= 0.52) {
        sitingBonusPct = Math.round(Math.min(35, Math.max(10, 10 + (s.moisture - 0.4) * 35 + (effectiveFlatness - 0.5) * 18)));
        sitingBonusReason = 'Moist fertile basin';
      }
    } else if (kind === 'spaceport') {
      if (effectiveFlatness >= 0.65 && Math.abs(cell.lat) <= 32) {
        sitingBonusPct = Math.round(Math.min(25, Math.max(10, 10 + (32 - Math.abs(cell.lat)) * 0.35)));
        sitingBonusReason = 'Equatorial flat launch corridor';
      }
    } else if (kind === 'oil_rig') {
      const gas = cell.potentials?.gas ?? 0.3;
      if (gas >= 0.35) {
        sitingBonusPct = Math.round(Math.min(30, Math.max(10, 10 + (gas - 0.3) * 32)));
        sitingBonusReason = 'Subsea hydrocarbon shelf';
      }
    } else if (kind === 'tidal_platform') {
      sitingBonusPct = Math.round(Math.min(25, Math.max(12, 12 + (cell.isOcean ? 8 : 2))));
      sitingBonusReason = 'High-energy tidal current';
    }
  }

  const deltaMW =
    kind === 'solar_brush'
      ? Math.round(spec.baseMW * Math.max(0.25, Math.min(2.0, s.solarFlux * 0.85)))
      : spec.baseMW;
  const deltaPopCap = Math.round(spec.basePopCap * (0.65 + hab * 0.7));
  const deltaUpkeep = Math.round(spec.baseUpkeep * (1 + (1 - hab) * 0.8) * upkeepMult * 10) / 10;

  return { score, suitable, reason, deltaMW, deltaPopCap, deltaUpkeep, sitingBonusPct, sitingBonusReason };
}

function makePinRecord(
  id: string,
  cellId: string,
  factionId: string,
  kind: SurfacePinKind,
  dir: [number, number, number],
  radiusRad: number,
  isManual: boolean,
  evalRes: PinSuitabilityResult
): SurfacePin {
  const localDir = normalizeDir3(dir);
  const { latDeg, lonDeg } = dirToLatLonDeg(localDir);
  return {
    id,
    cellId,
    factionId,
    kind,
    localDir,
    lat: Math.round(latDeg * 100) / 100,
    lon: Math.round(lonDeg * 100) / 100,
    radiusRad,
    isManual,
    locked: isManual,
    deltaMW: evalRes.deltaMW,
    deltaPopCap: evalRes.deltaPopCap,
    deltaUpkeep: evalRes.deltaUpkeep,
    sitingBonusPct: evalRes.sitingBonusPct,
    sitingBonusReason: evalRes.sitingBonusReason,
    label: SURFACE_PIN_CATALOG[kind].label,
  };
}

/** 1:1 mapping from macro 4X `DistrictType` to its SimCity `SurfacePinKind`. */
export function districtToSurfacePinKind(district: DistrictType): SurfacePinKind {
  switch (district) {
    case 'agriculture':
      return 'agriculture_brush';
    case 'energy':
      return 'solar_brush';
    case 'extraction':
      return 'mining_rig';
    case 'urban_research':
      return 'university';
    case 'data_center':
      return 'data_center';
    case 'trade_exchange':
      return 'trade_exchange';
    case 'seaport':
      return 'seaport';
    case 'planetary_capital':
      return 'planetary_capital';
    case 'alloys':
      return 'alloy_foundry';
    case 'electronics':
      return 'electronics_fab';
    case 'polymers':
      return 'polymer_plant';
    case 'deep_mining':
      return 'deep_mine';
    case 'landing_pad':
      return 'landing_pad';
    case 'spaceport':
      return 'spaceport';
    case 'space_elevator':
      return 'space_elevator';
    case 'electrolysis_refinery':
    case 'organics_cracker':
      return 'polymer_plant';
    case 'particle_accelerator':
      return 'data_center';
  }
}

/**
 * Shared local-scale suitability & non-overlap placement solver used by BOTH
 * autobuilding (`autoPlaceSurfacePin`) and pregenerated Earth cities (`buildPregeneratedCityPins`).
 */
export function findBestAutoPinDir(
  cell: VoronoiCell,
  body: WorldBody,
  kind: SurfacePinKind,
  existing: readonly SurfacePin[],
  fieldCtx: FieldContext,
  resolvedRadiusM: number,
  opts?: { preferCenter?: boolean; maxSpreadM?: number; radiusRad?: number }
): { dir: [number, number, number]; evalRes: PinSuitabilityResult; radiusRad: number } {
  const R = Math.max(1000, resolvedRadiusM);
  const spec = SURFACE_PIN_CATALOG[kind];
  const radiusRad = opts?.radiusRad ?? spec.defaultRadiusM / R;
  const center = normalizeDir3(cell.localDir ?? cell.dir);
  const spreadM = opts?.maxSpreadM ?? (opts?.preferCenter ? 550 : 2100);
  const spreadRad = Math.max(0.001, Math.min(0.08, spreadM / R));

  const candidates = [center, ...generateFibonacciCapDirs(center, spreadRad, opts?.preferCenter ? 14 : 28)];
  let bestDir: [number, number, number] = center;
  let bestEval: PinSuitabilityResult | null = null;
  let bestScore = -Infinity;

  for (let idx = 0; idx < candidates.length; idx++) {
    const cand = candidates[idx];
    const hitsLocked = existing.some((p) => {
      if (!p.isManual && !p.locked) return false;
      const cosMin = Math.cos(Math.min(Math.PI, p.radiusRad + radiusRad * 0.92));
      return dot3(cand, p.localDir) > cosMin;
    });
    if (hitsLocked) continue;

    const overlapsAny = existing.some((p) => {
      const cosMin = Math.cos(Math.min(Math.PI, (p.radiusRad + radiusRad) * 0.86));
      return dot3(cand, p.localDir) > cosMin;
    });

    const ev = scorePinSuitability(cand, kind, cell, body, fieldCtx);
    const centerBias = opts?.preferCenter ? Math.max(0, 0.25 - idx * 0.025) : 0;
    const adjusted = ev.score + centerBias - (overlapsAny ? 0.6 : 0) - (ev.suitable ? 0 : 1.5);
    if (!bestEval || adjusted > bestScore) {
      bestScore = adjusted;
      bestEval = ev;
      bestDir = cand;
    }
  }

  if (!bestEval) {
    bestDir = candidates[candidates.length - 1] ?? center;
    bestEval = scorePinSuitability(bestDir, kind, cell, body, fieldCtx);
  }
  return { dir: bestDir, evalRes: bestEval, radiusRad };
}

/**
 * Generates deterministic, non-overlapping SimCity pins representing pregenerated
 * Earth cities (owned, rival, and unclaimed) and macro Tile View autobuilt districts.
 * Uses the exact same suitability solver (`findBestAutoPinDir`) as autobuilding.
 * Never mutates `cell.surfacePins` so macro economy yields are never double-counted.
 */
export function buildPregeneratedCityPins(
  body: WorldBody,
  cell: VoronoiCell,
  worldSeed: number,
  resolvedRadiusM?: number
): SurfacePin[] {
  if (cell.isOcean || cell.isWater) return [];
  const R =
    resolvedRadiusM ??
    compressSurfaceRadiusM(Math.max(0.2, body.radiusEarth || 1.0) * 6_371_000);
  const fieldCtx = createFieldContext(body, worldSeed);
  const playerPins = cell.surfacePins ?? [];
  const occupied: SurfacePin[] = [...playerPins];
  const generated: SurfacePin[] = [];

  const pushAuto = (
    kind: SurfacePinKind,
    opts?: {
      preferCenter?: boolean;
      maxSpreadM?: number;
      radiusM?: number;
      districtType?: DistrictType;
      constructionDaysRemaining?: number;
      label?: string;
    }
  ): SurfacePin | null => {
    const rRad = (opts?.radiusM ?? SURFACE_PIN_CATALOG[kind].defaultRadiusM) / R;
    const pick = findBestAutoPinDir(cell, body, kind, occupied, fieldCtx, R, {
      preferCenter: opts?.preferCenter,
      maxSpreadM: opts?.maxSpreadM,
      radiusRad: rRad,
    });
    if (!pick.evalRes.suitable && generated.length > 0 && pick.evalRes.reason.startsWith('Blocked:')) {
      return null;
    }
    const pin = makePinRecord(
      `pregen-${cell.id}-${generated.length}`,
      cell.id,
      cell.ownerFactionId ?? 'neutral',
      kind,
      pick.dir,
      pick.radiusRad,
      false,
      pick.evalRes
    );
    pin.districtType = opts?.districtType;
    if (opts?.label) pin.label = opts.label;
    if (opts?.constructionDaysRemaining && opts.constructionDaysRemaining > 0) {
      pin.constructionDaysTotal = opts.constructionDaysRemaining;
      pin.constructionDaysRemaining = opts.constructionDaysRemaining;
    }
    generated.push(pin);
    occupied.push(pin);
    return pin;
  };

  const isEarth = body.isHomeworld && body.name.toLowerCase() === 'earth';
  const activeDistrict = cell.district ?? cell.construction?.item ?? null;
  const activeDistrictPinKind = activeDistrict ? districtToSurfacePinKind(activeDistrict) : null;
  const hasPlayerDistrictPin = Boolean(
    activeDistrict &&
      playerPins.some((p) => p.districtType === activeDistrict || p.kind === activeDistrictPinKind)
  );
  const districtConstrDays =
    !cell.district && cell.construction ? Math.max(1, Math.round(cell.construction.monthsRemaining * 30)) : 0;

  if (isEarth && !cell.isIce) {
    const popM =
      getEarthCityAnchorPopM(cell.baseName ?? cell.name) ?? (Math.abs(cell.lat) > 66 ? 0.02 : 2.0);
    const hasCorePin = playerPins.some((p) => p.kind === 'downtown_seed' || p.kind === 'dome_core');

    // 1. Primary city downtown core (or polar dome for tiny high-latitude outposts)
    if (!hasCorePin) {
      if (popM >= 0.5) {
        const coreScale = popM >= 15 ? 1.25 : popM >= 8 ? 1.12 : popM >= 3 ? 0.96 : 0.82;
        pushAuto('downtown_seed', {
          preferCenter: true,
          maxSpreadM: 420,
          radiusM: Math.round(SURFACE_PIN_CATALOG.downtown_seed.defaultRadiusM * coreScale),
          label: `${cell.name} Downtown`,
        });
      } else {
        pushAuto('dome_core', {
          preferCenter: true,
          maxSpreadM: 420,
          label: `${cell.name} Outpost`,
        });
      }
    }

    // 2. Macro Tile View district landmark or zone (placed via exact autobuild suitability rules)
    if (activeDistrict && activeDistrictPinKind && !hasPlayerDistrictPin) {
      pushAuto(activeDistrictPinKind, {
        maxSpreadM: 1850,
        districtType: activeDistrict,
        constructionDaysRemaining: districtConstrDays,
      });
    }

    // 3. Surrounding Residential Zones scaled by metro population
    const resCount = popM >= 8 ? 2 : popM >= 1.5 ? 1 : 0;
    const resRadM = Math.round(
      SURFACE_PIN_CATALOG.residential_brush.defaultRadiusM * (popM >= 12 ? 1.15 : 0.92)
    );
    for (let r = 0; r < resCount; r++) {
      pushAuto('residential_brush', { maxSpreadM: 2150, radiusM: resRadM });
    }

    // 4. Natural regional economic zone (industrial for major metros, farmland for fertile plains)
    const isRuralDistrict =
      activeDistrict === 'agriculture' || activeDistrict === 'extraction' || activeDistrict === 'deep_mining';
    if (popM >= 8 && !isRuralDistrict) {
      pushAuto('industrial_brush', { maxSpreadM: 2250, radiusM: 1050 });
    } else if ((cell.potentials?.arable ?? 0) >= 0.55 && activeDistrict !== 'agriculture') {
      pushAuto('agriculture_brush', { maxSpreadM: 2350, radiusM: 1180 });
    }
  } else {
    // Off-world / polar tiles: render macro autobuilt district + colony dome hub if unbreathable
    if (activeDistrict && activeDistrictPinKind && !hasPlayerDistrictPin) {
      pushAuto(activeDistrictPinKind, {
        preferCenter: true,
        maxSpreadM: 1600,
        districtType: activeDistrict,
        constructionDaysRemaining: districtConstrDays,
      });
    }
    const needsDomeHub = Boolean(cell.ownerFactionId && (body.pressureBar < 0.35 || cell.isIce));
    if (
      needsDomeHub &&
      !playerPins.some((p) => p.kind === 'dome_core' || p.kind === 'downtown_seed') &&
      activeDistrictPinKind !== 'dome_core'
    ) {
      pushAuto('dome_core', { maxSpreadM: 1400, label: `${cell.name} Dome` });
    }
  }

  if (cell.deletedPregenIds && cell.deletedPregenIds.length > 0) {
    const deleted = new Set(cell.deletedPregenIds);
    return generated.filter((p) => !deleted.has(p.id));
  }
  return generated;
}

export function autoPlaceSurfacePin(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  kind: SurfacePinKind
): GameState {
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  if (bIdx < 0) return state;
  const body = state.bodies[bIdx];
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return state;
  const cell = body.voronoiCells[cIdx];
  const existing = cell.surfacePins ?? [];
  const fieldCtx = createFieldContext(body, state.seed);
  const resolvedR = compressSurfaceRadiusM(Math.max(0.2, body.radiusEarth || 1.0) * 6_371_000);
  const needsDome =
    isTileUninhabitableForOpenAir(cell, body) &&
    requiresPressurizedDomeOnHostileTile(kind);
  let bestDir: [number, number, number];
  let bestEval: PinSuitabilityResult;
  let radiusRad: number;

  if (needsDome) {
    const avail = findAvailableDomeForAutoQueue(cell, resolvedR);
    if (!avail) {
      return state;
    }
    const domeR = avail.dome.radiusRad;
    const dM = avail.dome.localDir;
    const upRef: [number, number, number] = Math.abs(dM[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let ex = upRef[1] * dM[2] - upRef[2] * dM[1];
    let ey = upRef[2] * dM[0] - upRef[0] * dM[2];
    let ez = upRef[0] * dM[1] - upRef[1] * dM[0];
    const eLen = Math.hypot(ex, ey, ez) || 1;
    ex /= eLen; ey /= eLen; ez /= eLen;
    const nx = dM[1] * ez - dM[2] * ey;
    const ny = dM[2] * ex - dM[0] * ez;
    const nz = dM[0] * ey - dM[1] * ex;
    const existingInside = existing.filter(
      (p) => p.kind !== 'dome_core' && Math.acos(Math.max(-1, Math.min(1, dot3(p.localDir, dM)))) <= domeR
    ).length;
    const ang = existingInside * 2.399963;
    const off = existingInside === 0 ? 0 : Math.min(domeR * 0.56, domeR * (0.28 + 0.08 * existingInside));
    bestDir = normalizeDir3([
      dM[0] + (ex * Math.cos(ang) + nx * Math.sin(ang)) * off,
      dM[1] + (ey * Math.cos(ang) + ny * Math.sin(ang)) * off,
      dM[2] + (ez * Math.cos(ang) + nz * Math.sin(ang)) * off,
    ]);
    radiusRad = Math.min(SURFACE_PIN_CATALOG[kind].defaultRadiusM / resolvedR, domeR * 0.55);
    bestEval = scorePinSuitability(bestDir, kind, cell, body, fieldCtx);
    if (!bestEval.suitable) {
      bestEval = { ...bestEval, suitable: true, reason: 'Inside Pressurized Dome (50% hab floor)' };
    }
  } else {
    const picked = findBestAutoPinDir(
      cell,
      body,
      kind,
      existing,
      fieldCtx,
      resolvedR
    );
    bestDir = picked.dir;
    bestEval = picked.evalRes;
    radiusRad = picked.radiusRad;
  }

  const pinId = `pin-${state.nextEntitySeq}`;
  let seq = state.nextEntitySeq + 1;
  const pin = makePinRecord(pinId, cell.id, factionId, kind, bestDir, radiusRad, false, bestEval);

  // Auto-route connecting road, power line & (on unbreathable worlds) O₂ pipeline from nearest existing pin
  const nextRoads = [...(cell.surfaceRoads ?? [])];
  const nextUtils = [...(cell.surfaceUtilities ?? [])];
  const allExisting = [...existing, ...buildPregeneratedCityPins(body, cell, state.seed, resolvedR)];
  if (allExisting.length > 0) {
    const nearest = (filterFn: (p: SurfacePin) => boolean): SurfacePin | null => {
      let best: SurfacePin | null = null;
      let bestD = Infinity;
      for (const p of allExisting) {
        if (p.isDraft || !filterFn(p)) continue;
        const d = Math.acos(Math.max(-1, Math.min(1, dot3(bestDir, p.localDir))));
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
      return best;
    };
    const isDomedWorld = Boolean(body.pressureBar < 0.35 || cell.isIce);
    const roadAnchor = nearest((p) =>
      p.kind === 'downtown_seed' || p.kind === 'dome_core' || p.kind === 'spaceport' || p.kind === 'seaport' || p.kind === 'planetary_capital'
    ) ?? nearest(() => true);
    if (roadAnchor) {
      const distM = Math.acos(Math.max(-1, Math.min(1, dot3(bestDir, roadAnchor.localDir)))) * resolvedR;
      if (distM > (radiusRad + roadAnchor.radiusRad) * resolvedR + 420) {
        nextRoads.push({
          id: `road-${seq++}`,
          cellId: cell.id,
          factionId,
          points: [roadAnchor.localDir, bestDir],
          roadType: isDomedWorld ? 'corridor' : 'arterial',
          widthM: isDomedWorld ? 15 : 11,
          curveMode: 'straight',
          elevationMode: 'ground',
        });
      }
    }
    const powerAnchor = nearest((p) =>
      p.kind === 'solar_brush' || p.kind === 'fission_plant' || p.kind === 'fusion_plant' || p.kind === 'tidal_platform' || p.kind === 'planetary_capital' || p.kind === 'dome_core' || (body.isHomeworld && !cell.isIce && p.kind === 'downtown_seed')
    );
    if (powerAnchor) {
      const distM = Math.acos(Math.max(-1, Math.min(1, dot3(bestDir, powerAnchor.localDir)))) * resolvedR;
      if (distM > (radiusRad + powerAnchor.radiusRad) * resolvedR + 420) {
        const info = computeUtilityLineCost([powerAnchor.localDir, bestDir], 'power_line', resolvedR);
        nextUtils.push({
          id: `util-${seq++}`,
          cellId: cell.id,
          factionId,
          kind: 'power_line',
          points: [powerAnchor.localDir, bestDir],
          lengthKm: info.lengthKm,
          isAuto: true,
        });
      }
    }
    if (doesTileRequireOxygenGrid(cell, body)) {
      const o2Anchor = nearest((p) =>
        p.kind === 'oxygen_plant' || p.kind === 'agriculture_brush' || p.kind === 'floating_farm' || p.kind === 'dome_core' || p.kind === 'planetary_capital'
      );
      if (o2Anchor) {
        const distM = Math.acos(Math.max(-1, Math.min(1, dot3(bestDir, o2Anchor.localDir)))) * resolvedR;
        if (distM > (radiusRad + o2Anchor.radiusRad) * resolvedR + 420) {
          const info = computeUtilityLineCost([o2Anchor.localDir, bestDir], 'oxygen_pipe', resolvedR);
          nextUtils.push({
            id: `util-${seq++}`,
            cellId: cell.id,
            factionId,
            kind: 'oxygen_pipe',
            points: [o2Anchor.localDir, bestDir],
            lengthKm: info.lengthKm,
            isAuto: true,
          });
        }
      }
    }
  }

  const nextCells = body.voronoiCells.map((c, i) =>
    i === cIdx
      ? {
          ...c,
          surfacePins: [...existing, pin],
          surfaceRoads: nextRoads,
          surfaceUtilities: nextUtils,
          surfaceGraphVersion: (c.surfaceGraphVersion ?? 0) + 1,
        }
      : c
  );
  const nextBodies = state.bodies.map((b, i) =>
    i === bIdx ? { ...b, voronoiCells: nextCells } : b
  );
  return {
    ...state,
    nextEntitySeq: seq,
    bodies: nextBodies,
  };
}

export function placeManualSurfacePin(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  kind: SurfacePinKind,
  localDir: readonly [number, number, number],
  radiusRad?: number
): GameState {
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  if (bIdx < 0) return state;
  const body = state.bodies[bIdx];
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return state;
  const cell = body.voronoiCells[cIdx];
  const existing = cell.surfacePins ?? [];
  const spec = SURFACE_PIN_CATALOG[kind];
  const dir = normalizeDir3(localDir);
  const ev = scorePinSuitability(dir, kind, cell, body);
  if (!ev.suitable) return state;

  const pin = makePinRecord(
    `pin-${state.nextEntitySeq}`,
    cell.id,
    factionId,
    kind,
    dir,
    radiusRad ?? spec.defaultRadiusRad,
    true,
    ev
  );
  const nextCells = body.voronoiCells.map((c, i) =>
    i === cIdx
      ? {
          ...c,
          surfacePins: [...existing, pin],
          surfaceGraphVersion: (c.surfaceGraphVersion ?? 0) + 1,
        }
      : c
  );
  const nextBodies = state.bodies.map((b, i) =>
    i === bIdx ? { ...b, voronoiCells: nextCells } : b
  );
  return {
    ...state,
    nextEntitySeq: state.nextEntitySeq + 1,
    bodies: nextBodies,
  };
}

export function toggleSurfacePinLock(
  state: GameState,
  bodyId: string,
  cellId: string,
  pinId: string
): GameState {
  return {
    ...state,
    bodies: state.bodies.map((b) =>
      b.id !== bodyId
        ? b
        : {
            ...b,
            voronoiCells: b.voronoiCells.map((c) =>
              c.id !== cellId
                ? c
                : {
                    ...c,
                    surfacePins: (c.surfacePins ?? []).map((p) =>
                      p.id === pinId ? { ...p, locked: !p.locked, isManual: p.isManual || !p.locked } : p
                    ),
                  }
            ),
          }
    ),
  };
}

export function removeSurfacePin(
  state: GameState,
  bodyId: string,
  cellId: string,
  pinId: string
): GameState {
  return {
    ...state,
    bodies: state.bodies.map((b) =>
      b.id !== bodyId
        ? b
        : {
            ...b,
            voronoiCells: b.voronoiCells.map((c) =>
              c.id !== cellId
                ? c
                : {
                    ...c,
                    surfacePins: (c.surfacePins ?? []).filter((p) => p.id !== pinId),
                  }
            ),
          }
    ),
  };
}

function clampPinRad(raw: number | undefined, fallbackM: number, minM: number, maxM: number, R: number): number {
  const val = raw && raw > 0 ? raw : fallbackM / R;
  return Math.max(minM / R, Math.min(maxM / R, val));
}

/** Converts all `SurfacePin`s in the provided cells into `CityPoint[]` for `TerrainViewportCanvas`. */
export function surfacePinsToCityPoints(
  body: WorldBody,
  cells: readonly VoronoiCell[],
  opts?: {
    resolvedRadiusM?: number;
    includeMacroDistricts?: boolean;
    includePregeneratedCities?: boolean;
    worldSeed?: number;
    hubRadiusScale?: number;
  }
): CityPoint[] {
  const R =
    opts?.resolvedRadiusM ??
    compressSurfaceRadiusM(Math.max(0.2, body.radiusEarth || 1.0) * 6_371_000);
  const hubScale = body.isHomeworld ? 1.0 : Math.max(0.45, Math.min(1.25, opts?.hubRadiusScale ?? 1.0));
  const out: CityPoint[] = [];
  const normSeed = (raw: number) => (((Math.abs(raw) | 0) % 997) + 0.5) / 997;

  const pinKindToLandmark = (k: SurfacePinKind): CityLandmarkType => {
    switch (k) {
      case 'university': return 1;
      case 'data_center': return 2;
      case 'trade_exchange': return 3;
      case 'alloy_foundry': return 4;
      case 'electronics_fab': return 5;
      case 'polymer_plant': return 6;
      case 'deep_mine': return 7;
      case 'seaport': return 8;
      case 'planetary_capital': return 9;
      case 'fission_plant': return 10;
      case 'fusion_plant': return 11;
      case 'oxygen_plant': return 17;
      case 'floating_farm': return 12;
      case 'floating_residence': return 13;
      case 'floating_factory': return 14;
      case 'oil_rig': return 15;
      case 'tidal_platform': return 16;
      default: return 0;
    }
  };

  for (const cell of cells) {
    const playerPins = cell.surfacePins ?? [];
    const includePregen = Boolean(opts?.includePregeneratedCities || opts?.includeMacroDistricts);
    const pins = includePregen
      ? [...playerPins, ...buildPregeneratedCityPins(body, cell, opts?.worldSeed ?? 2000, R)]
      : playerPins;
    const isFloatingTile = Boolean(cell.isOcean);
    const cellDomes = pins.filter((d) => d.kind === 'dome_core' && !d.isDraft);
    const findCoveringDome = (dir: readonly [number, number, number]) =>
      cellDomes.find((d) => Math.acos(Math.max(-1, Math.min(1, dot3(dir, d.localDir)))) <= d.radiusRad * 0.98);

    for (let i = 0; i < pins.length; i++) {
      const p = pins[i];
      const seed = normSeed(700 + i * 97 + cell.siteIndex * 31);
      const name = p.label ?? SURFACE_PIN_CATALOG[p.kind].label;
      const buildState: CityPoint['buildState'] = p.isDraft
        ? 'blueprint'
        : (p.constructionDaysRemaining ?? 0) > 0
          ? 'constructing'
          : 'complete';

      const lmType = pinKindToLandmark(p.kind);
      if (lmType > 0) {
        const padR = 190 / R;
        const badAtmo =
          cell.isIce ||
          body.pressureBar < 0.45 ||
          (!body.isHomeworld && (body.gases?.o2 ?? 0) < 0.12);
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: cell.isIce ? Math.max(padR, 210 / R) : 0,
          suburbRadius: padR,
          radiusRad: padR,
          seed,
          isFloating: isFloatingTile || isFloatingWaterPinKind(p.kind),
          isDomed: Boolean(
            cell.isIce ||
              ((p.kind === 'floating_farm' || p.kind === 'floating_residence') && badAtmo)
          ),
          landmarkType: lmType,
          buildState,
          name,
        });
      } else if (p.kind === 'dome_core') {
        // Standalone pressurized geodesic dome shell — never auto-spawns city buildings inside!
        const domeR = clampPinRad(p.radiusRad, 520, 180, 1350, R);
        const isFlatTopDome = p.subVariant === 'crater_dome';
        const domeHeightM = p.domeHeightM ?? (isFlatTopDome ? DEFAULT_CRATER_DOME_ROOF_M : Math.max(DEFAULT_DOME_HEIGHT_M * 0.7, domeR * R * 0.38));
        const tier01 = Math.max(0, Math.min(1, ((p.domeTier ?? 1) - 1) / 3));
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: domeR,
          suburbRadius: domeR,
          radiusRad: domeR,
          seed,
          isFloating: isFloatingTile,
          isDomed: true,
          isDomeShell: true,
          domeColorHex: p.domeColorHex,
          domeHeightM,
          domeTier01: tier01,
          isFlatTopDome,
          buildState,
          name,
        });
      } else if (p.kind === 'landing_pad') {
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: 120 / R,
          suburbRadius: 340 / R,
          radiusRad: 340 / R,
          seed,
          isFloating: isFloatingTile,
          isDomed: false,
          hasSpaceport: true,
          spaceportPos: p.localDir,
          spaceportRadius: 180 / R,
          buildState,
          name: name ?? 'Landing Pad',
        });
      } else if (p.kind === 'spaceport' || p.kind === 'space_elevator') {
        const isElev = p.kind === 'space_elevator';
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: (isElev ? 300 : 220) / R,
          suburbRadius: (isElev ? 860 : 720) / R,
          radiusRad: (isElev ? 860 : 720) / R,
          seed,
          isFloating: isFloatingTile,
          isDomed: false,
          hasSpaceport: true,
          landmarkType: isElev ? 9 : undefined,
          spaceportPos: p.localDir,
          spaceportRadius: (isElev ? 480 : 360) / R,
          buildState,
          name: name ?? (isElev ? 'Space Elevator' : undefined),
        });
      } else if (p.kind === 'downtown_seed') {
        const coveringDome = findCoveringDome(p.localDir);
        const isOffworldTiered = !body.isHomeworld && !p.id.startsWith('pregen-');
        const profile = isOffworldTiered
          ? computeCivicCoreVisualProfile(p, cell, body, Math.max(0, cell.population ?? p.deltaPopCap ?? 10_000))
          : null;
        if (isOffworldTiered && profile && profile.tier === 1) {
          const outpostRad = Math.max(190 / R, profile.visualRadiusM / R);
          out.push({
            dir: p.localDir,
            lat: p.lat,
            lon: p.lon,
            coreRadius: 0,
            suburbRadius: outpostRad,
            radiusRad: outpostRad,
            seed,
            isFloating: isFloatingTile,
            isDomed: false,
            isDomeClipped: Boolean(coveringDome),
            landmarkType: 18,
            buildState,
            name,
          });
          continue;
        }
        const baseCoreR = profile
          ? Math.max(160 / R, profile.visualRadiusM / R)
          : clampPinRad(p.radiusRad, 580, 160, 1150, R);
        const coreR = p.isManual || profile ? baseCoreR : baseCoreR * hubScale;
        let subR = Math.min(2200 / R, coreR * 2.55);
        if (coveringDome) {
          subR = Math.min(subR, coveringDome.radiusRad * 1.05);
        }
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: coveringDome ? Math.min(coreR, coveringDome.radiusRad * 0.94) : coreR,
          suburbRadius: subR,
          radiusRad: subR,
          seed,
          isFloating: isFloatingTile,
          isDomed: false,
          isDomeClipped: Boolean(coveringDome),
          buildState,
          name,
        });
      } else if (p.kind === 'residential_brush') {
        const coveringDome = findCoveringDome(p.localDir);
        const subR = clampPinRad(p.radiusRad, 1100, 250, 4500, R);
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: 0,
          suburbRadius: subR,
          radiusRad: subR,
          seed,
          isFloating: isFloatingTile,
          isDomed: false,
          isDomeClipped: Boolean(coveringDome),
          paintZone: 'suburb',
          buildState,
          name,
        });
      } else if (p.kind === 'industrial_brush') {
        const coveringDome = findCoveringDome(p.localDir);
        const rad = clampPinRad(p.radiusRad, 1200, 250, 5000, R);
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: 0,
          suburbRadius: rad,
          radiusRad: rad,
          seed,
          isFloating: isFloatingTile,
          isDomed: false,
          isDomeClipped: Boolean(coveringDome),
          paintZone: 'industrial',
          buildState,
          name,
        });
      } else if (p.kind === 'agriculture_brush') {
        const coveringDome = findCoveringDome(p.localDir);
        const rad = clampPinRad(p.radiusRad, 1350, 250, 5000, R);
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: 0,
          suburbRadius: rad,
          radiusRad: rad,
          seed,
          isFloating: isFloatingTile,
          isDomeClipped: Boolean(coveringDome),
          paintZone: 'agri',
          buildState,
          name,
        });
      } else if (p.kind === 'solar_brush') {
        const rad = clampPinRad(p.radiusRad, 1150, 250, 4500, R);
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: 0,
          suburbRadius: rad,
          radiusRad: rad,
          seed,
          isFloating: isFloatingTile,
          paintZone: 'solar',
          buildState,
          name,
        });
      } else {
        // mining_rig
        const rad = clampPinRad(p.radiusRad, 900, 250, 4500, R);
        out.push({
          dir: p.localDir,
          lat: p.lat,
          lon: p.lon,
          coreRadius: 0,
          suburbRadius: rad,
          radiusRad: rad,
          seed,
          isFloating: isFloatingTile,
          paintZone: 'mine',
          buildState,
          name,
        });
      }
    }
  }
  return out;
}

function cross3(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): [number, number, number] {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function slerpCurvePoints(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  steps: number,
  bendAmt: number
): [number, number, number][] {
  const cosT = Math.max(-1, Math.min(1, dot3(a, b)));
  const theta = Math.acos(cosT);
  if (theta < 1e-5) {
    return [[a[0], a[1], a[2]], [b[0], b[1], b[2]]];
  }
  const sinT = Math.sin(theta);
  const perp = normalizeDir3(cross3(a, b));
  const pts: [number, number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const wa = Math.sin((1 - t) * theta) / sinT;
    const wb = Math.sin(t * theta) / sinT;
    const curve = Math.sin(t * Math.PI) * bendAmt * theta;
    pts.push(
      normalizeDir3([
        a[0] * wa + b[0] * wb + perp[0] * curve,
        a[1] * wa + b[1] * wb + perp[1] * curve,
        a[2] * wa + b[2] * wb + perp[2] * curve,
      ])
    );
  }
  return pts;
}

function mapSurfaceRoadKind(
  kind: SurfaceRoadKind,
  elevationMode?: SurfaceRoadElevationMode,
  bridgeStyle?: SurfaceBridgeStyle
) {
  const mode: SurfaceRoadElevationMode = elevationMode ?? (kind === 'bridge' ? 'bridge' : 'ground');
  if (mode === 'bridge') {
    if (bridgeStyle === 'arch') return ROAD_TYPE_BRIDGE_ARCH;
    if (bridgeStyle === 'viaduct') return ROAD_TYPE_BRIDGE_VIADUCT;
    if (bridgeStyle === 'truss') return ROAD_TYPE_BRIDGE_TRUSS;
    return ROAD_TYPE_CAUSEWAY;
  }
  if (mode === 'tunnel') return ROAD_TYPE_TUNNEL;
  if (kind === 'dirt') return ROAD_TYPE_DIRT;
  if (kind === 'narrow') return ROAD_TYPE_STREET;
  if (kind === 'arterial') return ROAD_TYPE_ARTERIAL;
  if (kind === 'corridor') return ROAD_TYPE_DOMED_CORRIDOR;
  return ROAD_TYPE_HIGHWAY;
}

function lerp3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number
): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function chordDist3(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): number {
  return Math.max(1e-5, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
}

/**
 * Centripetal Catmull-Rom spline (`alpha = 0.5`, Barry-Goldman algorithm) on the unit sphere.
 * Passes cleanly through every control waypoint without cusps or overshoot even with unequal spacing.
 * 2-point strokes auto-curve smoothly via spherical arc slerp.
 */
export function catmullRomSplineSphere(
  points: readonly [number, number, number][],
  subdivisionsPerSpan = 12
): [number, number, number][] {
  const n = points.length;
  if (n < 2) return points.map((p) => normalizeDir3(p));
  if (n === 2) {
    return slerpCurvePoints(normalizeDir3(points[0]), normalizeDir3(points[1]), subdivisionsPerSpan, 0.18);
  }
  const out: [number, number, number][] = [];
  for (let i = 0; i < n - 1; i++) {
    const p1 = normalizeDir3(points[i]);
    const p2 = normalizeDir3(points[i + 1]);
    const p0 =
      i === 0
        ? normalizeDir3([2 * p1[0] - p2[0], 2 * p1[1] - p2[1], 2 * p1[2] - p2[2]])
        : normalizeDir3(points[i - 1]);
    const p3 =
      i === n - 2
        ? normalizeDir3([2 * p2[0] - p1[0], 2 * p2[1] - p1[1], 2 * p2[2] - p1[2]])
        : normalizeDir3(points[i + 2]);

    const d01 = chordDist3(p0, p1);
    const d12 = chordDist3(p1, p2);
    const d23 = chordDist3(p2, p3);
    const t0 = 0;
    const t1 = Math.sqrt(d01);
    const t2 = t1 + Math.sqrt(d12);
    const t3 = t2 + Math.sqrt(d23);

    for (let s = 0; s < subdivisionsPerSpan; s++) {
      const t = t1 + (s / subdivisionsPerSpan) * (t2 - t1);
      const A1 = lerp3(p0, p1, (t - t0) / (t1 - t0));
      const A2 = lerp3(p1, p2, (t - t1) / (t2 - t1));
      const A3 = lerp3(p2, p3, (t - t2) / (t3 - t2));
      const B1 = lerp3(A1, A2, (t - t0) / (t2 - t0));
      const B2 = lerp3(A2, A3, (t - t1) / (t3 - t1));
      const C = lerp3(B1, B2, (t - t1) / (t2 - t1));
      out.push(normalizeDir3(C));
    }
  }
  out.push(normalizeDir3(points[n - 1]));
  return out;
}

export function addManualSurfaceRoad(
  state: GameState,
  factionId: string,
  bodyId: string,
  cellId: string,
  points: readonly [number, number, number][],
  opts?: { roadType?: SurfaceRoadKind; widthM?: number }
): GameState {
  if (points.length < 2) return state;
  const bIdx = state.bodies.findIndex((b) => b.id === bodyId);
  if (bIdx < 0) return state;
  const body = state.bodies[bIdx];
  const cIdx = body.voronoiCells.findIndex((c) => c.id === cellId);
  if (cIdx < 0) return state;
  const cell = body.voronoiCells[cIdx];

  const roadType: SurfaceRoadKind =
    opts?.roadType ?? (body.pressureBar < 0.35 || cell.isIce ? 'corridor' : 'highway');
  const widthM =
    opts?.widthM ??
    (roadType === 'dirt'
      ? 7
      : roadType === 'narrow'
        ? 6.5
        : roadType === 'arterial'
          ? 11
          : roadType === 'corridor'
            ? 14
            : 18);

  const normPts: [number, number, number][] = points.map((p) => normalizeDir3(p));
  const stroke: SurfaceRoadStroke = {
    id: `road-${state.nextEntitySeq}`,
    cellId: cell.id,
    factionId,
    points: normPts,
    roadType,
    widthM,
  };
  const existing = cell.surfaceRoads ?? [];
  const nextCells = body.voronoiCells.map((c, i) =>
    i === cIdx ? { ...c, surfaceRoads: [...existing, stroke] } : c
  );
  const nextBodies = state.bodies.map((b, i) =>
    i === bIdx ? { ...b, voronoiCells: nextCells } : b
  );
  return {
    ...state,
    nextEntitySeq: state.nextEntitySeq + 1,
    bodies: nextBodies,
  };
}

export function removeSurfaceRoad(
  state: GameState,
  bodyId: string,
  cellId: string,
  roadId: string
): GameState {
  return {
    ...state,
    bodies: state.bodies.map((b) =>
      b.id !== bodyId
        ? b
        : {
            ...b,
            voronoiCells: b.voronoiCells.map((c) =>
              c.id !== cellId
                ? c
                : {
                    ...c,
                    surfaceRoads: (c.surfaceRoads ?? []).filter((r) => r.id !== roadId),
                  }
            ),
          }
    ),
  };
}

export function surfaceRoadStrokeToSegments(
  stroke: {
    points: readonly [number, number, number][];
    roadType: SurfaceRoadKind;
    widthM: number;
    curveMode?: SurfaceRoadCurveMode;
    elevationMode?: SurfaceRoadElevationMode;
    bridgeStyle?: SurfaceBridgeStyle;
  },
  resolvedRadiusM: number,
  maxSegments = MAX_ROAD_SEGMENTS - 1
): RoadSegment[] {
  const R = Math.max(1000, resolvedRadiusM);
  const segs: RoadSegment[] = [];
  const mode: SurfaceRoadElevationMode =
    stroke.elevationMode ?? (stroke.roadType === 'bridge' ? 'bridge' : 'ground');
  const roadType = mapSurfaceRoadKind(stroke.roadType, mode, stroke.bridgeStyle);
  const widthRad = stroke.widthM / R;

  if (stroke.curveMode === 'curved' && stroke.points.length >= 2) {
    const pts = catmullRomSplineSphere(stroke.points, 12);
    for (let s = 0; s < pts.length - 1; s++) {
      if (segs.length >= maxSegments) return segs;
      segs.push({ a: pts[s], b: pts[s + 1], widthRad, roadType });
    }
    return segs;
  }

  // Straight bridges, tunnels & pressurized tubes emit 1 continuous segment per waypoint pair so spans & portals stay unbroken
  if (mode === 'bridge' || mode === 'tunnel' || stroke.roadType === 'corridor') {
    for (let k = 0; k < stroke.points.length - 1; k++) {
      if (segs.length >= maxSegments) return segs;
      segs.push({
        a: normalizeDir3(stroke.points[k]),
        b: normalizeDir3(stroke.points[k + 1]),
        widthRad,
        roadType,
      });
    }
    return segs;
  }

  for (let k = 0; k < stroke.points.length - 1; k++) {
    const a = normalizeDir3(stroke.points[k]);
    const b = normalizeDir3(stroke.points[k + 1]);
    const pts = slerpCurvePoints(a, b, 4, 0);
    for (let s = 0; s < pts.length - 1; s++) {
      if (segs.length >= maxSegments) return segs;
      segs.push({ a: pts[s], b: pts[s + 1], widthRad, roadType });
    }
  }
  return segs;
}

/**
 * Builds the 3D surface road buffer from **player-drawn** `cell.surfaceRoads`
 * (plus an optional live `previewRoad` while actively laying waypoints) and
 * compact intra-urban street grids inside placed hubs. No unasked-for auto
 * inter-city spiderweb highways are emitted.
 */
export function buildSurfacePinRoadNetwork(
  body: WorldBody,
  cell: VoronoiCell,
  citySites: readonly CityPoint[],
  resolvedRadiusM: number,
  planetSeed: number,
  previewRoad?: {
    points: readonly [number, number, number][];
    roadType: SurfaceRoadKind;
    widthM: number;
    curveMode?: SurfaceRoadCurveMode;
    elevationMode?: SurfaceRoadElevationMode;
    bridgeStyle?: SurfaceBridgeStyle;
  } | null,
  previewUtility?: {
    points: readonly [number, number, number][];
    kind: SurfaceUtilityKind;
    underground?: boolean;
  } | null
): {
  citySites: CityPoint[];
  roadSegments: RoadSegment[];
  interCityRoadCount: number;
} {
  const R = Math.max(1000, resolvedRadiusM);
  void planetSeed;
  const sites: CityPoint[] = citySites.map((s) => ({ ...s, dir: [...s.dir] as [number, number, number] }));
  const roadSegments: RoadSegment[] = [];
  const isDomedWorld = Boolean(body.pressureBar < 0.35 || cell.isIce);
  const maxUsable = MAX_ROAD_SEGMENTS - 1;

  // 1. Manually drawn player road strokes
  for (const stroke of cell.surfaceRoads ?? []) {
    const avail = maxUsable - roadSegments.length;
    if (avail <= 0) break;
    roadSegments.push(...surfaceRoadStrokeToSegments(stroke, R, avail));
  }

  // 1b. Utility grid corridors (power lines & pressurized O₂ pipelines)
  const pushUtilitySegs = (uLine: {
    points: readonly [number, number, number][];
    kind: SurfaceUtilityKind;
    underground?: boolean;
  }) => {
    const ug = Boolean(uLine.underground);
    const rt =
      uLine.kind === 'oxygen_pipe'
        ? ug
          ? ROAD_TYPE_OXYGEN_UNDERGROUND
          : ROAD_TYPE_OXYGEN_PIPE
        : ug
          ? ROAD_TYPE_POWER_UNDERGROUND
          : ROAD_TYPE_POWER_LINE;
    const widthRad = (ug ? 3.5 : uLine.kind === 'oxygen_pipe' ? 5 : 6) / R;
    for (let k = 0; k < uLine.points.length - 1; k++) {
      if (roadSegments.length >= maxUsable) break;
      roadSegments.push({
        a: normalizeDir3(uLine.points[k]),
        b: normalizeDir3(uLine.points[k + 1]),
        widthRad,
        roadType: rt,
      });
    }
  };
  for (const uLine of cell.surfaceUtilities ?? []) {
    pushUtilitySegs(uLine);
  }

  // 2. Optional live preview road or utility line stretching to cursor while drawing
  if (previewRoad && previewRoad.points.length >= 2) {
    const avail = maxUsable - roadSegments.length;
    if (avail > 0) {
      roadSegments.push(...surfaceRoadStrokeToSegments(previewRoad, R, avail));
    }
  }
  if (previewUtility && previewUtility.points.length >= 2) {
    pushUtilitySegs(previewUtility);
  }

  const interCityRoadCount = roadSegments.length;

  // 3. Single innermost perimeter polygon ring around city/dome/spaceport hubs (ZERO outer rings or spokes)
  for (let i = 0; i < sites.length; i++) {
    const site = sites[i];
    if (site.paintZone || site.isDomeShell || (site.landmarkType ?? 0) > 0) continue;
    const avail = maxUsable - roadSegments.length;
    if (avail <= 0) break;

    const c = normalizeDir3(site.dir);
    const ref: [number, number, number] = Math.abs(c[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const east = normalizeDir3(cross3(ref, c));
    const north = normalizeDir3(cross3(c, east));
    let ringR = site.hasSpaceport
      ? (site.spaceportRadius ?? 360 / R) * 1.06
      : site.isDomed
        ? Math.min(site.coreRadius * 0.96, 520 / R)
        : Math.max(site.coreRadius * 0.92, 220 / R);
    if (site.isDomeClipped) {
      const domeSite = sites.find((s) => s.isDomeShell && s.buildState !== 'blueprint' && Math.acos(Math.max(-1, Math.min(1, dot3(c, s.dir)))) <= s.coreRadius * 0.98);
      if (domeSite) {
        const distToDome = Math.acos(Math.max(-1, Math.min(1, dot3(c, domeSite.dir))));
        ringR = Math.min(ringR, Math.max(90 / R, (domeSite.coreRadius - distToDome) * 0.84));
      }
    }
    const sides = 6;
    const widthRad = 9 / R;
    const roadType = site.isDomed || isDomedWorld ? ROAD_TYPE_DOMED_CORRIDOR : ROAD_TYPE_ARTERIAL;
    const rot = (site.seed || 0) * Math.PI * 2;
    const ptAt = (ang: number): [number, number, number] => {
      const ca = Math.cos(ang) * ringR;
      const sa = Math.sin(ang) * ringR;
      return normalizeDir3([
        c[0] + east[0] * ca + north[0] * sa,
        c[1] + east[1] * ca + north[1] * sa,
        c[2] + east[2] * ca + north[2] * sa,
      ]);
    };

    const roadOffset = 1 + roadSegments.length;
    const kept: RoadSegment[] = [];
    for (let k = 0; k < sides && kept.length < avail; k++) {
      const a0 = rot + (k / sides) * Math.PI * 2;
      const a1 = rot + ((k + 1) / sides) * Math.PI * 2;
      kept.push({ a: ptAt(a0), b: ptAt(a1), widthRad, roadType });
    }
    roadSegments.push(...kept);
    site.roadOffset = roadOffset;
    site.roadCount = kept.length;
  }

  return { citySites: sites, roadSegments, interCityRoadCount };
}

/**
 * Snaps a road waypoint near/inside a downtown/dome/spaceport directly onto
 * its **outer hexagon ring road** segment (instead of the building center!).
 * Discrete non-ring landmarks (Seaport, Capital, University, etc.) still snap
 * to their pin center.
 */
export function snapRoadPointToHubRingOrPin(
  dir: readonly [number, number, number],
  sites: readonly CityPoint[],
  roadSegments: readonly RoadSegment[],
  pins: readonly SurfacePin[],
  pregenPins: readonly SurfacePin[],
  resolvedRadiusM: number,
  approachFromDir?: readonly [number, number, number] | null
): { dir: [number, number, number]; snappedLabel: string | null } {
  const R = Math.max(1000, resolvedRadiusM);
  const ringSnapPadRad = 320 / R;
  const nDir = normalizeDir3(dir);

  let bestRingPt: [number, number, number] | null = null;
  let bestRingLabel: string | null = null;
  let bestRingScore = Infinity;

  for (const site of sites) {
    if (site.paintZone || (site.landmarkType ?? 0) > 0) continue;
    const rOff = site.roadOffset ?? 0;
    const rCnt = site.roadCount ?? 0;
    if (rOff <= 0 || rCnt <= 0) continue;
    const startIdx = rOff - 1;
    const edges = roadSegments.slice(startIdx, startIdx + rCnt);
    if (edges.length === 0) continue;

    const c = normalizeDir3(site.dir);
    const ringR = Math.acos(Math.max(-1, Math.min(1, dot3(c, edges[0].a))));
    const dCenter = Math.acos(Math.max(-1, Math.min(1, dot3(nDir, c))));
    if (dCenter > ringR + ringSnapPadRad) continue;

    // If snapping deep inside downtown while drawing from an external point, bias toward the near edge
    let qDir: [number, number, number] = nDir;
    if (approachFromDir && dCenter < ringR * 0.35) {
      const aNorm = normalizeDir3(approachFromDir);
      const outVec: [number, number, number] = [aNorm[0] - c[0], aNorm[1] - c[1], aNorm[2] - c[2]];
      const outLen = Math.hypot(outVec[0], outVec[1], outVec[2]);
      if (outLen > 1e-6) {
        qDir = normalizeDir3([
          c[0] + (outVec[0] / outLen) * ringR,
          c[1] + (outVec[1] / outLen) * ringR,
          c[2] + (outVec[2] / outLen) * ringR,
        ]);
      }
    }

    let closestEdgeDist = Infinity;
    let closestEdgePt: [number, number, number] | null = null;
    for (const seg of edges) {
      const abx = seg.b[0] - seg.a[0];
      const aby = seg.b[1] - seg.a[1];
      const abz = seg.b[2] - seg.a[2];
      const ab2 = abx * abx + aby * aby + abz * abz;
      const t =
        ab2 < 1e-12
          ? 0
          : Math.max(
              0,
              Math.min(
                1,
                ((qDir[0] - seg.a[0]) * abx +
                  (qDir[1] - seg.a[1]) * aby +
                  (qDir[2] - seg.a[2]) * abz) /
                  ab2
              )
            );
      const cand = normalizeDir3([
        seg.a[0] + abx * t,
        seg.a[1] + aby * t,
        seg.a[2] + abz * t,
      ]);
      const d = Math.acos(Math.max(-1, Math.min(1, dot3(qDir, cand))));
      if (d < closestEdgeDist) {
        closestEdgeDist = d;
        closestEdgePt = cand;
      }
    }

    if (closestEdgePt && closestEdgeDist < bestRingScore) {
      bestRingScore = closestEdgeDist;
      bestRingPt = closestEdgePt;
      bestRingLabel = `${site.name ?? 'City'} Ring Road`;
    }
  }

  if (bestRingPt) {
    return { dir: bestRingPt, snappedLabel: bestRingLabel };
  }

  const snapMaxRad = 360 / R;
  let bestDir: [number, number, number] = nDir;
  let bestLabel: string | null = null;
  let bestDist = snapMaxRad;
  for (const p of [...pins, ...pregenPins]) {
    if (p.kind === 'downtown_seed' || p.kind === 'dome_core' || p.kind === 'spaceport') continue;
    const d = Math.acos(Math.max(-1, Math.min(1, dot3(nDir, p.localDir))));
    if (d <= bestDist) {
      bestDist = d;
      bestDir = p.localDir;
      bestLabel = p.label ?? SURFACE_PIN_CATALOG[p.kind].label;
    }
  }
  return { dir: bestDir, snappedLabel: bestLabel };
}
