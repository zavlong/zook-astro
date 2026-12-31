/**
 * Zook Astro: Early Space Age — Single Floating Dismissible Tool Drawer
 *
 * Hosts whichever tool is active on the slim left IconRail.
 * Strict rules:
 * - ZERO `<select>` destination dropdowns or `Move` buttons in Fleets.
 * - Clicking a ship row selects and centers camera on that ship.
 * - Zero rulebook fluff or 3-letter resource tags.
 */

import { useState } from 'react';
import {
  CheckCircle2,
  Crosshair,
  Gauge,
  Heart,
  Swords,
  X,
} from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { cx } from '../../core/utils/cx';
import { RESEARCH_FIELDS, RESEARCH_FIELD_META, TECHS } from '../sim/catalog';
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
import type { CustomEmpireSetup } from '../sim/initialState';
import { formatSimDate } from '../sim/tickEngine';
import type {
  GameOrderDraft,
  GameState,
  ResearchField,
  ShipDesign,
  StationDesign,
} from '../sim/types';
import { EmpireDesignerDrawer } from './EmpireDesignerDrawer';
import type { RailToolId } from './IconRail';
import { EmpireEmblem, RESEARCH_FIELD_COLOR, ResearchIcon, ResourceCostStrip } from './ResourceIcons';
import { ShipDesignerDrawer } from './ShipDesignerDrawer';
import { StationDesignerDrawer } from './StationDesignerDrawer';

const TOOL_TITLE: Record<RailToolId, string> = {
  tech: 'Research & Tech',
  victory: 'Victory & Diplomacy',
  fleets: 'Fleets',
  log: 'Orders & Log',
  ship_designer: 'Ship Designer',
  station_designer: 'Station / Aerostat Designer',
  empire_designer: 'Empire Designer',
};

export interface FloatingToolDrawerProps {
  activeTool: RailToolId | null;
  state: GameState;
  selectedFleetIds: readonly string[];
  onClose: () => void;
  onSelectAndFocusFleet: (fleetId: string) => void;
  onQueueOrder: (order: GameOrderDraft) => void;
  onCancelOrder: (orderId: string) => void;
  onSelectBody: (bodyId: string) => void;
  onSaveShipDesign: (design: ShipDesign) => void;
  onSaveStationDesign: (design: StationDesign) => void;
  onApplyEmpire: (setup: Required<Omit<CustomEmpireSetup, 'presetId'>> & { presetId?: string }) => void;
  onStartNationCampaign: (setup: CustomEmpireSetup) => void;
}

