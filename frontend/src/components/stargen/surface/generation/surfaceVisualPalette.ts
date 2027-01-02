/**
 * Fast O(1) surface visual palette derivation for 3D Orrery and portraits,
 * matching `generatePlanetarySurfaceModel` without allocating 360x180 grids.
 */

import type { RealisticPlanetBody, RealisticPlanetaryZone } from '../../../../core/data/starSystemData';
import { resolveHostStarForBody } from '../../../../core/data/starSystemHelpers';
import type {
  RealisticHydrosphere,
  RealisticMoon,
  RealisticStarNode,
} from '../../../../types/astrophysics';
import type { AtmosphereCloudPalette, SolventSeaPalette } from '../data/surfaceModelData';
import { normalizeBiosphereDescription } from '../../../../core/rendering/webgpu/planetGen/planetBiosphereClass';
import {
  createPrng,
  lerpHex,
  lerpRgbTuple,
  perturbHexSlightly,
  perturbRgbSlightly,
  rgbToHex,
} from './surfaceMathUtils';
import { deriveCrustCompositionPalette } from './surfaceCrustPalette';
import { getFloraPigmentPalette, getSolventSeaPalette } from './surfaceBioSolventPalette';
import { deriveAtmosphereAndCloudPalette } from './surfaceAtmospherePalette';

export interface PlanetarySurfaceVisualPalette {
  baseColorHex: string;
  secondColorHex: string;
  oceanColorHex: string;
  iceCapColorHex: string;
  cloudColorHex: string;
  cloudOpacity: number;
  atmosphereColorHex: string;
  atmosphereOpacity: number;
  oceanCoverage: number;
  hasOcean: boolean;
  hasLava: boolean;
  hasClouds: boolean;
  isGasGiant: boolean;
  isIceGiant: boolean;
  isSupercritical: boolean;
  isIcyWorld: boolean;
  isMoltenWorld: boolean;
  hasBiosphere: boolean;
}

/**
 * Fast O(1) surface palette derivation matching `generatePlanetarySurfaceModel`
 * exactly — zero 360x180 grid allocation — so 3D Orrery planet colors match Surface View.
 */
