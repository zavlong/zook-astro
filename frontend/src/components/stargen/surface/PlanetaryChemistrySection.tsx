import React from 'react';
import { Layers, FlaskConical, Flame, Mountain, Activity } from 'lucide-react';
import type { RealisticPlanetBody } from '../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../types/astrophysics';
import { surfaceApi, type SurfaceTelemetrySummary } from '../../../core/api/surfaceApi';
import type { PlanetarySurfaceModel } from './surfaceGenMath';
import type {
  BulkElementItem,
  GeoActivityLevel,
  InteriorLayerRow,
  PlanetaryChemistryProfile,
  SurfaceChemicalRow,
} from './data/planetaryChemistryTypes';
import { derivePlanetaryChemistryProfile } from './data/planetaryChemistryGen';
import { Badge, TelemetryStat } from '../../ui';

export type {
  GeoActivityLevel,
  SurfaceChemicalRow,
  InteriorLayerRow,
  BulkElementItem,
  PlanetaryChemistryProfile,
};
export { derivePlanetaryChemistryProfile };

function getActivityTone(level: GeoActivityLevel): 'neutral' | 'signal' | 'accent' | 'warn' | 'danger' {
  switch (level) {
    case 'Extreme':
      return 'danger';
    case 'High':
      return 'warn';
    case 'Moderate':
      return 'accent';
    case 'Low':
      return 'signal';
    default:
      return 'neutral';
  }
}

interface PlanetaryChemistrySectionProps {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  surfaceModel?: PlanetarySurfaceModel | SurfaceTelemetrySummary | null;
  compact?: boolean;
}

