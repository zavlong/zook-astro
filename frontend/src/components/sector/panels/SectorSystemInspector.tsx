import React, { useState, useMemo } from 'react';
import { Hexagon, Plus } from 'lucide-react';
import {
  SectorHexSystem,
  SectorHexGridData,
  SectorHyperlane,
} from '../../../core/data/sectorData';
import { isBlackHoleStar } from '../../../core/data/sectorHelpers';
import {
  isNonMainSequenceSystem,
  hasTerrestrialBiosphere,
} from '../../../core/generation/sectorFilters';
import { BlackHoleIcon } from '../../ui/BlackHoleIcon';
import { getProceduralStarSpriteDataUrl } from '../../../core/rendering/starPortraitRenderer';
import { universeCache } from '../../../core/storage/universeCache';
import { SectorEmpire } from '../../../core/data/empireData';
import { Badge, Button, EmptyState, GlassDrawer } from '../../ui';
import { InspectorSystemStatsCard } from './InspectorSystemStatsCard';
import { InspectorEmpireCard } from './InspectorEmpireCard';
import { InspectorSectorSummaryCard } from './InspectorSectorSummaryCard';
import { FoggedSystemCard } from './FoggedSystemCard';
import { SystemSurveyBadges } from './SystemSurveyBadges';
import { SystemEconomySummaryCard } from '../../stargen/ui/SystemEconomySummaryCard';
import { useSystemColonyPopulations } from './useSystemColonyPopulations';
import type { SurveyTier } from '../../../core/api/progressionApi';

export const getBiosphereDisplay = (sys: SectorHexSystem): string => {
  if (typeof sys.biosphereDisplay === 'string' && sys.biosphereDisplay.length > 0) {
    return sys.biosphereDisplay;
  }
  const zones = sys.sysResult?.zones;
  if (zones && zones.length > 0) {
    let bioCount = 0;
    let hasWaterBio = false;
    let hasAmmoniaBio = false;
    let hasMultiBio = false;
    let hasTerrestrialBio = false;

    for (const zone of zones) {
      for (const body of zone.bodies) {
        if (body.kind === 'planet') {
          if (
            body.hydrosphere?.biosphere &&
            !body.hydrosphere.biosphere.toLowerCase().includes('barren') &&
            !body.hydrosphere.biosphere.toLowerCase().includes('sterile') &&
            body.hydrosphere.biosphere.toLowerCase() !== 'none'
          ) {
            bioCount++;
            const solv = (body.hydrosphere.solvent || '').toLowerCase();
            const bio = body.hydrosphere.biosphere.toLowerCase();
            if (solv.includes('nh3') || solv.includes('ammonia') || bio.includes('ammonia')) {
              hasAmmoniaBio = true;
            } else {
              hasWaterBio = true;
            }
            if (bio.includes('multicellular')) hasMultiBio = true;
            if (hasTerrestrialBiosphere(body.planetClass, body.hydrosphere, body)) {
              hasTerrestrialBio = true;
            }
          }
          if (body.moons) {
            for (const moon of body.moons) {
              if (
                moon.hydrosphere?.biosphere &&
                !moon.hydrosphere.biosphere.toLowerCase().includes('barren') &&
                !moon.hydrosphere.biosphere.toLowerCase().includes('sterile') &&
                moon.hydrosphere.biosphere.toLowerCase() !== 'none'
              ) {
                bioCount++;
                const solv = (moon.hydrosphere.solvent || '').toLowerCase();
                const bio = moon.hydrosphere.biosphere.toLowerCase();
                if (solv.includes('nh3') || solv.includes('ammonia') || bio.includes('ammonia')) {
                  hasAmmoniaBio = true;
                } else {
                  hasWaterBio = true;
                }
                if (bio.includes('multicellular')) hasMultiBio = true;
                if (hasTerrestrialBiosphere(moon.moonClass, moon.hydrosphere, moon)) {
                  hasTerrestrialBio = true;
                }
              }
            }
          }
        }
      }
    }

    if (bioCount === 0) return '<none>';
    const kindLabel =
      hasWaterBio && hasAmmoniaBio ? 'water & ammonia' : hasAmmoniaBio ? 'ammonia' : 'water';
    const complexity = hasMultiBio ? 'multicellular' : 'unicellular';
    const terrestrialNote = hasTerrestrialBio ? ', terrestrial' : '';
    return `${bioCount} ${kindLabel} (${complexity}${terrestrialNote})`;
  }

  return '<none>';
};

