import React, { useState, useEffect } from 'react';
import {
  Check,
  Edit2,
  ArrowRight,
  Download,
  Zap,
  Trash2,
  Sparkles,
} from 'lucide-react';
import { GalaxySectorHex } from '../../../core/data/galaxyData';
import { SectorHexGridData } from '../../../core/data/sectorData';
import { sectorsApi } from '../../../core/api/sectorsApi';
import { universeCache } from '../../../core/storage/universeCache';
import {
  Badge,
  Button,
  EmptyState,
  GlassDrawer,
  Slider,
  TelemetryStat,
} from '../../ui';

export interface GalaxySectorInspectorProps {
  showUI?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  selectedSector: GalaxySectorHex | null;
  customSectorNames: Record<string, string>;
  isEditingSectorName: boolean;
  setIsEditingSectorName: (editing: boolean) => void;
  sectorNameDraft: string;
  setSectorNameDraft: (name: string) => void;
  handleSaveSectorName: () => void;
  handleTriggerEnterSector: (sector: GalaxySectorHex) => void;
  setExportSectorGridData: (data: SectorHexGridData) => void;
  setShowSectorExportModal: (show: boolean) => void;
  onQuickGenerateSector?: (
    sector: GalaxySectorHex,
    opts: {
      density: number;
      meanAge: number;
      metallicityMean: number;
      hasNebula: boolean;
      name?: string;
    }
  ) => void;
  onClearSector?: (sector: GalaxySectorHex) => void;
}

