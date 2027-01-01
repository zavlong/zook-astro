/**
 * Zook Astro: Early Space Age — SimCity Tool Customization Dropdown Popup
 *
 * Modular floating popover above the bottom palette offering:
 *   - Functional Sub-Variants (Energy: Solar / Fission / Fusion; Agriculture:
 *     Open-Air / Hydroponic; Dome: Surface / Crater Dome; Roads: Road / Hwy /
 *     Bridge / Tube + Straight / Curved spline mode)
 *   - Visual Architecture & Density (Low / Mid / High-Rise cap + 5 architectural themes)
 *   - Quick Brush Size presets (S / M / L) for zone, terraform & bulldoze brushes
 *   - Resource / Output Specialization (University field, Foundry metals vs silicates,
 *     Spaceport fuel vs throughput, Agriculture food vs oxygen)
 */

import { X } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import {
  DOME_COLOR_PRESETS,
  MAX_DOME_HEIGHT_M,
  MIN_DOME_HEIGHT_M,
} from '../sim/domeMechanics';
import { isAreaMeasuredPinKind } from '../sim/simCityEngine';
import type {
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
import {
  SIMCITY_BRIDGE_STYLES,
  SIMCITY_ROAD_ELEVATIONS,
  SIMCITY_ROAD_KINDS,
  SIMCITY_TERRAFORM_MODES,
  type TerrainEditTool,
} from './SimCityToolPalette';

export const ARCH_THEMES: ReadonlyArray<{ id: number; label: string }> = [
  { id: 5, label: 'Metro' },
  { id: 6, label: 'Brutalist' },
  { id: 7, label: 'Arcology' },
  { id: 8, label: 'Neo-Class' },
  { id: 1, label: 'Cyber' },
];

export const DENSITY_CAPS: ReadonlyArray<{ id: SurfacePinDensityCap; label: string; techScale: number }> = [
  { id: 'low', label: 'Low-Rise', techScale: 0.25 },
  { id: 'mid', label: 'Mid-Rise', techScale: 0.65 },
  { id: 'high', label: 'High-Rise', techScale: 1.0 },
];

const QUICK_BRUSHES: ReadonlyArray<{ label: string; mult: number }> = [
  { label: 'S', mult: 0.6 },
  { label: 'M', mult: 1.0 },
  { label: 'L', mult: 1.65 },
];

export interface SimCityCustomizePopoverProps {
  activeTool: TerrainEditTool;
  brushMult: number;
  subVariant: SurfacePinSubVariant;
  densityCap: SurfacePinDensityCap;
  archTheme: number | null;
  specialization: SurfacePinSpecialization;
  roadKind: SurfaceRoadKind;
  roadCurveMode: SurfaceRoadCurveMode;
  roadElevationMode: SurfaceRoadElevationMode;
  bridgeStyle: SurfaceBridgeStyle;
  terraformMode: TerraformMode;
  utilityKind: SurfaceUtilityKind;
  utilityUnderground: boolean;
  openAirFarmLocked?: boolean;
  unlockedTechs: readonly string[];
  domeHeightM?: number;
  domeColorHex?: string;
  empireColorHex?: string;
  onSetDomeHeightM?: (h: number) => void;
  onSetDomeColorHex?: (hex: string) => void;
  onSelectTool: (tool: TerrainEditTool) => void;
  onSetBrushMult: (mult: number) => void;
  onSetSubVariant: (v: SurfacePinSubVariant) => void;
  onSetDensityCap: (d: SurfacePinDensityCap) => void;
  onSetArchTheme: (id: number | null) => void;
  onSetSpecialization: (s: SurfacePinSpecialization) => void;
  onSetRoadKind: (k: SurfaceRoadKind) => void;
  onSetRoadCurveMode: (m: SurfaceRoadCurveMode) => void;
  onSetRoadElevationMode: (m: SurfaceRoadElevationMode) => void;
  onSetBridgeStyle: (s: SurfaceBridgeStyle) => void;
  onSetTerraformMode: (m: TerraformMode) => void;
  onSetUtilityKind: (k: SurfaceUtilityKind) => void;
  onSetUtilityUnderground: (ug: boolean) => void;
  onClose: () => void;
}

export function SimCityCustomizePopover({
  activeTool,
  brushMult,
  subVariant,
  densityCap,
  archTheme,
  specialization,
  roadKind,
  roadCurveMode,
  roadElevationMode,
  bridgeStyle,
  terraformMode,
  utilityKind,
  utilityUnderground,
  openAirFarmLocked = false,
  unlockedTechs,
  domeHeightM = 165,
  domeColorHex = '#38bdf8',
  empireColorHex,
  onSetDomeHeightM,
  onSetDomeColorHex,
  onSelectTool,
  onSetBrushMult,
  onSetSubVariant,
  onSetDensityCap,
  onSetArchTheme,
  onSetSpecialization,
  onSetRoadKind,
  onSetRoadCurveMode,
  onSetRoadElevationMode,
  onSetBridgeStyle,
  onSetTerraformMode,
  onSetUtilityKind,
  onSetUtilityUnderground,
  onClose,
}: SimCityCustomizePopoverProps) {
  const isRoad = activeTool === 'road_tool';
  const isUtility = activeTool === 'utility_tool';
  const isBulldoze = activeTool === 'bulldoze_tool';
  const isTerraform = activeTool === 'terraform_tool';
  const isEdit = activeTool === 'edit_tool';
  const isZone = !isRoad && !isUtility && !isBulldoze && !isTerraform && !isEdit && isAreaMeasuredPinKind(activeTool);
  const isEnergy =
    activeTool === 'solar_brush' || activeTool === 'fission_plant' || activeTool === 'fusion_plant';
  const hasFusion = unlockedTechs.includes('fusion_torch_drives');
  const isAgri = activeTool === 'agriculture_brush';
  const isDome = activeTool === 'dome_core';
  const isCivic = activeTool === 'downtown_seed';
  const isUni = activeTool === 'university';
  const isFoundry = activeTool === 'alloy_foundry' || activeTool === 'industrial_brush';
  const isSpaceport = activeTool === 'spaceport';
  const isOxygenPlant = activeTool === 'oxygen_plant';
  const supportsArch =
    activeTool === 'downtown_seed' ||
    activeTool === 'dome_core' ||
    activeTool === 'residential_brush' ||
    activeTool === 'industrial_brush' ||
    activeTool === 'planetary_capital';

  const chip = (active: boolean, disabled = false) =>
    cx(
      'h-6 px-2 rounded-xs border font-mono text-[9px] transition-colors shrink-0',
      disabled
        ? 'border-line/50 text-ink-3/45 opacity-55 cursor-not-allowed'
        : active
          ? 'border-accent/70 bg-accent/20 text-accent cursor-pointer'
          : 'border-line bg-fill-1 text-ink-2 hover:bg-fill-2 hover:text-ink cursor-pointer'
    );

  const sectionTitle = 'font-mono text-[8px] uppercase tracking-wider text-ink-3';

  return (
    <div
      data-terrain-hud
      data-simcity-customize
      className="fixed bottom-[88px] left-1/2 -translate-x-1/2 z-[62] w-[340px] max-w-[calc(100vw-24px)] zk-glass rounded-md border border-rim bg-[rgb(6_10_18/0.95)] backdrop-blur-md shadow-zk-2 p-2.5 flex flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-2 pb-1 border-b border-line">
        <span className="font-mono text-[9.5px] font-semibold uppercase tracking-wider text-accent">
          Customize Tool
        </span>
        <button
          type="button"
          aria-label="Close customize menu"
          onClick={onClose}
          className="p-0.5 rounded-xs text-ink-3 hover:text-ink hover:bg-fill-2 cursor-pointer"
        >
          <X className="size-3.5" />
        </button>
      </div>

      {/* Functional Sub-Variants */}
      {isEnergy && (
        <div className="flex flex-col gap-1">
          <span className={sectionTitle}>Power Source Variant</span>
          <div className="flex flex-wrap gap-1">
            {([
              ['solar_brush', 'Solar Brush', false],
              ['fission_plant', 'Fission Hub', false],
              ['fusion_plant', 'Fusion Hub', !hasFusion],
            ] as ReadonlyArray<[SurfacePinKind, string, boolean]>).map(([id, label, dis]) => (
              <button
                key={id}
                type="button"
                disabled={dis}
                title={dis ? 'Requires Fusion Torch Drives tech' : undefined}
                onClick={() => onSelectTool(id)}
                className={chip(activeTool === id, dis)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {isAgri && (
        <div className="flex flex-col gap-1">
          <span className={sectionTitle}>Cultivation Variant</span>
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              disabled={openAirFarmLocked}
              title={
                openAirFarmLocked
                  ? 'Locked: unbreathable/frozen climate — use Hydroponic Greenhouses'
                  : undefined
              }
              onClick={() => onSetSubVariant('open_air')}
              className={chip(subVariant !== 'hydroponic' && !openAirFarmLocked, openAirFarmLocked)}
            >
              Open-Air Fields{openAirFarmLocked ? ' (Locked)' : ''}
            </button>
            <button
              type="button"
              onClick={() => onSetSubVariant('hydroponic')}
              className={chip(subVariant === 'hydroponic')}
            >
              Hydroponic Greenhouses
            </button>
          </div>
        </div>
      )}

      {isDome && (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-col gap-1">
            <span className={sectionTitle}>Dome Variant</span>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => onSetSubVariant('surface_dome')}
                className={chip(subVariant !== 'crater_dome')}
              >
                Surface Dome
              </button>
              <button
                type="button"
                onClick={() => onSetSubVariant('crater_dome')}
                className={chip(subVariant === 'crater_dome')}
                title="Locks radius to crater rim & adds flat-top roof clearance slider (-15% upkeep)"
              >
                Crater Dome (Flat-Top)
              </button>
            </div>
          </div>
          {onSetDomeHeightM && (
            <label className="flex flex-col gap-0.5">
              <div className="flex items-center justify-between">
                <span className={sectionTitle}>
                  {subVariant === 'crater_dome' ? 'Roof Height / Clearance (h)' : 'Dome Height (h)'}
                </span>
                <span className="font-mono text-[8.5px] text-signal zk-num">{Math.round(domeHeightM)} m</span>
              </div>
              <input
                type="range"
                min={MIN_DOME_HEIGHT_M}
                max={MAX_DOME_HEIGHT_M}
                step={5}
                value={Math.round(domeHeightM)}
                aria-label="Dome height"
                onChange={(e) => onSetDomeHeightM(Number(e.target.value))}
                className="w-full h-1 accent-sky-400 cursor-pointer"
              />
            </label>
          )}
          {onSetDomeColorHex && (
            <div className="flex flex-col gap-1">
              <span className={sectionTitle}>Glass / Strut Tint</span>
              <div className="flex items-center gap-1 flex-wrap">
                {DOME_COLOR_PRESETS.map((p) => (
                  <button
                    key={p.hex}
                    type="button"
                    title={p.label}
                    onClick={() => onSetDomeColorHex(p.hex)}
                    style={{ backgroundColor: p.hex }}
                    className={cx(
                      'size-5 rounded-full border cursor-pointer transition-transform',
                      domeColorHex.toLowerCase() === p.hex.toLowerCase()
                        ? 'border-white scale-110 ring-1 ring-white/80'
                        : 'border-white/25 hover:scale-110'
                    )}
                  />
                ))}
                {empireColorHex && (
                  <button
                    type="button"
                    onClick={() => onSetDomeColorHex(empireColorHex)}
                    className={chip(domeColorHex.toLowerCase() === empireColorHex.toLowerCase())}
                  >
                    Empire
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {isRoad && (
        <>
          <div className="flex flex-col gap-1">
            <span className={sectionTitle}>Road Type</span>
            <div className="flex flex-wrap gap-1">
              {SIMCITY_ROAD_KINDS.map((rk) => (
                <button
                  key={rk.id}
                  type="button"
                  onClick={() => onSetRoadKind(rk.id)}
                  className={chip(roadKind === rk.id)}
                >
                  {rk.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <span className={sectionTitle}>Structure / Elevation</span>
            <div className="flex flex-wrap gap-1">
              {SIMCITY_ROAD_ELEVATIONS.map((em) => (
                <button
                  key={em.id}
                  type="button"
                  title={em.title}
                  onClick={() => onSetRoadElevationMode(em.id)}
                  className={chip(roadElevationMode === em.id)}
                >
                  {em.label}
                </button>
              ))}
            </div>
          </div>
          {roadElevationMode === 'bridge' && (
            <div className="flex flex-col gap-1">
              <span className={sectionTitle}>Bridge Model</span>
              <div className="flex flex-wrap gap-1">
                {SIMCITY_BRIDGE_STYLES.map((bs) => (
                  <button
                    key={bs.id}
                    type="button"
                    title={bs.title}
                    onClick={() => onSetBridgeStyle(bs.id)}
                    className={chip(bridgeStyle === bs.id)}
                  >
                    {bs.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="flex flex-col gap-1">
            <span className={sectionTitle}>Curve Geometry</span>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => onSetRoadCurveMode('straight')}
                className={chip(roadCurveMode === 'straight')}
              >
                Straight Segments
              </button>
              <button
                type="button"
                onClick={() => onSetRoadCurveMode('curved')}
                className={chip(roadCurveMode === 'curved')}
              >
                Curved Spline
              </button>
            </div>
          </div>
        </>
      )}

      {/* Terraform Mode */}
      {isTerraform && (
        <div className="flex flex-col gap-1">
          <span className={sectionTitle}>Terraform Mode</span>
          <div className="flex flex-wrap gap-1">
            {SIMCITY_TERRAFORM_MODES.map((tm) => (
              <button
                key={tm.id}
                type="button"
                title={tm.title}
                onClick={() => onSetTerraformMode(tm.id)}
                className={chip(terraformMode === tm.id)}
              >
                {tm.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Utility Grid Placement */}
      {isUtility && (
        <>
          <div className="flex flex-col gap-1">
            <span className={sectionTitle}>Utility Line</span>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => onSetUtilityKind('power_line')}
                className={chip(utilityKind === 'power_line')}
              >
                Power Line
              </button>
              <button
                type="button"
                onClick={() => onSetUtilityKind('oxygen_pipe')}
                className={chip(utilityKind === 'oxygen_pipe')}
              >
                O₂ Pipeline
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <span className={sectionTitle}>Placement</span>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => onSetUtilityUnderground(false)}
                className={chip(!utilityUnderground)}
              >
                Surface (Pylons/Pipes)
              </button>
              <button
                type="button"
                onClick={() => onSetUtilityUnderground(true)}
                className={chip(utilityUnderground)}
                title="No surface pylons or pipes (+45% cost)"
              >
                Underground (+45%)
              </button>
            </div>
          </div>
        </>
      )}

      {/* Visual Architecture & Density */}
      {supportsArch && (
        <>
          <div className="flex flex-col gap-1">
            <span className={sectionTitle}>Density Cap</span>
            <div className="flex flex-wrap gap-1">
              {DENSITY_CAPS.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => onSetDensityCap(d.id)}
                  className={chip(densityCap === d.id)}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <span className={sectionTitle}>Architectural Theme</span>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => onSetArchTheme(null)}
                className={chip(archTheme === null)}
              >
                Auto
              </button>
              {ARCH_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSetArchTheme(t.id)}
                  className={chip(archTheme === t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Quick Brush Size Presets */}
      {(isZone || isTerraform || isBulldoze || isDome || isCivic) && (
        <div className="flex flex-col gap-1">
          <span className={sectionTitle}>Brush Size Preset</span>
          <div className="flex items-center gap-1">
            {QUICK_BRUSHES.map((qb) => (
              <button
                key={qb.label}
                type="button"
                onClick={() => onSetBrushMult(qb.mult)}
                className={chip(Math.abs(brushMult - qb.mult) < 0.08)}
              >
                {qb.label}
              </button>
            ))}
            <span className="ml-auto font-mono text-[8.5px] text-ink-3">
              {brushMult.toFixed(2)}× (Shift+Scroll)
            </span>
          </div>
        </div>
      )}

      {/* Output Specialization */}
      {isUni && (
        <div className="flex flex-col gap-1">
          <span className={sectionTitle}>Research Focus (+60% / -15% others)</span>
          <div className="flex flex-wrap gap-1">
            {([
              ['balanced', 'Balanced'],
              ['physics', 'Physics'],
              ['materials', 'Materials'],
              ['engineering', 'Engineering'],
              ['mathematics', 'Math'],
              ['biology', 'Biology'],
            ] as ReadonlyArray<[SurfacePinSpecialization, string]>).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onSetSpecialization(id)}
                className={chip(specialization === id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {isFoundry && (
        <div className="flex flex-col gap-1">
          <span className={sectionTitle}>Feedstock Specialization</span>
          <div className="flex flex-wrap gap-1">
            {([
              ['balanced', 'Balanced'],
              ['metals', 'Metals (+Alloys)'],
              ['silicates', 'Silicates (+Poly)'],
            ] as ReadonlyArray<[SurfacePinSpecialization, string]>).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onSetSpecialization(id)}
                className={chip(specialization === id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {isSpaceport && (
        <div className="flex flex-col gap-1">
          <span className={sectionTitle}>Operations Specialization</span>
          <div className="flex flex-wrap gap-1">
            {([
              ['balanced', 'Balanced'],
              ['fuel', 'Fuel (+Gas/H₂O)'],
              ['throughput', 'Throughput (+CR/Eng)'],
            ] as ReadonlyArray<[SurfacePinSpecialization, string]>).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onSetSpecialization(id)}
                className={chip(specialization === id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {isAgri && (
        <div className="flex flex-col gap-1">
          <span className={sectionTitle}>Crop Specialization</span>
          <div className="flex flex-wrap gap-1">
            {([
              ['balanced', 'Balanced'],
              ['food', 'Food (+25%)'],
              ['oxygen', 'Oxygen (+40%)'],
            ] as ReadonlyArray<[SurfacePinSpecialization, string]>).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onSetSpecialization(id)}
                className={chip(specialization === id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {isOxygenPlant && (
        <div className="flex flex-col gap-1">
          <span className={sectionTitle}>Electrolysis Specialization</span>
          <div className="flex flex-wrap gap-1">
            {([
              ['balanced', 'Balanced'],
              ['oxygen', 'Oxygen (+35%)'],
              ['fuel', 'Fuel (+Gas/H₂O)'],
            ] as ReadonlyArray<[SurfacePinSpecialization, string]>).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onSetSpecialization(id)}
                className={chip(specialization === id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {!isEnergy && !isAgri && !isDome && !isRoad && !supportsArch && !isZone && !isTerraform && !isBulldoze && !isUni && !isFoundry && !isSpaceport && !isOxygenPlant && (
        <div className="font-mono text-[9px] text-ink-3">
          Standard placement configuration. Use <span className="text-ink">Shift+Click</span> to place as a draft blueprint.
        </div>
      )}
    </div>
  );
}
