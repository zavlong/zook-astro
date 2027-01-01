/**
 * Zook Astro — Ship Designer Hard-Sci-Fi Mobility Readout
 *
 * Displays live Tsiolkovsky kinematics (a_0 in g, Evasion, Total Δv & Max Cruise km/s,
 * Wet/Dry mass ratio), interactive Propellant Mass slider, One-Way / No-Brake and
 * Asymmetric-Mass toggles, and 3 benchmark ETA bars (0.1 / 1.0 / 10.0 AU) with
 * BRACH vs COAST regime badges.
 */

import { useMemo } from 'react';
import { cx } from '../../../core/utils/cx';
import { computeBenchmarkEtas, type DerivedKinematics } from '../../../sim/propulsion';
import { evaluateSurfaceTwrCapability, formatAccelG } from '../../sim/propulsionFuel';

export interface ShipMobilityReadoutProps {
  kinematics: DerivedKinematics;
  canEnterAtmosphere?: boolean;
  surfaceSafeAccelG?: number;
  hasOrbitalOnlyThruster?: boolean;
  selectedBodyGravityG?: number;
  selectedBodyName?: string;
  fuelMassT: number;
  oneWayNoBrake: boolean;
  asymmetricMass: boolean;
  onChangeFuelMassT: (val: number) => void;
  onToggleOneWay: () => void;
  onToggleAsymMass: () => void;
}

