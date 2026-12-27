/**
 * Zook Astro — Pure Uniform Packing Helpers for SDF Terrain, Sky Dome & Settlements
 *
 * Extracted from `TerrainViewportCanvas.tsx` to keep both files under 500 lines.
 * Zero GPU or React dependencies.
 *
 * Extended `TerrainUniforms` byte layout (512 bytes = 128 × 4 bytes):
 *   0..63    vpMat (mat4x4<f32>)
 *   64..127  planetParams (16 × u32)
 *   128..143 anchorDir.xyz, resolvedRadiusM
 *   144..159 east.xyz, localRefAltM
 *   160..175 north.xyz, lodDistanceScale
 *   176..191 camHeightM, localSkyOpacity, localPressureBar, timeSec
 *   192..207 sunLocal.xyz, freezingPointK
 *   208..223 hasBiosphere, hasLiquid, isMolten, isNoSurface
 *   224..239 oceanDeepHex
 *   240..255 oceanShallowHex
 *   256..271 landLowHex
 *   272..287 landHighHex
 *   288..303 floraHex
 *   304..319 iceHex
 *   320..335 atmoHex
 *   336..351 starColorHex
 *   352..367 skyHorizonHex
 *   368..383 extra: (fogMaxDistM, displayLayer, nearM, cloudCoverage)
 *   384..399 anchorCell: (.xyz = cell i32, .w = packTerrainGraphicsFlags(gfx))
 *   400..415 anchorFrac: (.xyz = frac, .w = propDensity)
 *   416..431 tileRelCam: (.xyz = tileRelCam, .w = ruralSigned)
 *   432..447 (colonyIntensity, colonyType, pressurizedMode, packedCityCount)
 *   448..463 (colonyColorHex.rgb, floatingModeF)
 *   464..479 (archStyleId, techLevel, mineDensity, industrialCityBias)
 *   480..495 sdfParams: (maxSdfSteps, volumetricCaveDistM, pixelConeAngle, camAltExactM)
 *   496..511 camForwardMeta: (.xyz = lookDirLocal, .w = cloudsQualityInt)
 */

import type { PlanetaryNebulaData } from '../../../../core/data/starSystemData';
import type { AlienPhenotypeId, ColonyDesignation } from '../../../data/empireData';
import { getColonyCityLightConfig } from '../../../../components/stargen/rendering/cityLightsTextureGen';
import {
  cloudsQualityToInt,
  deriveSdfQualityConfig,
  packTerrainGraphicsFlags,
  type GraphicsSettings,
} from '../../graphicsSettings';
import {
  CITY_POINT_FLOATS,
  MAX_COLONY_CITIES,
  cityPlacementModeToFloat,
  colonyDesignationToTypeIndex,
  computeColonyPressurizedMode,
  encodeRuralIntensity,
  normalizeColonyTechLevel,
  packCityPointsStorage,
  packRoadSegmentsStorage,
  resolveArchStyleId,
  resolveColonyEconomyProfile,
  type CityPoint,
  type ColonyCityPlacementMode,
  type RoadSegment,
} from './planetCityField';
import type { PlanetParams, PlanetParamsBuffer } from './planetParams';
import type { PlanetVisualPalette } from './planetParamsBuilder';
import type { TangentFrame } from './terrainFloatingOrigin';

export const SKY_DOME_UNIFORM_BYTE_LENGTH = 352;
export const TERRAIN_UNIFORM_BYTE_LENGTH = 512;

export function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function hexToRgb01(hex: string): [number, number, number] {
  const clean = (hex || '#888888').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16) || 0x888888;
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

export function writeHex4(f32: Float32Array, offset: number, hex: string, w = 1.0): void {
  const [r, g, b] = hexToRgb01(hex);
  f32[offset + 0] = r;
  f32[offset + 1] = g;
  f32[offset + 2] = b;
  f32[offset + 3] = w;
}

export interface SkyDomePackInput {
  f32: Float32Array;
  u32: Uint32Array;
  invVpMat: Float32Array;
  sunLocal: readonly [number, number, number];
  timeSec: number;
  palette: PlanetVisualPalette;
  localSkyOpacity: number;
  starAngularDiameterDeg: number;
  cloudCoverage: number;
  skyZenithHex: string;
  skyHorizonHex: string;
  localPressureBar: number;
  params: PlanetParams;
  paramsStaging: PlanetParamsBuffer;
  frame: TangentFrame;
  planetaryNebula: PlanetaryNebulaData | null;
  underwaterDepthM: number;
  resolvedRadiusM: number;
  gfx: GraphicsSettings;
}

