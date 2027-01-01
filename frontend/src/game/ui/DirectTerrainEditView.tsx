/**
 * Zook Astro: Early Space Age — SimCity Mode Phase 1 Direct 3D Surface View
 *
 * Wraps the existing Stage 5 WebGPU `TerrainViewportCanvas` directly:
 *   - Instant escrow per stroke + construction timers + under-construction/blueprint 3D graphics
 *   - Area-measured rural/housing paintbrushes (`Agri`, `Solar`, `Mine`, `Suburb`) — left-drag to paint
 *   - Discrete hubs (`Dome`, `Port`, `Core`) — double-click to place
 *   - `Shift + Left-Click` draft blueprints (0 cost until committed; drag to relocate)
 *   - Manual `Road` tool (click waypoints, snap-to-pin, live 3D preview)
 *   - `Bulldoze` (`X`) tool with 100% resource refund & `Ctrl+Z` Undo
 *   - Compact top stockpile/clock strip + area-measured sidebar (`SimCityHudOverlay.tsx`)
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Briefcase, Heart, Mountain, Users, X } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import {
  buildPlanetParamsForBody,
  derivePlanetVisualPalette,
  TerrainViewportCanvas,
  type TerrainViewportCanvasHandle,
} from '../../core/rendering/webgpu/planetGen';
import { compressSurfaceRadiusM } from '../../core/rendering/webgpu/planetGen/terrainFloatingOrigin';
import type { RealisticPlanetBody } from '../../core/data/starSystemData';
import { canAfford } from '../sim/economyTick';
import { getAvailableResourcesForTile } from '../sim/localLogistics';
import { computeCivicCoreVisualProfile } from '../sim/colonyProgression';
import { computeTileOverview } from '../sim/tileOverview';
import {
  computeDomeMetrics,
  DEFAULT_CRATER_DOME_ROOF_M,
  DEFAULT_DOME_HEIGHT_M,
  detectCraterFootprintAtDir,
  evaluateDomeHostilityAndTech,
  findCoveringActiveDome,
} from '../sim/domeMechanics';
import { createFieldContext, normalizeDir3 } from '../sim/planetFieldSampler';
import {
  computeBuildingTooltipStats,
  computePinAreaKm2,
  computeSurfacePinCost,
  computeTerraformCost,
  isAreaMeasuredPinKind,
  type SurfacePinCustomizationPatch,
} from '../sim/simCityEngine';
import { buildVoronoiTileBorderSegments, findVoronoiCellAtUnitDir } from '../sim/voronoiBoundaries';
import {
  computeTileGrowthProfile,
  doesTileRequireOxygenGrid,
  evaluateTileSpatialConnectivity,
  validateRoadPath,
} from '../sim/simCitySpatial';
import {
  buildPregeneratedCityPins,
  buildSurfacePinRoadNetwork,
  isFloatingWaterPinKind,
  scorePinSuitability,
  snapRoadPointToHubRingOrPin,
  SURFACE_PIN_CATALOG,
  surfacePinsToCityPoints,
} from '../sim/surfacePins';
import type {
  GameState,
  SurfaceBridgeStyle,
  SurfacePin,
  SurfacePinDensityCap,
  SurfacePinKind,
  SurfacePinSpecialization,
  SurfacePinSubVariant,
  SurfaceRoadCurveMode,
  SurfaceRoadElevationMode,
  SurfaceRoadKind,
  SurfaceUtilityKind,
  TerraformMode,
  VoronoiCell,
  WorldBody,
} from '../sim/types';
import { ResourceCostStrip, ResourceFlowStrip, ResourceIcon } from './ResourceIcons';
import { SimCityBuildingEditPanel } from './SimCityBuildingEditPanel';
import {
  SimCityBlueprintBar,
  SimCitySidebar,
  SimCityTopBar,
} from './SimCityHudOverlay';
import {
  SIMCITY_BRIDGE_STYLES,
  SIMCITY_ROAD_KINDS,
  SimCityToolPalette,
  type SimCityPaletteTab,
  type TerrainEditTool,
} from './SimCityToolPalette';

export interface DirectTerrainEditViewProps {
  state: GameState;
  body: WorldBody;
  cell: VoronoiCell;
  simTimeMonths: number;
  isPlaying: boolean;
  canUndo: boolean;
  onPlacePin: (
    bodyId: string,
    cellId: string,
    kind: SurfacePinKind,
    localDir: [number, number, number],
    radiusRad: number,
    resolvedRadiusM: number,
    isDraft: boolean,
    extra?: {
      subVariant?: SurfacePinSubVariant;
      densityCap?: SurfacePinDensityCap;
      archTheme?: number;
      specialization?: SurfacePinSpecialization;
      domeColorHex?: string;
      domeHeightM?: number;
      craterDepthM?: number;
    }
  ) => void;
  onTerraformAtDir: (
    bodyId: string,
    cellId: string,
    localDir: [number, number, number],
    radiusRad: number,
    resolvedRadiusM: number,
    opts?: { mode?: TerraformMode; targetHeightM?: number }
  ) => void;
  onAutoPlacePin: (bodyId: string, cellId: string, kind: SurfacePinKind) => void;
  onMoveDraftPin: (bodyId: string, cellId: string, pinId: string, newDir: [number, number, number]) => void;
  onUpdatePin: (bodyId: string, cellId: string, pinId: string, patch: SurfacePinCustomizationPatch) => void;
  onUpgradeCivicCore?: (bodyId: string, cellId: string, pinId: string) => void;
  onAddRoad: (
    bodyId: string,
    cellId: string,
    points: [number, number, number][],
    roadType: SurfaceRoadKind,
    widthM: number,
    resolvedRadiusM: number,
    isDraft: boolean,
    curveMode?: SurfaceRoadCurveMode,
    elevationMode?: SurfaceRoadElevationMode,
    bridgeStyle?: SurfaceBridgeStyle
  ) => void;
  onAddUtility: (
    bodyId: string,
    cellId: string,
    points: [number, number, number][],
    kind: SurfaceUtilityKind,
    resolvedRadiusM: number,
    isDraft: boolean,
    underground?: boolean
  ) => void;
  onCommitBlueprints: (bodyId: string, cellId: string, resolvedRadiusM: number) => void;
  onClearBlueprints: (bodyId: string, cellId: string) => void;
  onBulldozePin: (bodyId: string, cellId: string, pinId: string) => void;
  onBulldozeRoad: (bodyId: string, cellId: string, roadId: string) => void;
  onBulldozeUtility: (bodyId: string, cellId: string, utilityId: string) => void;
  onBulldozeAtDir: (
    bodyId: string,
    cellId: string,
    dir: [number, number, number],
    eraseRadiusRad: number
  ) => void;
  onUndo: () => void;
  onTogglePlay: () => void;
  onStepDay: () => void;
  onCommitTurn: () => void;
  onOpenSaveLoad?: () => void;
  onSelectCell?: (cellId: string) => void;
  onExit: () => void;
}

function dot3(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function angularDistRad(
  a: readonly [number, number, number],
  b: readonly [number, number, number]
): number {
  return Math.acos(Math.max(-1, Math.min(1, dot3(a, b))));
}

export function DirectTerrainEditView({
  state,
  body,
  cell,
  simTimeMonths,
  isPlaying,
  canUndo,
  onPlacePin,
  onTerraformAtDir,
  onAutoPlacePin,
  onMoveDraftPin,
  onUpdatePin,
  onUpgradeCivicCore,
  onAddRoad,
  onAddUtility,
  onCommitBlueprints,
  onClearBlueprints,
  onBulldozePin,
  onBulldozeRoad,
  onBulldozeUtility,
  onBulldozeAtDir,
  onUndo,
  onTogglePlay,
  onStepDay,
  onCommitTurn,
  onOpenSaveLoad,
  onSelectCell,
  onExit,
}: DirectTerrainEditViewProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const terrainCanvasRef = useRef<TerrainViewportCanvasHandle | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number; button: number } | null>(null);
  const isPaintingRef = useRef(false);
  const lastPaintDirRef = useRef<[number, number, number] | null>(null);
  const draggingDraftPinIdRef = useRef<string | null>(null);

  const player = state.factions.find((f) => f.isPlayer)!;
  const owner = cell.ownerFactionId
    ? state.factions.find((f) => f.id === cell.ownerFactionId) ?? null
    : null;
  const isOwner = cell.ownerFactionId === player.id;
  const [cameraMode, setCameraMode] = useState<'overview' | 'first-person'>('overview');
  const [editMode, setEditMode] = useState(() => cell.ownerFactionId === player.id);
  const [paletteTab, setPaletteTab] = useState<SimCityPaletteTab>('zones');
  const [activeTool, setActiveTool] = useState<TerrainEditTool>('residential_brush');
  const [brushMult, setBrushMult] = useState<number>(1.0);
  const [roadKind, setRoadKind] = useState<SurfaceRoadKind>(() =>
    body.pressureBar < 0.35 || cell.isIce ? 'corridor' : 'highway'
  );
  const [roadCurveMode, setRoadCurveMode] = useState<SurfaceRoadCurveMode>('straight');
  const [roadElevationMode, setRoadElevationMode] = useState<SurfaceRoadElevationMode>('ground');
  const [bridgeStyle, setBridgeStyle] = useState<SurfaceBridgeStyle>('cable_stayed');
  const [terraformMode, setTerraformMode] = useState<TerraformMode>('level');
  const [terraformLevelM, setTerraformLevelM] = useState<number | null>(null);
  const [zoomTick, setZoomTick] = useState(0);
  const activeTerraformLevelRef = useRef<number | null>(null);
  const [utilityKind, setUtilityKind] = useState<SurfaceUtilityKind>('power_line');
  const [utilityUnderground, setUtilityUnderground] = useState<boolean>(false);
  const [subVariant, setSubVariant] = useState<SurfacePinSubVariant>('default');
  const [densityCap, setDensityCap] = useState<SurfacePinDensityCap>('mid');
  const [densityCapTouched, setDensityCapTouched] = useState(false);
  const [archTheme, setArchTheme] = useState<number | null>(null);
  const [specialization, setSpecialization] = useState<SurfacePinSpecialization>('balanced');
  const [domeHeightM, setDomeHeightM] = useState<number>(DEFAULT_DOME_HEIGHT_M);
  const [domeColorHex, setDomeColorHex] = useState<string>('#38bdf8');
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [draftRoadPoints, setDraftRoadPoints] = useState<[number, number, number][]>([]);
  const [cursorInfo, setCursorInfo] = useState<{
    x: number;
    y: number;
    dir: [number, number, number];
  } | null>(null);
  const [inspectedPinId, setInspectedPinId] = useState<string | null>(null);
  const [showTileBorders, setShowTileBorders] = useState(true);
  // Pin entry coordinates per body so panning across a Voronoi border NEVER teleports the camera!
  const entryCoordsRef = useRef<{ bodyId: string; lat: number; lon: number }>({
    bodyId: body.id,
    lat: cell.lat,
    lon: cell.lon,
  });
  if (entryCoordsRef.current.bodyId !== body.id) {
    entryCoordsRef.current = { bodyId: body.id, lat: cell.lat, lon: cell.lon };
  }
  const activeCellRef = useRef(cell);
  activeCellRef.current = cell;

  const effectiveEditMode = isOwner && editMode;
  const isRoadTool = activeTool === 'road_tool';
  const isUtilityTool = activeTool === 'utility_tool';
  const isBulldozeTool = activeTool === 'bulldoze_tool';
  const isTerraformTool = activeTool === 'terraform_tool';
  const isEditTool = activeTool === 'edit_tool';
  const isDomeTool = activeTool === 'dome_core';
  const isCivicTool = activeTool === 'downtown_seed';
  const isScalableHubTool = isDomeTool || isCivicTool;
  const isBiomePaintTool =
    !isRoadTool && !isUtilityTool && !isBulldozeTool && !isTerraformTool && !isEditTool && isAreaMeasuredPinKind(activeTool);
  const selectedPinKind: SurfacePinKind =
    isRoadTool || isUtilityTool || isBulldozeTool || isTerraformTool || isEditTool ? 'dome_core' : activeTool;
  const requiresOxygenGrid = useMemo(() => doesTileRequireOxygenGrid(cell, body), [cell, body]);

  const source = useMemo(() => {
    const zone = state.starSystem.zones[body.sourceZoneIdx] ?? state.starSystem.zones[0];
    const rawBody = zone?.bodies[body.sourceBodyIdx];
    const planet = (rawBody && rawBody.kind === 'planet'
      ? rawBody
      : zone?.bodies.find((b): b is RealisticPlanetBody => b.kind === 'planet'))!;
    const moon =
      body.sourceMoonIdx !== undefined ? planet?.moons[body.sourceMoonIdx] ?? null : null;
    const stars = state.starSystem.hierarchy.stars;
    return { planet, moon, zone, stars };
  }, [state.starSystem, body.sourceZoneIdx, body.sourceBodyIdx, body.sourceMoonIdx]);

  const planetParams = useMemo(
    () => buildPlanetParamsForBody(source.planet, source.moon, source.zone, source.stars),
    [source]
  );
  const visualPalette = useMemo(
    () => derivePlanetVisualPalette(source.planet, source.moon, source.zone, source.stars),
    [source]
  );
  const fieldCtx = useMemo(() => createFieldContext(body, state.seed), [body, state.seed]);

  const resolvedR = useMemo(
    () =>
      compressSurfaceRadiusM(
        source.moon
          ? (source.moon.radiusKm || 1737) * 1000
          : Math.max(0.2, source.planet.radiusEarth || 1.0) * 6_371_000
      ),
    [source.moon, source.planet]
  );

  const pins = cell.surfacePins ?? [];
  const pregenPins = useMemo(
    () => buildPregeneratedCityPins(body, cell, state.seed, resolvedR),
    [body, cell, state.seed, resolvedR]
  );
  const activeSpec = SURFACE_PIN_CATALOG[selectedPinKind];
  const activeRoadSpec = SIMCITY_ROAD_KINDS.find((r) => r.id === roadKind) ?? SIMCITY_ROAD_KINDS[0];
  const liveResolvedR = Math.max(1000, terrainCanvasRef.current?.getResolvedRadiusM() ?? resolvedR);
  const domeRadiusM = Math.round(Math.max(180, Math.min(1300, 520 * brushMult)));
  const civicRadiusM = Math.round(Math.max(160, Math.min(1100, 580 * brushMult)));
  const radiusRad = isDomeTool
    ? domeRadiusM / liveResolvedR
    : isCivicTool
      ? civicRadiusM / liveResolvedR
      : (activeSpec.defaultRadiusM * (isBiomePaintTool ? brushMult : 1.0)) / liveResolvedR;
  const activeAreaKm2 = computePinAreaKm2(radiusRad, liveResolvedR);
  const bulldozeRadiusM = Math.round(Math.max(250, 450 * brushMult));
  const terraformRadiusM = Math.round(Math.max(250, 480 * brushMult));
  const terraformRadiusRad = terraformRadiusM / liveResolvedR;
  const terraformCost = computeTerraformCost(terraformRadiusRad, liveResolvedR);
  const localAvailResources = useMemo(
    () => getAvailableResourcesForTile(state, body, cell, player.id),
    [state, body, cell, player.id]
  );
  const canAffordTerraform = canAfford(localAvailResources, terraformCost);
  const activeCost = computeSurfacePinCost(selectedPinKind, activeAreaKm2);
  const canAffordActive = canAfford(localAvailResources, activeCost);
  const flattenPads = useMemo(() => {
    const out: Array<{
      dir: [number, number, number];
      radiusRad: number;
      mode?: 'flatten' | 'raise' | 'lower' | 'level';
      targetHeightM?: number;
    }> = [];
    const visibleCells = [cell];
    for (const nIdx of cell.neighbors ?? []) {
      const nc = body.voronoiCells[nIdx];
      if (nc && nc.id !== cell.id) visibleCells.push(nc);
    }
    for (const vc of visibleCells) {
      for (const p of vc.surfacePins ?? []) {
        if (p.isDraft || isAreaMeasuredPinKind(p.kind) || isFloatingWaterPinKind(p.kind)) continue;
        const isInitialOutpost =
          p.kind === 'downtown_seed' &&
          !body.isHomeworld &&
          !p.id.startsWith('pregen-') &&
          (p.civicTier ?? 1) === 1;
        out.push({
          dir: p.localDir,
          radiusRad: isInitialOutpost
            ? Math.max(p.radiusRad * 2.2, 460 / liveResolvedR)
            : Math.max(p.radiusRad, 220 / liveResolvedR),
          mode: 'flatten',
        });
      }
      for (const f of vc.terrainFlattens ?? []) {
        out.push({
          dir: f.localDir,
          radiusRad: f.radiusRad,
          mode: f.mode ?? 'flatten',
          targetHeightM: f.targetHeightM,
        });
      }
    }
    return out.slice(-64);
  }, [pins, cell, body.voronoiCells, cell.terrainFlattens, liveResolvedR, body.isHomeworld]);
  const isCoastalOrOcean = Boolean(cell.isCoastal || cell.isOcean);
  const hasPlanetaryCapital = useMemo(
    () =>
      body.voronoiCells.some(
        (c) =>
          c.ownerFactionId === player.id &&
          (c.district === 'planetary_capital' ||
            c.construction?.item === 'planetary_capital' ||
            c.surfacePins?.some((p) => p.kind === 'planetary_capital'))
      ),
    [body.voronoiCells, player.id]
  );

  // Capture-phase wheel listener so Shift+Scroll adjusts brush/dome/civic size BEFORE TerrainViewportCanvas zooms
  useEffect(() => {
    const el = rootRef.current;
    if (!el || !effectiveEditMode || (!isBiomePaintTool && !isBulldozeTool && !isTerraformTool && !isScalableHubTool)) return;
    const onWheelCapture = (e: WheelEvent) => {
      if (!e.shiftKey) return;
      e.preventDefault();
      e.stopPropagation();
      const dir = e.deltaY < 0 ? 1 : e.deltaY > 0 ? -1 : 0;
      if (dir === 0) return;
      setBrushMult((prev) => {
        const scaled = dir > 0 ? prev * 1.12 : prev / 1.12;
        let snapped = Math.round(scaled / 0.05) * 0.05;
        if (Math.abs(snapped - prev) < 0.001) snapped = prev + dir * 0.05;
        return Math.max(0.35, Math.min(2.5, Math.round(snapped * 100) / 100));
      });
    };
    el.addEventListener('wheel', onWheelCapture, { capture: true, passive: false });
    return () => el.removeEventListener('wheel', onWheelCapture, { capture: true });
  }, [effectiveEditMode, isBiomePaintTool, isBulldozeTool, isTerraformTool, isScalableHubTool]);

  const cityOverview = useMemo(
    () => computeTileOverview(cell, body, owner, state),
    [cell, body, owner, state]
  );

  const growthProfile = useMemo(
    () => computeTileGrowthProfile(cell, body, owner, state, cityOverview),
    [cell, body, owner, state, cityOverview]
  );

  const spatialConn = useMemo(
    () => evaluateTileSpatialConnectivity(cell, body, pregenPins, liveResolvedR),
    [cell, body, pregenPins, liveResolvedR]
  );

  const rawSites = useMemo(
    () => {
      const visibleCells = [cell];
      for (const nIdx of cell.neighbors ?? []) {
        const nc = body.voronoiCells[nIdx];
        if (nc && nc.id !== cell.id) visibleCells.push(nc);
      }
      return surfacePinsToCityPoints(body, visibleCells, {
        resolvedRadiusM: resolvedR,
        includePregeneratedCities: true,
        worldSeed: state.seed,
        hubRadiusScale: growthProfile.hubRadiusScale,
      });
    },
    [body, cell, resolvedR, state.seed, growthProfile.hubRadiusScale]
  );

  // Base road net (without preview) used for snapping directly onto downtown outer hexagon ring roads
  const baseRoadNet = useMemo(
    () => buildSurfacePinRoadNetwork(body, cell, rawSites, resolvedR, planetParams.planetSeed, null),
    [body, cell, rawSites, resolvedR, planetParams.planetSeed]
  );

  const snapDirToNearestPin = useCallback(
    (dir: [number, number, number], approachFromDir?: [number, number, number] | null) =>
      snapRoadPointToHubRingOrPin(
        dir,
        baseRoadNet.citySites,
        baseRoadNet.roadSegments,
        pins,
        pregenPins,
        liveResolvedR,
        approachFromDir
      ),
    [baseRoadNet.citySites, baseRoadNet.roadSegments, pins, pregenPins, liveResolvedR]
  );

  const snappedCursor = useMemo(() => {
    if (!cursorInfo || (!isRoadTool && !isUtilityTool)) return null;
    const prevPt = draftRoadPoints.length > 0 ? draftRoadPoints[draftRoadPoints.length - 1] : null;
    return snapDirToNearestPin(cursorInfo.dir, prevPt);
  }, [cursorInfo, isRoadTool, isUtilityTool, draftRoadPoints, snapDirToNearestPin]);

  const roadValidation = useMemo(() => {
    if (!isRoadTool || draftRoadPoints.length < 1 || !snappedCursor) return null;
    return validateRoadPath(
      [...draftRoadPoints, snappedCursor.dir],
      roadKind,
      roadElevationMode,
      cell,
      body,
      fieldCtx,
      roadCurveMode
    );
  }, [isRoadTool, draftRoadPoints, snappedCursor, roadKind, roadElevationMode, cell, body, fieldCtx, roadCurveMode]);

  const roadNet = useMemo(() => {
    const previewRoad =
      isRoadTool && draftRoadPoints.length >= 1 && snappedCursor
        ? {
            points: [...draftRoadPoints, snappedCursor.dir],
            roadType: roadKind,
            widthM: activeRoadSpec.widthM,
            curveMode: roadCurveMode,
            elevationMode: roadElevationMode,
            bridgeStyle: roadElevationMode === 'bridge' ? bridgeStyle : undefined,
          }
        : null;
    const previewUtil =
      isUtilityTool && draftRoadPoints.length >= 1 && snappedCursor
        ? {
            points: [...draftRoadPoints, snappedCursor.dir],
            kind: utilityKind,
            underground: utilityUnderground,
          }
        : null;
    if (!previewRoad && !previewUtil) return baseRoadNet;
    return buildSurfacePinRoadNetwork(
      body,
      cell,
      rawSites,
      resolvedR,
      planetParams.planetSeed,
      previewRoad,
      previewUtil
    );
  }, [
    baseRoadNet,
    body,
    cell,
    rawSites,
    resolvedR,
    planetParams.planetSeed,
    isRoadTool,
    isUtilityTool,
    draftRoadPoints,
    snappedCursor,
    roadKind,
    activeRoadSpec.widthM,
    roadCurveMode,
    roadElevationMode,
    bridgeStyle,
    utilityKind,
    utilityUnderground,
  ]);

  const borderSegments = useMemo(
    () =>
      showTileBorders
        ? buildVoronoiTileBorderSegments(body, cell, { resolvedRadiusM: resolvedR })
        : [],
    [showTileBorders, body, cell, resolvedR]
  );

  const combinedRoadSegments = useMemo(() => {
    if (borderSegments.length === 0) return roadNet.roadSegments;
    const inter = Math.min(roadNet.interCityRoadCount, roadNet.roadSegments.length);
    return [
      ...roadNet.roadSegments.slice(0, inter),
      ...borderSegments,
      ...roadNet.roadSegments.slice(inter),
    ];
  }, [roadNet.roadSegments, roadNet.interCityRoadCount, borderSegments]);

  const combinedInterRoadCount = roadNet.interCityRoadCount + borderSegments.length;

  const handleCenterDirChange = useCallback(
    (dir: [number, number, number]) => {
      if (!onSelectCell) return;
      const hit = findVoronoiCellAtUnitDir(body.voronoiCells, dir, activeCellRef.current);
      if (hit && hit.id !== activeCellRef.current.id) {
        activeCellRef.current = hit;
        setInspectedPinId(null);
        setDraftRoadPoints([]);
        onSelectCell(hit.id);
      }
    },
    [body.voronoiCells, onSelectCell]
  );

  const allBuildings = useMemo(
    () => [...pins, ...pregenPins].filter((p) => !isAreaMeasuredPinKind(p.kind)),
    [pins, pregenPins]
  );

  const allInspectablePins = useMemo(() => [...pins, ...pregenPins], [pins, pregenPins]);

  const findNearestBuildingAtDir = useCallback(
    (dir: [number, number, number]): SurfacePin | null => {
      // 1. Check enclosing Dome Shells first; only prefer an inner building when cursor is tightly over it
      let bestDome: SurfacePin | null = null;
      let bestDomeDist = Infinity;
      let bestInner: SurfacePin | null = null;
      let bestInnerDist = Infinity;
      let bestOuter: SurfacePin | null = null;
      let bestOuterDist = Infinity;

      for (const p of allBuildings) {
        const d = angularDistRad(dir, p.localDir);
        if (p.kind === 'dome_core') {
          if (d <= p.radiusRad * 1.05 && d < bestDomeDist) {
            bestDomeDist = d;
            bestDome = p;
          }
        }
      }

      for (const p of allBuildings) {
        if (p.kind === 'dome_core') continue;
        const d = angularDistRad(dir, p.localDir);
        if (bestDome) {
          const innerTightR = Math.min(p.radiusRad * 0.55, 220 / liveResolvedR);
          if (d <= innerTightR && d < bestInnerDist) {
            bestInnerDist = d;
            bestInner = p;
          }
        } else {
          const hitR = Math.max(p.radiusRad, 260 / liveResolvedR);
          if (d <= hitR && d < bestOuterDist) {
            bestOuterDist = d;
            bestOuter = p;
          }
        }
      }

      if (bestInner) return bestInner;
      if (bestDome) return bestDome;
      if (bestOuter) return bestOuter;

      // 2. Otherwise inspect area-measured painted zones (Residential / Industrial / Agri / Solar / Mine)
      let bestZone: SurfacePin | null = null;
      let bestZoneDist = Infinity;
      if (!effectiveEditMode || (!isBiomePaintTool && !isBulldozeTool && !isTerraformTool)) {
        for (const p of allInspectablePins) {
          if (!isAreaMeasuredPinKind(p.kind)) continue;
          const d = angularDistRad(dir, p.localDir);
          if (d <= p.radiusRad && d < bestZoneDist) {
            bestZoneDist = d;
            bestZone = p;
          }
        }
      }
      return bestZone;
    },
    [allBuildings, allInspectablePins, liveResolvedR, effectiveEditMode, isBiomePaintTool, isBulldozeTool, isTerraformTool]
  );

  // Never let existing-building hover tooltips hijack active placement tools!
  const allowHoverExisting = !effectiveEditMode || isEditTool;

  const hoveredBuilding = useMemo(() => {
    if (!allowHoverExisting || !cursorInfo) return null;
    return findNearestBuildingAtDir(cursorInfo.dir);
  }, [allowHoverExisting, cursorInfo, findNearestBuildingAtDir]);

  const inspectedBuilding = useMemo(
    () => (inspectedPinId ? allInspectablePins.find((p) => p.id === inspectedPinId) ?? null : null),
    [inspectedPinId, allInspectablePins]
  );

  const activeTooltipPin = inspectedBuilding ?? hoveredBuilding;
  const activeTooltipStats = useMemo(() => {
    if (!activeTooltipPin) return null;
    return computeBuildingTooltipStats(activeTooltipPin, cell, body, owner, state, {
      population: cityOverview.population,
      gdpBillions: cityOverview.gdpBillions,
    });
  }, [activeTooltipPin, cell, body, owner, state, cityOverview.population, cityOverview.gdpBillions]);

  const coveringDomePin = useMemo(() => {
    if (!activeTooltipPin || !activeTooltipStats?.insideActiveDome) return null;
    return findCoveringActiveDome(activeTooltipPin.localDir, cell, { excludePinId: activeTooltipPin.id }) ?? null;
  }, [activeTooltipPin, activeTooltipStats?.insideActiveDome, cell]);

  const coveringDomeMetrics = useMemo(() => {
    if (!coveringDomePin) return null;
    return computeDomeMetrics(coveringDomePin, cell, body, state, liveResolvedR);
  }, [coveringDomePin, cell, body, state, liveResolvedR]);

  const hoveredEval = useMemo(() => {
    if (!cursorInfo || !effectiveEditMode || isRoadTool || isUtilityTool || isBulldozeTool || isTerraformTool || isEditTool) return null;
    return scorePinSuitability(cursorInfo.dir, selectedPinKind, cell, body, fieldCtx, { subVariant });
  }, [cursorInfo, effectiveEditMode, isRoadTool, isUtilityTool, isBulldozeTool, isTerraformTool, isEditTool, selectedPinKind, cell, body, fieldCtx, subVariant]);

  const effectiveArchTheme = useMemo(
    () =>
      inspectedBuilding?.archTheme ??
      pins.find((p) => p.archTheme != null)?.archTheme ??
      archTheme,
    [inspectedBuilding, pins, archTheme]
  );

  const effectiveDensityScaleOverride = useMemo(() => {
    const cap =
      inspectedBuilding?.densityCap ??
      pins.find((p) => p.densityCap != null)?.densityCap ??
      (densityCapTouched ? densityCap : null);
    if (!cap) return null;
    return cap === 'low' ? 0.25 : cap === 'high' ? 1.0 : 0.65;
  }, [inspectedBuilding, pins, densityCapTouched, densityCap]);

  const pickTerrainDir = (clientX: number, clientY: number): [number, number, number] => {
    const picked = terrainCanvasRef.current?.pickScreenToDir(clientX, clientY);
    if (picked) return picked;
    const center = terrainCanvasRef.current?.getCenterDir();
    if (center) return center;
    return normalizeDir3(cell.localDir ?? cell.dir);
  };

  const flashError = useCallback((msg: string) => {
    setErrorToast(msg);
    window.setTimeout(() => {
      setErrorToast((prev) => (prev === msg ? null : prev));
    }, 2200);
  }, []);

  const commitPinAtDir = (dir: [number, number, number], isDraft: boolean) => {
    if (!isOwner || isRoadTool || isUtilityTool || isBulldozeTool || isTerraformTool || isEditTool) return;
    const evalRes = scorePinSuitability(dir, selectedPinKind, cell, body, fieldCtx, { subVariant });
    if (!evalRes.suitable) {
      flashError(evalRes.reason);
      return;
    }
    if (isDomeTool) {
      const hostEval = evaluateDomeHostilityAndTech(cell, body, state, player.unlockedTechs);
      if (!hostEval.unlocked) {
        flashError(hostEval.reason ?? 'Requires higher dome tech');
        return;
      }
    }
    const isCrater = isDomeTool && subVariant === 'crater_dome';
    const crater = isCrater ? detectCraterFootprintAtDir(dir, fieldCtx, liveResolvedR) : null;
    const finalRad = crater ? crater.radiusM / liveResolvedR : radiusRad;
    onPlacePin(body.id, cell.id, selectedPinKind, dir, finalRad, liveResolvedR, isDraft, {
      subVariant,
      densityCap,
      archTheme: archTheme ?? undefined,
      specialization,
      domeColorHex: isDomeTool ? domeColorHex : undefined,
      domeHeightM: isDomeTool
        ? Math.round(domeHeightM || (isCrater ? DEFAULT_CRATER_DOME_ROOF_M : DEFAULT_DOME_HEIGHT_M))
        : undefined,
      craterDepthM: crater?.depthBelowM,
    });
  };

  const commitRoadPoints = useCallback(
    (pts: [number, number, number][], isDraft: boolean) => {
      if (!isOwner || pts.length < 2) {
        setDraftRoadPoints([]);
        return;
      }
      if (isUtilityTool) {
        onAddUtility(body.id, cell.id, pts, utilityKind, liveResolvedR, isDraft, utilityUnderground);
      } else {
        onAddRoad(
          body.id,
          cell.id,
          pts,
          roadKind,
          activeRoadSpec.widthM,
          liveResolvedR,
          isDraft,
          roadCurveMode,
          roadElevationMode,
          roadElevationMode === 'bridge' ? bridgeStyle : undefined
        );
      }
      setDraftRoadPoints([]);
    },
    [isOwner, isUtilityTool, onAddUtility, utilityKind, utilityUnderground, onAddRoad, body.id, cell.id, roadKind, activeRoadSpec.widthM, liveResolvedR, roadCurveMode, roadElevationMode, bridgeStyle]
  );

  // Hotkeys: `Esc` -> close popover -> cancel road draft -> dismiss building tooltip -> Build -> View Mode; `B` -> Build Mode; `X` -> Bulldoze; `Ctrl+Z` -> Undo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;

      if (e.key === 'Escape' && !e.repeat) {
        if (customizeOpen) {
          e.preventDefault();
          e.stopPropagation();
          setCustomizeOpen(false);
          return;
        }
        if (draftRoadPoints.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          setDraftRoadPoints([]);
          return;
        }
        if (inspectedPinId) {
          e.preventDefault();
          e.stopPropagation();
          setInspectedPinId(null);
          return;
        }
        if (effectiveEditMode) {
          e.preventDefault();
          e.stopPropagation();
          stopDragAction();
          setCursorInfo(null);
          setEditMode(false);
          return;
        }
      }
      if (!isOwner) return;
      if (!effectiveEditMode) {
        if (!e.ctrlKey && !e.metaKey && (e.key === 'b' || e.key === 'B')) {
          e.preventDefault();
          setEditMode(true);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        e.stopPropagation();
        onUndo();
        return;
      }
      if (!e.ctrlKey && !e.metaKey && (e.key === 'e' || e.key === 'E')) {
        setActiveTool('edit_tool');
        setCustomizeOpen(false);
        setDraftRoadPoints([]);
        return;
      }
      if (!e.ctrlKey && !e.metaKey && (e.key === 'x' || e.key === 'X')) {
        setActiveTool('bulldoze_tool');
        setCustomizeOpen(false);
        setDraftRoadPoints([]);
        return;
      }
      if (draftRoadPoints.length > 0 && e.key === 'Enter' && draftRoadPoints.length >= 2) {
        e.preventDefault();
        e.stopPropagation();
        commitRoadPoints(draftRoadPoints, e.shiftKey);
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [isOwner, effectiveEditMode, customizeOpen, draftRoadPoints, inspectedPinId, commitRoadPoints, onUndo]);

  const stopDragAction = () => {
    isPaintingRef.current = false;
    lastPaintDirRef.current = null;
    draggingDraftPinIdRef.current = null;
    activeTerraformLevelRef.current = null;
  };

  const activeBrushRadiusM = isTerraformTool
    ? terraformRadiusM
    : isBulldozeTool
      ? bulldozeRadiusM
      : isDomeTool
        ? domeRadiusM
        : isCivicTool
          ? civicRadiusM
          : radiusRad * liveResolvedR;

  const projectedBrush = useMemo(() => {
    void zoomTick;
    if (!effectiveEditMode || !cursorInfo) return null;
    if (!isTerraformTool && !isBulldozeTool && !isBiomePaintTool && !isScalableHubTool) return null;
    return terrainCanvasRef.current?.projectWorldBrushEllipse(
      cursorInfo.x,
      cursorInfo.y,
      activeBrushRadiusM
    ) ?? null;
  }, [effectiveEditMode, cursorInfo, isTerraformTool, isBulldozeTool, isBiomePaintTool, isScalableHubTool, activeBrushRadiusM, zoomTick]);

  const craterCacheKey = cursorInfo && isDomeTool && subVariant === 'crater_dome'
    ? `${Math.round(cursorInfo.dir[0] * 250)}:${Math.round(cursorInfo.dir[1] * 250)}:${Math.round(cursorInfo.dir[2] * 250)}`
    : null;

  const detectedCraterPreview = useMemo(() => {
    if (!craterCacheKey || !cursorInfo) return null;
    return detectCraterFootprintAtDir(cursorInfo.dir, fieldCtx, liveResolvedR);
  }, [craterCacheKey, fieldCtx, liveResolvedR]);

  const domeHostility = useMemo(
    () => evaluateDomeHostilityAndTech(cell, body, state, player.unlockedTechs),
    [cell, body, state, player.unlockedTechs]
  );

  const provisionalDomeMetrics = useMemo(() => {
    if (!effectiveEditMode || !isDomeTool || !cursorInfo) return null;
    const isCrater = subVariant === 'crater_dome';
    const rM = isCrater && detectedCraterPreview ? detectedCraterPreview.radiusM : domeRadiusM;
    return computeDomeMetrics(
      {
        radiusRad: rM / liveResolvedR,
        subVariant,
        domeHeightM,
        craterDepthM: isCrater ? detectedCraterPreview?.depthBelowM : undefined,
      },
      cell,
      body,
      state,
      liveResolvedR
    );
  }, [effectiveEditMode, isDomeTool, cursorInfo, subVariant, detectedCraterPreview, domeRadiusM, liveResolvedR, domeHeightM, cell, body, state]);

  // Universal live 3D build holograms (Green = valid, Red = blocked) for ALL buildings & districts!
  const displayCitySites = useMemo(() => {
    if (
      !effectiveEditMode ||
      !cursorInfo ||
      isRoadTool ||
      isUtilityTool ||
      isBulldozeTool ||
      isTerraformTool ||
      isEditTool ||
      !hoveredEval
    ) {
      return roadNet.citySites;
    }
    const isOk = isDomeTool ? hoveredEval.suitable && domeHostility.unlocked : hoveredEval.suitable;
    const buildState = isOk ? ('hologram_ok' as const) : ('hologram_bad' as const);
    const dir = cursorInfo.dir;
    if (isDomeTool) {
      const isCrater = subVariant === 'crater_dome';
      const rRad = isCrater && detectedCraterPreview
        ? detectedCraterPreview.radiusM / liveResolvedR
        : radiusRad;
      return [
        ...roadNet.citySites,
        {
          dir,
          lat: 0,
          lon: 0,
          coreRadius: rRad,
          suburbRadius: rRad,
          radiusRad: rRad,
          seed: 0.42,
          isDomed: true,
          isDomeShell: true,
          domeColorHex,
          domeHeightM,
          domeTier01: domeHostility.tier01,
          isFlatTopDome: isCrater,
          buildState,
          name: 'Provisional Dome',
        },
      ];
    }
    const lmMap: Partial<Record<SurfacePinKind, number>> = {
      university: 1,
      data_center: 2,
      trade_exchange: 3,
      alloy_foundry: 4,
      electronics_fab: 5,
      polymer_plant: 6,
      deep_mine: 7,
      seaport: 8,
      planetary_capital: 9,
      fission_plant: 10,
      fusion_plant: 11,
      oxygen_plant: 17,
      floating_farm: 12,
      floating_residence: 13,
      floating_factory: 14,
      oil_rig: 15,
      tidal_platform: 16,
    };
    const lm = lmMap[selectedPinKind];
    if (lm) {
      const padR = 190 / liveResolvedR;
      return [
        ...roadNet.citySites,
        {
          dir,
          lat: 0,
          lon: 0,
          coreRadius: 0,
          suburbRadius: padR,
          radiusRad: padR,
          seed: 0.37,
          isFloating: isFloatingWaterPinKind(selectedPinKind) || cell.isOcean,
          landmarkType: lm as 1,
          buildState,
          name: 'Preview',
        },
      ];
    }
    if (selectedPinKind === 'spaceport' || selectedPinKind === 'landing_pad') {
      const isPad = selectedPinKind === 'landing_pad';
      const padRadM = isPad ? 180 : 360;
      return [
        ...roadNet.citySites,
        {
          dir,
          lat: 0,
          lon: 0,
          coreRadius: (isPad ? 120 : 220) / liveResolvedR,
          suburbRadius: (isPad ? 340 : 720) / liveResolvedR,
          radiusRad: (isPad ? 340 : 720) / liveResolvedR,
          seed: 0.33,
          hasSpaceport: true,
          spaceportPos: dir,
          spaceportRadius: padRadM / liveResolvedR,
          buildState,
          name: isPad ? 'Landing Pad Preview' : 'Spaceport Preview',
        },
      ];
    }
    if (
      selectedPinKind === 'downtown_seed' &&
      !body.isHomeworld &&
      !cell.surfacePins?.some((p) => p.kind === 'downtown_seed' && !p.isDraft)
    ) {
      const outpostR = 210 / liveResolvedR;
      return [
        ...roadNet.citySites,
        {
          dir,
          lat: 0,
          lon: 0,
          coreRadius: 0,
          suburbRadius: outpostR,
          radiusRad: outpostR,
          seed: 0.41,
          isFloating: cell.isOcean,
          landmarkType: 18 as const,
          buildState,
          name: 'Initial Outpost Preview',
        },
      ];
    }
    const paintZone =
      selectedPinKind === 'agriculture_brush'
        ? ('agri' as const)
        : selectedPinKind === 'solar_brush'
          ? ('solar' as const)
          : selectedPinKind === 'mining_rig'
            ? ('mine' as const)
            : selectedPinKind === 'residential_brush'
              ? ('suburb' as const)
              : selectedPinKind === 'industrial_brush'
                ? ('industrial' as const)
                : undefined;
    return [
      ...roadNet.citySites,
      {
        dir,
        lat: 0,
        lon: 0,
        coreRadius: selectedPinKind === 'downtown_seed' ? radiusRad : 0,
        suburbRadius: selectedPinKind === 'downtown_seed' ? radiusRad * 1.45 : radiusRad,
        radiusRad,
        seed: 0.41,
        paintZone,
        buildState,
        name: 'Preview',
      },
    ];
  }, [
    effectiveEditMode,
    cursorInfo,
    isRoadTool,
    isUtilityTool,
    isBulldozeTool,
    isTerraformTool,
    isEditTool,
    hoveredEval,
    isDomeTool,
    domeHostility.unlocked,
    domeHostility.tier01,
    subVariant,
    detectedCraterPreview,
    liveResolvedR,
    radiusRad,
    domeColorHex,
    domeHeightM,
    roadNet.citySites,
    selectedPinKind,
    body.isHomeworld,
    cell.surfacePins,
    cell.isOcean,
  ]);

  const activeBridgeLabel =
    SIMCITY_BRIDGE_STYLES.find((b) => b.id === bridgeStyle)?.short ?? 'Cable';

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 z-50 bg-[#02050c] overflow-hidden select-none"
      data-road-draft-active={draftRoadPoints.length > 0 ? 'true' : undefined}
      data-simcity-build-mode={effectiveEditMode ? 'true' : undefined}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Unified Stage 5 WebGPU Terrain Canvas */}
      <div
        className={cx(
          'absolute inset-0',
          effectiveEditMode
            ? isEditTool
              ? hoveredBuilding
                ? 'cursor-pointer'
                : 'cursor-default'
              : 'cursor-crosshair'
            : 'cursor-grab'
        )}
        onWheel={() => setZoomTick((z) => z + 1)}
        onPointerDown={(e) => {
          pointerDownPosRef.current = { x: e.clientX, y: e.clientY, button: e.button };
          if (!effectiveEditMode || e.button !== 0 || isEditTool) return;
          const target = e.target as HTMLElement;
          if (target.closest('[data-terrain-hud]')) return;

          const dir = pickTerrainDir(e.clientX, e.clientY);

          // Check if grabbing an existing draft hub blueprint to drag-relocate
          if (!isBiomePaintTool && !isBulldozeTool && !isTerraformTool && !e.shiftKey) {
            const grabMaxRad = 360 / liveResolvedR;
            const draftHit = pins.find(
              (p) => p.isDraft && !isAreaMeasuredPinKind(p.kind) && angularDistRad(dir, p.localDir) <= grabMaxRad
            );
            if (draftHit) {
              draggingDraftPinIdRef.current = draftHit.id;
              return;
            }
          }

          if (isTerraformTool) {
            isPaintingRef.current = true;
            lastPaintDirRef.current = dir;
            if (terraformMode === 'level') {
              const sampledH =
                terraformLevelM ??
                terrainCanvasRef.current?.projectWorldBrushEllipse(e.clientX, e.clientY, terraformRadiusM)?.heightM ??
                0;
              activeTerraformLevelRef.current = sampledH;
              if (terraformLevelM === null) setTerraformLevelM(sampledH);
              onTerraformAtDir(body.id, cell.id, dir, terraformRadiusRad, liveResolvedR, {
                mode: 'level',
                targetHeightM: sampledH,
              });
            } else {
              onTerraformAtDir(body.id, cell.id, dir, terraformRadiusRad, liveResolvedR, {
                mode: terraformMode,
                targetHeightM: 35,
              });
            }
            return;
          }

          if (isBulldozeTool) {
            isPaintingRef.current = true;
            lastPaintDirRef.current = dir;
            onBulldozeAtDir(body.id, cell.id, dir, bulldozeRadiusM / liveResolvedR);
            return;
          }

          if (isBiomePaintTool) {
            isPaintingRef.current = true;
            lastPaintDirRef.current = dir;
            commitPinAtDir(dir, e.shiftKey);
          }
        }}
        onPointerMove={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest('[data-terrain-hud]')) return;
          const dir = pickTerrainDir(e.clientX, e.clientY);
          setCursorInfo({ x: e.clientX, y: e.clientY, dir });
          if (!effectiveEditMode) return;

          if (draggingDraftPinIdRef.current && isOwner) {
            onMoveDraftPin(body.id, cell.id, draggingDraftPinIdRef.current, dir);
            return;
          }

          if (isPaintingRef.current && isOwner) {
            const stepBase = isTerraformTool ? terraformRadiusRad : radiusRad;
            const minStepRad = Math.max(stepBase * 0.65, 220 / liveResolvedR);
            if (!lastPaintDirRef.current || angularDistRad(dir, lastPaintDirRef.current) >= minStepRad) {
              lastPaintDirRef.current = dir;
              if (isTerraformTool) {
                if (terraformMode === 'level') {
                  onTerraformAtDir(body.id, cell.id, dir, terraformRadiusRad, liveResolvedR, {
                    mode: 'level',
                    targetHeightM: activeTerraformLevelRef.current ?? terraformLevelM ?? 0,
                  });
                } else {
                  onTerraformAtDir(body.id, cell.id, dir, terraformRadiusRad, liveResolvedR, {
                    mode: terraformMode,
                    targetHeightM: 35,
                  });
                }
              } else if (isBulldozeTool) {
                onBulldozeAtDir(body.id, cell.id, dir, bulldozeRadiusM / liveResolvedR);
              } else if (isBiomePaintTool) {
                commitPinAtDir(dir, e.shiftKey);
              }
            }
          }
        }}
        onPointerUp={(e) => {
          const wasDraftDrag = Boolean(draggingDraftPinIdRef.current);
          stopDragAction();
          if (wasDraftDrag) return;
          const down = pointerDownPosRef.current;
          if (effectiveEditMode && e.button === 2 && down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) {
            if (isTerraformTool && terraformMode === 'level') {
              const info = terrainCanvasRef.current?.projectWorldBrushEllipse(
                e.clientX,
                e.clientY,
                terraformRadiusM
              );
              if (info) setTerraformLevelM(info.heightM);
              return;
            }
            if ((isRoadTool || isUtilityTool) && draftRoadPoints.length >= 2) {
              commitRoadPoints(draftRoadPoints, e.shiftKey);
            }
          }
        }}
        onPointerCancel={stopDragAction}
        onMouseLeave={() => {
          stopDragAction();
          setCursorInfo(null);
        }}
        onClick={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest('[data-terrain-hud]')) return;
          const down = pointerDownPosRef.current;
          if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 5) return;
          const rawDir = pickTerrainDir(e.clientX, e.clientY);
          if (effectiveEditMode && (isRoadTool || isUtilityTool)) {
            const prevPt = draftRoadPoints.length > 0 ? draftRoadPoints[draftRoadPoints.length - 1] : null;
            const { dir } = snapDirToNearestPin(rawDir, prevPt);
            const dupMinRad = 25 / liveResolvedR;
            setDraftRoadPoints((prev) =>
              prev.length > 0 && angularDistRad(prev[prev.length - 1], dir) < dupMinRad ? prev : [...prev, dir]
            );
            return;
          }
          // Clicking a building inspects its economics, employment & population in BOTH View and Build modes
          if (!effectiveEditMode || (!isBiomePaintTool && !isBulldozeTool && !isTerraformTool)) {
            const hit = findNearestBuildingAtDir(rawDir);
            setInspectedPinId(hit ? hit.id : null);
          }
        }}
        onDoubleClick={(e) => {
          if (!effectiveEditMode || isBiomePaintTool || isBulldozeTool || isTerraformTool || isEditTool) return;
          const target = e.target as HTMLElement;
          if (target.closest('[data-terrain-hud]')) return;
          e.preventDefault();
          const rawDir = pickTerrainDir(e.clientX, e.clientY);
          if (isRoadTool || isUtilityTool) {
            const prevPt = draftRoadPoints.length > 0 ? draftRoadPoints[draftRoadPoints.length - 1] : null;
            const { dir } = snapDirToNearestPin(rawDir, prevPt);
            const dupMinRad = 25 / liveResolvedR;
            const finalPts =
              draftRoadPoints.length > 0 && angularDistRad(draftRoadPoints[draftRoadPoints.length - 1], dir) < dupMinRad
                ? draftRoadPoints
                : [...draftRoadPoints, dir];
            commitRoadPoints(finalPts, e.shiftKey);
            return;
          }
          commitPinAtDir(rawDir, e.shiftKey);
        }}
      >
        <TerrainViewportCanvas
          ref={terrainCanvasRef}
          planet={source.planet}
          moon={source.moon}
          params={planetParams}
          palette={visualPalette}
          skyZenithHex={body.pressureBar > 0.08 ? '#0a1f3d' : '#02040a'}
          skyHorizonHex={body.pressureBar > 0.08 ? '#6da0d4' : '#121824'}
          cloudCoverage={body.pressureBar > 0.15 ? 0.3 : 0}
          initialCoords={{ lat: entryCoordsRef.current.lat, lon: entryCoordsRef.current.lon }}
          initialOrbitDistM={2200}
          cameraMode={cameraMode}
          pressureBar={body.pressureBar}
          colonyDesignation="Colony"
          colonyPopulation={Math.max(25_000, cityOverview.population)}
          colonyTechLevel={(() => {
            if (!body.isHomeworld) {
              const civic = cell.surfacePins?.find((p) => p.kind === 'downtown_seed' && !p.isDraft);
              if (civic) {
                return computeCivicCoreVisualProfile(civic, cell, body, cityOverview.population).densityTechLevel;
              }
            }
            return growthProfile.effectiveTechLevel;
          })()}
          empireColor={owner?.colorHex ?? player.colorHex}
          citySites={displayCitySites}
          roadSegments={combinedRoadSegments}
          interCityRoadCount={combinedInterRoadCount}
          onCenterDirChange={handleCenterDirChange}
          flattenPads={flattenPads}
          archStyleOverride={effectiveArchTheme}
          densityScaleOverride={effectiveDensityScaleOverride}
          disableLeftDrag={effectiveEditMode && (isBiomePaintTool || isBulldozeTool || isTerraformTool)}
          active
          className="w-full h-full block"
        />
      </div>

      {/* Live Cursor Reticle & Cost/Suitability Tooltip */}
      {effectiveEditMode && cursorInfo && !isEditTool && (
        <div className="pointer-events-none fixed z-[60]" style={{ left: cursorInfo.x, top: cursorInfo.y }}>
          {isTerraformTool ? (
            <>
              <div
                className={cx(
                  '-translate-x-1/2 -translate-y-1/2 rounded-full border-2 flex items-center justify-center',
                  !canAffordTerraform
                    ? 'border-danger bg-danger/20'
                    : terraformMode === 'raise'
                      ? 'border-ok bg-ok/15'
                      : terraformMode === 'lower'
                        ? 'border-cyan-400 bg-cyan-400/15'
                        : 'border-amber-400 bg-amber-500/15'
                )}
                style={{
                  width: projectedBrush?.widthPx ?? Math.max(20, Math.round(52 * brushMult)),
                  height: projectedBrush?.heightPx ?? Math.max(20, Math.round(52 * brushMult)),
                }}
              >
                <div className="size-1 rounded-full bg-white/85" />
              </div>
              <div className="ml-6 -mt-8 px-2 py-1 rounded-sm border border-amber-400/50 bg-[rgb(6_10_18/0.94)] font-mono text-[9.5px] whitespace-nowrap shadow-zk-2 flex flex-col gap-0.5">
                <div className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                  <Mountain className="size-2.5" />
                  Terraform ·{' '}
                  {terraformMode === 'raise'
                    ? 'Raise (+35m)'
                    : terraformMode === 'lower'
                      ? 'Lower (-35m)'
                      : terraformLevelM !== null
                        ? `Level (${terraformLevelM >= 0 ? '+' : ''}${Math.round(terraformLevelM)}m)`
                        : 'Level (R-click pick)'}{' '}
                  · {terraformRadiusM}m
                </div>
                <ResourceCostStrip cost={terraformCost} resources={localAvailResources} iconSize={9.5} />
                <div className="text-[8px] text-ink-3">
                  {terraformMode === 'level'
                    ? 'R-click: pick elevation · L-click/drag: level · Shift+Scroll=Size'
                    : 'Click or drag to sculpt terrain · Shift+Scroll=Size'}
                </div>
              </div>
            </>
          ) : isBulldozeTool ? (
            <div
              className="-translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-danger bg-danger/15 flex items-center justify-center"
              style={{
                width: projectedBrush?.widthPx ?? Math.max(18, Math.round(40 * brushMult)),
                height: projectedBrush?.heightPx ?? Math.max(18, Math.round(40 * brushMult)),
              }}
            >
              <div className="size-1 rounded-full bg-danger" />
            </div>
          ) : (isRoadTool || isUtilityTool) && snappedCursor ? (
            <>
              <div
                className={cx(
                  '-translate-x-1/2 -translate-y-1/2 rounded-full border-2',
                  roadValidation && !roadValidation.valid
                    ? 'border-danger bg-danger/25'
                    : snappedCursor.snappedLabel
                      ? 'border-accent bg-accent/25'
                      : isUtilityTool
                        ? utilityKind === 'oxygen_pipe'
                          ? 'border-cyan-400 bg-cyan-400/20'
                          : 'border-yellow-400 bg-yellow-400/20'
                        : 'border-amber-400 bg-amber-400/20'
                )}
                style={{ width: snappedCursor.snappedLabel ? 28 : 20, height: snappedCursor.snappedLabel ? 28 : 20 }}
              />
              <div className="ml-6 -mt-8 px-2 py-1 rounded-sm border border-rim bg-[rgb(6_10_18/0.92)] font-mono text-[9.5px] whitespace-nowrap shadow-zk-2">
                <div
                  className={cx(
                    'font-semibold',
                    roadValidation && !roadValidation.valid
                      ? 'text-danger'
                      : isUtilityTool
                        ? utilityKind === 'oxygen_pipe'
                          ? 'text-cyan-300'
                          : 'text-yellow-300'
                        : 'text-amber-300'
                  )}
                >
                  {isUtilityTool
                    ? `${utilityKind === 'oxygen_pipe' ? 'O₂ Pipeline' : 'Power Line'} · ${utilityUnderground ? 'Underground' : 'Surface'}`
                    : `${activeRoadSpec.label} · ${roadElevationMode === 'bridge' ? `Bridge (${activeBridgeLabel})` : roadElevationMode === 'tunnel' ? 'Tunnel' : 'Ground'} · ${roadCurveMode === 'curved' ? 'Curved' : 'Straight'}`}
                  {snappedCursor.snappedLabel && <span className="text-accent ml-1.5">· Snap: {snappedCursor.snappedLabel}</span>}
                </div>
                {roadValidation && !roadValidation.valid ? (
                  <div className="text-[8.5px] text-danger mt-0.5">{roadValidation.reason}</div>
                ) : (
                  <div className="text-[8.5px] text-ink-3 mt-0.5">
                    Click waypoints · dbl-click/Enter to build · Shift for blueprint
                  </div>
                )}
              </div>
            </>
          ) : hoveredEval ? (
            <>
              <div
                className={cx(
                  '-translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-colors flex items-center justify-center',
                  hoveredEval.suitable ? (canAffordActive ? 'border-ok bg-ok/15' : 'border-warn bg-warn/15') : 'border-danger bg-danger/20'
                )}
                style={{
                  width: isBiomePaintTool || isScalableHubTool
                    ? (projectedBrush?.widthPx ?? Math.max(20, Math.round(52 * brushMult)))
                    : 34,
                  height: isBiomePaintTool || isScalableHubTool
                    ? (projectedBrush?.heightPx ?? Math.max(20, Math.round(52 * brushMult)))
                    : 34,
                }}
              >
                {(isBiomePaintTool || isScalableHubTool) && <div className="size-1 rounded-full bg-white/85" />}
              </div>
              <div className="ml-6 -mt-8 px-2 py-1.5 rounded-sm border border-rim bg-[rgb(6_10_18/0.95)] font-mono text-[9.5px] whitespace-nowrap shadow-zk-2 flex flex-col gap-1">
                {isDomeTool && provisionalDomeMetrics ? (
                  <>
                    <div className="flex items-center justify-between gap-3">
                      <span className={hoveredEval.suitable && domeHostility.unlocked ? 'text-signal font-semibold' : 'text-danger font-semibold'}>
                        {provisionalDomeMetrics.isCraterDome ? 'Crater Dome (Flat-Top)' : 'Pressurized Dome'} · T{provisionalDomeMetrics.tier}
                      </span>
                      <span className="text-ink-2 zk-num">
                        {provisionalDomeMetrics.volumeKm3.toFixed(3)} km³
                      </span>
                    </div>
                    <div className="text-[8.5px] text-ink-2">
                      r {provisionalDomeMetrics.radiusM}m · h {provisionalDomeMetrics.heightAboveM}m
                      {provisionalDomeMetrics.isCraterDome && ` · bowl ${provisionalDomeMetrics.depthBelowM}m`}
                      {' · '}
                      <span className={hoveredEval.suitable && domeHostility.unlocked ? 'text-ok' : 'text-danger'}>
                        {domeHostility.unlocked ? hoveredEval.reason : (domeHostility.reason ?? 'Tech locked')}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-[8.5px] border-t border-line/70 pt-0.5">
                      <span className="text-ink">
                        {provisionalDomeMetrics.atmosphere.domePressureAtm.toFixed(2)} atm
                      </span>
                      <span className="text-ok">
                        O₂ {provisionalDomeMetrics.atmosphere.domePpO2Atm.toFixed(2)} / N₂ {provisionalDomeMetrics.atmosphere.domePpN2Atm.toFixed(2)}
                      </span>
                      <span className="text-warn">
                        ⚡ -{provisionalDomeMetrics.energyUpkeepPerMo.toFixed(2)} · O₂ -{provisionalDomeMetrics.oxygenUpkeepPerMo.toFixed(2)}/mo
                      </span>
                    </div>
                  </>
                ) : (
                  <div className={hoveredEval.suitable ? 'text-ok font-semibold' : 'text-danger font-semibold'}>
                    {activeSpec.label} · {hoveredEval.reason}
                    {isBiomePaintTool && <span className="text-ink-3 ml-1">({activeAreaKm2.toFixed(1)} km²)</span>}
                    {isScalableHubTool && (
                      <span className="text-ink-3 ml-1">
                        ({isDomeTool ? domeRadiusM : civicRadiusM}m · {activeAreaKm2.toFixed(1)} km²)
                      </span>
                    )}
                    {hoveredEval.sitingBonusPct && hoveredEval.sitingBonusPct > 0 && (
                      <span className="ml-1.5 px-1 rounded-xs border border-ok/45 bg-ok/15 text-ok text-[8px]">
                        +{hoveredEval.sitingBonusPct}% {hoveredEval.sitingBonusReason}
                      </span>
                    )}
                  </div>
                )}
                <ResourceCostStrip cost={activeCost} resources={localAvailResources} iconSize={9.5} />
                <div className="text-[8px] text-ink-3">
                  {isBiomePaintTool
                    ? 'Drag to paint · Shift+Scroll=Size · Shift=Blueprint'
                    : isScalableHubTool
                      ? 'Dbl-click to build · Shift+Scroll=Size · Shift=Blueprint'
                      : 'Dbl-click to build · Shift=Blueprint'}
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* Building Hover & Click Economics / Employment / Population Tooltip (BOTH View & Build Modes) */}
      {activeTooltipPin && activeTooltipStats && (inspectedBuilding || (hoveredBuilding && cursorInfo)) && (
        <div
          data-terrain-hud
          data-building-tooltip
          className={cx(
            'fixed z-[62] zk-glass rounded-md border border-rim bg-[rgb(6_10_18/0.94)] backdrop-blur-md shadow-zk-2 p-2.5 flex flex-col gap-1.5 font-mono text-[9.5px]',
            inspectedBuilding
              ? effectiveEditMode
                ? 'pointer-events-auto right-3 top-16 w-[280px] max-h-[calc(100vh-140px)] overflow-y-auto'
                : 'pointer-events-auto right-3 top-16 w-[256px]'
              : 'pointer-events-none w-[256px]'
          )}
          style={
            inspectedBuilding || !cursorInfo
              ? undefined
              : {
                  left: Math.min(window.innerWidth - 272, cursorInfo.x + 18),
                  top: Math.max(60, Math.min(window.innerHeight - 230, cursorInfo.y - 12)),
                }
          }
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-ink truncate">{activeTooltipStats.title}</div>
              <div className="text-[8px] uppercase text-ink-3 tracking-wider">
                {activeTooltipStats.subtitle} · {activeTooltipStats.styleLabel}
              </div>
              {(activeTooltipStats.connectivity || activeTooltipStats.sitingBonusPct) && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  {activeTooltipStats.connectivity && activeTooltipStats.connectivity.badges.length === 0 ? (
                    <span className="text-[7px] px-1 rounded-xs border border-ok/40 bg-ok/10 text-ok uppercase">
                      Connected {Math.round(activeTooltipStats.connectivity.connectivityMult * 100)}%
                    </span>
                  ) : (
                    activeTooltipStats.connectivity?.badges.map((b) => (
                      <span
                        key={b}
                        className="text-[7px] px-1 rounded-xs border border-warn/45 bg-warn/15 text-warn uppercase"
                      >
                        {b}
                      </span>
                    ))
                  )}
                  {activeTooltipStats.sitingBonusPct && activeTooltipStats.sitingBonusPct > 0 && (
                    <span
                      title={activeTooltipStats.sitingBonusReason}
                      className="text-[7px] px-1 rounded-xs border border-ok/45 bg-ok/15 text-ok uppercase"
                    >
                      +{activeTooltipStats.sitingBonusPct}% Siting
                    </span>
                  )}
                  {activeTooltipStats.status === 'Built' &&
                    (activeTooltipStats.jobsRequired ?? 0) > 0 &&
                    activeTooltipStats.staffingPct === 0 && (
                      <span className="text-[7px] px-1 rounded-xs border border-danger/55 bg-danger/20 text-danger uppercase">
                        Unstaffed · 0% Output
                      </span>
                    )}
                  {activeTooltipStats.status === 'Built' &&
                    (activeTooltipStats.jobsRequired ?? 0) > 0 &&
                    activeTooltipStats.staffingPct > 0 &&
                    activeTooltipStats.staffingPct < 100 && (
                      <span className="text-[7px] px-1 rounded-xs border border-warn/50 bg-warn/15 text-warn uppercase">
                        Understaffed {activeTooltipStats.staffingPct}%
                      </span>
                    )}
                </div>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <span
                className={cx(
                  'px-1.5 py-0.5 rounded-xs border text-[7.5px] uppercase',
                  activeTooltipStats.status === 'Built'
                    ? 'border-ok/45 bg-ok/15 text-ok'
                    : activeTooltipStats.status === 'Constructing'
                      ? 'border-warn/45 bg-warn/15 text-warn'
                      : activeTooltipStats.status === 'Draft Blueprint'
                        ? 'border-signal/45 bg-signal/15 text-signal'
                        : 'border-line bg-fill-2 text-ink-2'
                )}
              >
                {activeTooltipStats.status === 'Constructing'
                  ? `${activeTooltipStats.statusDays}d`
                  : activeTooltipStats.status}
              </span>
              {inspectedBuilding && (
                <button
                  type="button"
                  aria-label="Close building tooltip"
                  onClick={() => setInspectedPinId(null)}
                  className="p-0.5 rounded-xs text-ink-3 hover:text-ink hover:bg-fill-2 cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          </div>

          <div className={activeTooltipStats.tracksPopulation ? 'grid grid-cols-3 gap-1' : 'grid grid-cols-2 gap-1'}>
            {activeTooltipStats.tracksPopulation && (
              <div className="rounded-xs border border-line bg-fill-1 px-1.5 py-1">
                <div className="flex items-center gap-0.5 text-[7px] uppercase text-ink-3">
                  <Users className="size-2.5 text-teal-400" />
                  Pop Impact
                </div>
                <div className="text-ok font-semibold zk-num truncate">{activeTooltipStats.populationLabel}</div>
                <div className="text-[7px] text-ink-3 zk-num truncate">
                  Cap {activeTooltipStats.popCapLabel} · {activeTooltipStats.popShareLabel}
                </div>
              </div>
            )}
            <div className="rounded-xs border border-line bg-fill-1 px-1.5 py-1">
              <div className="flex items-center gap-0.5 text-[7px] uppercase text-ink-3">
                <Briefcase className="size-2.5 text-amber-400" />
                Jobs
              </div>
              <div className="text-ink font-semibold zk-num truncate">
                {activeTooltipStats.employmentLabel}
              </div>
              <div className="text-[7px] text-ink-3 zk-num truncate">
                {activeTooltipStats.jobsRequired !== undefined && activeTooltipStats.jobsRequired > 0
                  ? `${Math.round((activeTooltipStats.jobsFilled ?? 0) / 100) / 10}K / ${Math.round(activeTooltipStats.jobsRequired / 100) / 10}K · ${activeTooltipStats.staffingPct}%`
                  : `${activeTooltipStats.employmentShareLabel} · ${activeTooltipStats.staffingPct}% staffed`}
              </div>
            </div>
            <div className="rounded-xs border border-line bg-fill-1 px-1.5 py-1">
              <div className="text-[7px] uppercase text-ink-3">GDP Impact</div>
              <div className="text-ok font-semibold zk-num truncate">{activeTooltipStats.gdpLabel}</div>
              <div className="text-[7px] text-ink-3 zk-num truncate">{activeTooltipStats.gdpShareLabel}</div>
            </div>
          </div>

          <div className="rounded-xs border border-line bg-fill-1 px-1.5 py-1 flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[7.5px] uppercase text-ink-3">
              <span>Economics / Mo</span>
              <span className="inline-flex items-center gap-1.5 text-ink-2">
                <span className="inline-flex items-center gap-0.5">
                  <ResourceIcon resource="energy" size={8.5} />
                  {activeTooltipStats.upkeepPowerMW}
                </span>
                <span className="inline-flex items-center gap-0.5">
                  <ResourceIcon resource="money" size={8.5} />
                  {activeTooltipStats.upkeepCredits}
                </span>
                {activeTooltipStats.upkeepLifeSupport > 0 && (
                  <span className="inline-flex items-center gap-0.5">
                    <Heart className="size-2 text-signal" />
                    {activeTooltipStats.upkeepLifeSupport}
                  </span>
                )}
              </span>
            </div>
            <ResourceFlowStrip
              inputs={activeTooltipStats.inputs}
              outputs={activeTooltipStats.outputs}
              research={activeTooltipStats.research}
              iconSize={9.5}
              splitIncomeExpenses
            />
          </div>

          {activeTooltipStats.domeMetrics && (
            <div className="rounded-xs border border-signal/40 bg-signal/10 px-1.5 py-1.5 flex flex-col gap-1">
              <div className="flex items-center justify-between text-[7.5px] uppercase text-signal font-semibold">
                <span>
                  {activeTooltipStats.domeMetrics.isCraterDome ? 'Crater Dome (Flat-Top)' : 'Pressurized Dome'} · T{activeTooltipStats.domeMetrics.tier}
                </span>
                <span className="zk-num">{activeTooltipStats.domeMetrics.volumeKm3.toFixed(3)} km³</span>
              </div>
              <div className="grid grid-cols-2 gap-1 text-[8.5px]">
                <div className="rounded-xs border border-line bg-fill-1 px-1 py-0.5">
                  <div className="text-[7px] uppercase text-ink-3">Internal Pressure</div>
                  <div className="text-ink font-semibold zk-num">
                    {activeTooltipStats.domeMetrics.atmosphere.domePressureAtm.toFixed(2)} atm
                  </div>
                </div>
                <div className="rounded-xs border border-line bg-fill-1 px-1 py-0.5">
                  <div className="text-[7px] uppercase text-ink-3">Gas Mix (O₂ / N₂)</div>
                  <div className="text-ok font-semibold zk-num">
                    {activeTooltipStats.domeMetrics.atmosphere.domePpO2Atm.toFixed(2)} / {activeTooltipStats.domeMetrics.atmosphere.domePpN2Atm.toFixed(2)}
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-between text-[8px] text-ink-2">
                <span>⚡ -{activeTooltipStats.domeMetrics.energyUpkeepPerMo.toFixed(2)}/mo (Hab)</span>
                <span>O₂ -{activeTooltipStats.domeMetrics.oxygenUpkeepPerMo.toFixed(2)}/mo (ΔppO₂)</span>
              </div>
              {activeTooltipStats.domeContents && activeTooltipStats.domeContents.length > 0 && (
                <div className="border-t border-line/60 pt-0.5 flex flex-wrap gap-1 items-center">
                  <span className="text-[7px] uppercase text-ink-3">Inside ({activeTooltipStats.domeContents.length}):</span>
                  {activeTooltipStats.domeContents.map((ct) => (
                    inspectedBuilding ? (
                      <button
                        key={ct.id}
                        type="button"
                        onClick={() => setInspectedPinId(ct.id)}
                        className="px-1 rounded-xs bg-fill-1 hover:bg-fill-2 border border-line hover:border-signal/60 text-[7.5px] text-ink hover:text-signal cursor-pointer"
                      >
                        {ct.label}
                      </button>
                    ) : (
                      <span key={ct.id} className="px-1 rounded-xs bg-fill-1 border border-line text-[7.5px] text-ink-2">
                        {ct.label}
                      </span>
                    )
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTooltipStats.insideActiveDome && (
            <div className="rounded-xs border border-ok/40 bg-ok/10 px-1.5 py-1 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2 text-[8px] text-ok uppercase">
                <span>Inside Pressurized Dome · 50% Hab Floor</span>
                {inspectedBuilding && coveringDomePin && (
                  <button
                    type="button"
                    onClick={() => setInspectedPinId(coveringDomePin.id)}
                    className="px-1.5 py-0.5 rounded-xs border border-signal/50 bg-signal/15 hover:bg-signal/25 text-signal text-[7.5px] cursor-pointer shrink-0"
                  >
                    Inspect Dome
                  </button>
                )}
              </div>
              {coveringDomeMetrics && (
                <div className="flex items-center justify-between text-[7.5px] text-ink-2 font-mono">
                  <span>{coveringDomeMetrics.atmosphere.domePressureAtm.toFixed(2)} atm · O₂ {coveringDomeMetrics.atmosphere.domePpO2Atm.toFixed(2)}</span>
                  <span>{coveringDomeMetrics.volumeKm3.toFixed(3)} km³ · ⚡-{coveringDomeMetrics.energyUpkeepPerMo.toFixed(2)} O₂-{coveringDomeMetrics.oxygenUpkeepPerMo.toFixed(2)}</span>
                </div>
              )}
            </div>
          )}

          {activeTooltipStats.civicUpgrade && (
            <div className="rounded-xs border border-accent/40 bg-accent/10 px-1.5 py-1.5 flex flex-col gap-1">
              <div className="flex items-center justify-between text-[7.5px] uppercase text-accent font-semibold">
                <span>Civic Core Tier {activeTooltipStats.civicTier ?? 1}</span>
                {activeTooltipStats.civicUpgrade.nextLabel && (
                  <span className="text-ink-2">→ {activeTooltipStats.civicUpgrade.nextLabel}</span>
                )}
              </div>
              {activeTooltipStats.civicUpgrade.nextTier && activeTooltipStats.civicUpgrade.cost ? (
                <>
                  <div className="flex items-center justify-between text-[7.5px] text-ink-2">
                    <span>
                      Pop Req: {activeTooltipStats.civicUpgrade.popRequired.toLocaleString()}
                    </span>
                    {activeTooltipStats.civicUpgrade.requiresDome && (
                      <span
                        className={
                          activeTooltipStats.civicUpgrade.hasActiveDome
                            ? 'text-ok uppercase'
                            : 'text-danger uppercase'
                        }
                      >
                        {activeTooltipStats.civicUpgrade.hasActiveDome ? 'Dome Ready' : 'Needs Dome'}
                      </span>
                    )}
                  </div>
                  <ResourceCostStrip
                    cost={activeTooltipStats.civicUpgrade.cost}
                    resources={localAvailResources}
                    iconSize={9}
                  />
                  {inspectedBuilding && onUpgradeCivicCore && (
                    <button
                      type="button"
                      disabled={!activeTooltipStats.civicUpgrade.canUpgrade}
                      onClick={() => onUpgradeCivicCore(body.id, cell.id, inspectedBuilding.id)}
                      className={cx(
                        'h-6 rounded-xs border font-mono text-[8.5px] uppercase transition-colors',
                        activeTooltipStats.civicUpgrade.canUpgrade
                          ? 'border-accent/70 bg-accent/25 hover:bg-accent/35 text-accent cursor-pointer'
                          : 'border-line bg-fill-1 text-ink-3/60 cursor-not-allowed'
                      )}
                    >
                      {activeTooltipStats.civicUpgrade.canUpgrade
                        ? `Upgrade to T${activeTooltipStats.civicUpgrade.nextTier} (${activeTooltipStats.civicUpgrade.days}d)`
                        : activeTooltipStats.civicUpgrade.reason ?? 'Requirements Not Met'}
                    </button>
                  )}
                </>
              ) : (
                <div className="text-[8px] text-ok">Maximum Civic Core tier reached</div>
              )}
            </div>
          )}

          {inspectedBuilding && effectiveEditMode && (
            <SimCityBuildingEditPanel
              pin={inspectedBuilding}
              resolvedRadiusM={liveResolvedR}
              openAirFarmLocked={requiresOxygenGrid || Boolean(cell.isIce)}
              empireColorHex={player.colorHex}
              onUpdate={(patch) => onUpdatePin(body.id, cell.id, inspectedBuilding.id, patch)}
            />
          )}

          {inspectedBuilding && effectiveEditMode && activeTooltipStats.canBulldoze && (
            <button
              type="button"
              onClick={() => {
                onBulldozePin(body.id, cell.id, inspectedBuilding.id);
                setInspectedPinId(null);
              }}
              className="h-6 rounded-xs border border-danger/45 bg-danger/15 hover:bg-danger/25 text-danger text-[9px] uppercase cursor-pointer"
            >
              {inspectedBuilding.id.startsWith('pregen-') && !inspectedBuilding.districtType
                ? 'Demolish Building'
                : 'Bulldoze (100% Refund)'}
            </button>
          )}
        </div>
      )}

      {errorToast && (
        <div
          data-terrain-hud
          role="alert"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-[70] px-3 py-1.5 rounded-md border border-danger/60 bg-[rgb(36_8_12/0.94)] font-mono text-[10px] font-semibold text-danger shadow-zk-2 pointer-events-none"
        >
          {errorToast}
        </div>
      )}

      <SimCityTopBar
        state={state}
        body={body}
        cell={cell}
        simTimeMonths={simTimeMonths}
        isPlaying={isPlaying}
        cameraMode={cameraMode}
        editMode={effectiveEditMode}
        isOwner={isOwner}
        ownerLabel={owner ? owner.shortName : 'Unclaimed'}
        canUndo={canUndo}
        onExit={onExit}
        onUndo={onUndo}
        onTogglePlay={onTogglePlay}
        onStepDay={onStepDay}
        onCommitTurn={onCommitTurn}
        onOpenSaveLoad={onOpenSaveLoad}
        showTileBorders={showTileBorders}
        onToggleTileBorders={() => setShowTileBorders((v) => !v)}
        onSetCameraMode={setCameraMode}
        onSetEditMode={(next) => {
          if (!next) {
            stopDragAction();
            setCursorInfo(null);
            setCustomizeOpen(false);
            setDraftRoadPoints([]);
          }
          setEditMode(next);
        }}
      />

      <SimCitySidebar
        state={state}
        body={body}
        cell={cell}
        pregenPins={pregenPins}
        growthProfile={growthProfile}
        connectivity={spatialConn}
        canEdit={effectiveEditMode}
        selectedPinId={inspectedPinId}
        onSelectPin={(pinId) => setInspectedPinId(pinId)}
        onFocusDir={(dir, distM) => terrainCanvasRef.current?.focusOnDir(dir, distM)}
        onBulldozePin={(pinId) => onBulldozePin(body.id, cell.id, pinId)}
        onBulldozeRoad={(roadId) => onBulldozeRoad(body.id, cell.id, roadId)}
        onBulldozeUtility={(utilId) => onBulldozeUtility(body.id, cell.id, utilId)}
      />

      {effectiveEditMode && (
        <SimCityBlueprintBar
          state={state}
          cell={cell}
          resolvedRadiusM={liveResolvedR}
          onCommit={() => onCommitBlueprints(body.id, cell.id, liveResolvedR)}
          onClear={() => onClearBlueprints(body.id, cell.id)}
        />
      )}

      {effectiveEditMode ? (
        <SimCityToolPalette
          activeTab={paletteTab}
          activeTool={activeTool}
          brushMult={brushMult}
          activeAreaKm2={activeAreaKm2}
          bulldozeRadiusM={bulldozeRadiusM}
          domeRadiusM={domeRadiusM}
          civicRadiusM={civicRadiusM}
          terraformRadiusM={terraformRadiusM}
          terraformMode={terraformMode}
          terraformLevelM={terraformLevelM}
          terraformCost={terraformCost}
          playerResources={localAvailResources}
          sitingSummary={`Output ×${cityOverview.outputMultiplier.toFixed(2)} · Flat ${cityOverview.buildableLandPct}% · ${cityOverview.settlementStyle}`}
          isCoastalOrOcean={isCoastalOrOcean}
          isHomeworld={body.isHomeworld}
          hasPlanetaryCapital={hasPlanetaryCapital}
          roadKind={roadKind}
          roadCurveMode={roadCurveMode}
          roadElevationMode={roadElevationMode}
          bridgeStyle={bridgeStyle}
          utilityKind={utilityKind}
          utilityUnderground={utilityUnderground}
          requiresOxygenGrid={requiresOxygenGrid}
          isIceTile={Boolean(cell.isIce)}
          subVariant={subVariant}
          densityCap={densityCap}
          archTheme={archTheme}
          specialization={specialization}
          customizeOpen={customizeOpen}
          draftRoadPointCount={draftRoadPoints.length}
          isOwner={isOwner}
          unlockedTechs={player.unlockedTechs}
          activeToolLabel={activeSpec.label}
          selectedBuildingLabel={
            inspectedBuilding
              ? (inspectedBuilding.label ?? SURFACE_PIN_CATALOG[inspectedBuilding.kind].label)
              : null
          }
          onClearSelection={() => setInspectedPinId(null)}
          domeHeightM={domeHeightM}
          domeColorHex={domeColorHex}
          empireColorHex={player.colorHex}
          onSetDomeHeightM={setDomeHeightM}
          onSetDomeColorHex={setDomeColorHex}
          onSelectTab={setPaletteTab}
          onSelectTool={(tool) => {
            if (tool !== activeTool) {
              setSubVariant(
                tool === 'agriculture_brush' && (requiresOxygenGrid || cell.isIce)
                  ? 'hydroponic'
                  : 'default'
              );
              setSpecialization('balanced');
            }
            setActiveTool(tool);
            if (tool !== 'road_tool' && tool !== 'utility_tool') setDraftRoadPoints([]);
            setEditMode(true);
          }}
          onSetBrushMult={setBrushMult}
          onSetTerraformMode={setTerraformMode}
          onSetRoadKind={setRoadKind}
          onSetRoadCurveMode={setRoadCurveMode}
          onSetRoadElevationMode={setRoadElevationMode}
          onSetBridgeStyle={setBridgeStyle}
          onSetUtilityKind={setUtilityKind}
          onSetUtilityUnderground={setUtilityUnderground}
          onSetSubVariant={setSubVariant}
          onSetDensityCap={(d) => {
            setDensityCap(d);
            setDensityCapTouched(true);
          }}
          onSetArchTheme={setArchTheme}
          onSetSpecialization={setSpecialization}
          onSetCustomizeOpen={setCustomizeOpen}
          onFinishRoad={() => commitRoadPoints(draftRoadPoints, false)}
          onPlaceHere={() => {
            const centerDir =
              terrainCanvasRef.current?.getCenterDir() ?? normalizeDir3(cell.localDir ?? cell.dir);
            commitPinAtDir(centerDir, false);
          }}
          onAutoExpand={() => onAutoPlacePin(body.id, cell.id, selectedPinKind)}
        />
      ) : (
        <div
          data-terrain-hud
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[55] zk-glass flex items-center gap-2.5 px-4 py-1.5 rounded-full border border-rim bg-[rgb(6_10_18/0.9)] backdrop-blur-md font-mono text-[10px] text-ink-2 whitespace-nowrap"
        >
          <span>
            {isOwner
              ? 'View Mode · Esc for Planet View'
              : `Read-Only Surface View · ${owner ? `Controlled by ${owner.name}` : 'Unclaimed Territory'} · Esc for Planet View`}
          </span>
          {isOwner && (
            <button
              type="button"
              onClick={() => setEditMode(true)}
              className="h-5 px-2 rounded-full border border-accent/65 bg-accent/20 text-accent hover:bg-accent/30 font-mono text-[9.5px] uppercase cursor-pointer"
            >
              Enter Build Mode
            </button>
          )}
        </div>
      )}
    </div>
  );
}
