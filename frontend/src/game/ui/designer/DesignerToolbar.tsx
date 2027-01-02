/**
 * Zook Astro: Early Space Age — Floating Drydock Interactive Builder Toolbar
 *
 * Compact top-center HUD strip inside the 3D bay for Ship Snap-Tree editing:
 * radial symmetry (`1×/2×/4×/6×`), Undo/Redo, Paint & Livery presets,
 * Test-Fire trigger, and contextual Selected Part inspector strip.
 */

import { useState } from 'react';
import { Flame, Paintbrush, Redo2, SlidersHorizontal, Trash2, Undo2 } from 'lucide-react';
import {
  MATERIAL_FINISH_OPTIONS,
  PAINT_LIVERY_PRESETS,
  PROPELLANT_COLORS,
  PROPELLANT_SHORT_LABELS,
  PROPELLANT_TANK_KEYS,
  SYMMETRY_OPTIONS,
  getDefaultHullConfig,
  getShipModuleById,
  isRadialSocketId,
} from '../../sim/craftAssembly';
import type {
  CraftAssemblyNode,
  CraftHullConfig,
  CraftPaintLivery,
  CraftSymmetryCount,
  GameResourceKey,
  ShipClassId,
} from '../../sim/types';
import { HullEditorPopover } from './HullEditorPopover';

export interface DesignerToolbarProps {
  hullId: ShipClassId;
  hullConfig?: CraftHullConfig;
  hideLegacyHullButton?: boolean;
  onChangeHullConfig: (patch: Partial<CraftHullConfig>) => void;
  activeSymmetry: CraftSymmetryCount;
  onChangeSymmetry: (sym: CraftSymmetryCount) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  paintLivery: CraftPaintLivery;
  onChangePaint: (patch: Partial<CraftPaintLivery>) => void;
  testActive: boolean;
  onToggleTestFire: () => void;
  selectedNode: CraftAssemblyNode | null;
  onUpdateSelectedNode: (
    patch: Partial<Pick<CraftAssemblyNode, 'scale' | 'symmetry' | 'tankPropellant' | 'tankMassT'>>
  ) => void;
  onRemoveSelectedNode: () => void;
}

