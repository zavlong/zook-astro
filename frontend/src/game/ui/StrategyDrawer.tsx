import { useState } from 'react';
import {
  CheckCircle2,
  FlaskConical,
  ListChecks,
  Navigation,
  Trophy,
  X,
} from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Tabs } from '../../components/ui/Tabs';
import { cx } from '../../core/utils/cx';
import { SHIP_CLASSES, TECHS } from '../sim/catalog';
import { canAfford } from '../sim/economyTick';
import { canFleetMoveToBody } from '../sim/habitabilityRules';
import { formatSimDate } from '../sim/tickEngine';
import type { GameOrderDraft, GameState } from '../sim/types';

export interface StrategyDrawerProps {
  state: GameState;
  onQueueOrder: (order: GameOrderDraft) => void;
  onCancelOrder: (orderId: string) => void;
  onSelectBody: (bodyId: string) => void;
}

type StrategyTab = 'tech' | 'victory' | 'fleets' | 'log';

export function StrategyDrawer({
  state,
  onQueueOrder,
  onCancelOrder,
  onSelectBody,
}: StrategyDrawerProps) {
  const [tab, setTab] = useState<StrategyTab>('tech');
  const [fleetTargetById, setFleetTargetById] = useState<Record<string, string>>({});

  const player = state.factions.find((f) => f.isPlayer)!;
  const rivals = state.factions.filter((f) => !f.isPlayer);
  const progress = state.victory.unificationProgress;

  return (
    <aside className="contain-layout-panel w-[256px] xl:w-[308px] shrink-0 h-full border-r border-rim bg-surface-1/95 flex flex-col overflow-hidden">
      <div className="px-2.5 pt-2 pb-1.5 border-b border-line">
        <Tabs<StrategyTab>
          aria-label="Strategy drawer tabs"
          variant="segmented"
          value={tab}
          onChange={setTab}
          idPrefix="strategy"
          className="w-full justify-between [&_button]:px-1.5 [&_button]:gap-1 [&_button]:text-[11px]"
          items={[
            { id: 'tech', label: 'Tech', icon: <FlaskConical className="hidden xl:inline" /> },
            { id: 'victory', label: 'Victory', icon: <Trophy className="hidden xl:inline" /> },
            { id: 'fleets', label: 'Fleets', icon: <Navigation className="hidden xl:inline" /> },
            {
              id: 'log',
              label: `Log${state.pendingOrders.length > 0 ? ` (${state.pendingOrders.length})` : ''}`,
              icon: <ListChecks className="hidden xl:inline" />,
            },
          ]}
        />
      </div>

      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2.5 min-h-0">
        {tab === 'tech' && (
          <>
            {player.activeTech && (
              <div className="rounded-sm border border-signal/40 bg-signal/10 p-2.5">
                <div className="flex justify-between items-center text-[11px]">
                  <span className="font-mono uppercase text-signal">Active Research</span>
                  <span className="zk-num text-ink">
                    {Math.floor(player.activeTech.progress)}/{player.activeTech.cost}
                  </span>
                </div>
                <div className="text-[12.5px] font-medium text-ink mt-0.5">
                  {TECHS.find((t) => t.id === player.activeTech?.techId)?.label}
                </div>
                <div className="h-1.5 rounded-full bg-fill-2 overflow-hidden mt-1.5">
                  <div
                    className="h-full bg-signal"
                    style={{
                      width: `${Math.min(100, (player.activeTech.progress / player.activeTech.cost) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {([1, 2, 3] as const).map((act) => (
              <div key={act} className="flex flex-col gap-1.5">
                <span className="zk-label pt-1">Act {act === 1 ? 'I' : act === 2 ? 'II' : 'III'} Technologies</span>
                {TECHS.filter((t) => t.act === act).map((tech) => {
                  const unlocked = player.unlockedTechs.includes(tech.id);
                  const active = player.activeTech?.techId === tech.id;
                  const prereqsMet = tech.prerequisites.every((p) => player.unlockedTechs.includes(p));
                  return (
                    <div
                      key={tech.id}
                      className={cx(
                        'rounded-sm border p-2 flex flex-col gap-1',
                        unlocked
                          ? 'border-ok/35 bg-ok/8'
                          : active
                            ? 'border-signal/50 bg-signal/10'
                            : 'border-line bg-surface-2/80'
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-medium text-ink flex items-center gap-1">
                          {unlocked && <CheckCircle2 className="size-3.5 text-ok shrink-0" />}
                          {tech.label}
                        </span>
                        {!unlocked && !active && (
                          <Button
                            size="xs"
                            variant={prereqsMet ? 'accent' : 'secondary'}
                            disabled={!prereqsMet}
                            onClick={() => onQueueOrder({ kind: 'research_tech', techId: tech.id })}
                          >
                            {tech.cost} R&amp;D
                          </Button>
                        )}
                      </div>
                      <p className="text-[10.5px] text-ink-2 leading-snug">{tech.summary}</p>
                    </div>
                  );
                })}
              </div>
            ))}
          </>
        )}

        {tab === 'victory' && (
          <div className="flex flex-col gap-3">
            <section className="rounded-sm border border-line bg-fill-1 p-2.5 space-y-2">
              <div className="zk-label">Victory Paths</div>
              {(
                [
                  ['Unify — Ally (Treaties)', progress.allyPct, '#4fd6a2'],
                  ['Unify — Buy (Monopoly)', progress.buyPct, '#f5b84c'],
                  ['Unify — Conquer (Orbital)', progress.conquerPct, '#ff5d6e'],
                  ['First FTL Vessel', progress.ftlPct, '#58c4ff'],
                ] as const
              ).map(([label, pct, color]) => (
                <div key={label}>
                  <div className="flex justify-between font-mono text-[10px]">
                    <span className="text-ink-2">{label}</span>
                    <span style={{ color }}>{pct}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-fill-2 overflow-hidden mt-0.5">
                    <div className="h-full" style={{ width: `${pct}%`, backgroundColor: color }} />
                  </div>
                </div>
              ))}
            </section>

            <section className="flex flex-col gap-2">
              <span className="zk-label">Planetary Diplomacy (No Ground Micro)</span>
              {rivals.map((r) => {
                const rel = player.diplomacy[r.id] ?? { trust: 40, treatyActive: false, blockaded: false };
                const buy = player.buyoutPressure[r.id] ?? 0;
                return (
                  <div key={r.id} className="rounded-sm border border-line bg-surface-2/80 p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-semibold flex items-center gap-1.5" style={{ color: r.colorHex }}>
                        <span className="size-2 rounded-full" style={{ backgroundColor: r.colorHex }} />
                        {r.name}
                      </span>
                      {rel.treatyActive ? (
                        <Badge tone="ok" variant="soft">Allied</Badge>
                      ) : rel.blockaded ? (
                        <Badge tone="danger" variant="soft">Blockaded</Badge>
                      ) : (
                        <Badge tone="neutral">Trust {rel.trust}</Badge>
                      )}
                    </div>
                    <div className="font-mono text-[9.5px] text-ink-3">
                      Buyout Pressure: {Math.round(buy)}% · Treaties require Trust ≥ 70
                    </div>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      <Button
                        size="xs"
                        variant="accent"
                        disabled={rel.treatyActive || rel.blockaded || !canAfford(player.resources, { energy: 15, electronics: 10 })}
                        onClick={() =>
                          onQueueOrder({ kind: 'diplomacy_action', targetFactionId: r.id, action: 'propose_treaty' })
                        }
                      >
                        Treaty
                      </Button>
                      <Button
                        size="xs"
                        variant="secondary"
                        disabled={buy >= 100 || !canAfford(player.resources, { lanthanides: 16, nobleGases: 10, energy: 14 })}
                        onClick={() =>
                          onQueueOrder({ kind: 'diplomacy_action', targetFactionId: r.id, action: 'commercial_buyout' })
                        }
                      >
                        Buyout
                      </Button>
                      <Button
                        size="xs"
                        variant={rel.blockaded ? 'secondary' : 'danger'}
                        onClick={() =>
                          onQueueOrder({
                            kind: 'diplomacy_action',
                            targetFactionId: r.id,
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
            </section>

            <section className="rounded-sm border border-signal/35 bg-signal/8 p-2.5 text-[11px] text-ink-2">
              <div className="font-display font-semibold text-signal mb-1">First FTL Vessel Cost</div>
              <div className="zk-num text-[10px]">
                480 ALY · 320 ELC · 160 ACT · 180 LAN · 150 NOB · 220 ICE · 300 PWR
              </div>
              <p className="text-[10.5px] text-ink-3 mt-1">
                Build an FTL Mega-Drydock in orbit (Act III) to lay the keel. FTL vessels are deep-space-only.
              </p>
            </section>
          </div>
        )}

        {tab === 'fleets' && (
          <div className="flex flex-col gap-2">
            {state.fleets.map((fl) => {
              const faction = state.factions.find((f) => f.id === fl.factionId);
              const loc = state.bodies.find((b) => b.id === fl.bodyId);
              const dest = fl.targetBodyId ? state.bodies.find((b) => b.id === fl.targetBodyId) : null;
              const selectedTarget = fleetTargetById[fl.id] ?? state.bodies[1]?.id ?? state.homeworldId;
              const targetBody = state.bodies.find((b) => b.id === selectedTarget);
              const moveOk = targetBody ? canFleetMoveToBody(fl.shipClass, targetBody, 'orbit').allowed : false;

              return (
                <div key={fl.id} className="rounded-sm border border-line bg-surface-2/80 p-2 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-medium text-ink truncate">{fl.name}</span>
                    <Badge tone={fl.isFtl ? 'signal' : 'neutral'}>
                      {fl.isFtl ? 'FTL DEEP-SPACE' : SHIP_CLASSES[fl.shipClass].canEnterAtmosphere ? 'ATMO' : 'ZERO-G'}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between font-mono text-[9.5px]">
                    <span style={{ color: faction?.colorHex }}>{faction?.shortName}</span>
                    <span className="text-ink-2">
                      Hull {fl.hull}/{fl.maxHull} · ATK {fl.attack}
                    </span>
                  </div>
                  <div className="text-[10.5px] text-ink-3">
                    {dest
                      ? `Transit → ${dest.name} (${fl.transitMonthsRemaining}m)`
                      : `Orbiting ${loc?.name ?? fl.bodyId}`}
                  </div>
                  {fl.factionId === player.id && !fl.targetBodyId && (
                    <div className="flex items-center gap-1 pt-0.5">
                      <select
                        value={selectedTarget}
                        onChange={(e) =>
                          setFleetTargetById((prev) => ({ ...prev, [fl.id]: e.target.value }))
                        }
                        className="flex-1 h-6 rounded-xs border border-rim bg-surface-1 text-[10.5px] text-ink px-1.5"
                      >
                        {state.bodies
                          .filter((b) => b.id !== fl.bodyId)
                          .map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name} orbit
                            </option>
                          ))}
                      </select>
                      <Button
                        size="xs"
                        variant="accent"
                        disabled={!moveOk}
                        onClick={() =>
                          onQueueOrder({
                            kind: 'move_fleet',
                            fleetId: fl.id,
                            targetBodyId: selectedTarget,
                            arrivalMode: 'orbit',
                          })
                        }
                      >
                        Move
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {tab === 'log' && (
          <div className="flex flex-col gap-3">
            {state.pendingOrders.length > 0 && (
              <section className="flex flex-col gap-1">
                <span className="zk-label text-accent">Queued for Next Tick ({state.pendingOrders.length})</span>
                {state.pendingOrders.map((order) => (
                  <div
                    key={order.id}
                    className="rounded-sm border border-accent/35 bg-accent/8 px-2 py-1.5 flex items-center justify-between gap-2 text-[10.5px]"
                  >
                    <span className="text-ink truncate">
                      {order.kind.replace(/_/g, ' ')}
                    </span>
                    <button
                      type="button"
                      onClick={() => onCancelOrder(order.id)}
                      aria-label="Cancel queued order"
                      className="text-ink-3 hover:text-danger cursor-pointer"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                ))}
              </section>
            )}

            <section className="flex flex-col gap-1.5">
              <span className="zk-label">Monthly Tick Events</span>
              {state.eventLog.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => ev.bodyId && onSelectBody(ev.bodyId)}
                  className={cx(
                    'text-left rounded-sm border p-2 transition-colors',
                    ev.bodyId ? 'cursor-pointer hover:border-line-strong' : 'cursor-default',
                    ev.kind === 'skirmish' || ev.kind === 'depletion'
                      ? 'border-danger/35 bg-danger/8'
                      : ev.kind === 'voronoi_overflow' || ev.kind === 'orbital_split'
                        ? 'border-accent/35 bg-accent/8'
                        : ev.kind === 'victory'
                          ? 'border-ok/45 bg-ok/10'
                          : 'border-line bg-surface-2/70'
                  )}
                >
                  <div className="flex justify-between font-mono text-[9.5px] text-ink-3">
                    <span className="uppercase">{ev.kind.replace(/_/g, ' ')}</span>
                    <span>{formatSimDate(state.startYear, ev.month)}</span>
                  </div>
                  <div className="text-[11.5px] font-medium text-ink mt-0.5">{ev.title}</div>
                  <div className="text-[10.5px] text-ink-2 leading-snug">{ev.detail}</div>
                </button>
              ))}
            </section>
          </div>
        )}
      </div>
    </aside>
  );
}
