/**
 * Zook Astro — Discrete City Rejection-Sampling Resolver & Biome Telemetry Override
 *
 * Step 3: Supports floating cities (`isFloating`) on water-rich worlds (`seaLevel >= 0.62`),
 * domed cities (`isDomed`) for non-breathable atmospheres or extreme local temperatures
 * (relaxing `isIce` strictly for domed flat-land outposts), suburban Spaceports, and Ocean Ports.
 */

import type { AlienPhenotypeId, ColonyDesignation } from '../../../data/empireData';
import type { RealisticPlanetBody } from '../../../data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type { SurfacePointTelemetry } from '../../../../components/stargen/surface/data/surfaceModelData';
import type { PlanetParams } from './planetParams';
import type { GpuPlanetPointSample, PlanetVisualPalette } from './planetParamsBuilder';
import { compressSurfaceRadiusM, elevationToSignedMeters } from './terrainFloatingOrigin';
import {
  AGRICULTURE_BIOME_COLOR,
  CITY_BIOME_DOWNTOWN,
  CITY_BIOME_NONE,
  DOWNTOWN_BIOME_COLOR,
  FLOATING_CLOUD_CITY_BIOME_COLOR,
  FLOATING_OCEAN_CITY_BIOME_COLOR,
  FLOATING_OCEAN_COVERAGE_THRESHOLD,
  FLOATING_OCEAN_DECK_ALT_M,
  MINE_BIOME_COLOR,
  SOLAR_ARRAY_BIOME_COLOR,
  SUBURBS_BIOME_COLOR,
  cityHash01,
  cityRadiiForSite,
  computeColonyPressurizedMode,
  computeEffectiveAgriIntensity,
  computeEffectiveSolarIntensity,
  computeTargetCityCount,
  evalAgriSuitabilityCpu,
  evalMineSuitabilityCpu,
  evalSolarSuitabilityCpu,
  generateRandomCityCandidateDirs,
  resolveColonyCityPlacementMode,
  resolveColonyEconomyProfile,
  resolveArchStyleId,
  sampleColonyCitySitesCpu,
  type CityPoint,
} from './planetCityField';
import {
  buildPlanetRoadNetworkGpu,
  type ColonyRoadNetwork,
} from './planetCityRoads';
import {
  distributeCityPopulations,
  generateCityName,
  generateSpaceportName,
} from './planetCityNames';
import {
  assignCityDistrictsGpu,
  buildTangentBasis,
  normalize3,
} from './planetCityDistricts';

export interface CityCandidateTaps {
  dir: [number, number, number];
  samples: readonly [
    GpuPlanetPointSample,
    GpuPlanetPointSample,
    GpuPlanetPointSample,
    GpuPlanetPointSample,
    GpuPlanetPointSample,
  ];
}

export type BatchQueryPointsFn = (
  dirs: ReadonlyArray<readonly [number, number, number]>,
  params: PlanetParams
) => Promise<GpuPlanetPointSample[] | null>;

function buildCityPoint(
  dir: readonly [number, number, number],
  siteIndex: number,
  seed: number,
  resolvedRadiusM: number,
  designation?: ColonyDesignation,
  isFloating = false,
  isDomed = false
): CityPoint {
  const { coreRadius, suburbRadius } = cityRadiiForSite(
    designation,
    siteIndex,
    seed,
    resolvedRadiusM,
    isDomed
  );
  const lat = +(Math.asin(Math.max(-1, Math.min(1, dir[1]))) * (180 / Math.PI)).toFixed(2);
  const lon = +(Math.atan2(dir[0], dir[2]) * (180 / Math.PI)).toFixed(2);
  const siteSeed = cityHash01(((seed >>> 0) ^ Math.imul(siteIndex + 1, 0x9e3779b1)) >>> 0);
  return {
    dir: [dir[0], dir[1], dir[2]],
    lat,
    lon,
    coreRadius,
    suburbRadius,
    radiusRad: suburbRadius,
    seed: siteSeed,
    isFloating,
    isDomed,
  };
}

