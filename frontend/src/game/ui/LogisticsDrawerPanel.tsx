/**
 * Zook Astro: Early Space Age — Automated Trade Routes & Freighter Logistics Drawer
 *
 * Zero-micro trade route builder & monitor:
 *   - Players define Origin Depot -> Destination Depot -> Resource(s) -> Reserve / Target.
 *   - Idle freighters/shuttles/landers are auto-assigned by `tradeRoutes.ts`.
 *   - Optional `Auto-build freighters` toggle queues hulls automatically when none are idle.
 *   - Flags net-negative gravity-well routes clearly with `Net Negative Route (fuel > cargo)`.
 */

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Pause,
  Play,
  Plus,
  Trash2,
  Truck,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { cx } from '../../core/utils/cx';
import { RESOURCE_META } from '../sim/catalog';
import { listFactionTradeDepots, PHYSICAL_RESOURCE_KEYS } from '../sim/localLogistics';
import {
  evaluateTradeRoute,
  type CreateTradeRouteDraft,
} from '../sim/tradeRoutes';
import type { GameResourceKey, GameState, TradeDepotRef } from '../sim/types';
import { ResourceIcon } from './ResourceIcons';

export interface LogisticsDrawerPanelProps {
  state: GameState;
  onCreateRoute: (draft: CreateTradeRouteDraft) => void;
  onToggleRoute: (routeId: string) => void;
  onDeleteRoute: (routeId: string) => void;
  onToggleAutoBuild: (enabled: boolean) => void;
}

const TRADE_RESOURCE_QUICK: readonly GameResourceKey[] = PHYSICAL_RESOURCE_KEYS.filter(
  (k) => k !== 'energy'
);

function parseDepotId(id: string): TradeDepotRef | null {
  if (!id) return null;
  if (id.startsWith('orb:')) {
    return { bodyId: id.slice(4), cellId: null, kind: 'orbital' };
  }
  if (id.startsWith('tile:')) {
    const rest = id.slice(5);
    const sep = rest.indexOf(':');
    if (sep < 0) return null;
    return { bodyId: rest.slice(0, sep), cellId: rest.slice(sep + 1), kind: 'tile' };
  }
  return null;
}

function formatDepotLabel(state: GameState, ref: TradeDepotRef): string {
  const body = state.bodies.find((b) => b.id === ref.bodyId);
  if (!body) return ref.bodyId;
  if (ref.kind === 'orbital' || !ref.cellId) return `${body.name} Orbit`;
  const cell = body.voronoiCells.find((c) => c.id === ref.cellId);
  return cell ? `${body.name} · ${cell.name}` : body.name;
}

