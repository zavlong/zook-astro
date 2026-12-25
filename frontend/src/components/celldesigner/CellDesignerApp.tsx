import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Dna,
  FlaskConical,
  HelpCircle,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import {
  computeBiochemistryTelemetry,
  SOLVENT_PROPERTIES,
} from '../../core/celldesigner/biochemistry';
import {
  AMMONIA_GENETIC_CONFIG,
  DEFAULT_GENETIC_CONFIG,
} from '../../core/celldesigner/genetics';
import {
  AMMONIA_PROTEIN_CONFIG,
  DEFAULT_PROTEIN_CONFIG,
} from '../../core/celldesigner/proteins';
import {
  attachAtomToTarget,
  ElementSymbol,
  persistSavedMolecules,
} from '../../core/celldesigner/customMolecule';
import {
  cellDesignerApi,
  toCustomMolecule,
  toMoleculeInput,
} from '../../core/api/cellDesignerApi';
import { getOrganelleUpgradeCost, ORGANELLE_CATALOG } from '../../core/celldesigner/organelles';
import { BuilderToolMode } from './CustomMoleculePanel';
import {
  createInitialWorld,
  PlayerInputState,
  stepSimulation,
  triggerMitosis,
} from '../../core/celldesigner/simulation';
import {
  BiochemistryConfig,
  CellWorldState,
  OrganelleId,
  OrganelleInstance,
  SolventType,
} from '../../core/celldesigner/types';
import { BiochemistryPanel, LeftLabTab } from './BiochemistryPanel';
import { CellCanvas } from './CellCanvas';
import { CellGuideModal } from './CellGuideModal';
import { MolecularViewer3D } from './MolecularViewer3D';
import { OrganelleEvolutionPanel } from './OrganelleEvolutionPanel';

interface CellDesignerAppProps {
  onGoHome: () => void;
}

