/**
 * Zook Astro — Floating Star System Body Hover Tooltip (3D Orrery)
 *
 * Pure UI layer: tracks cursor coordinates directly via a passive DOM listener
 * on `containerRef` so hovering across planets/stars triggers ZERO React
 * re-renders of the parent 3D viewport.
 */

import React, { useEffect, useRef } from 'react';
import type { HoveredSystemBody } from '../rendering/SystemScene3D';

export interface SystemBodyTooltipProps {
  body: HoveredSystemBody | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
}

export const SystemBodyTooltip: React.FC<SystemBodyTooltipProps> = React.memo(
  ({ body, containerRef }) => {
    const tooltipRef = useRef<HTMLDivElement | null>(null);
    const lastPointerRef = useRef<{ x: number; y: number } | null>(null);

    const positionTooltip = (clientX: number, clientY: number) => {
      const container = containerRef.current;
      const el = tooltipRef.current;
      if (!container || !el) return;
      const rect = container.getBoundingClientRect();
      const tipW = el.offsetWidth || 248;
      const tipH = el.offsetHeight || 155;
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
      if (body && lastPointerRef.current) {
        positionTooltip(lastPointerRef.current.x, lastPointerRef.current.y);
      }
    }, [body]);

    if (!body) return null;

    const tempC = typeof body.tempK === 'number' ? Math.round(body.tempK - 273.15) : null;

    return (
      <div
        ref={tooltipRef}
        className="absolute top-0 left-0 z-40 pointer-events-none w-60 rounded-xl bg-slate-950/92 backdrop-blur-md border border-slate-700/80 shadow-2xl shadow-black/70 p-2.5 text-[11px] font-mono text-slate-200 will-change-transform"
        style={{ transform: 'translate3d(-9999px, -9999px, 0)' }}
      >
        <div className="flex items-start justify-between gap-2 mb-1">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-3 h-3 rounded-full shrink-0 border border-white/40"
              style={{
                backgroundColor: body.colorHex,
                boxShadow: `0 0 8px ${body.colorHex}`,
              }}
            />
            <span className="font-sans font-bold text-xs text-white truncate">{body.name}</span>
          </div>
          <span className="px-1.5 py-0.5 rounded bg-slate-800/90 text-cyan-300 border border-slate-700 text-[9.5px] uppercase shrink-0">
            {body.kind}
          </span>
        </div>

        <div className="text-[10px] text-slate-400 mb-1.5 truncate">{body.sublabel}</div>

        {body.badges && body.badges.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-2 text-[9.5px]">
            {body.badges.map((b) => (
              <span
                key={b}
                className={`px-1.5 py-0.2 rounded-full border ${
                  b === 'Habitable'
                    ? 'bg-emerald-950/90 text-emerald-300 border-emerald-700/70'
                    : b === 'Ringed'
                    ? 'bg-amber-950/90 text-amber-300 border-amber-700/70'
                    : 'bg-slate-900 text-slate-300 border-slate-700'
                }`}
              >
                {b}
              </span>
            ))}
          </div>
        )}

        {body.kind === 'station' && body.stationStats ? (
          <>
            <div className="flex flex-wrap gap-1 mb-2 text-[9.5px]">
              <span
                className="px-1.5 py-0.2 rounded-full border bg-slate-900/90"
                style={{ borderColor: `${body.colorHex}80`, color: body.colorHex }}
              >
                {body.stationStats.empireName}
              </span>
              <span className="px-1.5 py-0.2 rounded-full border bg-amber-950/70 text-amber-200 border-amber-700/60">
                {body.stationStats.designation}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] border-t border-slate-800/90 pt-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Pop</span>
                <span className="text-emerald-300 font-semibold">{body.stationStats.population}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Tech</span>
                <span className="text-cyan-300 font-semibold">{body.stationStats.techLabel}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">GDP</span>
                <span className="text-amber-200 font-semibold">{body.stationStats.gdp}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Stab</span>
                <span className="text-violet-200 font-semibold">{body.stationStats.stability}</span>
              </div>
            </div>

            <div className="mt-1.5 pt-1 border-t border-slate-800/70 text-[9.5px] text-slate-500 font-sans text-center">
              Click: colony status &bull; Dbl-click: track station
            </div>
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] border-t border-slate-800/90 pt-1.5">
              {typeof body.distanceAU === 'number' && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Orbit</span>
                  <span className="text-cyan-200">{body.distanceAU.toFixed(2)} AU</span>
                </div>
              )}
              {typeof body.periodDays === 'number' && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Period</span>
                  <span className="text-slate-200">
                    {body.periodDays >= 730
                      ? `${(body.periodDays / 365.25).toFixed(1)} yr`
                      : `${Math.round(body.periodDays)} d`}
                  </span>
                </div>
              )}
              {typeof body.tempK === 'number' && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Temp</span>
                  <span className="text-amber-200">
                    {Math.round(body.tempK)} K ({tempC}°C)
                  </span>
                </div>
              )}
              {body.massLabel && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Mass</span>
                  <span className="text-slate-100">{body.massLabel}</span>
                </div>
              )}
              {body.radiusLabel && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Radius</span>
                  <span className="text-indigo-200">{body.radiusLabel}</span>
                </div>
              )}
            </div>

            <div className="mt-1.5 pt-1 border-t border-slate-800/70 text-[9.5px] text-slate-500 font-sans text-center">
              Click: dossier &bull; Dbl-click: track
            </div>
          </>
        )}
      </div>
    );
  }
);

SystemBodyTooltip.displayName = 'SystemBodyTooltip';