export interface SectorSystemInspectorProps {
  showUI?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  selectedSystem: SectorHexSystem | null;
  selectedCoord: string | null;
  gridData: SectorHexGridData;
  empires: SectorEmpire[];
  activeEmpire: SectorEmpire | null;
  systemTraitsMap?: Map<
    string,
    {
      hasWater: boolean;
      hasAmmonia: boolean;
      hasMulti: boolean;
      hasTerrestrial: boolean;
      isNonMs: boolean;
      biosphereDisplay: string;
    }
  >;
  onLaunchSystemGenerator: (system: SectorHexSystem) => void;
  onOpenSystemEditor: (system: SectorHexSystem) => void;
  onDeleteSystem: (system: SectorHexSystem) => void;
  onOpenSpawnEmpireModal: (system: SectorHexSystem) => void;
  onClaimToggle: (system: SectorHexSystem) => void;
  onSelectSystem: (system: SectorHexSystem) => void;
  onOpenSectorExportModal: () => void;
  onPlaceNewSystem: (col: number, row: number) => void;
  isFogged?: boolean;
  surveyTier?: SurveyTier | null;
  isFirstDiscoverer?: boolean;
  firstDiscovererName?: string | null;
  isScanningSystem?: boolean;
  onSendSurveyProbe?: (system: SectorHexSystem) => void;
  onOpenDiplomacy?: () => void;
}

