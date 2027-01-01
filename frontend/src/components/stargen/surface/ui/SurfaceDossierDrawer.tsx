import React, { useEffect, useRef, useState } from 'react';
import { Shuffle, FlaskConical, Sprout, Activity, Building2, Layers } from 'lucide-react';
import { renderInteriorComposition } from '../../../../core/rendering/planetPortraitRenderer';
import type { RealisticPlanetBody } from '../../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type {
  PlanetaryEcosystemSummary,
  PlanetaryFungiSummary,
  SpecimenSpecies,
} from '../../../../core/data/botanicalSpecimenData';
import { getStationArchetypeLabel, type ColonyDesignation } from '../../../../core/data/empireData';
import type { SpawnedColony } from '../../../../core/economy';
import type { ColonyCityPlacementMode, ColonyCitySite } from '../../../../core/rendering/webgpu/planetGen';
import type { PlanetarySurfaceModel, SurfacePointTelemetry } from '../surfaceGenMath';
import type { GoldbergPlanetaryTile } from '../goldbergTileGrid';
import { PlanetaryChemistrySection } from '../PlanetaryChemistrySection';
import { SurfaceEcosystemPanel } from '../SurfaceEcosystemPanel';
import { SurfaceCityRoster } from './SurfaceCityRoster';
import { ColonyEfficiencyBar } from '../../ui/ColonyEfficiencyBar';
import { ResourceFlowTable } from '../../ui/ResourceFlowTable';
import { Badge, Button, GlassDrawer, Select, Tabs, TelemetryStat, type SelectOption } from '../../../ui';
import type { SurfaceDisplayMode } from './SurfaceTopToolbar';

export interface SurfaceDossierDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  showHandle: boolean;
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  surfaceModel: PlanetarySurfaceModel | null;
  currentTelemetry: SurfacePointTelemetry;
  selectedTile: GoldbergPlanetaryTile | null;
  displayMode: SurfaceDisplayMode;
  ecosystem: PlanetaryEcosystemSummary;
  fungiEcosystem: PlanetaryFungiSummary;
  colonyDesignation?: ColonyDesignation;
  spawnedColony?: SpawnedColony | null;
  empireColor?: string;
  cityCount?: number;
  cityMode?: ColonyCityPlacementMode;
  citySites?: readonly ColonyCitySite[];
  selectedCoords?: { lat: number; lon: number };
  onSelectCityCoords?: (coords: { lat: number; lon: number }) => void;
  onLandAtCoords?: (coords: { lat: number; lon: number }) => void;
  onLandInColonyCity?: () => void;
  worldOptions?: SelectOption<string>[];
  selectedBodyId?: string;
  onSelectBodyId?: (id: string) => void;
  onRandomExoplanet?: () => void;
  isLoadingWorld?: boolean;
  onGenerateAiImage: (species: SpecimenSpecies) => void;
}