export const GalaxySectorInspector: React.FC<GalaxySectorInspectorProps> = React.memo(({
  showUI = true,
  open = true,
  onOpenChange,
  selectedSector,
  customSectorNames,
  isEditingSectorName,
  setIsEditingSectorName,
  sectorNameDraft,
  setSectorNameDraft,
  handleSaveSectorName,
  handleTriggerEnterSector,
  setExportSectorGridData,
  setShowSectorExportModal,
  onQuickGenerateSector,
  onClearSector,
}) => {
  const [genDensity, setGenDensity] = useState<number>(0.4);
  const [genAge, setGenAge] = useState<number>(4.8);
  const [genFeh, setGenFeh] = useState<number>(0.04);
  const [genNebula, setGenNebula] = useState<boolean>(false);
  const [internalOpen, setInternalOpen] = useState(true);

  const isOpen = onOpenChange ? open : internalOpen;
  const setOpen = onOpenChange ?? setInternalOpen;

  useEffect(() => {
    if (selectedSector) {
      if (selectedSector.density > 0) {
        setGenDensity(selectedSector.density);
        setGenAge(selectedSector.meanAge);
        setGenFeh(selectedSector.metallicityMean);
        setGenNebula(selectedSector.hasNebula);
      } else {
        setGenDensity(0.4);
        setGenAge(4.8);
        setGenFeh(0.04);
        setGenNebula(false);
      }
    }
  }, [selectedSector?.coord]);

  const applyPreset = (density: number, age: number, feh: number, nebula: boolean) => {
    setGenDensity(density);
    setGenAge(age);
    setGenFeh(feh);
    setGenNebula(nebula);
  };

  const displayName = selectedSector
    ? customSectorNames[selectedSector.coord] || selectedSector.name
    : 'Sector Inspector';

  return (
    <GlassDrawer
      side="right"
      eyebrow={selectedSector ? `Sector ${selectedSector.coord} · (${selectedSector.col}, ${selectedSector.row})` : 'Stage 01 · Sector'}
      title={displayName}
      open={showUI && isOpen}
      onOpenChange={setOpen}
      showHandle={showUI}
      handleLabel="Sector"
      offsetBottom="calc(var(--zk-hud-inset) + var(--zk-toolbar-h) + 8px)"
      actions={
        selectedSector && !isEditingSectorName ? (
          <Button
            variant="ghost"
            size="xs"
            iconOnly
            icon={<Edit2 />}
            onClick={() => setIsEditingSectorName(true)}
            aria-label="Rename sector"
            title="Rename sector"
          />
        ) : null
      }
      footer={
        selectedSector ? (
          <>
            <Button
              variant="secondary"
              size="sm"
              icon={<Download />}
              onClick={async () => {
                const secKey = universeCache.getSectorCacheKey(
                  selectedSector.seed,
                  selectedSector.coord
                );
                let cachedGrid = universeCache.getCachedSector(secKey);
                if (!cachedGrid) {
                  cachedGrid = await sectorsApi.fetchSectorCached({
                    seed: selectedSector.seed,
                    name: displayName,
                    coord: selectedSector.coord,
                    columns: 50,
                    rows: 50,
                    density: selectedSector.density,
                    meanAge: selectedSector.meanAge,
                    ageRange: selectedSector.ageRange,
                    ageDistribution: selectedSector.ageDistribution,
                    ageSigma:
                      selectedSector.ageDistribution === 'uniform'
                        ? +(selectedSector.ageRange / Math.sqrt(12)).toFixed(2)
                        : +(selectedSector.ageRange / 2.2).toFixed(2),
                    metallicityMean: selectedSector.metallicityMean,
                    metallicitySigma: 0.22,
                    hasNebula: selectedSector.hasNebula,
                  });
                  universeCache.cacheLoadedSector(secKey, cachedGrid);
                }
                setExportSectorGridData(cachedGrid);
                setShowSectorExportModal(true);
              }}
              title="Export or Import Sector"
            >
              Export
            </Button>
            <Button
              variant="primary"
              size="sm"
              kbd="PgDn"
              iconRight={<ArrowRight />}
              onClick={() => handleTriggerEnterSector(selectedSector)}
              className="ml-auto"
            >
              {selectedSector.density === 0 ? 'Empty Sector' : 'Sector Map'}
            </Button>
          </>
        ) : undefined
      }
    >
      <div data-tour="galaxy-inspector" className="flex flex-col gap-4">
        {!selectedSector ? (
          <EmptyState
            size="inline"
            title="No sector selected"
            description="Click any sector hexagon in the galaxy viewport to inspect its astrophysics."
          />
        ) : (
          <>
            {isEditingSectorName && (
              <div className="flex items-center gap-1.5 pb-3 border-b border-line">
                <input
                  type="text"
                  value={sectorNameDraft}
                  onChange={(e) => setSectorNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveSectorName();
                    if (e.key === 'Escape') setIsEditingSectorName(false);
                  }}
                  autoFocus
                  className="h-7 flex-1 min-w-0 bg-surface-2 border border-accent rounded-sm px-2 text-xs font-medium text-ink focus:outline-none"
                  placeholder="Sector Name…"
                />
                <Button
                  variant="accent"
                  size="xs"
                  iconOnly
                  icon={<Check />}
                  onClick={handleSaveSectorName}
                  aria-label="Save sector name"
                />
              </div>
            )}

            {/* Status & Badges */}
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone="neutral">{selectedSector.region}</Badge>
              {universeCache.isSectorCached(selectedSector.seed, selectedSector.coord) && (
                <Badge tone="ok" variant="soft" dot>
                  Explored
                </Badge>
              )}
              {selectedSector.coord === '2525' && (
                <Badge tone="accent" variant="soft">
                  Galactic Nucleus
                </Badge>
              )}
              {selectedSector.hasNebula && (
                <Badge tone="signal" variant="soft">
                  H-II Nebula
                </Badge>
              )}
            </div>

            {/* Primary Telemetry */}
            <section className="grid grid-cols-2 gap-3 pt-3 border-t border-line">
              <TelemetryStat
                size="sm"
                label="Core Distance"
                value={selectedSector.rKpc.toFixed(1)}
                unit="kpc"
                hint={`${Math.round(selectedSector.rNorm * 100)}% of rim`}
              />
              <TelemetryStat
                size="sm"
                label="Longitude"
                value={(selectedSector.thetaRad * 57.2958).toFixed(1)}
                unit="°"
              />
              <TelemetryStat
                size="sm"
                label="Stellar Density"
                value={Math.round(selectedSector.density * 100)}
                unit="%"
                tone={selectedSector.density > 1.0 ? 'accent' : 'default'}
                hint={`~${selectedSector.estimatedStars50x50.toLocaleString()} systems`}
              />
              <TelemetryStat
                size="sm"
                label="Mean Age"
                value={selectedSector.meanAge.toFixed(1)}
                unit="Gyr"
                hint={`±${(selectedSector.ageRange / 2).toFixed(1)} Gyr (${selectedSector.ageMin}–${selectedSector.ageMax})`}
              />
              <TelemetryStat
                size="sm"
                label="Metallicity [Fe/H]"
                value={`${selectedSector.metallicityMean >= 0 ? '+' : ''}${selectedSector.metallicityMean.toFixed(2)}`}
                unit="dex"
                hint={selectedSector.metallicityMean >= -0.4 ? 'Population I' : 'Population II'}
              />
              <TelemetryStat
                size="sm"
                label="Sector Seed"
                value={selectedSector.seed}
              />
            </section>

            {/* Emission Nebula & Giant Stars */}
            {selectedSector.hasNebula && (
              <section className="pt-3 border-t border-line flex flex-col gap-1">
                <div className="zk-label">Active Emission Nebula</div>
                <div className="text-xs font-medium text-ink">
                  {selectedSector.nebulaName || 'H-II Starburst Complex'}
                </div>
                <p className="text-[11px] text-ink-2">
                  Dense ionized gas and dust clouds inside this spiral-arm nebula sector.
                </p>
              </section>
            )}

            {selectedSector.giantStars && selectedSector.giantStars.length > 0 && (
              <section className="pt-3 border-t border-line flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="zk-label flex items-center gap-1">
                    <Sparkles className="size-3 text-accent" aria-hidden />
                    Giant Systems (10–50 M☉)
                  </span>
                  <span className="zk-num text-[11px] text-ink-2">
                    {selectedSector.giantStars.length}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                  {selectedSector.giantStars.map((gs) => (
                    <Badge key={gs.id} variant="outline" className="gap-1">
                      <span
                        className="size-1.5 rounded-full"
                        style={{ backgroundColor: gs.colorHex }}
                      />
                      {gs.spectralType.split(' ')[0]} · {gs.mass} M☉
                    </Badge>
                  ))}
                </div>
              </section>
            )}

            {/* Populate Hex Controls */}
            <section className="pt-3 border-t border-line flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="zk-label flex items-center gap-1">
                  <Zap className="size-3 text-accent" aria-hidden />
                  Populate Hex #{selectedSector.coord}
                </span>
                <Badge tone={selectedSector.density === 0 ? 'neutral' : 'ok'} variant="soft">
                  {selectedSector.density === 0
                    ? 'Empty'
                    : `${Math.round(selectedSector.density * 100)}% Occ`}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <Button variant="secondary" size="xs" onClick={() => applyPreset(0.4, 4.8, 0.04, false)}>
                  Thin Disk (40%)
                </Button>
                <Button variant="secondary" size="xs" onClick={() => applyPreset(0.85, 0.6, 0.22, true)}>
                  Starburst (85%)
                </Button>
                <Button variant="secondary" size="xs" onClick={() => applyPreset(0.2, 10.5, -0.9, false)}>
                  Ancient Halo (20%)
                </Button>
                <Button variant="secondary" size="xs" onClick={() => applyPreset(1.3, 7.5, 0.22, false)}>
                  Dense Core (130%)
                </Button>
              </div>

              <Slider
                label="Density"
                min={0.05}
                max={2.0}
                step={0.05}
                unit="%"
                format={(v) => String(Math.round(v * 100))}
                value={genDensity}
                onChange={setGenDensity}
              />
              <Slider
                label="Mean Age"
                min={0.2}
                max={12.0}
                step={0.1}
                unit="Gyr"
                value={genAge}
                onChange={setGenAge}
              />
              <Slider
                label="Metallicity [Fe/H]"
                min={-1.5}
                max={0.5}
                step={0.05}
                unit="dex"
                format={(v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`}
                value={genFeh}
                onChange={setGenFeh}
              />

              <label className="flex items-center justify-between text-xs text-ink-2 cursor-pointer">
                <span>Emission Nebula Clouds</span>
                <input
                  type="checkbox"
                  checked={genNebula}
                  onChange={(e) => setGenNebula(e.target.checked)}
                  className="cursor-pointer"
                />
              </label>

              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Zap />}
                  className="flex-1"
                  onClick={() => {
                    onQuickGenerateSector?.(selectedSector, {
                      density: genDensity,
                      meanAge: genAge,
                      metallicityMean: genFeh,
                      hasNebula: genNebula,
                      name: displayName,
                    });
                  }}
                >
                  Generate in {selectedSector.coord}
                </Button>
                {selectedSector.density > 0 && onClearSector && (
                  <Button
                    variant="danger"
                    size="sm"
                    icon={<Trash2 />}
                    onClick={() => onClearSector(selectedSector)}
                    title={`Clear Sector ${selectedSector.coord}`}
                  >
                    Clear
                  </Button>
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </GlassDrawer>
  );
});

GalaxySectorInspector.displayName = 'GalaxySectorInspector';
