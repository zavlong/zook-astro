import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appQueryClient } from './queryClient';
import { stargenApi } from './stargenApi';
import { surfaceApi } from './surfaceApi';
import { galaxiesApi } from './galaxiesApi';
import { sectorsApi } from './sectorsApi';
import type { RealisticPlanetBody } from '../data/starSystemData';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SAMPLE_PLANET = {
  id: 'p-1',
  name: 'Terra Nova',
  planetClass: 'Terrestrial',
  a: 1.0,
  e: 0.01,
  massEarth: 1.0,
  radiusEarth: 1.0,
  gravityG: 1.0,
  densityGcm3: 5.51,
  T_eq: 255,
  surfaceTempK: 288,
  pressureBar: 1.0,
  rockFrac: 0.7,
  iceFrac: 0.05,
  gasFrac: 0,
  moons: [],
} as unknown as RealisticPlanetBody;

describe('Phase 3 Go API clients wiring', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    appQueryClient.clear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('wires stargenApi generation, presets, overrides CRUD, kepler, and black-hole endpoints', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ seedUsed: 42, hierarchy: { stars: [] }, zones: [] }))
      .mockResolvedValueOnce(jsonResponse({ presets: [{ key: 'sol', label: 'Sol' }], presetsMap: {} }))
      .mockResolvedValueOnce(jsonResponse({ systems: [{ id: 'o-1', systemKey: '0101-A' }], count: 1 }))
      .mockResolvedValueOnce(jsonResponse({ override: { id: 'o-1' }, baseSystem: {}, system: {} }))
      .mockResolvedValueOnce(jsonResponse({ system: { id: 'o-1', version: 1 } }))
      .mockResolvedValueOnce(jsonResponse({ system: { id: 'o-1', version: 2 } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse({ layout: { nodes: [] } }))
      .mockResolvedValueOnce(jsonResponse({ dilation: { factor: 1.2 }, formattedFactor: '1.20x' }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const sys = await stargenApi.generateSystem({
      id: 'sys-1',
      seed: 42,
      sysMass: 1,
      age: 4.5,
      feh: 0,
      forcedMult: 'auto',
    });
    expect(sys.seedUsed).toBe(42);
    expect(sys.hierarchy.stars).toEqual([]);

    const presets = await stargenApi.getPresets();
    expect(presets.presets).toHaveLength(1);

    const listed = await stargenApi.listSystems('gal-1', false);
    expect(listed).toHaveLength(1);

    const resolved = await stargenApi.getSystem('0101/A');
    expect(resolved.override.id).toBe('o-1');

    const created = await stargenApi.saveSystemOverride({ systemKey: '0101-A', seed: 42 });
    expect(created.version).toBe(1);

    const updated = await stargenApi.saveSystemOverride({
      systemKey: '0101/A',
      seed: 42,
      expectedVersion: 1,
    });
    expect(updated.version).toBe(2);

    const deleted = await stargenApi.deleteSystemOverride('0101/A', 2);
    expect(deleted.ok).toBe(true);

    const kepler = await stargenApi.evalKepler({ timeYr: 0.5 });
    expect(kepler.layout).toBeDefined();

    const bh = await stargenApi.evalBlackHole({
      distScene: 12,
      visualRadius: 3,
      isSMBH: false,
      bhLabel: 'Cygnus',
    });
    expect(bh.formattedFactor).toBe('1.20x');

    const calls = fetchMock.mock.calls.map(([url, init]) => [url, (init as RequestInit).method]);
    expect(calls).toEqual([
      ['/api/stargen/generate', 'POST'],
      ['/api/stargen/presets', 'GET'],
      ['/api/stargen/systems?galaxyId=gal-1&includePublic=false', 'GET'],
      ['/api/stargen/systems/0101%2FA', 'GET'],
      ['/api/stargen/systems', 'POST'],
      ['/api/stargen/systems/0101%2FA', 'PUT'],
      ['/api/stargen/systems/0101%2FA?expectedVersion=2', 'DELETE'],
      ['/api/stargen/kepler', 'POST'],
      ['/api/stargen/black-hole', 'POST'],
    ]);
  });

  it('wires surfaceApi model, sample, xenobiology, and bookmarks/colonies/discoveries CRUD', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ telemetry: { seed: 7 }, gridSummaries: {}, biomes: [] }))
      .mockResolvedValueOnce(jsonResponse({ seed: 7, samples: [{ lat: 0, lon: 0 }] }))
      .mockResolvedValueOnce(jsonResponse({ flora: { speciesList: [] }, fungi: { speciesList: [] } }))
      .mockResolvedValueOnce(jsonResponse({ bookmarks: [{ id: 'bm-1' }] }))
      .mockResolvedValueOnce(jsonResponse({ bookmark: { id: 'bm-1', label: 'Peak' } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse({ colonies: [{ id: 'col-1' }] }))
      .mockResolvedValueOnce(jsonResponse({ colony: { id: 'col-1', cityName: 'Ares' } }))
      .mockResolvedValueOnce(jsonResponse({ colony: { id: 'col-1', cityName: 'New Ares' } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse({ discoveries: [{ id: 'disc-1' }] }))
      .mockResolvedValueOnce(jsonResponse({ discovery: { id: 'disc-1' } }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const model = await surfaceApi.fetchSurfaceModelCached({ planet: SAMPLE_PLANET });
    expect(model.telemetry.seed).toBe(7);

    const sampled = await surfaceApi.sampleSurfacePoints({ planet: SAMPLE_PLANET, lat: 0, lon: 0 });
    expect(sampled.samples).toHaveLength(1);

    const xeno = await surfaceApi.fetchXenobiologyCached({ seed: 7, hasBiosphere: true });
    expect(xeno.flora.speciesList).toEqual([]);

    expect(await surfaceApi.listBookmarks({ galaxyId: 'g1' })).toHaveLength(1);
    expect(
      (
        await surfaceApi.createBookmark({
          galaxyId: 'g1',
          planetKey: 'p1',
          lat: 1,
          lon: 2,
          label: 'Peak',
        })
      ).label
    ).toBe('Peak');
    expect((await surfaceApi.deleteBookmark('bm-1')).ok).toBe(true);

    expect(await surfaceApi.listColonies({ galaxyId: 'g1' })).toHaveLength(1);
    expect(
      (
        await surfaceApi.createColony({
          galaxyId: 'g1',
          planetKey: 'p1',
          cityName: 'Ares',
          designation: 'Outpost',
          coords: {},
          metrics: {},
        })
      ).cityName
    ).toBe('Ares');
    expect(
      (
        await surfaceApi.updateColony('col-1', {
          galaxyId: 'g1',
          planetKey: 'p1',
          cityName: 'New Ares',
          designation: 'City',
          coords: {},
          metrics: {},
        })
      ).cityName
    ).toBe('New Ares');
    expect((await surfaceApi.deleteColony('col-1')).ok).toBe(true);

    expect(await surfaceApi.listDiscoveries({ kingdom: 'Flora' })).toHaveLength(1);
    expect(
      (
        await surfaceApi.createDiscovery({
          galaxyId: 'g1',
          planetKey: 'p1',
          speciesKey: 'sp-1',
          kingdom: 'Flora',
          binomialName: 'Sylva nova',
          commonName: 'New Tree',
          species: {},
        })
      ).id
    ).toBe('disc-1');
    expect((await surfaceApi.deleteDiscovery('disc-1')).ok).toBe(true);

    expect(fetchMock.mock.calls.map(([u, i]) => [u, (i as RequestInit).method])).toEqual([
      ['/api/surface/model', 'POST'],
      ['/api/surface/sample', 'POST'],
      ['/api/surface/xenobiology', 'POST'],
      ['/api/surface/bookmarks?galaxyId=g1', 'GET'],
      ['/api/surface/bookmarks', 'POST'],
      ['/api/surface/bookmarks/bm-1', 'DELETE'],
      ['/api/surface/colonies?galaxyId=g1', 'GET'],
      ['/api/surface/colonies', 'POST'],
      ['/api/surface/colonies/col-1', 'PUT'],
      ['/api/surface/colonies/col-1', 'DELETE'],
      ['/api/surface/discoveries?kingdom=Flora', 'GET'],
      ['/api/surface/discoveries', 'POST'],
      ['/api/surface/discoveries/disc-1', 'DELETE'],
    ]);
  });

  it('wires galaxiesApi and sectorsApi procedural generation endpoints and caches deterministic calls', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ seed: 11, sectors: [] }))
      .mockResolvedValueOnce(jsonResponse({ gridData: { systems: [] }, sceneSummary: {} }))
      .mockResolvedValueOnce(jsonResponse({ systems: [], hyperlanes: [] }))
      .mockResolvedValueOnce(jsonResponse({ config: {}, stars: [] }))
      .mockResolvedValueOnce(jsonResponse({ empires: [{ id: 'emp-1' }] }))
      .mockResolvedValueOnce(jsonResponse({ greenhouseK: 33 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const gal = await galaxiesApi.fetchGalaxyCached({ seed: 11 });
    const galCached = await galaxiesApi.fetchGalaxyCached({ seed: 11 });
    expect(gal.sectors).toEqual([]);
    expect(galCached.sectors).toEqual([]);

    const compact = await galaxiesApi.generateCompactGalaxy({ config: { seed: 11 } });
    expect(compact.gridData.systems).toEqual([]);

    const sec = await sectorsApi.fetchSectorCached({ seed: 22 });
    expect(sec.systems).toEqual([]);

    const sec3d = await sectorsApi.generateSector3D({ seed: 22 });
    expect(sec3d.stars).toEqual([]);

    const emps = await sectorsApi.generateEmpires({ systems: [], sectorSeed: 22 });
    expect(emps).toHaveLength(1);

    const recomp = await sectorsApi.recomputeSystem({
      mode: 'greenhouse',
      pressureBar: 1,
      gases: { N2: 78, O2: 21 },
      teq: 255,
      grav: 1,
    });
    expect(recomp.greenhouseK).toBe(33);

    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(fetchMock.mock.calls.map(([u]) => u)).toEqual([
      '/api/galaxies/generate',
      '/api/galaxies/generate-compact',
      '/api/sectors/generate',
      '/api/sectors/generate-3d',
      '/api/sectors/generate-empires',
      '/api/sectors/recompute-system',
    ]);
  });
});
