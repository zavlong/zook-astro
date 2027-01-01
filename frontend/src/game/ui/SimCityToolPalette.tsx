/**
 * Zook Astro: Early Space Age — Grouped SimCity Mode Tool Palette
 *
 * Clean tabbed bottom toolbar organizing:
 *   - `Zones`: area-measured paintbrushes (`km²`) — Residential, Industrial, Agriculture, Power, Extraction + S/M/L size.
 *   - `Buildings`: discrete placeable hubs (1:1 parity with every grounded Tile View building + Dome & Civic).
 *   - `Roads`: Hwy / Road / Tube polyline tool.
 *   - `Bulldoze` (`X`): 100% resource refund eraser.
 */

import { useMemo } from 'react';
import {
  Building2,
  Crosshair,
  Eraser,
  Lock,
  Paintbrush,
  Route,
  Sparkles,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { cx } from '../../core/utils/cx';
import { DISTRICTS } from '../sim/catalog';
import { isAreaMeasuredPinKind, mapPinKindToDistrict } from '../sim/simCityEngine';
import { SURFACE_PIN_LIST } from '../sim/surfacePins';
import type { SurfacePinKind, SurfaceRoadKind } from '../sim/types';
import { DistrictIcon } from './ResourceIcons';

export type TerrainEditTool = SurfacePinKind | 'road_tool' | 'bulldoze_tool';
export type SimCityPaletteTab = 'zones' | 'buildings';

const BRUSH_SIZES: ReadonlyArray<{ id: 'S' | 'M' | 'L'; mult: number }> = [
  { id: 'S', mult: 0.72 },
  { id: 'M', mult: 1.0 },
  { id: 'L', mult: 1.4 },
];

export const SIMCITY_ROAD_KINDS: ReadonlyArray<{
  id: SurfaceRoadKind;
  short: string;
  label: string;
  widthM: number;
}> = [
  { id: 'highway', short: 'Hwy', label: 'Highway', widthM: 18 },
  { id: 'arterial', short: 'Road', label: 'Arterial', widthM: 11 },
  { id: 'corridor', short: 'Tube', label: 'Pressurized Tube', widthM: 15 },
];

const ZONE_ORDER: readonly SurfacePinKind[] = [
  'residential_brush',
  'industrial_brush',
  'agriculture_brush',
  'solar_brush',
  'mining_rig',
];

const BUILDING_ORDER: readonly SurfacePinKind[] = [
  'dome_core',
  'downtown_seed',
  'spaceport',
  'trade_exchange',
  'university',
  'data_center',
  'alloy_foundry',
  'electronics_fab',
  'polymer_plant',
  'deep_mine',
];

export interface SimCityToolPaletteProps {
  activeTab: SimCityPaletteTab;
  activeTool: TerrainEditTool;
  brushMult: number;
  roadKind: SurfaceRoadKind;
  draftRoadPointCount: number;
  isOwner: boolean;
  unlockedTechs: readonly string[];
  activeToolLabel: string;
  onSelectTab: (tab: SimCityPaletteTab) => void;
  onSelectTool: (tool: TerrainEditTool) => void;
  onSetBrushMult: (mult: number) => void;
  onSetRoadKind: (kind: SurfaceRoadKind) => void;
  onFinishRoad: () => void;
  onPlaceHere: () => void;
  onAutoExpand: () => void;
}

export function SimCityToolPalette({
  activeTab,
  activeTool,
  brushMult,
  roadKind,
  draftRoadPointCount,
  isOwner,
  unlockedTechs,
  activeToolLabel,
  onSelectTab,
  onSelectTool,
  onSetBrushMult,
  onSetRoadKind,
  onFinishRoad,
  onPlaceHere,
  onAutoExpand,
}: SimCityToolPaletteProps) {
  const isRoadTool = activeTool === 'road_tool';
  const isBulldozeTool = activeTool === 'bulldoze_tool';
  const isZoneTool = !isRoadTool && !isBulldozeTool && isAreaMeasuredPinKind(activeTool);

  const specById = useMemo(
    () => Object.fromEntries(SURFACE_PIN_LIST.map((s) => [s.id, s])),
    []
  );

  const activeItems = (activeTab === 'zones' ? ZONE_ORDER : BUILDING_ORDER)
    .map((id) => specById[id])
    .filter(Boolean);

  return (
    <div
      data-terrain-hud
      className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[55] flex flex-col items-center gap-1.5 max-w-[calc(100vw-24px)]"
    >
      {/* Top compact mode tabs */}
      <div className="zk-glass inline-flex items-center gap-1 px-1.5 py-1 rounded-full border border-rim bg-[rgb(6_10_18/0.92)] backdrop-blur-md shadow-zk-2 font-mono text-[9.5px]">
        <button
          type="button"
          onClick={() => {
            onSelectTab('zones');
            if (isRoadTool || isBulldozeTool || !isAreaMeasuredPinKind(activeTool)) {
              onSelectTool('residential_brush');
            }
          }}
          className={cx(
            'inline-flex items-center gap-1 h-6 px-2.5 rounded-full border cursor-pointer transition-colors',
            !isRoadTool && !isBulldozeTool && activeTab === 'zones'
              ? 'border-accent/70 bg-accent/20 text-accent'
              : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink'
          )}
        >
          <Paintbrush className="size-3" />
          Zones (km²)
        </button>
        <button
          type="button"
          onClick={() => {
            onSelectTab('buildings');
            if (isRoadTool || isBulldozeTool || isAreaMeasuredPinKind(activeTool)) {
              onSelectTool('university');
            }
          }}
          className={cx(
            'inline-flex items-center gap-1 h-6 px-2.5 rounded-full border cursor-pointer transition-colors',
            !isRoadTool && !isBulldozeTool && activeTab === 'buildings'
              ? 'border-accent/70 bg-accent/20 text-accent'
              : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink'
          )}
        >
          <Building2 className="size-3" />
          Buildings
        </button>
        <div className="w-px h-4 bg-line mx-0.5" />
        <button
          type="button"
          onClick={() => onSelectTool('road_tool')}
          className={cx(
            'inline-flex items-center gap-1 h-6 px-2 rounded-full border cursor-pointer transition-colors',
            isRoadTool
              ? 'border-amber-400/70 bg-amber-400/20 text-amber-300'
              : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink'
          )}
        >
          <Route className="size-3 text-amber-400" />
          Roads
        </button>
        <button
          type="button"
          title="Bulldoze / Erase (X) — 100% resource refund"
          onClick={() => onSelectTool('bulldoze_tool')}
          className={cx(
            'inline-flex items-center gap-1 h-6 px-2 rounded-full border cursor-pointer transition-colors',
            isBulldozeTool
              ? 'border-danger/70 bg-danger/20 text-danger'
              : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink'
          )}
        >
          <Eraser className="size-3" />
          Bulldoze
        </button>
      </div>

      {/* Bottom contextual item bar */}
      <div className="zk-glass flex items-center gap-1 px-2 py-1.5 rounded-lg border border-rim bg-[rgb(6_10_18/0.92)] backdrop-blur-md shadow-zk-2 max-w-full overflow-x-auto">
        {!isRoadTool &&
          !isBulldozeTool &&
          activeItems.map((spec) => {
            const mapped = mapPinKindToDistrict(spec.id);
            const reqTech = mapped ? DISTRICTS[mapped].requiresTech : undefined;
            const locked = Boolean(reqTech && !unlockedTechs.includes(reqTech));
            const isActive = activeTool === spec.id;
            return (
              <button
                key={spec.id}
                type="button"
                disabled={locked}
                title={locked ? `${spec.label} (Locked: requires ${reqTech})` : spec.label}
                onClick={() => onSelectTool(spec.id)}
                className={cx(
                  'inline-flex items-center gap-1 h-7 px-1.5 rounded-xs border font-mono text-[9.5px] transition-colors shrink-0',
                  locked
                    ? 'border-transparent text-ink-3/50 opacity-60 cursor-not-allowed'
                    : isActive
                      ? 'border-accent/70 bg-accent/20 text-accent cursor-pointer'
                      : 'border-transparent text-ink-2 hover:bg-fill-2 hover:text-ink cursor-pointer'
                )}
              >
                {locked ? (
                  <Lock className="size-3 text-ink-3 shrink-0" />
                ) : mapped ? (
                  <span style={{ color: spec.accentHex }} className="inline-flex shrink-0">
                    <DistrictIcon district={mapped} size={12} />
                  </span>
                ) : (
                  <span
                    className="size-2 rounded-full shrink-0"
                    style={{ backgroundColor: spec.accentHex }}
                  />
                )}
                {spec.shortLabel}
              </button>
            );
          })}

        {isZoneTool && (
          <>
            <div className="w-px h-5 bg-line mx-0.5" />
            {BRUSH_SIZES.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => onSetBrushMult(b.mult)}
                className={cx(
                  'size-6 rounded-xs border font-mono text-[9.5px] cursor-pointer shrink-0',
                  brushMult === b.mult
                    ? 'border-signal/65 bg-signal/20 text-signal'
                    : 'border-line text-ink-3 hover:text-ink'
                )}
              >
                {b.id}
              </button>
            ))}
          </>
        )}

        {isRoadTool && (
          <>
            {SIMCITY_ROAD_KINDS.map((rk) => (
              <button
                key={rk.id}
                type="button"
                onClick={() => onSetRoadKind(rk.id)}
                className={cx(
                  'h-7 px-2 rounded-xs border font-mono text-[10px] cursor-pointer shrink-0',
                  roadKind === rk.id
                    ? 'border-amber-400/65 bg-amber-400/20 text-amber-300'
                    : 'border-line text-ink-3 hover:text-ink'
                )}
              >
                {rk.label}
              </button>
            ))}
            {draftRoadPointCount >= 2 && (
              <Button size="xs" variant="accent" onClick={onFinishRoad}>
                Finish Road
              </Button>
            )}
          </>
        )}

        {isBulldozeTool && (
          <span className="px-2 font-mono text-[10px] text-danger/90 whitespace-nowrap">
            Click or drag to bulldoze zones, buildings &amp; roads (100% refund)
          </span>
        )}

        {isOwner && !isRoadTool && !isBulldozeTool && (
          <>
            <div className="w-px h-5 bg-line mx-0.5" />
            <Button
              size="xs"
              variant="accent"
              icon={<Crosshair className="size-3" />}
              title={`Build ${activeToolLabel} at camera center`}
              onClick={onPlaceHere}
            >
              Place Here
            </Button>
            <Button
              size="xs"
              variant="secondary"
              icon={<Sparkles className="size-3" />}
              onClick={onAutoExpand}
            >
              Auto-Expand
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
