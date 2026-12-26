/**
 * Zook Astro — Colony Cities Roster List for `SurfaceDossierDrawer`
 *
 * Displays all resolved cities sorted by population with deterministic names,
 * populations, district icons (Capital, Domed, Floating, Ocean Port, Spaceport),
 * click-to-inspect selection, and direct jump/land buttons to any city or spaceport.
 */

import React, { useMemo } from 'react';
import { Anchor, Building2, Crosshair, Crown, Rocket, Shield, Waves } from 'lucide-react';
import {
  formatCityPopulation,
  type ColonyCitySite,
} from '../../../../core/rendering/webgpu/planetGen';
import { Badge } from '../../../ui';

export interface SurfaceCityRosterProps {
  citySites: readonly ColonyCitySite[];
  selectedCoords?: { lat: number; lon: number };
  empireColor?: string;
  onSelectCityCoords?: (coords: { lat: number; lon: number }) => void;
  onLandAtCoords?: (coords: { lat: number; lon: number }) => void;
}

function dirToLatLon(dir: readonly [number, number, number]): { lat: number; lon: number } {
  return {
    lat: +(Math.asin(Math.max(-1, Math.min(1, dir[1]))) * (180 / Math.PI)).toFixed(2),
    lon: +(Math.atan2(dir[0], dir[2]) * (180 / Math.PI)).toFixed(2),
  };
}

export const SurfaceCityRoster: React.FC<SurfaceCityRosterProps> = ({
  citySites,
  selectedCoords,
  empireColor,
  onSelectCityCoords,
  onLandAtCoords,
}) => {
  const { sorted, totalUrbanPop, spaceportCount } = useMemo(() => {
    const withIdx = citySites.map((site, idx) => ({ site, rank: idx }));
    withIdx.sort((a, b) => (b.site.population ?? 0) - (a.site.population ?? 0) || a.rank - b.rank);
    let popSum = 0;
    let spSum = 0;
    for (const s of citySites) {
      popSum += s.population ?? 0;
      if (s.hasSpaceport) spSum++;
    }
    return { sorted: withIdx, totalUrbanPop: popSum, spaceportCount: spSum };
  }, [citySites]);

  if (sorted.length === 0) return null;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="zk-label">Cities ({sorted.length})</span>
        <div className="flex items-center gap-1">
          {totalUrbanPop > 0 && (
            <Badge tone="neutral" variant="soft">
              {formatCityPopulation(totalUrbanPop)} urban
            </Badge>
          )}
          {spaceportCount > 0 && (
            <Badge tone="signal" variant="soft">
              <Rocket className="size-2.5 mr-0.5 inline" />
              {spaceportCount}
            </Badge>
          )}
        </div>
      </div>

      <div className="max-h-[260px] overflow-y-auto pr-0.5 flex flex-col gap-1">
        {sorted.map(({ site, rank }) => {
          const isCapital = rank === 0;
          const isSelected = Boolean(
            selectedCoords &&
              Math.abs(selectedCoords.lat - site.lat) < 0.15 &&
              Math.abs(selectedCoords.lon - site.lon) < 0.15
          );
          const spCoords =
            site.hasSpaceport && site.spaceportPos ? dirToLatLon(site.spaceportPos) : null;

          return (
            <div
              key={`${site.lat}_${site.lon}_${rank}`}
              role="button"
              tabIndex={0}
              onClick={() => onSelectCityCoords?.({ lat: site.lat, lon: site.lon })}
              onDoubleClick={() => onLandAtCoords?.({ lat: site.lat, lon: site.lon })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectCityCoords?.({ lat: site.lat, lon: site.lon });
                }
              }}
              className={`group flex items-center justify-between gap-2 px-2 py-1.5 rounded-sm border text-left transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-accent/15 border-accent/60'
                  : 'bg-fill-1 border-line hover:bg-fill-2 hover:border-line-strong'
              }`}
            >
              <div className="min-w-0 flex items-center gap-2">
                <span
                  className="size-5 rounded-full shrink-0 flex items-center justify-center bg-[#060b16] border"
                  style={{
                    borderColor: isCapital ? '#f5b84c' : empireColor || 'rgba(148,163,184,0.5)',
                    color: isCapital ? '#f5b84c' : empireColor || '#cbd5e1',
                  }}
                >
                  {isCapital ? (
                    <Crown className="size-2.5" />
                  ) : site.isFloating ? (
                    <Waves className="size-2.5" />
                  ) : site.isDomed ? (
                    <Shield className="size-2.5" />
                  ) : (
                    <Building2 className="size-2.5" />
                  )}
                </span>

                <div className="min-w-0">
                  <div className="flex items-center gap-1 min-w-0">
                    <span className="text-[11px] font-medium text-ink truncate">
                      {site.name || `City #${rank + 1}`}
                    </span>
                    {site.isDomed && (
                      <span className="text-[9px] px-1 rounded bg-sky-500/15 text-sky-300 shrink-0">
                        Domed
                      </span>
                    )}
                    {site.isFloating && (
                      <span className="text-[9px] px-1 rounded bg-cyan-500/15 text-cyan-300 shrink-0">
                        Float
                      </span>
                    )}
                    {site.hasOceanPort && (
                      <Anchor
                        className="size-2.5 text-teal-300 shrink-0"
                        aria-label="Ocean Port"
                      />
                    )}
                  </div>
                  <div className="font-mono text-[9px] text-ink-3 zk-num">
                    {site.lat.toFixed(1)}°, {site.lon.toFixed(1)}°
                    {site.hasSpaceport && site.spaceportName ? ` · ${site.spaceportName}` : ''}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <span className="font-mono text-[10px] text-ink zk-num mr-0.5">
                  {formatCityPopulation(site.population)}
                </span>
                {onLandAtCoords && (
                  <button
                    type="button"
                    title={`Land in ${site.name || 'city'}`}
                    aria-label={`Land in ${site.name || 'city'}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onLandAtCoords({ lat: site.lat, lon: site.lon });
                    }}
                    className="size-5 rounded flex items-center justify-center text-ink-3 hover:text-ink hover:bg-fill-3 transition-colors"
                  >
                    <Crosshair className="size-3" />
                  </button>
                )}
                {spCoords && onLandAtCoords && (
                  <button
                    type="button"
                    title={`Jump to ${site.spaceportName || 'spaceport'}`}
                    aria-label={`Jump to ${site.spaceportName || 'spaceport'}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onLandAtCoords(spCoords);
                    }}
                    className="size-5 rounded flex items-center justify-center text-cyan-300/80 hover:text-cyan-200 hover:bg-cyan-500/20 transition-colors"
                  >
                    <Rocket className="size-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