/**
 * Packs the 352-byte Sky Dome uniform buffer (atmospheric scattering, star,
 * planetary nebula, underwater backdrop — clouds rendered separately in 3D).
 */
export function packSkyDomeUniforms(input: SkyDomePackInput): void {
  const { f32, u32, palette, frame, params, gfx } = input;
  f32.set(input.invVpMat, 0);
  f32[16] = input.sunLocal[0];
  f32[17] = input.sunLocal[1];
  f32[18] = input.sunLocal[2];
  f32[19] = input.timeSec;
  writeHex4(f32, 20, palette.atmoHex, input.localSkyOpacity);
  const sunAngRad = clampNum(((input.starAngularDiameterDeg || 0.6) * Math.PI) / 360, 0.015, 0.085);
  writeHex4(f32, 24, palette.starColorHex, sunAngRad);
  writeHex4(f32, 28, palette.cloudHex, palette.isNoSurface ? 0.85 : input.cloudCoverage);
  writeHex4(f32, 32, input.skyZenithHex, input.localPressureBar);
  writeHex4(f32, 36, input.skyHorizonHex, params.eqTemp);
  f32[40] = frame.anchorDir[0];
  f32[41] = frame.anchorDir[1];
  f32[42] = frame.anchorDir[2];
  f32[43] = params.planetSeed & 0xffff;
  const cloudOrigEKm = (((frame.worldOriginEastM + frame.camOffsetEastM) * 0.001) % 512 + 512) % 512;
  const cloudOrigNKm = (((frame.worldOriginNorthM + frame.camOffsetNorthM) * 0.001) % 512 + 512) % 512;
  f32[44] = frame.east[0];
  f32[45] = frame.east[1];
  f32[46] = frame.east[2];
  f32[47] = cloudOrigEKm;
  f32[48] = frame.north[0];
  f32[49] = frame.north[1];
  f32[50] = frame.north[2];
  f32[51] = cloudOrigNKm;
  const neb = input.planetaryNebula;
  if (neb) {
    const morphIdx =
      neb.morphology === 'ring' ? 0 : neb.morphology === 'bipolar' ? 1 : neb.morphology === 'cats-eye' ? 2 : 3;
    writeHex4(f32, 52, neb.innerColorHex, 0.34);
    writeHex4(f32, 56, neb.outerColorHex, neb.seed & 0xffff);
    writeHex4(f32, 60, neb.accentColorHex, morphIdx);
  } else {
    f32.fill(0, 52, 64);
  }
  writeHex4(f32, 64, palette.oceanDeepHex, input.underwaterDepthM);
  f32[68] = input.resolvedRadiusM * 0.001;
  f32[69] = palette.isNoSurface ? 1 : 0;
  f32[70] = cloudsQualityToInt(gfx.cloudsQuality);
  f32[71] = 0;
  u32.set(input.paramsStaging.u32, 72); // bytes 288..351
}

export interface SettlementSyncKey {
  hasColony: boolean;
  citySites: readonly CityPoint[] | undefined;
  roadSegments: readonly RoadSegment[] | undefined;
  interCityRoadCount: number;
  resolvedRadiusM: number;
}

export interface SettlementSyncResult {
  changed: boolean;
  packedCityCount: number;
  uploadBytes: number;
  nextKey: SettlementSyncKey;
}

/**
 * Re-packs colony cities and road segments into `staging` only when the
 * settlement references or radius change.
 */
