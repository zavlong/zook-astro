import { useCallback, useEffect, useRef, useState } from 'react';
import {
  cellDesignerApi,
  type CellStageSaveRecord,
  type PlanetEnvSeed,
} from '../../core/api/cellDesignerApi';
import { isApiError } from '../../core/api/client';
import { useSession } from '../../core/api/useSession';
import { SOLVENT_PROPERTIES } from '../../core/celldesigner/biochemistry';
import { AMMONIA_GENETIC_CONFIG, DEFAULT_GENETIC_CONFIG } from '../../core/celldesigner/genetics';
import { AMMONIA_PROTEIN_CONFIG, DEFAULT_PROTEIN_CONFIG } from '../../core/celldesigner/proteins';
import type { BiochemistryConfig } from '../../core/celldesigner/types';
import { toast } from '../ui';
import {
  clearCellStageHandoff,
  normalizeSolvent,
  readCellStageHandoff,
  writeCellStageHandoff,
} from './cellStageHandoff';

export interface UseCellStagePersistenceArgs {
  config: BiochemistryConfig;
  generation: number;
  fitnessScore: number;
  onSeedEnvironment: (nextConfig: BiochemistryConfig) => void;
}

export function seedConfigFromPlanetEnv(
  base: BiochemistryConfig,
  env: PlanetEnvSeed
): BiochemistryConfig {
  const solvent = normalizeSolvent(env.solvent);
  const props = SOLVENT_PROPERTIES[solvent];
  const rawTemp = Number(env.surfaceTempK);
  const clampedTemp = Number.isFinite(rawTemp)
    ? Math.max(props.minTempK, Math.min(props.maxTempK, Math.round(rawTemp)))
    : props.defaultTempK;

  return {
    ...base,
    solvent,
    temperatureK: clampedTemp,
    membrane: solvent === 'ammonia' ? 'cryo_lipopeptide' : 'phospholipid',
    polymer: solvent === 'ammonia' ? 'trehalose_hydrogel' : 'actin_cytoskeleton',
    pigmentHex: solvent === 'ammonia' ? '#c084fc' : '#38bdf8',
    genetics: solvent === 'ammonia' ? { ...AMMONIA_GENETIC_CONFIG } : { ...DEFAULT_GENETIC_CONFIG },
    protein: solvent === 'ammonia' ? { ...AMMONIA_PROTEIN_CONFIG } : { ...DEFAULT_PROTEIN_CONFIG },
  };
}

/**
 * Loads, seeds, auto-saves, resumes, and publishes Cell Stage saves.
 * Consumes `sessionStorage` handoffs written by `NewGameLauncherHost`.
 */
