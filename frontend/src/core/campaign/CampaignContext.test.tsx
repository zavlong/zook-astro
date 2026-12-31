import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import { createAppQueryClient } from '../api/queryClient';
import { galaxiesApi, type CampaignCheckpoint, type GalaxyRecord } from '../api/galaxiesApi';
import { stargenApi } from '../api/stargenApi';
import {
  CampaignProvider,
  campaignSyncToPillStatus,
  createDebouncedResumeSync,
  createSnapshotCollectorRegistry,
  galaxyToWorkspace,
  hasPendingCloudUpload,
  LOCAL_WORKSPACE_REF,
  mergeResumeState,
  DEFAULT_RESUME_STATE,
  PENDING_CLOUD_UPLOAD_KEY,
  readStoredWorkspace,
  setPendingCloudUpload,
  toCampaignSaveSummary,
  toCheckpointSummary,
  useCampaign,
  useOptionalCampaign,
  WORKSPACE_STORAGE_KEY,
  writeStoredWorkspace,
} from './index';
import { shellCommands, onShellCommand, type ShellCommand } from '../../components/shell/shellEvents';

function makeJsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
  };
}

function makeGalaxy(overrides: Partial<GalaxyRecord> = {}): GalaxyRecord {
  return {
    id: 'gal-1',
    ownerUserId: 'user-1',
    name: 'Orion Frontier',
    seed: 4289,
    mode: 'sectors',
    campaignStage: 'space',
    isMultiplayer: false,
    currentStardate: 2214,
    turnConfig: { mode: 'manual', intervalSeconds: 0, autoAdvanceAllReady: false },
    lastPlayedAt: '2026-12-31T01:00:00Z',
    config: {},
    quantizerMap: {},
    isPublic: false,
    visibility: 'private',
    inviteCode: 'ORION-1',
    maxPlayers: 16,
    ruleset: {},
    snapshotMeta: {},
    memberCount: 1,
    createdAt: '2026-12-30T00:00:00Z',
    updatedAt: '2026-12-31T01:00:00Z',
    ...overrides,
  };
}

