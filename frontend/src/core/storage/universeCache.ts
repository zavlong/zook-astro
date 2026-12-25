/**
 * Zook Astro — Lean In-Memory Universe Cache + Go Cloud Persistence Bridge
 *
 * Keeps fast O(1) in-memory Maps for 3D rendering while Go `/api/galaxies` &
 * `/api/sectors` hold canonical persisted state. IndexedDB and localStorage
 * universe persistence have been removed.
 */

import { GalaxyConfig, DEFAULT_GALAXY_CONFIG } from '../generation/galaxyGen';
import { SectorHexGridData } from '../generation/sectorHex';
import { sanitizeRealisticSystem } from '../generation/realisticStarGen';
import { galaxiesApi, type GalaxyRecord } from '../api/galaxiesApi';
import { isUnauthorizedError } from '../api/client';

export interface SavedGalaxy {
  id: string;
  cloudId?: string;
  name: string;
  seed: number;
  savedAt: number;
  config: GalaxyConfig;
  notes?: string;
  stats?: {
    activeSectors?: number;
    totalEstimatedStars?: number;
    avgDensity?: number;
    avgAge?: number;
    nebulaCount?: number;
  };
  cachedSectors?: Record<string, SectorHexGridData>;
  cachedSystems?: Record<string, any>;
  cachedSectorCount?: number;
  cachedSystemCount?: number;
}

function galaxyRecordToSaved(rec: GalaxyRecord): SavedGalaxy {
  const cfg = {
    ...DEFAULT_GALAXY_CONFIG,
    ...(rec.config as Partial<GalaxyConfig>),
    seed: rec.seed,
    name: rec.name,
  };
  const meta = (rec.snapshotMeta || {}) as Record<string, any>;
  return {
    id: rec.id,
    cloudId: rec.id,
    name: rec.name,
    seed: rec.seed,
    savedAt: Date.parse(rec.updatedAt || rec.createdAt) || Date.now(),
    config: cfg,
    notes: typeof meta.notes === 'string' ? meta.notes : undefined,
    stats: meta.stats as SavedGalaxy['stats'],
    cachedSectorCount: typeof meta.cachedSectorCount === 'number' ? meta.cachedSectorCount : 0,
    cachedSystemCount: typeof meta.cachedSystemCount === 'number' ? meta.cachedSystemCount : 0,
  };
}

class UniverseCacheManager {
  private sectorCache = new Map<string, SectorHexGridData>();
  private systemCache = new Map<string, any>();
  private savedGalaxies = new Map<string, SavedGalaxy>();
  private sectorNamesBySeed = new Map<number, Record<string, string>>();
  private activeGalaxyConfig: GalaxyConfig = { ...DEFAULT_GALAXY_CONFIG };
  private activeCloudGalaxyId: string | null = null;
  private lastActiveSystem: any | null = null;

  public getActiveCloudGalaxyId(): string | null {
    return this.activeCloudGalaxyId;
  }

  public setActiveCloudGalaxyId(id: string | null): void {
    this.activeCloudGalaxyId = id;
  }

  public getActiveGalaxyConfig(): GalaxyConfig {
    return this.activeGalaxyConfig;
  }

  public saveActiveGalaxyConfig(config: GalaxyConfig): void {
    this.activeGalaxyConfig = { ...DEFAULT_GALAXY_CONFIG, ...config };
  }

  public getSectorNamesForSeed(seed: number): Record<string, string> {
    return { ...(this.sectorNamesBySeed.get(seed) || {}) };
  }

  public setSectorNameForSeed(seed: number, coord: string, name: string): void {
    const cleanCoord = String(coord ?? '').trim().padStart(4, '0');
    const prev = this.sectorNamesBySeed.get(seed) || {};
    this.sectorNamesBySeed.set(seed, { ...prev, [cleanCoord]: name });
  }

  public getSavedGalaxies(): SavedGalaxy[] {
    return Array.from(this.savedGalaxies.values()).sort((a, b) => b.savedAt - a.savedAt);
  }

  public getAllCachedSectors(): Record<string, SectorHexGridData> {
    const obj: Record<string, SectorHexGridData> = {};
    for (const [k, v] of this.sectorCache.entries()) {
      obj[k] = v;
    }
    return obj;
  }

