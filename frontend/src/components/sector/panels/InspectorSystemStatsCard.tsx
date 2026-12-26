import React from 'react';
import { Atom, Check, Copy, Edit3, Trash2 } from 'lucide-react';
import type { SectorHexSystem } from '../../../core/data/sectorData';
import { isBlackHoleStar } from '../../../core/data/sectorHelpers';
import { isNonMainSequenceSystem } from '../../../core/generation/sectorFilters';
import { getProceduralStarSpriteDataUrl } from '../../../core/rendering/starPortraitRenderer';
import { Badge, Button, TelemetryStat } from '../../ui';
import { BlackHoleIcon } from '../../ui/BlackHoleIcon';
import type { SystemPopulationSummary } from './useSystemColonyPopulations';

export interface InspectorSystemStatsCardProps {
  selectedSystem: SectorHexSystem;
  copiedId: boolean;
  biosphereDisplay: string;
  populationSummary?: SystemPopulationSummary;
  onCopyId: (id: string) => void;
  onLaunchSystemGenerator: (sys: SectorHexSystem) => void;
  onOpenSystemEditor: (sys: SectorHexSystem) => void;
  onDeleteSystem: (sys: SectorHexSystem) => void;
}

export const InspectorSystemStatsCard: React.FC<InspectorSystemStatsCardProps> = ({
  selectedSystem,
  copiedId,
  biosphereDisplay,
  populationSummary,
  onCopyId,
  onLaunchSystemGenerator,
  onOpenSystemEditor,
  onDeleteSystem,
}) => {
  const isMultiple = selectedSystem.nStars > 1;
  const totalLuminosity = (() => {
    const stars = selectedSystem.sysResult?.hierarchy?.stars;
    if (stars && stars.length > 0) {
      const sum = stars.reduce(
        (acc, st) => acc + (typeof st.lumNum === 'number' ? st.lumNum : 0),
        0
      );
      return +sum.toFixed(3);
    }
    if (selectedSystem.primaryStar) {
      const sum =
        (selectedSystem.primaryStar.lumNum || 0) +
        (selectedSystem.companionStars || []).reduce(
          (acc, st) => acc + (typeof st.lumNum === 'number' ? st.lumNum : 0),
          0
        );
      return +sum.toFixed(3);
    }
    return selectedSystem.lumLsun;
  })();

  return (
    <div className="flex flex-col gap-3">
      {/* 2x2 Primary Telemetry */}
      <div className="grid grid-cols-2 gap-3 p-3 rounded-sm bg-surface-2 border border-line">
        <TelemetryStat
          size="sm"
          label="Total Mass"
          value={
            selectedSystem.mass >= 100000
              ? selectedSystem.mass.toLocaleString()
              : selectedSystem.mass.toFixed(3)
          }
          unit="M☉"
          tone="accent"
          hint={`Star A: ${
            selectedSystem.primaryMass >= 100000
              ? selectedSystem.primaryMass.toLocaleString()
              : selectedSystem.primaryMass.toFixed(3)
          } M☉`}
        />
        <TelemetryStat
          size="sm"
          label="Age"
          value={selectedSystem.age.toFixed(2)}
          unit="Gyr"
        />
        <TelemetryStat
          size="sm"
          label="Metallicity [Fe/H]"
          value={
            selectedSystem.metallicity > 0
              ? `+${selectedSystem.metallicity.toFixed(2)}`
              : selectedSystem.metallicity.toFixed(2)
          }
          unit="dex"
        />
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className="zk-label">System ID</span>
            <button
              type="button"
              onClick={() => onCopyId(selectedSystem.id)}
              className="text-ink-3 hover:text-ink cursor-pointer"
              title="Copy deterministic ID"
            >
              {copiedId ? (
                <Check className="size-3 text-ok" />
              ) : (
                <Copy className="size-3" />
              )}
            </button>
          </div>
          <div className="zk-num text-xs text-ink mt-1 truncate" title={selectedSystem.id}>
            {selectedSystem.id}
          </div>
        </div>
      </div>

      {/* Primary Action Buttons */}
      <div className="flex flex-col gap-1.5">
        <Button
          variant="primary"
          size="md"
          icon={<Atom />}
          kbd="PgDn"
          onClick={() => onLaunchSystemGenerator(selectedSystem)}
          className="w-full"
        >
          Open Star System
        </Button>
        <div className="flex gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            icon={<Edit3 />}
            onClick={() => onOpenSystemEditor(selectedSystem)}
            className="flex-1"
          >
            Edit System &amp; Planets
          </Button>
          <Button
            variant="danger"
            size="sm"
            iconOnly
            icon={<Trash2 />}
            onClick={() => onDeleteSystem(selectedSystem)}
            aria-label="Delete system"
            title="Delete this star system from sector"
          />
        </div>
      </div>

      {/* Detailed Stellar Hierarchy & Biosphere Table */}
      <section className="pt-3 border-t border-line flex flex-col gap-1.5 text-[11px] font-mono">
        <div className="flex items-center justify-between pb-1">
          <span className="zk-label">Stellar Hierarchy</span>
          <Badge tone="signal">
            {selectedSystem.archName.replace(/\s*\(.*\)/g, '')}
          </Badge>
        </div>

        <div className="flex items-center justify-between py-1 border-b border-line">
          <span className="text-ink-3">Primary Star</span>
          <span className="zk-num text-ink">
            {selectedSystem.primaryClass} · {selectedSystem.primaryMass.toFixed(3)} M☉
          </span>
        </div>

        {selectedSystem.companionStars.length > 0 && (
          <div className="flex items-start justify-between py-1 border-b border-line gap-2">
            <span className="text-ink-3">Companions</span>
            <div className="text-right text-ink-2 space-y-1">
              {selectedSystem.companionStars.map((cs) => {
                const isBH = isBlackHoleStar({ spectralType: cs.spectralType });
                return (
                  <div key={cs.label} className="flex items-center justify-end gap-1.5 zk-num">
                    {isBH ? (
                      <BlackHoleIcon isSupermassive={cs.mass > 999999} size={14} />
                    ) : (
                      <img
                        src={getProceduralStarSpriteDataUrl(cs, 40)}
                        alt=""
                        className="size-3.5 shrink-0"
                      />
                    )}
                    <span>
                      {cs.label}: {cs.spectralType} {cs.mass.toFixed(3)} M☉
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between py-1 border-b border-line">
          <span className="text-ink-3">Luminosity</span>
          <span className="zk-num text-ink">{totalLuminosity} L☉</span>
        </div>

        {!isMultiple && (
          <>
            <div className="flex items-center justify-between py-1 border-b border-line">
              <span className="text-ink-3">Effective Temp</span>
              <span className="zk-num text-ink">{Math.round(selectedSystem.teff)} K</span>
            </div>
            <div className="flex items-center justify-between py-1 border-b border-line">
              <span className="text-ink-3">Evolutionary State</span>
              <span className="text-signal">
                {selectedSystem.isRemnant
                  ? selectedSystem.remnantType || 'Remnant'
                  : selectedSystem.primaryStar?.category ||
                    selectedSystem.sysResult?.hierarchy?.stars?.[0]?.category ||
                    (isNonMainSequenceSystem(selectedSystem)
                      ? 'Non-Main Sequence'
                      : 'Main Sequence')}
              </span>
            </div>
          </>
        )}

        <div className="flex items-center justify-between py-1 border-b border-line">
          <span className="text-ink-3">Bodies</span>
          <span className="zk-num text-ink">
            {selectedSystem.planetCount} planets · {selectedSystem.beltCount} belts
          </span>
        </div>

        <div className="flex items-center justify-between py-1 border-b border-line">
          <span className="text-ink-3">Biospheres</span>
          <span className={biosphereDisplay !== '<none>' ? 'text-ok font-medium' : 'text-ink-3'}>
            {biosphereDisplay}
          </span>
        </div>

        <div className="flex items-center justify-between py-1">
          <span className="text-ink-3">Population</span>
          <span
            className={
              populationSummary?.hasColonies ? 'zk-num text-accent font-medium' : 'text-ink-3'
            }
          >
            {populationSummary?.hasColonies
              ? populationSummary.isLoading && populationSummary.total === 0
                ? 'Calculating…'
                : populationSummary.formatted
              : 'Uninhabited'}
          </span>
        </div>
      </section>
    </div>
  );
};
