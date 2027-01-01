/**
 * Zook Astro: Early Space Age — Drydock Right Floating Design Analysis Panel
 *
 * Crisp segmented telemetry bars matching the reference studio mockup, strictly
 * using SVG resource icons (`ResourceCostStrip` / `ResourceFlowStrip`) with zero
 * 3-letter resource ticker tags.
 */

import { X } from 'lucide-react';
import { Badge } from '../../../components/ui/Badge';
import { cx } from '../../../core/utils/cx';
import { SHIP_MODULES, STATION_BAY_BY_ID } from '../../sim/designerCatalog';
import type {
  ResourceMap,
  ShipDesign,
  ShipSlotCategory,
  StationBayId,
  StationDesign,
} from '../../sim/types';
import { ResourceCostStrip, ResourceFlowStrip, StationRoleIcon } from '../ResourceIcons';
import { ShipMobilityReadout } from './ShipMobilityReadout';

function SegmentedBar({
  label,
  valueText,
  pct,
  tone,
}: {
  label: string;
  valueText: string;
  pct: number;
  tone: 'ok' | 'signal' | 'accent' | 'warn';
}) {
  const segs = 12;
  const filled = Math.max(0, Math.min(segs, Math.round((pct / 100) * segs)));
  const colorClass =
    tone === 'ok'
      ? 'bg-ok'
      : tone === 'accent'
        ? 'bg-accent'
        : tone === 'warn'
          ? 'bg-warn'
          : 'bg-signal';

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[9.5px] font-mono">
        <span className="uppercase tracking-[0.04em] text-ink-3">{label}</span>
        <span className="text-ink zk-num">{valueText}</span>
      </div>
      <div className="grid grid-cols-12 gap-0.5 h-1.5">
        {Array.from({ length: segs }, (_, i) => (
          <div
            key={i}
            className={cx('rounded-[1px] transition-colors', i < filled ? colorClass : 'bg-fill-2/80')}
          />
        ))}
      </div>
    </div>
  );
}

const SLOT_ORDER: readonly ShipSlotCategory[] = ['propulsion', 'power', 'cargo', 'sensors', 'weapons'];

const SLOT_SHORT: Record<ShipSlotCategory, string> = {
  propulsion: 'PROP',
  power: 'PWR',
  cargo: 'CARGO',
  sensors: 'SENS',
  weapons: 'DEF',
};

export interface DrydockAnalysisPanelProps {
  mode: 'ship' | 'station';
  resources: ResourceMap;
  shipDesign: ShipDesign | null;
  shipModules: Partial<Record<ShipSlotCategory, string>>;
  savedShipDesigns: readonly ShipDesign[];
  onLoadShipDesign: (design: ShipDesign) => void;
  onRemoveShipSlot: (cat: ShipSlotCategory) => void;
  fuelMassT: number;
  oneWayNoBrake: boolean;
  asymmetricMass: boolean;
  onChangeFuelMassT: (val: number) => void;
  onToggleOneWay: () => void;
  onToggleAsymMass: () => void;
  stationDesign: StationDesign | null;
  stationBays: Array<StationBayId | null>;
  savedStationDesigns: readonly StationDesign[];
  onLoadStationDesign: (design: StationDesign) => void;
  onRemoveStationBay: (index: number) => void;
}