export const PlanetaryChemistrySection: React.FC<PlanetaryChemistrySectionProps> = ({
  planet,
  moon,
  surfaceModel,
  compact = false,
}) => {
  const [remoteModel, setRemoteModel] = React.useState<SurfaceTelemetrySummary | null>(null);

  React.useEffect(() => {
    if (surfaceModel) {
      setRemoteModel(null);
      return;
    }
    let cancelled = false;
    surfaceApi
      .fetchSurfaceModelCached({ planet, moon })
      .then((res) => {
        if (!cancelled) setRemoteModel(res.telemetry);
      })
      .catch(() => {
        if (!cancelled) setRemoteModel(null);
      });
    return () => {
      cancelled = true;
    };
  }, [planet, moon, surfaceModel]);

  const activeModel = surfaceModel || remoteModel;

  const profile = React.useMemo(
    () => derivePlanetaryChemistryProfile(planet, moon, activeModel),
    [planet, moon, activeModel]
  );

  return (
    <div
      className={
        compact
          ? 'flex flex-col gap-3 text-xs text-ink'
          : 'bg-surface-1 p-3.5 rounded-md border border-line flex flex-col gap-3 text-xs text-ink'
      }
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <span className="zk-label flex items-center gap-1.5 text-ink-2">
          <FlaskConical className="size-3.5 text-accent" />
          Geochemistry &amp; Interior
        </span>

        <div className="flex items-center gap-3">
          <TelemetryStat size="sm" label="Core Mass" value={profile.coreMassPct} unit="%" />
          <TelemetryStat
            size="sm"
            label="Core Temp"
            value={profile.coreTempK.toLocaleString()}
            unit="K"
            tone="accent"
          />
        </div>
      </div>

      {/* Volcanism & Tectonic Activity */}
      <div className={compact ? 'grid grid-cols-1 gap-2' : 'grid grid-cols-1 sm:grid-cols-2 gap-2.5'}>
        <div className="bg-surface-2 p-2.5 rounded-sm border border-line flex items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="zk-label flex items-center gap-1.5">
              <Mountain className="size-3 text-accent shrink-0" />
              Volcanism
            </span>
            <span className="text-[11px] text-ink-2 truncate" title={profile.volcanismDesc}>
              {profile.volcanismDesc}
            </span>
          </div>
          <Badge tone={getActivityTone(profile.volcanismLevel)} variant="soft">
            {profile.volcanismLevel}
          </Badge>
        </div>

        <div className="bg-surface-2 p-2.5 rounded-sm border border-line flex items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="zk-label flex items-center gap-1.5">
              <Activity className="size-3 text-signal shrink-0" />
              Tectonic Activity
            </span>
            <span className="text-[11px] text-ink-2 truncate" title={profile.tectonicsDesc}>
              {profile.tectonicsDesc}
            </span>
          </div>
          <Badge tone={getActivityTone(profile.tectonicsLevel)} variant="soft">
            {profile.tectonicsLevel}
          </Badge>
        </div>
      </div>

      {/* Bulk Elements Bar */}
      <div className="bg-surface-2 p-2.5 rounded-sm border border-line flex flex-col gap-2">
        <span className="zk-label">Overall Elements (By Mass)</span>
        <div className="w-full h-2 rounded-full overflow-hidden flex bg-canvas border border-line">
          {profile.bulkElements.map((el) => (
            <div
              key={el.symbol}
              style={{ width: `${el.pct}%`, backgroundColor: el.color }}
              title={`${el.name} (${el.symbol}): ${el.pct}%`}
              className="h-full transition-all"
            />
          ))}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {profile.bulkElements.map((el) => (
            <div key={el.symbol} className="flex items-center gap-1.5 text-[11px]">
              <span className="size-2 rounded-full shrink-0" style={{ backgroundColor: el.color }} />
              <span className="text-ink-2">
                {el.name} <span className="text-ink-3 font-mono">({el.symbol})</span>
              </span>
              <span className="font-mono font-medium text-ink zk-num">{el.pct}%</span>
            </div>
          ))}
        </div>
      </div>

      {/* Surface Materials & Internal Layers */}
      <div className={compact ? 'grid grid-cols-1 gap-2.5' : 'grid grid-cols-1 md:grid-cols-2 gap-3'}>
        <div className="bg-surface-2 rounded-sm border border-line overflow-hidden flex flex-col">
          <div className="px-3 py-2 bg-surface-1 border-b border-line flex items-center justify-between">
            <span className="zk-label flex items-center gap-1.5 text-ink-2">
              <Layers className="size-3 text-accent" />
              {profile.surfaceTitle}
            </span>
            <span className="zk-label">Share</span>
          </div>
          <table className="w-full text-left border-collapse text-[11px]">
            <tbody className="divide-y divide-line">
              {profile.surfaceRows.map((row) => (
                <tr key={row.name} className="hover:bg-surface-3/40 transition-colors">
                  <td className="py-1.5 px-3 font-medium text-ink">
                    <div className="flex items-center gap-2">
                      <span
                        className="size-2.5 rounded-xs shrink-0 border border-line-strong"
                        style={{ backgroundColor: row.color }}
                      />
                      <span>{row.name}</span>
                    </div>
                  </td>
                  <td className="py-1.5 px-2 font-mono text-signal whitespace-nowrap">{row.formula}</td>
                  <td className="py-1.5 px-3 text-right font-mono font-medium text-ink whitespace-nowrap zk-num">
                    {row.pct}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-surface-2 rounded-sm border border-line overflow-hidden flex flex-col">
          <div className="px-3 py-2 bg-surface-1 border-b border-line flex items-center justify-between">
            <span className="zk-label flex items-center gap-1.5 text-ink-2">
              <Flame className="size-3 text-accent" />
              Internal Layers
            </span>
            <span className="zk-label">Depth &amp; Mass</span>
          </div>
          <table className="w-full text-left border-collapse text-[11px]">
            <tbody className="divide-y divide-line">
              {profile.interiorRows.map((layer) => (
                <tr key={layer.layerName} className="hover:bg-surface-3/40 transition-colors">
                  <td className="py-1.5 px-3">
                    <div className="flex items-center gap-2 font-medium text-ink">
                      <span
                        className="size-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: layer.color }}
                      />
                      <span>{layer.layerName}</span>
                    </div>
                    <span className="text-[10px] text-ink-3 block ml-4">{layer.composition}</span>
                  </td>
                  <td className="py-1.5 px-2 font-mono text-signal whitespace-nowrap text-[10px] zk-num">
                    <div>{layer.depthRangeKm}</div>
                    <div className="text-ink-3 font-sans">{layer.state}</div>
                  </td>
                  <td className="py-1.5 px-3 text-right font-mono font-medium text-accent whitespace-nowrap zk-num">
                    {layer.massPct}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
