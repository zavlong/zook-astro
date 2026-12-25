import React from 'react';
import type { SectorHexGridData, SectorHexSystem, SectorHyperlane } from '../../core/data/sectorData';
import type { SectorEmpire, SystemColonySummary } from '../../core/data/empireSession';
import { isBlackHoleStar, isSupermassiveBlackHole } from '../../core/data/sectorHelpers';
import { getStarAssetPath, type StarAssetDescriptor } from '../../core/rendering/starPortraitRenderer';
import {
  generateAdjacent2DPreviewStars,
  type AdjacentSectorDescriptor,
} from './generation/adjacentSectorsGen';

function getStarScaledRadius(
  star: { mass?: number; radius?: number; spectralType?: string; category?: string } | undefined,
  scale = 1.0
) {
  const starInfo = star ?? {};
  const isBH = isBlackHoleStar(starInfo);
  if (isBH) {
    const isSMBH = isSupermassiveBlackHole(starInfo);
    const r = isSMBH ? 7.5 : 4.2;
    return { r: +(r * scale).toFixed(2), glowR: +(r * scale * 2.2).toFixed(2), isBlackHole: true };
  }
  const m = star?.mass || 1.0;
  const r = Math.max(2.2, Math.min(7.5, (2.6 + Math.pow(Math.max(0.08, m), 0.35) * 2.2) * scale));
  return { r: +r.toFixed(2), glowR: +(r * 1.85).toFixed(2), isBlackHole: false };
}

