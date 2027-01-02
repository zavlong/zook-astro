/**
 * Zook Astro: Early Space Age — Full-Bleed 3D Star System Orrery
 *
 * Uses Zook Astro's exact WebGPU/WebGL2 `SystemScene3D`, `OrbitalStation3D`,
 * and `SystemShips3D` with RTS strategy controls:
 * - Left-click: select planet, moon, or ship
 * - Left-drag: pan camera
 * - Middle-drag / Right-drag: rotate camera
 * - Shift+Left-drag: marquee multi-selection box for player fleets
 * - Right-click / Shift+Right-click: move or chain WEGO waypoints
 * - Edge-pan: pan camera at viewport edges
 * - Scroll wheel: camera-relative zoom toward cursor
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Lock, X } from 'lucide-react';
import {
  ALIEN_PHENOTYPES,
  EMPIRE_GOVERNMENTS,
  type ColonyDesignation,
  type SectorEmpire,
} from '../../core/data/empireData';
import type { RealisticPlanetBody } from '../../core/data/starSystemData';
import {
  buildOrbitLinePositions,
  buildSystem3DBlueprint,
  type System3DScaleMode,
} from '../../components/stargen/generation/system3DLayoutGen';
import type { PlanetClaimInfo } from '../../components/stargen/rendering/OrbitalStation3D';
import {
  SystemScene3D,
  type HoveredSystemBody,
  type SynodicFrameStatus,
  type System3DCameraPreset,
  type System3DOrderPreview,
  type System3DShipMarker,
  type System3DWaypointRef,
} from '../../components/stargen/rendering/SystemScene3D';
import type { SelectedMapEntity } from '../../components/stargen/types';
import { SystemBodyTooltip } from '../../components/stargen/ui/SystemBodyTooltip';
import { clamp } from '../../core/math/mathUtils';
import type { ContinuousSimFrame } from '../../sim/continuousFrame';
import {
  solveFixedPointTransfer,
  solveInterceptTrajectory,
} from '../../sim/interceptTrajectory';
import { buildLegacyShipAssembly } from '../sim/craftAssembly';
import { SHIP_CLASSES } from '../sim/catalog';
import {
  computeDynamicShipSpeed,
  computeFleetGroupSpeed,
  computeFleetTransitProfile,
  computeLiveRemainingEta,
  computeNextTurnStepAU,
  computePreviewEta,
  formatEtaBadge,
  formatSpaceCoordLabel,
  getBodyCoordsAU,
  getFleetPositionAU,
  getPrimaryStarMassSolar,
  isFleetInTransit,
  predictBodyCoordsAU,
} from '../sim/fleetTransit';
import { canFleetMoveToBody } from '../sim/habitabilityRules';
import type { GameState, SpaceCoord, WorldBody } from '../sim/types';

export interface GameSystemOrrery3DProps {
  state: GameState;
  isPlaying: boolean;
  speed: 1 | 2 | 4;
  continuousFrameRef: React.MutableRefObject<ContinuousSimFrame>;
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
  onRightClickSpace: (coord: SpaceCoord, opts?: { appendWaypoint?: boolean }) => void;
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
  continuousFrameRef,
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
  onRightClickSpace,
  onOpenBodySurface,
}: GameSystemOrrery3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredBody, setHoveredBody] = useState<HoveredSystemBody | null>(null);
  const [trackedBodyId, setTrackedBodyId] = useState<string | null>(null);
  const [synodicFrame, setSynodicFrame] = useState<SynodicFrameStatus | null>(null);
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const didMarqueeRef = useRef(false);

  const player = useMemo(() => state.factions.find((f) => f.isPlayer)!, [state.factions]);
  const starMassSolar = useMemo(() => getPrimaryStarMassSolar(state), [state.starSystem]);

  // Capture each body's month-0 Keplerian elements once per star system so blueprint orbits stay
  // in exact 1:1 3D lockstep with GameState planets (including eccentricity & inclination).
  const month0Angles = useMemo(() => {
    const map = new Map<
      string,
      {
        angle: number;
        speedPerMonth: number;
        ecc: number;
        incDeg: number;
        omegaNodeDeg: number;
        argPeriDeg: number;
      }
    >();
    for (const b of state.bodies) {
      if (b.sourceMoonIdx === undefined) {
        map.set(`${b.sourceZoneIdx}:${b.sourceBodyIdx}`, {
          angle: b.orbitAngleRad - state.month * b.orbitSpeedRadPerMonth,
          speedPerMonth: b.orbitSpeedRadPerMonth,
          ecc: b.orbitEcc ?? 0,
          incDeg: b.orbitIncDeg ?? 0,
          omegaNodeDeg: b.orbitOmegaNodeDeg ?? 0,
          argPeriDeg: b.orbitArgPeriDeg ?? 0,
        });
      }
    }
    return map;
    // Intentionally keyed only on starSystem so the 3D blueprint never rebuilds every tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.starSystem]);

  const blueprint = useMemo(() => {
    const bp = buildSystem3DBlueprint(state.starSystem, scaleMode);
    for (const z of bp.zones) {
      for (const p of z.planets) {
        const ref = month0Angles.get(`${p.zoneIdx}:${p.bodyIdx}`);
        if (ref) {
          p.ecc = ref.ecc;
          p.incDeg = ref.incDeg;
          p.omegaNodeDeg = ref.omegaNodeDeg;
          p.argPeriDeg = ref.argPeriDeg;
          p.initialMeanAnomaly = ref.angle;
          p.angularSpeedRadPerYr = ref.speedPerMonth * 12;
          p.orbitPositions = buildOrbitLinePositions(
            p.orbitRadiusScene,
            p.ecc,
            p.incDeg,
            p.omegaNodeDeg,
            p.argPeriDeg,
            128
          );
        }
      }
    }
    return bp;
  }, [state.starSystem, scaleMode, month0Angles]);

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
      // Pick the highest-priority built modular station (O'Neill > Stanford Torus > multi-bay Truss)
      const builtSlots = body.orbitalZone.slots.filter(
        (s) => s.ownerFactionId === ownerId && !s.construction && s.module && ((s.bays && s.bays.length > 0) || s.chassis === 'stanford_torus' || s.chassis === 'oneill_cylinder')
      );
      const priorityScore = (ch?: string) =>
        ch === 'oneill_cylinder' ? 3 : ch === 'stanford_torus' ? 2 : 1;
      builtSlots.sort((a, b) => priorityScore(b.chassis) - priorityScore(a.chassis));
      const heroSlot = builtSlots[0];
      return {
        empire: factionEmpires[ownerId],
        key: body.id,
        designation: inferDesignation(body, ownerId),
        ...(heroSlot
          ? {
              customStation: {
                chassis: heroSlot.chassis ?? 'orbital',
                bays: heroSlot.bays ?? [],
                spinRadiusM: heroSlot.spinRadiusM,
                spinRpm: heroSlot.spinRpm,
              },
            }
          : {}),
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
    const map = new Map<string, Array<{ targetBodyId?: string | null; targetSpacePos?: SpaceCoord | null }>>();
    for (const o of state.pendingOrders) {
      if (o.kind === 'move_fleet') {
        const ref = { targetBodyId: o.targetBodyId ?? null, targetSpacePos: o.targetSpacePos ?? null };
        if (o.appendWaypoint) {
          const arr = map.get(o.fleetId) ?? [];
          arr.push(ref);
          map.set(o.fleetId, arr);
        } else {
          map.set(o.fleetId, [ref]);
        }
      }
    }
    return map;
  }, [state.pendingOrders]);

  const shipMarkers = useMemo<System3DShipMarker[]>(() => {
    const bodyMap = new Map(state.bodies.map((b) => [b.id, b]));
    const factionMap = new Map(state.factions.map((f) => [f.id, f]));
    const stationedByBody = new Map<string, number>();

    for (const fl of state.fleets) {
      if (fl.bodyId && !fl.targetBodyId && !fl.targetSpacePos) {
        stationedByBody.set(fl.bodyId, (stationedByBody.get(fl.bodyId) ?? 0) + 1);
      }
    }

    const slotCursor = new Map<string, number>();
    return state.fleets.map((fl) => {
      const originBody = fl.bodyId ? bodyMap.get(fl.bodyId) ?? null : null;
      const targetBody = fl.targetBodyId ? bodyMap.get(fl.targetBodyId) ?? null : null;
      const inTransit = isFleetInTransit(fl);
      const queuedLegs = queuedMoveByFleetId.get(fl.id) ?? [];
      const firstQueued = !inTransit && queuedLegs.length > 0 ? queuedLegs[0] : null;
      const firstQueuedBody = firstQueued?.targetBodyId ? bodyMap.get(firstQueued.targetBodyId) ?? null : null;
      const firstQueuedSpace = !firstQueuedBody && firstQueued?.targetSpacePos ? firstQueued.targetSpacePos : null;

      const waypointRefs: System3DWaypointRef[] = [];
      for (const wp of fl.waypoints ?? []) {
        if (wp.kind === 'body') {
          const b = bodyMap.get(wp.bodyId);
          if (b) waypointRefs.push({ bodyKey: bodyKeyFor(b), spaceAU: null });
        } else {
          waypointRefs.push({ bodyKey: null, spaceAU: { xAU: wp.xAU, zAU: wp.zAU } });
        }
      }
      const queuedTail = inTransit ? queuedLegs : queuedLegs.slice(1);
      for (const q of queuedTail) {
        if (q.targetBodyId) {
          const b = bodyMap.get(q.targetBodyId);
          if (b) waypointRefs.push({ bodyKey: bodyKeyFor(b), spaceAU: null });
        } else if (q.targetSpacePos) {
          waypointRefs.push({ bodyKey: null, spaceAU: q.targetSpacePos });
        }
      }

      const faction = factionMap.get(fl.factionId);
      const speedInfo = computeDynamicShipSpeed(fl, faction, state.bodies, { targetBody });
      const liveEta = inTransit ? computeLiveRemainingEta(fl, state) : null;
      const nextStep = inTransit ? computeNextTurnStepAU(fl, state) : null;
      const originAU = getFleetPositionAU(fl, state.bodies);

      // Solve the EXACT same 3D intercept arc for queued WEGO routes so the yellow dashed
      // line, ETA, distance, ghost planet, and 3D tube match the blue hover preview 1:1.
      let queuedInterceptArc = null;
      let routeEtaLabel: string | null = null;
      if (liveEta) {
        const baseEta = formatEtaBadge(liveEta.etaDays, liveEta.remainingDistanceAU);
        routeEtaLabel = targetBody ? `${targetBody.name} · ${baseEta}` : baseEta;
      } else if (firstQueuedBody || firstQueuedSpace) {
        const startT = continuousFrameRef.current?.simTimeMonths ?? state.month;
        const queuedSpeed = computeDynamicShipSpeed(fl, faction, state.bodies, {
          targetBody: firstQueuedBody,
        }).effectiveSpeedAU;
        const liveShip = continuousFrameRef.current?.ships.get(fl.id);
        const startAU: SpaceCoord = liveShip
          ? { xAU: liveShip.xAU, yAU: liveShip.yAU, zAU: liveShip.zAU }
          : originAU;
        if (firstQueuedBody) {
          queuedInterceptArc = solveInterceptTrajectory(
            startAU,
            startT,
            queuedSpeed,
            (tMonths) => predictBodyCoordsAU(firstQueuedBody, state.bodies, tMonths - state.month),
            { starMassSolar }
          );
          routeEtaLabel = `${firstQueuedBody.name} · ${formatEtaBadge(
            queuedInterceptArc.durationDays,
            queuedInterceptArc.arcLengthAU
          )}`;
        } else if (firstQueuedSpace) {
          queuedInterceptArc = solveFixedPointTransfer(
            startAU,
            firstQueuedSpace,
            startT,
            queuedSpeed,
            { starMassSolar }
          );
          routeEtaLabel = formatEtaBadge(
            queuedInterceptArc.durationDays,
            queuedInterceptArc.arcLengthAU
          );
        }
      }

      const idx = fl.bodyId ? slotCursor.get(fl.bodyId) ?? 0 : 0;
      if (fl.bodyId && !inTransit) slotCursor.set(fl.bodyId, idx + 1);
      const design =
        (fl.designId ? state.shipDesigns.find((d) => d.id === fl.designId) : undefined) ??
        state.shipDesigns.find((d) => d.hullId === fl.shipClass);
      const customAssembly = design
        ? design.assembly ??
          buildLegacyShipAssembly(design, {
            primaryHex: '#d4dde8',
            accentHex: faction?.colorHex ?? '#4fa8ff',
            showEmblem: true,
          })
        : undefined;
      const targetAU = targetBody
        ? getBodyCoordsAU(targetBody, state.bodies)
        : fl.targetSpacePos ?? null;
      const estTotalMonths = Math.max(1, fl.transitTotalMonths ?? liveEta?.etaMonths ?? 1);
      const tripProgressFrac =
        inTransit && liveEta
          ? clamp((state.month - (fl.transitStartMonth ?? state.month)) / estTotalMonths, 0, 1)
          : 0;
      const multiMonthTransit = Boolean(inTransit && estTotalMonths > 1);
      const transitProfile =
        inTransit && liveEta
          ? computeFleetTransitProfile(fl, liveEta.remainingDistanceAU, faction, state.bodies, {
              design,
              originAU,
              targetAU: targetAU ?? undefined,
              starMassSolar,
            })
          : null;
      return {
        id: fl.id,
        name: fl.name,
        factionShortName: faction?.shortName ?? fl.factionId,
        colorHex: faction?.colorHex ?? '#eaf1fb',
        shipClass: SHIP_CLASSES[fl.shipClass]?.label ?? fl.shipClass,
        shipClassId: fl.shipClass,
        isFtl: fl.isFtl,
        originBodyKey: inTransit ? null : originBody ? bodyKeyFor(originBody) : null,
        originSpaceAU: inTransit ? originAU : (fl.spacePos ?? null),
        targetBodyKey: targetBody ? bodyKeyFor(targetBody) : null,
        targetSpaceAU: fl.targetSpacePos ?? null,
        nextStepSpaceAU: nextStep?.nextPosCoOrbitedAU ?? nextStep?.nextPosAU ?? null,
        nextPropSpaceAU: nextStep?.nextPosAU ?? null,
        stepMonthFrac: nextStep?.monthFrac ?? 1,
        starMassSolar,
        tickProgress: 0,
        tripProgressFrac,
        multiMonthTransit,
        effectiveSpeedAU: speedInfo.effectiveSpeedAU,
        transitProfile,
        slotIndex: idx,
        slotCount: fl.bodyId ? stationedByBody.get(fl.bodyId) ?? 1 : 1,
        hullPct: (fl.hull / Math.max(1, fl.maxHull)) * 100,
        customAssembly,
        isSelected: selectedFleetIds.includes(fl.id),
        isPlayer: fl.factionId === player.id,
        queuedTargetBodyKey: firstQueuedBody ? bodyKeyFor(firstQueuedBody) : null,
        queuedTargetSpaceAU: firstQueuedSpace,
        queuedInterceptArc,
        queuedTargetName: firstQueuedBody
          ? firstQueuedBody.name
          : firstQueuedSpace
            ? formatSpaceCoordLabel(firstQueuedSpace)
            : null,
        waypointRefs,
        routeEtaLabel,
        transitTargetName: targetBody
          ? targetBody.name
          : fl.targetSpacePos
            ? 'Deep Space'
            : null,
      };
    });
  }, [state, bodyKeyFor, queuedMoveByFleetId, selectedFleetIds, player.id]);

  // Build live cursor WEGO order preview anchored to the selected player fleet(s)
  const bodyByKey = useMemo(() => {
    const map = new Map<string, WorldBody>();
    for (const b of state.bodies) map.set(bodyKeyFor(b), b);
    return map;
  }, [state.bodies, bodyKeyFor]);

  const hoveredBodyKey = useMemo(() => {
    if (!hoveredBody || (hoveredBody.kind !== 'planet' && hoveredBody.kind !== 'moon')) return null;
    if (hoveredBody.bodyKey && bodyByKey.has(hoveredBody.bodyKey)) {
      return hoveredBody.bodyKey;
    }
    const match = state.bodies.find((b) => b.name === hoveredBody.name);
    return match ? bodyKeyFor(match) : null;
  }, [hoveredBody, bodyByKey, state.bodies, bodyKeyFor]);

  const orderPreview = useMemo<System3DOrderPreview | null>(() => {
    const selectedPlayerFleets = state.fleets.filter(
      (f) => f.factionId === player.id && selectedFleetIds.includes(f.id)
    );
    if (selectedPlayerFleets.length === 0) return null;
    const lead = selectedPlayerFleets[0];
    const liveLead = continuousFrameRef.current?.ships.get(lead.id);
    const liveInTransit = liveLead ? liveLead.inTransit : Boolean(lead.targetBodyId || lead.targetSpacePos);
    const leadBody = lead.bodyId ? state.bodies.find((b) => b.id === lead.bodyId) ?? null : null;
    const fromBodyKey = !liveInTransit && leadBody ? bodyKeyFor(leadBody) : null;
    const fromSpaceAU = fromBodyKey
      ? null
      : liveLead
        ? { xAU: liveLead.xAU, zAU: liveLead.zAU }
        : getFleetPositionAU(lead, state.bodies);

    return {
      fromBodyKey,
      fromSpaceAU,
      hoveredBodyKey,
      computeEtaLabel: (targetAU: SpaceCoord, snapKey: string | null) => {
        const targetBody = snapKey ? bodyByKey.get(snapKey) ?? null : null;
        const est = computePreviewEta(selectedPlayerFleets, targetAU, targetBody, state);
        const baseEta = formatEtaBadge(est.etaDays, est.distanceAU);
        return targetBody ? `${targetBody.name} · ${baseEta}` : baseEta;
      },
      computePreview: (targetAU: SpaceCoord, snapKey: string | null) => {
        const targetBody = snapKey ? bodyByKey.get(snapKey) ?? null : null;
        const startT = continuousFrameRef.current?.simTimeMonths ?? state.month;
        const curOriginAU: SpaceCoord = liveLead
          ? { xAU: liveLead.xAU, yAU: liveLead.yAU, zAU: liveLead.zAU }
          : getFleetPositionAU(lead, state.bodies);
        const groupSpeed = computeFleetGroupSpeed(selectedPlayerFleets, player, state.bodies, {
          targetBody,
        }).slowestSpeedAU;

        if (targetBody) {
          const arc = solveInterceptTrajectory(
            curOriginAU,
            startT,
            groupSpeed,
            (tMonths) => predictBodyCoordsAU(targetBody, state.bodies, tMonths - state.month),
            { starMassSolar }
          );
          return {
            label: `${targetBody.name} · ${formatEtaBadge(arc.durationDays, arc.arcLengthAU)}`,
            predictedTargetAU: arc.p1,
            isBodyIntercept: true,
            arc,
          };
        }

        const est = computePreviewEta(selectedPlayerFleets, targetAU, null, state);
        const arc = solveFixedPointTransfer(curOriginAU, targetAU, startT, groupSpeed, {
          starMassSolar,
        });
        const baseEta = formatEtaBadge(arc.durationDays, arc.arcLengthAU);
        const label = `${baseEta}${est.arrivalOrbitalSpeedKms ? ` · ${est.arrivalOrbitalSpeedKms.toFixed(1)} km/s` : ''}`;
        return {
          label,
          predictedTargetAU: targetAU,
          isBodyIntercept: false,
          arc,
        };
      },
    };
  }, [state, selectedFleetIds, player.id, hoveredBodyKey, bodyKeyFor, bodyByKey]);

  const enrichedHoveredBody = useMemo<HoveredSystemBody | null>(() => {
    if (!hoveredBody) return null;
    if (hoveredBody.kind !== 'planet' && hoveredBody.kind !== 'moon') return hoveredBody;
    const targetBody = hoveredBodyKey
      ? bodyByKey.get(hoveredBodyKey) ?? null
      : state.bodies.find((b) => b.name === hoveredBody.name) ?? null;
    const extraBadges: string[] = ['Shift+LMB Lock'];
    if (selectedFleetIds.length > 0 && targetBody) {
      const anyCanMove = selectedFleetIds.some((fid) => {
        const fl = state.fleets.find((f) => f.id === fid && f.factionId === player.id);
        return fl && canFleetMoveToBody(fl.shipClass, targetBody, 'orbit').allowed;
      });
      if (anyCanMove) {
        extraBadges.push('RMB Move · Shift+RMB Waypoint');
      }
    }
    return {
      ...hoveredBody,
      name: targetBody?.name ?? hoveredBody.name,
      badges: [...(hoveredBody.badges ?? []), ...extraBadges],
    };
  }, [hoveredBody, hoveredBodyKey, bodyByKey, selectedFleetIds, state.bodies, state.fleets, player.id]);

  // Shift+Left-drag marquee box selection handlers
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.shiftKey) return;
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
          if (node.dataset.onscreen !== '1') return;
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
  const orreryPlaying = state.tickMode === 'rtwp' ? isPlaying : false;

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
        spinWhilePaused
        speedDaysPerSec={speedDaysPerSec}
        continuousFrameRef={continuousFrameRef}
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
          if (fl && fl.bodyId) {
            onSelectBody(fl.bodyId);
            setTrackedBodyId(fl.bodyId);
          }
        }}
        onRightClickEntity={(ent, opts) => {
          const hit = findBodyByEntity(ent);
          if (hit) onRightClickBody(hit.id, { appendWaypoint: Boolean(opts?.shiftKey) });
        }}
        onRightClickSpace={(coord, opts) => {
          onRightClickSpace(coord, { appendWaypoint: Boolean(opts?.shiftKey) });
        }}
        orderPreview={orderPreview}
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
        onLockEntity={(ent) => {
          if (didMarqueeRef.current) {
            didMarqueeRef.current = false;
            return;
          }
          const hit = findBodyByEntity(ent);
          if (hit) {
            onSelectBody(hit.id);
            setTrackedBodyId(hit.id);
          }
        }}
        onSynodicFrameChange={setSynodicFrame}
        onClearTrack={() => setTrackedBodyId(null)}
        getPlanetClaimInfo={getPlanetClaimInfo}
      />

      {synodicFrame && (
        <div
          data-testid="synodic-frame-pill"
          className="fixed top-[88px] left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-2.5 py-1 rounded-full border border-line-strong bg-surface/85 backdrop-blur-md shadow-lg font-mono text-[10.5px] text-ink select-none"
        >
          <Lock className="size-3 text-accent shrink-0" />
          <span className="whitespace-nowrap">
            {(bodyByKey.get(synodicFrame.bodyKey)?.name ?? synodicFrame.planetLabel)}–{synodicFrame.primaryLabel ?? 'Sun'} Frame
          </span>
          <span className="px-1.5 py-0.5 rounded-sm bg-fill-2 text-[9px] uppercase tracking-wider text-ink-3">
            {synodicFrame.mode === 'locked' ? 'LOCKED' : 'AUTO'}
          </span>
          {synodicFrame.mode === 'locked' && (
            <button
              type="button"
              aria-label="Unlock camera frame"
              onClick={() => setTrackedBodyId(null)}
              className="ml-0.5 p-0.5 rounded-sm text-ink-3 hover:text-ink hover:bg-fill-2 transition-colors"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
      )}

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
