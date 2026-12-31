/**
 * Zook Astro: Early Space Age — Tier-Coded SVG Resource Icons & Shared Glyphs
 *
 * Strict rule: ZERO 3-letter resource ticker tags and ZERO pastel status dots.
 * Full resource names, tier labels, and income/upkeep breakdowns live solely in
 * hover tooltips (`title` + optional popover card).
 */

import {
  Anchor,
  Compass,
  Cpu,
  Crown,
  Diamond,
  Flame,
  FlaskConical,
  Fuel,
  Gem,
  Hexagon,
  Layers,
  Leaf,
  Orbit,
  Pickaxe,
  Radar,
  Rocket,
  Shield,
  Snowflake,
  Sparkles,
  Sprout,
  Star,
  Sun,
  Wheat,
  Wind,
  Wrench,
  Zap,
} from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { RESOURCE_KEYS, RESOURCE_META } from '../sim/catalog';
import type {
  DistrictType,
  EmpireEmblemId,
  GameResourceKey,
  ResourceMap,
  StationBayId,
} from '../sim/types';

/** Tier-coded tint classes (T1 cyan/slate, T2 amber/emerald/sky, T3 lime/rose/gold). */
export const RESOURCE_ICON_COLOR: Record<GameResourceKey, string> = {
  // Tier 1: Primary
  ice: '#67e8f9',
  gas: '#a5b4fc',
  organics: '#6ee7b7',
  silicates: '#cbd5e1',
  metals: '#94a3b8',
  // Tier 2: Secondary
  energy: '#f5b84c',
  food: '#4fd6a2',
  polymers: '#c084fc',
  alloys: '#fb923c',
  electronics: '#58c4ff',
  // Tier 3: Strategic
  actinides: '#a3e635',
  lanthanides: '#f472b6',
  nobleGases: '#fde047',
};

const TIER_LABEL = {
  primary: 'Tier 1 · Primary',
  secondary: 'Tier 2 · Secondary',
  strategic: 'Tier 3 · Strategic',
} as const;

export function ResourceIcon({
  resource,
  size = 14,
  className,
}: {
  resource: GameResourceKey;
  size?: number;
  className?: string;
}) {
  const color = RESOURCE_ICON_COLOR[resource];
  const style = { width: size, height: size, color };

  switch (resource) {
    case 'ice':
      return <Snowflake style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'gas':
      return <Wind style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'organics':
      return <Leaf style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'silicates':
      return <Gem style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'metals':
      return <Layers style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'energy':
      return <Zap style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'food':
      return <Wheat style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'polymers':
      return <Hexagon style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'alloys':
      return <Shield style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'electronics':
      return <Cpu style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'actinides':
      // Crisp custom radiation trefoil SVG
      return (
        <svg
          viewBox="0 0 24 24"
          style={style}
          className={cx('shrink-0', className)}
          fill="currentColor"
          aria-hidden
        >
          <circle cx="12" cy="12" r="2.3" />
          <path d="M12 2.5a9.5 9.5 0 0 0-8.2 4.75l4.3 2.5A4.6 4.6 0 0 1 12 7.4z" />
          <path d="M20.2 7.25A9.5 9.5 0 0 0 12 2.5v4.9a4.6 4.6 0 0 1 3.9 2.35z" />
          <path d="M7.9 14.3l-4.3 2.5a9.5 9.5 0 0 0 16.8 0l-4.3-2.5a4.6 4.6 0 0 1-8.2 0z" />
        </svg>
      );
    case 'lanthanides':
      return <Diamond style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'nobleGases':
      // Pressurized noble-gas canister / flask SVG
      return (
        <svg
          viewBox="0 0 24 24"
          style={style}
          className={cx('shrink-0', className)}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="M9 3h6" />
          <path d="M10 3v3.2a2 2 0 0 1-.8 1.6L7.5 9a3 3 0 0 0-1.2 2.4V18a3 3 0 0 0 3 3h5.4a3 3 0 0 0 3-3v-6.6a3 3 0 0 0-1.2-2.4l-1.7-1.2a2 2 0 0 1-.8-1.6V3" />
          <path d="M6.5 14h11" strokeOpacity="0.65" />
        </svg>
      );
  }
}

export function ResourceStatPill({
  resource,
  amount,
  delta,
  reservePct,
}: {
  resource: GameResourceKey;
  amount: number;
  delta: number;
  reservePct?: number;
}) {
  const meta = RESOURCE_META[resource];
  const sign = delta > 0.05 ? '+' : '';
  const deltaStr = `${sign}${delta.toFixed(Math.abs(delta) >= 10 ? 0 : 1)}`;
  const tooltip = [
    `${meta.label} (${TIER_LABEL[meta.tier]})`,
    `Stockpile: ${amount.toFixed(1)}`,
    `Net/mo: ${deltaStr}`,
    reservePct !== undefined ? `Homeworld Reserve: ${reservePct}%` : null,
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <div
      title={tooltip}
      className={cx(
        'group relative flex items-center gap-1 px-1.5 h-6 rounded-[4px] border border-transparent',
        'hover:border-rim hover:bg-fill-2 transition-colors cursor-default select-none'
      )}
    >
      <ResourceIcon resource={resource} size={13} />
      <span className="zk-num text-[10.5px] font-medium text-ink leading-none">
        {Math.floor(amount)}
      </span>
      <span
        className={cx(
          'zk-num text-[9.5px] leading-none',
          delta > 0.05 ? 'text-ok' : delta < -0.05 ? 'text-danger' : 'text-ink-3'
        )}
      >
        {deltaStr}
      </span>
      {reservePct !== undefined && reservePct <= 50 && (
        <span className="zk-num text-[8.5px] text-warn leading-none">
          {reservePct}%
        </span>
      )}
    </div>
  );
}

