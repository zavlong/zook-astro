import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  empiresApi,
  type DiplomacyTreatyRecord,
  type EmpireEconomyResponse,
  type TurnAdvanceResponse,
  type TurnHistoryResponse,
  type TurnReadyResponse,
} from './empiresApi';
import {
  deriveIntelToggleState,
  findBilateralTreaty,
} from '../../components/sector/panels/DiplomacyIntelPanel';
import {
  toTreasurySnapshot,
  toTurnHistoryPoints,
} from '../../components/sector/useSectorEconomyTurns';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SAMPLE_ECONOMY: EmpireEconomyResponse = {
  empireId: 'emp-1',
  galaxyId: 'gal-1',
  stardate: 2212,
  treasury: {
    empireId: 'emp-1',
    galaxyId: 'gal-1',
    energy: 420.5,
    minerals: 310,
    food: 185,
    alloys: 92,
    consumerGoods: 118,
    research: 64,
    techLevel: 2.4,
    scoreTotal: 1450.7,
    lastTickStardate: 2212,
    updatedAt: '2026-12-31T02:00:00Z',
  },
  colonies: [],
  totalProduction: {
    energy: 45,
    minerals: 38,
    food: 22,
    alloys: 14,
    consumerGoods: 16,
    research: 12,
  },
  totalUpkeep: {
    energy: 15,
    minerals: 8,
    food: 10,
    alloys: 4,
    consumerGoods: 6,
    research: 0,
  },
  totalNet: {
    energy: 30,
    minerals: 30,
    food: 12,
    alloys: 10,
    consumerGoods: 10,
    research: 12,
  },
  totalGrossValue: 180,
  totalUpkeepValue: 55,
  totalNetValue: 125,
  balanceLabel: 'Surplus',
};

