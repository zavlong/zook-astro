/**
 * Zook Astro: Early Space Age — Slim Translucent Left Icon Rail
 *
 * Replaces the permanently pinned left sidebar. Clicking an icon opens a single
 * floating, dismissible drawer; clicking it again closes it to return 100% map.
 */

import React from 'react';
import {
  ArrowLeftRight,
  Flag,
  FlaskConical,
  ListChecks,
  Navigation,
  Orbit,
  Rocket,
  Trophy,
} from 'lucide-react';
import { cx } from '../../core/utils/cx';

export type RailToolId =
  | 'tech'
  | 'victory'
  | 'fleets'
  | 'logistics'
  | 'log'
  | 'ship_designer'
  | 'station_designer'
  | 'empire_designer';

const RAIL_ITEMS: ReadonlyArray<{
  id: RailToolId;
  label: string;
  icon: React.FC<{ className?: string }>;
  groupBreak?: boolean;
}> = [
  { id: 'tech', label: 'Research & Tech', icon: FlaskConical },
  { id: 'victory', label: 'Victory & Diplomacy', icon: Trophy },
  { id: 'fleets', label: 'Fleets & Shipyard (Build / Upgrade)', icon: Navigation },
  { id: 'logistics', label: 'Trade Routes & Logistics', icon: ArrowLeftRight },
  { id: 'log', label: 'Orders & Event Log', icon: ListChecks },
  { id: 'ship_designer', label: '3D Ship Designer', icon: Rocket, groupBreak: true },
  { id: 'station_designer', label: 'Station / Aerostat Designer', icon: Orbit },
  { id: 'empire_designer', label: 'Empire Designer', icon: Flag },
];

export interface IconRailProps {
  activeTool: RailToolId | null;
  fleetCount: number;
  pendingCount: number;
  routeCount?: number;
  shipyardBadgeCount?: number;
  onSelectTool: (tool: RailToolId | null) => void;
}

export function IconRail({
  activeTool,
  fleetCount,
  pendingCount,
  routeCount = 0,
  shipyardBadgeCount = 0,
  onSelectTool,
}: IconRailProps) {
  return (
    <nav
      aria-label="Strategy tool rail"
      className="pointer-events-auto zk-glass fixed left-3 top-[86px] z-30 flex flex-col items-center gap-1 p-1 rounded-md border border-rim/90 bg-[rgb(6_10_18/0.78)] backdrop-blur-md shadow-zk-2"
    >
      {RAIL_ITEMS.map(({ id, label, icon: Icon, groupBreak }) => {
        const isActive = activeTool === id;
        const badge =
          id === 'fleets' && (shipyardBadgeCount > 0 || fleetCount > 0)
            ? shipyardBadgeCount > 0
              ? shipyardBadgeCount
              : fleetCount
            : id === 'logistics' && routeCount > 0
              ? routeCount
              : id === 'log' && pendingCount > 0
                ? pendingCount
                : null;

        return (
          <React.Fragment key={id}>
            {groupBreak && <div className="w-6 h-px bg-line my-0.5" aria-hidden />}
            <button
              type="button"
              onClick={() => onSelectTool(isActive ? null : id)}
              aria-pressed={isActive}
              aria-label={label}
              title={label}
              className={cx(
                'relative size-9 rounded-[5px] flex items-center justify-center border cursor-pointer transition-colors',
                isActive
                  ? 'bg-accent/20 text-accent border-accent/55 shadow-[0_0_12px_rgba(245,184,76,0.22)]'
                  : 'text-ink-2 border-transparent hover:text-ink hover:bg-fill-2 hover:border-line'
              )}
            >
              <Icon className="size-[17px]" />
              {badge !== null && (
                <span
                  className={cx(
                    'absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full',
                    'flex items-center justify-center zk-num text-[8.5px] font-semibold leading-none border border-[#060b16]',
                    id === 'log' ? 'bg-accent text-[#060b16]' : 'bg-signal text-[#060b16]'
                  )}
                >
                  {badge}
                </span>
              )}
            </button>
          </React.Fragment>
        );
      })}
    </nav>
  );
}
