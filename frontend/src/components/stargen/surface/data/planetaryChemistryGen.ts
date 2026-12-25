/**
 * Planetary surface, interior layer & bulk elemental geochemistry derivation.
 */

import type { RealisticPlanetBody } from '../../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type { SurfaceTelemetrySummary } from '../../../../core/api/surfaceApi';
import { PlanetarySurfaceModel, generatePlanetarySurfaceModel } from '../surfaceGenMath';
import type {
  GeoActivityLevel,
  InteriorLayerRow,
  PlanetaryChemistryProfile,
  SurfaceChemicalRow,
} from './planetaryChemistryTypes';
import { normalizeElements, normalizeRows, seededNoise } from './planetaryChemistryTypes';
import { deriveGasGiantChemistryProfile } from './planetaryChemistryGasGiant';

function getLiquidRowInfo(
  key: string,
  isPerchlorateBrine: boolean,
  isSalineBrine: boolean
): { name: string; formula: string; color: string; shortName: string } {
  switch (key) {
    case 'NH3-H2O':
      return { name: 'Liquid Ammonia & Water', formula: 'NH₃ / H₂O', color: '#818cf8', shortName: 'Ammonia' };
    case 'CH4-C2H6':
      return { name: 'Liquid Methane & Ethane', formula: 'CH₄ / C₂H₆', color: '#d97706', shortName: 'Methane' };
    case 'H2SO4':
      return { name: 'Liquid Sulfuric Acid', formula: 'H₂SO₄', color: '#eab308', shortName: 'Sulfuric Acid' };
    case 'SO2':
      return { name: 'Liquid Sulfur Dioxide', formula: 'SO₂', color: '#facc15', shortName: 'Liquid SO₂' };
    case 'CO2':
      return { name: 'Liquid Carbon Dioxide', formula: 'CO₂', color: '#38bdf8', shortName: 'Liquid CO₂' };
    case 'H2O + CO2':
      return { name: 'Carbonated Liquid Water', formula: 'H₂O / CO₂', color: '#0ea5e9', shortName: 'Water' };
    default:
      if (isPerchlorateBrine) {
        return {
          name: 'Perchlorate-Brine Liquid Water',
          formula: 'H₂O / Mg(ClO₄)₂ / CaCl₂',
          color: '#0ea5e9',
          shortName: 'Brine Water',
        };
      }
      if (isSalineBrine) {
        return {
          name: 'Saline Brine Liquid Water',
          formula: 'H₂O / NaCl / MgSO₄',
          color: '#0ea5e9',
          shortName: 'Brine Water',
        };
      }
      return { name: 'Liquid Water', formula: 'H₂O', color: '#0ea5e9', shortName: 'Water' };
  }
}

