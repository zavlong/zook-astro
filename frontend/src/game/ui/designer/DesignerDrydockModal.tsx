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
  computeShipDesignStats,
  computeStationDesignStats,
  getHullBadge,
  HULL_PROPULSION_DEFAULTS,
  SHIP_MODULES_BY_CATEGORY,
  SHIP_SLOT_CATEGORIES,
  STATION_BAYS,
} from '../../sim/designerCatalog';
import { HULL_MAX_THRUSTERS } from '../../sim/propulsionFuel';
import type {
  GameState,
  ShipClassId,
  ShipDesign,
  ShipSlotCategory,
  StationBayId,
  StationChassis,
  StationDesign,
} from '../../sim/types';
import type { RailToolId } from '../IconRail';
import { ResourceFlowStrip, StationRoleIcon } from '../ResourceIcons';
import { DrydockAnalysisPanel } from './DrydockAnalysisPanel';
import {
  DrydockBay3D,
  type ActiveDragPayload,
  type SnapBadgeState,
} from './DrydockBay3D';
import { getCachedPartThumbnails } from './drydockPartMeshes';

const CATEGORY_LABEL: Record<ShipSlotCategory, string> = {
  propulsion: 'Sublight Thrusters',
  ftl: 'FTL Drive (Interstellar)',
  power: 'Power & Radiators',
  cargo: 'Cargo & Habitats',
  sensors: 'Sensors & Avionics',
  weapons: 'Armor & Weapons',
};

const DEFAULT_SHIP_MODULES: Partial<Record<ShipSlotCategory, string>> = {
  propulsion: 'hydrox_bell',
  power: 'pv_wing',
  cargo: 'payload_pod',
  sensors: 'optical_mast',
  weapons: 'whipple_plate',
};

export interface DesignerDrydockModalProps {
  mode: 'ship' | 'station';
  state: GameState;
  selectedBodyId?: string;
  onSwitchTool: (tool: RailToolId) => void;
  onClose: () => void;
  onSaveShipDesign: (design: ShipDesign) => void;
  onSaveStationDesign: (design: StationDesign) => void;
}

