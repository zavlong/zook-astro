/**
 * Zook Astro — Stage 4 O(1) Zero-Grid Planetary Surface Metadata Builder
 *
 * Pure algebraic replacement for the legacy 360×180 CPU surface generator.
 * Allocates ZERO typed arrays, runs ZERO noise loops (<0.1 ms), and keeps
 * `seaLevelNormalized` strictly aligned with GPU `buildPlanetParamsForBody()`.
 */

import type { RealisticPlanetBody, RealisticPlanetaryZone } from '../../../../core/data/starSystemData';
import { resolveHostStarForBody } from '../../../../core/data/starSystemHelpers';
import type {
  RealisticHydrosphere,
  RealisticMoon,
  RealisticStarNode,
} from '../../../../types/astrophysics';
import { buildPlanetParamsForBody } from '../../../../core/rendering/webgpu/planetGen/planetParamsBuilder';
import { normalizeBiosphereDescription } from '../../../../core/rendering/webgpu/planetGen/planetBiosphereClass';
import type {
  CrustCompositionPalette,
  FloraPigmentPalette,
  PlanetarySurfaceModel,
  SolventSeaPalette,
} from '../data/surfaceModelData';
import { computeObliquityClimateProfile, type ObliquityClimateProfile } from './obliquityClimate';
import {
  deriveAtmosphereAndCloudPalette,
  deriveAtmosphericSkyColors,
} from './surfaceAtmospherePalette';
import { getFloraPigmentPalette, getSolventSeaPalette } from './surfaceBioSolventPalette';
import { deriveCrustCompositionPalette } from './surfaceCrustPalette';
import { createPrng, perturbHexSlightly, perturbRgbSlightly } from './surfaceMathUtils';

function resolveWeatherRegime(
  isNoSurface: boolean,
  isSupercritical: boolean,
  isIceGiant: boolean,
  pBarAtmo: number,
  isTidallyLocked: boolean,
  hasLiquid: boolean,
  rotHours: number,
  obliquityProfile: ObliquityClimateProfile
): string {
  if (isNoSurface) {
    return isSupercritical
      ? 'Supercritical Convective Jet Bands & Deep Vortices'
      : isIceGiant
      ? 'Supersonic Zonal Methane-Cloud Jet Streams & Dark Spot Vortices'
      : 'Multi-Band Zonal Jet Streams, Equatorial Superrotation & Anticyclonic Ovals';
  }
  if (pBarAtmo < 0.001) return 'Airless / Ballistic Exosphere (No Tropospheric Weather)';
  if (isTidallyLocked) {
    return pBarAtmo >= 2.0
      ? 'Tidally Locked Superrotating Jet & Massive Dayside Substellar Megastorm'
      : hasLiquid
      ? 'Tidally Locked Dayside Eyeball Megastorm & Equatorial Kelvin-Rossby Jet'
      : 'Tidally Locked Dayside Convective Updraft & Nightside Cold-Trap Subsidence';
  }
  if (rotHours < 16) {
    return obliquityProfile.isInvertedInsolation
      ? 'Rapid-Rotator Inverted-Insolation Jets & Polar Convergence'
      : 'Rapid-Rotator Multi-Cell Zonal Jet Streams & Baroclinic Cyclone Tracks';
  }
  if (rotHours > 96) {
    return obliquityProfile.isInvertedInsolation
      ? 'Slow-Rotator Inverted Pole-to-Pole Hadley Cell & Equatorial Clearing'
      : 'Slow-Rotator Global Hadley Cell & Superrotating Equatorial Cloud Chevrons';
  }
  if (obliquityProfile.isInvertedInsolation) {
    return 'Inverted-Insolation Pole-to-Pole Monsoon & Equatorial Subsidence';
  }
  if (obliquityProfile.effectiveObliquityDeg >= 36) {
    return 'High-Obliquity Broadened Monsoon & Weakened Subtropical Belts';
  }
  if (obliquityProfile.effectiveObliquityDeg < 8) {
    return 'Low-Obliquity Steep-Gradient Three-Cell Circulation & Permanent Polar Caps';
  }
  return hasLiquid
    ? 'Three-Cell Hadley/Ferrel Circulation, ITCZ Squall Belt & Mid-Latitude Cyclones'
    : 'Three-Cell Baroclinic Frontal Waves & Subtropical Subsidence Belts';
}

