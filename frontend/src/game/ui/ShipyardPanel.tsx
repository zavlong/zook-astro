/**
 * Zook Astro: Early Space Age — Modular Fleets & Shipyard Panel
 *
 * Lives inside `FloatingToolDrawer` when the Fleets/Shipyard icon is active.
 * Three clear tabs:
 * - `Active`: live fleets (with inline `Upgrade` pill when ready)
 * - `Build Ships`: one-click construction at any owned Spaceport or Orbital Shipyard
 * - `Upgrade`: retrofit fleets to Mk II–IV or saved custom `ShipDesign` templates
 */

import {
  ArrowUpCircle,
  Crosshair,
  Gauge,
  Hammer,
  Heart,
  Lock,
  Rocket,
  Swords,
  Wrench,
  X,
} from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { cx } from '../../core/utils/cx';
import { DAYS_PER_MONTH } from '../../sim/propulsion';
import { SHIP_CLASS_LIST, SHIP_CLASSES } from '../sim/catalog';
import { getHullBadge } from '../sim/designerCatalog';
import { canAfford } from '../sim/economyTick';
import {
  computeDynamicShipSpeed,
  computeLiveRemainingEta,
  formatEtaBadge,
  formatSpaceCoordLabel,
  formatSpeedAU,
  isFleetInTransit,
} from '../sim/fleetTransit';
import { canBuildShipAtBody } from '../sim/habitabilityRules';
import { getAvailableResourcesForBodyOrbital } from '../sim/localLogistics';
import {
  evaluateFleetUpgrade,
  formatShipTier,
  listPlayerShipyards,
} from '../sim/shipRefit';
import type { GameOrderDraft, GameState } from '../sim/types';
import { ResourceCostStrip } from './ResourceIcons';

export type FleetsDrawerTab = 'active' | 'build' | 'upgrade';

export interface ShipyardPanelProps {
  state: GameState;
  tab: FleetsDrawerTab;
  selectedYardBodyId: string | null;
  selectedFleetIds: readonly string[];
  onChangeTab: (tab: FleetsDrawerTab) => void;
  onChangeYardBodyId: (bodyId: string) => void;
  onSelectAndFocusFleet: (fleetId: string) => void;
  onSelectBody: (bodyId: string) => void;
  onQueueOrder: (order: GameOrderDraft) => void;
  onCancelOrder: (orderId: string) => void;
  onOpenShipDesigner: () => void;
}

function buildDaysLabel(months: number): string {
  return `${Math.max(1, Math.round(months * DAYS_PER_MONTH))} d`;
}

