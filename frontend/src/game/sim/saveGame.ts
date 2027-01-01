/**
 * Zook Astro: Early Space Age — Headless Save / Load Storage & Validation Engine
 *
 * Pure TypeScript (zero React, zero DOM rendering).
 * Persists full `GameState` snapshots in IndexedDB (`zook-astro-saves`) for large
 * multi-body campaigns while keeping a lightweight `SaveGameMetadata[]` index in
 * `localStorage` (`zook_astro_save_index_v1`). Falls back transparently to
 * `localStorage` slot keys when IndexedDB is unavailable (e.g. restricted contexts
 * or unit tests using `skipIndexedDb: true`).
 */

import { ensureLocalStockpilesInitialized, recomputeEmpireResourcesFromLocalStockpiles } from './localLogistics';
import { formatSimDateWithDay } from './tickEngine';
import type { EmpireEmblemId, GameAct, GameState } from './types';

export const SAVE_GAME_SCHEMA_VERSION = 1 as const;
export const SAVE_INDEX_STORAGE_KEY = 'zook_astro_save_index_v1';
export const SAVE_SLOT_STORAGE_PREFIX = 'zook_astro_save_slot_';
export const AUTOSAVE_SLOT_ID = 'autosave';
export const QUICKSAVE_SLOT_ID = 'quicksave';

const IDB_NAME = 'zook-astro-saves';
const IDB_VERSION = 1;
const IDB_STORE = 'saves';

export interface SaveGameMetadata {
  id: string;
  name: string;
  savedAtIso: string;
  empireName: string;
  empireShortName: string;
  empireColorHex: string;
  empireEmblem: EmpireEmblemId;
  systemName: string;
  simDateLabel: string;
  month: number;
  simTimeMonths: number;
  act: GameAct;
  colonyCount: number;
  fleetCount: number;
  isAutosave?: boolean;
  isQuicksave?: boolean;
}

export interface SaveGameUIContext {
  centerView: 'orrery' | 'surface';
  surfaceMode: 'globe' | 'map';
  selectedBodyId: string;
  terrainEditTarget: { bodyId: string; cellId: string } | null;
}

export interface SaveGamePayload {
  schemaVersion: typeof SAVE_GAME_SCHEMA_VERSION;
  meta: SaveGameMetadata;
  state: GameState;
  simTimeMonths: number;
  ui?: SaveGameUIContext;
}

export interface SaveStorageBackend {
  storage?: Storage;
  skipIndexedDb?: boolean;
}

export interface BuildSaveOptions {
  id?: string;
  name?: string;
  savedAtIso?: string;
  ui?: SaveGameUIContext;
  isAutosave?: boolean;
  isQuicksave?: boolean;
}

function getLocalStorage(backend?: SaveStorageBackend): Storage | null {
  if (backend?.storage) return backend.storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    return null;
  }
  return null;
}

function canUseIndexedDb(backend?: SaveStorageBackend): boolean {
  if (backend?.skipIndexedDb) return false;
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

function openSavesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open saves IndexedDB'));
  });
}

async function idbPutSave(id: string, payload: SaveGamePayload): Promise<void> {
  const db = await openSavesDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put({ id, payload });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
    });
  } finally {
    db.close();
  }
}

async function idbGetSave(id: string): Promise<unknown> {
  const db = await openSavesDb();
  try {
    return await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(id);
      req.onsuccess = () => resolve(req.result ? (req.result as { payload?: unknown }).payload : null);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed'));
    });
  } finally {
    db.close();
  }
}

async function idbDeleteSave(id: string): Promise<void> {
  const db = await openSavesDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed'));
    });
  } finally {
    db.close();
  }
}

function countOccupiedBodies(state: GameState, playerId: string): number {
  let count = 0;
  for (const b of state.bodies) {
    const hasTile = b.voronoiCells.some((c) => c.ownerFactionId === playerId);
    const hasAero = b.aerostatSlots.some((s) => s.ownerFactionId === playerId);
    const hasOrb = b.orbitalZone.slots.some((s) => s.ownerFactionId === playerId);
    if (hasTile || hasAero || hasOrb) count++;
  }
  return count;
}

