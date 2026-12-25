import React, { useState } from 'react';
import { Shuffle, FlaskConical, Sprout, Activity, Building2 } from 'lucide-react';
import type { RealisticPlanetBody } from '../../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type {
  PlanetaryEcosystemSummary,
  PlanetaryFungiSummary,
  SpecimenSpecies,
} from '../../../../core/data/botanicalSpecimenData';
import { getStationArchetypeLabel, type ColonyDesignation } from '../../../../core/data/empireData';
import type { PlanetarySurfaceModel, SurfacePointTelemetry } from '../surfaceGenMath';
import type { GoldbergPlanetaryTile } from '../goldbergTileGrid';
import { PlanetaryChemistrySection } from '../PlanetaryChemistrySection';
import { SurfaceEcosystemPanel } from '../SurfaceEcosystemPanel';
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
  empireColor?: string;
  worldOptions?: SelectOption<string>[];
  selectedBodyId?: string;
  onSelectBodyId?: (id: string) => void;
  onRandomExoplanet?: () => void;
  isLoadingWorld?: boolean;
  onGenerateAiImage: (species: SpecimenSpecies) => void;
  onGenerateAiSurface: () => void;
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
  empireColor,
  worldOptions,
  selectedBodyId,
  onSelectBodyId,
  onRandomExoplanet,
  isLoadingWorld = false,
  onGenerateAiImage,
  onGenerateAiSurface,
}) => {
  const [tab, setTab] = useState<'telemetry' | 'chemistry' | 'ecosystem'>('telemetry');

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

                <div className="flex items-center gap-2 p-2.5 rounded-sm bg-surface-2 border border-line">
                  <span
                    className="size-3.5 rounded-xs border border-line-strong shrink-0"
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

                <div className="grid grid-cols-2 gap-3 p-3 rounded-sm bg-surface-2 border border-line">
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
                    value={Math.round((surfaceModel?.cloudOpacity ?? 0) * 100)}
                    unit="%"
                  />
                </div>
              </section>

              {surfaceModel && (
                <section className="flex flex-col gap-2.5 pt-3 border-t border-line">
                  <h3 className="zk-label">Planetary Regime</h3>
                  <div className="grid grid-cols-2 gap-3 p-3 rounded-sm bg-surface-2 border border-line">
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
                  <div className="p-3 rounded-sm bg-surface-2 border border-line flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-ink truncate">
                        {getStationArchetypeLabel(colonyDesignation)}
                      </div>
                      <div className="text-[11px] text-ink-3 truncate">
                        Designated {colonyDesignation}
                      </div>
                    </div>
                    {empireColor && (
                      <span
                        className="size-3 rounded-full border border-line-strong shrink-0"
                        style={{ backgroundColor: empireColor }}
                      />
                    )}
                  </div>
                </section>
              )}
            </div>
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
              isTileView={displayMode === 'terrain' || displayMode === 'horizon'}
              isOpen
              compact
              onGenerateAiImage={onGenerateAiImage}
              onGenerateAiSurface={onGenerateAiSurface}
            />
          )}
        </div>
      </GlassDrawer>
    </div>
  );
};
