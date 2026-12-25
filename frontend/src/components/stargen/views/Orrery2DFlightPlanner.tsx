/**
 * Right-hand collapsible GlassDrawer for Orbital Mechanics, Hill Spheres,
 * Lagrange Points (L1–L5), and Hohmann Transfer Planning.
 */

import React from 'react';
import { Crosshair } from 'lucide-react';
import type {
  RealisticPlanetBody,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import { getPlanetVisualColor } from '../../../core/data/starSystemHelpers';
import { Button, GlassDrawer, TelemetryStat } from '../../ui';
import type { SelectedMapEntity } from '../types';

export const Orrery2DFlightPlanner: React.FC<{
  res: RealisticStarSystemResult;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  navZoneIdx: number;
  setNavZoneIdx: React.Dispatch<React.SetStateAction<number>>;
  navOriginIdx: number;
  setNavOriginIdx: React.Dispatch<React.SetStateAction<number>>;
  navDestIdx: number;
  setNavDestIdx: React.Dispatch<React.SetStateAction<number>>;
  handleZoomToEntity: (entity: SelectedMapEntity) => void;
}> = ({
  res,
  open,
  onOpenChange,
  navZoneIdx,
  setNavZoneIdx,
  navOriginIdx,
  setNavOriginIdx,
  navDestIdx,
  setNavDestIdx,
  handleZoomToEntity,
}) => {
  const validZones = res.zones
    .map((z, zIdx) => ({
      z,
      zIdx,
      planets: z.bodies
        .map((b, bIdx) => ({ b, bIdx }))
        .filter(
          (item): item is { b: RealisticPlanetBody; bIdx: number } => item.b.kind === 'planet'
        ),
    }))
    .filter((zItem) => zItem.planets.length > 0);

  if (validZones.length === 0) return null;

  const currentZoneEntry = validZones.find((vz) => vz.zIdx === navZoneIdx) || validZones[0];
  const activeZIdx = currentZoneEntry.zIdx;
  const activeZone = currentZoneEntry.z;
  const zonePlanets = currentZoneEntry.planets;

  const originEntry = zonePlanets.find((p) => p.bIdx === navOriginIdx) || zonePlanets[0];
  const originPlanet = originEntry.b;
  const originIdx = originEntry.bIdx;

  const otherPlanets = zonePlanets.filter((p) => p.bIdx !== originIdx);
  const destEntry = otherPlanets.find((p) => p.bIdx === navDestIdx) || otherPlanets[0] || null;

  const muStar = Math.max(0.08, activeZone.mass || 1.0);
  const vOrbKmS = 29.7847 * Math.sqrt(muStar / Math.max(0.005, originPlanet.a));
  const vEscKmS =
    11.186 *
    Math.sqrt(
      Math.max(1e-5, originPlanet.massEarth) / Math.max(0.005, originPlanet.radiusEarth)
    );
  const hillAU =
    originPlanet.a *
    (1 - originPlanet.e) *
    Math.cbrt((originPlanet.massEarth * 3.003e-6) / (3 * muStar));
  const hillMillionKm = hillAU * 149.598;

  const transferStats = destEntry
    ? (() => {
        const r1 = originPlanet.a;
        const r2 = destEntry.b.a;
        const aTrans = 0.5 * (r1 + r2);
        const v1 = 29.7847 * Math.sqrt(muStar / r1);
        const v2 = 29.7847 * Math.sqrt(muStar / r2);
        const dv1 = v1 * Math.abs(Math.sqrt((2 * r2) / (r1 + r2)) - 1);
        const dv2 = v2 * Math.abs(1 - Math.sqrt((2 * r1) / (r1 + r2)));
        const transitYrs = 0.5 * Math.sqrt(Math.pow(aTrans, 3) / muStar);
        const phaseAngleDeg = 180 * (1 - Math.pow(aTrans / r2, 1.5));
        return {
          dv1,
          dv2,
          totalDv: dv1 + dv2,
          transitYrs,
          transitDays: transitYrs * 365.25,
          phaseAngleDeg: ((phaseAngleDeg % 360) + 540) % 360 - 180,
        };
      })()
    : null;

  return (
    <GlassDrawer
      side="right"
      open={open}
      onOpenChange={onOpenChange}
      showHandle={false}
      dismissIcon="close"
      eyebrow="Stage 03 · Astrodynamics"
      title="Orbital Mechanics"
      offsetBottom="calc(var(--zk-hud-inset) + var(--zk-toolbar-h) + 8px)"
    >
      <div className="space-y-4 text-[12px] select-none" onWheel={(e) => e.stopPropagation()}>
        {validZones.length > 1 && (
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-line">
            <span className="zk-label">Zone</span>
            <div className="flex flex-wrap gap-1 justify-end">
              {validZones.map((vz) => (
                <Button
                  key={vz.zIdx}
                  size="xs"
                  variant={vz.zIdx === activeZIdx ? 'accent' : 'secondary'}
                  onClick={() => {
                    setNavZoneIdx(vz.zIdx);
                    const firstP = vz.planets[0]?.bIdx ?? 0;
                    const secondP = vz.planets[1]?.bIdx ?? firstP;
                    setNavOriginIdx(firstP);
                    setNavDestIdx(secondP);
                  }}
                >
                  {vz.z.title.replace(/\s*\([^)]*\)/g, '')}
                </Button>
              ))}
            </div>
          </div>
        )}

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="zk-label">Origin Body</span>
            <Button
              variant="ghost"
              size="xs"
              onClick={() =>
                handleZoomToEntity({ kind: 'planet', zoneIdx: activeZIdx, bodyIdx: originIdx })
              }
              icon={<Crosshair className="size-3 text-signal" />}
            >
              Center #{originIdx + 1}
            </Button>
          </div>
          <div className="flex flex-wrap gap-1">
            {zonePlanets.map((p) => (
              <Button
                key={p.bIdx}
                size="xs"
                variant={p.bIdx === originIdx ? 'primary' : 'secondary'}
                onClick={() => {
                  setNavOriginIdx(p.bIdx);
                  if (navDestIdx === p.bIdx) {
                    const alt = zonePlanets.find((x) => x.bIdx !== p.bIdx);
                    if (alt) setNavDestIdx(alt.bIdx);
                  }
                }}
              >
                <span
                  className="size-1.5 rounded-full"
                  style={{ backgroundColor: getPlanetVisualColor(p.b) }}
                />
                <span className="zk-num">
                  #{p.bIdx + 1} ({p.b.a.toFixed(2)} AU)
                </span>
              </Button>
            ))}
          </div>
        </section>

        <div className="grid grid-cols-2 gap-3 p-3 rounded-sm bg-surface-2 border border-line">
          <TelemetryStat label="Orbital Speed" value={vOrbKmS.toFixed(1)} unit="km/s" />
          <TelemetryStat label="Escape Vel" tone="accent" value={vEscKmS.toFixed(1)} unit="km/s" />
          <TelemetryStat
            label="Hill Sphere"
            value={
              hillMillionKm >= 1
                ? `${hillMillionKm.toFixed(2)}M`
                : `${Math.round(hillMillionKm * 1000).toLocaleString()}k`
            }
            unit="km"
            hint={`${hillAU.toFixed(4)} AU`}
          />
          <TelemetryStat
            label="Max Slingshot"
            tone="ok"
            value={`+${vEscKmS.toFixed(1)}`}
            unit="km/s"
          />
        </div>

        {otherPlanets.length > 0 && destEntry && transferStats && (
          <section className="space-y-2.5 pt-3 border-t border-line">
            <span className="zk-label block">Transfer Destination</span>
            <div className="flex flex-wrap gap-1">
              {otherPlanets.map((p) => (
                <Button
                  key={p.bIdx}
                  size="xs"
                  variant={p.bIdx === destEntry.bIdx ? 'accent' : 'secondary'}
                  onClick={() => setNavDestIdx(p.bIdx)}
                >
                  <span
                    className="size-1.5 rounded-full"
                    style={{ backgroundColor: getPlanetVisualColor(p.b) }}
                  />
                  <span className="zk-num">
                    #{p.bIdx + 1} ({p.b.a.toFixed(2)} AU)
                  </span>
                </Button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3 p-3 rounded-sm bg-surface-2 border border-line">
              <TelemetryStat
                label="Departure dV"
                tone="accent"
                value={transferStats.dv1.toFixed(2)}
                unit="km/s"
              />
              <TelemetryStat
                label="Arrival dV"
                tone="accent"
                value={transferStats.dv2.toFixed(2)}
                unit="km/s"
              />
              <TelemetryStat
                label="Total dV"
                value={transferStats.totalDv.toFixed(2)}
                unit="km/s"
              />
              <TelemetryStat
                label="Transit Time"
                tone="accent"
                value={
                  transferStats.transitYrs >= 1
                    ? `${transferStats.transitYrs.toFixed(2)} yrs`
                    : `${Math.round(transferStats.transitDays)} d`
                }
                hint={`Phase ${transferStats.phaseAngleDeg >= 0 ? '+' : ''}${transferStats.phaseAngleDeg.toFixed(0)}°`}
              />
            </div>
          </section>
        )}

        <div className="flex items-center justify-between text-[11px] text-ink-3 pt-2 border-t border-line zk-num">
          <span className="text-signal">&#9671; L1–L3</span>
          <span className="text-ok">&#9651; L4/L5 Trojans</span>
          <span className="text-accent">--- Transfer</span>
        </div>
      </div>
    </GlassDrawer>
  );
};
