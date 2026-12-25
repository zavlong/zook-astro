/**
 * Zook Astro — Floating Sector Star System Hover Tooltip (2D & 3D)
 *
 * Pure UI layer: tracks cursor coordinates directly via a passive DOM listener
 * on `containerRef` so hovering across systems triggers ZERO React re-renders
 * of the parent sector viewport.
 */

import React, { useEffect, useRef } from 'react';
import type { SectorHexSystem } from '../../../core/data/sectorData';
import type { SectorEmpire } from '../../../core/data/empireData';
import type { SystemColonySummary } from '../../../core/data/empireSession';

export interface SectorSystemTooltipProps {
  system: SectorHexSystem | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  empire?: SectorEmpire | null;
  colonyInfo?: SystemColonySummary | null;
  isCached?: boolean;
  wormholeTargetLabel?: string | null;
}

export const SectorSystemTooltip: React.FC<SectorSystemTooltipProps> = React.memo(
  ({
    system,
    containerRef,
    empire = null,
    colonyInfo = null,
    isCached = false,
    wormholeTargetLabel = null,
  }) => {
    const tooltipRef = useRef<HTMLDivElement | null>(null);
    const lastPointerRef = useRef<{ x: number; y: number } | null>(null);

    const positionTooltip = (clientX: number, clientY: number) => {
      const container = containerRef.current;
      const el = tooltipRef.current;
      if (!container || !el) return;
      const rect = container.getBoundingClientRect();
      const tipW = el.offsetWidth || 250;
      const tipH = el.offsetHeight || 165;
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
      if (system && lastPointerRef.current) {
        positionTooltip(lastPointerRef.current.x, lastPointerRef.current.y);
      }
    }, [system]);

    if (!system) return null;

    const isSMBH = system.mass > 999999;
    const isCapital = empire != null && empire.homeworldSystemId === system.id;
    const massLabel = isSMBH ? '10⁶ M☉ SMBH' : `${system.primaryMass.toFixed(2)} M☉`;
    const pn = system.planetaryNebula || system.sysResult?.planetaryNebula || null;

    return (
      <div
        ref={tooltipRef}
        className="absolute top-0 left-0 z-40 pointer-events-none w-64 rounded-xl bg-slate-950/92 backdrop-blur-md border border-slate-700/80 shadow-2xl shadow-black/70 p-2.5 text-[11px] font-mono text-slate-200 will-change-transform"
        style={{ transform: 'translate3d(-9999px, -9999px, 0)' }}
      >
        {/* Header: Star Orb + Name + Coord */}
        <div className="flex items-start justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-3 h-3 rounded-full shrink-0 border border-white/50"
              style={{
                backgroundColor: system.colorHex,
                boxShadow: `0 0 9px ${system.colorHex}`,
              }}
            />
            <span className="font-sans font-bold text-xs text-white truncate">{system.name}</span>
          </div>
          <span className="px-1.5 py-0.5 rounded bg-slate-800/90 text-cyan-300 border border-slate-700 text-[10px] shrink-0">
            {system.coord}
          </span>
        </div>

        {/* Spectral Class & Architecture */}
        <div className="text-[10px] text-slate-400 mb-1.5 truncate">
          <span style={{ color: system.colorHex }} className="font-bold">
            {system.primaryClass}
          </span>
          <span className="text-slate-600"> &bull; </span>
          <span>
            {system.archName || (system.nStars > 1 ? `${system.nStars}-Star` : 'Single')}
          </span>
        </div>

        {/* Badges */}
        {(system.candidateHabitable ||
          system.isGiantSystem ||
          isCached ||
          empire ||
          colonyInfo ||
          wormholeTargetLabel ||
          pn) && (
          <div className="flex items-center flex-wrap gap-1 mb-2 text-[9.5px]">
            {pn && (
              <span
                className="px-1.5 py-0.5 rounded-full border border-cyan-500/70 bg-cyan-950/90 text-cyan-200 font-sans font-semibold"
                title={pn.name}
              >
                ✦ {pn.kind === 'supernova-remnant' ? 'Remnant Nebula' : 'Planetary Nebula'}
              </span>
            )}
            {wormholeTargetLabel && (
              <span className="px-1.5 py-0.5 rounded-full bg-fuchsia-950/90 text-fuchsia-200 border border-fuchsia-500/70 shadow-[0_0_8px_rgba(232,121,249,0.45)] font-sans font-semibold">
                🌀 Wormhole → {wormholeTargetLabel}
              </span>
            )}
            {empire && (
              <span
                className="px-1.5 py-0.2 rounded-full border font-sans font-semibold"
                style={{
                  color: empire.color,
                  borderColor: `${empire.color}88`,
                  backgroundColor: `${empire.color}22`,
                }}
              >
                {isCapital ? '👑 Capital • ' : ''}
                {empire.name}
              </span>
            )}
            {colonyInfo && colonyInfo.colonyCount > 0 && (
              <span
                className="px-1.5 py-0.2 rounded-full border font-sans font-semibold"
                style={{
                  color: '#e0f2fe',
                  borderColor: `${colonyInfo.empire.color}88`,
                  backgroundColor: `${colonyInfo.empire.color}28`,
                }}
              >
                🛰 {colonyInfo.colonyCount} {colonyInfo.colonyCount === 1 ? 'Colony' : 'Colonies'}
              </span>
            )}
            {system.candidateHabitable && (
              <span className="px-1.5 py-0.2 rounded-full bg-emerald-950/90 text-emerald-300 border border-emerald-700/70">
                Habitable{system.habitableWorldCount ? ` (${system.habitableWorldCount})` : ''}
              </span>
            )}
            {system.isGiantSystem && (
              <span className="px-1.5 py-0.2 rounded-full bg-amber-950/90 text-amber-300 border border-amber-700/70">
                Giant
              </span>
            )}
            {isCached && (
              <span className="px-1.5 py-0.2 rounded-full bg-teal-950/90 text-teal-300 border border-teal-700/70">
                Explored
              </span>
            )}
          </div>
        )}

        {/* Stats Grid */}
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] border-t border-slate-800/90 pt-1.5">
          <div className="flex justify-between">
            <span className="text-slate-500">Mass</span>
            <span className={isSMBH ? 'text-purple-300 font-bold' : 'text-slate-100'}>
              {massLabel}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Age</span>
            <span className="text-amber-200">{system.age.toFixed(1)} Gyr</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Planets</span>
            <span className="text-cyan-200">{system.planetCount}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Belts</span>
            <span className="text-slate-300">{system.beltCount}</span>
          </div>
        </div>

        <div className="mt-1.5 pt-1 border-t border-slate-800/70 text-[9.5px] text-slate-500 font-sans text-center">
          Click to inspect &bull; Double-click to open StarGen
        </div>
      </div>
    );
  }
);

SectorSystemTooltip.displayName = 'SectorSystemTooltip';