export function buildSaveGamePayload(
  state: GameState,
  simTimeMonths: number,
  opts: BuildSaveOptions = {}
): SaveGamePayload {
  const player = state.factions.find((f) => f.isPlayer) ?? state.factions[0];
  const safeSimTime = Number.isFinite(simTimeMonths) ? simTimeMonths : state.month;
  const simDateLabel = formatSimDateWithDay(state.startYear, safeSimTime).label;
  const id =
    opts.id?.trim() ||
    `save-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const rawName = opts.name?.trim();
  const name = rawName && rawName.length > 0 ? rawName : `${player.shortName} · ${simDateLabel}`;

  const meta: SaveGameMetadata = {
    id,
    name,
    savedAtIso: opts.savedAtIso ?? new Date().toISOString(),
    empireName: player.name,
    empireShortName: player.shortName,
    empireColorHex: player.colorHex,
    empireEmblem: player.emblem,
    systemName: state.systemName,
    simDateLabel,
    month: state.month,
    simTimeMonths: safeSimTime,
    act: state.act,
    colonyCount: countOccupiedBodies(state, player.id),
    fleetCount: state.fleets.filter((f) => f.factionId === player.id).length,
    ...(opts.isAutosave ? { isAutosave: true } : {}),
    ...(opts.isQuicksave ? { isQuicksave: true } : {}),
  };

  return {
    schemaVersion: SAVE_GAME_SCHEMA_VERSION,
    meta,
    state,
    simTimeMonths: safeSimTime,
    ...(opts.ui ? { ui: opts.ui } : {}),
  };
}

export function serializeSaveGame(payload: SaveGamePayload): string {
  return JSON.stringify(payload);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function validateSaveGameObject(
  parsed: unknown
): { ok: true; payload: SaveGamePayload } | { ok: false; error: string } {
  if (!isObject(parsed)) {
    return { ok: false, error: 'Save data is not a JSON object.' };
  }
  if (parsed.schemaVersion !== SAVE_GAME_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported save schema version (${String(parsed.schemaVersion)}). Expected ${SAVE_GAME_SCHEMA_VERSION}.`,
    };
  }
  const st = parsed.state;
  if (!isObject(st)) {
    return { ok: false, error: 'Save file is missing campaign state.' };
  }
  if (!Array.isArray(st.bodies) || st.bodies.length === 0) {
    return { ok: false, error: 'Save file has no planetary bodies.' };
  }
  if (!Array.isArray(st.factions) || st.factions.length === 0) {
    return { ok: false, error: 'Save file has no factions.' };
  }
  const hasPlayer = st.factions.some((f) => isObject(f) && f.isPlayer === true);
  if (!hasPlayer) {
    return { ok: false, error: 'Save file is missing a player faction.' };
  }
  if (typeof st.homeworldId !== 'string' || !st.homeworldId) {
    return { ok: false, error: 'Save file is missing homeworldId.' };
  }
  if (!isObject(st.starSystem)) {
    return { ok: false, error: 'Save file is missing starSystem data.' };
  }
  if (typeof st.month !== 'number' || !Number.isFinite(st.month)) {
    return { ok: false, error: 'Save file has an invalid month value.' };
  }
  if (typeof st.startYear !== 'number' || !Number.isFinite(st.startYear)) {
    return { ok: false, error: 'Save file has an invalid startYear value.' };
  }
  if (!Array.isArray(st.fleets)) {
    return { ok: false, error: 'Save file is missing fleets array.' };
  }

  const gameState = st as unknown as GameState;
  ensureLocalStockpilesInitialized(gameState);
  recomputeEmpireResourcesFromLocalStockpiles(gameState);
  const rawSimTime = parsed.simTimeMonths;
  const simTimeMonths =
    typeof rawSimTime === 'number' && Number.isFinite(rawSimTime) ? rawSimTime : gameState.month;

  const rawMeta = isObject(parsed.meta) ? parsed.meta : {};
  const rebuilt = buildSaveGamePayload(gameState, simTimeMonths, {
    id: typeof rawMeta.id === 'string' && rawMeta.id ? rawMeta.id : undefined,
    name: typeof rawMeta.name === 'string' && rawMeta.name ? rawMeta.name : undefined,
    savedAtIso:
      typeof rawMeta.savedAtIso === 'string' && rawMeta.savedAtIso ? rawMeta.savedAtIso : undefined,
    isAutosave: rawMeta.isAutosave === true,
    isQuicksave: rawMeta.isQuicksave === true,
    ui: isObject(parsed.ui) ? (parsed.ui as unknown as SaveGameUIContext) : undefined,
  });

  return { ok: true, payload: rebuilt };
}