  public getAllCachedSystems(): Record<string, any> {
    const obj: Record<string, any> = {};
    for (const [k, v] of this.systemCache.entries()) {
      obj[k] = v;
    }
    return obj;
  }

  public saveCurrentUniverse(
    config: GalaxyConfig,
    name?: string,
    notes?: string,
    stats?: any
  ): SavedGalaxy {
    const cachedSectors = this.getAllCachedSectors();
    const cachedSystems = this.getAllCachedSystems();
    const sectorCount = Object.keys(cachedSectors).length;
    const systemCount = Object.keys(cachedSystems).length;
    const finalName = (name || config.name || `Galaxy Seed #${config.seed}`).trim();

    const saved: SavedGalaxy = {
      id: this.activeCloudGalaxyId || `gal_${config.seed}_${Date.now()}`,
      cloudId: this.activeCloudGalaxyId || undefined,
      name: finalName,
      seed: config.seed,
      savedAt: Date.now(),
      config: { ...config, name: finalName },
      notes: notes || undefined,
      stats,
      cachedSectors,
      cachedSystems,
      cachedSectorCount: sectorCount,
      cachedSystemCount: systemCount,
    };

    this.saveGalaxy(saved);
    return saved;
  }

  public saveGalaxy(galaxy: SavedGalaxy): void {
    this.savedGalaxies.set(galaxy.id, galaxy);
  }

  public loadGalaxy(saved: SavedGalaxy): void {
    this.saveActiveGalaxyConfig(saved.config);
    if (saved.cloudId) {
      this.activeCloudGalaxyId = saved.cloudId;
    }
    if (saved.cachedSectors) {
      for (const [key, data] of Object.entries(saved.cachedSectors)) {
        this.cacheLoadedSector(key, data);
      }
    }
    if (saved.cachedSystems) {
      for (const [id, data] of Object.entries(saved.cachedSystems)) {
        this.cacheLoadedSystem(id, data);
      }
    }
  }

  public deleteSavedGalaxy(id: string): void {
    this.savedGalaxies.delete(id);
    if (this.activeCloudGalaxyId === id) {
      this.activeCloudGalaxyId = null;
    }
  }

  public async syncGalaxiesFromCloud(): Promise<SavedGalaxy[]> {
    try {
      const list = await galaxiesApi.listGalaxies(true);
      const mapped = list.map(galaxyRecordToSaved);
      for (const g of mapped) {
        const existing = this.savedGalaxies.get(g.id);
        this.savedGalaxies.set(g.id, {
          ...g,
          cachedSectors: existing?.cachedSectors,
          cachedSystems: existing?.cachedSystems,
        });
      }
      return this.getSavedGalaxies();
    } catch (err) {
      if (!isUnauthorizedError(err)) {
        console.warn('Cloud galaxy list unavailable:', err);
      }
      return this.getSavedGalaxies();
    }
  }

  public async saveCurrentUniverseToCloud(
    config: GalaxyConfig,
    name?: string,
    notes?: string,
    stats?: any
  ): Promise<SavedGalaxy> {
    const localSaved = this.saveCurrentUniverse(config, name, notes, stats);
    const snapshotMeta = {
      notes: localSaved.notes,
      stats: localSaved.stats,
      cachedSectorCount: localSaved.cachedSectorCount ?? 0,
      cachedSystemCount: localSaved.cachedSystemCount ?? 0,
      sectorNames: this.getSectorNamesForSeed(config.seed),
    };
    try {
      let rec: GalaxyRecord;
      if (this.activeCloudGalaxyId) {
        rec = await galaxiesApi.updateGalaxy(this.activeCloudGalaxyId, {
          name: localSaved.name,
          seed: localSaved.seed,
          config: localSaved.config,
          snapshotMeta,
        });
        await galaxiesApi.saveSnapshot(rec.id, {
          config: localSaved.config,
          snapshotMeta,
        });
      } else {
        rec = await galaxiesApi.createGalaxy({
          name: localSaved.name,
          seed: localSaved.seed,
          mode: 'sectors',
          config: localSaved.config,
          snapshotMeta,
        });
      }
      this.activeCloudGalaxyId = rec.id;
      const synced: SavedGalaxy = {
        ...localSaved,
        id: rec.id,
        cloudId: rec.id,
      };
      this.savedGalaxies.delete(localSaved.id);
      this.savedGalaxies.set(synced.id, synced);
      return synced;
    } catch {
      // Guest / offline fallback keeps in-memory snapshot intact
      return localSaved;
    }
  }

