/**
 * Point telemetry sampler at arbitrary (lat, lon) coordinates on the 360x180 surface grid.
 */

import type { RealisticPlanetBody } from '../../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import {
  BIOMES,
  isLavaOceanBiomeId,
  isWaterOceanBiomeId,
  type PlanetarySurfaceModel,
  type SurfacePointTelemetry,
} from '../data/surfaceModelData';
import {
  resolveGasGiantStormColors,
  resolveSolidBiomeColorHex,
} from './surfaceMapLayerColors';
import { lerpRgbTuple, rgbToHex } from './surfaceMathUtils';

/**
 * Samples exact telemetry at a given latitude (-90 to +90) and longitude (-180 to +180).
 */
export function sampleSurfacePoint(
  model: PlanetarySurfaceModel,
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  lat: number,
  lon: number
): SurfacePointTelemetry {
  const activeBody = moon || planet;
  const clampedLat = Math.max(-90, Math.min(90, lat));
  const normalizedLon = ((((lon + 180) % 360) + 360) % 360) - 180;

  const y = Math.floor(Math.max(0, Math.min(179, 90 - clampedLat)));
  const x = Math.floor(Math.max(0, Math.min(359, normalizedLon + 180)));
  const idx = y * 360 + x;

  const hNorm = model.hypsometry[idx];
  const volcVal = model.volcanoGrid[idx];
  const biomeId = model.biomeGrid[idx];
  const isOcean = !model.isNoSurface && isWaterOceanBiomeId(biomeId);
  const isLavaOcean = !model.isNoSurface && isLavaOceanBiomeId(biomeId);
  const isIceCell = biomeId === 8 || biomeId === 13 || biomeId === 18 || biomeId === 21;
  const isFrozenSea =
    !model.isNoSurface &&
    !model.isIcyWorld &&
    model.hasLiquid &&
    !isOcean &&
    !isLavaOcean &&
    (isIceCell || biomeId === 14) &&
    hNorm <= model.seaLevelNormalized &&
    volcVal < 0.35;
  const isBoiledSeaBasin =
    !model.isNoSurface &&
    !model.isIcyWorld &&
    model.hasLiquid &&
    !isOcean &&
    !isLavaOcean &&
    !isFrozenSea &&
    biomeId === 10 &&
    hNorm <= model.seaLevelNormalized &&
    volcVal < 0.35;

  let elevationKm = 0;
  if (!model.isNoSurface) {
    if (isOcean || isLavaOcean || isBoiledSeaBasin) {
      const depthRatio =
        hNorm < model.seaLevelNormalized
          ? Math.max(0.02, (model.seaLevelNormalized - hNorm) / Math.max(0.001, model.seaLevelNormalized))
          : biomeId === 1 || biomeId === 25
          ? 0.25
          : biomeId === 0 || biomeId === 24
          ? 0.55
          : 0.08;
      elevationKm = +(depthRatio * model.minElevationKm).toFixed(2);
    } else if (isFrozenSea) {
      elevationKm = 0.01;
    } else {
      const altRatio = Math.max(
        0.01,
        (hNorm - model.seaLevelNormalized) / Math.max(0.001, 1 - model.seaLevelNormalized)
      );
      elevationKm = +(altRatio * model.maxElevationKm).toFixed(2);
    }
  }

  const T_K = Math.round(model.temperatureGrid[idx]);
  const T_C = Math.round(T_K - 273.15);
  const biomeDef = BIOMES.find((b) => b.id === biomeId) || BIOMES[4];

  let biomeName = biomeDef.name;
  let biomeColor = resolveSolidBiomeColorHex(biomeId, model.floraPalette, model.compositionPalette);

  if (model.isNoSurface) {
    const stormInt = model.fractureGrid[idx];
    const stormCode = model.craterGrid[idx];
    const cVal = model.cloudGrid[idx];
    const sc = resolveGasGiantStormColors(
      model.atmospherePalette,
      model.isSupercritical,
      model.isIceGiant
    );
    if (stormInt > 0.26 && stormCode >= 0.7) {
      biomeName = sc.greatOvalName;
      biomeColor = rgbToHex(sc.coreRgb);
    } else if (stormInt > 0.22 && stormCode >= 0.5) {
      biomeName = 'Turbulent Storm Collar & Wake Eddies';
      biomeColor = rgbToHex(sc.collarRgb);
    } else if (stormInt > 0.22 && stormCode >= 0.3) {
      biomeName = 'Convective Supercell & Lightning Plume';
      biomeColor = rgbToHex(sc.supercellRgb);
    } else if (stormInt > 0.22 && stormCode >= 0.15) {
      biomeName = 'Circumpolar Cyclonic Vortex';
      biomeColor = rgbToHex(sc.polarRgb);
    } else {
      biomeName = model.atmospherePalette.classLabel;
      biomeColor = rgbToHex(
        lerpRgbTuple(model.atmospherePalette.bandDarkRgb, model.atmospherePalette.bandLightRgb, cVal)
      );
    }
  } else if (volcVal > 1.1) {
    biomeName = 'Active Volcanic Lava Caldera';
    biomeColor = '#fbbf24';
  } else if (volcVal > 0.38) {
    biomeName = 'Volcanic Shield Cone';
    biomeColor = '#4a2518';
  } else if (isLavaOcean) {
    const pal = model.seaPalette;
    const usePal = pal.solventKey === 'Silicate Magma';
    if (biomeId === 24) {
      biomeName = 'Abyssal Magma Trench';
      biomeColor = usePal ? rgbToHex(pal.trenchRgb) : '#7a1204';
    } else if (biomeId === 25) {
      biomeName = 'Deep Magma Ocean';
      biomeColor = usePal ? rgbToHex(pal.deepRgb) : '#c82d08';
    } else {
      biomeName = 'Shallow Magma Sea';
      biomeColor = usePal ? rgbToHex(pal.shallowRgb) : '#f56a12';
    }
  } else if (isOcean) {
    const pal = model.seaPalette;
    const fp = model.floraPalette;
    const isAmmoniaLife = pal.solventKey === 'NH3-H2O' && fp.hasAnyLife;
    const isElevatedMeltPond = model.isIcyWorld && hNorm >= model.seaLevelNormalized;
    const solventLabel =
      pal.solventKey === 'H2O' || pal.solventKey === 'H2O + CO2'
        ? 'Water'
        : pal.solventKey === 'NH3-H2O'
        ? 'Ammonia'
        : pal.solventKey === 'CH4-C2H6'
        ? 'Hydrocarbon'
        : pal.solventKey;
    if (biomeId === 23 && fp.hasAnyLife) {
      biomeName = isAmmoniaLife ? 'Ammoniated Algal Sea' : 'Algal Sea';
      biomeColor = rgbToHex([
        Math.round(pal.shallowRgb[0] * 0.42 + fp.lowRgb[0] * 0.58),
        Math.round(pal.shallowRgb[1] * 0.42 + fp.lowRgb[1] * 0.58),
        Math.round(pal.shallowRgb[2] * 0.42 + fp.lowRgb[2] * 0.58),
      ]);
    } else if (isElevatedMeltPond && (pal.solventKey === 'H2O' || pal.solventKey === 'H2O + CO2')) {
      biomeName = biomeId === 1 ? 'Deep Meltwater Lake' : 'Surface Meltwater Patch';
      biomeColor = rgbToHex(biomeId === 1 ? pal.deepRgb : pal.shallowRgb);
    } else if (biomeId === 0) {
      biomeName = `Abyssal ${solventLabel} Trench`;
      biomeColor = rgbToHex(pal.trenchRgb);
    } else if (biomeId === 1) {
      biomeName = `Deep ${solventLabel} Ocean`;
      biomeColor = rgbToHex(pal.deepRgb);
    } else {
      biomeName = `Shallow ${solventLabel} Sea`;
      biomeColor = rgbToHex(pal.shallowRgb);
    }
  } else if (isBoiledSeaBasin) {
    biomeName = 'Desiccated Evaporite Desert Basin';
  } else if (biomeId === 15) {
    biomeName =
      model.fractureGrid[idx] > 0.22
        ? 'Active Magma Rift & Lava Surface'
        : 'Molten Silicate Magma Surface';
    biomeColor = '#ffa21a';
  } else if (
    biomeId === 14 &&
    isFrozenSea &&
    (model.isMoltenWorld || model.seaPalette.solventKey === 'Silicate Magma')
  ) {
    biomeName = 'Solidified Magma Sea';
  } else if (biomeId === 8 || biomeId === 13) {
    const isTholinIce =
      model.seaPalette.solventKey === 'NH3-H2O' ||
      model.seaPalette.solventKey === 'CH4-C2H6' ||
      model.compositionPalette.compositionLabel.includes('Tholin');
    const isEquatorialIceBelt = model.isInvertedInsolation && Math.abs(clampedLat) < 40;
    if (isFrozenSea) {
      biomeName = isEquatorialIceBelt
        ? isTholinIce
          ? 'Equatorial Tholin Sea Ice Belt'
          : 'Equatorial Sea Ice Belt'
        : isTholinIce
        ? 'Tholin-Coated Sea Ice'
        : 'Frozen Sea Ice';
    } else if (model.hasLiquid && !model.isIcyWorld) {
      biomeName =
        biomeId === 13
          ? isTholinIce
            ? 'Tholin-Coated Glacial Peaks'
            : 'Alpine Glacial Peaks'
          : isEquatorialIceBelt
          ? isTholinIce
            ? 'Equatorial Tholin Ice Belt'
            : 'Equatorial Glacial Ice Belt'
          : isTholinIce
          ? 'Tholin-Coated Ice Sheet'
          : 'Glacial Ice Sheet';
    } else if (biomeId === 8 && isEquatorialIceBelt) {
      biomeName = isTholinIce ? 'Equatorial Tholin Ice Belt' : 'Equatorial Glacial Ice Belt';
    } else {
      biomeName = biomeDef.name;
    }
  } else if (biomeId >= 3 && biomeId <= 6) {
    const fp = model.floraPalette;
    const isAmmoniaLife = model.seaPalette.solventKey === 'NH3-H2O' && fp.hasAnyLife;
    const isUnicellular = model.isUnicellularOnly;
    if (fp.hasAnyLife) {
      if (biomeId === 3) {
        biomeName = isUnicellular
          ? isAmmoniaLife
            ? 'Cryo-Ammonia Coastal Algal Mat Basin'
            : 'Coastal Algal Mat Basin'
          : isAmmoniaLife
          ? 'Cryo-Ammonia Coastal Marsh'
          : 'Coastal Marsh & Mangrove Forest';
        biomeColor = fp.marshHex;
      } else if (biomeId === 4) {
        biomeName = isUnicellular
          ? isAmmoniaLife
            ? 'Cryo-Ammonia Microbial Soil Crust'
            : 'Microbial Soil Crust / Algal Steppe'
          : isAmmoniaLife
          ? 'Cryo-Ammonia Grassland'
          : 'Grassland';
        biomeColor = fp.plainsHex;
      } else if (biomeId === 5) {
        biomeName = isUnicellular
          ? isAmmoniaLife
            ? 'Cryo-Ammonia Algal Plains'
            : 'Algal Plains'
          : isAmmoniaLife
          ? 'Cryo-Ammonia Forest'
          : 'Forest';
        biomeColor = fp.woodlandHex;
      } else {
        const isEqCool = model.isInvertedInsolation && Math.abs(clampedLat) < 40;
        biomeName = isUnicellular
          ? isAmmoniaLife
            ? isEqCool
              ? 'Cryo-Ammonia Equatorial Cool Algal Plains'
              : 'Cryo-Ammonia Sub-Polar Algal Plains'
            : isEqCool
            ? 'Equatorial Cool Algal Plains'
            : 'Sub-Polar Algal Plains'
          : isAmmoniaLife
          ? 'Cryo-Ammonia Boreal Forest'
          : 'Boreal Forest';
        biomeColor = fp.taigaHex;
      }
    } else {
      biomeName = biomeDef.name;
    }
  } else if ((model.isIcyWorld || isFrozenSea) && isIceCell && model.fractureGrid[idx] > 0.28) {
    const isTholinIce =
      model.seaPalette.solventKey === 'NH3-H2O' ||
      model.seaPalette.solventKey === 'CH4-C2H6' ||
      model.compositionPalette.compositionLabel.includes('Tholin');
    biomeName = isTholinIce ? 'Tholin-Stained Cryotectonic Fissure' : 'Cryotectonic Ice Fissure';
    biomeColor = isTholinIce ? '#6e3219' : '#3b7ea1';
  } else if (model.isIcyWorld && !isIceCell) {
    biomeName = `Exposed Silicate Bedrock — ${biomeDef.name}`;
  } else if (model.craterGrid[idx] > 0.35) {
    biomeName = `${biomeDef.name} (Impact Crater)`;
  } else {
    biomeName = biomeDef.name;
  }

  const P0 = model.isNoSurface ? 100 : activeBody.pressureBar ?? 0;
  const scaleHeightKm = Math.max(2, (8.314 * T_K) / (0.029 * activeBody.gravityG * 9.81 * 1000));
  const pressureBar = +(P0 * Math.exp(-Math.max(0, elevationKm / 2.5) / scaleHeightKm)).toFixed(3);

  const hemisphere = clampedLat >= 0 ? 'Northern' : 'Southern';
  const prefix = model.isNoSurface
    ? model.fractureGrid[idx] > 0.26 && model.craterGrid[idx] >= 0.7
      ? 'Anticyclonic Oval'
      : model.fractureGrid[idx] > 0.22 && model.craterGrid[idx] >= 0.3
      ? 'Supercell Vortex'
      : model.fractureGrid[idx] > 0.22
      ? 'Polar Vortex'
      : 'Zonal Band'
    : volcVal > 0.38
    ? 'Tholus / Mons'
    : isOcean
    ? 'Mare'
    : model.fractureGrid[idx] > 0.25
    ? model.isMoltenWorld
      ? 'Rima'
      : 'Linea'
    : model.craterGrid[idx] > 0.35
    ? 'Crater'
    : elevationKm > 7.5
    ? 'Mons'
    : elevationKm > 2.5
    ? 'Planum'
    : 'Vallis';
  const featureName = `${prefix} ${hemisphere} (Lat ${Math.round(clampedLat)}°, Lon ${Math.round(
    normalizedLon
  )}°)`;

  return {
    lat: clampedLat,
    lon: normalizedLon,
    elevationMeters: Math.round(elevationKm * 1000),
    elevationKm,
    isOcean,
    temperatureK: T_K,
    temperatureC: T_C,
    pressureBar,
    biome: biomeName,
    biomeColor,
    featureName,
  };
}
