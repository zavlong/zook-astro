import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './client';
import { progressionApi } from './progressionApi';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('progressionApi', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('fetches explorer profile, achievements, and unlocks', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        profile: {
          userId: 'u-1',
          xpTotal: 620,
          explorerRank: 3,
          rankTitle: 'Surveyor',
          nextRankXp: 1000,
          currentRankFloorXp: 450,
          stats: {
            sectorsExplored: 2,
            systemsScanned: 5,
            planetsSurveyed: 3,
            biomesLogged: 1,
            landmarksDiscovered: 1,
            speciesCatalogued: 2,
            featuresProspected: 1,
            cellDesignsCodexed: 0,
            moleculesCodexed: 1,
            firstDiscoveries: 2,
          },
          updatedAt: '2026-12-31T00:00:00Z',
        },
        achievements: [
          {
            id: 'a-1',
            userId: 'u-1',
            achievementKey: 'first_scan',
            title: 'First Telemetry',
            unlockedAt: '2026-12-31T00:00:00Z',
          },
        ],
        unlocks: [
          {
            id: 'ul-1',
            unlockType: 'solvent',
            unlockKey: 'ammonia',
            unlockedAt: '2026-12-31T00:00:00Z',
          },
        ],
      })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await progressionApi.getProfile();
    expect(res.profile.rankTitle).toBe('Surveyor');
    expect(res.achievements).toHaveLength(1);
    expect(res.unlocks).toHaveLength(1);

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/api/progression/profile');
    expect(init.method).toBe('GET');
  });

  it('lists codex entries with filter query params and handles defaults', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          entries: [
            {
              id: 'c-1',
              ownerUserId: 'u-1',
              entryType: 'planet',
              entryKey: 'planet:42',
              title: 'Vespera',
              rarity: 'exotic',
              isFirstDiscoverer: true,
              summary: { solvent: 'ammonia', surfaceTempK: 195 },
              isPublic: true,
              discoveredAt: '2026-12-31T00:00:00Z',
            },
          ],
          total: 1,
        })
      )
      .mockResolvedValueOnce(jsonResponse({}));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const filtered = await progressionApi.listCodex({
      entryType: 'planet',
      rarity: 'exotic',
      q: 'Vesp',
      scope: 'mine',
    });
    expect(filtered.total).toBe(1);
    expect(filtered.entries[0].title).toBe('Vespera');
    expect(String(fetchMock.mock.calls[0][0])).toContain(
      'entryType=planet&rarity=exotic&q=Vesp&scope=mine'
    );

    const empty = await progressionApi.listCodex();
    expect(empty).toEqual({ entries: [], total: 0 });
  });

  it('fetches leaderboard entries with limit and never drops payload fields', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        leaderboard: [
          {
            userId: 'u-9',
            displayName: 'Astra',
            explorerRank: 7,
            rankTitle: 'Galactic Cartographer',
            xpTotal: 7100,
            firstDiscoveries: 19,
          },
        ],
      })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const rows = await progressionApi.getLeaderboard(25);
    expect(rows).toHaveLength(1);
    expect(rows[0].displayName).toBe('Astra');
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/progression/leaderboard?limit=25');
  });

  it('posts body scans with prospected features and encodes galaxyId', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({
        scan: {
          id: 's-1',
          galaxyId: 'gal/1',
          userId: 'u-1',
          scopeType: 'landmark',
          scopeKey: 'planet:42:volcano',
          surveyTier: 'prospected',
          prospectedFeatures: [
            { featureType: 'volcano', lat: 12.5, lon: -45.2, bonusTarget: 'energy', bonusPct: 18 },
          ],
          updatedAt: '2026-12-31T00:00:00Z',
        },
        isFirstDiscoverer: true,
        xpAwarded: 188,
        profile: {
          userId: 'u-1',
          xpTotal: 188,
          explorerRank: 2,
          rankTitle: 'Scout',
          nextRankXp: 450,
          currentRankFloorXp: 150,
          stats: {
            sectorsExplored: 0,
            systemsScanned: 0,
            planetsSurveyed: 0,
            biomesLogged: 0,
            landmarksDiscovered: 1,
            speciesCatalogued: 0,
            featuresProspected: 1,
            cellDesignsCodexed: 0,
            moleculesCodexed: 0,
            firstDiscoveries: 1,
          },
          updatedAt: '2026-12-31T00:00:00Z',
        },
        newAchievements: [],
        newUnlocks: [],
      })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await progressionApi.scanBody('gal/1', {
      scopeType: 'landmark',
      scopeKey: 'planet:42:volcano',
      prospectedFeature: {
        featureType: 'volcano',
        lat: 12.5,
        lon: -45.2,
        bonusTarget: 'energy',
        bonusPct: 18,
      },
    });
    expect(res.isFirstDiscoverer).toBe(true);
    expect(res.xpAwarded).toBe(188);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/galaxies/gal%2F1/scan');
    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.prospectedFeature.featureType).toBe('volcano');
  });

  it('fetches galaxy exploration progress and surfaces ApiError on 401/403', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          galaxyId: 'g-7',
          fogOfWar: true,
          progress: [],
          firstDiscoveries: [
            {
              galaxyId: 'g-7',
              scopeType: 'system',
              scopeKey: '0405-A',
              userId: 'u-1',
              displayName: 'Astra',
              discoveredAt: '2026-12-31T00:00:00Z',
            },
          ],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse(
          { error: { code: 'unauthorized', message: 'authentication required' } },
          401
        )
      )
      .mockResolvedValueOnce(
        jsonResponse({ error: { code: 'forbidden', message: 'not a galaxy member' } }, 403)
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const exp = await progressionApi.getExploration('g-7');
    expect(exp.fogOfWar).toBe(true);
    expect(exp.firstDiscoveries).toHaveLength(1);

    await expect(progressionApi.getProfile()).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'unauthorized',
    });

    try {
      await progressionApi.getExploration('g-secret');
      expect.unreachable('should throw');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).isForbidden).toBe(true);
    }
  });
});