function isNonOverlapping(
  dir: readonly [number, number, number],
  coreRadius: number,
  existing: readonly CityPoint[],
  padRad = 0.025
): boolean {
  for (const e of existing) {
    const dot = dir[0] * e.dir[0] + dir[1] * e.dir[1] + dir[2] * e.dir[2];
    const minCos = Math.cos(Math.min(Math.PI, coreRadius + e.coreRadius + padRad));
    if (dot > minCos) return false;
  }
  return true;
}

/**
 * Pure selector enforcing:
 *   - No gas giants (except floating-cloud), molten worlds, or global ocean-ice shells
 *   - Floating cities allowed on open unfrozen ocean when `seaLevel >= 0.62` (never sea ice)
 *   - Open-air land cities strictly flat, dry, and non-ice
 *   - Domed cities flag non-breathable atmospheres or extreme local heat/cold;
 *     `isIce` rejection is relaxed exclusively for rare domed flat-land outposts
 */
export function selectFlatNonIceCitySites(
  candidates: readonly CityCandidateTaps[],
  params: PlanetParams,
  palette: Pick<
    PlanetVisualPalette,
    'isNoSurface' | 'isMolten' | 'hasLiquid' | 'freezingPointK'
  > & { hasBiosphere?: boolean },
  resolvedRadiusM: number,
  targetCount: number,
  designation?: ColonyDesignation,
  epsRad = 0.0075,
  existingSites: readonly CityPoint[] = [],
  pressureBar = 1.0
): CityPoint[] {
  const mode = resolveColonyCityPlacementMode(params, palette);
  if (targetCount <= 0 || mode === 'none') {
    return [...existingSites];
  }

  const picked: CityPoint[] = [...existingSites];
  if (picked.length >= targetCount) return picked.slice(0, targetCount);

  if (mode === 'floating-cloud') {
    for (const cand of candidates) {
      if (picked.length >= targetCount) break;
      if (Math.abs(cand.dir[1]) > 0.76) continue;
      const { coreRadius } = cityRadiiForSite(designation, picked.length, params.planetSeed, resolvedRadiusM, true);
      if (!isNonOverlapping(cand.dir, coreRadius, picked, 0.03)) continue;
      picked.push(buildCityPoint(cand.dir, picked.length, params.planetSeed, resolvedRadiusM, designation, true, true));
    }
    return picked;
  }

  const hasBiosphere = palette.hasBiosphere ?? true;
  const domePal = {
    hasBiosphere,
    freezingPointK: palette.freezingPointK,
    isNoSurface: palette.isNoSurface,
  };
  const nonBreathable = !hasBiosphere || pressureBar < 0.25 || pressureBar > 8.0;
  const hasOcean = palette.hasLiquid && params.seaLevel > 0.001;
  const allowFloatingOcean =
    mode === 'floating-ocean' ||
    (palette.hasLiquid &&
      !palette.isNoSurface &&
      !palette.isMolten &&
      params.seaLevel >= FLOATING_OCEAN_COVERAGE_THRESHOLD);
  const hasFreeze = palette.freezingPointK > 1;
  const denom = Math.max(1e-3, 2 * epsRad * Math.max(1000, resolvedRadiusM));

  interface ValidCand {
    dir: [number, number, number];
    slope: number;
    isFloating: boolean;
    isDomed: boolean;
    candHash: number;
  }
  const validPrimary: ValidCand[] = [];
  const validGentleLand: ValidCand[] = [];
  const validDomedIce: ValidCand[] = [];

  for (let ci = 0; ci < candidates.length; ci++) {
    const cand = candidates[ci];
    const center = cand.samples[0];
    if (!center) continue;
    const isDomed = computeColonyPressurizedMode(domePal, pressureBar, center.temperatureK);
    const candHash = cityHash01(((params.planetSeed >>> 0) ^ Math.imul(ci + 17, 0x85ebca6b)) >>> 0);

    let allOcean = hasOcean;
    let allDry = true;
    let anyIce = false;
    let anyMissing = false;
    let maxAltNorm = 0;
    const heightsM: number[] = [];

    for (let t = 0; t < 5; t++) {
      const s = cand.samples[t];
      if (!s) {
        anyMissing = true;
        break;
      }
      if (hasFreeze && s.temperatureK <= palette.freezingPointK + 8.0) {
        anyIce = true;
      }
      const altNorm =
        params.seaLevel > 0.001
          ? Math.max(0, Math.min(1, (s.elevation - params.seaLevel) / Math.max(0.01, 1 - params.seaLevel)))
          : s.elevation;
      if (altNorm > maxAltNorm) maxAltNorm = altNorm;
      if (hasFreeze && altNorm > 0.45 && s.temperatureK < palette.freezingPointK + 18.0) {
        anyIce = true;
      }
      if (hasOcean) {
        if (s.elevation > params.seaLevel - 0.004) allOcean = false;
        if (s.elevation <= params.seaLevel + 0.015) allDry = false;
      }
      heightsM.push(
        elevationToSignedMeters(
          s.elevation,
          params.seaLevel,
          palette.hasLiquid,
          palette.isNoSurface,
          params.maxElevationMeters
        )
      );
    }
    if (anyMissing || heightsM.length < 5) continue;

    // Open unfrozen ocean floating city candidate (always rejects sea ice)
    if (mode === 'floating-ocean' || (allowFloatingOcean && allOcean)) {
      if (!anyIce) {
        validPrimary.push({ dir: cand.dir, slope: 0, isFloating: true, isDomed, candHash });
      }
      continue;
    }

    if (!allDry || maxAltNorm > 0.46) continue;
    const macroSlope =
      Math.hypot(Math.abs(heightsM[1] - heightsM[2]), Math.abs(heightsM[3] - heightsM[4])) / denom;
    if (macroSlope > 0.095) continue;

    if (!anyIce) {
      if (macroSlope <= 0.055) {
        validPrimary.push({ dir: cand.dir, slope: macroSlope, isFloating: false, isDomed, candHash });
      } else {
        validGentleLand.push({ dir: cand.dir, slope: macroSlope, isFloating: false, isDomed, candHash });
      }
    } else if (isDomed) {
      // Relax isIce EXCLUSIVELY for domed flat-land outposts
      validDomedIce.push({ dir: cand.dir, slope: macroSlope, isFloating: false, isDomed: true, candHash });
    }
  }

  const pushFromList = (list: readonly ValidCand[], limitCount: number, maxHash = 1.0) => {
    let added = 0;
    for (const v of list) {
      if (picked.length >= targetCount || added >= limitCount) break;
      if (v.candHash > maxHash) continue;
      const { coreRadius } = cityRadiiForSite(designation, picked.length, params.planetSeed, resolvedRadiusM, v.isDomed);
      if (!isNonOverlapping(v.dir, coreRadius, picked, 0.025)) continue;
      picked.push(
        buildCityPoint(v.dir, picked.length, params.planetSeed, resolvedRadiusM, designation, v.isFloating, v.isDomed)
      );
      added++;
    }
  };

  pushFromList(validPrimary, targetCount);
  if (picked.length < targetCount) pushFromList(validGentleLand, targetCount);

  if (picked.length < targetCount && validDomedIce.length > 0) {
    const profile = resolveColonyEconomyProfile(designation);
    const domeBias = profile.domedSpawnBias;
    if (picked.length === 0) {
      const cap = nonBreathable ? targetCount : Math.max(2, Math.ceil(targetCount * Math.max(0.35, domeBias)));
      pushFromList(validDomedIce, Math.min(targetCount, cap));
    } else {
      const highDomeBias = domeBias >= 0.5;
      const iceCap = nonBreathable
        ? Math.max(1, Math.floor(targetCount * Math.max(0.25, domeBias)))
        : highDomeBias
          ? Math.max(1, Math.ceil(targetCount * domeBias * 0.65))
          : Math.floor(targetCount / 6);
      const maxHash = nonBreathable
        ? Math.max(0.28, domeBias)
        : highDomeBias
          ? Math.min(0.98, domeBias)
          : 0.14;
      if (iceCap > 0) {
        pushFromList(validDomedIce, iceCap, maxHash);
      }
    }
  }
  return picked;
}