export const SectorSystemInspector: React.FC<SectorSystemInspectorProps> = React.memo(
  ({
    showUI = true,
    open = true,
    onOpenChange,
    selectedSystem,
    selectedCoord,
    gridData,
    empires,
    activeEmpire,
    systemTraitsMap,
    onLaunchSystemGenerator,
    onOpenSystemEditor,
    onDeleteSystem,
    onOpenSpawnEmpireModal,
    onClaimToggle,
    onSelectSystem,
    onOpenSectorExportModal,
    onPlaceNewSystem,
    isFogged = false,
    surveyTier = null,
    isFirstDiscoverer = false,
    firstDiscovererName = null,
    isScanningSystem = false,
    onSendSurveyProbe,
    onOpenDiplomacy,
  }) => {
    const [copiedId, setCopiedId] = useState(false);
    const [internalOpen, setInternalOpen] = useState(true);
    const isOpen = onOpenChange ? open : internalOpen;
    const setOpen = onOpenChange ?? setInternalOpen;

    const empireMap = useMemo(() => {
      const map = new Map<string, SectorEmpire>();
      for (const emp of empires) {
        for (const sysId of emp.claimedSystemIds) map.set(sysId, emp);
      }
      return map;
    }, [empires]);

    const connectedLanes: SectorHyperlane[] = useMemo(() => {
      if (!selectedSystem || !gridData.hyperlanes) return [];
      return gridData.hyperlanes.filter(
        (l) => l.sourceId === selectedSystem.id || l.targetId === selectedSystem.id
      );
    }, [selectedSystem, gridData.hyperlanes]);

    const handleCopyId = (id: string) => {
      navigator.clipboard.writeText(id);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    };

    const pn = selectedSystem
      ? selectedSystem.planetaryNebula || selectedSystem.sysResult?.planetaryNebula
      : null;
    const bioDisplay = selectedSystem
      ? systemTraitsMap?.get(selectedSystem.id)?.biosphereDisplay ??
        getBiosphereDisplay(selectedSystem)
      : '<none>';
    const systemEmpire = selectedSystem ? empireMap.get(selectedSystem.id) : undefined;
    const popStats = useSystemColonyPopulations(selectedSystem, systemEmpire);

    return (
      <GlassDrawer
        side="right"
        eyebrow={
          selectedSystem
            ? `Hex ${selectedSystem.coord} · ${selectedSystem.parsecX} pc, ${selectedSystem.parsecY} pc`
            : 'Stage 02 · System'
        }
        title={selectedSystem ? selectedSystem.name : 'System Inspector'}
        open={showUI && isOpen}
        onOpenChange={setOpen}
        showHandle={showUI}
        handleLabel="System"
        offsetBottom="calc(var(--zk-hud-inset) + var(--zk-toolbar-h) + 8px)"
      >
        <div data-tour="sector-inspector" className="flex flex-col gap-3">
          {selectedSystem ? (
            isFogged ? (
              <FoggedSystemCard
                coord={selectedSystem.coord}
                systemName={selectedSystem.name}
                isScanning={isScanningSystem}
                onSendSurveyProbe={onSendSurveyProbe ? () => onSendSurveyProbe(selectedSystem) : undefined}
                onOpenDiplomacy={onOpenDiplomacy}
              />
            ) : (
            <>
              <SystemSurveyBadges
                surveyTier={surveyTier}
                isFirstDiscoverer={isFirstDiscoverer}
                firstDiscovererName={firstDiscovererName}
              />
              {/* System Portrait & Classification Badges */}
              <div className="flex items-center gap-3">
                <div
                  className="size-11 rounded-sm flex items-center justify-center border shrink-0 relative"
                  style={{
                    backgroundColor: `${selectedSystem.colorHex}14`,
                    borderColor: `${selectedSystem.colorHex}55`,
                  }}
                >
                  {isBlackHoleStar({
                    category: selectedSystem.remnantType || '',
                    spectralType: selectedSystem.primaryClass,
                  }) ? (
                    <BlackHoleIcon isSupermassive={selectedSystem.mass > 999999} size={28} />
                  ) : (
                    <img
                      src={getProceduralStarSpriteDataUrl(
                        selectedSystem.primaryStar ||
                        selectedSystem.sysResult?.hierarchy?.stars?.[0] || {
                          spectralType: selectedSystem.primaryClass,
                          mass: selectedSystem.primaryMass,
                          Teff: selectedSystem.teff,
                          colorHex: selectedSystem.colorHex,
                        },
                        96
                      )}
                      alt={selectedSystem.name}
                      className="size-8 select-none"
                    />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1 min-w-0">
                  <Badge tone="neutral">{selectedSystem.primaryClass}</Badge>
                  {selectedSystem.nStars > 1 && (
                    <Badge tone="signal" variant="soft">
                      {selectedSystem.nStars} Stars
                    </Badge>
                  )}
                  {selectedSystem.candidateHabitable && (
                    <Badge tone="ok" variant="soft">
                      Habitable
                    </Badge>
                  )}
                  {selectedSystem.mass > 999999 && (
                    <Badge tone="accent" variant="soft">
                      SMBH
                    </Badge>
                  )}
                  {isNonMainSequenceSystem(selectedSystem) && (
                    <Badge tone="warn" variant="soft">
                      Non-MS
                    </Badge>
                  )}
                  {universeCache.hasCachedSystem(selectedSystem.id) && (
                    <Badge tone="ok" dot>
                      Cached
                    </Badge>
                  )}
                </div>
              </div>

              {pn && (
                <div className="p-2.5 rounded-sm bg-surface-2 border border-line text-xs font-mono space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-sans font-medium text-ink truncate">{pn.name}</span>
                    <Badge tone="signal">{pn.hostStarLabel} · {pn.hostRemnantClass}</Badge>
                  </div>
                  <div className="zk-num text-[10px] text-ink-2">
                    R {pn.radiusLy.toFixed(2)} ly · {pn.expansionKmS.toLocaleString()} km/s · {pn.ageKyr.toFixed(1)} kyr
                  </div>
                </div>
              )}

              <InspectorSystemStatsCard
                selectedSystem={selectedSystem}
                copiedId={copiedId}
                biosphereDisplay={bioDisplay}
                populationSummary={popStats.summary}
                onCopyId={handleCopyId}
                onLaunchSystemGenerator={onLaunchSystemGenerator}
                onOpenSystemEditor={onOpenSystemEditor}
                onDeleteSystem={onDeleteSystem}
              />

              <InspectorEmpireCard
                selectedSystem={selectedSystem}
                systemEmpire={systemEmpire}
                activeEmpire={activeEmpire}
                populationSummary={popStats.summary}
                colonyPopulations={popStats.colonyPopulations}
                onClaimToggle={onClaimToggle}
                onOpenSpawnEmpireModal={onOpenSpawnEmpireModal}
              />

              {popStats.systemEconomy && popStats.systemEconomy.colonyCount > 0 && (
                <SystemEconomySummaryCard economy={popStats.systemEconomy} />
              )}

              <InspectorSectorSummaryCard
                selectedSystem={selectedSystem}
                gridData={gridData}
                connectedLanes={connectedLanes}
                empireCount={empires.length}
                onSelectSystem={onSelectSystem}
                onOpenSectorExportModal={onOpenSectorExportModal}
              />
            </>
            )
          ) : selectedCoord ? (
            <EmptyState
              size="inline"
              icon={<Hexagon />}
              title={`Empty Hex ${selectedCoord}`}
              description="This sector cell is vacant. Place a new star system here."
              action={
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Plus />}
                  onClick={() =>
                    onPlaceNewSystem(
                      parseInt(selectedCoord.slice(0, 2), 10),
                      parseInt(selectedCoord.slice(2, 4), 10)
                    )
                  }
                >
                  Place Star System
                </Button>
              }
            />
          ) : (
            <EmptyState
              size="inline"
              icon={<Hexagon />}
              title="No system selected"
              description="Select any star system in the sector viewport to inspect its hierarchy and planets."
            />
          )}
        </div>
      </GlassDrawer>
    );
  }
);

SectorSystemInspector.displayName = 'SectorSystemInspector';