export function LogisticsDrawerPanel({
  state,
  onCreateRoute,
  onToggleRoute,
  onDeleteRoute,
  onToggleAutoBuild,
}: LogisticsDrawerPanelProps) {
  const player = state.factions.find((f) => f.isPlayer)!;
  const depots = useMemo(() => listFactionTradeDepots(state, player.id), [state, player.id]);

  const [originId, setOriginId] = useState<string>(() => depots[0]?.id ?? '');
  const [destId, setDestId] = useState<string>(() => depots[1]?.id ?? depots[0]?.id ?? '');
  const [selectedRes, setSelectedRes] = useState<GameResourceKey[]>(['water']);
  const [originReserve, setOriginReserve] = useState(10);
  const [destTarget, setDestTarget] = useState(120);

  const effectiveOriginId = depots.some((d) => d.id === originId) ? originId : (depots[0]?.id ?? '');
  const effectiveDestId = depots.some((d) => d.id === destId)
    ? destId
    : (depots.find((d) => d.id !== effectiveOriginId)?.id ?? effectiveOriginId);

  const previewEval = useMemo(() => {
    const oRef = parseDepotId(effectiveOriginId);
    const dRef = parseDepotId(effectiveDestId);
    if (!oRef || !dRef) return null;
    if (oRef.bodyId === dRef.bodyId && oRef.kind === dRef.kind && oRef.cellId === dRef.cellId) {
      return null;
    }
    return evaluateTradeRoute(
      {
        factionId: player.id,
        origin: oRef,
        destination: dRef,
        resources: selectedRes,
        assignedFleetIds: [],
      },
      state
    );
  }, [effectiveOriginId, effectiveDestId, selectedRes, player.id, state]);

  const routes = (state.tradeRoutes ?? []).filter((r) => r.factionId === player.id);
  const autoBuild = Boolean(state.autoBuildTradeFreighters);
  const activeFreighterCount = state.fleets.filter(
    (f) => f.factionId === player.id && Boolean(f.tradeAssignment)
  ).length;

  const toggleRes = (k: GameResourceKey) => {
    setSelectedRes((prev) =>
      prev.includes(k) ? (prev.length > 1 ? prev.filter((x) => x !== k) : prev) : [...prev, k]
    );
  };

  const canSubmit = Boolean(previewEval && selectedRes.length > 0);

  return (
    <div className="flex flex-col gap-3 text-[10px]">
      {/* Auto-build Freighters Toggle */}
      <div className="rounded-sm border border-line bg-fill-1/80 px-2.5 py-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 font-medium text-ink text-[11px]">
            <Truck className="size-3.5 text-signal shrink-0" />
            <span>Auto-build freighters</span>
          </div>
          <div className="font-mono text-[8.5px] text-ink-3 mt-0.5">
            {routes.length} routes · {activeFreighterCount} assigned hulls
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={autoBuild}
          data-autobuild-freighters-toggle
          onClick={() => onToggleAutoBuild(!autoBuild)}
          className={cx(
            'relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border transition-colors',
            autoBuild ? 'bg-accent/80 border-accent' : 'bg-fill-2 border-rim'
          )}
        >
          <span
            className={cx(
              'pointer-events-none inline-block size-3.5 rounded-full bg-ink shadow transition-transform mt-[2px]',
              autoBuild ? 'translate-x-[18px]' : 'translate-x-[2px]'
            )}
          />
        </button>
      </div>

      {/* New Trade Route Builder */}
      <div className="rounded-sm border border-rim/80 bg-fill-1/75 p-2.5 flex flex-col gap-2">
        <div className="font-mono text-[9px] uppercase tracking-[0.06em] text-ink-3">
          New Automated Route
        </div>

        <label className="flex flex-col gap-0.5">
          <span className="font-mono text-[8.5px] uppercase text-ink-3">Origin Depot</span>
          <select
            aria-label="Origin depot"
            value={effectiveOriginId}
            onChange={(e) => setOriginId(e.target.value)}
            className="h-7 px-1.5 rounded-xs border border-rim bg-[#070d18] text-ink text-[10px] font-mono outline-none focus:border-accent"
          >
            {depots.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-0.5">
          <span className="font-mono text-[8.5px] uppercase text-ink-3">Destination Depot</span>
          <select
            aria-label="Destination depot"
            value={effectiveDestId}
            onChange={(e) => setDestId(e.target.value)}
            className="h-7 px-1.5 rounded-xs border border-rim bg-[#070d18] text-ink text-[10px] font-mono outline-none focus:border-accent"
          >
            {depots.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>

        <div className="flex flex-col gap-1">
          <span className="font-mono text-[8.5px] uppercase text-ink-3">Resources</span>
          <div className="flex flex-wrap gap-1">
            {TRADE_RESOURCE_QUICK.map((rk) => {
              const active = selectedRes.includes(rk);
              return (
                <button
                  key={rk}
                  type="button"
                  data-trade-res={rk}
                  aria-pressed={active}
                  onClick={() => toggleRes(rk)}
                  title={RESOURCE_META[rk].label}
                  className={cx(
                    'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs border font-mono text-[8.5px] cursor-pointer transition-colors',
                    active
                      ? 'border-accent/70 bg-accent/20 text-ink'
                      : 'border-line bg-fill-1 text-ink-3 hover:text-ink hover:border-rim'
                  )}
                >
                  <ResourceIcon resource={rk} size={10} />
                  {RESOURCE_META[rk].shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <label className="flex flex-col gap-0.5">
            <span className="font-mono text-[8px] uppercase text-ink-3">Origin Reserve</span>
            <input
              type="number"
              min={0}
              max={9999}
              value={originReserve}
              onChange={(e) => setOriginReserve(Math.max(0, Number(e.target.value) || 0))}
              className="h-6 px-1.5 rounded-xs border border-rim bg-[#070d18] text-ink zk-num text-[10px]"
            />
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="font-mono text-[8px] uppercase text-ink-3">Dest Target</span>
            <input
              type="number"
              min={10}
              max={9999}
              value={destTarget}
              onChange={(e) => setDestTarget(Math.max(10, Number(e.target.value) || 10))}
              className="h-6 px-1.5 rounded-xs border border-rim bg-[#070d18] text-ink zk-num text-[10px]"
            />
          </label>
        </div>

        {previewEval && (
          <div className="rounded-xs border border-line bg-[#060b16]/80 px-2 py-1.5 flex flex-col gap-1 font-mono text-[8.5px]">
            <div className="flex items-center justify-between text-ink-2">
              <span>{previewEval.isIntraplanetary ? 'Suborbital Hop' : `${previewEval.distanceAU.toFixed(2)} AU`}</span>
              <span className="zk-num">ETA {previewEval.oneWayDays}d (RT {previewEval.roundTripDays}d)</span>
            </div>
            <div className="flex items-center justify-between text-ink-2">
              <span>Cargo Cap {previewEval.cargoCapacityUnits}</span>
              <span className={cx('zk-num', previewEval.netNegativeFuelWarning ? 'text-danger font-semibold' : 'text-ok')}>
                Fuel {previewEval.roundTripFuelBurnUnits.toFixed(1)}
              </span>
            </div>
            {!previewEval.isIntraplanetary && (
              <div className="flex items-center gap-1 pt-0.5">
                <span
                  data-shuttle-hub-badge
                  className={cx(
                    'px-1.5 py-px rounded-xs border text-[7.5px] uppercase tracking-[0.04em]',
                    previewEval.usesOrbitalShuttleHub
                      ? 'border-signal/50 bg-signal/14 text-signal'
                      : 'border-warn/50 bg-warn/12 text-warn'
                  )}
                >
                  {previewEval.usesOrbitalShuttleHub
                    ? 'Orbital Shuttle Hub'
                    : previewEval.heavyFreighterEligible
                      ? 'Orbital-to-Orbital'
                      : 'Direct Pad Only (Small Ships)'}
                </span>
              </div>
            )}
            {previewEval.blockedReason && (
              <div className="text-warn flex items-center gap-1">
                <AlertTriangle className="size-3 shrink-0" />
                <span>{previewEval.blockedReason}</span>
              </div>
            )}
            {previewEval.landingWarning && (
              <div
                data-route-landing-warning
                className={cx(
                  'rounded-xs px-1.5 py-1 border flex items-center gap-1 font-semibold',
                  previewEval.usesOrbitalShuttleHub
                    ? 'text-amber-300 bg-amber-500/12 border-amber-400/45'
                    : 'text-danger bg-danger/12 border-danger/45'
                )}
              >
                <AlertTriangle className="size-3 shrink-0" />
                <span>{previewEval.landingWarning}</span>
              </div>
            )}
            {previewEval.netNegativeFuelWarning && (
              <div
                data-net-negative-warning
                className="text-danger bg-danger/12 border border-danger/45 rounded-xs px-1.5 py-1 flex items-center gap-1 font-semibold"
              >
                <AlertTriangle className="size-3 shrink-0" />
                <span>Net Negative Route (fuel &gt; cargo)</span>
              </div>
            )}
          </div>
        )}

        <Button
          size="xs"
          variant="primary"
          disabled={!canSubmit}
          icon={<Plus className="size-3" />}
          onClick={() => {
            const oRef = parseDepotId(effectiveOriginId);
            const dRef = parseDepotId(effectiveDestId);
            if (!oRef || !dRef) return;
            onCreateRoute({
              origin: oRef,
              destination: dRef,
              resources: selectedRes,
              originReserve,
              destinationTarget: destTarget,
            });
          }}
        >
          Create Trade Route
        </Button>
      </div>

      {/* Active Trade Routes List */}
      <div className="flex flex-col gap-1.5">
        <div className="font-mono text-[9px] uppercase tracking-[0.06em] text-ink-3">
          Active Routes ({routes.length})
        </div>
        {routes.length === 0 ? (
          <div className="rounded-sm border border-line/70 bg-fill-1/40 px-2.5 py-3 text-center text-ink-3 font-mono text-[9px]">
            No automated trade routes configured.
          </div>
        ) : (
          routes.map((r) => {
            const ev = r.evaluation ?? evaluateTradeRoute(r, state);
            const assignedFleet = r.assignedFleetIds
              .map((id) => state.fleets.find((f) => f.id === id))
              .find(Boolean);
            const phaseLabel = !r.enabled
              ? 'Paused'
              : ev.blockedReason
                ? ev.blockedReason
                : !assignedFleet
                  ? state.shipQueue.some((sq) => sq.autoTradeRouteId === r.id)
                    ? 'Building freighter…'
                    : 'Waiting for hull'
                  : assignedFleet.tradeAssignment?.waitingReason ??
                    (assignedFleet.tradeAssignment?.phase === 'to_destination'
                      ? `In Transit (${Math.round(assignedFleet.tradeAssignment.cargoUnits)} units)`
                      : assignedFleet.tradeAssignment?.phase === 'to_origin'
                        ? 'Returning'
                        : 'Loading');

            return (
              <div
                key={r.id}
                className={cx(
                  'rounded-sm border p-2 flex flex-col gap-1.5 bg-fill-1/80',
                  ev.netNegativeFuelWarning ? 'border-danger/60' : 'border-line'
                )}
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1 min-w-0 font-medium text-ink text-[10.5px]">
                    <span className="truncate">{formatDepotLabel(state, r.origin)}</span>
                    <ArrowRight className="size-3 text-ink-3 shrink-0" />
                    <span className="truncate">{formatDepotLabel(state, r.destination)}</span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleRoute(r.id)}
                      aria-label={r.enabled ? 'Pause route' : 'Resume route'}
                      className="size-5 rounded-xs flex items-center justify-center text-ink-3 hover:text-ink hover:bg-fill-2 cursor-pointer"
                    >
                      {r.enabled ? <Pause className="size-3" /> : <Play className="size-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRoute(r.id)}
                      aria-label="Delete route"
                      className="size-5 rounded-xs flex items-center justify-center text-ink-3 hover:text-danger hover:bg-danger/15 cursor-pointer"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  {r.resources.map((rk) => (
                    <span
                      key={rk}
                      className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded-xs border border-line bg-[#060b16] font-mono text-[8px] text-ink-2"
                    >
                      <ResourceIcon resource={rk} size={9} />
                      {RESOURCE_META[rk].shortLabel}
                    </span>
                  ))}
                  <span className="font-mono text-[8px] text-ink-3 ml-auto zk-num">
                    Delivered {(r.totalDelivered ?? 0).toFixed(0)}
                  </span>
                </div>

                <div className="flex items-center justify-between font-mono text-[8.5px] text-ink-3">
                  <span className="truncate">{assignedFleet ? `${assignedFleet.name} · ` : ''}{phaseLabel}</span>
                  <span className="zk-num shrink-0">RT {ev.roundTripDays}d</span>
                </div>

                {!ev.isIntraplanetary && (
                  <div className="flex items-center gap-1 font-mono text-[7.5px] uppercase">
                    <span
                      className={cx(
                        'px-1 py-px rounded-xs border',
                        ev.usesOrbitalShuttleHub
                          ? 'border-signal/45 bg-signal/12 text-signal'
                          : ev.heavyFreighterEligible
                            ? 'border-ok/45 bg-ok/12 text-ok'
                            : 'border-warn/45 bg-warn/12 text-warn'
                      )}
                    >
                      {ev.usesOrbitalShuttleHub
                        ? 'Orbital Shuttle Hub'
                        : ev.heavyFreighterEligible
                          ? 'Orbital Route'
                          : 'Direct Pad Only'}
                    </span>
                  </div>
                )}

                {ev.landingWarning && (
                  <div
                    data-route-landing-warning
                    className={cx(
                      'rounded-xs px-1.5 py-0.5 border flex items-center gap-1 font-mono text-[8px] font-semibold',
                      ev.usesOrbitalShuttleHub
                        ? 'text-amber-300 bg-amber-500/12 border-amber-400/45'
                        : 'text-danger bg-danger/12 border-danger/45'
                    )}
                  >
                    <AlertTriangle className="size-3 shrink-0" />
                    <span>{ev.landingWarning}</span>
                  </div>
                )}

                {ev.netNegativeFuelWarning && (
                  <div className="text-danger bg-danger/12 border border-danger/45 rounded-xs px-1.5 py-0.5 flex items-center gap-1 font-mono text-[8.5px] font-semibold">
                    <AlertTriangle className="size-3 shrink-0" />
                    <span>Net Negative Route (fuel &gt; cargo)</span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