export function ShipMobilityReadout({
  kinematics,
  canEnterAtmosphere = true,
  surfaceSafeAccelG,
  hasOrbitalOnlyThruster = false,
  selectedBodyGravityG = 1.0,
  selectedBodyName,
  fuelMassT,
  oneWayNoBrake,
  asymmetricMass,
  onChangeFuelMassT,
  onToggleOneWay,
  onToggleAsymMass,
}: ShipMobilityReadoutProps) {
  const minFuel = Math.max(2, Math.round(kinematics.dryMassT * 0.05));
  const maxFuel = Math.max(minFuel + 10, Math.round(kinematics.dryMassT * 4.0));

  const benchmarks = useMemo(
    () => computeBenchmarkEtas(kinematics, { oneWayNoBrake, asymmetricMass }),
    [kinematics, oneWayNoBrake, asymmetricMass]
  );

  const twr = useMemo(
    () =>
      evaluateSurfaceTwrCapability(
        kinematics.rawInitialAccelG,
        canEnterAtmosphere,
        selectedBodyGravityG,
        { surfaceSafeAccelG, hasOrbitalOnlyThruster }
      ),
    [kinematics.rawInitialAccelG, canEnterAtmosphere, selectedBodyGravityG, surfaceSafeAccelG, hasOrbitalOnlyThruster]
  );

  const showOrbitalOnlyBadge = twr.isOrbitalOnlyVsEarth || !twr.canOperateOnSurface;

  return (
    <div className="rounded-sm border border-line bg-fill-1/85 p-2 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[8.5px] uppercase tracking-[0.06em] text-ink-3">
          Mobility & Propulsion
        </span>
        <div className="flex items-center gap-1 shrink-0">
          <span
            className={cx(
              'px-1.5 py-px rounded-[3px] border font-mono text-[7.5px] uppercase tracking-[0.04em]',
              kinematics.isCrewed
                ? 'border-accent/45 bg-accent/12 text-accent'
                : 'border-ok/45 bg-ok/12 text-ok'
            )}
            title={
              kinematics.isCrewed
                ? `Crewed hull — sustained burn capped at 2.0× ${(kinematics.crewMinHomeworldGravityG ?? 1).toFixed(2)} g homeworld gravity`
                : 'Unmanned hull — no biological acceleration limit'
            }
          >
            {kinematics.isCrewed ? 'CREWED' : 'UNMANNED'}
          </span>
          <span className="px-1.5 py-px rounded-[3px] border border-signal/40 bg-signal/12 font-mono text-[8.5px] text-signal">
            EVA {kinematics.evasionScore}
          </span>
        </div>
      </div>

      {kinematics.burnCapped && kinematics.accelCapG !== null && (
        <div
          data-burn-capped-badge
          title={`Uncapped thrust-to-mass: ${kinematics.rawInitialAccelG.toFixed(2)} G wet / ${kinematics.rawFinalAccelG.toFixed(2)} G dry · Species limit: 2.0× ${(kinematics.crewMinHomeworldGravityG ?? 1).toFixed(2)} g homeworld gravity · Proportional fuel, antimatter & energy burn throttled to ${(kinematics.throttle * 100).toFixed(kinematics.throttle < 0.1 ? 1 : 0)}%.`}
          className="rounded-[3px] border border-amber-400/50 bg-amber-500/14 px-2 py-1 flex items-center justify-between gap-1 font-mono text-[8.5px] text-amber-300"
        >
          <span className="font-semibold">
            Burn Capped: {kinematics.accelCapG.toFixed(1)} G (Crew Safety)
          </span>
          <span className="text-[7.5px] text-amber-200/85 zk-num shrink-0">
            {(kinematics.throttle * 100).toFixed(kinematics.throttle < 0.1 ? 1 : 0)}% · raw {kinematics.rawInitialAccelG.toFixed(1)}g
          </span>
        </div>
      )}

      {/* Fundamental Rocket Kinematics (2×2 Grid separating Cruise a_eff from Raw TWR a_raw) */}
      <div className="grid grid-cols-2 gap-1 font-mono text-[9.5px]">
        <div
          className="rounded-[3px] border border-line/80 bg-[#070d18] px-1.5 py-1 text-center"
          title={`Sustained crew-capped cruise acceleration: ${kinematics.initialAccelMs2.toFixed(2)} m/s²`}
        >
          <div className="text-[7.5px] text-ink-3 uppercase">Cruise a_eff</div>
          <div className="text-ok font-semibold zk-num mt-0.5">
            {formatAccelG(kinematics.initialAccelG)}
          </div>
        </div>
        <div
          className="rounded-[3px] border border-line/80 bg-[#070d18] px-1.5 py-1 text-center"
          title={`Raw un-capped thrust-to-mass: ${kinematics.rawInitialAccelMs2.toFixed(2)} m/s² wet · ${formatAccelG(kinematics.rawFinalAccelG)} dry`}
        >
          <div className="text-[7.5px] text-ink-3 uppercase">Raw TWR a_raw</div>
          <div className="text-signal font-semibold zk-num mt-0.5">
            {formatAccelG(kinematics.rawInitialAccelG)}
          </div>
        </div>
        <div className="rounded-[3px] border border-line/80 bg-[#070d18] px-1.5 py-1 text-center">
          <div className="text-[7.5px] text-ink-3 uppercase">Total Δv</div>
          <div className="text-accent font-semibold zk-num mt-0.5">
            {kinematics.deltaVKms.toFixed(1)} km/s
          </div>
        </div>
        <div className="rounded-[3px] border border-line/80 bg-[#070d18] px-1.5 py-1 text-center">
          <div className="text-[7.5px] text-ink-3 uppercase">Wet / Dry</div>
          <div className="text-ink font-semibold zk-num mt-0.5">
            {kinematics.massRatio.toFixed(2)}×
          </div>
        </div>
      </div>

      {/* Surface-Capable Gravity Benchmarks Strip */}
      <div
        data-surface-twr-strip
        className="rounded-[3px] border border-line/80 bg-[#070d18]/90 px-1.5 py-1.5 flex flex-col gap-1 font-mono"
      >
        <div className="flex items-center justify-between gap-1 text-[8px]">
          <span className="uppercase tracking-[0.04em] text-ink-3">Surface-Capable</span>
          {twr.hasOrbitalOnlyThruster ? (
            <span
              className={cx(
                'zk-num font-semibold',
                twr.isHybridLoadout ? 'text-ok' : 'text-amber-300'
              )}
              title={
                twr.isHybridLoadout
                  ? 'Hybrid loadout: surface-safe boosters cover launch/landing while NTR/Fusion/AM stay shut down in atmosphere'
                  : 'NTR, Fusion, and Antimatter drives cannot fire in atmosphere or on surface pads'
              }
            >
              Safe TWR: {formatAccelG(twr.surfaceSafeAccelG)}{' '}
              <span className="text-[7px] uppercase opacity-85">
                ({twr.isHybridLoadout ? 'Hybrid' : 'Orb Drive'})
              </span>
            </span>
          ) : (
            <span className="text-[7.5px] text-ink-3 zk-num">
              {canEnterAtmosphere ? `vs ${formatAccelG(twr.surfaceSafeAccelG)}` : 'Zero-G Hull'}
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-1">
          {twr.benchmarks.map((b) => (
            <span
              key={b.id}
              data-twr-chip={b.id}
              data-twr-pass={b.pass ? 'true' : 'false'}
              title={
                b.pass
                  ? `Passes ${b.label} (${b.gravityG.toFixed(2)}g) with ${formatAccelG(twr.surfaceSafeAccelG)} surface-safe TWR`
                  : !canEnterAtmosphere
                    ? `Orbital-only hull cannot land on ${b.label}`
                    : twr.blockedByHazardousThrusterOnly
                      ? `Orbital-only drive cannot ignite in ${b.label}'s atmosphere/surface pad`
                      : `Insufficient surface-safe TWR for ${b.label} (${b.gravityG.toFixed(2)}g required, has ${formatAccelG(twr.surfaceSafeAccelG)})`
              }
              className={cx(
                'px-1.5 py-0.5 rounded-[2px] border text-[8px] flex items-center justify-between gap-1 zk-num',
                b.pass
                  ? 'border-ok/45 bg-ok/12 text-ok'
                  : 'border-danger/40 bg-danger/10 text-danger/90'
              )}
            >
              <span className="truncate">
                {b.label} ({b.gravityG.toFixed(2)}g)
              </span>
              <span className="font-bold shrink-0">{b.pass ? '✓' : '✗'}</span>
            </span>
          ))}
        </div>
      </div>

      {showOrbitalOnlyBadge && (
        <div
          data-orbital-only-badge
          className="rounded-[3px] border border-danger/55 bg-danger/14 px-2 py-1 flex flex-col gap-0.5 font-mono text-[8px] text-danger"
        >
          <span className="font-semibold leading-snug">
            Orbital-Only Hull — Cannot Land or Build on Surface
          </span>
          {twr.blockedByHazardousThrusterOnly ? (
            <span className="text-[7.5px] text-amber-200/90 leading-snug">
              NTR / Fusion / Antimatter drives cannot fire in atmosphere — stack Hydrox/Methylox boosters for surface ops.
            </span>
          ) : !twr.passesGravity && selectedBodyName ? (
            <span className="text-[7.5px] text-danger/85 leading-snug">
              Fails {selectedBodyName} ({selectedBodyGravityG.toFixed(2)}g) surface TWR ({formatAccelG(twr.surfaceSafeAccelG)} safe).
            </span>
          ) : null}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 text-[9px] font-mono text-ink-3 px-0.5">
        <span className="truncate">
          Max Cruise ({oneWayNoBrake ? '1-Way' : 'Stop'}):{' '}
          <span className="text-ink-2 zk-num">
            {(oneWayNoBrake ? kinematics.deltaVKms : kinematics.maxCruiseSpeedKms).toFixed(1)} km/s
          </span>
        </span>
        <span className="zk-num shrink-0">
          {Math.round(kinematics.wetMassT)}/{Math.round(kinematics.dryMassT)} t
        </span>
      </div>

      {/* Propellant Mass Slider */}
      <div className="space-y-1 pt-0.5">
        <div className="flex items-center justify-between font-mono text-[8.5px]">
          <span className="uppercase text-ink-3">Propellant Tanks</span>
          <span className="text-signal zk-num font-semibold">{Math.round(fuelMassT)} t</span>
        </div>
        <input
          type="range"
          min={minFuel}
          max={maxFuel}
          step={Math.max(1, Math.round((maxFuel - minFuel) / 80))}
          value={Math.max(minFuel, Math.min(maxFuel, Math.round(fuelMassT)))}
          onChange={(e) => onChangeFuelMassT(Number(e.target.value))}
          aria-label="Propellant mass in tonnes"
          className="w-full h-1.5 accent-[#38bdf8] cursor-pointer"
        />
      </div>

      {/* Preview Mode Toggles */}
      <div className="grid grid-cols-2 gap-1">
        <button
          type="button"
          onClick={onToggleOneWay}
          aria-pressed={oneWayNoBrake}
          className={cx(
            'h-6 px-1.5 rounded-[3px] border font-mono text-[8.5px] uppercase cursor-pointer transition-colors',
            oneWayNoBrake
              ? 'border-danger/60 bg-danger/16 text-danger font-semibold'
              : 'border-line bg-[#070d18] text-ink-3 hover:text-ink'
          )}
        >
          One-Way / No-Brake
        </button>
        <button
          type="button"
          onClick={onToggleAsymMass}
          aria-pressed={asymmetricMass}
          disabled={oneWayNoBrake}
          className={cx(
            'h-6 px-1.5 rounded-[3px] border font-mono text-[8.5px] uppercase cursor-pointer transition-colors disabled:opacity-40',
            asymmetricMass && !oneWayNoBrake
              ? 'border-ok/60 bg-ok/16 text-ok font-semibold'
              : 'border-line bg-[#070d18] text-ink-3 hover:text-ink'
          )}
        >
          Asym Mass
        </button>
      </div>

      {/* 3 Benchmark ETA Bars (0.1 / 1.0 / 10.0 AU / Pluto 40) */}
      <div className="flex flex-col gap-1.5 pt-1 border-t border-line/60">
        {benchmarks.map((entry) => {
          const isBrach = entry.profile.regime === 'brachistochrone';
          const hasMultiModes = Boolean(kinematics.modes && kinematics.modes.length > 1);
          const shortMode = entry.activeModeId
            ? entry.activeModeId === 'antimatter_torch'
              ? 'AM'
              : entry.activeModeId === 'fusion_torch'
                ? 'Fusion'
                : entry.activeModeId === 'ntr_core'
                  ? 'NTR'
                  : entry.activeModeId === 'ion_hall'
                    ? 'Ion'
                    : entry.activeModeId === 'chem_bell'
                      ? 'Meth'
                      : 'Hydrox'
            : null;
          return (
            <div key={entry.distanceAU} className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 font-mono text-[9px]">
                <span className="text-ink-2 zk-num w-14 shrink-0" title={entry.distanceAU >= 39 ? 'Sol → Pluto scale transit' : undefined}>
                  {entry.distanceAU >= 39 ? 'Pluto 40' : `${entry.distanceAU.toFixed(1)} AU`}
                </span>
                <span
                  className={cx(
                    'px-1 py-px rounded-[2px] border text-[7.5px] font-semibold tracking-[0.04em]',
                    isBrach
                      ? 'border-ok/50 bg-ok/14 text-ok'
                      : 'border-amber-400/50 bg-amber-500/14 text-amber-300'
                  )}
                >
                  {isBrach ? 'BRACH' : 'COAST'}
                </span>
                {hasMultiModes && shortMode && (
                  <span
                    data-benchmark-mode={entry.activeModeId}
                    title={`Shortest ETA at this distance using ${entry.activeModeLabel ?? shortMode} mode (one thruster type fires at once)`}
                    className="px-1 py-px rounded-[2px] border border-signal/40 bg-signal/12 text-signal text-[7px] font-semibold tracking-[0.02em]"
                  >
                    {shortMode}
                  </span>
                )}
                <span className="text-ink font-semibold zk-num ml-auto">{entry.etaLabel}</span>
              </div>
              <div className="flex w-full h-1.5 rounded-[2px] overflow-hidden bg-fill-2/70">
                <div
                  className="h-full bg-ok"
                  style={{ width: `${Math.round(entry.profile.burnFrac * 100)}%` }}
                  title={`Burn: ${Math.round(entry.profile.burnFrac * 100)}%`}
                />
                <div
                  className="h-full bg-amber-400/80"
                  style={{ width: `${Math.round(entry.profile.coastFrac * 100)}%` }}
                  title={`Coast: ${Math.round(entry.profile.coastFrac * 100)}%`}
                />
                <div
                  className="h-full bg-signal"
                  style={{ width: `${Math.round(entry.profile.brakeFrac * 100)}%` }}
                  title={`Brake: ${Math.round(entry.profile.brakeFrac * 100)}%`}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
