import React, { useEffect, useRef } from 'react';
import type { GalaxySectorHex } from '../../../core/data/galaxyData';
import { Badge } from '../../ui';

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
    actionHint = 'Click to inspect · Double-click to enter',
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
        className="zk-overlay-panel !bg-[#080d16]/[0.92] !backdrop-blur-xl !border-line-strong/90 !shadow-2xl rounded-lg absolute top-0 left-0 z-40 pointer-events-none w-60 p-2.5 text-[11px] font-mono text-ink will-change-transform"
        style={{ transform: 'translate3d(-9999px, -9999px, 0)' }}
      >
        <div className="flex items-start justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="size-2.5 rounded-full shrink-0 border border-white/30"
              style={{ backgroundColor: sector.colorHex }}
            />
            <span className="font-sans font-semibold text-xs text-ink truncate">{displayName}</span>
          </div>
          <Badge tone="signal" className="shrink-0">
            {sector.coord}
          </Badge>
        </div>

        <div className="flex items-center flex-wrap gap-1 mb-2 text-[10px]">
          <span className="text-ink-2 truncate">
            {sector.region} · {sector.rKpc.toFixed(1)} kpc
          </span>
          {isCached && (
            <Badge tone="ok" variant="soft">
              Cached
            </Badge>
          )}
          {sector.hasNebula && (
            <Badge tone="accent" variant="soft">
              Nebula
            </Badge>
          )}
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px] border-t border-line pt-1.5 zk-num">
          <div className="flex justify-between">
            <span className="text-ink-3">Density</span>
            <span className="text-ink">{Math.round(sector.density * 100)}%</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-3">
              {starCountOverride !== undefined ? 'Stars' : 'Est. ★'}
            </span>
            <span className="text-ink">
              {(starCountOverride !== undefined
                ? starCountOverride
                : sector.estimatedStars50x50
              ).toLocaleString()}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-3">Age</span>
            <span className="text-accent">{sector.meanAge.toFixed(1)} Gyr</span>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-3">[Fe/H]</span>
            <span className="text-signal">
              {fehSign}
              {sector.metallicityMean.toFixed(2)}
            </span>
          </div>
        </div>

        <div className="mt-1.5 pt-1 border-t border-line text-[10px] text-ink-3 font-sans text-center">
          {actionHint}
        </div>
      </div>
    );
  }
);

GalaxySectorTooltip.displayName = 'GalaxySectorTooltip';
