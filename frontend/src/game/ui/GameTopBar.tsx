import {
  FastForward,
  Maximize2,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  RotateCcw,
  Send,
  Zap,
} from 'lucide-react';
import { AppearanceToggle } from '../../components/shell/AppearanceToggle';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { CommandBar, CommandBarDivider } from '../../components/ui/CommandBar';
import { Tabs } from '../../components/ui/Tabs';
import { cx } from '../../core/utils/cx';
import { RESOURCES } from '../sim/catalog';
import { formatSimDate } from '../sim/tickEngine';
import type { GameState, TickMode } from '../sim/types';

export type CenterView = 'orrery' | 'surface';

export interface GameTopBarProps {
  state: GameState;
  centerView: CenterView;
  selectedBodyName: string;
  isPlaying: boolean;
  speed: 1 | 2 | 4;
  tickProgress: number;
  strategyOpen: boolean;
  inspectorOpen: boolean;
  onChangeView: (view: CenterView) => void;
  onToggleStrategy: () => void;
  onToggleInspector: () => void;
  onEnterCinema: () => void;
  onTogglePlay: () => void;
  onChangeSpeed: (speed: 1 | 2 | 4) => void;
  onChangeMode: (mode: TickMode) => void;
  onCommitTurn: () => void;
  onReset: () => void;
}

const SHORT_ACT_LABEL = {
  1: 'ACT I',
  2: 'ACT II',
  3: 'ACT III',
} as const;

