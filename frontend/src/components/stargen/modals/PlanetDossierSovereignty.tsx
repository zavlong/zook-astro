/**
 * Imperial Sovereignty & Colony Administration card inside PlanetDossierModal.
 */

import React from 'react';
import { Crown, Flag, Orbit, Shield, Trash2 } from 'lucide-react';
import type { ColonyDesignation, SectorEmpire } from '../../../core/data/empireData';
import type { SpawnedColony } from '../../../core/economy';
import { Badge, Button, Select } from '../../ui';
import { ColonyEfficiencyBar } from '../ui/ColonyEfficiencyBar';
import { ResourceFlowTable } from '../ui/ResourceFlowTable';
import type { SelectedMapEntity } from '../types';
import { COLONY_DESIGNATIONS } from './planetDossierHelpers';

export const PlanetDossierSovereignty: React.FC<{
  isMoon: boolean;
  selectedEntity: Extract<SelectedMapEntity, { kind: 'planet' | 'moon' }>;
  planetClaimInfo?: {
    empire: SectorEmpire;
    key: string;
    designation: ColonyDesignation;
  } | null;
  spawnedColony?: SpawnedColony | null;
  sectorEmpires: SectorEmpire[];
  targetEmpireId: string;
  setTargetEmpireId: (id: string) => void;
  selectedDesignation: ColonyDesignation;
  setSelectedDesignation: (d: ColonyDesignation) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onToggleClaimPlanet?: (designation?: ColonyDesignation, empireId?: string) => void;
}> = ({
  isMoon,
  selectedEntity,
  planetClaimInfo,
  spawnedColony,
  sectorEmpires,
  targetEmpireId,
  setTargetEmpireId,
  selectedDesignation,
  setSelectedDesignation,
  onSelectEntity,
  onToggleClaimPlanet,
}) => {
  return (
    <section className="zk-panel p-3.5 flex flex-col gap-3">
      <div className="flex items-center justify-between pb-2 border-b border-line">
        <span
          className="zk-label flex items-center gap-1.5"
          style={planetClaimInfo ? { color: planetClaimInfo.empire.color } : undefined}
        >
          {planetClaimInfo ? <Crown className="size-3.5" /> : <Shield className="size-3.5" />}
          Imperial Sovereignty &amp; Colony Charter
        </span>

        {planetClaimInfo ? (
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="xs"
              onClick={() =>
                onSelectEntity({
                  kind: 'station',
                  zoneIdx: selectedEntity.zoneIdx,
                  bodyIdx: selectedEntity.bodyIdx,
                  moonIdx: selectedEntity.kind === 'moon' ? selectedEntity.moonIdx : undefined,
                })
              }
              icon={<Orbit className="size-3 text-signal" />}
            >
              Colony Status
            </Button>
            <Badge tone={planetClaimInfo.designation === 'Capital' ? 'accent' : 'signal'}>
              {planetClaimInfo.designation}
            </Badge>
          </div>
        ) : (
          <Badge tone="neutral" variant="outline">
            Unclaimed
          </Badge>
        )}
      </div>

      {planetClaimInfo ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <span
                className="size-2.5 rounded-full shrink-0"
                style={{ backgroundColor: planetClaimInfo.empire.color }}
              />
              <div>
                <div className="font-semibold text-ink text-[13px]">
                  {planetClaimInfo.empire.name}
                </div>
                <div className="text-[11px] text-ink-2">
                  {planetClaimInfo.empire.government?.name || 'Empire'} &middot;{' '}
                  {planetClaimInfo.empire.phenotype.name}
                </div>
              </div>
            </div>

            {planetClaimInfo.empire.ethics && (
              <div className="flex flex-wrap gap-1">
                {planetClaimInfo.empire.ethics.map((eth) => (
                  <Badge key={eth.id} tone="neutral" variant="outline">
                    {eth.name}
                  </Badge>
                ))}
              </div>
            )}
          </div>

          {spawnedColony && (
            <div className="p-2.5 rounded-sm bg-surface-2 border border-line space-y-2.5">
              <ColonyEfficiencyBar colony={spawnedColony} variant="full" />
              <ResourceFlowTable
                production={spawnedColony.economy.production}
                upkeep={spawnedColony.economy.upkeep}
                net={spawnedColony.economy.net}
                grossValue={spawnedColony.economy.grossValue}
                upkeepValue={spawnedColony.economy.upkeepValue}
                netValue={spawnedColony.economy.netValue}
                compact
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-line items-end">
            <Select
              label="Colony Classification"
              value={selectedDesignation}
              onChange={(v) => {
                const newDes = v as ColonyDesignation;
                setSelectedDesignation(newDes);
                onToggleClaimPlanet?.(newDes, planetClaimInfo.empire.id);
              }}
              options={COLONY_DESIGNATIONS.map((d) => ({ value: d.id, label: d.label }))}
            />

            <div className="flex justify-end">
              {onToggleClaimPlanet && (
                <Button
                  variant="danger"
                  size="md"
                  onClick={() => onToggleClaimPlanet(undefined, planetClaimInfo.empire.id)}
                  icon={<Trash2 className="size-3.5" />}
                >
                  {isMoon ? 'Relinquish Moon' : 'Relinquish Claim'}
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-[12px] text-ink-2 leading-relaxed">
            {isMoon
              ? 'This moon has no active colony charter. An established empire can claim this satellite and commission an orbital station.'
              : 'This world has no active colony charter. An established empire can claim this body and commission an orbital station.'}
          </p>

          {sectorEmpires.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-line items-end">
              <Select
                label="Sovereign Empire"
                value={targetEmpireId}
                onChange={setTargetEmpireId}
                options={sectorEmpires.map((emp) => ({ value: emp.id, label: emp.name }))}
              />
              <Select
                label="Colony Charter"
                value={selectedDesignation}
                onChange={(v) => setSelectedDesignation(v as ColonyDesignation)}
                options={COLONY_DESIGNATIONS.map((d) => ({ value: d.id, label: d.label }))}
              />
              {onToggleClaimPlanet && (
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => onToggleClaimPlanet(selectedDesignation, targetEmpireId)}
                  icon={<Flag className="size-3.5" />}
                  className="w-full"
                >
                  Establish Colony
                </Button>
              )}
            </div>
          ) : (
            <div className="text-[11px] text-ink-3 italic p-2.5 rounded-sm bg-surface-2 border border-line">
              No active empires in this sector. Spawn an empire in Sector Hex View to claim worlds.
            </div>
          )}
        </div>
      )}
    </section>
  );
};