function buildMoonsInSky(
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  isMoon: boolean
): PlanetarySurfaceModel['moonsInSky'] {
  const planetRadiusKm = (planet.radiusEarth || 1.0) * 6371;
  const resolvePlanetSkyColor = (): string => {
    const cls = (planet.planetClass || '').toLowerCase();
    if (cls.includes('gas giant')) return '#d8b484';
    if (cls.includes('ice giant')) return '#6fc3e8';
    if (cls.includes('lava') || cls.includes('molten')) return '#e86128';
    if ((planet.hydrosphere?.coveragePct ?? 0) > 45) return '#4b86c9';
    if (planet.iceFrac > 0.5) return '#d8ecfa';
    return '#b59c82';
  };

  const moonsInSky: PlanetarySurfaceModel['moonsInSky'] = [];
  if (!isMoon && planet.moons) {
    for (let mIdx = 0; mIdx < planet.moons.length; mIdx++) {
      const m = planet.moons[mIdx];
      const orbitKm = Math.max(m.radiusKm * 1.25, m.a_km || 384400);
      const angDiam = (2 * Math.atan(m.radiusKm / orbitKm) * 180) / Math.PI;
      const mAngle = (mIdx * (Math.PI * 0.65) + 0.3) % (Math.PI * 2);
      moonsInSky.push({
        name: m.name,
        angularDiameterDeg: Math.max(0.22, Math.min(32, +angDiam.toFixed(2))),
        visualColor: m.iceFrac > 0.5 ? '#d0e5f5' : '#9aa3b0',
        altitudeDeg: 16 + ((mIdx * 23) % 52),
        azimuthDeg: ((mAngle * 180) / Math.PI) % 360,
        phase: 0.25 + ((mIdx * 0.3) % 0.7),
      });
    }
  } else if (isMoon && moon) {
    const orbitKm = Math.max(planetRadiusKm * 1.5, moon.a_km || 384400);
    const parentAngDiam = (2 * Math.atan(planetRadiusKm / orbitKm) * 180) / Math.PI;
    moonsInSky.push({
      name: planet.planetClass || 'Parent Planet',
      angularDiameterDeg: Math.max(0.65, Math.min(52, +parentAngDiam.toFixed(2))),
      visualColor: resolvePlanetSkyColor(),
      altitudeDeg: 34,
      azimuthDeg: 215,
      phase: 0.65,
      isParentPlanet: true,
      hasRings: Boolean(planet.ringSystem),
      ringColorHex: '#d6c7b2',
    });

    const siblings = (planet.moons || []).filter((m) => m.name !== moon.name);
    for (let sIdx = 0; sIdx < siblings.length; sIdx++) {
      const sib = siblings[sIdx];
      const sepKm = Math.max(
        sib.radiusKm * 2,
        Math.abs((sib.a_km || 500000) - orbitKm) + planetRadiusKm * 2
      );
      const sibAngDiam = (2 * Math.atan(sib.radiusKm / sepKm) * 180) / Math.PI;
      moonsInSky.push({
        name: sib.name,
        angularDiameterDeg: Math.max(0.18, Math.min(18, +sibAngDiam.toFixed(2))),
        visualColor: sib.iceFrac > 0.5 ? '#d0e5f5' : '#9aa3b0',
        altitudeDeg: 18 + ((sIdx * 19) % 48),
        azimuthDeg: (48 + sIdx * 95) % 360,
        phase: 0.4 + ((sIdx * 0.25) % 0.5),
      });
    }
  }
  return moonsInSky;
}

/**
 * Derives lightweight scalar & palette surface metadata with zero CPU grid allocation.
 */
