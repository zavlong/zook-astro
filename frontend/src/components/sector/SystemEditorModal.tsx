import React, { useMemo, useState } from 'react';
import { Check, Compass, Globe, Layers, Save, Sparkles, Sun, X } from 'lucide-react';
import {
  RealisticBeltBody,
  RealisticMoon,
  RealisticPlanetBody,
  RealisticPlanetaryZone,
  RealisticStarNode,
  RealisticStarSystemResult,
} from '../stargen/types';
import { RealisticPlanetOrBelt } from '../../core/data/starSystemData';
import { SectorHexSystem } from '../../core/data/sectorData';
import { teffToHex } from '../../core/astrophysics/colors';
import {
  ATMOSPHERE_TYPES,
  BIOSPHERE_TYPES,
  MOON_CLASSES,
  OCEAN_SOLVENTS,
  PLANET_CLASSES,
} from '../../core/data/systemEditorData';
import { sectorsApi } from '../../core/api/sectorsApi';
import { Badge, Button } from '../ui';
import {
  EditorStarsTab,
  EVOLUTIONARY_CATEGORIES,
  STAR_LABELS,
} from './editor/EditorStarsTab';
import { EditorPlanetInspector } from './editor/EditorPlanetInspector';
import { EditorBodyListSidebar } from './editor/EditorBodyListSidebar';
import { EditorSystemOverviewTab } from './editor/EditorSystemOverviewTab';
import { EditorJsonTab } from './editor/EditorJsonTab';
import {
  appendStarToCopy,
  calculateSplitLimits,
  createDefaultAsteroidBelt,
  createDefaultMoon,
  createDefaultPlanet,
  finalizeSavedDraftSystem,
  removeStarFromCopy,
  reorderZoneBodies,
  setStarCountOnCopy,
  sortZoneBodiesByOrbit,
} from './editor/systemEditorHelpers';

export {
  PLANET_CLASSES,
  MOON_CLASSES,
  ATMOSPHERE_TYPES,
  OCEAN_SOLVENTS,
  BIOSPHERE_TYPES,
  STAR_LABELS,
  EVOLUTIONARY_CATEGORIES,
  calculateSplitLimits,
};

interface SystemEditorModalProps {
  isOpen: boolean;
  systemResult: RealisticStarSystemResult;
  sectorSystem?: SectorHexSystem | null;
  onSave: (
    updatedSysResult: RealisticStarSystemResult,
    sectorUpdates?: {
      name?: string;
      coord?: string;
      age?: number;
      mass?: number;
      metallicity?: number;
    }
  ) => void;
  onClose: () => void;
}