export function FloatingToolDrawer({
  activeTool,
  state,
  selectedFleetIds,
  onClose,
  onSelectAndFocusFleet,
  onQueueOrder,
  onCancelOrder,
  onSelectBody,
  onSaveShipDesign,
  onSaveStationDesign,
  onApplyEmpire,
  onStartNationCampaign,
}: FloatingToolDrawerProps) {
  const [techFilter, setTechFilter] = useState<'all' | ResearchField>('all');

  if (!activeTool) return null;

  const player = state.factions.find((f) => f.isPlayer)!;
  const rivals = state.factions.filter((f) => !f.isPlayer);
  const progress = state.victory.unificationProgress;
  const bodyById = Object.fromEntries(state.bodies.map((b) => [b.id, b]));
  const factionById = Object.fromEntries(state.factions.map((f) => [f.id, f]));

  return (
    <aside
      aria-label={TOOL_TITLE[activeTool]}
      className={cx(
        'pointer-events-auto zk-glass fixed left-[60px] top-[86px] bottom-[68px] z-30 max-w-[calc(100vw-76px)] rounded-md border border-rim/90 bg-[rgb(6_10_18/0.86)] backdrop-blur-md shadow-zk-2 flex flex-col overflow-hidden',
        activeTool === 'ship_designer' ? 'w-[420px]' : 'w-[340px]'
      )}
    >
      {/* Header */}
      <div className="shrink-0 h-10 px-3 flex items-center justify-between border-b border-line">
        <span className="font-display text-[13px] font-semibold tracking-[0.04em] text-ink">
          {TOOL_TITLE[activeTool]}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close drawer"
          className="size-6 rounded-xs flex items-center justify-center text-ink-3 hover:text-ink hover:bg-fill-2 cursor-pointer"
        >
          <X className="size-3.5" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-3">
        {activeTool === 'tech' && (
          <div className="flex flex-col gap-2.5">
            {/* 5 Parallel Infrastructure-Sorted Active Research Tracks */}
            <div className="flex flex-col gap-1">
              {RESEARCH_FIELDS.map((field) => {
                const slot = player.activeTechs[field];
                const meta = RESEARCH_FIELD_META[field];
                const color = RESEARCH_FIELD_COLOR[field];
                const rate = player.researchPerMonth[field];
                const activeTechDef = slot ? TECHS.find((t) => t.id === slot.techId) : null;
                const pct = slot ? Math.min(100, (slot.progress / Math.max(1, slot.cost)) * 100) : 0;

                return (
                  <div
                    key={field}
                    className="rounded-sm border px-2 py-1.5 bg-fill-1/90"
                    style={{ borderColor: slot ? `${color}58` : 'var(--zk-line)' }}
                  >
                    <div className="flex justify-between items-center text-[9.5px] gap-1">
                      <span className="inline-flex items-center gap-1 font-mono uppercase font-semibold truncate" style={{ color }}>
                        <ResearchIcon field={field} size={11} />
                        {meta.label}
                      </span>
                      <span className="zk-num text-ink-2 shrink-0">
                        +{rate.toFixed(1)}/mo
                        {slot && <span className="text-ink ml-1">{Math.floor(slot.progress)}/{slot.cost}</span>}
                      </span>
                    </div>
                    <div className="text-[11px] font-medium text-ink mt-0.5 truncate">
                      {activeTechDef ? activeTechDef.label : <span className="text-ink-3 font-mono text-[9.5px]">Idle — Pick Tech</span>}
                    </div>
                    {slot && (
                      <div className="h-1 rounded-full bg-fill-2 overflow-hidden mt-1">
                        <div className="h-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Compact 6-Tab Branch Filter */}
            <div className="grid grid-cols-6 gap-0.5 p-0.5 rounded-sm bg-fill-1 border border-line">
              {(['all', ...RESEARCH_FIELDS] as const).map((tab) => {
                const active = techFilter === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setTechFilter(tab)}
                    title={tab === 'all' ? 'All Fields' : RESEARCH_FIELD_META[tab].label}
                    className={cx(
                      'inline-flex items-center justify-center gap-0.5 h-6 rounded-xs font-mono text-[8.5px] uppercase cursor-pointer transition-colors',
                      active ? 'bg-fill-3 text-ink font-semibold' : 'text-ink-3 hover:text-ink'
                    )}
                  >
                    {tab === 'all' ? 'All' : RESEARCH_FIELD_META[tab].shortLabel}
                  </button>
                );
              })}
            </div>

            {([1, 2, 3] as const).map((act) => {
              const items = TECHS.filter(
                (t) => t.act === act && (techFilter === 'all' || t.field === techFilter)
              );
              if (items.length === 0) return null;
              return (
                <div key={act} className="flex flex-col gap-1.5 pt-2 border-t border-line first:border-t-0 first:pt-0">
                  <span className="zk-label">Act {act === 1 ? 'I' : act === 2 ? 'II' : 'III'}</span>
                  {items.map((tech) => {
                    const unlocked = player.unlockedTechs.includes(tech.id);
                    const active = player.activeTechs[tech.field]?.techId === tech.id;
                    const prereqsMet = tech.prerequisites.every((p) => player.unlockedTechs.includes(p));
                    const color = RESEARCH_FIELD_COLOR[tech.field];
                    return (
                      <div
                        key={tech.id}
                        className="rounded-sm border p-2 flex items-center justify-between gap-2 bg-fill-1"
                        style={{
                          borderColor: unlocked
                            ? 'rgba(79, 214, 162, 0.38)'
                            : active
                              ? `${color}88`
                              : undefined,
                          borderLeftWidth: 3,
                          borderLeftColor: unlocked ? '#4fd6a2' : color,
                        }}
                      >
                        <span className="text-[11.5px] font-medium text-ink flex items-center gap-1.5 min-w-0">
                          {unlocked ? (
                            <CheckCircle2 className="size-3.5 text-ok shrink-0" />
                          ) : (
                            <ResearchIcon field={tech.field} size={12} />
                          )}
                          <span className="truncate" title={`${RESEARCH_FIELD_META[tech.field].label} — ${tech.summary}`}>
                            {tech.label}
                          </span>
                        </span>
                        {!unlocked && !active && (
                          <Button
                            size="xs"
                            variant={prereqsMet ? 'accent' : 'secondary'}
                            disabled={!prereqsMet}
                            onClick={() => onQueueOrder({ kind: 'research_tech', techId: tech.id })}
                          >
                            {tech.cost}
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}

        {activeTool === 'victory' && (
          <div className="flex flex-col gap-3">
            <div className="rounded-sm border border-line bg-fill-1 p-2.5 flex flex-col gap-2">
              <div className="zk-label">Victory Tracks</div>
              {(
                [
                  { label: 'Ally', pct: progress.allyPct, bar: 'bg-ok' },
                  { label: 'Buy', pct: progress.buyPct, bar: 'bg-accent' },
                  { label: 'Conquer', pct: progress.conquerPct, bar: 'bg-danger' },
                  { label: 'FTL Vessel', pct: progress.ftlPct, bar: 'bg-signal' },
                ] as const
              ).map((item) => (
                <div key={item.label} className="space-y-0.5">
                  <div className="flex justify-between text-[10.5px]">
                    <span className="text-ink-2">{item.label}</span>
                    <span className="zk-num text-ink">{item.pct}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-fill-2 overflow-hidden">
                    <div className={cx('h-full transition-all', item.bar)} style={{ width: `${item.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-2">
              <div className="zk-label">Nations</div>
              {rivals.map((rival) => {
                const rel = player.diplomacy[rival.id] ?? { trust: 40, treatyActive: false, blockaded: false };
                const buyout = player.buyoutPressure[rival.id] ?? 0;
                return (
                  <div
                    key={rival.id}
                    className="rounded-sm border border-line bg-fill-1 p-2 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <EmpireEmblem emblem={rival.emblem} color={rival.colorHex} size={13} />
                        <span className="text-[12px] font-medium text-ink truncate">{rival.name}</span>
                        <span className="font-mono text-[9.5px] text-ink-3">{rival.shortName}</span>
                      </div>
                      {rel.treatyActive ? (
                        <Badge tone="ok" variant="soft">Allied</Badge>
                      ) : rel.blockaded ? (
                        <Badge tone="danger" variant="soft">Blockaded</Badge>
                      ) : (
                        <span className="zk-num text-[10px] text-ink-2">
                          {rel.trust} · {Math.round(buyout)}%
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <Button
                        size="xs"
                        variant="secondary"
                        disabled={rel.treatyActive || !canAfford(player.resources, { energy: 15, electronics: 10 })}
                        onClick={() =>
                          onQueueOrder({
                            kind: 'diplomacy_action',
                            targetFactionId: rival.id,
                            action: 'propose_treaty',
                          })
                        }
                        className="gap-1"
                      >
                        Treaty
                        <ResourceCostStrip cost={{ energy: 15, electronics: 10 }} iconSize={10} />
                      </Button>
                      <Button
                        size="xs"
                        variant="secondary"
                        disabled={buyout >= 100 || !canAfford(player.resources, { lanthanides: 16, nobleGases: 10, energy: 14 })}
                        onClick={() =>
                          onQueueOrder({
                            kind: 'diplomacy_action',
                            targetFactionId: rival.id,
                            action: 'commercial_buyout',
                          })
                        }
                        className="gap-1"
                      >
                        Buyout
                      </Button>
                      <Button
                        size="xs"
                        variant={rel.blockaded ? 'accent' : 'danger'}
                        onClick={() =>
                          onQueueOrder({
                            kind: 'diplomacy_action',
                            targetFactionId: rival.id,
                            action: rel.blockaded ? 'lift_blockade' : 'orbital_blockade',
                          })
                        }
                      >
                        {rel.blockaded ? 'Lift' : 'Blockade'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTool === 'fleets' && (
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
                ? formatEtaBadge(liveEta.etaMonths, liveEta.remainingDistanceAU)
                : null;
              const hasSpeedPenalty =
                speedInfo.hullDamageFactor < 0.99 ||
                speedInfo.supplyFactor < 0.99 ||
                speedInfo.gravityWellFactor < 0.99;
              const badge = getHullBadge(fl.shipClass);

              return (
                <button
                  key={fl.id}
                  type="button"
                  onClick={() => onSelectAndFocusFleet(fl.id)}
                  className={cx(
                    'w-full text-left rounded-sm border p-2 flex flex-col gap-1 cursor-pointer transition-colors',
                    isSelected
                      ? 'border-accent/70 bg-accent/14 shadow-[0_0_10px_rgba(245,184,76,0.16)]'
                      : 'border-line bg-fill-1 hover:bg-fill-2 hover:border-rim'
                  )}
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
                        title={`Base ${speedInfo.baseSpeedAU.toFixed(2)} · Effective ${speedInfo.effectiveSpeedAU.toFixed(2)} AU/mo`}
                      >
                        <Gauge className="size-2.5" /> {formatSpeedAU(speedInfo.effectiveSpeedAU)}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-ink-3 truncate max-w-[145px]">
                      <Crosshair className="size-2.5 shrink-0" />
                      {targetName
                        ? `${targetName} · ${remEta ?? ''}`
                        : queuedName
                          ? `⇢ ${queuedName}`
                          : bodyName}
                    </span>
                  </div>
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
                </button>
              );
            })}
          </div>
        )}

        {activeTool === 'log' && (
          <div className="flex flex-col gap-3">
            {state.pendingOrders.length > 0 && (
              <div className="flex flex-col gap-1">
                <span className="zk-label">Queued ({state.pendingOrders.length})</span>
                {state.pendingOrders.map((ord) => (
                  <div
                    key={ord.id}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-sm border border-accent/35 bg-accent/10 text-[10.5px]"
                  >
                    <span className="font-mono text-ink truncate">
                      {ord.kind.replace(/_/g, ' ')}
                    </span>
                    <button
                      type="button"
                      onClick={() => onCancelOrder(ord.id)}
                      className="text-ink-3 hover:text-danger cursor-pointer"
                      aria-label="Cancel order"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <span className="zk-label">Chronicle</span>
              {state.eventLog.slice(0, 24).map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => ev.bodyId && onSelectBody(ev.bodyId)}
                  className={cx(
                    'w-full text-left rounded-sm border p-2 transition-colors',
                    ev.bodyId ? 'cursor-pointer hover:bg-fill-2' : 'cursor-default',
                    ev.kind === 'skirmish' || ev.kind === 'depletion'
                      ? 'border-danger/35 bg-danger/6'
                      : ev.kind === 'victory'
                        ? 'border-accent/50 bg-accent/12'
                        : 'border-line bg-fill-1'
                  )}
                >
                  <div className="flex justify-between items-center text-[9.5px] font-mono text-ink-3">
                    <span>{formatSimDate(state.startYear, ev.month)}</span>
                    <span className="uppercase">{ev.kind.replace(/_/g, ' ')}</span>
                  </div>
                  <div className="text-[11px] font-medium text-ink mt-0.5">{ev.title}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTool === 'ship_designer' && (
          <ShipDesignerDrawer state={state} onSaveDesign={onSaveShipDesign} />
        )}

        {activeTool === 'station_designer' && (
          <StationDesignerDrawer state={state} onSaveDesign={onSaveStationDesign} />
        )}

        {activeTool === 'empire_designer' && (
          <EmpireDesignerDrawer
            state={state}
            onApplyEmpire={onApplyEmpire}
            onStartNationCampaign={onStartNationCampaign}
          />
        )}
      </div>
    </aside>
  );
}
