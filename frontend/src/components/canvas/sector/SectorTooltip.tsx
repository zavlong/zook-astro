import React from 'react';
import { StarSystem } from '../../../types/astrophysics';

interface SectorTooltipProps {
  hoveredStar: StarSystem;
  position: { x: number; y: number };
}

export const SectorTooltip: React.FC<SectorTooltipProps> = ({
  hoveredStar,
  position,
}) => {
  return (
    <div
      className="zk-overlay-panel !bg-[#080d16]/[0.92] !backdrop-blur-xl !border-line-strong/90 !shadow-2xl rounded-lg absolute z-30 pointer-events-none px-2.5 py-2 text-xs font-mono text-ink"
      style={{ left: `${position.x}px`, top: `${position.y}px` }}
    >
      <div className="font-semibold text-accent text-[11px] leading-tight">
        {hoveredStar.name}
      </div>
      <div className="zk-num text-[10px] text-ink-2 mt-0.5">
        {hoveredStar.starState.spectralMK} · {hoveredStar.progenitorMass.toFixed(2)} M☉
      </div>
      <div className="zk-num text-[10px] text-ok mt-0.5">
        {hoveredStar.planets.length} planets {hoveredStar.hasHZPlanet ? '· HZ' : ''}
      </div>
    </div>
  );
};
