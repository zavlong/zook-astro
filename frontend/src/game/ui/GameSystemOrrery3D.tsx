/**
 * Zook Astro: Early Space Age — Full-Bleed 3D Star System Orrery
 *
 * Uses Zook Astro's exact WebGPU/WebGL2 `SystemScene3D`, `OrbitalStation3D`,
 * and `SystemShips3D` with RTS strategy controls:
 * - Left-click: select planet, moon, or ship
 * - Left-drag: marquee multi-selection box for player fleets
 * - Right-click / Shift+Right-click: move or chain WEGO waypoints
 * - Middle-drag / Shift+Left-drag / Edge-pan: pan camera
 * - Scroll wheel: zoom toward cursor
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALIEN_PHENOTYPES,
  EMPIRE_GOVERNMENTS,
  type ColonyDesignation,
  type SectorEmpire,
} from '../../core/data/empireData';
import type { RealisticPlanetBody } from '../../core/data/starSystemData';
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
import { canFleetMoveToBody } from '../sim/habitabilityRules';
import type { GameState, WorldBody } from '../sim/types';

export interface GameSystemOrrery3DProps {
  state: GameState;
  isPlaying: boolean;
  speed: 1 | 2 | 4;
  tickProgress: number;
  selectedBodyId: string;
  selectedFleetIds: readonly string[];
  focusBodyNonce: number;
  showOrbits: boolean;
  showBelts: boolean;
  showHZ: boolean;
  scaleMode: System3DScaleMode;
  cameraPreset: System3DCameraPreset;
  presetNonce: number;
  onSelectBody: (bodyId: string) => void;
  onSelectFleets: (fleetIds: string[]) => void;
  onRightClickBody: (bodyId: string, opts?: { appendWaypoint?: boolean }) => void;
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
  return 'Colony';
}

interface MarqueeRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function GameSystemOrrery3D({
  state,
  isPlaying,
  speed,
  tickProgress,
  selectedBodyId,
  selectedFleetIds,
  focusBodyNonce,
  showOrbits,
  showBelts,
  showHZ,
  scaleMode,
  cameraPreset,
  presetNonce,
  onSelectBody,
  onSelectFleets,
  onRightClickBody,
  onOpenBodySurface,
}: GameSystemOrrery3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredBody, setHoveredBody] = useState<HoveredSystemBody | null>(null);
  const [trackedBodyId, setTrackedBodyId] = useState<string | null>(null);
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const didMarqueeRef = useRef(false);

  const player = useMemo(() => state.factions.find((f) => f.isPlayer)!, [state.factions]);
  const blueprint = useMemo(
    () => buildSystem3DBlueprint(state.starSystem, scaleMode),
    [state.starSystem, scaleMode]
  );

  // Focus camera on requested body when user clicks a ship row in Fleets drawer
  useEffect(() => {
    if (focusBodyNonce > 0) {
      setTrackedBodyId(selectedBodyId);
    }
  }, [focusBodyNonce, selectedBodyId]);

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
      if (ent.kind === 'moon' || ent.kind === 'station') {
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

  const getPlanetClaimInfo = useCallback(
    (_b: RealisticPlanetBody, zoneIdx: number, bIdx: number, moonIdx?: number): PlanetClaimInfo | null => {
      const body = state.bodies.find(
        (x) =>
          x.sourceZoneIdx === zoneIdx &&
          x.sourceBodyIdx === bIdx &&
          x.sourceMoonIdx === moonIdx
      );
      if (!body) return null;
      const shareEntries = Object.entries(body.orbitalZone.controlShares).sort((a, b) => b[1] - a[1]);
      let ownerId: string | null = shareEntries[0]?.[0] ?? null;
      if (!ownerId) {
        const counts = new Map<string, number>();
        for (const c of body.voronoiCells) {
          if (c.ownerFactionId) counts.set(c.ownerFactionId, (counts.get(c.ownerFactionId) ?? 0) + 1);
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
      if (!ownerId || !factionEmpires[ownerId]) return null;
      return {
        empire: factionEmpires[ownerId],
        key: body.id,
        designation: inferDesignation(body, ownerId),
      };
    },
    [state.bodies, factionEmpires]
  );

  const bodyKeyFor = useCallback((b: WorldBody): string => {
    return b.sourceMoonIdx !== undefined
      ? `m:${b.sourceZoneIdx}:${b.sourceBodyIdx}:${b.sourceMoonIdx}`
      : `p:${b.sourceZoneIdx}:${b.sourceBodyIdx}`;
  }, []);

  const queuedMoveByFleetId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const o of state.pendingOrders) {
      if (o.kind === 'move_fleet') {
        const arr = map.get(o.fleetId) ?? [];
        if (o.appendWaypoint) arr.push(o.targetBodyId);
        else map.set(o.fleetId, [o.targetBodyId]);
        if (o.appendWaypoint) map.set(o.fleetId, arr);
      }
    }
    return map;
  }, [state.pendingOrders]);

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
      const queuedIds = queuedMoveByFleetId.get(fl.id) ?? [];
      const firstQueued = !targetBody && queuedIds.length > 0 ? bodyMap.get(queuedIds[0]) : null;
      const extraIds = targetBody
        ? [...(fl.waypoints ?? []), ...queuedIds]
        : [...(fl.waypoints ?? []), ...queuedIds.slice(1)];
      const waypointBodyKeys = extraIds
        .map((id) => bodyMap.get(id))
        .filter((b): b is WorldBody => Boolean(b))
        .map(bodyKeyFor);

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
        isSelected: selectedFleetIds.includes(fl.id),
        isPlayer: fl.factionId === player.id,
        queuedTargetBodyKey: firstQueued ? bodyKeyFor(firstQueued) : null,
        queuedTargetName: firstQueued?.name ?? null,
        waypointBodyKeys,
        transitTargetName: targetBody?.name ?? null,
        transitMonthsRemaining: targetBody ? fl.transitMonthsRemaining : undefined,
      };
    });
  }, [state.fleets, state.bodies, state.factions, tickProgress, bodyKeyFor, queuedMoveByFleetId, selectedFleetIds, player.id]);

  const enrichedHoveredBody = useMemo<HoveredSystemBody | null>(() => {
    if (!hoveredBody) return null;
    if (selectedFleetIds.length === 0) return hoveredBody;
    if (hoveredBody.kind !== 'planet' && hoveredBody.kind !== 'moon') return hoveredBody;
    const targetBody = state.bodies.find((b) => b.name === hoveredBody.name);
    if (!targetBody) return hoveredBody;
    const anyCanMove = selectedFleetIds.some((fid) => {
      const fl = state.fleets.find((f) => f.id === fid && f.factionId === player.id);
      return fl && canFleetMoveToBody(fl.shipClass, targetBody, 'orbit').allowed;
    });
    if (!anyCanMove) return hoveredBody;
    return {
      ...hoveredBody,
      badges: [...(hoveredBody.badges ?? []), 'RMB Move · Shift+RMB Waypoint'],
    };
  }, [hoveredBody, selectedFleetIds, state.bodies, state.fleets, player.id]);

  // Left-drag marquee box selection handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.shiftKey) return;
    if ((e.target as HTMLElement).closest('button')) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    didMarqueeRef.current = false;
    dragStartRef.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x1 = e.clientX - rect.left;
    const y1 = e.clientY - rect.top;
    const dx = Math.abs(x1 - dragStartRef.current.x);
    const dy = Math.abs(y1 - dragStartRef.current.y);
    if (dx > 6 || dy > 6) {
      didMarqueeRef.current = true;
      setMarquee({
        x0: Math.min(dragStartRef.current.x, x1),
        y0: Math.min(dragStartRef.current.y, y1),
        x1: Math.max(dragStartRef.current.x, x1),
        y1: Math.max(dragStartRef.current.y, y1),
      });
    }
  };

  const handlePointerUp = () => {
    if (dragStartRef.current && marquee && didMarqueeRef.current) {
      const container = containerRef.current;
      if (container) {
        const cRect = container.getBoundingClientRect();
        const nodes = container.querySelectorAll<HTMLElement>('[data-player-fleet="1"]');
        const hitIds: string[] = [];
        nodes.forEach((node) => {
          if (node.style.opacity === '0') return;
          const nRect = node.getBoundingClientRect();
          const cx = nRect.left - cRect.left + nRect.width * 0.5;
          const cy = nRect.top - cRect.top + nRect.height * 0.5;
          if (cx >= marquee.x0 && cx <= marquee.x1 && cy >= marquee.y0 && cy <= marquee.y1) {
            const id = node.dataset.fleetId;
            if (id) hitIds.push(id);
          }
        });
        if (hitIds.length > 0) {
          onSelectFleets(hitIds);
        }
      }
    }
    dragStartRef.current = null;
    setMarquee(null);
  };

  const speedDaysPerSec = state.tickMode === 'rtwp' ? speed * 18 : 12;
  const orreryPlaying = state.tickMode === 'rtwp' ? isPlaying : tickProgress > 0.001;
  const externalSimTimeYears = (state.month + tickProgress) / 12;

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onContextMenu={(e) => e.preventDefault()}
      className="relative w-full h-full overflow-hidden bg-canvas select-none"
    >
      <SystemScene3D
        systemResult={state.starSystem}
        blueprint={blueprint}
        scaleMode={scaleMode}
        isPlaying={orreryPlaying}
        speedDaysPerSec={speedDaysPerSec}
        externalSimTimeYears={externalSimTimeYears}
        ships={shipMarkers}
        rtsControlMode
        onSelectShip={(shipId) => {
          onSelectFleets(
            selectedFleetIds.length === 1 && selectedFleetIds[0] === shipId ? [] : [shipId]
          );
        }}
        onDoubleClickShip={(shipId) => {
          const fl = state.fleets.find((x) => x.id === shipId);
          onSelectFleets([shipId]);
          if (fl) {
            onSelectBody(fl.bodyId);
            setTrackedBodyId(fl.bodyId);
          }
        }}
        onRightClickEntity={(ent, opts) => {
          const hit = findBodyByEntity(ent);
          if (hit) onRightClickBody(hit.id, { appendWaypoint: Boolean(opts?.shiftKey) });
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
          if (didMarqueeRef.current) {
            didMarqueeRef.current = false;
            return;
          }
          const hit = findBodyByEntity(ent);
          if (hit) onSelectBody(hit.id);
        }}
        onTrackEntity={(ent) => {
          const hit = findBodyByEntity(ent);
          if (hit) {
            onSelectBody(hit.id);
            setTrackedBodyId(hit.id);
            if (ent.kind === 'planet' || ent.kind === 'moon') {
              onOpenBodySurface(hit.id);
            }
          }
        }}
        onClearTrack={() => setTrackedBodyId(null)}
        getPlanetClaimInfo={getPlanetClaimInfo}
      />

      {marquee && (
        <div
          aria-hidden
          style={{
            left: marquee.x0,
            top: marquee.y0,
            width: Math.max(1, marquee.x1 - marquee.x0),
            height: Math.max(1, marquee.y1 - marquee.y0),
          }}
          className="pointer-events-none fixed z-20 border border-signal bg-signal/15 rounded-[2px]"
        />
      )}

      <SystemBodyTooltip body={enrichedHoveredBody} containerRef={containerRef} />
    </div>
  );
}
