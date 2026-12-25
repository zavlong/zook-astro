import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Layers,
  ZoomIn,
  ZoomOut,
  Box,
} from 'lucide-react';
import {
  CustomStellarConfig,
  RealisticPlanetBody,
  RealisticStarSystemResult,
  STARGEN_BENCHMARK_PRESETS,
  StarGenParams,
  rollStep1,
  runRealisticGenerator,
} from '../../core/generation/realisticStarGen';
import { GenerationLoadingOverlay, yieldToMainThread } from '../ui/GenerationLoadingOverlay';
import {
  SelectedMapEntity,
  clamp,
  log10,
} from './types';
import {
  DEFAULT_ORRERY_SPEED_DPS,
} from './math/kepler';
import { SystemJsonManagerModal } from './modals/SystemJsonManagerModal';
import { PreProgramStarModal } from './modals/PreProgramStarModal';
import { SystemEditorModal } from './modals/SystemEditorModal';
import { EntityDossierRouterModal } from './modals/EntityDossierRouterModal';
import { StarGenHeaderControls } from './panels/StarGenHeaderControls';
import { SystemSchematicView } from './views/SystemSchematicView';
import { SystemOrrery3DView } from './views/SystemOrrery3DView';
import {
  loadEmpiresForSector,
  claimPlanetForEmpire,
  unclaimPlanetForEmpire,
  makePlanetKey,
  makeMoonKey,
  SectorEmpire,
  ColonyDesignation,
} from '../../core/generation/empireGen';
import { universeCache } from '../../core/storage/universeCache';
import { PlanetarySurfaceTarget } from '../surface/PlanetarySurfaceApp';

interface RealisticStarGenAppProps {
  initialParams?: StarGenParams | null;
  onBackToSectorHex?: () => void;
  showUI?: boolean;
  onOpenSurfaceGen?: (target: PlanetarySurfaceTarget) => void;
  isActive?: boolean;
}

