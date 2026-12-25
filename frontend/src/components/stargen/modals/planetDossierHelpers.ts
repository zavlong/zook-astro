/**
 * Derived physical telemetry, classification, xenobiology fetch, and export state
 * hook for PlanetDossierModal.
 */

import { useEffect, useMemo, useState } from 'react';
import {
  architectApi,
  type ExportFormatType,
} from '../../../core/api/architectApi';
import { buildScopedSystemForEntity } from '../../../core/api/exportHelpers';
import { surfaceApi } from '../../../core/api/surfaceApi';
import { useColonyStatusReport } from '../../../core/api/useColonyStatusReport';
import {
  deriveAtmosphereClassification,
  resolveMoonClass,
  resolvePlanetClass,
} from '../../../core/astrophysics/classifier';
import type {
  PlanetaryEcosystemSummary,
  PlanetaryFungiSummary,
} from '../../../core/data/botanicalSpecimenData';
import type { ColonyDesignation, SectorEmpire } from '../../../core/data/empireData';
import {
  getMoonVisualColor,
  getPlanetVisualColor,
  resolveHostStarForBody,
  sanitizeRealisticSystem,
} from '../../../core/data/starSystemHelpers';
import { getProceduralPlanetIconDataUrl } from '../ProceduralPlanetPortrait';
import {
  type RealisticMoon,
  type RealisticPlanetBody,
  type RealisticStarSystemResult,
  type SelectedMapEntity,
  formatSemiMajorAxisKm,
} from '../types';
import type { AiImageTarget } from './AiImageGenModal';

export const COLONY_DESIGNATIONS: { id: ColonyDesignation; label: string; desc: string }[] = [
  { id: 'Capital', label: 'Imperial Capital', desc: 'Central administrative throne world of the empire' },
  { id: 'Colony', label: 'Planetary Colony', desc: 'General civilian settlement and population center' },
  { id: 'Mining Outpost', label: 'Mining Outpost', desc: 'Resource extraction and deep crustal refineries' },
  { id: 'Research Station', label: 'Research Station', desc: 'Planetary science labs, observatories, and xenology' },
  { id: 'Industrial Hub', label: 'Industrial Hub', desc: 'Heavy manufacturing, orbital foundries, and shipyards' },
  { id: 'Agri-World', label: 'Agri-World', desc: 'Hydroponics, vast planetary farms, and biosphere harvests' },
];