  public async deleteGalaxyFromCloud(id: string): Promise<void> {
    this.deleteSavedGalaxy(id);
    try {
      await galaxiesApi.deleteGalaxy(id);
    } catch {
      // Ignore when guest or local-only ID
    }
  }

  public async exportGalaxyJson(saved: SavedGalaxy): Promise<void> {
    if (typeof window === 'undefined') return;
    const toExport = this.savedGalaxies.get(saved.id) || saved;
    const jsonStr = JSON.stringify(toExport, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${toExport.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_seed${toExport.seed}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  public parseGalaxyJson(jsonStr: string): SavedGalaxy | null {
    try {
      const parsed = JSON.parse(jsonStr);
      if (parsed && typeof parsed.seed === 'number' && parsed.config) {
        return {
          id: parsed.id || `gal_${parsed.seed}_${Date.now()}`,
          name: parsed.name || parsed.config.name || `Imported Galaxy #${parsed.seed}`,
          seed: parsed.seed,
          savedAt: parsed.savedAt || Date.now(),
          config: { ...DEFAULT_GALAXY_CONFIG, ...parsed.config },
          notes: parsed.notes,
          stats: parsed.stats,
          cachedSectors: parsed.cachedSectors,
          cachedSystems: parsed.cachedSystems,
          cachedSectorCount:
            parsed.cachedSectorCount ??
            (parsed.cachedSectors ? Object.keys(parsed.cachedSectors).length : 0),
          cachedSystemCount:
            parsed.cachedSystemCount ??
            (parsed.cachedSystems ? Object.keys(parsed.cachedSystems).length : 0),
        };
      }
    } catch (e) {
      console.warn('Invalid galaxy JSON string:', e);
    }
    return null;
  }

  // ==========================================================================
  // SECTOR IN-MEMORY CACHE
  // ==========================================================================

  public getSectorCacheKey(seed: number | string, coord?: string): string {
    return coord ? `SEC_${seed}_${coord}` : `SEC_${seed}`;
  }

  public getCachedSector(key: string): SectorHexGridData | null {
    const entry = this.sectorCache.get(key) || null;
    if (entry && Array.isArray(entry.systems)) {
      return entry;
    }
    return null;
  }

  public getCachedSectorByCoord(coord: string, fallbackSeed?: number | string): SectorHexGridData | null {
    if (typeof coord !== 'string' || !coord.trim()) return null;
    if (fallbackSeed !== undefined) {
      const exactKey = this.getSectorCacheKey(fallbackSeed, coord);
      const exact = this.sectorCache.get(exactKey);
      if (exact) return exact;
    }
    let matched: SectorHexGridData | null = null;
    for (const [k, v] of this.sectorCache.entries()) {
      if (k.endsWith(`_${coord}`) || v?.config?.coord === coord) {
        matched = v;
      }
    }
    return matched;
  }

  public setSectorDescriptorAtCoord(
    coord: string,
    config: SectorHexGridData['config'],
    galaxySectorSeed?: number
  ): void {
    const cleanCoord = String(coord ?? '').trim().padStart(4, '0');
    for (const k of Array.from(this.sectorCache.keys())) {
      if (k.endsWith(`_${cleanCoord}`)) {
        this.sectorCache.delete(k);
      }
    }

    const finalName = config.name?.trim() || `Sector ${cleanCoord}`;
    const descriptor = {
      config: {
        ...config,
        coord: cleanCoord,
        name: finalName,
      },
      hasNebula: Boolean(config.hasNebula),
    } as unknown as SectorHexGridData;

    const primaryKey = this.getSectorCacheKey(config.seed, cleanCoord);
    this.sectorCache.set(primaryKey, descriptor);

    if (galaxySectorSeed !== undefined && galaxySectorSeed !== config.seed) {
      const galKey = this.getSectorCacheKey(galaxySectorSeed, cleanCoord);
      this.sectorCache.set(galKey, descriptor);
    }
  }

  public placeSectorAtCoord(
    coord: string,
    data: SectorHexGridData,
    galaxySectorSeed?: number,
    customSectorName?: string
  ): SectorHexGridData {
    const cleanCoord = String(coord ?? '').trim().padStart(4, '0');
    for (const k of Array.from(this.sectorCache.keys())) {
      if (k.endsWith(`_${cleanCoord}`)) {
        this.sectorCache.delete(k);
      }
    }

    const finalName = customSectorName?.trim() || data.config.name || `Sector ${cleanCoord}`;
    const updatedData: SectorHexGridData = {
      ...data,
      config: {
        ...data.config,
        coord: cleanCoord,
        name: finalName,
      },
    };

    const primaryKey = this.getSectorCacheKey(updatedData.config.seed, cleanCoord);
    this.sectorCache.set(primaryKey, updatedData);

    if (galaxySectorSeed !== undefined && galaxySectorSeed !== updatedData.config.seed) {
      const galKey = this.getSectorCacheKey(galaxySectorSeed, cleanCoord);
      this.sectorCache.set(galKey, updatedData);
    }

    if (finalName) {
      this.setSectorNameForSeed(this.activeGalaxyConfig.seed, cleanCoord, finalName);
    }

    return updatedData;
  }

  public removeSectorAtCoord(coord: string): void {
    const cleanCoord = String(coord ?? '').trim().padStart(4, '0');
    for (const k of Array.from(this.sectorCache.keys())) {
      if (k.endsWith(`_${cleanCoord}`)) {
        this.sectorCache.delete(k);
      }
    }
  }

  public hasCachedSector(key: string): boolean {
    const entry = this.sectorCache.get(key);
    return Boolean(entry && Array.isArray(entry.systems));
  }

  public isSectorCached(seed: number | string, coord?: string): boolean {
    if (coord) {
      const keyWithCoord = this.getSectorCacheKey(seed, coord);
      if (this.sectorCache.has(keyWithCoord)) return true;
    }
    if (this.sectorCache.has(`SEC_${seed}`)) return true;
    if (coord) {
      for (const k of this.sectorCache.keys()) {
        if (k.endsWith(`_${coord}`)) return true;
      }
    }
    return false;
  }

  public getCachedSectorKeySet(): Set<string> {
    return new Set(this.sectorCache.keys());
  }

  public cacheLoadedSector(key: string, data: SectorHexGridData): void {
    this.sectorCache.set(key, data);
  }

  public getLoadedSectorCount(): number {
    return this.sectorCache.size;
  }

  public clearSectorCache(): void {
    this.sectorCache.clear();
  }

  // ==========================================================================
  // STAR SYSTEM IN-MEMORY CACHE
  // ==========================================================================

  public getCachedSystem(systemId: string): any | null {
    const sys = this.systemCache.get(systemId) || null;
    return sys ? sanitizeRealisticSystem(sys) : null;
  }

  public getLastActiveSystem(): any | null {
    const sys = this.lastActiveSystem || this.systemCache.get('STARGEN_ACTIVE_SYSTEM') || null;
    return sys ? sanitizeRealisticSystem(sys) : null;
  }

  public setLastActiveSystem(data: any): void {
    if (!data) return;
    const sanitized = sanitizeRealisticSystem(data) || data;
    this.lastActiveSystem = sanitized;
    const sysId = sanitized?.step1?.id || 'STARGEN_ACTIVE_SYSTEM';
    this.systemCache.set(sysId, sanitized);
    this.systemCache.set('STARGEN_ACTIVE_SYSTEM', sanitized);
  }

  public hasCachedSystem(systemId: string): boolean {
    return this.systemCache.has(systemId);
  }

  public getCachedSystemKeySet(): Set<string> {
    return new Set(this.systemCache.keys());
  }

  public cacheLoadedSystem(systemId: string, data: any): void {
    const sanitized = sanitizeRealisticSystem(data) || data;
    this.lastActiveSystem = sanitized;
    this.systemCache.set(systemId, sanitized);
    this.systemCache.set('STARGEN_ACTIVE_SYSTEM', sanitized);
  }

  public getLoadedSystemCount(): number {
    return this.systemCache.size;
  }

  public clearSystemCache(): void {
    this.lastActiveSystem = null;
    this.systemCache.clear();
  }
}

export const universeCache = new UniverseCacheManager();
