/**
 * Zook Astro: Early Space Age — Grouped SimCity Mode Tool Palette
 *
 * Clean tabbed bottom toolbar organizing:
 *   - `Zones`: area-measured paintbrushes (`km²`) — Residential, Industrial, Agriculture, Power, Extraction + S/M/L size.
 *   - `Buildings`: discrete placeable hubs (1:1 parity with every grounded Tile View building + Dome & Civic).
 *   - `Roads`: Hwy / Road / Tube polyline tool.
 *   - `Bulldoze` (`X`): 100% resource refund eraser.
 */

import { useMemo, useState } from 'react';
import {
  Atom,
  Building2,
  Crosshair,
  Eraser,
  Factory,
  Flame,
  Home,
  Lock,
  Mountain,
  MousePointerClick,
  Paintbrush,
  Radiation,
  Route,
  SlidersHorizontal,
  Sparkles,
  Sprout,
  Waves,
  Wind,
  Zap,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { cx } from '../../core/utils/cx';
import { DISTRICTS } from '../sim/catalog';
import { EARTH_CAP_REASON, isEarthSpaceInfraPin } from '../sim/homeworldRules';
import {
  applySpecializationModifiers,
  computePinAreaKm2,
  computeSurfacePinCost,
  isAreaMeasuredPinKind,
  mapPinKindToDistrict,
  POWER_PLANT_BUILDING_SPECS,
} from '../sim/simCityEngine';
import { isFloatingWaterPinKind, SURFACE_PIN_LIST } from '../sim/surfacePins';
import type {
  GameResourceKey,
  ResearchMap,
  ResourceMap,
  SurfaceBridgeStyle,
  SurfacePinDensityCap,
  SurfacePinKind,
  SurfacePinSpecialization,
  SurfacePinSubVariant,
  SurfaceRoadCurveMode,
  SurfaceRoadElevationMode,
  SurfaceRoadKind,
  SurfaceUtilityKind,
  TerraformMode,
} from '../sim/types';
import { DistrictIcon, ResourceCostStrip, ResourceFlowStrip } from './ResourceIcons';
import { SimCityCustomizePopover } from './SimCityCustomizePopover';

export type TerrainEditTool =
  | SurfacePinKind
  | 'road_tool'
  | 'utility_tool'
  | 'terraform_tool'
  | 'edit_tool'
  | 'bulldoze_tool';
export type SimCityPaletteTab = 'zones' | 'buildings' | 'marine';

export const SIMCITY_ROAD_KINDS: ReadonlyArray<{
  id: SurfaceRoadKind;
  short: string;
  label: string;
  widthM: number;
}> = [
  { id: 'dirt', short: 'Dirt', label: 'Dirt Road', widthM: 7 },
  { id: 'narrow', short: 'Narrow', label: 'Narrow Road', widthM: 6.5 },
  { id: 'arterial', short: 'Road', label: 'Road', widthM: 11 },
  { id: 'highway', short: 'Hwy', label: 'Highway', widthM: 18 },
  { id: 'corridor', short: 'Tube', label: 'Pressurized Tube', widthM: 14 },
];

export const SIMCITY_ROAD_ELEVATIONS: ReadonlyArray<{
  id: SurfaceRoadElevationMode;
  label: string;
  title: string;
}> = [
  { id: 'ground', label: 'Ground', title: 'Follow terrain surface' },
  { id: 'bridge', label: 'Bridge', title: 'Elevated sloped bridge with piers & pylons' },
  { id: 'tunnel', label: 'Tunnel', title: 'Underground tunnel with 3D entry & exit portals' },
];

export const SIMCITY_BRIDGE_STYLES: ReadonlyArray<{
  id: SurfaceBridgeStyle;
  short: string;
  label: string;
  title: string;
}> = [
  { id: 'cable_stayed', short: 'Cable', label: 'Cable-Stayed', title: 'Tower pylons with fanned stay cables' },
  { id: 'arch', short: 'Arch', label: 'Steel Arch', title: 'Parabolic silver-blue tied-arch spans' },
  { id: 'viaduct', short: 'Viaduct', label: 'Concrete Viaduct', title: 'Sleek towerless hammerhead concrete viaduct' },
  { id: 'truss', short: 'Truss', label: 'Steel Truss', title: 'Heavy industrial oxide-red through-truss' },
];

export const SIMCITY_TERRAFORM_MODES: ReadonlyArray<{
  id: TerraformMode;
  label: string;
  title: string;
}> = [
  { id: 'raise', label: 'Raise', title: 'Raise terrain (+35 m per click/drag)' },
  { id: 'lower', label: 'Lower', title: 'Lower terrain (-35 m per click/drag)' },
  { id: 'level', label: 'Level', title: 'Right-click to sample elevation, left-click/drag to grade flat' },
];

const ZONE_ORDER: readonly SurfacePinKind[] = [
  'residential_brush',
  'industrial_brush',
  'agriculture_brush',
  'solar_brush',
  'mining_rig',
];

const BUILDING_ORDER: readonly SurfacePinKind[] = [
  'planetary_capital',
  'dome_core',
  'downtown_seed',
  'landing_pad',
  'spaceport',
  'fission_plant',
  'fusion_plant',
  'oxygen_plant',
  'trade_exchange',
  'university',
  'data_center',
  'alloy_foundry',
  'electronics_fab',
  'polymer_plant',
  'deep_mine',
];

const MARINE_ORDER: readonly SurfacePinKind[] = [
  'floating_residence',
  'floating_farm',
  'floating_factory',
  'oil_rig',
  'tidal_platform',
  'seaport',
];

export interface SimCityToolPaletteProps {
  activeTab: SimCityPaletteTab;
  activeTool: TerrainEditTool;
  brushMult: number;
  activeAreaKm2: number;
  bulldozeRadiusM: number;
  domeRadiusM: number;
  civicRadiusM: number;
  terraformRadiusM: number;
  terraformMode: TerraformMode;
  terraformLevelM: number | null;
  terraformCost: Partial<ResourceMap>;
  playerResources: ResourceMap;
  sitingSummary: string;
  isCoastalOrOcean: boolean;
  isHomeworld?: boolean;
  hasPlanetaryCapital: boolean;
  roadKind: SurfaceRoadKind;
  roadCurveMode: SurfaceRoadCurveMode;
  roadElevationMode: SurfaceRoadElevationMode;
  bridgeStyle: SurfaceBridgeStyle;
  utilityKind: SurfaceUtilityKind;
  utilityUnderground: boolean;
  requiresOxygenGrid: boolean;
  isIceTile: boolean;
  subVariant: SurfacePinSubVariant;
  densityCap: SurfacePinDensityCap;
  archTheme: number | null;
  specialization: SurfacePinSpecialization;
  customizeOpen: boolean;
  draftRoadPointCount: number;
  isOwner: boolean;
  unlockedTechs: readonly string[];
  activeToolLabel: string;
  selectedBuildingLabel?: string | null;
  onClearSelection?: () => void;
  domeHeightM?: number;
  domeColorHex?: string;
  empireColorHex?: string;
  onSetDomeHeightM?: (h: number) => void;
  onSetDomeColorHex?: (hex: string) => void;
  onSelectTab: (tab: SimCityPaletteTab) => void;
  onSelectTool: (tool: TerrainEditTool) => void;
  onSetBrushMult: (mult: number) => void;
  onSetTerraformMode: (mode: TerraformMode) => void;
  onSetRoadKind: (kind: SurfaceRoadKind) => void;
  onSetRoadCurveMode: (mode: SurfaceRoadCurveMode) => void;
  onSetRoadElevationMode: (mode: SurfaceRoadElevationMode) => void;
  onSetBridgeStyle: (style: SurfaceBridgeStyle) => void;
  onSetUtilityKind: (kind: SurfaceUtilityKind) => void;
  onSetUtilityUnderground: (ug: boolean) => void;
  onSetSubVariant: (v: SurfacePinSubVariant) => void;
  onSetDensityCap: (d: SurfacePinDensityCap) => void;
  onSetArchTheme: (id: number | null) => void;
  onSetSpecialization: (s: SurfacePinSpecialization) => void;
  onSetCustomizeOpen: (open: boolean) => void;
  onFinishRoad: () => void;
  onPlaceHere: () => void;
  onAutoExpand: () => void;
}

export function SimCityToolPalette({
  activeTab,
  activeTool,
  brushMult,
  activeAreaKm2,
  bulldozeRadiusM,
  domeRadiusM,
  civicRadiusM,
  terraformRadiusM,
  terraformMode,
  terraformLevelM,
  terraformCost,
  playerResources,
  sitingSummary,
  isCoastalOrOcean,
  isHomeworld = false,
  hasPlanetaryCapital,
  roadKind,
  roadCurveMode,
  roadElevationMode,
  bridgeStyle,
  utilityKind,
  utilityUnderground,
  requiresOxygenGrid,
  isIceTile,
  subVariant,
  densityCap,
  archTheme,
  specialization,
  customizeOpen,
  draftRoadPointCount,
  isOwner,
  unlockedTechs,
  activeToolLabel,
  selectedBuildingLabel,
  onClearSelection,
  domeHeightM,
  domeColorHex,
  empireColorHex,
  onSetDomeHeightM,
  onSetDomeColorHex,
  onSelectTab,
  onSelectTool,
  onSetBrushMult,
  onSetTerraformMode,
  onSetRoadKind,
  onSetRoadCurveMode,
  onSetRoadElevationMode,
  onSetBridgeStyle,
  onSetUtilityKind,
  onSetUtilityUnderground,
  onSetSubVariant,
  onSetDensityCap,
  onSetArchTheme,
  onSetSpecialization,
  onSetCustomizeOpen,
  onFinishRoad,
  onPlaceHere,
  onAutoExpand,
}: SimCityToolPaletteProps) {
  const [hoveredSpecId, setHoveredSpecId] = useState<SurfacePinKind | null>(null);
  const isRoadTool = activeTool === 'road_tool';
  const isUtilityTool = activeTool === 'utility_tool';
  const isBulldozeTool = activeTool === 'bulldoze_tool';
  const isTerraformTool = activeTool === 'terraform_tool';
  const isEditTool = activeTool === 'edit_tool';
  const isDomeTool = activeTool === 'dome_core';
  const isCivicTool = activeTool === 'downtown_seed';
  const isZoneTool =
    !isRoadTool && !isUtilityTool && !isBulldozeTool && !isTerraformTool && !isEditTool && isAreaMeasuredPinKind(activeTool);
  const openAirFarmLocked = requiresOxygenGrid || isIceTile;

  const specById = useMemo(
    () => Object.fromEntries(SURFACE_PIN_LIST.map((s) => [s.id, s])),
    []
  );

  const activeItems = (
    activeTab === 'zones' ? ZONE_ORDER : activeTab === 'marine' ? MARINE_ORDER : BUILDING_ORDER
  )
    .map((id) => specById[id])
    .filter(Boolean);

  const hoveredSpec = hoveredSpecId ? specById[hoveredSpecId] : null;
  const hoverTooltip = useMemo(() => {
    if (!hoveredSpec) return null;
    const mapped = mapPinKindToDistrict(hoveredSpec.id);
    const plantSpec = POWER_PLANT_BUILDING_SPECS[hoveredSpec.id];
    const reqTech = plantSpec?.requiresTech ?? (mapped ? DISTRICTS[mapped].requiresTech : undefined);
    const lockNote =
      reqTech && !unlockedTechs.includes(reqTech)
        ? `Requires ${reqTech}`
        : (hoveredSpec.id === 'seaport' || isFloatingWaterPinKind(hoveredSpec.id)) && !isCoastalOrOcean
          ? 'Requires coastal or ocean water'
          : hoveredSpec.id === 'planetary_capital' && hasPlanetaryCapital
            ? 'Limit: 1 per planet'
            : null;
    const estArea = isAreaMeasuredPinKind(hoveredSpec.id)
      ? Math.max(0.25, computePinAreaKm2(hoveredSpec.defaultRadiusRad, 637_100))
      : 1;
    const cost = computeSurfacePinCost(hoveredSpec.id, isAreaMeasuredPinKind(hoveredSpec.id) ? activeAreaKm2 : estArea);
    const inputs: Partial<ResourceMap> = {};
    const outputs: Partial<ResourceMap> = {};
    const research: Partial<ResearchMap> = {};
    const src = plantSpec ?? (mapped ? DISTRICTS[mapped] : null);
    if (src) {
      for (const [k, v] of Object.entries(src.inputs)) if (typeof v === 'number' && v > 0) inputs[k as GameResourceKey] = v;
      for (const [k, v] of Object.entries(src.outputs)) if (typeof v === 'number' && v > 0) outputs[k as GameResourceKey] = v;
      for (const [k, v] of Object.entries(src.research)) if (typeof v === 'number' && v > 0) research[k as keyof ResearchMap] = v;
    } else if (hoveredSpec.id === 'residential_brush') {
      outputs.population = 0.4;
      outputs.money = 1.4;
    } else if (hoveredSpec.id === 'industrial_brush') {
      inputs.metals = 2;
      inputs.energy = 1.5;
      outputs.alloys = 2.2;
      outputs.polymers = 1.8;
      outputs.money = 3;
    } else if (hoveredSpec.id === 'downtown_seed') {
      inputs.energy = 2;
      inputs.food = 1.5;
      outputs.population = 1.0;
      outputs.money = 6.0;
    } else if (hoveredSpec.id === 'dome_core') {
      inputs.energy = 2;
      inputs.oxygen = 1;
      outputs.population = 0.8;
      outputs.money = 3.2;
    }
    applySpecializationModifiers(
      hoveredSpec.id,
      activeTool === hoveredSpec.id ? subVariant : undefined,
      activeTool === hoveredSpec.id ? specialization : undefined,
      inputs,
      outputs,
      research
    );
    return { spec: hoveredSpec, lockNote, cost, inputs, outputs, research };
  }, [hoveredSpec, unlockedTechs, isCoastalOrOcean, hasPlanetaryCapital, activeAreaKm2, activeTool, subVariant, specialization]);

  return (
    <div
      data-terrain-hud
      className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[55] flex flex-col items-center gap-1.5 w-max max-w-[calc(100vw-24px)]"
    >
      {/* Palette Hover Tooltip Card */}
      {hoverTooltip && !customizeOpen && (
        <div className="pointer-events-none fixed bottom-[88px] left-1/2 -translate-x-1/2 z-[61] w-[290px] zk-glass rounded-md border border-rim bg-[rgb(6_10_18/0.94)] backdrop-blur-md shadow-zk-2 px-2.5 py-2 flex flex-col gap-1 font-mono text-[9px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-semibold text-ink">{hoverTooltip.spec.label}</span>
            <span className="text-[7.5px] uppercase text-ink-3">
              {hoverTooltip.spec.category === 'brush' ? 'Zone Brush' : '3D Hub'}
            </span>
          </div>
          {hoverTooltip.lockNote && (
            <div className="text-[8.5px] text-warn flex items-center gap-1">
              <Lock className="size-2.5 shrink-0" />
              {hoverTooltip.lockNote}
            </div>
          )}
          <ResourceCostStrip cost={hoverTooltip.cost} resources={playerResources} iconSize={9.5} />
          <ResourceFlowStrip
            inputs={hoverTooltip.inputs}
            outputs={hoverTooltip.outputs}
            research={hoverTooltip.research}
            iconSize={9.5}
          />
          <div className="text-[8px] text-ink-3 border-t border-line/70 pt-0.5">{sitingSummary}</div>
        </div>
      )}

      {/* Customization Dropdown Popup */}
      {customizeOpen && (
        <SimCityCustomizePopover
          activeTool={activeTool}
          brushMult={brushMult}
          subVariant={subVariant}
          densityCap={densityCap}
          archTheme={archTheme}
          specialization={specialization}
          roadKind={roadKind}
          roadCurveMode={roadCurveMode}
          roadElevationMode={roadElevationMode}
          bridgeStyle={bridgeStyle}
          terraformMode={terraformMode}
          utilityKind={utilityKind}
          utilityUnderground={utilityUnderground}
          openAirFarmLocked={openAirFarmLocked}
          unlockedTechs={unlockedTechs}
          domeHeightM={domeHeightM}
          domeColorHex={domeColorHex}
          empireColorHex={empireColorHex}
          onSetDomeHeightM={onSetDomeHeightM}
          onSetDomeColorHex={onSetDomeColorHex}
          onSelectTool={onSelectTool}
          onSetBrushMult={onSetBrushMult}
          onSetSubVariant={onSetSubVariant}
          onSetDensityCap={onSetDensityCap}
          onSetArchTheme={onSetArchTheme}
          onSetSpecialization={onSetSpecialization}
          onSetRoadKind={onSetRoadKind}
          onSetRoadCurveMode={onSetRoadCurveMode}
          onSetRoadElevationMode={onSetRoadElevationMode}
          onSetBridgeStyle={onSetBridgeStyle}
          onSetTerraformMode={onSetTerraformMode}
          onSetUtilityKind={onSetUtilityKind}
          onSetUtilityUnderground={onSetUtilityUnderground}
          onClose={() => onSetCustomizeOpen(false)}
        />
      )}

      {/* Top compact mode tabs */}
      <div className="zk-glass inline-flex items-center gap-1 px-1.5 py-1 rounded-full border border-rim bg-[rgb(6_10_18/0.92)] backdrop-blur-md shadow-zk-2 font-mono text-[9.5px]">
        <button
          type="button"
          onClick={() => {
            onSelectTab('zones');
            if (isRoadTool || isUtilityTool || isBulldozeTool || isTerraformTool || isEditTool || !isAreaMeasuredPinKind(activeTool)) {
              onSelectTool('residential_brush');
            }
          }}
          className={cx(
            'inline-flex items-center gap-1 h-6 px-2.5 rounded-full border cursor-pointer transition-colors',
            !isRoadTool && !isUtilityTool && !isBulldozeTool && !isTerraformTool && !isEditTool && activeTab === 'zones'
              ? 'border-accent/70 bg-accent/20 text-accent'
              : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink'
          )}
        >
          <Paintbrush className="size-3" />
          Zones (km²)
        </button>
        <button
          type="button"
          onClick={() => {
            onSelectTab('buildings');
            if (
              isRoadTool ||
              isUtilityTool ||
              isBulldozeTool ||
              isTerraformTool ||
              isEditTool ||
              isAreaMeasuredPinKind(activeTool) ||
              isFloatingWaterPinKind(activeTool) ||
              activeTool === 'seaport'
            ) {
              onSelectTool('university');
            }
          }}
          className={cx(
            'inline-flex items-center gap-1 h-6 px-2.5 rounded-full border cursor-pointer transition-colors',
            !isRoadTool && !isUtilityTool && !isBulldozeTool && !isTerraformTool && !isEditTool && activeTab === 'buildings'
              ? 'border-accent/70 bg-accent/20 text-accent'
              : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink'
          )}
        >
          <Building2 className="size-3" />
          Buildings
        </button>
        <button
          type="button"
          title="Floating marine buildings & deepwater seaports (coastal or ocean tiles)"
          onClick={() => {
            onSelectTab('marine');
            if (!isCoastalOrOcean) return;
            if (
              isRoadTool ||
              isUtilityTool ||
              isBulldozeTool ||
              isTerraformTool ||
              isEditTool ||
              (!isFloatingWaterPinKind(activeTool) && activeTool !== 'seaport')
            ) {
              onSelectTool('floating_residence');
            }
          }}
          className={cx(
            'inline-flex items-center gap-1 h-6 px-2.5 rounded-full border cursor-pointer transition-colors',
            !isRoadTool && !isUtilityTool && !isBulldozeTool && !isTerraformTool && !isEditTool && activeTab === 'marine'
              ? 'border-cyan-400/70 bg-cyan-400/20 text-cyan-300'
              : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink'
          )}
        >
          <Waves className="size-3 text-cyan-400" />
          Marine
        </button>
        <div className="w-px h-4 bg-line mx-0.5" />
        <button
          type="button"
          onClick={() => onSelectTool('road_tool')}
          className={cx(
            'inline-flex items-center gap-1 h-6 px-2 rounded-full border cursor-pointer transition-colors',
            isRoadTool
              ? 'border-amber-400/70 bg-amber-400/20 text-amber-300'
              : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink'
          )}
        >
          <Route className="size-3 text-amber-400" />
          Roads
        </button>
        <button
          type="button"
          title="Power transmission lines & pressurized O₂ pipelines"
          onClick={() => onSelectTool('utility_tool')}
          className={cx(
            'inline-flex items-center gap-1 h-6 px-2 rounded-full border cursor-pointer transition-colors',
            isUtilityTool
              ? 'border-yellow-400/70 bg-yellow-400/20 text-yellow-300'
              : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink'
          )}
        >
          <Zap className="size-3 text-yellow-400" />
          Grid
        </button>
        <button
          type="button"
          title="Manual Terraform / Flatten Brush — spends Energy & Money to level hills or craters"
          onClick={() => onSelectTool('terraform_tool')}
          className={cx(
            'inline-flex items-center gap-1 h-6 px-2 rounded-full border cursor-pointer transition-colors',
            isTerraformTool
              ? 'border-orange-400/70 bg-orange-400/20 text-orange-300'
              : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink'
          )}
        >
          <Mountain className="size-3 text-orange-400" />
          Terraform
        </button>
        <button
          type="button"
          title="Edit Mode (E) — click any existing building or zone to rename, resize, restyle & specialize"
          onClick={() => onSelectTool('edit_tool')}
          className={cx(
            'inline-flex items-center gap-1 h-6 px-2 rounded-full border cursor-pointer transition-colors',
            isEditTool
              ? 'border-signal/70 bg-signal/20 text-signal'
              : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink'
          )}
        >
          <MousePointerClick className="size-3 text-signal" />
          Edit
        </button>
        <button
          type="button"
          title="Bulldoze / Erase (X) — 100% resource refund"
          onClick={() => onSelectTool('bulldoze_tool')}
          className={cx(
            'inline-flex items-center gap-1 h-6 px-2 rounded-full border cursor-pointer transition-colors',
            isBulldozeTool
              ? 'border-danger/70 bg-danger/20 text-danger'
              : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink'
          )}
        >
          <Eraser className="size-3" />
          Bulldoze
        </button>
        <div className="w-px h-4 bg-line mx-0.5" />
        <button
          type="button"
          title="Customize active tool (Sub-Variants, Architecture, Density & Specialization)"
          onClick={() => onSetCustomizeOpen(!customizeOpen)}
          className={cx(
            'inline-flex items-center gap-1 h-6 px-2 rounded-full border cursor-pointer transition-colors',
            customizeOpen
              ? 'border-signal/70 bg-signal/20 text-signal'
              : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink'
          )}
        >
          <SlidersHorizontal className="size-3" />
          Customize
        </button>
        {isHomeworld && (
          <span
            data-earth-simcity-cap-badge
            title={EARTH_CAP_REASON}
            className="ml-1 px-2 py-0.5 rounded-full border border-amber-400/45 bg-amber-500/12 text-amber-300 font-mono text-[8px] uppercase tracking-[0.04em] whitespace-nowrap"
          >
            Earth Cap: Space Infra Only
          </span>
        )}
      </div>

      {/* Bottom contextual item bar */}
      <div className="zk-glass flex items-center gap-0.5 px-1.5 py-1 rounded-lg border border-rim bg-[rgb(6_10_18/0.92)] backdrop-blur-md shadow-zk-2 max-w-full overflow-x-auto">
        {!isRoadTool &&
          !isUtilityTool &&
          !isBulldozeTool &&
          !isTerraformTool &&
          !isEditTool &&
          activeItems.map((spec) => {
            const mapped = mapPinKindToDistrict(spec.id);
            const reqTech =
              POWER_PLANT_BUILDING_SPECS[spec.id]?.requiresTech ??
              (mapped ? DISTRICTS[mapped].requiresTech : undefined);
            const techLocked = Boolean(reqTech && !unlockedTechs.includes(reqTech));
            const coastLocked =
              (spec.id === 'seaport' || isFloatingWaterPinKind(spec.id)) && !isCoastalOrOcean;
            const capitalLocked = spec.id === 'planetary_capital' && hasPlanetaryCapital;
            const earthCapLocked = isHomeworld && !isEarthSpaceInfraPin(spec.id);
            const locked = techLocked || coastLocked || capitalLocked || earthCapLocked;
            const isActive = activeTool === spec.id;
            return (
              <button
                key={spec.id}
                type="button"
                disabled={locked}
                title={earthCapLocked ? EARTH_CAP_REASON : undefined}
                onMouseEnter={() => setHoveredSpecId(spec.id)}
                onMouseLeave={() => setHoveredSpecId((prev) => (prev === spec.id ? null : prev))}
                onClick={() => {
                  if (isActive) onSetCustomizeOpen(!customizeOpen);
                  else onSelectTool(spec.id);
                }}
                className={cx(
                  'inline-flex items-center gap-0.5 h-7 px-1 rounded-xs border font-mono text-[8.5px] transition-colors shrink-0',
                  locked
                    ? 'border-transparent text-ink-3/50 opacity-60 cursor-not-allowed'
                    : isActive
                      ? 'border-accent/70 bg-accent/20 text-accent cursor-pointer'
                      : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink cursor-pointer'
                )}
              >
                {locked ? (
                  <Lock className="size-2.5 text-ink-3 shrink-0" />
                ) : spec.id === 'fission_plant' ? (
                  <Radiation style={{ color: spec.accentHex }} className="size-2.5 shrink-0" />
                ) : spec.id === 'fusion_plant' ? (
                  <Atom style={{ color: spec.accentHex }} className="size-2.5 shrink-0" />
                ) : spec.id === 'oxygen_plant' ? (
                  <Wind style={{ color: spec.accentHex }} className="size-2.5 shrink-0" />
                ) : spec.id === 'floating_residence' ? (
                  <Home style={{ color: spec.accentHex }} className="size-2.5 shrink-0" />
                ) : spec.id === 'floating_farm' ? (
                  <Sprout style={{ color: spec.accentHex }} className="size-2.5 shrink-0" />
                ) : spec.id === 'floating_factory' ? (
                  <Factory style={{ color: spec.accentHex }} className="size-2.5 shrink-0" />
                ) : spec.id === 'oil_rig' ? (
                  <Flame style={{ color: spec.accentHex }} className="size-2.5 shrink-0" />
                ) : spec.id === 'tidal_platform' ? (
                  <Zap style={{ color: spec.accentHex }} className="size-2.5 shrink-0" />
                ) : mapped ? (
                  <span style={{ color: spec.accentHex }} className="inline-flex shrink-0">
                    <DistrictIcon district={mapped} size={10.5} />
                  </span>
                ) : (
                  <span
                    className="size-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: spec.accentHex }}
                  />
                )}
                {spec.shortLabel}
              </button>
            );
          })}

        {(isZoneTool || isBulldozeTool || isTerraformTool || isDomeTool || isCivicTool) && (
          <>
            {(isZoneTool || isDomeTool || isCivicTool) && <div className="w-px h-5 bg-line mx-0.5" />}
            <label
              className="inline-flex items-center gap-1.5 px-1.5 font-mono text-[9px] text-ink-2 shrink-0"
              title="Brush / radius size (Shift + Scroll)"
            >
              <span className="text-ink-3 uppercase">
                {isDomeTool && subVariant === 'crater_dome' ? 'Roof h' : 'Size'}
              </span>
              <input
                type="range"
                min={isDomeTool && subVariant === 'crater_dome' ? 40 : 0.35}
                max={isDomeTool && subVariant === 'crater_dome' ? 420 : 2.5}
                step={isDomeTool && subVariant === 'crater_dome' ? 5 : 0.05}
                value={isDomeTool && subVariant === 'crater_dome' ? Math.round(domeHeightM ?? 110) : brushMult}
                aria-label={isDomeTool && subVariant === 'crater_dome' ? 'Crater dome roof height' : 'Brush size'}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (isDomeTool && subVariant === 'crater_dome' && onSetDomeHeightM) {
                    onSetDomeHeightM(v);
                  } else {
                    onSetBrushMult(v);
                  }
                }}
                className="w-20 h-1 accent-sky-400 cursor-pointer"
              />
              <span className="zk-num text-signal w-11 text-right">
                {isBulldozeTool
                  ? `${bulldozeRadiusM}m`
                  : isTerraformTool
                    ? `${terraformRadiusM}m`
                    : isDomeTool
                      ? subVariant === 'crater_dome'
                        ? `${Math.round(domeHeightM ?? 110)}m`
                        : `${domeRadiusM}m`
                      : isCivicTool
                        ? `${civicRadiusM}m`
                        : `${activeAreaKm2.toFixed(1)}km²`}
              </span>
            </label>
          </>
        )}

        {isTerraformTool && (
          <div className="inline-flex items-center gap-1.5 px-1 font-mono text-[9px] whitespace-nowrap shrink-0">
            <div className="inline-flex items-center gap-0.5 shrink-0">
              {SIMCITY_TERRAFORM_MODES.map((tm) => (
                <button
                  key={tm.id}
                  type="button"
                  title={tm.title}
                  onClick={() => onSetTerraformMode(tm.id)}
                  className={cx(
                    'h-7 px-2 rounded-xs border font-mono text-[9.5px] cursor-pointer',
                    terraformMode === tm.id
                      ? tm.id === 'raise'
                        ? 'border-ok/70 bg-ok/20 text-ok'
                        : tm.id === 'lower'
                          ? 'border-cyan-400/70 bg-cyan-400/20 text-cyan-300'
                          : 'border-orange-400/70 bg-orange-400/20 text-orange-300'
                      : 'border-line text-ink-3 hover:text-ink'
                  )}
                >
                  {tm.label}
                </button>
              ))}
            </div>
            {terraformMode === 'level' && (
              <span className="px-1.5 py-0.5 rounded-xs border border-orange-400/35 bg-orange-400/10 text-orange-300 text-[8.5px]">
                {terraformLevelM !== null
                  ? `Target ${terraformLevelM >= 0 ? '+' : ''}${Math.round(terraformLevelM)} m`
                  : 'R-click: pick level'}
              </span>
            )}
            <ResourceCostStrip cost={terraformCost} resources={playerResources} iconSize={9.5} />
          </div>
        )}

        {isRoadTool && (
          <>
            {SIMCITY_ROAD_KINDS.map((rk) => (
              <button
                key={rk.id}
                type="button"
                onClick={() => onSetRoadKind(rk.id)}
                className={cx(
                  'h-7 px-2 rounded-xs border font-mono text-[9.5px] cursor-pointer shrink-0',
                  roadKind === rk.id
                    ? 'border-amber-400/65 bg-amber-400/20 text-amber-300'
                    : 'border-line text-ink-3 hover:text-ink'
                )}
              >
                {rk.label}
              </button>
            ))}
            <div className="w-px h-5 bg-line mx-0.5" />
            <div className="inline-flex items-center gap-0.5 shrink-0">
              {SIMCITY_ROAD_ELEVATIONS.map((em) => (
                <button
                  key={em.id}
                  type="button"
                  title={em.title}
                  onClick={() => onSetRoadElevationMode(em.id)}
                  className={cx(
                    'h-7 px-2 rounded-xs border font-mono text-[9.5px] cursor-pointer',
                    roadElevationMode === em.id
                      ? em.id === 'tunnel'
                        ? 'border-cyan-400/70 bg-cyan-400/20 text-cyan-300'
                        : em.id === 'bridge'
                          ? 'border-orange-400/70 bg-orange-400/20 text-orange-300'
                          : 'border-accent/65 bg-accent/20 text-accent'
                      : 'border-line text-ink-3 hover:text-ink'
                  )}
                >
                  {em.label}
                </button>
              ))}
            </div>
            {roadElevationMode === 'bridge' && (
              <>
                <div className="w-px h-5 bg-line mx-0.5" />
                <div className="inline-flex items-center gap-0.5 shrink-0">
                  {SIMCITY_BRIDGE_STYLES.map((bs) => (
                    <button
                      key={bs.id}
                      type="button"
                      title={bs.title}
                      onClick={() => onSetBridgeStyle(bs.id)}
                      className={cx(
                        'h-7 px-1.5 rounded-xs border font-mono text-[9px] cursor-pointer',
                        bridgeStyle === bs.id
                          ? 'border-orange-400/70 bg-orange-400/20 text-orange-300'
                          : 'border-line text-ink-3 hover:text-ink'
                      )}
                    >
                      {bs.short}
                    </button>
                  ))}
                </div>
              </>
            )}
            <div className="w-px h-5 bg-line mx-0.5" />
            <div className="inline-flex items-center gap-0.5 shrink-0">
              {(['straight', 'curved'] as const).map((cm) => (
                <button
                  key={cm}
                  type="button"
                  title={
                    cm === 'curved'
                      ? 'Auto-curves smoothly through waypoints'
                      : 'Straight segments between waypoints'
                  }
                  onClick={() => onSetRoadCurveMode(cm)}
                  className={cx(
                    'h-7 px-2 rounded-xs border font-mono text-[9.5px] capitalize cursor-pointer',
                    roadCurveMode === cm
                      ? 'border-signal/65 bg-signal/20 text-signal'
                      : 'border-line text-ink-3 hover:text-ink'
                  )}
                >
                  {cm}
                </button>
              ))}
            </div>
            {draftRoadPointCount >= 2 && (
              <Button size="xs" variant="accent" onClick={onFinishRoad}>
                Finish Road
              </Button>
            )}
          </>
        )}

        {isUtilityTool && (
          <div className="inline-flex items-center gap-1.5 px-1 font-mono text-[9.5px] shrink-0">
            <button
              type="button"
              onClick={() => onSetUtilityKind('power_line')}
              className={cx(
                'inline-flex items-center gap-1 h-7 px-2 rounded-xs border cursor-pointer',
                utilityKind === 'power_line'
                  ? 'border-amber-400/70 bg-amber-400/20 text-amber-300'
                  : 'border-line text-ink-3 hover:text-ink'
              )}
            >
              <Zap className="size-3" />
              Power Line
            </button>
            <button
              type="button"
              onClick={() => onSetUtilityKind('oxygen_pipe')}
              title={
                requiresOxygenGrid
                  ? 'Required on unbreathable/frozen tiles for life support & 100% output'
                  : 'Optional on breathable open-air worlds'
              }
              className={cx(
                'inline-flex items-center gap-1 h-7 px-2 rounded-xs border cursor-pointer',
                utilityKind === 'oxygen_pipe'
                  ? 'border-cyan-400/70 bg-cyan-400/20 text-cyan-300'
                  : 'border-line text-ink-3 hover:text-ink'
              )}
            >
              <Wind className="size-3" />
              O₂ Pipeline
              {!requiresOxygenGrid && (
                <span className="text-[7.5px] px-1 rounded-xs bg-ok/15 text-ok border border-ok/35 ml-0.5">
                  Breathable · Not needed
                </span>
              )}
            </button>
            <div className="w-px h-5 bg-line mx-0.5" />
            <div className="inline-flex items-center gap-0.5 shrink-0">
              {([false, true] as const).map((ug) => (
                <button
                  key={ug ? 'ug' : 'surf'}
                  type="button"
                  title={
                    ug
                      ? 'Bury line underground — no surface pylons/pipes (+45% cost)'
                      : 'Surface corridor with visible pylons/pipes'
                  }
                  onClick={() => onSetUtilityUnderground(ug)}
                  className={cx(
                    'h-7 px-2 rounded-xs border font-mono text-[9.5px] cursor-pointer',
                    utilityUnderground === ug
                      ? ug
                        ? 'border-signal/65 bg-signal/20 text-signal'
                        : 'border-accent/65 bg-accent/20 text-accent'
                      : 'border-line text-ink-3 hover:text-ink'
                  )}
                >
                  {ug ? 'Underground' : 'Surface'}
                </button>
              ))}
            </div>
            {draftRoadPointCount >= 2 && (
              <Button size="xs" variant="accent" onClick={onFinishRoad}>
                Finish Line
              </Button>
            )}
          </div>
        )}

        {isEditTool && (
          <div className="inline-flex items-center gap-2 px-1.5 font-mono text-[9.5px] whitespace-nowrap">
            {selectedBuildingLabel ? (
              <>
                <span className="text-signal font-semibold">Editing: {selectedBuildingLabel}</span>
                <span className="text-ink-3 text-[8.5px]">
                  Adjust name, size, theme, density &amp; specialization in the inspector on the right
                </span>
                {onClearSelection && (
                  <button
                    type="button"
                    onClick={onClearSelection}
                    className="h-6 px-2 rounded-xs border border-line bg-fill-1 hover:bg-fill-2 text-ink-2 hover:text-ink text-[8.5px] cursor-pointer"
                  >
                    Deselect
                  </button>
                )}
              </>
            ) : (
              <span className="text-ink-2">
                Edit Mode (E) · Click any existing building, dome, zone, or sidebar entry to customize
              </span>
            )}
          </div>
        )}

        {isBulldozeTool && (
          <span className="px-1.5 font-mono text-[9.5px] text-danger/90 whitespace-nowrap">
            Drag to erase zones, hubs, roads &amp; pads (100% refund)
          </span>
        )}

        {isOwner && !isRoadTool && !isUtilityTool && !isBulldozeTool && !isTerraformTool && !isEditTool && (
          <>
            <div className="w-px h-5 bg-line mx-0.5" />
            <Button
              size="xs"
              variant="accent"
              icon={<Crosshair className="size-3" />}
              title={`Build ${activeToolLabel} at camera center`}
              onClick={onPlaceHere}
            >
              Place Here
            </Button>
            <Button
              size="xs"
              variant="secondary"
              icon={<Sparkles className="size-3" />}
              onClick={onAutoExpand}
            >
              Auto-Expand
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