export function parseSaveGameJson(
  raw: string
): { ok: true; payload: SaveGamePayload } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON save file: ${err instanceof Error ? err.message : 'parse error'}.`,
    };
  }
  return validateSaveGameObject(parsed);
}

export function formatSaveFilename(
  meta: Pick<SaveGameMetadata, 'empireShortName' | 'simDateLabel' | 'name'>
): string {
  const slug = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
  const parts = ['zook-astro', slug(meta.empireShortName || 'empire'), slug(meta.simDateLabel || meta.name || 'save')].filter(
    Boolean
  );
  return `${parts.join('-')}.zook.json`;
}

function sortNewestFirst(items: SaveGameMetadata[]): SaveGameMetadata[] {
  return [...items].sort((a, b) => {
    const ta = Date.parse(a.savedAtIso) || 0;
    const tb = Date.parse(b.savedAtIso) || 0;
    return tb - ta;
  });
}

function readIndex(storage: Storage | null): SaveGameMetadata[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(SAVE_INDEX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortNewestFirst(
      parsed.filter(
        (m): m is SaveGameMetadata =>
          isObject(m) && typeof m.id === 'string' && typeof m.name === 'string'
      )
    );
  } catch {
    return [];
  }
}

function writeIndex(storage: Storage | null, items: SaveGameMetadata[]): SaveGameMetadata[] {
  const sorted = sortNewestFirst(items);
  if (storage) {
    try {
      storage.setItem(SAVE_INDEX_STORAGE_KEY, JSON.stringify(sorted));
    } catch {
      // Ignore quota errors on metadata index; caller receives updated array.
    }
  }
  return sorted;
}

export async function listSavedGames(backend?: SaveStorageBackend): Promise<SaveGameMetadata[]> {
  return readIndex(getLocalStorage(backend));
}

export async function saveGameToStorage(
  payload: SaveGamePayload,
  backend?: SaveStorageBackend
): Promise<SaveGameMetadata[]> {
  const storage = getLocalStorage(backend);
  let storedInIdb = false;

  if (canUseIndexedDb(backend)) {
    try {
      await idbPutSave(payload.meta.id, payload);
      storedInIdb = true;
    } catch {
      storedInIdb = false;
    }
  }

  if (!storedInIdb) {
    if (!storage) {
      throw new Error('Browser storage is unavailable.');
    }
    storage.setItem(SAVE_SLOT_STORAGE_PREFIX + payload.meta.id, serializeSaveGame(payload));
  } else if (storage) {
    // Clean any stale localStorage fallback copy if IndexedDB succeeded.
    try {
      storage.removeItem(SAVE_SLOT_STORAGE_PREFIX + payload.meta.id);
    } catch {
      // ignore
    }
  }

  const prev = readIndex(storage).filter((m) => m.id !== payload.meta.id);
  return writeIndex(storage, [payload.meta, ...prev]);
}

export async function loadGameFromStorage(
  id: string,
  backend?: SaveStorageBackend
): Promise<SaveGamePayload | null> {
  if (canUseIndexedDb(backend)) {
    try {
      const fromIdb = await idbGetSave(id);
      if (fromIdb !== null && fromIdb !== undefined) {
        const res =
          typeof fromIdb === 'string'
            ? parseSaveGameJson(fromIdb)
            : validateSaveGameObject(fromIdb);
        if (res.ok) return res.payload;
      }
    } catch {
      // Fall through to localStorage copy.
    }
  }

  const storage = getLocalStorage(backend);
  if (!storage) return null;
  const raw = storage.getItem(SAVE_SLOT_STORAGE_PREFIX + id);
  if (!raw) return null;
  const res = parseSaveGameJson(raw);
  return res.ok ? res.payload : null;
}

export async function deleteSavedGame(
  id: string,
  backend?: SaveStorageBackend
): Promise<SaveGameMetadata[]> {
  if (canUseIndexedDb(backend)) {
    try {
      await idbDeleteSave(id);
    } catch {
      // ignore
    }
  }
  const storage = getLocalStorage(backend);
  if (storage) {
    try {
      storage.removeItem(SAVE_SLOT_STORAGE_PREFIX + id);
    } catch {
      // ignore
    }
  }
  const next = readIndex(storage).filter((m) => m.id !== id);
  return writeIndex(storage, next);
}
