/**
 * Zook Astro: Early Space Age — Stellaris-Style Right-Side Outliner
 *
 * Compact collapsible HUD panel anchored along the right edge (clearing the
 * two-row `GameTopBar` above and `MapModeDock` + sliders below) listing:
 *   1. Planets / Colonies (with optional toggle to show all system worlds)
 *   2. Ships / Fleets (live Orbit / Transit ETA / Colonize status & hull bar)
 *   3. Stations (Orbital & Aerostat slots)
 *   4. Active Construction (Shipyard queue & building tiles/stations)
 */

import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Globe,
  Hammer,
  Orbit,
  PanelRightClose,
  PanelRightOpen,
  Rocket,
} from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { AEROSTAT_MODULES, ORBITAL_MODULES, SHIP_CLASSES } from '../sim/catalog';
import { getHullBadge } from '../sim/designerCatalog';
import {
  computeLiveRemainingEta,
  isFleetInTransit,
} from '../sim/fleetTransit';
import { evaluateEarthStarvationStatus, hasActiveSpaceElevator } from '../sim/spaceElevator';
import { getTileSphereLeader } from '../sim/sphereOfInfluence';
import {
  HABITAT_COLONY_POP_THRESHOLD,
  STATION_CORE_DEFS,
  computeSpinGravityG,
} from '../sim/stationHabitat';
import type { GameState, WorldBody } from '../sim/types';
import type { CenterView } from './GameTopBar';

export interface StellarisOutlinerProps {
  state: GameState;
  selectedBodyId: string;
  selectedFleetIds: readonly string[];
  centerView: CenterView;
  onSelectBody: (bodyId: string) => void;
  onOpenSurface: (bodyId: string) => void;
  onSelectFleet: (fleetId: string) => void;
  onSelectOrbitalSlot: (bodyId: string, slotIndex: number) => void;
  onSelectAerostatSlot: (bodyId: string, slotIndex: number) => void;
  onOpenShipyard: (bodyId?: string, tab?: 'active' | 'build' | 'upgrade') => void;
}

interface OutlinerBodyEntry {
  body: WorldBody;
  ownedTiles: number;
  pendingClaims: number;
  orbitalCount: number;
  aerostatCount: number;
  buildingCount: number;
  hasPresence: boolean;
}

function SectionHeader({
  label,
  count,
  icon,
  expanded,
  onToggle,
}: {
  label: string;
  count: number;
  icon: React.ReactNode;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      className="w-full px-2 py-1 flex items-center justify-between gap-1.5 text-[9.5px] font-mono uppercase tracking-[0.06em] text-ink-2 bg-fill-1/80 hover:bg-fill-2 border-y border-line/80 cursor-pointer transition-colors"
    >
      <span className="inline-flex items-center gap-1.5 min-w-0">
        {expanded ? (
          <ChevronDown className="size-3 text-ink-3 shrink-0" />
        ) : (
          <ChevronRight className="size-3 text-ink-3 shrink-0" />
        )}
        {icon}
        <span className="truncate">{label}</span>
      </span>
      <span className="zk-num text-[9px] text-ink-3 shrink-0">{count}</span>
    </button>
  );
}