export const RealisticStarGenApp: React.FC<RealisticStarGenAppProps> = ({
  initialParams,
  onBackToSectorHex,
  showUI = false,
  onOpenSurfaceGen,
  isActive = true,
}) => {
  // Step 1-2 Controls
  const [logMass, setLogMass] = useState<number>(0.02);
  const [age, setAge] = useState<number>(4.6);
  const [feh, setFeh] = useState<number>(0.0);
  const [forcedMult, setForcedMult] = useState<'auto' | '1' | '2' | '3' | '4'>('auto');
  const [presetKey, setPresetKey] = useState<string>('');

  // Generated System Result
  const [systemResult, setSystemResult] = useState<RealisticStarSystemResult | null>(null);

  // Map View Mode & Zoom (3D GPU Orrery is the default view)
  const [mapMode, setMapMode] = useState<'orrery3d' | 'schematic'>('orrery3d');
  const [mapZoom, setMapZoom] = useState<number>(1.0);

  // 3D Orrery Playback & Tracking State
  const [orreryPlaying, setOrreryPlaying] = useState<boolean>(false);
  const [orrerySpeed, setOrrerySpeed] = useState<number>(DEFAULT_ORRERY_SPEED_DPS); // Earth days/second (1 to 1000)
  const [trackedTarget, setTrackedTarget] = useState<SelectedMapEntity | null>(null);

  // Click-to-Blow-Up Selected Entity Modal State
  const [selectedEntity, setSelectedEntity] = useState<SelectedMapEntity | null>(null);

  // Modals (JSON Import/Export & Pre-Program Star Data & Universal Architect)
  const [showJsonModal, setShowJsonModal] = useState<boolean>(false);
  const [showPreProgramModal, setShowPreProgramModal] = useState<boolean>(false);
  const [showSystemEditorModal, setShowSystemEditorModal] = useState<boolean>(false);
  const [customStellarConfig, setCustomStellarConfig] = useState<
    CustomStellarConfig | undefined
  >(undefined);

  // Quick Jump Hierarchy Tree on left side (toggled with J or button - defaults to open)
  const [showQuickJump, setShowQuickJump] = useState<boolean>(true);

  // Active Planet/Moon Target for Quick-Jump Hierarchy Action Buttons (Planet Data & Planet Surface)
  const [activeHierarchyPlanet, setActiveHierarchyPlanet] = useState<{
    kind: 'planet' | 'moon';
    zoneIdx: number;
    bodyIdx: number;
    moonIdx?: number;
  } | null>(null);

  // Sync activeHierarchyPlanet with trackedTarget or selectedEntity
  useEffect(() => {
    if (trackedTarget && (trackedTarget.kind === 'planet' || trackedTarget.kind === 'moon')) {
      setActiveHierarchyPlanet({
        kind: trackedTarget.kind,
        zoneIdx: trackedTarget.zoneIdx,
        bodyIdx: trackedTarget.bodyIdx,
        moonIdx: trackedTarget.kind === 'moon' ? trackedTarget.moonIdx : undefined,
      });
    } else if (selectedEntity && (selectedEntity.kind === 'planet' || selectedEntity.kind === 'moon')) {
      setActiveHierarchyPlanet({
        kind: selectedEntity.kind,
        zoneIdx: selectedEntity.zoneIdx,
        bodyIdx: selectedEntity.bodyIdx,
        moonIdx: selectedEntity.kind === 'moon' ? selectedEntity.moonIdx : undefined,
      });
    }
  }, [trackedTarget, selectedEntity]);

  // Set default activeHierarchyPlanet when a new system is loaded (habitable first, else first planet)
  useEffect(() => {
    if (!systemResult) return;
    let bestTarget: { zoneIdx: number; bodyIdx: number } | null = null;
    let foundHabitable = false;
    for (let zIdx = 0; zIdx < systemResult.zones.length; zIdx++) {
      const zone = systemResult.zones[zIdx];
      for (let bIdx = 0; bIdx < zone.bodies.length; bIdx++) {
        const b = zone.bodies[bIdx];
        if (b.kind === 'planet') {
          if (!bestTarget) bestTarget = { zoneIdx: zIdx, bodyIdx: bIdx };
          if (b.hydrosphere?.biosphere && b.hydrosphere.biosphere !== 'none') {
            bestTarget = { zoneIdx: zIdx, bodyIdx: bIdx };
            foundHabitable = true;
            break;
          }
        }
      }
      if (foundHabitable) break;
    }
    if (bestTarget) {
      setActiveHierarchyPlanet({
        kind: 'planet',
        zoneIdx: bestTarget.zoneIdx,
        bodyIdx: bestTarget.bodyIdx,
      });
    }
  }, [systemResult?.step1?.id, systemResult?.roll]);

  // Resolve active planet data object for the hierarchy footer
  const resolvedActivePlanet = useMemo(() => {
    if (!systemResult) return null;
    let target = activeHierarchyPlanet;

    if (!target || !systemResult.zones[target.zoneIdx]?.bodies[target.bodyIdx]) {
      for (let zIdx = 0; zIdx < systemResult.zones.length; zIdx++) {
        const zone = systemResult.zones[zIdx];
        for (let bIdx = 0; bIdx < zone.bodies.length; bIdx++) {
          if (zone.bodies[bIdx].kind === 'planet') {
            target = { kind: 'planet', zoneIdx: zIdx, bodyIdx: bIdx };
            break;
          }
        }
        if (target) break;
      }
    }

    if (!target) return null;
    const zone = systemResult.zones[target.zoneIdx];
    const planet = zone?.bodies[target.bodyIdx] as RealisticPlanetBody | undefined;
    if (!planet || planet.kind !== 'planet') return null;

    const moon =
      target.kind === 'moon' && target.moonIdx !== undefined
        ? planet.moons?.[target.moonIdx] ?? null
        : null;

    return {
      kind: target.kind,
      zoneIdx: target.zoneIdx,
      bodyIdx: target.bodyIdx,
      moonIdx: target.moonIdx,
      zone,
      planet,
      moon,
    };
  }, [systemResult, activeHierarchyPlanet]);

  // Transition state when returning to Sector Hex Map
  const [isExitingToSector, setIsExitingToSector] = useState<boolean>(false);
  const exitTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current) {
        clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  const handleBackToSectorWithTransition = useCallback(() => {
    if (!onBackToSectorHex || isExitingToSector) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      onBackToSectorHex();
      return;
    }

    setIsExitingToSector(true);

    if (exitTimerRef.current) {
      clearTimeout(exitTimerRef.current);
    }
    exitTimerRef.current = setTimeout(() => {
      onBackToSectorHex();
    }, 350);
  }, [onBackToSectorHex, isExitingToSector]);

  // Sector Empires & System Sovereignty State
  const [sectorEmpires, setSectorEmpires] = useState<SectorEmpire[]>([]);

  const sectorSeed = initialParams?.sectorSeed;
  const sectorColumns = initialParams?.sectorColumns;
  const sectorRows = initialParams?.sectorRows;

  const reloadEmpires = useCallback(() => {
    if (sectorSeed !== undefined) {
      const loaded = loadEmpiresForSector(sectorSeed, sectorColumns, sectorRows);
      setSectorEmpires(loaded.empires);
    } else {
      const loaded = loadEmpiresForSector(4289);
      setSectorEmpires(loaded.empires);
    }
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
        // Only zone 0 (primary star) falls back to legacy unprefixed keys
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
        sectorEmpires.find((e) => e.id === targetEmpireId) ||
        currentEmpire ||
        sectorEmpires[0];
      if (!empireToUse) return;

      const pKey =
        moonIdx !== undefined
          ? makeMoonKey(currentSysId, zoneIdx, bIdx, moonIdx)
          : makePlanetKey(currentSysId, `z${zoneIdx}_p${bIdx + 1}`);
      const existing = getPlanetClaimInfo(b, zoneIdx, bIdx, moonIdx);

      if (existing && !designation) {
        // Relinquish
        unclaimPlanetForEmpire(effSeed, existing.empire.id, existing.key, sectorColumns, sectorRows);
      } else {
        // Claim / Update designation
        const des = designation || (existing?.designation ?? 'Colony');
        claimPlanetForEmpire(effSeed, empireToUse.id, pKey, des, sectorColumns, sectorRows);
      }
      reloadEmpires();
    },
    [currentSysId, sectorSeed, sectorColumns, sectorRows, sectorEmpires, currentEmpire, getPlanetClaimInfo, reloadEmpires]
  );

  const sysMass = +Math.pow(10, logMass).toFixed(3);

  const handleTrackBody = (entity: SelectedMapEntity) => {
    setTrackedTarget(entity);
    setSelectedEntity(null);
  };

  // System persistent cache status & loading state
  const [isFromCache, setIsFromCache] = useState<boolean>(false);
  const [isGeneratingSystem, setIsGeneratingSystem] = useState<boolean>(false);
  const [generatingSystemLabel, setGeneratingSystemLabel] = useState<string>('Star System');
  const genRunIdRef = useRef<number>(0);

  const triggerRun = async (params: StarGenParams, forceRegenerate = false) => {
    const effectiveId =
      params.id ||
      `sys_${params.sysMass}_${params.age}_${params.feh}_${params.forcedMult || 'auto'}`;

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
        return;
      }
    }

    const runId = ++genRunIdRef.current;
    setGeneratingSystemLabel(params.name || params.id || `System (${params.sysMass} M☉)`);
    setIsGeneratingSystem(true);

    await yieldToMainThread();
    if (runId !== genRunIdRef.current) return;

    const res = runRealisticGenerator(params);
    const sysId = params.id || res.step1?.id || effectiveId;
    if (res.step1 && !res.step1.id) {
      res.step1.id = sysId;
    }
    universeCache.cacheLoadedSystem(sysId, res);
    if (runId !== genRunIdRef.current) return;

    setIsFromCache(false);
    setSystemResult(res);
    setSelectedEntity(null);
    setTrackedTarget(null);
    setIsGeneratingSystem(false);
  };

  useEffect(() => {
    if (initialParams) {
      const newLogM = +log10(initialParams.sysMass).toFixed(3);
      setLogMass(newLogM);
      setAge(initialParams.age);
      setFeh(initialParams.feh);
      setForcedMult(initialParams.forcedMult || 'auto');
      setPresetKey('');
      void triggerRun(initialParams, false);
    } else {
      void triggerRun(
        {
          sysMass: +Math.pow(10, logMass).toFixed(3),
          age,
          feh,
          forcedMult,
        },
        false
      );
    }
  }, [initialParams]);

  // Close blow-up modal on Escape
  useEffect(() => {
    if (!isActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedEntity) setSelectedEntity(null);
        else if (showPreProgramModal) setShowPreProgramModal(false);
        else if (showJsonModal) setShowJsonModal(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isActive, selectedEntity, showPreProgramModal, showJsonModal]);

  // Keyboard navigation: Page Up for higher view level (Sector Hex Map), Page Down already at System
  useEffect(() => {
    if (!isActive) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const isPageKey =
        e.key === 'PageDown' ||
        e.code === 'PageDown' ||
        e.key === 'PageUp' ||
        e.code === 'PageUp';
      const isQuickJumpKey = e.key === 'j' || e.key === 'J';
      if (!isPageKey && !isQuickJumpKey) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (selectedEntity || showJsonModal || showPreProgramModal) return;

      if (isQuickJumpKey) {
        e.preventDefault();
        e.stopPropagation();
        setShowQuickJump((v) => !v);
        return;
      }

      if (e.key === 'PageUp' || e.code === 'PageUp') {
        e.preventDefault();
        e.stopPropagation();
        handleBackToSectorWithTransition();
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isActive,
    selectedEntity,
    showJsonModal,
    showPreProgramModal,
    handleBackToSectorWithTransition,
  ]);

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
    triggerRun(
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

  const handleRollPureIMF = () => {
    const p = rollStep1();
    const newLogM = +log10(p.sysMass).toFixed(2);
    setLogMass(newLogM);
    setAge(p.age);
    setFeh(p.feh);
    setPresetKey('');
    setCustomStellarConfig(undefined);
    triggerRun(
      {
        sysMass: p.sysMass,
        age: p.age,
        feh: p.feh,
        forcedMult,
        seed: Math.floor(Math.random() * 2147483647),
      },
      true
    );
  };

  const handleRerollKeepSliders = () => {
    triggerRun(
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

  const handleApplyCustomStars = (
    config: CustomStellarConfig,
    newAge: number,
    newFeh: number
  ) => {
    const totalMass = +config.stars
      .slice(0, config.nStars)
      .reduce((acc, s) => acc + (Number(s.mass) || 0.5), 0)
      .toFixed(3);
    const newLogM = +log10(Math.max(0.01, totalMass)).toFixed(3);
    setCustomStellarConfig(config);
    setLogMass(newLogM);
    setAge(newAge);
    setFeh(newFeh);
    setForcedMult(String(config.nStars) as '1' | '2' | '3' | '4');
    setPresetKey('');
    triggerRun(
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
        trinaryTopology: systemResult.hierarchy.archName.includes('A + (B+C)')
          ? 'A_BC'
          : 'AB_C',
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
        splits: systemResult.hierarchy.splits.map((sp) => ({
          a_AU: sp.a_AU,
          e: sp.e,
        })),
      };
      setCustomStellarConfig(activeConfig);
    }
    triggerRun(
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
    const newLogM = +log10(p.sysMass).toFixed(2);
    handleParamChange(newLogM, p.age, p.feh, p.forcedMult, false);
  };

  return (
    <div className={`w-full h-full ${showUI ? 'overflow-y-auto p-3 gap-3' : 'overflow-hidden p-0 gap-0'} bg-[#060911] text-slate-100 custom-scrollbar flex flex-col relative`}>
      {isGeneratingSystem && (
        <GenerationLoadingOverlay
          title={`Synthesizing ${generatingSystemLabel}`}
          subtitle={`Mass: ${sysMass} M☉ • Age: ${age.toFixed(2)} Gyr • [Fe/H]: ${feh >= 0 ? `+${feh.toFixed(2)}` : feh.toFixed(2)} dex`}
          detail="Computing protoplanetary disk condensation zones, Keplerian resonances, atmospheres, and biospheres..."
          accentColor="#38bdf8"
        />
      )}

      {/* Imperial Sovereignty Banner & Top Control / Slider Deck */}
      <StarGenHeaderControls
        showUI={showUI}
        currentEmpire={currentEmpire}
        currentSysId={currentSysId}
        systemResult={systemResult}
        isFromCache={isFromCache}
        onBackToSectorHex={onBackToSectorHex}
        onBackToSectorWithTransition={handleBackToSectorWithTransition}
        onRollPureIMF={handleRollPureIMF}
        onRerollKeepSliders={handleRerollKeepSliders}
        onRerollPlanetsOnly={handleRerollPlanetsOnly}
        onOpenSystemEditor={() => setShowSystemEditorModal(true)}
        onOpenPreProgramModal={() => setShowPreProgramModal(true)}
        customStellarConfig={customStellarConfig}
        onOpenJsonModal={() => setShowJsonModal(true)}
        logMass={logMass}
        age={age}
        feh={feh}
        forcedMult={forcedMult}
        presetKey={presetKey}
        onParamChange={handleParamChange}
        onSelectPreset={handleSelectPreset}
      />

      {/* Main Unified System Map Box */}
      {systemResult && (
        <div className={`flex-1 flex flex-col ${showUI ? 'bg-[#0e131d] border border-[#2a3852] rounded-xl p-3.5 gap-3 shadow-lg' : 'bg-transparent border-0 rounded-none p-0 gap-0 h-full w-full'}`}>
          {showUI && (
            <div className="flex flex-wrap justify-between items-center gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase text-sky-400 tracking-wider font-mono">
                  System Map
                </span>
              </div>

              <div className="flex items-center gap-2">
                {/* Map View Switcher */}
                <div className="flex items-center bg-[#151d2c] p-0.5 rounded-lg border border-[#2a3852] text-xs font-mono">
                  <button
                    type="button"
                    onClick={() => setMapMode('orrery3d')}
                    className={`px-2.5 py-1 rounded-md flex items-center gap-1 cursor-pointer transition ${
                      mapMode === 'orrery3d'
                        ? 'bg-gradient-to-r from-cyan-600 to-blue-600 text-white font-bold shadow-md shadow-cyan-500/20'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Box className="w-3.5 h-3.5" />
                    3D Orrery
                  </button>
                  <button
                    type="button"
                    onClick={() => setMapMode('schematic')}
                    className={`px-2.5 py-1 rounded-md flex items-center gap-1 cursor-pointer transition ${
                      mapMode === 'schematic'
                        ? 'bg-sky-600 text-white font-bold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Schematic
                  </button>
                </div>

                {mapMode === 'schematic' && (
                  <div className="flex items-center gap-1 bg-[#151d2c] px-2 py-1 rounded-lg border border-[#2a3852] text-xs font-mono">
                    <button
                      type="button"
                      onClick={() => setMapZoom((z) => clamp(+(z - 0.2).toFixed(1), 1.0, 2.4))}
                      className="text-slate-300 hover:text-white cursor-pointer"
                      title="Zoom Out"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-[11px] text-sky-400 px-1">
                      {Math.round(mapZoom * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setMapZoom((z) => clamp(+(z + 0.2).toFixed(1), 1.0, 2.4))}
                      className="text-slate-300 hover:text-white cursor-pointer"
                      title="Zoom In"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Render System Map (3D GPU Orrery or Schematic) */}
          {mapMode === 'orrery3d' ? (
            <SystemOrrery3DView
              systemResult={systemResult}
              selectedEntity={selectedEntity}
              setSelectedEntity={setSelectedEntity}
              trackedTarget={trackedTarget}
              setTrackedTarget={setTrackedTarget}
              isPlaying={orreryPlaying}
              setIsPlaying={setOrreryPlaying}
              speed={orrerySpeed}
              setSpeed={setOrrerySpeed}
              showUI={showUI}
              showQuickJump={showQuickJump}
              setShowQuickJump={setShowQuickJump}
              setActiveHierarchyPlanet={setActiveHierarchyPlanet}
              resolvedActivePlanet={resolvedActivePlanet}
              onOpenSurfaceGen={onOpenSurfaceGen}
              getPlanetClaimInfo={getPlanetClaimInfo}
            />
          ) : (
            <SystemSchematicView
              systemResult={systemResult}
              mapZoom={mapZoom}
              selectedEntity={selectedEntity}
              setSelectedEntity={setSelectedEntity}
              setMapMode={(m) => {
                if (m === 'schematic' || m === 'orrery3d') setMapMode(m);
              }}
              handleTrackBody={handleTrackBody}
              getPlanetClaimInfo={getPlanetClaimInfo}
              currentEmpire={currentEmpire}
            />
          )}
        </div>
      )}

      {/* Click-to-Blow-Up Full Details Modal */}
      <EntityDossierRouterModal
        selectedEntity={selectedEntity}
        systemResult={systemResult}
        onSelectEntity={setSelectedEntity}
        onTrackInOrrery={(ent) => {
          handleTrackBody(ent);
          setMapMode((prev) => (prev === 'schematic' ? 'orrery3d' : prev));
        }}
        onOpenPreProgramStars={() => setShowPreProgramModal(true)}
        onClose={() => setSelectedEntity(null)}
        currentEmpire={currentEmpire}
        sectorEmpires={sectorEmpires}
        getPlanetClaimInfo={getPlanetClaimInfo}
        onToggleClaimPlanet={handleToggleClaimPlanet}
        onOpenSurfaceGen={onOpenSurfaceGen}
      />

      {/* Pre-Program Star Data Modal */}
      {showPreProgramModal && (
        <PreProgramStarModal
          currentConfig={customStellarConfig}
          currentAge={age}
          currentFeh={feh}
          currentSystem={systemResult}
          onApplyAndGeneratePlanets={handleApplyCustomStars}
          onDisableCustomStars={() => setCustomStellarConfig(undefined)}
          onClose={() => setShowPreProgramModal(false)}
        />
      )}

      {/* JSON Import/Export Modal */}
      {showJsonModal && (
        <SystemJsonManagerModal
          systemResult={systemResult}
          onImportSystem={(imported) => {
            universeCache.setLastActiveSystem(imported);
            setSystemResult(imported);
            setSelectedEntity(null);
            setTrackedTarget(null);
            setShowJsonModal(false);
          }}
          onClose={() => setShowJsonModal(false)}
        />
      )}

      {/* Universal Star & Planet Architect Modal */}
      {showSystemEditorModal && systemResult && (
        <SystemEditorModal
          isOpen={showSystemEditorModal}
          systemResult={systemResult}
          onSave={(updated) => {
            const sysId = updated.step1?.id || initialParams?.id || 'system';
            universeCache.cacheLoadedSystem(sysId, updated);
            universeCache.setLastActiveSystem(updated);
            setSystemResult(updated);
            setSelectedEntity(null);
            setTrackedTarget(null);
            setShowSystemEditorModal(false);
          }}
          onClose={() => setShowSystemEditorModal(false)}
        />
      )}
    </div>
  );
};
