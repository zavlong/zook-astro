import React from 'react';
import { ArrowRight, ArrowUpRight, ChevronRight, Orbit, Waypoints, Dna } from 'lucide-react';
import type { ActiveAppMode } from '../../types/astrophysics';
import { PIPELINE_STAGES, SANDBOXES } from '../shell/navigation';
import { cx } from '../../core/utils/cx';

/** Short instrument taglines for the dock portals (full blurbs live in the title tooltip). */
const TAGLINE: Partial<Record<ActiveAppMode, string>> = {
  'galaxy-gen': 'Spiral · 2,500 sectors',
  'sector-hex': 'Hex atlas of systems',
  'stargen-lab': 'Stars, disks & worlds',
  'surface-gen': 'Tectonics · biomes',
  'sector-3d': '~1,000 evolving stars',
  'astro-architect': 'Clusters · hyperlanes',
  'cell-designer': 'Membranes · metabolism',
};

const SANDBOX_ICON: Partial<Record<ActiveAppMode, React.ReactNode>> = {
  'sector-3d': <Orbit />,
  'astro-architect': <Waypoints />,
  'cell-designer': <Dna />,
};

/** Log-scale meter width per pipeline depth (galaxy → surface). */
const SCALE_FILL = [100, 70, 44, 20];

function DockHead({ label, meta, tone }: { label: string; meta: string; tone: 'solar' | 'ice' }) {
  return (
    <div className="flex items-center gap-2.5 mb-2.5 px-0.5">
      <span
        aria-hidden
        className={cx(
          'size-1.5 rounded-full',
          tone === 'solar' ? 'bg-accent shadow-[0_0_8px_var(--zk-accent)]' : 'bg-signal shadow-[0_0_8px_var(--zk-signal)]'
        )}
      />
      <h2 className="zk-label !text-ink-2">{label}</h2>
      <span aria-hidden className="h-px flex-1 bg-[linear-gradient(90deg,var(--zk-line-strong),transparent)]" />
      <span className="zk-num text-[10px] text-ink-3 whitespace-nowrap">{meta}</span>
    </div>
  );
}

/** Crisp scale meter: filled log-scale beam over a fine tick ruler. */
function ScaleMeter({ depth }: { depth: number }) {
  return (
    <div aria-hidden className="relative h-2.5 w-full">
      <div
        className="absolute inset-x-0 bottom-0 h-1.5 opacity-60"
        style={{
          background: 'repeating-linear-gradient(90deg, var(--zk-line-strong) 0 1px, transparent 1px 6px)',
          maskImage: 'linear-gradient(90deg, black 70%, transparent)',
        }}
      />
      <div className="absolute inset-x-0 top-0 h-[2px] rounded-full bg-fill-2" />
      <div
        className="absolute left-0 top-0 h-[2px] rounded-full bg-[linear-gradient(90deg,var(--zk-ice),var(--zk-solar))] shadow-[0_0_8px_rgb(245_184_76/0.45)] transition-[width] duration-500"
        style={{ width: `${SCALE_FILL[depth] ?? 30}%` }}
      />
    </div>
  );
}

const PORTAL =
  'group zk-overlay-panel relative w-full h-full flex flex-col text-left cursor-pointer overflow-hidden ' +
  'transition-[transform,border-color,box-shadow] duration-300 ease-[var(--zk-ease-out)] hover:-translate-y-1 ' +
  'focus-visible:-translate-y-1';