describe('Phase 1C empiresApi economy, turns & diplomacy intel', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('calls getEmpireEconomy, setTurnReady, advanceTurn, getTurnHistory with exact URLs & bodies', async () => {
    const readyResp: TurnReadyResponse = {
      galaxyId: 'gal-1',
      ready: true,
      readyCount: 2,
      totalPlayers: 2,
      autoAdvanced: true,
      stardate: 2213,
    };
    const advanceResp: TurnAdvanceResponse = {
      galaxyId: 'gal-1',
      stardate: 2214,
      triggerKind: 'manual',
      treasuries: [SAMPLE_ECONOMY.treasury],
      scores: [
        {
          empireId: 'emp-1',
          empireName: 'Terran Compact',
          systemCount: 5,
          colonyCount: 3,
          populationBillions: 12.4,
          netValue: 125,
          techLevel: 2.4,
          scoreTotal: 1450.7,
        },
      ],
      historyEntry: {
        id: 'h-1',
        galaxyId: 'gal-1',
        stardate: 2214,
        triggerKind: 'manual',
        scores: [],
        createdAt: '2026-12-31T02:05:00Z',
      },
    };
    const historyResp: TurnHistoryResponse = {
      galaxyId: 'gal-1',
      currentStardate: 2214,
      history: [advanceResp.historyEntry],
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(SAMPLE_ECONOMY))
      .mockResolvedValueOnce(jsonResponse(readyResp))
      .mockResolvedValueOnce(jsonResponse(advanceResp))
      .mockResolvedValueOnce(jsonResponse(advanceResp))
      .mockResolvedValueOnce(jsonResponse(historyResp))
      .mockResolvedValueOnce(jsonResponse(historyResp));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const econ = await empiresApi.getEmpireEconomy('gal/1', 'emp 1');
    expect(econ.stardate).toBe(2212);
    expect(econ.balanceLabel).toBe('Surplus');

    const ready = await empiresApi.setTurnReady('gal-1', true);
    expect(ready.autoAdvanced).toBe(true);
    expect(ready.stardate).toBe(2213);

    const advDefault = await empiresApi.advanceTurn('gal-1');
    expect(advDefault.stardate).toBe(2214);

    const advScheduled = await empiresApi.advanceTurn('gal-1', 'scheduled');
    expect(advScheduled.triggerKind).toBe('manual');

    const histAll = await empiresApi.getTurnHistory('gal-1');
    expect(histAll.currentStardate).toBe(2214);

    const histLimited = await empiresApi.getTurnHistory('gal-1', 25);
    expect(histLimited.history).toHaveLength(1);

    const calls = fetchMock.mock.calls.map(([url, init]) => ({
      url,
      method: (init as RequestInit).method,
      body: (init as RequestInit).body ? JSON.parse(String((init as RequestInit).body)) : undefined,
    }));

    expect(calls).toEqual([
      { url: '/api/galaxies/gal%2F1/empires/emp%201/economy', method: 'GET', body: undefined },
      { url: '/api/galaxies/gal-1/turns/ready', method: 'POST', body: { ready: true } },
      { url: '/api/galaxies/gal-1/turns/advance', method: 'POST', body: {} },
      {
        url: '/api/galaxies/gal-1/turns/advance',
        method: 'POST',
        body: { triggerKind: 'scheduled' },
      },
      { url: '/api/galaxies/gal-1/turns/history', method: 'GET', body: undefined },
      { url: '/api/galaxies/gal-1/turns/history?limit=25', method: 'GET', body: undefined },
    ]);
  });

  it('sends shareStarCharts & shareSensors payloads on propose, respond, and updateDiplomacyIntel', async () => {
    const treaty: DiplomacyTreatyRecord = {
      id: 'tr-1',
      galaxyId: 'gal-1',
      empireAId: 'emp-1',
      empireBId: 'emp-2',
      status: 'federation',
      proposalStatus: 'active',
      shareStarCharts: true,
      shareSensors: true,
      updatedAt: '2026-12-31T02:10:00Z',
    };

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ treaty }))
      .mockResolvedValueOnce(jsonResponse({ treaty }))
      .mockResolvedValueOnce(jsonResponse({ treaty }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const proposed = await empiresApi.proposeDiplomacy('gal-1', {
      fromEmpireId: 'emp-1',
      toEmpireId: 'emp-2',
      status: 'nap',
      shareStarCharts: true,
      shareSensors: false,
    });
    expect(proposed.shareStarCharts).toBe(true);

    const responded = await empiresApi.respondDiplomacy('gal-1', {
      responderEmpireId: 'emp-2',
      otherEmpireId: 'emp-1',
      accept: true,
      shareStarCharts: true,
      shareSensors: true,
    });
    expect(responded.shareSensors).toBe(true);

    const patched = await empiresApi.updateDiplomacyIntel('gal-1', {
      fromEmpireId: 'emp-1',
      toEmpireId: 'emp-2',
      shareStarCharts: false,
      shareSensors: true,
    });
    expect(patched.id).toBe('tr-1');

    const calls = fetchMock.mock.calls.map(([url, init]) => ({
      url,
      method: (init as RequestInit).method,
      body: JSON.parse(String((init as RequestInit).body)),
    }));

    expect(calls).toEqual([
      {
        url: '/api/galaxies/gal-1/diplomacy/propose',
        method: 'POST',
        body: {
          fromEmpireId: 'emp-1',
          toEmpireId: 'emp-2',
          status: 'nap',
          shareStarCharts: true,
          shareSensors: false,
        },
      },
      {
        url: '/api/galaxies/gal-1/diplomacy/respond',
        method: 'POST',
        body: {
          responderEmpireId: 'emp-2',
          otherEmpireId: 'emp-1',
          accept: true,
          shareStarCharts: true,
          shareSensors: true,
        },
      },
      {
        url: '/api/galaxies/gal-1/diplomacy/intel',
        method: 'PATCH',
        body: {
          fromEmpireId: 'emp-1',
          toEmpireId: 'emp-2',
          shareStarCharts: false,
          shareSensors: true,
        },
      },
    ]);
  });

  it('propagates API errors cleanly', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      jsonResponse({ error: { code: 'conflict', message: 'cannot enable intel sharing while at war' } }, 409)
    ) as unknown as typeof fetch;

    await expect(
      empiresApi.updateDiplomacyIntel('gal-1', {
        fromEmpireId: 'emp-1',
        toEmpireId: 'emp-2',
        shareSensors: true,
      })
    ).rejects.toThrow('cannot enable intel sharing while at war');
  });

  it('maps economy snapshots, turn history points, and diplomacy intel lock states accurately', () => {
    const snap = toTreasurySnapshot(SAMPLE_ECONOMY);
    expect(snap.energy).toEqual({ stockpile: 420.5, production: 45, upkeep: 15, net: 30 });
    expect(snap.research).toEqual({ stockpile: 64, production: 12, upkeep: 0, net: 12 });

    const points = toTurnHistoryPoints(
      [
        {
          id: 'h-2',
          galaxyId: 'gal-1',
          stardate: 2210,
          triggerKind: 'all_ready',
          createdAt: '2026-12-31T01:00:00Z',
          scores: [
            {
              empireId: 'emp-2',
              empireName: 'Vega League',
              systemCount: 6,
              colonyCount: 4,
              populationBillions: 15,
              netValue: 180,
              techLevel: 2.8,
              scoreTotal: 2100.4,
            },
            {
              empireId: 'emp-1',
              empireName: 'Terran Compact',
              systemCount: 5,
              colonyCount: 3,
              populationBillions: 12,
              netValue: 125,
              techLevel: 2.4,
              scoreTotal: 1450.7,
            },
          ],
        },
      ],
      'emp-1'
    );
    expect(points).toEqual([{ stardate: 2210, score: 1451, triggerKind: 'all_ready', rank: 2 }]);

    const fedTreaty: DiplomacyTreatyRecord = {
      id: 't-fed',
      galaxyId: 'gal-1',
      empireAId: 'emp-1',
      empireBId: 'emp-2',
      status: 'federation',
      proposalStatus: 'active',
      shareStarCharts: true,
      shareSensors: false,
      updatedAt: '',
    };
    const warTreaty: DiplomacyTreatyRecord = {
      ...fedTreaty,
      id: 't-war',
      status: 'war',
      shareStarCharts: true,
      shareSensors: true,
    };

    expect(findBilateralTreaty([fedTreaty], 'emp-2', 'emp-1')?.id).toBe('t-fed');

    const fedState = deriveIntelToggleState(fedTreaty);
    expect(fedState.isFederation).toBe(true);
    expect(fedState.shareSensors).toBe(true);
    expect(fedState.sensorsLockedOn).toBe(true);
    expect(fedState.sensorsDisabled).toBe(true);
    expect(fedState.chartsDisabled).toBe(false);

    const warState = deriveIntelToggleState(warTreaty);
    expect(warState.isWar).toBe(true);
    expect(warState.shareStarCharts).toBe(false);
    expect(warState.shareSensors).toBe(false);
    expect(warState.chartsDisabled).toBe(true);
    expect(warState.sensorsDisabled).toBe(true);
  });
});
