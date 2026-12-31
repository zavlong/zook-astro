/**
 * Seed + Delta sandbox snapshot collector.
 *
 * Modules register lightweight snapshot getters so clicking "Save to Cloud"
 * uploads a clean, authoritative ImportSandboxInput payload (galaxy seed/config,
 * sector configs/deltas, system overrides, empires, custom molecules & loadouts)
 * without ever serializing raw procedural grids.
 */
import { useEffect } from 'react';
import type {
  CampaignStage,
  ImportEmpireInput,
  ImportLoadoutInput,
  ImportMoleculeInput,
  ImportSandboxInput,
  ImportSectorConfigInput,
  ImportSectorDeltaInput,
  ImportSystemOverrideInput,
} from '../api/galaxiesApi';
import { universeCache } from '../storage/universeCache';
import { loadEmpireStore } from '../data/empireSession';
import { loadSavedMolecules } from '../celldesigner/moleculeTemplates';

export type SandboxSnapshotSlice = Partial<ImportSandboxInput>;
export type SandboxSnapshotGetter = () => SandboxSnapshotSlice | null | undefined;

export interface SnapshotCollectorRegistry {
  register: (sourceId: string, getter: SandboxSnapshotGetter) => () => void;
  collect: (overrides?: { name?: string; campaignStage?: CampaignStage }) => ImportSandboxInput;
  size: () => number;
}

const VALID_DESIGNATION_KEYS = new Set([
  'capital',
  'colony',
  'mining',
  'mining outpost',
  'research',
  'research station',
  'fortress',
  'ecumenopolis',
  'industrial hub',
  'agri-world',
  'tourism',
  'tourism station',
  'trade',
  'trade station',
  'energy',
  'energy station',
]);

function normalizeDesignation(raw: string): string {
  const clean = raw.trim().toLowerCase();
  return VALID_DESIGNATION_KEYS.has(clean) ? raw : 'Colony';
}

function collectFallbackSectorConfigs(): ImportSectorConfigInput[] {
  const out: ImportSectorConfigInput[] = [];
  try {
    const cached = universeCache.getAllCachedSectors();
    for (const [key, grid] of Object.entries(cached)) {
      const cfg = grid?.config;
      if (!cfg) continue;
      const coord = typeof cfg.coord === 'string' && cfg.coord.trim() ? cfg.coord.trim() : key;
      out.push({
        id: key,
        coord,
        seed: Number.isFinite(cfg.seed) ? cfg.seed : 4289,
        config: {
          columns: cfg.columns,
          rows: cfg.rows,
          density: cfg.density,
          meanAge: cfg.meanAge,
          ageRange: cfg.ageRange,
          ageDistribution: cfg.ageDistribution,
          metallicityMean: cfg.metallicityMean,
          hasNebula: Boolean(cfg.hasNebula),
          galaxyColorHex: cfg.galaxyColorHex,
          galaxyOpacity: cfg.galaxyOpacity,
        },
        customName: cfg.name || undefined,
      });
    }
  } catch {
    // Ignore cache access errors
  }
  return out;
}

function collectFallbackEmpires(): ImportEmpireInput[] {
  const out: ImportEmpireInput[] = [];
  try {
    const store = loadEmpireStore();
    for (const list of Object.values(store.sectors || {})) {
      for (const emp of list || []) {
        if (!emp?.name) continue;
        const designations: Record<string, string> = {};
        for (const [pk, des] of Object.entries(emp.planetDesignations || {})) {
          if (typeof des === 'string') designations[pk] = normalizeDesignation(des);
        }
        out.push({
          name: emp.name,
          colorHex: emp.color || '#10b981',
          phenotype: emp.phenotype as unknown as Record<string, unknown>,
          government: emp.government,
          ethics: emp.ethics,
          homeworldSystemId: emp.homeworldSystemId,
          homeworldName: emp.homeworldName,
          homeworldCoord: emp.homeworldCoord,
          homeworldPlanetKey: emp.homeworldPlanetKey,
          claimedSystemIds: emp.claimedSystemIds || [],
          claimedPlanetKeys: emp.claimedPlanetKeys || [],
          planetDesignations: designations,
        });
      }
    }
  } catch {
    // Ignore store errors
  }
  return out;
}

function collectFallbackMolecules(): ImportMoleculeInput[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const saved = loadSavedMolecules();
    return saved
      .filter((m) => m && m.name && Array.isArray(m.atoms) && m.atoms.length > 0)
      .slice(0, 50)
      .map((m) => ({
        name: m.name,
        role: m.role || 'nucleobase',
        atoms: m.atoms,
        bonds: m.bonds,
        isPublic: false,
        metadata: { localId: m.id },
      }));
  } catch {
    return [];
  }
}

