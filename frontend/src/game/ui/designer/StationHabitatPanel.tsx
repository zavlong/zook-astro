/**
 * Zook Astro: Early Space Age — Space Station Cores, Spin-G / Coriolis Controls
 * & Live Modular Expansion Delta Panel
 */

import { ArrowUpRight, Cloud, Gauge, Orbit, RefreshCw, Sparkles, Users } from 'lucide-react';
import { MATERIAL_FINISH_OPTIONS } from '../../sim/craftAssembly';
import {
  STATION_CORE_DEFS,
  STATION_CORE_LIST,
  computeAutoMatchRpm,
  computeSpinGravityG,
  evaluateCoriolisComfort,
  type StationExpansionDeltaResult,
} from '../../sim/stationHabitat';
import type {
  CraftMaterialFinish,
  ResourceMap,
  StationChassis,
  StationDesign,
} from '../../sim/types';
import { ResourceCostStrip } from '../ResourceIcons';

export interface StationHabitatPanelProps {
  chassis: StationChassis;
  onChangeChassis: (chassis: StationChassis) => void;
  spinRadiusM: number;
  spinRpm: number;
  onChangeSpinRadiusM: (r: number) => void;
  onChangeSpinRpm: (rpm: number) => void;
  materialFinish?: CraftMaterialFinish;
  onChangeMaterialFinish?: (finish: CraftMaterialFinish) => void;
  homeworldGravityG: number;
  stationDesign: StationDesign;
  resources: ResourceMap;
  expandingLabel?: string | null;
  expansionDelta?: StationExpansionDeltaResult | null;
  canAffordExpansion?: boolean;
  onQueueExpansion?: () => void;
}

