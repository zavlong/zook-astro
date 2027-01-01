/**
 * Zook Astro — Planetary Surface Site Telemetry Footer UI
 *
 * Pure UI layer: zero Three.js, zero R3F, zero generation logic.
 */

import React from 'react';
import type { SurfacePointTelemetry } from '../data/surfaceModelData';

const CENTIDEG_PER_DEG = 100;

function degToCentideg(deg: number): number {
  return Math.round(deg * CENTIDEG_PER_DEG);
}

function formatCentideg(cd: number): string {
  const rounded = Math.round(cd);
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}°`;
}

export interface SurfaceTelemetryFooterProps {
  currentTelemetry: SurfacePointTelemetry;
  showTileGrid: boolean;
  isNoSurface: boolean;
  isMoltenWorld: boolean;
  cloudPct: number;
}

export const SurfaceTelemetryFooter: React.FC<SurfaceTelemetryFooterProps> = ({
  currentTelemetry,
  showTileGrid,
  isNoSurface,
  isMoltenWorld,
  cloudPct,
}) => (
  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5 bg-[#151d2c] p-3 rounded-xl border border-slate-800">
    <div>
      <span className="text-sky-400 font-bold block text-[10px]">LAT / LONG</span>
      <b className="text-sky-200 font-mono text-sm">
        {currentTelemetry.lat >= 0
          ? `${formatCentideg(degToCentideg(currentTelemetry.lat))}N`
          : `${formatCentideg(degToCentideg(Math.abs(currentTelemetry.lat)))}S`}
        ,{' '}
        {currentTelemetry.lon >= 0
          ? `${formatCentideg(degToCentideg(currentTelemetry.lon))}E`
          : `${formatCentideg(degToCentideg(Math.abs(currentTelemetry.lon)))}W`}
      </b>
    </div>

    <div>
      <span className="text-emerald-400 font-bold block text-[10px]">
        {showTileGrid ? 'BIOME (HEX TILE)' : 'BIOME (PIXEL)'}
      </span>
      <div className="flex items-center gap-1.5 mt-0.5">
        <span
          className="w-2.5 h-2.5 rounded-sm shrink-0 border border-white/20"
          style={{ backgroundColor: currentTelemetry.biomeColor }}
        />
        <b className="text-emerald-200 text-xs leading-tight truncate" title={currentTelemetry.biome}>
          {currentTelemetry.biome}
        </b>
      </div>
    </div>

    <div>
      <span className="text-slate-400 block text-[10px]">AVERAGE ELEVATION</span>
      <b
        className={
          isNoSurface
            ? 'text-slate-400'
            : currentTelemetry.isOcean
            ? isMoltenWorld
              ? 'text-amber-400'
              : 'text-sky-300'
            : 'text-amber-200'
        }
      >
        {isNoSurface
          ? 'No Solid Surface'
          : currentTelemetry.elevationMeters > 0
          ? `+${currentTelemetry.elevationMeters.toLocaleString()} m`
          : `${currentTelemetry.elevationMeters.toLocaleString()} m`}
      </b>
      <span className="text-[9px] text-slate-400 block">
        {isNoSurface
          ? '100% Cloud Envelope'
          : currentTelemetry.isOcean
          ? isMoltenWorld
            ? 'Magma Depth'
            : 'Abyssal Depth'
          : `${currentTelemetry.elevationKm} km alt`}
      </span>
    </div>

    <div>
      <span className="text-slate-400 block text-[10px]">TEMPERATURE</span>
      <b className={currentTelemetry.temperatureC > 0 ? 'text-amber-300' : 'text-cyan-300'}>
        {currentTelemetry.temperatureK} K ({currentTelemetry.temperatureC}°C)
      </b>
    </div>

    <div>
      <span className="text-slate-400 block text-[10px]">PRESSURE</span>
      <b className="text-white">
        {isNoSurface
          ? 'Opaque Deck'
          : currentTelemetry.pressureBar > 0
          ? `${currentTelemetry.pressureBar} bar`
          : '0 bar (Vacuum)'}
      </b>
    </div>

    <div>
      <span className="text-slate-400 block text-[10px]">CLOUD COVERAGE</span>
      <b className="text-sky-200">
        {isNoSurface ? '100%' : currentTelemetry.pressureBar > 0 ? `${cloudPct}%` : '0%'}
      </b>
    </div>

    <div>
      <span className="text-slate-400 block text-[10px]">LOCAL WIND</span>
      <b className={currentTelemetry.windBeaufort === 'Vacuum' ? 'text-slate-400' : 'text-emerald-200'}>
        {currentTelemetry.windBeaufort === 'Vacuum'
          ? '0 km/h'
          : currentTelemetry.windSpeedKmh !== undefined
            ? `${Math.round(currentTelemetry.windSpeedKmh)} km/h${currentTelemetry.windCompass && currentTelemetry.windCompass !== '—' ? ` ${currentTelemetry.windCompass}` : ''}`
            : '—'}
      </b>
      <span className="text-[9px] text-slate-400 block">
        {currentTelemetry.windBeaufort ?? 'Climate Sim'}
      </span>
    </div>
  </div>
);
