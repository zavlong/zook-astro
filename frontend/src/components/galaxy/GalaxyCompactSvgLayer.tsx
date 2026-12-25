import React from 'react';
import type { SectorHexGridData, SectorHexSystem } from '../../core/data/sectorData';
import type { SectorEmpire, SystemColonySummary } from '../../core/data/empireSession';
import { getWormholeArchSign } from '../sector/generation/sector3DPointCloudGen';

interface GalaxyCompactSvgLayerProps {
  compactGridData: SectorHexGridData;
  selectedCompactSystem: SectorHexSystem | null;
  hoveredCompactSystem: SectorHexSystem | null;
  compactEmpireMap: Map<string, SectorEmpire>;
  compactColonyMap: Map<string, SystemColonySummary>;
  compactMatchedSystemIds: Set<string> | null;
  showCompactHyperlanes: boolean;
  showCompactWormholes: boolean;
  showCompactHabitableRings: boolean;
  isSpawnCompactEmpireMode: boolean;
  onHoverCompactSystem: (s: SectorHexSystem | null) => void;
  onSelectCompactSystem: (s: SectorHexSystem, shiftKey: boolean) => void;
  onEnterCompactSystem: (s: SectorHexSystem) => void;
}

export const GalaxyCompactSvgLayer: React.FC<GalaxyCompactSvgLayerProps> = React.memo(({
  compactGridData,
  selectedCompactSystem,
  hoveredCompactSystem,
  compactEmpireMap,
  compactColonyMap,
  compactMatchedSystemIds,
  showCompactHyperlanes,
  showCompactWormholes,
  showCompactHabitableRings,
  isSpawnCompactEmpireMode,
  onHoverCompactSystem,
  onSelectCompactSystem,
  onEnterCompactSystem,
}) => (
  <>
    {showCompactHyperlanes &&
      compactGridData.hyperlanes
        .filter((lane) => !lane.isWormhole)
        .map((lane) => {
          const isSel =
            selectedCompactSystem &&
            (lane.sourceId === selectedCompactSystem.id || lane.targetId === selectedCompactSystem.id);
          const isHov =
            hoveredCompactSystem &&
            (lane.sourceId === hoveredCompactSystem.id || lane.targetId === hoveredCompactSystem.id);
          const laneMatches =
            !compactMatchedSystemIds ||
            compactMatchedSystemIds.has(lane.sourceId) ||
            compactMatchedSystemIds.has(lane.targetId);
          return (
            <line
              key={lane.id}
              x1={lane.x1}
              y1={lane.y1}
              x2={lane.x2}
              y2={lane.y2}
              stroke={isSel ? '#e3a849' : isHov ? '#8db7dc' : '#64748b'}
              strokeWidth={isSel || isHov ? 2.6 : 1.1}
              strokeOpacity={isSel || isHov ? 0.92 : laneMatches ? 0.32 : 0.1}
              className="pointer-events-none"
            />
          );
        })}

    {showCompactWormholes &&
      compactGridData.hyperlanes
        .filter((lane) => lane.isWormhole)
        .map((lane) => {
          const isSel =
            selectedCompactSystem &&
            (lane.sourceId === selectedCompactSystem.id || lane.targetId === selectedCompactSystem.id);
          const isHov =
            hoveredCompactSystem &&
            (lane.sourceId === hoveredCompactSystem.id || lane.targetId === hoveredCompactSystem.id);
          const dx = lane.x2 - lane.x1;
          const dy = lane.y2 - lane.y1;
          const len = Math.max(1, Math.hypot(dx, dy));
          const nx = -dy / len;
          const ny = dx / len;
          const bend = getWormholeArchSign(lane.id) * Math.min(180, Math.max(40, len * 0.22));
          const cx = (lane.x1 + lane.x2) * 0.5 + nx * bend;
          const cy = (lane.y1 + lane.y2) * 0.5 + ny * bend;
          return (
            <path
              key={lane.id}
              d={`M ${lane.x1} ${lane.y1} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${lane.x2} ${lane.y2}`}
              fill="none"
              stroke={isSel || isHov ? '#f5d0fe' : '#e879f9'}
              strokeWidth={isSel || isHov ? 3.2 : 1.8}
              strokeDasharray="10,6"
              strokeOpacity={isSel || isHov ? 0.98 : 0.72}
              className="pointer-events-none"
            />
          );
        })}

    {compactGridData.systems.map((sys) => {
      const isSMBH = sys.mass > 999999;
      const isSel = selectedCompactSystem?.id === sys.id;
      const isHov = hoveredCompactSystem?.id === sys.id;
      const sysEmpire = compactEmpireMap.get(sys.id);
      const sysColonyInfo = compactColonyMap.get(sys.id);
      const isCapital =
        (sysEmpire != null && sysEmpire.homeworldSystemId === sys.id) || Boolean(sysColonyInfo?.isCapital);
      const r = isSMBH
        ? 12
        : Math.max(3.5, Math.min(9.5, 3.8 + Math.log10(Math.max(0.1, sys.lumLsun || 1) + 1) * 1.4));
      const matchesFilter = !compactMatchedSystemIds || compactMatchedSystemIds.has(sys.id);
      return (
        <g
          key={sys.id}
          transform={`translate(${sys.x}, ${sys.y})`}
          opacity={matchesFilter ? 1 : 0.16}
          className="cursor-pointer"
          onMouseEnter={() => onHoverCompactSystem(sys)}
          onMouseLeave={() => onHoverCompactSystem(null)}
          onClick={(e) => {
            e.stopPropagation();
            onSelectCompactSystem(sys, e.shiftKey);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onEnterCompactSystem(sys);
          }}
        >
          <circle r={r + 8} fill="transparent" />
          {sysEmpire && (
            <g className="pointer-events-none">
              <circle r={r + 12} fill={sysEmpire.color} fillOpacity={0.16} />
              <circle
                r={r + 9}
                fill="none"
                stroke={sysEmpire.color}
                strokeWidth={isCapital ? 2.4 : 1.5}
                strokeOpacity={0.92}
              />
              {isCapital && (
                <circle
                  r={r + 13}
                  fill="none"
                  stroke={sysEmpire.color}
                  strokeWidth={1.6}
                  strokeDasharray="4,3"
                  strokeOpacity={0.9}
                />
              )}
            </g>
          )}
          {(showCompactHabitableRings || isSpawnCompactEmpireMode) && sys.candidateHabitable && (
            <circle r={r + 5} fill="none" stroke="#5fbf92" strokeWidth={1.2} strokeOpacity={0.75} />
          )}
          {(isSel || isHov) && (
            <circle r={r + 7} fill="none" stroke={isSel ? '#e3a849' : '#8db7dc'} strokeWidth={2.0} />
          )}
          <circle
            r={r * 1.65}
            fill={isSMBH ? '#a855f7' : sys.colorHex}
            fillOpacity={isSMBH ? 0.45 : 0.25}
          />
          <circle
            r={r}
            fill={isSMBH ? '#000000' : sys.colorHex}
            stroke={isSMBH ? '#e3a849' : '#ffffff'}
            strokeWidth={isSMBH ? 2.0 : 0.6}
          />
          {sysColonyInfo && sysColonyInfo.colonyCount > 0 && (
            <g transform={`translate(0, ${(-(r + 13)).toFixed(1)})`} className="pointer-events-none">
              <circle
                r={5.5}
                fill="#0f1013"
                stroke={isCapital ? '#e3a849' : sysColonyInfo.empire.color}
                strokeWidth={1.4}
              />
              <circle r={1.8} fill={isCapital ? '#e3a849' : '#ecedee'} />
            </g>
          )}
        </g>
      );
    })}
  </>
));

GalaxyCompactSvgLayer.displayName = 'GalaxyCompactSvgLayer';