function renderSystemStars(system: SectorHexSystem) {
  const fallbackPrimary: StarAssetDescriptor & { mass: number; radius?: number } = {
    spectralType: system.primaryClass,
    mass: system.primaryMass || system.mass || 1.0,
    colorHex: system.colorHex,
    Teff: system.teff,
    category: system.remnantType || '',
  };
  const stars =
    system.sysResult?.hierarchy?.stars && system.sysResult.hierarchy.stars.length > 0
      ? system.sysResult.hierarchy.stars
      : [system.primaryStar || fallbackPrimary, ...(system.companionStars || [])];
  const n = stars.length;

  const renderStarNode = (cx: number, cy: number, r: number, glowR: number, isBH: boolean, st: StarAssetDescriptor, key: string) => {
    const assetPath = getStarAssetPath(st);
    const renderSize = isBH ? Math.max(18, r * 4.6) : Math.max(11, glowR * 2.1);
    return (
      <image
        key={key}
        href={assetPath}
        x={+(cx - renderSize / 2).toFixed(2)}
        y={+(cy - renderSize / 2).toFixed(2)}
        width={+renderSize.toFixed(2)}
        height={+renderSize.toFixed(2)}
        preserveAspectRatio="xMidYMid meet"
        className="pointer-events-none"
      />
    );
  };

  if (n <= 1 || !stars.length) {
    const star = stars[0] || { mass: system.primaryMass, colorHex: system.colorHex, radius: system.primaryMass };
    const { r, glowR, isBlackHole } = getStarScaledRadius(star, 1.0);
    return renderStarNode(0, 0, r, glowR, isBlackHole, star, 's0');
  }

  if (n === 2) {
    const { r: rA, isBlackHole: bhA } = getStarScaledRadius(stars[0], 0.88);
    const { r: rB, isBlackHole: bhB } = getStarScaledRadius(stars[1], 0.88);
    const xA = -Math.max(6.5, rA * 0.9);
    const xB = Math.max(6.5, rB * 0.9);
    return (
      <g>
        <ellipse cx={0} cy={-2} rx={Math.max(10.5, (xB - xA) * 0.85)} ry={4.5} fill="none" stroke="rgba(163, 166, 173, 0.25)" strokeWidth={0.8} strokeDasharray="2,2" />
        {renderStarNode(xA, -2, rA, rA * 1.8, bhA, stars[0], 'sA')}
        {renderStarNode(xB, -2, rB, rB * 1.8, bhB, stars[1], 'sB')}
      </g>
    );
  }

  if (n === 3) {
    const { r: rA, isBlackHole: bhA } = getStarScaledRadius(stars[0], 0.8);
    const { r: rB, isBlackHole: bhB } = getStarScaledRadius(stars[1], 0.8);
    const { r: rC, isBlackHole: bhC } = getStarScaledRadius(stars[2], 0.8);
    return (
      <g>
        <ellipse cx={0} cy={-2} rx={12.5} ry={6.5} fill="none" stroke="rgba(163, 166, 173, 0.2)" strokeWidth={0.7} strokeDasharray="2,2" />
        {renderStarNode(-Math.max(7.5, rA * 0.95), -2, rA, rA * 1.7, bhA, stars[0], 'sA')}
        {renderStarNode(Math.max(6.0, rB * 0.9), -6.5, rB, rB * 1.7, bhB, stars[1], 'sB')}
        {renderStarNode(Math.max(6.0, rC * 0.9), 2.5, rC, rC * 1.7, bhC, stars[2], 'sC')}
      </g>
    );
  }

  const [sA, sB, sC, sD] = stars;
  if (system.mass > 999999 || isSupermassiveBlackHole(sA)) {
    const { r: rA } = getStarScaledRadius(sA, 1.45);
    const { r: rB } = getStarScaledRadius(sB, 0.75);
    const { r: rC } = getStarScaledRadius(sC, 0.65);
    const { r: rD } = getStarScaledRadius(sD, 0.58);
    return (
      <g>
        <ellipse cx={0} cy={0} rx={16} ry={9} fill="none" stroke="rgba(192, 132, 252, 0.35)" strokeWidth={0.6} strokeDasharray="2,2" />
        <ellipse cx={0} cy={0} rx={21} ry={13} fill="none" stroke="rgba(192, 132, 252, 0.3)" strokeWidth={0.6} strokeDasharray="2,2" />
        {renderStarNode(0, 0, rA, rA * 2.8, true, sA, 'smbh')}
        {renderStarNode(-14, -7, rB, rB * 1.8, false, sB, 'sB')}
        {renderStarNode(13, -9, rC, rC * 1.8, false, sC, 'sC')}
        {renderStarNode(16, 8, rD, rD * 1.8, false, sD, 'sD')}
      </g>
    );
  }

  const { r: rA, isBlackHole: bhA } = getStarScaledRadius(sA, 0.72);
  const { r: rB, isBlackHole: bhB } = getStarScaledRadius(sB, 0.72);
  const { r: rC, isBlackHole: bhC } = getStarScaledRadius(sC, 0.72);
  const { r: rD, isBlackHole: bhD } = getStarScaledRadius(sD, 0.72);
  return (
    <g>
      <ellipse cx={0} cy={-1.5} rx={13.5} ry={7} fill="none" stroke="rgba(163, 166, 173, 0.2)" strokeWidth={0.7} strokeDasharray="2,2" />
      {renderStarNode(-8, -5, rA, rA * 1.5, bhA, sA, 'sA')}
      {renderStarNode(-6, 2, rB, rB * 1.5, bhB, sB, 'sB')}
      {renderStarNode(6, -5, rC, rC * 1.5, bhC, sC, 'sC')}
      {renderStarNode(8, 2, rD, rD * 1.5, bhD, sD, 'sD')}
    </g>
  );
}

export interface SectorSvgMap2DProps {
  gridData: SectorHexGridData;
  pan: { x: number; y: number };
  zoom: number;
  isEnteringSystem: boolean;
  isReturningFromSystem: boolean;
  sectorCloudOpacity: number;
  showNebulae: boolean;
  showSectorLabels: boolean;
  showHyperlanes: boolean;
  showHexBoundaries: boolean;
  showLabels: boolean;
  visibleSystems: SectorHexSystem[];
  visibleHyperlanes: SectorHyperlane[];
  selectedSystem: SectorHexSystem | null;
  selectedCoord: string | null;
  hoveredSystem: SectorHexSystem | null;
  matchedSystemIds: Set<string> | null;
  cachedSystemIds: Set<string>;
  empireMap: Map<string, SectorEmpire>;
  colonyMap: Map<string, SystemColonySummary>;
  adjacentSectors: AdjacentSectorDescriptor[];
  dragStartRef: React.RefObject<{ x: number; y: number }>;
  onHoverAdjacentSector: (nb: AdjacentSectorDescriptor | null) => void;
  onSelectAdjacentSector: (nb: AdjacentSectorDescriptor) => void;
  onHoverSystem: (sys: SectorHexSystem | null) => void;
  onSelectSystemClick: (sys: SectorHexSystem, shiftKey: boolean) => void;
  onDoubleClickSystem: (sys: SectorHexSystem) => void;
}

