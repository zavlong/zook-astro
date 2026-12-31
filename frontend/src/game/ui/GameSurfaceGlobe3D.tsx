/**
 * Zook Astro: Early Space Age — 3D Planetary Surface Globe
 *
 * Renders Zook Astro's EXACT WebGPU/WebGL2 `SurfaceGlobe3D` shader & tile atlas
 * with:
 * - Pixel-exact spherical Voronoi colony overlay texture
 * - Real 3D rotating city markers & spaceports mapped from `body.voronoiCells`
 * - Click-to-select Voronoi tile directly on the 3D globe
 * - Compact floating Aerostat (~1-bar cloud deck) & Orbital Zone tray below
 */

import { useEffect, useMemo, useState } from 'react';
import { Cloud, Grid3X3, Lock, Orbit, Pause, Play } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { cx } from '../../core/utils/cx';
import {
  buildPlanetParamsForBody,
  derivePlanetVisualPalette,
  type ColonyCitySite,
} from '../../core/rendering/webgpu/planetGen';
import {
  SURFACE_DISPLAY_LAYERS,
  SURFACE_OVERLAY_FLAGS,
  type SurfaceDisplayLayer,
} from '../../components/stargen/surface/data/surfaceDisplayState';
import {
  SurfaceGlobe3D,
  type SurfaceGlobeLightingPreset,
} from '../../components/stargen/surface/rendering/SurfaceGlobe3D';
import type { RealisticPlanetBody } from '../../core/data/starSystemData';
import { AEROSTAT_MODULES, DISTRICTS, ORBITAL_MODULES } from '../sim/catalog';
import { evaluateBodyAccess } from '../sim/habitabilityRules';
import type { GameState, WorldBody } from '../sim/types';
import { findVoronoiCellAtLatLon } from '../sim/voronoiGen';
import { buildVoronoiSphereTexture } from './voronoiSphereTexture';

export interface GameSurfaceGlobe3DProps {
  state: GameState;
  body: WorldBody;
  selectedCellId: string | null;
  selectedAerostatSlot: number | null;
  selectedOrbitalSlot: number | null;
  onSelectCell: (cellId: string) => void;
  onSelectAerostatSlot: (slotIndex: number) => void;
  onSelectOrbitalSlot: (slotIndex: number) => void;
}

