import React from 'react';
import { Crown, Flag, Shield, Trash2 } from 'lucide-react';
import type { SectorHexSystem } from '../../../core/data/sectorData';
import type { SectorEmpire } from '../../../core/data/empireData';
import { parsePlanetKey } from '../../../core/data/empireSession';
import { useOptionalCampaign } from '../../../core/campaign';
import { Badge, Button, TelemetryStat } from '../../ui';
import { ColonyEfficiencyBar } from '../../stargen/ui/ColonyEfficiencyBar';
import { DiplomacyIntelPanel } from './DiplomacyIntelPanel';
import type {
  ColonyPopulationEntry,
  SystemPopulationSummary,
} from './useSystemColonyPopulations';

export interface InspectorEmpireCardProps {
  selectedSystem: SectorHexSystem;
  systemEmpire: SectorEmpire | undefined;
  activeEmpire: SectorEmpire | null;
  populationSummary?: SystemPopulationSummary;
  colonyPopulations?: Map<string, ColonyPopulationEntry>;
  onClaimToggle: (sys: SectorHexSystem) => void;
  onOpenSpawnEmpireModal: (sys: SectorHexSystem) => void;
}

export const InspectorEmpireCard: React.FC<InspectorEmpireCardProps> = ({
  selectedSystem,
  systemEmpire,
  activeEmpire,
  populationSummary,
  colonyPopulations,
  onClaimToggle,
  onOpenSpawnEmpireModal,
}) => {
  const campaign = useOptionalCampaign();
  const isCloudCampaign = Boolean(
    campaign?.isAuthenticated && !campaign.isLocalSandbox && campaign.galaxyId
  );

  if (systemEmpire) {
    const isCapital = systemEmpire.homeworldSystemId === selectedSystem.id;
    const systemPlanetKeys = (systemEmpire.claimedPlanetKeys || []).filter((k) =>
      k.startsWith(`${selectedSystem.id}_`)
    );

    return (
      <section className="pt-3 border-t border-line flex flex-col gap-2.5 text-xs font-mono">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="size-2.5 rounded-full shrink-0"
              style={{ backgroundColor: systemEmpire.color }}
            />
            <div className="min-w-0">
              <div className="font-sans font-semibold text-ink truncate">
                {systemEmpire.name}
              </div>
              <div className="text-[10px] text-ink-3 truncate">
                {systemEmpire.phenotype.name} Civilization
              </div>
            </div>
          </div>
          <Badge tone={isCapital ? 'accent' : 'signal'} variant="soft" className="shrink-0">
            {isCapital ? 'Capital' : 'Outpost'}
          </Badge>
        </div>

        <div
          className={`grid ${populationSummary?.hasColonies ? 'grid-cols-3' : 'grid-cols-2'} gap-2 p-2 rounded-sm bg-surface-2 border border-line`}
        >
          <TelemetryStat
            size="sm"
            label="Realm Size"
            value={systemEmpire.claimedSystemIds.length}
            unit="systems"
          />
          <TelemetryStat
            size="sm"
            label="Homeworld"
            value={systemEmpire.homeworldName}
          />
          {populationSummary?.hasColonies && (
            <TelemetryStat
              size="sm"
              label="System Pop"
              tone="accent"
              value={
                populationSummary.isLoading && populationSummary.total === 0
                  ? '…'
                  : populationSummary.formatted
              }
            />
          )}
        </div>

        {systemEmpire.government && (
          <div className="flex flex-col gap-1.5">
            <div className="text-[11px] text-ink font-sans font-medium">
              {systemEmpire.government.name}
            </div>
            {systemEmpire.ethics && systemEmpire.ethics.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {systemEmpire.ethics.map((eth) => (
                  <Badge key={eth.id} variant="outline" title={eth.description}>
                    {eth.name}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        )}

        {systemPlanetKeys.length > 0 && (
          <div className="p-2 rounded-sm bg-surface-2 border border-line space-y-1.5">
            <div className="zk-label">Imperial Colonies ({systemPlanetKeys.length})</div>
            {systemPlanetKeys.map((k) => {
              const parsed = parsePlanetKey(k);
              const des = systemEmpire.planetDesignations?.[k] || 'Colony';
              const popEntry = colonyPopulations?.get(k);
              return (
                <div key={k} className="space-y-1 py-0.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-ink truncate">
                      {parsed.label || parsed.planetRole.toUpperCase()}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {popEntry && (
                        <span className="zk-num text-[10px] text-ink-2">
                          {popEntry.formatted}
                        </span>
                      )}
                      <Badge tone="signal" variant="soft">
                        {des}
                      </Badge>
                    </div>
                  </div>
                  {popEntry?.colony && (
                    <ColonyEfficiencyBar colony={popEntry.colony} variant="compact" />
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="flex items-center gap-2">
          {activeEmpire && activeEmpire.id !== systemEmpire.id && (
            <Button
              variant="secondary"
              size="sm"
              icon={<Flag />}
              onClick={() => onClaimToggle(selectedSystem)}
              className="flex-1"
            >
              Claim for {activeEmpire.name}
            </Button>
          )}
          {activeEmpire && activeEmpire.id === systemEmpire.id && !isCapital && (
            <Button
              variant="danger"
              size="sm"
              icon={<Trash2 />}
              onClick={() => onClaimToggle(selectedSystem)}
              className="flex-1"
            >
              Relinquish Claim
            </Button>
          )}
        </div>

        {isCloudCampaign && activeEmpire && (
          <DiplomacyIntelPanel
            galaxyId={campaign?.galaxyId ?? null}
            activeEmpireId={activeEmpire.id}
            rivalEmpire={
              activeEmpire.id !== systemEmpire.id
                ? { id: systemEmpire.id, name: systemEmpire.name, color: systemEmpire.color }
                : undefined
            }
            isLocalSandbox={campaign?.isLocalSandbox ?? true}
          />
        )}
      </section>
    );
  }

  return (
    <section className="pt-3 border-t border-line flex flex-col gap-2 text-xs font-mono">
      <div className="flex items-center justify-between">
        <span className="zk-label flex items-center gap-1.5">
          <Shield className="size-3 text-ink-3" aria-hidden />
          Sovereignty
        </span>
        <span className="text-[10px] text-ink-3">Unclaimed</span>
      </div>

      {selectedSystem.candidateHabitable ? (
        <>
          <p className="text-[11px] text-ok font-sans leading-relaxed">
            Habitable world or biosphere detected
            {selectedSystem.habitableTypes && selectedSystem.habitableTypes.length > 0
              ? ` (${selectedSystem.habitableTypes.join(', ')})`
              : ''}
            .
          </p>
          <Button
            variant="secondary"
            size="sm"
            icon={<Crown />}
            onClick={() => onOpenSpawnEmpireModal(selectedSystem)}
            className="w-full"
          >
            Spawn Empire Capital
          </Button>
        </>
      ) : (
        <p className="text-[11px] text-ink-3 font-sans leading-relaxed">
          Uninhabited deep space. Claim as an outpost via{' '}
          <kbd className="px-1 rounded-xs border border-line text-ink">Shift+Click</kbd>.
        </p>
      )}

      {activeEmpire && (
        <Button
          variant="ghost"
          size="sm"
          icon={<Flag />}
          onClick={() => onClaimToggle(selectedSystem)}
          className="w-full"
        >
          Claim for {activeEmpire.name}
        </Button>
      )}
    </section>
  );
};