export function ResourceCostStrip({
  cost,
  resources,
  iconSize = 12,
  className,
}: {
  cost: Partial<ResourceMap>;
  resources?: ResourceMap;
  iconSize?: number;
  className?: string;
}) {
  const entries = RESOURCE_KEYS.map((k) => [k, cost[k] ?? 0] as const).filter(([, v]) => v > 0);
  if (entries.length === 0) return null;

  return (
    <div className={cx('flex flex-wrap items-center gap-x-2 gap-y-0.5', className)}>
      {entries.map(([key, val]) => {
        const meta = RESOURCE_META[key];
        const cantAfford = resources ? resources[key] + 1e-6 < val : false;
        return (
          <span
            key={key}
            title={`${meta.label}: ${val} (${TIER_LABEL[meta.tier]})`}
            className={cx(
              'inline-flex items-center gap-0.5 zk-num text-[10px] leading-none',
              cantAfford ? 'text-danger font-medium' : 'text-ink-2'
            )}
          >
            <ResourceIcon resource={key} size={iconSize} />
            {val}
          </span>
        );
      })}
    </div>
  );
}

export function ResourceFlowStrip({
  inputs,
  outputs,
  research = 0,
  iconSize = 11,
  className,
}: {
  inputs?: Partial<ResourceMap>;
  outputs?: Partial<ResourceMap>;
  research?: number;
  iconSize?: number;
  className?: string;
}) {
  const inList = RESOURCE_KEYS.map((k) => [k, inputs?.[k] ?? 0] as const).filter(([, v]) => v > 0);
  const outList = RESOURCE_KEYS.map((k) => [k, outputs?.[k] ?? 0] as const).filter(([, v]) => v > 0);
  if (inList.length === 0 && outList.length === 0 && research <= 0) return null;

  return (
    <div className={cx('flex flex-wrap items-center gap-x-2 gap-y-0.5', className)}>
      {inList.map(([key, val]) => (
        <span
          key={`in-${key}`}
          title={`Upkeep · ${RESOURCE_META[key].label}: -${val}/mo`}
          className="inline-flex items-center gap-0.5 zk-num text-[9.5px] text-danger/90 leading-none"
        >
          <ResourceIcon resource={key} size={iconSize} />-{val}
        </span>
      ))}
      {outList.map(([key, val]) => (
        <span
          key={`out-${key}`}
          title={`Output · ${RESOURCE_META[key].label}: +${val}/mo`}
          className="inline-flex items-center gap-0.5 zk-num text-[9.5px] text-ok leading-none"
        >
          <ResourceIcon resource={key} size={iconSize} />+{val}
        </span>
      ))}
      {research > 0 && (
        <span
          title={`Research: +${research}/mo`}
          className="inline-flex items-center gap-0.5 zk-num text-[9.5px] text-signal leading-none"
        >
          <Sparkles style={{ width: iconSize, height: iconSize }} className="shrink-0" aria-hidden />
          +{research}
        </span>
      )}
    </div>
  );
}

export function DistrictIcon({
  district,
  size = 13,
  className,
}: {
  district: DistrictType | null;
  size?: number;
  className?: string;
}) {
  const s = { width: size, height: size };
  switch (district) {
    case 'spaceport':
      return <Rocket style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'extraction':
    case 'deep_mining':
      return <Pickaxe style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'energy':
      return <Zap style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'agriculture':
      return <Sprout style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'urban_research':
      return <FlaskConical style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'alloys':
      return <Shield style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'electronics':
      return <Cpu style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'polymers':
      return <Hexagon style={s} className={cx('shrink-0', className)} aria-hidden />;
    default:
      return <Layers style={s} className={cx('shrink-0', className)} aria-hidden />;
  }
}

export function StationRoleIcon({
  role,
  size = 13,
  className,
}: {
  role: StationBayId | string | null | undefined;
  size?: number;
  className?: string;
}) {
  const s = { width: size, height: size };
  switch (role) {
    case 'propellant_depot':
      return <Fuel style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'solar_radiator':
    case 'solar_research':
      return <Sun style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'orbital_shipyard':
      return <Wrench style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'sensor_relay':
      return <Radar style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'gas_scoop':
    case 'gas_skimmer':
    case 'noble_harvester':
    case 'volatile_refinery':
      return <Wind style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'hydroponics':
      return <Sprout style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'defense_grid':
      return <Shield style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'trade_hub':
      return <Anchor style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'ftl_drydock':
      return <Rocket style={s} className={cx('shrink-0', className)} aria-hidden />;
    default:
      return <Orbit style={s} className={cx('shrink-0', className)} aria-hidden />;
  }
}

export function EmpireEmblem({
  emblem,
  color = '#58c4ff',
  size = 14,
  className,
}: {
  emblem: EmpireEmblemId;
  color?: string;
  size?: number;
  className?: string;
}) {
  const style = { width: size, height: size, color };
  switch (emblem) {
    case 'eagle':
      return <Crown style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'stars':
      return <Star style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'bear':
      return <Shield style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'dragon':
      return <Flame style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'sun':
      return <Sun style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'chakra':
      return <Sparkles style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'compass':
      return <Compass style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'orbit':
      return <Orbit style={style} className={cx('shrink-0', className)} aria-hidden />;
  }
}
