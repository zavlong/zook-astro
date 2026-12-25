/**
 * Zook Astro — Orbital Station & Colony Status Modal
 *
 * Pure UI layer: displays deterministic procedurally generated Population,
 * Technology, and Economy stats for any colonized planet or moon via its
 * orbiting space station proxy, with live designation switching.
 */

import React, { useEffect, useMemo } from 'react';
import {
  Activity,
  Cpu,
  Crosshair,
  Crown,
  Globe,
  Orbit,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import type {
  ColonyDesignation,
  SectorEmpire,
} from '../../../core/generation/empireGen';
import { generateColonyStatusReport } from '../../../core/generation/colonyStatsGen';
import { getPlanetVisualColor } from '../../../core/generation/realisticStarGen';
import { StationPreview3D } from '../rendering/StationPreview3D';
import { ColonyCityscapeView } from '../ui/ColonyCityscapeView';
import type { RealisticMoon, RealisticPlanetBody } from '../types';

export interface ColonyStatusModalProps {
  claimInfo: {
    empire: SectorEmpire;
    key: string;
    designation: ColonyDesignation;
  };
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  hostName: string;
  starColorHex?: string;
  onTrackStation?: () => void;
  onSelectHostWorld?: () => void;
  onChangeDesignation?: (newDesignation: ColonyDesignation) => void;
  onClose: () => void;
}

const DESIGNATION_OPTIONS: ColonyDesignation[] = [
  'Capital',
  'Military Station',
  'Colony',
  'Industrial Hub',
  'Research Station',
  'Mining Outpost',
  'Agri-World',
];

function StatBar({
  label,
  value,
  colorClass,
}: {
  label: string;
  value: number;
  colorClass: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-[10px]">
        <span className="text-slate-400">{label}</span>
        <span className="text-slate-200 font-semibold">{clamped}%</span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-slate-800/90 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${colorClass}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

function FlowPill({
  icon,
  label,
  value,
}: {
  icon: string;
  label: string;
  value: number;
}) {
  const pos = value >= 0;
  return (
    <div className="rounded-lg bg-slate-900/80 border border-slate-800/90 px-2 py-1.5 flex items-center justify-between gap-1 text-[10px]">
      <span className="text-slate-400 truncate">
        {icon} {label}
      </span>
      <span className={`font-bold shrink-0 ${pos ? 'text-emerald-300' : 'text-rose-300'}`}>
        {pos ? '+' : ''}
        {value}/m
      </span>
    </div>
  );
}

export const ColonyStatusModal: React.FC<ColonyStatusModalProps> = React.memo(
  ({
    claimInfo,
    planet,
    moon,
    hostName,
    starColorHex = '#fff4e6',
    onTrackStation,
    onSelectHostWorld,
    onChangeDesignation,
    onClose,
  }) => {
    useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const report = useMemo(
      () =>
        generateColonyStatusReport({
          claimInfo,
          planet,
          moon,
          hostName,
        }),
      [claimInfo, planet, moon, hostName]
    );

    const empColor = report.empire.color || '#22d3ee';
    const isCapital = report.designation === 'Capital';

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-5"
        onClick={onClose}
      >
        <div
          className="relative w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl bg-[#0d1320]/96 border shadow-2xl text-slate-200 font-mono"
          style={{
            borderColor: `${empColor}66`,
            boxShadow: `0 0 40px ${empColor}22, 0 24px 60px rgba(0,0,0,0.85)`,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div
            className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 border-b border-slate-800/90"
            style={{
              background: `linear-gradient(135deg, ${empColor}20 0%, rgba(13,19,32,0.92) 60%)`,
            }}
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="inline-flex items-center justify-center w-7 h-7 rounded-lg border shrink-0"
                  style={{
                    borderColor: `${empColor}88`,
                    backgroundColor: `${empColor}26`,
                    color: empColor,
                  }}
                >
                  {isCapital ? <Crown className="w-4 h-4" /> : <Orbit className="w-4 h-4" />}
                </span>
                <h2 className="font-sans text-lg font-bold text-white tracking-tight truncate">
                  {report.stationName}
                </h2>
                <span
                  className="px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase tracking-wider"
                  style={{
                    color: empColor,
                    borderColor: `${empColor}66`,
                    backgroundColor: `${empColor}22`,
                  }}
                >
                  {isCapital
                    ? '👑 Capital'
                    : report.designation === 'Military Station'
                    ? '⚔️ Military Station'
                    : `🛰 ${report.designation}`}
                </span>
                {(isCapital || report.designation === 'Military Station') && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border border-rose-500/45 bg-rose-950/60 text-rose-200 uppercase tracking-wider">
                    ⚔️ Orbital Defense Fleet
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-slate-300">{report.stationArchetype}</span>
                <span>•</span>
                <span>
                  Orbiting {report.hostName} ({report.isMoon ? 'Moon' : 'Planet'})
                </span>
                <span>•</span>
                <span>Est. {report.colonyAgeYears} yrs ago</span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {onTrackStation && (
                <button
                  type="button"
                  onClick={onTrackStation}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-[11px] text-cyan-200 flex items-center gap-1.5 cursor-pointer transition"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  Track
                </button>
              )}
              {onSelectHostWorld && (
                <button
                  type="button"
                  onClick={onSelectHostWorld}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-[11px] text-emerald-200 flex items-center gap-1.5 cursor-pointer transition"
                >
                  <Globe className="w-3.5 h-3.5" />
                  Host World
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close colony status"
                className="p-1.5 rounded-lg bg-slate-900/90 hover:bg-rose-950/80 border border-slate-700 hover:border-rose-600/70 text-slate-400 hover:text-rose-200 cursor-pointer transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="p-5 space-y-4">
            {/* Empire Banner & Designation Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-900/70 border border-slate-800 px-3.5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-2xl">{report.empire.phenotype.icon}</span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">
                    {report.empire.name}
                  </div>
                  <div className="text-[10px] text-slate-400 flex flex-wrap items-center gap-1.5">
                    <span>
                      {report.empire.government?.icon} {report.empire.government?.name}
                    </span>
                    <span>•</span>
                    <span>{report.empire.phenotype.name}</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {report.empire.ethics && (
                  <div className="hidden sm:flex flex-wrap gap-1">
                    {report.empire.ethics.map((eth) => (
                      <span
                        key={eth.id}
                        className="px-1.5 py-0.5 rounded bg-slate-950/90 border border-slate-700/80 text-[9.5px] text-slate-300"
                      >
                        {eth.icon} {eth.name}
                      </span>
                    ))}
                  </div>
                )}

                {onChangeDesignation && (
                  <select
                    value={report.designation}
                    onChange={(e) => onChangeDesignation(e.target.value as ColonyDesignation)}
                    className="rounded-lg bg-slate-950 border border-slate-700 px-2 py-1 text-[10px] text-slate-200 cursor-pointer focus:outline-none focus:border-cyan-500"
                    title="Re-designate colony specialization"
                  >
                    {DESIGNATION_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {/* Visual Showcase Row: Interactive 3D Station Model + Procedural Planetary Cityscape */}
            <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
              <div className="md:col-span-2">
                <StationPreview3D
                  designation={report.designation}
                  empireColor={empColor}
                  empire={report.empire}
                  stationArchetype={report.stationArchetype}
                  hostColorHex={getPlanetVisualColor(planet)}
                  seed={report.colonyAgeYears + report.population.stabilityPct * 13}
                  population={report.population.total}
                  techTier={report.tech.tier}
                  techLevel={report.tech.techLevel}
                />
              </div>
              <div className="md:col-span-3">
                <ColonyCityscapeView
                  report={report}
                  planet={planet}
                  moon={moon}
                  starColorHex={starColorHex}
                />
              </div>
            </div>

            {/* 3-Column Procgen Stats Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* 1. POPULATION & SOCIETY */}
              <section className="rounded-xl bg-[#11192b]/90 border border-emerald-500/25 p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />
                    Population
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${
                      report.population.growthRatePct >= 0
                        ? 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60'
                        : 'bg-rose-950/80 text-rose-300 border-rose-700/60'
                    }`}
                  >
                    {report.population.growthRatePct >= 0 ? '+' : ''}
                    {report.population.growthRatePct.toFixed(1)}%/yr
                  </span>
                </div>

                <div>
                  <div className="font-sans text-2xl font-extrabold text-white leading-none">
                    {report.population.totalFormatted}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-1">
                    Orbital Station Crew:{' '}
                    <span className="text-emerald-200 font-semibold">
                      {report.population.orbitalCrewFormatted}
                    </span>
                  </div>
                </div>

                <div className="rounded-lg bg-slate-950/70 border border-slate-800/80 px-2.5 py-1.5 text-[10px]">
                  <span className="text-slate-500">Habitat: </span>
                  <span className="text-slate-200 font-semibold">
                    {report.population.habitatMode}
                  </span>
                </div>

                <div className="space-y-2.5 pt-0.5">
                  <StatBar
                    label="Habitability"
                    value={report.population.habitabilityPct}
                    colorClass="bg-gradient-to-r from-emerald-600 to-teal-400"
                  />
                  <StatBar
                    label="Stability"
                    value={report.population.stabilityPct}
                    colorClass="bg-gradient-to-r from-sky-600 to-cyan-400"
                  />
                  <StatBar
                    label="Morale & Cohesion"
                    value={report.population.moralePct}
                    colorClass="bg-gradient-to-r from-indigo-500 to-violet-400"
                  />
                  <StatBar
                    label="Urbanization"
                    value={report.population.urbanizationPct}
                    colorClass="bg-gradient-to-r from-amber-500 to-yellow-300"
                  />
                </div>
              </section>

              {/* 2. TECHNOLOGY & RESEARCH */}
              <section className="rounded-xl bg-[#11192b]/90 border border-cyan-500/25 p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5" />
                    Technology
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-cyan-950/80 text-cyan-300 border border-cyan-700/60 text-[9.5px] font-bold">
                    {report.tech.kardashevIndex}
                  </span>
                </div>

                <div className="flex items-end justify-between gap-2">
                  <div>
                    <div className="font-sans text-2xl font-extrabold text-white leading-none">
                      Tier {report.tech.tierRoman}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1">
                      Tech Index{' '}
                      <span className="text-cyan-200 font-semibold">
                        {report.tech.techLevel.toFixed(1)} / 10
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold text-cyan-300">
                      +{report.tech.totalRp} RP
                    </div>
                    <div className="text-[9.5px] text-slate-500">monthly output</div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]">
                  <div className="rounded-lg bg-slate-950/75 border border-cyan-900/60 py-1.5 px-1">
                    <div className="text-cyan-300 font-bold">+{report.tech.physicsRp}</div>
                    <div className="text-[9px] text-slate-500">Physics</div>
                  </div>
                  <div className="rounded-lg bg-slate-950/75 border border-amber-900/60 py-1.5 px-1">
                    <div className="text-amber-300 font-bold">+{report.tech.engineeringRp}</div>
                    <div className="text-[9px] text-slate-500">Engin.</div>
                  </div>
                  <div className="rounded-lg bg-slate-950/75 border border-emerald-900/60 py-1.5 px-1">
                    <div className="text-emerald-300 font-bold">+{report.tech.societyRp}</div>
                    <div className="text-[9px] text-slate-500">Society</div>
                  </div>
                </div>

                <StatBar
                  label="Automation & Robotics"
                  value={report.tech.automationPct}
                  colorClass="bg-gradient-to-r from-cyan-600 to-sky-400"
                />

                <div className="space-y-1.5 pt-0.5">
                  <div className="text-[9.5px] uppercase tracking-wider text-slate-500 flex items-center gap-1">
                    <Activity className="w-3 h-3" />
                    Key Technologies
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {report.tech.breakthroughs.map((tech) => (
                      <span
                        key={tech}
                        className="px-2 py-0.5 rounded-md bg-slate-900 border border-cyan-800/50 text-[10px] text-cyan-100"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>
                </div>
              </section>

              {/* 3. ECONOMY & TRADE */}
              <section className="rounded-xl bg-[#11192b]/90 border border-amber-500/25 p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                    <TrendingUp className="w-3.5 h-3.5" />
                    Economy
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${
                      report.economy.netBalanceBillions >= 0
                        ? 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60'
                        : 'bg-rose-950/80 text-rose-300 border-rose-700/60'
                    }`}
                  >
                    {report.economy.netBalanceFormatted}
                  </span>
                </div>

                <div>
                  <div className="font-sans text-2xl font-extrabold text-white leading-none">
                    {report.economy.gdpFormatted}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-1 flex flex-wrap justify-between gap-1">
                    <span>
                      Per Capita:{' '}
                      <span className="text-amber-200 font-semibold">
                        {report.economy.gdpPerCapitaCr.toLocaleString()} Cr
                      </span>
                    </span>
                  </div>
                </div>

                <div className="rounded-lg bg-slate-950/70 border border-slate-800/80 px-2.5 py-1.5 text-[10px] flex justify-between gap-2">
                  <span className="text-slate-500">Logistics</span>
                  <span className="text-amber-200 font-semibold truncate">
                    {report.economy.infrastructureClass}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <FlowPill icon="⚡" label="Energy" value={report.economy.flows.energy} />
                  <FlowPill icon="⛏" label="Minerals" value={report.economy.flows.minerals} />
                  <FlowPill icon="⚙" label="Alloys" value={report.economy.flows.alloys} />
                  <FlowPill icon="🌾" label="Food" value={report.economy.flows.food} />
                  <FlowPill icon="📦" label="Goods" value={report.economy.flows.consumerGoods} />
                  <FlowPill
                    icon="💎"
                    label={report.economy.flows.exoticLabel.split(' ')[0]}
                    value={report.economy.flows.exotics}
                  />
                </div>

                <div className="space-y-1.5 pt-0.5">
                  <div className="text-[9.5px] uppercase tracking-wider text-slate-500">
                    Primary Exports
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {report.economy.primaryExports.map((exp) => (
                      <span
                        key={exp}
                        className="px-2 py-0.5 rounded-md bg-slate-900 border border-amber-800/50 text-[10px] text-amber-100"
                      >
                        {exp}
                      </span>
                    ))}
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>
    );
  }
);

ColonyStatusModal.displayName = 'ColonyStatusModal';