export const SystemEditorModal: React.FC<SystemEditorModalProps> = ({
  isOpen,
  systemResult,
  sectorSystem,
  onSave,
  onClose,
}) => {
  if (!isOpen) return null;

  const [draftResult, setDraftResult] = useState<RealisticStarSystemResult>(() =>
    JSON.parse(JSON.stringify(systemResult))
  );
  const [sysName, setSysName] = useState<string>(
    sectorSystem?.name || draftResult.step1?.name || draftResult.step1?.id || 'Custom Star System'
  );
  const [sysAge, setSysAge] = useState<number>(sectorSystem?.age ?? draftResult.step1?.age ?? 4.6);
  const [sysMass, setSysMass] = useState<number>(
    sectorSystem?.mass ?? draftResult.step1?.sysMass ?? 1.0
  );
  const [sysFeh, setSysFeh] = useState<number>(
    sectorSystem?.metallicity ?? draftResult.step1?.feh ?? 0.0
  );
  const [sysCoord, setSysCoord] = useState<string>(sectorSystem?.coord || '0101');
  const [activeTab, setActiveTab] = useState<'system' | 'stars' | 'planets' | 'json'>('planets');
  const [selectedZoneIdx, setSelectedZoneIdx] = useState<number>(0);
  const [selectedBodyIdx, setSelectedBodyIdx] = useState<number>(0);
  const [selectedMoonIdx, setSelectedMoonIdx] = useState<number>(-1);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);

  const currentZone = draftResult.zones[selectedZoneIdx] as RealisticPlanetaryZone | undefined;
  const currentBody = currentZone?.bodies[selectedBodyIdx] as RealisticPlanetOrBelt | undefined;
  const isPlanet = currentBody?.kind === 'planet';
  const planetBody = isPlanet ? (currentBody as RealisticPlanetBody) : null;
  const beltBody =
    !isPlanet && currentBody?.kind === 'belt' ? (currentBody as RealisticBeltBody) : null;
  const currentMoon =
    planetBody && selectedMoonIdx >= 0 && planetBody.moons?.[selectedMoonIdx]
      ? planetBody.moons[selectedMoonIdx]
      : null;

  const hostStarLum = useMemo(() => {
    const sA = draftResult.hierarchy.stars[0];
    return typeof sA?.lumNum === 'number' && sA.lumNum > 0 ? sA.lumNum : 1.0;
  }, [draftResult.hierarchy.stars]);

  const hostStarMass = useMemo(
    () => draftResult.hierarchy.stars[0]?.mass || 1.0,
    [draftResult.hierarchy.stars]
  );

  const cloneAndMutate = (fn: (copy: RealisticStarSystemResult) => void) => {
    setDraftResult((prev) => {
      const copy = JSON.parse(JSON.stringify(prev)) as RealisticStarSystemResult;
      fn(copy);
      return copy;
    });
  };

  const updatePlanetField = <K extends keyof RealisticPlanetBody>(
    field: K,
    value: RealisticPlanetBody[K]
  ) => {
    if (!currentZone || !planetBody) return;
    cloneAndMutate((copy) => {
      const target = copy.zones[selectedZoneIdx]?.bodies[selectedBodyIdx] as RealisticPlanetBody;
      if (target?.kind === 'planet') target[field] = value;
    });
  };

  const handleReplacePlanet = (updatedPlanet: RealisticPlanetBody) => {
    cloneAndMutate((copy) => {
      if (copy.zones[selectedZoneIdx]?.bodies[selectedBodyIdx]?.kind === 'planet') {
        copy.zones[selectedZoneIdx].bodies[selectedBodyIdx] = updatedPlanet;
      }
    });
  };

  const updateBeltField = <K extends keyof RealisticBeltBody>(
    field: K,
    value: RealisticBeltBody[K]
  ) => {
    if (!currentZone || !beltBody) return;
    cloneAndMutate((copy) => {
      const target = copy.zones[selectedZoneIdx]?.bodies[selectedBodyIdx] as RealisticBeltBody;
      if (target?.kind === 'belt') target[field] = value;
    });
  };

  const updateStarField = (starIdx: number, field: keyof RealisticStarNode, value: any) => {
    cloneAndMutate((copy) => {
      const target = copy.hierarchy.stars[starIdx];
      if (target) {
        (target as any)[field] = value;
        if (field === 'Teff' && typeof value === 'number') target.colorHex = teffToHex(value);
      }
    });
  };

  const handleReplaceStar = (starIdx: number, updatedStar: RealisticStarNode) => {
    cloneAndMutate((copy) => {
      copy.hierarchy.stars[starIdx] = updatedStar;
    });
  };

  const handleAddStar = async () => {
    const currentCount = draftResult.hierarchy.stars.length;
    if (currentCount >= 4) return;
    const primaryMass = draftResult.hierarchy.stars[0]?.mass || 1.0;
    const defaultMass = Math.max(0.08, +(primaryMass * (0.7 / (currentCount + 0.3))).toFixed(2));
    const seedStar: RealisticStarNode = {
      label: STAR_LABELS[currentCount],
      category: 'Main Sequence',
      mass: defaultMass,
      lum: 1,
      lumNum: 1,
      radius: 1,
      Teff: 5778,
      logg: 4.44,
      tau: 0.45,
      spectralType: 'G2V',
      colorHex: '#fff4ea',
    };
    const res = await sectorsApi
      .recomputeSystem({ mode: 'star_calc', star: seedStar, sysAge, sysFeh })
      .catch(() => null);
    const newStar = res?.star || seedStar;
    cloneAndMutate((copy) => appendStarToCopy(copy, newStar, primaryMass));
  };

  const updateSplitField = (splitIdx: number, field: 'a_AU' | 'e', value: number) => {
    cloneAndMutate((copy) => {
      const split = copy.hierarchy.splits[splitIdx];
      if (!split) return;
      split[field] = value;
      const stars = copy.hierarchy.stars;
      const mA = stars[0]?.mass || 1.0;
      const mB = stars[1]?.mass || 0.5;
      const mC = stars[2]?.mass || 0.3;
      const mD = stars[3]?.mass || 0.2;
      const leftMass = splitIdx === 0 ? mA : mA + mB;
      const rightMass = splitIdx === 0 ? mB : splitIdx === 1 ? mC : mC + mD;
      Object.assign(split, calculateSplitLimits(split.a_AU, split.e, leftMass, rightMass));
      if (splitIdx === 0 && stars.length === 2) {
        copy.hierarchy.archName = `Binary (${split.regime})`;
      }
    });
  };

  const updateMoonField = <K extends keyof RealisticMoon>(field: K, value: RealisticMoon[K]) => {
    if (!currentZone || !planetBody || selectedMoonIdx < 0) return;
    cloneAndMutate((copy) => {
      const targetP = copy.zones[selectedZoneIdx]?.bodies[selectedBodyIdx] as RealisticPlanetBody;
      if (targetP?.kind === 'planet' && targetP.moons?.[selectedMoonIdx]) {
        targetP.moons[selectedMoonIdx][field] = value;
      }
    });
  };

  const handleReplaceMoon = (moonIdx: number, updatedMoon: RealisticMoon) => {
    if (!currentZone || !planetBody) return;
    cloneAndMutate((copy) => {
      const targetP = copy.zones[selectedZoneIdx]?.bodies[selectedBodyIdx] as RealisticPlanetBody;
      if (targetP?.kind === 'planet' && targetP.moons?.[moonIdx]) {
        targetP.moons[moonIdx] = updatedMoon;
      }
    });
  };

  const handleSaveAll = async () => {
    const { copy, resolvedMass } = await finalizeSavedDraftSystem(draftResult, {
      sysName,
      sysAge,
      sysMass,
      sysFeh,
    });
    onSave(copy, {
      name: sysName,
      coord: sysCoord,
      age: sysAge,
      mass: resolvedMass,
      metallicity: sysFeh,
    });
    setDraftResult(copy);
    setSaveSuccess(true);
    setTimeout(() => {
      setSaveSuccess(false);
      onClose();
    }, 550);
  };

  return (
    <div className="fixed inset-0 z-50 flex select-none items-center justify-center bg-black/80 p-3 backdrop-blur-md">
      <div className="relative flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-line-strong bg-overlay text-ink shadow-2xl">
        <div className="flex flex-shrink-0 items-center justify-between border-b border-line bg-panel px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-accent/50 bg-accent/15 text-accent shadow">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="zk-label text-accent">Universal Star &amp; Planet Architect</span>
                <Badge tone="accent" variant="soft">
                  Sector Hex {sysCoord}
                </Badge>
              </div>
              <input
                type="text"
                value={sysName}
                onChange={(e) => setSysName(e.target.value)}
                className="border-b border-dashed border-accent/40 bg-transparent px-0.5 text-lg font-mono font-bold text-ink focus:border-accent focus:outline-none"
                placeholder="Enter system name..."
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex rounded-xl border border-line bg-surface p-1">
              <Button
                size="xs"
                variant={activeTab === 'planets' ? 'accent' : 'ghost'}
                onClick={() => setActiveTab('planets')}
                icon={<Globe className="h-3.5 w-3.5" />}
              >
                Planets &amp; Orbits ({currentZone?.bodies.length || 0})
              </Button>
              <Button
                size="xs"
                variant={activeTab === 'stars' ? 'primary' : 'ghost'}
                onClick={() => setActiveTab('stars')}
                icon={<Sun className="h-3.5 w-3.5" />}
              >
                Stars ({draftResult.hierarchy.stars.length})
              </Button>
              <Button
                size="xs"
                variant={activeTab === 'system' ? 'secondary' : 'ghost'}
                onClick={() => setActiveTab('system')}
                icon={<Compass className="h-3.5 w-3.5" />}
              >
                System Parameters
              </Button>
              <Button
                size="xs"
                variant={activeTab === 'json' ? 'secondary' : 'ghost'}
                onClick={() => setActiveTab('json')}
                icon={<Layers className="h-3.5 w-3.5" />}
              >
                JSON
              </Button>
            </div>

            <Button
              variant="accent"
              size="sm"
              onClick={handleSaveAll}
              icon={saveSuccess ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
            >
              {saveSuccess ? 'Changes Saved!' : 'Save System'}
            </Button>

            <Button variant="ghost" size="sm" onClick={onClose} title="Close editor without saving">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-row overflow-hidden bg-surface/70">
          {activeTab === 'planets' && (
            <>
              <EditorBodyListSidebar
                zones={draftResult.zones}
                currentZone={currentZone}
                selectedZoneIdx={selectedZoneIdx}
                selectedBodyIdx={selectedBodyIdx}
                onSelectZone={(zIdx) => {
                  setSelectedZoneIdx(zIdx);
                  setSelectedBodyIdx(0);
                  setSelectedMoonIdx(-1);
                }}
                onSelectBody={(bIdx) => {
                  setSelectedBodyIdx(bIdx);
                  setSelectedMoonIdx(-1);
                }}
                onAddPlanet={() => {
                  if (!currentZone) return;
                  const newPlanet = createDefaultPlanet(currentZone, hostStarMass);
                  cloneAndMutate((copy) => copy.zones[selectedZoneIdx].bodies.push(newPlanet));
                  setSelectedBodyIdx(currentZone.bodies.length);
                  setSelectedMoonIdx(-1);
                }}
                onAddBelt={() => {
                  if (!currentZone) return;
                  const newBelt = createDefaultAsteroidBelt(currentZone);
                  cloneAndMutate((copy) => copy.zones[selectedZoneIdx].bodies.push(newBelt));
                  setSelectedBodyIdx(currentZone.bodies.length);
                  setSelectedMoonIdx(-1);
                }}
                onDeleteBody={(idx) => {
                  if (!currentZone || currentZone.bodies.length <= 1) return;
                  cloneAndMutate((copy) => copy.zones[selectedZoneIdx].bodies.splice(idx, 1));
                  setSelectedBodyIdx(Math.max(0, idx - 1));
                  setSelectedMoonIdx(-1);
                }}
                onMoveBody={(fromIdx, toIdx) => {
                  if (!currentZone) return;
                  if (fromIdx === toIdx || toIdx < 0 || toIdx >= currentZone.bodies.length) return;
                  cloneAndMutate((copy) => {
                    copy.zones[selectedZoneIdx].bodies = reorderZoneBodies(
                      copy.zones[selectedZoneIdx].bodies,
                      fromIdx,
                      toIdx,
                      hostStarMass
                    );
                  });
                  setSelectedBodyIdx(toIdx);
                  setSelectedMoonIdx(-1);
                }}
                onSortByOrbit={() => {
                  if (!currentZone || currentZone.bodies.length <= 1) return;
                  const { bodies: sorted, nextSelectedIdx } = sortZoneBodiesByOrbit(
                    currentZone.bodies,
                    selectedBodyIdx
                  );
                  cloneAndMutate((copy) => {
                    copy.zones[selectedZoneIdx].bodies = sorted;
                  });
                  setSelectedBodyIdx(nextSelectedIdx);
                  setSelectedMoonIdx(-1);
                }}
              />
              <EditorPlanetInspector
                currentBody={currentBody}
                isPlanet={isPlanet}
                planetBody={planetBody}
                beltBody={beltBody}
                selectedBodyIdx={selectedBodyIdx}
                selectedMoonIdx={selectedMoonIdx}
                currentMoon={currentMoon}
                hostStarMass={hostStarMass}
                hostStarLum={hostStarLum}
                onUpdatePlanetField={updatePlanetField}
                onReplacePlanet={handleReplacePlanet}
                onUpdateBeltField={updateBeltField}
                onUpdateMoonField={updateMoonField}
                onReplaceMoon={handleReplaceMoon}
                onAddMoon={() => {
                  if (!planetBody) return;
                  const newMoon = createDefaultMoon(planetBody);
                  cloneAndMutate((copy) => {
                    const p = copy.zones[selectedZoneIdx]?.bodies[selectedBodyIdx] as RealisticPlanetBody;
                    if (p?.kind === 'planet') {
                      if (!p.moons) p.moons = [];
                      p.moons.push(newMoon);
                    }
                  });
                  setSelectedMoonIdx(planetBody.moons ? planetBody.moons.length : 0);
                }}
                onDeleteMoon={(mIdx) => {
                  if (!planetBody?.moons) return;
                  cloneAndMutate((copy) => {
                    const p = copy.zones[selectedZoneIdx]?.bodies[selectedBodyIdx] as RealisticPlanetBody;
                    if (p?.kind === 'planet' && p.moons) p.moons.splice(mIdx, 1);
                  });
                  setSelectedMoonIdx(Math.max(-1, mIdx - 1));
                }}
                onSelectMoonIdx={setSelectedMoonIdx}
              />
            </>
          )}

          {activeTab === 'stars' && (
            <EditorStarsTab
              stars={draftResult.hierarchy.stars}
              splits={draftResult.hierarchy.splits}
              archName={draftResult.hierarchy.archName}
              sysAge={sysAge}
              sysFeh={sysFeh}
              onUpdateStarField={updateStarField}
              onReplaceStar={handleReplaceStar}
              onAddStar={handleAddStar}
              onDeleteStar={(starIdx) => cloneAndMutate((copy) => removeStarFromCopy(copy, starIdx))}
              onSetStarCount={(cnt) => cloneAndMutate((copy) => setStarCountOnCopy(copy, cnt))}
              onUpdateSplitField={updateSplitField}
            />
          )}

          {activeTab === 'system' && (
            <EditorSystemOverviewTab
              sysName={sysName}
              sysCoord={sysCoord}
              sysMass={sysMass}
              sysAge={sysAge}
              sysFeh={sysFeh}
              archName={draftResult.hierarchy.archName}
              stars={draftResult.hierarchy.stars}
              onChangeName={setSysName}
              onChangeCoord={setSysCoord}
              onChangeMass={setSysMass}
              onChangeAge={setSysAge}
              onChangeFeh={setSysFeh}
              onSetStarCount={(cnt) => cloneAndMutate((copy) => setStarCountOnCopy(copy, cnt))}
              onAddStar={handleAddStar}
            />
          )}

          {activeTab === 'json' && (
            <EditorJsonTab draftResult={draftResult} onReplaceDraft={setDraftResult} />
          )}
        </div>
      </div>
    </div>
  );
};
