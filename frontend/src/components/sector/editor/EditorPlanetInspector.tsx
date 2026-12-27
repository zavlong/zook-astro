import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Disc, Plus, Sparkles } from 'lucide-react';
import {
  RealisticBeltBody,
  RealisticPlanetBody,
  RealisticPlanetOrBelt,
} from '../../../core/data/starSystemData';
import { RealisticMoon } from '../../../types/astrophysics';
import {
  ATMOSPHERE_PRESETS,
  ATMOSPHERE_TYPES,
  ensureNormalizedGasRecord,
  formatCleanNumber,
  isNoOceanSolvent,
  normalizeGasesTo100,
  PlanetBlankFieldFlags,
} from '../../../core/data/systemEditorData';
import { sectorsApi } from '../../../core/api/sectorsApi';
import { Badge, Button } from '../../ui';
import { EditorMoonInspector } from './EditorMoonInspector';
import { EditorPlanetOrbitalFields } from './EditorPlanetOrbitalFields';
import { EditorPlanetAtmoBioFields } from './EditorPlanetAtmoBioFields';
import { EditorPlanetRingsAppearance } from './EditorPlanetRingsAppearance';
import { EditorBeltInspector } from './EditorBeltInspector';

export interface EditorPlanetInspectorProps {
  currentBody: RealisticPlanetOrBelt | null | undefined;
  isPlanet: boolean;
  planetBody: RealisticPlanetBody | null;
  beltBody: RealisticBeltBody | null;
  selectedBodyIdx: number;
  selectedMoonIdx: number;
  currentMoon: RealisticMoon | null;
  hostStarMass: number;
  hostStarLum: number;
  onUpdatePlanetField: <K extends keyof RealisticPlanetBody>(
    field: K,
    value: RealisticPlanetBody[K]
  ) => void;
  onReplacePlanet: (updatedPlanet: RealisticPlanetBody) => void;
  onUpdateBeltField: <K extends keyof RealisticBeltBody>(
    field: K,
    value: RealisticBeltBody[K]
  ) => void;
  onUpdateMoonField: <K extends keyof RealisticMoon>(
    field: K,
    value: RealisticMoon[K]
  ) => void;
  onReplaceMoon: (moonIdx: number, updatedMoon: RealisticMoon) => void;
  onAddMoon: () => void;
  onDeleteMoon: (moonIdx: number) => void;
  onSelectMoonIdx: (moonIdx: number) => void;
}

