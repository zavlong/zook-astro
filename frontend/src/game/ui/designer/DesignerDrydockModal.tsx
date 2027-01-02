/**
 * Zook Astro: Early Space Age — Full-Viewport 3D Orbital Drydock Designer Modal
 *
 * Unifies Ship Designer & Station/Aerostat Designer in a full-screen 3D assembly bay
 * with drag-and-drop 3D-rendered component cards, glowing snap docking collars,
 * holographic blueprint ghosts, segmented telemetry bars, and Validate & Save.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Flame,
  Orbit,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { cx } from '../../../core/utils/cx';
import { SHIP_CLASS_LIST } from '../../sim/catalog';
import {
  DEFAULT_PAINT_LIVERY,
  addOrReplaceAssemblyNode,
  buildLegacyShipAssembly,
  compileShipAssemblyToDesign,
  computePropellantMixDefaults,
  createInitialShipAssembly,
  getShipModuleById,
  isRadialSocketId,
  removeAssemblyNode,
  setAssemblyHullConfig,
  setAssemblyPaint,
  updateAssemblyNode,
} from '../../sim/craftAssembly';
import {
  computeStationDesignStats,
  getHullBadge,
  HULL_PROPULSION_DEFAULTS,
  SHIP_MODULES_BY_CATEGORY,
  SHIP_SLOT_CATEGORIES,
  STATION_BAYS,
} from '../../sim/designerCatalog';
import {
  STATION_CORE_DEFS,
  computeStationExpansionDelta,
  isOrbitalChassis,
} from '../../sim/stationHabitat';
import { buildShipTemplateAssembly } from '../../sim/shipTemplates';
import {
  addSporeHullBlock,
  createBlankSporeTree,
  createDefaultSporeHull,
  duplicateSporeHullBlock,
  ensureSporeHullBlocks,
  removeSporeHullBlock,
  resetSporeHullBlocks,
  updateSporeHullBlock,
} from '../../sim/sporeHullBlocks';
import { canAfford } from '../../sim/economyTick';
import { isFleetInTransit } from '../../sim/fleetTransit';
import { HULL_MAX_THRUSTERS } from '../../sim/propulsionFuel';
import type {
  CraftAssemblyNode,
  CraftAssemblyTree,
  CraftMaterialFinish,
  CraftSymmetryCount,
  GameOrder,
  GameResourceKey,
  GameState,
  ShipClassId,
  ShipDesign,
  ShipRoleTemplateId,
  ShipSlotCategory,
  SporeHullBlockKind,
  StationBayId,
  StationChassis,
  StationDesign,
} from '../../sim/types';
import type { RailToolId } from '../IconRail';
import { ResourceFlowStrip, StationRoleIcon } from '../ResourceIcons';
import { BlueprintLibraryBar } from './BlueprintLibraryBar';
import { DesignerToolbar } from './DesignerToolbar';
import { DrydockAnalysisPanel } from './DrydockAnalysisPanel';
import {
  DrydockBay3D,
  type ActiveDragPayload,
  type SnapBadgeState,
} from './DrydockBay3D';
import type { HullBlockTransformPatch, SporeGizmoMode } from './DrydockSporeHull';
import { getCachedPartThumbnails } from './drydockPartMeshes';
import { SporeBlockInspector } from './SporeBlockInspector';
import { SporeHullPalette } from './SporeHullPalette';
import { getCachedSporeBlockThumbnails } from './sporeHullMeshes';

const SHIP_PALETTE_CATEGORIES: readonly ShipSlotCategory[] = [
  ...SHIP_SLOT_CATEGORIES,
  'structure',
];

const CATEGORY_LABEL: Record<ShipSlotCategory, string> = {
  propulsion: 'Sublight Thrusters',
  ftl: 'FTL Drive (Interstellar)',
  power: 'Power & Radiators',
  cargo: 'Cargo & Habitats',
  sensors: 'Sensors & Avionics',
  weapons: 'Armor & Weapons',
  structure: 'Structure, Tanks & Fins',
};

export interface ExpandingStationTarget {
  bodyId: string;
  bodyName: string;
  slotKind: 'orbital' | 'aerostat';
  slotIndex: number;
}

export interface DesignerDrydockModalProps {
  mode: 'ship' | 'station';
  state: GameState;
  selectedBodyId?: string;
  onSwitchTool: (tool: RailToolId) => void;
  onClose: () => void;
  onSaveShipDesign: (design: ShipDesign) => void;
  onDeleteShipDesign?: (designId: string) => void;
  onRefitFleetsToDesign?: (design: ShipDesign) => void;
  onSaveStationDesign: (design: StationDesign) => void;
  expandingStation?: ExpandingStationTarget | null;
  onQueueStationExpansion?: (
    order: Omit<Extract<GameOrder, { kind: 'expand_station' }>, 'id' | 'factionId'>
  ) => void;
}

export function DesignerDrydockModal({
  mode,
  state,
  selectedBodyId,
  onSwitchTool,
  onClose,
  onSaveShipDesign,
  onDeleteShipDesign,
  onRefitFleetsToDesign,
  onSaveStationDesign,
  expandingStation,
  onQueueStationExpansion,
}: DesignerDrydockModalProps) {
  const player = state.factions.find((f) => f.isPlayer)!;
  const selectedBody =
    state.bodies.find((b) => b.id === selectedBodyId) ??
    state.bodies.find((b) => b.isHomeworld) ??
    state.bodies[0];
  const thumbs = useMemo(() => getCachedPartThumbnails(), []);
  const sporeThumbs = useMemo(
    () => (mode === 'ship' ? getCachedSporeBlockThumbnails() : {}),
    [mode]
  );

  // Ship Snap-Tree state (with Undo / Redo, Symmetry, Per-Propellant Tanks & Livery)
  const [leftPaletteTab, setLeftPaletteTab] = useState<'sculpt' | 'modules'>('sculpt');
  const [selectedHullBlockId, setSelectedHullBlockId] = useState<string | null>(null);
  const [gizmoMode, setGizmoMode] = useState<SporeGizmoMode>('grab');
  const [hullId, setHullId] = useState<ShipClassId>('shuttle');
  const [shipName, setShipName] = useState('Expedition Mk II');
  const [activeDesignId, setActiveDesignId] = useState<string>('custom-shuttle-draft');
  const [activeRoleTemplate, setActiveRoleTemplate] = useState<ShipRoleTemplateId | undefined>(undefined);
  const [assemblyTree, setAssemblyTree] = useState<CraftAssemblyTree>(() =>
    createInitialShipAssembly('shuttle', {
      ...DEFAULT_PAINT_LIVERY,
      accentHex: player.colorHex || '#38bdf8',
      emblemId: player.emblem,
    })
  );
  const [undoStack, setUndoStack] = useState<CraftAssemblyTree[]>([]);
  const [redoStack, setRedoStack] = useState<CraftAssemblyTree[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [activeSymmetry, setActiveSymmetry] = useState<CraftSymmetryCount>(1);
  const [activeEngineMode, setActiveEngineMode] = useState<string | 'auto'>('auto');
  const [propellantTanksT, setPropellantTanksT] = useState<Partial<Record<GameResourceKey, number>>>(() =>
    computePropellantMixDefaults(['gas', 'oxygen'], HULL_PROPULSION_DEFAULTS.shuttle.defaultFuelMassT + 15)
  );
  const [fuelMassT, setFuelMassT] = useState<number>(
    () => HULL_PROPULSION_DEFAULTS.shuttle.defaultFuelMassT + 15
  );
  const [oneWayNoBrake, setOneWayNoBrake] = useState(false);
  const [asymmetricMass, setAsymmetricMass] = useState(false);

  const commitTree = useCallback((next: CraftAssemblyTree) => {
    setAssemblyTree((prev) => {
      setUndoStack((u) => [...u.slice(-29), prev]);
      setRedoStack([]);
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((u) => {
      if (u.length === 0) return u;
      const prevTree = u[u.length - 1];
      setAssemblyTree((cur) => {
        setRedoStack((r) => [...r.slice(-29), cur]);
        return prevTree;
      });
      setHullId(prevTree.rootHullId);
      setSelectedNodeId(null);
      setSelectedHullBlockId(null);
      return u.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const nextTree = r[r.length - 1];
      setAssemblyTree((cur) => {
        setUndoStack((u) => [...u.slice(-29), cur]);
        return nextTree;
      });
      setHullId(nextTree.rootHullId);
      setSelectedNodeId(null);
      setSelectedHullBlockId(null);
      return r.slice(0, -1);
    });
  }, []);

  // Ctrl+Z / Ctrl+Y keyboard Undo/Redo
  useEffect(() => {
    if (mode !== 'ship') return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, handleUndo, handleRedo]);

  // Station state (Orbital Truss 4, Stanford Torus 6, O'Neill Cylinder 8, Cloud Aerostat 3)
  const [stationChassis, setStationChassis] = useState<StationChassis>('orbital');
  const [stationName, setStationName] = useState('Orbital Hub Mk II');
  const [stationSpinRadiusM, setStationSpinRadiusM] = useState<number>(120);
  const [stationSpinRpm, setStationSpinRpm] = useState<number>(0);
  const [stationFinish, setStationFinish] = useState<CraftMaterialFinish>('brushed_titanium');
  const [stationBays, setStationBays] = useState<Array<StationBayId | null>>([
    'sensor_relay',
    'solar_radiator',
    null,
    null,
  ]);

  // Pre-load live station slot when opened via "Expand / Redesign Station"
  useEffect(() => {
    if (mode !== 'station' || !expandingStation) return;
    const targetBody = state.bodies.find((b) => b.id === expandingStation.bodyId);
    if (!targetBody) return;
    const slot =
      expandingStation.slotKind === 'orbital'
        ? targetBody.orbitalZone.slots[expandingStation.slotIndex]
        : targetBody.aerostatSlots[expandingStation.slotIndex];
    if (!slot) return;
    const ch: StationChassis = slot.chassis ?? (expandingStation.slotKind === 'aerostat' ? 'aerostat' : 'orbital');
    const core = STATION_CORE_DEFS[ch] ?? STATION_CORE_DEFS.orbital;
    setStationChassis(ch);
    setStationName(slot.designName || `${core.label} Mk II`);
    setStationSpinRadiusM(slot.spinRadiusM ?? core.defaultRadiusM);
    setStationSpinRpm(slot.spinRpm ?? core.defaultRpm);
    const nextBays: Array<StationBayId | null> = Array.from(
      { length: core.maxBays },
      (_, i) => slot.bays?.[i] ?? null
    );
    if (!nextBays.some(Boolean) && slot.roleIcon) {
      nextBays[0] = slot.roleIcon;
    }
    setStationBays(nextBays);
  }, [mode, expandingStation, state.bodies]);

  const [collapsed, setCollapsed] = useState<Partial<Record<ShipSlotCategory, boolean>>>({});
  const [testActive, setTestActive] = useState(false);
  const [selectedHardpointId, setSelectedHardpointId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Pointer-based drag-and-drop state
  const [dragPayload, setDragPayload] = useState<ActiveDragPayload | null>(null);
  const [snapTarget, setSnapTarget] = useState<SnapBadgeState | null>(null);
  const dragRef = useRef<{
    kind: 'ship' | 'station' | 'hull_block';
    partId: string;
    label: string;
    category?: ShipSlotCategory;
    mirrorX?: boolean;
    movingNodeId?: string;
    startX: number;
    startY: number;
    dragging: boolean;
  } | null>(null);
  const snapRef = useRef<SnapBadgeState | null>(null);

  const handleSnapTargetChange = useCallback((snap: SnapBadgeState | null) => {
    snapRef.current = snap;
    setSnapTarget(snap);
  }, []);

  const flashToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 1800);
  }, []);

  const shipDesign = useMemo(() => {
    return compileShipAssemblyToDesign({
      tree: assemblyTree,
      name: shipName,
      id: activeDesignId,
      fuelMassOverrideT: fuelMassT,
      propellantTanksT,
      roleTemplate: activeRoleTemplate,
      crewHomeworldGravityG: player.homeworldGravityG ?? 1.0,
    });
  }, [assemblyTree, shipName, activeDesignId, fuelMassT, propellantTanksT, activeRoleTemplate, player.homeworldGravityG]);

  const shipModules = shipDesign.modules;
  const shipThrusters = shipDesign.thrusters ?? [];
  const maxThrustersForHull = (HULL_MAX_THRUSTERS[hullId] ?? 3) + (shipDesign.extraThrusterSlots ?? 0);

  const selectedNode: CraftAssemblyNode | null = useMemo(
    () => (selectedNodeId ? assemblyTree.nodes.find((n) => n.id === selectedNodeId) ?? null : null),
    [assemblyTree.nodes, selectedNodeId]
  );

  const hullBlocks = useMemo(
    () => (mode === 'ship' ? ensureSporeHullBlocks(assemblyTree) : []),
    [mode, assemblyTree]
  );

  const selectedHullBlock = useMemo(
    () => (selectedHullBlockId ? hullBlocks.find((b) => b.id === selectedHullBlockId) ?? null : null),
    [hullBlocks, selectedHullBlockId]
  );

  const handleCommitHullBlockTransform = useCallback(
    (blockId: string, patch: HullBlockTransformPatch) => {
      commitTree(updateSporeHullBlock(assemblyTree, blockId, patch));
    },
    [assemblyTree, commitTree]
  );

  const handleDuplicateSelectedBlock = useCallback(() => {
    if (!selectedHullBlockId) return;
    const { tree: next, addedId } = duplicateSporeHullBlock(assemblyTree, selectedHullBlockId);
    if (!addedId) return;
    commitTree(next);
    setSelectedHullBlockId(addedId);
    flashToast('Cloned hull block');
  }, [assemblyTree, selectedHullBlockId, commitTree, flashToast]);

  const handleRemoveHullBlock = useCallback(
    (blockId: string) => {
      if (hullBlocks.length <= 1) {
        flashToast('At least 1 hull block is required');
        return;
      }
      commitTree(removeSporeHullBlock(assemblyTree, blockId));
      if (selectedHullBlockId === blockId) setSelectedHullBlockId(null);
      flashToast('Removed hull block');
    },
    [assemblyTree, hullBlocks.length, selectedHullBlockId, commitTree, flashToast]
  );

  // Spore hull sculptor hotkeys: G/W (Drag) / S (Stretch) / R (Rotate) / D (Clone) / Del / Esc
  useEffect(() => {
    if (mode !== 'ship') return;
    const onSculptKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'g' || k === 'w') {
        setGizmoMode('grab');
      } else if (k === 's') {
        setGizmoMode('scale');
      } else if (k === 'r') {
        setGizmoMode('rotate');
      } else if (k === 'd' && selectedHullBlockId) {
        e.preventDefault();
        handleDuplicateSelectedBlock();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedHullBlockId) {
        e.preventDefault();
        handleRemoveHullBlock(selectedHullBlockId);
      } else if (e.key === 'Escape' && selectedHullBlockId) {
        e.stopPropagation();
        setSelectedHullBlockId(null);
      }
    };
    window.addEventListener('keydown', onSculptKey);
    return () => window.removeEventListener('keydown', onSculptKey);
  }, [mode, selectedHullBlockId, handleDuplicateSelectedBlock, handleRemoveHullBlock]);

  const eligibleRefitFleets = useMemo(
    () =>
      state.fleets.filter(
        (fl) =>
          fl.factionId === player.id &&
          fl.shipClass === shipDesign.hullId &&
          fl.designId !== shipDesign.id &&
          !isFleetInTransit(fl) &&
          Boolean(fl.bodyId) &&
          !state.pendingOrders.some((o) => o.kind === 'upgrade_ship' && o.fleetId === fl.id)
      ),
    [state.fleets, state.pendingOrders, player.id, shipDesign.hullId, shipDesign.id]
  );

  const refitCostLabel = useMemo(() => {
    if (eligibleRefitFleets.length === 0) return '';
    const n = eligibleRefitFleets.length;
    const alloys = Math.max(4, Math.round((shipDesign.cost.alloys ?? 10) * 0.35)) * n;
    const elec = Math.max(2, Math.round((shipDesign.cost.electronics ?? 4) * 0.35)) * n;
    return `${alloys}A ${elec}E`;
  }, [eligibleRefitFleets.length, shipDesign.cost]);

  const stationDesign = useMemo(() => {
    const activeBays = stationBays.filter((b): b is StationBayId => b !== null);
    return computeStationDesignStats(
      stationChassis,
      activeBays.length > 0 ? activeBays : ['sensor_relay'],
      stationName,
      `stn-${stationChassis}`,
      {
        spinRadiusM: stationSpinRadiusM,
        spinRpm: stationSpinRpm,
        homeworldGravityG: player.homeworldGravityG ?? 1.0,
        hostBodyGravityG: selectedBody?.gravityG,
        paint: { primaryHex: '#d4dde8', accentHex: player.colorHex || '#38bdf8', showEmblem: true, finish: stationFinish },
      }
    );
  }, [stationChassis, stationBays, stationName, stationSpinRadiusM, stationSpinRpm, stationFinish, player.homeworldGravityG, player.colorHex, selectedBody?.gravityG]);

  const expandingSlot = useMemo(() => {
    if (!expandingStation) return null;
    const tb = state.bodies.find((b) => b.id === expandingStation.bodyId);
    if (!tb) return null;
    return expandingStation.slotKind === 'orbital'
      ? tb.orbitalZone.slots[expandingStation.slotIndex] ?? null
      : tb.aerostatSlots[expandingStation.slotIndex] ?? null;
  }, [expandingStation, state.bodies]);

  const expansionDelta = useMemo(() => {
    if (!expandingSlot) return null;
    return computeStationExpansionDelta(
      expandingSlot,
      stationDesign,
      (bayId) => availableStationBaysRef.current.find((b) => b.id === bayId)?.cost
    );
  }, [expandingSlot, stationDesign]);
  const availableStationBaysRef = useRef(STATION_BAYS);
  availableStationBaysRef.current = STATION_BAYS;

  const installShipPart = useCallback(
    (category: ShipSlotCategory, partId: string, label: string, targetSocketId?: string, parentId?: string | null) => {
      const mod = getShipModuleById(partId);
      if (!mod) return;
      let socketId = targetSocketId;
      if (!socketId) {
        if (category === 'structure') {
          const usedPort = assemblyTree.nodes.some((n) => n.socketId === 'radial_port');
          const usedAft = assemblyTree.nodes.some((n) => n.socketId === 'radial_aft');
          const aftHasProp = assemblyTree.nodes.some(
            (n) => n.socketId === 'radial_aft' && n.category === 'propulsion'
          );
          const trussTip = assemblyTree.nodes.find((n) => n.partId === 'truss_extender');
          if (!usedPort) socketId = 'radial_port';
          else if (!usedAft) socketId = 'radial_aft';
          else if (trussTip && !assemblyTree.nodes.some((n) => n.socketId === `${trussTip.id}:tip`)) {
            socketId = `${trussTip.id}:tip`;
            parentId = trussTip.id;
          } else {
            socketId = aftHasProp ? 'radial_port' : 'radial_aft';
          }
        } else if (category === 'propulsion') {
          const hasMain = assemblyTree.nodes.some((n) => n.socketId === 'propulsion');
          socketId = !hasMain ? 'propulsion' : 'radial_aft';
        } else {
          socketId = category;
        }
      }
      const isRadial = isRadialSocketId(socketId);
      const next = addOrReplaceAssemblyNode(assemblyTree, {
        partId,
        socketId,
        parentId: parentId ?? null,
        symmetry: isRadial ? activeSymmetry : 1,
        scale: 1,
      });
      commitTree(next);
      setSelectedHardpointId(socketId);
      const created = next.nodes.find((n) => n.socketId === socketId);
      if (created) setSelectedNodeId(created.id);
      flashToast(
        isRadial && activeSymmetry > 1
          ? `Mounted ${activeSymmetry}× ${label}`
          : `Installed ${label}`
      );
    },
    [assemblyTree, activeSymmetry, commitTree, flashToast]
  );

  const installStationBay = useCallback(
    (bayId: StationBayId, label: string, targetHardpointId?: string | null) => {
      const maxSlots = STATION_CORE_DEFS[stationChassis]?.maxBays ?? 4;
      setStationBays((prev) => {
        const next = [...prev.slice(0, maxSlots)];
        while (next.length < maxSlots) next.push(null);
        let idx = -1;
        if (targetHardpointId && targetHardpointId.startsWith('bay-')) {
          idx = parseInt(targetHardpointId.slice(4), 10);
        } else if (selectedHardpointId && selectedHardpointId.startsWith('bay-')) {
          idx = parseInt(selectedHardpointId.slice(4), 10);
        }
        if (idx < 0 || idx >= maxSlots || Number.isNaN(idx)) {
          idx = next.findIndex((x) => x === null);
          if (idx === -1) idx = 0;
        }
        next[idx] = bayId;
        setSelectedHardpointId(`bay-${idx}`);
        return next;
      });
      flashToast(`Docked ${label}`);
    },
    [stationChassis, selectedHardpointId, flashToast]
  );

  // Global window pointer listeners for silky drag & drop over the WebGL2 canvas
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const dr = dragRef.current;
      if (!dr) return;
      const dist = Math.hypot(e.clientX - dr.startX, e.clientY - dr.startY);
      if (!dr.dragging && dist >= 6) {
        dr.dragging = true;
      }
      if (dr.dragging) {
        setDragPayload({
          kind: dr.kind,
          partId: dr.partId,
          label: dr.label,
          category: dr.category,
          mirrorX: dr.mirrorX,
          clientX: e.clientX,
          clientY: e.clientY,
        });
      }
    };

    const onUp = () => {
      const dr = dragRef.current;
      if (!dr) return;
      const snap = snapRef.current;
      dragRef.current = null;
      setDragPayload(null);
      setSnapTarget(null);
      snapRef.current = null;

      if (!dr.dragging) {
        // Fast click-to-install (or click-to-select when dragging an existing module)
        if (dr.movingNodeId) {
          setSelectedNodeId(dr.movingNodeId);
          setSelectedHullBlockId(null);
          setSelectedHardpointId(null);
        } else if (dr.kind === 'hull_block') {
          const { tree: next, addedId } = addSporeHullBlock(assemblyTree, {
            kind: dr.partId as SporeHullBlockKind,
            mirrorX: dr.mirrorX,
          });
          commitTree(next);
          setSelectedHullBlockId(addedId);
          setSelectedNodeId(null);
          setSelectedHardpointId(null);
          flashToast(`Added ${dr.label}`);
        } else if (dr.kind === 'ship' && dr.category) {
          installShipPart(dr.category, dr.partId, dr.label);
        } else if (dr.kind === 'station') {
          installStationBay(dr.partId as StationBayId, dr.label);
        }
        return;
      }

      if (snap) {
        if (dr.movingNodeId) {
          const srcNode = assemblyTree.nodes.find((n) => n.id === dr.movingNodeId);
          if (srcNode && srcNode.socketId !== snap.hardpointId) {
            const withoutSrc = removeAssemblyNode(assemblyTree, srcNode.id);
            const moved = addOrReplaceAssemblyNode(withoutSrc, {
              partId: srcNode.partId,
              socketId: snap.hardpointId,
              parentId: snap.parentId ?? null,
              symmetry: isRadialSocketId(snap.hardpointId) ? srcNode.symmetry : 1,
              scale: srcNode.scale,
              tankPropellant: srcNode.tankPropellant,
              tankMassT: srcNode.tankMassT,
            });
            commitTree(moved);
            const created = moved.nodes.find((n) => n.socketId === snap.hardpointId);
            setSelectedNodeId(created?.id ?? null);
            setSelectedHullBlockId(null);
            flashToast(`Moved ${dr.label}`);
          }
        } else if (dr.kind === 'hull_block' && snap.surfacePos) {
          const { tree: next, addedId } = addSporeHullBlock(assemblyTree, {
            kind: dr.partId as SporeHullBlockKind,
            position: snap.surfacePos,
            mirrorX: dr.mirrorX,
          });
          commitTree(next);
          setSelectedHullBlockId(addedId);
          setSelectedNodeId(null);
          setSelectedHardpointId(null);
          flashToast(dr.mirrorX ? `Snapped ${dr.label} (Mirror X)` : `Snapped ${dr.label}`);
        } else if (dr.kind === 'ship' && dr.category) {
          installShipPart(dr.category, dr.partId, dr.label, snap.hardpointId, snap.parentId);
        } else if (dr.kind === 'station') {
          installStationBay(dr.partId as StationBayId, dr.label, snap.hardpointId);
        }
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [installShipPart, installStationBay, assemblyTree, commitTree, flashToast]);

  const startDrag = (
    e: React.PointerEvent,
    kind: 'ship' | 'station' | 'hull_block',
    partId: string,
    label: string,
    category?: ShipSlotCategory,
    mirrorX?: boolean
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragRef.current = {
      kind,
      partId,
      label,
      category,
      mirrorX,
      startX: e.clientX,
      startY: e.clientY,
      dragging: false,
    };
  };

  const handleStartMoveNode = useCallback(
    (node: CraftAssemblyNode, clientX: number, clientY: number) => {
      const mod = getShipModuleById(node.partId);
      dragRef.current = {
        kind: 'ship',
        partId: node.partId,
        label: mod?.label ?? node.partId,
        category: node.category,
        movingNodeId: node.id,
        startX: clientX,
        startY: clientY,
        dragging: false,
      };
    },
    []
  );

  const handleRemoveThrusterAt = useCallback((idx: number) => {
    const thrNodes = assemblyTree.nodes.filter((n) => n.category === 'propulsion');
    let seen = 0;
    for (const n of thrNodes) {
      if (idx < seen + n.symmetry) {
        if (n.symmetry > 1) {
          const nextSym = (n.symmetry === 6 ? 4 : n.symmetry === 4 ? 2 : 1) as CraftSymmetryCount;
          commitTree(updateAssemblyNode(assemblyTree, n.id, { symmetry: nextSym }));
        } else {
          commitTree(removeAssemblyNode(assemblyTree, n.id));
        }
        return;
      }
      seen += n.symmetry;
    }
  }, [assemblyTree, commitTree]);

  const handleRemoveHardpoint = useCallback((id: string) => {
    if (mode === 'ship') {
      const target = assemblyTree.nodes.find((n) => n.socketId === id || n.category === id);
      if (target) {
        commitTree(removeAssemblyNode(assemblyTree, target.id));
        if (selectedNodeId === target.id) setSelectedNodeId(null);
      }
    } else if (id.startsWith('bay-')) {
      const idx = parseInt(id.slice(4), 10);
      setStationBays((prev) => prev.map((v, i) => (i === idx ? null : v)));
    }
  }, [mode, assemblyTree, commitTree, selectedNodeId]);

  const handleApplyTemplate = useCallback((templateId: ShipRoleTemplateId) => {
    const built = buildShipTemplateAssembly(templateId, player.unlockedTechs, assemblyTree.paint);
    setHullId(built.hullId);
    setShipName(built.name);
    setActiveRoleTemplate(templateId);
    setActiveDesignId(`custom-${templateId}-${Date.now()}`);
    commitTree({
      ...built.tree,
      hullBlocks:
        built.tree.hullBlocks && built.tree.hullBlocks.length > 0
          ? built.tree.hullBlocks
          : createDefaultSporeHull(built.hullId),
    });
    setPropellantTanksT(built.propellantTanksT);
    const total = Object.values(built.propellantTanksT).reduce((s, v) => s + (v ?? 0), 0);
    if (total > 0) setFuelMassT(total);
    setSelectedNodeId(null);
    setSelectedHullBlockId(null);
    setActiveEngineMode('auto');
    flashToast(`Loaded ${built.template.label} template`);
  }, [player.unlockedTechs, assemblyTree.paint, commitTree, flashToast]);

  const handleLoadShipDesign = useCallback((d: ShipDesign) => {
    setHullId(d.hullId);
    setShipName(d.name);
    setActiveDesignId(d.id);
    setActiveRoleTemplate(d.roleTemplate);
    const loadedTree = d.assembly
      ? {
          ...d.assembly,
          nodes: d.assembly.nodes.map((n) => ({ ...n })),
          paint: { ...d.assembly.paint },
          hullBlocks:
            d.assembly.hullBlocks && d.assembly.hullBlocks.length > 0
              ? d.assembly.hullBlocks.map((b) => ({
                  ...b,
                  position: [b.position[0], b.position[1], b.position[2]] as [number, number, number],
                  rotation: [b.rotation[0], b.rotation[1], b.rotation[2]] as [number, number, number],
                  scale: [b.scale[0], b.scale[1], b.scale[2]] as [number, number, number],
                }))
              : createDefaultSporeHull(d.hullId),
        }
      : buildLegacyShipAssembly(d, { ...DEFAULT_PAINT_LIVERY, accentHex: player.colorHex || '#38bdf8' });
    commitTree(loadedTree);
    const loadedFuel = d.propulsion?.fuelMassT ?? HULL_PROPULSION_DEFAULTS[d.hullId].defaultFuelMassT;
    setFuelMassT(loadedFuel);
    setPropellantTanksT(
      d.propellantTanksT && Object.keys(d.propellantTanksT).length > 0
        ? { ...d.propellantTanksT }
        : computePropellantMixDefaults(d.fuelManifest ?? ['gas', 'oxygen'], loadedFuel)
    );
    setSelectedNodeId(null);
    setSelectedHullBlockId(null);
    setActiveEngineMode('auto');
  }, [player.colorHex, commitTree]);

  const handleNewBlankShip = useCallback(() => {
    const fresh = createBlankSporeTree(hullId, assemblyTree.paint);
    setActiveDesignId(`custom-${hullId}-${Date.now()}`);
    setShipName('Custom Craft Mk I');
    setActiveRoleTemplate(undefined);
    commitTree(fresh);
    setSelectedNodeId(null);
    setSelectedHullBlockId(null);
    setSelectedHardpointId(null);
    setLeftPaletteTab('sculpt');
    flashToast('Blank canvas ready — click or drag hull blocks onto the turntable');
  }, [hullId, assemblyTree.paint, commitTree, flashToast]);

  const handleCloneShipDesign = useCallback((d: ShipDesign) => {
    handleLoadShipDesign({ ...d, id: `custom-clone-${Date.now()}`, name: `${d.name} Copy` });
    flashToast(`Cloned "${d.name}"`);
  }, [handleLoadShipDesign, flashToast]);

  const handleChangeFuelMassT = useCallback((val: number) => {
    setFuelMassT(val);
    setPropellantTanksT(
      computePropellantMixDefaults(shipDesign.fuelManifest ?? ['gas', 'oxygen'], val)
    );
  }, [shipDesign.fuelManifest]);

  const handleChangePropellantTanks = useCallback((next: Partial<Record<GameResourceKey, number>>) => {
    setPropellantTanksT(next);
    const sum = Object.values(next).reduce((s, v) => s + Math.max(0, v ?? 0), 0);
    if (sum > 0) setFuelMassT(sum);
  }, []);

  const handleSwitchChassis = (nextChassis: StationChassis) => {
    const core = STATION_CORE_DEFS[nextChassis] ?? STATION_CORE_DEFS.orbital;
    setStationChassis(nextChassis);
    setSelectedHardpointId(null);
    setStationSpinRadiusM(core.defaultRadiusM);
    setStationSpinRpm(core.defaultRpm);
    if (nextChassis === 'aerostat') {
      setStationBays(['gas_scoop', 'solar_radiator', null]);
      setStationName('Cloud Aerostat Mk II');
    } else if (nextChassis === 'stanford_torus') {
      setStationBays(['habitation_ring', 'hydroponics', 'research_biodome', 'solar_radiator', null, null]);
      setStationName('Stanford Torus Mk I');
    } else if (nextChassis === 'oneill_cylinder') {
      setStationBays(['habitation_ring', 'habitation_ring', 'hydroponics', 'research_biodome', 'solar_radiator', null, null, null]);
      setStationName("O'Neill Arcology Mk I");
    } else {
      setStationBays(['sensor_relay', 'solar_radiator', null, null]);
      setStationName('Orbital Hub Mk II');
    }
  };

  const handleStrip = () => {
    if (mode === 'ship') {
      commitTree({ ...assemblyTree, nodes: [] });
      setSelectedNodeId(null);
      flashToast('Hull stripped — drag modules onto collars');
    } else {
      const maxSlots = STATION_CORE_DEFS[stationChassis]?.maxBays ?? 4;
      setStationBays(Array.from({ length: maxSlots }, () => null));
      flashToast('Bays cleared — drag modules onto collars');
    }
  };

  const handleSave = () => {
    if (mode === 'ship') {
      const saveId = activeDesignId.startsWith('custom-') ? activeDesignId : `custom-${Date.now()}`;
      setActiveDesignId(saveId);
      onSaveShipDesign({ ...shipDesign, id: saveId });
      flashToast(`Saved "${shipDesign.name}"`);
    } else {
      onSaveStationDesign({ ...stationDesign, id: `stn-${Date.now()}` });
      flashToast(`Saved "${stationDesign.name}"`);
    }
  };

  const availableStationBays = useMemo(
    () => STATION_BAYS.filter((b) => b.allowedChassis.includes(stationChassis)),
    [stationChassis]
  );

  return (
    <div
      className="fixed inset-0 z-40 bg-[#050a14] text-ink select-none overflow-hidden"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Full-Bleed 3D Orbital Drydock Assembly Bay */}
      <div className="absolute inset-0">
        <DrydockBay3D
          mode={mode}
          empireColor={player.colorHex}
          hullId={hullId}
          shipModules={shipModules}
          shipThrusters={shipThrusters}
          assemblyTree={mode === 'ship' ? assemblyTree : undefined}
          paintLivery={
            mode === 'ship'
              ? assemblyTree.paint
              : { primaryHex: '#d4dde8', accentHex: player.colorHex || '#38bdf8', showEmblem: true, finish: stationFinish }
          }
          activeSymmetry={activeSymmetry}
          activeEngineMode={activeEngineMode}
          selectedNodeId={selectedNodeId}
          onSelectNode={(nId) => {
            setSelectedNodeId(nId);
            if (nId) setSelectedHullBlockId(null);
          }}
          onRemoveNode={(nodeId) => {
            commitTree(removeAssemblyNode(assemblyTree, nodeId));
            if (selectedNodeId === nodeId) setSelectedNodeId(null);
          }}
          onStartMoveNode={handleStartMoveNode}
          selectedHullBlockId={mode === 'ship' ? selectedHullBlockId : null}
          gizmoMode={gizmoMode}
          onSelectHullBlock={(bId) => {
            if (bId !== selectedHullBlockId) setGizmoMode('grab');
            setSelectedHullBlockId(bId);
            if (bId) {
              setSelectedNodeId(null);
              setSelectedHardpointId(null);
            }
          }}
          onCommitHullBlockTransform={handleCommitHullBlockTransform}
          onRemoveHullBlock={handleRemoveHullBlock}
          stationChassis={stationChassis}
          stationBays={stationBays}
          stationSpinRadiusM={stationSpinRadiusM}
          stationSpinRpm={stationSpinRpm}
          testActive={testActive}
          dragPayload={dragPayload}
          selectedHardpointId={selectedHardpointId}
          onSelectHardpoint={setSelectedHardpointId}
          onRemoveHardpoint={handleRemoveHardpoint}
          onSnapTargetChange={handleSnapTargetChange}
        />
      </div>

      {/* Floating Interactive Snap-Tree Toolbar (Ship Mode) */}
      {mode === 'ship' && (
        <div className="pointer-events-none fixed top-[58px] left-0 right-0 z-30 flex flex-col items-center gap-1.5">
          <DesignerToolbar
            hullId={hullId}
            hullConfig={assemblyTree.hullConfig}
            hideLegacyHullButton={assemblyTree.hullBlocks !== undefined}
            onChangeHullConfig={(patch) => commitTree(setAssemblyHullConfig(assemblyTree, patch))}
            activeSymmetry={activeSymmetry}
            onChangeSymmetry={setActiveSymmetry}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            paintLivery={assemblyTree.paint}
            onChangePaint={(patch) => commitTree(setAssemblyPaint(assemblyTree, patch))}
            testActive={testActive}
            onToggleTestFire={() => setTestActive((v) => !v)}
            selectedNode={selectedNode}
            onUpdateSelectedNode={(patch) => {
              if (!selectedNode) return;
              commitTree(updateAssemblyNode(assemblyTree, selectedNode.id, patch));
            }}
            onRemoveSelectedNode={() => {
              if (!selectedNode) return;
              commitTree(removeAssemblyNode(assemblyTree, selectedNode.id));
              setSelectedNodeId(null);
            }}
          />
          {selectedHullBlock && (
            <SporeBlockInspector
              block={selectedHullBlock}
              blockCount={hullBlocks.length}
              gizmoMode={gizmoMode}
              onChangeGizmoMode={setGizmoMode}
              onUpdateBlock={(patch) =>
                commitTree(updateSporeHullBlock(assemblyTree, selectedHullBlock.id, patch))
              }
              onDuplicate={handleDuplicateSelectedBlock}
              onDelete={() => handleRemoveHullBlock(selectedHullBlock.id)}
              onDeselect={() => setSelectedHullBlockId(null)}
            />
          )}
        </div>
      )}

      {/* Floating Emerald SNAP / INSTALL Badge Directly Below Active 3D Collar */}
      {dragPayload && snapTarget && (
        <div
          style={{
            left: snapTarget.x,
            top: snapTarget.hardpointId === 'hull_surface' ? snapTarget.y + 72 : snapTarget.y + 34,
          }}
          className="pointer-events-none fixed -translate-x-1/2 z-50 px-2.5 py-1 rounded-sm border border-ok/85 bg-[#0a2d24]/95 shadow-[0_0_16px_rgba(16,185,129,0.5)] font-mono text-[10px] font-semibold tracking-[0.06em] text-ok whitespace-nowrap"
        >
          {snapTarget.hardpointId === 'hull_surface'
            ? `SNAP TO HULL${dragPayload.mirrorX ? ' · MIRROR X' : ''}`
            : `SNAP / INSTALL · ${snapTarget.label.toUpperCase()}`}
        </div>
      )}

      {/* Translucent 3D Drag Ghost Badge While Over the Palette */}
      {dragPayload && !snapTarget && (
        <div
          style={{ left: dragPayload.clientX + 14, top: dragPayload.clientY + 14 }}
          className="pointer-events-none fixed z-50 flex items-center gap-2 px-2 py-1.5 rounded-sm border border-signal/70 bg-[rgb(8_16_28/0.92)] shadow-zk-2 backdrop-blur-sm"
        >
          {(() => {
            const url =
              dragPayload.kind === 'hull_block'
                ? sporeThumbs[dragPayload.partId]
                : thumbs[dragPayload.kind === 'station' ? `bay:${dragPayload.partId}` : dragPayload.partId];
            return url ? (
              <img src={url} alt="" className="size-8 object-contain" draggable={false} />
            ) : null;
          })()}
          <span className="font-mono text-[10px] text-ink whitespace-nowrap">{dragPayload.label}</span>
        </div>
      )}

      {/* Confirmation Toast */}
      {toast && (
        <div className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-50 px-3 py-1.5 rounded-sm border border-ok/60 bg-[#08261f]/90 font-mono text-[11px] text-ok shadow-zk-2">
          {toast}
        </div>
      )}

      {/* Top Navigation Tab Bar */}
      <header className="pointer-events-auto fixed top-0 left-0 right-0 h-12 px-4 flex items-center justify-between border-b border-line bg-[rgb(5_10_20/0.82)] backdrop-blur-md z-30">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onSwitchTool('ship_designer')}
            className={cx(
              'h-8 px-3.5 rounded-sm font-mono text-[11px] font-semibold tracking-[0.06em] border cursor-pointer transition-colors',
              mode === 'ship'
                ? 'border-signal/65 bg-signal/16 text-ink'
                : 'border-transparent text-ink-3 hover:text-ink hover:bg-fill-1'
            )}
          >
            SHIP DESIGNER
          </button>
          <button
            type="button"
            onClick={() => onSwitchTool('station_designer')}
            className={cx(
              'h-8 px-3.5 rounded-sm font-mono text-[11px] font-semibold tracking-[0.06em] border cursor-pointer transition-colors',
              mode === 'station'
                ? 'border-signal/65 bg-signal/16 text-ink'
                : 'border-transparent text-ink-3 hover:text-ink hover:bg-fill-1'
            )}
          >
            STATION DESIGNER
          </button>
          <button
            type="button"
            onClick={() => onSwitchTool('empire_designer')}
            className="h-8 px-3.5 rounded-sm font-mono text-[11px] font-semibold tracking-[0.06em] border border-transparent text-ink-3 hover:text-ink hover:bg-fill-1 cursor-pointer transition-colors"
          >
            EMPIRE DESIGNER
          </button>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden sm:inline font-mono text-[9.5px] text-ink-3">
            Drag hull parts to sculpt · Drag space to orbit · Right-click to remove
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drydock"
            className="size-8 rounded-sm border border-line bg-fill-1 flex items-center justify-center text-ink-2 hover:text-ink hover:bg-fill-2 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>
      </header>

      {/* Left Floating Modules & Components 3D Thumbnail Palette */}
      <aside className="pointer-events-auto zk-glass fixed left-3 top-[60px] bottom-[68px] z-20 w-[256px] max-w-[30vw] rounded-md border border-rim/90 bg-[rgb(6_10_18/0.86)] backdrop-blur-md shadow-zk-2 flex flex-col overflow-hidden">
        {mode === 'ship' ? (
          <div className="shrink-0 p-1.5 border-b border-line grid grid-cols-2 gap-1 bg-[rgb(4_8_16/0.6)]">
            <button
              type="button"
              onClick={() => setLeftPaletteTab('sculpt')}
              className={cx(
                'h-7 rounded-xs font-mono text-[9.5px] font-semibold uppercase tracking-[0.06em] border cursor-pointer transition-colors',
                leftPaletteTab === 'sculpt'
                  ? 'border-signal/70 bg-signal/18 text-signal'
                  : 'border-transparent text-ink-3 hover:text-ink hover:bg-fill-1'
              )}
            >
              Hull Sculpt
            </button>
            <button
              type="button"
              onClick={() => setLeftPaletteTab('modules')}
              className={cx(
                'h-7 rounded-xs font-mono text-[9.5px] font-semibold uppercase tracking-[0.06em] border cursor-pointer transition-colors',
                leftPaletteTab === 'modules'
                  ? 'border-signal/70 bg-signal/18 text-signal'
                  : 'border-transparent text-ink-3 hover:text-ink hover:bg-fill-1'
              )}
            >
              Modules
            </button>
          </div>
        ) : (
          <div className="shrink-0 px-3 py-2 border-b border-line flex items-center justify-between">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.07em] text-ink">
              Station Bay Modules
            </span>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto p-2 flex flex-col gap-2">
          {mode === 'ship' && leftPaletteTab === 'sculpt' && (
            <SporeHullPalette
              thumbnails={sporeThumbs}
              blockCount={hullBlocks.length}
              onStartDragHullBlock={(e, kind, label, defaultMirrorX) =>
                startDrag(e, 'hull_block', kind, label, undefined, defaultMirrorX)
              }
              onResetHull={() => {
                commitTree(resetSporeHullBlocks(assemblyTree));
                setSelectedHullBlockId(null);
                flashToast('Hull reset to default sculpture');
              }}
              onBlankHull={handleNewBlankShip}
            />
          )}
          {mode === 'ship' && leftPaletteTab === 'modules' && (
            <BlueprintLibraryBar
              savedDesigns={state.shipDesigns}
              activeDesignId={activeDesignId}
              onApplyTemplate={handleApplyTemplate}
              onNewBlank={handleNewBlankShip}
              onLoadDesign={handleLoadShipDesign}
              onCloneDesign={handleCloneShipDesign}
              onDeleteDesign={(id) => {
                onDeleteShipDesign?.(id);
                flashToast('Blueprint deleted');
              }}
              eligibleRefitCount={eligibleRefitFleets.length}
              refitCostLabel={refitCostLabel}
              onRefitEligible={() => {
                onRefitFleetsToDesign?.(shipDesign);
                flashToast(`Queued refit for ${eligibleRefitFleets.length} ship(s)`);
              }}
            />
          )}
          {mode === 'ship' ? (
            leftPaletteTab === 'modules' &&
            SHIP_PALETTE_CATEGORIES.map((cat) => {
              const isOpen = !collapsed[cat];
              return (
                <div key={cat} className="flex flex-col gap-1">
                  <button
                    type="button"
                    onClick={() => setCollapsed((p) => ({ ...p, [cat]: !p[cat] }))}
                    className="flex items-center justify-between px-1.5 py-1 rounded-xs hover:bg-fill-1 cursor-pointer"
                  >
                    <span className="font-mono text-[9.5px] uppercase tracking-[0.05em] text-ink-2">
                      {CATEGORY_LABEL[cat]}
                    </span>
                    {isOpen ? (
                      <ChevronDown className="size-3 text-ink-3" />
                    ) : (
                      <ChevronRight className="size-3 text-ink-3" />
                    )}
                  </button>
                  {isOpen && (
                    <div className="grid grid-cols-3 gap-1">
                      {SHIP_MODULES_BY_CATEGORY[cat].map((mod) => {
                        const stackCount =
                          cat === 'propulsion'
                            ? shipThrusters.filter((id) => id === mod.id).length
                            : shipModules[cat] === mod.id
                              ? 1
                              : 0;
                        const installed = stackCount > 0;
                        const thumbUrl = thumbs[mod.id];
                        return (
                          <button
                            key={mod.id}
                            type="button"
                            onPointerDown={(e) => startDrag(e, 'ship', mod.id, mod.label, cat)}
                            title={`${mod.label}${mod.tierLabel ? ` (${mod.tierLabel})` : ''}${mod.roleNote ? ` — ${mod.roleNote}` : ''}`}
                            className={cx(
                              'relative flex flex-col items-center gap-0.5 p-1 rounded-sm border cursor-grab active:cursor-grabbing transition-colors',
                              installed
                                ? 'border-ok/70 bg-ok/12 text-ink shadow-[0_0_8px_rgba(79,214,162,0.18)]'
                                : 'border-line bg-fill-1/85 text-ink-2 hover:border-signal/60 hover:bg-fill-2'
                            )}
                          >
                            {cat === 'propulsion' && stackCount > 0 && (
                              <span className="absolute top-0.5 right-0.5 px-1 rounded-xs bg-ok text-[#041510] font-mono text-[8px] font-bold leading-tight">
                                ×{stackCount}
                              </span>
                            )}
                            {cat === 'propulsion' && mod.orbitalOnly && (
                              <span
                                data-orbital-thruster-badge
                                title="Orbital-only ignition — cannot fire in atmosphere or on surface launch pads"
                                className="absolute top-0.5 left-0.5 px-1 rounded-xs border border-amber-400/60 bg-amber-500/20 text-amber-300 font-mono text-[6.5px] font-bold leading-tight uppercase"
                              >
                                ORB
                              </span>
                            )}
                            <div className="w-full aspect-square rounded-[2px] bg-[#0a1322]/90 flex items-center justify-center overflow-hidden">
                              {thumbUrl ? (
                                <img
                                  src={thumbUrl}
                                  alt={mod.label}
                                  className="w-full h-full object-contain pointer-events-none"
                                  draggable={false}
                                />
                              ) : (
                                <span className="font-mono text-[8px] text-ink-3">3D</span>
                              )}
                            </div>
                            <span className="text-[8.5px] leading-[1.1] text-center line-clamp-2 w-full">
                              {mod.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-sm bg-fill-1 border border-line">
                {(['orbital', 'stanford_torus', 'oneill_cylinder', 'aerostat'] as const).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => handleSwitchChassis(ch)}
                    className={cx(
                      'inline-flex items-center justify-center gap-1 h-7 rounded-xs text-[9.5px] font-medium cursor-pointer',
                      stationChassis === ch
                        ? ch === 'aerostat'
                          ? 'bg-signal/20 text-signal'
                          : 'bg-accent/20 text-accent'
                        : 'text-ink-2 hover:text-ink'
                    )}
                  >
                    {ch === 'aerostat' ? <Cloud className="size-3" /> : <Orbit className="size-3" />}
                    {STATION_CORE_DEFS[ch].shortLabel}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {availableStationBays.map((bay) => {
                  const thumbUrl = thumbs[`bay:${bay.id}`];
                  const isUsed = stationBays.includes(bay.id);
                  return (
                    <button
                      key={bay.id}
                      type="button"
                      onPointerDown={(e) => startDrag(e, 'station', bay.id, bay.label)}
                      title={`${bay.label} — Drag onto docking collar`}
                      className={cx(
                        'flex flex-col items-center gap-1 p-1.5 rounded-sm border cursor-grab active:cursor-grabbing transition-colors',
                        isUsed
                          ? 'border-ok/65 bg-ok/10 text-ink'
                          : 'border-line bg-fill-1/85 text-ink-2 hover:border-signal/60 hover:bg-fill-2'
                      )}
                    >
                      <div className="w-full aspect-square rounded-[2px] bg-[#0a1322]/90 flex items-center justify-center overflow-hidden">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={bay.label}
                            className="w-full h-full object-contain pointer-events-none"
                            draggable={false}
                          />
                        ) : (
                          <StationRoleIcon role={bay.id} size={22} className="text-signal" />
                        )}
                      </div>
                      <span className="text-[9px] leading-tight font-medium text-center line-clamp-2">
                        {bay.label}
                      </span>
                      <ResourceFlowStrip outputs={bay.outputs} research={bay.research} iconSize={9} />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Right Floating Design Analysis Panel */}
      <div className="pointer-events-none fixed right-3 top-[60px] bottom-[68px] z-20 flex flex-col justify-start">
        <DrydockAnalysisPanel
          mode={mode}
          resources={player.resources}
          shipDesign={mode === 'ship' ? shipDesign : null}
          shipModules={shipModules}
          shipThrusters={shipThrusters}
          maxThrusters={maxThrustersForHull}
          savedShipDesigns={state.shipDesigns}
          selectedBodyGravityG={selectedBody?.gravityG}
          selectedBodyName={selectedBody?.name}
          bodies={state.bodies}
          originBodyId={selectedBody?.id}
          activeEngineMode={activeEngineMode}
          onChangeEngineMode={setActiveEngineMode}
          propellantTanksT={propellantTanksT}
          onChangePropellantTanks={handleChangePropellantTanks}
          onLoadShipDesign={handleLoadShipDesign}
          onRemoveShipSlot={(cat) => handleRemoveHardpoint(cat)}
          onRemoveThrusterAt={handleRemoveThrusterAt}
          fuelMassT={fuelMassT}
          oneWayNoBrake={oneWayNoBrake}
          asymmetricMass={asymmetricMass}
          onChangeFuelMassT={handleChangeFuelMassT}
          onToggleOneWay={() => setOneWayNoBrake((v) => !v)}
          onToggleAsymMass={() => setAsymmetricMass((v) => !v)}
          stationDesign={mode === 'station' ? stationDesign : null}
          stationBays={stationBays}
          savedStationDesigns={state.stationDesigns}
          stationChassis={stationChassis}
          onChangeStationChassis={handleSwitchChassis}
          stationSpinRadiusM={stationSpinRadiusM}
          stationSpinRpm={stationSpinRpm}
          onChangeStationSpinRadiusM={setStationSpinRadiusM}
          onChangeStationSpinRpm={setStationSpinRpm}
          stationMaterialFinish={stationFinish}
          onChangeStationMaterialFinish={setStationFinish}
          homeworldGravityG={player.homeworldGravityG ?? 1.0}
          expandingLabel={expandingStation ? `${expandingStation.bodyName} #${expandingStation.slotIndex + 1}` : null}
          expansionDelta={expansionDelta}
          canAffordExpansion={Boolean(expansionDelta?.hasChanges && canAfford(player.resources, expansionDelta.deltaCost))}
          onQueueExpansion={() => {
            if (!expandingStation || !onQueueStationExpansion || !expansionDelta?.hasChanges) return;
            onQueueStationExpansion({
              kind: 'expand_station',
              bodyId: expandingStation.bodyId,
              slotKind: expandingStation.slotKind,
              slotIndex: expandingStation.slotIndex,
              targetDesignId: stationDesign.id,
              targetDesignName: stationDesign.name,
              targetChassis: stationDesign.chassis,
              targetBays: [...stationDesign.bays],
              targetSpinRadiusM: stationDesign.spinRadiusM,
              targetSpinRpm: stationDesign.spinRpm,
            });
            flashToast(`Queued live expansion (${expansionDelta.deltaMonths}m)`);
            onClose();
          }}
          onLoadStationDesign={(d) => {
            const core = STATION_CORE_DEFS[d.chassis] ?? STATION_CORE_DEFS.orbital;
            setStationChassis(d.chassis);
            setStationName(d.name);
            setStationSpinRadiusM(d.spinRadiusM ?? core.defaultRadiusM);
            setStationSpinRpm(d.spinRpm ?? core.defaultRpm);
            const next: Array<StationBayId | null> = Array.from(
              { length: core.maxBays },
              (_, i) => d.bays[i] ?? null
            );
            setStationBays(next);
          }}
          onRemoveStationBay={(i) => handleRemoveHardpoint(`bay-${i}`)}
        />
      </div>

      {/* Bottom Studio Control Bar */}
      <footer className="pointer-events-auto fixed left-3 right-3 bottom-3 h-12 px-3 rounded-md border border-rim/90 bg-[rgb(6_10_18/0.9)] backdrop-blur-md shadow-zk-2 z-30 flex items-center justify-between gap-2 overflow-x-auto">
        {mode === 'ship' ? (
          <div className="flex items-center gap-1 shrink-0">
            {SHIP_CLASS_LIST.map((hull) => {
              const b = getHullBadge(hull.id);
              const active = hullId === hull.id;
              return (
                <button
                  key={hull.id}
                  type="button"
                  onClick={() => {
                    setHullId(hull.id);
                    setShipName(`${hull.label} Mk II`);
                    setSelectedHullBlockId(null);
                    commitTree({
                      ...assemblyTree,
                      rootHullId: hull.id,
                      hullBlocks: createDefaultSporeHull(hull.id),
                    });
                    handleChangeFuelMassT(HULL_PROPULSION_DEFAULTS[hull.id].defaultFuelMassT);
                  }}
                  title={`${hull.label} (${b})`}
                  className={cx(
                    'h-7 px-1.5 rounded-xs border font-mono text-[9px] whitespace-nowrap cursor-pointer transition-colors',
                    active
                      ? b === 'FTL ONLY'
                        ? 'border-accent/70 bg-accent/18 text-accent font-semibold'
                        : 'border-signal/70 bg-signal/18 text-ink font-semibold'
                      : 'border-line bg-fill-1 text-ink-3 hover:text-ink'
                  )}
                >
                  {hull.label.replace('Orbital ', '').replace('First ', '').replace('System ', '').replace('Bulk ', '').replace('Recon ', '').replace('Survey ', '').replace('Colony ', '')}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
            <span className="px-2 py-1 rounded-xs border border-line bg-fill-1 text-ink-2">
              CHASSIS: {(STATION_CORE_DEFS[stationChassis]?.label ?? 'Orbital Station').toUpperCase()}
              {isOrbitalChassis(stationChassis) && stationSpinRpm > 0 ? ` · ${stationSpinRpm.toFixed(1)} RPM` : ''}
            </span>
          </div>
        )}

        <div className="flex items-center gap-2 shrink-0 ml-auto">
          <input
            type="text"
            value={mode === 'ship' ? shipName : stationName}
            maxLength={28}
            onChange={(e) => (mode === 'ship' ? setShipName(e.target.value) : setStationName(e.target.value))}
            placeholder="Design Name"
            className="w-32 h-8 px-2 rounded-sm bg-fill-1 border border-line text-[11px] text-ink focus:outline-none focus:border-signal"
          />

          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-sm border border-ok/75 bg-[#0e3f32] hover:bg-[#145745] font-mono text-[10px] font-semibold uppercase tracking-[0.04em] text-ok cursor-pointer whitespace-nowrap"
          >
            <Check className="size-3.5" />
            Save
          </button>

          <button
            type="button"
            onClick={() => setTestActive((v) => !v)}
            className={cx(
              'inline-flex items-center gap-1 h-8 px-2.5 rounded-sm border font-mono text-[9.5px] font-semibold uppercase tracking-[0.04em] cursor-pointer whitespace-nowrap transition-colors',
              testActive
                ? 'border-amber-400/80 bg-amber-500/25 text-amber-200'
                : 'border-signal/60 bg-signal/16 text-signal hover:bg-signal/26'
            )}
          >
            {mode === 'ship' ? <Flame className="size-3.5" /> : <RotateCcw className="size-3.5" />}
            {mode === 'ship' ? 'Burn' : 'Test'}
          </button>

          <button
            type="button"
            onClick={handleStrip}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-sm border border-danger/60 bg-danger/14 hover:bg-danger/24 font-mono text-[9.5px] font-semibold uppercase tracking-[0.04em] text-danger cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="size-3.5" />
            Strip
          </button>
        </div>
      </footer>
    </div>
  );
}