export function GameTopBar({
  state,
  centerView,
  selectedBodyName,
  isPlaying,
  speed,
  tickProgress,
  strategyOpen,
  inspectorOpen,
  onChangeView,
  onToggleStrategy,
  onToggleInspector,
  onEnterCinema,
  onTogglePlay,
  onChangeSpeed,
  onChangeMode,
  onCommitTurn,
  onReset,
}: GameTopBarProps) {
  const player = state.factions.find((f) => f.isPlayer)!;
  const dep = state.homeworldDepletion;

  return (
    <div className="relative shrink-0 z-40 flex flex-col">
      <CommandBar
        leading={
          <div className="flex items-center gap-2">
            <a
              href="/"
              title="Return to Zook Astro Simulator"
              className="group h-9 pl-1 pr-2 -ml-1 inline-flex items-center gap-2 rounded-sm border border-transparent hover:bg-fill-2 hover:border-rim transition-colors"
            >
              <svg viewBox="0 0 24 24" className="size-[20px] text-ink overflow-visible" aria-hidden>
                <circle cx="12" cy="12" r="8" fill="none" stroke="var(--zk-signal)" strokeOpacity="0.55" strokeWidth="1" />
                <ellipse
                  cx="12"
                  cy="12"
                  rx="11"
                  ry="4.2"
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity="0.8"
                  strokeWidth="1"
                  transform="rotate(-24 12 12)"
                />
                <circle
                  cx="12"
                  cy="12"
                  r="2.4"
                  fill="var(--zk-accent)"
                  style={{ filter: 'drop-shadow(0 0 4px var(--zk-accent))' }}
                />
              </svg>
              <span className="hidden sm:flex flex-col items-start leading-none">
                <span className="font-display text-[12px] font-bold uppercase tracking-[0.18em] text-ink">
                  Zook<span className="text-accent">·</span>Astro
                </span>
                <span className="zk-num mt-0.5 text-[8px] uppercase tracking-[0.2em] text-ink-3 group-hover:text-signal transition-colors">
                  Early Space Age
                </span>
              </span>
            </a>
            <Badge tone={state.act === 1 ? 'signal' : state.act === 2 ? 'accent' : 'ok'} variant="soft" dot>
              {SHORT_ACT_LABEL[state.act]}
            </Badge>
            <span className="zk-num text-[11.5px] font-semibold text-ink whitespace-nowrap">
              {formatSimDate(state.startYear, state.month)}
            </span>
          </div>
        }
        nav={
          <div className="flex items-center gap-2.5 min-w-0">
            <CommandBarDivider className="hidden md:block" />
            <Tabs<CenterView>
              aria-label="Primary map view"
              variant="segmented"
              size="sm"
              value={centerView}
              onChange={onChangeView}
              items={[
                { id: 'orrery', label: 'System Map' },
                { id: 'surface', label: `${selectedBodyName} Surface` },
              ]}
            />
          </div>
        }
        trailing={
          <div className="flex items-center gap-1">
            <div
              role="group"
              aria-label="Simulation clock mode"
              className="inline-flex items-center p-0.5 rounded-sm bg-fill-1 border border-rim"
            >
              <button
                type="button"
                onClick={() => onChangeMode('wego')}
                aria-pressed={state.tickMode === 'wego'}
                className={cx(
                  'h-6 px-1.5 rounded-xs font-mono text-[10px] uppercase tracking-[0.06em] cursor-pointer transition-colors',
                  state.tickMode === 'wego'
                    ? 'bg-signal/20 text-signal border border-signal/40'
                    : 'text-ink-3 hover:text-ink border border-transparent'
                )}
              >
                WEGO
              </button>
              <button
                type="button"
                onClick={() => onChangeMode('rtwp')}
                aria-pressed={state.tickMode === 'rtwp'}
                className={cx(
                  'h-6 px-1.5 rounded-xs font-mono text-[10px] uppercase tracking-[0.06em] cursor-pointer transition-colors',
                  state.tickMode === 'rtwp'
                    ? 'bg-accent/20 text-accent border border-accent/40'
                    : 'text-ink-3 hover:text-ink border border-transparent'
                )}
              >
                RTwP
              </button>
            </div>

            {state.tickMode === 'rtwp' ? (
              <div className="flex items-center gap-1">
                <Button
                  variant={isPlaying ? 'accent' : 'primary'}
                  size="sm"
                  icon={isPlaying ? <Pause /> : <Play />}
                  onClick={onTogglePlay}
                  kbd="Space"
                >
                  {isPlaying ? 'Pause' : 'Play'}
                </Button>
                {([1, 2, 4] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => onChangeSpeed(s)}
                    aria-pressed={speed === s}
                    className={cx(
                      'h-7 px-1.5 rounded-sm border font-mono text-[10.5px] cursor-pointer transition-colors',
                      speed === s
                        ? 'bg-fill-3 text-accent border-accent/45'
                        : 'bg-fill-1 text-ink-3 border-rim hover:text-ink'
                    )}
                  >
                    {s === 4 && <FastForward className="inline size-3 mr-0.5 -mt-0.5" />}
                    {s}×
                  </button>
                ))}
              </div>
            ) : (
              <Button
                variant="primary"
                size="sm"
                icon={<Send />}
                onClick={onCommitTurn}
                kbd="Space"
              >
                <span className="hidden md:inline">Commit Turn</span>
                <span className="md:hidden">Turn</span>
                {state.pendingOrders.length > 0 && (
                  <span className="ml-1 px-1.5 py-px rounded-full bg-solar-ink/20 text-[10px] font-mono">
                    {state.pendingOrders.length}
                  </span>
                )}
              </Button>
            )}

            <div className="hidden 2xl:flex items-center gap-1 px-2 h-7 rounded-sm border border-rim bg-fill-1 font-mono text-[10px] text-signal">
              <Zap className="size-3" />
              <span>+{player.researchPerMonth.toFixed(1)}</span>
            </div>

            <CommandBarDivider className="mx-0.5" />

            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-pressed={strategyOpen}
              aria-label="Toggle Strategy drawer"
              title="Toggle Strategy drawer"
              icon={<PanelLeft />}
              onClick={onToggleStrategy}
            />
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-pressed={inspectorOpen}
              aria-label="Toggle Inspector drawer"
              title="Toggle Inspector drawer"
              icon={<PanelRight />}
              onClick={onToggleInspector}
            />
            <AppearanceToggle />
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-label="Cinema mode (U)"
              title="Cinema mode · U"
              icon={<Maximize2 />}
              onClick={onEnterCinema}
            />
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-label="New campaign"
              title="Start new campaign"
              icon={<RotateCcw />}
              onClick={onReset}
            />
          </div>
        }
      />

      {/* Slim 3-Tier Resource Ticker Strip */}
      <div className="relative flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 py-1 bg-glass-strong/95 backdrop-blur-xl border-b border-rim">
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
          {(['primary', 'secondary', 'strategic'] as const).map((tier, tIdx) => (
            <div
              key={tier}
              className={cx(
                'flex flex-wrap items-center gap-1',
                tIdx > 0 && 'pl-1.5 border-l border-line-strong'
              )}
            >
              <span className="text-[8.5px] font-mono uppercase tracking-[0.08em] text-ink-3 hidden 2xl:inline">
                {tier === 'primary' ? 'T1' : tier === 'secondary' ? 'T2' : 'T3'}
              </span>
              {RESOURCES.filter((r) => r.tier === tier).map((r) => {
                const val = player.resources[r.key];
                const delta = player.netFlow[r.key];
                return (
                  <div
                    key={r.key}
                    title={`${r.label} (${tier}) — Stock: ${val.toFixed(1)}, Net: ${delta >= 0 ? '+' : ''}${delta.toFixed(1)}/mo`}
                    className="inline-flex items-center gap-0.5 h-[20px] px-1 rounded-xs bg-fill-1 border border-line whitespace-nowrap"
                  >
                    <span
                      className="size-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: r.colorHex }}
                      aria-hidden
                    />
                    <span className="font-mono text-[8.5px] text-ink-3">{r.shortLabel}</span>
                    <span className="zk-num text-[10px] font-medium text-ink">
                      {Math.floor(val)}
                    </span>
                    <span
                      className={cx(
                        'zk-num text-[8.5px]',
                        delta > 0.05 ? 'text-ok' : delta < -0.05 ? 'text-danger' : 'text-ink-3'
                      )}
                    >
                      {delta >= 0 ? '+' : ''}
                      {delta.toFixed(1)}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Badge
            tone={
              dep.lanthanideReserveFrac <= 0.2
                ? 'danger'
                : dep.lanthanideReserveFrac <= 0.55
                  ? 'warn'
                  : 'ok'
            }
            variant="outline"
            title="Earth easy-access lanthanide reserves (basics never deplete)"
          >
            Earth LAN {Math.round(dep.lanthanideReserveFrac * 100)}%
          </Badge>
          {player.shippingTaxLastMonth.ice + player.shippingTaxLastMonth.energy > 0 && (
            <Badge tone="neutral" variant="soft">
              Tax -{player.shippingTaxLastMonth.ice.toFixed(1)} ICE / -{player.shippingTaxLastMonth.energy.toFixed(1)} PWR
            </Badge>
          )}
        </div>

        <span aria-hidden className="zk-hairline-glow pointer-events-none absolute inset-x-0 bottom-0 opacity-60" />
        <div className="absolute inset-x-0 bottom-0 h-[2px] bg-line/40 overflow-hidden pointer-events-none">
          <div
            className="h-full bg-gradient-to-r from-signal to-accent transition-none"
            style={{ width: `${Math.min(100, Math.max(0, tickProgress * 100))}%` }}
          />
        </div>
      </div>
    </div>
  );
}
