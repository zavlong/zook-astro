import React, { useEffect, useState } from 'react';
import {
  ArchitectSystem,
  ArchitectViewMode,
  GalaxySystemNode,
  Hyperlane,
  computeRadialDistances,
  generateStellarisScript,
} from '../../types/architect';
import {
  ARCHITECT_PRESETS,
  INITIAL_GALAXY_SYSTEMS,
  INITIAL_HYPERLANES,
} from '../../core/architect/presets';
import { architectApi, type ArchitectProjectRecord } from '../../core/api/architectApi';
import { isUnauthorizedError } from '../../core/api/client';
import { stargenApi } from '../../core/api/stargenApi';
import { convertRealisticToArchitectSystem } from '../../core/data/starSystemHelpers';
import { AstroArchitectCanvas3D } from '../canvas/AstroArchitectCanvas3D';
import { GlassDrawer, Tabs, toast, type SyncStatus } from '../ui';
import {
  addBodyMoon,
  addMoonSubMoon,
  addSystemBody,
  moveSystemBody,
  removeBodyMoon,
  removeMoonSubMoon,
} from './architectBodyOps';
import { ArchitectBodiesList } from './ArchitectBodiesList';
import { ArchitectCloudPanel } from './ArchitectCloudPanel';
import { ArchitectCodePanel } from './ArchitectCodePanel';
import { ArchitectStarGenBridge } from './ArchitectStarGenBridge';
import { ArchitectSystemEditor } from './ArchitectSystemEditor';
import { ArchitectToolbar } from './ArchitectToolbar';

interface Props {
  onBackToSectorSim: () => void;
  onGoHome: () => void;
  initialSystem?: ArchitectSystem | null;
  onOpenStarGenLab?: () => void;
  showUI?: boolean;
}

const INSPECTOR_TABS = [
  { id: 'design' as const, label: 'Hierarchy' },
  { id: 'script' as const, label: 'Stellaris' },
  { id: 'json' as const, label: 'JSON' },
];

