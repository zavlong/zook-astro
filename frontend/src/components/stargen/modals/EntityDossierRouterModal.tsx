import React from 'react';
import {
  RealisticBeltBody,
  RealisticPlanetBody,
  RealisticStarSystemResult,
  SelectedMapEntity,
} from '../types';
import { StarDossierModal } from './StarDossierModal';
import { BinarySplitModal } from './BinarySplitModal';
import { BeltDossierModal } from './BeltDossierModal';
import { PlanetDossierModal } from './PlanetDossierModal';
import { ColonyStatusModal } from './ColonyStatusModal';
import type {
  SectorEmpire,
  ColonyDesignation,
} from '../../../core/data/empireData';
import {
  computeSystemEconomyTotal,
  extractPlanetEnvFromBody,
  getOrSpawnColony,
  mapDesignationToColonyRole,
  resolveSpeciesHomeworldProfile,
  type SpawnedColony,
  type SystemResourceDeficitSummary,
} from '../../../core/economy';
import { PlanetarySurfaceTarget } from '../../surface/PlanetarySurfaceApp';

export interface EntityDossierRouterModalProps {
  selectedEntity: SelectedMapEntity | null;
  systemResult: RealisticStarSystemResult | null;
  onSelectEntity: (entity: SelectedMapEntity | null) => void;
  onTrackInOrrery?: (entity: SelectedMapEntity) => void;
  onOpenPreProgramStars?: () => void;
  onClose: () => void;
  currentEmpire?: SectorEmpire | null;
  sectorEmpires?: SectorEmpire[];
  getPlanetClaimInfo?: (
    planet: RealisticPlanetBody,
    zoneIdx: number,
    bodyIdx: number,
    moonIdx?: number
  ) => {
    empire: SectorEmpire;
    key: string;
    designation: ColonyDesignation;
  } | null;
  onToggleClaimPlanet?: (
    planet: RealisticPlanetBody,
    zoneIdx: number,
    bodyIdx: number,
    designation?: ColonyDesignation,
    empireId?: string,
    moonIdx?: number
  ) => void;
  onOpenSurfaceGen?: (target: PlanetarySurfaceTarget) => void;
}

