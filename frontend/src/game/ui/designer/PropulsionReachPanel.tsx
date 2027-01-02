/**
 * Zook Astro: Early Space Age — Multi-Mode Propulsion Sandbox & System Reach SVG
 *
 * Interactive Engine-Mode Switcher (synced with Drydock 3D plumes), Per-Propellant
 * Tank Sliders (with starved-propellant warnings & Auto-Mix), and concentric radial
 * System-Map Reach Preview driven by real `state.bodies` orbits & surface gravities.
 */

import { useMemo } from 'react';
import { AlertTriangle, Compass, Gauge, RefreshCw } from 'lucide-react';
import {
  PROPELLANT_COLORS,
  PROPELLANT_SHORT_LABELS,
  PROPELLANT_TANK_KEYS,
  computeModeTelemetry,
  computePropellantMixDefaults,
  computeSystemReachTargets,
} from '../../sim/craftAssembly';
import type { GameResourceKey, ShipDesign, WorldBody } from '../../sim/types';

export interface PropulsionReachPanelProps {
  design: ShipDesign;
  bodies: readonly WorldBody[];
  originBodyId: string;
  activeEngineMode: string | 'auto';
  onChangeEngineMode: (modeId: string | 'auto') => void;
  propellantTanksT: Partial<Record<GameResourceKey, number>>;
  onChangePropellantTanks: (next: Partial<Record<GameResourceKey, number>>) => void;
  oneWayNoBrake: boolean;
  asymmetricMass: boolean;
}

