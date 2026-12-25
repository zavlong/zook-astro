/**
 * Empire claims, system generation / reroll API calls, and camera focus helpers
 * for useStarGenSystemState.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CustomStellarConfig,
  RealisticPlanetBody,
  RealisticStarSystemResult,
  StarGenParams,
} from '../../core/data/starSystemData';
import {
  STARGEN_BENCHMARK_PRESETS,
  convertRealisticToArchitectSystem,
} from '../../core/data/starSystemHelpers';
import { stargenApi } from '../../core/api/stargenApi';
import type { ArchitectSystem } from '../../types/architect';
import {
  type ColonyDesignation,
  type SectorEmpire,
  claimPlanetForEmpire,
  loadEmpiresForSector,
  makeMoonKey,
  makePlanetKey,
  unclaimPlanetForEmpire,
} from '../../core/data/empireSession';
import { universeCache } from '../../core/storage/universeCache';
import { type SelectedMapEntity, type Vec2AU, clamp, log10 } from './types';
import { computeSystem2DLayout, getBodyWorldPosAU } from './math/kepler';

export interface UseStarGenSystemOpsArgs {
  initialParams?: StarGenParams | null;
  logMass: number;
  setLogMass: React.Dispatch<React.SetStateAction<number>>;
  age: number;
  setAge: React.Dispatch<React.SetStateAction<number>>;
  feh: number;
  setFeh: React.Dispatch<React.SetStateAction<number>>;
  forcedMult: 'auto' | '1' | '2' | '3' | '4';
  setForcedMult: React.Dispatch<React.SetStateAction<'auto' | '1' | '2' | '3' | '4'>>;
  setPresetKey: React.Dispatch<React.SetStateAction<string>>;
  systemResult: RealisticStarSystemResult | null;
  setSystemResult: React.Dispatch<React.SetStateAction<RealisticStarSystemResult | null>>;
  customStellarConfig: CustomStellarConfig | undefined;
  setCustomStellarConfig: React.Dispatch<React.SetStateAction<CustomStellarConfig | undefined>>;
  orreryPxPerAU: number;
  setOrreryPxPerAU: React.Dispatch<React.SetStateAction<number>>;
  setOrreryCamAU: React.Dispatch<React.SetStateAction<Vec2AU>>;
  orreryYaw: number;
  orreryPitch: number;
  orreryIncScale: number;
  orreryTimeYr: number;
  setSelectedEntity: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
  setTrackedTarget: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
  onOpenInArchitect: (archSystem: ArchitectSystem) => void;
}

export function useStarGenSystemOps({
  initialParams,
  logMass,
  setLogMass,
  age,
  setAge,
  feh,
  setFeh,
  forcedMult,
  setForcedMult,
  setPresetKey,
  systemResult,
  setSystemResult,
  customStellarConfig,
  setCustomStellarConfig,
  orreryPxPerAU,
  setOrreryPxPerAU,
  setOrreryCamAU,
  orreryYaw,
  orreryPitch,
  orreryIncScale,
  orreryTimeYr,
  setSelectedEntity,
  setTrackedTarget,
  onOpenInArchitect,
}: UseStarGenSystemOpsArgs) {
  const [isFromCache, setIsFromCache] = useState<boolean>(false);
  const [isGeneratingSystem, setIsGeneratingSystem] = useState<boolean>(false);
  const [generatingSystemLabel, setGeneratingSystemLabel] = useState<string>('Star System');
  const genRunIdRef = useRef<number>(0);

  const [sectorEmpires, setSectorEmpires] = useState<SectorEmpire[]>([]);
  const sectorSeed = initialParams?.sectorSeed;
  const sectorColumns = initialParams?.sectorColumns;
  const sectorRows = initialParams?.sectorRows;

  const reloadEmpires = useCallback(() => {
    const loaded = loadEmpiresForSector(
      sectorSeed !== undefined ? sectorSeed : 4289,
      sectorSeed !== undefined ? sectorColumns : undefined,
      sectorSeed !== undefined ? sectorRows : undefined
    );
    setSectorEmpires(loaded.empires);
  }, [sectorSeed, sectorColumns, sectorRows]);

  useEffect(() => {
    reloadEmpires();
  }, [reloadEmpires, systemResult]);

  const currentSysId = systemResult?.step1?.id || initialParams?.id;
  const currentEmpire = useMemo(() => {
    if (!currentSysId) return null;
    return (
      sectorEmpires.find(
        (e) =>
          e.claimedSystemIds?.includes(currentSysId) ||
          (initialParams?.empireId && e.id === initialParams.empireId)
      ) || null
    );
  }, [sectorEmpires, currentSysId, initialParams?.empireId]);

  const getPlanetClaimInfo = useCallback(
    (b: RealisticPlanetBody, zoneIdx: number, bIdx: number, moonIdx?: number) => {
      if (!currentSysId) return null;
      const pKeySpecific = makePlanetKey(currentSysId, `z${zoneIdx}_p${bIdx + 1}`);
      const pKeyLegacy = makePlanetKey(currentSysId, `p${bIdx + 1}`);
      const pKeyRole = b.role ? makePlanetKey(currentSysId, b.role) : '';
      for (const emp of sectorEmpires) {
        if (moonIdx !== undefined) {
          const mKey = makeMoonKey(currentSysId, zoneIdx, bIdx, moonIdx);
          if ((emp.claimedPlanetKeys || []).includes(mKey)) {
            return {
              empire: emp,
              key: mKey,
              designation: (emp.planetDesignations?.[mKey] || 'Colony') as ColonyDesignation,
            };
          }
          continue;
        }
        const keys = emp.claimedPlanetKeys || [];
        if (keys.includes(pKeySpecific)) {
          return {
            empire: emp,
            key: pKeySpecific,
            designation: (emp.planetDesignations?.[pKeySpecific] || 'Colony') as ColonyDesignation,
          };
        }
        if (zoneIdx === 0) {
          if (keys.includes(pKeyLegacy)) {
            return {
              empire: emp,
              key: pKeyLegacy,
              designation: (emp.planetDesignations?.[pKeyLegacy] || 'Colony') as ColonyDesignation,
            };
          }
          if (pKeyRole && keys.includes(pKeyRole)) {
            return {
              empire: emp,
              key: pKeyRole,
              designation: (emp.planetDesignations?.[pKeyRole] || 'Colony') as ColonyDesignation,
            };
          }
        }
      }
      return null;
    },
    [currentSysId, sectorEmpires]
  );

  const handleToggleClaimPlanet = useCallback(
    (
      b: RealisticPlanetBody,
      zoneIdx: number,
      bIdx: number,
      designation?: ColonyDesignation,
      targetEmpireId?: string,
      moonIdx?: number
    ) => {
      if (!currentSysId) return;
      const effSeed = sectorSeed ?? 4289;
      const empireToUse =
        sectorEmpires.find((e) => e.id === targetEmpireId) || currentEmpire || sectorEmpires[0];
      if (!empireToUse) return;
      const pKey =
        moonIdx !== undefined
          ? makeMoonKey(currentSysId, zoneIdx, bIdx, moonIdx)
          : makePlanetKey(currentSysId, `z${zoneIdx}_p${bIdx + 1}`);
      const existing = getPlanetClaimInfo(b, zoneIdx, bIdx, moonIdx);
      if (existing && !designation) {
        unclaimPlanetForEmpire(effSeed, existing.empire.id, existing.key, sectorColumns, sectorRows);
      } else {
        claimPlanetForEmpire(
          effSeed,
          empireToUse.id,
          pKey,
          designation || (existing?.designation ?? 'Colony'),
          sectorColumns,
          sectorRows
        );
      }
      reloadEmpires();
    },
    [currentSysId, sectorSeed, sectorColumns, sectorRows, sectorEmpires, currentEmpire, getPlanetClaimInfo, reloadEmpires]
  );

  const sysMass = +Math.pow(10, logMass).toFixed(3);

  const fitOrreryToFullSystem = useCallback(
    (res: RealisticStarSystemResult) => {
      const layout = computeSystem2DLayout(res);
      setOrreryPxPerAU(clamp(320 / Math.max(0.2, layout.maxExtentAU), 0.15, 4000));
      setOrreryCamAU({ x: 0, y: 0, z: 0 });
      setTrackedTarget(null);
    },
    [setOrreryPxPerAU, setOrreryCamAU, setTrackedTarget]
  );

  const handleTrackBody = (entity: SelectedMapEntity) => {
    setTrackedTarget(entity);
    setSelectedEntity(null);
    if (systemResult) {
      const targetPos = getBodyWorldPosAU(
        systemResult,
        entity,
        orreryTimeYr,
        orreryIncScale,
        orreryPitch,
        orreryYaw,
        orreryPxPerAU
      );
      if (targetPos) setOrreryCamAU(targetPos);
    }
  };

  const handleZoomToEntity = (entity: SelectedMapEntity) => {
    if (!systemResult) return;
    setTrackedTarget(entity);
    const layout = computeSystem2DLayout(systemResult, orreryTimeYr);
    if (entity.kind === 'star') {
      const st = systemResult.hierarchy.stars[entity.starIdx];
      if (!st) return;
      const sPos = layout.starPos[st.label] || { x: 0, y: 0 };
      const sZone = systemResult.zones.find((z) => z.title.startsWith(`Star ${st.label} `));
      const maxPlanetA = sZone ? sZone.bodies.reduce((m, b) => Math.max(m, b.a), sZone.a_in * 4) : 2.5;
      setOrreryCamAU({ x: sPos.x, y: sPos.y, z: 0 });
      setOrreryPxPerAU(clamp(260 / Math.max(0.05, maxPlanetA * 1.25), 0.15, 60000));
      return;
    }
    if (entity.kind === 'split') {
      const sp = systemResult.hierarchy.splits[entity.splitIdx];
      if (!sp) return;
      const bPos = layout.baryPos[sp.pair] || { x: 0, y: 0 };
      setOrreryCamAU({ x: bPos.x, y: bPos.y, z: 0 });
      setOrreryPxPerAU(clamp(260 / Math.max(0.5, sp.a_AU * 2.2), 0.15, 60000));
      return;
    }
    let targetZoom = orreryPxPerAU;
    if (entity.kind === 'planet') {
      const b = systemResult.zones[entity.zoneIdx]?.bodies[entity.bodyIdx];
      targetZoom = b && b.kind === 'planet' ? (b.moons?.length ? 12000 : 22000) : 1200;
    } else if (entity.kind === 'moon') {
      targetZoom = 45000;
    } else if (entity.kind === 'belt') {
      const b = systemResult.zones[entity.zoneIdx]?.bodies[entity.bodyIdx];
      targetZoom = clamp(260 / Math.max(0.5, (b ? b.a : 3.0) * 1.5), 0.15, 60000);
    }
    setOrreryPxPerAU(targetZoom);
    const pos = getBodyWorldPosAU(systemResult, entity, orreryTimeYr, orreryIncScale, orreryPitch, orreryYaw, targetZoom);
    if (pos) setOrreryCamAU(pos);
  };

  const triggerRun = async (params: StarGenParams, forceRegenerate = false) => {
    const effectiveId =
      params.id || `sys_${params.sysMass}_${params.age}_${params.feh}_${params.forcedMult || 'auto'}`;
    if (!forceRegenerate) {
      const cached = params.id
        ? universeCache.getCachedSystem(params.id)
        : universeCache.getLastActiveSystem() || universeCache.getCachedSystem(effectiveId);
      if (cached) {
        setSystemResult(cached);
        if (cached.step1) {
          if (typeof cached.step1.sysMass === 'number' && cached.step1.sysMass > 0) {
            setLogMass(+log10(cached.step1.sysMass).toFixed(3));
          }
          if (typeof cached.step1.age === 'number') setAge(cached.step1.age);
          if (typeof cached.step1.feh === 'number') setFeh(cached.step1.feh);
        }
        setIsFromCache(true);
        setIsGeneratingSystem(false);
        setSelectedEntity(null);
        setTrackedTarget(null);
        fitOrreryToFullSystem(cached);
        return;
      }
    }
    const runId = ++genRunIdRef.current;
    setGeneratingSystemLabel(params.name || params.id || `System (${params.sysMass} M☉)`);
    setIsGeneratingSystem(true);
    try {
      const res = await stargenApi.fetchSystemCached(params);
      if (runId !== genRunIdRef.current) return;
      const sysId = params.id || res.step1?.id || effectiveId;
      if (res.step1 && !res.step1.id) res.step1.id = sysId;
      universeCache.cacheLoadedSystem(sysId, res);
      setIsFromCache(false);
      setSystemResult(res);
      setSelectedEntity(null);
      setTrackedTarget(null);
      fitOrreryToFullSystem(res);
    } finally {
      if (runId === genRunIdRef.current) setIsGeneratingSystem(false);
    }
  };

  useEffect(() => {
    if (initialParams) {
      setLogMass(+log10(initialParams.sysMass).toFixed(3));
      setAge(initialParams.age);
      setFeh(initialParams.feh);
      setForcedMult(initialParams.forcedMult || 'auto');
      setPresetKey('');
      void triggerRun(initialParams, false);
    } else {
      void triggerRun({ sysMass: +Math.pow(10, logMass).toFixed(3), age, feh, forcedMult }, false);
    }
  }, [initialParams]);

  const handleParamChange = (
    newLogMass: number,
    newAge: number,
    newFeh: number,
    newMult: 'auto' | '1' | '2' | '3' | '4',
    clearPreset = true
  ) => {
    setLogMass(newLogMass);
    setAge(newAge);
    setFeh(newFeh);
    setForcedMult(newMult);
    if (clearPreset) setPresetKey('');
    void triggerRun(
      {
        sysMass: +Math.pow(10, newLogMass).toFixed(3),
        age: newAge,
        feh: newFeh,
        forcedMult: newMult,
        seed: Math.floor(Math.random() * 2147483647),
        customStellarConfig: customStellarConfig?.enabled ? customStellarConfig : undefined,
      },
      true
    );
  };

  const handleRollPureIMF = async () => {
    const rollSeed = Math.floor(Math.random() * 2147483647);
    const runId = ++genRunIdRef.current;
    setGeneratingSystemLabel('IMF Random Roll');
    setIsGeneratingSystem(true);
    setPresetKey('');
    setCustomStellarConfig(undefined);
    try {
      const res = await stargenApi.generateSystem({ sysMass, age, feh, forcedMult, seed: rollSeed, rollStep1: true });
      if (runId !== genRunIdRef.current) return;
      setLogMass(+log10(res.step1.sysMass).toFixed(2));
      setAge(res.step1.age);
      setFeh(res.step1.feh);
      const sysId = res.step1?.id || `sys_${res.step1.sysMass}_${res.step1.age}_${res.step1.feh}_${forcedMult}`;
      universeCache.cacheLoadedSystem(sysId, res);
      setIsFromCache(false);
      setSystemResult(res);
      setSelectedEntity(null);
      setTrackedTarget(null);
      fitOrreryToFullSystem(res);
    } finally {
      if (runId === genRunIdRef.current) setIsGeneratingSystem(false);
    }
  };

  const handleRerollKeepSliders = () => {
    void triggerRun(
      {
        sysMass,
        age,
        feh,
        forcedMult,
        id: currentSysId,
        seed: Math.floor(Math.random() * 2147483647),
        customStellarConfig: customStellarConfig?.enabled ? customStellarConfig : undefined,
      },
      true
    );
  };

  const handleApplyCustomStars = (config: CustomStellarConfig, newAge: number, newFeh: number) => {
    const totalMass = +config.stars
      .slice(0, config.nStars)
      .reduce((acc, s) => acc + (Number(s.mass) || 0.5), 0)
      .toFixed(3);
    setCustomStellarConfig(config);
    setLogMass(+log10(Math.max(0.01, totalMass)).toFixed(3));
    setAge(newAge);
    setFeh(newFeh);
    setForcedMult(String(config.nStars) as '1' | '2' | '3' | '4');
    setPresetKey('');
    void triggerRun(
      {
        sysMass: totalMass,
        age: newAge,
        feh: newFeh,
        forcedMult: String(config.nStars) as '1' | '2' | '3' | '4',
        id: currentSysId,
        seed: Math.floor(Math.random() * 2147483647),
        customStellarConfig: config,
      },
      true
    );
  };

  const handleRerollPlanetsOnly = () => {
    let activeConfig = customStellarConfig;
    if (!activeConfig?.enabled && systemResult && systemResult.hierarchy.stars.length > 0) {
      const nSt = Math.min(4, Math.max(1, systemResult.hierarchy.stars.length)) as 1 | 2 | 3 | 4;
      activeConfig = {
        enabled: true,
        nStars: nSt,
        trinaryTopology: systemResult.hierarchy.archName.includes('A + (B+C)') ? 'A_BC' : 'AB_C',
        stars: systemResult.hierarchy.stars.slice(0, nSt).map((st) => ({
          label: st.label,
          mass: st.mass,
          overrideMode: 'custom',
          category: st.category,
          spectralType: st.spectralType,
          lumNum: st.lumNum,
          radius: st.radius,
          Teff: st.Teff,
          colorHex: st.colorHex,
        })),
        splits: systemResult.hierarchy.splits.map((sp) => ({ a_AU: sp.a_AU, e: sp.e })),
      };
      setCustomStellarConfig(activeConfig);
    }
    void triggerRun(
      {
        sysMass,
        age,
        feh,
        forcedMult,
        id: currentSysId,
        seed: Math.floor(Math.random() * 2147483647),
        customStellarConfig: activeConfig,
      },
      true
    );
  };

  const handleSelectPreset = (key: string) => {
    setPresetKey(key);
    const p = STARGEN_BENCHMARK_PRESETS[key];
    if (!p) return;
    setCustomStellarConfig(undefined);
    handleParamChange(+log10(p.sysMass).toFixed(2), p.age, p.feh, p.forcedMult, false);
  };

  const sendZoneToArchitect = (zoneIdx: number) => {
    if (!systemResult) return;
    onOpenInArchitect(convertRealisticToArchitectSystem(systemResult, zoneIdx));
  };

  return {
    sysMass,
    isFromCache,
    isGeneratingSystem,
    generatingSystemLabel,
    sectorEmpires,
    currentEmpire,
    currentSysId,
    getPlanetClaimInfo,
    handleToggleClaimPlanet,
    fitOrreryToFullSystem,
    handleTrackBody,
    handleZoomToEntity,
    handleParamChange,
    handleRollPureIMF,
    handleRerollKeepSliders,
    handleApplyCustomStars,
    handleRerollPlanetsOnly,
    handleSelectPreset,
    sendZoneToArchitect,
  };
}