const resolvedCityCache = new Map<string, CityPoint[]>();
const MAX_CITY_CACHE_ENTRIES = 64;
const BATCH_SIZE = 240;
const MAX_REJECTION_BATCHES = 3;

export async function resolveColonyCitySitesGpu(
  params: PlanetParams,
  palette: PlanetVisualPalette,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  colonyDesignation: ColonyDesignation | undefined,
  colonyPopulation: number | undefined,
  batchQueryFn: BatchQueryPointsFn
): Promise<CityPoint[]> {
  const mode = resolveColonyCityPlacementMode(params, palette);
  if (!colonyDesignation || mode === 'none') return [];

  const targetCount = computeTargetCityCount(colonyPopulation, colonyDesignation, params.planetSeed);
  if (targetCount <= 0) return [];

  const rawRadiusM = moon
    ? Math.max(150_000, (moon.radiusKm || 1737) * 1000)
    : Math.max(1_000_000, (planet.radiusEarth || 1.0) * 6_371_000);
  const resolvedRadiusM = compressSurfaceRadiusM(rawRadiusM);
  const pressureBar = (moon ? moon.pressureBar : planet.pressureBar) ?? 1.0;
  const key = `${params.planetSeed}|${mode}|${colonyDesignation}|${targetCount}|${colonyPopulation ?? 0}|${Math.round(pressureBar * 100)}|${Math.round(resolvedRadiusM)}`;
  const cached = resolvedCityCache.get(key);
  if (cached) return cached;

  const epsRad = 0.0075;
  let sites: CityPoint[] = [];

  if (mode === 'floating-cloud') {
    const dummyTap: GpuPlanetPointSample = {
      elevation: 0.5,
      temperatureK: params.eqTemp,
      moisture: 0,
      cloudDensity: 0.5,
    };
    const dirs = generateRandomCityCandidateDirs(params.planetSeed, BATCH_SIZE, 0);
    const packed: CityCandidateTaps[] = dirs.map((dir) => ({
      dir,
      samples: [dummyTap, dummyTap, dummyTap, dummyTap, dummyTap],
    }));
    sites = selectFlatNonIceCitySites(
      packed,
      params,
      palette,
      resolvedRadiusM,
      targetCount,
      colonyDesignation,
      epsRad,
      [],
      pressureBar
    );
  } else {
    for (let batch = 0; batch < MAX_REJECTION_BATCHES && sites.length < targetCount; batch++) {
      const candidateDirs = generateRandomCityCandidateDirs(params.planetSeed, BATCH_SIZE, batch);
      const allDirs: [number, number, number][] = [];
      for (const d of candidateDirs) {
        const { east, north } = buildTangentBasis(d);
        allDirs.push(
          d,
          normalize3(d[0] + east[0] * epsRad, d[1] + east[1] * epsRad, d[2] + east[2] * epsRad),
          normalize3(d[0] - east[0] * epsRad, d[1] - east[1] * epsRad, d[2] - east[2] * epsRad),
          normalize3(d[0] + north[0] * epsRad, d[1] + north[1] * epsRad, d[2] + north[2] * epsRad),
          normalize3(d[0] - north[0] * epsRad, d[1] - north[1] * epsRad, d[2] - north[2] * epsRad)
        );
      }

      const samples = await batchQueryFn(allDirs, params);
      if (!samples || samples.length < allDirs.length) break;

      const packed: CityCandidateTaps[] = candidateDirs.map((dir, i) => {
        const b = i * 5;
        return {
          dir,
          samples: [samples[b], samples[b + 1], samples[b + 2], samples[b + 3], samples[b + 4]],
        };
      });

      sites = selectFlatNonIceCitySites(
        packed,
        params,
        palette,
        resolvedRadiusM,
        targetCount,
        colonyDesignation,
        epsRad,
        sites,
        pressureBar
      );
    }
  }

  sites = await assignCityDistrictsGpu(
    sites,
    params,
    palette,
    resolvedRadiusM,
    colonyPopulation,
    colonyDesignation,
    batchQueryFn
  );

  if (resolvedCityCache.size >= MAX_CITY_CACHE_ENTRIES) {
    const firstKey = resolvedCityCache.keys().next().value;
    if (firstKey !== undefined) resolvedCityCache.delete(firstKey);
  }
  resolvedCityCache.set(key, sites);
  return sites;
}