export function StationHabitatPanel({
  chassis,
  onChangeChassis,
  spinRadiusM,
  spinRpm,
  onChangeSpinRadiusM,
  onChangeSpinRpm,
  materialFinish = 'brushed_titanium',
  onChangeMaterialFinish,
  homeworldGravityG,
  stationDesign,
  resources,
  expandingLabel,
  expansionDelta,
  canAffordExpansion = false,
  onQueueExpansion,
}: StationHabitatPanelProps) {
  const core = STATION_CORE_DEFS[chassis] ?? STATION_CORE_DEFS.orbital;
  const hab = stationDesign.habitat;
  const liveSpinG = core.supportsSpin ? computeSpinGravityG(spinRadiusM, spinRpm) : (hab?.effectiveG ?? 0.9);
  const comfort = evaluateCoriolisComfort(spinRpm);

  const comfortClass =
    !core.supportsSpin
      ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
      : comfort.rating === 'optimal'
        ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
        : comfort.rating === 'mild'
          ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
          : 'border-rose-400/50 bg-rose-500/15 text-rose-200';

  return (
    <div className="space-y-2.5 p-2.5 rounded-xl bg-slate-900/75 border border-sky-400/20">
      {/* 4 Station Core Selector */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <span className="text-[9px] font-mono uppercase tracking-wider text-sky-300 flex items-center gap-1">
            <Orbit className="w-3 h-3" />
            Station Core
          </span>
          <span className="text-[8.5px] font-mono text-slate-400">
            {core.maxBays} Bays · {stationDesign.buildMonths ?? core.baseBuildMonths}m
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1">
          {STATION_CORE_LIST.map((c) => {
            const active = c.id === chassis;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onChangeChassis(c.id)}
                title={c.description}
                className={`px-1.5 py-1 rounded border text-[9px] font-mono flex items-center justify-between cursor-pointer transition ${
                  active
                    ? 'border-sky-300/70 bg-sky-500/20 text-sky-100'
                    : 'border-white/10 bg-slate-950/60 text-slate-400 hover:text-slate-200 hover:border-white/25'
                }`}
              >
                <span className="inline-flex items-center gap-1 truncate">
                  {c.id === 'aerostat' ? <Cloud className="w-2.5 h-2.5" /> : <Orbit className="w-2.5 h-2.5" />}
                  {c.shortLabel}
                </span>
                <span className="text-[8px] text-slate-400">{c.maxBays}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Centrifuge Spin-G & Coriolis Comfort Controls */}
      {core.supportsSpin ? (
        <div className="space-y-1.5 pt-1.5 border-t border-white/10">
          <div className="flex items-center justify-between">
            <span className="text-[9px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1">
              <Gauge className="w-3 h-3 text-sky-400" />
              Centrifuge Spin
            </span>
            <button
              type="button"
              onClick={() => onChangeSpinRpm(computeAutoMatchRpm(spinRadiusM, homeworldGravityG))}
              title={`Set RPM for exact ${homeworldGravityG.toFixed(2)}g homeworld gravity`}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-emerald-400/45 bg-emerald-500/15 hover:bg-emerald-500/25 text-[8.5px] font-mono text-emerald-200 cursor-pointer"
            >
              <RefreshCw className="w-2.5 h-2.5" />
              Match {homeworldGravityG.toFixed(2)}g
            </button>
          </div>

          <label className="flex items-center gap-1.5 text-[9px] font-mono text-slate-300">
            <span className="w-10 text-slate-400">RAD</span>
            <input
              type="range"
              min={core.minRadiusM}
              max={core.maxRadiusM}
              step={10}
              value={spinRadiusM}
              onChange={(e) => onChangeSpinRadiusM(Number(e.target.value))}
              className="flex-1 h-1 accent-sky-400 cursor-pointer"
            />
            <span className="w-12 text-right text-sky-200">{Math.round(spinRadiusM)}m</span>
          </label>

          <label className="flex items-center gap-1.5 text-[9px] font-mono text-slate-300">
            <span className="w-10 text-slate-400">RPM</span>
            <input
              type="range"
              min={0}
              max={6}
              step={0.05}
              value={spinRpm}
              onChange={(e) => onChangeSpinRpm(Number(e.target.value))}
              className="flex-1 h-1 accent-amber-400 cursor-pointer"
            />
            <span className="w-12 text-right text-amber-200">{spinRpm.toFixed(2)}</span>
          </label>
        </div>
      ) : (
        <div className="pt-1.5 border-t border-white/10 text-[9px] font-mono text-sky-200 flex items-center gap-1.5">
          <Cloud className="w-3.5 h-3.5 shrink-0" />
          <span>Natural planetary gravity (~{liveSpinG.toFixed(2)}g · 1 bar deck)</span>
        </div>
      )}

      {/* Habitability & Population Cap Strip */}
      {hab && (
        <div className="space-y-1.5 pt-1.5 border-t border-white/10">
          <div className="grid grid-cols-3 gap-1 font-mono text-[9px]">
            <div className="p-1 rounded bg-slate-950/75 border border-white/10 text-center">
              <div className="text-[7.5px] text-slate-400">SPIN G</div>
              <div className="text-sky-200 font-semibold">{liveSpinG.toFixed(2)}g</div>
            </div>
            <div className="p-1 rounded bg-slate-950/75 border border-white/10 text-center">
              <div className="text-[7.5px] text-slate-400">HAB</div>
              <div className="text-emerald-200 font-semibold">{Math.round(hab.habitability * 100)}%</div>
            </div>
            <div className="p-1 rounded bg-slate-950/75 border border-white/10 text-center">
              <div className="text-[7.5px] text-slate-400 flex items-center justify-center gap-0.5">
                <Users className="w-2.5 h-2.5" />CAP
              </div>
              <div className="text-slate-100 font-semibold">
                {hab.popCap >= 1000 ? `${Math.round(hab.popCap / 1000)}k` : hab.popCap}
              </div>
            </div>
          </div>
          <div className={`px-2 py-0.5 rounded border text-[8.5px] font-mono flex items-center justify-between ${comfortClass}`}>
            <span>{core.supportsSpin ? comfort.label : 'Natural Gravity'}</span>
            {hab.isHabitatColony && (
              <span className="inline-flex items-center gap-0.5 text-[8px]">
                <Sparkles className="w-2.5 h-2.5" /> Colony
              </span>
            )}
          </div>
        </div>
      )}

      {/* Surface Material Finish Selector */}
      {onChangeMaterialFinish && (
        <div className="pt-1.5 border-t border-white/10">
          <div className="text-[8.5px] font-mono uppercase tracking-wider text-slate-400 mb-1">
            Surface Finish
          </div>
          <div className="grid grid-cols-5 gap-1">
            {MATERIAL_FINISH_OPTIONS.map((f) => {
              const active = materialFinish === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  title={f.note}
                  onClick={() => onChangeMaterialFinish(f.id)}
                  className={`px-0.5 py-0.5 rounded border text-[7.5px] font-mono truncate cursor-pointer transition ${
                    active
                      ? 'border-sky-300/70 bg-sky-500/25 text-sky-100'
                      : 'border-white/10 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {f.shortLabel.split(' ')[0]}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Live Modular Orbital Expansion Delta Card */}
      {expandingLabel && expansionDelta && (
        <div className="space-y-1.5 pt-2 border-t border-emerald-400/35">
          <div className="flex items-center justify-between text-[9px] font-mono">
            <span className="text-emerald-300 uppercase tracking-wider">Live Expansion</span>
            <span className="text-slate-300 truncate max-w-[120px]">{expandingLabel}</span>
          </div>
          <div className="text-[8.5px] font-mono text-slate-300">
            {expansionDelta.hasChanges ? expansionDelta.summary : 'Modify core, bays, or spin to expand.'}
          </div>
          {expansionDelta.hasChanges && (
            <>
              <div className="flex items-center justify-between gap-1 text-[9px]">
                <ResourceCostStrip cost={expansionDelta.deltaCost} resources={resources} iconSize={10} />
                <span className="font-mono text-emerald-200 shrink-0">{expansionDelta.deltaMonths}m</span>
              </div>
              <button
                type="button"
                disabled={!canAffordExpansion}
                onClick={onQueueExpansion}
                className="w-full flex items-center justify-center gap-1 py-1.5 rounded-lg border border-emerald-400/60 bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-40 disabled:pointer-events-none text-[10px] font-mono text-emerald-100 cursor-pointer transition"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                Queue Live Expansion
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