export function DesignerToolbar({
  hullId,
  hullConfig,
  hideLegacyHullButton = false,
  onChangeHullConfig,
  activeSymmetry,
  onChangeSymmetry,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  paintLivery,
  onChangePaint,
  testActive,
  onToggleTestFire,
  selectedNode,
  onUpdateSelectedNode,
  onRemoveSelectedNode,
}: DesignerToolbarProps) {
  const [paintOpen, setPaintOpen] = useState(false);
  const [hullOpen, setHullOpen] = useState(false);
  const resolvedHull = hullConfig ?? getDefaultHullConfig(hullId);

  const selMod = selectedNode ? getShipModuleById(selectedNode.partId) : null;
  const selIsRadial = selectedNode ? isRadialSocketId(selectedNode.socketId) : false;

  return (
    <div className="pointer-events-none relative flex flex-col items-center gap-1.5 max-w-[660px]">
      {/* Primary Interactive Toolbar Row */}
      <div className="pointer-events-auto flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-950/85 border border-sky-400/25 backdrop-blur-md shadow-[0_8px_28px_rgba(0,0,0,0.55)]">
        {/* Radial Symmetry Selector */}
        <div className="flex items-center gap-0.5 pr-1.5 border-r border-white/10" title="Radial Symmetry for Mounted Pods">
          <span className="text-[9px] font-mono uppercase tracking-wider text-slate-400 mr-1">Sym</span>
          {SYMMETRY_OPTIONS.map((sym) => {
            const active = activeSymmetry === sym;
            return (
              <button
                key={sym}
                type="button"
                onClick={() => {
                  onChangeSymmetry(sym);
                  if (selectedNode && selIsRadial) {
                    onUpdateSelectedNode({ symmetry: sym });
                  }
                }}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition cursor-pointer ${
                  active
                    ? 'bg-sky-500/30 border border-sky-300/60 text-sky-100'
                    : 'border border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/5'
                }`}
              >
                {sym}×
              </button>
            );
          })}
        </div>

        {/* Undo / Redo */}
        <div className="flex items-center gap-0.5 pr-1.5 border-r border-white/10">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            title="Undo (Ctrl+Z)"
            className="p-1 rounded text-slate-300 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            title="Redo (Ctrl+Y)"
            className="p-1 rounded text-slate-300 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Editable Hull Sculpting Popover (hidden when Spore hull blocks are active) */}
        {!hideLegacyHullButton && (
          <div className="relative pr-1.5 border-r border-white/10">
            <button
              type="button"
              onClick={() => {
                setHullOpen((o) => !o);
                setPaintOpen(false);
              }}
              className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-mono border transition cursor-pointer ${
                hullOpen
                  ? 'bg-sky-500/20 border-sky-300/50 text-sky-100'
                  : 'border-white/10 text-slate-300 hover:bg-white/5'
              }`}
              title="Edit Hull Dimensions, Nose, Profile, Fins & Armor"
            >
              <SlidersHorizontal className="w-3 h-3" />
              Hull
            </button>

            {hullOpen && (
              <HullEditorPopover
                hullId={hullId}
                hullConfig={resolvedHull}
                onChange={onChangeHullConfig}
              />
            )}
          </div>
        )}

        {/* Paint, Material Finish & Livery Popover Trigger */}
        <div className="relative pr-1.5 border-r border-white/10">
          <button
            type="button"
            onClick={() => {
              setPaintOpen((o) => !o);
              setHullOpen(false);
            }}
            className={`flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-[10px] font-mono border transition cursor-pointer ${
              paintOpen
                ? 'bg-sky-500/20 border-sky-300/50 text-sky-100'
                : 'border-white/10 text-slate-300 hover:bg-white/5'
            }`}
            title="Hull Material Finish, Paint & Livery"
          >
            <Paintbrush className="w-3 h-3" />
            <span
              className="w-2.5 h-2.5 rounded-sm border border-white/30"
              style={{ backgroundColor: paintLivery.primaryHex }}
            />
            <span
              className="w-2.5 h-2.5 rounded-sm border border-white/30"
              style={{ backgroundColor: paintLivery.accentHex }}
            />
            Paint
          </button>

          {paintOpen && (
            <div className="absolute top-8 left-0 w-64 p-2.5 rounded-xl bg-slate-950/95 border border-sky-400/30 shadow-2xl z-40 space-y-2">
              <div>
                <div className="text-[9px] font-mono uppercase tracking-wider text-sky-300 mb-1">
                  Surface Material Finish
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {MATERIAL_FINISH_OPTIONS.map((f) => {
                    const active = (paintLivery.finish ?? 'brushed_titanium') === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => onChangePaint({ finish: f.id })}
                        title={f.note}
                        className={`px-1 py-1 rounded border text-[8.5px] font-mono cursor-pointer transition truncate ${
                          active
                            ? 'border-sky-300/70 bg-sky-500/25 text-sky-100'
                            : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {f.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="text-[9px] font-mono uppercase tracking-wider text-slate-400 mb-1">
                  Hull Livery Presets
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {PAINT_LIVERY_PRESETS.map((preset) => {
                    const isMatch =
                      paintLivery.primaryHex.toLowerCase() === preset.primaryHex.toLowerCase() &&
                      paintLivery.accentHex.toLowerCase() === preset.accentHex.toLowerCase();
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          onChangePaint({
                            primaryHex: preset.primaryHex,
                            accentHex: preset.accentHex,
                          })
                        }
                        className={`flex items-center gap-1.5 px-1.5 py-1 rounded border text-[9px] text-left cursor-pointer transition ${
                          isMatch
                            ? 'border-sky-400/70 bg-sky-500/15 text-sky-100'
                            : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-sm shrink-0 border border-white/25"
                          style={{
                            background: `linear-gradient(135deg, ${preset.primaryHex} 50%, ${preset.accentHex} 50%)`,
                          }}
                        />
                        <span className="truncate">{preset.label.split(' ')[0]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1.5 border-t border-white/10">
                <label className="flex items-center gap-1 text-[9px] font-mono text-slate-300 flex-1">
                  <input
                    type="color"
                    value={paintLivery.primaryHex}
                    onChange={(e) => onChangePaint({ primaryHex: e.target.value })}
                    className="w-5 h-5 rounded border border-white/20 bg-transparent cursor-pointer"
                  />
                  Primary
                </label>
                <label className="flex items-center gap-1 text-[9px] font-mono text-slate-300 flex-1">
                  <input
                    type="color"
                    value={paintLivery.accentHex}
                    onChange={(e) => onChangePaint({ accentHex: e.target.value })}
                    className="w-5 h-5 rounded border border-white/20 bg-transparent cursor-pointer"
                  />
                  Accent
                </label>
              </div>

              <label className="flex items-center gap-2 text-[10px] text-slate-300 cursor-pointer pt-1 border-t border-white/10">
                <input
                  type="checkbox"
                  checked={paintLivery.showEmblem}
                  onChange={(e) => onChangePaint({ showEmblem: e.target.checked })}
                  className="accent-sky-400"
                />
                Show Empire Emblem Badge
              </label>
            </div>
          )}
        </div>

        {/* Live Test-Fire Plume Button */}
        <button
          type="button"
          onClick={onToggleTestFire}
          className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-mono border transition cursor-pointer ${
            testActive
              ? 'bg-amber-500/25 border-amber-400/70 text-amber-200 shadow-[0_0_12px_rgba(245,158,11,0.35)]'
              : 'border-white/10 text-slate-300 hover:bg-white/5'
          }`}
        >
          <Flame className="w-3 h-3" />
          {testActive ? 'FIRING' : 'Test Fire'}
        </button>
      </div>

      {/* Contextual Selected 3D Part Inspector Strip */}
      {selectedNode && selMod && (
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 px-3 py-1 rounded-xl bg-slate-950/90 border border-emerald-400/40 backdrop-blur-md shadow-lg">
          <span className="text-[10px] font-semibold text-emerald-200 whitespace-nowrap">
            {selMod.label}
          </span>

          {/* Part Scale Slider */}
          <label className="flex items-center gap-1.5 text-[9px] font-mono text-slate-300">
            SCALE
            <input
              type="range"
              min={0.65}
              max={1.65}
              step={0.05}
              value={selectedNode.scale}
              onChange={(e) =>
                onUpdateSelectedNode({ scale: Number(e.target.value) })
              }
              className="w-16 accent-emerald-400 cursor-pointer"
            />
            <span className="w-7 text-right text-emerald-300">
              {selectedNode.scale.toFixed(2)}×
            </span>
          </label>

          {/* Propellant Tank Selector */}
          {selectedNode.partId === 'prop_tank_module' && (
            <div className="flex items-center gap-0.5 pl-1.5 border-l border-white/10">
              {PROPELLANT_TANK_KEYS.map((key) => {
                const active = (selectedNode.tankPropellant ?? 'gas') === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onUpdateSelectedNode({ tankPropellant: key as GameResourceKey })}
                    className={`px-1 py-0.5 rounded text-[9px] font-mono border cursor-pointer transition ${
                      active
                        ? 'text-slate-950 font-semibold border-white/40'
                        : 'border-white/10 text-slate-400 hover:text-slate-200'
                    }`}
                    style={active ? { backgroundColor: PROPELLANT_COLORS[key] } : undefined}
                  >
                    {PROPELLANT_SHORT_LABELS[key]}
                  </button>
                );
              })}
            </div>
          )}

          {/* Detach Node */}
          <button
            type="button"
            onClick={onRemoveSelectedNode}
            title="Detach Part (or Right-Click in 3D)"
            className="flex items-center gap-1 px-1.5 py-0.5 rounded border border-rose-400/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 text-[9px] font-mono cursor-pointer"
          >
            <Trash2 className="w-2.5 h-2.5" />
            Detach
          </button>
        </div>
      )}
    </div>
  );
}
