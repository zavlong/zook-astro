/**
 * Primary Astrophysical Telemetry, Atmosphere, Hydrosphere, Ring System & Moon list
 * sections for PlanetDossierModal.
 */

import React from 'react';
import { formatSolventName } from '../../../core/astrophysics/classifier';
import type { RealisticHydrosphere, RealisticMoon } from '../../../types/astrophysics';
import { getMoonVisualColor } from '../../../core/data/starSystemHelpers';
import { Badge, TelemetryStat } from '../../ui';
import {
  type RealisticPlanetBody,
  type SelectedMapEntity,
  formatDistanceKm,
  formatSemiMajorAxisKm,
} from '../types';

export const PlanetDossierTelemetry: React.FC<{
  isMoon: boolean;
  hostPlanet: RealisticPlanetBody;
  selectedZoneIdx: number;
  selectedBodyIdx: number;
  massDisplay: string;
  radDisplay: string;
  gravDisplay: string;
  densDisplay: string;
  periodDisplay: string;
  spinDisplay: string;
  tiltDisplay: string;
  albedo: number;
  Teq: number;
  Tsurf: number;
  hasNoSurface: boolean;
  cleanAtmoClassification: string;
  pBar: number | null;
  isSupercritical: boolean;
  isGasGiant: boolean;
  ghK: number;
  tauIR: number;
  gases: Record<string, number>;
  hydro: RealisticHydrosphere | null | undefined;
  onSelectEntity: (entity: SelectedMapEntity) => void;
}> = ({
  isMoon,
  hostPlanet,
  selectedZoneIdx,
  selectedBodyIdx,
  massDisplay,
  radDisplay,
  gravDisplay,
  densDisplay,
  periodDisplay,
  spinDisplay,
  tiltDisplay,
  albedo,
  Teq,
  Tsurf,
  hasNoSurface,
  cleanAtmoClassification,
  pBar,
  isSupercritical,
  isGasGiant,
  ghK,
  tauIR,
  gases,
  hydro,
  onSelectEntity,
}) => {
  return (
    <>
      {/* Primary Astrophysical Telemetry Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 zk-panel p-3.5">
        <TelemetryStat label="Mass" value={massDisplay} />
        <TelemetryStat label="Radius" value={radDisplay} />
        <TelemetryStat label="Gravity" value={gravDisplay} />
        <TelemetryStat label="Density" value={densDisplay} tone="accent" />
        <TelemetryStat label={isMoon ? 'Month' : 'Year'} value={periodDisplay} tone="ok" />
        <TelemetryStat label="Day" value={spinDisplay} />
        <TelemetryStat label="Axial Tilt" value={tiltDisplay} />
        <TelemetryStat label="Albedo" value={String(albedo)} tone="accent" />
        <TelemetryStat
          label="Equilibrium Temp"
          value={`${Teq} K`}
          hint={`${(Teq - 273.15).toFixed(1)} °C`}
        />
        <TelemetryStat
          label={hasNoSurface ? 'Atmosphere Temp' : 'Surface Temp'}
          value={`${Tsurf} K`}
          tone="ok"
          hint={`${(Tsurf - 273.15).toFixed(1)} °C`}
        />
      </div>

      {/* Atmosphere & Hydrosphere */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <section className="zk-panel p-3.5 flex flex-col gap-2.5">
          <span className="zk-label">Atmosphere</span>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <div>
              <span className="zk-label block">Classification</span>
              <span className="text-[12px] font-medium text-ink">
                {cleanAtmoClassification.replace(/airless vacuum/gi, 'Vacuum')}
              </span>
            </div>
            <div>
              <span className="zk-label block">Pressure</span>
              <span className="text-[12px] font-medium text-signal zk-num">
                {pBar !== null
                  ? `${pBar} bar`
                  : isSupercritical
                    ? '>220 bar (SCF)'
                    : isGasGiant
                      ? 'Continuous Envelope'
                      : 'Vacuum (0 bar)'}
              </span>
            </div>
            <div>
              <span className="zk-label block">Greenhouse</span>
              <span className="text-[12px] font-medium text-accent zk-num">
                {ghK > 0 ? `+${ghK.toFixed(1)} K` : 'None'}
              </span>
              {tauIR > 0 && (
                <span className="text-[10px] text-ink-3 zk-num block">
                  tau_IR: {tauIR < 100 ? tauIR.toFixed(2) : Math.round(tauIR)}
                </span>
              )}
            </div>
          </div>
          <div>
            <span className="zk-label block mb-1">Composition (Volume Fraction)</span>
            {Object.keys(gases).length === 0 ? (
              <span className="text-[12px] text-ink-3 italic">Vacuum</span>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(gases).map(([gas, frac]) => {
                  const pct = frac > 1.001 ? frac : frac * 100;
                  return (
                    <Badge key={gas} tone="neutral" variant="outline">
                      <span className="zk-num">
                        {gas}: {pct >= 0.1 ? pct.toFixed(1) : pct.toFixed(2)}%
                      </span>
                    </Badge>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <section className="zk-panel p-3.5 flex flex-col gap-2.5">
          <span className="zk-label">Hydrosphere</span>
          {hydro &&
          hydro.solvent &&
          !hydro.solvent.toLowerCase().startsWith('none') &&
          ((hydro.coveragePct ?? 100) > 0 || hydro.liqKm > 0 || hydro.scKm > 0) ? (
            <div className="grid grid-cols-3 gap-2">
              <TelemetryStat
                label="Coverage"
                value={hydro.coveragePct !== undefined ? `${hydro.coveragePct}%` : '100%'}
              />
              <TelemetryStat
                label="Mean Depth"
                tone="accent"
                value={
                  hydro.liqKm > 0
                    ? `${hydro.liqKm.toLocaleString()} km`
                    : hydro.scKm > 0
                      ? `${hydro.scKm.toLocaleString()} km`
                      : '< 1 km'
                }
              />
              <div>
                <span className="zk-label block">Solvent</span>
                <span className="text-[12px] font-medium text-ok">
                  {formatSolventName(hydro.solvent)}
                </span>
              </div>
            </div>
          ) : (
            <div className="text-[12px] text-ink-3 italic flex items-center h-full">
              No surface liquid
            </div>
          )}
        </section>
      </div>

      {/* Ring System */}
      {!isMoon && hostPlanet.ringSystem && (
        <section className="zk-panel p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <span className="zk-label">Planetary Ring System</span>
            <Badge tone="accent">{hostPlanet.ringSystem.ringClass}</Badge>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-surface-2 p-2.5 rounded-sm border border-line">
            <TelemetryStat
              label="Inner Radius"
              value={formatDistanceKm(hostPlanet.ringSystem.innerRadiusKm)}
            />
            <TelemetryStat
              label="Outer Radius"
              tone="accent"
              value={formatDistanceKm(hostPlanet.ringSystem.outerRadiusKm)}
            />
            <TelemetryStat
              label="Ring Mass"
              tone="accent"
              value={`${hostPlanet.ringSystem.massLunar} M☾`}
            />
            <div>
              <span className="zk-label block">Composition</span>
              <span className="text-[12px] font-medium text-ok">
                {hostPlanet.ringSystem.compositionLabel}
              </span>
            </div>
          </div>
        </section>
      )}

      {/* Natural Satellites */}
      {!isMoon && hostPlanet.moons.length > 0 && (
        <section className="zk-panel p-3.5 flex flex-col gap-2">
          <span className="zk-label">Natural Satellites ({hostPlanet.moons.length})</span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {hostPlanet.moons.map((m: RealisticMoon, mIdx: number) => (
              <button
                key={m.id || mIdx}
                type="button"
                onClick={() =>
                  onSelectEntity({
                    kind: 'moon',
                    zoneIdx: selectedZoneIdx,
                    bodyIdx: selectedBodyIdx,
                    moonIdx: mIdx,
                  })
                }
                className="w-full text-left px-3 py-2 rounded-sm border border-line bg-surface-2 hover:bg-surface-3 flex items-center justify-between transition cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="size-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: getMoonVisualColor(m) }}
                  />
                  <div className="truncate">
                    <span className="font-medium text-ink text-[12px]">{m.name}: </span>
                    <span className="text-ink-2 text-[11px]">{m.moonClass}</span>
                    <div className="text-[10px] text-ink-3 zk-num">
                      {formatSemiMajorAxisKm(m.a_km)} &middot; {m.periodDays}d &middot;{' '}
                      {m.surfaceTempK}K
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0 ml-2 zk-num">
                  <span className="text-signal font-medium text-[12px] block">
                    {m.radiusKm} km
                  </span>
                  <span className="text-[10px] text-ink-3">
                    {m.massLunar > 0 ? m.massLunar : +(m.massEarth / 0.0123000371).toPrecision(3)}{' '}
                    M&#9790;
                  </span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
};
