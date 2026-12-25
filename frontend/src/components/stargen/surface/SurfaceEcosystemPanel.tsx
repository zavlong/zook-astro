import React, { useState } from 'react';
import { Sprout, Disc, X, Filter, Sparkles } from 'lucide-react';
import {
  type PlanetaryEcosystemSummary,
  type PlanetaryFungiSummary,
  type SpecimenSpecies,
  getSpeciesForTileBiomes,
  getFungiForTileBiomes,
} from '../../../core/data/botanicalSpecimenData';
import type { GoldbergPlanetaryTile } from './goldbergTileGrid';
import { EcosystemSpeciesRow } from './ui/EcosystemSpeciesRow';
import { Badge, Button, EmptyState, Tabs, TelemetryStat } from '../../ui';

interface SurfaceEcosystemPanelProps {
  ecosystem: PlanetaryEcosystemSummary;
  fungiEcosystem?: PlanetaryFungiSummary;
  activeTile?: GoldbergPlanetaryTile | null;
  isTileView?: boolean;
  isOpen: boolean;
  compact?: boolean;
  onClose?: () => void;
  onGenerateAiImage?: (species: SpecimenSpecies) => void;
  onGenerateAiSurface?: () => void;
}

export const SurfaceEcosystemPanel: React.FC<SurfaceEcosystemPanelProps> = ({
  ecosystem,
  fungiEcosystem,
  activeTile,
  isTileView = false,
  isOpen,
  compact = false,
  onClose,
  onGenerateAiImage,
  onGenerateAiSurface,
}) => {
  const [activeTab, setActiveTab] = useState<'plants' | 'fungi'>('plants');
  const [filterMode, setFilterMode] = useState<'all' | 'tile'>('all');
  const [expandedSpeciesId, setExpandedSpeciesId] = useState<string | null>(null);

  if (!isOpen) return null;

  const hasAnyLife = ecosystem.hasPlantLife || Boolean(fungiEcosystem?.hasFungi);

  if (!hasAnyLife) {
    return (
      <div className={compact ? 'py-2' : 'w-full bg-surface-1 border border-line rounded-md p-4 text-xs text-ink-2'}>
        {!compact && onClose && (
          <div className="flex items-center justify-between border-b border-line pb-3 mb-3">
            <span className="zk-label">Indigenous Ecosystem Catalog</span>
            <Button variant="ghost" size="xs" iconOnly aria-label="Close" icon={<X />} onClick={onClose} />
          </div>
        )}
        <EmptyState
          size="inline"
          icon={<Sprout />}
          title="Sterile / Abiotic World"
          description={ecosystem.summaryText}
        />
      </div>
    );
  }

  const tileNativeFlora = activeTile
    ? getSpeciesForTileBiomes(ecosystem.speciesList, activeTile.biomeId, activeTile.secondaryBiomeId)
    : [];
  const tileNativeFungi =
    activeTile && fungiEcosystem
      ? getFungiForTileBiomes(fungiEcosystem.speciesList, activeTile.biomeId, activeTile.secondaryBiomeId)
      : [];

  const isStrictTileOnly = Boolean(isTileView && activeTile);
  const isFungiTab = activeTab === 'fungi';
  const currentSpeciesList: SpecimenSpecies[] = isFungiTab
    ? fungiEcosystem?.speciesList || []
    : ecosystem.speciesList;
  const currentTileNative: SpecimenSpecies[] = isFungiTab ? tileNativeFungi : tileNativeFlora;
  const displayList: SpecimenSpecies[] = isStrictTileOnly
    ? currentTileNative
    : filterMode === 'tile' && activeTile
    ? currentTileNative
    : currentSpeciesList;

  const toggleExpand = (id: string) => {
    setExpandedSpeciesId((prev) => (prev === id ? null : id));
  };

  const floraCount = isStrictTileOnly && activeTile ? tileNativeFlora.length : ecosystem.speciesList.length;
  const fungiCount =
    isStrictTileOnly && activeTile ? tileNativeFungi.length : fungiEcosystem?.speciesList.length ?? 0;

  return (
    <div
      className={
        compact
          ? 'flex flex-col gap-3 text-xs text-ink'
          : 'w-full bg-surface-1 border border-line rounded-md p-4 text-xs text-ink shadow-zk-2 flex flex-col gap-3'
      }
    >
      {/* Header & Kingdom Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
        <Tabs
          aria-label="Ecosystem kingdom"
          variant="segmented"
          size="sm"
          value={activeTab}
          onChange={(tab) => {
            setActiveTab(tab);
            setExpandedSpeciesId(null);
          }}
          items={[
            {
              id: 'plants',
              label: `Flora (${floraCount})`,
              icon: <Sprout />,
            },
            {
              id: 'fungi',
              label: `Fungi (${fungiCount})`,
              icon: <Disc />,
            },
          ]}
        />

        <div className="flex items-center gap-1.5">
          {isStrictTileOnly && activeTile ? (
            <Badge tone={isFungiTab ? 'signal' : 'ok'} variant="soft">
              Tile #{activeTile.tileId} ({currentTileNative.length})
            </Badge>
          ) : (
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-sm bg-surface-3/70 border border-line">
              <Button
                variant="ghost"
                size="xs"
                aria-pressed={filterMode === 'all'}
                onClick={() => setFilterMode('all')}
              >
                All ({currentSpeciesList.length})
              </Button>
              <Button
                variant="ghost"
                size="xs"
                disabled={!activeTile}
                aria-pressed={filterMode === 'tile'}
                icon={<Filter />}
                onClick={() => setFilterMode('tile')}
              >
                Tile ({currentTileNative.length})
              </Button>
            </div>
          )}

          {onGenerateAiSurface && !compact && (
            <Button
              variant="secondary"
              size="xs"
              icon={<Sparkles className="text-accent" />}
              onClick={onGenerateAiSurface}
            >
              AI Surface
            </Button>
          )}

          {onClose && !compact && (
            <Button variant="ghost" size="xs" iconOnly aria-label="Close" icon={<X />} onClick={onClose} />
          )}
        </div>
      </div>

      {/* Summary Telemetry Grid */}
      {isFungiTab ? (
        <div className="grid grid-cols-2 gap-3 p-2.5 rounded-sm bg-surface-2 border border-line">
          <TelemetryStat
            size="sm"
            label="Dominant Pigment"
            value={fungiEcosystem?.speciesList[0]?.pigmentName?.split('(')[0].trim() ?? 'Melanin'}
          />
          <TelemetryStat
            size="sm"
            label="Trophic Strategy"
            value={fungiEcosystem?.dominantTrophicType ?? 'Saprotrophic'}
          />
          <TelemetryStat
            size="sm"
            label="Morphology"
            value={fungiEcosystem?.isMulticellular ? 'Macro-Sporocarps' : 'Micro-Molds'}
          />
          <TelemetryStat
            size="sm"
            label="Polymer"
            value={fungiEcosystem?.dominantPolymer ?? 'Chitin-Glucan'}
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 p-2.5 rounded-sm bg-surface-2 border border-line">
          <TelemetryStat size="sm" label="Dominant Pigment" value={ecosystem.dominantPigment} />
          <TelemetryStat size="sm" label="Trophic Mechanism" value={ecosystem.photosynthesisType} />
          <TelemetryStat
            size="sm"
            label={ecosystem.isMulticellular ? 'Canopy Range' : 'Profile'}
            value={
              ecosystem.isMulticellular
                ? `${ecosystem.canopyHeightRangeM.min}–${ecosystem.canopyHeightRangeM.max}`
                : 'Crust <5cm'
            }
            unit={ecosystem.isMulticellular ? 'm' : undefined}
          />
          <TelemetryStat size="sm" label="Polymer" value={ecosystem.structuralBase} />
        </div>
      )}

      {/* Active Tile Context */}
      {activeTile && (
        <div className="px-2.5 py-1.5 rounded-sm bg-surface-2 border border-line text-[11px] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-ink-3 font-mono zk-num">Tile #{activeTile.tileId}</span>
            <Badge tone="signal" variant="soft">{activeTile.biomeName}</Badge>
          </div>
          <span className="font-mono text-ink-2 shrink-0 zk-num">
            {currentTileNative.length} native
          </span>
        </div>
      )}

      {/* Species List or Table */}
      {displayList.length === 0 ? (
        <EmptyState
          size="inline"
          title={`No native ${isFungiTab ? 'fungi' : 'flora'} in Tile #${activeTile?.tileId ?? '?'}`}
          description="This biome is an extreme habitat without indigenous taxa."
          action={
            !isStrictTileOnly ? (
              <Button variant="secondary" size="xs" onClick={() => setFilterMode('all')}>
                Show All Planetary {isFungiTab ? 'Fungi' : 'Flora'}
              </Button>
            ) : undefined
          }
        />
      ) : compact ? (
        <div className="flex flex-col gap-2">
          {displayList.map((species) => (
            <EcosystemSpeciesRow
              key={species.id}
              species={species}
              isFungiTab={isFungiTab}
              activeTile={activeTile}
              isExpanded={expandedSpeciesId === species.id}
              compact
              onToggleExpand={toggleExpand}
              onGenerateAiImage={onGenerateAiImage}
            />
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-sm border border-line bg-surface-2">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="bg-surface-1 text-ink-3 border-b border-line zk-label">
                <th className="py-2 px-3">Taxon & Form</th>
                <th className="py-2 px-3">Pigment</th>
                <th className="py-2 px-3">Dimensions</th>
                <th className="py-2 px-3">Dispersal</th>
                <th className="py-2 px-3">Native Biomes</th>
                <th className="py-2 px-3 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {displayList.map((species) => (
                <EcosystemSpeciesRow
                  key={species.id}
                  species={species}
                  isFungiTab={isFungiTab}
                  activeTile={activeTile}
                  isExpanded={expandedSpeciesId === species.id}
                  onToggleExpand={toggleExpand}
                  onGenerateAiImage={onGenerateAiImage}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