export function derivePlanetarySurfaceVisualPalette(
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null,
  zone?: RealisticPlanetaryZone | null,
  stars?: RealisticStarNode[] | null
): PlanetarySurfaceVisualPalette {
  const isMoon = Boolean(moon);
  const activeBody = moon || planet;
  const resolved = resolveHostStarForBody(planet, zone, stars);
  const starTeff = resolved.star?.Teff || resolved.starTeff || 5778;

  const bodyClass = isMoon ? moon?.moonClass || '' : planet.planetClass || '';
  const bodyClassLower = bodyClass.toLowerCase();

  const isClassGiant =
    bodyClassLower.includes('gas giant') ||
    bodyClassLower.includes('ice giant') ||
    bodyClassLower.includes('neptune') ||
    bodyClassLower.includes('jupiter') ||
    bodyClassLower.includes('gas dwarf') ||
    bodyClassLower.includes('sub-neptune');
  const isGasGiant = !isMoon && (isClassGiant || (planet.gasFrac ?? 0) >= 0.015 || planet.massEarth >= 15);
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

  const bodyKey = isMoon
    ? `${moon?.id || moon?.name || 'moon'}_${moon?.radiusKm}_${moon?.surfaceTempK}`
    : `${planet.planetClass}_${planet.a}_${planet.radiusEarth}_${planet.massEarth}_${planet.surfaceTempK}`;
  let seed = 1337;
  for (let i = 0; i < bodyKey.length; i++) {
    seed = (seed * 31 + bodyKey.charCodeAt(i)) >>> 0;
  }
  const colorPrng = createPrng(seed ^ 0x6c8e9cf5);

  const isHotDryWorldWithDaysideMelt = !isNoSurface && !hasLiquid && !isIcyWorld && Tbase >= 520;
  const rawSeaPalette = getSolventSeaPalette(
    isMoltenWorld || isHotDryWorldWithDaysideMelt ? 'Silicate Magma' : hydro?.solvent
  );
  const seaHue = (colorPrng() - 0.5) * 11;
  const seaSat = 0.93 + colorPrng() * 0.14;
  const seaLit = 0.94 + colorPrng() * 0.12;
  const seaWarmth = (colorPrng() - 0.5) * 6;
  const seaPalette: SolventSeaPalette = {
    ...rawSeaPalette,
    trenchRgb: perturbRgbSlightly(rawSeaPalette.trenchRgb, seaHue, seaSat, seaLit, seaWarmth * 0.6),
    deepRgb: perturbRgbSlightly(rawSeaPalette.deepRgb, seaHue, seaSat, seaLit, seaWarmth),
    shallowRgb: perturbRgbSlightly(
      rawSeaPalette.shallowRgb,
      seaHue + (colorPrng() - 0.5) * 4,
      seaSat,
      seaLit,
      seaWarmth
    ),
    horizonTopHex: perturbHexSlightly(rawSeaPalette.horizonTopHex, seaHue, seaSat, seaLit, seaWarmth),
    horizonBotHex: perturbHexSlightly(
      rawSeaPalette.horizonBotHex,
      seaHue,
      seaSat,
      seaLit,
      seaWarmth * 0.7
    ),
  };

  const hasBiosphere = Boolean(!isNoSurface && normalizeBiosphereDescription(hydro?.biosphere));
  const tidalW = (activeBody as { tidalW?: number }).tidalW ?? 0;

  const rawCompositionPalette = deriveCrustCompositionPalette({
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

  const crustHue = (colorPrng() - 0.5) * 13;
  const crustSat = 0.92 + colorPrng() * 0.16;
  const crustLit = 0.94 + colorPrng() * 0.12;
  const crustWarm = (colorPrng() - 0.5) * 8;
  const pHex = (hex: string, mult = 1.0) =>
    perturbHexSlightly(
      hex,
      (crustHue + (colorPrng() - 0.5) * 4) * mult,
      1 + (crustSat - 1) * mult,
      (crustLit + (colorPrng() - 0.5) * 0.04) * mult + (1 - mult),
      crustWarm * mult
    );
  const compositionPalette = {
    lowlandHex: pHex(rawCompositionPalette.lowlandHex),
    plateauHex: (
      pHex(rawCompositionPalette.alluvialHex),
      pHex(rawCompositionPalette.basinHex),
      pHex(rawCompositionPalette.steppeHex),
      pHex(rawCompositionPalette.aridHex),
      pHex(rawCompositionPalette.duneHex),
      pHex(rawCompositionPalette.plateauHex)
    ),
    iceHex: (
      pHex(rawCompositionPalette.mountainHex),
      pHex(rawCompositionPalette.peakHex, 0.45),
      pHex(rawCompositionPalette.tundraHex),
      pHex(rawCompositionPalette.iceHex, 0.45)
    ),
    cryoPlainsHex: pHex(rawCompositionPalette.cryoPlainsHex, 0.5),
    basaltHex: pHex(rawCompositionPalette.basaltHex, 0.8),
  };

  const rawFloraPalette = getFloraPigmentPalette(
    hasBiosphere,
    seaPalette.solventKey,
    starTeff,
    rawCompositionPalette
  );
  const floraHue = (colorPrng() - 0.5) * 12;
  const floraSat = 0.92 + colorPrng() * 0.16;
  const floraLit = 0.94 + colorPrng() * 0.12;
  const floraPalette = rawFloraPalette.hasAnyLife
    ? {
        ...rawFloraPalette,
        plainsHex: perturbHexSlightly(rawFloraPalette.plainsHex, floraHue, floraSat, floraLit),
        woodlandHex: perturbHexSlightly(
          rawFloraPalette.woodlandHex,
          floraHue + (colorPrng() - 0.5) * 4,
          floraSat,
          floraLit
        ),
      }
    : rawFloraPalette;

  const sudarskyClass = !isMoon ? planet.sudarskyClass : null;
  const { palette: rawAtmoPalette, opacity: cloudOpacity } = deriveAtmosphereAndCloudPalette(
    activeBody.pressureBar,
    activeBody.gases || {},
    isGasGiant,
    isIceGiant,
    isSupercritical,
    isMoltenWorld,
    sudarskyClass,
    Tbase,
    starTeff,
    activeBody.gravityG,
    hasLiquid
  );
  const atmoMult = isNoSurface ? 1.0 : 0.4;
  const ggHue = (colorPrng() - 0.5) * 15 * atmoMult;
  const ggSat = 1.0 + (colorPrng() - 0.5) * 0.18 * atmoMult;
  const ggLit = 1.0 + (colorPrng() - 0.5) * 0.12 * atmoMult;
  const ggWarm = (colorPrng() - 0.5) * 10 * atmoMult;
  const atmospherePalette: AtmosphereCloudPalette = {
    ...rawAtmoPalette,
    atmoRgb: perturbRgbSlightly(rawAtmoPalette.atmoRgb, ggHue, ggSat, ggLit, ggWarm),
    bandLightRgb: perturbRgbSlightly(
      rawAtmoPalette.bandLightRgb,
      ggHue + (colorPrng() - 0.5) * 6 * atmoMult,
      ggSat,
      ggLit + (colorPrng() - 0.5) * 0.05 * atmoMult,
      ggWarm * 0.8
    ),
    bandDarkRgb: perturbRgbSlightly(
      rawAtmoPalette.bandDarkRgb,
      ggHue + (colorPrng() - 0.5) * 6 * atmoMult,
      ggSat * (0.96 + colorPrng() * 0.08),
      ggLit + (colorPrng() - 0.5) * 0.06 * atmoMult,
      ggWarm
    ),
    cloudRgb: perturbRgbSlightly(
      rawAtmoPalette.cloudRgb,
      ggHue * 0.6,
      ggSat,
      ggLit,
      ggWarm * 0.5
    ),
  };

  let baseColorHex = compositionPalette.lowlandHex;
  let secondColorHex = compositionPalette.plateauHex;
  let oceanColorHex = rgbToHex(lerpRgbTuple(seaPalette.deepRgb, seaPalette.shallowRgb, 0.35));
  let iceCapColorHex = compositionPalette.iceHex;
  let cloudColorHex = rgbToHex(atmospherePalette.cloudRgb);
  let atmosphereColorHex = rgbToHex(atmospherePalette.atmoRgb);

  if (isNoSurface || isGasGiant || isIceGiant || isSupercritical) {
    baseColorHex = rgbToHex(atmospherePalette.bandLightRgb);
    secondColorHex = rgbToHex(atmospherePalette.bandDarkRgb);
  } else if (isMoltenWorld) {
    baseColorHex = compositionPalette.basaltHex;
    secondColorHex = compositionPalette.plateauHex;
    oceanColorHex = rgbToHex(seaPalette.shallowRgb);
  } else if (isIcyWorld) {
    baseColorHex = compositionPalette.cryoPlainsHex;
    secondColorHex = compositionPalette.iceHex;
  } else if (hasBiosphere && floraPalette.hasAnyLife) {
    baseColorHex = floraPalette.plainsHex;
    secondColorHex = lerpHex(floraPalette.woodlandHex, compositionPalette.plateauHex, 0.35);
  }

  if (!isMoon && planet.customPalette) {
    const cp = planet.customPalette;
    const isHex = (h: string | undefined): h is string => Boolean(h && /^#[0-9a-fA-F]{6}$/.test(h));
    if (isHex(cp.landLowHex)) baseColorHex = cp.landLowHex;
    if (isHex(cp.landHighHex)) secondColorHex = cp.landHighHex;
    if (isHex(cp.oceanShallowHex)) oceanColorHex = cp.oceanShallowHex;
    else if (isHex(cp.oceanDeepHex)) oceanColorHex = cp.oceanDeepHex;
    if (isHex(cp.iceHex)) iceCapColorHex = cp.iceHex;
    if (isHex(cp.cloudHex)) cloudColorHex = cp.cloudHex;
    if (isHex(cp.atmoHex)) atmosphereColorHex = cp.atmoHex;
  }

  const pBar = activeBody.pressureBar ?? 0;
  const atmosphereOpacity = isNoSurface
    ? 0.38
    : pBar >= 0.05
    ? Math.max(0.18, Math.min(0.62, 0.18 + Math.log1p(pBar) * 0.24))
    : 0;

  return {
    baseColorHex,
    secondColorHex,
    oceanColorHex,
    iceCapColorHex,
    cloudColorHex,
    cloudOpacity,
    atmosphereColorHex,
    atmosphereOpacity,
    oceanCoverage: coverageFrac,
    hasOcean: hasLiquid && !isMoltenWorld,
    hasLava: isMoltenWorld,
    hasClouds: !isNoSurface && cloudOpacity > 0.08 && !isMoltenWorld,
    isGasGiant,
    isIceGiant,
    isSupercritical,
    isIcyWorld,
    isMoltenWorld,
    hasBiosphere,
  };
}
