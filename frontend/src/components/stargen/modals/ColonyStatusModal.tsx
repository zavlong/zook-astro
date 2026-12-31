/**
 * Zook Astro — Orbital Station & Colony Status Dialog (Observatory UI)
 */

import React from 'react';
import { Crosshair, Crown, Globe, Orbit } from 'lucide-react';
import type { ColonyDesignation, SectorEmpire } from '../../../core/data/empireData';
import { getPlanetVisualColor } from '../../../core/data/starSystemHelpers';
import { useColonyStatusReport } from '../../../core/api/useColonyStatusReport';
import {
  countOtherStationsInSystem,
  extractPlanetEnvFromBody,
  getOrSpawnColony,
  mapDesignationToColonyRole,
  resolveSpeciesHomeworldProfile,
} from '../../../core/economy';
import { Badge, Button, Dialog, Select } from '../../ui';
import { StationPreview3D } from '../rendering/StationPreview3D';
import { ColonyCityscapeView } from '../ui/ColonyCityscapeView';
import type { RealisticMoon, RealisticPlanetBody } from '../types';
import { ColonyStatsGrid } from './ColonyStatusSections';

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

const DESIGNATION_OPTIONS: Array<{ value: ColonyDesignation; label: string }> = [
  { value: 'Capital', label: 'Capital' },
  { value: 'Colony', label: 'Colony' },
  { value: 'Industrial Hub', label: 'Industrial Hub' },
  { value: 'Research Station', label: 'Research Station' },
  { value: 'Mining Outpost', label: 'Mining Outpost' },
  { value: 'Agri-World', label: 'Agri-World' },
  { value: 'Tourism Station', label: 'Tourism Station' },
  { value: 'Trade Station', label: 'Trade Station' },
];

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
    const report = useColonyStatusReport(claimInfo, planet, moon, hostName);
    const spawnedColony = React.useMemo(() => {
      if (!report) return null;
      const otherStations = countOtherStationsInSystem(claimInfo.empire, claimInfo.key);
      const env = {
        ...extractPlanetEnvFromBody(planet, moon),
        systemOtherStations: otherStations,
      };
      const species = resolveSpeciesHomeworldProfile(claimInfo.empire);
      const role = mapDesignationToColonyRole(claimInfo.designation, env);
      const cacheKey = `${claimInfo.key}|${claimInfo.empire.id}|${claimInfo.designation}${role === 'trade_station' ? `|st=${otherStations}` : ''}`;
      const techLevel = Math.min(1, report.tech.techLevel / 10);
      return getOrSpawnColony(cacheKey, {
        id: cacheKey,
        role,
        planet: env,
        speciesHomeworld: species,
        techLevel,
      });
    }, [report, planet, moon, claimInfo.key, claimInfo.empire, claimInfo.designation]);

    if (!report) {
      return (
        <Dialog open onClose={onClose} width={440} title="Colony Telemetry">
          <p className="text-[12px] text-ink-2 py-3">Synthesizing colony telemetry...</p>
        </Dialog>
      );
    }

    const empColor = report.empire.color || '#e3a849';
    const isCapital = report.designation === 'Capital';

    return (
      <Dialog
        open
        onClose={onClose}
        width={940}
        title={
          <div className="flex items-center gap-2.5 flex-wrap">
            <span
              className="inline-flex items-center justify-center size-7 rounded-sm border border-line-strong bg-surface-2 shrink-0"
              style={{ color: empColor }}
            >
              {isCapital ? <Crown className="size-4" /> : <Orbit className="size-4" />}
            </span>
            <span className="truncate">{report.stationName}</span>
            <Badge tone={isCapital ? 'accent' : 'signal'}>{report.designation}</Badge>
          </div>
        }
        description={
          <span className="zk-num">
            {report.stationArchetype} &middot; Orbiting {report.hostName} (
            {report.isMoon ? 'Moon' : 'Planet'}) &middot; Est. {report.colonyAgeYears} yrs ago
          </span>
        }
        footer={
          <div className="w-full flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {onTrackStation && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onTrackStation}
                  icon={<Crosshair className="size-3.5 text-signal" />}
                >
                  Track Station
                </Button>
              )}
              {onSelectHostWorld && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onSelectHostWorld}
                  icon={<Globe className="size-3.5 text-ok" />}
                >
                  Host World Dossier
                </Button>
              )}
            </div>
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        }
      >
        <div className="space-y-4 pt-1">
          {/* Empire Banner & Designation Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-surface-2 border border-line px-3.5 py-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="size-2.5 rounded-full shrink-0"
                style={{ backgroundColor: empColor }}
              />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-ink truncate">
                  {report.empire.name}
                </div>
                <div className="text-[11px] text-ink-2 flex flex-wrap items-center gap-1.5">
                  <span>{report.empire.government?.name || 'Empire'}</span>
                  <span>&middot;</span>
                  <span>{report.empire.phenotype.name}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {report.empire.ethics && (
                <div className="hidden sm:flex flex-wrap gap-1">
                  {report.empire.ethics.map((eth) => (
                    <Badge key={eth.id} tone="neutral" variant="outline">
                      {eth.name}
                    </Badge>
                  ))}
                </div>
              )}

              {onChangeDesignation && (
                <Select
                  value={report.designation}
                  onChange={(v) => onChangeDesignation(v as ColonyDesignation)}
                  options={DESIGNATION_OPTIONS}
                  className="w-40"
                />
              )}
            </div>
          </div>

          {/* Interactive 3D Station + Procedural Planetary Cityscape */}
          <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
            <div className="md:col-span-2">
              <StationPreview3D
                designation={report.designation}
                empireColor={empColor}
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

          <ColonyStatsGrid report={report} spawnedColony={spawnedColony} />
        </div>
      </Dialog>
    );
  }
);

ColonyStatusModal.displayName = 'ColonyStatusModal';
