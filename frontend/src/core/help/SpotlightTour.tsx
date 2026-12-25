import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { HelpTour } from './types';

export interface SpotlightTourProps {
  tour: HelpTour | null;
  onClose: () => void;
}

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const CARD_W = 320;
const GAP = 12;
const PAD = 6;

function measure(selector?: string): Rect | null {
  if (!selector) return null;
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  return { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 };
}

function placeCard(rect: Rect | null, cardH: number): React.CSSProperties {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!rect) return { top: vh / 2 - cardH / 2, left: vw / 2 - CARD_W / 2 };
  const clampX = (x: number) => Math.max(GAP, Math.min(vw - CARD_W - GAP, x));
  const below = rect.top + rect.height + GAP;
  if (below + cardH < vh - GAP) return { top: below, left: clampX(rect.left) };
  const above = rect.top - GAP - cardH;
  if (above > GAP) return { top: above, left: clampX(rect.left) };
  return { top: Math.max(GAP, vh / 2 - cardH / 2), left: clampX(rect.left + rect.width + GAP) };
}

/**
 * Lightweight guided tour: dims the app, cuts a hairline spotlight around
 * `step.target`, and shows a step card. ←/→ navigate, Esc exits.
 * Steps whose target is missing (e.g. hidden at this breakpoint) fall back to a centered card.
 */
export function SpotlightTour({ tour, onClose }: SpotlightTourProps) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [cardH, setCardH] = useState(180);
  const step = tour?.steps[index];
  const total = tour?.steps.length ?? 0;

  useEffect(() => setIndex(0), [tour]);

  useLayoutEffect(() => {
    if (!step) return;
    const update = () => setRect(measure(step.target));
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [step]);

  const next = useCallback(() => {
    if (index >= total - 1) onClose();
    else setIndex((i) => i + 1);
  }, [index, total, onClose]);
  const prev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  useEffect(() => {
    if (!tour) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') prev();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [tour, next, prev, onClose]);

  if (!tour || !step) return null;

  return (
    <div className="fixed inset-0 z-[80]" aria-live="polite">
      {/* Dim layer; the spotlight box-shadow does the cut-out. */}
      {rect ? (
        <div
          aria-hidden
          className="absolute rounded-md border border-accent transition-all duration-300 ease-[var(--zk-ease)] pointer-events-none"
          style={{ ...rect, boxShadow: '0 0 0 9999px rgb(4 5 7 / 0.62)' }}
        />
      ) : (
        <div aria-hidden className="absolute inset-0 bg-[rgb(4_5_7/0.62)]" />
      )}
      <div className="absolute inset-0" onClick={onClose} aria-hidden />

      <div
        role="dialog"
        aria-labelledby={`tour-${step.id}`}
        ref={(el) => {
          if (el && Math.abs(el.offsetHeight - cardH) > 2) setCardH(el.offsetHeight);
        }}
        className="zk-fade-up absolute rounded-lg border border-line-strong bg-surface-1 text-ink shadow-zk-3"
        style={{ width: CARD_W, ...placeCard(rect, cardH) }}
      >
        <div className="px-4 pt-3.5 pb-3">
          <div className="flex items-center justify-between">
            <span className="zk-label">
              {tour.title} · <span className="zk-num">{index + 1}/{total}</span>
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="End tour"
              className="size-6 -mr-1 grid place-items-center rounded-xs text-ink-3 hover:text-ink cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          </div>
          <h2 id={`tour-${step.id}`} className="mt-1.5 text-[14px] font-semibold">
            {step.title}
          </h2>
          <p className="mt-1 text-xs text-ink-2 leading-relaxed">{step.body}</p>
        </div>
        <div className="flex items-center gap-2 px-3 py-2.5 border-t border-line">
          <div className="flex gap-1 flex-1" aria-hidden>
            {tour.steps.map((s, i) => (
              <span key={s.id} className={`h-0.5 w-3 rounded-full ${i <= index ? 'bg-ink' : 'bg-line-strong'}`} />
            ))}
          </div>
          {index > 0 && (
            <button
              type="button"
              onClick={prev}
              className="h-7 px-2.5 rounded-sm text-xs text-ink-2 hover:text-ink hover:bg-surface-3 cursor-pointer"
            >
              Back
            </button>
          )}
          <button
            type="button"
            onClick={next}
            autoFocus
            className="h-7 px-3 rounded-sm text-xs font-medium bg-ink text-canvas hover:bg-ink/85 cursor-pointer"
          >
            {index >= total - 1 ? 'Done' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  );
}
