import React from 'react';
import type { GalaxyConfig, GalaxySectorHex } from '../../core/data/galaxyData';
import type { SectorHexGridData, SectorHexSystem } from '../../core/data/sectorData';
import type { SectorEmpire, SystemColonySummary } from '../../core/data/empireSession';
import { getStarAssetPath } from '../../core/rendering/starPortraitRenderer';
import { hexToRgb, rgbToHex } from '../../core/math/colorUtils';
import { GalaxyCompactSvgLayer } from './GalaxyCompactSvgLayer';

function mixSectorHexWithMagenta(hex: string, magentaWeight = 0.58): string {
  const [r, g, b] = hexToRgb(hex);
  const w = Math.max(0, Math.min(1, magentaWeight));
  const inv = 1 - w;
  const mr = (r / 255) * inv + 1.0 * w;
  const mg = (g / 255) * inv + 0.08 * w;
  const mb = (b / 255) * inv + 0.8 * w;
  const peak = Math.max(mr, mg, mb, 1e-4);
  const lift = peak < 0.8 ? 0.9 / peak : 1.0;
  const cr = Math.min(255, Math.round(Math.pow(Math.min(1, mr * lift), 0.92) * 255));
  const cg = Math.max(
    10,
    Math.min(224, Math.round(Math.pow(Math.max(0, mg * lift), 1.38) * 0.78 * 255))
  );
  const cb = Math.min(255, Math.round(Math.pow(Math.min(1, mb * lift), 0.92) * 255));
  return rgbToHex(cr, cg, cb);
}

