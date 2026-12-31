import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cellDesignerApi,
  type CellStageSaveRecord,
  type LoadoutRecord,
  type ShowcaseItem,
} from './cellDesignerApi';
import { unlocksApi } from './unlocksApi';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SAMPLE_SAVE: CellStageSaveRecord = {
  id: 'save-1',
  ownerUserId: 'u-1',
  name: 'Titan Cryo Lineage',
  originGalaxyId: 'gal-1',
  originPlanetKey: 'sys-9/p-2',
  planetEnv: {
    solvent: 'ammonia',
    surfaceTempK: 212,
    pressureAtm: 1.45,
    gravityG: 0.38,
    radiation: 0.12,
  },
  generation: 3,
  fitnessScore: 84.5,
  evolutionState: { membrane: 'cryo_lipopeptide' },
  isPublic: false,
  createdAt: '2026-12-30T00:00:00Z',
  updatedAt: '2026-12-30T01:00:00Z',
};

describe('Phase 1D Cell Stage, Showcase & Unlocks API', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('handles Cell Stage save CRUD endpoints', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ saves: [SAMPLE_SAVE] }))
      .mockResolvedValueOnce(jsonResponse({ save: SAMPLE_SAVE }, 201))
      .mockResolvedValueOnce(jsonResponse({ save: SAMPLE_SAVE }))
      .mockResolvedValueOnce(jsonResponse({ save: { ...SAMPLE_SAVE, isPublic: true } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const list = await cellDesignerApi.listCellStageSaves();
    expect(list).toHaveLength(1);
    expect(list[0].planetEnv.solvent).toBe('ammonia');

    const created = await cellDesignerApi.createCellStageSave({
      name: SAMPLE_SAVE.name,
      originGalaxyId: SAMPLE_SAVE.originGalaxyId,
      originPlanetKey: SAMPLE_SAVE.originPlanetKey,
      planetEnv: SAMPLE_SAVE.planetEnv,
      generation: 1,
    });
    expect(created.id).toBe('save-1');

    const fetched = await cellDesignerApi.getCellStageSave('save-1');
    expect(fetched.originPlanetKey).toBe('sys-9/p-2');

    const updated = await cellDesignerApi.updateCellStageSave('save-1', { isPublic: true });
    expect(updated.isPublic).toBe(true);

    const deleted = await cellDesignerApi.deleteCellStageSave('save-1');
    expect(deleted.ok).toBe(true);

    const calls = fetchMock.mock.calls.map(([url, init]) => [
      String(url),
      (init as RequestInit)?.method,
    ]);
    expect(calls).toEqual([
      ['/api/celldesigner/cell-stage-saves', 'GET'],
      ['/api/celldesigner/cell-stage-saves', 'POST'],
      ['/api/celldesigner/cell-stage-saves/save-1', 'GET'],
      ['/api/celldesigner/cell-stage-saves/save-1', 'PUT'],
      ['/api/celldesigner/cell-stage-saves/save-1', 'DELETE'],
    ]);
  });

  it('lists showcase items with filters and handles remix loadout', async () => {
    const item: ShowcaseItem = {
      id: 'load-7',
      kind: 'cell_design',
      title: 'Cryo Vent Crawler',
      creatorDisplayName: 'AstroChris',
      remixCount: 12,
      isPublic: true,
      solvent: 'ammonia',
    };
    const remixed: LoadoutRecord = {
      id: 'load-8',
      ownerUserId: 'u-2',
      name: 'Cryo Vent Crawler (Remix)',
      solvent: 'ammonia',
      config: { remixedFrom: 'load-7' },
      organelles: [],
      isPublic: false,
      remixCount: 0,
      createdAt: '2026-12-30T02:00:00Z',
      updatedAt: '2026-12-30T02:00:00Z',
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ items: [item] }))
      .mockResolvedValueOnce(jsonResponse({ items: [item] }))
      .mockResolvedValueOnce(jsonResponse({ loadout: remixed }, 201));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const all = await cellDesignerApi.listShowcase();
    expect(all.items).toHaveLength(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/celldesigner/showcase');

    const filtered = await cellDesignerApi.listShowcase({ kind: 'cell_design', q: 'cryo' });
    expect(filtered.items[0].creatorDisplayName).toBe('AstroChris');
    expect(String(fetchMock.mock.calls[1][0])).toContain('kind=cell_design');
    expect(String(fetchMock.mock.calls[1][0])).toContain('q=cryo');

    const out = await cellDesignerApi.remixLoadout('load-7');
    expect(out.id).toBe('load-8');
    expect(fetchMock.mock.calls[2][0]).toBe('/api/celldesigner/loadouts/load-7/remix');
    expect((fetchMock.mock.calls[2][1] as RequestInit)?.method).toBe('POST');
  });

  it('fetches unlocks and catalog from /api/progression/unlocks', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        unlocks: [
          {
            id: 'ul-1',
            userId: 'u-1',
            unlockType: 'solvent',
            unlockKey: 'ammonia',
            unlockedAt: '2026-12-30T03:00:00Z',
          },
        ],
        catalog: [
          {
            unlockType: 'solvent',
            unlockKey: 'ammonia',
            title: 'Ammonia Solvent',
            requirement: 'Scan an ammonia world',
          },
        ],
      })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await unlocksApi.getUnlocks();
    expect(res.unlocks).toHaveLength(1);
    expect(res.catalog).toHaveLength(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/progression/unlocks');
  });
});
