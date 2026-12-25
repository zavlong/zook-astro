/**
 * Context & grid allocator for `generatePlanetarySurfaceModel`:
 * planetary/lunar classification, deterministic palettes, landforms, and tectonic plates.
 */

import type { RealisticPlanetBody, RealisticPlanetaryZone } from '../../../../core/data/starSystemData';
import { resolveHostStarForBody } from '../../../../core/data/starSystemHelpers';
import type {
  RealisticHydrosphere,
  RealisticMoon,
  RealisticStarNode,
} from '../../../../types/astrophysics';
import type {
  AtmosphereCloudPalette,
  CrustCompositionPalette,
  FloraPigmentPalette,
  SolventSeaPalette,
} from '../data/surfaceModelData';
import { computeObliquityClimateProfile, type ObliquityClimateProfile } from './obliquityClimate';
import { createPrng } from './surfaceMathUtils';
import {
  generateSphericalCraters,
  generateSphericalSurfaceCracks,
  generateSphericalVolcanoes,
  type SphericalCrater,
  type SphericalIceCrack,
  type SphericalVolcano,
} from './surfaceLandforms';
import {
  buildGasGiantStormSpecs,
  buildRandomizedPalettes,
  buildTectonicPlateCenters,
} from './surfaceModelSetupHelpers';

export interface GasGiantStormSpec {
  lat: number;
  lon: number;
  rxLon: number;
  ryLat: number;
  isGreatOval: boolean;
  spinDir: number;
  wakeDir: number;
  strength: number;
}

export interface TectonicPlateCenter {
  cx: number;
  cy: number;
  cz: number;
  vx: number;
  vy: number;
  vz: number;
  isContinental: boolean;
  baseBuoyancy: number;
}

export interface SurfaceModelBuildContext {
  width: number;
  height: number;
  planet: RealisticPlanetBody;
  moon: RealisticMoon | null | undefined;
  zone: RealisticPlanetaryZone | null | undefined;
  activeBody: RealisticPlanetBody | RealisticMoon;
  isMoon: boolean;
  star: RealisticStarNode;
  starTeff: number;
  starAngularDiameterDeg: number;
  hydro: RealisticHydrosphere | null | undefined;
  isGasGiant: boolean;
  isIceGiant: boolean;
  isSupercritical: boolean;
  isNoSurface: boolean;
  Tbase: number;
  isMoltenWorld: boolean;
  hasLiquid: boolean;
  coverageFrac: number;
  isIcyWorld: boolean;
  isDeepWaterOrIceShell: boolean;
  isWaterIceDominated: boolean;
  seed: number;
  prng: () => number;
  iconFastMode: boolean;
  pass1Step: number;
  seaPalette: SolventSeaPalette;
  compositionPalette: CrustCompositionPalette;
  floraPalette: FloraPigmentPalette;
  hasBiosphere: boolean;
  isMulticellularLife: boolean;
  isUnicellularOnly: boolean;
  hasWaterLife: boolean;
  atmospherePalette: AtmosphereCloudPalette;
  cloudOpacity: number;
  platesCount: number;
  hasActiveGeology: boolean;
  maxElevKm: number;
  minElevKm: number;
  thermalRefElevKm: number;
  craterProminence: number;
  craters: SphericalCrater[];
  surfaceCracks: SphericalIceCrack[];
  volcanoes: SphericalVolcano[];
  ggBandFreqScale: number;
  ggBandPhase: number;
  ggStorms: GasGiantStormSpec[];
  plateCenters: TectonicPlateCenter[];
  isTidallyLocked: boolean;
  rawAxialTiltDeg: number;
  obliquityProfile: ObliquityClimateProfile;
  hypsometry: Float32Array;
  rawBaseElevGrid: Float32Array;
  craterDeltaGrid: Float32Array;
  crackDeltaGrid: Float32Array;
  volcDeltaGrid: Float32Array;
  temperatureGrid: Float32Array;
  moistureGrid: Float32Array;
  biomeGrid: Uint8Array;
  blendedLandRgb: Uint8Array;
  craterGrid: Float32Array;
  fractureGrid: Float32Array;
  volcanoGrid: Float32Array;
  cloudGrid: Float32Array;
  tectonicPlateGrid: Uint8Array;
  seaLevelNormalized: number;
}

