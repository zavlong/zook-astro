/**
 * Zook Astro — Interactive 2D Equirectangular Map City & Spaceport Marker Overlay
 *
 * Positions crisp city & spaceport icons pixel-for-pixel onto `AtlasPlanetCanvas mode="map"`
 * using `left = (lon + 180) / 360` and `top = (90 - lat) / 180`, with collision-avoided
 * name labels for top cities and rich hover tooltips.
 */

import React, { useMemo, useState } from 'react';
import { Anchor, Building2, Crown, Rocket, Shield, Waves } from 'lucide-react';
import {
  formatCityPopulation,
  type ColonyCitySite,
} from '../../../../core/rendering/webgpu/planetGen';

export interface SurfaceMapCityOverlayProps {
  citySites: readonly ColonyCitySite[];
  empireColor?: string;
  onSelectCoords: (coords: { lat: number; lon: number }) => void;
  onLandAtCoords: (coords: { lat: number; lon: number }) => void;
}

function dirToLatLon(dir: readonly [number, number, number]): { lat: number; lon: number } {
  const lat = +(Math.asin(Math.max(-1, Math.min(1, dir[1]))) * (180 / Math.PI)).toFixed(2);
  const lon = +(Math.atan2(dir[0], dir[2]) * (180 / Math.PI)).toFixed(2);
  return { lat, lon };
}

function toPct(lat: number, lon: number): { x: number; y: number } {
  return {
    x: Math.max(0.5, Math.min(99.5, ((lon + 180) / 360) * 100)),
    y: Math.max(1.0, Math.min(99.0, ((90 - lat) / 180) * 100)),
  };
}

interface HoveredTarget {
  kind: 'city' | 'spaceport';
  x: number;
  y: number;
  site: ColonyCitySite;
  rank: number;
  lat: number;
  lon: number;
}