export function DesignerDrydockModal({
  mode,
  state,
  selectedBodyId,
  onSwitchTool,
  onClose,
  onSaveShipDesign,
  onSaveStationDesign,
}: DesignerDrydockModalProps) {
  const player = state.factions.find((f) => f.isPlayer)!;
  const selectedBody =
    state.bodies.find((b) => b.id === selectedBodyId) ??
    state.bodies.find((b) => b.isHomeworld) ??
    state.bodies[0];
  const thumbs = useMemo(() => getCachedPartThumbnails(), []);

  // Ship state (allows empty slots when user strips hull to build from scratch!)
  const [hullId, setHullId] = useState<ShipClassId>('shuttle');
  const [shipName, setShipName] = useState('Expedition Mk II');
  const [shipModules, setShipModules] = useState<Partial<Record<ShipSlotCategory, string>>>(
    () => ({ ...DEFAULT_SHIP_MODULES })
  );
  const [shipThrusters, setShipThrusters] = useState<string[]>(() => ['hydrox_bell']);
  const [fuelMassT, setFuelMassT] = useState<number>(
    () => HULL_PROPULSION_DEFAULTS.shuttle.defaultFuelMassT + 15
  );
  const [oneWayNoBrake, setOneWayNoBrake] = useState(false);
  const [asymmetricMass, setAsymmetricMass] = useState(false);

  // Station state (4 radial collars for Orbital, 3 suspended collars for Aerostat)
  const [stationChassis, setStationChassis] = useState<StationChassis>('orbital');
  const [stationName, setStationName] = useState('Orbital Hub Mk II');
  const [stationBays, setStationBays] = useState<Array<StationBayId | null>>([
    'sensor_relay',
    'solar_radiator',
    null,
    null,
  ]);

  const [collapsed, setCollapsed] = useState<Partial<Record<ShipSlotCategory, boolean>>>({});
  const [testActive, setTestActive] = useState(false);
  const [selectedHardpointId, setSelectedHardpointId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Pointer-based drag-and-drop state
  const [dragPayload, setDragPayload] = useState<ActiveDragPayload | null>(null);
  const [snapTarget, setSnapTarget] = useState<SnapBadgeState | null>(null);
  const dragRef = useRef<{
    kind: 'ship' | 'station';
    partId: string;
    label: string;
    category?: ShipSlotCategory;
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
    return computeShipDesignStats(
      hullId,
      shipModules,
      shipName,
      `custom-${hullId}-${shipName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 16) || 'v1'}`,
      fuelMassT,
      shipThrusters,
      { crewHomeworldGravityG: player.homeworldGravityG ?? 1.0 }
    );
  }, [hullId, shipModules, shipThrusters, shipName, fuelMassT, player.homeworldGravityG]);

  const stationDesign = useMemo(() => {
    const activeBays = stationBays.filter((b): b is StationBayId => b !== null);
    return computeStationDesignStats(
      stationChassis,
      activeBays.length > 0 ? activeBays : ['sensor_relay'],
      stationName,
      `stn-${stationChassis}`
    );
  }, [stationChassis, stationBays, stationName]);

  const installShipPart = useCallback(
    (category: ShipSlotCategory, partId: string, label: string) => {
      if (category === 'propulsion') {
        const maxSlots = HULL_MAX_THRUSTERS[hullId] ?? 3;
        setShipThrusters((prev) => {
          if (prev.length >= maxSlots) {
            flashToast(`Max ${maxSlots} thrusters on this hull — remove one first`);
            return prev;
          }
          const next = [...prev, partId];
          setShipModules((m) => ({ ...m, propulsion: next[0] }));
          flashToast(`Stacked ${label} (${next.length}/${maxSlots})`);
          return next;
        });
        setSelectedHardpointId('propulsion');
        return;
      }
      setShipModules((prev) => ({ ...prev, [category]: partId }));
      setSelectedHardpointId(category);
      flashToast(`Installed ${label}`);
    },
    [hullId, flashToast]
  );

  const installStationBay = useCallback(
    (bayId: StationBayId, label: string, targetHardpointId?: string | null) => {
      const maxSlots = stationChassis === 'aerostat' ? 3 : 4;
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
        // Fast click-to-install fallback
        if (dr.kind === 'ship' && dr.category) {
          installShipPart(dr.category, dr.partId, dr.label);
        } else if (dr.kind === 'station') {
          installStationBay(dr.partId as StationBayId, dr.label);
        }
        return;
      }

      if (snap) {
        if (dr.kind === 'ship' && dr.category) {
          installShipPart(dr.category, dr.partId, dr.label);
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
  }, [installShipPart, installStationBay]);

  const startDrag = (
    e: React.PointerEvent,
    kind: 'ship' | 'station',
    partId: string,
    label: string,
    category?: ShipSlotCategory
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    dragRef.current = {
      kind,
      partId,
      label,
      category,
      startX: e.clientX,
      startY: e.clientY,
      dragging: false,
    };
  };

  const handleRemoveThrusterAt = useCallback((idx: number) => {
    setShipThrusters((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      setShipModules((m) => {
        const copy = { ...m };
        if (next.length > 0) copy.propulsion = next[0];
        else delete copy.propulsion;
        return copy;
      });
      return next;
    });
  }, []);

  const handleRemoveHardpoint = useCallback((id: string) => {
    if (mode === 'ship') {
      if (id === 'propulsion') {
        setShipThrusters((prev) => {
          const next = prev.slice(0, -1);
          setShipModules((m) => {
            const copy = { ...m };
            if (next.length > 0) copy.propulsion = next[0];
            else delete copy.propulsion;
            return copy;
          });
          return next;
        });
        return;
      }
      setShipModules((prev) => {
        const next = { ...prev };
        delete next[id as ShipSlotCategory];
        return next;
      });
    } else if (id.startsWith('bay-')) {
      const idx = parseInt(id.slice(4), 10);
      setStationBays((prev) => prev.map((v, i) => (i === idx ? null : v)));
    }
  }, [mode]);

  const handleSwitchChassis = (nextChassis: StationChassis) => {
    setStationChassis(nextChassis);
    setSelectedHardpointId(null);
    if (nextChassis === 'aerostat') {
      setStationBays(['gas_scoop', 'solar_radiator', null]);
      setStationName('Cloud Aerostat Mk II');
    } else {
      setStationBays(['sensor_relay', 'solar_radiator', null, null]);
      setStationName('Orbital Hub Mk II');
    }
  };

  const handleStrip = () => {
    if (mode === 'ship') {
      setShipModules({});
      setShipThrusters([]);
      flashToast('Hull stripped — drag modules onto collars');
    } else {
      setStationBays(stationChassis === 'aerostat' ? [null, null, null] : [null, null, null, null]);
      flashToast('Bays cleared — drag modules onto collars');
    }
  };

  const handleSave = () => {
    if (mode === 'ship') {
      onSaveShipDesign({ ...shipDesign, id: `custom-${Date.now()}` });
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
          stationChassis={stationChassis}
          stationBays={stationBays}
          testActive={testActive}
          dragPayload={dragPayload}
          selectedHardpointId={selectedHardpointId}
          onSelectHardpoint={setSelectedHardpointId}
          onRemoveHardpoint={handleRemoveHardpoint}
          onSnapTargetChange={handleSnapTargetChange}
        />
      </div>

      {/* Floating Emerald SNAP / INSTALL Badge Directly Below Active 3D Collar */}
      {dragPayload && snapTarget && (
        <div
          style={{ left: snapTarget.x, top: snapTarget.y + 34 }}
          className="pointer-events-none fixed -translate-x-1/2 z-50 px-2.5 py-1 rounded-sm border border-ok/85 bg-[#0a2d24]/95 shadow-[0_0_16px_rgba(16,185,129,0.5)] font-mono text-[10px] font-semibold tracking-[0.06em] text-ok whitespace-nowrap"
        >
          SNAP / INSTALL · {snapTarget.label.toUpperCase()}
        </div>
      )}

      {/* Translucent 3D Drag Ghost Badge While Over the Palette */}
      {dragPayload && !snapTarget && (
        <div
          style={{ left: dragPayload.clientX + 14, top: dragPayload.clientY + 14 }}
          className="pointer-events-none fixed z-50 flex items-center gap-2 px-2 py-1.5 rounded-sm border border-signal/70 bg-[rgb(8_16_28/0.92)] shadow-zk-2 backdrop-blur-sm"
        >
          {thumbs[dragPayload.kind === 'station' ? `bay:${dragPayload.partId}` : dragPayload.partId] && (
            <img
              src={thumbs[dragPayload.kind === 'station' ? `bay:${dragPayload.partId}` : dragPayload.partId]}
              alt=""
              className="size-8 object-contain"
              draggable={false}
            />
          )}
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
            Drag 3D parts onto docking rings · Right-click ring to remove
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
        <div className="shrink-0 px-3 py-2 border-b border-line flex items-center justify-between">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.07em] text-ink">
            {mode === 'ship' ? 'Modules & Components' : 'Station Bay Modules'}
          </span>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-2 flex flex-col gap-2">
          {mode === 'ship' ? (
            SHIP_SLOT_CATEGORIES.map((cat) => {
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
                <button
                  type="button"
                  onClick={() => handleSwitchChassis('orbital')}
                  className={cx(
                    'inline-flex items-center justify-center gap-1 h-7 rounded-xs text-[10px] font-medium cursor-pointer',
                    stationChassis === 'orbital' ? 'bg-accent/20 text-accent' : 'text-ink-2 hover:text-ink'
                  )}
                >
                  <Orbit className="size-3" /> Orbital
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchChassis('aerostat')}
                  className={cx(
                    'inline-flex items-center justify-center gap-1 h-7 rounded-xs text-[10px] font-medium cursor-pointer',
                    stationChassis === 'aerostat' ? 'bg-signal/20 text-signal' : 'text-ink-2 hover:text-ink'
                  )}
                >
                  <Cloud className="size-3" /> Aerostat
                </button>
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
          maxThrusters={HULL_MAX_THRUSTERS[hullId] ?? 3}
          savedShipDesigns={state.shipDesigns}
          selectedBodyGravityG={selectedBody?.gravityG}
          selectedBodyName={selectedBody?.name}
          onLoadShipDesign={(d) => {
            setHullId(d.hullId);
            setShipName(d.name);
            setShipModules({ ...d.modules });
            setShipThrusters(
              d.thrusters && d.thrusters.length > 0
                ? [...d.thrusters]
                : d.modules.propulsion
                  ? [d.modules.propulsion]
                  : []
            );
            setFuelMassT(
              d.propulsion?.fuelMassT ?? HULL_PROPULSION_DEFAULTS[d.hullId].defaultFuelMassT
            );
          }}
          onRemoveShipSlot={(cat) => handleRemoveHardpoint(cat)}
          onRemoveThrusterAt={handleRemoveThrusterAt}
          fuelMassT={fuelMassT}
          oneWayNoBrake={oneWayNoBrake}
          asymmetricMass={asymmetricMass}
          onChangeFuelMassT={setFuelMassT}
          onToggleOneWay={() => setOneWayNoBrake((v) => !v)}
          onToggleAsymMass={() => setAsymmetricMass((v) => !v)}
          stationDesign={mode === 'station' ? stationDesign : null}
          stationBays={stationBays}
          savedStationDesigns={state.stationDesigns}
          onLoadStationDesign={(d) => {
            setStationChassis(d.chassis);
            setStationName(d.name);
            const maxSlots = d.chassis === 'aerostat' ? 3 : 4;
            const next: Array<StationBayId | null> = Array.from(
              { length: maxSlots },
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
                    setFuelMassT(HULL_PROPULSION_DEFAULTS[hull.id].defaultFuelMassT);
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
              CHASSIS: {stationChassis === 'aerostat' ? 'CLOUD AEROSTAT' : 'ORBITAL STATION'}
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
