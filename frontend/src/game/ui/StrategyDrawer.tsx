import { useState } from 'react';
import {
  CheckCircle2,
  Crosshair,
  FlaskConical,
  ListChecks,
  Navigation,
  Trophy,
  X,
} from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { GlassDrawer } from '../../components/ui/GlassDrawer';
import { Tabs } from '../../components/ui/Tabs';
import { cx } from '../../core/utils/cx';
import { SHIP_CLASSES, TECHS } from '../sim/catalog';
import { canAfford } from '../sim/economyTick';
import { formatSimDate } from '../sim/tickEngine';
import type { GameOrderDraft, GameState } from '../sim/types';

export interface StrategyDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  showHandle: boolean;
  state: GameState;
  selectedFleetId: string | null;
  onSelectFleet: (fleetId: string) => void;
  onQueueOrder: (order: GameOrderDraft) => void;
  onCancelOrder: (orderId: string) => void;
  onSelectBody: (bodyId: string) => void;
}

type StrategyTab = 'tech' | 'victory' | 'fleets' | 'log';

export function StrategyDrawer({
  open,
  onOpenChange,
  showHandle,
  state,
  selectedFleetId,
  onSelectFleet,
  onQueueOrder,
  onCancelOrder,
  onSelectBody,
}: StrategyDrawerProps) {
  const [tab, setTab] = useState<StrategyTab>('tech');

  const player = state.factions.find((f) => f.isPlayer)!;
  const rivals = state.factions.filter((f) => !f.isPlayer);
  const progress = state.victory.unificationProgress;

  return (
    <GlassDrawer
      side="left"
      width={316}
      eyebrow="Command · Campaign"
      title="Strategy Ops"
      open={open}
      onOpenChange={onOpenChange}
      showHandle={showHandle}
      handleLabel="Strategy"
      offsetTop="var(--zk-hud-inset)"
      offsetBottom="calc(var(--zk-hud-inset) + 48px)"
      className="[&>span:first-child]:bg-[linear-gradient(180deg,rgb(255_255_255/0.045),transparent_38%),rgb(6_10_18/0.86)]"
      bodyClassName="flex flex-col gap-3"
    >
      <Tabs<StrategyTab>
        aria-label="Strategy drawer tabs"
        variant="segmented"
        size="sm"
        value={tab}
        onChange={setTab}
        idPrefix="strategy"
        className="w-full justify-between [&_button]:flex-1 [&_button]:justify-center [&_button]:px-1.5 [&_button]:gap-1 [&_button]:text-[11px]"
        items={[
          { id: 'tech', label: 'Tech', icon: <FlaskConical className="size-3" /> },
          { id: 'victory', label: 'Victory', icon: <Trophy className="size-3" /> },
          { id: 'fleets', label: 'Fleets', icon: <Navigation className="size-3" /> },
          {
            id: 'log',
            label: `Log${state.pendingOrders.length > 0 ? ` (${state.pendingOrders.length})` : ''}`,
            icon: <ListChecks className="size-3" />,
          },
        ]}
      />

      {tab === 'tech' && (
        <div className="flex flex-col gap-2">
          {player.activeTech && (
            <div className="rounded-sm border border-signal/40 bg-signal/10 p-2.5">
              <div className="flex justify-between items-center text-[10.5px]">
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
            <div key={act} className="flex flex-col gap-1.5 pt-2 border-t border-line first:border-t-0 first:pt-0">
              <span className="zk-label">Act {act === 1 ? 'I' : act === 2 ? 'II' : 'III'} Technologies</span>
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
                          : 'border-line bg-fill-1'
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
        </div>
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

          <section className="flex flex-col gap-2 pt-2 border-t border-line">
            <span className="zk-label">Planetary Diplomacy</span>
            {rivals.map((r) => {
              const rel = player.diplomacy[r.id] ?? { trust: 40, treatyActive: false, blockaded: false };
              const buy = player.buyoutPressure[r.id] ?? 0;
              return (
                <div key={r.id} className="rounded-sm border border-line bg-fill-1 p-2.5 space-y-1.5">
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
          <p className="text-[10.5px] text-ink-3 px-0.5">
            Select a fleet here or click its icon on the System Map, then right-click any planet or moon to move.
          </p>
          {state.fleets.map((fl) => {
            const faction = state.factions.find((f) => f.id === fl.factionId);
            const loc = state.bodies.find((b) => b.id === fl.bodyId);
            const dest = fl.targetBodyId ? state.bodies.find((b) => b.id === fl.targetBodyId) : null;
            const queued = state.pendingOrders.find(
              (o) => o.kind === 'move_fleet' && o.fleetId === fl.id
            );
            const queuedBody =
              queued && queued.kind === 'move_fleet'
                ? state.bodies.find((b) => b.id === queued.targetBodyId)
                : null;
            const isSelected = fl.id === selectedFleetId;
            const isPlayerFleet = fl.factionId === player.id;

            return (
              <div
                key={fl.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectFleet(fl.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectFleet(fl.id);
                  }
                }}
                className={cx(
                  'rounded-sm border p-2 space-y-1 cursor-pointer transition-colors',
                  isSelected
                    ? 'border-accent bg-accent/12 shadow-[0_0_16px_rgba(245,184,76,0.18)]'
                    : 'border-line bg-fill-1 hover:border-line-strong'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-medium text-ink truncate">{fl.name}</span>
                  <Badge tone={fl.isFtl ? 'signal' : 'neutral'}>
                    {fl.isFtl ? 'FTL' : SHIP_CLASSES[fl.shipClass].canEnterAtmosphere ? 'ATMO' : 'ZERO-G'}
                  </Badge>
                </div>
                <div className="flex items-center justify-between font-mono text-[9.5px]">
                  <span style={{ color: faction?.colorHex }}>{faction?.shortName}</span>
                  <span className="text-ink-2">
                    Hull {fl.hull}/{fl.maxHull} · ATK {fl.attack}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[10.5px] text-ink-3 truncate">
                    {dest
                      ? `Transit → ${dest.name} (${fl.transitMonthsRemaining}m)`
                      : `Orbiting ${loc?.name ?? fl.bodyId}`}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectBody(fl.bodyId);
                    }}
                    title={`Focus ${loc?.name ?? 'host body'}`}
                    className="inline-flex items-center gap-0.5 text-[9.5px] font-mono text-ink-3 hover:text-signal cursor-pointer shrink-0"
                  >
                    <Crosshair className="size-3" />
                    Locate
                  </button>
                </div>
                {queued && queuedBody && (
                  <div className="flex items-center justify-between gap-1.5 px-1.5 py-1 rounded-xs border border-accent/40 bg-accent/10 font-mono text-[9.5px]">
                    <span className="text-accent truncate">⇢ Queued → {queuedBody.name}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCancelOrder(queued.id);
                      }}
                      aria-label="Cancel move order"
                      className="text-ink-3 hover:text-danger cursor-pointer shrink-0"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                )}
                {isSelected && isPlayerFleet && !dest && !queued && (
                  <div className="font-mono text-[9.5px] text-accent">
                    Right-click any planet or moon on the System Map to plot course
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
                        : 'border-line bg-fill-1'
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
    </GlassDrawer>
  );
}
