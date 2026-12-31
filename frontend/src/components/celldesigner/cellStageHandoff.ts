import type { PlanetEnvSeed } from '../../core/api/cellDesignerApi';
import type { SolventType } from '../../core/celldesigner/types';

export const CELL_STAGE_HANDOFF_KEY = 'zk:active-cell-stage-save';

export interface CellStageHandoff {
  saveId: string | null;
  name?: string;
  originGalaxyId?: string;
  originPlanetKey?: string;
  planetEnv?: PlanetEnvSeed;
}

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // sessionStorage unavailable (private browsing / SSR)
  }
  return null;
}

export function writeCellStageHandoff(handoff: CellStageHandoff): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(CELL_STAGE_HANDOFF_KEY, JSON.stringify(handoff));
  } catch {
    // Ignore storage quota errors
  }
}

export function readCellStageHandoff(): CellStageHandoff | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(CELL_STAGE_HANDOFF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CellStageHandoff>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      saveId: typeof parsed.saveId === 'string' && parsed.saveId.length > 0 ? parsed.saveId : null,
      name: typeof parsed.name === 'string' ? parsed.name : undefined,
      originGalaxyId: typeof parsed.originGalaxyId === 'string' ? parsed.originGalaxyId : undefined,
      originPlanetKey: typeof parsed.originPlanetKey === 'string' ? parsed.originPlanetKey : undefined,
      planetEnv: parsed.planetEnv && typeof parsed.planetEnv === 'object' ? parsed.planetEnv : undefined,
    };
  } catch {
    return null;
  }
}

export function clearCellStageHandoff(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(CELL_STAGE_HANDOFF_KEY);
  } catch {
    // Ignore
  }
}

export function normalizeSolvent(raw?: string | null): SolventType {
  const lower = (raw ?? '').toLowerCase();
  if (lower.includes('ammonia') || lower.includes('nh3') || lower.includes('methane') || lower.includes('cryo')) {
    return 'ammonia';
  }
  return 'water';
}