export function useCellStagePersistence({
  config,
  generation,
  fitnessScore,
  onSeedEnvironment,
}: UseCellStagePersistenceArgs) {
  const { isAuthenticated } = useSession();

  const [activeSave, setActiveSave] = useState<CellStageSaveRecord | null>(null);
  const [planetEnv, setPlanetEnv] = useState<PlanetEnvSeed | null>(null);
  const [saveName, setSaveName] = useState<string>('Primordial Lineage');
  const [isPublic, setIsPublic] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  const hydratedRef = useRef(false);
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const configRef = useRef(config);
  const genRef = useRef(generation);
  const fitnessRef = useRef(fitnessScore);
  const activeSaveRef = useRef(activeSave);
  const isPublicRef = useRef(isPublic);
  const planetEnvRef = useRef(planetEnv);
  const saveNameRef = useRef(saveName);

  configRef.current = config;
  genRef.current = generation;
  fitnessRef.current = fitnessScore;
  activeSaveRef.current = activeSave;
  isPublicRef.current = isPublic;
  planetEnvRef.current = planetEnv;
  saveNameRef.current = saveName;

  const applyEnvSeed = useCallback(
    (env: PlanetEnvSeed) => {
      setPlanetEnv(env);
      onSeedEnvironment(seedConfigFromPlanetEnv(configRef.current, env));
    },
    [onSeedEnvironment]
  );

  // Initial handoff / resume hydration
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    let cancelled = false;

    const handoff = readCellStageHandoff();
    if (handoff?.planetEnv) {
      applyEnvSeed(handoff.planetEnv);
    }
    if (handoff?.name) {
      setSaveName(handoff.name);
    }

    if (!isAuthenticated) return;

    (async () => {
      try {
        if (handoff?.saveId) {
          const loaded = await cellDesignerApi.getCellStageSave(handoff.saveId);
          if (cancelled) return;
          setActiveSave(loaded);
          setSaveName(loaded.name);
          setIsPublic(Boolean(loaded.isPublic));
          setLastSavedAt(loaded.updatedAt);
          if (loaded.planetEnv) applyEnvSeed(loaded.planetEnv);
          return;
        }
        const saves = await cellDesignerApi.listCellStageSaves();
        if (cancelled || saves.length === 0) return;
        const latest = saves[0];
        setActiveSave(latest);
        setSaveName(latest.name);
        setIsPublic(Boolean(latest.isPublic));
        setLastSavedAt(latest.updatedAt);
        if (latest.planetEnv) setPlanetEnv(latest.planetEnv);
        writeCellStageHandoff({
          saveId: latest.id,
          name: latest.name,
          originGalaxyId: latest.originGalaxyId,
          originPlanetKey: latest.originPlanetKey,
          planetEnv: latest.planetEnv,
        });
      } catch {
        if (handoff?.saveId) clearCellStageHandoff();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [applyEnvSeed, isAuthenticated]);

  const persistSave = useCallback(
    async (overrides?: { isPublic?: boolean; name?: string; silent?: boolean }) => {
      if (!isAuthenticated) {
        if (!overrides?.silent) {
          toast({ tone: 'neutral', title: 'Sign in to save Cell Stage progress to the cloud' });
        }
        return null;
      }
      const nextPublic = overrides?.isPublic ?? isPublicRef.current;
      const nextName = overrides?.name ?? saveNameRef.current;
      const currentEnv: PlanetEnvSeed = planetEnvRef.current ?? {
        solvent: configRef.current.solvent,
        surfaceTempK: configRef.current.temperatureK,
        pressureAtm: 1.0,
        gravityG: 1.0,
        radiation: 1.0,
      };
      const payload = {
        name: nextName,
        planetEnv: currentEnv,
        generation: Math.max(1, genRef.current),
        fitnessScore: Number(fitnessRef.current.toFixed(2)),
        evolutionState: {
          solvent: configRef.current.solvent,
          temperatureK: configRef.current.temperatureK,
          salinity: configRef.current.salinity,
          membrane: configRef.current.membrane,
          metabolism: configRef.current.metabolism,
          polymer: configRef.current.polymer,
          pigmentHex: configRef.current.pigmentHex,
        },
        isPublic: nextPublic,
      };

      setIsSaving(true);
      try {
        const current = activeSaveRef.current;
        const saved = current
          ? await cellDesignerApi.updateCellStageSave(current.id, {
              ...payload,
              originGalaxyId: current.originGalaxyId,
              originPlanetKey: current.originPlanetKey,
              loadoutId: current.loadoutId,
            })
          : await cellDesignerApi.createCellStageSave(payload);
        setActiveSave(saved);
        setIsPublic(Boolean(saved.isPublic));
        setLastSavedAt(saved.updatedAt);
        writeCellStageHandoff({
          saveId: saved.id,
          name: saved.name,
          originGalaxyId: saved.originGalaxyId,
          originPlanetKey: saved.originPlanetKey,
          planetEnv: saved.planetEnv,
        });
        if (!overrides?.silent) {
          toast({
            tone: 'ok',
            title: nextPublic ? 'Published to Codex & Gallery' : 'Cell Stage saved',
          });
        }
        return saved;
      } catch (err) {
        if (!overrides?.silent) {
          toast({
            tone: 'danger',
            title: 'Could not save Cell Stage',
            description: isApiError(err) ? err.message : undefined,
          });
        }
        return null;
      } finally {
        setIsSaving(false);
      }
    },
    [isAuthenticated]
  );

  // Debounced auto-save when generation or config evolves for an active cloud save
  useEffect(() => {
    if (!isAuthenticated || !activeSave) return;
    if (autoSaveTimerRef.current !== null) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      autoSaveTimerRef.current = null;
      void persistSave({ silent: true });
    }, 3500);
    return () => {
      if (autoSaveTimerRef.current !== null) clearTimeout(autoSaveTimerRef.current);
    };
  }, [isAuthenticated, activeSave?.id, generation, config.solvent, config.membrane, config.metabolism, config.polymer, persistSave]);

  const togglePublic = useCallback(() => {
    const next = !isPublicRef.current;
    setIsPublic(next);
    void persistSave({ isPublic: next });
  }, [persistSave]);

  return {
    activeSave,
    saveName,
    planetEnv,
    isPublic,
    isSaving,
    lastSavedAt,
    saveNow: () => persistSave({ silent: false }),
    togglePublic,
  };
}
