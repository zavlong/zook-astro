/**
 * Zook Astro — Colonization Suitability Overlay State & Cached Evaluator Hook
 *
 * Strictly evaluates suitability/habitability ONLY when `active` is true or
 * when the user switches focus/tier/best-fit/system/species. Zero per-frame work.
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import type { ColonyDesignation, SectorEmpire } from '../../../core/data/empireData';
import type {
  RealisticPlanetBody,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import {
  createColonizationSuitabilityCache,
  evaluateBestFitSuitability,
  evaluatePlanetSuitability,
  extractPlanetEnvFromBody,
  getOrSpawnColony,
  resolveSpeciesHomeworldFromPhenotypeId,
  resolveSpeciesHomeworldProfile,
  type EconomyFocus,
  type PlanetSuitabilityResult,
  type SettlementTier,
} from '../../../core/economy';
import type { PlanetClaimInfo } from '../rendering/OrbitalStation3D';

export interface ColonizationTargetRef {
  id: string; // `${zoneIdx}_${bodyIdx}`
  zoneIdx: number;
  bodyIdx: number;
  label: string;
  planet: RealisticPlanetBody;
  claimInfo: PlanetClaimInfo | null;
}

export interface UseColonizationOverlayArgs {
  systemResult: RealisticStarSystemResult | null;
  currentEmpire: SectorEmpire | null;
  sectorEmpires: SectorEmpire[];
  getPlanetClaimInfo: (
    b: RealisticPlanetBody,
    zoneIdx: number,
    bIdx: number,
    moonIdx?: number
  ) => PlanetClaimInfo | null;
  onToggleClaimPlanet?: (
    b: RealisticPlanetBody,
    zoneIdx: number,
    bIdx: number,
    designation?: ColonyDesignation,
    targetEmpireId?: string,
    moonIdx?: number
  ) => void;
}

export interface ColonizationOverlayController {
  active: boolean;
  setActive: React.Dispatch<React.SetStateAction<boolean>>;
  bestFit: boolean;
  setBestFit: React.Dispatch<React.SetStateAction<boolean>>;
  focus: EconomyFocus;
  setFocus: React.Dispatch<React.SetStateAction<EconomyFocus>>;
  tier: SettlementTier;
  setTier: React.Dispatch<React.SetStateAction<SettlementTier>>;
  speciesName: string;
  speciesId: string;
  canSpawnAnyEmpire: boolean;
  resultsMap: Map<string, PlanetSuitabilityResult>;
  targetsMap: Map<string, ColonizationTargetRef>;
  hoveredKey: string | null;
  setHoveredKey: (key: string | null) => void;
  pinnedKey: string | null;
  setPinnedKey: (key: string | null) => void;
  activeTooltipTarget: ColonizationTargetRef | null;
  activeTooltipResult: PlanetSuitabilityResult | null;
  handleSpawnHere: (target: ColonizationTargetRef, result: PlanetSuitabilityResult) => void;
}

export function planetOverlayKey(zoneIdx: number, bodyIdx: number): string {
  return `${zoneIdx}_${bodyIdx}`;
}

export function useColonizationOverlay({
  systemResult,
  currentEmpire,
  sectorEmpires,
  getPlanetClaimInfo,
  onToggleClaimPlanet,
}: UseColonizationOverlayArgs): ColonizationOverlayController {
  const [active, setActive] = useState<boolean>(false);
  const [bestFit, setBestFit] = useState<boolean>(false);
  const [focus, setFocus] = useState<EconomyFocus>('generic');
  const [tier, setTier] = useState<SettlementTier>('colony');
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);

  const cacheRef = useRef(createColonizationSuitabilityCache());
  const lastSysIdRef = useRef<string>('');

  const spawnEmpire = currentEmpire ?? sectorEmpires[0] ?? null;
  const speciesId = spawnEmpire?.phenotype?.id ?? 'humanoid';
  const speciesName = spawnEmpire?.phenotype?.name ?? 'Humanoid';
  const speciesHomeworld = useMemo(
    () =>
      spawnEmpire
        ? resolveSpeciesHomeworldProfile(spawnEmpire)
        : resolveSpeciesHomeworldFromPhenotypeId('humanoid'),
    [spawnEmpire]
  );

  const sysId = systemResult?.step1?.id ?? 'default';
  if (sysId !== lastSysIdRef.current) {
    lastSysIdRef.current = sysId;
    cacheRef.current = createColonizationSuitabilityCache();
  }

  const { resultsMap, targetsMap } = useMemo(() => {
    const rMap = new Map<string, PlanetSuitabilityResult>();
    const tMap = new Map<string, ColonizationTargetRef>();
    if (!active || !systemResult) {
      return { resultsMap: rMap, targetsMap: tMap };
    }

    const targets: ColonizationTargetRef[] = [];
    let totalColonies = 0;

    systemResult.zones.forEach((z, zIdx) => {
      z.bodies.forEach((b, bIdx) => {
        if (b.kind !== 'planet') return;
        const claimInfo = getPlanetClaimInfo(b, zIdx, bIdx);
        if (claimInfo) totalColonies += 1;
        const id = planetOverlayKey(zIdx, bIdx);
        const ref: ColonizationTargetRef = {
          id,
          zoneIdx: zIdx,
          bodyIdx: bIdx,
          label: `Planet #${bIdx + 1}`,
          planet: b,
          claimInfo,
        };
        targets.push(ref);
        tMap.set(id, ref);
      });
    });

    const cache = cacheRef.current;
    for (const target of targets) {
      const env = extractPlanetEnvFromBody(target.planet, null);
      const otherColonyCount = Math.max(0, totalColonies - (target.claimInfo ? 1 : 0));
      const planetId = `${sysId}_z${target.zoneIdx}_p${target.bodyIdx + 1}`;
      const evalResult = bestFit
        ? evaluateBestFitSuitability(
            { planetId, planet: env, speciesId, speciesHomeworld, otherColonyCount },
            cache
          )
        : evaluatePlanetSuitability(
            { planetId, planet: env, speciesId, speciesHomeworld, focus, tier, otherColonyCount },
            cache
          );
      rMap.set(target.id, evalResult);
    }

    return { resultsMap: rMap, targetsMap: tMap };
  }, [active, systemResult, sysId, bestFit, focus, tier, speciesId, speciesHomeworld, getPlanetClaimInfo]);

  const activeKey = active ? (pinnedKey ?? hoveredKey) : null;
  const activeTooltipTarget = activeKey ? (targetsMap.get(activeKey) ?? null) : null;
  const activeTooltipResult = activeKey ? (resultsMap.get(activeKey) ?? null) : null;

  const handleSpawnHere = useCallback(
    (target: ColonizationTargetRef, result: PlanetSuitabilityResult) => {
      if (!result.canSpawn || target.claimInfo || !spawnEmpire || !onToggleClaimPlanet) return;
      const env = extractPlanetEnvFromBody(target.planet, null);
      const pKey = `${sysId}_z${target.zoneIdx}_p${target.bodyIdx + 1}`;
      const cacheKey = `${pKey}|${spawnEmpire.id}|${result.designation}`;
      // Hand off cached habitability directly — zero `computeHabitability()` recomputation!
      getOrSpawnColony(cacheKey, {
        id: cacheKey,
        role: result.mappedRole,
        planet: env,
        speciesHomeworld,
        habitabilityOverride: result.habitability,
      });
      onToggleClaimPlanet(
        target.planet,
        target.zoneIdx,
        target.bodyIdx,
        result.designation,
        spawnEmpire.id
      );
      setPinnedKey(null);
    },
    [spawnEmpire, sysId, speciesHomeworld, onToggleClaimPlanet]
  );

  return {
    active,
    setActive,
    bestFit,
    setBestFit,
    focus,
    setFocus,
    tier,
    setTier,
    speciesName,
    speciesId,
    canSpawnAnyEmpire: Boolean(spawnEmpire && onToggleClaimPlanet),
    resultsMap,
    targetsMap,
    hoveredKey,
    setHoveredKey,
    pinnedKey,
    setPinnedKey,
    activeTooltipTarget,
    activeTooltipResult,
    handleSpawnHere,
  };
}
