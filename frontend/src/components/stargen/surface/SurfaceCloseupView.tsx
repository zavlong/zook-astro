/**
 * Zook Astro — Stage 5 Unified Close-Up Surface & First-Person View
 *
 * Wraps ONE persistent `<TerrainViewportCanvas />` with camera-mode switching
 * (`Overview` / `First-Person`), eye-height presets, solar time-of-day slider,
 * and compass HUD. Toggling camera modes never unmounts the canvas or recompiles shaders.
 */

import React, { useRef, useState } from 'react';
import { Compass, Eye, Footprints, Mountain, Plane, RotateCcw, Sun } from 'lucide-react';
import type { PlanetaryNebulaData, RealisticPlanetBody } from '../../../core/data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import {
  TerrainViewportCanvas,
  compressSurfaceRadiusM,
  type ColonyCitySite,
  type PlanetParams,
  type PlanetVisualPalette,
  type RoadSegment,
  type TerrainCameraMode,
  type TerrainViewportCanvasHandle,
} from '../../../core/rendering/webgpu/planetGen';
import type { PlanetarySurfaceModel, SurfacePointTelemetry } from './data/surfaceModelData';
import type { AlienPhenotypeId, ColonyDesignation } from '../../../core/data/empireData';
import { Button } from '../../ui';

export interface SurfaceCloseupViewProps {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  stars?: ReadonlyArray<RealisticStarNode> | null;
  surfaceModel: PlanetarySurfaceModel;
  planetParams: PlanetParams;
  visualPalette: PlanetVisualPalette;
  cameraMode: TerrainCameraMode;
  onChangeCameraMode: (mode: TerrainCameraMode) => void;
  cloudCoverage: number;
  selectedCoords: { lat: number; lon: number };
  onCoordsChange: (coords: { lat: number; lon: number }) => void;
  onGroundTelemetry?: (telemetry: SurfacePointTelemetry) => void;
  timeOfDayDeg: number;
  onChangeTimeOfDay: (deg: number) => void;
  displayLayer?: number;
  planetaryNebula?: PlanetaryNebulaData | null;
  colonyDesignation?: ColonyDesignation;
  colonyPopulation?: number;
  colonyPhenotypeId?: AlienPhenotypeId;
  colonyTechLevel?: number;
  colonyIsHivemind?: boolean;
  colonyEmpireSeed?: number;
  empireColor?: string;
  citySites?: readonly ColonyCitySite[];
  roadSegments?: readonly RoadSegment[];
  interCityRoadCount?: number;
  active?: boolean;
  isFullBleed?: boolean;
}

const EYE_PRESETS = [
  { id: 'eye', label: '1.7m', title: 'Eye height (1.7m)', heightM: 1.7, icon: <Footprints className="size-3.5" /> },
  { id: 'hover', label: '35m', title: 'Hover (35m)', heightM: 35, icon: <Eye className="size-3.5" /> },
  { id: 'flight', label: '250m', title: 'Flight (250m)', heightM: 250, icon: <Plane className="size-3.5" /> },
] as const;