/** Bottom-dock portals for the 4-stage universe pipeline. */
export function PipelineSection({ onSelect }: { onSelect: (mode: ActiveAppMode) => void }) {
  return (
    <section aria-labelledby="home-pipeline" className="min-w-0">
      <span id="home-pipeline" className="sr-only">
        The universe pipeline
      </span>
      <DockHead label="Universe pipeline" meta="10⁵ ly → 10³ km · 4 stages" tone="solar" />
      <ol className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {PIPELINE_STAGES.map((s, i) => (
          <li key={s.mode} className="relative min-w-0">
            {i > 0 && (
              <ChevronRight
                aria-hidden
                className="hidden lg:block absolute -left-[11px] top-1/2 -translate-y-1/2 size-3 text-accent/60 z-10"
              />
            )}
            <button
              type="button"
              onClick={() => onSelect(s.mode)}
              title={s.blurb}
              className={cx(
                PORTAL,
                'min-h-[138px] p-3.5 zk-corner-ticks zk-corner-ticks-solar',
                'hover:border-accent/50 hover:shadow-[inset_0_1px_0_var(--zk-spec),0_14px_44px_var(--zk-shade),0_0_28px_rgb(245_184_76/0.16)]'
              )}
            >
              <span
                aria-hidden
                className="pointer-events-none absolute inset-x-4 top-0 h-px bg-[linear-gradient(90deg,transparent,rgb(245_184_76/0.8),transparent)] opacity-0 transition-opacity duration-300 group-hover:opacity-100"
              />
              <div className="flex items-baseline justify-between">
                <span className="zk-num text-[12px] font-semibold text-accent [text-shadow:0_0_10px_rgb(245_184_76/0.55)]">
                  {s.index}
                </span>
                <span className="zk-num text-[10.5px] text-signal">{s.scale}</span>
              </div>
              <div className="mt-2.5">
                <ScaleMeter depth={i} />
              </div>
              <h3 className="mt-3 font-display text-[14.5px] font-semibold uppercase tracking-[0.08em] text-ink leading-none">
                {s.label}
              </h3>
              <p className="mt-1.5 text-[11.5px] leading-snug text-ink-2 truncate">{TAGLINE[s.mode]}</p>
              <span className="mt-auto pt-2.5 inline-flex items-center gap-1.5 zk-label !text-[9.5px] group-hover:!text-accent transition-colors">
                Enter stage
                <ArrowRight className="size-3 transition-transform duration-300 group-hover:translate-x-1" aria-hidden />
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

function CellGlyph() {
  return (
    <svg viewBox="0 0 200 80" className="size-full" preserveAspectRatio="xMidYMid meet" aria-hidden>
      <g fill="none" stroke="currentColor" strokeWidth="1">
        <path
          d="M64 42c0-18 18-30 38-28 18 2 32 11 34 25 1 16-13 28-34 28-21 0-38-9-38-25z"
          className="text-ink-2"
          strokeWidth="1.2"
        />
        <ellipse cx="102" cy="40" rx="11" ry="8.5" className="text-accent" />
        <circle cx="102" cy="40" r="3" className="text-accent" fill="currentColor" />
        <circle cx="82" cy="33" r="3.2" className="text-signal" />
        <circle cx="122" cy="50" r="4" className="text-signal" />
        <circle cx="88" cy="54" r="2" className="text-ink-3" />
        <path d="M66 48c-9 5-14 3-20 9M136 32c9-4 14-2 20-7" className="text-ink-3" />
      </g>
    </svg>
  );
}

export interface SandboxSectionProps {
  onSelect: (mode: ActiveAppMode) => void;
  sectorPreviewRef: React.RefObject<HTMLDivElement | null>;
  architectPreviewRef: React.RefObject<HTMLDivElement | null>;
}

/** Bottom-dock portals for the three sandboxes, each with a live preview viewport. */
export function SandboxSection({ onSelect, sectorPreviewRef, architectPreviewRef }: SandboxSectionProps) {
  const previews: Partial<Record<ActiveAppMode, React.ReactNode>> = {
    'sector-3d': <div ref={sectorPreviewRef} className="size-full" />,
    'astro-architect': <div ref={architectPreviewRef} className="size-full" />,
    'cell-designer': <CellGlyph />,
  };

  return (
    <section aria-label="Specialised sandboxes" className="min-w-0">
      <DockHead label="Sandboxes" meta="Outside the pipeline" tone="ice" />
      <div className="grid grid-cols-3 gap-2.5">
        {SANDBOXES.map((s) => (
          <button
            key={s.mode}
            type="button"
            onClick={() => onSelect(s.mode)}
            title={s.blurb}
            className={cx(
              PORTAL,
              'min-h-[138px]',
              'hover:border-signal/50 hover:shadow-[inset_0_1px_0_var(--zk-spec),0_14px_44px_var(--zk-shade),0_0_28px_rgb(88_196_255/0.16)]'
            )}
          >
            <div className="relative h-[62px] w-full overflow-hidden border-b border-line bg-[radial-gradient(ellipse_at_50%_60%,rgb(20_40_72/0.5),transparent_70%)]">
              {previews[s.mode]}
              <span className="absolute left-2 top-1.5 inline-flex items-center gap-1 zk-label !text-[9px] !text-signal/90">
                <span aria-hidden className="size-1 rounded-full bg-signal zk-beacon" />
                {s.mode === 'cell-designer' ? 'Schematic' : 'Live'}
              </span>
              <ArrowUpRight
                className="absolute right-2 top-1.5 size-3.5 text-ink-3 transition-transform duration-300 group-hover:text-signal group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
                aria-hidden
              />
            </div>
            <div className="flex-1 flex flex-col p-3">
              <div className="flex items-center gap-1.5 text-signal [&_svg]:size-3.5">
                {SANDBOX_ICON[s.mode]}
                <h3 className="flex-1 min-w-0 truncate font-display text-[12px] font-semibold uppercase tracking-[0.045em] text-ink">
                  {s.label}
                </h3>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-ink-2 truncate">{TAGLINE[s.mode]}</p>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