const resolvedSettlementCache = new Map<string, ColonyRoadNetwork>();

export async function resolveColonySettlementGpu(
  params: PlanetParams,
  palette: PlanetVisualPalette,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  colonyDesignation: ColonyDesignation | undefined,
  colonyPopulation: number | undefined,
  batchQueryFn: BatchQueryPointsFn,
  opts?: {
    phenotypeId?: AlienPhenotypeId;
    isHivemind?: boolean;
    empireSeed?: number;
  }
): Promise<ColonyRoadNetwork> {
  const mode = resolveColonyCityPlacementMode(params, palette);
  if (!colonyDesignation || mode === 'none') {
    return { sites: [], roads: [], interCityCount: 0 };
  }
  const archStyleId = resolveArchStyleId(
    opts?.phenotypeId,
    Boolean(opts?.isHivemind),
    opts?.empireSeed ?? params.planetSeed
  );
  const targetCount = computeTargetCityCount(colonyPopulation, colonyDesignation, params.planetSeed);
  const rawRadiusM = moon
    ? Math.max(150_000, (moon.radiusKm || 1737) * 1000)
    : Math.max(1_000_000, (planet.radiusEarth || 1.0) * 6_371_000);
  const resolvedRadiusM = compressSurfaceRadiusM(rawRadiusM);
  const pressureBar = (moon ? moon.pressureBar : planet.pressureBar) ?? 1.0;
  const key = `${params.planetSeed}|${mode}|${colonyDesignation}|${targetCount}|${colonyPopulation ?? 0}|${archStyleId}|${Math.round(pressureBar * 100)}|${Math.round(resolvedRadiusM)}`;
  const cached = resolvedSettlementCache.get(key);
  if (cached) return cached;

  const baseSites = await resolveColonyCitySitesGpu(
    params,
    palette,
    planet,
    moon,
    colonyDesignation,
    colonyPopulation,
    batchQueryFn
  );
  const net = await buildPlanetRoadNetworkGpu(
    baseSites,
    params,
    palette,
    resolvedRadiusM,
    archStyleId,
    batchQueryFn
  );
  const pops = distributeCityPopulations(net.sites, colonyPopulation, colonyDesignation, params.planetSeed);
  const usedNames = new Set<string>();
  const namedSites: CityPoint[] = net.sites.map((site, idx) => {
    const name = generateCityName(params.planetSeed, idx, {
      isFloating: site.isFloating,
      isDomed: site.isDomed,
      hasOceanPort: site.hasOceanPort,
      archStyleId,
      usedNames,
    });
    return {
      ...site,
      name,
      spaceportName: site.hasSpaceport ? generateSpaceportName(name, params.planetSeed, idx) : undefined,
      population: pops[idx] ?? 0,
    };
  });
  const enrichedNet: ColonyRoadNetwork = { ...net, sites: namedSites };

  if (resolvedSettlementCache.size >= MAX_CITY_CACHE_ENTRIES) {
    const firstKey = resolvedSettlementCache.keys().next().value;
    if (firstKey !== undefined) resolvedSettlementCache.delete(firstKey);
  }
  resolvedSettlementCache.set(key, enrichedNet);
  return enrichedNet;
}