export function StellarisOutliner({
  state,
  selectedBodyId,
  selectedFleetIds,
  centerView,
  onSelectBody,
  onOpenSurface,
  onSelectFleet,
  onSelectOrbitalSlot,
  onSelectAerostatSlot,
  onOpenShipyard,
}: StellarisOutlinerProps) {
  const [open, setOpen] = useState(true);
  const [planetsOpen, setPlanetsOpen] = useState(true);
  const [homeworldOpen, setHomeworldOpen] = useState(true);
  const [shipsOpen, setShipsOpen] = useState(true);
  const [stationsOpen, setStationsOpen] = useState(true);
  const [buildsOpen, setBuildsOpen] = useState(true);
  const [showAllWorlds, setShowAllWorlds] = useState(false);

  const player = state.factions.find((f) => f.isPlayer)!;
  const bodyById = useMemo(
    () => Object.fromEntries(state.bodies.map((b) => [b.id, b])),
    [state.bodies]
  );

  const bodyEntries = useMemo<OutlinerBodyEntry[]>(() => {
    const entries: OutlinerBodyEntry[] = state.bodies.map((body) => {
      let ownedTiles = 0;
      let pendingClaims = 0;
      let buildingCount = 0;
      for (const c of body.voronoiCells) {
        if (c.ownerFactionId === player.id) ownedTiles++;
        if (c.pendingClaim?.factionId === player.id) pendingClaims++;
        if (c.construction?.factionId === player.id) buildingCount++;
      }
      const orbitalCount = body.orbitalZone.slots.filter((s) => s.ownerFactionId === player.id).length;
      const aerostatCount = body.aerostatSlots.filter((s) => s.ownerFactionId === player.id).length;
      const slotBuilding =
        body.orbitalZone.slots.filter((s) => s.ownerFactionId === player.id && s.construction).length +
        body.aerostatSlots.filter((s) => s.ownerFactionId === player.id && s.construction).length;
      buildingCount += slotBuilding;
      const hasPresence = ownedTiles > 0 || pendingClaims > 0 || orbitalCount > 0 || aerostatCount > 0;
      return { body, ownedTiles, pendingClaims, orbitalCount, aerostatCount, buildingCount, hasPresence };
    });

    entries.sort((a, b) => {
      if (a.body.isHomeworld !== b.body.isHomeworld) return a.body.isHomeworld ? -1 : 1;
      if (a.hasPresence !== b.hasPresence) return a.hasPresence ? -1 : 1;
      if (a.ownedTiles !== b.ownedTiles) return b.ownedTiles - a.ownedTiles;
      return a.body.orbitAU - b.body.orbitAU;
    });
    return entries;
  }, [state.bodies, player.id]);

  const homeworldEntry = useMemo(
    () => bodyEntries.find((e) => e.body.isHomeworld) ?? null,
    [bodyEntries]
  );
  const offworldEntries = useMemo(
    () => bodyEntries.filter((e) => !e.body.isHomeworld),
    [bodyEntries]
  );
  const offworldColonies = useMemo(
    () => offworldEntries.filter((e) => e.hasPresence),
    [offworldEntries]
  );
  const visibleBodies = showAllWorlds ? offworldEntries : offworldColonies;
  const colonyEntries = offworldColonies;
  const avgHomeReservePct = Math.round(
    ((state.homeworldDepletion.lanthanideReserveFrac +
      state.homeworldDepletion.actinideReserveFrac +
      state.homeworldDepletion.nobleGasReserveFrac) /
      3) *
      100
  );

  const playerFleets = useMemo(
    () => state.fleets.filter((f) => f.factionId === player.id),
    [state.fleets, player.id]
  );

  const playerStations = useMemo(() => {
    const list: Array<{
      key: string;
      kind: 'orbital' | 'aerostat';
      body: WorldBody;
      slotIndex: number;
      label: string;
      coreLabel: string;
      monthsRem: number;
      expansionMonthsRem: number;
      population: number;
      popCap: number;
      habitability: number;
      spinG: number;
      isHabitatColony: boolean;
    }> = [];
    for (const body of state.bodies) {
      for (const s of body.orbitalZone.slots) {
        if (s.ownerFactionId !== player.id) continue;
        const modLabel = s.module ? ORBITAL_MODULES[s.module].shortLabel : 'Orbital';
        const core = STATION_CORE_DEFS[s.chassis ?? 'orbital'] ?? STATION_CORE_DEFS.orbital;
        const popCap = s.popCap ?? 0;
        const spinG =
          core.supportsSpin && s.spinRadiusM && s.spinRpm
            ? computeSpinGravityG(s.spinRadiusM, s.spinRpm)
            : 0;
        list.push({
          key: `orb-${body.id}-${s.slotIndex}`,
          kind: 'orbital',
          body,
          slotIndex: s.slotIndex,
          label: s.designName || modLabel,
          coreLabel: core.shortLabel,
          monthsRem: s.construction?.monthsRemaining ?? 0,
          expansionMonthsRem: s.expansion?.monthsRemaining ?? 0,
          population: s.population ?? 0,
          popCap,
          habitability: s.habitability ?? 0,
          spinG,
          isHabitatColony: popCap >= HABITAT_COLONY_POP_THRESHOLD,
        });
      }
      for (const s of body.aerostatSlots) {
        if (s.ownerFactionId !== player.id) continue;
        const modLabel = s.module ? AEROSTAT_MODULES[s.module].shortLabel : 'Aerostat';
        const popCap = s.popCap ?? 0;
        list.push({
          key: `aero-${body.id}-${s.slotIndex}`,
          kind: 'aerostat',
          body,
          slotIndex: s.slotIndex,
          label: s.designName || modLabel,
          coreLabel: 'Aerostat',
          monthsRem: s.construction?.monthsRemaining ?? 0,
          expansionMonthsRem: s.expansion?.monthsRemaining ?? 0,
          population: s.population ?? 0,
          popCap,
          habitability: s.habitability ?? 0,
          spinG: body.gravityG,
          isHabitatColony: popCap >= HABITAT_COLONY_POP_THRESHOLD,
        });
      }
    }
    return list;
  }, [state.bodies, player.id]);

  const habitatColonies = useMemo(
    () => playerStations.filter((st) => st.isHabitatColony),
    [playerStations]
  );
  const industrialStations = useMemo(
    () => playerStations.filter((st) => !st.isHabitatColony),
    [playerStations]
  );

  const activeBuilds = useMemo(() => {
    const items: Array<{
      key: string;
      label: string;
      sub: string;
      eta: string;
      onClick: () => void;
    }> = [];
    for (const sq of state.shipQueue) {
      if (sq.factionId !== player.id) continue;
      const bodyName = bodyById[sq.bodyId]?.name ?? 'Yard';
      const dRem = sq.daysRemaining !== undefined ? Math.ceil(sq.daysRemaining) : Math.ceil(sq.monthsRemaining * 30);
      items.push({
        key: `sq-${sq.id}`,
        label: SHIP_CLASSES[sq.shipClass].label,
        sub: bodyName,
        eta: `${Math.max(1, dRem)}d`,
        onClick: () => onOpenShipyard(sq.bodyId, 'active'),
      });
    }
    for (const body of state.bodies) {
      for (const c of body.voronoiCells) {
        if (c.construction?.factionId !== player.id) continue;
        items.push({
          key: `cell-${c.id}`,
          label: c.name,
          sub: `${body.name} · District`,
          eta: `${c.construction.monthsRemaining}m`,
          onClick: () => onOpenSurface(body.id),
        });
      }
    }
    return items;
  }, [state.shipQueue, state.bodies, bodyById, player.id, onOpenShipyard, onOpenSurface]);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Expand outliner"
        className="pointer-events-auto zk-glass fixed right-3 top-[92px] z-20 inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-rim/90 bg-[rgb(6_10_18/0.82)] hover:bg-[rgb(10_16_28/0.92)] backdrop-blur-md shadow-zk-2 font-mono text-[9.5px] uppercase tracking-[0.06em] text-ink-2 hover:text-ink cursor-pointer"
      >
        <PanelRightOpen className="size-3.5 text-accent" />
        <span>Outliner</span>
        <span className="text-ink-3 zk-num">{colonyEntries.length}·{playerFleets.length}</span>
      </button>
    );
  }

  return (
    <aside
      aria-label="Empire outliner"
      className="pointer-events-auto zk-glass fixed right-3 top-[92px] z-20 w-[232px] max-h-[calc(100vh-236px)] rounded-md border border-rim/90 bg-[rgb(6_10_18/0.82)] backdrop-blur-md shadow-zk-2 flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="shrink-0 h-7 px-2 flex items-center justify-between border-b border-rim/80">
        <span className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em] text-accent">
          Outliner
        </span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          title="Collapse outliner"
          aria-label="Collapse outliner"
          className="size-5 rounded-xs flex items-center justify-center text-ink-3 hover:text-ink hover:bg-fill-2 cursor-pointer"
        >
          <PanelRightClose className="size-3" />
        </button>
      </div>

      {/* Scrollable Sections */}
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
        {/* 1. Space Colonies (Off-World Primary Focus) */}
        <SectionHeader
          label="Space Colonies"
          count={offworldColonies.length}
          icon={<Globe className="size-3 text-signal shrink-0" />}
          expanded={planetsOpen}
          onToggle={() => setPlanetsOpen((v) => !v)}
        />
        {planetsOpen && (
          <div className="flex flex-col py-0.5">
            {visibleBodies.length === 0 ? (
              <div className="px-2.5 py-1.5 font-mono text-[8.5px] text-ink-3 leading-snug">
                No off-world colonies yet — expand to Moon, Mars, or Mercury poles.
              </div>
            ) : (
              visibleBodies.map((entry) => {
                const { body, ownedTiles, pendingClaims, orbitalCount, aerostatCount, buildingCount } = entry;
                const isSel = body.id === selectedBodyId;
                const stationCnt = orbitalCount + aerostatCount;
                return (
                  <div
                    key={body.id}
                    className={cx(
                      'group flex items-center justify-between gap-1 px-2 py-1 text-[10.5px] transition-colors',
                      isSel ? 'bg-accent/18 border-l-2 border-accent' : 'hover:bg-fill-2/70 border-l-2 border-transparent'
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectBody(body.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={cx(
                            'size-1.5 rounded-full shrink-0',
                            entry.hasPresence ? 'bg-signal' : 'bg-ink-3/50'
                          )}
                        />
                        <span className={cx('font-medium truncate', isSel ? 'text-accent' : 'text-ink')}>
                          {body.name}
                        </span>
                        {buildingCount > 0 && (
                          <span className="size-1.5 rounded-full bg-warn shrink-0" title={`${buildingCount} building`} />
                        )}
                      </div>
                      <div className="font-mono text-[8.5px] text-ink-3 pl-3 truncate">
                        {ownedTiles > 0 ? `${ownedTiles} tile${ownedTiles === 1 ? '' : 's'}` : entry.hasPresence ? 'Presence' : body.kind === 'moon' ? 'Moon' : body.kind === 'belt_dwarf' ? 'Dwarf' : `${body.orbitAU.toFixed(1)} AU`}
                        {stationCnt > 0 && ` · ${stationCnt} stn`}
                        {pendingClaims > 0 && ` · ${pendingClaims} pend`}
                      </div>
                    </button>
                    {!body.isGasOrIceGiant && (
                      <button
                        type="button"
                        title={`Open ${body.name} Surface view`}
                        aria-label={`Open ${body.name} surface`}
                        onClick={() => onOpenSurface(body.id)}
                        className={cx(
                          'size-5 rounded-xs flex items-center justify-center shrink-0 cursor-pointer transition-opacity',
                          centerView === 'surface' && isSel
                            ? 'text-signal bg-signal/15 opacity-100'
                            : 'text-ink-3 hover:text-signal hover:bg-signal/15 opacity-60 group-hover:opacity-100'
                        )}
                      >
                        <Globe className="size-3" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
            <button
              type="button"
              onClick={() => setShowAllWorlds((v) => !v)}
              className="mx-1.5 my-1 h-5 rounded-xs border border-line/80 bg-fill-1/60 hover:bg-fill-2 font-mono text-[8.5px] uppercase tracking-[0.04em] text-ink-3 hover:text-ink cursor-pointer"
            >
              {showAllWorlds ? 'Colonies Only' : `Show All Worlds (${offworldEntries.length})`}
            </button>
          </div>
        )}

        {/* 1b. Homeworld (Macro) — Separate Collapsible Section Below Space Colonies */}
        {homeworldEntry && (
          <div data-outliner-homeworld-section className="flex flex-col">
            <SectionHeader
              label="Homeworld (Macro)"
              count={homeworldEntry.ownedTiles}
              icon={<Globe className="size-3 text-ok shrink-0" />}
              expanded={homeworldOpen}
              onToggle={() => setHomeworldOpen((v) => !v)}
            />
            {homeworldOpen && (() => {
              const { body, ownedTiles, orbitalCount, aerostatCount, buildingCount } = homeworldEntry;
              const isSel = body.id === selectedBodyId;
              const stationCnt = orbitalCount + aerostatCount;
              const sphereLedCount = body.voronoiCells.filter(
                (c) => c.isUnalignedSovereign && getTileSphereLeader(c) === player.id
              ).length;
              const elevActive = hasActiveSpaceElevator(body, player.id);
              const starvation = evaluateEarthStarvationStatus(state, player.id);
              return (
                <div
                  className={cx(
                    'group flex items-center justify-between gap-1 px-2 py-1 text-[10.5px] transition-colors',
                    isSel ? 'bg-accent/18 border-l-2 border-accent' : 'hover:bg-fill-2/70 border-l-2 border-transparent'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => onSelectBody(body.id)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="size-1.5 rounded-full shrink-0 bg-ok" />
                      <span className={cx('font-medium truncate', isSel ? 'text-accent' : 'text-ink')}>
                        {body.name}
                      </span>
                      {elevActive && (
                        <span className="px-1 rounded-[2px] bg-[#22d3ee]/20 text-[#22d3ee] font-mono text-[7px] uppercase shrink-0">
                          ELEV
                        </span>
                      )}
                      {buildingCount > 0 && (
                        <span className="size-1.5 rounded-full bg-warn shrink-0" title={`${buildingCount} building`} />
                      )}
                    </div>
                    <div className="font-mono text-[8.5px] text-ink-3 pl-3 truncate">
                      {ownedTiles} {ownedTiles === 1 ? 'city' : 'cities'}
                      {sphereLedCount > 0 && ` · ${sphereLedCount} sph`}
                      {stationCnt > 0 && ` · ${stationCnt} stn`}
                      {` · Res ${avgHomeReservePct}%`}
                    </div>
                    {starvation.summary && (
                      <div
                        data-earth-starvation-badge
                        className={cx(
                          'font-mono text-[8px] pl-3 truncate',
                          starvation.warningLevel === 'starving' ? 'text-danger' : 'text-warn'
                        )}
                      >
                        {starvation.summary}
                      </div>
                    )}
                  </button>
                  <button
                    type="button"
                    title={`Open ${body.name} Surface view`}
                    aria-label={`Open ${body.name} surface`}
                    onClick={() => onOpenSurface(body.id)}
                    className={cx(
                      'size-5 rounded-xs flex items-center justify-center shrink-0 cursor-pointer transition-opacity',
                      centerView === 'surface' && isSel
                        ? 'text-signal bg-signal/15 opacity-100'
                        : 'text-ink-3 hover:text-signal hover:bg-signal/15 opacity-60 group-hover:opacity-100'
                    )}
                  >
                    <Globe className="size-3" />
                  </button>
                </div>
              );
            })()}
          </div>
        )}

        {/* 2. Ships / Fleets */}
        <SectionHeader
          label="Ships"
          count={playerFleets.length}
          icon={<Rocket className="size-3 text-signal shrink-0" />}
          expanded={shipsOpen}
          onToggle={() => setShipsOpen((v) => !v)}
        />
        {shipsOpen && (
          <div className="flex flex-col py-0.5">
            {playerFleets.length === 0 ? (
              <div className="px-2.5 py-1.5 font-mono text-[9px] text-ink-3">No active ships</div>
            ) : (
              playerFleets.map((fl) => {
                const isSel = selectedFleetIds.includes(fl.id);
                const inTransit = isFleetInTransit(fl);
                const liveEta = inTransit ? computeLiveRemainingEta(fl, state) : null;
                const destName = fl.targetBodyId
                  ? bodyById[fl.targetBodyId]?.name ?? 'Target'
                  : 'Deep Space';
                const locName = fl.bodyId ? bodyById[fl.bodyId]?.name ?? 'Orbit' : 'Deep Space';
                const hullFrac = fl.maxHull > 0 ? Math.max(0, Math.min(1, fl.hull / fl.maxHull)) : 1;

                let statusText = `Orbit · ${locName}`;
                let statusTone = 'text-ok';
                if (fl.colonizeMission?.holdingOrbit) {
                  statusText = 'Holding Orbit';
                  statusTone = 'text-warn';
                } else if (fl.colonizeMission?.deorbitDaysRemaining) {
                  statusText = `Deploying · ${Math.ceil(fl.colonizeMission.deorbitDaysRemaining)}d`;
                  statusTone = 'text-warn';
                } else if (inTransit) {
                  statusText = liveEta
                    ? `→ ${destName} · ${Math.max(1, Math.round(liveEta.etaDays))}d`
                    : `→ ${destName}`;
                  statusTone = 'text-signal';
                }

                return (
                  <button
                    key={fl.id}
                    type="button"
                    onClick={() => onSelectFleet(fl.id)}
                    className={cx(
                      'w-full px-2 py-1 text-left transition-colors cursor-pointer border-l-2',
                      isSel ? 'bg-accent/18 border-accent' : 'hover:bg-fill-2/70 border-transparent'
                    )}
                  >
                    <div className="flex items-center justify-between gap-1 min-w-0">
                      <span className={cx('text-[10.5px] font-medium truncate', isSel ? 'text-accent' : 'text-ink')}>
                        {fl.name}
                      </span>
                      <span className="font-mono text-[8px] px-1 py-px rounded-xs bg-fill-2 text-ink-3 shrink-0">
                        {getHullBadge(fl.shipClass)}
                      </span>
                    </div>
                    <div className={cx('font-mono text-[8.5px] truncate', statusTone)}>
                      {statusText}
                    </div>
                    {hullFrac < 0.99 && (
                      <div className="mt-0.5 h-[2px] w-full rounded-full bg-fill-3 overflow-hidden">
                        <div
                          className={cx('h-full', hullFrac > 0.5 ? 'bg-ok' : hullFrac > 0.25 ? 'bg-warn' : 'bg-danger')}
                          style={{ width: `${Math.round(hullFrac * 100)}%` }}
                        />
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        )}

        {/* 2.5 Space-Habitat Orbital Colonies (Stanford Torus, O'Neill Cylinder, Habitat Aerostats) */}
        {habitatColonies.length > 0 && (
          <>
            <SectionHeader
              label="Orbital Colonies"
              count={habitatColonies.length}
              icon={<Orbit className="size-3 text-ok shrink-0" />}
              expanded={stationsOpen}
              onToggle={() => setStationsOpen((v) => !v)}
            />
            {stationsOpen && (
              <div className="flex flex-col py-0.5">
                {habitatColonies.map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() =>
                      st.kind === 'orbital'
                        ? onSelectOrbitalSlot(st.body.id, st.slotIndex)
                        : onSelectAerostatSlot(st.body.id, st.slotIndex)
                    }
                    className="w-full px-2 py-1 text-left hover:bg-fill-2/70 cursor-pointer border-l-2 border-ok/50"
                  >
                    <div className="flex items-center justify-between gap-1 min-w-0">
                      <span className="text-[10px] font-medium text-ink truncate">{st.label}</span>
                      {st.monthsRem > 0 ? (
                        <span className="font-mono text-[8px] text-warn shrink-0">Bld {st.monthsRem}m</span>
                      ) : st.expansionMonthsRem > 0 ? (
                        <span className="font-mono text-[8px] text-accent shrink-0">Exp {st.expansionMonthsRem}m</span>
                      ) : (
                        <span className="font-mono text-[8px] text-ok shrink-0">{Math.round(st.habitability * 100)}%</span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-1 font-mono text-[8px] text-ink-3">
                      <span className="truncate">{st.body.name} · {st.coreLabel}</span>
                      <span className="zk-num shrink-0">
                        {st.population > 0 ? `${Math.round(st.population / 1000)}k/` : ''}{Math.round(st.popCap / 1000)}k · {st.spinG.toFixed(2)}g
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {/* 3. Orbital & Aerostat Stations */}
        {industrialStations.length > 0 && (
          <>
            <SectionHeader
              label="Stations"
              count={industrialStations.length}
              icon={<Orbit className="size-3 text-accent shrink-0" />}
              expanded={stationsOpen}
              onToggle={() => setStationsOpen((v) => !v)}
            />
            {stationsOpen && (
              <div className="flex flex-col py-0.5">
                {industrialStations.map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() =>
                      st.kind === 'orbital'
                        ? onSelectOrbitalSlot(st.body.id, st.slotIndex)
                        : onSelectAerostatSlot(st.body.id, st.slotIndex)
                    }
                    className="w-full px-2 py-1 text-left hover:bg-fill-2/70 cursor-pointer border-l-2 border-transparent"
                  >
                    <div className="flex items-center justify-between gap-1 min-w-0">
                      <span className="text-[10px] font-medium text-ink truncate">{st.label}</span>
                      {st.monthsRem > 0 ? (
                        <span className="font-mono text-[8px] text-warn shrink-0">{st.monthsRem}m</span>
                      ) : st.expansionMonthsRem > 0 ? (
                        <span className="font-mono text-[8px] text-accent shrink-0">Exp {st.expansionMonthsRem}m</span>
                      ) : null}
                    </div>
                    <div className="font-mono text-[8.5px] text-ink-3 truncate">
                      {st.body.name} · {st.kind === 'orbital' ? `${st.coreLabel} ${st.slotIndex + 1}` : `AERO ${st.slotIndex + 1}`}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {/* 4. Active Construction */}
        {activeBuilds.length > 0 && (
          <>
            <SectionHeader
              label="Construction"
              count={activeBuilds.length}
              icon={<Hammer className="size-3 text-warn shrink-0" />}
              expanded={buildsOpen}
              onToggle={() => setBuildsOpen((v) => !v)}
            />
            {buildsOpen && (
              <div className="flex flex-col py-0.5">
                {activeBuilds.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={item.onClick}
                    className="w-full px-2 py-1 text-left hover:bg-fill-2/70 cursor-pointer border-l-2 border-transparent"
                  >
                    <div className="flex items-center justify-between gap-1 min-w-0">
                      <span className="text-[10px] font-medium text-ink truncate">{item.label}</span>
                      <span className="font-mono text-[8.5px] text-warn shrink-0">{item.eta}</span>
                    </div>
                    <div className="font-mono text-[8.5px] text-ink-3 truncate">{item.sub}</div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
