/**
 * Zook Astro: Early Space Age — Station & Aerostat Designer Floating Drawer
 *
 * Chassis switch (Orbital Station vs Atmospheric Aerostat), modular bays,
 * live icon cost & output strips, and role icon preview auto-stamped onto the
 * bottom orbital strip and system map.
 */

import { useMemo, useState } from 'react';
import { Cloud, Orbit, Plus } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { cx } from '../../core/utils/cx';
import { computeStationDesignStats, STATION_BAYS } from '../sim/designerCatalog';
import type { GameState, StationBayId, StationChassis, StationDesign } from '../sim/types';
import { ResourceCostStrip, ResourceFlowStrip, StationRoleIcon } from './ResourceIcons';

export interface StationDesignerDrawerProps {
  state: GameState;
  onSaveDesign: (design: StationDesign) => void;
}

export function StationDesignerDrawer({ state, onSaveDesign }: StationDesignerDrawerProps) {
  const player = state.factions.find((f) => f.isPlayer)!;
  const [chassis, setChassis] = useState<StationChassis>('orbital');
  const [bays, setBays] = useState<StationBayId[]>(['sensor_relay', 'solar_radiator']);
  const [name, setName] = useState('Relay Station Mk II');

  const availableBays = useMemo(
    () => STATION_BAYS.filter((b) => b.allowedChassis.includes(chassis)),
    [chassis]
  );

  const design = useMemo(
    () => computeStationDesignStats(chassis, bays, name, `stn-${chassis}`),
    [chassis, bays, name]
  );

  const toggleBay = (id: StationBayId) => {
    setBays((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((b) => b !== id) : prev;
      }
      if (prev.length >= 3) return [prev[1], prev[2], id];
      return [...prev, id];
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Saved Station Templates */}
      {state.stationDesigns.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {state.stationDesigns.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => {
                setChassis(d.chassis);
                setBays([...d.bays]);
                setName(d.name);
              }}
              className="inline-flex items-center gap-1 h-6 px-2 rounded-sm border border-line bg-fill-1 text-[10px] text-ink-2 hover:text-ink hover:bg-fill-2 cursor-pointer"
            >
              <StationRoleIcon role={d.roleIcon} size={11} className="text-signal" />
              <span className="truncate max-w-[115px]">{d.name}</span>
            </button>
          ))}
        </div>
      )}

      {/* Chassis Switch */}
      <div className="grid grid-cols-2 gap-1 p-0.5 rounded-sm bg-fill-1 border border-line">
        <button
          type="button"
          onClick={() => {
            setChassis('orbital');
            setBays(['orbital_shipyard', 'propellant_depot']);
            setName('Orbital Drydock');
          }}
          aria-pressed={chassis === 'orbital'}
          className={cx(
            'inline-flex items-center justify-center gap-1.5 h-8 rounded-xs text-[11px] font-medium cursor-pointer transition-colors',
            chassis === 'orbital' ? 'bg-accent/20 text-accent' : 'text-ink-2 hover:text-ink'
          )}
        >
          <Orbit className="size-3.5" />
          Orbital Station
        </button>
        <button
          type="button"
          onClick={() => {
            setChassis('aerostat');
            setBays(['gas_scoop', 'solar_radiator']);
            setName('Cloud Aerostat');
          }}
          aria-pressed={chassis === 'aerostat'}
          className={cx(
            'inline-flex items-center justify-center gap-1.5 h-8 rounded-xs text-[11px] font-medium cursor-pointer transition-colors',
            chassis === 'aerostat' ? 'bg-signal/20 text-signal' : 'text-ink-2 hover:text-ink'
          )}
        >
          <Cloud className="size-3.5" />
          Aerostat
        </button>
      </div>

      {/* Role Icon Stamp Preview + Name */}
      <div className="flex items-center gap-2">
        <div
          className="size-9 rounded-full border border-accent/60 bg-accent/12 flex items-center justify-center text-accent shrink-0"
          title={`Stamped role icon: ${design.roleIcon}`}
        >
          <StationRoleIcon role={design.roleIcon} size={17} />
        </div>
        <input
          type="text"
          value={name}
          maxLength={28}
          onChange={(e) => setName(e.target.value)}
          placeholder="Station Name"
          className="flex-1 h-8 px-2 rounded-sm bg-fill-1 border border-line text-[12px] text-ink focus:outline-none focus:border-signal"
        />
      </div>

      {/* Modular Bays (max 3) */}
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="zk-label">Modular Bays</span>
          <span className="font-mono text-[9.5px] text-ink-3">{bays.length}/3</span>
        </div>
        <div className="flex flex-col gap-1">
          {availableBays.map((bay) => {
            const active = bays.includes(bay.id);
            return (
              <button
                key={bay.id}
                type="button"
                onClick={() => toggleBay(bay.id)}
                className={cx(
                  'flex items-center justify-between gap-2 p-2 rounded-sm border text-left cursor-pointer transition-colors',
                  active
                    ? 'border-signal/65 bg-signal/14 text-ink'
                    : 'border-line bg-fill-1 text-ink-2 hover:bg-fill-2'
                )}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <StationRoleIcon
                    role={bay.id}
                    size={14}
                    className={active ? 'text-signal' : 'text-ink-3'}
                  />
                  <span className="text-[11.5px] font-medium truncate">{bay.label}</span>
                </div>
                <ResourceFlowStrip inputs={bay.upkeep} outputs={bay.outputs} research={bay.research} />
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Cost & Flow Readout */}
      <div className="rounded-sm border border-line bg-fill-1/80 p-2.5 flex flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[9px] uppercase text-ink-3 w-11 shrink-0">Cost</span>
          <ResourceCostStrip cost={design.cost} resources={player.resources} />
        </div>
        <div className="flex items-center gap-2 pt-1 border-t border-line/70">
          <span className="font-mono text-[9px] uppercase text-ink-3 w-11 shrink-0">Flow</span>
          <ResourceFlowStrip
            inputs={design.upkeep}
            outputs={design.outputs}
            research={design.research}
          />
        </div>
      </div>

      <Button
        size="sm"
        variant="primary"
        icon={<Plus className="size-3.5" />}
        className="w-full justify-center"
        onClick={() => onSaveDesign({ ...design, id: `stn-${Date.now()}` })}
      >
        Save Station Design
      </Button>
    </div>
  );
}