export function createSnapshotCollectorRegistry(): SnapshotCollectorRegistry {
  const sources = new Map<string, SandboxSnapshotGetter>();

  const register = (sourceId: string, getter: SandboxSnapshotGetter) => {
    sources.set(sourceId, getter);
    return () => {
      if (sources.get(sourceId) === getter) sources.delete(sourceId);
    };
  };

  const collect = (overrides?: {
    name?: string;
    campaignStage?: CampaignStage;
  }): ImportSandboxInput => {
    const activeCfg = universeCache.getActiveGalaxyConfig();
    const sectorConfigs: ImportSectorConfigInput[] = [];
    const sectorDeltas: ImportSectorDeltaInput[] = [];
    const systemOverrides: ImportSystemOverrideInput[] = [];
    const empires: ImportEmpireInput[] = [];
    const molecules: ImportMoleculeInput[] = [];
    const loadouts: ImportLoadoutInput[] = [];

    let name = overrides?.name?.trim() || activeCfg.name?.trim() || `Galaxy Seed #${activeCfg.seed}`;
    let seed = Number.isFinite(activeCfg.seed) ? activeCfg.seed : 4289;
    let mode: ImportSandboxInput['mode'] = 'sectors';
    let campaignStage: CampaignStage = overrides?.campaignStage ?? 'space';
    let config: Record<string, unknown> = { ...(activeCfg as unknown as Record<string, unknown>) };
    let quantizerMap: Record<string, unknown> = {};
    let ruleset: Record<string, unknown> = {};
    let snapshotMeta: Record<string, unknown> = {
      source: 'local_sandbox',
      capturedAt: new Date().toISOString(),
    };

    for (const getter of sources.values()) {
      const slice = getter();
      if (!slice) continue;
      if (!overrides?.name && slice.name?.trim()) name = slice.name.trim();
      if (typeof slice.seed === 'number' && Number.isFinite(slice.seed)) seed = slice.seed;
      if (slice.mode) mode = slice.mode;
      if (!overrides?.campaignStage && slice.campaignStage) campaignStage = slice.campaignStage;
      if (slice.config) config = { ...config, ...(slice.config as Record<string, unknown>) };
      if (slice.quantizerMap) quantizerMap = { ...quantizerMap, ...slice.quantizerMap };
      if (slice.ruleset) ruleset = { ...ruleset, ...slice.ruleset };
      if (slice.snapshotMeta) snapshotMeta = { ...snapshotMeta, ...slice.snapshotMeta };
      if (slice.sectorConfigs?.length) sectorConfigs.push(...slice.sectorConfigs);
      if (slice.sectorDeltas?.length) sectorDeltas.push(...slice.sectorDeltas);
      if (slice.systemOverrides?.length) systemOverrides.push(...slice.systemOverrides);
      if (slice.empires?.length) empires.push(...slice.empires);
      if (slice.molecules?.length) molecules.push(...slice.molecules);
      if (slice.loadouts?.length) loadouts.push(...slice.loadouts);
    }

    const finalSectors = sectorConfigs.length > 0 ? sectorConfigs : collectFallbackSectorConfigs();
    const finalEmpires = empires.length > 0 ? empires : collectFallbackEmpires();
    const finalMolecules = molecules.length > 0 ? molecules : collectFallbackMolecules();

    const dedupSectors = Array.from(
      new Map(finalSectors.map((sc) => [`${sc.coord}:${sc.id ?? ''}`, sc])).values()
    );
    const dedupOverrides = Array.from(
      new Map(systemOverrides.map((ov) => [ov.systemKey, ov])).values()
    );

    return {
      name,
      seed,
      mode,
      campaignStage,
      config,
      quantizerMap,
      ruleset,
      snapshotMeta,
      sectorConfigs: dedupSectors,
      sectorDeltas,
      systemOverrides: dedupOverrides,
      empires: finalEmpires,
      molecules: finalMolecules,
      loadouts,
    };
  };

  return { register, collect, size: () => sources.size };
}

/**
 * Registers a sandbox snapshot getter with a CampaignContext registry while mounted.
 */
export function useSandboxSnapshotCollector(
  registry: SnapshotCollectorRegistry | null | undefined,
  sourceId: string,
  getter: SandboxSnapshotGetter
): void {
  useEffect(() => {
    if (!registry) return;
    return registry.register(sourceId, getter);
  }, [registry, sourceId, getter]);
}