export function ShipyardPanel({
  state,
  tab,
  selectedYardBodyId,
  selectedFleetIds,
  onChangeTab,
  onChangeYardBodyId,
  onSelectAndFocusFleet,
  onSelectBody,
  onQueueOrder,
  onCancelOrder,
  onOpenShipDesigner,
}: ShipyardPanelProps) {
  const player = state.factions.find((f) => f.isPlayer)!;
  const bodyById = Object.fromEntries(state.bodies.map((b) => [b.id, b]));
  const factionById = Object.fromEntries(state.factions.map((f) => [f.id, f]));
  const playerFleets = state.fleets.filter((f) => f.factionId === player.id);

  const yards = listPlayerShipyards(state);
  const activeYard =
    yards.find((y) => y.bodyId === selectedYardBodyId) ?? yards[0] ?? null;
  const activeYardBody = activeYard ? bodyById[activeYard.bodyId] ?? null : null;

  const activeQueue = state.shipQueue.filter((sq) => sq.factionId === player.id);
  const pendingBuilds = state.pendingOrders.filter(
    (o): o is Extract<GameState['pendingOrders'][number], { kind: 'build_ship' }> =>
      o.kind === 'build_ship' && o.factionId === player.id
  );
  const totalQueued = activeQueue.length + pendingBuilds.length;

  const upgradeEvals = playerFleets.map((fl) => ({
    fleet: fl,
    eval: evaluateFleetUpgrade(fl, state),
  }));
  const readyUpgrades = upgradeEvals.filter((x) => x.eval.canExecuteNow).length;

  return (
    <div className="flex flex-col gap-2.5">
      {/* Segmented Tab Bar */}
      <div
        role="tablist"
        aria-label="Shipyard tabs"
        className="grid grid-cols-3 gap-1 p-0.5 rounded-sm bg-fill-1 border border-line"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'active'}
          onClick={() => onChangeTab('active')}
          className={cx(
            'h-7 px-1.5 rounded-[3px] font-mono text-[9.5px] uppercase flex items-center justify-center gap-1 cursor-pointer transition-colors',
            tab === 'active'
              ? 'bg-signal/20 text-signal border border-signal/40'
              : 'text-ink-3 hover:text-ink border border-transparent'
          )}
        >
          Active
          <span className="text-[8.5px] opacity-80">{playerFleets.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'build'}
          onClick={() => onChangeTab('build')}
          className={cx(
            'h-7 px-1.5 rounded-[3px] font-mono text-[9.5px] uppercase flex items-center justify-center gap-1 cursor-pointer transition-colors',
            tab === 'build'
              ? 'bg-accent/20 text-accent border border-accent/45'
              : 'text-ink-3 hover:text-ink border border-transparent'
          )}
        >
          <Hammer className="size-3 shrink-0" />
          Build
          {totalQueued > 0 && (
            <span className="min-w-[14px] h-[14px] px-0.5 rounded-full bg-accent text-[#060b16] zk-num text-[8px] font-bold flex items-center justify-center">
              {totalQueued}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'upgrade'}
          onClick={() => onChangeTab('upgrade')}
          className={cx(
            'h-7 px-1.5 rounded-[3px] font-mono text-[9.5px] uppercase flex items-center justify-center gap-1 cursor-pointer transition-colors',
            tab === 'upgrade'
              ? 'bg-ok/20 text-ok border border-ok/45'
              : 'text-ink-3 hover:text-ink border border-transparent'
          )}
        >
          <ArrowUpCircle className="size-3 shrink-0" />
          Upgrade
          {readyUpgrades > 0 && (
            <span className="min-w-[14px] h-[14px] px-0.5 rounded-full bg-ok text-[#060b16] zk-num text-[8px] font-bold flex items-center justify-center">
              {readyUpgrades}
            </span>
          )}
        </button>
      </div>

      {/* TAB 1: Active Fleets */}
      {tab === 'active' && (
        <div className="flex flex-col gap-1.5">
          {state.fleets.map((fl) => {
            const faction = factionById[fl.factionId];
            const isPlayerFleet = fl.factionId === player.id;
            const isSelected = selectedFleetIds.includes(fl.id);
            const bodyName = fl.bodyId
              ? bodyById[fl.bodyId]?.name ?? fl.bodyId
              : fl.spacePos
                ? formatSpaceCoordLabel(fl.spacePos)
                : 'Deep Space';
            const targetName = fl.targetBodyId
              ? bodyById[fl.targetBodyId]?.name
              : fl.targetSpacePos
                ? 'Deep Space'
                : null;
            const queuedMove = state.pendingOrders.find(
              (o) => o.kind === 'move_fleet' && o.fleetId === fl.id
            );
            const queuedName =
              queuedMove && queuedMove.kind === 'move_fleet'
                ? queuedMove.targetBodyId
                  ? bodyById[queuedMove.targetBodyId]?.name
                  : 'Deep Space'
                : null;
            const liveEta = isFleetInTransit(fl) ? computeLiveRemainingEta(fl, state) : null;
            const targetBody = fl.targetBodyId ? bodyById[fl.targetBodyId] ?? null : null;
            const speedInfo =
              liveEta?.breakdown ??
              computeDynamicShipSpeed(fl, faction ?? null, state.bodies, { targetBody });
            const remEta = liveEta
              ? formatEtaBadge(liveEta.etaDays, liveEta.remainingDistanceAU)
              : null;
            const hasSpeedPenalty =
              speedInfo.hullDamageFactor < 0.99 ||
              speedInfo.supplyFactor < 0.99 ||
              speedInfo.gravityWellFactor < 0.99;
            const badge = getHullBadge(fl.shipClass);
            const upg = isPlayerFleet ? evaluateFleetUpgrade(fl, state) : null;

            return (
              <div
                key={fl.id}
                className={cx(
                  'rounded-sm border p-2 flex flex-col gap-1 transition-colors',
                  isSelected
                    ? 'border-accent/70 bg-accent/14 shadow-[0_0_10px_rgba(245,184,76,0.16)]'
                    : 'border-line bg-fill-1 hover:bg-fill-2 hover:border-rim'
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelectAndFocusFleet(fl.id)}
                  className="w-full text-left flex flex-col gap-1 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="font-mono text-[9.5px] font-semibold shrink-0"
                        style={{ color: faction?.colorHex ?? '#eaf1fb' }}
                      >
                        {faction?.shortName ?? fl.factionId}
                      </span>
                      <span className="text-[11.5px] font-medium text-ink truncate">{fl.name}</span>
                      {(fl.upgradeTier ?? 1) > 1 && (
                        <span className="font-mono text-[8.5px] text-ok shrink-0">
                          {formatShipTier(fl.upgradeTier)}
                        </span>
                      )}
                    </div>
                    <Badge
                      tone={badge === 'FTL ONLY' ? 'accent' : badge === 'ATMO' ? 'ok' : 'signal'}
                      variant="soft"
                    >
                      {badge}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono text-ink-2">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-flex items-center gap-0.5 text-ok">
                        <Heart className="size-2.5" /> {fl.hull}/{fl.maxHull}
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-danger">
                        <Swords className="size-2.5" /> {fl.attack}
                      </span>
                      <span
                        className={cx('inline-flex items-center gap-0.5', hasSpeedPenalty ? 'text-warn' : 'text-accent')}
                        title={`Base ${formatSpeedAU(speedInfo.baseSpeedAU)} · Effective ${formatSpeedAU(speedInfo.effectiveSpeedAU)}`}
                      >
                        <Gauge className="size-2.5" /> {formatSpeedAU(speedInfo.effectiveSpeedAU)}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-ink-3 truncate max-w-[140px]">
                      <Crosshair className="size-2.5 shrink-0" />
                      {targetName
                        ? `${targetName} · ${remEta ?? ''}`
                        : queuedName
                          ? `⇢ ${queuedName}`
                          : bodyName}
                    </span>
                  </div>
                </button>

                {isPlayerFleet && upg?.option && (upg.canExecuteNow || upg.alreadyQueued) && (
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-line/60">
                    <span className="font-mono text-[9px] text-ok inline-flex items-center gap-1 truncate">
                      <ArrowUpCircle className="size-3 shrink-0" />
                      {upg.alreadyQueued ? `Queued · ${upg.option.label}` : `Ready · ${upg.option.label}`}
                    </span>
                    {!upg.alreadyQueued && (
                      <button
                        type="button"
                        onClick={() =>
                          onQueueOrder({
                            kind: 'upgrade_ship',
                            fleetId: fl.id,
                            targetDesignId: upg.option!.targetDesignId,
                          })
                        }
                        className="px-1.5 py-0.5 rounded-[3px] border border-ok/50 bg-ok/15 text-ok font-mono text-[8.5px] uppercase cursor-pointer hover:bg-ok/25"
                      >
                        Upgrade
                      </button>
                    )}
                  </div>
                )}

                {isPlayerFleet && fl.waypoints.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {fl.waypoints.map((wp, idx) => (
                      <span
                        key={`${fl.id}-wp-${idx}`}
                        className="px-1.5 py-px rounded-full bg-accent/15 border border-accent/35 font-mono text-[8.5px] text-accent"
                      >
                        {idx + 1}. {wp.kind === 'body' ? bodyById[wp.bodyId]?.name ?? wp.bodyId : `${wp.xAU.toFixed(1)}, ${wp.zAU.toFixed(1)} AU`}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          <div className="flex gap-1.5 pt-1">
            <Button
              size="xs"
              variant="primary"
              icon={<Hammer className="size-3" />}
              className="flex-1 justify-center"
              onClick={() => onChangeTab('build')}
            >
              Build Ships
            </Button>
            <Button
              size="xs"
              variant="secondary"
              icon={<Wrench className="size-3" />}
              className="flex-1 justify-center"
              onClick={() => onChangeTab('upgrade')}
            >
              Upgrade Fleets
            </Button>
          </div>
        </div>
      )}

      {/* TAB 2: Build Ships */}
      {tab === 'build' && (
        <div className="flex flex-col gap-2">
          {/* Shipyard selector pills */}
          {yards.length > 0 ? (
            <div className="flex flex-col gap-1">
              <span className="zk-label">Shipyard Location</span>
              <div className="flex flex-wrap gap-1">
                {yards.map((y) => {
                  const selected = activeYard?.bodyId === y.bodyId;
                  const capLabel =
                    y.hasSpaceport && y.hasOrbitalShipyard
                      ? 'ATMO+ORB'
                      : y.hasOrbitalShipyard
                        ? 'ORBITAL'
                        : 'ATMO';
                  return (
                    <button
                      key={y.bodyId}
                      type="button"
                      onClick={() => onChangeYardBodyId(y.bodyId)}
                      className={cx(
                        'px-2 py-1 rounded-sm border font-mono text-[9.5px] flex items-center gap-1.5 cursor-pointer transition-colors',
                        selected
                          ? 'bg-accent/20 text-accent border-accent/55'
                          : 'bg-fill-1 text-ink-2 border-line hover:text-ink hover:bg-fill-2'
                      )}
                    >
                      <span className="font-semibold">{y.bodyName}</span>
                      <span className="text-[8px] opacity-75">{capLabel}</span>
                      {y.queuedCount > 0 && (
                        <span className="px-1 rounded-full bg-accent text-[#060b16] text-[8px] font-bold">
                          {y.queuedCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-sm border border-warn/40 bg-warn/10 p-2.5 flex items-center justify-between gap-2 text-[10.5px]">
              <span className="font-mono text-warn">No Spaceport Owned</span>
              <Button size="xs" variant="primary" onClick={() => onSelectBody(state.homeworldId)}>
                Focus Earth
              </Button>
            </div>
          )}

          {/* Active & Pending Construction Queue */}
          {(activeQueue.length > 0 || pendingBuilds.length > 0) && (
            <div className="rounded-sm border border-accent/35 bg-accent/8 p-2 flex flex-col gap-1">
              <span className="zk-label text-accent">Queue ({totalQueued})</span>
              {pendingBuilds.map((ord) => {
                const def = SHIP_CLASSES[ord.shipClass];
                const dName = ord.designId
                  ? state.shipDesigns.find((d) => d.id === ord.designId)?.name ?? def.label
                  : def.label;
                return (
                  <div
                    key={ord.id}
                    className="flex items-center justify-between gap-2 text-[10px] font-mono text-ink"
                  >
                    <span className="truncate">
                      {dName} · <span className="text-ink-3">{bodyById[ord.bodyId]?.name}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 shrink-0">
                      <span className="text-accent">Queued</span>
                      <button
                        type="button"
                        onClick={() => onCancelOrder(ord.id)}
                        className="text-ink-3 hover:text-danger cursor-pointer"
                        aria-label="Cancel build"
                      >
                        <X className="size-3" />
                      </button>
                    </span>
                  </div>
                );
              })}
              {activeQueue.map((sq) => {
                const def = SHIP_CLASSES[sq.shipClass];
                const dName = sq.designId
                  ? state.shipDesigns.find((d) => d.id === sq.designId)?.name ?? def.label
                  : def.label;
                const daysLeft = Math.max(
                  1,
                  Math.ceil(sq.daysRemaining ?? sq.monthsRemaining * DAYS_PER_MONTH)
                );
                return (
                  <div
                    key={sq.id}
                    className="flex items-center justify-between gap-2 text-[10px] font-mono text-ink-2"
                  >
                    <span className="truncate">
                      {dName} · <span className="text-ink-3">{bodyById[sq.bodyId]?.name}</span>
                    </span>
                    <span className="text-signal shrink-0">{daysLeft} d</span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Custom Saved Designs */}
          {activeYardBody && state.shipDesigns.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="zk-label">Custom Designs</span>
              {state.shipDesigns.map((d) => {
                const gate = canBuildShipAtBody(d.hullId, activeYardBody, player.id, d);
                const def = SHIP_CLASSES[d.hullId];
                const techOk = !def.requiresTech || player.unlockedTechs.includes(def.requiresTech);
                const orbAvail = getAvailableResourcesForBodyOrbital(state, activeYardBody, player.id);
                const afford = canAfford(orbAvail, d.cost);
                const ok = gate.allowed && techOk && afford;
                const isTwrLock = !gate.allowed && Boolean(gate.reason?.includes('TWR') || gate.reason?.includes('Orbital-only'));
                return (
                  <div
                    key={d.id}
                    title={!gate.allowed ? (gate.reason ?? undefined) : undefined}
                    className={cx(
                      'rounded-sm border px-2 py-1.5 flex flex-col gap-1',
                      !gate.allowed
                        ? 'opacity-60 border-line bg-fill-1/60'
                        : 'border-signal/35 bg-signal/8'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex flex-col gap-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-medium text-ink truncate">{d.name}</span>
                          <Badge tone={d.isFtl ? 'accent' : d.canEnterAtmosphere && !isTwrLock ? 'ok' : 'signal'} variant="soft">
                            {isTwrLock ? 'ORBITAL' : d.badge}
                          </Badge>
                        </div>
                        <ResourceCostStrip cost={d.cost} resources={orbAvail} iconSize={10} />
                      </div>
                      <Button
                        size="xs"
                        variant={ok ? 'primary' : 'secondary'}
                        disabled={!ok}
                        title={!gate.allowed ? (gate.reason ?? undefined) : undefined}
                        onClick={() =>
                          onQueueOrder({
                            kind: 'build_ship',
                            bodyId: activeYardBody.id,
                            shipClass: d.hullId,
                            designId: d.id,
                          })
                        }
                      >
                        {!techOk ? (
                          <Lock className="size-3" />
                        ) : !gate.allowed ? (
                          isTwrLock || def.buildLocation === 'orbital_shipyard' ? 'Orbital Only' : 'Need Port'
                        ) : (
                          `Build · ${buildDaysLabel(def.buildMonths)}`
                        )}
                      </Button>
                    </div>
                    {!gate.allowed && gate.reason && (
                      <div
                        data-twr-lock-reason
                        className="font-mono text-[8px] text-amber-300/90 leading-snug"
                      >
                        {gate.reason}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Standard Hull Classes */}
          {activeYardBody && (
            <div className="flex flex-col gap-1">
              <span className="zk-label">Standard Hulls</span>
              {SHIP_CLASS_LIST.map((ship) => {
                const gate = canBuildShipAtBody(ship.id, activeYardBody, player.id);
                const techOk = !ship.requiresTech || player.unlockedTechs.includes(ship.requiresTech);
                const orbAvail = getAvailableResourcesForBodyOrbital(state, activeYardBody, player.id);
                const afford = canAfford(orbAvail, ship.cost);
                const ok = gate.allowed && techOk && afford;
                return (
                  <div
                    key={ship.id}
                    className="rounded-sm border border-line bg-fill-1 px-2 py-1.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex flex-col gap-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-medium text-ink truncate">{ship.label}</span>
                        <Badge
                          tone={ship.isFtl ? 'accent' : ship.canEnterAtmosphere ? 'ok' : 'signal'}
                          variant="soft"
                        >
                          {getHullBadge(ship.id)}
                        </Badge>
                      </div>
                      <ResourceCostStrip cost={ship.cost} resources={orbAvail} iconSize={10} />
                      <div className="flex items-center gap-2 font-mono text-[9px] text-ink-3">
                        <span className="inline-flex items-center gap-0.5"><Heart className="size-2.5 text-ok" />{ship.maxHull}</span>
                        <span className="inline-flex items-center gap-0.5"><Swords className="size-2.5 text-danger" />{ship.attack}</span>
                      </div>
                    </div>
                    <Button
                      size="xs"
                      variant={ok ? 'primary' : 'secondary'}
                      disabled={!ok}
                      onClick={() =>
                        onQueueOrder(
                          ship.isFtl
                            ? { kind: 'start_ftl_vessel', bodyId: activeYardBody.id }
                            : { kind: 'build_ship', bodyId: activeYardBody.id, shipClass: ship.id }
                        )
                      }
                    >
                      {!techOk ? (
                        <Lock className="size-3" />
                      ) : !gate.allowed ? (
                        ship.buildLocation === 'orbital_shipyard' ? 'Need Orb' : 'Need Port'
                      ) : (
                        `Build · ${buildDaysLabel(ship.buildMonths)}`
                      )}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}

          <Button
            size="sm"
            variant="secondary"
            icon={<Rocket className="size-3.5 text-accent" />}
            className="w-full justify-center mt-1"
            onClick={onOpenShipDesigner}
          >
            Open 3D Ship Designer
          </Button>
        </div>
      )}

      {/* TAB 3: Upgrade / Refit Fleets */}
      {tab === 'upgrade' && (
        <div className="flex flex-col gap-1.5">
          {upgradeEvals.map(({ fleet: fl, eval: ev }) => {
            const locName = fl.bodyId
              ? bodyById[fl.bodyId]?.name ?? fl.bodyId
              : isFleetInTransit(fl)
                ? 'In Transit'
                : 'Deep Space';
            const opt = ev.option;
            return (
              <div
                key={fl.id}
                className={cx(
                  'rounded-sm border p-2 flex flex-col gap-1.5',
                  ev.canExecuteNow
                    ? 'border-ok/45 bg-ok/8'
                    : 'border-line bg-fill-1'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectAndFocusFleet(fl.id)}
                    className="min-w-0 text-left cursor-pointer"
                  >
                    <div className="text-[11px] font-medium text-ink truncate">
                      {fl.name}
                      {!/\bMk (?:I|II|III|IV)\b/.test(fl.name) && (
                        <>
                          {' '}
                          <span className="font-mono text-[9px] text-ink-3">
                            {formatShipTier(fl.upgradeTier)}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="font-mono text-[9px] text-ink-3">{locName}</div>
                  </button>
                  {opt ? (
                    <Button
                      size="xs"
                      variant={ev.canExecuteNow ? 'primary' : 'secondary'}
                      disabled={!ev.canExecuteNow}
                      onClick={() =>
                        onQueueOrder({
                          kind: 'upgrade_ship',
                          fleetId: fl.id,
                          targetDesignId: opt.targetDesignId,
                        })
                      }
                    >
                      {ev.canExecuteNow ? `→ ${opt.label}` : ev.reason ?? 'Locked'}
                    </Button>
                  ) : (
                    <Badge tone="ok" variant="soft">MAX</Badge>
                  )}
                </div>

                {opt && (
                  <div className="flex flex-col gap-1 pt-1 border-t border-line/60">
                    <div className="flex items-center justify-between gap-2">
                      <ResourceCostStrip cost={opt.cost} resources={player.resources} iconSize={10} />
                      <div className="flex items-center gap-1.5 font-mono text-[9px] text-ok shrink-0">
                        {opt.deltaHull > 0 && <span>+{opt.deltaHull} HP</span>}
                        {opt.deltaAttack > 0 && <span>+{opt.deltaAttack} ATK</span>}
                        {opt.deltaSpeedAU > 0 && <span>+{opt.deltaSpeedAU.toFixed(2)}</span>}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          <Button
            size="sm"
            variant="secondary"
            icon={<Rocket className="size-3.5 text-accent" />}
            className="w-full justify-center mt-1"
            onClick={onOpenShipDesigner}
          >
            Create Design in 3D Designer
          </Button>
        </div>
      )}
    </div>
  );
}
