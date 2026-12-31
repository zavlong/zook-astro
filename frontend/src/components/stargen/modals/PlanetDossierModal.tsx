/**
 * Zook Astro — Planet & Moon Dossier Dialog (Observatory UI)
 */

import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crosshair,
  Crown,
  Download,
  Globe,
  Map as MapIcon,
  Orbit,
} from 'lucide-react';
import type { ExportFormatType } from '../../../core/api/architectApi';
import { downloadTextFile } from '../../../core/api/exportHelpers';
import type { ColonyDesignation, SectorEmpire } from '../../../core/data/empireData';
import {
  countOtherStationsInSystem,
  extractPlanetEnvFromBody,
  getOrSpawnColony,
  mapDesignationToColonyRole,
  resolveSpeciesHomeworldProfile,
} from '../../../core/economy';
import { getProceduralPlanetIconDataUrl } from '../ProceduralPlanetPortrait';
import { ProceduralPlanetPortrait } from '../ProceduralPlanetPortrait';
import { PlanetaryChemistrySection } from '../surface/PlanetaryChemistrySection';
import { PlanetarySurfaceExplorer } from '../surface/PlanetarySurfaceExplorer';
import type { PlanetarySurfaceTarget } from '../../surface/PlanetarySurfaceApp';
import { Button, Dialog, Tabs, TelemetryStat } from '../../ui';
import {
  type RealisticStarSystemResult,
  type SelectedMapEntity,
  shortClassLabel,
  shortMoonLabel,
} from '../types';
import { PlanetDossierBiosphere } from './PlanetDossierBiosphere';
import { COLONY_DESIGNATIONS, usePlanetDossierData } from './planetDossierHelpers';
import { PlanetDossierSovereignty } from './PlanetDossierSovereignty';
import { PlanetDossierTelemetry } from './PlanetDossierTelemetry';

export { COLONY_DESIGNATIONS };

interface PlanetDossierModalProps {
  selectedEntity: Extract<SelectedMapEntity, { kind: 'planet' | 'moon' }>;
  systemResult: RealisticStarSystemResult;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackInOrrery: (entity: SelectedMapEntity) => void;
  onClose: () => void;
  currentEmpire?: SectorEmpire | null;
  sectorEmpires?: SectorEmpire[];
  planetClaimInfo?: {
    empire: SectorEmpire;
    key: string;
    designation: ColonyDesignation;
  } | null;
  onToggleClaimPlanet?: (designation?: ColonyDesignation, empireId?: string) => void;
  onOpenSurfaceGen?: (target: PlanetarySurfaceTarget) => void;
}

