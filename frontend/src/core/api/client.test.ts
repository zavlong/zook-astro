import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  apiClient,
  ApiError,
  buildApiUrl,
  isConflictError,
  isUnauthorizedError,
  onApiUnauthorized,
} from './client';
import {
  loadSavedMolecules,
  persistSavedMolecules,
  createStarterLibrary,
} from '../celldesigner/customMolecule';
import {
  loadEmpiresForSector,
  saveEmpiresForSector,
  exportEmpiresToJSON,
} from '../generation/empireGen';
import { universeCache } from '../storage/universeCache';

describe('API client & strangler cutover verification', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('builds /api URLs with clean query parameter serialization', () => {
    expect(buildApiUrl('/galaxies')).toBe('/api/galaxies');
    expect(buildApiUrl('/api/sectors', { galaxyId: 'g1', empty: '', skip: undefined })).toBe(
      '/api/sectors?galaxyId=g1'
    );
  });

  it('sends credentials: include on all requests and parses JSON responses', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ galaxies: [{ id: 'g-1', name: 'Milky Way' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const data = await apiClient.get<{ galaxies: Array<{ id: string; name: string }> }>(
      '/galaxies'
    );
    expect(data.galaxies).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/galaxies');
    expect(init.credentials).toBe('include');
  });

  it('parses 409 Conflict responses with optimistic version details (sectors & empires)', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'version_conflict',
            message: 'sectors: optimistic version conflict (expected 1, current 2)',
          },
          expectedVersion: 1,
          currentVersion: 2,
          currentDelta: { id: 'd-1', version: 2 },
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } }
      )
    ) as unknown as typeof fetch;

    let caught: unknown;
    try {
      await apiClient.post('/sectors/sec-1/deltas', { expectedVersion: 1 });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ApiError);
    expect(isConflictError(caught)).toBe(true);
    const apiErr = caught as ApiError;
    expect(apiErr.status).toBe(409);
    expect(apiErr.code).toBe('version_conflict');
    expect(apiErr.details.expectedVersion).toBe(1);
    expect(apiErr.details.currentVersion).toBe(2);
    expect(apiErr.details.currentDelta).toEqual({ id: 'd-1', version: 2 });
  });

  it('parses 409 claim_conflict with currentOwner metadata', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'claim_conflict',
            message: 'system already claimed',
          },
          currentOwner: {
            resourceType: 'system',
            resourceId: 'sys-99',
            currentEmpireId: 'emp-2',
            currentEmpireName: 'Terran Directorate',
          },
        }),
        { status: 409, headers: { 'Content-Type': 'application/json' } }
      )
    ) as unknown as typeof fetch;

    await expect(apiClient.post('/empires/emp-1/systems/claim', {})).rejects.toMatchObject({
      status: 409,
      code: 'claim_conflict',
      details: {
        currentOwner: {
          currentEmpireId: 'emp-2',
          currentEmpireName: 'Terran Directorate',
        },
      },
    });
  });

  it('handles 401 unauthorized callbacks and respects ignoreUnauthorized', async () => {
    const listener = vi.fn();
    const unsub = onApiUnauthorized(listener);

    globalThis.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({ error: { code: 'unauthorized', message: 'authentication required' } }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        )
      )
    ) as unknown as typeof fetch;

    await expect(
      apiClient.get('/auth/me', { ignoreUnauthorized: true })
    ).rejects.toSatisfy((e) => isUnauthorizedError(e));
    expect(listener).not.toHaveBeenCalled();

    await expect(apiClient.get('/galaxies')).rejects.toSatisfy((e) => isUnauthorizedError(e));
    expect(listener).toHaveBeenCalledTimes(1);

    unsub();
  });

  it('handles 204 No Content cleanly', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 })) as unknown as typeof fetch;
    const res = await apiClient.delete('/galaxies/123');
    expect(res).toBeUndefined();
  });

  it('keeps in-memory session state working for molecules, empires, and universeCache without browser storage', () => {
    const starter = createStarterLibrary();
    persistSavedMolecules(starter.slice(0, 2));
    expect(loadSavedMolecules()).toHaveLength(2);

    saveEmpiresForSector(4242, [], null, 50, 50, true);
    const loadedEmpires = loadEmpiresForSector(4242, 50, 50);
    expect(loadedEmpires.empires).toEqual([]);
    expect(loadedEmpires.hasAutoSeeded).toBe(true);
    expect(JSON.parse(exportEmpiresToJSON()).version).toBe(1);

    universeCache.setSectorNameForSeed(4242, '2525', 'Core Sector');
    expect(universeCache.getSectorNamesForSeed(4242)['2525']).toBe('Core Sector');
  });
});
