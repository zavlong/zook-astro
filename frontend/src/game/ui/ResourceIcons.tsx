/**
 * Zook Astro: Early Space Age — Tier-Coded SVG Resource Icons & Shared Glyphs
 *
 * Strict rule: ZERO 3-letter resource ticker tags and ZERO pastel status dots.
 * Full resource names, tier labels, and income/upkeep breakdowns live solely in
 * hover tooltips (`title` + optional popover card).
 */

import { useState } from 'react';
import {
  Anchor,
  Atom,
  Boxes,
  Building2,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  Cog,
  Compass,
  Cpu,
  Crown,
  Dna,
  Flame,
  FlaskConical,
  Fuel,
  Gem,
  Landmark,
  Layers,
  Orbit,
  Pickaxe,
  Pi,
  Radar,
  Rocket,
  Server,
  Shield,
  Snowflake,
  Sparkles,
  Sprout,
  Star,
  Sun,
  Users,
  Wheat,
  Wind,
  Wrench,
  Zap,
} from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { RESEARCH_FIELDS, RESEARCH_FIELD_META, RESOURCE_KEYS, RESOURCE_META } from '../sim/catalog';
import type {
  DistrictType,
  EmpireEmblemId,
  GameResourceKey,
  ResearchField,
  ResearchMap,
  ResourceMap,
  StationBayId,
} from '../sim/types';

export const RESEARCH_FIELD_COLOR: Record<ResearchField, string> = {
  physics: '#58c4ff',
  materials: '#f472b6',
  engineering: '#fb923c',
  mathematics: '#a78bfa',
  biology: '#4fd6a2',
};

export function ResearchIcon({
  field,
  size = 12,
  className,
}: {
  field: ResearchField;
  size?: number;
  className?: string;
}) {
  const style = { width: size, height: size, color: RESEARCH_FIELD_COLOR[field] };
  switch (field) {
    case 'physics':
      return <Atom style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'materials':
      return <Boxes style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'engineering':
      return <Cog style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'mathematics':
      return <Pi style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'biology':
      return <Dna style={style} className={cx('shrink-0', className)} aria-hidden />;
  }
}

/** Tier-coded tint classes (Civic teal/gold, T1 cyan/slate, T2 amber/emerald/sky, T3 lime/rose/gold). */
export const RESOURCE_ICON_COLOR: Record<GameResourceKey, string> = {
  // Civic: Territory Claiming & Empire
  population: '#2dd4bf',
  money: '#facc15',
  // Tier 1: Primary (Astrophysical Volatiles & Solids)
  water: '#38bdf8',
  ammonia: '#818cf8',
  oxygen: '#7dd3fc',
  gas: '#a78bfa',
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
  antimatter: '#e879f9',
};

export const TIER_LABEL = {
  civic: 'Civic · Empire',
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

function AmmoniaFlaskSvg({
  style,
  className,
}: {
  style: React.CSSProperties;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 24 24" style={style} className={cx('shrink-0', className)} fill="none" aria-hidden>
      {/* Clean round-bottom chemistry flask for ammonia / nitrates */}
      <path d="M9.2 3.2h5.6" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <path
        d="M10.2 3.2v4.6a6.8 6.8 0 1 0 3.6 0V3.2"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Liquid fill band inside bulb */}
      <path
        d="M6 14.5a6.2 6.2 0 0 0 12 0c-2 .9-4-.9-6 0s-4-.9-6 0Z"
        fill="currentColor"
        fillOpacity="0.48"
      />
    </svg>
  );
}