/**
 * Overrides telemetry biome adhering strictly to:
 * `Spaceport & OceanPort > Downtown > Suburbs > Rural Agriculture > Natural`.
 */
export function applyCityBiomeToTelemetry(
  telemetry: SurfacePointTelemetry,
  dir3D: readonly [number, number, number],
  raw: GpuPlanetPointSample | null | undefined,
  params: PlanetParams,
  palette: Pick<PlanetVisualPalette, 'isNoSurface' | 'isMolten' | 'hasLiquid' | 'freezingPointK'>,
  sites: readonly CityPoint[] | undefined,
  colonyDesignation?: ColonyDesignation,
  slope?: number,
  colonyPopulation?: number,
  colonyPhenotypeId?: AlienPhenotypeId
): SurfacePointTelemetry {
  if (!colonyDesignation) return telemetry;
  const mode = resolveColonyCityPlacementMode(params, palette);
  if (mode === 'none') return telemetry;
  if (mode !== 'floating-cloud' && !raw) return telemetry;

  const isIcePoint =
    mode !== 'floating-cloud' &&
    palette.freezingPointK > 1 &&
    raw!.temperatureK <= palette.freezingPointK + 8.0;

  const smp =
    sites && sites.length > 0
      ? sampleColonyCitySitesCpu(dir3D, sites, params.planetSeed)
      : null;

  let nearestSite: CityPoint | null = null;
  if (sites && sites.length > 0) {
    let bestDot = -2;
    for (let i = 0; i < sites.length; i++) {
      const d = sites[i].dir;
      const dot = dir3D[0] * d[0] + dir3D[1] * d[1] + dir3D[2] * d[2];
      if (dot > bestDot) {
        bestDot = dot;
        nearestSite = sites[i];
      }
    }
  }
  const cityLabel = nearestSite?.name;
  const spLabel = nearestSite?.spaceportName;

  if (smp && smp.biomeId !== CITY_BIOME_NONE) {
    const deckElevM = Math.max(telemetry.elevationMeters, Math.round(FLOATING_OCEAN_DECK_ALT_M));
    const isDowntown = smp.biomeId === CITY_BIOME_DOWNTOWN;
    const portSuffix =
      smp.spaceportMask > 0.35
        ? spLabel ? `${spLabel} · Spaceport` : 'Orbital Spaceport Complex'
        : smp.oceanPortMask > 0.35 && !isIcePoint
          ? cityLabel ? `${cityLabel} · Harbor Quay` : 'Maritime Harbor Quay'
          : null;
    if (mode === 'floating-cloud') {
      return {
        ...telemetry,
        isOcean: false,
        biome: isDowntown ? 'Cloud Downtown' : 'Cloud Suburbs',
        biomeColor: isDowntown ? FLOATING_CLOUD_CITY_BIOME_COLOR : SUBURBS_BIOME_COLOR,
        featureName: portSuffix ?? (cityLabel ? `${cityLabel} · ${isDowntown ? 'Aerostat Core' : 'Float Ring'}` : isDowntown ? 'Aerostat Core Hub' : 'Outer Float Ring'),
      };
    }
    if (smp.isFloating && !isIcePoint) {
      return {
        ...telemetry,
        isOcean: false,
        elevationMeters: deckElevM,
        elevationKm: +(deckElevM / 1000).toFixed(2),
        biome: smp.isDomed
          ? isDowntown
            ? 'Domed Floating Downtown'
            : 'Domed Floating Suburbs'
          : isDowntown
            ? 'Floating Downtown'
            : 'Floating Suburbs',
        biomeColor: isDowntown ? FLOATING_OCEAN_CITY_BIOME_COLOR : SUBURBS_BIOME_COLOR,
        featureName: portSuffix ?? (cityLabel ? `${cityLabel} · ${isDowntown ? 'Pelagic Core' : 'Buoyant Ring'}` : isDowntown ? 'Pelagic Core Hub' : 'Outer Buoyant Ring'),
      };
    }
    if (
      !smp.isFloating &&
      !telemetry.isOcean &&
      !(palette.hasLiquid && params.seaLevel > 0.001 && raw!.elevation <= params.seaLevel + 0.004) &&
      (slope === undefined || slope < 0.14) &&
      (!isIcePoint || smp.isDomed)
    ) {
      return {
        ...telemetry,
        biome: smp.isDomed
          ? isDowntown
            ? 'Domed Downtown'
            : 'Domed Suburbs'
          : isDowntown
            ? 'Downtown'
            : 'Suburbs',
        biomeColor: isDowntown ? DOWNTOWN_BIOME_COLOR : SUBURBS_BIOME_COLOR,
        featureName:
          portSuffix ??
          (cityLabel
            ? `${cityLabel} · ${isDowntown ? (smp.isDomed ? 'Pressurized Core' : 'Urban Core') : 'Suburbs'}`
            : smp.isDomed
              ? isDowntown
                ? 'Pressurized Urban Core'
                : 'Pressurized Outskirts'
              : isDowntown
                ? 'Dense Urban Core'
                : 'Suburban Sprawl'),
      };
    }
    if (portSuffix) {
      return { ...telemetry, featureName: portSuffix };
    }
  } else if (smp && (smp.spaceportMask > 0.35 || smp.oceanPortMask > 0.35)) {
    // Spaceports and Ocean Ports are buildings/harbors, not painted biomes — preserve natural biome!
    if (smp.spaceportMask > 0.35) {
      return { ...telemetry, featureName: spLabel ? `${spLabel} · Spaceport` : 'Orbital Spaceport Complex' };
    }
    if (smp.oceanPortMask > 0.35 && mode !== 'floating-cloud' && !isIcePoint) {
      return { ...telemetry, featureName: cityLabel ? `${cityLabel} · Harbor Quay` : 'Maritime Harbor Quay' };
    }
  }

  // Rural Extraction / Mine (ignores temp/moisture/ice) & Rural Agriculture (flat non-ice land)
  if (
    mode === 'land' &&
    raw &&
    !telemetry.isOcean &&
    !(palette.hasLiquid && params.seaLevel > 0.001 && raw.elevation <= params.seaLevel + 0.004)
  ) {
    const altNorm =
      params.seaLevel > 0.001
        ? Math.max(0, Math.min(1, (raw.elevation - params.seaLevel) / Math.max(0.01, 1 - params.seaLevel)))
        : raw.elevation;
    const profile = resolveColonyEconomyProfile(colonyDesignation, colonyPhenotypeId);
    const effSlope = slope ?? 0.04;
    const mineScore =
      effSlope < 0.30
        ? evalMineSuitabilityCpu(dir3D, altNorm, effSlope, profile.mineDensity, params.planetSeed)
        : 0;
    const solarIntensity = computeEffectiveSolarIntensity(
      colonyPopulation,
      colonyDesignation,
      colonyPhenotypeId
    );
    const solarScore =
      !isIcePoint && altNorm <= 0.48 && (slope === undefined || slope < 0.14) && solarIntensity > 0.01
        ? evalSolarSuitabilityCpu(
            dir3D,
            raw.temperatureK,
            palette.freezingPointK,
            raw.moisture,
            solarIntensity,
            params.planetSeed
          )
        : 0;
    const agriIntensity = computeEffectiveAgriIntensity(
      colonyPopulation,
      colonyDesignation,
      colonyPhenotypeId
    );
    const agriScore =
      !isIcePoint && altNorm <= 0.48 && (slope === undefined || slope < 0.14) && agriIntensity > 0.01
        ? evalAgriSuitabilityCpu(
            dir3D,
            raw.temperatureK,
            palette.freezingPointK,
            raw.moisture,
            agriIntensity,
            params.planetSeed
          )
        : 0;

    if (solarScore > 0.36 && solarScore >= mineScore) {
      return {
        ...telemetry,
        biome: 'Solar Array',
        biomeColor: SOLAR_ARRAY_BIOME_COLOR,
        featureName: 'Photovoltaic & Heliostat Complex',
      };
    }
    if (
      mineScore > 0.36 &&
      (mineScore >= agriScore || isIcePoint || (slope !== undefined && slope >= 0.14))
    ) {
      return {
        ...telemetry,
        biome: 'Rural Extraction / Mine',
        biomeColor: MINE_BIOME_COLOR,
        featureName: 'Open-Pit Extraction Complex',
      };
    }
    if (agriScore > 0.36) {
      return {
        ...telemetry,
        biome: 'Rural Agriculture',
        biomeColor: AGRICULTURE_BIOME_COLOR,
        featureName: 'Cultivated Farmland',
      };
    }
  }
  return telemetry;
}
