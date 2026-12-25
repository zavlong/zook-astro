/**
 * Derives solid crust/regolith mineral palettes from bulk composition,
 * tidal heating, atmospheric chemistry, and volatile state.
 */

import type { CrustCompositionPalette } from '../data/surfaceModelData';
import { lerpHex, lerpRgbTuple, rgbToHex } from './surfaceMathUtils';

export interface CrustPaletteParams {
  rockFrac: number;
  iceFrac: number;
  densityGcm3: number;
  albedo: number;
  tidalW: number;
  pressureBar: number | null | undefined;
  gases: Record<string, number>;
  solventKey: string;
  coverageFrac: number;
  Tbase: number;
  bodyClassLower: string;
  isIcyWorld: boolean;
  isMoltenWorld: boolean;
  hasBiosphere: boolean;
}

/**
 * Derives the solid crust/regolith mineral color palette from the planet's or moon's
 * bulk physical composition (rockFrac, iceFrac, densityGcm3, gases, tidal heating, temperature, and class).
 */
export function deriveCrustCompositionPalette(params: CrustPaletteParams): CrustCompositionPalette {
  const {
    rockFrac,
    iceFrac,
    densityGcm3,
    tidalW,
    pressureBar,
    gases,
    solventKey,
    coverageFrac,
    Tbase,
    bodyClassLower,
    isIcyWorld,
    isMoltenWorld,
    hasBiosphere,
  } = params;
  const pBar = pressureBar ?? 0;

  // 1. Io-like / Tidally Heated Sulfur-Silicate Allotrope Worlds
  const isSulfurVolcanic =
    !isMoltenWorld &&
    (bodyClassLower.includes('io') ||
      bodyClassLower.includes('sulfur') ||
      (tidalW >= 0.22 && iceFrac < 0.14 && Tbase < 680) ||
      ((gases.SO2 || 0) > 0.025 && pBar < 2.5 && !isIcyWorld));

  if (isSulfurVolcanic) {
    const lowRgb: [number, number, number] = [214, 165, 38];
    const platRgb: [number, number, number] = [166, 78, 24];
    const mtnRgb: [number, number, number] = [78, 60, 42];
    const peakRgb: [number, number, number] = [242, 222, 96];
    return {
      compositionLabel: 'Sulfur Allotrope & Silicate Crust (S8 / SO2 Frost)',
      craterlandHex: '#b8821e',
      alluvialHex: '#cfa028',
      lowlandHex: '#d6a526',
      basinHex: '#c48c20',
      steppeHex: '#b5781c',
      aridHex: '#d9aa2b',
      duneHex: '#e6c338',
      plateauHex: '#a64e18',
      mountainHex: '#4e3c2a',
      peakHex: '#f2de60',
      tundraHex: '#c79c30',
      iceHex: '#f5e884',
      cryoPlainsHex: '#ebd96a',
      basaltHex: '#332419',
      lowlandRgb: lowRgb,
      plateauRgb: platRgb,
      mountainRgb: mtnRgb,
      peakRgb,
      iceEjectaBoost: 0.15,
    };
  }

  // 2. Iron-Rich / Core-Dominated / Mercury-like Metallic Silicate Worlds
  const isAmmoniaWorld =
    solventKey === 'NH3-H2O' ||
    bodyClassLower.includes('ammonia') ||
    ((gases.NH3 || 0) >= 0.005 && Tbase < 265);

  const isIronRich =
    !isAmmoniaWorld &&
    (bodyClassLower.includes('iron') ||
      bodyClassLower.includes('core') ||
      bodyClassLower.includes('mercury') ||
      (iceFrac < 0.05 && (densityGcm3 >= 6.0 || (densityGcm3 >= 5.25 && pBar < 0.05))));

  if (isIronRich) {
    const metalFactor = Math.max(0, Math.min(1, (densityGcm3 - 5.1) / 2.4));
    const lowRgb = lerpRgbTuple([88, 92, 102], [72, 78, 90], metalFactor);
    const platRgb = lerpRgbTuple([66, 70, 79], [54, 59, 69], metalFactor);
    const mtnRgb = lerpRgbTuple([50, 54, 62], [40, 44, 52], metalFactor);
    const peakRgb = lerpRgbTuple([124, 132, 145], [142, 152, 168], metalFactor);
    return {
      compositionLabel: 'Iron-Rich Metallic Silicate & Graphite Regolith',
      craterlandHex: rgbToHex(lerpRgbTuple([70, 74, 83], [58, 63, 73], metalFactor)),
      alluvialHex: rgbToHex(lerpRgbTuple([78, 82, 92], [65, 71, 82], metalFactor)),
      lowlandHex: rgbToHex(lowRgb),
      basinHex: rgbToHex(lerpRgbTuple([74, 78, 88], [62, 68, 78], metalFactor)),
      steppeHex: rgbToHex(lerpRgbTuple([82, 86, 95], [68, 74, 86], metalFactor)),
      aridHex: rgbToHex(lerpRgbTuple([92, 96, 106], [78, 84, 96], metalFactor)),
      duneHex: rgbToHex(lerpRgbTuple([102, 107, 118], [88, 95, 108], metalFactor)),
      plateauHex: rgbToHex(platRgb),
      mountainHex: rgbToHex(mtnRgb),
      peakHex: rgbToHex(peakRgb),
      tundraHex: '#5a606e',
      iceHex: '#cbd5e1',
      cryoPlainsHex: '#94a3b8',
      basaltHex: '#24272e',
      lowlandRgb: lowRgb,
      plateauRgb: platRgb,
      mountainRgb: mtnRgb,
      peakRgb,
      iceEjectaBoost: 0.25,
    };
  }

  // 3. Tholin-Stained Cryo-Organic, Ammonia-Water & Hydrocarbon Worlds
  const hasNonTholinSea = coverageFrac > 0 && solventKey !== 'CH4-C2H6' && solventKey !== 'NH3-H2O';
  const isTholinCryo =
    isAmmoniaWorld ||
    (!hasNonTholinSea &&
      (solventKey === 'CH4-C2H6' ||
        bodyClassLower.includes('titan') ||
        bodyClassLower.includes('methane') ||
        ((isIcyWorld || Tbase < 150) &&
          ((gases.CH4 || 0) >= 0.01 || (Tbase < 115 && iceFrac >= 0.15)))));

  if (isTholinCryo) {
    const lowRgb: [number, number, number] = [166, 98, 54];
    const platRgb: [number, number, number] = [184, 118, 66];
    const mtnRgb: [number, number, number] = [102, 56, 34];
    const peakRgb: [number, number, number] = [214, 139, 82];
    return {
      compositionLabel: isAmmoniaWorld
        ? 'Tholin-Coated Ammonia-Water Ice & Cryo-Organic Crust (NH3-H2O / Tholins)'
        : 'Tholin-Stained Cryo-Organic & Hydrocarbon Ice Crust',
      craterlandHex: '#7d462d',
      alluvialHex: '#8c502e',
      lowlandHex: '#a66236',
      basinHex: '#945630',
      steppeHex: '#874d2c',
      aridHex: '#9e5e35',
      duneHex: '#693e23',
      plateauHex: '#b87642',
      mountainHex: '#663822',
      peakHex: '#d68b52',
      tundraHex: '#8f4f2b',
      iceHex: '#c4743d',
      cryoPlainsHex: '#b26230',
      basaltHex: '#3b2114',
      lowlandRgb: lowRgb,
      plateauRgb: platRgb,
      mountainRgb: mtnRgb,
      peakRgb,
      iceEjectaBoost: 0.22,
    };
  }

  // 4. Icy Worlds & High Ice-Fraction Worlds
  if (isIcyWorld || iceFrac >= 0.15) {
    const icePurity = Math.max(0, Math.min(1, (iceFrac - 0.12) / 0.52));
    const rockDarkness = Math.max(0, Math.min(1, (3.4 - densityGcm3) / 1.5));
    const lowRgb = lerpRgbTuple([132, 114, 96], [98, 88, 78], rockDarkness);
    const platRgb = lerpRgbTuple([112, 95, 78], [82, 73, 65], rockDarkness);
    const mtnRgb = lerpRgbTuple([88, 76, 66], [66, 59, 53], rockDarkness);
    const peakRgb = lerpRgbTuple([216, 232, 246], [245, 250, 255], icePurity);

    return {
      compositionLabel:
        icePurity >= 0.65
          ? `Pure Crystalline Water-Ice Shell (${Math.round(iceFrac * 100)}% Ice / ${Math.round(rockFrac * 100)}% Rock)`
          : `Silicate-Ice Cryo-Regolith Mix (${Math.round(iceFrac * 100)}% Ice / ${Math.round(rockFrac * 100)}% Rock)`,
      craterlandHex: rgbToHex(lerpRgbTuple([104, 92, 80], [78, 70, 63], rockDarkness)),
      alluvialHex: rgbToHex(lerpRgbTuple([116, 100, 84], [88, 78, 70], rockDarkness)),
      lowlandHex: rgbToHex(lowRgb),
      basinHex: rgbToHex(lerpRgbTuple([98, 85, 74], [74, 66, 60], rockDarkness)),
      steppeHex: rgbToHex(lerpRgbTuple([122, 105, 88], [92, 82, 74], rockDarkness)),
      aridHex: rgbToHex(lerpRgbTuple([138, 118, 96], [106, 94, 82], rockDarkness)),
      duneHex: rgbToHex(lerpRgbTuple([152, 130, 104], [118, 104, 90], rockDarkness)),
      plateauHex: rgbToHex(platRgb),
      mountainHex: rgbToHex(mtnRgb),
      peakHex: rgbToHex(peakRgb),
      tundraHex: rgbToHex(lerpRgbTuple([110, 96, 84], [84, 76, 68], rockDarkness)),
      iceHex: lerpHex('#c4d8eb', '#eaf4fc', icePurity),
      cryoPlainsHex: lerpHex('#b0c4d8', '#dfeefb', icePurity),
      basaltHex: '#2e2925',
      lowlandRgb: lowRgb,
      plateauRgb: platRgb,
      mountainRgb: mtnRgb,
      peakRgb,
      iceEjectaBoost: 0.65 + 0.35 * (1 - icePurity),
    };
  }

  // 5. Oxidized Ferric / Hematite Regolith
  const isFerricMarsLike =
    bodyClassLower.includes('mars') ||
    bodyClassLower.includes('ferric') ||
    (!hasBiosphere &&
      !isMoltenWorld &&
      iceFrac < 0.12 &&
      (gases.CO2 || 0) >= 0.25 &&
      pBar >= 0.001 &&
      pBar < 1.8 &&
      coverageFrac < 0.3);

  if (isFerricMarsLike) {
    const lowRgb: [number, number, number] = [178, 92, 55];
    const platRgb: [number, number, number] = [126, 58, 36];
    const mtnRgb: [number, number, number] = [92, 46, 34];
    const peakRgb: [number, number, number] = [226, 198, 184];
    return {
      compositionLabel: 'Oxidized Ferric Iron-Oxide (Fe2O3 Hematite) Regolith',
      craterlandHex: '#944a2e',
      alluvialHex: '#a85534',
      lowlandHex: '#b25c37',
      basinHex: '#a35230',
      steppeHex: '#9c4e2d',
      aridHex: '#bd653c',
      duneHex: '#cf7446',
      plateauHex: '#7e3a24',
      mountainHex: '#5c2e22',
      peakHex: '#e2c6b8',
      tundraHex: '#965840',
      iceHex: '#eddcd2',
      cryoPlainsHex: '#d9bfb2',
      basaltHex: '#381e17',
      lowlandRgb: lowRgb,
      plateauRgb: platRgb,
      mountainRgb: mtnRgb,
      peakRgb,
      iceEjectaBoost: 0.2,
    };
  }

  // 6. Venusian Dense CO2 Sulfuric-Weathered Basalt Crust
  const isVenusianBasalt =
    !isMoltenWorld &&
    (bodyClassLower.includes('venus') || ((gases.CO2 || 0) >= 0.5 && pBar >= 3.0 && Tbase >= 400));

  if (isVenusianBasalt) {
    const lowRgb: [number, number, number] = [132, 96, 52];
    const platRgb: [number, number, number] = [104, 74, 40];
    const mtnRgb: [number, number, number] = [74, 52, 30];
    const peakRgb: [number, number, number] = [188, 158, 92];
    return {
      compositionLabel: 'Sulfur-Weathered Mafic Basalt & Pyrite-Seated Highlands',
      craterlandHex: '#694b2a',
      alluvialHex: '#7a5832',
      lowlandHex: '#846034',
      basinHex: '#75542e',
      steppeHex: '#6e4e2b',
      aridHex: '#8f6939',
      duneHex: '#9e7640',
      plateauHex: '#684a28',
      mountainHex: '#4a341e',
      peakHex: '#bc9e5c',
      tundraHex: '#785832',
      iceHex: '#cbb278',
      cryoPlainsHex: '#b59b64',
      basaltHex: '#2e2012',
      lowlandRgb: lowRgb,
      plateauRgb: platRgb,
      mountainRgb: mtnRgb,
      peakRgb,
      iceEjectaBoost: 0.1,
    };
  }

  // 7. Carbonaceous / Graphite-Chondrite / Low-Density Dark Silicate Worlds
  const isCarbonaceous =
    bodyClassLower.includes('carbon') ||
    bodyClassLower.includes('carbide') ||
    bodyClassLower.includes('chondrit') ||
    (iceFrac < 0.08 && densityGcm3 < 3.62);

  if (isCarbonaceous) {
    const lowRgb: [number, number, number] = [84, 76, 70];
    const platRgb: [number, number, number] = [66, 60, 55];
    const mtnRgb: [number, number, number] = [50, 45, 42];
    const peakRgb: [number, number, number] = [138, 128, 120];
    return {
      compositionLabel: 'Carbonaceous Chondrite & Graphite-Silicate Regolith',
      craterlandHex: '#47403b',
      alluvialHex: '#524a44',
      lowlandHex: '#544c46',
      basinHex: '#4d4540',
      steppeHex: '#59504a',
      aridHex: '#635952',
      duneHex: '#6e635b',
      plateauHex: '#423c37',
      mountainHex: '#322d2a',
      peakHex: '#8a8078',
      tundraHex: '#5e5752',
      iceHex: '#cbd5e1',
      cryoPlainsHex: '#94908b',
      basaltHex: '#211d1b',
      lowlandRgb: lowRgb,
      plateauRgb: platRgb,
      mountainRgb: mtnRgb,
      peakRgb,
      iceEjectaBoost: 0.2,
    };
  }

  // 8. Airless Lunar Anorthosite-Basalt Regolith
  if (pBar < 0.005 && !isMoltenWorld) {
    const feTint = Math.max(0, Math.min(1, (densityGcm3 - 3.3) / 1.8));
    const lowRgb = lerpRgbTuple([134, 132, 128], [102, 100, 98], feTint);
    const platRgb = lerpRgbTuple([112, 110, 106], [84, 82, 80], feTint);
    const mtnRgb = lerpRgbTuple([92, 90, 88], [68, 67, 66], feTint);
    const peakRgb = lerpRgbTuple([182, 180, 176], [154, 152, 148], feTint);
    return {
      compositionLabel: 'Anorthosite Highland & Flood-Basalt Mare Regolith',
      craterlandHex: rgbToHex(lerpRgbTuple([118, 116, 112], [88, 87, 85], feTint)),
      alluvialHex: rgbToHex(lerpRgbTuple([96, 95, 92], [74, 73, 72], feTint)),
      lowlandHex: rgbToHex(lowRgb),
      basinHex: rgbToHex(lerpRgbTuple([88, 87, 85], [68, 67, 66], feTint)),
      steppeHex: rgbToHex(lerpRgbTuple([124, 122, 118], [94, 92, 90], feTint)),
      aridHex: rgbToHex(lerpRgbTuple([138, 136, 130], [106, 104, 100], feTint)),
      duneHex: rgbToHex(lerpRgbTuple([148, 146, 140], [116, 114, 110], feTint)),
      plateauHex: rgbToHex(platRgb),
      mountainHex: rgbToHex(mtnRgb),
      peakHex: rgbToHex(peakRgb),
      tundraHex: '#787672',
      iceHex: '#dce6f2',
      cryoPlainsHex: '#b8c0c8',
      basaltHex: '#2b2a29',
      lowlandRgb: lowRgb,
      plateauRgb: platRgb,
      mountainRgb: mtnRgb,
      peakRgb,
      iceEjectaBoost: 0.35,
    };
  }

  // 9. Standard Terrestrial Silicate Crust
  const maficFactor = Math.max(0, Math.min(1, (densityGcm3 - 4.0) / 1.4));
  const lowRgb = lerpRgbTuple([152, 124, 90], [126, 104, 82], maficFactor);
  const platRgb = lerpRgbTuple([142, 92, 54], [114, 78, 52], maficFactor);
  const mtnRgb = lerpRgbTuple([104, 92, 88], [82, 76, 74], maficFactor);
  const peakRgb: [number, number, number] = [237, 242, 247];

  return {
    compositionLabel:
      maficFactor > 0.65
        ? `Fe-Mg Mafic Basalt & Silicate Crust (${densityGcm3.toFixed(2)} g/cm³)`
        : `Felsic-Granitic & Silicate Continental Crust (${densityGcm3.toFixed(2)} g/cm³)`,
    craterlandHex: rgbToHex(lerpRgbTuple([104, 98, 92], [86, 84, 82], maficFactor)),
    alluvialHex: rgbToHex(lerpRgbTuple([118, 98, 76], [98, 84, 68], maficFactor)),
    lowlandHex: rgbToHex(lowRgb),
    basinHex: rgbToHex(lerpRgbTuple([132, 106, 78], [108, 90, 70], maficFactor)),
    steppeHex: rgbToHex(lerpRgbTuple([120, 98, 78], [98, 82, 68], maficFactor)),
    aridHex: rgbToHex(lerpRgbTuple([164, 128, 72], [142, 112, 66], maficFactor)),
    duneHex: rgbToHex(lerpRgbTuple([202, 158, 82], [176, 138, 76], maficFactor)),
    plateauHex: rgbToHex(platRgb),
    mountainHex: rgbToHex(mtnRgb),
    peakHex: '#edf2f7',
    tundraHex: '#706b63',
    iceHex: '#dce8f5',
    cryoPlainsHex: '#c8d3e0',
    basaltHex: '#261914',
    lowlandRgb: lowRgb,
    plateauRgb: platRgb,
    mountainRgb: mtnRgb,
    peakRgb,
    iceEjectaBoost: iceFrac > 0.05 ? 0.35 : 0.15,
  };
}
