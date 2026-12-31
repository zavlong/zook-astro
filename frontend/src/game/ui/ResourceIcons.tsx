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
  Layers,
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
  organics: '#d99b52',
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

function OrganicsOilSvg({
  style,
  className,
}: {
  style: React.CSSProperties;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      style={style}
      className={cx('shrink-0', className)}
      fill="none"
      aria-hidden
    >
      {/* Crude hydrocarbon drop */}
      <path
        d="M12 2.5C12 2.5 5.5 10.2 5.5 15a6.5 6.5 0 0 0 13 0C18.5 10.2 12 2.5 12 2.5z"
        fill="currentColor"
        fillOpacity="0.34"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      {/* Hydrocarbon meniscus / barrel accent band */}
      <path
        d="M6.4 13.6c1.9 1 3.7-1 5.6 0s3.7-1 5.6 0"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeOpacity="0.72"
        strokeLinecap="round"
      />
      {/* Viscous specular sheen */}
      <path
        d="M9.2 15.6a2.8 2.8 0 0 0 2.6 2.6"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MetalsIngotsSvg({
  style,
  className,
}: {
  style: React.CSSProperties;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      style={style}
      className={cx('shrink-0', className)}
      fill="none"
      aria-hidden
    >
      {/* Top chamfered ingot */}
      <path
        d="M8.6 6.2h6.8l1.7 4.6H6.9l1.7-4.6z"
        fill="currentColor"
        fillOpacity="0.38"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path d="M9.2 8h5.6" stroke="currentColor" strokeWidth="1.1" strokeOpacity="0.7" strokeLinecap="round" />
      {/* Bottom-left ingot */}
      <path
        d="M3.7 13.4h6.3l1.5 4.8H2.2l1.5-4.8z"
        fill="currentColor"
        fillOpacity="0.28"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      {/* Bottom-right ingot */}
      <path
        d="M14 13.4h6.3l1.5 4.8h-9.3l1.5-4.8z"
        fill="currentColor"
        fillOpacity="0.28"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PolymersChainSvg({
  style,
  className,
}: {
  style: React.CSSProperties;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      style={style}
      className={cx('shrink-0', className)}
      fill="none"
      aria-hidden
    >
      {/* Left hexagonal monomer ring */}
      <polygon
        points="7.2,6.4 10.9,8.5 10.9,12.8 7.2,14.9 3.5,12.8 3.5,8.5"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      {/* Inner double-bond accent */}
      <path d="M5.4 9.7v2" stroke="currentColor" strokeWidth="1.25" strokeOpacity="0.85" strokeLinecap="round" />
      {/* Covalent linker between rings */}
      <path d="M10.9 10.8l2.2 1.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      {/* Right hexagonal monomer ring */}
      <polygon
        points="16.8,9.1 20.5,11.2 20.5,15.5 16.8,17.6 13.1,15.5 13.1,11.2"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path d="M18.6 12.4v2" stroke="currentColor" strokeWidth="1.25" strokeOpacity="0.85" strokeLinecap="round" />
      {/* Side-chain stubs with terminal monomer nodes */}
      <path d="M7.2 6.4V4.1M16.8 17.6v2.3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="7.2" cy="3.6" r="1.45" fill="currentColor" />
      <circle cx="16.8" cy="20.4" r="1.45" fill="currentColor" />
    </svg>
  );
}

function AlloysGirderSvg({
  style,
  className,
}: {
  style: React.CSSProperties;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      style={style}
      className={cx('shrink-0', className)}
      fill="none"
      aria-hidden
    >
      {/* Heavy flanged structural I-beam / forged alloy plate */}
      <path
        d="M4.2 5.2h12.8L19.8 7v1.7H14.5v6.6h5.3V17l-2.8 1.8H4.2V15.3h5.3V8.7H4.2V5.2z"
        fill="currentColor"
        fillOpacity="0.28"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      {/* Recessed central web bevel */}
      <path d="M12 8.7v6.6" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.65" />
      {/* Top & bottom structural flange rivets */}
      <circle cx="6.8" cy="7" r="0.9" fill="currentColor" />
      <circle cx="12" cy="7" r="0.9" fill="currentColor" />
      <circle cx="6.8" cy="17" r="0.9" fill="currentColor" />
      <circle cx="12" cy="17" r="0.9" fill="currentColor" />
    </svg>
  );
}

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
      return <OrganicsOilSvg style={style} className={className} />;
    case 'silicates':
      return <Gem style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'metals':
      return <MetalsIngotsSvg style={style} className={className} />;
    case 'energy':
      return <Zap style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'food':
      return <Wheat style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'polymers':
      return <PolymersChainSvg style={style} className={className} />;
    case 'alloys':
      return <AlloysGirderSvg style={style} className={className} />;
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
      return <AlloysGirderSvg style={s} className={className} />;
    case 'electronics':
      return <Cpu style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'polymers':
      return <PolymersChainSvg style={s} className={className} />;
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
