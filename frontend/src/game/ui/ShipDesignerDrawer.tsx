/**
 * Zook Astro: Early Space Age — Ship Designer Floating Drawer
 *
 * Hull classes enforcing gravity-well limits (`ATMO` / `ORBITAL` / `FTL ONLY`),
 * 5 modular slot bays, live icon cost strip, monthly upkeep icons, and Save Design.
 */

import { useMemo, useState } from 'react';
import { Gauge, Heart, Plus, Shield, Swords } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { cx } from '../../core/utils/cx';
import { SHIP_CLASS_LIST } from '../sim/catalog';
import {
  computeShipDesignStats,
  getHullBadge,
  SHIP_MODULES_BY_CATEGORY,
  SHIP_SLOT_CATEGORIES,
} from '../sim/designerCatalog';
import { getBaseShipSpeedAU } from '../sim/fleetTransit';
import type { GameState, ShipClassId, ShipDesign, ShipSlotCategory } from '../sim/types';
import { ResourceCostStrip } from './ResourceIcons';
import { ShipDesignerPreview3D } from './ShipDesignerPreview3D';

const SLOT_LABEL: Record<ShipSlotCategory, string> = {
  propulsion: 'Propulsion',
  power: 'Power',
  cargo: 'Cargo / Hab',
  sensors: 'Sensors',
  weapons: 'Armor / Weapons',
};

export interface ShipDesignerDrawerProps {
  state: GameState;
  onSaveDesign: (design: ShipDesign) => void;
}

export function ShipDesignerDrawer({ state, onSaveDesign }: ShipDesignerDrawerProps) {
  const player = state.factions.find((f) => f.isPlayer)!;
  const [hullId, setHullId] = useState<ShipClassId>('shuttle');
  const [name, setName] = useState('Shuttle Mk II');
  const [modules, setModules] = useState<Record<ShipSlotCategory, string>>({
    propulsion: 'chem_bell',
    power: 'pv_wing',
    cargo: 'payload_pod',
    sensors: 'optical_mast',
    weapons: 'whipple_plate',
  });

  const design = useMemo(
    () =>
      computeShipDesignStats(
        hullId,
        modules,
        name,
        `custom-${hullId}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 16) || 'v1'}`
      ),
    [hullId, modules, name]
  );

  const badgeTone =
    design.badge === 'FTL ONLY' ? 'accent' : design.badge === 'ATMO' ? 'ok' : 'signal';

  return (
    <div className="flex flex-col gap-3">
      {/* Live Interactive 3D Drydock Preview */}
      <ShipDesignerPreview3D
        hullId={hullId}
        modules={modules}
        empireColor={player.colorHex}
        badge={design.badge}
        speed={design.speed}
        isFtl={design.isFtl}
      />

      {/* Saved Designs */}
      {state.shipDesigns.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {state.shipDesigns.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => {
                setHullId(d.hullId);
                setName(d.name);
                setModules({ ...d.modules });
              }}
              className="inline-flex items-center gap-1 h-6 px-2 rounded-sm border border-line bg-fill-1 text-[10px] text-ink-2 hover:text-ink hover:bg-fill-2 cursor-pointer"
            >
              <span className="truncate max-w-[110px]">{d.name}</span>
              <span className="font-mono text-[8.5px] text-ink-3">{d.badge}</span>
            </button>
          ))}
        </div>
      )}

      {/* Hull Class Selector */}
      <div className="space-y-1">
        <div className="zk-label">Hull Class</div>
        <div className="grid grid-cols-2 gap-1">
          {SHIP_CLASS_LIST.map((hull) => {
            const b = getHullBadge(hull.id);
            const active = hullId === hull.id;
            return (
              <button
                key={hull.id}
                type="button"
                onClick={() => {
                  setHullId(hull.id);
                  setName(`${hull.label} Mk II`);
                }}
                className={cx(
                  'flex items-center justify-between gap-1 px-2 h-7 rounded-sm border text-[10.5px] cursor-pointer transition-colors',
                  active
                    ? 'border-accent/65 bg-accent/15 text-ink'
                    : 'border-line bg-fill-1 text-ink-2 hover:text-ink hover:bg-fill-2'
                )}
              >
                <span className="truncate">{hull.label}</span>
                <span
                  className={cx(
                    'font-mono text-[8px] px-1 py-px rounded-[2px] border shrink-0',
                    b === 'FTL ONLY'
                      ? 'border-accent/50 text-accent'
                      : b === 'ATMO'
                        ? 'border-ok/45 text-ok'
                        : 'border-signal/45 text-signal'
                  )}
                >
                  {b}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Design Name + Gravity-Well Badge */}
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={name}
          maxLength={26}
          onChange={(e) => setName(e.target.value)}
          placeholder="Class Name"
          className="flex-1 h-8 px-2 rounded-sm bg-fill-1 border border-line text-[12px] text-ink focus:outline-none focus:border-signal"
        />
        <Badge tone={badgeTone} variant="soft">
          {design.badge}
        </Badge>
      </div>

      {/* 5 Modular Slot Bays */}
      <div className="flex flex-col gap-1.5">
        {SHIP_SLOT_CATEGORIES.map((cat) => (
          <div key={cat} className="space-y-1">
            <div className="zk-label">{SLOT_LABEL[cat]}</div>
            <div className="grid grid-cols-3 gap-1">
              {SHIP_MODULES_BY_CATEGORY[cat].map((mod) => {
                const active = modules[cat] === mod.id;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => setModules((prev) => ({ ...prev, [cat]: mod.id }))}
                    className={cx(
                      'px-1.5 py-1.5 rounded-sm border text-[9.5px] leading-tight text-center cursor-pointer transition-colors',
                      active
                        ? 'border-signal/65 bg-signal/16 text-ink font-medium'
                        : 'border-line bg-fill-1 text-ink-2 hover:bg-fill-2'
                    )}
                  >
                    {mod.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Live Stats + Cost + Monthly Upkeep Icon Strips */}
      <div className="rounded-sm border border-line bg-fill-1/80 p-2.5 flex flex-col gap-2">
        <div className="grid grid-cols-4 gap-1 text-[10.5px] font-mono">
          <span className="inline-flex items-center gap-1 text-ok" title="Hull">
            <Heart className="size-3" /> {design.maxHull}
          </span>
          <span className="inline-flex items-center gap-1 text-danger" title="Attack">
            <Swords className="size-3" /> {design.attack}
          </span>
          <span className="inline-flex items-center gap-1 text-signal" title="Defense">
            <Shield className="size-3" /> {design.defense}
          </span>
          <span className="inline-flex items-center gap-1 text-accent" title="Base transit speed (AU / month)">
            <Gauge className="size-3" /> {getBaseShipSpeedAU(design.hullId, design).toFixed(2)} AU/m
          </span>
        </div>

        <div className="flex flex-col gap-1 pt-1.5 border-t border-line/70">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[9px] uppercase text-ink-3 w-11 shrink-0">Cost</span>
            <ResourceCostStrip cost={design.cost} resources={player.resources} />
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[9px] uppercase text-ink-3 w-11 shrink-0">Upkeep</span>
            <ResourceCostStrip cost={design.upkeep} />
          </div>
        </div>
      </div>

      <Button
        size="sm"
        variant="primary"
        icon={<Plus className="size-3.5" />}
        className="w-full justify-center"
        onClick={() => onSaveDesign({ ...design, id: `custom-${Date.now()}` })}
      >
        Save Ship Design
      </Button>
    </div>
  );
}
