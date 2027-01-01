/**
 * Zook Astro: Early Space Age — SimCity Existing Building Customization Panel
 *
 * Modular editor rendered inside the clicked Building Inspector Card when Build Mode
 * is active. Allows renaming, resizing (Domes, Civic Cores & area zones), changing
 * Sub-Variant, Density Cap, Architectural Theme, and Output Specialization live.
 */

import { useEffect, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import {
  DEFAULT_CRATER_DOME_ROOF_M,
  DEFAULT_DOME_HEIGHT_M,
  DOME_COLOR_PRESETS,
  MAX_DOME_HEIGHT_M,
  MIN_DOME_HEIGHT_M,
} from '../sim/domeMechanics';
import {
  computePinAreaKm2,
  isAreaMeasuredPinKind,
  type SurfacePinCustomizationPatch,
} from '../sim/simCityEngine';
import { SURFACE_PIN_CATALOG } from '../sim/surfacePins';
import type { SurfacePin, SurfacePinSpecialization } from '../sim/types';
import { ARCH_THEMES, DENSITY_CAPS } from './SimCityCustomizePopover';

export interface SimCityBuildingEditPanelProps {
  pin: SurfacePin;
  resolvedRadiusM: number;
  openAirFarmLocked: boolean;
  empireColorHex?: string;
  onUpdate: (patch: SurfacePinCustomizationPatch) => void;
}

const ARCH_KINDS = new Set([
  'downtown_seed',
  'dome_core',
  'residential_brush',
  'industrial_brush',
  'planetary_capital',
]);

const UNI_SPECS: ReadonlyArray<[SurfacePinSpecialization, string]> = [
  ['balanced', 'Balanced'],
  ['physics', 'Physics'],
  ['materials', 'Materials'],
  ['engineering', 'Engineering'],
  ['mathematics', 'Math'],
  ['biology', 'Biology'],
];

const FOUNDRY_SPECS: ReadonlyArray<[SurfacePinSpecialization, string]> = [
  ['balanced', 'Balanced'],
  ['metals', 'Metals'],
  ['silicates', 'Silicates'],
];

const PORT_SPECS: ReadonlyArray<[SurfacePinSpecialization, string]> = [
  ['balanced', 'Balanced'],
  ['fuel', 'Fuel'],
  ['throughput', 'Throughput'],
];

const AGRI_SPECS: ReadonlyArray<[SurfacePinSpecialization, string]> = [
  ['balanced', 'Balanced'],
  ['food', 'Food'],
  ['oxygen', 'Oxygen'],
];

const OXYGEN_SPECS: ReadonlyArray<[SurfacePinSpecialization, string]> = [
  ['balanced', 'Balanced'],
  ['oxygen', 'Oxygen (+35%)'],
  ['fuel', 'Fuel (+Gas/H₂O)'],
];

export function SimCityBuildingEditPanel({
  pin,
  resolvedRadiusM,
  openAirFarmLocked,
  empireColorHex,
  onUpdate,
}: SimCityBuildingEditPanelProps) {
  const defaultLabel = pin.label ?? SURFACE_PIN_CATALOG[pin.kind].label;
  const [nameDraft, setNameDraft] = useState(defaultLabel);

  useEffect(() => {
    setNameDraft(pin.label ?? SURFACE_PIN_CATALOG[pin.kind].label);
  }, [pin.id, pin.label, pin.kind]);

  const commitName = () => {
    const trimmed = nameDraft.trim();
    const fallback = SURFACE_PIN_CATALOG[pin.kind].label;
    const nextLabel = trimmed.length > 0 ? trimmed : fallback;
    setNameDraft(nextLabel);
    if (nextLabel !== (pin.label ?? fallback)) {
      onUpdate({ label: nextLabel });
    }
  };

  const isAreaZone = isAreaMeasuredPinKind(pin.kind);
  const isDome = pin.kind === 'dome_core';
  const isCivic = pin.kind === 'downtown_seed';
  const isAgri = pin.kind === 'agriculture_brush';
  const supportsSize = isDome || isCivic || isAreaZone;
  const supportsArch = ARCH_KINDS.has(pin.kind);

  const minM = isDome ? 180 : isCivic ? 160 : 250;
  const maxM = isDome ? 1300 : isCivic ? 1100 : 2500;
  const stepM = isDome || isCivic ? 20 : 50;
  const currentRadiusM = Math.round(
    Math.max(minM, Math.min(maxM, pin.radiusRad * Math.max(1000, resolvedRadiusM)))
  );
  const currentAreaKm2 = computePinAreaKm2(currentRadiusM / Math.max(1000, resolvedRadiusM), resolvedRadiusM);

  const specOptions =
    pin.kind === 'university'
      ? UNI_SPECS
      : pin.kind === 'alloy_foundry' || pin.kind === 'industrial_brush' || pin.kind === 'floating_factory'
        ? FOUNDRY_SPECS
        : pin.kind === 'spaceport'
          ? PORT_SPECS
          : pin.kind === 'agriculture_brush' || pin.kind === 'floating_farm'
            ? AGRI_SPECS
            : pin.kind === 'oxygen_plant'
              ? OXYGEN_SPECS
              : null;

  const chip = (active: boolean, disabled = false) =>
    cx(
      'h-5 px-1.5 rounded-xs border font-mono text-[8.5px] transition-colors shrink-0',
      disabled
        ? 'border-line/50 text-ink-3/45 opacity-55 cursor-not-allowed'
        : active
          ? 'border-accent/70 bg-accent/20 text-accent cursor-pointer'
          : 'border-line bg-fill-1 text-ink-2 hover:bg-fill-2 hover:text-ink cursor-pointer'
    );

  const labelCls = 'font-mono text-[7.5px] uppercase tracking-wider text-ink-3';

  return (
    <div
      data-building-edit-panel
      className="rounded-xs border border-signal/35 bg-signal/5 p-2 flex flex-col gap-1.5"
    >
      <div className="flex items-center gap-1 text-[8px] font-semibold uppercase tracking-wider text-signal">
        <SlidersHorizontal className="size-2.5 shrink-0" />
        <span>Customize Building</span>
      </div>

      {/* Building Name */}
      <label className="flex flex-col gap-0.5">
        <span className={labelCls}>Name</span>
        <input
          type="text"
          value={nameDraft}
          aria-label="Building name"
          onChange={(e) => setNameDraft(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitName();
              (e.target as HTMLInputElement).blur();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setNameDraft(defaultLabel);
              (e.target as HTMLInputElement).blur();
            }
          }}
          className="h-6 px-1.5 rounded-xs border border-line bg-fill-1 text-ink font-mono text-[9.5px] focus:outline-none focus:border-accent/70"
        />
      </label>

      {/* Size / Radius Slider (for Crater Domes, horizontal rim radius is auto-locked & slider controls Roof Height `h`) */}
      {supportsSize && !(isDome && pin.subVariant === 'crater_dome') && (
        <label className="flex flex-col gap-0.5">
          <div className="flex items-center justify-between">
            <span className={labelCls}>{isDome ? 'Dome Radius' : isCivic ? 'Core Radius' : 'Zone Radius'}</span>
            <span className="font-mono text-[8.5px] text-signal zk-num">
              {currentRadiusM}m · {currentAreaKm2.toFixed(1)} km²
            </span>
          </div>
          <input
            type="range"
            min={minM}
            max={maxM}
            step={stepM}
            value={currentRadiusM}
            aria-label="Building radius"
            onChange={(e) => {
              const meters = Number(e.target.value);
              onUpdate({
                radiusRad: meters / Math.max(1000, resolvedRadiusM),
                resolvedRadiusM,
              });
            }}
            className="w-full h-1 accent-sky-400 cursor-pointer"
          />
        </label>
      )}

      {/* Sub-Variant & Dome Geometry / Color Customization */}
      {isDome && (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-col gap-0.5">
            <span className={labelCls}>Dome Variant</span>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => onUpdate({ subVariant: 'surface_dome' })}
                className={chip(pin.subVariant !== 'crater_dome')}
              >
                Surface Dome
              </button>
              <button
                type="button"
                onClick={() => onUpdate({ subVariant: 'crater_dome' })}
                className={chip(pin.subVariant === 'crater_dome')}
              >
                Crater Dome
              </button>
            </div>
          </div>
          <label className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between">
              <span className={labelCls}>
                {pin.subVariant === 'crater_dome' ? 'Roof Height (h)' : 'Dome Height (h)'}
              </span>
              <span className="font-mono text-[8.5px] text-signal zk-num">
                {Math.round(
                  pin.domeHeightM ??
                    (pin.subVariant === 'crater_dome'
                      ? DEFAULT_CRATER_DOME_ROOF_M
                      : Math.max(DEFAULT_DOME_HEIGHT_M * 0.7, currentRadiusM * 0.38))
                )}m
                {pin.subVariant === 'crater_dome' && ` · Rim ${currentRadiusM}m`}
              </span>
            </div>
            <input
              type="range"
              min={MIN_DOME_HEIGHT_M}
              max={MAX_DOME_HEIGHT_M}
              step={5}
              value={Math.round(
                pin.domeHeightM ??
                  (pin.subVariant === 'crater_dome'
                    ? DEFAULT_CRATER_DOME_ROOF_M
                    : Math.max(DEFAULT_DOME_HEIGHT_M * 0.7, currentRadiusM * 0.38))
              )}
              aria-label="Dome height"
              onChange={(e) => onUpdate({ domeHeightM: Number(e.target.value) })}
              className="w-full h-1 accent-sky-400 cursor-pointer"
            />
          </label>
          <div className="flex flex-col gap-0.5">
            <span className={labelCls}>Glass / Strut Color</span>
            <div className="flex items-center gap-1 flex-wrap">
              {DOME_COLOR_PRESETS.map((p) => (
                <button
                  key={p.hex}
                  type="button"
                  title={p.label}
                  onClick={() => onUpdate({ domeColorHex: p.hex })}
                  style={{ backgroundColor: p.hex }}
                  className={cx(
                    'size-4.5 rounded-full border cursor-pointer transition-transform',
                    (pin.domeColorHex ?? '#38bdf8').toLowerCase() === p.hex.toLowerCase()
                      ? 'border-white scale-110 ring-1 ring-white/80'
                      : 'border-white/25 hover:scale-110'
                  )}
                />
              ))}
              {empireColorHex && (
                <button
                  type="button"
                  onClick={() => onUpdate({ domeColorHex: empireColorHex })}
                  className={chip((pin.domeColorHex ?? '').toLowerCase() === empireColorHex.toLowerCase())}
                >
                  Empire
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {isAgri && (
        <div className="flex flex-col gap-0.5">
          <span className={labelCls}>Cultivation Variant</span>
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              disabled={openAirFarmLocked}
              title={openAirFarmLocked ? 'Locked on unbreathable/frozen climate' : undefined}
              onClick={() => onUpdate({ subVariant: 'open_air' })}
              className={chip(pin.subVariant !== 'hydroponic' && !openAirFarmLocked, openAirFarmLocked)}
            >
              Open-Air
            </button>
            <button
              type="button"
              onClick={() => onUpdate({ subVariant: 'hydroponic' })}
              className={chip(pin.subVariant === 'hydroponic')}
            >
              Hydroponic
            </button>
          </div>
        </div>
      )}

      {/* Density Cap & Architectural Theme */}
      {supportsArch && (
        <>
          <div className="flex flex-col gap-0.5">
            <span className={labelCls}>Density Cap</span>
            <div className="flex flex-wrap gap-1">
              {DENSITY_CAPS.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => onUpdate({ densityCap: d.id })}
                  className={chip(pin.densityCap === d.id)}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className={labelCls}>Architectural Theme</span>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => onUpdate({ archTheme: null })}
                className={chip(pin.archTheme == null)}
              >
                Auto
              </button>
              {ARCH_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onUpdate({ archTheme: t.id })}
                  className={chip(pin.archTheme === t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Output Specialization */}
      {specOptions && (
        <div className="flex flex-col gap-0.5">
          <span className={labelCls}>Output Specialization</span>
          <div className="flex flex-wrap gap-1">
            {specOptions.map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onUpdate({ specialization: id })}
                className={chip((pin.specialization ?? 'balanced') === id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
