import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Dna, FlaskConical, HelpCircle, Pause, Play, RotateCcw, Waves } from 'lucide-react';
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
import { Button, GlassDrawer, SyncStatusPill, type SyncStatus } from '../ui';
import { BiochemistryPanel, LeftLabTab } from './BiochemistryPanel';
import { CellCanvas } from './CellCanvas';
import { CellGuideModal } from './CellGuideModal';
import { CellHudOverlays } from './CellHudOverlays';
import { BuilderToolMode } from './CustomMoleculePanel';
import { MolecularViewer3D } from './MolecularViewer3D';
import { OrganelleEvolutionPanel } from './OrganelleEvolutionPanel';
import { useCellKeyboard } from './useCellKeyboard';
import { useOptionalCampaign, useSandboxSnapshotCollector } from '../../core/campaign';

interface CellDesignerAppProps {
  onGoHome: () => void;
  showUI?: boolean;
}

export const CellDesignerApp: React.FC<CellDesignerAppProps> = ({ showUI = true }) => {
  const campaign = useOptionalCampaign();
  const activeGalaxyId = campaign?.galaxyId ?? null;
  const activeCampaignStage = campaign?.campaignStage ?? 'cell';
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
  useCellKeyboard(inputRef);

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
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local');

  const [draftConfig, setDraftConfig] = useState<BiochemistryConfig>(
    () => ({ ...worldRef.current.player.biochemistry })
  );
  const [draftOrganelles, setDraftOrganelles] = useState<OrganelleInstance[]>(
    () => worldRef.current.player.organelles.map((o) => ({ ...o }))
  );
  const [hasPendingEvolution, setHasPendingEvolution] = useState(false);

  const collectCellSlice = useCallback(
    () => ({
      molecules: draftConfig.moleculeLibrary
        .filter((m) => m?.name && Array.isArray(m.atoms) && m.atoms.length > 0)
        .map((m) => ({ name: m.name, role: m.role || 'nucleobase', atoms: m.atoms, bonds: m.bonds })),
      loadouts: [
        {
          name: `Gen ${worldRef.current.player.generation} (${draftConfig.solvent})`,
          solvent: draftConfig.solvent,
          config: draftConfig as unknown as Record<string, unknown>,
          organelles: draftOrganelles,
        },
      ],
    }),
    [draftConfig, draftOrganelles]
  );
  useSandboxSnapshotCollector(campaign?.snapshotRegistry, 'celldesigner', collectCellSlice);

  useEffect(() => {
    campaign?.syncResumeState({ lastScale: 'cell' });
  }, [campaign?.galaxyId, campaign?.isLocalSandbox]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [molecules, loadouts] = await Promise.all([
          cellDesignerApi.listMolecules({ scope: 'all' }),
          cellDesignerApi.listLoadouts({ scope: 'mine' }),
        ]);
        if (cancelled) return;
        setSyncStatus('synced');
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
          if (cfg && typeof cfg === 'object') setDraftConfig((prev) => ({ ...prev, ...cfg }));
          if (Array.isArray(latest.organelles) && latest.organelles.length > 0) {
            setDraftOrganelles(latest.organelles);
          }
        }
      } catch {
        if (!cancelled) setSyncStatus('local');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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

  const world = worldRef.current;
  const p = world.player;
  const telemetry = computeBiochemistryTelemetry(
    draftConfig,
    draftOrganelles,
    p.localTempK,
    p.localLight,
    p.localVentIntensity
  );

  const forceHudUpdate = useCallback(() => setHudTick((t) => (t + 1) % 100000), []);

  const syncMoleculeChangeToCloud = useCallback((next: BiochemistryConfig, prev: BiochemistryConfig) => {
    if (next.customMolecule !== prev.customMolecule && next.customMolecule.atoms.length > 0) {
      const mol = next.customMolecule;
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(mol.id)) {
        setSyncStatus('syncing');
        void cellDesignerApi
          .updateMolecule(mol.id, toMoleculeInput(mol))
          .then(() => setSyncStatus('synced'))
          .catch(() => setSyncStatus('error'));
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
      setDraftOrganelles((prev) => prev.map((o, i) => (i === index ? { ...o, level: o.level + 1 } : o)));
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
      setSyncStatus('syncing');
      void cellDesignerApi
        .createLoadout({
          name: `Gen ${worldRef.current.player.generation} (${draftConfig.solvent})`,
          solvent: draftConfig.solvent,
          config: draftConfig,
          organelles: draftOrganelles,
        })
        .then(() => setSyncStatus('synced'))
        .catch(() => setSyncStatus('local'));
    }
  }, [draftConfig, draftOrganelles, forceHudUpdate]);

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
        updateMolAndLib({
          ...mol,
          atoms: mol.atoms.map((a) => (a.id === atomId ? { ...a, element: selectedElement } : a)),
        });
        setSelectedAtomId(atomId);
      } else if (toolMode === 'delete') {
        if (mol.atoms.length <= 1) return;
        updateMolAndLib({
          ...mol,
          atoms: mol.atoms.filter((a) => a.id !== atomId),
          bonds: mol.bonds.filter((b) => b.a !== atomId && b.b !== atomId),
        });
        if (selectedAtomId === atomId) setSelectedAtomId(null);
      } else if (toolMode === 'bond') {
        if (selectedAtomId === null || selectedAtomId === atomId) {
          setSelectedAtomId(atomId);
          return;
        }
        const existing = mol.bonds.find(
          (b) => (b.a === selectedAtomId && b.b === atomId) || (b.a === atomId && b.b === selectedAtomId)
        );
        const nextBonds = existing
          ? mol.bonds.map((b) =>
              b.id === existing.id ? { ...b, order: ((existing.order % 3) + 1) as 1 | 2 | 3 } : b
            )
          : [...mol.bonds, { id: mol.nextId, a: selectedAtomId, b: atomId, order: bondOrder }];
        updateMolAndLib({ ...mol, nextId: mol.nextId + 1, bonds: nextBonds });
        setSelectedAtomId(null);
      }
    },
    [draftConfig, toolMode, selectedElement, bondOrder, selectedAtomId, handleChangeConfig]
  );

  return (
    <div
      className="relative w-full h-full bg-canvas text-ink overflow-hidden select-none"
      data-galaxy-id={activeGalaxyId ?? undefined}
      data-campaign-stage={activeCampaignStage}
    >
      <div className="absolute inset-0" data-tour="cell-canvas">
        {centerView === '3d-mol' ? (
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
            showUI={showUI}
            leftDrawerOpen={showBiochem}
          />
        ) : (
          <CellCanvas worldRef={worldRef} inputRef={inputRef} onHudTick={forceHudUpdate} />
        )}
      </div>

      {showUI && (
        <div
          data-tour="cell-toolbar"
          className="zk-overlay-panel absolute top-[var(--zk-hud-inset)] left-1/2 -translate-x-1/2 z-20 p-1 flex items-center gap-1 max-w-[calc(100%-2*var(--zk-drawer-w)-48px)]"
        >
          <Button variant="ghost" size="sm" icon={<FlaskConical />} aria-pressed={showBiochem} onClick={() => setShowBiochem((v) => !v)}>
            <span className="hidden lg:inline">Biochem</span>
          </Button>
          <Button variant="ghost" size="sm" icon={<Dna />} aria-pressed={showEvo} onClick={() => setShowEvo((v) => !v)}>
            <span className="hidden lg:inline">Structure</span>
          </Button>
          <span aria-hidden className="h-4 w-px bg-line mx-0.5" />
          {centerView === '3d-mol' && (
            <Button
              variant="accent"
              size="sm"
              icon={<Waves />}
              onClick={() => {
                setCenterView('ocean');
                setLeftTab('biochem');
              }}
            >
              Ocean
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            icon={world.paused ? <Play /> : <Pause />}
            onClick={() => {
              worldRef.current.paused = !worldRef.current.paused;
              forceHudUpdate();
            }}
            aria-label={world.paused ? 'Resume simulation' : 'Pause simulation'}
          />
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            icon={<RotateCcw />}
            onClick={() => {
              const fresh = createInitialWorld(draftConfig);
              worldRef.current = fresh;
              setDraftOrganelles(fresh.player.organelles.map((o) => ({ ...o })));
              setHasPendingEvolution(false);
              forceHudUpdate();
            }}
            aria-label="Reset cell & ocean"
          />
          <Button variant="ghost" size="sm" iconOnly icon={<HelpCircle />} onClick={() => setGuideOpen(true)} aria-label="Field manual" />
          <SyncStatusPill status={syncStatus} compact />
        </div>
      )}

      {showUI && centerView === 'ocean' && (
        <CellHudOverlays world={world} hasBiochemOpen={showBiochem} hasEvoOpen={showEvo} />
      )}

      <GlassDrawer
        side="left"
        eyebrow="Sandbox · Cell Designer"
        title="Biochemistry Lab"
        open={showUI && showBiochem}
        onOpenChange={setShowBiochem}
        showHandle={showUI}
        handleLabel="Biochem"
      >
        <div data-tour="cell-biochem">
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
      </GlassDrawer>

      <GlassDrawer
        side="right"
        eyebrow="Morphology"
        title="Cell Structure"
        open={showUI && showEvo}
        onOpenChange={setShowEvo}
        showHandle={showUI}
        handleLabel="Structure"
      >
        <div data-tour="cell-evolution">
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
      </GlassDrawer>

      <CellGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
};