export const SurfaceDossierDrawer: React.FC<SurfaceDossierDrawerProps> = ({
  open,
  onOpenChange,
  showHandle,
  planet,
  moon,
  surfaceModel,
  currentTelemetry,
  selectedTile,
  displayMode,
  ecosystem,
  fungiEcosystem,
  colonyDesignation,
  spawnedColony,
  empireColor,
  cityCount,
  cityMode = 'land',
  citySites,
  selectedCoords,
  onSelectCityCoords,
  onLandAtCoords,
  onLandInColonyCity,
  worldOptions,
  selectedBodyId,
  onSelectBodyId,
  onRandomExoplanet,
  isLoadingWorld = false,
  onGenerateAiImage,
}) => {
  const [tab, setTab] = useState<'telemetry' | 'interior' | 'chemistry' | 'ecosystem'>('telemetry');
  const interiorCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const isMoon = Boolean(moon);
  const rockFrac = isMoon && moon ? moon.rockFrac : planet.rockFrac;
  const iceFrac = isMoon && moon ? moon.iceFrac : planet.iceFrac;
  const gasFrac = isMoon && moon ? moon.gasFrac : planet.gasFrac;
  const activeHydro = isMoon && moon ? moon.hydrosphere : planet.hydrosphere;
  const rPct = Math.round((rockFrac ?? 0) * 100);
  const iPct = Math.round((iceFrac ?? 0) * 100);
  const gPct = Math.round((gasFrac ?? 0) * 100);

  useEffect(() => {
    const canvas = interiorCanvasRef.current;
    if (!canvas || tab !== 'interior') return;
    const isGG = Boolean(surfaceModel?.isGasGiant || surfaceModel?.isIceGiant);
    const isSC = Boolean(surfaceModel?.isSupercritical);
    renderInteriorComposition(canvas, rockFrac, iceFrac, gasFrac, activeHydro, isGG, isSC);
  }, [tab, rockFrac, iceFrac, gasFrac, activeHydro, surfaceModel?.isGasGiant, surfaceModel?.isIceGiant, surfaceModel?.isSupercritical]);

  const activeTitle = moon
    ? `${moon.name} (${moon.moonClass})`
    : planet.planetClass.replace(/\s*\([^)]*\)/g, '');

  const latLabel =
    currentTelemetry.lat >= 0
      ? `${currentTelemetry.lat.toFixed(1)}° N`
      : `${Math.abs(currentTelemetry.lat).toFixed(1)}° S`;
  const lonLabel =
    currentTelemetry.lon >= 0
      ? `${currentTelemetry.lon.toFixed(1)}° E`
      : `${Math.abs(currentTelemetry.lon).toFixed(1)}° W`;

  return (
    <div data-tour="surface-dossier">
      <GlassDrawer
        side="right"
        width={420}
        eyebrow="Stage 04 · Planetary Surface"
        title={activeTitle}
        open={open}
        onOpenChange={onOpenChange}
        showHandle={showHandle}
        handleLabel="Dossier"
        offsetBottom="calc(var(--zk-hud-inset) + var(--zk-toolbar-h) + 8px)"
      >
        <div className="flex flex-col gap-4">
          {worldOptions && worldOptions.length > 0 && selectedBodyId && onSelectBodyId && (
            <section className="flex flex-col gap-2">
              <div className="flex items-end gap-2">
                <div className="flex-1 min-w-0">
                  <Select
                    label="Target Body"
                    size="sm"
                    options={worldOptions}
                    value={selectedBodyId}
                    onChange={onSelectBodyId}
                  />
                </div>
                {onRandomExoplanet && (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<Shuffle />}
                    loading={isLoadingWorld}
                    onClick={onRandomExoplanet}
                    title="Generate random exoplanetary surface"
                  >
                    Random
                  </Button>
                )}
              </div>
            </section>
          )}

          <Tabs
            aria-label="Surface dossier sections"
            variant="segmented"
            size="sm"
            value={tab}
            onChange={setTab}
            items={[
              { id: 'telemetry', label: 'Telemetry', icon: <Activity /> },
              { id: 'interior', label: 'Interior', icon: <Layers /> },
              { id: 'chemistry', label: 'Chemistry', icon: <FlaskConical /> },
              { id: 'ecosystem', label: 'Ecosystem', icon: <Sprout /> },
            ]}
          />

          {tab === 'telemetry' && (
            <div className="flex flex-col gap-4">
              <section className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="zk-label">Surface Site</h3>
                  <Badge tone="signal" variant="soft">
                    {latLabel}, {lonLabel}
                  </Badge>
                </div>

                <div className="flex items-center gap-2 p-2.5 rounded-sm bg-fill-1 border border-line">
                  <span
                    className="size-3.5 rounded-xs border border-rim shrink-0"
                    style={{ backgroundColor: currentTelemetry.biomeColor }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-ink truncate">
                      {currentTelemetry.biome}
                    </div>
                    <div className="text-[11px] text-ink-3 truncate">
                      {currentTelemetry.featureName}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-line">
                  <TelemetryStat
                    size="sm"
                    label="Temperature"
                    value={currentTelemetry.temperatureK}
                    unit="K"
                    hint={`${currentTelemetry.temperatureC >= 0 ? '+' : ''}${currentTelemetry.temperatureC} °C`}
                  />
                  <TelemetryStat
                    size="sm"
                    label="Pressure"
                    value={currentTelemetry.pressureBar.toFixed(2)}
                    unit="bar"
                  />
                  <TelemetryStat
                    size="sm"
                    label="Elevation"
                    value={`${currentTelemetry.elevationMeters >= 0 ? '+' : ''}${currentTelemetry.elevationMeters.toLocaleString()}`}
                    unit="m"
                  />
                  <TelemetryStat
                    size="sm"
                    label="Cloud Deck"
                    value={
                      surfaceModel?.isGasGiant || currentTelemetry.cloudDensity === undefined
                        ? Math.round((surfaceModel?.cloudOpacity ?? 0) * 100)
                        : Math.round(
                            Math.min(
                              1,
                              Math.max(
                                0,
                                currentTelemetry.cloudDensity * (surfaceModel?.cloudOpacity ?? 0) * 1.65
                              )
                            ) * 100
                          )
                    }
                    unit="%"
                  />
                  <TelemetryStat
                    size="sm"
                    label="Local Wind"
                    value={
                      currentTelemetry.windBeaufort === 'Vacuum'
                        ? '0'
                        : currentTelemetry.windSpeedKmh !== undefined
                          ? Math.round(currentTelemetry.windSpeedKmh)
                          : '—'
                    }
                    unit="km/h"
                    hint={
                      currentTelemetry.windBeaufort
                        ? currentTelemetry.windCompass && currentTelemetry.windCompass !== '—'
                          ? `${currentTelemetry.windCompass} · ${currentTelemetry.windBeaufort}`
                          : currentTelemetry.windBeaufort
                        : 'Climate Sim'
                    }
                  />
                </div>
              </section>

              {surfaceModel && (
                <section className="flex flex-col gap-2.5 pt-3 border-t border-line">
                  <h3 className="zk-label">Planetary Regime</h3>
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <TelemetryStat
                      size="sm"
                      label="Axial Tilt"
                      value={surfaceModel.axialTiltDeg.toFixed(1)}
                      unit="°"
                      hint={surfaceModel.climateRegime}
                    />
                    <TelemetryStat
                      size="sm"
                      label="Weather"
                      value={surfaceModel.weatherRegime}
                    />
                    <TelemetryStat
                      size="sm"
                      label="Solvent"
                      value={surfaceModel.hasLiquid ? surfaceModel.seaPalette.displayName : 'None'}
                    />
                    <TelemetryStat
                      size="sm"
                      label="Geology"
                      value={surfaceModel.hasActiveGeology ? `${surfaceModel.volcanoCount} cones` : 'Dormant'}
                    />
                  </div>
                  <div className="text-[11px] text-ink-2">
                    Crust: <span className="text-ink">{surfaceModel.compositionPalette.compositionLabel}</span>
                  </div>
                </section>
              )}

              {colonyDesignation && (
                <section className="flex flex-col gap-2.5 pt-3 border-t border-line">
                  <div className="flex items-center justify-between">
                    <h3 className="zk-label flex items-center gap-1.5">
                      <Building2 className="size-3 text-accent" />
                      Colony Telemetry
                    </h3>
                    <Badge tone="accent" variant="soft">
                      {colonyDesignation}
                    </Badge>
                  </div>
                  <div className="p-2.5 rounded-sm bg-fill-1 border border-line flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-ink truncate">
                        {getStationArchetypeLabel(colonyDesignation)}
                      </div>
                      <div className="text-[11px] text-ink-3 truncate">
                        Designated {colonyDesignation}
                        {cityCount !== undefined
                          ? cityCount > 0
                            ? cityMode === 'floating-ocean'
                              ? ` · ${cityCount} Floating ${cityCount === 1 ? 'City' : 'Cities'}`
                              : cityMode === 'floating-cloud'
                                ? ` · ${cityCount} Cloud ${cityCount === 1 ? 'City' : 'Cities'}`
                                : ` · ${cityCount} ${cityCount === 1 ? 'City' : 'Cities'}`
                            : cityMode === 'floating-ocean'
                              ? ' · No ice-free ocean sites'
                              : ' · No buildable flat ice-free sites'
                          : cityMode === 'floating-ocean'
                            ? ' · Locating ice-free ocean sites…'
                            : cityMode === 'floating-cloud'
                              ? ' · Locating cloud-deck sites…'
                              : ' · Locating flat ice-free sites…'}
                      </div>
                    </div>
                    {empireColor && (
                      <span
                        className="size-3 rounded-full border border-line-strong shrink-0"
                        style={{ backgroundColor: empireColor }}
                      />
                    )}
                  </div>
                  {spawnedColony && (
                    <div className="p-2.5 rounded-sm bg-fill-1 border border-line space-y-2.5">
                      <ColonyEfficiencyBar colony={spawnedColony} variant="full" />
                      <ResourceFlowTable
                        production={spawnedColony.economy.production}
                        upkeep={spawnedColony.economy.upkeep}
                        net={spawnedColony.economy.net}
                        grossValue={spawnedColony.economy.grossValue}
                        upkeepValue={spawnedColony.economy.upkeepValue}
                        netValue={spawnedColony.economy.netValue}
                        compact
                      />
                    </div>
                  )}
                  {onLandInColonyCity && (
                    <Button
                      variant="secondary"
                      size="xs"
                      icon={<Building2 />}
                      onClick={onLandInColonyCity}
                      className="w-full justify-center"
                    >
                      {cityMode === 'floating-ocean'
                        ? 'Land in Floating City'
                        : cityMode === 'floating-cloud'
                          ? 'Land in Cloud City'
                          : 'Land in Colony City'}
                    </Button>
                  )}
                  {citySites && citySites.length > 0 && (
                    <SurfaceCityRoster
                      citySites={citySites}
                      selectedCoords={selectedCoords}
                      empireColor={empireColor}
                      onSelectCityCoords={onSelectCityCoords}
                      onLandAtCoords={onLandAtCoords}
                    />
                  )}
                </section>
              )}
            </div>
          )}

          {tab === 'interior' && (
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="zk-label">Interior Layers</h3>
                <Badge tone="accent" variant="soft">
                  Cutaway
                </Badge>
              </div>
              <div className="bg-[#050810] border border-line rounded-md p-3 flex items-center justify-center">
                <canvas
                  ref={interiorCanvasRef}
                  width={320}
                  height={210}
                  className="w-full max-w-[320px] h-auto object-contain rounded"
                />
              </div>
              <div className={`grid ${gPct > 0 ? 'grid-cols-3' : 'grid-cols-2'} gap-3 pt-2 border-t border-line`}>
                <TelemetryStat size="sm" label="Rock" value={`${rPct}%`} />
                <TelemetryStat size="sm" label="Ice" tone="accent" value={`${iPct}%`} />
                {gPct > 0 && <TelemetryStat size="sm" label="Gas" tone="accent" value={`${gPct}%`} />}
              </div>
              {activeHydro && (
                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-line">
                  <TelemetryStat
                    size="sm"
                    label="Liquid Layer"
                    value={activeHydro.liqKm ? `${activeHydro.liqKm.toFixed(1)}` : '0'}
                    unit="km"
                  />
                  <TelemetryStat
                    size="sm"
                    label="Ice Crust"
                    value={activeHydro.crustKm ? `${activeHydro.crustKm.toFixed(1)}` : '0'}
                    unit="km"
                  />
                </div>
              )}
            </section>
          )}

          {tab === 'chemistry' && surfaceModel && (
            <PlanetaryChemistrySection
              planet={planet}
              moon={moon}
              surfaceModel={surfaceModel}
              compact
            />
          )}

          {tab === 'ecosystem' && (
            <SurfaceEcosystemPanel
              ecosystem={ecosystem}
              fungiEcosystem={fungiEcosystem}
              activeTile={selectedTile}
              isTileView={displayMode === 'overview' || displayMode === 'first-person'}
              isOpen
              compact
              onGenerateAiImage={onGenerateAiImage}
            />
          )}
        </div>
      </GlassDrawer>
    </div>
  );
};
