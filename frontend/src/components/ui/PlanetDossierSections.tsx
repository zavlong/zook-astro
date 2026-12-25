import React from 'react';
import { Droplets, Magnet, Orbit, Dna } from 'lucide-react';
import type { PlanetArchetype, RealisticMoon } from '../../types/astrophysics';
import { formatSemiMajorAxisKm } from '../stargen/types';

export function getDossierStatusTone(
  status: string,
  isEngulfed: boolean
): 'danger' | 'ok' | 'warn' | 'neutral' {
  if (isEngulfed) return 'danger';
  if (status === 'Candidate Habitable') return 'ok';
  if (status.includes('Scorched') || status.includes('Runaway')) return 'warn';
  return 'neutral';
}

export const CompositionBar: React.FC<{
  rockPct: string;
  icePct: string;
  gasPct: string;
}> = ({ rockPct, icePct, gasPct }) => (
  <div className="flex flex-col gap-1 pt-1">
    <div className="h-1.5 w-full bg-surface-3 rounded-xs overflow-hidden flex border border-line">
      <div className="bg-amber-600 h-full" style={{ width: `${rockPct}%` }} title={`Rock: ${rockPct}%`} />
      <div className="bg-sky-400 h-full" style={{ width: `${icePct}%` }} title={`Ice: ${icePct}%`} />
      <div className="bg-purple-400 h-full" style={{ width: `${gasPct}%` }} title={`Gas: ${gasPct}%`} />
    </div>
    <div className="flex justify-between text-[10px] zk-num text-ink-2">
      <span>Rock {rockPct}%</span>
      <span>Ice {icePct}%</span>
      <span>Gas {gasPct}%</span>
    </div>
  </div>
);

export const HydrosphereCard: React.FC<{
  hydro: NonNullable<PlanetArchetype['hydrosphere'] | RealisticMoon['hydrosphere']>;
}> = ({ hydro }) => (
  <div className="bg-surface-2 border-l-2 border-signal border border-line rounded-sm px-2.5 py-1.5 text-[10px] font-mono text-ink-2 flex flex-col gap-1">
    <div className="flex justify-between items-center text-ink font-medium">
      <span className="flex items-center gap-1.5">
        <Droplets className="size-3 text-signal" aria-hidden />
        Hydrosphere ({hydro.state})
      </span>
      {hydro.solvent && <span className="text-signal">{hydro.solvent}</span>}
    </div>
    {hydro.biosphere && (
      <div className="text-ok font-medium flex items-center gap-1">
        <Dna className="size-3 shrink-0" aria-hidden />
        <span>{hydro.biosphere}</span>
      </div>
    )}
    <div className="zk-num text-ink-3">
      {hydro.coveragePct !== undefined && hydro.coveragePct > 0
        ? `Liquid ${hydro.coveragePct}% (${100 - hydro.coveragePct}% Land) · `
        : ''}
      {hydro.crustKm && hydro.crustKm > 0 ? `Ice I ${hydro.crustKm} km · ` : ''}
      {hydro.liqKm > 0 ? `Depth ${hydro.liqKm} km · ` : `Supercritical ${hydro.scKm} km · `}
      Ice VI/VII {hydro.iceKm} km
      {hydro.siKm > 0 ? ` · Superionic ${hydro.siKm} km` : ''}
    </div>
  </div>
);

export const MagnetosphereCard: React.FC<{
  magField: NonNullable<PlanetArchetype['magneticField'] | RealisticMoon['magneticField']>;
  bodyRadiusKm: number;
}> = ({ magField, bodyRadiusKm }) => (
  <div className="bg-surface-2 border-l-2 border-accent border border-line rounded-sm px-2.5 py-1.5 text-[10px] font-mono text-ink-2 flex flex-col gap-1">
    <div className="flex justify-between items-center text-ink font-medium">
      <span className="flex items-center gap-1.5">
        <Magnet className="size-3 text-accent" aria-hidden />
        {magField.dynamoStatus}
      </span>
      <span className="zk-num text-ink">
        {magField.surfaceFieldGauss >= 0.01
          ? `${magField.surfaceFieldGauss} G (${magField.surfaceFieldMicroTesla} μT)`
          : '< 0.01 G'}
      </span>
    </div>
    <div className="flex justify-between text-ink-3 zk-num">
      <span>
        Magnetopause:{' '}
        {magField.hasActiveDynamo
          ? `${Math.round(magField.magnetopauseRadiusRp * bodyRadiusKm).toLocaleString()} km`
          : 'None'}
      </span>
      <span
        className={
          magField.radiationLevel === 'Minimal'
            ? 'text-ok'
            : magField.radiationLevel === 'Moderate'
              ? 'text-warn'
              : 'text-danger'
        }
      >
        Rad: {magField.radiationLevel} ({magField.shieldingEfficiencyPct}% shielded)
      </span>
    </div>
    <div className="text-ink-3">{magField.biosphereImplication}</div>
  </div>
);

export const RingsAndMoonsSection: React.FC<{
  planet: PlanetArchetype;
  selectedMoonIdx: number | null;
  onSelectMoonIdx: (idx: number | null) => void;
}> = ({ planet, selectedMoonIdx, onSelectMoonIdx }) => {
  if (!planet.rings && (!planet.moons || planet.moons.length === 0)) return null;

  return (
    <div className="border-t border-line pt-1.5 flex flex-col gap-1 text-[10px] font-mono">
      {planet.rings && (
        <div className="text-accent font-medium flex items-center gap-1.5 zk-num">
          <Orbit className="size-3 shrink-0" aria-hidden />
          <span>
            Rings: {planet.rings} (Roche{' '}
            {Math.round(
              (planet.rocheLimitRp || 2.44) * (planet.radiusEarth || 1.0) * 6371
            ).toLocaleString()}{' '}
            km)
          </span>
        </div>
      )}
      {planet.moons && planet.moons.length > 0 && (
        <div className="zk-label mt-0.5">Moons ({planet.moons.length})</div>
      )}
      {planet.moons?.map((m, mi) => {
        const isSelMoon = selectedMoonIdx === mi;
        const mLunar =
          m.massLunar > 0 ? m.massLunar : +((m.massEarth / 0.0123000371).toPrecision(3));
        return (
          <button
            key={mi}
            type="button"
            onClick={() => onSelectMoonIdx(isSelMoon ? null : mi)}
            aria-pressed={isSelMoon}
            className="flex justify-between items-center px-2 py-1 rounded-xs text-[10px] border border-line bg-surface-2 hover:bg-surface-3 aria-pressed:border-accent aria-pressed:bg-accent-soft transition text-left cursor-pointer"
          >
            <span className="truncate">
              <strong className="text-ink">{m.name}</strong> ·{' '}
              <span className="text-ink-2">{m.moonClass}</span>
              {m.retrograde ? ' (Retro)' : ''}
            </span>
            <span className="zk-num text-ink-3 shrink-0 ml-2">
              {formatSemiMajorAxisKm(m.a_km)} · {m.radiusKm} km ({mLunar} M☾)
            </span>
          </button>
        );
      })}
    </div>
  );
};