export const SurfaceMapCityOverlay: React.FC<SurfaceMapCityOverlayProps> = ({
  citySites,
  empireColor,
  onSelectCoords,
  onLandAtCoords,
}) => {
  const [hovered, setHovered] = useState<HoveredTarget | null>(null);

  const markers = useMemo(() => {
    const labelBoxes: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
    return citySites.map((site, idx) => {
      const pos = toPct(site.lat, site.lon);
      let showLabel = false;
      if (idx < 10 && site.name) {
        const w = Math.min(18, Math.max(8, site.name.length * 0.65 + 2.2));
        const h = 4.2;
        const x0 = pos.x - w * 0.5;
        const x1 = pos.x + w * 0.5;
        const y0 = pos.y + 1.8;
        const y1 = y0 + h;
        const hits =
          x0 < 0.5 ||
          x1 > 99.5 ||
          y1 > 98.5 ||
          labelBoxes.some((b) => x0 < b.x1 && x1 > b.x0 && y0 < b.y1 && y1 > b.y0);
        if (!hits) {
          showLabel = true;
          labelBoxes.push({ x0, y0, x1, y1 });
        }
      }

      let sp: { lat: number; lon: number; x: number; y: number } | null = null;
      if (site.hasSpaceport && site.spaceportPos) {
        const sll = dirToLatLon(site.spaceportPos);
        const spPct = toPct(sll.lat, sll.lon);
        // Nudge slightly up-right if too close to parent city marker so both remain clickable
        let sx = spPct.x;
        let sy = spPct.y;
        const dx = sx - pos.x;
        const dy = sy - pos.y;
        if (Math.hypot(dx, dy) < 2.2) {
          sx = Math.min(98.5, pos.x + 1.9);
          sy = Math.max(2.0, pos.y - 2.1);
        }
        sp = { lat: sll.lat, lon: sll.lon, x: sx, y: sy };
      }

      return { site, rank: idx, pos, showLabel, sp };
    });
  }, [citySites]);

  if (citySites.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-sm">
      {markers.map(({ site, rank, pos, showLabel, sp }) => {
        const isCapital = rank === 0;
        const ringColor = isCapital ? '#f5b84c' : empireColor || '#e2e8f0';
        const markerSize = isCapital ? 'size-5' : rank < 4 ? 'size-4' : 'size-3.5';
        const iconSize = isCapital ? 'size-2.5' : 'size-2';

        return (
          <React.Fragment key={`${site.lat}_${site.lon}_${rank}`}>
            {/* City marker */}
            <button
              type="button"
              aria-label={`${site.name || `City ${rank + 1}`} (${formatCityPopulation(site.population)})`}
              style={{
                left: `${pos.x}%`,
                top: `${pos.y}%`,
                borderColor: ringColor,
                color: ringColor,
                boxShadow: isCapital ? '0 0 8px rgba(245,184,76,0.55)' : undefined,
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectCoords({ lat: site.lat, lon: site.lon });
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onLandAtCoords({ lat: site.lat, lon: site.lon });
              }}
              onMouseEnter={() =>
                setHovered({ kind: 'city', x: pos.x, y: pos.y, site, rank, lat: site.lat, lon: site.lon })
              }
              onMouseLeave={() => setHovered((prev) => (prev?.site === site && prev.kind === 'city' ? null : prev))}
              className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 rounded-full flex items-center justify-center bg-[#060b16]/90 border transition-transform hover:scale-125 focus:outline-none focus:ring-2 focus:ring-accent cursor-pointer shadow-[0_1px_6px_rgba(0,0,0,0.75)] ${markerSize}`}
            >
              {isCapital ? (
                <Crown className={iconSize} />
              ) : site.isFloating ? (
                <Waves className={iconSize} />
              ) : site.isDomed ? (
                <Shield className={iconSize} />
              ) : (
                <Building2 className={iconSize} />
              )}
            </button>

            {showLabel && (
              <div
                style={{ left: `${pos.x}%`, top: `${pos.y + 1.9}%` }}
                className="pointer-events-none absolute -translate-x-1/2 whitespace-nowrap px-1.5 py-0.5 rounded bg-[#050912]/80 border border-white/10 text-[9px] font-medium text-ink shadow-sm"
              >
                {site.name}
              </div>
            )}

            {/* Spaceport marker */}
            {sp && (
              <button
                type="button"
                aria-label={site.spaceportName || `${site.name || 'City'} Spaceport`}
                style={{ left: `${sp.x}%`, top: `${sp.y}%` }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectCoords({ lat: sp.lat, lon: sp.lon });
                }}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onLandAtCoords({ lat: sp.lat, lon: sp.lon });
                }}
                onMouseEnter={() =>
                  setHovered({ kind: 'spaceport', x: sp.x, y: sp.y, site, rank, lat: sp.lat, lon: sp.lon })
                }
                onMouseLeave={() =>
                  setHovered((prev) => (prev?.site === site && prev.kind === 'spaceport' ? null : prev))
                }
                className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 size-4 rounded-sm flex items-center justify-center bg-[#061826]/90 border border-cyan-400/90 text-cyan-300 shadow-[0_0_6px_rgba(34,211,238,0.45)] transition-transform hover:scale-125 focus:outline-none focus:ring-2 focus:ring-cyan-400 cursor-pointer"
              >
                <Rocket className="size-2.5" />
              </button>
            )}
          </React.Fragment>
        );
      })}

      {/* Rich hover card */}
      {hovered && (
        <div
          style={{
            left: hovered.x > 68 ? undefined : `${Math.min(96, hovered.x + 2.5)}%`,
            right: hovered.x > 68 ? `${Math.min(96, 100 - hovered.x + 2.5)}%` : undefined,
            top: hovered.y > 72 ? undefined : `${Math.max(2, hovered.y - 2)}%`,
            bottom: hovered.y > 72 ? `${Math.max(2, 100 - hovered.y + 2)}%` : undefined,
          }}
          className="pointer-events-none absolute z-30 zk-overlay-panel px-2.5 py-2 text-[10px] min-w-[165px] max-w-[230px] shadow-lg"
        >
          <div className="flex items-center gap-1.5 font-semibold text-ink">
            {hovered.kind === 'spaceport' ? (
              <Rocket className="size-3 text-cyan-300 shrink-0" />
            ) : hovered.rank === 0 ? (
              <Crown className="size-3 text-accent shrink-0" />
            ) : (
              <Building2 className="size-3 text-ink-2 shrink-0" />
            )}
            <span className="truncate">
              {hovered.kind === 'spaceport'
                ? hovered.site.spaceportName || `${hovered.site.name || 'City'} Spaceport`
                : hovered.site.name || `City #${hovered.rank + 1}`}
            </span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-ink-2">
            {hovered.kind === 'city' ? (
              <>
                <span className="font-mono text-ink zk-num">
                  Pop {formatCityPopulation(hovered.site.population)}
                </span>
                <span>
                  {hovered.rank === 0
                    ? 'Capital'
                    : hovered.site.isFloating
                      ? 'Floating'
                      : hovered.site.isDomed
                        ? 'Domed'
                        : 'City'}
                </span>
              </>
            ) : (
              <span className="text-cyan-300">Orbital Spaceport</span>
            )}
            {hovered.kind === 'city' && hovered.site.hasOceanPort && (
              <span className="inline-flex items-center gap-0.5 text-teal-300">
                <Anchor className="size-2.5" /> Port
              </span>
            )}
            {hovered.kind === 'city' && hovered.site.hasSpaceport && (
              <span className="inline-flex items-center gap-0.5 text-cyan-300">
                <Rocket className="size-2.5" /> Starport
              </span>
            )}
          </div>
          <div className="mt-0.5 font-mono text-[9px] text-ink-3 zk-num">
            {hovered.lat.toFixed(1)}°, {hovered.lon.toFixed(1)}° · Click inspect · Dbl-click land
          </div>
        </div>
      )}
    </div>
  );
};