export const EditorPlanetInspector: React.FC<EditorPlanetInspectorProps> = ({
  currentBody,
  isPlanet,
  planetBody,
  beltBody,
  selectedBodyIdx,
  selectedMoonIdx,
  currentMoon,
  hostStarMass,
  hostStarLum,
  onUpdatePlanetField,
  onReplacePlanet,
  onUpdateBeltField,
  onUpdateMoonField,
  onReplaceMoon,
  onAddMoon,
  onDeleteMoon,
  onSelectMoonIdx,
}) => {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [selectedGasToAdd, setSelectedGasToAdd] = useState<string>('CO2');
  const [customGasCode, setCustomGasCode] = useState<string>('');

  useEffect(() => {
    setDrafts({});
  }, [selectedBodyIdx, planetBody?.a]);

  const preserveAppearance = (next: RealisticPlanetBody, prev: RealisticPlanetBody): RealisticPlanetBody => ({
    ...next,
    customPalette: next.customPalette ?? prev.customPalette ?? null,
    iceCapSize: next.iceCapSize !== undefined ? next.iceCapSize : prev.iceCapSize ?? null,
    rings: next.rings ?? prev.rings ?? null,
    ringSystem: next.ringSystem ?? prev.ringSystem ?? null,
  });

  const getPlanetDraft = (field: keyof RealisticPlanetBody): string => {
    if (!planetBody) return '';
    const key = `${selectedBodyIdx}-${String(field)}`;
    if (drafts[key] !== undefined) return drafts[key];
    const val = planetBody[field];
    if (val === undefined || val === null) return '';
    if (typeof val === 'number') return String(formatCleanNumber(val));
    return String(val);
  };

  const isPlanetBlank = (field: keyof RealisticPlanetBody): boolean =>
    getPlanetDraft(field).trim() === '';

  const handlePlanetFieldChange = (field: keyof RealisticPlanetBody, text: string) => {
    const key = `${selectedBodyIdx}-${String(field)}`;
    setDrafts((prev) => ({ ...prev, [key]: text }));
    if (text.trim() === '') return;
    const num = parseFloat(text);
    if (!Number.isNaN(num)) {
      onUpdatePlanetField(field, num as any);
      if (field === 'massEarth') {
        onUpdatePlanetField('massJup', +(num / 317.83).toFixed(5));
      }
    }
  };

  const clearDraftsForBody = () => {
    setDrafts((prev) => {
      const copy = { ...prev };
      Object.keys(copy).forEach((k) => {
        if (k.startsWith(`${selectedBodyIdx}-`)) delete copy[k];
      });
      return copy;
    });
  };

  const handleAutoFillBlanks = async () => {
    if (!planetBody) return;
    const blankFlags: PlanetBlankFieldFlags = {
      aBlank: isPlanetBlank('a'),
      eBlank: isPlanetBlank('e'),
      periodBlank: isPlanetBlank('orbitalPeriodDays'),
      incBlank: isPlanetBlank('incDeg'),
      rotBlank: isPlanetBlank('rotationHours'),
      tiltBlank: isPlanetBlank('axialTiltDeg'),
      massBlank: isPlanetBlank('massEarth'),
      radiusBlank: isPlanetBlank('radiusEarth'),
      gravityBlank: isPlanetBlank('gravityG'),
      densityBlank: isPlanetBlank('densityGcm3'),
      rockBlank: isPlanetBlank('rockFrac'),
      iceBlank: isPlanetBlank('iceFrac'),
      gasBlank: isPlanetBlank('gasFrac'),
      pressureBlank: isPlanetBlank('pressureBar'),
      albedoBlank: isPlanetBlank('albedo'),
      teqBlank: isPlanetBlank('T_eq'),
      ghBlank: isPlanetBlank('greenhouseK'),
      tsurfBlank: isPlanetBlank('surfaceTempK'),
    };
    try {
      const res = await sectorsApi.recomputeSystem({
        mode: 'planet_autofill',
        planet: planetBody,
        hostStarMass,
        hostStarLum,
        planetBlankFlags: blankFlags,
      });
      if (res.planet) {
        onReplacePlanet(preserveAppearance(res.planet, planetBody));
        clearDraftsForBody();
      }
    } catch {
      // Preserve draft on error
    }
  };

  const handleAutoCalcPhysics = async () => {
    if (!planetBody) return;
    try {
      const res = await sectorsApi.recomputeSystem({
        mode: 'planet_calc',
        planet: planetBody,
        hostStarMass,
        hostStarLum,
      });
      if (res.planet) {
        onReplacePlanet(preserveAppearance(res.planet, planetBody));
        clearDraftsForBody();
      }
    } catch {
      // Preserve draft on error
    }
  };

  const atmosphereOptions = useMemo(() => {
    const current = planetBody?.atmosphereType;
    return current && !ATMOSPHERE_TYPES.includes(current)
      ? [current, ...ATMOSPHERE_TYPES]
      : ATMOSPHERE_TYPES;
  }, [planetBody?.atmosphereType]);

  const applyAtmospherePreset = async (
    type: string,
    preset: { pressureBar: number; albedo?: number; gases: Record<string, number> }
  ) => {
    if (!planetBody) return;
    const albedo = preset.albedo !== undefined ? preset.albedo : planetBody.albedo ?? 0.3;
    const Teq = Math.round(
      278.5 *
        (Math.pow(Math.max(1e-5, hostStarLum), 0.25) /
          Math.sqrt(Math.max(0.01, planetBody.a || 1))) *
        Math.pow(1 - albedo, 0.25)
    );
    const ghRes = await sectorsApi
      .recomputeSystem({
        mode: 'greenhouse',
        pressureBar: preset.pressureBar,
        gases: preset.gases,
        teq: Teq,
        grav: planetBody.gravityG || 1.0,
      })
      .catch(() => null);
    const gh = ghRes?.greenhouseK ?? planetBody.greenhouseK ?? 0;
    onReplacePlanet({
      ...planetBody,
      atmosphereType: type,
      pressureBar: preset.pressureBar,
      albedo,
      gases: { ...preset.gases },
      T_eq: Teq,
      greenhouseK: gh,
      surfaceTempK: Math.max(3, +(Teq + gh).toFixed(1)),
    });
    clearDraftsForBody();
  };

  const handleAtmosphereTypeChange = (newType: string) => {
    if (!planetBody) return;
    if (newType === 'Airless Vacuum') {
      onReplacePlanet({
        ...planetBody,
        atmosphereType: newType,
        pressureBar: 0,
        greenhouseK: 0,
        surfaceTempK: planetBody.T_eq,
        gases: {},
      });
      clearDraftsForBody();
      return;
    }
    const preset = ATMOSPHERE_PRESETS[newType];
    const curGases = ensureNormalizedGasRecord(planetBody.gases);
    if (preset && ((planetBody.pressureBar ?? 0) === 0 || Object.keys(curGases).length === 0)) {
      void applyAtmospherePreset(newType, preset);
    } else {
      onUpdatePlanetField('atmosphereType', newType);
    }
  };

  const normGases = useMemo(
    () => ensureNormalizedGasRecord(planetBody?.gases),
    [planetBody?.gases]
  );
  const totalGasPct = useMemo(
    () => Object.values(normGases).reduce((sum, v) => sum + v, 0) * 100,
    [normGases]
  );

  const handleRecalcGreenhouse = async () => {
    if (!planetBody) return;
    try {
      const res = await sectorsApi.recomputeSystem({
        mode: 'greenhouse',
        pressureBar: planetBody.pressureBar,
        gases: planetBody.gases,
        teq: planetBody.T_eq,
        grav: planetBody.gravityG,
      });
      if (res.greenhouseK !== undefined) {
        const gh = res.greenhouseK;
        onUpdatePlanetField('greenhouseK', gh);
        onUpdatePlanetField('surfaceTempK', Math.max(3, +(planetBody.T_eq + gh).toFixed(1)));
        clearDraftsForBody();
      }
    } catch {
      // Preserve draft on error
    }
  };

  const currentSolvent = useMemo(() => {
    if (
      !planetBody?.hydrosphere ||
      isNoOceanSolvent(planetBody.hydrosphere.solvent) ||
      ((planetBody.hydrosphere.coveragePct ?? 0) === 0 &&
        (planetBody.hydrosphere.liqKm ?? 0) === 0)
    ) {
      return 'None (No Ocean / Dry)';
    }
    return planetBody.hydrosphere.solvent || 'Water (H2O)';
  }, [planetBody?.hydrosphere]);

  const handleSolventChange = (solvent: string) => {
    if (!planetBody) return;
    if (isNoOceanSolvent(solvent)) {
      if (!planetBody.hydrosphere?.biosphere || planetBody.hydrosphere.biosphere === 'Barren / Sterile') {
        onUpdatePlanetField('hydrosphere', null);
      } else {
        onUpdatePlanetField('hydrosphere', {
          ...planetBody.hydrosphere,
          solvent: 'None',
          coveragePct: 0,
          liqKm: 0,
          scKm: 0,
          state: 'Dry / Desiccated',
        });
      }
    } else {
      const cur = planetBody.hydrosphere || {
        state: 'Liquid Oceans',
        coveragePct: 70,
        liqKm: 3.5,
        scKm: 0,
        iceKm: 0,
        siKm: 0,
      };
      onUpdatePlanetField('hydrosphere', {
        ...cur,
        solvent,
        state: cur.state || 'Liquid Oceans',
        coveragePct: (cur.coveragePct ?? 0) > 0 ? cur.coveragePct : 70,
        liqKm: (cur.liqKm ?? 0) > 0 ? cur.liqKm : 3.5,
      });
    }
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col space-y-6 overflow-y-auto bg-surface/50 p-6 custom-scrollbar">
      {currentBody && isPlanet && planetBody && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-panel p-4">
            <div className="flex min-w-0 items-center gap-4">
              <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-xl border border-accent/40 bg-accent/15 text-3xl">
                🪐
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={planetBody.role || ''}
                    onChange={(e) => onUpdatePlanetField('role', e.target.value)}
                    className="truncate border-b border-dashed border-accent/40 bg-transparent px-0.5 text-lg font-mono font-bold text-ink focus:border-accent focus:outline-none"
                    placeholder="Planet Name"
                  />
                  <Badge tone="accent" variant="soft">
                    Orbit #{selectedBodyIdx + 1}
                  </Badge>
                </div>
                <div className="zk-num mt-1 truncate text-xs text-ink-muted">
                  {planetBody.a} AU · {planetBody.orbitalPeriodDays} Days · {planetBody.surfaceTempK} K
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={handleAutoFillBlanks}
                icon={<Sparkles className="h-3.5 w-3.5 text-warn" />}
              >
                Auto-Fill Blanks
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleAutoCalcPhysics}
                icon={<Activity className="h-3.5 w-3.5" />}
              >
                Auto-Calc Physics
              </Button>
              <Button
                variant="accent"
                size="sm"
                onClick={onAddMoon}
                icon={<Plus className="h-3.5 w-3.5" />}
              >
                Add Moon
              </Button>
            </div>
          </div>

          <EditorPlanetOrbitalFields
            planetBody={planetBody}
            getPlanetDraft={getPlanetDraft}
            isPlanetBlank={isPlanetBlank}
            onPlanetFieldChange={handlePlanetFieldChange}
            onUpdatePlanetField={onUpdatePlanetField}
          />

          <EditorPlanetAtmoBioFields
            planetBody={planetBody}
            atmosphereOptions={atmosphereOptions}
            normGases={normGases}
            totalGasPct={totalGasPct}
            currentSolvent={currentSolvent}
            selectedGasToAdd={selectedGasToAdd}
            customGasCode={customGasCode}
            onSelectGasToAdd={setSelectedGasToAdd}
            onChangeCustomGasCode={setCustomGasCode}
            getPlanetDraft={getPlanetDraft}
            isPlanetBlank={isPlanetBlank}
            onPlanetFieldChange={handlePlanetFieldChange}
            onUpdatePlanetField={onUpdatePlanetField}
            onAtmosphereTypeChange={handleAtmosphereTypeChange}
            onLoadCurrentPreset={() => {
              const preset = ATMOSPHERE_PRESETS[planetBody.atmosphereType];
              if (preset) void applyAtmospherePreset(planetBody.atmosphereType, preset);
            }}
            onGasPctChange={(code, newPct) =>
              onUpdatePlanetField('gases', { ...normGases, [code]: +(newPct / 100).toFixed(5) })
            }
            onDeleteGas={(code) => {
              const updated = { ...normGases };
              delete updated[code];
              onUpdatePlanetField('gases', updated);
            }}
            onAddGas={() => {
              const code =
                selectedGasToAdd === 'CUSTOM' ? customGasCode.trim() : selectedGasToAdd.trim();
              if (!code) return;
              onUpdatePlanetField('gases', { ...normGases, [code]: 0.01 });
              if (selectedGasToAdd === 'CUSTOM') {
                setCustomGasCode('');
                setSelectedGasToAdd('CO2');
              }
            }}
            onNormalizeGases={() =>
              onUpdatePlanetField('gases', normalizeGasesTo100(planetBody.gases))
            }
            onRecalcGreenhouse={handleRecalcGreenhouse}
            onSolventChange={handleSolventChange}
          />

          <EditorPlanetRingsAppearance
            planetBody={planetBody}
            onUpdatePlanetField={onUpdatePlanetField}
            onReplacePlanet={onReplacePlanet}
          />

          <div className="space-y-3 rounded-xl border border-line bg-panel p-4">
            <div className="flex items-center justify-between">
              <div className="zk-label flex items-center gap-2 text-warn">
                <Disc className="h-4 w-4" />
                <span>Natural Satellites &amp; Moons ({planetBody.moons?.length || 0})</span>
              </div>
              <Button
                variant="secondary"
                size="xs"
                onClick={onAddMoon}
                icon={<Plus className="h-3 w-3" />}
              >
                Add Moon
              </Button>
            </div>

            {planetBody.moons && planetBody.moons.length > 0 ? (
              <div className="space-y-3">
                <div className="flex gap-2 overflow-x-auto pb-1 custom-scrollbar">
                  {planetBody.moons.map((m, mIdx) => (
                    <Button
                      key={`m-tab-${mIdx}`}
                      size="xs"
                      variant={selectedMoonIdx === mIdx ? 'accent' : 'secondary'}
                      onClick={() => onSelectMoonIdx(mIdx)}
                    >
                      🌙 {m.name || `Moon ${mIdx + 1}`}
                    </Button>
                  ))}
                </div>
                {currentMoon && selectedMoonIdx >= 0 && (
                  <EditorMoonInspector
                    currentMoon={currentMoon}
                    planetBody={planetBody}
                    hostStarLum={hostStarLum}
                    selectedMoonIdx={selectedMoonIdx}
                    onUpdateMoonField={onUpdateMoonField}
                    onReplaceMoon={onReplaceMoon}
                    onDeleteMoon={onDeleteMoon}
                  />
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-line bg-surface p-4 text-center text-xs font-mono text-ink-dim">
                No natural satellites orbiting this world. Click &ldquo;Add Moon&rdquo; to place one.
              </div>
            )}
          </div>
        </>
      )}

      {currentBody && !isPlanet && beltBody && (
        <EditorBeltInspector beltBody={beltBody} onUpdateBeltField={onUpdateBeltField} />
      )}
    </div>
  );
};