export const PlanetDossierModal: React.FC<PlanetDossierModalProps> = ({
  selectedEntity,
  systemResult,
  onSelectEntity,
  onTrackInOrrery,
  onClose,
  currentEmpire,
  sectorEmpires = [],
  planetClaimInfo,
  onToggleClaimPlanet,
  onOpenSurfaceGen,
}) => {
  const [selectedDesignation, setSelectedDesignation] = useState<ColonyDesignation>(
    planetClaimInfo?.designation || 'Colony'
  );
  const [targetEmpireId, setTargetEmpireId] = useState<string>(
    planetClaimInfo?.empire?.id || currentEmpire?.id || (sectorEmpires[0]?.id ?? '')
  );
  const [activeTab, setActiveTab] = useState<'overview' | 'surface'>('overview');
  const [showExportPanel, setShowExportPanel] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormatType>('spaceengine');
  const [copiedExport, setCopiedExport] = useState(false);

  useEffect(() => {
    setSelectedDesignation(planetClaimInfo?.designation || 'Colony');
    setTargetEmpireId(
      planetClaimInfo?.empire?.id || currentEmpire?.id || (sectorEmpires[0]?.id ?? '')
    );
  }, [
    selectedEntity,
    planetClaimInfo?.key,
    planetClaimInfo?.designation,
    planetClaimInfo?.empire?.id,
    currentEmpire?.id,
    sectorEmpires,
  ]);

  const d = usePlanetDossierData({
    selectedEntity,
    systemResult,
    planetClaimInfo,
    showExportPanel,
    exportFormat,
  });

  const systemOtherStations = React.useMemo(
    () =>
      planetClaimInfo
        ? countOtherStationsInSystem(planetClaimInfo.empire, planetClaimInfo.key)
        : 0,
    [planetClaimInfo]
  );

  const spawnedColony = React.useMemo(() => {
    if (!d || !planetClaimInfo) return null;
    const env = {
      ...extractPlanetEnvFromBody(d.hostPlanet, d.activeMoon),
      systemOtherStations,
    };
    const species = resolveSpeciesHomeworldProfile(planetClaimInfo.empire);
    const role = mapDesignationToColonyRole(planetClaimInfo.designation, env);
    const cacheKey = `${planetClaimInfo.key}|${planetClaimInfo.empire.id}|${planetClaimInfo.designation}${role === 'trade_station' ? `|st=${systemOtherStations}` : ''}`;
    const techLevel =
      d.stationReport?.tech?.techLevel !== undefined
        ? Math.min(1, d.stationReport.tech.techLevel / 10)
        : 0.35;
    return getOrSpawnColony(cacheKey, {
      id: cacheKey,
      role,
      planet: env,
      speciesHomeworld: species,
      techLevel,
    });
  }, [d, planetClaimInfo, systemOtherStations]);

  if (!d) return null;

  return (
    <Dialog
      open
      onClose={onClose}
      width={940}
      title={
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="xs"
            variant={!d.isMoon ? 'primary' : 'secondary'}
            onClick={() =>
              onSelectEntity({
                kind: 'planet',
                zoneIdx: selectedEntity.zoneIdx,
                bodyIdx: selectedEntity.bodyIdx,
              })
            }
          >
            <img src={d.hostIconUrl} alt="" className="size-4 object-contain" />
            <span>
              Planet #{selectedEntity.bodyIdx + 1} ({shortClassLabel(d.hostPlanet.planetClass)})
            </span>
          </Button>

          {d.hostPlanet.moons.map((m, mIdx) => {
            const isThisMoon =
              d.isMoon && selectedEntity.kind === 'moon' && selectedEntity.moonIdx === mIdx;
            const mIconUrl = getProceduralPlanetIconDataUrl(
              d.hostPlanet,
              m,
              d.inspectorStar?.colorHex || '#fff4e6',
              d.inspectorStar?.Teff || 5778,
              mIdx,
              36
            );
            return (
              <Button
                key={m.id || mIdx}
                size="xs"
                variant={isThisMoon ? 'accent' : 'secondary'}
                onClick={() =>
                  onSelectEntity({
                    kind: 'moon',
                    zoneIdx: selectedEntity.zoneIdx,
                    bodyIdx: selectedEntity.bodyIdx,
                    moonIdx: mIdx,
                  })
                }
              >
                <img src={mIconUrl} alt="" className="size-3.5 object-contain" />
                <span>
                  {m.name} ({shortMoonLabel(m.moonClass)})
                </span>
              </Button>
            );
          })}

          {planetClaimInfo && d.stationReport && (
            <Button
              size="xs"
              variant="secondary"
              onClick={() =>
                onSelectEntity({
                  kind: 'station',
                  zoneIdx: selectedEntity.zoneIdx,
                  bodyIdx: selectedEntity.bodyIdx,
                  moonIdx: selectedEntity.kind === 'moon' ? selectedEntity.moonIdx : undefined,
                })
              }
              icon={
                planetClaimInfo.designation === 'Capital' ? (
                  <Crown className="size-3" style={{ color: planetClaimInfo.empire.color }} />
                ) : (
                  <Orbit className="size-3" style={{ color: planetClaimInfo.empire.color }} />
                )
              }
            >
              {d.stationReport.stationName}
            </Button>
          )}
        </div>
      }
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              disabled={d.prevPlanetBodyIdx === null}
              onClick={() =>
                d.prevPlanetBodyIdx !== null &&
                onSelectEntity({
                  kind: 'planet',
                  zoneIdx: selectedEntity.zoneIdx,
                  bodyIdx: d.prevPlanetBodyIdx,
                })
              }
              icon={<ChevronLeft className="size-3.5" />}
            >
              Prev
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={d.nextPlanetBodyIdx === null}
              onClick={() =>
                d.nextPlanetBodyIdx !== null &&
                onSelectEntity({
                  kind: 'planet',
                  zoneIdx: selectedEntity.zoneIdx,
                  bodyIdx: d.nextPlanetBodyIdx,
                })
              }
              icon={<ChevronRight className="size-3.5" />}
            >
              Next
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onTrackInOrrery(selectedEntity)}
              icon={<Crosshair className="size-3.5 text-signal" />}
            >
              Track Orbit
            </Button>
            <Button
              variant={showExportPanel ? 'accent' : 'secondary'}
              size="sm"
              onClick={() => setShowExportPanel((v) => !v)}
              icon={<Download className="size-3.5 text-ok" />}
            >
              Export
            </Button>
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 pt-1">
        {showExportPanel && (
          <div className="zk-panel p-3.5 flex flex-col gap-2.5 border-ok/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="zk-label">Export World</span>
                <Tabs
                  aria-label="Export format"
                  variant="segmented"
                  value={exportFormat}
                  onChange={(v) => setExportFormat(v as ExportFormatType)}
                  items={[
                    { id: 'stargen', label: 'Stargen (.json)' },
                    { id: 'spaceengine', label: 'SpaceEngine (.sc)' },
                    { id: 'stellaris', label: 'Stellaris (.txt)' },
                  ]}
                />
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="xs"
                  disabled={d.isExportLoading || !d.exportedPayload.content}
                  onClick={() => {
                    void navigator.clipboard.writeText(d.exportedPayload.content);
                    setCopiedExport(true);
                    setTimeout(() => setCopiedExport(false), 1800);
                  }}
                  icon={
                    copiedExport ? (
                      <Check className="size-3 text-ok" />
                    ) : (
                      <Copy className="size-3" />
                    )
                  }
                >
                  {copiedExport ? 'Copied' : 'Copy'}
                </Button>
                <Button
                  variant="primary"
                  size="xs"
                  disabled={d.isExportLoading || !d.exportedPayload.content}
                  onClick={() =>
                    downloadTextFile(
                      d.exportedPayload.content,
                      d.exportedPayload.filename,
                      d.exportedPayload.mimeType
                    )
                  }
                  icon={<Download className="size-3" />}
                >
                  Download
                </Button>
              </div>
            </div>
            <textarea
              readOnly
              value={d.isExportLoading ? 'Compiling export...' : d.exportedPayload.content}
              rows={10}
              className="w-full p-2.5 rounded-sm bg-surface-2 border border-line text-[11px] font-mono text-ink focus:outline-none"
            />
          </div>
        )}

        {/* World Title & Composition */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 zk-panel p-4">
          <div className="flex items-center gap-4">
            <img
              src={d.activeIconUrl}
              alt=""
              onDoubleClick={() => {
                if (onOpenSurfaceGen) {
                  onClose();
                  onOpenSurfaceGen({
                    planet: d.hostPlanet,
                    moon: d.activeMoon,
                    zone: d.zone,
                    stars: systemResult.hierarchy.stars,
                    colonyDesignation: planetClaimInfo?.designation,
                    empireColor: planetClaimInfo?.empire.color,
                    colonyPopulation: d.stationReport?.population.total,
                    colonyPhenotypeId: planetClaimInfo?.empire.phenotype?.id,
                    colonyTechLevel: d.stationReport?.tech.techLevel,
                    colonyIsHivemind:
                      planetClaimInfo?.empire.government?.id === 'hivemind' ||
                      Boolean(planetClaimInfo?.empire.ethics?.some((e) => e.id === 'gestalt')),
                    colonyEmpireSeed: planetClaimInfo ? planetClaimInfo.empire.id.length * 1337 + planetClaimInfo.empire.id.charCodeAt(0) : undefined,
                    colonySystemOtherStations: systemOtherStations,
                    planetaryNebula: systemResult.planetaryNebula ?? null,
                  });
                } else {
                  setActiveTab('surface');
                }
              }}
              className="size-16 object-contain shrink-0 cursor-pointer"
            />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="size-3 rounded-full" style={{ backgroundColor: d.visualColor }} />
                <h2 className="text-[16px] font-semibold text-ink">{d.title}</h2>
              </div>
              <p className="text-[12px] text-signal zk-num mt-0.5">{d.subtitle}</p>
            </div>
          </div>

          <div
            className={`grid ${+d.gPct > 0 ? 'grid-cols-3' : 'grid-cols-2'} gap-4 bg-surface-2 px-3 py-2 rounded-sm border border-line w-full md:w-auto`}
          >
            <TelemetryStat size="sm" label="Rock" value={`${d.rPct}%`} />
            <TelemetryStat size="sm" label="Ice" tone="accent" value={`${d.iPct}%`} />
            {+d.gPct > 0 && (
              <TelemetryStat size="sm" label="Gas" tone="accent" value={`${d.gPct}%`} />
            )}
          </div>
        </div>

        <Tabs
          aria-label="Planet dossier view"
          variant="underline"
          value={activeTab}
          onChange={(v) => setActiveTab(v as 'overview' | 'surface')}
          items={[
            {
              id: 'overview',
              label: 'Overview & Telemetry',
              icon: <Globe className="size-3.5" />,
            },
            {
              id: 'surface',
              label: 'Surface & Topography',
              icon: <MapIcon className="size-3.5" />,
            },
          ]}
        />

        {activeTab === 'surface' ? (
          <PlanetarySurfaceExplorer
            planet={d.hostPlanet}
            moon={d.activeMoon}
            zone={d.zone}
            stars={systemResult.hierarchy.stars}
            colonyDesignation={planetClaimInfo?.designation}
            empireColor={planetClaimInfo?.empire.color}
            colonyPopulation={d.stationReport?.population.total}
            colonyPhenotypeId={planetClaimInfo?.empire.phenotype?.id}
            colonyTechLevel={d.stationReport?.tech.techLevel}
            colonyIsHivemind={
              planetClaimInfo?.empire.government?.id === 'hivemind' ||
              Boolean(planetClaimInfo?.empire.ethics?.some((e) => e.id === 'gestalt'))
            }
            colonyEmpireSeed={planetClaimInfo ? planetClaimInfo.empire.id.length * 1337 + planetClaimInfo.empire.id.charCodeAt(0) : undefined}
            colonySystemOtherStations={systemOtherStations}
            planetaryNebula={systemResult.planetaryNebula ?? null}
          />
        ) : (
          <>
            <ProceduralPlanetPortrait
              planet={d.hostPlanet}
              moon={d.activeMoon}
              zone={d.zone}
              stars={systemResult.hierarchy.stars}
              bodyIndex={selectedEntity.bodyIdx}
              moonIndex={selectedEntity.kind === 'moon' ? selectedEntity.moonIdx : 0}
              onOpenSurfaceGen={() => {
                if (onOpenSurfaceGen) {
                  onClose();
                  onOpenSurfaceGen({
                    planet: d.hostPlanet,
                    moon: d.activeMoon,
                    zone: d.zone,
                    stars: systemResult.hierarchy.stars,
                    colonyDesignation: planetClaimInfo?.designation,
                    empireColor: planetClaimInfo?.empire.color,
                    colonyPopulation: d.stationReport?.population.total,
                    colonyPhenotypeId: planetClaimInfo?.empire.phenotype?.id,
                    colonyTechLevel: d.stationReport?.tech.techLevel,
                    colonyIsHivemind:
                      planetClaimInfo?.empire.government?.id === 'hivemind' ||
                      Boolean(planetClaimInfo?.empire.ethics?.some((e) => e.id === 'gestalt')),
                    colonyEmpireSeed: planetClaimInfo ? planetClaimInfo.empire.id.length * 1337 + planetClaimInfo.empire.id.charCodeAt(0) : undefined,
                    colonySystemOtherStations: systemOtherStations,
                    planetaryNebula: systemResult.planetaryNebula ?? null,
                  });
                } else {
                  setActiveTab('surface');
                }
              }}
            />

            <PlanetDossierTelemetry
              isMoon={d.isMoon}
              hostPlanet={d.hostPlanet}
              selectedZoneIdx={selectedEntity.zoneIdx}
              selectedBodyIdx={selectedEntity.bodyIdx}
              massDisplay={d.massDisplay}
              radDisplay={d.radDisplay}
              gravDisplay={d.gravDisplay}
              densDisplay={d.densDisplay}
              periodDisplay={d.periodDisplay}
              spinDisplay={d.spinDisplay}
              tiltDisplay={d.tiltDisplay}
              albedo={d.albedo}
              Teq={d.Teq}
              Tsurf={d.Tsurf}
              hasNoSurface={d.hasNoSurface}
              cleanAtmoClassification={d.cleanAtmoClassification}
              pBar={d.pBar}
              isSupercritical={d.isSupercritical}
              isGasGiant={d.isGasGiant}
              ghK={d.ghK}
              tauIR={d.tauIR}
              gases={d.gases}
              hydro={d.hydro}
              onSelectEntity={onSelectEntity}
            />

            <PlanetaryChemistrySection planet={d.hostPlanet} moon={d.activeMoon} />

            <PlanetDossierBiosphere
              hydro={d.hydro}
              magField={d.magField}
              sysAge={d.sysAge}
              isMoon={d.isMoon}
              activeMoon={d.activeMoon}
              hostPlanet={d.hostPlanet}
              isEcosystemLoading={d.isEcosystemLoading}
              planetEcosystem={d.planetEcosystem}
              planetFungi={d.planetFungi}
              onSwitchToSurfaceTab={() => setActiveTab('surface')}
            />

            <PlanetDossierSovereignty
              isMoon={d.isMoon}
              selectedEntity={selectedEntity}
              planetClaimInfo={planetClaimInfo}
              spawnedColony={spawnedColony}
              sectorEmpires={sectorEmpires}
              targetEmpireId={targetEmpireId}
              setTargetEmpireId={setTargetEmpireId}
              selectedDesignation={selectedDesignation}
              setSelectedDesignation={setSelectedDesignation}
              onSelectEntity={onSelectEntity}
              onToggleClaimPlanet={onToggleClaimPlanet}
            />
          </>
        )}
      </div>
    </Dialog>
  );
};