export const CellDesignerApp: React.FC<CellDesignerAppProps> = ({ onGoHome }) => {
  const worldRef = useRef<CellWorldState>(createInitialWorld());
  const inputRef = useRef<PlayerInputState>({
    moveX: 0,
    moveY: 0,
    depthAxis: 0,
    pointerActive: false,
    pointerWorldX: 0,
    pointerWorldY: 0,
    dashPressed: false,
  });

  const [, setHudTick] = useState(0);
  const [showBiochem, setShowBiochem] = useState(true);
  const [showEvo, setShowEvo] = useState(true);
  const [leftTab, setLeftTab] = useState<LeftLabTab>('biochem');
  const [centerView, setCenterView] = useState<'ocean' | '3d-mol'>('ocean');
  const [selectedElement, setSelectedElement] = useState<ElementSymbol>('C');
  const [bondOrder, setBondOrder] = useState<1 | 2 | 3>(1);
  const [toolMode, setToolMode] = useState<BuilderToolMode>('add');
  const [selectedAtomId, setSelectedAtomId] = useState<number | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  // Staged Next-Generation Blueprint (applies to living cell only upon Mitosis / Division)
  const [draftConfig, setDraftConfig] = useState<BiochemistryConfig>(
    () => ({ ...worldRef.current.player.biochemistry })
  );
  const [draftOrganelles, setDraftOrganelles] = useState<OrganelleInstance[]>(
    () => worldRef.current.player.organelles.map((o) => ({ ...o }))
  );
  const [hasPendingEvolution, setHasPendingEvolution] = useState(false);

  // Hydrate saved molecules & loadouts from Go API when authenticated (guest falls back to starter library)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [molecules, loadouts] = await Promise.all([
          cellDesignerApi.listMolecules({ scope: 'all' }),
          cellDesignerApi.listLoadouts({ scope: 'mine' }),
        ]);
        if (cancelled) return;
        if (molecules.length > 0) {
          const converted = molecules.map(toCustomMolecule);
          persistSavedMolecules(converted);
          setDraftConfig((prev) => ({
            ...prev,
            moleculeLibrary: converted,
            customMolecule: converted[0] || prev.customMolecule,
          }));
        }
        if (loadouts.length > 0) {
          const latest = loadouts[0];
          const cfg = latest.config as Partial<BiochemistryConfig>;
          if (cfg && typeof cfg === 'object') {
            setDraftConfig((prev) => ({ ...prev, ...cfg }));
          }
          if (Array.isArray(latest.organelles) && latest.organelles.length > 0) {
            setDraftOrganelles(latest.organelles);
          }
        }
      } catch {
        // Guest or offline mode: keep in-memory starter library
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Main physics/simulation loop
  useEffect(() => {
    let rafId = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      stepSimulation(worldRef.current, dt, inputRef.current);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Keyboard steering (WASD / Arrows + R/F, Space/Shift, PgUp/PgDn for Depth + E for Dash)
  useEffect(() => {
    const keys = new Set<string>();
    const updateAxes = () => {
      let mx = 0;
      let my = 0;
      let dz = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;

      if (keys.has('KeyR') || keys.has('Space') || keys.has('PageUp')) dz -= 1;
      if (keys.has('KeyF') || keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('PageDown')) dz += 1;

      inputRef.current.moveX = mx;
      inputRef.current.moveY = my;
      inputRef.current.depthAxis = Math.max(-1, Math.min(1, dz));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.code === 'Space' || e.code === 'PageUp' || e.code === 'PageDown') {
        e.preventDefault();
      }
      if (e.code === 'KeyE') {
        inputRef.current.dashPressed = true;
      }
      keys.add(e.code);
      updateAxes();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyE') {
        inputRef.current.dashPressed = false;
      }
      keys.delete(e.code);
      updateAxes();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const world = worldRef.current;
  const p = world.player;
  const telemetry = computeBiochemistryTelemetry(
    draftConfig,
    draftOrganelles,
    p.localTempK,
    p.localLight,
    p.localVentIntensity
  );

  const forceHudUpdate = useCallback(() => {
    setHudTick((t) => (t + 1) % 100000);
  }, []);

  const syncMoleculeChangeToCloud = useCallback((next: BiochemistryConfig, prev: BiochemistryConfig) => {
    if (next.customMolecule !== prev.customMolecule && next.customMolecule.atoms.length > 0) {
      const mol = next.customMolecule;
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(mol.id);
      if (isUuid) {
        void cellDesignerApi.updateMolecule(mol.id, toMoleculeInput(mol)).catch(() => {});
      }
    }
  }, []);

  const handleChangeConfig = useCallback(
    (next: BiochemistryConfig) => {
      setDraftConfig((prev) => {
        syncMoleculeChangeToCloud(next, prev);
        return next;
      });
      setHasPendingEvolution(true);
      forceHudUpdate();
    },
    [forceHudUpdate, syncMoleculeChangeToCloud]
  );

  const handleSelectSolvent = useCallback(
    (solvent: SolventType) => {
      const solv = SOLVENT_PROPERTIES[solvent];
      const nextCfg: BiochemistryConfig = {
        ...draftConfig,
        solvent,
        temperatureK: solv.defaultTempK,
        membrane: solvent === 'ammonia' ? 'cryo_lipopeptide' : 'phospholipid',
        polymer: solvent === 'ammonia' ? 'trehalose_hydrogel' : 'actin_cytoskeleton',
        pigmentHex: solvent === 'ammonia' ? '#c084fc' : '#38bdf8',
        genetics: solvent === 'ammonia' ? { ...AMMONIA_GENETIC_CONFIG } : { ...DEFAULT_GENETIC_CONFIG },
        protein: solvent === 'ammonia' ? { ...AMMONIA_PROTEIN_CONFIG } : { ...DEFAULT_PROTEIN_CONFIG },
      };
      // Switch ocean medium immediately while keeping organelle draft staged
      const fresh = createInitialWorld(nextCfg);
      fresh.player.evoPoints = worldRef.current.player.evoPoints;
      fresh.player.generation = worldRef.current.player.generation;
      fresh.player.organelles = [...worldRef.current.player.organelles];
      worldRef.current = fresh;
      setDraftConfig(nextCfg);
      forceHudUpdate();
    },
    [draftConfig, forceHudUpdate]
  );

  const handlePlaceOrganelle = useCallback(
    (id: OrganelleId, angle: number, distRatio: number, bilateral: boolean) => {
      const cost = ORGANELLE_CATALOG[id].baseEpCost * (bilateral ? 2 : 1);
      if (worldRef.current.player.evoPoints < cost) return;
      worldRef.current.player.evoPoints -= cost;
      const clampedR = Math.max(0.05, Math.min(0.88, distRatio));
      setDraftOrganelles((prev) => {
        const next = [...prev, { id, level: 1, angle, distRatio: clampedR }];
        if (bilateral) next.push({ id, level: 1, angle: -angle, distRatio: clampedR });
        return next;
      });
      setHasPendingEvolution(true);
      forceHudUpdate();
    },
    [forceHudUpdate]
  );

  const handleMoveOrganelle = useCallback((index: number, angle: number, distRatio: number) => {
    const clampedR = Math.max(0.04, Math.min(0.88, distRatio));
    setDraftOrganelles((prev) =>
      prev.map((o, i) => (i === index ? { ...o, angle, distRatio: clampedR } : o))
    );
    setHasPendingEvolution(true);
  }, []);

  const handleUpgradeOrganelleAt = useCallback(
    (index: number) => {
      const org = draftOrganelles[index];
      if (!org) return;
      const def = ORGANELLE_CATALOG[org.id];
      const cost = getOrganelleUpgradeCost(org.id, org.level);
      if (org.level >= def.maxLevel || worldRef.current.player.evoPoints < cost) return;
      worldRef.current.player.evoPoints -= cost;
      setDraftOrganelles((prev) =>
        prev.map((o, i) => (i === index ? { ...o, level: o.level + 1 } : o))
      );
      setHasPendingEvolution(true);
      forceHudUpdate();
    },
    [draftOrganelles, forceHudUpdate]
  );

  const handleRemoveOrganelleAt = useCallback(
    (index: number) => {
      const org = draftOrganelles[index];
      if (!org) return;
      const refund = ORGANELLE_CATALOG[org.id].baseEpCost + (org.level - 1) * 2;
      worldRef.current.player.evoPoints += Math.max(1, refund);
      setDraftOrganelles((prev) => prev.filter((_, i) => i !== index));
      setHasPendingEvolution(true);
      forceHudUpdate();
    },
    [draftOrganelles, forceHudUpdate]
  );

  const handleTriggerMitosis = useCallback(() => {
    if (triggerMitosis(worldRef.current, draftConfig, draftOrganelles)) {
      setHasPendingEvolution(false);
      forceHudUpdate();
      void cellDesignerApi
        .createLoadout({
          name: `Gen ${worldRef.current.player.generation} (${draftConfig.solvent})`,
          solvent: draftConfig.solvent,
          config: draftConfig,
          organelles: draftOrganelles,
        })
        .catch(() => {});
    }
  }, [draftConfig, draftOrganelles, forceHudUpdate]);

  const handleTogglePause = () => {
    worldRef.current.paused = !worldRef.current.paused;
    forceHudUpdate();
  };

  const handleReset = () => {
    const fresh = createInitialWorld(draftConfig);
    worldRef.current = fresh;
    setDraftOrganelles(fresh.player.organelles.map((o) => ({ ...o })));
    setHasPendingEvolution(false);
    forceHudUpdate();
  };

  const handleClickAtom = useCallback(
    (atomId: number) => {
      const mol = draftConfig.customMolecule;
      const updateMolAndLib = (nextMol: typeof mol) => {
        const exists = draftConfig.moleculeLibrary.some((m) => m.id === nextMol.id);
        const nextLib = exists
          ? draftConfig.moleculeLibrary.map((m) => (m.id === nextMol.id ? nextMol : m))
          : [...draftConfig.moleculeLibrary, nextMol];
        handleChangeConfig({ ...draftConfig, customMolecule: nextMol, moleculeLibrary: nextLib });
      };

      if (toolMode === 'add') {
        const nextMol = attachAtomToTarget(mol, atomId, selectedElement, bondOrder);
        updateMolAndLib(nextMol);
        setSelectedAtomId(nextMol.atoms[nextMol.atoms.length - 1]?.id ?? null);
      } else if (toolMode === 'replace') {
        const nextMol = {
          ...mol,
          atoms: mol.atoms.map((a) =>
            a.id === atomId ? { ...a, element: selectedElement } : a
          ),
        };
        updateMolAndLib(nextMol);
        setSelectedAtomId(atomId);
      } else if (toolMode === 'delete') {
        if (mol.atoms.length <= 1) return;
        const nextMol = {
          ...mol,
          atoms: mol.atoms.filter((a) => a.id !== atomId),
          bonds: mol.bonds.filter((b) => b.a !== atomId && b.b !== atomId),
        };
        updateMolAndLib(nextMol);
        if (selectedAtomId === atomId) setSelectedAtomId(null);
      } else if (toolMode === 'bond') {
        if (selectedAtomId === null || selectedAtomId === atomId) {
          setSelectedAtomId(atomId);
          return;
        }
        const existing = mol.bonds.find(
          (b) => (b.a === selectedAtomId && b.b === atomId) || (b.a === atomId && b.b === selectedAtomId)
        );
        let nextBonds = mol.bonds;
        if (existing) {
          const nextOrd = ((existing.order % 3) + 1) as 1 | 2 | 3;
          nextBonds = mol.bonds.map((b) => (b.id === existing.id ? { ...b, order: nextOrd } : b));
        } else {
          nextBonds = [...mol.bonds, { id: mol.nextId, a: selectedAtomId, b: atomId, order: bondOrder }];
        }
        updateMolAndLib({ ...mol, nextId: mol.nextId + 1, bonds: nextBonds });
        setSelectedAtomId(null);
      }
    },
    [draftConfig, toolMode, selectedElement, bondOrder, selectedAtomId, handleChangeConfig]
  );

  const hpPct = Math.round((p.hp / Math.max(1, p.maxHp)) * 100);
  const atpPct = Math.round((p.atp / Math.max(1, p.maxAtp)) * 100);
  const lightPct = Math.round(p.localLight * 100);

  return (
    <div className="w-full h-full flex flex-col bg-[#03050c] text-slate-100 overflow-hidden relative">
      {/* Top HUD Bar */}
      <header className="h-12 px-3 bg-slate-950/90 backdrop-blur-md border-b border-slate-800/80 flex items-center justify-between gap-3 z-20 flex-shrink-0">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onGoHome}
            className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-white font-mono text-[11px] flex items-center gap-1.5 transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Zook-Astro</span>
          </button>

          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 font-mono text-[10px] font-bold uppercase tracking-wider">
              Spinoff 01
            </span>
            <h1 className="font-mono text-xs sm:text-sm font-extrabold tracking-wide text-white">
              CELL DESIGNER
            </h1>
          </div>
        </div>

        {/* Vital Bars */}
        <div className="hidden md:flex items-center gap-4 flex-1 max-w-xl justify-center">
          <div className="w-36">
            <div className="flex justify-between text-[10px] font-mono text-slate-300 mb-0.5">
              <span>Integrity (HP)</span>
              <span className="text-rose-300">{Math.round(p.hp)}/{p.maxHp}</span>
            </div>
            <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div className="h-full bg-rose-500 transition-all duration-150" style={{ width: `${hpPct}%` }} />
            </div>
          </div>

          <div className="w-36">
            <div className="flex justify-between text-[10px] font-mono text-slate-300 mb-0.5">
              <span>Energy (ATP)</span>
              <span className="text-amber-300">{Math.round(p.atp)}/{p.maxAtp}</span>
            </div>
            <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div className="h-full bg-amber-400 transition-all duration-150" style={{ width: `${atpPct}%` }} />
            </div>
          </div>

          <div className="text-[10px] font-mono text-slate-400 flex items-center gap-3">
            <span>Depth: <strong className="text-cyan-300">{Math.round(p.z)}m</strong></span>
            <span>Light: <strong className="text-amber-300">{lightPct}%</strong></span>
            <span>Temp: <strong className="text-purple-300">{p.localTempK} K</strong></span>
            <span>Clones: <strong className="text-emerald-300">{world.clones.length}</strong></span>
          </div>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-1.5 mr-16 sm:mr-20">
          <button
            type="button"
            onClick={() => setShowBiochem((v) => !v)}
            className={`px-2.5 py-1 rounded-lg font-mono text-[11px] flex items-center gap-1.5 border transition cursor-pointer ${
              showBiochem
                ? 'bg-cyan-950/70 border-cyan-500/50 text-cyan-200'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
            }`}
            title="Toggle Biochemistry Lab"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Biochem</span>
          </button>

          <button
            type="button"
            onClick={() => setShowEvo((v) => !v)}
            className={`px-2.5 py-1 rounded-lg font-mono text-[11px] flex items-center gap-1.5 border transition cursor-pointer ${
              showEvo
                ? 'bg-purple-950/70 border-purple-500/50 text-purple-200'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
            }`}
            title="Toggle Internal Structure Evolution"
          >
            <Dna className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Structure</span>
          </button>

          <button
            type="button"
            onClick={handleTogglePause}
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white transition cursor-pointer"
            title={world.paused ? 'Resume Simulation' : 'Pause Simulation'}
            aria-label={world.paused ? 'Resume Simulation' : 'Pause Simulation'}
          >
            {world.paused ? <Play className="w-3.5 h-3.5 text-emerald-400" /> : <Pause className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white transition cursor-pointer"
            title="Reset Cell & Ocean"
            aria-label="Reset Cell & Ocean"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-cyan-400 hover:text-cyan-300 transition cursor-pointer"
            title="Field Manual & Controls"
            aria-label="Open Field Manual"
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {showBiochem && (
          <div className="h-full z-10 flex-shrink-0">
            <BiochemistryPanel
              activeTab={leftTab}
              onChangeTab={(tab) => {
                setLeftTab(tab);
                setCenterView(tab === 'biochem' ? 'ocean' : '3d-mol');
              }}
              config={draftConfig}
              telemetry={telemetry}
              localTempK={p.localTempK}
              onChangeConfig={handleChangeConfig}
              onSelectSolvent={handleSelectSolvent}
              selectedElement={selectedElement}
              bondOrder={bondOrder}
              toolMode={toolMode}
              onSelectElement={setSelectedElement}
              onSelectBondOrder={setBondOrder}
              onSelectToolMode={(t) => {
                setToolMode(t);
                setSelectedAtomId(null);
              }}
            />
          </div>
        )}

        <div className="flex-1 h-full relative min-w-0">
          {centerView === '3d-mol' ? (
            <>
              <MolecularViewer3D
                mode={leftTab === 'protein' ? 'protein' : leftTab === 'custom' ? 'custom' : 'dna'}
                genetics={draftConfig.genetics}
                protein={draftConfig.protein}
                customMolecule={draftConfig.customMolecule}
                moleculeLibrary={draftConfig.moleculeLibrary}
                geneBackboneId={draftConfig.geneBackboneId}
                geneSequenceIds={draftConfig.geneSequenceIds}
                selectedAtomId={selectedAtomId}
                onClickAtom={handleClickAtom}
              />
              <button
                type="button"
                onClick={() => {
                  setCenterView('ocean');
                  setLeftTab('biochem');
                }}
                className="absolute top-4 right-4 px-3 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-cyan-500/50 text-cyan-200 font-mono text-xs font-bold shadow-lg cursor-pointer transition"
              >
                Return to Ocean
              </button>
            </>
          ) : (
            <>
              <CellCanvas worldRef={worldRef} inputRef={inputRef} onHudTick={forceHudUpdate} />

              {/* Vertical Depth Gauge */}
              <div className="pointer-events-none absolute top-4 right-4 flex flex-col items-center gap-1 bg-slate-950/75 backdrop-blur-md border border-slate-800/80 rounded-xl px-2 py-2.5 text-[9px] font-mono text-slate-400">
                <span className="text-cyan-300 font-bold">0m</span>
                <div className="w-2 h-28 bg-slate-900 rounded-full relative overflow-hidden border border-slate-800">
                  <div
                    className="absolute left-0 right-0 h-2.5 bg-cyan-400 rounded-full shadow shadow-cyan-400/50 transition-all duration-100"
                    style={{ top: `calc(${Math.min(100, Math.max(0, (p.z / 1000) * 100))}% - 5px)` }}
                  />
                </div>
                <span className="text-amber-400 font-bold">1000m</span>
              </div>

              {/* Bottom-left micro controls hint */}
              <div className="pointer-events-none absolute bottom-3 left-3 px-3 py-1.5 rounded-lg bg-slate-950/75 backdrop-blur-md border border-slate-800/80 text-[10px] font-mono text-slate-400">
                <span className="text-cyan-300">Click &amp; Hold</span> / <span className="text-cyan-300">WASD</span> Swim &bull;{' '}
                <span className="text-cyan-300">R/F</span>, <span className="text-cyan-300">Space/Shift</span>, <span className="text-cyan-300">PgUp/PgDn</span> Depth &bull;{' '}
                <span className="text-cyan-300">E</span> Dash &bull; <span className="text-cyan-300">Scroll</span> Zoom
              </div>
            </>
          )}
        </div>

        {showEvo && (
          <div className="h-full z-10 flex-shrink-0">
            <OrganelleEvolutionPanel
              solvent={draftConfig.solvent}
              pigmentHex={draftConfig.pigmentHex}
              evoPoints={p.evoPoints}
              biomass={p.biomass}
              nextMitosisBiomass={p.nextMitosisBiomass}
              generation={p.generation}
              organelles={draftOrganelles}
              hasPendingEvolution={hasPendingEvolution}
              onPlaceOrganelle={handlePlaceOrganelle}
              onMoveOrganelle={handleMoveOrganelle}
              onUpgradeOrganelleAt={handleUpgradeOrganelleAt}
              onRemoveOrganelleAt={handleRemoveOrganelleAt}
              onTriggerMitosis={handleTriggerMitosis}
            />
          </div>
        )}
      </div>

      <CellGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
};