export function usePlanetDossierData(params: {
  selectedEntity: Extract<SelectedMapEntity, { kind: 'planet' | 'moon' }>;
  systemResult: RealisticStarSystemResult;
  planetClaimInfo?: {
    empire: SectorEmpire;
    key: string;
    designation: ColonyDesignation;
  } | null;
  showExportPanel: boolean;
  exportFormat: ExportFormatType;
}) {
  const { selectedEntity, systemResult, planetClaimInfo, showExportPanel, exportFormat } = params;

  const [exportedPayload, setExportedPayload] = useState<{
    content: string;
    filename: string;
    mimeType: string;
  }>({ content: '', filename: 'world.txt', mimeType: 'text/plain' });
  const [isExportLoading, setIsExportLoading] = useState(false);

  useEffect(() => {
    if (!showExportPanel) return;
    const { scopedSystem, singleEntityJson, safeSlug } = buildScopedSystemForEntity(
      systemResult,
      selectedEntity.zoneIdx,
      selectedEntity.bodyIdx,
      selectedEntity.kind === 'moon' ? selectedEntity.moonIdx : null
    );
    if (exportFormat === 'stargen') {
      setExportedPayload({
        content: singleEntityJson,
        filename: `stargen-${safeSlug}.json`,
        mimeType: 'application/json',
      });
      return;
    }
    let cancelled = false;
    setIsExportLoading(true);
    architectApi
      .exportSystem({ format: exportFormat, system: scopedSystem })
      .then((res) => {
        if (!cancelled) {
          setExportedPayload({
            content: res.content,
            filename: `${safeSlug}.${exportFormat === 'spaceengine' ? 'sc' : 'txt'}`,
            mimeType: res.mimeType,
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setExportedPayload({
            content: `# Export failed: ${err instanceof Error ? err.message : String(err)}`,
            filename: `${safeSlug}.txt`,
            mimeType: 'text/plain',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setIsExportLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showExportPanel, exportFormat, systemResult, selectedEntity]);

  sanitizeRealisticSystem(systemResult);
  const zone = systemResult.zones[selectedEntity.zoneIdx];
  const hostPlanet = zone?.bodies[selectedEntity.bodyIdx] as RealisticPlanetBody | undefined;
  const isMoon = selectedEntity.kind === 'moon';
  const activeMoon: RealisticMoon | null =
    isMoon && hostPlanet && hostPlanet.kind === 'planet' && hostPlanet.moons[selectedEntity.moonIdx]
      ? hostPlanet.moons[selectedEntity.moonIdx]
      : null;

  const stationReport = useColonyStatusReport(
    planetClaimInfo,
    hostPlanet ?? ({} as RealisticPlanetBody),
    activeMoon,
    activeMoon
      ? activeMoon.name || `Moon ${selectedEntity.kind === 'moon' ? selectedEntity.moonIdx + 1 : 1}`
      : `Planet #${selectedEntity.bodyIdx + 1}`
  );

  const rockF = isMoon && activeMoon ? activeMoon.rockFrac : hostPlanet?.rockFrac ?? 0;
  const iceF = isMoon && activeMoon ? activeMoon.iceFrac : hostPlanet?.iceFrac ?? 0;
  const gasF = isMoon && activeMoon ? activeMoon.gasFrac : hostPlanet?.gasFrac ?? 0;

  const Teq = isMoon && activeMoon ? activeMoon.T_eq : hostPlanet?.T_eq ?? 0;
  const Tatm = isMoon && activeMoon ? activeMoon.T_atm : hostPlanet?.T_atm ?? 0;
  const Tsurf = isMoon && activeMoon ? activeMoon.surfaceTempK : hostPlanet?.surfaceTempK ?? 0;
  const ghK = isMoon && activeMoon ? activeMoon.greenhouseK : hostPlanet?.greenhouseK ?? 0;
  const albedo = isMoon && activeMoon ? activeMoon.albedo : hostPlanet?.albedo ?? 0;
  const pBar = isMoon && activeMoon ? activeMoon.pressureBar : hostPlanet?.pressureBar ?? null;
  const gases = isMoon && activeMoon ? activeMoon.gases : hostPlanet?.gases ?? {};
  const hydro = isMoon && activeMoon ? activeMoon.hydrosphere : hostPlanet?.hydrosphere;
  const magField = isMoon && activeMoon ? activeMoon.magneticField : hostPlanet?.magneticField;
  const sysAge = systemResult?.step1?.age ?? 4.5;

  const hostStarTeff = useMemo(() => {
    if (!hostPlanet || !zone) return 5778;
    return resolveHostStarForBody(hostPlanet, zone, systemResult?.hierarchy?.stars).starTeff;
  }, [hostPlanet, zone, systemResult]);

  const [ecosystemData, setEcosystemData] = useState<{
    ecosystem: PlanetaryEcosystemSummary;
    fungi: PlanetaryFungiSummary;
  } | null>(null);
  const [isEcosystemLoading, setIsEcosystemLoading] = useState<boolean>(true);

  useEffect(() => {
    if (!hostPlanet || hostPlanet.kind !== 'planet') return;
    let cancelled = false;
    setIsEcosystemLoading(true);
    const seed =
      isMoon && activeMoon
        ? Math.round(activeMoon.radiusKm * 31 + (activeMoon.surfaceTempK || 200))
        : Math.round(hostPlanet.a * 1000 + hostPlanet.massEarth * 100);
    const covPct = hydro?.coveragePct ?? (hostPlanet.planetClass.includes('Ocean') ? 100 : 0);
    const hasLand =
      covPct < 100 &&
      !hostPlanet.planetClass.includes('Gas') &&
      !hostPlanet.planetClass.includes('Supercritical');
    const hasLiquid = covPct > 0;

    surfaceApi
      .fetchXenobiologyCached({
        seed,
        hasBiosphere: Boolean(hydro?.biosphere),
        biosphereDescription: hydro?.biosphere || undefined,
        systemAgeGyr: sysAge,
        starTeff: hostStarTeff,
        gravityG: isMoon && activeMoon ? activeMoon.gravityG : hostPlanet.gravityG,
        pressureBar: pBar,
        solventKey: hydro?.solvent || 'H2O',
        hasLiquid,
        hasLand,
        coveragePct: covPct,
        surfaceTempK: Tsurf,
      })
      .then((res) => {
        if (!cancelled) {
          setEcosystemData({ ecosystem: res.flora, fungi: res.fungi });
          setIsEcosystemLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setIsEcosystemLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isMoon, activeMoon, hostPlanet, hydro, sysAge, hostStarTeff, pBar, Tsurf]);

  if (!zone || !hostPlanet || hostPlanet.kind !== 'planet') return null;

  const tauIR =
    ghK > 0 && Tatm > 10 ? Math.max(0.01, (4 / 3) * (Math.pow(Tsurf / Tatm, 4) - 1)) : 0;
  const effT = Tsurf ?? Tatm ?? Teq;
  const cleanPlanetClass = resolvePlanetClass(
    hostPlanet.planetClass,
    effT,
    hydro ?? null,
    hostPlanet.massEarth,
    iceF,
    hostPlanet.planetClass.includes('Chthonian'),
    hostPlanet.gasFrac >= 0.015 || hostPlanet.massEarth >= 15,
    pBar,
    gases
  );
  const cleanMoonClass = activeMoon
    ? resolveMoonClass(
        activeMoon.moonClass,
        effT,
        hydro ?? null,
        iceF,
        activeMoon.massEarth ?? 0.01,
        pBar,
        gases
      )
    : '';
  const isGasGiant = !isMoon && (hostPlanet.gasFrac >= 0.015 || hostPlanet.massEarth >= 15);
  const isSupercritical = isMoon
    ? Boolean(
        activeMoon &&
          (activeMoon.moonClass.includes('Supercritical') ||
            activeMoon.moonClass.includes('Steam'))
      )
    : Boolean(
        hydro?.solvent === 'Supercritical H2O' ||
          Boolean(hydro?.state?.includes('Supercritical')) ||
          cleanPlanetClass.includes('Supercritical') ||
          cleanPlanetClass.includes('Steam') ||
          cleanPlanetClass.includes('Water Giant')
      );
  const hasNoSurface = isMoon
    ? false
    : Boolean(
        isGasGiant ||
          isSupercritical ||
          hydro?.state?.toLowerCase().includes('no surface') ||
          cleanPlanetClass.includes('Supercritical') ||
          cleanPlanetClass.includes('Water Giant') ||
          cleanPlanetClass.includes('Steam')
      );
  const cleanAtmoClassification = deriveAtmosphereClassification(
    pBar,
    gases,
    isGasGiant,
    isSupercritical
  );

  const title =
    isMoon && activeMoon
      ? `Planet #${selectedEntity.bodyIdx + 1} ${activeMoon.name}: ${cleanMoonClass}`
      : `Planet #${selectedEntity.bodyIdx + 1}: ${cleanPlanetClass}`;
  const subtitle =
    isMoon && activeMoon
      ? `a = ${formatSemiMajorAxisKm(activeMoon.a_km)} · e = ${activeMoon.e} · inc = ${activeMoon.incDeg}°${activeMoon.retrograde ? ' [Retrograde]' : ''}`
      : `a = ${hostPlanet.a} AU · e = ${hostPlanet.e} · inc = ${hostPlanet.incDeg ?? 0}°`;

  const moonMassLunar = activeMoon
    ? activeMoon.massLunar > 0
      ? activeMoon.massLunar
      : +(activeMoon.massEarth / 0.0123000371).toPrecision(3)
    : 0;
  const massDisplay =
    isMoon && activeMoon
      ? moonMassLunar < 1
        ? `${moonMassLunar} M☾`
        : `${moonMassLunar} M☾ (${activeMoon.massEarth} M⊕)`
      : hostPlanet.massEarth >= 30
        ? `${hostPlanet.massJup} MJ (${hostPlanet.massEarth} M⊕)`
        : `${hostPlanet.massEarth} M⊕`;
  const radDisplay =
    isMoon && activeMoon
      ? `${activeMoon.radiusEarth} R⊕ (${activeMoon.radiusKm.toLocaleString()} km)`
      : `${hostPlanet.radiusEarth} R⊕ (${Math.round(hostPlanet.radiusEarth * 6371).toLocaleString()} km)`;
  const gravDisplay = isMoon && activeMoon ? `${activeMoon.gravityG} g` : `${hostPlanet.gravityG} g`;
  const densDisplay =
    isMoon && activeMoon ? `${activeMoon.densityGcm3} g/cm³` : `${hostPlanet.densityGcm3} g/cm³`;
  const periodDisplay =
    isMoon && activeMoon
      ? activeMoon.periodDays >= 365
        ? `${activeMoon.periodDays} d (${(activeMoon.periodDays / 365.25).toFixed(2)} yr)`
        : `${activeMoon.periodDays} d`
      : `${hostPlanet.orbitalPeriodDays} d (${(hostPlanet.orbitalPeriodDays / 365.25).toFixed(2)} yr)`;
  const isLocked =
    isMoon && activeMoon
      ? activeMoon.spinState.toLowerCase().includes('tidally locked') ||
        activeMoon.spinState.includes('1:1')
      : hostPlanet.spinState.toLowerCase().includes('tidally locked') ||
        hostPlanet.spinState.includes('1:1');
  const spinDisplay = isLocked
    ? '1:1 Tidally Locked'
    : isMoon && activeMoon
      ? `${activeMoon.rotationHours} h`
      : `${hostPlanet.rotationHours} h`;
  const tiltDisplay =
    isMoon && activeMoon ? `${activeMoon.axialTiltDeg}°` : `${hostPlanet.axialTiltDeg}°`;
  const visualColor =
    isMoon && activeMoon ? getMoonVisualColor(activeMoon) : getPlanetVisualColor(hostPlanet);

  const planetIndices = zone.bodies
    .map((b, idx) => (b.kind === 'planet' ? idx : -1))
    .filter((idx) => idx !== -1);
  const curPos = planetIndices.indexOf(selectedEntity.bodyIdx);
  const prevPlanetBodyIdx = curPos > 0 ? planetIndices[curPos - 1] : null;
  const nextPlanetBodyIdx =
    curPos >= 0 && curPos < planetIndices.length - 1 ? planetIndices[curPos + 1] : null;

  const inspectorStar =
    systemResult.hierarchy.stars.find((s) => zone.title.includes(`Star ${s.label}`)) ||
    systemResult.hierarchy.stars[0];
  const hostIconUrl = getProceduralPlanetIconDataUrl(
    hostPlanet,
    null,
    inspectorStar?.colorHex || '#fff4e6',
    inspectorStar?.Teff || 5778,
    0,
    44
  );
  const activeIconUrl =
    isMoon && activeMoon
      ? getProceduralPlanetIconDataUrl(
          hostPlanet,
          activeMoon,
          inspectorStar?.colorHex || '#fff4e6',
          inspectorStar?.Teff || 5778,
          selectedEntity.moonIdx,
          76
        )
      : getProceduralPlanetIconDataUrl(
          hostPlanet,
          null,
          inspectorStar?.colorHex || '#fff4e6',
          inspectorStar?.Teff || 5778,
          0,
          76
        );

  const buildAiTarget = (biosphereMode: boolean): AiImageTarget => {
    const isTidallyLocked = isMoon
      ? Boolean(activeMoon && activeMoon.periodDays && activeMoon.periodDays <= 5)
      : Boolean(
          hostPlanet.spinState?.toLowerCase().includes('lock') ||
            hostPlanet.rotationHours > 1000
        );
    const name =
      isMoon && activeMoon
        ? `Planet #${selectedEntity.bodyIdx + 1} Moon ${activeMoon.name}`
        : `Planet #${selectedEntity.bodyIdx + 1}`;
    const cls = isMoon && activeMoon ? cleanMoonClass : cleanPlanetClass;
    if (biosphereMode) {
      return {
        type: 'surface',
        planetName: name,
        planetClass: cls,
        biomeName: ecosystemData?.ecosystem?.speciesList[0]?.nativeBiomeNames[0] || 'Alien Lowlands',
        elevationMeters: 50,
        temperatureK: Tsurf,
        pressureBar: pBar,
        solventKey: hydro?.solvent || 'H2O',
        liquidCoveragePct: hydro?.coveragePct ?? 70,
        cloudCoveragePct: 45,
        hasBiosphere: true,
        biosphereSummary: `${hydro?.biosphere || ''} Dominant vegetation: ${ecosystemData?.ecosystem?.speciesList.map((s) => s.commonName).slice(0, 3).join(', ') || 'Indigenous Flora'}.`,
        hostStarTeff,
        starColorHex: inspectorStar?.colorHex || '#fff4e6',
        timeOfDay: 'afternoon',
        isTidallyLocked,
      };
    }
    return {
      type: 'surface',
      planetName: name,
      planetClass: cls,
      biomeName: isMoon && activeMoon ? 'Lunar Surface Basin' : cleanPlanetClass,
      elevationMeters: 0,
      temperatureK: Tsurf,
      pressureBar: pBar,
      solventKey: hydro?.solvent || 'H2O',
      liquidCoveragePct: hydro?.coveragePct ?? (cleanPlanetClass.includes('Ocean') ? 100 : 0),
      cloudCoveragePct: cleanPlanetClass.includes('Gas') ? 100 : (pBar ?? 0) > 0.05 ? 50 : 0,
      hasBiosphere: Boolean(hydro?.biosphere),
      biosphereSummary: hydro?.biosphere || undefined,
      hostStarTeff,
      starColorHex: inspectorStar?.colorHex || '#fff4e6',
      timeOfDay: 'afternoon',
      isTidallyLocked,
    };
  };

  return {
    zone,
    hostPlanet,
    isMoon,
    activeMoon,
    stationReport,
    rPct: (rockF * 100).toFixed(1),
    iPct: (iceF * 100).toFixed(1),
    gPct: (gasF * 100).toFixed(1),
    Teq,
    Tsurf,
    ghK,
    tauIR,
    albedo,
    pBar,
    gases,
    hydro,
    magField,
    sysAge,
    isGasGiant,
    isSupercritical,
    hasNoSurface,
    cleanAtmoClassification,
    title,
    subtitle,
    massDisplay,
    radDisplay,
    gravDisplay,
    densDisplay,
    periodDisplay,
    spinDisplay,
    tiltDisplay,
    visualColor,
    prevPlanetBodyIdx,
    nextPlanetBodyIdx,
    inspectorStar,
    hostIconUrl,
    activeIconUrl,
    planetEcosystem: ecosystemData?.ecosystem ?? null,
    planetFungi: ecosystemData?.fungi ?? null,
    isEcosystemLoading,
    exportedPayload,
    isExportLoading,
    buildAiTarget,
  };
}
