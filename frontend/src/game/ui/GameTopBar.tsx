import {
  ArrowLeft,
  FastForward,
  Pause,
  Play,
  RotateCcw,
  Send,
  Zap,
} from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { cx } from '../../core/utils/cx';
import { RESOURCES } from '../sim/catalog';
import { formatSimDate } from '../sim/tickEngine';
import type { GameState, TickMode } from '../sim/types';

export interface GameTopBarProps {
  state: GameState;
  isPlaying: boolean;
  speed: 1 | 2 | 4;
  tickProgress: number;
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
  isPlaying,
  speed,
  tickProgress,
  onTogglePlay,
  onChangeSpeed,
  onChangeMode,
  onCommitTurn,
  onReset,
}: GameTopBarProps) {
  const player = state.factions.find((f) => f.isPlayer)!;
  const dep = state.homeworldDepletion;

  return (
    <header className="relative shrink-0 z-20 border-b border-rim bg-glass-strong backdrop-blur-xl px-3 py-2 flex flex-col gap-2">
      {/* Row 1: Identity, Date/Act, Depletion Badge, WEGO/RTwP Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <a
            href="/"
            className="inline-flex items-center gap-1 h-7 px-2 rounded-sm border border-rim text-[11px] font-mono text-ink-2 hover:text-ink hover:bg-fill-2 transition-colors whitespace-nowrap"
            title="Return to Zook Astro Simulator"
          >
            <ArrowLeft className="size-3.5" />
            <span>Sim</span>
          </a>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-display text-[14px] font-semibold tracking-[0.04em] uppercase text-ink truncate">
                Early Space Age
              </h1>
              <Badge tone={state.act === 1 ? 'signal' : state.act === 2 ? 'accent' : 'ok'} variant="soft" dot>
                {SHORT_ACT_LABEL[state.act]}
              </Badge>
              <span className="zk-num text-[12px] font-semibold text-ink">
                {formatSimDate(state.startYear, state.month)}
              </span>
            </div>
          </div>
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
            className="hidden sm:inline-flex"
          >
            Earth LAN {Math.round(dep.lanthanideReserveFrac * 100)}%
          </Badge>
          {player.shippingTaxLastMonth.ice + player.shippingTaxLastMonth.energy > 0 && (
            <Badge tone="neutral" variant="soft" className="hidden md:inline-flex">
              Tax -{player.shippingTaxLastMonth.ice.toFixed(1)} ICE / -{player.shippingTaxLastMonth.energy.toFixed(1)} PWR
            </Badge>
          )}
        </div>

        {/* Right: WEGO / RTwP Unified Tick Controls */}
        <div className="flex items-center gap-2">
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
                'h-6 px-2 rounded-xs font-mono text-[10px] uppercase tracking-[0.08em] cursor-pointer transition-colors',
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
                'h-6 px-2 rounded-xs font-mono text-[10px] uppercase tracking-[0.08em] cursor-pointer transition-colors',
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
                    'h-7 px-2 rounded-sm border font-mono text-[11px] cursor-pointer transition-colors',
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
              Commit Turn
              {state.pendingOrders.length > 0 && (
                <span className="ml-1 px-1.5 py-px rounded-full bg-solar-ink/20 text-[10px] font-mono">
                  {state.pendingOrders.length}
                </span>
              )}
            </Button>
          )}

          <div className="hidden lg:flex items-center gap-1.5 px-2 h-7 rounded-sm border border-rim bg-fill-1 font-mono text-[10.5px] text-signal">
            <Zap className="size-3" />
            <span>+{player.researchPerMonth.toFixed(1)} R&amp;D</span>
          </div>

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
      </div>

      {/* Row 2: 3-Tier Resource Ticker */}
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 pb-0.5">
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
                  className="inline-flex items-center gap-0.5 h-[22px] px-1 rounded-xs bg-fill-1 border border-line whitespace-nowrap"
                >
                  <span
                    className="size-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: r.colorHex }}
                    aria-hidden
                  />
                  <span className="font-mono text-[9px] text-ink-3">{r.shortLabel}</span>
                  <span className="zk-num text-[10.5px] font-medium text-ink">
                    {Math.floor(val)}
                  </span>
                  <span
                    className={cx(
                      'zk-num text-[9px]',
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

      {/* Smooth tick interpolation progress bar along bottom edge */}
      <div className="absolute inset-x-0 bottom-0 h-[2px] bg-line/40 overflow-hidden pointer-events-none">
        <div
          className="h-full bg-gradient-to-r from-signal to-accent transition-none"
          style={{ width: `${Math.min(100, Math.max(0, tickProgress * 100))}%` }}
        />
      </div>
    </header>
  );
}