export function initSurfaceModelContext(
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null,
  zone?: RealisticPlanetaryZone | null,
  stars?: RealisticStarNode[] | null,
  iconFastMode = false
): SurfaceModelBuildContext {
  const isMoon = Boolean(moon);
  const activeBody = moon || planet;
  const resolved = resolveHostStarForBody(planet, zone, stars);
  const star: RealisticStarNode = resolved.star || {
    label: planet.hostStarLabel || 'A',
    category: planet.hostStarCategory || 'Main Sequence',
    mass: 1.0,
    lum: resolved.starLum,
    lumNum: resolved.starLum,
    radius: resolved.starRadius,
    Teff: resolved.starTeff,
    logg: 4.4,
    tau: 1.0,
    spectralType: planet.hostStarSpectralType || 'G2V',
    colorHex: resolved.starColorHex,
  };

  const bodyClass = isMoon ? moon?.moonClass || '' : planet.planetClass;
  const bodyClassLower = bodyClass.toLowerCase();

  const isClassGiant =
    bodyClassLower.includes('gas giant') ||
    bodyClassLower.includes('ice giant') ||
    bodyClassLower.includes('neptune') ||
    bodyClassLower.includes('jupiter') ||
    bodyClassLower.includes('gas dwarf') ||
    bodyClassLower.includes('sub-neptune');
  const isGasGiant = !isMoon && (isClassGiant || planet.gasFrac >= 0.015 || planet.massEarth >= 15);
  const isIceGiant =
    isGasGiant &&
    (bodyClassLower.includes('ice giant') ||
      bodyClassLower.includes('neptune') ||
      bodyClassLower.includes('gas dwarf') ||
      bodyClassLower.includes('sub-neptune') ||
      ((planet.iceFrac ?? 0) > (planet.gasFrac ?? 0) && planet.massEarth < 65));

  const hydro = activeBody.hydrosphere as RealisticHydrosphere | null | undefined;
  const solventRaw = hydro?.solvent || 'None';
  const solventLower = solventRaw.toLowerCase();

  const isSupercritical =
    !isGasGiant &&
    (solventLower.includes('supercritical') ||
      bodyClassLower.includes('supercritical') ||
      bodyClassLower.includes('steam world') ||
      bodyClassLower.includes('water giant') ||
      (activeBody.pressureBar === null && !isMoon));
  const isNoSurface = isGasGiant || isSupercritical;

  const Tbase = activeBody.surfaceTempK || activeBody.T_eq || 288;
  const isMoltenWorld =
    !isNoSurface &&
    (Tbase >= 800 ||
      bodyClassLower.includes('molten') ||
      bodyClassLower.includes('lava') ||
      solventLower.includes('magma') ||
      solventLower.includes('lava') ||
      solventLower.includes('silicate'));

  const tempProportionalMagmaPct =
    Tbase >= 800 ? Math.max(1, Math.min(100, Math.round(1 + ((Tbase - 800) / 700) * 99))) : 0;
  const effectiveCoveragePct =
    isMoltenWorld && (!hydro?.coveragePct || solventLower.includes('magma'))
      ? tempProportionalMagmaPct || (hydro?.coveragePct ?? 0)
      : hydro?.coveragePct ?? 0;

  const hasLiquid = Boolean(
    !isNoSurface &&
      ((hydro && effectiveCoveragePct > 0 && hydro.solvent !== 'None') ||
        (isMoltenWorld && effectiveCoveragePct > 0))
  );
  const coverageFrac = hasLiquid ? effectiveCoveragePct / 100 : 0;

  const hasSubsurfaceOcean = Boolean(
    !isNoSurface &&
      !isMoltenWorld &&
      !hasLiquid &&
      Tbase < 273.15 &&
      hydro &&
      (((hydro.iceKm ?? 0) > 0 && (hydro.liqKm ?? 0) > 0) ||
        hydro.state?.toLowerCase().includes('subsurface'))
  );

  const isWarmGlobalOcean =
    Tbase >= 273.15 &&
    hasLiquid &&
    coverageFrac >= 0.85 &&
    !bodyClassLower.includes('icy') &&
    !bodyClassLower.includes('frozen');
  const isContinentalAmmoniaWorld =
    !isNoSurface &&
    !isMoltenWorld &&
    (solventLower.includes('nh3') ||
      solventLower.includes('ammonia') ||
      bodyClassLower.includes('ammonia')) &&
    ((activeBody.iceFrac ?? 0) < 0.04 || (hydro?.state || '').includes('Cryo-Continent'));
  const isIcyWorld =
    !isNoSurface &&
    !isMoltenWorld &&
    !isWarmGlobalOcean &&
    !isContinentalAmmoniaWorld &&
    !bodyClassLower.includes('venusian') &&
    ((Tbase < 273.15 &&
      ((activeBody.iceFrac ?? 0) >= 0.15 ||
        hasSubsurfaceOcean ||
        (hydro?.iceKm ?? 0) > 0.5 ||
        bodyClassLower.includes('ice') ||
        bodyClassLower.includes('icy') ||
        bodyClassLower.includes('frozen') ||
        (bodyClassLower.includes('cryo') && !isContinentalAmmoniaWorld) ||
        bodyClassLower.includes('glacial') ||
        (Tbase < 225 && (activeBody.rockFrac ?? 1) < 0.85))) ||
      bodyClassLower.includes('icy') ||
      bodyClassLower.includes('frozen') ||
      ((activeBody.iceFrac ?? 0) >= 0.15 && Tbase < 290 && !hasLiquid));

  const starTeff = star.Teff || 5778;
  const starDistAU = Math.max(0.02, planet.a);
  const starRadiusAU = (star.radius || 1.0) * 0.00465047;
  const starAngularDiameterDeg = +(
    2 *
    Math.atan(starRadiusAU / (2 * starDistAU)) *
    (180 / Math.PI)
  ).toFixed(2);

  const bodyKey = isMoon
    ? `${moon?.id || moon?.name || 'moon'}_${moon?.radiusKm}_${moon?.surfaceTempK}`
    : `${planet.planetClass}_${planet.a}_${planet.radiusEarth}_${planet.massEarth}_${planet.surfaceTempK}`;
  let seed = 1337;
  for (let i = 0; i < bodyKey.length; i++) {
    seed = (seed * 31 + bodyKey.charCodeAt(i)) >>> 0;
  }
  const prng = createPrng(seed);
  const colorPrng = createPrng(seed ^ 0x6c8e9cf5);

  const hasBiosphere = Boolean(!isNoSurface && hydro?.biosphere);
  const bioDesc = (hydro?.biosphere || '').toLowerCase();
  const isMulticellularLife = Boolean(
    hasBiosphere &&
      (bioDesc.includes('multicellular') ||
        (!bioDesc.includes('unicellular') &&
          !bioDesc.includes('microbial') &&
          ((zone as { age?: number } | null | undefined)?.age ?? 4.5) >= 3.0))
  );
  const isUnicellularOnly = Boolean(hasBiosphere && !isMulticellularLife);
  const tidalW = (activeBody as { tidalW?: number }).tidalW ?? 0;

  const { seaPalette, compositionPalette, floraPalette, atmospherePalette, cloudOpacity } =
    buildRandomizedPalettes({
      seed,
      colorPrng,
      hydro,
      isNoSurface,
      isGasGiant,
      isIceGiant,
      isSupercritical,
      isMoltenWorld,
      isIcyWorld,
      hasLiquid,
      coverageFrac,
      Tbase,
      starTeff,
      rockFrac: activeBody.rockFrac ?? 1.0,
      iceFrac: activeBody.iceFrac ?? 0.0,
      densityGcm3: activeBody.densityGcm3 ?? 5.0,
      albedo: activeBody.albedo ?? 0.25,
      tidalW,
      pressureBar: activeBody.pressureBar,
      gases: activeBody.gases || {},
      bodyClassLower,
      sudarskyClass: !isMoon ? planet.sudarskyClass : null,
      hasBiosphere,
    });

  const isDeepWaterOrIceShell =
    !isNoSurface &&
    !isMoltenWorld &&
    !isContinentalAmmoniaWorld &&
    (seaPalette.solventKey === 'H2O' ||
      seaPalette.solventKey === 'H2O + CO2' ||
      seaPalette.solventKey === 'NH3-H2O') &&
    ((hasLiquid && (coverageFrac >= 0.85 || (activeBody.iceFrac ?? 0) >= 0.015)) ||
      (activeBody.iceFrac ?? 0) >= 0.08 ||
      isIcyWorld);

  const platesCount =
    isNoSurface || isDeepWaterOrIceShell || isIcyWorld || (activeBody.iceFrac ?? 0) >= 0.08
      ? 0
      : activeBody.rockFrac > 0.4 && activeBody.gravityG > 0.38
      ? 7 + Math.floor(prng() * 6)
      : 0;

  const isExtremeVolcanic =
    isMoltenWorld ||
    tidalW >= 0.4 ||
    bodyClassLower.includes('volcanic') ||
    bodyClassLower.includes('io') ||
    bodyClassLower.includes('venusian') ||
    bodyClassLower.includes('sulfur');

  const hasActiveGeology =
    !isNoSurface &&
    !isDeepWaterOrIceShell &&
    !isIcyWorld &&
    (activeBody.iceFrac ?? 0) < 0.08 &&
    (isExtremeVolcanic ||
      platesCount > 0 ||
      tidalW >= 0.1 ||
      (activeBody.massEarth >= 0.35 && (activeBody.rockFrac ?? 0) >= 0.45));

  const gClamped = Math.max(0.05, activeBody.gravityG);
  const elevRand = 0.86 + prng() * 0.28;
  const maxElevKm = isNoSurface
    ? 0
    : isDeepWaterOrIceShell
    ? +Math.min(2.8, (1.55 / Math.sqrt(gClamped)) * elevRand).toFixed(2)
    : isIcyWorld
    ? +Math.min(6.5, (3.2 / Math.sqrt(gClamped)) * elevRand).toFixed(1)
    : +Math.min(19.5, (8.4 / Math.sqrt(gClamped)) * elevRand).toFixed(1);
  const minElevKm = isNoSurface
    ? 0
    : isDeepWaterOrIceShell
    ? -+Math.min(9.5, Math.max(2.6, (4.2 / Math.sqrt(gClamped)) * elevRand)).toFixed(2)
    : +(-maxElevKm * (hasLiquid ? 0.82 : 0.65)).toFixed(1);
  const thermalRefElevKm = isNoSurface ? 0 : Math.min(9.5, maxElevKm * 0.85);

  const width = 360;
  const height = 180;
  const len = width * height;

  const bodyRadiusKm = isMoon ? moon?.radiusKm || 1500 : (planet.radiusEarth || 1.0) * 6371;
  const bodyGravityG = Math.max(0.01, activeBody.gravityG || 0.2);
  const radiusScale = Math.pow(2800 / Math.max(300, Math.min(10000, bodyRadiusKm)), 0.56);
  const gravScale = Math.pow(0.35 / Math.max(0.015, Math.min(2.2, bodyGravityG)), 0.28);
  const craterProminence = Math.max(0.38, Math.min(2.35, radiusScale * 0.65 + gravScale * 0.35));

  const craters = generateSphericalCraters(
    seed,
    hasSubsurfaceOcean || isMoltenWorld || (isDeepWaterOrIceShell && hasLiquid)
      ? Math.max(0.42, activeBody.pressureBar ?? 0)
      : activeBody.pressureBar,
    isNoSurface,
    craterProminence
  );
  const surfaceCracks = generateSphericalSurfaceCracks(
    seed,
    isIcyWorld || isMoltenWorld || isDeepWaterOrIceShell,
    hasSubsurfaceOcean || isMoltenWorld || isDeepWaterOrIceShell
  );
  const volcanoes = generateSphericalVolcanoes(seed, hasActiveGeology, isExtremeVolcanic);

  const { ggBandFreqScale, ggBandPhase, ggStorms } = buildGasGiantStormSpecs(isNoSurface, colorPrng);
  const plateCenters = buildTectonicPlateCenters(platesCount, hasLiquid, coverageFrac, prng);

  const isTidallyLocked =
    !isMoon &&
    (planet.spinState?.toLowerCase().includes('locked') || planet.spinState?.includes('1:1'));
  const rawAxialTiltDeg = activeBody.axialTiltDeg ?? 0;
  const obliquityProfile = computeObliquityClimateProfile(rawAxialTiltDeg, isTidallyLocked);

  const isWaterIceDominated =
    isIcyWorld &&
    !isDeepWaterOrIceShell &&
    seaPalette.solventKey !== 'CH4-C2H6' &&
    seaPalette.solventKey !== 'NH3-H2O' &&
    seaPalette.solventKey !== 'SO2' &&
    seaPalette.solventKey !== 'CO2';

  return {
    width,
    height,
    planet,
    moon,
    zone,
    activeBody,
    isMoon,
    star,
    starTeff,
    starAngularDiameterDeg,
    hydro,
    isGasGiant,
    isIceGiant,
    isSupercritical,
    isNoSurface,
    Tbase,
    isMoltenWorld,
    hasLiquid,
    coverageFrac,
    isIcyWorld,
    isDeepWaterOrIceShell,
    isWaterIceDominated,
    seed,
    prng,
    iconFastMode,
    pass1Step: iconFastMode ? 4 : 1,
    seaPalette,
    compositionPalette,
    floraPalette,
    hasBiosphere,
    isMulticellularLife,
    isUnicellularOnly,
    hasWaterLife: floraPalette.hasWaterLife,
    atmospherePalette,
    cloudOpacity,
    platesCount,
    hasActiveGeology,
    maxElevKm,
    minElevKm,
    thermalRefElevKm,
    craterProminence,
    craters,
    surfaceCracks,
    volcanoes,
    ggBandFreqScale,
    ggBandPhase,
    ggStorms,
    plateCenters,
    isTidallyLocked,
    rawAxialTiltDeg,
    obliquityProfile,
    hypsometry: new Float32Array(len),
    rawBaseElevGrid: new Float32Array(len),
    craterDeltaGrid: new Float32Array(len),
    crackDeltaGrid: new Float32Array(len),
    volcDeltaGrid: new Float32Array(len),
    temperatureGrid: new Float32Array(len),
    moistureGrid: new Float32Array(len),
    biomeGrid: new Uint8Array(len),
    blendedLandRgb: new Uint8Array(len * 3),
    craterGrid: new Float32Array(len),
    fractureGrid: new Float32Array(len),
    volcanoGrid: new Float32Array(len),
    cloudGrid: new Float32Array(len),
    tectonicPlateGrid: new Uint8Array(len),
    seaLevelNormalized: 0.42,
  };
}