export function derivePlanetaryChemistryProfile(
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null,
  model?: PlanetarySurfaceModel | SurfaceTelemetrySummary | null
): PlanetaryChemistryProfile {
  const surfModel = model || generatePlanetarySurfaceModel(planet, moon);
  const isMoon = Boolean(moon);
  const activeBody = moon || planet;
  const seed = surfModel.seed || 1337;

  const rockFrac = Math.max(0, Math.min(1, activeBody.rockFrac ?? 1));
  const iceFrac = Math.max(0, Math.min(1, activeBody.iceFrac ?? 0));
  const gasFrac = Math.max(0, Math.min(1, activeBody.gasFrac ?? 0));
  const density = activeBody.densityGcm3 ?? 5.0;
  const massEarth = activeBody.massEarth || (isMoon && moon ? moon.massLunar * 0.0123 : 1.0);
  const radiusKm = isMoon && moon ? moon.radiusKm : Math.round((planet.radiusEarth || 1) * 6371);
  const gravityG = Math.max(0.01, activeBody.gravityG || 0.2);
  const Tsurf = activeBody.surfaceTempK || activeBody.T_eq || 288;
  const pBar = activeBody.pressureBar ?? 0;
  const hydro = activeBody.hydrosphere;
  const mag = activeBody.magneticField;
  const tidalW = (activeBody as { tidalW?: number }).tidalW ?? 0;
  const bodyClassLower = (isMoon ? moon?.moonClass || '' : planet.planetClass || '').toLowerCase();

  const coreTempK = Math.round(
    surfModel.isGasGiant
      ? Math.min(45000, 14000 + Math.pow(massEarth, 0.5) * 2600 + Tsurf * 1.4)
      : Math.max(
          Tsurf + 250,
          Math.min(12000, 1200 + Math.pow(massEarth, 0.44) * 4000 + tidalW * 1500 + (density > 5.5 ? 600 : 0))
        )
  );

  if (surfModel.isGasGiant) {
    return deriveGasGiantChemistryProfile({
      planet,
      isMoon,
      isIceGiant: surfModel.isIceGiant,
      seed,
      rockFrac,
      iceFrac,
      gasFrac,
      radiusKm,
      Tsurf,
      coreTempK,
    });
  }

  const n1 = seededNoise(seed, 1);
  const n2 = seededNoise(seed, 2);
  const n3 = seededNoise(seed, 3);
  const n4 = seededNoise(seed, 4);

  const compLabel = surfModel.compositionPalette.compositionLabel;
  const solventKey = surfModel.seaPalette.solventKey;

  let gridLiquidWeight = 0;
  let gridIceWeight = 0;
  let gridRockWeight = 0;
  const biomeGrid =
    'biomeGrid' in surfModel && surfModel.biomeGrid instanceof Uint8Array ? surfModel.biomeGrid : null;
  const hasBiomeGrid = Boolean(!surfModel.isNoSurface && biomeGrid && biomeGrid.length === 360 * 180);
  if (hasBiomeGrid && biomeGrid) {
    for (let y = 0; y < 180; y++) {
      const cosLat = Math.max(0.05, Math.cos(((90 - y) * Math.PI) / 180));
      const rowOffset = y * 360;
      for (let x = 0; x < 360; x++) {
        const b = biomeGrid[rowOffset + x];
        if (b <= 2) gridLiquidWeight += cosLat;
        else if (b === 8 || b === 13 || b === 18 || b === 21) gridIceWeight += cosLat;
        else gridRockWeight += cosLat;
      }
    }
  }

  const totalGridWeight = Math.max(1e-5, gridLiquidWeight + gridIceWeight + gridRockWeight);
  const gridLiquidPct = (gridLiquidWeight / totalGridWeight) * 100;
  const hasNoExposedRock = hasBiomeGrid && !surfModel.isMoltenWorld && gridRockWeight / totalGridWeight < 0.01;

  const hasSurfaceLiquid = Boolean(
    !surfModel.isNoSurface &&
      !surfModel.isMoltenWorld &&
      (gridLiquidPct >= 0.5 ||
        (hydro &&
          (hydro.coveragePct ?? 0) > 0 &&
          hydro.solvent &&
          hydro.solvent !== 'None' &&
          !hydro.state?.toLowerCase().includes('subsurface')))
  );
  const surfaceCovPct = hasSurfaceLiquid
    ? Math.max(1, Math.min(100, Math.round(gridLiquidPct >= 0.5 ? gridLiquidPct : hydro?.coveragePct ?? 0)))
    : 0;

  const isSulfur = compLabel.includes('Sulfur Allotrope') || bodyClassLower.includes('io');
  const isIron = compLabel.includes('Iron-Rich') || bodyClassLower.includes('iron');
  const isCarbon = compLabel.includes('Carbonaceous') || bodyClassLower.includes('carbon');
  const isTholin =
    (!hasSurfaceLiquid || solventKey === 'CH4-C2H6') &&
    (compLabel.includes('Tholin') || solventKey === 'CH4-C2H6');
  const isFerric = compLabel.includes('Ferric') || bodyClassLower.includes('mars');
  const isVenusian = compLabel.includes('Sulfur-Weathered') || bodyClassLower.includes('venus');

  const hydroSolventLower = (hydro?.solvent || '').toLowerCase();
  const isPerchlorateBrineWorld =
    solventKey === 'H2O' && (hydroSolventLower.includes('perchlorate') || (hasSurfaceLiquid && Tsurf < 252));
  const isSalineBrineWorld =
    solventKey === 'H2O' &&
    !isPerchlorateBrineWorld &&
    (hydroSolventLower.includes('brine') || (hasSurfaceLiquid && Tsurf < 280));

  const liquidInfo = getLiquidRowInfo(solventKey, isPerchlorateBrineWorld, isSalineBrineWorld);
  const liquidShare = hasSurfaceLiquid ? Math.max(4, Math.min(82, surfaceCovPct * 0.78 + 3)) : 0;
  const solidScale = hasSurfaceLiquid ? Math.max(0.18, (100 - liquidShare) / 100) : 1.0;

  const withSurfaceLiquid = (solidRows: SurfaceChemicalRow[]): SurfaceChemicalRow[] => {
    const scaledSolids = solidRows.map((r) => ({ ...r, pct: Math.max(1, r.pct * solidScale) }));
    if (hasSurfaceLiquid && liquidShare > 0) {
      scaledSolids.push({ name: liquidInfo.name, formula: liquidInfo.formula, pct: liquidShare, color: liquidInfo.color });
    }
    return normalizeRows(scaledSolids);
  };

  let surfaceRows: SurfaceChemicalRow[] = [];
  if (surfModel.isSupercritical) {
    surfaceRows = normalizeRows([
      { name: 'Supercritical Water', formula: 'H₂O', pct: 82 + n1 * 3, color: '#3b82f6' },
      { name: 'Water Clouds', formula: 'H₂O', pct: 10 + n2 * 2, color: '#f8fafc' },
      { name: 'Dissolved Carbon Dioxide', formula: 'CO₂', pct: 5 + n3, color: '#38bdf8' },
      { name: 'Dissolved Salts & Silica', formula: 'NaCl / SiO₂', pct: 3 + n4, color: '#94a3b8' },
    ]);
  } else if (surfModel.isMoltenWorld) {
    surfaceRows = normalizeRows([
      { name: 'Molten Silicate Lava', formula: 'SiO₂ / MgO', pct: 52 + n1 * 4, color: '#f97316' },
      { name: 'Basalt Volcanic Rock', formula: 'MgSiO₃ / CaO', pct: 28 + n2 * 3, color: '#78716c' },
      { name: 'Molten Iron Oxides', formula: 'FeO / Fe₃O₄', pct: 13 + n3 * 2, color: '#44403c' },
      { name: 'Volcanic Sulfur & Sulfides', formula: 'FeS / SO₂', pct: 7 + n4, color: '#fbbf24' },
    ]);
  } else if (isSulfur) {
    surfaceRows = withSurfaceLiquid([
      { name: 'Elemental Sulfur', formula: 'S₈', pct: 42 + n1 * 4, color: '#eab308' },
      { name: 'Basalt & Silicate Rock', formula: 'SiO₂ / MgO', pct: 26 + n2 * 3, color: '#78350f' },
      { name: 'Sulfur Dioxide Frost', formula: 'SO₂', pct: 22 + n3 * 3, color: '#fef08a' },
      { name: 'Iron Sulfide (Pyrite)', formula: 'FeS₂', pct: 10 + n4 * 1.5, color: '#57534e' },
    ]);
  } else if (isTholin) {
    surfaceRows = withSurfaceLiquid([
      { name: 'Water & Nitrogen Ice Bedrock', formula: 'H₂O / N₂', pct: 54 + n1 * 4, color: '#dfd0be' },
      { name: 'Organic Hydrocarbon Sand', formula: 'CₓHᵧN₂', pct: 22 + n3 * 2.5, color: '#a6683c' },
      { name: 'Frozen Methane Frost', formula: 'CH₄', pct: 13 + n2 * 2, color: '#fde68a' },
      { name: 'Silicate Rock & Dust', formula: 'SiO₂ / MgO', pct: 11 + n4 * 1.5, color: '#78583f' },
    ]);
  } else if (hasNoExposedRock || surfModel.isIcyWorld || iceFrac >= 0.15) {
    const icePurity = Math.max(0.25, Math.min(0.9, iceFrac + 0.15));
    const isAmmoniaWorld = solventKey === 'NH3-H2O' || bodyClassLower.includes('ammonia');
    surfaceRows = hasNoExposedRock
      ? withSurfaceLiquid([
          { name: isAmmoniaWorld ? 'Water & Ammonia Ice' : 'Water Ice', formula: isAmmoniaWorld ? 'H₂O / NH₃' : 'H₂O', pct: (isPerchlorateBrineWorld || isSalineBrineWorld ? 64 : 78) + n1 * 4, color: '#dbeafe' },
          { name: isPerchlorateBrineWorld ? 'Dissolved Perchlorate & Chloride Antifreeze Salts' : isSalineBrineWorld ? 'Dissolved Antifreeze Brine Salts' : 'Dissolved & Frozen Salts', formula: isPerchlorateBrineWorld ? 'Mg(ClO₄)₂ / CaCl₂' : 'NaCl / MgSO₄', pct: (isPerchlorateBrineWorld ? 27 : isSalineBrineWorld ? 24 : 13) + n3 * 2, color: '#38bdf8' },
          { name: isAmmoniaWorld ? 'Carbonate & Nitrogen Frost' : 'Carbon Dioxide & Gas Hydrate Ice', formula: isAmmoniaWorld ? 'CaCO₃ / N₂' : 'CO₂ / CH₄·nH₂O', pct: 9 + n4 * 1.5, color: '#93c5fd' },
        ])
      : withSurfaceLiquid([
          { name: isAmmoniaWorld ? 'Water & Ammonia Ice' : 'Water Ice', formula: isAmmoniaWorld ? 'H₂O / NH₃' : 'H₂O', pct: icePurity * 72 + n1 * 4, color: '#dbeafe' },
          { name: 'Silicate Rock & Dust', formula: 'SiO₂ / MgO', pct: (1 - icePurity) * 65 + 8 + n2 * 3, color: '#8c7864' },
          { name: 'Frozen Salts (Sulfates)', formula: 'MgSO₄ / NaCl', pct: 11 + n3 * 2, color: '#38bdf8' },
          { name: isAmmoniaWorld ? 'Carbonate & Nitrogen Frost' : 'Ammonia & Carbon Dioxide Ice', formula: isAmmoniaWorld ? 'CaCO₃ / N₂' : 'NH₃ / CO₂', pct: 9 + n4 * 1.5, color: '#93c5fd' },
        ]);
  } else if (isIron) {
    surfaceRows = withSurfaceLiquid([
      { name: 'Silicate Rock', formula: 'SiO₂ / MgO', pct: 48 + n1 * 4, color: '#94a3b8' },
      { name: 'Metallic Iron & Nickel', formula: 'Fe / Ni', pct: 28 + (density - 5.2) * 4 + n2 * 3, color: '#64748b' },
      { name: 'Iron & Calcium Sulfides', formula: 'FeS / CaS', pct: 15 + n3 * 2, color: '#475369' },
      { name: 'Carbon (Graphite)', formula: 'C', pct: 9 + n4 * 1.5, color: '#334155' },
    ]);
  } else if (isCarbon) {
    surfaceRows = withSurfaceLiquid([
      { name: 'Silicon & Titanium Carbide', formula: 'SiC / TiC', pct: 36 + n1 * 4, color: '#57534e' },
      { name: 'Carbon (Graphite & Diamond)', formula: 'C', pct: 32 + n2 * 3, color: '#292524' },
      { name: 'Silicate Rock', formula: 'SiO₂ / MgO', pct: 22 + n3 * 2.5, color: '#78716c' },
      { name: 'Hydrocarbon Tar', formula: 'CₙHₘ', pct: 10 + n4 * 1.5, color: '#44403c' },
    ]);
  } else if (isFerric) {
    surfaceRows = withSurfaceLiquid([
      { name: 'Basalt & Silicate Rock', formula: 'SiO₂ / MgO', pct: 58 + n1 * 4, color: '#7c2d12' },
      { name: 'Iron Oxide Dust (Rust)', formula: 'Fe₂O₃', pct: 22 + n2 * 3, color: '#ea580c' },
      { name: 'Sulfate & Chloride Salts', formula: 'MgSO₄ / NaCl', pct: 12 + n3 * 2, color: '#fdba74' },
      { name: 'Clay & Carbonate Minerals', formula: 'CaCO₃', pct: 8 + n4 * 1.2, color: '#b45309' },
    ]);
  } else if (isVenusian) {
    surfaceRows = withSurfaceLiquid([
      { name: 'Basalt Volcanic Rock', formula: 'SiO₂ / MgO', pct: 68 + n1 * 4, color: '#854d0e' },
      { name: 'Sulfate Crust (Anhydrite)', formula: 'CaSO₄ / MgSO₄', pct: 16 + n2 * 2, color: '#ca8a04' },
      { name: 'Iron Oxides', formula: 'Fe₂O₃ / Fe₃O₄', pct: 10 + n3 * 1.5, color: '#713f12' },
      { name: 'Pyrite & Metal Sulfide Frost', formula: 'FeS₂ / PbS', pct: 6 + n4, color: '#fde047' },
    ]);
  } else {
    surfaceRows = withSurfaceLiquid([
      { name: 'Silicate Rock (Quartz & Feldspar)', formula: 'SiO₂ / Al₂O₃', pct: 48 + n1 * 4, color: '#a8a29e' },
      { name: 'Basalt & Magnesium Rock', formula: 'MgSiO₃ / FeO', pct: 32 + n2 * 3, color: '#78716c' },
      { name: pBar < 0.005 ? 'Titanium & Iron Oxides' : 'Limestone & Clay Minerals', formula: pBar < 0.005 ? 'FeTiO₃' : 'CaCO₃', pct: 12 + n3 * 1.5, color: '#8c7355' },
      { name: 'Iron Oxide (Rust & Magnetite)', formula: 'Fe₂O₃ / Fe₃O₄', pct: 8 + n4 * 1.2, color: '#57534e' },
    ]);
  }

  const rawCmf = rockFrac * Math.max(0.08, Math.min(0.72, 0.31 + (density - 5.0 * rockFrac - 1.3 * iceFrac) * 0.14 + (isIron ? 0.25 : 0)));
  const coreMassPct = +(rawCmf * 100).toFixed(1);
  const shellMassPct = +(Math.max(1.0, Math.min(48, iceFrac * 82 + (surfModel.isSupercritical ? 18 : 1.8)))).toFixed(1);
  const mantleMassPct = +(Math.max(5, 100 - coreMassPct - shellMassPct)).toFixed(1);

  const crustDepthKm = Math.max(8, Math.min(Math.round(radiusKm * 0.22), Math.round((iceFrac >= 0.15 ? radiusKm * iceFrac * 0.35 : 35 / Math.sqrt(gravityG)) + (hydro?.liqKm || 0))));
  const coreRadiusKm = Math.round(radiusKm * Math.pow(rawCmf, 0.36) * 0.88);
  const coreTopDepthKm = Math.max(crustDepthKm + 40, radiusKm - coreRadiusKm);

  const hasSubOcean = Boolean(!hasSurfaceLiquid && hydro && (((hydro.iceKm ?? 0) > 0 && (hydro.liqKm ?? 0) > 0) || hydro.state?.toLowerCase().includes('subsurface')));

  const interiorRows: InteriorLayerRow[] = [];
  let mantleStartKm = crustDepthKm;

  if (surfModel.isSupercritical) {
    interiorRows.push({ layerName: 'Supercritical Steam Envelope', depthRangeKm: `0 – ${crustDepthKm.toLocaleString()} km`, massPct: shellMassPct, composition: 'Dense Supercritical Water (H₂O, CO₂)', state: 'Dense Fluid', color: '#3b82f6' });
  } else if (iceFrac >= 0.15) {
    if (hasSurfaceLiquid) {
      const seaDepthKm = Math.max(1, Math.round(hydro?.liqKm || 5));
      const iceBottomKm = Math.max(seaDepthKm + 15, crustDepthKm);
      mantleStartKm = iceBottomKm;
      const seaMassPct = +(Math.max(0.2, Math.min(shellMassPct * 0.25, (seaDepthKm / radiusKm) * 120))).toFixed(1);
      const iceMassPct = +(Math.max(0.5, shellMassPct - seaMassPct)).toFixed(1);
      interiorRows.push({ layerName: `Surface ${liquidInfo.shortName} Ocean`, depthRangeKm: `0 – ${seaDepthKm.toLocaleString()} km`, massPct: seaMassPct, composition: `${liquidInfo.name} (${liquidInfo.formula})`, state: `${surfaceCovPct}% Surface Seas`, color: liquidInfo.color });
      interiorRows.push({ layerName: 'Ice Shell', depthRangeKm: `${seaDepthKm.toLocaleString()} – ${iceBottomKm.toLocaleString()} km`, massPct: iceMassPct, composition: solventKey === 'NH3-H2O' ? 'Solid Water & Ammonia Ice (H₂O, NH₃)' : isTholin ? 'Water Ice & Frozen Methane (H₂O, CH₄)' : 'Solid Water Ice & Salts (H₂O, MgSO₄)', state: 'Solid Ice', color: '#bae6fd' });
    } else if (hasSubOcean) {
      const iceShellKm = Math.max(5, Math.round(hydro?.iceKm || crustDepthKm * 0.45));
      const ocDepth = Math.max(iceShellKm + 10, Math.min(coreTopDepthKm - 20, iceShellKm + Math.round(hydro?.liqKm || 65)));
      mantleStartKm = ocDepth;
      interiorRows.push({ layerName: 'Outer Ice Crust', depthRangeKm: `0 – ${iceShellKm.toLocaleString()} km`, massPct: +(shellMassPct * 0.45).toFixed(1), composition: isTholin ? 'Water Ice & Frozen Methane (H₂O, CH₄)' : 'Solid Water Ice & Salts (H₂O, MgSO₄)', state: 'Solid Ice', color: '#bae6fd' });
      interiorRows.push({ layerName: 'Subsurface Ocean', depthRangeKm: `${iceShellKm.toLocaleString()} – ${ocDepth.toLocaleString()} km`, massPct: +(shellMassPct * 0.55).toFixed(1), composition: 'Liquid Water, Ammonia & Salts (H₂O, NH₃)', state: 'Liquid Water', color: '#0284c7' });
    } else {
      interiorRows.push({ layerName: 'Outer Ice Crust', depthRangeKm: `0 – ${crustDepthKm.toLocaleString()} km`, massPct: shellMassPct, composition: isTholin ? 'Water Ice & Frozen Methane (H₂O, CH₄)' : 'Solid Water Ice & Salts (H₂O, MgSO₄)', state: 'Solid Ice', color: '#bae6fd' });
    }
  } else {
    interiorRows.push({
      layerName: surfModel.isMoltenWorld ? 'Molten Lava Crust' : hasSurfaceLiquid && surfaceCovPct >= 20 ? 'Outer Crust & Surface Seas' : 'Outer Crust',
      depthRangeKm: `0 – ${crustDepthKm.toLocaleString()} km`,
      massPct: shellMassPct,
      composition: isCarbon ? 'Graphite & Silicon Carbide (C, SiC)' : hasSurfaceLiquid && surfaceCovPct >= 20 ? `Silicate Rock & ${liquidInfo.name} (SiO₂, ${liquidInfo.formula})` : 'Silicate Rock & Basalt (SiO₂, Al₂O₃)',
      state: surfModel.isMoltenWorld ? 'Molten Lava & Rock' : 'Solid Rock',
      color: '#a8a29e',
    });
  }

  interiorRows.push({
    layerName: iceFrac >= 0.15 ? 'Rock & Deep Ice Mantle' : 'Mantle',
    depthRangeKm: `${mantleStartKm.toLocaleString()} – ${coreTopDepthKm.toLocaleString()} km`,
    massPct: mantleMassPct,
    composition: isCarbon ? 'Silicon Carbide & Diamond (SiC, C)' : iceFrac >= 0.15 ? 'Silicate Rock & High-Pressure Ice (SiO₂, MgO, H₂O)' : 'Magnesium & Iron Silicate Rock (SiO₂, MgO, FeO)',
    state: surfModel.isMoltenWorld || tidalW > 0.25 ? 'Partially Molten Rock' : 'Hot Dense Rock',
    color: '#d97706',
  });

  const hasLiquidCore = Boolean(mag?.hasActiveDynamo || surfModel.isMoltenWorld || coreTempK > 2400 || tidalW > 0.1);
  interiorRows.push({
    layerName: 'Central Core',
    depthRangeKm: `${coreTopDepthKm.toLocaleString()} – ${radiusKm.toLocaleString()} km`,
    massPct: coreMassPct,
    composition: 'Iron & Nickel Metal (Fe, Ni, S)',
    state: hasLiquidCore ? 'Liquid & Solid Metal' : 'Solid Metal',
    color: '#f59e0b',
  });

  const bulkElements = normalizeElements([
    { symbol: 'O', name: 'Oxygen', pct: isCarbon ? 12 : rockFrac * 30.5 + iceFrac * 68, color: '#38bdf8' },
    { symbol: 'Fe', name: 'Iron', pct: coreMassPct * 0.84 + rockFrac * 8.5, color: '#f97316' },
    { symbol: 'Si', name: 'Silicon', pct: rockFrac * (isCarbon ? 24 : 16.5), color: '#a8a29e' },
    { symbol: 'Mg', name: 'Magnesium', pct: rockFrac * 14.2, color: '#10b981' },
    ...(iceFrac >= 0.04 || surfModel.isSupercritical ? [{ symbol: 'H', name: 'Hydrogen', pct: Math.max(1.2, iceFrac * 11.5 + (surfModel.isSupercritical ? 8.5 : 0)), color: '#60a5fa' }] : []),
    ...(isCarbon || isTholin || iceFrac >= 0.1 ? [{ symbol: 'C', name: 'Carbon', pct: isCarbon ? 28.5 : Math.max(1.2, iceFrac * 12 + (isTholin ? 6.5 : 0)), color: '#a855f7' }] : []),
    ...(solventKey === 'NH3-H2O' || isTholin || iceFrac >= 0.12 ? [{ symbol: 'N', name: 'Nitrogen', pct: Math.max(1.0, iceFrac * 7.5 + (solventKey === 'NH3-H2O' ? 4.5 : 0)), color: '#818cf8' }] : []),
    { symbol: 'Ni', name: 'Nickel', pct: Math.max(0.8, coreMassPct * 0.075 + rockFrac * 0.6), color: '#94a3b8' },
    { symbol: 'S', name: 'Sulfur', pct: Math.max(0.8, coreMassPct * 0.065 + (isSulfur ? 9.5 : 1.6)), color: '#eab308' },
    { symbol: 'Ca', name: 'Calcium', pct: Math.max(0.7, rockFrac * 1.7), color: '#e2e8f0' },
    { symbol: 'Al', name: 'Aluminum', pct: Math.max(0.7, rockFrac * 1.5), color: '#cbd5e1' },
  ]);

  let volcanismLevel: GeoActivityLevel = 'None';
  let volcanismDesc = 'Inactive (no active volcanoes)';
  if (surfModel.isSupercritical) {
    volcanismLevel = tidalW >= 0.2 || massEarth >= 2.0 ? 'High' : 'Moderate';
    volcanismDesc = 'Deep seafloor hydrothermal vents';
  } else if (surfModel.isMoltenWorld || tidalW >= 0.8) {
    volcanismLevel = 'Extreme';
    volcanismDesc = 'Global lava flows & constant eruptions';
  } else if (surfModel.isIcyWorld || iceFrac >= 0.15) {
    if (tidalW >= 0.25) { volcanismLevel = 'High'; volcanismDesc = 'Active ice geysers & water/ammonia plumes'; }
    else if (hasSubOcean || tidalW >= 0.04) { volcanismLevel = 'Moderate'; volcanismDesc = 'Subsurface ocean geysers & ice vents'; }
    else if (massEarth >= 0.08 || tidalW >= 0.01) { volcanismLevel = 'Low'; volcanismDesc = 'Rare cryovolcanic frost vents'; }
    else { volcanismLevel = 'None'; volcanismDesc = 'Frozen & inactive (no active vents)'; }
  } else {
    if (tidalW >= 0.25 || isSulfur || isVenusian || surfModel.volcanoCount >= 18) { volcanismLevel = 'High'; volcanismDesc = 'Frequent eruptions & active lava volcanoes'; }
    else if (surfModel.hasActiveGeology && (surfModel.volcanoCount >= 6 || surfModel.platesCount > 0)) { volcanismLevel = 'Moderate'; volcanismDesc = 'Active shield & plate-boundary volcanoes'; }
    else if (surfModel.volcanoCount > 0 || tidalW >= 0.015 || massEarth >= 0.15) { volcanismLevel = 'Low'; volcanismDesc = 'Mostly dormant volcanoes & minor vents'; }
    else { volcanismLevel = 'None'; volcanismDesc = 'Extinct (no active volcanism)'; }
  }

  let tectonicsLevel: GeoActivityLevel = 'None';
  let tectonicsDesc = 'Locked, inactive crust';
  if (surfModel.isSupercritical) {
    tectonicsLevel = massEarth >= 2.0 ? 'Moderate' : 'Low';
    tectonicsDesc = 'Deep seafloor fault shifting';
  } else if (surfModel.isMoltenWorld) {
    tectonicsLevel = 'Extreme';
    tectonicsDesc = 'Thin crust constantly breaking over magma';
  } else if (surfModel.platesCount > 0) {
    if (tidalW >= 0.3 || massEarth >= 1.6) { tectonicsLevel = 'High'; tectonicsDesc = `${surfModel.platesCount} fast-moving plates & mountain belts`; }
    else { tectonicsLevel = 'Moderate'; tectonicsDesc = `${surfModel.platesCount} moving crustal plates & fault lines`; }
  } else if (surfModel.isIcyWorld || iceFrac >= 0.15) {
    if (tidalW >= 0.2) { tectonicsLevel = 'High'; tectonicsDesc = 'Rapidly flexing & cracking ice shell'; }
    else if (hasSubOcean || tidalW >= 0.04) { tectonicsLevel = 'Moderate'; tectonicsDesc = 'Shifting ice shell with surface fractures'; }
    else if (massEarth >= 0.08) { tectonicsLevel = 'Low'; tectonicsDesc = 'Fixed ice crust with old fault ridges'; }
    else { tectonicsLevel = 'None'; tectonicsDesc = 'Rigid, unmoving ice crust'; }
  } else if (surfModel.hasActiveGeology) {
    if (tidalW >= 0.25 || isVenusian) { tectonicsLevel = 'Moderate'; tectonicsDesc = 'Single crust with heavy volcanic faulting'; }
    else { tectonicsLevel = 'Low'; tectonicsDesc = 'Single fixed crust with local fault lines'; }
  }

  return {
    surfaceTitle: 'Surface Composition',
    coreMassPct,
    coreTempK,
    volcanismLevel,
    volcanismDesc,
    tectonicsLevel,
    tectonicsDesc,
    surfaceRows,
    interiorRows,
    bulkElements,
  };
}