export function GameSurfaceGlobe3D({
  state,
  body,
  selectedCellId,
  selectedAerostatSlot,
  selectedOrbitalSlot,
  onSelectCell,
  onSelectAerostatSlot,
  onSelectOrbitalSlot,
}: GameSurfaceGlobe3DProps) {
  const [displayLayer, setDisplayLayer] = useState<SurfaceDisplayLayer>(0);
  const [lightingPreset, setLightingPreset] = useState<SurfaceGlobeLightingPreset>('dayside');
  const [autoSpin, setAutoSpin] = useState(true);
  const [showVoronoi, setShowVoronoi] = useState(true);

  const player = useMemo(() => state.factions.find((f) => f.isPlayer)!, [state.factions]);
  const factionById = useMemo(
    () => Object.fromEntries(state.factions.map((f) => [f.id, f])),
    [state.factions]
  );

  const access = useMemo(
    () =>
      evaluateBodyAccess(
        body,
        state.homeworldTempK,
        state.homeworldPressureBar,
        player.unlockedTechs
      ),
    [body, state.homeworldTempK, state.homeworldPressureBar, player.unlockedTechs]
  );

  // Resolve exact Zook Astro source planet/moon/zone/stars
  const source = useMemo(() => {
    const zone = state.starSystem.zones[body.sourceZoneIdx] ?? state.starSystem.zones[0];
    const rawBody = zone?.bodies[body.sourceBodyIdx];
    const planet = (rawBody && rawBody.kind === 'planet'
      ? rawBody
      : zone?.bodies.find((b): b is RealisticPlanetBody => b.kind === 'planet'))!;
    const moon =
      body.sourceMoonIdx !== undefined ? planet?.moons[body.sourceMoonIdx] ?? null : null;
    const stars = state.starSystem.hierarchy.stars;
    return { planet, moon, zone, stars };
  }, [state.starSystem, body.sourceZoneIdx, body.sourceBodyIdx, body.sourceMoonIdx]);

  const planetParams = useMemo(
    () => buildPlanetParamsForBody(source.planet, source.moon, source.zone, source.stars),
    [source]
  );
  const visualPalette = useMemo(
    () => derivePlanetVisualPalette(source.planet, source.moon, source.zone, source.stars),
    [source]
  );

  // Map Voronoi cells onto Zook Astro's exact 3D `ColonyCitySite[]` markers & city lights
  const citySites = useMemo<ColonyCitySite[]>(() => {
    if (body.isGasOrIceGiant || body.voronoiCells.length === 0) return [];
    const activeCells = body.voronoiCells.filter(
      (c) => c.ownerFactionId || c.district || c.construction || c.id === selectedCellId
    );
    const list = activeCells.length > 0 ? activeCells : body.voronoiCells.slice(0, 6);
    return list.map((c) => {
      const districtTag = c.district
        ? DISTRICTS[c.district].shortLabel
        : c.construction
          ? `${DISTRICTS[c.construction.item].shortLabel}…`
          : '';
      return {
        dir: c.dir,
        lat: c.lat,
        lon: c.lon,
        coreRadius: c.district ? 0.032 : 0.018,
        suburbRadius: c.district ? 0.062 : 0.032,
        radiusRad: c.district ? 0.062 : 0.032,
        seed: c.siteIndex + planetParams.planetSeed,
        isDomed: !body.isHomeworld || body.pressureBar < 0.25,
        hasSpaceport: c.district === 'spaceport',
        spaceportPos: c.dir,
        name: districtTag ? `${c.name} [${districtTag}]` : c.name,
        population: c.district ? 65_000_000 : 1_500_000,
      };
    });
  }, [body, selectedCellId, planetParams.planetSeed]);

  // Dominant owner color for planetary city lights
  const primaryOwnerColor = useMemo(() => {
    const firstOwned = body.voronoiCells.find((c) => c.ownerFactionId);
    if (firstOwned?.ownerFactionId) {
      return factionById[firstOwned.ownerFactionId]?.colorHex ?? player.colorHex;
    }
    return player.colorHex;
  }, [body.voronoiCells, factionById, player.colorHex]);

  const hasOwnedColony = useMemo(
    () => body.voronoiCells.some((c) => Boolean(c.ownerFactionId || c.district)),
    [body.voronoiCells]
  );

  // Build spherical Voronoi overlay texture
  const voronoiTexture = useMemo(() => {
    if (!showVoronoi) return null;
    return buildVoronoiSphereTexture(body, state.factions, selectedCellId, state.pendingOrders);
  }, [showVoronoi, body, state.factions, selectedCellId, state.pendingOrders]);

  useEffect(() => {
    return () => {
      voronoiTexture?.dispose();
    };
  }, [voronoiTexture]);

  const selectedCell =
    body.voronoiCells.find((c) => c.id === selectedCellId) ??
    body.voronoiCells[0] ??
    null;

  const selectedCoords = selectedCell
    ? { lat: selectedCell.lat, lon: selectedCell.lon }
    : { lat: 15, lon: 0 };

  const handleGlobeSelect = (coords: { lat: number; lon: number }) => {
    setAutoSpin(false);
    const cell = findVoronoiCellAtLatLon(body.voronoiCells, coords.lat, coords.lon);
    if (cell) onSelectCell(cell.id);
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#02040a]">
      <SurfaceGlobe3D
        planet={source.planet}
        moon={source.moon}
        zone={source.zone}
        stars={source.stars}
        planetParams={planetParams}
        visualPalette={visualPalette}
        displayLayer={displayLayer}
        cloudCoverage={visualPalette.defaultCloudCoverage}
        overlayFlags={SURFACE_OVERLAY_FLAGS.NONE}
        selectedCoords={selectedCoords}
        lightingPreset={lightingPreset}
        autoSpin={autoSpin}
        colonyDesignation={hasOwnedColony ? 'Colony' : undefined}
        colonyPopulation={hasOwnedColony ? 1_200_000_000 : 0}
        colonyPhenotypeId="humanoid"
        empireColor={primaryOwnerColor}
        citySites={citySites}
        customOverlayTexture={voronoiTexture}
        active
        onSelectCoords={handleGlobeSelect}
        onDoubleClickCoords={handleGlobeSelect}
        onUserInteract={() => setAutoSpin(false)}
      />

      {/* Top-right compact 3D Globe display controls */}
      <div className="absolute top-12 right-3 z-20 flex flex-wrap items-center justify-end gap-1 max-w-[calc(100%-24px)] zk-overlay-panel p-1 text-[10px] font-mono">
        {SURFACE_DISPLAY_LAYERS.slice(0, 4).map((layer) => (
          <button
            key={layer.id}
            type="button"
            onClick={() => setDisplayLayer(layer.id)}
            aria-pressed={displayLayer === layer.id}
            className={cx(
              'h-6 px-2 rounded-xs border cursor-pointer transition-colors',
              displayLayer === layer.id
                ? 'bg-signal/18 text-signal border-signal/45'
                : 'text-ink-2 border-transparent hover:text-ink hover:bg-fill-2'
            )}
          >
            {layer.label}
          </button>
        ))}

        <div className="h-3.5 w-px bg-line mx-0.5" />

        <button
          type="button"
          onClick={() => setShowVoronoi((v) => !v)}
          aria-pressed={showVoronoi}
          className={cx(
            'inline-flex items-center gap-1 h-6 px-2 rounded-xs border cursor-pointer transition-colors',
            showVoronoi
              ? 'bg-accent/18 text-accent border-accent/45'
              : 'text-ink-2 border-transparent hover:text-ink hover:bg-fill-2'
          )}
          title="Toggle spherical Voronoi colony borders"
        >
          <Grid3X3 className="size-3" />
          Voronoi
        </button>

        {(['dayside', 'term', 'night'] as const).map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => setLightingPreset(preset)}
            aria-pressed={lightingPreset === preset}
            className={cx(
              'h-6 px-1.5 rounded-xs border cursor-pointer transition-colors capitalize',
              lightingPreset === preset
                ? 'bg-fill-3 text-ink border-rim'
                : 'text-ink-3 border-transparent hover:text-ink'
            )}
          >
            {preset === 'dayside' ? 'Day' : preset === 'term' ? 'Term' : 'Night'}
          </button>
        ))}

        <button
          type="button"
          onClick={() => setAutoSpin((v) => !v)}
          aria-pressed={autoSpin}
          aria-label={autoSpin ? 'Pause globe rotation' : 'Resume globe rotation'}
          className="h-6 w-6 grid place-items-center rounded-xs border border-transparent text-ink-2 hover:text-ink hover:bg-fill-2 cursor-pointer"
        >
          {autoSpin ? <Pause className="size-3" /> : <Play className="size-3" />}
        </button>
      </div>

      {/* Surface Lock Notice for Molten / Venus / Gas Giant / Pluto */}
      {!access.canGround && (
        <div className="pointer-events-none absolute top-14 left-3 z-20 max-w-[380px] zk-glass px-3 py-2 flex items-start gap-2 border-warn/40">
          <Lock className="size-4 text-warn shrink-0 mt-0.5" />
          <div className="text-[11px] leading-snug">
            <span className="font-semibold text-warn">
              {access.groundIsPermanentPreFtlLock ? 'Pre-FTL Surface Lock: ' : 'Tech-Gated Surface: '}
            </span>
            <span className="text-ink-2">{access.groundLockReason}</span>
          </div>
        </div>
      )}

      {/* Bottom floating Aerostat (~1-bar) + Orbital Zone Slot Tray */}
      <div className="absolute inset-x-3 bottom-3 z-20 flex flex-wrap gap-2 pointer-events-none">
        {body.hasAerostatSweetSpot && (
          <div className="pointer-events-auto zk-glass px-2.5 py-2 flex-1 min-w-[230px]">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-[0.06em] text-signal">
                <Cloud className="size-3" />
                Aerostat ~1-Bar ({body.aerostatSlotCap} max)
              </span>
              <Badge tone={access.canAerostat ? 'ok' : 'warn'}>
                {access.canAerostat ? 'Open' : 'Act II'}
              </Badge>
            </div>
            <div className="flex gap-1.5">
              {body.aerostatSlots.map((slot) => {
                const owner = slot.ownerFactionId ? factionById[slot.ownerFactionId] : null;
                const sel = selectedAerostatSlot === slot.slotIndex;
                return (
                  <button
                    key={slot.slotIndex}
                    type="button"
                    onClick={() => onSelectAerostatSlot(slot.slotIndex)}
                    className={cx(
                      'flex-1 text-left px-2 py-1 rounded-xs border cursor-pointer text-[10px] font-mono',
                      sel
                        ? 'bg-accent/18 border-accent text-ink'
                        : 'bg-surface-1/85 border-line text-ink-2 hover:border-line-strong'
                    )}
                  >
                    <div className="flex justify-between gap-1">
                      <span>#{slot.slotIndex + 1}</span>
                      {owner && <span style={{ color: owner.colorHex }}>{owner.shortName}</span>}
                    </div>
                    <div className="truncate text-ink mt-0.5">
                      {slot.module
                        ? AEROSTAT_MODULES[slot.module].shortLabel
                        : slot.construction
                          ? `${AEROSTAT_MODULES[slot.construction.item].shortLabel} ${slot.construction.monthsRemaining}m`
                          : 'Empty'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="pointer-events-auto zk-glass px-2.5 py-2 flex-1 min-w-[240px]">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="flex items-center gap-1 font-mono text-[9.5px] uppercase tracking-[0.06em] text-accent">
              <Orbit className="size-3" />
              Orbital Zone ({body.orbitalSlotCap} slots)
            </span>
            <span className="font-mono text-[9px] text-ink-3">Shared Output Splits</span>
          </div>
          <div className="flex gap-1.5">
            {body.orbitalZone.slots.map((slot) => {
              const owner = slot.ownerFactionId ? factionById[slot.ownerFactionId] : null;
              const sel = selectedOrbitalSlot === slot.slotIndex;
              return (
                <button
                  key={slot.slotIndex}
                  type="button"
                  onClick={() => onSelectOrbitalSlot(slot.slotIndex)}
                  className={cx(
                    'flex-1 text-left px-2 py-1 rounded-xs border cursor-pointer text-[10px] font-mono',
                    sel
                      ? 'bg-signal/18 border-signal text-ink'
                      : 'bg-surface-1/85 border-line text-ink-2 hover:border-line-strong'
                  )}
                >
                  <div className="flex justify-between gap-1">
                    <span>ORB {slot.slotIndex + 1}</span>
                    {owner && <span style={{ color: owner.colorHex }}>{owner.shortName}</span>}
                  </div>
                  <div className="truncate text-ink mt-0.5">
                    {slot.module
                      ? ORBITAL_MODULES[slot.module].shortLabel
                      : slot.construction
                        ? `${ORBITAL_MODULES[slot.construction.item].shortLabel} ${slot.construction.monthsRemaining}m`
                        : 'Empty'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