export const EntityDossierRouterModal: React.FC<EntityDossierRouterModalProps> = React.memo(({
  selectedEntity,
  systemResult,
  onSelectEntity,
  onTrackInOrrery,
  onOpenPreProgramStars,
  onClose,
  currentEmpire,
  sectorEmpires,
  getPlanetClaimInfo,
  onToggleClaimPlanet,
  onOpenSurfaceGen,
}) => {
  const systemDeficit = React.useMemo<SystemResourceDeficitSummary | null>(() => {
    if (
      !systemResult ||
      !getPlanetClaimInfo ||
      !selectedEntity ||
      (selectedEntity.kind !== 'planet' &&
        selectedEntity.kind !== 'moon' &&
        selectedEntity.kind !== 'station')
    ) {
      return null;
    }
    const cols: SpawnedColony[] = [];
    systemResult.zones.forEach((z, zIdx) => {
      z.bodies.forEach((b, bIdx) => {
        if (b.kind !== 'planet') return;
        const pClaim = getPlanetClaimInfo(b, zIdx, bIdx);
        if (pClaim) {
          const env = extractPlanetEnvFromBody(b, null);
          const species = resolveSpeciesHomeworldProfile(pClaim.empire);
          const role = mapDesignationToColonyRole(pClaim.designation, env);
          const cacheKey = `${pClaim.key}|${pClaim.empire.id}|${pClaim.designation}`;
          cols.push(getOrSpawnColony(cacheKey, { id: cacheKey, role, planet: env, speciesHomeworld: species }));
        }
        b.moons?.forEach((m, mIdx) => {
          const mClaim = getPlanetClaimInfo(b, zIdx, bIdx, mIdx);
          if (mClaim) {
            const env = extractPlanetEnvFromBody(b, m);
            const species = resolveSpeciesHomeworldProfile(mClaim.empire);
            const role = mapDesignationToColonyRole(mClaim.designation, env);
            const cacheKey = `${mClaim.key}|${mClaim.empire.id}|${mClaim.designation}`;
            cols.push(getOrSpawnColony(cacheKey, { id: cacheKey, role, planet: env, speciesHomeworld: species }));
          }
        });
      });
    });
    if (cols.length === 0) return null;
    return computeSystemEconomyTotal(cols).deficit;
  }, [selectedEntity, systemResult, getPlanetClaimInfo]);

  if (!selectedEntity || !systemResult) return null;

  // 1. Star Dossier Blow-Up
  if (selectedEntity.kind === 'star') {
    const st = systemResult.hierarchy.stars[selectedEntity.starIdx];
    if (!st) return null;
    return (
      <StarDossierModal
        star={st}
        starIdx={selectedEntity.starIdx}
        systemResult={systemResult}
        onSelectStar={(idx) => onSelectEntity({ kind: 'star', starIdx: idx })}
        onTrackInOrrery={(idx) => {
          onTrackInOrrery?.({ kind: 'star', starIdx: idx });
        }}
        onOpenPreProgramStars={onOpenPreProgramStars}
        onClose={onClose}
      />
    );
  }

  // 2. Binary Split Dossier Blow-Up
  if (selectedEntity.kind === 'split') {
    const sp = systemResult.hierarchy.splits[selectedEntity.splitIdx];
    if (!sp) return null;
    return (
      <BinarySplitModal
        split={sp}
        onClose={onClose}
      />
    );
  }

  // 3. Belt Dossier Blow-Up
  if (selectedEntity.kind === 'belt') {
    const zone = systemResult.zones[selectedEntity.zoneIdx];
    const belt = zone?.bodies[selectedEntity.bodyIdx] as RealisticBeltBody | undefined;
    if (!zone || !belt || belt.kind !== 'belt') return null;
    return (
      <BeltDossierModal
        belt={belt}
        bodyIdx={selectedEntity.bodyIdx}
        zone={zone}
        onClose={onClose}
      />
    );
  }

  // 4. Planet & Moon Dossier Modal
  if (selectedEntity.kind === 'planet' || selectedEntity.kind === 'moon') {
    const hostPlanet = systemResult.zones[selectedEntity.zoneIdx]?.bodies[selectedEntity.bodyIdx] as RealisticPlanetBody | undefined;
    const moonIdx = selectedEntity.kind === 'moon' ? selectedEntity.moonIdx : undefined;
    const claimInfo = (hostPlanet && getPlanetClaimInfo)
      ? getPlanetClaimInfo(hostPlanet, selectedEntity.zoneIdx, selectedEntity.bodyIdx, moonIdx)
      : null;

    return (
      <PlanetDossierModal
        selectedEntity={selectedEntity}
        systemResult={systemResult}
        onSelectEntity={onSelectEntity}
        onTrackInOrrery={(ent) => {
          onTrackInOrrery?.(ent);
        }}
        onClose={onClose}
        currentEmpire={currentEmpire}
        sectorEmpires={sectorEmpires}
        planetClaimInfo={claimInfo}
        onToggleClaimPlanet={(des, empId) => {
          if (hostPlanet && onToggleClaimPlanet) {
            onToggleClaimPlanet(hostPlanet, selectedEntity.zoneIdx, selectedEntity.bodyIdx, des, empId, moonIdx);
          }
        }}
        onOpenSurfaceGen={onOpenSurfaceGen}
        systemDeficit={systemDeficit}
      />
    );
  }

  // 5. Orbital Station / Colony Status Modal
  if (selectedEntity.kind === 'station') {
    const zone = systemResult.zones[selectedEntity.zoneIdx];
    const hostPlanet = zone?.bodies[selectedEntity.bodyIdx] as RealisticPlanetBody | undefined;
    if (!hostPlanet || hostPlanet.kind !== 'planet') return null;
    const moonIdx = selectedEntity.moonIdx;
    const activeMoon = moonIdx !== undefined ? hostPlanet.moons[moonIdx] || null : null;
    const claimInfo = getPlanetClaimInfo
      ? getPlanetClaimInfo(hostPlanet, selectedEntity.zoneIdx, selectedEntity.bodyIdx, moonIdx)
      : null;
    if (!claimInfo) return null;
    const hostName = activeMoon
      ? `Planet #${selectedEntity.bodyIdx + 1} ${activeMoon.name}`
      : `Planet #${selectedEntity.bodyIdx + 1} (${hostPlanet.planetClass})`;

    return (
      <ColonyStatusModal
        claimInfo={claimInfo}
        planet={hostPlanet}
        moon={activeMoon}
        hostName={hostName}
        starColorHex={
          hostPlanet.hostStarColorHex ||
          systemResult.hierarchy.stars[0]?.colorHex ||
          '#fff4e6'
        }
        onTrackStation={() => onTrackInOrrery?.(selectedEntity)}
        onSelectHostWorld={() => {
          if (moonIdx !== undefined) {
            onSelectEntity({
              kind: 'moon',
              zoneIdx: selectedEntity.zoneIdx,
              bodyIdx: selectedEntity.bodyIdx,
              moonIdx,
            });
          } else {
            onSelectEntity({
              kind: 'planet',
              zoneIdx: selectedEntity.zoneIdx,
              bodyIdx: selectedEntity.bodyIdx,
            });
          }
        }}
        onChangeDesignation={
          onToggleClaimPlanet
            ? (newDes) => {
                onToggleClaimPlanet(
                  hostPlanet,
                  selectedEntity.zoneIdx,
                  selectedEntity.bodyIdx,
                  newDes,
                  claimInfo.empire.id,
                  moonIdx
                );
              }
            : undefined
        }
        onClose={onClose}
        systemDeficit={systemDeficit}
      />
    );
  }

  return null;
});

EntityDossierRouterModal.displayName = 'EntityDossierRouterModal';