export function syncSettlementStaging(
  prevKey: SettlementSyncKey | null,
  prevPackedCityCount: number,
  hasColony: boolean,
  citySites: readonly CityPoint[] | undefined,
  roadSegments: readonly RoadSegment[] | undefined,
  interCityRoadCount: number,
  resolvedRadiusM: number,
  staging: Float32Array
): SettlementSyncResult {
  const unchanged =
    prevKey &&
    prevKey.hasColony === hasColony &&
    prevKey.citySites === citySites &&
    prevKey.roadSegments === roadSegments &&
    prevKey.interCityRoadCount === interCityRoadCount &&
    prevKey.resolvedRadiusM === resolvedRadiusM;
  if (unchanged) {
    return { changed: false, packedCityCount: prevPackedCityCount, uploadBytes: 0, nextKey: prevKey };
  }
  const packedCityCount = hasColony
    ? packCityPointsStorage(citySites, staging, 0)
    : packCityPointsStorage(undefined, staging, 0);
  let packedRoadCount = 0;
  if (hasColony) {
    packedRoadCount = packRoadSegmentsStorage(
      roadSegments,
      interCityRoadCount,
      resolvedRadiusM,
      staging,
      MAX_COLONY_CITIES * CITY_POINT_FLOATS
    );
  } else {
    staging.fill(0, MAX_COLONY_CITIES * CITY_POINT_FLOATS, MAX_COLONY_CITIES * CITY_POINT_FLOATS + 8);
  }
  const rawBytes = (MAX_COLONY_CITIES * CITY_POINT_FLOATS + (1 + packedRoadCount) * 8) * 4;
  return {
    changed: true,
    packedCityCount,
    uploadBytes: Math.min(staging.byteLength, rawBytes),
    nextKey: { hasColony, citySites, roadSegments, interCityRoadCount, resolvedRadiusM },
  };
}

export interface TerrainUniformPackInput {
  f32: Float32Array;
  u32: Uint32Array;
  i32: Int32Array;
  vpMat: Float32Array;
  paramsStaging: PlanetParamsBuffer;
  params: PlanetParams;
  palette: PlanetVisualPalette;
  frame: TangentFrame;
  resolvedRadiusM: number;
  localRefAltM: number;
  camHeightM: number;
  camAltExactM: number;
  localSkyOpacity: number;
  localPressureBar: number;
  timeSec: number;
  sunLocal: readonly [number, number, number];
  skyHorizonHex: string;
  fogMaxDistM: number;
  displayLayer: number;
  nearM: number;
  cloudCoverage: number;
  cellOrigin: { cell: readonly [number, number, number]; frac: readonly [number, number, number] };
  tileRelCam: readonly [number, number, number];
  lookDirLocal: readonly [number, number, number];
  fovDeg: number;
  sdfRenderHeightPx: number;
  gfx: GraphicsSettings;
  colonyDesignation?: ColonyDesignation;
  colonyPopulation?: number;
  colonyPhenotypeId?: AlienPhenotypeId;
  colonyTechLevel?: number;
  colonyIsHivemind?: boolean;
  colonyEmpireSeed?: number;
  empireColor?: string;
  cityMode: ColonyCityPlacementMode;
  siteTempK: number;
  packedCityCount: number;
}

export interface TerrainUniformPackMeta {
  colonyCfg: ReturnType<typeof getColonyCityLightConfig> | null;
  archStyleId: number;
  techLevel: number;
  mineDensity: number;
  agriMultiplier: number;
  solarMultiplier: number;
  pixelConeAngle: number;
}

/**
 * Packs the extended 512-byte `TerrainUniforms` struct shared by SDF raymarch,
 * analytical water, prop scatter, and city shading pipelines.
 */