function OxygenBubblesSvg({
  style,
  className,
}: {
  style: React.CSSProperties;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 24 24" style={style} className={cx('shrink-0', className)} fill="none" aria-hidden>
      {/* Paired O2 bubbles */}
      <circle
        cx="9.4"
        cy="14.2"
        r="5.6"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M6.8 13.4a2.8 2.8 0 0 1 2.2-2.2"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
      />
      <circle
        cx="17.2"
        cy="7.8"
        r="3.4"
        fill="currentColor"
        fillOpacity="0.28"
        stroke="currentColor"
        strokeWidth="1.75"
      />
      <path
        d="M15.8 7.2a1.6 1.6 0 0 1 1.1-1.1"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PolymersRollSvg({
  style,
  className,
}: {
  style: React.CSSProperties;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 24 24" style={style} className={cx('shrink-0', className)} fill="none" aria-hidden>
      {/* Industrial spooled composite/polymer sheet roll */}
      <path
        d="M15.4 13.8h5.2a1.2 1.2 0 0 1 1.2 1.2v3.3a1.2 1.2 0 0 1-1.2 1.2H9.6"
        fill="currentColor"
        fillOpacity="0.28"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="3"
        y="5.2"
        width="12.8"
        height="14.3"
        rx="2.6"
        fill="currentColor"
        fillOpacity="0.34"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      {/* Top elliptical core opening */}
      <ellipse
        cx="9.4"
        cy="8.3"
        rx="4.2"
        ry="1.8"
        fill="#080e1a"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <ellipse cx="9.4" cy="8.3" rx="1.5" ry="0.65" fill="currentColor" />
      {/* Subtle wrapped sheet bands */}
      <path d="M5.2 13.3l8.4-2M5.2 16.4l8.4-2" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.65" strokeLinecap="round" />
    </svg>
  );
}

function ActinidesTrefoilSvg({
  style,
  className,
}: {
  style: React.CSSProperties;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 24 24" style={style} className={cx('shrink-0', className)} fill="currentColor" aria-hidden>
      {/* Exact ISO 3610 Radiation Trefoil */}
      <circle cx="12" cy="12" r="2.3" />
      <path d="M1.4 12A10.6 10.6 0 0 1 6.7 2.82L9.7 8.02A4.6 4.6 0 0 0 7.4 12Z" />
      <path d="M17.3 2.82A10.6 10.6 0 0 1 22.6 12L16.6 12A4.6 4.6 0 0 0 14.3 8.02Z" />
      <path d="M17.3 21.18A10.6 10.6 0 0 1 6.7 21.18L9.7 15.98A4.6 4.6 0 0 0 14.3 15.98Z" />
    </svg>
  );
}

function LanthanidesCrystalSvg({
  style,
  className,
}: {
  style: React.CSSProperties;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 24 24" style={style} className={cx('shrink-0', className)} fill="none" aria-hidden>
      {/* 3-spire raw rare-earth mineral crystal cluster */}
      <path
        d="M8.6 19.6L12 3.2l3.4 16.4H8.6z"
        fill="currentColor"
        fillOpacity="0.34"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path d="M12 3.2v16.4" stroke="currentColor" strokeWidth="1.1" strokeOpacity="0.6" />
      <path
        d="M4.2 19.6L3.6 10.8l3.5-2.6 2.1 11.4H4.2z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
      />
      <path
        d="M19.8 19.6l.6-8.8-3.5-2.6-2.1 11.4h5z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
      />
      <path d="M3 19.8h18" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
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
    case 'population':
      return <Users style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'money':
      return <CircleDollarSign style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'water':
      return <Snowflake style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'ammonia':
      return <AmmoniaFlaskSvg style={style} className={className} />;
    case 'oxygen':
      return <OxygenBubblesSvg style={style} className={className} />;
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
      return <PolymersRollSvg style={style} className={className} />;
    case 'alloys':
      return <AlloysGirderSvg style={style} className={className} />;
    case 'electronics':
      return <Cpu style={style} className={cx('shrink-0', className)} aria-hidden />;
    case 'actinides':
      return <ActinidesTrefoilSvg style={style} className={className} />;
    case 'lanthanides':
      return <LanthanidesCrystalSvg style={style} className={className} />;
    case 'antimatter':
      return <Atom style={style} className={cx('shrink-0', className)} aria-hidden />;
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
  active,
  suppressNativeTitle,
  onMouseEnter,
  onMouseLeave,
  onClick,
}: {
  resource: GameResourceKey;
  amount: number;
  delta: number;
  reservePct?: number;
  active?: boolean;
  suppressNativeTitle?: boolean;
  onMouseEnter?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onMouseLeave?: () => void;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  const meta = RESOURCE_META[resource];
  const sign = delta > 0.05 ? '+' : '';
  const deltaStr = `${sign}${delta.toFixed(Math.abs(delta) >= 10 ? 0 : 1)}`;
  const tooltip = suppressNativeTitle
    ? undefined
    : [
        `${meta.label} (${TIER_LABEL[meta.tier]})`,
        `Stockpile: ${amount.toFixed(1)}`,
        `Net/mo: ${deltaStr}`,
        reservePct !== undefined ? `Homeworld Reserve: ${reservePct}%` : null,
      ]
        .filter(Boolean)
        .join('\n');

  return (
    <button
      type="button"
      data-resource-pill={resource}
      aria-pressed={active}
      title={tooltip}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onClick={onClick}
      className={cx(
        'group relative flex items-center gap-[2px] px-[3px] h-6 rounded-[4px] border shrink-0',
        'transition-colors cursor-pointer select-none',
        active
          ? 'border-accent/65 bg-fill-3'
          : 'border-transparent hover:border-rim hover:bg-fill-2'
      )}
    >
      <ResourceIcon resource={resource} size={11.5} />
      <span className="zk-num text-[9.5px] font-medium text-ink leading-none">
        {Math.floor(amount)}
      </span>
      <span
        className={cx(
          'zk-num text-[8.5px] leading-none',
          delta > 0.05 ? 'text-ok' : delta < -0.05 ? 'text-danger' : 'text-ink-3'
        )}
      >
        {deltaStr}
      </span>
      {reservePct !== undefined && reservePct <= 50 && (
        <span className="zk-num text-[8px] text-warn leading-none">
          {reservePct}%
        </span>
      )}
    </button>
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

function formatFlowAmount(v: number): string {
  const rounded = Math.round(v * 100) / 100;
  return `${rounded}`;
}

export function ResourceFlowStrip({
  inputs,
  outputs,
  research,
  iconSize = 11,
  className,
  splitIncomeExpenses = false,
  defaultShowBreakdown = false,
}: {
  inputs?: Partial<ResourceMap>;
  outputs?: Partial<ResourceMap>;
  research?: Partial<ResearchMap>;
  iconSize?: number;
  className?: string;
  splitIncomeExpenses?: boolean;
  defaultShowBreakdown?: boolean;
}) {
  const [showBreakdown, setShowBreakdown] = useState(defaultShowBreakdown);
  const inList = RESOURCE_KEYS.map((k) => [k, inputs?.[k] ?? 0] as const).filter(([, v]) => v > 0);
  const outList = RESOURCE_KEYS.map((k) => [k, outputs?.[k] ?? 0] as const).filter(([, v]) => v > 0);
  const resList = research
    ? RESEARCH_FIELDS.map((f) => [f, research[f] ?? 0] as const).filter(([, v]) => v > 0)
    : [];
  if (inList.length === 0 && outList.length === 0 && resList.length === 0) return null;

  if (splitIncomeExpenses) {
    const netList = RESOURCE_KEYS.map((k) => {
      const inc = outputs?.[k] ?? 0;
      const exp = inputs?.[k] ?? 0;
      const net = Math.round((inc - exp) * 100) / 100;
      return { key: k, inc, exp, net };
    }).filter((e) => e.inc > 0 || e.exp > 0);
    const hasToggle = inList.length > 0 || outList.length > 0;

    return (
      <div className={cx('flex flex-col gap-1', className)}>
        <div className="flex items-start gap-1.5">
          <span className="font-mono text-[7.5px] uppercase tracking-[0.04em] text-ink-2 w-10 shrink-0 pt-px">
            Total
          </span>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 flex-1">
            {netList.map(({ key, inc, exp, net }) => {
              const sign = net > 0 ? '+' : '';
              const tone =
                net > 0 ? 'text-ok' : net < 0 ? 'text-danger/90' : 'text-ink-3';
              const detailParts: string[] = [];
              if (inc > 0) detailParts.push(`Income +${formatFlowAmount(inc)}`);
              if (exp > 0) detailParts.push(`Expense -${formatFlowAmount(exp)}`);
              return (
                <span
                  key={`net-${key}`}
                  title={`Net · ${RESOURCE_META[key].label}: ${sign}${formatFlowAmount(net)}/mo (${detailParts.join(', ')})`}
                  className={cx('inline-flex items-center gap-0.5 zk-num text-[9.5px] leading-none', tone)}
                >
                  <ResourceIcon resource={key} size={iconSize} />
                  {sign}
                  {formatFlowAmount(net)}
                </span>
              );
            })}
            {resList.map(([field, val]) => (
              <span
                key={`net-res-${field}`}
                title={`Research · ${RESEARCH_FIELD_META[field].label}: +${formatFlowAmount(val)}/mo`}
                className="inline-flex items-center gap-0.5 zk-num text-[9.5px] leading-none"
                style={{ color: RESEARCH_FIELD_COLOR[field] }}
              >
                <ResearchIcon field={field} size={iconSize} />+{formatFlowAmount(val)}
              </span>
            ))}
          </div>
          {hasToggle && (
            <button
              type="button"
              data-economy-breakdown-toggle
              aria-expanded={showBreakdown}
              onClick={() => setShowBreakdown((v) => !v)}
              className="ml-auto shrink-0 inline-flex items-center gap-0.5 font-mono text-[7.5px] uppercase tracking-[0.04em] text-ink-3 hover:text-signal cursor-pointer pt-px"
              title={showBreakdown ? 'Hide income & expense breakdown' : 'Show income & expense breakdown'}
            >
              {showBreakdown ? (
                <ChevronDown className="size-2.5 shrink-0" />
              ) : (
                <ChevronRight className="size-2.5 shrink-0" />
              )}
              Breakdown
            </button>
          )}
        </div>

        {showBreakdown && (
          <div className="border-t border-line/60 pt-1 flex flex-col gap-1">
            {(outList.length > 0 || resList.length > 0) && (
              <div className="flex items-start gap-1.5">
                <span className="font-mono text-[7.5px] uppercase tracking-[0.04em] text-ok/80 w-10 shrink-0 pt-px">
                  Income
                </span>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                  {outList.map(([key, val]) => (
                    <span
                      key={`out-${key}`}
                      title={`Income · ${RESOURCE_META[key].label}: +${formatFlowAmount(val)}/mo`}
                      className="inline-flex items-center gap-0.5 zk-num text-[9.5px] text-ok leading-none"
                    >
                      <ResourceIcon resource={key} size={iconSize} />+{formatFlowAmount(val)}
                    </span>
                  ))}
                  {resList.map(([field, val]) => (
                    <span
                      key={`res-${field}`}
                      title={`Research · ${RESEARCH_FIELD_META[field].label}: +${formatFlowAmount(val)}/mo`}
                      className="inline-flex items-center gap-0.5 zk-num text-[9.5px] leading-none"
                      style={{ color: RESEARCH_FIELD_COLOR[field] }}
                    >
                      <ResearchIcon field={field} size={iconSize} />+{formatFlowAmount(val)}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {inList.length > 0 && (
              <div className="flex items-start gap-1.5">
                <span className="font-mono text-[7.5px] uppercase tracking-[0.04em] text-danger/80 w-10 shrink-0 pt-px">
                  Expense
                </span>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                  {inList.map(([key, val]) => (
                    <span
                      key={`in-${key}`}
                      title={`Expense · ${RESOURCE_META[key].label}: -${formatFlowAmount(val)}/mo`}
                      className="inline-flex items-center gap-0.5 zk-num text-[9.5px] text-danger/90 leading-none"
                    >
                      <ResourceIcon resource={key} size={iconSize} />-{formatFlowAmount(val)}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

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
      {resList.map(([field, val]) => (
        <span
          key={`res-${field}`}
          title={`${RESEARCH_FIELD_META[field].label}: +${val}/mo`}
          className="inline-flex items-center gap-0.5 zk-num text-[9.5px] leading-none"
          style={{ color: RESEARCH_FIELD_COLOR[field] }}
        >
          <ResearchIcon field={field} size={iconSize} />+{val}
        </span>
      ))}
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
    case 'landing_pad':
      return <Rocket style={s} className={cx('shrink-0 text-signal', className)} aria-hidden />;
    case 'spaceport':
      return <Rocket style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'space_elevator':
      return <Building2 style={s} className={cx('shrink-0 text-signal', className)} aria-hidden />;
    case 'extraction':
    case 'deep_mining':
      return <Pickaxe style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'energy':
      return <Zap style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'agriculture':
      return <Sprout style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'urban_research':
      return <FlaskConical style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'data_center':
      return <Server style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'alloys':
      return <AlloysGirderSvg style={s} className={className} />;
    case 'electronics':
      return <Cpu style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'polymers':
      return <PolymersRollSvg style={s} className={className} />;
    case 'electrolysis_refinery':
      return <Fuel style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'organics_cracker':
      return <Flame style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'particle_accelerator':
      return <Atom style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'trade_exchange':
      return <CircleDollarSign style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'seaport':
      return <Anchor style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'planetary_capital':
      return <Landmark style={s} className={cx('shrink-0', className)} aria-hidden />;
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
    case 'habitation_ring':
      return <Building2 style={s} className={cx('shrink-0', className)} aria-hidden />;
    case 'research_biodome':
      return <FlaskConical style={s} className={cx('shrink-0', className)} aria-hidden />;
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