function headingToCompass(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

export const SurfaceCloseupView: React.FC<SurfaceCloseupViewProps> = ({
  planet,
  moon,
  stars = null,
  surfaceModel,
  planetParams,
  visualPalette,
  cameraMode,
  onChangeCameraMode,
  cloudCoverage,
  selectedCoords,
  onCoordsChange,
  onGroundTelemetry,
  timeOfDayDeg,
  onChangeTimeOfDay,
  displayLayer = 0,
  planetaryNebula = null,
  colonyDesignation,
  colonyPopulation,
  colonyPhenotypeId,
  colonyTechLevel,
  colonyIsHivemind,
  colonyEmpireSeed,
  empireColor,
  citySites,
  roadSegments,
  interCityRoadCount = 0,
  active = true,
  isFullBleed = false,
}) => {
  const canvasHandleRef = useRef<TerrainViewportCanvasHandle | null>(null);
  const [eyeHeightM, setEyeHeightM] = useState<number>(1.7);
  const [headingDeg, setHeadingDeg] = useState<number>(0);

  const activeBody = moon || planet;
  const physicalRadiusM = moon
    ? Math.max(150_000, (moon.radiusKm || 1737) * 1000)
    : Math.max(1_000_000, (planet.radiusEarth || 1.0) * 6_371_000);
  const planetRadiusM = compressSurfaceRadiusM(physicalRadiusM);

  return (
    <div className="relative w-full h-full overflow-hidden bg-canvas">
      <TerrainViewportCanvas
        ref={canvasHandleRef}
        planet={planet}
        moon={moon}
        stars={stars}
        params={planetParams}
        palette={visualPalette}
        skyZenithHex={surfaceModel.skyColorHex}
        skyHorizonHex={surfaceModel.skyHorizonHex}
        starAngularDiameterDeg={surfaceModel.starAngularDiameterDeg}
        cloudCoverage={cloudCoverage}
        initialCoords={selectedCoords}
        cameraMode={cameraMode}
        eyeHeightM={eyeHeightM}
        timeOfDayDeg={timeOfDayDeg}
        planetRadiusM={planetRadiusM}
        pressureBar={activeBody.pressureBar ?? 0}
        planetaryNebula={planetaryNebula}
        displayLayer={displayLayer}
        colonyDesignation={colonyDesignation}
        colonyPopulation={colonyPopulation}
        colonyPhenotypeId={colonyPhenotypeId}
        colonyTechLevel={colonyTechLevel}
        colonyIsHivemind={colonyIsHivemind}
        colonyEmpireSeed={colonyEmpireSeed}
        empireColor={empireColor}
        citySites={citySites}
        roadSegments={roadSegments}
        interCityRoadCount={interCityRoadCount}
        onCoordsChange={onCoordsChange}
        onGroundTelemetry={onGroundTelemetry}
        onHeadingChange={setHeadingDeg}
        active={active}
        className="w-full h-full block"
      />

      {/* Bottom-center unified camera & lighting HUD */}
      <div
        className={`zk-overlay-panel z-20 p-1.5 flex flex-nowrap whitespace-nowrap items-center justify-center gap-1 overflow-x-auto ${
          isFullBleed
            ? 'absolute bottom-[var(--zk-hud-inset)] left-1/2 -translate-x-1/2 max-w-[calc(100vw-460px)]'
            : 'absolute bottom-3 left-1/2 -translate-x-1/2 max-w-[95%]'
        }`}
      >
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="xs"
            aria-pressed={cameraMode === 'overview'}
            icon={<Mountain />}
            onClick={() => onChangeCameraMode('overview')}
          >
            Overview
          </Button>
          <Button
            variant="ghost"
            size="xs"
            aria-pressed={cameraMode === 'first-person'}
            icon={<Footprints />}
            onClick={() => onChangeCameraMode('first-person')}
          >
            First-Person
          </Button>
        </div>

        {cameraMode === 'first-person' && (
          <>
            <div className="h-3.5 w-px bg-line mx-0.5 shrink-0" aria-hidden />
            <div className="flex items-center gap-0.5">
              {EYE_PRESETS.map((preset) => (
                <Button
                  key={preset.id}
                  variant="ghost"
                  size="xs"
                  title={preset.title}
                  aria-pressed={Math.abs(eyeHeightM - preset.heightM) < 0.5}
                  icon={preset.icon}
                  onClick={() => setEyeHeightM(preset.heightM)}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
          </>
        )}

        <div className="h-3.5 w-px bg-line mx-0.5 shrink-0" aria-hidden />
        <div className="flex items-center gap-1.5 px-1 min-w-[105px]">
          <Sun className="size-3.5 text-accent shrink-0" />
          <input
            type="range"
            min={0}
            max={360}
            step={1}
            value={timeOfDayDeg}
            aria-label="Solar time of day"
            onChange={(e) => onChangeTimeOfDay(Number(e.target.value))}
            className="w-16 h-1 accent-accent cursor-pointer"
          />
          <span className="font-mono text-[10px] text-ink-2 zk-num w-8 text-right">
            {Math.round(timeOfDayDeg)}°
          </span>
        </div>

        <div className="h-3.5 w-px bg-line mx-0.5 shrink-0" aria-hidden />
        <div className="flex items-center gap-1 px-1.5 font-mono text-[10px] text-ink-2 zk-num">
          <Compass className="size-3 text-signal" />
          <span>{headingToCompass(headingDeg)}</span>
          <span className="text-ink-3">{headingDeg}°</span>
        </div>

        <Button
          variant="ghost"
          size="xs"
          iconOnly
          aria-label="Reset camera"
          icon={<RotateCcw />}
          onClick={() => canvasHandleRef.current?.resetCamera()}
        />
      </div>

      {/* Subtle control hint (positioned above bottom-center toolbar in full-bleed to avoid top-left HUD overlap) */}
      <div
        className={`pointer-events-none z-20 px-2.5 py-0.5 rounded bg-canvas/60 backdrop-blur-sm border border-line/60 font-mono text-[10px] text-ink-2 whitespace-nowrap ${
          isFullBleed
            ? 'absolute bottom-[calc(var(--zk-hud-inset)+46px)] left-1/2 -translate-x-1/2'
            : 'absolute top-2.5 left-2.5'
        }`}
      >
        {cameraMode === 'overview'
          ? visualPalette.hasLiquid && planetParams.seaLevel > 0.001
            ? 'Drag Orbit · Right-Drag / WASD Pan · E/Q Dive · Wheel Zoom'
            : 'Drag Orbit · Right-Drag / WASD Pan · Wheel Zoom'
          : visualPalette.hasLiquid && planetParams.seaLevel > 0.001
            ? 'Drag Look · WASD Walk · E/Q Swim/Dive · Shift Sprint'
            : 'Drag Look · WASD Walk · Shift Sprint'}
      </div>
    </div>
  );
};
