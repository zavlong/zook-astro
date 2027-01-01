/**
 * Zook Astro: Early Space Age — Slim Full-Bleed Grand Strategy Top Bar
 *
 * - Icon-only resource counters (ZERO 3-letter ticker tags, full details in hover tooltips)
 * - Top-center strictly reserved for `System` / `Surface` and `3D` / `2D`
 * - Right side holds WEGO/RTwP clock controls & Commit Turn
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FastForward,
  Globe,
  Map as MapIcon,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Save,
  Send,
} from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { cx } from '../../core/utils/cx';
import {
  RESEARCH_FIELDS,
  RESOURCES,
} from '../sim/catalog';
import {
  computeResearchFlowBreakdown,
  computeResourceFlowBreakdown,
} from '../sim/economyTick';
import { computeResourceStockpileByDepot } from '../sim/localLogistics';
import { formatSimDateWithDay } from '../sim/tickEngine';
import type { GameResourceKey, GameState, TickMode } from '../sim/types';
import {
  EmpireEmblem,
  RESEARCH_FIELD_COLOR,
  ResearchIcon,
  ResourceStatPill,
} from './ResourceIcons';
import {
  TopBarBreakdownPopover,
  type ActiveTopBarStat,
} from './TopBarBreakdownPopover';

export type CenterView = 'orrery' | 'surface';

export interface GameTopBarProps {
  state: GameState;
  centerView: CenterView;
  surfaceMode: 'globe' | 'map';
  selectedBodyName: string;
  isPlaying: boolean;
  speed: 1 | 2 | 4;
  progressBarRef?: React.RefObject<HTMLDivElement | null>;
  dateLabelRef?: React.RefObject<HTMLSpanElement | null>;
  onChangeView: (view: CenterView) => void;
  onChangeSurfaceMode: (mode: 'globe' | 'map') => void;
  onEnterCinema: () => void;
  onTogglePlay: () => void;
  onChangeSpeed: (speed: 1 | 2 | 4) => void;
  onChangeMode: (mode: TickMode) => void;
  onStepDay?: () => void;
  onCommitTurn: () => void;
  onOpenSaveLoad: () => void;
  onReset: () => void;
}

const SHORT_ACT_LABEL = { 1: 'ACT I', 2: 'ACT II', 3: 'ACT III' } as const;

export function GameTopBar({
  state,
  centerView,
  surfaceMode,
  isPlaying,
  speed,
  progressBarRef,
  dateLabelRef,
  onChangeView,
  onChangeSurfaceMode,
  onEnterCinema,
  onTogglePlay,
  onChangeSpeed,
  onChangeMode,
  onStepDay,
  onCommitTurn,
  onOpenSaveLoad,
  onReset,
}: GameTopBarProps) {
  const player = state.factions.find((f) => f.isPlayer)!;
  const dep = state.homeworldDepletion;

  const [hoveredStat, setHoveredStat] = useState<ActiveTopBarStat | null>(null);
  const [pinnedStat, setPinnedStat] = useState<ActiveTopBarStat | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);

  const activeStat = pinnedStat ?? hoveredStat;
  const resourceBreakdowns = useMemo(
    () => (activeStat?.kind === 'resource' ? computeResourceFlowBreakdown(state, player.id) : null),
    [state, player.id, activeStat?.kind]
  );
  const researchBreakdowns = useMemo(
    () => (activeStat?.kind === 'research' ? computeResearchFlowBreakdown(state, player.id) : null),
    [state, player.id, activeStat?.kind]
  );
  const depotBreakdown = useMemo(
    () =>
      activeStat?.kind === 'resource'
        ? computeResourceStockpileByDepot(state, player.id, activeStat.key)
        : undefined,
    [state, player.id, activeStat?.kind, activeStat?.key]
  );

  useEffect(() => {
    if (!pinnedStat) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPinnedStat(null);
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (barRef.current?.contains(target)) return;
      setPinnedStat(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, [pinnedStat]);

  const measurePill = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return { centerX: r.left + r.width * 0.5, bottomY: r.bottom };
  };

  const reservePctFor = (key: GameResourceKey): number | undefined =>
    key === 'lanthanides'
      ? Math.round(dep.lanthanideReserveFrac * 100)
      : key === 'actinides'
        ? Math.round(dep.actinideReserveFrac * 100)
        : key === 'nobleGases'
          ? Math.round(dep.nobleGasReserveFrac * 100)
          : undefined;

  const civic = RESOURCES.filter((r) => r.tier === 'civic');
  const t1 = RESOURCES.filter((r) => r.tier === 'primary');
  const t2 = RESOURCES.filter((r) => r.tier === 'secondary');
  const t3 = RESOURCES.filter((r) => r.tier === 'strategic');

  return (
    <header className="pointer-events-none fixed top-0 inset-x-0 z-40 flex flex-col">
      <div className="pointer-events-auto relative h-11 px-3 flex items-center justify-between gap-2 bg-[rgb(5_8_15/0.82)] backdrop-blur-md border-b border-rim/85 shadow-zk-1">
        {/* Left: Home mark, Player Nation emblem/code, Date & Act */}
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <a
            href="/"
            title="Zook Astro Simulator"
            className="size-7 rounded-sm flex items-center justify-center hover:bg-fill-2 transition-colors shrink-0"
          >
            <svg viewBox="0 0 24 24" className="size-[18px] text-ink overflow-visible" aria-hidden>
              <circle cx="12" cy="12" r="8" fill="none" stroke="var(--zk-signal)" strokeOpacity="0.55" strokeWidth="1.1" />
              <ellipse
                cx="12"
                cy="12"
                rx="11"
                ry="4.2"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.8"
                strokeWidth="1.1"
                transform="rotate(-24 12 12)"
              />
              <circle cx="12" cy="12" r="2.4" fill="var(--zk-accent)" />
            </svg>
          </a>
          <div
            className="inline-flex items-center gap-1.5 h-6 px-2 rounded-sm border bg-fill-1 text-[10.5px] font-mono"
            style={{ borderColor: `${player.colorHex}66` }}
            title={`${player.name} (${player.shortName})`}
          >
            <EmpireEmblem emblem={player.emblem} color={player.colorHex} size={12} />
            <span className="font-semibold" style={{ color: player.colorHex }}>
              {player.shortName}
            </span>
          </div>
          <Badge tone={state.act === 1 ? 'signal' : state.act === 2 ? 'accent' : 'ok'} variant="soft">
            {SHORT_ACT_LABEL[state.act]}
          </Badge>
        </div>

        {/* Center: STRICTLY System / Surface and 3D / 2D */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="inline-flex items-center p-0.5 rounded-sm bg-fill-1 border border-rim">
            <button
              type="button"
              onClick={() => onChangeView('orrery')}
              aria-pressed={centerView === 'orrery'}
              className={cx(
                'h-6 px-2.5 rounded-xs text-[11px] font-medium cursor-pointer transition-colors',
                centerView === 'orrery' ? 'bg-accent/22 text-accent' : 'text-ink-2 hover:text-ink'
              )}
            >
              System
            </button>
            <button
              type="button"
              onClick={() => onChangeView('surface')}
              aria-pressed={centerView === 'surface'}
              className={cx(
                'h-6 px-2.5 rounded-xs text-[11px] font-medium cursor-pointer transition-colors',
                centerView === 'surface' ? 'bg-signal/22 text-signal' : 'text-ink-2 hover:text-ink'
              )}
            >
              Surface
            </button>
          </div>

          {centerView === 'surface' && (
            <div className="inline-flex items-center p-0.5 rounded-sm bg-fill-1 border border-rim">
              <button
                type="button"
                onClick={() => onChangeSurfaceMode('globe')}
                aria-pressed={surfaceMode === 'globe'}
                className={cx(
                  'inline-flex items-center gap-1 h-6 px-2 rounded-xs font-mono text-[10px] cursor-pointer transition-colors',
                  surfaceMode === 'globe' ? 'bg-accent/20 text-accent' : 'text-ink-2 hover:text-ink'
                )}
              >
                <Globe className="size-3" />
                3D
              </button>
              <button
                type="button"
                onClick={() => onChangeSurfaceMode('map')}
                aria-pressed={surfaceMode === 'map'}
                className={cx(
                  'inline-flex items-center gap-1 h-6 px-2 rounded-xs font-mono text-[10px] cursor-pointer transition-colors',
                  surfaceMode === 'map' ? 'bg-signal/20 text-signal' : 'text-ink-2 hover:text-ink'
                )}
              >
                <MapIcon className="size-3" />
                2D
              </button>
            </div>
          )}
        </div>

        {/* Right: Date, Clock Mode, Turn/Play, Cinema, Reset */}
        <div className="flex items-center gap-1 shrink-0">
          <span
            ref={dateLabelRef}
            className="inline-flex items-center h-6 px-2 rounded-sm border border-rim bg-fill-1 zk-num text-[11px] font-semibold text-ink whitespace-nowrap min-w-[92px] justify-center"
            title="Current simulation date"
          >
            {formatSimDateWithDay(state.startYear, state.month).label}
          </span>

          <div
            role="group"
            aria-label="Clock mode"
            className="inline-flex items-center p-0.5 rounded-sm bg-fill-1 border border-rim"
          >
            <button
              type="button"
              onClick={() => onChangeMode('wego')}
              aria-pressed={state.tickMode === 'wego'}
              className={cx(
                'h-6 px-1.5 rounded-xs font-mono text-[9.5px] uppercase cursor-pointer transition-colors',
                state.tickMode === 'wego' ? 'bg-signal/20 text-signal' : 'text-ink-3 hover:text-ink'
              )}
            >
              WEGO
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('rtwp')}
              aria-pressed={state.tickMode === 'rtwp'}
              className={cx(
                'h-6 px-1.5 rounded-xs font-mono text-[9.5px] uppercase cursor-pointer transition-colors',
                state.tickMode === 'rtwp' ? 'bg-accent/20 text-accent' : 'text-ink-3 hover:text-ink'
              )}
            >
              RTwP
            </button>
          </div>

          {state.tickMode === 'rtwp' ? (
            <div className="flex items-center gap-1">
              <Button
                variant={isPlaying ? 'accent' : 'primary'}
                size="xs"
                icon={isPlaying ? <Pause /> : <Play />}
                onClick={onTogglePlay}
              >
                {isPlaying ? 'Pause' : 'Play'}
              </Button>
              {([1, 2, 4] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onChangeSpeed(s)}
                  className={cx(
                    'h-6 px-1.5 rounded-xs border font-mono text-[10px] cursor-pointer',
                    speed === s ? 'bg-fill-3 text-accent border-accent/45' : 'bg-fill-1 text-ink-3 border-rim hover:text-ink'
                  )}
                >
                  {s === 4 && <FastForward className="inline size-2.5 mr-0.5 -mt-0.5" />}
                  {s}×
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-1">
              {onStepDay && (
                <Button
                  variant="secondary"
                  size="xs"
                  title="Advance 1 day — launch ships on exact daily window (D)"
                  onClick={onStepDay}
                  kbd="D"
                >
                  +1d
                </Button>
              )}
              <Button
                variant="primary"
                size="xs"
                icon={<Send />}
                onClick={onCommitTurn}
                kbd="Space"
              >
                Turn
                {state.pendingOrders.length > 0 && (
                  <span className="ml-1 px-1 rounded-full bg-solar-ink/20 font-mono text-[9.5px]">
                    {state.pendingOrders.length}
                  </span>
                )}
              </Button>
            </div>
          )}

          <Button
            variant="secondary"
            size="xs"
            data-save-game-btn
            icon={<Save />}
            title="Save / Load Game (Ctrl+S to Quick Save)"
            onClick={onOpenSaveLoad}
          >
            Save
          </Button>
          <Button
            variant="ghost"
            size="xs"
            iconOnly
            aria-label="Cinema mode (U)"
            title="Cinema mode (U)"
            icon={<Maximize2 />}
            onClick={onEnterCinema}
          />
          <Button
            variant="ghost"
            size="xs"
            iconOnly
            aria-label="Reset campaign"
            title="Reset campaign"
            icon={<RotateCcw />}
            onClick={onReset}
          />
        </div>
      </div>

      {/* Slim icon-only resource bar (Civic | T1 | T2 | T3 | Research) */}
      <div
        ref={barRef}
        className="pointer-events-auto self-center mt-1.5 zk-glass flex items-center gap-px px-1.5 py-0.5 rounded-full border border-rim/80 bg-[rgb(6_10_18/0.76)] backdrop-blur-md shadow-zk-1 overflow-x-auto max-w-[calc(100vw-16px)]"
      >
        {[civic, t1, t2, t3].map((group, gi) => (
          <div key={gi} className="flex items-center gap-px shrink-0">
            {gi > 0 && <div className="w-px h-3.5 bg-line mx-1 shrink-0" aria-hidden />}
            {group.map((r) => {
              const isPinned = pinnedStat?.kind === 'resource' && pinnedStat.key === r.key;
              const isActive = activeStat?.kind === 'resource' && activeStat.key === r.key;
              return (
                <ResourceStatPill
                  key={r.key}
                  resource={r.key}
                  amount={player.resources[r.key]}
                  delta={player.netFlow[r.key]}
                  reservePct={reservePctFor(r.key)}
                  active={isActive}
                  suppressNativeTitle
                  onMouseEnter={(e) => {
                    const pos = measurePill(e.currentTarget);
                    setHoveredStat({ kind: 'resource', key: r.key, ...pos });
                  }}
                  onMouseLeave={() =>
                    setHoveredStat((prev) =>
                      prev?.kind === 'resource' && prev.key === r.key ? null : prev
                    )
                  }
                  onClick={(e) => {
                    const pos = measurePill(e.currentTarget);
                    setPinnedStat((prev) =>
                      isPinned && prev ? null : { kind: 'resource', key: r.key, ...pos }
                    );
                  }}
                />
              );
            })}
          </div>
        ))}
        <div className="w-px h-3.5 bg-line mx-1 shrink-0" aria-hidden />
        <div
          className="inline-flex items-center gap-px shrink-0"
          aria-label="Research output per month"
        >
          {RESEARCH_FIELDS.map((field) => {
            const isPinned = pinnedStat?.kind === 'research' && pinnedStat.key === field;
            const isActive = activeStat?.kind === 'research' && activeStat.key === field;
            return (
              <button
                key={field}
                type="button"
                data-research-pill={field}
                aria-pressed={isActive}
                onMouseEnter={(e) => {
                  const pos = measurePill(e.currentTarget);
                  setHoveredStat({ kind: 'research', key: field, ...pos });
                }}
                onMouseLeave={() =>
                  setHoveredStat((prev) =>
                    prev?.kind === 'research' && prev.key === field ? null : prev
                  )
                }
                onClick={(e) => {
                  const pos = measurePill(e.currentTarget);
                  setPinnedStat((prev) =>
                    isPinned && prev ? null : { kind: 'research', key: field, ...pos }
                  );
                }}
                className={cx(
                  'inline-flex items-center gap-0.5 px-1 h-6 rounded-[4px] border shrink-0',
                  'font-mono text-[9.5px] transition-colors cursor-pointer select-none',
                  isActive
                    ? 'border-accent/65 bg-fill-3'
                    : 'border-transparent hover:border-rim hover:bg-fill-2'
                )}
                style={{ color: RESEARCH_FIELD_COLOR[field] }}
              >
                <ResearchIcon field={field} size={11} />
                <span className="zk-num leading-none">
                  +{player.researchPerMonth[field].toFixed(0)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Grouped-by-tile-type Income & Expense Breakdown Popover (Resources & Research) */}
      {activeStat &&
        (activeStat.kind === 'resource' ? resourceBreakdowns : researchBreakdowns) && (
          <TopBarBreakdownPopover
            active={activeStat}
            pinned={Boolean(pinnedStat)}
            breakdown={
              activeStat.kind === 'resource'
                ? resourceBreakdowns![activeStat.key]
                : researchBreakdowns![activeStat.key]
            }
            stockpile={
              activeStat.kind === 'resource' ? player.resources[activeStat.key] : undefined
            }
            reservePct={
              activeStat.kind === 'resource' ? reservePctFor(activeStat.key) : undefined
            }
            depots={depotBreakdown}
            popoverRef={popoverRef}
            onClose={() => setPinnedStat(null)}
          />
        )}

      {state.tickMode === 'rtwp' && (
        <div className="h-[2px] w-full bg-transparent overflow-hidden fixed top-[43px] left-0 pointer-events-none">
          <div ref={progressBarRef} className="h-full bg-accent/80 transition-none" style={{ width: '0%' }} />
        </div>
      )}
    </header>
  );
}