describe('CampaignContext & Phase 1A helpers', () => {
  const originalLocalStorage = (globalThis as { localStorage?: Storage }).localStorage;
  const originalSessionStorage = (globalThis as { sessionStorage?: Storage }).sessionStorage;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers();
    Object.defineProperty(globalThis, 'localStorage', {
      value: makeMemoryStorage(),
      configurable: true,
    });
    Object.defineProperty(globalThis, 'sessionStorage', {
      value: makeMemoryStorage(),
      configurable: true,
    });
    setPendingCloudUpload(false);
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'sessionStorage', {
      value: originalSessionStorage,
      configurable: true,
    });
  });

  it('defaults to Local Sandbox and maps sync statuses cleanly', () => {
    expect(readStoredWorkspace()).toEqual(LOCAL_WORKSPACE_REF);
    expect(campaignSyncToPillStatus('local')).toBe('local');
    expect(campaignSyncToPillStatus('saving')).toBe('syncing');
    expect(campaignSyncToPillStatus('saved')).toBe('synced');
    expect(campaignSyncToPillStatus('error')).toBe('error');
    expect(campaignSyncToPillStatus('offline')).toBe('offline');
  });

  it('persists workspace changes in zk:workspace and maps GalaxyRecord/Checkpoint summaries', () => {
    const galaxy = makeGalaxy({ id: 'gal-99', name: 'Vela Reach', isMultiplayer: true, visibility: 'lobby' });
    const ws = galaxyToWorkspace(galaxy);
    writeStoredWorkspace(ws);

    expect(JSON.parse(localStorage.getItem(WORKSPACE_STORAGE_KEY) || '{}')).toEqual({
      id: 'gal-99',
      name: 'Vela Reach',
      kind: 'galaxy',
    });
    expect(readStoredWorkspace()).toEqual(ws);

    const summary = toCampaignSaveSummary(galaxy, 'user-1');
    expect(summary).toMatchObject({
      id: 'gal-99',
      name: 'Vela Reach',
      campaignStage: 'space',
      stardate: 2214,
      isMultiplayer: true,
      role: 'owner',
      inviteCode: 'ORION-1',
    });

    const cp: CampaignCheckpoint = {
      id: 'cp-1',
      galaxyId: 'gal-99',
      label: 'Before First Contact',
      stardate: 2214,
      snapshot: {},
      createdAt: '2026-12-31T02:00:00Z',
    };
    expect(toCheckpointSummary(cp)).toEqual({
      id: 'cp-1',
      label: 'Before First Contact',
      stardate: 2214,
      createdAt: '2026-12-31T02:00:00Z',
    });
  });

  it('coalesces rapid resume-state updates and discards stale patches when switching campaigns', async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const sync = createDebouncedResumeSync(send, 500);

    sync.queue('gal-1', { lastScale: 'galaxy', lastSectorCoord: '2525' });
    sync.queue('gal-1', { lastScale: 'sector', lastSystemKey: 'SYS-1' });
    sync.queue('gal-1', { lastSurfacePose: { lat: 12.5, lon: -42 } });
    sync.queue('gal-1', { lastSurfacePose: { yaw: 1.2 } });

    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('gal-1', {
      lastScale: 'sector',
      lastSectorCoord: '2525',
      lastSystemKey: 'SYS-1',
      lastSurfacePose: { lat: 12.5, lon: -42, yaw: 1.2 },
    });

    // Switching galaxies clears stale patches from the old galaxy
    sync.queue('gal-1', { lastSectorCoord: '9999' });
    sync.queue('gal-2', { lastScale: 'cell' });
    await vi.advanceTimersByTimeAsync(500);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith('gal-2', { lastScale: 'cell' });

    const merged = mergeResumeState(DEFAULT_RESUME_STATE, {
      lastScale: 'surface',
      lastPlanetKey: 'SYS-1_z0_p3',
      lastSurfacePose: { lat: 4, lon: 5 },
    });
    expect(merged.lastScale).toBe('surface');
    expect(merged.lastPlanetKey).toBe('SYS-1_z0_p3');
    expect(merged.lastSurfacePose).toEqual({ lat: 4, lon: 5 });
  });

  it('tracks pending Save-to-Cloud upload flag and collects Seed + Delta slices across modules', () => {
    expect(hasPendingCloudUpload()).toBe(false);
    setPendingCloudUpload(true);
    expect(hasPendingCloudUpload()).toBe(true);
    expect(sessionStorage.getItem(PENDING_CLOUD_UPLOAD_KEY)).toBe('1');
    setPendingCloudUpload(false);
    expect(hasPendingCloudUpload()).toBe(false);

    const registry = createSnapshotCollectorRegistry();
    const unregGalaxy = registry.register('galaxy', () => ({
      name: 'Andromeda Save',
      seed: 7777,
      mode: 'sectors',
      config: { seed: 7777, columns: 50, rows: 50 },
    }));
    registry.register('sector', () => ({
      sectorConfigs: [{ id: 'sec-1', coord: '2525', seed: 8888, customName: 'Core' }],
      empires: [{ name: 'Sol League', colorHex: '#e3a849', claimedSystemIds: ['SYS-1'] }],
    }));
    registry.register('stargen', () => ({
      systemOverrides: [{ systemKey: 'SYS-1', seed: 99, params: { sysMass: 1.1 } }],
    }));
    registry.register('celldesigner', () => ({
      molecules: [{ name: 'Adenine-X', role: 'nucleobase', atoms: [{ id: 1, element: 'C' }], bonds: [] }],
      loadouts: [{ name: 'Gen 2 (water)', solvent: 'water', config: {}, organelles: [] }],
    }));

    const payload = registry.collect();
    expect(payload.name).toBe('Andromeda Save');
    expect(payload.seed).toBe(7777);
    expect(payload.sectorConfigs).toHaveLength(1);
    expect(payload.empires).toHaveLength(1);
    expect(payload.systemOverrides).toHaveLength(1);
    expect(payload.molecules).toHaveLength(1);
    expect(payload.loadouts).toHaveLength(1);

    unregGalaxy();
    expect(registry.size()).toBe(3);
  });

  it('wires Phase 1A galaxiesApi endpoints (resume-state, checkpoints, promote-lobby, import-sandbox)', async () => {
    const galaxy = makeGalaxy();
    const cp: CampaignCheckpoint = {
      id: 'cp-1',
      galaxyId: galaxy.id,
      label: 'Alpha Save',
      stardate: 2214,
      snapshot: {},
      createdAt: '2026-12-31T01:00:00Z',
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(makeJsonResponse({ member: { galaxyId: galaxy.id, lastScale: 'sector' } }))
      .mockResolvedValueOnce(makeJsonResponse({ checkpoints: [cp] }))
      .mockResolvedValueOnce(makeJsonResponse({ checkpoint: cp }, 201))
      .mockResolvedValueOnce(makeJsonResponse({ galaxy, checkpoint: cp }))
      .mockResolvedValueOnce(makeJsonResponse({ ok: true }))
      .mockResolvedValueOnce(
        makeJsonResponse({ galaxy: { ...galaxy, isMultiplayer: true }, inviteCode: 'VELA-7K', promotedMode: 'keep_empire' })
      )
      .mockResolvedValueOnce(
        makeJsonResponse({
          galaxy,
          imported: { sectors: 1, deltas: 0, systemOverrides: 1, empires: 1, molecules: 1, loadouts: 0 },
        }, 201)
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const mem = await galaxiesApi.updateResumeState(galaxy.id, { lastScale: 'sector', lastSectorCoord: '2525' });
    expect(mem.lastScale).toBe('sector');

    expect(await galaxiesApi.listCheckpoints(galaxy.id)).toHaveLength(1);
    expect((await galaxiesApi.createCheckpoint(galaxy.id, { label: 'Alpha Save' })).id).toBe('cp-1');
    expect((await galaxiesApi.restoreCheckpoint(galaxy.id, 'cp-1')).checkpoint.id).toBe('cp-1');
    expect((await galaxiesApi.deleteCheckpoint(galaxy.id, 'cp-1')).ok).toBe(true);

    const promo = await galaxiesApi.promoteToLobby(galaxy.id, {
      mode: 'keep_empire',
      maxPlayers: 8,
      fogOfWar: true,
    });
    expect(promo.inviteCode).toBe('VELA-7K');
    expect(promo.promotedMode).toBe('keep_empire');

    const imported = await galaxiesApi.importSandbox({ name: 'Cloud Save', seed: 4289 });
    expect(imported.imported.sectors).toBe(1);

    expect(fetchMock.mock.calls.map(([u, i]) => [u, (i as RequestInit).method])).toEqual([
      ['/api/galaxies/gal-1/resume-state', 'PATCH'],
      ['/api/galaxies/gal-1/checkpoints', 'GET'],
      ['/api/galaxies/gal-1/checkpoints', 'POST'],
      ['/api/galaxies/gal-1/checkpoints/cp-1/restore', 'POST'],
      ['/api/galaxies/gal-1/checkpoints/cp-1', 'DELETE'],
      ['/api/galaxies/gal-1/promote-lobby', 'POST'],
      ['/api/galaxies/import-sandbox', 'POST'],
    ]);
  });

  it('passes galaxyId query scoping on stargenApi getSystem, saveSystemOverride PUT, and deleteSystemOverride', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(makeJsonResponse({ override: { id: 'o-1' }, baseSystem: {}, system: {} }))
      .mockResolvedValueOnce(makeJsonResponse({ system: { id: 'o-1', version: 2 } }))
      .mockResolvedValueOnce(makeJsonResponse({ ok: true }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await stargenApi.getSystem('SYS-1', 'gal-42');
    await stargenApi.saveSystemOverride({
      systemKey: 'SYS-1',
      seed: 12,
      galaxyId: 'gal-42',
      expectedVersion: 1,
    });
    await stargenApi.deleteSystemOverride('SYS-1', 2, 'gal-42');

    expect(fetchMock.mock.calls.map(([u, i]) => [u, (i as RequestInit).method])).toEqual([
      ['/api/stargen/systems/SYS-1?galaxyId=gal-42', 'GET'],
      ['/api/stargen/systems/SYS-1?galaxyId=gal-42', 'PUT'],
      ['/api/stargen/systems/SYS-1?expectedVersion=2&galaxyId=gal-42', 'DELETE'],
    ]);
  });

  it('renders CampaignProvider in Local Sandbox default and safely returns null from useOptionalCampaign outside provider', () => {
    function OutsideProbe() {
      const c = useOptionalCampaign();
      return React.createElement('span', null, c ? 'present' : 'absent');
    }
    expect(renderToStaticMarkup(React.createElement(OutsideProbe))).toBe('<span>absent</span>');

    function InsideProbe() {
      const c = useCampaign();
      return React.createElement(
        'span',
        null,
        `${c.isLocalSandbox}:${c.campaignStage}:${c.stardate}:${c.syncStatus}`
      );
    }
    const qc = createAppQueryClient();
    const html = renderToStaticMarkup(
      React.createElement(
        QueryClientProvider,
        { client: qc },
        React.createElement(CampaignProvider, null, React.createElement(InsideProbe))
      )
    );
    expect(html).toBe('<span>true:space:2200:local</span>');
  });

  it('dispatches open-campaign-manager, open-codex, and open-new-game shell commands', () => {
    const received: ShellCommand[] = [];
    const target = new EventTarget();
    const prevWindow = (globalThis as { window?: unknown }).window;
    Object.defineProperty(globalThis, 'window', { value: target, configurable: true });
    try {
      const unsub = onShellCommand((cmd) => received.push(cmd));
      shellCommands.openCampaignManager('checkpoints');
      shellCommands.openCodex('planets');
      shellCommands.openNewGame();
      unsub();
    } finally {
      Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true });
    }
    expect(received).toEqual([
      { type: 'open-campaign-manager', tab: 'checkpoints' },
      { type: 'open-codex', tab: 'planets' },
      { type: 'open-new-game' },
    ]);
  });

  it('calls POST /api/galaxies/{id}/invite/rotate via rotateInviteCode and returns the new code', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(makeJsonResponse({ galaxyId: 'gal-1', inviteCode: 'GAL-AABBCCDDEEFF0011' }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await galaxiesApi.rotateInviteCode('gal-1');
    expect(res).toEqual({ galaxyId: 'gal-1', inviteCode: 'GAL-AABBCCDDEEFF0011' });
    expect(fetchMock.mock.calls.map(([u, i]) => [u, (i as RequestInit).method])).toEqual([
      ['/api/galaxies/gal-1/invite/rotate', 'POST'],
    ]);
  });
});
