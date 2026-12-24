/**
 * Zook Astro — Floating Galaxy Sector Hover Tooltip (2D & 3D)
 *
 * Pure UI layer: tracks cursor coordinates directly via a passive DOM listener
 * on `containerRef` so hovering across sectors triggers ZERO React re-renders
 * of the parent galaxy viewport.
 */

import React, { useEffect, useRef } from 'react';
import type { GalaxySectorHex } from '../../../core/data/galaxyData';

export interface GalaxySectorTooltipProps {
  sector: GalaxySectorHex | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  customName?: string;
  isCached?: boolean;
  starCountOverride?: number;
  actionHint?: string;
}

export const GalaxySectorTooltip: React.FC<GalaxySectorTooltipProps> = React.memo(
  ({
    sector,
    containerRef,
    customName,
    isCached = false,
    starCountOverride,
    actionHint = 'Click to inspect • Double-click to enter',
  }) => {
    const tooltipRef = useRef<HTMLDivElement | null>(null);
    const lastPointerRef = useRef<{ x: number; y: number } | null>(null);

    const positionTooltip = (clientX: number, clientY: number) => {
      const container = containerRef.current;
      const el = tooltipRef.current;
      if (!container || !el) return;
      const rect = container.getBoundingClientRect();
      const tipW = el.offsetWidth || 240;
      const tipH = el.offsetHeight || 150;
      const relX = clientX - rect.left;
      const relY = clientY - rect.top;
      const offset = 14;
      let tx = relX + offset;
      let ty = relY + offset;
      if (tx + tipW > rect.width - 8) tx = Math.max(8, relX - tipW - offset);
      if (ty + tipH > rect.height - 8) ty = Math.max(8, relY - tipH - offset);
      el.style.transform = `translate3d(${Math.round(tx)}px, ${Math.round(ty)}px, 0)`;
    };

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;
      const onMove = (e: PointerEvent) => {
        lastPointerRef.current = { x: e.clientX, y: e.clientY };
        positionTooltip(e.clientX, e.clientY);
      };
      container.addEventListener('pointermove', onMove, { passive: true });
      return () => container.removeEventListener('pointermove', onMove);
    }, [containerRef]);

    useEffect(() => {
      if (sector && lastPointerRef.current) {
        positionTooltip(lastPointerRef.current.x, lastPointerRef.current.y);
      }
    }, [sector]);

    if (!sector) return null;

    const displayName = customName || sector.name;
    const fehSign = sector.metallicityMean >= 0 ? '+' : '';

    return (
      <div
        ref={tooltipRef}
        className="absolute top-0 left-0 z-40 pointer-events-none w-60 rounded-xl bg-slate-950/92 backdrop-blur-md border border-slate-700/80 shadow-2xl shadow-black/70 p-2.5 text-[11px] font-mono text-slate-200 will-change-transform"
        style={{ transform: 'translate3d(-9999px, -9999px, 0)' }}
      >
        {/* Header: Color Dot + Name + Coord */}
        <div className="flex items-start justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/40"
              style={{
                backgroundColor: sector.colorHex,
                boxShadow: `0 0 8px ${sector.colorHex}`,
              }}
            />
            <span className="font-sans font-bold text-xs text-white truncate">{displayName}</span>
          </div>
          <span className="px-1.5 py-0.5 rounded bg-slate-800/90 text-cyan-300 border border-slate-700 text-[10px] shrink-0">
            {sector.coord}
          </span>
        </div>

        {/* Region & Distance + Badges */}
        <div className="flex items-center flex-wrap gap-1 mb-2 text-[10px]">
          <span className="text-slate-400 truncate">
            {sector.region} &bull; {sector.rKpc.toFixed(1)} kpc
          </span>
          {isCached && (
            <span className="px-1.5 py-0.2 rounded-full bg-emerald-950/90 text-emerald-300 border border-emerald-700/70">
              Cached
            </span>
          )}
          {sector.hasNebula && (
            <span className="px-1.5 py-0.2 rounded-full bg-fuchsia-950/90 text-fuchsia-300 border border-fuchsia-700/70">
              Nebula
            </span>
          )}
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] border-t border-slate-800/90 pt-1.5">
          <div className="flex justify-between">
            <span className="text-slate-500">Density</span>
            <span className="text-cyan-200">{Math.round(sector.density * 100)}%</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">
              {starCountOverride !== undefined ? 'Stars' : 'Est. ★'}
            </span>
            <span className="text-slate-100">
              {(starCountOverride !== undefined
                ? starCountOverride
                : sector.estimatedStars50x50
              ).toLocaleString()}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Age</span>
            <span className="text-amber-200">{sector.meanAge.toFixed(1)} Gyr</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">[Fe/H]</span>
            <span className="text-indigo-200">
              {fehSign}
              {sector.metallicityMean.toFixed(2)}
            </span>
          </div>
        </div>

        <div className="mt-1.5 pt-1 border-t border-slate-800/70 text-[9.5px] text-slate-500 font-sans text-center">
          {actionHint}
        </div>
      </div>
    );
  }
);

GalaxySectorTooltip.displayName = 'GalaxySectorTooltip';