export function PropulsionReachPanel({
  design,
  bodies,
  originBodyId,
  activeEngineMode,
  onChangeEngineMode,
  propellantTanksT,
  onChangePropellantTanks,
  oneWayNoBrake,
  asymmetricMass,
}: PropulsionReachPanelProps) {
  const modes = design.propulsion?.modes ?? [];
  const manifestPropellants = useMemo(() => {
    const manifest = design.fuelManifest ?? [];
    const list = manifest.filter((k) => k !== 'energy' && PROPELLANT_TANK_KEYS.includes(k));
    return list.length > 0 ? list : (['gas', 'oxygen'] as GameResourceKey[]);
  }, [design.fuelManifest]);

  const totalTankMass = useMemo(
    () =>
      manifestPropellants.reduce(
        (sum, k) => sum + Math.max(0, propellantTanksT[k] ?? 0),
        0
      ),
    [manifestPropellants, propellantTanksT]
  );

  const telemetry = useMemo(
    () =>
      computeModeTelemetry(design, activeEngineMode, 1.0, {
        oneWayNoBrake,
        asymmetricMass,
      }),
    [design, activeEngineMode, oneWayNoBrake, asymmetricMass]
  );

  const reachTargets = useMemo(
    () =>
      computeSystemReachTargets(design, bodies, originBodyId, activeEngineMode, {
        oneWayNoBrake,
        asymmetricMass,
      }),
    [design, bodies, originBodyId, activeEngineMode, oneWayNoBrake, asymmetricMass]
  );

  const maxOrbit = useMemo(
    () => Math.max(1.5, ...reachTargets.map((t) => t.orbitAU)),
    [reachTargets]
  );
  const sliderMaxPerTank = Math.max(200, Math.ceil((totalTankMass || 200) * 1.4 / 50) * 50);

  return (
    <div className="space-y-2.5 p-2.5 rounded-xl bg-slate-900/75 border border-sky-400/20">
      {/* Header + Engine-Mode Switcher */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="flex items-center gap-1 text-[9px] font-mono uppercase tracking-wider text-sky-300">
            <Gauge className="w-3 h-3" />
            Engine Mode
          </span>
          <span className="text-[9px] font-mono text-slate-400">
            Δv {telemetry.deltaVKms.toFixed(1)} km/s
          </span>
        </div>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => onChangeEngineMode('auto')}
            className={`px-1.5 py-0.5 rounded text-[9px] font-mono border cursor-pointer transition ${
              activeEngineMode === 'auto'
                ? 'bg-sky-500/25 border-sky-300/60 text-sky-100'
                : 'border-white/10 text-slate-400 hover:text-slate-200'
            }`}
          >
            Auto Best
          </button>
          {modes.map((m) => {
            const active = activeEngineMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onChangeEngineMode(m.id)}
                className={`px-1.5 py-0.5 rounded text-[9px] font-mono border cursor-pointer transition ${
                  active
                    ? 'bg-amber-500/25 border-amber-300/60 text-amber-100'
                    : 'border-white/10 text-slate-400 hover:text-slate-200'
                }`}
                title={`${m.label} ×${m.count}${m.orbitalOnly ? ' (Orbital Only)' : ' (Surface Safe)'}`}
              >
                {(m.label ?? m.id).split(' ')[0]}
                {m.count > 1 ? ` ×${m.count}` : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* Per-Propellant Tank Breakdown */}
      <div className="space-y-1.5 pt-1.5 border-t border-white/10">
        <div className="flex items-center justify-between">
          <span className="text-[9px] font-mono uppercase tracking-wider text-slate-400">
            Propellant Tanks ({Math.round(totalTankMass)} t)
          </span>
          <button
            type="button"
            onClick={() =>
              onChangePropellantTanks(
                computePropellantMixDefaults(manifestPropellants, Math.max(40, totalTankMass || 120))
              )
            }
            className="flex items-center gap-0.5 text-[9px] font-mono text-sky-300 hover:text-sky-200 cursor-pointer"
            title="Auto-balance propellant mix ratios"
          >
            <RefreshCw className="w-2.5 h-2.5" />
            Auto-Mix
          </button>
        </div>

        {manifestPropellants.map((key) => {
          const val = Math.round(propellantTanksT[key] ?? 0);
          const color = PROPELLANT_COLORS[key] ?? '#38bdf8';
          const isStarved = val <= 0;
          return (
            <div key={key} className="flex items-center gap-1.5">
              <span
                className="w-9 text-[9px] font-mono font-semibold shrink-0"
                style={{ color: isStarved ? '#fb7185' : color }}
              >
                {PROPELLANT_SHORT_LABELS[key] ?? key}
              </span>
              <input
                type="range"
                min={0}
                max={sliderMaxPerTank}
                step={5}
                value={val}
                onChange={(e) =>
                  onChangePropellantTanks({
                    ...propellantTanksT,
                    [key]: Number(e.target.value),
                  })
                }
                className="flex-1 h-1 cursor-pointer"
                style={{ accentColor: color }}
              />
              <span className={`w-10 text-right text-[9px] font-mono ${isStarved ? 'text-rose-300' : 'text-slate-200'}`}>
                {val}t
              </span>
            </div>
          );
        })}

        {telemetry.starvedPropellants.length > 0 && (
          <div className="flex items-center gap-1.5 px-2 py-1 rounded bg-rose-500/15 border border-rose-400/40 text-[9px] font-mono text-rose-200">
            <AlertTriangle className="w-3 h-3 shrink-0" />
            <span>
              Starved:{' '}
              {telemetry.starvedPropellants
                .map((k) => PROPELLANT_SHORT_LABELS[k] ?? k)
                .join(', ')}
            </span>
          </div>
        )}
      </div>

      {/* System-Map Reach Preview (Compact SVG Radial Diagram) */}
      <div className="pt-1.5 border-t border-white/10">
        <div className="flex items-center justify-between mb-1">
          <span className="flex items-center gap-1 text-[9px] font-mono uppercase tracking-wider text-slate-400">
            <Compass className="w-3 h-3 text-sky-400" />
            System Reach ({telemetry.label.split(' ')[0]})
          </span>
          <span className="text-[8px] font-mono text-slate-500">
            1 AU: {telemetry.etaLabel}
          </span>
        </div>

        <svg
          viewBox="0 0 260 112"
          className="w-full h-[108px] rounded-lg bg-slate-950/90 border border-white/10"
        >
          {/* Star at left center */}
          <circle cx={22} cy={56} r={5} fill="#fbbf24" />
          <circle cx={22} cy={56} r={9} fill="#fbbf24" fillOpacity={0.18} />

          {/* Orbital arcs & target body markers (blends orbit scale + min horizontal spacing so Moon/Earth/Venus never overlap) */}
          {reachTargets.map((t, idx) => {
            const norm = Math.sqrt(Math.max(0.02, t.orbitAU) / maxOrbit);
            const count = Math.max(1, reachTargets.length);
            const evenRx = 46 + (idx / Math.max(1, count - 1)) * 188;
            const orbitRx = 38 + norm * 204;
            const rx = evenRx * 0.55 + orbitRx * 0.45;
            const yOff = idx % 2 === 0 ? -25 : 25;
            const cy = 56 + yOff;
            return (
              <g key={t.bodyId}>
                <path
                  d={`M ${rx} 14 A ${Math.max(24, rx - 22)} ${Math.max(24, rx - 22)} 0 0 1 ${rx} 98`}
                  fill="none"
                  stroke="#334155"
                  strokeWidth={0.75}
                  strokeDasharray={t.canLand ? undefined : '2 2'}
                  opacity={0.45}
                />
                <circle
                  cx={rx}
                  cy={56}
                  r={4}
                  fill={t.colorHex}
                  stroke={t.canLand ? '#34d399' : '#fb7185'}
                  strokeWidth={1.3}
                />
                <line
                  x1={rx}
                  y1={56}
                  x2={rx}
                  y2={cy + (yOff > 0 ? -8 : 8)}
                  stroke="#475569"
                  strokeWidth={0.75}
                />
                <text
                  x={rx}
                  y={cy - 1}
                  textAnchor="middle"
                  fill="#e2e8f0"
                  fontSize={7.5}
                  fontFamily="monospace"
                >
                  {t.name.slice(0, 7)}
                </text>
                <text
                  x={rx}
                  y={cy + 8}
                  textAnchor="middle"
                  fill={t.canLand ? '#6ee7b7' : '#fda4af'}
                  fontSize={6.5}
                  fontFamily="monospace"
                >
                  {t.etaLabel} {t.canLand ? '✓' : '✗'}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
