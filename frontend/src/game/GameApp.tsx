/**
 * Zook Astro: Early Space Age — Full-Bleed Grand Strategy Game Shell
 *
 * 100vw × 100vh edge-to-edge 3D canvas with collapsible floating HUD:
 * - Top bar: icon-only resources + System/Surface & 3D/2D + WEGO/RTwP
 * - Left slim icon rail + single dismissible floating tool drawer (incl. 3 designers)
 * - Bottom-left contextual selection card (hidden when nothing is selected)
 * - Bottom-center orbital/aerostat pill strip with control-share bar
 * - Bottom-right compact map-mode icon dock
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Minimize2 } from 'lucide-react';
import type { System3DScaleMode } from '../components/stargen/generation/system3DLayoutGen';
import type { System3DCameraPreset } from '../components/stargen/rendering/SystemScene3D';
import {
  SURFACE_OVERLAY_FLAGS,
  type SurfaceDisplayLayer,
} from '../components/stargen/surface/data/surfaceDisplayState';
import type { SurfaceGlobeLightingPreset } from '../components/stargen/surface/rendering/SurfaceGlobe3D';
import type { ContinuousSimFrame } from '../sim/continuousFrame';
import { canFleetMoveToBody } from './sim/habitabilityRules';
import { createInitialGameState, type CustomEmpireSetup } from './sim/initialState';
import { DAYS_PER_MONTH } from '../sim/propulsion';
import {
  cancelOrderWithRefund,
  destroyDistrictWithRefund,
  queueOrderWithUpfrontCost,
  renameTile,
  replaceDistrictWithRefund,
} from './sim/orderEscrow';
import {
  applyRtwpMoveOrders,
  clearFleetRouteOnRunner,
  createGameSimRunner,
  flushContinuousSpatialToState,
  previewPendingMovesForSweep,
  stepTurn,
  syncRunnerState,
  updateContinuous,
  type GameSimRunner,
} from './sim/simLoop';
import {
  cancelPendingColonization,
  dispatchColonizeTile,
  isColonyShip,
  rerouteHoldingColonyShip,
} from './sim/colonization';
import { autoPlaceSurfacePin } from './sim/surfacePins';
import { buildMacroRoadLink } from './sim/localLogistics';
import { upgradeEarthDistrictInPlace } from './sim/homeworldRules';
import {
  createTradeRoute,
  deleteTradeRoute,
  setAutoBuildTradeFreighters,
  toggleTradeRoute,
  type CreateTradeRouteDraft,
} from './sim/tradeRoutes';
import {
  applySimCityTerraformWithEscrow,
  bulldozeSimCityAtDir,
  bulldozeSimCityPin,
  bulldozeSimCityRoad,
  bulldozeSimCityUtility,
  clearSimCityBlueprints,
  commitSimCityBlueprints,
  moveDraftBlueprintPin,
  placeSimCityPinWithEscrow,
  placeSimCityRoadWithEscrow,
  placeSimCityUtilityWithEscrow,
  placeSingleDomeFromMacro,
  updateSimCityPinCustomization,
  upgradeCivicCoreWithEscrow,
  type SurfacePinCustomizationPatch,
} from './sim/simCityEngine';
import {
  annexEarthSovereignTile,
  investInEarthSphere,
  undermineEarthSphereRival,
} from './sim/sphereOfInfluence';
import { buildSpaceElevatorOnTile } from './sim/spaceElevator';
import type {
  DistrictType,
  GameOrder,
  GameOrderDraft,
  GameState,
  ShipDesign,
  SurfacePinDensityCap,
  SurfacePinSpecialization,
  SurfacePinSubVariant,
  SurfaceBridgeStyle,
  SurfaceRoadCurveMode,
  SurfaceRoadElevationMode,
  SurfaceRoadKind,
  SurfaceUtilityKind,
  TerraformMode,
  SpaceCoord,
  StationDesign,
  SurfacePinKind,
  TickMode,
} from './sim/types';
import {
  AUTOSAVE_SLOT_ID,
  QUICKSAVE_SLOT_ID,
  buildSaveGamePayload,
  deleteSavedGame,
  formatSaveFilename,
  listSavedGames,
  loadGameFromStorage,
  parseSaveGameJson,
  saveGameToStorage,
  serializeSaveGame,
  type SaveGameMetadata,
  type SaveGamePayload,
} from './sim/saveGame';
import { isFleetInTransit } from './sim/fleetTransit';
import { formatSimDateWithDay } from './sim/tickEngine';
import { BottomOrbitalStrip } from './ui/BottomOrbitalStrip';
import { DesignerDrydockModal, type ExpandingStationTarget } from './ui/designer/DesignerDrydockModal';
import { DirectTerrainEditView } from './ui/DirectTerrainEditView';
import { FloatingToolDrawer } from './ui/FloatingToolDrawer';
import { GameSurfaceGlobe3D } from './ui/GameSurfaceGlobe3D';
import { GameSystemOrrery3D } from './ui/GameSystemOrrery3D';
import { GameTopBar, type CenterView } from './ui/GameTopBar';
import { IconRail, type RailToolId } from './ui/IconRail';
import { LandingZoneModal } from './ui/LandingZoneModal';
import { MapModeDock, type SurfaceResourceFilter, type SurfaceTileMapMode } from './ui/MapModeDock';
import { SaveLoadModal } from './ui/SaveLoadModal';
import { SelectionCard, type ContextSelection } from './ui/SelectionCard';
import type { FleetsDrawerTab } from './ui/ShipyardPanel';
import { StellarisOutliner } from './ui/StellarisOutliner';
import { VictoryModal } from './ui/VictoryModal';

const SPEED_MS: Record<1 | 2 | 4, number> = { 1: 2400, 2: 1150, 4: 520 };
const LIGHTING_CYCLE: readonly SurfaceGlobeLightingPreset[] = ['dayside', 'term', 'night'];

export function GameApp() {
  const [state, setState] = useState<GameState>(() => createInitialGameState({ tickMode: 'wego' }));
  const [centerView, setCenterView] = useState<CenterView>('orrery');
  const [surfaceMode, setSurfaceMode] = useState<'globe' | 'map'>('globe');
  const [selectedBodyId, setSelectedBodyId] = useState<string>(() => state.homeworldId);
  const [selectedFleetIds, setSelectedFleetIds] = useState<string[]>([]);
  const [selection, setSelection] = useState<ContextSelection | null>(null);
  const [activeTool, setActiveTool] = useState<RailToolId | null>(null);
  const [fleetsTab, setFleetsTab] = useState<FleetsDrawerTab>('active');
  const [shipyardBodyId, setShipyardBodyId] = useState<string | null>(null);
  const [focusBodyNonce, setFocusBodyNonce] = useState(0);

  // Lifted map-mode dock state
  const [displayLayer, setDisplayLayer] = useState<SurfaceDisplayLayer>(0);
  const [overlayFlags, setOverlayFlags] = useState<number>(SURFACE_OVERLAY_FLAGS.NONE);
  const [cloudCoverage, setCloudCoverage] = useState<number>(0.42);
  const [lightingPreset, setLightingPreset] = useState<SurfaceGlobeLightingPreset>('dayside');
  const [autoSpin, setAutoSpin] = useState(true);
  const [showVoronoi, setShowVoronoi] = useState(true);
  const [showBuildingPins, setShowBuildingPins] = useState(false);
  const [simCityUndoCount, setSimCityUndoCount] = useState(0);
  const simCityUndoRef = useRef<GameState[]>([]);
  const [surfaceTileMode, setSurfaceTileMode] = useState<SurfaceTileMapMode>('political');
  const [surfaceResourceFilter, setSurfaceResourceFilter] = useState<SurfaceResourceFilter>('dominant');
  const [mapModeOpacity, setMapModeOpacity] = useState<number>(0.4);
  const [mapModeContrast, setMapModeContrast] = useState<number>(1.0);
  const [landingZoneModal, setLandingZoneModal] = useState<{ bodyId: string; fleetId: string } | null>(null);
  const [terrainEditTarget, setTerrainEditTarget] = useState<{ bodyId: string; cellId: string } | null>(null);

  const [showOrbits, setShowOrbits] = useState(true);
  const [showBelts, setShowBelts] = useState(true);
  const [showHZ, setShowHZ] = useState(true);
  const [scaleMode, setScaleMode] = useState<System3DScaleMode>('game');
  const [cameraPreset, setCameraPreset] = useState<System3DCameraPreset>('oblique');
  const [presetNonce, setPresetNonce] = useState(0);

  const [showUI, setShowUI] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [victoryDismissed, setVictoryDismissed] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [savedGames, setSavedGames] = useState<SaveGameMetadata[]>([]);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveToast, setSaveToast] = useState<{ id: number; text: string; tone: 'ok' | 'danger' } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    void listSavedGames().then((list) => {
      if (alive) setSavedGames(list);
    });
    return () => {
      alive = false;
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showSaveToast = useCallback((text: string, tone: 'ok' | 'danger' = 'ok') => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setSaveToast({ id: Date.now(), text, tone });
    toastTimerRef.current = window.setTimeout(() => {
      setSaveToast(null);
      toastTimerRef.current = null;
    }, 2800);
  }, []);

  const lastFrameRef = useRef<number | null>(null);
  const progressRef = useRef(0);
  const wegoSweepRef = useRef(false);
  const progressBarElRef = useRef<HTMLDivElement | null>(null);
  const dateLabelElRef = useRef<HTMLSpanElement | null>(null);
  const lastDateLabelRef = useRef<string>('');
  const simRunnerRef = useRef<GameSimRunner | null>(null);
  if (simRunnerRef.current === null) {
    simRunnerRef.current = createGameSimRunner(state);
  }
  const continuousFrameRef = useRef<ContinuousSimFrame>(simRunnerRef.current.frame);

  // Sync pre-baked spatial tracks whenever GameState changes outside stepTurn
  // (e.g. player orders, new campaign). stepTurn already syncs runner.state.
  useEffect(() => {
    const runner = simRunnerRef.current;
    if (!runner || runner.state === state) return;
    syncRunnerState(runner, state, {
      simTimeMonths: runner.frame.simTimeMonths,
      preserveContinuous: state.month === runner.turnIndex,
    });
  }, [state]);

  const updateClockDom = useCallback((runner: GameSimRunner, progFrac: number) => {
    const el = progressBarElRef.current;
    if (el) {
      el.style.width = `${Math.min(100, Math.max(0, progFrac * 100))}%`;
    }
    const label = runner.frame.dateLabel;
    if (dateLabelElRef.current && label !== lastDateLabelRef.current) {
      lastDateLabelRef.current = label;
      dateLabelElRef.current.textContent = label;
    }
  }, []);

  const selectedBody =
    state.bodies.find((b) => b.id === selectedBodyId) ??
    state.bodies.find((b) => b.id === state.homeworldId) ??
    state.bodies[0];

  // Clear destroyed fleets from selection
  useEffect(() => {
    setSelectedFleetIds((prev) => {
      const alive = prev.filter((id) => state.fleets.some((f) => f.id === id));
      return alive.length === prev.length ? prev : alive;
    });
  }, [state.fleets]);

  const handleSelectBody = useCallback((bodyId: string) => {
    setSelectedBodyId(bodyId);
    setSelection({ kind: 'body', bodyId });
  }, []);

  const handleSelectFleets = useCallback((fleetIds: string[]) => {
    setSelectedFleetIds(fleetIds);
    if (fleetIds.length > 0) {
      setSelection({ kind: 'fleets', fleetIds });
    } else {
      setSelection((prev) => (prev?.kind === 'fleets' ? null : prev));
    }
  }, []);

  const handleSelectAndFocusFleet = useCallback(
    (fleetId: string) => {
      const fl = state.fleets.find((f) => f.id === fleetId);
      if (!fl) return;
      setSelectedFleetIds([fleetId]);
      if (fl.bodyId) {
        setSelectedBodyId(fl.bodyId);
        setFocusBodyNonce((n) => n + 1);
      }
      setSelection({ kind: 'fleets', fleetIds: [fleetId] });
      setCenterView('orrery');
    },
    [state.fleets]
  );

  const handleOpenSurface = useCallback((bodyId: string) => {
    setSelectedBodyId(bodyId);
    setCenterView('surface');
    setSelection(null);
  }, []);

  const handleOpenShipyard = useCallback(
    (bodyId?: string, tab: FleetsDrawerTab = 'build') => {
      setActiveTool('fleets');
      setFleetsTab(tab);
      if (bodyId) setShipyardBodyId(bodyId);
    },
    []
  );

  const handleSelectCell = useCallback(
    (cellId: string) => {
      setSelection({ kind: 'cell', bodyId: selectedBody.id, cellId });
    },
    [selectedBody.id]
  );

  const handleSelectOrbitalSlot = useCallback(
    (slotIndex: number) => {
      setSelection({ kind: 'orbital', bodyId: selectedBody.id, slotIndex });
    },
    [selectedBody.id]
  );

  const handleSelectAerostatSlot = useCallback(
    (slotIndex: number) => {
      setSelection({ kind: 'aerostat', bodyId: selectedBody.id, slotIndex });
    },
    [selectedBody.id]
  );

  const handleQueueOrder = useCallback((order: GameOrderDraft) => {
    setState((prev) => {
      const player = prev.factions.find((f) => f.isPlayer)!;
      const next = queueOrderWithUpfrontCost(prev, player.id, order);
      const runner = simRunnerRef.current;
      if (runner && !wegoSweepRef.current && next !== prev) {
        syncRunnerState(runner, next, {
          simTimeMonths: runner.frame.simTimeMonths,
          preserveContinuous: true,
        });
      }
      return next;
    });
  }, []);

  const handleDestroyDistrict = useCallback((bodyId: string, cellId: string) => {
    setState((prev) => {
      const player = prev.factions.find((f) => f.isPlayer)!;
      const next = destroyDistrictWithRefund(prev, player.id, bodyId, cellId);
      const runner = simRunnerRef.current;
      if (runner && !wegoSweepRef.current && next !== prev) {
        syncRunnerState(runner, next, {
          simTimeMonths: runner.frame.simTimeMonths,
          preserveContinuous: true,
        });
      }
      return next;
    });
  }, []);

  const handleReplaceDistrict = useCallback(
    (bodyId: string, cellId: string, nextDistrict: DistrictType) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer)!;
        const next = replaceDistrictWithRefund(prev, player.id, bodyId, cellId, nextDistrict);
        const runner = simRunnerRef.current;
        if (runner && !wegoSweepRef.current && next !== prev) {
          syncRunnerState(runner, next, {
            simTimeMonths: runner.frame.simTimeMonths,
            preserveContinuous: true,
          });
        }
        return next;
      });
    },
    []
  );

  const handleUpgradeEarthDistrict = useCallback(
    (bodyId: string, cellId: string) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer)!;
        const res = upgradeEarthDistrictInPlace(prev, player.id, bodyId, cellId);
        if (!res.upgraded) return prev;
        const runner = simRunnerRef.current;
        if (runner && !wegoSweepRef.current) {
          syncRunnerState(runner, res.state, {
            simTimeMonths: runner.frame.simTimeMonths,
            preserveContinuous: true,
          });
        }
        return res.state;
      });
    },
    []
  );

  const applyEarthActionState = useCallback((next: GameState) => {
    const runner = simRunnerRef.current;
    if (runner && !wegoSweepRef.current) {
      syncRunnerState(runner, next, {
        simTimeMonths: runner.frame.simTimeMonths,
        preserveContinuous: true,
      });
    }
    return next;
  }, []);

  const handleInvestEarthSphere = useCallback(
    (bodyId: string, cellId: string) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer)!;
        const res = investInEarthSphere(prev, player.id, bodyId, cellId);
        return res.ok ? applyEarthActionState(res.state) : prev;
      });
    },
    [applyEarthActionState]
  );

  const handleUndermineEarthSphere = useCallback(
    (bodyId: string, cellId: string) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer)!;
        const res = undermineEarthSphereRival(prev, player.id, bodyId, cellId);
        return res.ok ? applyEarthActionState(res.state) : prev;
      });
    },
    [applyEarthActionState]
  );

  const handleAnnexEarthTile = useCallback(
    (bodyId: string, cellId: string) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer)!;
        const res = annexEarthSovereignTile(prev, player.id, bodyId, cellId);
        return res.ok ? applyEarthActionState(res.state) : prev;
      });
    },
    [applyEarthActionState]
  );

  const handleBuildSpaceElevator = useCallback(
    (bodyId: string, cellId: string) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer)!;
        const res = buildSpaceElevatorOnTile(prev, player.id, bodyId, cellId);
        return res.ok ? applyEarthActionState(res.state) : prev;
      });
    },
    [applyEarthActionState]
  );

  const handleRightClickBody = useCallback(
    (bodyId: string, opts?: { appendWaypoint?: boolean }) => {
      if (selectedFleetIds.length === 0) return;
      const player = state.factions.find((f) => f.isPlayer);
      const targetBody = state.bodies.find((b) => b.id === bodyId);
      if (!player || !targetBody) return;

      // Right-clicking a colonizable planet with a Colony Ship selected opens Landing Zone Map Popup
      if (!opts?.appendWaypoint && !targetBody.isGasOrIceGiant && targetBody.voronoiCells.some((c) => !c.isOcean)) {
        const colShip = state.fleets.find(
          (f) =>
            selectedFleetIds.includes(f.id) &&
            f.factionId === player.id &&
            isColonyShip(f.shipClass)
        );
        if (colShip) {
          setLandingZoneModal({ bodyId, fleetId: colShip.id });
          return;
        }
      }

      if (state.tickMode === 'rtwp') {
        const runner = simRunnerRef.current;
        if (!runner) return;
        const orders: Array<Extract<GameOrder, { kind: 'move_fleet' }>> = [];
        for (const fleetId of selectedFleetIds) {
          const fleet = state.fleets.find((f) => f.id === fleetId && f.factionId === player.id);
          if (!fleet || !canFleetMoveToBody(fleet.shipClass, targetBody, 'orbit').allowed) continue;
          orders.push({
            id: `rtwp-${Date.now()}-${fleetId}`,
            kind: 'move_fleet',
            factionId: player.id,
            fleetId,
            targetBodyId: bodyId,
            arrivalMode: 'orbit',
            appendWaypoint: Boolean(opts?.appendWaypoint),
          });
        }
        if (orders.length > 0) {
          const next = applyRtwpMoveOrders(runner, orders);
          setState(next);
        }
        return;
      }

      for (const fleetId of selectedFleetIds) {
        const fleet = state.fleets.find((f) => f.id === fleetId);
        if (!fleet || fleet.factionId !== player.id) continue;
        if (!opts?.appendWaypoint && bodyId === fleet.bodyId && !fleet.targetBodyId && !fleet.targetSpacePos) {
          setState((prev) => ({
            ...prev,
            pendingOrders: prev.pendingOrders.filter(
              (o) => !(o.kind === 'move_fleet' && o.fleetId === fleet.id)
            ),
          }));
          continue;
        }
        if (!canFleetMoveToBody(fleet.shipClass, targetBody, 'orbit').allowed) continue;
        handleQueueOrder({
          kind: 'move_fleet',
          fleetId: fleet.id,
          targetBodyId: bodyId,
          arrivalMode: 'orbit',
          appendWaypoint: Boolean(opts?.appendWaypoint),
        });
      }
    },
    [selectedFleetIds, state.factions, state.bodies, state.fleets, state.tickMode, isPlaying, handleQueueOrder]
  );

  const handleRightClickSpace = useCallback(
    (coord: SpaceCoord, opts?: { appendWaypoint?: boolean }) => {
      if (selectedFleetIds.length === 0) return;
      const player = state.factions.find((f) => f.isPlayer);
      if (!player) return;

      // Snap near-planet open-space clicks to that planet so ships reliably enter orbit.
      const runner = simRunnerRef.current;
      if (runner) {
        let nearestId: string | null = null;
        let nearestDist = 0.045;
        for (const [bId, bState] of runner.frame.bodies.entries()) {
          const d = Math.hypot(bState.xAU - coord.xAU, bState.zAU - coord.zAU);
          if (d < nearestDist) {
            nearestDist = d;
            nearestId = bId;
          }
        }
        if (nearestId) {
          handleRightClickBody(nearestId, opts);
          return;
        }
      }

      if (state.tickMode === 'rtwp') {
        if (!runner) return;
        const orders: Array<Extract<GameOrder, { kind: 'move_fleet' }>> = [];
        for (const fleetId of selectedFleetIds) {
          const fleet = state.fleets.find((f) => f.id === fleetId && f.factionId === player.id);
          if (!fleet) continue;
          orders.push({
            id: `rtwp-${Date.now()}-${fleetId}`,
            kind: 'move_fleet',
            factionId: player.id,
            fleetId,
            targetBodyId: null,
            targetSpacePos: coord,
            arrivalMode: 'orbit',
            appendWaypoint: Boolean(opts?.appendWaypoint),
          });
        }
        if (orders.length > 0) {
          const next = applyRtwpMoveOrders(runner, orders);
          setState(next);
        }
        return;
      }

      for (const fleetId of selectedFleetIds) {
        const fleet = state.fleets.find((f) => f.id === fleetId);
        if (!fleet || fleet.factionId !== player.id) continue;
        handleQueueOrder({
          kind: 'move_fleet',
          fleetId: fleet.id,
          targetBodyId: null,
          targetSpacePos: coord,
          arrivalMode: 'orbit',
          appendWaypoint: Boolean(opts?.appendWaypoint),
        });
      }
    },
    [selectedFleetIds, state.factions, state.fleets, state.tickMode, isPlaying, handleQueueOrder]
  );

  const handleClearFleetRoute = useCallback((fleetId: string) => {
    const runner = simRunnerRef.current;
    if (runner) {
      setState(clearFleetRouteOnRunner(runner, fleetId));
      return;
    }
    setState((prev) => ({
      ...prev,
      pendingOrders: prev.pendingOrders.filter(
        (o) => !(o.kind === 'move_fleet' && o.fleetId === fleetId)
      ),
      fleets: prev.fleets.map((f) =>
        f.id === fleetId ? { ...f, waypoints: [] } : f
      ),
    }));
  }, []);

  const handleCancelOrder = useCallback((orderId: string) => {
    setState((prev) => {
      const next = cancelOrderWithRefund(prev, orderId);
      const runner = simRunnerRef.current;
      if (runner && !wegoSweepRef.current && next !== prev) {
        syncRunnerState(runner, next, {
          simTimeMonths: runner.frame.simTimeMonths,
          preserveContinuous: true,
        });
      }
      return next;
    });
  }, []);

  const handleRenameTile = useCallback((bodyId: string, cellId: string, newName: string) => {
    setState((prev) => {
      const next = renameTile(prev, bodyId, cellId, newName);
      const runner = simRunnerRef.current;
      if (runner && !wegoSweepRef.current && next !== prev) {
        syncRunnerState(runner, next, {
          simTimeMonths: runner.frame.simTimeMonths,
          preserveContinuous: true,
        });
      }
      return next;
    });
  }, []);

  const handleBuildMacroRoadLink = useCallback(
    (bodyId: string, cellIdA: string, cellIdB: string) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer);
        if (!player) return prev;
        const next = buildMacroRoadLink(prev, player.id, bodyId, cellIdA, cellIdB);
        const runner = simRunnerRef.current;
        if (runner && !wegoSweepRef.current && next !== prev) {
          syncRunnerState(runner, next, {
            simTimeMonths: runner.frame.simTimeMonths,
            preserveContinuous: true,
          });
        }
        return next;
      });
    },
    []
  );

  const handleCreateTradeRoute = useCallback((draft: CreateTradeRouteDraft) => {
    setState((prev) => {
      const player = prev.factions.find((f) => f.isPlayer);
      if (!player) return prev;
      const next = createTradeRoute(prev, player.id, draft);
      const runner = simRunnerRef.current;
      if (runner && !wegoSweepRef.current && next !== prev) {
        syncRunnerState(runner, next, {
          simTimeMonths: runner.frame.simTimeMonths,
          preserveContinuous: true,
        });
      }
      return next;
    });
  }, []);

  const handleToggleTradeRoute = useCallback((routeId: string) => {
    setState((prev) => {
      const next = toggleTradeRoute(prev, routeId);
      const runner = simRunnerRef.current;
      if (runner && !wegoSweepRef.current && next !== prev) {
        syncRunnerState(runner, next, {
          simTimeMonths: runner.frame.simTimeMonths,
          preserveContinuous: true,
        });
      }
      return next;
    });
  }, []);

  const handleDeleteTradeRoute = useCallback((routeId: string) => {
    setState((prev) => {
      const next = deleteTradeRoute(prev, routeId);
      const runner = simRunnerRef.current;
      if (runner && !wegoSweepRef.current && next !== prev) {
        syncRunnerState(runner, next, {
          simTimeMonths: runner.frame.simTimeMonths,
          preserveContinuous: true,
        });
      }
      return next;
    });
  }, []);

  const handleToggleAutoBuildFreighters = useCallback((enabled: boolean) => {
    setState((prev) => {
      const next = setAutoBuildTradeFreighters(prev, enabled);
      const runner = simRunnerRef.current;
      if (runner && !wegoSweepRef.current && next !== prev) {
        syncRunnerState(runner, next, {
          simTimeMonths: runner.frame.simTimeMonths,
          preserveContinuous: true,
        });
      }
      return next;
    });
  }, []);

  const syncNextState = useCallback((next: GameState, prev: GameState) => {
    const runner = simRunnerRef.current;
    if (runner && !wegoSweepRef.current && next !== prev) {
      syncRunnerState(runner, next, {
        simTimeMonths: runner.frame.simTimeMonths,
        preserveContinuous: true,
      });
    }
    return next;
  }, []);

  const handleColonizeTile = useCallback(
    (bodyId: string, cellId: string, preferredFleetId?: string) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer);
        if (!player) return prev;
        const simTimeMonths = simRunnerRef.current?.frame.simTimeMonths ?? prev.month;
        const res = dispatchColonizeTile(prev, player.id, bodyId, cellId, {
          preferredFleetId,
          simTimeMonths,
        });
        return syncNextState(res.state, prev);
      });
    },
    [syncNextState]
  );

  const handleCancelPendingClaim = useCallback(
    (bodyId: string, cellId: string) => {
      setState((prev) => syncNextState(cancelPendingColonization(prev, bodyId, cellId), prev));
    },
    [syncNextState]
  );

  const handleRerouteHoldingShip = useCallback(
    (fleetId: string, nextCellId: string) => {
      setState((prev) => {
        const simTimeMonths = simRunnerRef.current?.frame.simTimeMonths ?? prev.month;
        return syncNextState(rerouteHoldingColonyShip(prev, fleetId, nextCellId, simTimeMonths), prev);
      });
    },
    [syncNextState]
  );

  const pushSimCityUndo = useCallback((snapshot: GameState) => {
    simCityUndoRef.current = [...simCityUndoRef.current.slice(-24), snapshot];
    setSimCityUndoCount(simCityUndoRef.current.length);
  }, []);

  const handleSimCityUndo = useCallback(() => {
    const stack = simCityUndoRef.current;
    if (stack.length === 0) return;
    const prevSnap = stack[stack.length - 1];
    simCityUndoRef.current = stack.slice(0, -1);
    setSimCityUndoCount(simCityUndoRef.current.length);
    setState((cur) => syncNextState(prevSnap, cur));
  }, [syncNextState]);

  const handleSimCityPlacePin = useCallback(
    (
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
    ) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer);
        if (!player) return prev;
        const res = placeSimCityPinWithEscrow(prev, player.id, bodyId, cellId, kind, localDir, radiusRad, resolvedRadiusM, {
          isDraft,
          ...extra,
        });
        if (!res.ok) return prev;
        pushSimCityUndo(prev);
        return syncNextState(res.state, prev);
      });
    },
    [syncNextState, pushSimCityUndo]
  );

  const handleSimCityTerraformAtDir = useCallback(
    (
      bodyId: string,
      cellId: string,
      localDir: [number, number, number],
      radiusRad: number,
      resolvedRadiusM: number,
      opts?: { mode?: TerraformMode; targetHeightM?: number }
    ) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer);
        if (!player) return prev;
        const res = applySimCityTerraformWithEscrow(
          prev,
          player.id,
          bodyId,
          cellId,
          localDir,
          radiusRad,
          resolvedRadiusM,
          opts
        );
        if (!res.ok) return prev;
        pushSimCityUndo(prev);
        return syncNextState(res.state, prev);
      });
    },
    [syncNextState, pushSimCityUndo]
  );

  const handleSimCityAddRoad = useCallback(
    (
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
    ) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer);
        if (!player) return prev;
        const res = placeSimCityRoadWithEscrow(prev, player.id, bodyId, cellId, points, {
          roadType,
          widthM,
          resolvedRadiusM,
          isDraft,
          curveMode,
          elevationMode,
          bridgeStyle,
        });
        if (!res.ok) return prev;
        pushSimCityUndo(prev);
        return syncNextState(res.state, prev);
      });
    },
    [syncNextState, pushSimCityUndo]
  );

  const handleSimCityAddUtility = useCallback(
    (
      bodyId: string,
      cellId: string,
      points: [number, number, number][],
      kind: SurfaceUtilityKind,
      resolvedRadiusM: number,
      isDraft: boolean,
      underground?: boolean
    ) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer);
        if (!player) return prev;
        const res = placeSimCityUtilityWithEscrow(prev, player.id, bodyId, cellId, points, {
          kind,
          resolvedRadiusM,
          isDraft,
          underground,
        });
        if (!res.ok) return prev;
        pushSimCityUndo(prev);
        return syncNextState(res.state, prev);
      });
    },
    [syncNextState, pushSimCityUndo]
  );

  const handleSimCityBulldozeUtility = useCallback(
    (bodyId: string, cellId: string, utilityId: string) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer);
        if (!player) return prev;
        const next = bulldozeSimCityUtility(prev, player.id, bodyId, cellId, utilityId);
        if (next === prev) return prev;
        pushSimCityUndo(prev);
        return syncNextState(next, prev);
      });
    },
    [syncNextState, pushSimCityUndo]
  );

  const handleSimCityCommitBlueprints = useCallback(
    (bodyId: string, cellId: string, resolvedRadiusM: number) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer);
        if (!player) return prev;
        const res = commitSimCityBlueprints(prev, player.id, bodyId, cellId, resolvedRadiusM);
        if (!res.ok) return prev;
        pushSimCityUndo(prev);
        return syncNextState(res.state, prev);
      });
    },
    [syncNextState, pushSimCityUndo]
  );

  const handleSimCityClearBlueprints = useCallback(
    (bodyId: string, cellId: string) => {
      setState((prev) => {
        pushSimCityUndo(prev);
        return syncNextState(clearSimCityBlueprints(prev, bodyId, cellId), prev);
      });
    },
    [syncNextState, pushSimCityUndo]
  );

  const handleSimCityMoveDraftPin = useCallback(
    (bodyId: string, cellId: string, pinId: string, newDir: [number, number, number]) => {
      setState((prev) => syncNextState(moveDraftBlueprintPin(prev, bodyId, cellId, pinId, newDir), prev));
    },
    [syncNextState]
  );

  const handleSimCityUpdatePin = useCallback(
    (bodyId: string, cellId: string, pinId: string, patch: SurfacePinCustomizationPatch) => {
      setState((prev) => {
        const next = updateSimCityPinCustomization(prev, bodyId, cellId, pinId, patch);
        if (next === prev) return prev;
        pushSimCityUndo(prev);
        return syncNextState(next, prev);
      });
    },
    [syncNextState, pushSimCityUndo]
  );

  const handleUpgradeCivicCore = useCallback(
    (bodyId: string, cellId: string, pinId: string) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer);
        if (!player) return prev;
        const res = upgradeCivicCoreWithEscrow(prev, player.id, bodyId, cellId, pinId);
        if (!res.ok) return prev;
        pushSimCityUndo(prev);
        return syncNextState(res.state, prev);
      });
    },
    [syncNextState, pushSimCityUndo]
  );

  const handleBuildDomeFromMacro = useCallback(
    (bodyId: string, cellId: string) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer);
        if (!player) return prev;
        const res = placeSingleDomeFromMacro(prev, player.id, bodyId, cellId);
        if (!res.ok) return prev;
        return syncNextState(res.state, prev);
      });
    },
    [syncNextState]
  );

  const handleSimCityBulldozePin = useCallback(
    (bodyId: string, cellId: string, pinId: string) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer);
        if (!player) return prev;
        const next = bulldozeSimCityPin(prev, player.id, bodyId, cellId, pinId);
        if (next === prev) return prev;
        pushSimCityUndo(prev);
        return syncNextState(next, prev);
      });
    },
    [syncNextState, pushSimCityUndo]
  );

  const handleSimCityBulldozeRoad = useCallback(
    (bodyId: string, cellId: string, roadId: string) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer);
        if (!player) return prev;
        const next = bulldozeSimCityRoad(prev, player.id, bodyId, cellId, roadId);
        if (next === prev) return prev;
        pushSimCityUndo(prev);
        return syncNextState(next, prev);
      });
    },
    [syncNextState, pushSimCityUndo]
  );

  const handleSimCityBulldozeAtDir = useCallback(
    (bodyId: string, cellId: string, dir: [number, number, number], eraseRadiusRad: number) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer);
        if (!player) return prev;
        const next = bulldozeSimCityAtDir(prev, player.id, bodyId, cellId, dir, eraseRadiusRad);
        if (next === prev) return prev;
        pushSimCityUndo(prev);
        return syncNextState(next, prev);
      });
    },
    [syncNextState, pushSimCityUndo]
  );

  const handleAutoPlacePin = useCallback(
    (bodyId: string, cellId: string, kind: SurfacePinKind) => {
      setState((prev) => {
        const player = prev.factions.find((f) => f.isPlayer);
        if (!player) return prev;
        pushSimCityUndo(prev);
        return syncNextState(autoPlaceSurfacePin(prev, player.id, bodyId, cellId, kind), prev);
      });
    },
    [syncNextState, pushSimCityUndo]
  );

  const handleSaveShipDesign = useCallback((design: ShipDesign) => {
    setState((prev) => ({
      ...prev,
      shipDesigns: [...prev.shipDesigns.filter((d) => d.id !== design.id && d.name !== design.name), design],
    }));
  }, []);

  const handleDeleteShipDesign = useCallback((designId: string) => {
    setState((prev) => {
      if (prev.shipDesigns.length <= 1) return prev;
      return {
        ...prev,
        shipDesigns: prev.shipDesigns.filter((d) => d.id !== designId),
      };
    });
  }, []);

  const handleRefitFleetsToDesign = useCallback((design: ShipDesign) => {
    setState((prev) => {
      const player = prev.factions.find((f) => f.isPlayer);
      if (!player) return prev;
      const savedDesigns = [
        ...prev.shipDesigns.filter((d) => d.id !== design.id && d.name !== design.name),
        design,
      ];
      const eligible = prev.fleets.filter(
        (fl) =>
          fl.factionId === player.id &&
          fl.shipClass === design.hullId &&
          fl.designId !== design.id &&
          !isFleetInTransit(fl) &&
          Boolean(fl.bodyId) &&
          !prev.pendingOrders.some((o) => o.kind === 'upgrade_ship' && o.fleetId === fl.id)
      );
      if (eligible.length === 0) return { ...prev, shipDesigns: savedDesigns };
      const newOrders = eligible.map((fl, idx) => ({
        id: `ord-refit-${Date.now()}-${idx}`,
        kind: 'upgrade_ship' as const,
        factionId: player.id,
        fleetId: fl.id,
        targetDesignId: design.id,
      }));
      return {
        ...prev,
        shipDesigns: savedDesigns,
        pendingOrders: [...prev.pendingOrders, ...newOrders],
      };
    });
  }, []);

  const [expandingStationTarget, setExpandingStationTarget] = useState<ExpandingStationTarget | null>(null);

  const handleSaveStationDesign = useCallback((design: StationDesign) => {
    setState((prev) => ({
      ...prev,
      stationDesigns: [...prev.stationDesigns.filter((d) => d.id !== design.id && d.name !== design.name), design],
    }));
  }, []);

  const handleOpenStationExpansion = useCallback(
    (bodyId: string, slotKind: 'orbital' | 'aerostat', slotIndex: number) => {
      const b = state.bodies.find((x) => x.id === bodyId);
      setExpandingStationTarget({
        bodyId,
        bodyName: b?.name ?? 'Orbit',
        slotKind,
        slotIndex,
      });
      setActiveTool('station_designer');
    },
    [state.bodies]
  );

  const handleApplyEmpire = useCallback(
    (setup: Required<Omit<CustomEmpireSetup, 'presetId'>> & { presetId?: string }) => {
      setState((prev) => ({
        ...prev,
        factions: prev.factions.map((f) =>
          f.isPlayer
            ? {
                ...f,
                name: setup.name,
                shortName: setup.shortName,
                colorHex: setup.colorHex,
                secondaryColorHex: setup.secondaryColorHex,
                emblem: setup.emblem,
                traits: [...setup.traits],
              }
            : f
        ),
      }));
    },
    []
  );

  const handleStartNationCampaign = useCallback(
    (setup: CustomEmpireSetup) => {
      setIsPlaying(false);
      progressRef.current = 0;
      lastFrameRef.current = null;
      lastDateLabelRef.current = '';
      setVictoryDismissed(false);
      const fresh = createInitialGameState({ seed: 2000, tickMode: 'wego', playerEmpire: setup });
      if (simRunnerRef.current) {
        syncRunnerState(simRunnerRef.current, fresh, { simTimeMonths: fresh.month, clearTrails: true });
        updateClockDom(simRunnerRef.current, 0);
      }
      setState(fresh);
      setSelectedBodyId(fresh.homeworldId);
      setSelectedFleetIds([]);
      setSelection(null);
      setActiveTool(null);
      setCenterView('orrery');
    },
    [updateClockDom]
  );

  const captureCurrentSaveState = useCallback((): {
    state: GameState;
    simTimeMonths: number;
    ui: {
      centerView: 'orrery' | 'surface';
      surfaceMode: 'globe' | 'map';
      selectedBodyId: string;
      terrainEditTarget: { bodyId: string; cellId: string } | null;
    };
  } => {
    const runner = simRunnerRef.current;
    const snapState = runner ? flushContinuousSpatialToState(runner) : state;
    const simTimeMonths = runner ? runner.frame.simTimeMonths : state.month;
    return {
      state: snapState,
      simTimeMonths,
      ui: {
        centerView,
        surfaceMode,
        selectedBodyId: selectedBody.id,
        terrainEditTarget,
      },
    };
  }, [state, centerView, surfaceMode, selectedBody.id, terrainEditTarget]);

  const triggerAutosave = useCallback(
    (nextState: GameState, simTimeMonths: number) => {
      const p = nextState.factions.find((f) => f.isPlayer) ?? nextState.factions[0];
      const dateLabel = formatSimDateWithDay(nextState.startYear, simTimeMonths).label;
      const payload = buildSaveGamePayload(nextState, simTimeMonths, {
        id: AUTOSAVE_SLOT_ID,
        name: `Autosave · ${p.shortName} · ${dateLabel}`,
        isAutosave: true,
        ui: {
          centerView,
          surfaceMode,
          selectedBodyId: selectedBody.id,
          terrainEditTarget,
        },
      });
      void saveGameToStorage(payload)
        .then((list) => setSavedGames(list))
        .catch(() => {
          // Silent autosave failure (e.g., restricted storage).
        });
    },
    [centerView, surfaceMode, selectedBody.id, terrainEditTarget]
  );

  const handleOpenSaveLoad = useCallback(() => {
    setSaveError(null);
    setSaveModalOpen(true);
    void listSavedGames().then(setSavedGames);
  }, []);

  const handleSaveSlot = useCallback(
    async (name: string, overwriteId?: string) => {
      setSaveBusy(true);
      setSaveError(null);
      try {
        const snap = captureCurrentSaveState();
        const payload = buildSaveGamePayload(snap.state, snap.simTimeMonths, {
          id: overwriteId,
          name,
          ui: snap.ui,
        });
        const list = await saveGameToStorage(payload);
        setSavedGames(list);
        showSaveToast(`Saved · ${payload.meta.name}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to save game.';
        setSaveError(msg);
        showSaveToast(msg, 'danger');
      } finally {
        setSaveBusy(false);
      }
    },
    [captureCurrentSaveState, showSaveToast]
  );

  const handleQuickSave = useCallback(async () => {
    setSaveBusy(true);
    setSaveError(null);
    try {
      const snap = captureCurrentSaveState();
      const p = snap.state.factions.find((f) => f.isPlayer) ?? snap.state.factions[0];
      const dateLabel = formatSimDateWithDay(snap.state.startYear, snap.simTimeMonths).label;
      const payload = buildSaveGamePayload(snap.state, snap.simTimeMonths, {
        id: QUICKSAVE_SLOT_ID,
        name: `Quick Save · ${p.shortName} · ${dateLabel}`,
        isQuicksave: true,
        ui: snap.ui,
      });
      const list = await saveGameToStorage(payload);
      setSavedGames(list);
      showSaveToast(`Quick Saved · ${dateLabel}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Quick Save failed.';
      setSaveError(msg);
      showSaveToast(msg, 'danger');
    } finally {
      setSaveBusy(false);
    }
  }, [captureCurrentSaveState, showSaveToast]);

  const handleLoadSavePayload = useCallback(
    (payload: SaveGamePayload) => {
      setIsPlaying(false);
      wegoSweepRef.current = false;
      progressRef.current = 0;
      lastFrameRef.current = null;
      lastDateLabelRef.current = '';
      simCityUndoRef.current = [];
      setSimCityUndoCount(0);
      setVictoryDismissed(false);
      setSelection(null);
      setSelectedFleetIds([]);
      setLandingZoneModal(null);
      setActiveTool(null);

      const runner = simRunnerRef.current;
      if (runner) {
        syncRunnerState(runner, payload.state, {
          simTimeMonths: payload.simTimeMonths,
          clearTrails: true,
        });
        progressRef.current = runner.frame.monthProgress;
        updateClockDom(runner, runner.frame.monthProgress);
      }

      setState(payload.state);

      const targetBodyId =
        payload.ui?.selectedBodyId && payload.state.bodies.some((b) => b.id === payload.ui!.selectedBodyId)
          ? payload.ui.selectedBodyId
          : payload.state.homeworldId;
      setSelectedBodyId(targetBodyId);
      setCenterView(payload.ui?.centerView === 'surface' ? 'surface' : 'orrery');
      if (payload.ui?.surfaceMode === 'map' || payload.ui?.surfaceMode === 'globe') {
        setSurfaceMode(payload.ui.surfaceMode);
      }

      const te = payload.ui?.terrainEditTarget;
      if (te) {
        const b = payload.state.bodies.find((x) => x.id === te.bodyId);
        const c = b?.voronoiCells.find((x) => x.id === te.cellId);
        setTerrainEditTarget(b && c ? { bodyId: b.id, cellId: c.id } : null);
      } else {
        setTerrainEditTarget(null);
      }

      setSaveModalOpen(false);
      setSaveError(null);
      showSaveToast(`Loaded · ${payload.meta.name}`);
    },
    [updateClockDom, showSaveToast]
  );

  const handleLoadSlot = useCallback(
    async (id: string) => {
      setSaveBusy(true);
      setSaveError(null);
      try {
        const payload = await loadGameFromStorage(id);
        if (!payload) {
          setSaveError('Save slot could not be loaded or is corrupted.');
          return;
        }
        handleLoadSavePayload(payload);
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : 'Failed to load save.');
      } finally {
        setSaveBusy(false);
      }
    },
    [handleLoadSavePayload]
  );

  const handleDeleteSlot = useCallback(
    async (id: string) => {
      setSaveBusy(true);
      setSaveError(null);
      try {
        const list = await deleteSavedGame(id);
        setSavedGames(list);
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : 'Failed to delete save.');
      } finally {
        setSaveBusy(false);
      }
    },
    []
  );

  const downloadSavePayload = useCallback((payload: SaveGamePayload) => {
    const json = serializeSaveGame(payload);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = formatSaveFilename(payload.meta);
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, []);

  const handleExportCurrent = useCallback(
    (name: string) => {
      try {
        const snap = captureCurrentSaveState();
        const payload = buildSaveGamePayload(snap.state, snap.simTimeMonths, {
          name,
          ui: snap.ui,
        });
        downloadSavePayload(payload);
        showSaveToast(`Exported · ${formatSaveFilename(payload.meta)}`);
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : 'Failed to export save.');
      }
    },
    [captureCurrentSaveState, downloadSavePayload, showSaveToast]
  );

  const handleExportSlot = useCallback(
    async (id: string) => {
      setSaveBusy(true);
      setSaveError(null);
      try {
        const payload = await loadGameFromStorage(id);
        if (!payload) {
          setSaveError('Save slot could not be found for export.');
          return;
        }
        downloadSavePayload(payload);
        showSaveToast(`Exported · ${formatSaveFilename(payload.meta)}`);
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : 'Failed to export save.');
      } finally {
        setSaveBusy(false);
      }
    },
    [downloadSavePayload, showSaveToast]
  );

  const handleImportFile = useCallback(
    async (rawJson: string) => {
      setSaveBusy(true);
      setSaveError(null);
      const parsed = parseSaveGameJson(rawJson);
      if (!parsed.ok) {
        setSaveError(parsed.error);
        setSaveBusy(false);
        return;
      }
      try {
        const list = await saveGameToStorage(parsed.payload);
        setSavedGames(list);
        handleLoadSavePayload(parsed.payload);
      } catch (err) {
        setSaveError(err instanceof Error ? err.message : 'Failed to import save.');
      } finally {
        setSaveBusy(false);
      }
    },
    [handleLoadSavePayload]
  );

  const handleStepDay = useCallback(() => {
    if (wegoSweepRef.current) return;
    const runner = simRunnerRef.current;
    if (!runner) return;
    wegoSweepRef.current = true;
    const startTurn = runner.turnIndex;
    const startSimTime = runner.frame.simTimeMonths;
    const targetSimTime = startSimTime + 1 / DAYS_PER_MONTH;
    const span = Math.max(1e-5, targetSimTime - startSimTime);
    previewPendingMovesForSweep(runner);
    const start = performance.now();
    const duration = 130;
    let prevSimT = startSimTime;
    const step = (now: number) => {
      const raw = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - raw, 3);
      const curSimT = startSimTime + span * eased;
      const dt = Math.max(0, curSimT - prevSimT);
      prevSimT = curSimT;
      updateContinuous(runner, curSimT, dt);
      progressRef.current = runner.frame.monthProgress;
      updateClockDom(runner, progressRef.current);
      if (raw < 1) {
        requestAnimationFrame(step);
      } else {
        if (targetSimTime >= startTurn + 1 - 1e-6) {
          const next = stepTurn(runner, Math.floor(targetSimTime + 1e-6));
          progressRef.current = runner.frame.monthProgress;
          updateClockDom(runner, progressRef.current);
          setState(next);
          triggerAutosave(next, runner.frame.simTimeMonths);
        } else {
          const flushed = flushContinuousSpatialToState(runner);
          syncRunnerState(runner, flushed, { simTimeMonths: curSimT, preserveContinuous: true });
          progressRef.current = runner.frame.monthProgress;
          updateClockDom(runner, progressRef.current);
          setState(flushed);
        }
        wegoSweepRef.current = false;
      }
    };
    requestAnimationFrame(step);
  }, [updateClockDom]);

  const handleCommitTurn = useCallback(() => {
    if (wegoSweepRef.current) return;
    const runner = simRunnerRef.current;
    if (!runner) return;
    wegoSweepRef.current = true;
    const startTurn = runner.turnIndex;
    const startSimTime = runner.frame.simTimeMonths;
    const targetSimTime = startTurn + 1;
    const span = Math.max(0.01, targetSimTime - startSimTime);
    previewPendingMovesForSweep(runner);
    const start = performance.now();
    const duration = 480;
    let prevSimT = startSimTime;
    const step = (now: number) => {
      const raw = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - raw, 3);
      const curSimT = startSimTime + span * eased;
      const dt = Math.max(0, curSimT - prevSimT);
      prevSimT = curSimT;
      updateContinuous(runner, curSimT, dt);
      progressRef.current = runner.frame.monthProgress;
      updateClockDom(runner, progressRef.current);
      if (raw < 1) {
        requestAnimationFrame(step);
      } else {
        const next = stepTurn(runner, startTurn + 1);
        progressRef.current = 0;
        updateClockDom(runner, 0);
        setState(next);
        triggerAutosave(next, runner.frame.simTimeMonths);
        wegoSweepRef.current = false;
      }
    };
    requestAnimationFrame(step);
  }, [updateClockDom, triggerAutosave]);

  const handleChangeMode = useCallback(
    (mode: TickMode) => {
      lastFrameRef.current = null;
      const runner = simRunnerRef.current;
      if (runner) {
        progressRef.current = runner.frame.monthProgress;
        updateClockDom(runner, runner.frame.monthProgress);
      }
      setIsPlaying(mode === 'rtwp');
      setState((prev) => ({ ...prev, tickMode: mode }));
    },
    [updateClockDom]
  );

  const handleReset = useCallback(() => {
    handleStartNationCampaign({ presetId: 'usa' });
  }, [handleStartNationCampaign]);

  // Fully continuous RTwP loop: advances planets, ships, trails, day clock & CCD every frame;
  // stepTurn runs ONLY economy/AI/construction on month boundaries with zero spatial reset.
  useEffect(() => {
    if (state.tickMode !== 'rtwp' || !isPlaying) {
      lastFrameRef.current = null;
      return;
    }
    let rafId = 0;
    const tick = (now: number) => {
      const runner = simRunnerRef.current;
      if (!runner) return;
      if (lastFrameRef.current === null) lastFrameRef.current = now;
      const dtMs = Math.min(100, now - lastFrameRef.current);
      lastFrameRef.current = now;
      const dtMonths = dtMs / SPEED_MS[speed];
      const nextSimTime = runner.frame.simTimeMonths + dtMonths;
      const res = updateContinuous(runner, nextSimTime, dtMonths);

      if (nextSimTime >= runner.turnIndex + 1) {
        const nextState = stepTurn(runner, Math.floor(nextSimTime));
        progressRef.current = runner.frame.monthProgress;
        updateClockDom(runner, progressRef.current);
        setState(nextState);
        triggerAutosave(nextState, runner.frame.simTimeMonths);
      } else {
        progressRef.current = runner.frame.monthProgress;
        updateClockDom(runner, progressRef.current);
        if (res.arrivalsCount > 0 || res.shipsLaunchedCount > 0 || res.colonizationEventsCount > 0) {
          const flushed = flushContinuousSpatialToState(runner);
          syncRunnerState(runner, flushed, { simTimeMonths: runner.frame.simTimeMonths, preserveContinuous: true });
          setState(flushed);
        }
      }

      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [state.tickMode, isPlaying, speed, updateClockDom, triggerAutosave]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleQuickSave();
        return;
      }
      if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;

      if (terrainEditTarget && (e.key === 'Escape' || e.key === 'PageUp')) {
        if (e.repeat) return;
        if (
          e.key === 'Escape' &&
          (document.querySelector('[data-road-draft-active="true"]') ||
            document.querySelector('[data-simcity-build-mode="true"]'))
        ) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        setTerrainEditTarget(null);
        setCenterView('surface');
        return;
      }
      if (centerView === 'surface' && (e.key === 'Escape' || e.key === 'PageUp')) {
        if (e.repeat) return;
        e.preventDefault();
        e.stopPropagation();
        setCenterView('orrery');
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        if (state.tickMode === 'rtwp') setIsPlaying((p) => !p);
        else handleCommitTurn();
      } else if ((e.key === 'd' || e.key === 'D') && state.tickMode === 'wego') {
        e.preventDefault();
        handleStepDay();
      } else if (e.key === '1') setSpeed(1);
      else if (e.key === '2') setSpeed(2);
      else if (e.key === '3') setSpeed(4);
      else if (e.key === 'Tab') {
        e.preventDefault();
        setCenterView((v) => (v === 'orrery' ? 'surface' : 'orrery'));
      } else if (e.key === 'u' || e.key === 'U') {
        setShowUI((v) => !v);
      } else if (e.key === 'Escape') {
        if (selection) setSelection(null);
        else if (activeTool) setActiveTool(null);
        setSelectedFleetIds([]);
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [centerView, state.tickMode, handleStepDay, handleCommitTurn, handleQuickSave, selection, activeTool, terrainEditTarget]);

  const player = state.factions.find((f) => f.isPlayer)!;
  const playerFleetCount = state.fleets.filter((f) => f.factionId === player.id).length;
  const shipyardBadgeCount =
    state.shipQueue.filter((sq) => sq.factionId === player.id).length +
    state.pendingOrders.filter(
      (o) => (o.kind === 'build_ship' || o.kind === 'upgrade_ship') && o.factionId === player.id
    ).length;
  const selectedCellId = selection?.kind === 'cell' ? selection.cellId : null;
  const selectedOrbitalSlot = selection?.kind === 'orbital' ? selection.slotIndex : null;
  const selectedAerostatSlot = selection?.kind === 'aerostat' ? selection.slotIndex : null;

  return (
    <div className="zk-night relative w-screen h-screen overflow-hidden bg-canvas text-ink">
      {/* 100vw × 100vh Full-Bleed 3D Stage */}
      <div className="absolute inset-0">
        {centerView === 'orrery' ? (
          <GameSystemOrrery3D
            state={state}
            isPlaying={isPlaying}
            speed={speed}
            continuousFrameRef={continuousFrameRef}
            selectedBodyId={selectedBody.id}
            selectedFleetIds={selectedFleetIds}
            focusBodyNonce={focusBodyNonce}
            showOrbits={showOrbits}
            showBelts={showBelts}
            showHZ={showHZ}
            scaleMode={scaleMode}
            cameraPreset={cameraPreset}
            presetNonce={presetNonce}
            onSelectBody={handleSelectBody}
            onSelectFleets={handleSelectFleets}
            onRightClickBody={handleRightClickBody}
            onRightClickSpace={handleRightClickSpace}
            onOpenBodySurface={handleOpenSurface}
          />
        ) : (
          <GameSurfaceGlobe3D
            state={state}
            body={selectedBody}
            surfaceMode={surfaceMode}
            displayLayer={displayLayer}
            overlayFlags={overlayFlags}
            cloudCoverage={cloudCoverage}
            lightingPreset={lightingPreset}
            autoSpin={autoSpin}
            showVoronoi={showVoronoi}
            showBuildingPins={showBuildingPins}
            surfaceTileMode={surfaceTileMode}
            surfaceResourceFilter={surfaceResourceFilter}
            mapModeOpacity={mapModeOpacity}
            mapModeContrast={mapModeContrast}
            selectedCellId={selectedCellId}
            onSelectCell={handleSelectCell}
            onPauseSpin={() => setAutoSpin(false)}
          />
        )}
      </div>

      {/* Floating Grand Strategy HUD */}
      {showUI && (
        <>
          <GameTopBar
            state={state}
            centerView={centerView}
            surfaceMode={surfaceMode}
            selectedBodyId={selectedBody.id}
            selectedBodyName={selectedBody.name}
            isPlaying={isPlaying}
            speed={speed}
            progressBarRef={progressBarElRef}
            dateLabelRef={dateLabelElRef}
            onChangeView={setCenterView}
            onChangeSurfaceMode={setSurfaceMode}
            onEnterCinema={() => setShowUI(false)}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onChangeSpeed={setSpeed}
            onChangeMode={handleChangeMode}
            onStepDay={handleStepDay}
            onCommitTurn={handleCommitTurn}
            onOpenSaveLoad={handleOpenSaveLoad}
            onReset={handleReset}
          />

          <IconRail
            activeTool={activeTool}
            fleetCount={playerFleetCount}
            pendingCount={state.pendingOrders.length}
            routeCount={(state.tradeRoutes ?? []).filter((r) => r.factionId === (state.factions.find((f) => f.isPlayer)?.id ?? '')).length}
            shipyardBadgeCount={shipyardBadgeCount}
            onSelectTool={setActiveTool}
          />

          <FloatingToolDrawer
            activeTool={activeTool}
            state={state}
            selectedFleetIds={selectedFleetIds}
            fleetsTab={fleetsTab}
            shipyardBodyId={shipyardBodyId}
            onChangeFleetsTab={setFleetsTab}
            onChangeShipyardBodyId={setShipyardBodyId}
            onOpenShipDesigner={() => setActiveTool('ship_designer')}
            onClose={() => setActiveTool(null)}
            onSelectAndFocusFleet={handleSelectAndFocusFleet}
            onQueueOrder={handleQueueOrder}
            onCancelOrder={handleCancelOrder}
            onSelectBody={(bodyId) => {
              handleSelectBody(bodyId);
              setCenterView('orrery');
              setFocusBodyNonce((n) => n + 1);
            }}
            onSaveShipDesign={handleSaveShipDesign}
            onSaveStationDesign={handleSaveStationDesign}
            onApplyEmpire={handleApplyEmpire}
            onStartNationCampaign={handleStartNationCampaign}
            onCreateTradeRoute={handleCreateTradeRoute}
            onToggleTradeRoute={handleToggleTradeRoute}
            onDeleteTradeRoute={handleDeleteTradeRoute}
            onToggleAutoBuildFreighters={handleToggleAutoBuildFreighters}
          />

          <SelectionCard
            state={state}
            body={selectedBody}
            selection={selection}
            onDismiss={() => setSelection(null)}
            onQueueOrder={handleQueueOrder}
            onCancelOrder={handleCancelOrder}
            onDestroyDistrict={handleDestroyDistrict}
            onReplaceDistrict={handleReplaceDistrict}
            onUpgradeEarthDistrict={handleUpgradeEarthDistrict}
            onInvestEarthSphere={handleInvestEarthSphere}
            onUndermineEarthSphere={handleUndermineEarthSphere}
            onAnnexEarthTile={handleAnnexEarthTile}
            onBuildSpaceElevator={handleBuildSpaceElevator}
            onRenameTile={handleRenameTile}
            onBuildMacroRoadLink={handleBuildMacroRoadLink}
            onBuildDome={handleBuildDomeFromMacro}
            onColonizeTile={(bId, cId) => handleColonizeTile(bId, cId)}
            onCancelPendingClaim={handleCancelPendingClaim}
            onRerouteHoldingShip={handleRerouteHoldingShip}
            onOpenTerrainEdit={(bId, cId) => {
              setIsPlaying(false);
              simCityUndoRef.current = [];
              setSimCityUndoCount(0);
              setTerrainEditTarget({ bodyId: bId, cellId: cId });
            }}
            onClearFleetRoute={handleClearFleetRoute}
            onLockCamera={() => {
              setCenterView('orrery');
              setFocusBodyNonce((n) => n + 1);
            }}
            onSelectTile={(bId, cId) => {
              setSelectedBodyId(bId);
              setCenterView('surface');
              setSelection({ kind: 'cell', bodyId: bId, cellId: cId });
            }}
            onOpenSurface={() => handleOpenSurface(selectedBody.id)}
            onOpenShipyard={handleOpenShipyard}
            onOpenShipDesigner={() => setActiveTool('ship_designer')}
            onExpandStation={handleOpenStationExpansion}
          />

          {!terrainEditTarget && (
            <StellarisOutliner
              state={state}
              selectedBodyId={selectedBody.id}
              selectedFleetIds={selectedFleetIds}
              centerView={centerView}
              onSelectBody={(bodyId) => {
                handleSelectBody(bodyId);
                if (centerView === 'orrery') setFocusBodyNonce((n) => n + 1);
              }}
              onOpenSurface={handleOpenSurface}
              onSelectFleet={handleSelectAndFocusFleet}
              onSelectOrbitalSlot={(bodyId, slotIndex) => {
                setSelectedBodyId(bodyId);
                setSelection({ kind: 'orbital', bodyId, slotIndex });
              }}
              onSelectAerostatSlot={(bodyId, slotIndex) => {
                setSelectedBodyId(bodyId);
                setSelection({ kind: 'aerostat', bodyId, slotIndex });
              }}
              onOpenShipyard={handleOpenShipyard}
            />
          )}

          {landingZoneModal && (() => {
        const lBody = state.bodies.find((b) => b.id === landingZoneModal.bodyId);
        const lFleet = state.fleets.find((f) => f.id === landingZoneModal.fleetId);
        if (!lBody || !lFleet) return null;
        return (
          <LandingZoneModal
            state={state}
            body={lBody}
            fleet={lFleet}
            onClose={() => setLandingZoneModal(null)}
            onDeploy={(cellId) => {
              handleColonizeTile(lBody.id, cellId, lFleet.id);
              setLandingZoneModal(null);
            }}
            onOrbitOnly={() => {
              const runner = simRunnerRef.current;
              const player = state.factions.find((f) => f.isPlayer);
              if (player && state.tickMode === 'rtwp' && runner) {
                setState(
                  applyRtwpMoveOrders(runner, [
                    {
                      id: `rtwp-orb-${Date.now()}`,
                      kind: 'move_fleet',
                      factionId: player.id,
                      fleetId: lFleet.id,
                      targetBodyId: lBody.id,
                      arrivalMode: 'orbit',
                    },
                  ])
                );
              } else {
                handleQueueOrder({
                  kind: 'move_fleet',
                  fleetId: lFleet.id,
                  targetBodyId: lBody.id,
                  arrivalMode: 'orbit',
                });
              }
              setLandingZoneModal(null);
            }}
          />
        );
      })()}

      {terrainEditTarget && (() => {
        const tBody = state.bodies.find((b) => b.id === terrainEditTarget.bodyId);
        const tCell = tBody?.voronoiCells.find((c) => c.id === terrainEditTarget.cellId);
        if (!tBody || !tCell) return null;
        return (
          <DirectTerrainEditView
            state={state}
            body={tBody}
            cell={tCell}
            simTimeMonths={simRunnerRef.current?.frame.simTimeMonths ?? state.month}
            isPlaying={isPlaying}
            canUndo={simCityUndoCount > 0}
            onPlacePin={handleSimCityPlacePin}
            onTerraformAtDir={handleSimCityTerraformAtDir}
            onAutoPlacePin={handleAutoPlacePin}
            onMoveDraftPin={handleSimCityMoveDraftPin}
            onUpdatePin={handleSimCityUpdatePin}
            onUpgradeCivicCore={handleUpgradeCivicCore}
            onAddRoad={handleSimCityAddRoad}
            onAddUtility={handleSimCityAddUtility}
            onCommitBlueprints={handleSimCityCommitBlueprints}
            onClearBlueprints={handleSimCityClearBlueprints}
            onBulldozePin={handleSimCityBulldozePin}
            onBulldozeRoad={handleSimCityBulldozeRoad}
            onBulldozeUtility={handleSimCityBulldozeUtility}
            onBulldozeAtDir={handleSimCityBulldozeAtDir}
            onUndo={handleSimCityUndo}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onStepDay={handleStepDay}
            onCommitTurn={handleCommitTurn}
            onOpenSaveLoad={handleOpenSaveLoad}
            onSelectCell={(nextCellId) => {
              setSelection({ kind: 'cell', bodyId: tBody.id, cellId: nextCellId });
              setTerrainEditTarget((prev) => (prev ? { ...prev, cellId: nextCellId } : prev));
            }}
            onExit={() => {
              setTerrainEditTarget(null);
              setCenterView('surface');
            }}
          />
        );
      })()}

      <BottomOrbitalStrip
            state={state}
            body={selectedBody}
            selectedOrbitalSlot={selectedOrbitalSlot}
            selectedAerostatSlot={selectedAerostatSlot}
            onSelectOrbitalSlot={handleSelectOrbitalSlot}
            onSelectAerostatSlot={handleSelectAerostatSlot}
          />

          <MapModeDock
            centerView={centerView}
            surfaceMode={surfaceMode}
            displayLayer={displayLayer}
            overlayFlags={overlayFlags}
            cloudCoverage={cloudCoverage}
            lightingPreset={lightingPreset}
            autoSpin={autoSpin}
            showVoronoi={showVoronoi}
            showBuildingPins={showBuildingPins}
            surfaceTileMode={surfaceTileMode}
            surfaceResourceFilter={surfaceResourceFilter}
            mapModeOpacity={mapModeOpacity}
            mapModeContrast={mapModeContrast}
            onChangeSurfaceTileMode={setSurfaceTileMode}
            onChangeSurfaceResourceFilter={setSurfaceResourceFilter}
            onChangeMapModeOpacity={setMapModeOpacity}
            onChangeMapModeContrast={setMapModeContrast}
            onChangeDisplayLayer={setDisplayLayer}
            onChangeOverlayFlags={setOverlayFlags}
            onToggleClouds={() => setCloudCoverage((c) => (c > 0.005 ? 0 : 0.42))}
            onCycleLighting={() =>
              setLightingPreset((p) => LIGHTING_CYCLE[(LIGHTING_CYCLE.indexOf(p) + 1) % LIGHTING_CYCLE.length])
            }
            onToggleAutoSpin={() => setAutoSpin((v) => !v)}
            onToggleVoronoi={() => setShowVoronoi((v) => !v)}
            onToggleBuildingPins={() => setShowBuildingPins((v) => !v)}
            showOrbits={showOrbits}
            showBelts={showBelts}
            showHZ={showHZ}
            scaleMode={scaleMode}
            cameraPreset={cameraPreset}
            onToggleOrbits={() => setShowOrbits((v) => !v)}
            onToggleBelts={() => setShowBelts((v) => !v)}
            onToggleHZ={() => setShowHZ((v) => !v)}
            onToggleScaleMode={() =>
              setScaleMode((m) =>
                m === 'game' ? 'compressed' : m === 'compressed' ? 'true' : 'game'
              )
            }
            onSelectCameraPreset={(preset) => {
              setCameraPreset(preset);
              setPresetNonce((n) => n + 1);
            }}
          />
        </>
      )}

      {!showUI && (
        <button
          type="button"
          onClick={() => setShowUI(true)}
          className="zk-night zk-hud-pill fixed top-3 right-3 z-50 !h-7 !pl-2.5 !pr-1.5 text-[10.5px] uppercase opacity-65 hover:opacity-100 cursor-pointer"
        >
          <Minimize2 className="size-3.5 text-accent" aria-hidden />
          Exit cinema
          <kbd className="px-1 rounded-xs border border-line text-[10px] leading-4 text-ink-3">U</kbd>
        </button>
      )}

      {(activeTool === 'ship_designer' || activeTool === 'station_designer') && (
        <DesignerDrydockModal
          mode={activeTool === 'station_designer' ? 'station' : 'ship'}
          state={state}
          selectedBodyId={selectedBody.id}
          onSwitchTool={setActiveTool}
          onClose={() => {
            setExpandingStationTarget(null);
            setActiveTool(null);
          }}
          onSaveShipDesign={handleSaveShipDesign}
          onDeleteShipDesign={handleDeleteShipDesign}
          onRefitFleetsToDesign={handleRefitFleetsToDesign}
          onSaveStationDesign={handleSaveStationDesign}
          expandingStation={activeTool === 'station_designer' ? expandingStationTarget : null}
          onQueueStationExpansion={(ord) => {
            handleQueueOrder(ord);
            setExpandingStationTarget(null);
          }}
        />
      )}

      <SaveLoadModal
        open={saveModalOpen}
        state={state}
        simTimeMonths={simRunnerRef.current?.frame.simTimeMonths ?? state.month}
        saves={savedGames}
        busy={saveBusy}
        error={saveError}
        onClose={() => setSaveModalOpen(false)}
        onSaveNew={(name) => void handleSaveSlot(name)}
        onQuickSave={() => void handleQuickSave()}
        onOverwriteSlot={(id, name) => void handleSaveSlot(name, id)}
        onLoadSlot={(id) => void handleLoadSlot(id)}
        onDeleteSlot={(id) => void handleDeleteSlot(id)}
        onExportCurrent={handleExportCurrent}
        onExportSlot={(id) => void handleExportSlot(id)}
        onImportFile={(raw) => void handleImportFile(raw)}
      />

      {saveToast && (
        <div
          key={saveToast.id}
          role="status"
          data-save-toast
          className={
            saveToast.tone === 'danger'
              ? 'fixed top-14 left-1/2 -translate-x-1/2 z-[80] pointer-events-none px-3 py-1.5 rounded-full border border-danger/60 bg-[rgb(24_8_12/0.94)] text-danger font-mono text-[11px] shadow-zk-2 backdrop-blur-md'
              : 'fixed top-14 left-1/2 -translate-x-1/2 z-[80] pointer-events-none px-3 py-1.5 rounded-full border border-ok/60 bg-[rgb(6_16_14/0.94)] text-ok font-mono text-[11px] shadow-zk-2 backdrop-blur-md'
          }
        >
          {saveToast.text}
        </div>
      )}

      <VictoryModal
        state={state}
        dismissed={victoryDismissed}
        onContinue={() => setVictoryDismissed(true)}
        onNewCampaign={handleReset}
      />
    </div>
  );
}
