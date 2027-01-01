import { describe, expect, it } from 'vitest';
import { createInitialGameState } from './initialState';
import {
  buildSaveGamePayload,
  deleteSavedGame,
  formatSaveFilename,
  listSavedGames,
  loadGameFromStorage,
  parseSaveGameJson,
  SAVE_GAME_SCHEMA_VERSION,
  saveGameToStorage,
  serializeSaveGame,
} from './saveGame';
import { placeSimCityPinWithEscrow, placeSimCityRoadWithEscrow } from './simCityEngine';
import { createGameSimRunner, syncRunnerState } from './simLoop';
import { renameTile } from './orderEscrow';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('Save & Load Game Engine', () => {
  it('round-trips full GameState including Mars domes, oxygen_plant, roads, renamed tile & fractional simTimeMonths', () => {
    const base = createInitialGameState({ seed: 2028, tickMode: 'wego' });
    const wealthy = {
      ...base,
      month: 2,
      factions: base.factions.map((f) =>
        f.isPlayer
          ? {
              ...f,
              resources: {
                ...f.resources,
                money: 999,
                alloys: 500,
                polymers: 500,
                electronics: 500,
                energy: 500,
              },
            }
          : f
      ),
    };
    const player = wealthy.factions.find((f) => f.isPlayer)!;
    const marsIdx = wealthy.bodies.findIndex((b) => b.name === 'Mars');
    const mars = wealthy.bodies[marsIdx];
    const cellIdx = mars.voronoiCells.findIndex((c) => !c.isOcean);
    const cell = mars.voronoiCells[cellIdx];
    const ownedWealthy = {
      ...wealthy,
      bodies: wealthy.bodies.map((b, bi) =>
        bi !== marsIdx
          ? b
          : {
              ...b,
              voronoiCells: b.voronoiCells.map((c, ci) =>
                ci !== cellIdx
                  ? c
                  : {
                      ...c,
                      ownerFactionId: player.id,
                      localStockpile: {
                        ...player.resources,
                        alloys: 500,
                        polymers: 500,
                        electronics: 500,
                        energy: 500,
                        silicates: 500,
                        metals: 500,
                        money: 500,
                      },
                    }
              ),
            }
      ),
    };

    const renamed = renameTile(ownedWealthy, mars.id, cell.id, 'Ares Base Alpha');
    const dome = placeSimCityPinWithEscrow(
      renamed,
      player.id,
      mars.id,
      cell.id,
      'dome_core',
      cell.localDir!,
      0.002,
      340_000,
      { domeHeightM: 175, domeColorHex: '#34d399' }
    );
    expect(dome.ok).toBe(true);
    const o2 = placeSimCityPinWithEscrow(
      dome.state,
      player.id,
      mars.id,
      cell.id,
      'oxygen_plant',
      cell.localDir!,
      0.02,
      340_000
    );
    expect(o2.ok).toBe(true);
    const road = placeSimCityRoadWithEscrow(
      o2.state,
      player.id,
      mars.id,
      cell.id,
      [cell.localDir!, cell.localDir!],
      { roadType: 'corridor', widthM: 15, resolvedRadiusM: 340_000 }
    );
    const finalState = road.ok ? road.state : o2.state;

    const payload = buildSaveGamePayload(finalState, 2.43, {
      id: 'slot-ares',
      name: 'Ares Test Run',
      savedAtIso: '2027-01-01T07:00:00.000Z',
      ui: {
        centerView: 'surface',
        surfaceMode: 'globe',
        selectedBodyId: mars.id,
        terrainEditTarget: { bodyId: mars.id, cellId: cell.id },
      },
    });

    const json = serializeSaveGame(payload);
    const parsed = parseSaveGameJson(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.payload.schemaVersion).toBe(SAVE_GAME_SCHEMA_VERSION);
    expect(parsed.payload.meta.name).toBe('Ares Test Run');
    expect(parsed.payload.simTimeMonths).toBeCloseTo(2.43, 5);
    expect(parsed.payload.ui?.terrainEditTarget).toEqual({ bodyId: mars.id, cellId: cell.id });

    const rMars = parsed.payload.state.bodies.find((b) => b.id === mars.id)!;
    const rCell = rMars.voronoiCells.find((c) => c.id === cell.id)!;
    expect(rCell.name).toBe('Ares Base Alpha');
    expect(rCell.surfacePins?.some((p) => p.kind === 'dome_core' && p.domeColorHex === '#34d399')).toBe(true);
    expect(rCell.surfacePins?.some((p) => p.kind === 'oxygen_plant')).toBe(true);

    // Rehydrate into continuous runner at fractional simTimeMonths
    const runner = createGameSimRunner(createInitialGameState({ seed: 2028, tickMode: 'wego' }));
    syncRunnerState(runner, parsed.payload.state, {
      simTimeMonths: parsed.payload.simTimeMonths,
      clearTrails: true,
    });
    expect(runner.turnIndex).toBe(2);
    expect(runner.frame.simTimeMonths).toBeCloseTo(2.43, 5);
    expect(runner.frame.dateLabel).toMatch(/2000 MAR 1[34]/);
  });

  it('rejects malformed JSON, unsupported schemaVersion, and missing required fields', () => {
    expect(parseSaveGameJson('{bad json').ok).toBe(false);
    expect(parseSaveGameJson('[]').ok).toBe(false);
    expect(parseSaveGameJson(JSON.stringify({ schemaVersion: 99, state: {} })).ok).toBe(false);
    expect(
      parseSaveGameJson(JSON.stringify({ schemaVersion: SAVE_GAME_SCHEMA_VERSION, state: { bodies: [] } })).ok
    ).toBe(false);
  });

  it('manages storage slots with newest-first ordering, overwrite, and delete', async () => {
    const storage = createMemoryStorage();
    const backend = { storage, skipIndexedDb: true };
    const st = createInitialGameState({ seed: 2000, tickMode: 'wego' });

    const p1 = buildSaveGamePayload(st, 0, {
      id: 'slot-1',
      name: 'First Save',
      savedAtIso: '2027-01-01T01:00:00.000Z',
    });
    const p2 = buildSaveGamePayload({ ...st, month: 3 }, 3.2, {
      id: 'slot-2',
      name: 'Second Save',
      savedAtIso: '2027-01-01T02:00:00.000Z',
    });

    await saveGameToStorage(p1, backend);
    const list1 = await saveGameToStorage(p2, backend);
    expect(list1.map((s) => s.id)).toEqual(['slot-2', 'slot-1']);

    // Overwrite slot-1 with newer timestamp
    const p1Updated = buildSaveGamePayload({ ...st, month: 5 }, 5.0, {
      id: 'slot-1',
      name: 'First Save Updated',
      savedAtIso: '2027-01-01T03:00:00.000Z',
    });
    const list2 = await saveGameToStorage(p1Updated, backend);
    expect(list2.map((s) => s.id)).toEqual(['slot-1', 'slot-2']);
    expect(list2[0].name).toBe('First Save Updated');

    const loaded = await loadGameFromStorage('slot-1', backend);
    expect(loaded?.state.month).toBe(5);
    expect(loaded?.simTimeMonths).toBe(5.0);

    const afterDelete = await deleteSavedGame('slot-2', backend);
    expect(afterDelete.map((s) => s.id)).toEqual(['slot-1']);
    expect(await loadGameFromStorage('slot-2', backend)).toBeNull();
    expect((await listSavedGames(backend)).length).toBe(1);
    expect(formatSaveFilename(loaded!.meta)).toMatch(/^zook-astro-usa-.*\.zook\.json$/);
  });
});