export const AstroArchitectApp: React.FC<Props> = ({
  initialSystem,
  onOpenStarGenLab,
  showUI = true,
}) => {
  const [galaxySystems, setGalaxySystems] = useState<GalaxySystemNode[]>(INITIAL_GALAXY_SYSTEMS);
  const [hyperlanes, setHyperlanes] = useState<Hyperlane[]>(INITIAL_HYPERLANES);
  const [currentSystem, setCurrentSystem] = useState<ArchitectSystem>(
    initialSystem || ARCHITECT_PRESETS.sol
  );
  const [viewMode, setViewMode] = useState<ArchitectViewMode>('orrery');
  const [activeTab, setActiveTab] = useState<'design' | 'script' | 'json'>('design');
  const [galaxyTool, setGalaxyTool] = useState<'select' | 'add' | 'hyperlane' | 'delete'>('select');
  const [drawerOpen, setDrawerOpen] = useState(true);

  const [sgMass, setSgMass] = useState(1.0);
  const [sgAge, setSgAge] = useState(4.6);
  const [sgFeh, setSgFeh] = useState(0.0);
  const [sgMult, setSgMult] = useState<'auto' | '1' | '2' | '3' | '4'>('auto');
  const [sgSummary, setSgSummary] = useState('');

  const [cloudProjects, setCloudProjects] = useState<ArchitectProjectRecord[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [projectNameDraft, setProjectNameDraft] = useState('Custom Sector Architecture');
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local');
  const [serverStellarisScript, setServerStellarisScript] = useState('');
  const [isCompilingScript, setIsCompilingScript] = useState(false);

  const [simSpeed, setSimSpeed] = useState(1.0);
  const [isPaused, setIsPaused] = useState(false);
  const [copiedToast, setCopiedToast] = useState(false);

  useEffect(() => {
    if (initialSystem) {
      setCurrentSystem(initialSystem);
      setViewMode('orrery');
    }
  }, [initialSystem]);

  useEffect(() => {
    let cancelled = false;
    architectApi
      .getPresets()
      .then((catalog) => {
        if (!cancelled && !initialSystem && catalog.presets?.sol) {
          setCurrentSystem((prev) =>
            prev.id === ARCHITECT_PRESETS.sol.id ? catalog.presets.sol : prev
          );
        }
      })
      .catch(() => {});
    architectApi
      .listProjects(false)
      .then((projects) => {
        if (!cancelled) {
          setCloudProjects(projects);
          setSyncStatus('synced');
        }
      })
      .catch(() => {
        if (!cancelled) setSyncStatus('local');
      });
    return () => {
      cancelled = true;
    };
  }, [initialSystem]);

  const computedSystem = computeRadialDistances(currentSystem);
  const stellarisScript = serverStellarisScript || generateStellarisScript(computedSystem);

  useEffect(() => {
    if (activeTab !== 'script') return;
    let cancelled = false;
    setIsCompilingScript(true);
    architectApi
      .exportSystem({ format: 'architect_stellaris', architectSystem: computedSystem })
      .then((res) => {
        if (!cancelled && res.content) setServerStellarisScript(res.content);
      })
      .catch(() => {
        if (!cancelled) setServerStellarisScript('');
      })
      .finally(() => {
        if (!cancelled) setIsCompilingScript(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, currentSystem]);

  const handleSynthesize = async (m = sgMass, a = sgAge, f = sgFeh, mult = sgMult) => {
    try {
      const res = await stargenApi.fetchSystemCached({ sysMass: m, age: a, feh: f, forcedMult: mult });
      setCurrentSystem(convertRealisticToArchitectSystem(res, 0));
      setViewMode('orrery');
      const z0 = res.zones[0];
      setSgSummary(
        `${res.hierarchy.archName} · ${
          z0 ? `Type ${z0.archetype} (${z0.diskMassEarth} M⊕, Snow ${z0.a_snow} AU)` : 'Cleared'
        }`
      );
    } catch (err) {
      toast({ tone: 'danger', title: 'Synthesis failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleRollIMF = async () => {
    try {
      const res = await stargenApi.generateSystem({
        sysMass: sgMass,
        age: sgAge,
        feh: sgFeh,
        forcedMult: sgMult,
        seed: Math.floor(Math.random() * 2147483647),
        rollStep1: true,
      });
      setSgMass(res.step1.sysMass);
      setSgAge(res.step1.age);
      setSgFeh(res.step1.feh);
      setCurrentSystem(convertRealisticToArchitectSystem(res, 0));
      setViewMode('orrery');
      const z0 = res.zones[0];
      setSgSummary(
        `${res.hierarchy.archName} · ${
          z0 ? `Type ${z0.archetype} (${z0.diskMassEarth} M⊕, Snow ${z0.a_snow} AU)` : 'Cleared'
        }`
      );
    } catch (err) {
      toast({ tone: 'danger', title: 'IMF roll failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSelectSystemFromGalaxy = (sysId: string) => {
    if (ARCHITECT_PRESETS[sysId]) {
      setCurrentSystem(ARCHITECT_PRESETS[sysId]);
    } else {
      const node = galaxySystems.find((s) => s.id === sysId);
      if (node) {
        setCurrentSystem({
          id: `${node.id}_initializer`,
          _galaxyId: node.id,
          hierarchy: 'single',
          scaling: { scale: 50, exponent: 0.667, offset: 0 },
          star: { name: node.name, class: node.stars[0]?.class || 'pc_g_star', size: 30 },
          bodies: [
            { id: 'b1', name: `${node.name} Prime`, sma: 1.0, type: 'pc_continental', size: 19, speed: 1.0, moons: [] },
          ],
        });
      }
    }
    setViewMode('orrery');
  };

  const handleSaveCloudProject = async () => {
    setSyncStatus('syncing');
    const systemsMap: Record<string, ArchitectSystem> = {
      [currentSystem._galaxyId || currentSystem.id]: currentSystem,
    };
    try {
      const payload = {
        name: projectNameDraft.trim() || 'Untitled Project',
        galaxyNodes: galaxySystems,
        hyperlanes,
        systems: systemsMap,
        scalingConfig: currentSystem.scaling,
      };
      const saved = activeProjectId
        ? await architectApi.updateProject(activeProjectId, payload)
        : await architectApi.createProject(payload);
      setActiveProjectId(saved.id);
      setCloudProjects((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
      setSyncStatus('synced');
      toast({ tone: 'ok', title: 'Project saved', description: saved.name });
    } catch (err) {
      setSyncStatus(isUnauthorizedError(err) ? 'local' : 'error');
      toast({
        tone: isUnauthorizedError(err) ? 'warn' : 'danger',
        title: isUnauthorizedError(err) ? 'Sign in required' : 'Save failed',
        description: isUnauthorizedError(err)
          ? 'Sign in to save Architect projects to the cloud.'
          : err instanceof Error
          ? err.message
          : String(err),
      });
    }
  };

  const handleCompileCloudProject = async () => {
    if (!activeProjectId) return;
    setSyncStatus('syncing');
    try {
      const compiled = await architectApi.compileProject(activeProjectId);
      setServerStellarisScript(compiled.combinedScript);
      setActiveTab('script');
      setSyncStatus('synced');
      toast({
        tone: 'ok',
        title: 'Bundle compiled',
        description: `${compiled.systemCount} systems · ${compiled.hyperlaneCount} hyperlanes`,
      });
    } catch (err) {
      setSyncStatus('error');
      toast({ tone: 'danger', title: 'Compile failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleCopy = (text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedToast(true);
    setTimeout(() => setCopiedToast(false), 2000);
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-canvas text-ink select-none">
      <div className="absolute inset-0">
        <AstroArchitectCanvas3D
          currentSystem={computedSystem}
          galaxySystems={galaxySystems}
          hyperlanes={hyperlanes}
          viewMode={viewMode}
          simSpeed={simSpeed}
          isPaused={isPaused}
          onSelectSystemFromGalaxy={handleSelectSystemFromGalaxy}
          onAddGalaxySystem={(x, y, z) => {
            setGalaxySystems((prev) => [
              ...prev,
              {
                id: `sys_${Date.now()}`,
                name: `Sector-${Math.floor(Math.random() * 900 + 100)}`,
                x,
                y,
                z,
                presetKey: null,
                desc: 'Newly Chartered Deep Space System',
                stars: [{ dx: 0, dy: 0, dz: 0, class: 'pc_g_star', size: 3.0 }],
              },
            ]);
            setGalaxyTool('select');
          }}
          galaxyTool={galaxyTool}
          onDeleteGalaxySystem={(sysId) => {
            setGalaxySystems((prev) => prev.filter((s) => s.id !== sysId));
            setHyperlanes((prev) => prev.filter(([a, b]) => a !== sysId && b !== sysId));
          }}
          onConnectHyperlane={(sysA, sysB) => {
            const exists = hyperlanes.some(([a, b]) => (a === sysA && b === sysB) || (a === sysB && b === sysA));
            if (!exists) setHyperlanes((prev) => [...prev, [sysA, sysB]]);
            setGalaxyTool('select');
          }}
          showUI={showUI}
          leftDrawerOpen={drawerOpen}
        />
        <div aria-hidden className="zk-vignette opacity-55" />
      </div>

      {showUI && (
        <ArchitectToolbar
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          galaxyTool={galaxyTool}
          onChangeGalaxyTool={setGalaxyTool}
          isPaused={isPaused}
          onTogglePause={() => setIsPaused((p) => !p)}
          simSpeed={simSpeed}
          onChangeSimSpeed={setSimSpeed}
          onOpenStarGenLab={onOpenStarGenLab}
        />
      )}

      <GlassDrawer
        side="left"
        eyebrow="Sandbox · Astro-Architect"
        title={currentSystem.star.name}
        open={showUI && drawerOpen}
        onOpenChange={setDrawerOpen}
        showHandle={showUI}
        handleLabel="Architect"
        width={360}
      >
        <div data-tour="architect-params" className="flex flex-col gap-4 h-full">
          <Tabs
            aria-label="Architect inspector mode"
            items={INSPECTOR_TABS}
            value={activeTab}
            onChange={setActiveTab}
          />

          {activeTab === 'design' ? (
            <div className="flex flex-col gap-4 pb-4">
              <ArchitectCloudPanel
                presetKey={currentSystem._galaxyId || 'sol'}
                onLoadPreset={(key) => {
                  if (ARCHITECT_PRESETS[key]) setCurrentSystem(ARCHITECT_PRESETS[key]);
                }}
                projectName={projectNameDraft}
                onChangeProjectName={setProjectNameDraft}
                cloudProjects={cloudProjects}
                activeProjectId={activeProjectId}
                syncStatus={syncStatus}
                onSelectCloudProject={(id) => {
                  const proj = cloudProjects.find((p) => p.id === id);
                  if (!proj) return;
                  setActiveProjectId(proj.id);
                  setProjectNameDraft(proj.name);
                  if (proj.galaxyNodes?.length) setGalaxySystems(proj.galaxyNodes);
                  if (proj.hyperlanes) setHyperlanes(proj.hyperlanes);
                  const firstSys = Object.values(proj.systems || {})[0];
                  if (firstSys) setCurrentSystem(firstSys);
                }}
                onSaveCloudProject={() => void handleSaveCloudProject()}
                onCompileCloudProject={() => void handleCompileCloudProject()}
              />

              <ArchitectStarGenBridge
                mass={sgMass}
                age={sgAge}
                feh={sgFeh}
                mult={sgMult}
                summary={sgSummary}
                onChangeMass={setSgMass}
                onChangeAge={setSgAge}
                onChangeFeh={setSgFeh}
                onChangeMult={setSgMult}
                onSelectBenchmark={(m, a, f, mult) => {
                  setSgMass(m);
                  setSgAge(a);
                  setSgFeh(f);
                  setSgMult(mult);
                  void handleSynthesize(m, a, f, mult);
                }}
                onSynthesize={() => void handleSynthesize()}
                onRollIMF={() => void handleRollIMF()}
                onOpenStarGenLab={onOpenStarGenLab}
              />

              <ArchitectSystemEditor system={currentSystem} onChange={setCurrentSystem} />

              <ArchitectBodiesList
                bodies={currentSystem.bodies}
                onSortByAU={() =>
                  setCurrentSystem((prev) => ({
                    ...prev,
                    bodies: [...prev.bodies].sort((a, b) => a.sma - b.sma),
                  }))
                }
                onAddBody={(t) => setCurrentSystem((prev) => addSystemBody(prev, t))}
                onUpdateBody={(index, patch) =>
                  setCurrentSystem((prev) => ({
                    ...prev,
                    bodies: prev.bodies.map((b, i) => (i === index ? { ...b, ...patch } : b)),
                  }))
                }
                onRemoveBody={(index) =>
                  setCurrentSystem((prev) => ({
                    ...prev,
                    bodies: prev.bodies.filter((_, i) => i !== index),
                  }))
                }
                onMoveBody={(index, delta) => setCurrentSystem((prev) => moveSystemBody(prev, index, delta))}
                onAddMoon={(bodyIndex) => setCurrentSystem((prev) => addBodyMoon(prev, bodyIndex))}
                onRemoveMoon={(bodyIndex, moonIndex) =>
                  setCurrentSystem((prev) => removeBodyMoon(prev, bodyIndex, moonIndex))
                }
                onAddSubMoon={(bodyIndex, moonIndex) =>
                  setCurrentSystem((prev) => addMoonSubMoon(prev, bodyIndex, moonIndex))
                }
                onRemoveSubMoon={(bodyIndex, moonIndex, subMoonIndex) =>
                  setCurrentSystem((prev) => removeMoonSubMoon(prev, bodyIndex, moonIndex, subMoonIndex))
                }
              />
            </div>
          ) : activeTab === 'script' ? (
            <ArchitectCodePanel
              title="Stellaris Initializer"
              code={stellarisScript}
              copied={copiedToast}
              isSyncing={isCompilingScript}
              onCopy={() => handleCopy(stellarisScript)}
            />
          ) : (
            <ArchitectCodePanel
              title="Active System JSON"
              code={JSON.stringify(currentSystem, null, 2)}
              copied={copiedToast}
              onCopy={() => handleCopy(JSON.stringify(currentSystem, null, 2))}
            />
          )}
        </div>
      </GlassDrawer>
    </div>
  );
};
