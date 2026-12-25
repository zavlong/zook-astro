import React from 'react';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import type { ActiveAppMode } from '../../types/astrophysics';
import { PIPELINE_STAGES, SANDBOXES } from '../shell/navigation';
import { cx } from '../../core/utils/cx';

function SectionHead({ label, meta }: { label: string; meta?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-4 mb-4">
      <h2 className="zk-label text-ink-2">{label}</h2>
      {meta && <span className="font-mono text-[11px] text-ink-3">{meta}</span>}
    </div>
  );
}

/** Decorative instrument ruler — tick density hints at the stage's physical scale. */
function ScaleRuler({ density }: { density: number }) {
  const step = [14, 10, 7, 5][density] ?? 8;
  return (
    <div
      aria-hidden
      className="h-2 w-full opacity-70"
      style={{
        background: `repeating-linear-gradient(90deg, var(--zk-line-strong) 0 1px, transparent 1px ${step}px)`,
        maskImage: 'linear-gradient(90deg, black 60%, transparent)',
      }}
    />
  );
}

export function PipelineSection({ onSelect }: { onSelect: (mode: ActiveAppMode) => void }) {
  return (
    <section aria-labelledby="home-pipeline" className="pb-14">
      <SectionHead label="The universe pipeline" meta={<span className="zk-num">10⁵ ly → 10³ km · 4 stages</span>} />
      <span id="home-pipeline" className="sr-only">
        The universe pipeline
      </span>
      <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {PIPELINE_STAGES.map((s, i) => (
          <li key={s.mode} className="min-w-0">
            <button
              type="button"
              onClick={() => onSelect(s.mode)}
              className="group zk-overlay-panel w-full h-full min-h-[208px] p-5 flex flex-col text-left cursor-pointer transition-colors duration-200 hover:border-ink-3 hover:bg-surface-2"
            >
              <div className="flex items-baseline justify-between">
                <span className="zk-num text-[12px] text-accent">{s.index}</span>
                <span className="zk-num text-[11px] text-ink-3">{s.scale}</span>
              </div>
              <div className="mt-3">
                <ScaleRuler density={i} />
              </div>
              <h3 className="mt-5 text-[17px] font-semibold tracking-[-0.01em] text-ink">{s.label}</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">{s.blurb}</p>
              <span className="mt-auto pt-5 inline-flex items-center gap-1.5 text-xs font-medium text-ink-2 group-hover:text-ink">
                Open stage
                <ArrowRight className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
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
    <svg viewBox="0 0 200 120" className="size-full" aria-hidden>
      <g fill="none" stroke="currentColor" strokeWidth="1">
        <path
          d="M58 62c0-24 22-40 46-38 22 2 40 14 42 34 2 22-16 40-42 40-26 0-46-12-46-36z"
          className="text-ink-2"
          strokeWidth="1.2"
        />
        <ellipse cx="104" cy="60" rx="14" ry="11" className="text-accent" />
        <circle cx="104" cy="60" r="3.5" className="text-accent" fill="currentColor" />
        <circle cx="80" cy="50" r="4" className="text-ink-3" />
        <circle cx="128" cy="74" r="5" className="text-ink-3" />
        <circle cx="86" cy="80" r="2.5" className="text-ink-3" />
        <path d="M60 70c-10 6-16 4-22 10M146 48c10-4 16-2 22-8" className="text-ink-3" />
      </g>
    </svg>
  );
}

export interface SandboxSectionProps {
  onSelect: (mode: ActiveAppMode) => void;
  sectorPreviewRef: React.RefObject<HTMLDivElement | null>;
  architectPreviewRef: React.RefObject<HTMLDivElement | null>;
}

export function SandboxSection({ onSelect, sectorPreviewRef, architectPreviewRef }: SandboxSectionProps) {
  const previews: Partial<Record<ActiveAppMode, React.ReactNode>> = {
    'sector-3d': <div ref={sectorPreviewRef} className="size-full" />,
    'astro-architect': <div ref={architectPreviewRef} className="size-full" />,
    'cell-designer': <CellGlyph />,
  };
  const captions: Partial<Record<ActiveAppMode, string>> = {
    'sector-3d': 'Live · circumstellar orbit',
    'astro-architect': 'Live · hyperlane topology',
    'cell-designer': 'Membrane · organelles',
  };

  return (
    <section aria-label="Specialised sandboxes" className="pb-14">
      <SectionHead label="Specialised sandboxes" meta="Outside the pipeline" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {SANDBOXES.map((s) => (
          <button
            key={s.mode}
            type="button"
            onClick={() => onSelect(s.mode)}
            className="group zk-overlay-panel overflow-hidden flex flex-col text-left cursor-pointer transition-colors duration-200 hover:border-ink-3"
          >
            <div className="flex flex-col border-b border-line bg-canvas/60">
              <div className="relative h-32 w-full overflow-hidden">
                {previews[s.mode]}
              </div>
              <div className="px-3 py-1.5 border-t border-line/60 bg-canvas/70 backdrop-blur-sm flex items-center">
                <span className="zk-label leading-none">{captions[s.mode]}</span>
              </div>
            </div>
            <div className="p-5 flex-1 flex flex-col">
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-semibold text-ink">{s.label}</h3>
                <ArrowUpRight
                  className={cx(
                    'size-4 text-ink-3 transition-transform duration-200',
                    'group-hover:text-ink group-hover:-translate-y-0.5 group-hover:translate-x-0.5'
                  )}
                  aria-hidden
                />
              </div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">{s.blurb}</p>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