export function DrydockAnalysisPanel({
  mode,
  resources,
  shipDesign,
  shipModules,
  savedShipDesigns,
  onLoadShipDesign,
  onRemoveShipSlot,
  fuelMassT,
  oneWayNoBrake,
  asymmetricMass,
  onChangeFuelMassT,
  onToggleOneWay,
  onToggleAsymMass,
  stationDesign,
  stationBays,
  savedStationDesigns,
  onLoadStationDesign,
  onRemoveStationBay,
}: DrydockAnalysisPanelProps) {
  if (mode === 'ship' && shipDesign) {
    const installedCount = SLOT_ORDER.filter((c) => Boolean(shipModules[c])).length;
    const massT = Math.round(shipDesign.kinematics?.wetMassT ?? (48 + shipDesign.maxHull * 0.95));
    const powerGen = shipModules.power === 'fission_bus' ? 95 : shipModules.power === 'rtg_array' ? 52 : shipModules.power === 'pv_wing' ? 38 : 12;
    const powerDrain = 18 + installedCount * 7 + (shipModules.weapons === 'ciws_turret' ? 14 : 0);
    const heatPct = Math.min(100, Math.round(42 + installedCount * 8 + (shipModules.propulsion === 'ntr_core' ? 18 : 0)));

    return (
      <aside className="pointer-events-auto zk-glass w-[274px] max-w-[30vw] max-h-full rounded-md border border-rim/90 bg-[rgb(6_10_18/0.86)] backdrop-blur-md shadow-zk-2 flex flex-col overflow-hidden">
        <div className="shrink-0 px-3 py-2.5 border-b border-line flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-mono text-[9px] uppercase tracking-[0.08em] text-ink-3">Design Analysis</div>
            <div className="font-display text-[13px] font-semibold text-ink truncate mt-0.5">{shipDesign.name}</div>
          </div>
          <Badge tone={shipDesign.badge === 'FTL ONLY' ? 'accent' : shipDesign.badge === 'ATMO' ? 'ok' : 'signal'} variant="soft">
            {shipDesign.badge}
          </Badge>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-2.5">
          {shipDesign.kinematics && (
            <ShipMobilityReadout
              kinematics={shipDesign.kinematics}
              fuelMassT={fuelMassT}
              oneWayNoBrake={oneWayNoBrake}
              asymmetricMass={asymmetricMass}
              onChangeFuelMassT={onChangeFuelMassT}
              onToggleOneWay={onToggleOneWay}
              onToggleAsymMass={onToggleAsymMass}
            />
          )}

          <div className="flex flex-col gap-1.5">
            <SegmentedBar label="Mass / Hull" valueText={`${massT} t · ${shipDesign.maxHull} HP`} pct={Math.min(100, (shipDesign.maxHull / 480) * 100)} tone="ok" />
            <SegmentedBar label="Power Net" valueText={`+${powerGen} / -${powerDrain} kW`} pct={Math.min(100, (powerGen / 100) * 100)} tone="accent" />
            <SegmentedBar label="Heat Dissipation" valueText={`${heatPct}%`} pct={heatPct} tone={heatPct > 84 ? 'warn' : 'ok'} />
            <SegmentedBar label="Slots Installed" valueText={`${installedCount}/5`} pct={(installedCount / 5) * 100} tone="ok" />
          </div>

          <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
            <div className="rounded-sm border border-line bg-fill-1 px-2 py-1 flex justify-between">
              <span className="text-ink-3">ATK</span>
              <span className="text-danger font-semibold">{shipDesign.attack}</span>
            </div>
            <div className="rounded-sm border border-line bg-fill-1 px-2 py-1 flex justify-between">
              <span className="text-ink-3">DEF</span>
              <span className="text-signal font-semibold">{shipDesign.defense}</span>
            </div>
          </div>

          {(shipDesign.passengerCapacity ?? 0) > 0 && (
            <div className="rounded-sm border border-ok/35 bg-ok/10 px-2 py-1.5 flex flex-col gap-1 font-mono text-[9.5px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-ok uppercase tracking-[0.04em]">Colonist Capacity</span>
                <span className="text-ink font-semibold zk-num">
                  {shipDesign.passengerCapacity!.toLocaleString()}
                </span>
              </div>
              {shipDesign.prefabModules && shipDesign.prefabModules.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[8px] uppercase text-ink-3">Prefabs:</span>
                  {shipDesign.prefabModules.map((pm) => (
                    <span
                      key={pm}
                      className="px-1 rounded-xs border border-line bg-fill-1 text-[8px] text-ink-2 capitalize"
                    >
                      {pm.replace('_brush', '').replace('_', ' ')}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Installed Hardpoints */}
          <div className="space-y-1">
            <div className="zk-label">Installed Modules</div>
            <div className="flex flex-col gap-1">
              {SLOT_ORDER.map((cat) => {
                const modId = shipModules[cat];
                const mod = modId ? SHIP_MODULES.find((m) => m.id === modId) : null;
                return (
                  <div key={cat} className="flex items-center justify-between gap-2 px-2 py-1 rounded-sm border border-line bg-fill-1 text-[10px]">
                    <span className="font-mono text-[8.5px] text-ink-3 w-10 shrink-0">{SLOT_SHORT[cat]}</span>
                    <span className={cx('truncate flex-1', mod ? 'text-ink' : 'text-ink-3 italic')}>
                      {mod ? mod.label : 'Empty'}
                    </span>
                    {mod && (
                      <button
                        type="button"
                        onClick={() => onRemoveShipSlot(cat)}
                        aria-label={`Remove ${mod.label}`}
                        className="text-ink-3 hover:text-danger cursor-pointer"
                      >
                        <X className="size-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* SVG Resource Cost & Upkeep */}
          <div className="rounded-sm border border-line bg-fill-1/80 p-2 flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[8.5px] uppercase text-ink-3 w-11 shrink-0">Cost</span>
              <ResourceCostStrip cost={shipDesign.cost} resources={resources} iconSize={11} />
            </div>
            <div className="flex items-center gap-2 pt-1 border-t border-line/60">
              <span className="font-mono text-[8.5px] uppercase text-ink-3 w-11 shrink-0">Upkeep</span>
              <ResourceCostStrip cost={shipDesign.upkeep} iconSize={11} />
            </div>
          </div>

          {savedShipDesigns.length > 0 && (
            <div className="space-y-1">
              <div className="zk-label">Saved Classes</div>
              <div className="flex flex-wrap gap-1">
                {savedShipDesigns.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => onLoadShipDesign(d)}
                    className="inline-flex items-center gap-1 h-6 px-2 rounded-sm border border-line bg-fill-1 text-[9.5px] text-ink-2 hover:text-ink hover:bg-fill-2 cursor-pointer"
                  >
                    <span className="truncate max-w-[115px]">{d.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>
    );
  }

  // Station / Aerostat Analysis Mode
  if (!stationDesign) return null;
  const maxBays = stationDesign.chassis === 'aerostat' ? 3 : 4;
  const installedBays = stationBays.filter((b): b is StationBayId => b !== null);
  const structMass = 120 + installedBays.length * 85;
  const thermalLoad = Math.min(100, 28 + installedBays.length * 18);

  return (
    <aside className="pointer-events-auto zk-glass w-[274px] max-w-[30vw] max-h-full rounded-md border border-rim/90 bg-[rgb(6_10_18/0.86)] backdrop-blur-md shadow-zk-2 flex flex-col overflow-hidden">
      <div className="shrink-0 px-3 py-2.5 border-b border-line flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="size-7 rounded-full border border-accent/60 bg-accent/12 flex items-center justify-center text-accent shrink-0">
            <StationRoleIcon role={stationDesign.roleIcon} size={14} />
          </div>
          <div className="min-w-0">
            <div className="font-mono text-[9px] uppercase tracking-[0.08em] text-ink-3">Design Analysis</div>
            <div className="font-display text-[13px] font-semibold text-ink truncate">{stationDesign.name}</div>
          </div>
        </div>
        <Badge tone={stationDesign.chassis === 'aerostat' ? 'signal' : 'accent'} variant="soft">
          {stationDesign.chassis === 'aerostat' ? 'AERO' : 'ORB'}
        </Badge>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-3">
        <div className="flex flex-col gap-2">
          <SegmentedBar label="Bays Installed" valueText={`${installedBays.length}/${maxBays}`} pct={(installedBays.length / maxBays) * 100} tone="ok" />
          <SegmentedBar label="Structural Mass" valueText={`${structMass} t`} pct={Math.min(100, (structMass / 480) * 100)} tone="signal" />
          <SegmentedBar label="Thermal Load" valueText={`${thermalLoad}%`} pct={thermalLoad} tone={thermalLoad > 82 ? 'warn' : 'accent'} />
        </div>

        <div className="space-y-1">
          <div className="zk-label">Docking Bays</div>
          <div className="flex flex-col gap-1">
            {Array.from({ length: maxBays }, (_, i) => {
              const bId = stationBays[i];
              const bay = bId ? STATION_BAY_BY_ID[bId] : null;
              return (
                <div key={i} className="flex items-center justify-between gap-2 px-2 py-1 rounded-sm border border-line bg-fill-1 text-[10px]">
                  <span className="font-mono text-[8.5px] text-ink-3 w-10 shrink-0">BAY {i + 1}</span>
                  <span className={cx('truncate flex-1 inline-flex items-center gap-1', bay ? 'text-ink' : 'text-ink-3 italic')}>
                    {bay ? (
                      <>
                        <StationRoleIcon role={bay.id} size={11} className="text-signal shrink-0" />
                        <span className="truncate">{bay.label}</span>
                      </>
                    ) : (
                      'Empty Collar'
                    )}
                  </span>
                  {bay && (
                    <button
                      type="button"
                      onClick={() => onRemoveStationBay(i)}
                      aria-label={`Remove ${bay.label}`}
                      className="text-ink-3 hover:text-danger cursor-pointer"
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-sm border border-line bg-fill-1/80 p-2 flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[8.5px] uppercase text-ink-3 w-11 shrink-0">Cost</span>
            <ResourceCostStrip cost={stationDesign.cost} resources={resources} iconSize={11} />
          </div>
          <div className="flex items-center gap-2 pt-1 border-t border-line/60">
            <span className="font-mono text-[8.5px] uppercase text-ink-3 w-11 shrink-0">Flow</span>
            <ResourceFlowStrip inputs={stationDesign.upkeep} outputs={stationDesign.outputs} research={stationDesign.research} iconSize={11} />
          </div>
        </div>

        {savedStationDesigns.length > 0 && (
          <div className="space-y-1">
            <div className="zk-label">Saved Templates</div>
            <div className="flex flex-wrap gap-1">
              {savedStationDesigns.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => onLoadStationDesign(d)}
                  className="inline-flex items-center gap-1 h-6 px-2 rounded-sm border border-line bg-fill-1 text-[9.5px] text-ink-2 hover:text-ink hover:bg-fill-2 cursor-pointer"
                >
                  <StationRoleIcon role={d.roleIcon} size={10} className="text-signal" />
                  <span className="truncate max-w-[115px]">{d.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
