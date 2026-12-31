/**
 * Zook Astro: Early Space Age — 3D Star System Orrery
 *
 * Renders Zook Astro's EXACT WebGPU/WebGL2 `SystemScene3D` + `buildSystem3DBlueprint`
 * + `OrbitalStation3D` claims + `SystemBodyTooltip` driven directly by `GameState`.
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import {
  CircleDot,
  Compass,
  Crosshair,
  Layers,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { GpuBackendBadge } from '../../components/ui';
import {
  ALIEN_PHENOTYPES,
  EMPIRE_GOVERNMENTS,
  type ColonyDesignation,
  type SectorEmpire,
} from '../../core/data/empireData';
import type { RealisticPlanetBody } from '../../core/data/starSystemData';
import { cx } from '../../core/utils/cx';
import {
  buildSystem3DBlueprint,
  type System3DScaleMode,
} from '../../components/stargen/generation/system3DLayoutGen';
import type { PlanetClaimInfo } from '../../components/stargen/rendering/OrbitalStation3D';
import {
  SystemScene3D,
  type HoveredSystemBody,
  type System3DCameraPreset,
  type System3DShipMarker,
} from '../../components/stargen/rendering/SystemScene3D';
import type { SelectedMapEntity } from '../../components/stargen/types';
import { SystemBodyTooltip } from '../../components/stargen/ui/SystemBodyTooltip';
import { SHIP_CLASSES } from '../sim/catalog';
import { evaluateBodyAccess, canFleetMoveToBody } from '../sim/habitabilityRules';
import type { GameState, WorldBody } from '../sim/types';

export interface GameSystemOrrery3DProps {
  state: GameState;
  isPlaying: boolean;
  speed: 1 | 2 | 4;
  tickProgress: number;
  selectedBodyId: string;
  selectedFleetId: string | null;
  leftDrawerOpen?: boolean;
  rightDrawerOpen?: boolean;
  showUI?: boolean;
  onSelectBody: (bodyId: string) => void;
  onSelectFleet: (fleetId: string | null) => void;
  onRightClickBody: (bodyId: string) => void;
  onCancelOrder: (orderId: string) => void;
  onOpenBodySurface: (bodyId: string) => void;
}

function buildFactionEmpire(
  factionId: string,
  name: string,
  colorHex: string,
  homeworldId: string
): SectorEmpire {
  return {
    id: factionId,
    name,
    color: colorHex,
    phenotype: ALIEN_PHENOTYPES.humanoid,
    government: EMPIRE_GOVERNMENTS.democracy,
    ethics: [],
    homeworldSystemId: 'sol',
    homeworldName: 'Earth',
    homeworldCoord: '0,0',
    homeworldPlanetKey: homeworldId,
    claimedSystemIds: ['sol'],
    claimedPlanetKeys: [],
    createdAt: 0,
  };
}

function inferDesignation(body: WorldBody, factionId: string): ColonyDesignation {
  if (body.isHomeworld) return 'Capital';
  if (body.orbitalZone.slots.some((s) => s.ownerFactionId === factionId && s.module === 'orbital_shipyard')) {
    return 'Industrial Hub';
  }
  if (body.voronoiCells.some((c) => c.ownerFactionId === factionId && c.district === 'urban_research')) {
    return 'Research Station';
  }
  if (body.voronoiCells.some((c) => c.ownerFactionId === factionId && c.district === 'extraction')) {
    return 'Mining Outpost';
  }
  if (body.hasAerostatSweetSpot && body.aerostatSlots.some((s) => s.ownerFactionId === factionId)) {
    return 'Mining Outpost';
  }
  return 'Colony';
}

export function GameSystemOrrery3D({
  state,
  isPlaying,
  speed,
  tickProgress,
  selectedBodyId,
  selectedFleetId,
  leftDrawerOpen = false,
  rightDrawerOpen = false,
  showUI = true,
  onSelectBody,
  onSelectFleet,
  onRightClickBody,
  onCancelOrder,
  onOpenBodySurface,
}: GameSystemOrrery3DProps) {
  const leftInset = leftDrawerOpen ? 'calc(316px + 2 * var(--zk-hud-inset))' : 'var(--zk-hud-inset)';
  const rightInset = rightDrawerOpen ? 'calc(332px + 2 * var(--zk-hud-inset))' : 'var(--zk-hud-inset)';
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scaleMode, setScaleMode] = useState<System3DScaleMode>('compressed');
  const [cameraPreset, setCameraPreset] = useState<System3DCameraPreset>('oblique');
  const [presetNonce, setPresetNonce] = useState(0);
  const [showOrbits, setShowOrbits] = useState(true);
  const [showBelts, setShowBelts] = useState(true);
  const [showHZ, setShowHZ] = useState(true);
  const [hoveredBody, setHoveredBody] = useState<HoveredSystemBody | null>(null);
  const [trackedBodyId, setTrackedBodyId] = useState<string | null>(null);
  const [backend, setBackend] = useState<'webgpu' | 'webgl2' | null>(null);

  const player = useMemo(() => state.factions.find((f) => f.isPlayer)!, [state.factions]);

  const blueprint = useMemo(
    () => buildSystem3DBlueprint(state.starSystem, scaleMode),
    [state.starSystem, scaleMode]
  );

  // Map (zoneIdx, bodyIdx, moonIdx) <-> WorldBody
  const findBodyByEntity = useCallback(
    (ent: SelectedMapEntity | null): WorldBody | undefined => {
      if (!ent) return undefined;
      if (ent.kind === 'planet') {
        return state.bodies.find(
          (b) =>
            b.sourceZoneIdx === ent.zoneIdx &&
            b.sourceBodyIdx === ent.bodyIdx &&
            b.sourceMoonIdx === undefined
        );
      }
      if (ent.kind === 'moon') {
        return state.bodies.find(
          (b) =>
            b.sourceZoneIdx === ent.zoneIdx &&
            b.sourceBodyIdx === ent.bodyIdx &&
            b.sourceMoonIdx === ent.moonIdx
        );
      }
      if (ent.kind === 'station') {
        return state.bodies.find(
          (b) =>
            b.sourceZoneIdx === ent.zoneIdx &&
            b.sourceBodyIdx === ent.bodyIdx &&
            b.sourceMoonIdx === ent.moonIdx
        );
      }
      return undefined;
    },
    [state.bodies]
  );

  const entityFromBody = useCallback((body: WorldBody | undefined): SelectedMapEntity | null => {
    if (!body) return null;
    if (body.sourceMoonIdx !== undefined) {
      return {
        kind: 'moon',
        zoneIdx: body.sourceZoneIdx,
        bodyIdx: body.sourceBodyIdx,
        moonIdx: body.sourceMoonIdx,
      };
    }
    return {
      kind: 'planet',
      zoneIdx: body.sourceZoneIdx,
      bodyIdx: body.sourceBodyIdx,
    };
  }, []);

  const selectedEntity = useMemo(
    () => entityFromBody(state.bodies.find((b) => b.id === selectedBodyId)),
    [entityFromBody, state.bodies, selectedBodyId]
  );

  const trackedTarget = useMemo(
    () => entityFromBody(trackedBodyId ? state.bodies.find((b) => b.id === trackedBodyId) : undefined),
    [entityFromBody, state.bodies, trackedBodyId]
  );

  const factionEmpires = useMemo(
    () =>
      Object.fromEntries(
        state.factions.map((f) => [
          f.id,
          buildFactionEmpire(f.id, f.name, f.colorHex, state.homeworldId),
        ])
      ),
    [state.factions, state.homeworldId]
  );

  // Drives Zook Astro's real 3D orbiting space stations & 3D planetary city lights!
  const getPlanetClaimInfo = useCallback(
    (
      _b: RealisticPlanetBody,
      zoneIdx: number,
      bIdx: number,
      moonIdx?: number
    ): PlanetClaimInfo | null => {
      const body = state.bodies.find(
        (x) =>
          x.sourceZoneIdx === zoneIdx &&
          x.sourceBodyIdx === bIdx &&
          x.sourceMoonIdx === moonIdx
      );
      if (!body) return null;

      // Pick dominant faction by orbital control share, else ground/aerostat presence.
      const shareEntries = Object.entries(body.orbitalZone.controlShares).sort((a, b) => b[1] - a[1]);
      let ownerId: string | null = shareEntries[0]?.[0] ?? null;

      if (!ownerId) {
        const counts = new Map<string, number>();
        for (const c of body.voronoiCells) {
          if (c.ownerFactionId) counts.set(c.ownerFactionId, (counts.get(c.ownerFactionId) ?? 0) + 1);
        }
        for (const s of body.aerostatSlots) {
          if (s.ownerFactionId) counts.set(s.ownerFactionId, (counts.get(s.ownerFactionId) ?? 0) + 1);
        }
        for (const s of body.orbitalZone.slots) {
          if (s.ownerFactionId) counts.set(s.ownerFactionId, (counts.get(s.ownerFactionId) ?? 0) + 1);
        }
        let best = 0;
        for (const [fId, cnt] of counts.entries()) {
          if (cnt > best) {
            best = cnt;
            ownerId = fId;
          }
        }
      }

      if (!ownerId) return null;
      const empire = factionEmpires[ownerId];
      if (!empire) return null;

      return {
        empire,
        key: body.id,
        designation: inferDesignation(body, ownerId),
      };
    },
    [state.bodies, factionEmpires]
  );

  const selectedBody = state.bodies.find((b) => b.id === selectedBodyId);
  const speedDaysPerSec = state.tickMode === 'rtwp' ? speed * 18 : 12;
  // In WEGO mode planets stay locked at their calculated orbital position until turn commit fast-forwards them.
  const orreryPlaying = state.tickMode === 'rtwp' ? isPlaying : tickProgress > 0.001;
  const externalSimTimeYears = (state.month + tickProgress) / 12;

  const bodyKeyFor = useCallback((b: WorldBody): string => {
    return b.sourceMoonIdx !== undefined
      ? `m:${b.sourceZoneIdx}:${b.sourceBodyIdx}:${b.sourceMoonIdx}`
      : `p:${b.sourceZoneIdx}:${b.sourceBodyIdx}`;
  }, []);

  const queuedMoveByFleetId = useMemo(() => {
    const map = new Map<string, { orderId: string; targetBodyId: string }>();
    for (const o of state.pendingOrders) {
      if (o.kind === 'move_fleet') {
        map.set(o.fleetId, { orderId: o.id, targetBodyId: o.targetBodyId });
      }
    }
    return map;
  }, [state.pendingOrders]);

  const selectedFleet = useMemo(
    () => (selectedFleetId ? state.fleets.find((f) => f.id === selectedFleetId) ?? null : null),
    [state.fleets, selectedFleetId]
  );
  const selectedFleetIsPlayer = Boolean(selectedFleet && selectedFleet.factionId === player.id);
  const selectedFleetQueued = selectedFleet ? queuedMoveByFleetId.get(selectedFleet.id) ?? null : null;
  const selectedFleetQueuedBody = selectedFleetQueued
    ? state.bodies.find((b) => b.id === selectedFleetQueued.targetBodyId) ?? null
    : null;

  const shipMarkers = useMemo<System3DShipMarker[]>(() => {
    const bodyMap = new Map(state.bodies.map((b) => [b.id, b]));
    const factionMap = new Map(state.factions.map((f) => [f.id, f]));
    const stationedByBody = new Map<string, number>();

    for (const fl of state.fleets) {
      if (!fl.targetBodyId) {
        stationedByBody.set(fl.bodyId, (stationedByBody.get(fl.bodyId) ?? 0) + 1);
      }
    }

    const slotCursor = new Map<string, number>();
    return state.fleets.map((fl) => {
      const originBody = bodyMap.get(fl.bodyId);
      const targetBody = fl.targetBodyId ? bodyMap.get(fl.targetBodyId) : null;
      const queuedMove = !targetBody ? queuedMoveByFleetId.get(fl.id) : undefined;
      const queuedBody = queuedMove ? bodyMap.get(queuedMove.targetBodyId) : null;
      const faction = factionMap.get(fl.factionId);
      const idx = slotCursor.get(fl.bodyId) ?? 0;
      if (!targetBody) slotCursor.set(fl.bodyId, idx + 1);
      const total = Math.max(1, fl.transitTotalMonths);
      const transitFraction = targetBody
        ? Math.min(1, Math.max(0, (total - fl.transitMonthsRemaining + tickProgress) / total))
        : 0;
      return {
        id: fl.id,
        name: fl.name,
        factionShortName: faction?.shortName ?? fl.factionId,
        colorHex: faction?.colorHex ?? '#eaf1fb',
        shipClass: SHIP_CLASSES[fl.shipClass]?.label ?? fl.shipClass,
        shipClassId: fl.shipClass,
        isFtl: fl.isFtl,
        originBodyKey: originBody ? bodyKeyFor(originBody) : 'p:0:2',
        targetBodyKey: targetBody ? bodyKeyFor(targetBody) : null,
        transitFraction,
        slotIndex: idx,
        slotCount: stationedByBody.get(fl.bodyId) ?? 1,
        hullPct: (fl.hull / Math.max(1, fl.maxHull)) * 100,
        isSelected: fl.id === selectedFleetId,
        isPlayer: fl.factionId === player.id,
        queuedTargetBodyKey: queuedBody ? bodyKeyFor(queuedBody) : null,
        queuedTargetName: queuedBody?.name ?? null,
        transitTargetName: targetBody?.name ?? null,
        transitMonthsRemaining: targetBody ? fl.transitMonthsRemaining : undefined,
      };
    });
  }, [state.fleets, state.bodies, state.factions, tickProgress, bodyKeyFor, queuedMoveByFleetId, selectedFleetId, player.id]);

  // Enhance tooltip when a player fleet is selected and user hovers a valid planet/moon
  const enrichedHoveredBody = useMemo<HoveredSystemBody | null>(() => {
    if (!hoveredBody) return null;
    if (!selectedFleet || !selectedFleetIsPlayer || selectedFleet.targetBodyId) return hoveredBody;
    if (hoveredBody.kind !== 'planet' && hoveredBody.kind !== 'moon') return hoveredBody;
    const targetBody = state.bodies.find((b) => b.name === hoveredBody.name);
    if (!targetBody || targetBody.id === selectedFleet.bodyId) return hoveredBody;
    if (!canFleetMoveToBody(selectedFleet.shipClass, targetBody, 'orbit').allowed) return hoveredBody;
    return {
      ...hoveredBody,
      badges: [...(hoveredBody.badges ?? []), `Right-click: Send ${selectedFleet.name} here`],
    };
  }, [hoveredBody, selectedFleet, selectedFleetIsPlayer, state.bodies]);

  // Compact quick-jump pills for key bodies so players can jump camera directly in 3D
  const quickBodies = useMemo(
    () =>
      state.bodies.filter((b) =>
        ['Mercury', 'Venus', 'Earth', 'Moon', 'Mars', 'Ceres', 'Jupiter', 'Europa', 'Saturn', 'Titan', 'Pluto'].includes(
          b.name
        )
      ),
    [state.bodies]
  );

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden bg-canvas">
      <SystemScene3D
        systemResult={state.starSystem}
        blueprint={blueprint}
        scaleMode={scaleMode}
        isPlaying={orreryPlaying}
        speedDaysPerSec={speedDaysPerSec}
        externalSimTimeYears={externalSimTimeYears}
        ships={shipMarkers}
        onSelectShip={(shipId) => {
          onSelectFleet(shipId === selectedFleetId ? null : shipId);
        }}
        onDoubleClickShip={(shipId) => {
          const fl = state.fleets.find((x) => x.id === shipId);
          onSelectFleet(shipId);
          if (fl) {
            onSelectBody(fl.bodyId);
            setTrackedBodyId(fl.bodyId);
          }
        }}
        onRightClickEntity={(ent) => {
          const hit = findBodyByEntity(ent);
          if (hit) onRightClickBody(hit.id);
        }}
        showOrbits={showOrbits}
        showBelts={showBelts}
        showHZ={showHZ}
        selectedEntity={selectedEntity}
        trackedTarget={trackedTarget}
        cameraPreset={cameraPreset}
        presetNonce={presetNonce}
        onHoverBody={setHoveredBody}
        onSelectEntity={(ent) => {
          const hit = findBodyByEntity(ent);
          if (hit) onSelectBody(hit.id);
        }}
        onTrackEntity={(ent) => {
          const hit = findBodyByEntity(ent);
          if (hit) {
            onSelectBody(hit.id);
            setTrackedBodyId(hit.id);
          }
        }}
        onClearTrack={() => setTrackedBodyId(null)}
        getPlanetClaimInfo={getPlanetClaimInfo}
        onBackendReady={setBackend}
      />

      <SystemBodyTooltip body={enrichedHoveredBody} containerRef={containerRef} />

      {showUI && (
        <>
          {/* Top-center compact body quick-jump strip + stacked Fleet Command Banner */}
          <div
            className="pointer-events-none absolute top-[var(--zk-hud-inset)] z-20 flex flex-col items-center gap-1 transition-[left,right] duration-[var(--zk-dur-3)] ease-[var(--zk-ease-out)]"
            style={{ left: leftInset, right: rightInset }}
          >
            <div className="pointer-events-auto zk-overlay-panel p-1 flex flex-wrap justify-center gap-1 max-w-full">
              {quickBodies.map((b) => {
                const active = b.id === selectedBodyId;
                const access = evaluateBodyAccess(
                  b,
                  state.homeworldTempK,
                  state.homeworldPressureBar,
                  player.unlockedTechs
                );
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      onSelectBody(b.id);
                      setTrackedBodyId(b.id);
                    }}
                    onDoubleClick={() => onOpenBodySurface(b.id)}
                    onContextMenu={(e) => {
                      if (!selectedFleetIsPlayer || !selectedFleet || selectedFleet.targetBodyId) return;
                      e.preventDefault();
                      onRightClickBody(b.id);
                    }}
                    title={
                      selectedFleetIsPlayer && selectedFleet && !selectedFleet.targetBodyId && b.id !== selectedFleet.bodyId
                        ? `${b.name} — Right-click to send ${selectedFleet.name} here`
                        : `${b.name} — ${access.unlockActLabel} (click to focus 3D, double-click for 3D surface)`
                    }
                    className={cx(
                      'h-6 px-1.5 rounded-xs border font-mono text-[9.5px] cursor-pointer transition-colors flex items-center gap-1',
                      active
                        ? 'bg-accent/20 text-accent border-accent/55'
                        : access.canGround || access.canAerostat
                          ? 'bg-fill-1 text-ink border-rim hover:border-line-strong'
                          : 'bg-transparent text-ink-3 border-line hover:text-ink-2'
                    )}
                  >
                    <span
                      className="size-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: b.colorHex }}
                    />
                    {b.name}
                  </button>
                );
              })}
            </div>

            {selectedFleet && (
              <div className="pointer-events-auto zk-overlay-panel border-accent/60 px-2.5 py-1 flex flex-wrap items-center justify-center gap-2 text-[10.5px] font-mono shadow-glow-solar">
                <span className="size-2 rounded-full bg-accent animate-pulse shrink-0" />
                <span className="font-semibold text-ink">{selectedFleet.name}</span>
                {selectedFleet.targetBodyId ? (
                  <span className="text-signal">
                    In transit ({selectedFleet.transitMonthsRemaining}m left)
                  </span>
                ) : selectedFleetQueued && selectedFleetQueuedBody ? (
                  <>
                    <span className="text-accent">⇢ {selectedFleetQueuedBody.name} (Queued)</span>
                    <button
                      type="button"
                      onClick={() => onCancelOrder(selectedFleetQueued.orderId)}
                      className="text-ink-3 hover:text-danger cursor-pointer underline"
                    >
                      Cancel
                    </button>
                  </>
                ) : selectedFleetIsPlayer ? (
                  <span className="text-accent">Right-click any planet or moon to move</span>
                ) : (
                  <span className="text-ink-3">Foreign fleet</span>
                )}
                <button
                  type="button"
                  onClick={() => onSelectFleet(null)}
                  aria-label="Deselect fleet"
                  title="Deselect fleet (Esc)"
                  className="text-ink-3 hover:text-ink cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Bottom-left unified 3D Orrery controls + active body pill (never overlaps) */}
          <div className="absolute bottom-[var(--zk-hud-inset)] left-[var(--zk-hud-inset)] right-[150px] z-20 flex flex-wrap items-center gap-1.5 pointer-events-none">
            <div className="pointer-events-auto flex flex-wrap items-center gap-1 zk-overlay-panel p-1 text-[10.5px] font-mono">
              {(['oblique', 'top', 'edge'] as const).map((preset) => (
                <Button
                  key={preset}
                  variant="ghost"
                  size="xs"
                  aria-pressed={cameraPreset === preset}
                  onClick={() => {
                    setCameraPreset(preset);
                    setPresetNonce((n) => n + 1);
                  }}
                >
                  {preset === 'oblique' ? 'Oblique' : preset === 'top' ? 'Top' : 'Edge'}
                </Button>
              ))}

              <div className="h-3.5 w-px bg-line mx-0.5" />

              <Button
                variant="ghost"
                size="xs"
                aria-pressed={showOrbits}
                onClick={() => setShowOrbits((v) => !v)}
                icon={<Compass className="size-3" />}
              >
                Orbits
              </Button>
              <Button
                variant="ghost"
                size="xs"
                aria-pressed={showBelts}
                onClick={() => setShowBelts((v) => !v)}
                icon={<Sparkles className="size-3" />}
              >
                Belts
              </Button>
              <Button
                variant="ghost"
                size="xs"
                aria-pressed={showHZ}
                onClick={() => setShowHZ((v) => !v)}
                icon={<CircleDot className="size-3" />}
              >
                HZ
              </Button>

              <div className="flex items-center gap-0.5 bg-fill-1 p-0.5 rounded-xs border border-line">
                {(
                  [
                    { id: 'compressed', label: 'Log' },
                    { id: 'sqrt', label: 'Sqrt' },
                    { id: 'true', label: 'Linear' },
                  ] as const
                ).map((opt) => (
                  <Button
                    key={opt.id}
                    variant={scaleMode === opt.id ? 'accent' : 'ghost'}
                    size="xs"
                    aria-pressed={scaleMode === opt.id}
                    onClick={() => setScaleMode(opt.id)}
                  >
                    {opt.label}
                  </Button>
                ))}
              </div>
            </div>

            {selectedBody && (
              <div className="pointer-events-auto flex items-center gap-2 px-2.5 py-1 rounded-md zk-overlay-panel text-[11px] whitespace-nowrap">
                <Crosshair className="size-3.5 text-signal shrink-0" />
                <span className="font-display font-semibold text-ink">{selectedBody.name}</span>
                <Button
                  size="xs"
                  variant="accent"
                  icon={<Layers />}
                  onClick={() => onOpenBodySurface(selectedBody.id)}
                >
                  3D Surface
                </Button>
                {trackedBodyId && (
                  <button
                    type="button"
                    onClick={() => setTrackedBodyId(null)}
                    className="text-ink-3 hover:text-ink cursor-pointer"
                    title="Unlock camera"
                    aria-label="Unlock camera"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Bottom-right GPU backend badge */}
          <div className="pointer-events-none absolute bottom-[var(--zk-hud-inset)] right-[var(--zk-hud-inset)] z-20">
            <GpuBackendBadge backendOverride={backend} />
          </div>
        </>
      )}
    </div>
  );
}
