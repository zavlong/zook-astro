/**
 * Randomized palette pertubation, gas giant storm vortex specs, and tectonic plate
 * seeding helpers for `initSurfaceModelContext`.
 */

import type { RealisticHydrosphere } from '../../../../types/astrophysics';
import type {
  AtmosphereCloudPalette,
  CrustCompositionPalette,
  FloraPigmentPalette,
  SolventSeaPalette,
} from '../data/surfaceModelData';
import { deriveAtmosphereAndCloudPalette } from './surfaceAtmospherePalette';
import { getFloraPigmentPalette, getSolventSeaPalette } from './surfaceBioSolventPalette';
import { deriveCrustCompositionPalette } from './surfaceCrustPalette';
import { perturbHexSlightly, perturbRgbSlightly } from './surfaceMathUtils';
import type { GasGiantStormSpec, TectonicPlateCenter } from './surfaceModelContext';

export function buildRandomizedPalettes(params: {
  seed: number;
  colorPrng: () => number;
  hydro: RealisticHydrosphere | null | undefined;
  isNoSurface: boolean;
  isGasGiant: boolean;
  isIceGiant: boolean;
  isSupercritical: boolean;
  isMoltenWorld: boolean;
  isIcyWorld: boolean;
  hasLiquid: boolean;
  coverageFrac: number;
  Tbase: number;
  starTeff: number;
  rockFrac: number;
  iceFrac: number;
  densityGcm3: number;
  albedo: number;
  tidalW: number;
  pressureBar: number | null | undefined;
  gases: Record<string, number>;
  bodyClassLower: string;
  sudarskyClass: string | null | undefined;
  hasBiosphere: boolean;
}): {
  seaPalette: SolventSeaPalette;
  compositionPalette: CrustCompositionPalette;
  floraPalette: FloraPigmentPalette;
  atmospherePalette: AtmosphereCloudPalette;
  cloudOpacity: number;
} {
  const {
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
    rockFrac,
    iceFrac,
    densityGcm3,
    albedo,
    tidalW,
    pressureBar,
    gases,
    bodyClassLower,
    sudarskyClass,
    hasBiosphere,
  } = params;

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

  const rawCompositionPalette = deriveCrustCompositionPalette({
    rockFrac,
    iceFrac,
    densityGcm3,
    albedo,
    tidalW,
    pressureBar,
    gases,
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
  const pRgb = (rgb: [number, number, number], mult = 1.0) =>
    perturbRgbSlightly(
      rgb,
      (crustHue + (colorPrng() - 0.5) * 4) * mult,
      1 + (crustSat - 1) * mult,
      (crustLit + (colorPrng() - 0.5) * 0.04) * mult + (1 - mult),
      crustWarm * mult
    );

  const compositionPalette: CrustCompositionPalette = {
    ...rawCompositionPalette,
    craterlandHex: pHex(rawCompositionPalette.craterlandHex),
    alluvialHex: pHex(rawCompositionPalette.alluvialHex),
    lowlandHex: pHex(rawCompositionPalette.lowlandHex),
    basinHex: pHex(rawCompositionPalette.basinHex),
    steppeHex: pHex(rawCompositionPalette.steppeHex),
    aridHex: pHex(rawCompositionPalette.aridHex),
    duneHex: pHex(rawCompositionPalette.duneHex),
    plateauHex: pHex(rawCompositionPalette.plateauHex),
    mountainHex: pHex(rawCompositionPalette.mountainHex),
    peakHex: pHex(rawCompositionPalette.peakHex, 0.45),
    tundraHex: pHex(rawCompositionPalette.tundraHex),
    iceHex: pHex(rawCompositionPalette.iceHex, 0.45),
    cryoPlainsHex: pHex(rawCompositionPalette.cryoPlainsHex, 0.5),
    basaltHex: pHex(rawCompositionPalette.basaltHex, 0.8),
    lowlandRgb: pRgb(rawCompositionPalette.lowlandRgb),
    plateauRgb: pRgb(rawCompositionPalette.plateauRgb),
    mountainRgb: pRgb(rawCompositionPalette.mountainRgb),
    peakRgb: pRgb(rawCompositionPalette.peakRgb, 0.45),
  };

  const rawFloraPalette = getFloraPigmentPalette(
    hasBiosphere,
    seaPalette.solventKey,
    starTeff,
    compositionPalette
  );
  const floraHue = (colorPrng() - 0.5) * 12;
  const floraSat = 0.92 + colorPrng() * 0.16;
  const floraLit = 0.94 + colorPrng() * 0.12;
  const floraPalette: FloraPigmentPalette = rawFloraPalette.hasAnyLife
    ? {
        ...rawFloraPalette,
        plainsHex: perturbHexSlightly(rawFloraPalette.plainsHex, floraHue, floraSat, floraLit),
        woodlandHex: perturbHexSlightly(
          rawFloraPalette.woodlandHex,
          floraHue + (colorPrng() - 0.5) * 4,
          floraSat,
          floraLit
        ),
        taigaHex: perturbHexSlightly(
          rawFloraPalette.taigaHex,
          floraHue + (colorPrng() - 0.5) * 4,
          floraSat,
          floraLit
        ),
        marshHex: perturbHexSlightly(
          rawFloraPalette.marshHex,
          floraHue + (colorPrng() - 0.5) * 4,
          floraSat,
          floraLit
        ),
        lowRgb: perturbRgbSlightly(rawFloraPalette.lowRgb, floraHue, floraSat, floraLit),
        highRgb: perturbRgbSlightly(rawFloraPalette.highRgb, floraHue, floraSat, floraLit),
      }
    : rawFloraPalette;

  const { palette: rawAtmoPalette, opacity: cloudOpacity } = deriveAtmosphereAndCloudPalette(
    pressureBar,
    gases,
    isGasGiant,
    isIceGiant,
    isSupercritical,
    isMoltenWorld,
    sudarskyClass,
    Tbase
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
    cloudRgb: perturbRgbSlightly(rawAtmoPalette.cloudRgb, ggHue * 0.6, ggSat, ggLit, ggWarm * 0.5),
  };

  return { seaPalette, compositionPalette, floraPalette, atmospherePalette, cloudOpacity };
}

export function buildGasGiantStormSpecs(
  isNoSurface: boolean,
  colorPrng: () => number
): {
  ggBandFreqScale: number;
  ggBandPhase: number;
  ggStorms: GasGiantStormSpec[];
} {
  const ggBandFreqScale = 0.88 + colorPrng() * 0.24;
  const ggBandPhase = colorPrng() * Math.PI * 2;
  const ggPrimaryLat = (colorPrng() < 0.5 ? -1 : 1) * (15 + colorPrng() * 13);
  const ggPrimaryLon = (colorPrng() - 0.5) * 260;
  const ggPrimaryWakeDir = colorPrng() < 0.5 ? 1 : -1;

  const ggStorms: GasGiantStormSpec[] = isNoSurface
    ? [
        {
          lat: ggPrimaryLat,
          lon: ggPrimaryLon,
          rxLon: 16.5 + colorPrng() * 6.5,
          ryLat: 8.2 + colorPrng() * 3.2,
          isGreatOval: true,
          spinDir: ggPrimaryLat >= 0 ? -1 : 1,
          wakeDir: ggPrimaryWakeDir,
          strength: 1.0,
        },
        {
          lat: -Math.sign(ggPrimaryLat) * (24 + colorPrng() * 16),
          lon: ((ggPrimaryLon + 115 + colorPrng() * 130 + 540) % 360) - 180,
          rxLon: 10.5 + colorPrng() * 4.5,
          ryLat: 5.8 + colorPrng() * 2.2,
          isGreatOval: true,
          spinDir: ggPrimaryLat >= 0 ? 1 : -1,
          wakeDir: -ggPrimaryWakeDir,
          strength: 0.86,
        },
        {
          lat: (colorPrng() - 0.5) * 26,
          lon: ((ggPrimaryLon - 75 - colorPrng() * 60 + 540) % 360) - 180,
          rxLon: 8.5 + colorPrng() * 4.0,
          ryLat: 4.4 + colorPrng() * 1.8,
          isGreatOval: false,
          spinDir: 1,
          wakeDir: ggPrimaryWakeDir,
          strength: 0.78,
        },
        {
          lat: (colorPrng() < 0.5 ? -1 : 1) * (36 + colorPrng() * 16),
          lon: (colorPrng() - 0.5) * 320,
          rxLon: 8.0 + colorPrng() * 3.8,
          ryLat: 4.2 + colorPrng() * 1.8,
          isGreatOval: false,
          spinDir: -1,
          wakeDir: -ggPrimaryWakeDir,
          strength: 0.74,
        },
        {
          lat: (colorPrng() < 0.5 ? -1 : 1) * (10 + colorPrng() * 38),
          lon: (colorPrng() - 0.5) * 320,
          rxLon: 7.2 + colorPrng() * 3.5,
          ryLat: 3.8 + colorPrng() * 1.6,
          isGreatOval: false,
          spinDir: 1,
          wakeDir: ggPrimaryWakeDir,
          strength: 0.7,
        },
      ]
    : [];

  return { ggBandFreqScale, ggBandPhase, ggStorms };
}

export function buildTectonicPlateCenters(
  platesCount: number,
  hasLiquid: boolean,
  coverageFrac: number,
  prng: () => number
): TectonicPlateCenter[] {
  const plateCenters: TectonicPlateCenter[] = [];
  const targetContRatio =
    hasLiquid && coverageFrac < 0.92 ? Math.max(0.15, 1.0 - coverageFrac) : 0.45;
  for (let p = 0; p < platesCount; p++) {
    const u = prng() * 2 - 1;
    const theta = prng() * Math.PI * 2;
    const r = Math.sqrt(Math.max(0, 1 - u * u));
    const cx = r * Math.cos(theta);
    const cy = u;
    const cz = r * Math.sin(theta);
    const rx = prng() - 0.5;
    const ry = prng() - 0.5;
    const rz = prng() - 0.5;
    const dot = rx * cx + ry * cy + rz * cz;
    const tx = rx - dot * cx;
    const ty = ry - dot * cy;
    const tz = rz - dot * cz;
    const tLen = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
    const isCont = p < Math.max(1, Math.round(platesCount * targetContRatio));
    plateCenters.push({
      cx,
      cy,
      cz,
      vx: tx / tLen,
      vy: ty / tLen,
      vz: tz / tLen,
      isContinental: isCont,
      baseBuoyancy: isCont ? 0.09 + prng() * 0.06 : -0.09 - prng() * 0.06,
    });
  }
  return plateCenters;
}