export function packTerrainUniforms(input: TerrainUniformPackInput): TerrainUniformPackMeta {
  const { f32, u32, i32, palette, frame, params, gfx } = input;
  const sdfCfg = deriveSdfQualityConfig(gfx);
  const effectiveCloudCoverage = palette.isNoSurface ? 0.85 : clampNum(input.cloudCoverage, 0, 1);

  f32.set(input.vpMat, 0);
  u32.set(input.paramsStaging.u32, 16); // bytes 64..127
  f32[32] = frame.anchorDir[0];
  f32[33] = frame.anchorDir[1];
  f32[34] = frame.anchorDir[2];
  f32[35] = input.resolvedRadiusM;
  f32[36] = frame.east[0];
  f32[37] = frame.east[1];
  f32[38] = frame.east[2];
  f32[39] = input.localRefAltM;
  f32[40] = frame.north[0];
  f32[41] = frame.north[1];
  f32[42] = frame.north[2];
  f32[43] = gfx.lodDistanceScale;
  f32[44] = input.camHeightM;
  f32[45] = input.localSkyOpacity;
  f32[46] = input.localPressureBar;
  f32[47] = input.timeSec;
  f32[48] = input.sunLocal[0];
  f32[49] = input.sunLocal[1];
  f32[50] = input.sunLocal[2];
  f32[51] = palette.freezingPointK;
  f32[52] = palette.hasBiosphere ? 1.0 : 0.0;
  f32[53] = palette.hasLiquid ? 1.0 : 0.0;
  f32[54] = palette.isMolten ? 1.0 : 0.0;
  f32[55] = palette.isNoSurface ? 1.0 : 0.0;
  writeHex4(f32, 56, palette.oceanDeepHex);
  writeHex4(f32, 60, palette.oceanShallowHex);
  writeHex4(f32, 64, palette.landLowHex);
  writeHex4(f32, 68, palette.landHighHex);
  writeHex4(f32, 72, palette.floraHex);
  writeHex4(f32, 76, palette.iceHex);
  writeHex4(f32, 80, palette.atmoHex);
  writeHex4(f32, 84, palette.starColorHex);
  writeHex4(f32, 88, input.skyHorizonHex);
  // extra (368..383): (fogMaxDistM, displayLayer, nearM, cloudCoverage)
  f32[92] = input.fogMaxDistM;
  f32[93] = input.displayLayer;
  f32[94] = Math.max(0.05, input.nearM);
  f32[95] = effectiveCloudCoverage;
  // anchorCell (384..399): (.xyz = cell, .w = graphicsFlags)
  i32[96] = input.cellOrigin.cell[0];
  i32[97] = input.cellOrigin.cell[1];
  i32[98] = input.cellOrigin.cell[2];
  i32[99] = packTerrainGraphicsFlags(gfx);
  // anchorFrac (400..415): (.xyz = frac, .w = propDensity)
  f32[100] = input.cellOrigin.frac[0];
  f32[101] = input.cellOrigin.frac[1];
  f32[102] = input.cellOrigin.frac[2];
  f32[103] = gfx.propDensity;

  const profile = resolveColonyEconomyProfile(input.colonyDesignation, input.colonyPhenotypeId);
  const ruralSigned = encodeRuralIntensity(
    input.colonyPopulation,
    input.colonyDesignation,
    input.colonyPhenotypeId
  );
  const archStyleId = resolveArchStyleId(
    input.colonyPhenotypeId,
    Boolean(input.colonyIsHivemind),
    input.colonyEmpireSeed ?? params.planetSeed
  );
  const techLevel = normalizeColonyTechLevel(input.colonyTechLevel, input.colonyDesignation);
  const colonyCfg = input.colonyDesignation
    ? getColonyCityLightConfig(input.colonyDesignation, input.empireColor)
    : null;
  const colonyType = colonyDesignationToTypeIndex(input.colonyDesignation);
  const pressurizedMode = colonyCfg
    ? computeColonyPressurizedMode(palette, input.localPressureBar, input.siteTempK)
    : false;
  const floatingModeF = cityPlacementModeToFloat(input.cityMode);

  f32[104] = input.tileRelCam[0];
  f32[105] = input.tileRelCam[1];
  f32[106] = input.tileRelCam[2];
  f32[107] = ruralSigned;
  f32[108] = colonyCfg ? colonyCfg.intensity : 0.0;
  f32[109] = colonyType;
  f32[110] = pressurizedMode ? 1.0 : 0.0;
  f32[111] = input.packedCityCount;
  writeHex4(f32, 112, colonyCfg ? colonyCfg.colorHex : '#ffbe5c', floatingModeF);
  f32[116] = archStyleId;
  f32[117] = techLevel;
  f32[118] = profile.mineDensity;
  f32[119] = profile.industrialCityBias;

  // sdfParams (480..495): (maxSdfSteps, volumetricCaveDistM, pixelConeAngle, camAltExactM)
  const fovRad = (input.fovDeg * Math.PI) / 180;
  const pixelConeAngle = (2.0 * Math.tan(fovRad * 0.5)) / Math.max(1, input.sdfRenderHeightPx);
  f32[120] = sdfCfg.maxSteps;
  f32[121] = sdfCfg.caveDetailDistM;
  f32[122] = pixelConeAngle;
  f32[123] = input.camAltExactM;

  // camForwardMeta (496..511): (.xyz = lookDirLocal, .w = cloudsQualityInt)
  f32[124] = input.lookDirLocal[0];
  f32[125] = input.lookDirLocal[1];
  f32[126] = input.lookDirLocal[2];
  f32[127] = cloudsQualityToInt(gfx.cloudsQuality);

  return {
    colonyCfg,
    archStyleId,
    techLevel,
    mineDensity: profile.mineDensity,
    agriMultiplier: profile.agriMultiplier,
    solarMultiplier: profile.solarMultiplier,
    pixelConeAngle,
  };
}