export interface GalaxySvgMap2DProps {
  config: GalaxyConfig;
  galaxyMode: 'sectors' | 'compact';
  pan: { x: number; y: number };
  zoom: number;
  gridBoundingSize: { width: number; height: number };
  isEnteringSector: boolean;
  isReturningFromSector: boolean;
  activeBgUrl: string | null;
  bgImageOpacity: number;
  sectorOpacity: number;
  hexRadius: number;
  hexWidth: number;
  hexHeight: number;
  colSpacing: number;
  rowSpacing: number;
  hexPoints: string;
  hexGridOverlayUrl: string | null;
  getHexCenter: (col: number, row: number) => { cx: number; cy: number };
  visibleSectors: GalaxySectorHex[];
  selectedSector: GalaxySectorHex | null;
  hoveredSector: GalaxySectorHex | null;
  cachedSectorCoords: Set<string>;
  showHexBoundaries: boolean;
  showLabels: boolean;
  onHoverSector: (s: GalaxySectorHex | null) => void;
  onSelectSector: (s: GalaxySectorHex) => void;
  onEnterSector: (s: GalaxySectorHex) => void;
  compactGridData: SectorHexGridData | null;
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

export const GalaxySvgMap2D: React.FC<GalaxySvgMap2DProps> = React.memo(({
  config,
  galaxyMode,
  pan,
  zoom,
  gridBoundingSize,
  isEnteringSector,
  isReturningFromSector,
  activeBgUrl,
  bgImageOpacity,
  sectorOpacity,
  hexRadius,
  hexWidth,
  hexHeight,
  colSpacing,
  rowSpacing,
  hexPoints,
  hexGridOverlayUrl,
  getHexCenter,
  visibleSectors,
  selectedSector,
  hoveredSector,
  cachedSectorCoords,
  showHexBoundaries,
  showLabels,
  onHoverSector,
  onSelectSector,
  onEnterSector,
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
    <div
      className="absolute inset-0 pointer-events-none opacity-40"
      style={{
        backgroundImage:
          'radial-gradient(1px 1px at 20px 30px, #ffffff, rgba(0,0,0,0)), radial-gradient(1px 1px at 40px 70px, rgba(255,255,255,0.7), rgba(0,0,0,0)), radial-gradient(1.5px 1.5px at 150px 180px, #8db7dc, rgba(0,0,0,0))',
        backgroundSize: '350px 350px',
      }}
    />

    <div
      className="absolute pointer-events-none rounded-full blur-3xl opacity-25"
      style={{
        left: `${pan.x + (gridBoundingSize.width / 2) * zoom - 200}px`,
        top: `${pan.y + (gridBoundingSize.height / 2) * zoom - 200}px`,
        width: '400px',
        height: '400px',
        background:
          'radial-gradient(circle, rgba(227, 168, 73, 0.4) 0%, rgba(141, 183, 220, 0.15) 70%, transparent 100%)',
        transform: `scale(${zoom})`,
        transformOrigin: 'center center',
      }}
    />

    <svg
      className="w-full h-full absolute inset-0"
      style={{ touchAction: 'none' }}
      onMouseLeave={() => onHoverSector(null)}
    >
      <defs>
        <filter id="galaxyGlow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="3.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <filter id="fuzzyBorder" x="-35%" y="-35%" width="170%" height="170%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="1.8" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" opacity="0.30" />
          </feMerge>
        </filter>
      </defs>

      <g
        transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}
        style={{
          transformOrigin: '0 0',
          transition:
            isEnteringSector || isReturningFromSector
              ? 'transform 450ms cubic-bezier(0.2, 0.8, 0.2, 1)'
              : 'none',
        }}
      >
        {activeBgUrl && (
          <image
            href={activeBgUrl}
            x={40}
            y={40}
            width={config.columns * colSpacing + hexWidth}
            height={config.rows * rowSpacing + hexHeight}
            opacity={bgImageOpacity}
            preserveAspectRatio="none"
            style={{ pointerEvents: 'none' }}
          />
        )}

        {galaxyMode === 'compact' && compactGridData ? (
          <GalaxyCompactSvgLayer
            compactGridData={compactGridData}
            selectedCompactSystem={selectedCompactSystem}
            hoveredCompactSystem={hoveredCompactSystem}
            compactEmpireMap={compactEmpireMap}
            compactColonyMap={compactColonyMap}
            compactMatchedSystemIds={compactMatchedSystemIds}
            showCompactHyperlanes={showCompactHyperlanes}
            showCompactWormholes={showCompactWormholes}
            showCompactHabitableRings={showCompactHabitableRings}
            isSpawnCompactEmpireMode={isSpawnCompactEmpireMode}
            onHoverCompactSystem={onHoverCompactSystem}
            onSelectCompactSystem={onSelectCompactSystem}
            onEnterCompactSystem={onEnterCompactSystem}
          />
        ) : (
          <>
            {visibleSectors.map((sector) => {
              const { cx, cy } = getHexCenter(sector.col, sector.row);
              const isSelected = selectedSector?.coord === sector.coord;
              const isCore = sector.col === 25 && sector.row === 25;

              return (
                <g
                  key={sector.coord}
                  transform={`translate(${cx}, ${cy})`}
                  onMouseEnter={() => onHoverSector(sector)}
                  onMouseLeave={() =>
                    onHoverSector(hoveredSector?.coord === sector.coord ? null : hoveredSector)
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectSector(sector);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onEnterSector(sector);
                  }}
                  className="cursor-pointer"
                >
                  <polygon
                    points={hexPoints}
                    fill={
                      sector.density === 0 && (config.morphology === 'empty' || showHexBoundaries)
                        ? '#15161a'
                        : sector.hasNebula
                          ? mixSectorHexWithMagenta(sector.colorHex, 0.52)
                          : sector.colorHex
                    }
                    fillOpacity={
                      sector.density === 0 && (config.morphology === 'empty' || showHexBoundaries)
                        ? Math.max(sector.opacity * sectorOpacity, 0.4)
                        : sector.hasNebula
                          ? Math.min(1, sector.opacity * sectorOpacity * 1.25 + 0.18)
                          : sector.opacity * sectorOpacity
                    }
                    stroke={
                      sector.density === 0 && (config.morphology === 'empty' || showHexBoundaries)
                        ? 'rgba(163, 166, 173, 0.35)'
                        : 'none'
                    }
                    strokeWidth={
                      sector.density === 0 && (config.morphology === 'empty' || showHexBoundaries) ? 0.75 : 0
                    }
                    pointerEvents="all"
                  />

                  {cachedSectorCoords.has(sector.coord) && (
                    <polygon
                      points={hexPoints}
                      fill="rgba(95, 191, 146, 0.12)"
                      stroke="#5fbf92"
                      strokeWidth={isSelected ? 1.8 : 1.2}
                      strokeOpacity={0.9}
                      strokeDasharray={isSelected ? undefined : '3,2'}
                      className="pointer-events-none"
                    />
                  )}

                  {sector.hasNebula && (() => {
                    const nebulaHex = mixSectorHexWithMagenta(sector.colorHex, 0.64);
                    const coreHex = mixSectorHexWithMagenta(sector.colorHex, 0.72);
                    return (
                      <g className="pointer-events-none" style={{ mixBlendMode: 'screen' }}>
                        <circle r={hexRadius * 1.28} fill={nebulaHex} opacity={0.34} />
                        <ellipse
                          rx={hexRadius * 1.02}
                          ry={hexRadius * 0.62}
                          fill={nebulaHex}
                          opacity={0.56}
                          transform={`rotate(${sector.seed % 180}, 0, 0)`}
                        />
                        <ellipse
                          rx={hexRadius * 0.86}
                          ry={hexRadius * 0.5}
                          fill={coreHex}
                          opacity={0.62}
                          transform={`rotate(${(sector.seed * 3) % 180}, 0, 0)`}
                        />
                        <circle r={hexRadius * 0.34} fill="#ffd6f6" opacity={0.78} />
                      </g>
                    );
                  })()}

                  {sector.giantStars?.map((star) => {
                    const assetSize = Math.max(5.5, star.size * 3.2);
                    const assetPath = getStarAssetPath({
                      spectralType: star.spectralType,
                      colorHex: star.colorHex,
                    });
                    return (
                      <image
                        key={star.id}
                        href={assetPath}
                        x={+(star.relX - assetSize / 2).toFixed(2)}
                        y={+(star.relY - assetSize / 2).toFixed(2)}
                        width={+assetSize.toFixed(2)}
                        height={+assetSize.toFixed(2)}
                        preserveAspectRatio="xMidYMid meet"
                        className="pointer-events-none"
                      />
                    );
                  })}

                  {sector.density > 1.4 && !isCore && (
                    <circle r={2.2} fill="#ffffff" opacity={0.8} filter="url(#galaxyGlow)" />
                  )}

                  {isCore && (
                    <circle
                      r={4.5}
                      fill="#e3a849"
                      stroke="#ffffff"
                      strokeWidth={1}
                      filter="url(#galaxyGlow)"
                    />
                  )}

                  {showLabels && zoom >= 0.38 && (
                    <text
                      y={zoom >= 0.8 ? -4 : 3}
                      textAnchor="middle"
                      fontSize={zoom >= 0.8 ? 8 : 7}
                      fontFamily="monospace"
                      fontWeight={isSelected ? 'bold' : 'normal'}
                      fill={isSelected ? '#ffffff' : sector.opacity > 0.3 ? '#ffffff' : 'rgba(236, 237, 238, 0.55)'}
                      pointerEvents="none"
                    >
                      {sector.coord}
                    </text>
                  )}

                  {showLabels && zoom >= 0.85 && (
                    <text
                      y={8}
                      textAnchor="middle"
                      fontSize={6.5}
                      fontFamily="monospace"
                      fill="rgba(163, 166, 173, 0.85)"
                      pointerEvents="none"
                    >
                      {Math.round(sector.density * 100)}%
                    </text>
                  )}
                </g>
              );
            })}

            {showHexBoundaries && hexGridOverlayUrl && (
              <image
                href={hexGridOverlayUrl}
                x={0}
                y={0}
                width={gridBoundingSize.width}
                height={gridBoundingSize.height}
                preserveAspectRatio="none"
                className="pointer-events-none"
                opacity={0.8}
              />
            )}

            {selectedSector && (
              <g
                transform={`translate(${getHexCenter(selectedSector.col, selectedSector.row).cx}, ${getHexCenter(selectedSector.col, selectedSector.row).cy})`}
                className="pointer-events-none"
              >
                <polygon
                  points={hexPoints}
                  fill="none"
                  stroke="#e3a849"
                  strokeWidth={2.5}
                  strokeLinejoin="round"
                  filter="url(#fuzzyBorder)"
                />
              </g>
            )}

            {selectedSector?.coord !== '2525' && (
              <g
                transform={`translate(${getHexCenter(25, 25).cx}, ${getHexCenter(25, 25).cy})`}
                className="pointer-events-none"
              >
                <polygon points={hexPoints} fill="none" stroke="#e3a849" strokeWidth={1.8} strokeLinejoin="round" />
              </g>
            )}

            {hoveredSector && hoveredSector.coord !== selectedSector?.coord && (
              <g
                transform={`translate(${getHexCenter(hoveredSector.col, hoveredSector.row).cx}, ${getHexCenter(hoveredSector.col, hoveredSector.row).cy})`}
                className="pointer-events-none"
              >
                <polygon
                  points={hexPoints}
                  fill="none"
                  stroke="#8db7dc"
                  strokeWidth={2.0}
                  strokeLinejoin="round"
                  opacity={0.85}
                />
              </g>
            )}
          </>
        )}
      </g>
    </svg>
  </>
));

GalaxySvgMap2D.displayName = 'GalaxySvgMap2D';
