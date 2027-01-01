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
import { createFieldContext, normalizeDir3 } from '../sim/planetFieldSampler';
import {
  computePinAreaKm2,
  computeSurfacePinCost,
  isAreaMeasuredPinKind,
} from '../sim/simCityEngine';
import {
  buildPregeneratedCityPins,
  buildSurfacePinRoadNetwork,
  scorePinSuitability,
  SURFACE_PIN_CATALOG,
  surfacePinsToCityPoints,
} from '../sim/surfacePins';
import type {
  GameState,
  SurfacePinKind,
  SurfaceRoadKind,
  VoronoiCell,
  WorldBody,
} from '../sim/types';
import { ResourceCostStrip } from './ResourceIcons';
import {
  SimCityBlueprintBar,
  SimCitySidebar,
  SimCityTopBar,
} from './SimCityHudOverlay';
import {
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
    isDraft: boolean
  ) => void;
  onAutoPlacePin: (bodyId: string, cellId: string, kind: SurfacePinKind) => void;
  onMoveDraftPin: (bodyId: string, cellId: string, pinId: string, newDir: [number, number, number]) => void;
  onAddRoad: (
    bodyId: string,
    cellId: string,
    points: [number, number, number][],
    roadType: SurfaceRoadKind,
    widthM: number,
    resolvedRadiusM: number,
    isDraft: boolean
  ) => void;
  onCommitBlueprints: (bodyId: string, cellId: string, resolvedRadiusM: number) => void;
  onClearBlueprints: (bodyId: string, cellId: string) => void;
  onBulldozePin: (bodyId: string, cellId: string, pinId: string) => void;
  onBulldozeRoad: (bodyId: string, cellId: string, roadId: string) => void;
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
  onAutoPlacePin,
  onMoveDraftPin,
  onAddRoad,
  onCommitBlueprints,
  onClearBlueprints,
  onBulldozePin,
  onBulldozeRoad,
  onBulldozeAtDir,
  onUndo,
  onTogglePlay,
  onStepDay,
  onCommitTurn,
  onExit,
}: DirectTerrainEditViewProps) {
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
  const [draftRoadPoints, setDraftRoadPoints] = useState<[number, number, number][]>([]);
  const [cursorInfo, setCursorInfo] = useState<{
    x: number;
    y: number;
    dir: [number, number, number];
  } | null>(null);

  const effectiveEditMode = isOwner && editMode;
  const isRoadTool = activeTool === 'road_tool';
  const isBulldozeTool = activeTool === 'bulldoze_tool';
  const isBiomePaintTool =
    !isRoadTool && !isBulldozeTool && isAreaMeasuredPinKind(activeTool);
  const selectedPinKind: SurfacePinKind = isRoadTool || isBulldozeTool ? 'dome_core' : activeTool;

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
  const radiusRad = (activeSpec.defaultRadiusM * (isBiomePaintTool ? brushMult : 1.0)) / liveResolvedR;
  const activeAreaKm2 = computePinAreaKm2(radiusRad, liveResolvedR);
  const activeCost = computeSurfacePinCost(selectedPinKind, activeAreaKm2);
  const canAffordActive = canAfford(player.resources, activeCost);

  const snapDirToNearestPin = useCallback(
    (dir: [number, number, number]): { dir: [number, number, number]; snappedLabel: string | null } => {
      const snapMaxRad = 360 / liveResolvedR;
      let bestDir = dir;
      let bestLabel: string | null = null;
      let bestDist = snapMaxRad;
      for (const p of [...pins, ...pregenPins]) {
        const d = angularDistRad(dir, p.localDir);
        if (d <= bestDist) {
          bestDist = d;
          bestDir = p.localDir;
          bestLabel = p.label ?? SURFACE_PIN_CATALOG[p.kind].label;
        }
      }
      return { dir: bestDir, snappedLabel: bestLabel };
    },
    [pins, pregenPins, liveResolvedR]
  );

  const snappedCursor = useMemo(() => {
    if (!cursorInfo || !isRoadTool) return null;
    return snapDirToNearestPin(cursorInfo.dir);
  }, [cursorInfo, isRoadTool, snapDirToNearestPin]);

  const roadNet = useMemo(() => {
    const rawSites = surfacePinsToCityPoints(body, [cell], {
      resolvedRadiusM: resolvedR,
      includePregeneratedCities: true,
      worldSeed: state.seed,
    });
    const previewRoad =
      isRoadTool && draftRoadPoints.length >= 1 && snappedCursor
        ? {
            points: [...draftRoadPoints, snappedCursor.dir],
            roadType: roadKind,
            widthM: activeRoadSpec.widthM,
          }
        : null;
    return buildSurfacePinRoadNetwork(body, cell, rawSites, resolvedR, planetParams.planetSeed, previewRoad);
  }, [body, cell, resolvedR, planetParams.planetSeed, isRoadTool, draftRoadPoints, snappedCursor, roadKind, activeRoadSpec.widthM]);

  const hoveredEval = useMemo(() => {
    if (!cursorInfo || !effectiveEditMode || isRoadTool || isBulldozeTool) return null;
    return scorePinSuitability(cursorInfo.dir, selectedPinKind, cell, body, fieldCtx);
  }, [cursorInfo, effectiveEditMode, isRoadTool, isBulldozeTool, selectedPinKind, cell, body, fieldCtx]);

  const pickTerrainDir = (clientX: number, clientY: number): [number, number, number] => {
    const picked = terrainCanvasRef.current?.pickScreenToDir(clientX, clientY);
    if (picked) return picked;
    const center = terrainCanvasRef.current?.getCenterDir();
    if (center) return center;
    return normalizeDir3(cell.localDir ?? cell.dir);
  };

  const commitPinAtDir = (dir: [number, number, number], isDraft: boolean) => {
    if (!isOwner || isRoadTool || isBulldozeTool) return;
    onPlacePin(body.id, cell.id, selectedPinKind, dir, radiusRad, liveResolvedR, isDraft);
  };

  const commitRoadPoints = useCallback(
    (pts: [number, number, number][], isDraft: boolean) => {
      if (!isOwner || pts.length < 2) {
        setDraftRoadPoints([]);
        return;
      }
      onAddRoad(body.id, cell.id, pts, roadKind, activeRoadSpec.widthM, liveResolvedR, isDraft);
      setDraftRoadPoints([]);
    },
    [isOwner, onAddRoad, body.id, cell.id, roadKind, activeRoadSpec.widthM, liveResolvedR]
  );

  // Hotkeys: `Esc` -> cancel road draft, else Build -> View Mode; `B` -> Build Mode; `X` -> Bulldoze; `Ctrl+Z` -> Undo
  useEffect(() => {
    if (!isOwner) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;

      if (e.key === 'Escape' && !e.repeat) {
        if (draftRoadPoints.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          setDraftRoadPoints([]);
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
      if (!e.ctrlKey && !e.metaKey && (e.key === 'x' || e.key === 'X')) {
        setActiveTool('bulldoze_tool');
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
  }, [isOwner, effectiveEditMode, draftRoadPoints, commitRoadPoints, onUndo]);

  const stopDragAction = () => {
    isPaintingRef.current = false;
    lastPaintDirRef.current = null;
    draggingDraftPinIdRef.current = null;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#02050c] overflow-hidden select-none"
      data-road-draft-active={draftRoadPoints.length > 0 ? 'true' : undefined}
      data-simcity-build-mode={effectiveEditMode ? 'true' : undefined}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Unified Stage 5 WebGPU Terrain Canvas */}
      <div
        className={cx('absolute inset-0', effectiveEditMode ? 'cursor-crosshair' : 'cursor-grab')}
        onPointerDown={(e) => {
          pointerDownPosRef.current = { x: e.clientX, y: e.clientY, button: e.button };
          if (!effectiveEditMode || e.button !== 0) return;
          const target = e.target as HTMLElement;
          if (target.closest('[data-terrain-hud]')) return;

          const dir = pickTerrainDir(e.clientX, e.clientY);

          // Check if grabbing an existing draft hub blueprint to drag-relocate
          if (!isBiomePaintTool && !isBulldozeTool && !e.shiftKey) {
            const grabMaxRad = 360 / liveResolvedR;
            const draftHit = pins.find(
              (p) => p.isDraft && !isAreaMeasuredPinKind(p.kind) && angularDistRad(dir, p.localDir) <= grabMaxRad
            );
            if (draftHit) {
              draggingDraftPinIdRef.current = draftHit.id;
              return;
            }
          }

          if (isBulldozeTool) {
            isPaintingRef.current = true;
            lastPaintDirRef.current = dir;
            onBulldozeAtDir(body.id, cell.id, dir, Math.max(radiusRad, 450 / liveResolvedR));
            return;
          }

          if (isBiomePaintTool) {
            isPaintingRef.current = true;
            lastPaintDirRef.current = dir;
            commitPinAtDir(dir, e.shiftKey);
          }
        }}
        onPointerMove={(e) => {
          if (!effectiveEditMode) return;
          const dir = pickTerrainDir(e.clientX, e.clientY);
          setCursorInfo({ x: e.clientX, y: e.clientY, dir });

          if (draggingDraftPinIdRef.current && isOwner) {
            onMoveDraftPin(body.id, cell.id, draggingDraftPinIdRef.current, dir);
            return;
          }

          if (isPaintingRef.current && isOwner) {
            const minStepRad = Math.max(radiusRad * 0.65, 220 / liveResolvedR);
            if (!lastPaintDirRef.current || angularDistRad(dir, lastPaintDirRef.current) >= minStepRad) {
              lastPaintDirRef.current = dir;
              if (isBulldozeTool) {
                onBulldozeAtDir(body.id, cell.id, dir, Math.max(radiusRad, 450 / liveResolvedR));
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
          if (effectiveEditMode && isRoadTool && e.button === 2 && draftRoadPoints.length >= 2) {
            const down = pointerDownPosRef.current;
            if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) {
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
          if (!effectiveEditMode || !isRoadTool) return;
          const target = e.target as HTMLElement;
          if (target.closest('[data-terrain-hud]')) return;
          const down = pointerDownPosRef.current;
          if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 5) return;
          const { dir } = snapDirToNearestPin(pickTerrainDir(e.clientX, e.clientY));
          const dupMinRad = 25 / liveResolvedR;
          setDraftRoadPoints((prev) =>
            prev.length > 0 && angularDistRad(prev[prev.length - 1], dir) < dupMinRad ? prev : [...prev, dir]
          );
        }}
        onDoubleClick={(e) => {
          if (!effectiveEditMode || isBiomePaintTool || isBulldozeTool) return;
          const target = e.target as HTMLElement;
          if (target.closest('[data-terrain-hud]')) return;
          e.preventDefault();
          const rawDir = pickTerrainDir(e.clientX, e.clientY);
          if (isRoadTool) {
            const { dir } = snapDirToNearestPin(rawDir);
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
          initialCoords={{ lat: cell.lat, lon: cell.lon }}
          initialOrbitDistM={2200}
          cameraMode={cameraMode}
          pressureBar={body.pressureBar}
          colonyDesignation="Colony"
          colonyPopulation={Math.max(
            1e6,
            [...pins, ...pregenPins].reduce((sum, p) => sum + p.deltaPopCap, 0)
          )}
          colonyTechLevel={0.65}
          empireColor={owner?.colorHex ?? player.colorHex}
          citySites={roadNet.citySites}
          roadSegments={roadNet.roadSegments}
          interCityRoadCount={roadNet.interCityRoadCount}
          disableLeftDrag={effectiveEditMode && (isBiomePaintTool || isBulldozeTool)}
          active
          className="w-full h-full block"
        />
      </div>

      {/* Live Cursor Reticle & Cost/Suitability Tooltip */}
      {effectiveEditMode && cursorInfo && (
        <div className="pointer-events-none fixed z-[60]" style={{ left: cursorInfo.x, top: cursorInfo.y }}>
          {isBulldozeTool ? (
            <div className="-translate-x-1/2 -translate-y-1/2 size-10 rounded-full border-2 border-danger bg-danger/20" />
          ) : isRoadTool && snappedCursor ? (
            <>
              <div
                className={cx(
                  '-translate-x-1/2 -translate-y-1/2 rounded-full border-2',
                  snappedCursor.snappedLabel ? 'border-accent bg-accent/25' : 'border-amber-400 bg-amber-400/20'
                )}
                style={{ width: snappedCursor.snappedLabel ? 28 : 20, height: snappedCursor.snappedLabel ? 28 : 20 }}
              />
              <div className="ml-6 -mt-8 px-2 py-1 rounded-sm border border-rim bg-[rgb(6_10_18/0.92)] font-mono text-[9.5px] whitespace-nowrap shadow-zk-2">
                <div className="text-amber-300 font-semibold">
                  Road ({activeRoadSpec.label})
                  {snappedCursor.snappedLabel && <span className="text-accent ml-1.5">· Snap: {snappedCursor.snappedLabel}</span>}
                </div>
                <div className="text-[8.5px] text-ink-3 mt-0.5">
                  Click waypoints · dbl-click/Enter to build · Shift for blueprint
                </div>
              </div>
            </>
          ) : hoveredEval ? (
            <>
              <div
                className={cx(
                  '-translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-colors',
                  hoveredEval.suitable ? (canAffordActive ? 'border-ok bg-ok/20' : 'border-warn bg-warn/20') : 'border-danger bg-danger/25'
                )}
                style={{
                  width: isBiomePaintTool ? Math.round(52 * brushMult) : 34,
                  height: isBiomePaintTool ? Math.round(52 * brushMult) : 34,
                }}
              />
              <div className="ml-6 -mt-8 px-2 py-1 rounded-sm border border-rim bg-[rgb(6_10_18/0.94)] font-mono text-[9.5px] whitespace-nowrap shadow-zk-2 flex flex-col gap-0.5">
                <div className={hoveredEval.suitable ? 'text-ok font-semibold' : 'text-danger font-semibold'}>
                  {activeSpec.label} · {hoveredEval.reason}
                  {isBiomePaintTool && <span className="text-ink-3 ml-1">({activeAreaKm2.toFixed(1)} km²)</span>}
                </div>
                <ResourceCostStrip cost={activeCost} resources={player.resources} iconSize={9.5} />
                <div className="text-[8px] text-ink-3">
                  {isBiomePaintTool ? 'Drag to paint · Shift=Blueprint' : 'Dbl-click to build · Shift=Blueprint'}
                </div>
              </div>
            </>
          ) : null}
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
        onSetCameraMode={setCameraMode}
        onSetEditMode={(next) => {
          if (!next) {
            stopDragAction();
            setCursorInfo(null);
            setDraftRoadPoints([]);
          }
          setEditMode(next);
        }}
      />

      <SimCitySidebar
        body={body}
        cell={cell}
        pregenPins={pregenPins}
        canEdit={effectiveEditMode}
        onFocusDir={(dir, distM) => terrainCanvasRef.current?.focusOnDir(dir, distM)}
        onBulldozePin={(pinId) => onBulldozePin(body.id, cell.id, pinId)}
        onBulldozeRoad={(roadId) => onBulldozeRoad(body.id, cell.id, roadId)}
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
          roadKind={roadKind}
          draftRoadPointCount={draftRoadPoints.length}
          isOwner={isOwner}
          unlockedTechs={player.unlockedTechs}
          activeToolLabel={activeSpec.label}
          onSelectTab={setPaletteTab}
          onSelectTool={(tool) => {
            setActiveTool(tool);
            if (tool !== 'road_tool') setDraftRoadPoints([]);
            setEditMode(true);
          }}
          onSetBrushMult={setBrushMult}
          onSetRoadKind={setRoadKind}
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
