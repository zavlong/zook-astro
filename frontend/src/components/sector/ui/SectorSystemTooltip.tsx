import React, { useEffect, useRef } from 'react';
import type { SectorHexSystem } from '../../../core/data/sectorData';
import type { SectorEmpire } from '../../../core/data/empireData';
import type { SystemColonySummary } from '../../../core/data/empireSession';
import { Badge } from '../../ui';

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
        className="zk-overlay-panel !bg-[#080d16]/[0.92] !backdrop-blur-xl !border-line-strong/90 !shadow-2xl rounded-lg absolute top-0 left-0 z-40 pointer-events-none w-64 p-2.5 text-[11px] font-mono text-ink will-change-transform"
        style={{ transform: 'translate3d(-9999px, -9999px, 0)' }}
      >
        <div className="flex items-start justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="size-2.5 rounded-full shrink-0 border border-white/30"
              style={{ backgroundColor: system.colorHex }}
            />
            <span className="font-sans font-semibold text-xs text-ink truncate">{system.name}</span>
          </div>
          <Badge tone="signal" className="shrink-0">
            {system.coord}
          </Badge>
        </div>

        <div className="text-[10px] text-ink-2 mb-1.5 truncate">
          <span style={{ color: system.colorHex }} className="font-semibold">
            {system.primaryClass}
          </span>
          <span className="text-ink-3"> · </span>
          <span>{system.archName || (system.nStars > 1 ? `${system.nStars}-Star` : 'Single')}</span>
        </div>

        {(system.candidateHabitable ||
          system.isGiantSystem ||
          isCached ||
          empire ||
          colonyInfo ||
          wormholeTargetLabel ||
          pn) && (
          <div className="flex items-center flex-wrap gap-1 mb-2">
            {pn && (
              <Badge tone="signal" variant="soft">
                {pn.kind === 'supernova-remnant' ? 'Remnant Nebula' : 'Planetary Nebula'}
              </Badge>
            )}
            {wormholeTargetLabel && (
              <Badge tone="accent" variant="soft">
                Wormhole → {wormholeTargetLabel}
              </Badge>
            )}
            {empire && (
              <Badge
                variant="outline"
                style={{ color: empire.color, borderColor: `${empire.color}66` }}
              >
                {isCapital ? 'Capital · ' : ''}
                {empire.name}
              </Badge>
            )}
            {colonyInfo && colonyInfo.colonyCount > 0 && (
              <Badge tone="signal" variant="soft">
                {colonyInfo.colonyCount} {colonyInfo.colonyCount === 1 ? 'Colony' : 'Colonies'}
              </Badge>
            )}
            {system.candidateHabitable && (
              <Badge tone="ok" variant="soft">
                Habitable{system.habitableWorldCount ? ` (${system.habitableWorldCount})` : ''}
              </Badge>
            )}
            {system.isGiantSystem && (
              <Badge tone="warn" variant="soft">
                Giant
              </Badge>
            )}
            {isCached && (
              <Badge tone="ok" variant="outline">
                Explored
              </Badge>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] border-t border-line pt-1.5 zk-num">
          <div className="flex justify-between">
            <span className="text-ink-3">Mass</span>
            <span className="text-ink font-medium">{massLabel}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-3">Age</span>
            <span className="text-accent">{system.age.toFixed(1)} Gyr</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-3">Planets</span>
            <span className="text-ink">{system.planetCount}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-3">Belts</span>
            <span className="text-ink-2">{system.beltCount}</span>
          </div>
        </div>

        <div className="mt-1.5 pt-1 border-t border-line text-[10px] text-ink-3 font-sans text-center">
          Click to inspect · Double-click to open StarGen
        </div>
      </div>
    );
  }
);

SectorSystemTooltip.displayName = 'SectorSystemTooltip';