export const SectorSvgMap2D: React.FC<SectorSvgMap2DProps> = React.memo(({
  gridData,
  pan,
  zoom,
  isEnteringSystem,
  isReturningFromSystem,
  sectorCloudOpacity,
  showNebulae,
  showSectorLabels,
  showHyperlanes,
  showHexBoundaries,
  showLabels,
  visibleSystems,
  visibleHyperlanes,
  selectedSystem,
  selectedCoord,
  hoveredSystem,
  matchedSystemIds,
  cachedSystemIds,
  empireMap,
  colonyMap,
  adjacentSectors,
  dragStartRef,
  onHoverAdjacentSector,
  onSelectAdjacentSector,
  onHoverSystem,
  onSelectSystemClick,
  onDoubleClickSystem,
}) => {
  return (
    <svg className="w-full h-full absolute inset-0 pointer-events-auto" style={{ willChange: 'transform' }}>
      <defs>
        <radialGradient id="sector-ambient-nebula-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={gridData.config.galaxyColorHex || gridData.integratedColorHex || '#8db7dc'} stopOpacity="0.28" />
          <stop offset="45%" stopColor={gridData.config.galaxyColorHex || gridData.integratedColorHex || '#4a044e'} stopOpacity="0.14" />
          <stop offset="100%" stopColor="#08090b" stopOpacity="0" />
        </radialGradient>
        {gridData.nebula?.blobs.map((blob, idx) => (
          <radialGradient key={`nebula-grad-${idx}`} id={`nebula-blob-grad-${idx}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={blob.coreColor} stopOpacity={blob.opacity} />
            <stop offset="35%" stopColor={blob.midColor} stopOpacity={blob.opacity * 0.78} />
            <stop offset="70%" stopColor={blob.midColor} stopOpacity={blob.opacity * 0.34} />
            <stop offset="100%" stopColor="#08090b" stopOpacity="0" />
          </radialGradient>
        ))}
        <clipPath id="sector-hex-clip">
          <polygon points={gridData.hexPoints} />
        </clipPath>
      </defs>

      <g
        transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}
        style={{
          transformOrigin: '0 0',
          transition: isEnteringSystem || isReturningFromSystem ? 'transform 450ms cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none',
        }}
      >
        {adjacentSectors.map((nb) => {
          const adjCx = gridData.hexCenterX + nb.offsetFactorX * gridData.hexRadius;
          const adjCy = gridData.hexCenterY + nb.offsetFactorZ * gridData.hexRadius;
          const pts = Array.from({ length: 6 }, (_, i) => {
            const a = ((60 * i - 30) * Math.PI) / 180;
            return `${(adjCx + gridData.hexRadius * Math.cos(a)).toFixed(1)},${(adjCy + gridData.hexRadius * Math.sin(a)).toFixed(1)}`;
          }).join(' ');
          const previewStars = generateAdjacent2DPreviewStars(nb, adjCx, adjCy, gridData.hexRadius, gridData.hexCenterX, gridData.hexCenterY);
          return (
            <g
              key={`adj-2d-${nb.coord}`}
              opacity={0.28}
              className="cursor-pointer transition-opacity hover:opacity-55"
              onMouseEnter={() => onHoverAdjacentSector(nb)}
              onMouseLeave={() => onHoverAdjacentSector(null)}
              onClick={(e) => {
                if (Math.hypot(e.clientX - dragStartRef.current.x, e.clientY - dragStartRef.current.y) > 6) return;
                e.stopPropagation();
                onSelectAdjacentSector(nb);
              }}
            >
              <polygon points={pts} fill={nb.colorHex} fillOpacity={Math.max(0.06, Math.min(0.24, nb.opacity * 0.25))} stroke="#8db7dc" strokeWidth={1.6} strokeOpacity={0.55} />
              {previewStars.map((st, idx) => (
                <circle key={idx} cx={st.x} cy={st.y} r={st.r} fill={st.color} opacity={st.opacity} className="pointer-events-none" />
              ))}
              {showSectorLabels && (
                <text x={adjCx} y={adjCy + 12} textAnchor="middle" fill="#ecedee" fontSize={44} fontFamily="monospace" fontWeight="bold" className="pointer-events-none">
                  {nb.coord}
                </text>
              )}
            </g>
          );
        })}

        <polygon points={gridData.hexPoints} fill={gridData.hasNebula ? 'rgba(8, 9, 11, 0.55)' : '#08090b'} stroke="#8db7dc" strokeWidth={2.2} strokeOpacity={0.65} />

        {showSectorLabels && gridData.config.coord && (
          <text x={gridData.hexCenterX} y={gridData.hexCenterY + 28} textAnchor="middle" fill="#ecedee" fontSize={96} fontFamily="monospace" fontWeight="700" opacity={0.16} className="pointer-events-none">
            {gridData.config.coord}
          </text>
        )}

        <polygon points={gridData.hexInnerPoints} fill="none" stroke="rgba(141, 183, 220, 0.22)" strokeWidth={1.2} strokeDasharray="6,4" />

        <g clipPath="url(#sector-hex-clip)">
          {showNebulae && !gridData.hasNebula && (
            <g opacity={Math.max(0.14, sectorCloudOpacity * 0.28)} style={{ mixBlendMode: 'screen' }} className="pointer-events-none">
              <ellipse cx={gridData.hexCenterX - gridData.hexRadius * 0.18} cy={gridData.hexCenterY - gridData.hexRadius * 0.1} rx={gridData.hexRadius * 0.68} ry={gridData.hexRadius * 0.52} fill={gridData.config.galaxyColorHex || gridData.integratedColorHex || '#8db7dc'} opacity={0.36} />
              <ellipse cx={gridData.hexCenterX + gridData.hexRadius * 0.22} cy={gridData.hexCenterY + gridData.hexRadius * 0.16} rx={gridData.hexRadius * 0.56} ry={gridData.hexRadius * 0.44} fill={gridData.integratedColorHex || gridData.config.galaxyColorHex || '#6366f1'} opacity={0.28} />
            </g>
          )}
          {gridData.hasNebula && showNebulae && (
            <g opacity={sectorCloudOpacity} className="pointer-events-none">
              <rect x={0} y={0} width={gridData.sectorWidth} height={gridData.sectorHeight} fill="url(#sector-ambient-nebula-glow)" style={{ mixBlendMode: 'screen' }} />
              {gridData.nebula && (
                <g style={{ mixBlendMode: 'screen' }}>
                  {gridData.nebula.blobs.map((blob, idx) => (
                    <ellipse key={idx} cx={blob.cx} cy={blob.cy} rx={blob.rx * 1.15} ry={blob.ry * 1.15} transform={`rotate(${blob.rotation}, ${blob.cx}, ${blob.cy})`} fill={`url(#nebula-blob-grad-${idx})`} />
                  ))}
                  {gridData.nebula.dustLanes.map((dust, idx) => (
                    <line key={idx} x1={dust.x1} y1={dust.y1} x2={dust.x2} y2={dust.y2} stroke="#05030a" strokeWidth={dust.strokeWidth * 1.25} opacity={dust.opacity * 0.8} strokeLinecap="round" />
                  ))}
                </g>
              )}
            </g>
          )}
          {Array.from({ length: 9 }).map((_, idx) => {
            const frac = (idx + 1) / 10;
            return (
              <g key={idx} opacity={0.08} stroke="#8db7dc" strokeWidth={0.8} strokeDasharray="3,4">
                <line x1={gridData.sectorWidth * frac} y1={0} x2={gridData.sectorWidth * frac} y2={gridData.sectorHeight} />
                <line x1={0} y1={gridData.sectorHeight * frac} x2={gridData.sectorWidth} y2={gridData.sectorHeight * frac} />
              </g>
            );
          })}
        </g>

        {showHyperlanes && visibleHyperlanes.map((lane) => {
          const hitSel = selectedSystem != null && (lane.sourceId === selectedSystem.id || lane.targetId === selectedSystem.id);
          const hitHov = hoveredSystem != null && (lane.sourceId === hoveredSystem.id || lane.targetId === hoveredSystem.id);
          const srcEmp = empireMap.get(lane.sourceId);
          const tgtEmp = empireMap.get(lane.targetId);
          const sameEmp = srcEmp != null && tgtEmp != null && srcEmp.id === tgtEmp.id ? srcEmp.color : null;
          return (
            <line
              key={lane.id}
              x1={lane.x1}
              y1={lane.y1}
              x2={lane.x2}
              y2={lane.y2}
              stroke={hitSel ? '#e3a849' : hitHov ? '#8db7dc' : sameEmp ?? (lane.isEdgeLane ? 'rgba(141, 183, 220, 0.5)' : 'rgba(141, 183, 220, 0.28)')}
              strokeWidth={hitSel || hitHov ? 1.9 : sameEmp ? 1.5 : 1.0}
              strokeDasharray={lane.isEdgeLane ? '5,3' : hitSel || hitHov || sameEmp ? undefined : '3,4'}
              className="pointer-events-none"
            />
          );
        })}

        {visibleSystems.map((system) => {
          const isSelected = selectedSystem?.id === system.id || selectedCoord === system.coord;
          const isHovered = hoveredSystem?.id === system.id;
          const systemEmpire = empireMap.get(system.id);
          const colonyInfo = colonyMap.get(system.id);
          const isCapital = (systemEmpire != null && systemEmpire.homeworldSystemId === system.id) || Boolean(colonyInfo?.isCapital);
          const matchesFilter = !matchedSystemIds || matchedSystemIds.has(system.id);

          return (
            <g
              key={system.id}
              transform={`translate(${system.x}, ${system.y})`}
              onClick={(e) => {
                e.stopPropagation();
                onSelectSystemClick(system, e.shiftKey);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onDoubleClickSystem(system);
              }}
              onMouseEnter={() => onHoverSystem(system)}
              onMouseLeave={() => onHoverSystem(null)}
              opacity={matchesFilter ? 1 : 0.2}
              className="cursor-pointer"
            >
              {cachedSystemIds.has(system.id) && (
                <circle r={system.influenceRadius + 2.5} fill="none" stroke="#5fbf92" strokeWidth={1.2} strokeDasharray="3,2" strokeOpacity={0.75} className="pointer-events-none" />
              )}
              <circle
                r={system.influenceRadius}
                fill={
                  systemEmpire
                    ? `${systemEmpire.color}${isSelected ? '45' : isHovered ? '32' : '1c'}`
                    : isSelected
                      ? 'rgba(227, 168, 73, 0.22)'
                      : isHovered
                        ? 'rgba(141, 183, 220, 0.14)'
                        : showHexBoundaries
                          ? 'rgba(21, 22, 26, 0.5)'
                          : 'rgba(21, 22, 26, 0.08)'
                }
                stroke={systemEmpire ? systemEmpire.color : isSelected ? '#e3a849' : isHovered ? '#8db7dc' : showHexBoundaries ? 'rgba(163, 166, 173, 0.35)' : 'transparent'}
                strokeWidth={isSelected ? 2.5 : isHovered ? 1.8 : 1.2}
                strokeDasharray={isSelected ? '5,3' : 'none'}
              />
              {renderSystemStars(system)}
              {colonyInfo && colonyInfo.colonyCount > 0 && (
                <circle cx={0} cy={-system.influenceRadius - 10} r={4.5} fill="#0f1013" stroke={isCapital ? '#e3a849' : colonyInfo.empire.color} strokeWidth={1.5} className="pointer-events-none" />
              )}
              {system.candidateHabitable && (
                <circle cx={system.influenceRadius * 0.65} cy={-system.influenceRadius * 0.65} r={2.5} fill="#5fbf92" className="pointer-events-none" />
              )}
              {showLabels && zoom >= 0.3 && (
                <text y={system.influenceRadius + 13} textAnchor="middle" fill="#ecedee" fontSize={8.5} fontWeight="600" className="pointer-events-none">
                  {system.name.length > 13 ? system.name.slice(0, 12) + '…' : system.name}
                </text>
              )}
            </g>
          );
        })}
      </g>
    </svg>
  );
});

SectorSvgMap2D.displayName = 'SectorSvgMap2D';