export function derivePlanetarySurfaceMetadata(
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null,
  zone?: RealisticPlanetaryZone | null,
  stars?: RealisticStarNode[] | null
): PlanetarySurfaceModel {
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

  const bodyClassLower = (isMoon ? moon?.moonClass || '' : planet.planetClass).toLowerCase();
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
  const solventLower = (hydro?.solvent || 'None').toLowerCase();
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

  const tempMagmaPct =
    Tbase >= 800 ? Math.max(1, Math.min(100, Math.round(1 + ((Tbase - 800) / 700) * 99))) : 0;
  const effectiveCoveragePct =
    isMoltenWorld && (!hydro?.coveragePct || solventLower.includes('magma'))
      ? tempMagmaPct || (hydro?.coveragePct ?? 0)
      : hydro?.coveragePct ?? 0;
  const hasLiquid = Boolean(
    !isNoSurface &&
      ((hydro && effectiveCoveragePct > 0 && hydro.solvent !== 'None') ||
        (isMoltenWorld && effectiveCoveragePct > 0))
  );
  const coverageFrac = hasLiquid ? effectiveCoveragePct / 100 : 0;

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
        (hydro?.iceKm ?? 0) > 0.5 ||
        bodyClassLower.includes('ice') ||
        bodyClassLower.includes('icy') ||
        bodyClassLower.includes('frozen') ||
        bodyClassLower.includes('glacial') ||
        (Tbase < 225 && (activeBody.rockFrac ?? 1) < 0.85))) ||
      bodyClassLower.includes('icy') ||
      bodyClassLower.includes('frozen') ||
      ((activeBody.iceFrac ?? 0) >= 0.15 && Tbase < 290 && !hasLiquid));

  const bodyKey = isMoon
    ? `${moon?.id || moon?.name || 'moon'}_${moon?.radiusKm}_${moon?.surfaceTempK}`
    : `${planet.planetClass}_${planet.a}_${planet.radiusEarth}_${planet.massEarth}_${planet.surfaceTempK}`;
  let seed = 1337;
  for (let i = 0; i < bodyKey.length; i++) {
    seed = (seed * 31 + bodyKey.charCodeAt(i)) >>> 0;
  }
  const prng = createPrng(seed);
  const colorPrng = createPrng(seed ^ 0x6c8e9cf5);

  const bioDesc = normalizeBiosphereDescription(hydro?.biosphere).toLowerCase();
  const hasBiosphere = Boolean(!isNoSurface && bioDesc);
  const isMulticellularLife = Boolean(
    hasBiosphere &&
      (bioDesc.includes('multicellular') ||
        (!bioDesc.includes('unicellular') &&
          !bioDesc.includes('microbial') &&
          ((zone as { age?: number } | null | undefined)?.age ?? 4.5) >= 3.0))
  );
  const tidalW = (activeBody as { tidalW?: number }).tidalW ?? 0;
  const starTeff = star.Teff || 5778;

  const isHotDryMelt = !isNoSurface && !hasLiquid && !isIcyWorld && Tbase >= 520;
  const rawSea = getSolventSeaPalette(isMoltenWorld || isHotDryMelt ? 'Silicate Magma' : hydro?.solvent);
  const seaHue = (colorPrng() - 0.5) * 11;
  const seaSat = 0.93 + colorPrng() * 0.14;
  const seaLit = 0.94 + colorPrng() * 0.12;
  const seaWarm = (colorPrng() - 0.5) * 6;
  const seaPalette: SolventSeaPalette = {
    ...rawSea,
    trenchRgb: perturbRgbSlightly(rawSea.trenchRgb, seaHue, seaSat, seaLit, seaWarm * 0.6),
    deepRgb: perturbRgbSlightly(rawSea.deepRgb, seaHue, seaSat, seaLit, seaWarm),
    shallowRgb: perturbRgbSlightly(rawSea.shallowRgb, seaHue + (colorPrng() - 0.5) * 4, seaSat, seaLit, seaWarm),
    horizonTopHex: perturbHexSlightly(rawSea.horizonTopHex, seaHue, seaSat, seaLit, seaWarm),
    horizonBotHex: perturbHexSlightly(rawSea.horizonBotHex, seaHue, seaSat, seaLit, seaWarm * 0.7),
  };

  const compositionPalette: CrustCompositionPalette = deriveCrustCompositionPalette({
    rockFrac: activeBody.rockFrac ?? 1.0,
    iceFrac: activeBody.iceFrac ?? 0.0,
    densityGcm3: activeBody.densityGcm3 ?? 5.0,
    albedo: activeBody.albedo ?? 0.25,
    tidalW,
    pressureBar: activeBody.pressureBar,
    gases: activeBody.gases || {},
    solventKey: seaPalette.solventKey,
    coverageFrac,
    Tbase,
    bodyClassLower,
    isIcyWorld,
    isMoltenWorld,
    hasBiosphere,
  });

  const floraPalette: FloraPigmentPalette = getFloraPigmentPalette(
    hasBiosphere,
    seaPalette.solventKey,
    starTeff,
    compositionPalette
  );
  const { palette: atmospherePalette, opacity: cloudOpacity } = deriveAtmosphereAndCloudPalette(
    activeBody.pressureBar,
    activeBody.gases || {},
    isGasGiant,
    isIceGiant,
    isSupercritical,
    isMoltenWorld,
    !isMoon ? planet.sudarskyClass : null,
    Tbase,
    starTeff,
    activeBody.gravityG,
    hasLiquid
  );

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
  const volcanoCount = hasActiveGeology
    ? Math.max(2, Math.round((isExtremeVolcanic ? 18 : 6) + prng() * (isExtremeVolcanic ? 14 : 8)))
    : 0;

  const gClamped = Math.max(0.05, activeBody.gravityG);
  const elevRand = 0.86 + prng() * 0.28;
  const maxElevationKm = isNoSurface
    ? 0
    : isDeepWaterOrIceShell
    ? +Math.min(2.8, (1.55 / Math.sqrt(gClamped)) * elevRand).toFixed(2)
    : isIcyWorld
    ? +Math.min(6.5, (3.2 / Math.sqrt(gClamped)) * elevRand).toFixed(1)
    : +Math.min(19.5, (8.4 / Math.sqrt(gClamped)) * elevRand).toFixed(1);
  const minElevationKm = isNoSurface
    ? 0
    : isDeepWaterOrIceShell
    ? -+Math.min(9.5, Math.max(2.6, (4.2 / Math.sqrt(gClamped)) * elevRand)).toFixed(2)
    : +(-maxElevationKm * (hasLiquid ? 0.82 : 0.65)).toFixed(1);

  const bodyRadiusKm = isMoon ? moon?.radiusKm || 1500 : (planet.radiusEarth || 1.0) * 6371;
  const radiusScale = Math.pow(2800 / Math.max(300, Math.min(10000, bodyRadiusKm)), 0.56);
  const gravScale = Math.pow(0.35 / Math.max(0.015, Math.min(2.2, gClamped)), 0.28);
  const craterProminence = Math.max(0.38, Math.min(2.35, radiusScale * 0.65 + gravScale * 0.35));

  const isTidallyLocked =
    !isMoon &&
    (planet.spinState?.toLowerCase().includes('locked') || planet.spinState?.includes('1:1'));
  const rawAxialTiltDeg = activeBody.axialTiltDeg ?? 0;
  const obliquityProfile = computeObliquityClimateProfile(rawAxialTiltDeg, isTidallyLocked);
  const weatherRegime = resolveWeatherRegime(
    isNoSurface,
    isSupercritical,
    isIceGiant,
    activeBody.pressureBar ?? 0,
    isTidallyLocked,
    hasLiquid,
    Math.abs(activeBody.rotationHours || 24),
    obliquityProfile
  );
  const skyColors = deriveAtmosphericSkyColors(
    activeBody.pressureBar,
    activeBody.gases || {},
    isGasGiant,
    isSupercritical,
    isMoltenWorld,
    starTeff,
    activeBody.gravityG,
    Tbase,
    hasLiquid,
    isIceGiant,
    !isMoon ? planet.sudarskyClass : null
  );
  const gpuParams = buildPlanetParamsForBody(planet, moon, zone, stars);
  const starDistAU = Math.max(0.02, planet.a);
  const starRadiusAU = (star.radius || 1.0) * 0.00465047;
  const starAngularDiameterDeg = +(2 * Math.atan(starRadiusAU / (2 * starDistAU)) * (180 / Math.PI)).toFixed(2);
  const ringSys = planet.ringSystem;

  return {
    seed,
    isGasGiant,
    isIceGiant,
    isSupercritical,
    isNoSurface,
    isIcyWorld,
    isMoltenWorld,
    hasActiveGeology,
    hasBiosphere,
    isMulticellularLife,
    isUnicellularOnly: Boolean(hasBiosphere && !isMulticellularLife),
    hasWaterLife: floraPalette.hasWaterLife,
    floraPalette,
    compositionPalette,
    hasLiquid,
    seaLevelNormalized: gpuParams.seaLevel,
    minElevationKm,
    maxElevationKm,
    craterProminence,
    volcanoCount,
    cloudOpacity,
    weatherRegime,
    axialTiltDeg: rawAxialTiltDeg,
    effectiveObliquityDeg: obliquityProfile.effectiveObliquityDeg,
    climateRegime: obliquityProfile.climateRegime,
    isInvertedInsolation: obliquityProfile.isInvertedInsolation,
    atmospherePalette,
    platesCount,
    solvent: isMoltenWorld && hasLiquid ? 'Silicate Magma' : hydro?.solvent || 'None',
    solventColorHex: seaPalette.horizonTopHex,
    seaPalette,
    skyColorHex: skyColors.zenith,
    skyHorizonHex: skyColors.horizon,
    starAngularDiameterDeg,
    starColorHex: star.colorHex || '#fff4e6',
    starTeff,
    ambientIllumination: Math.min(1.0, Math.max(0.1, (zone?.a_in || 1) / (planet.a || 1))),
    hasRings: Boolean(!isMoon && ringSys),
    ringInnerRp: ringSys?.innerRadiusRp || 1.25,
    ringOuterRp: ringSys?.outerRadiusRp || 2.1,
    ringColorHex: ringSys?.compositionLabel?.includes('Ice') ? '#dbeafe' : '#ca8a04',
    ringTau: ringSys?.opticalDepth || 0.45,
    moonsInSky: buildMoonsInSky(planet, moon, isMoon),
  };
}
