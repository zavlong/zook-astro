/**
 * Biosphere / Xenobiology Summary and Magnetosphere / Dynamo sections for
 * PlanetDossierModal.
 */

import React from 'react';
import { ArrowRight, Compass, RefreshCw, Sparkles, Sprout } from 'lucide-react';
import { formatSolventName } from '../../../core/astrophysics/classifier';
import type {
  PlanetaryEcosystemSummary,
  PlanetaryFungiSummary,
} from '../../../core/data/botanicalSpecimenData';
import type {
  RealisticHydrosphere,
  RealisticMagneticField,
  RealisticMoon,
} from '../../../types/astrophysics';
import { Badge, Button, TelemetryStat } from '../../ui';
import type { RealisticPlanetBody } from '../types';

export const PlanetDossierBiosphere: React.FC<{
  hydro: RealisticHydrosphere | null | undefined;
  magField: RealisticMagneticField | undefined;
  sysAge: number;
  isMoon: boolean;
  activeMoon: RealisticMoon | null;
  hostPlanet: RealisticPlanetBody;
  isEcosystemLoading: boolean;
  planetEcosystem: PlanetaryEcosystemSummary | null;
  planetFungi: PlanetaryFungiSummary | null;
  onOpenAiGenBiosphere: () => void;
  onSwitchToSurfaceTab: () => void;
}> = ({
  hydro,
  magField,
  sysAge,
  isMoon,
  activeMoon,
  hostPlanet,
  isEcosystemLoading,
  planetEcosystem,
  planetFungi,
  onOpenAiGenBiosphere,
  onSwitchToSurfaceTab,
}) => {
  const hasBiosphere =
    Boolean(hydro?.biosphere) &&
    hydro?.biosphere !== 'Barren / Sterile' &&
    hydro?.biosphere !== 'None';

  return (
    <>
      {hasBiosphere && hydro && (
        <section className="zk-panel p-3.5 flex flex-col gap-2.5 border-ok/40">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="zk-label flex items-center gap-1.5 text-ok">
              <Sprout className="size-3.5" />
              Biosphere &amp; Evolutionary Complexity
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="xs"
                onClick={onOpenAiGenBiosphere}
                icon={<Sparkles className="size-3 text-accent" />}
              >
                AI Biosphere
              </Button>
              <Badge tone="ok">
                {sysAge >= 3.0 ? 'Multicellular Life' : 'Unicellular Life'}
              </Badge>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-surface-2 p-2.5 rounded-sm border border-line">
            <div>
              <span className="zk-label block">Evolutionary Stage</span>
              <span className="text-[12px] font-medium text-ok">
                {sysAge >= 3.0 ? 'Multicellular' : 'Unicellular (Microbial)'}
              </span>
            </div>
            <TelemetryStat
              label="Evolution Age"
              value={`${sysAge.toFixed(2)} Gyr`}
              hint={sysAge >= 3.0 ? '>= 3.0 Gyr' : '< 3.0 Gyr'}
            />
            <div>
              <span className="zk-label block">Biochemistry Solvent</span>
              <span className="text-[12px] font-medium text-signal">
                {formatSolventName(hydro.solvent)}
              </span>
            </div>
          </div>

          <div className="p-2.5 bg-ok/10 border border-ok/30 rounded-sm">
            <span className="zk-label block mb-0.5">Ecosystem Summary</span>
            <p className="text-[12px] text-ink leading-relaxed">{hydro.biosphere}</p>
          </div>

          {isEcosystemLoading ? (
            <div className="bg-surface-2 p-3 rounded-sm border border-line flex items-center gap-2 text-[12px] text-ink-2">
              <RefreshCw className="size-3.5 text-ok animate-spin" />
              <span>Synthesizing native xenobiology &amp; flora profile...</span>
            </div>
          ) : planetEcosystem &&
            planetFungi &&
            (planetEcosystem.hasPlantLife || planetFungi.hasFungi) ? (
            <div className="bg-surface-2 p-3 rounded-sm border border-line space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-ok flex items-center gap-1.5">
                  <Sprout className="size-3.5" />
                  Indigenous Biosphere Species
                </span>
                <div className="flex items-center gap-1.5">
                  <Badge tone="ok">
                    <span className="zk-num">{planetEcosystem.totalSpeciesCount} Flora</span>
                  </Badge>
                  <Badge tone="signal">
                    <span className="zk-num">{planetFungi.totalSpeciesCount} Fungi</span>
                  </Badge>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                <div>
                  <span className="zk-label block">Dominant Pigment</span>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span
                      className="size-2.5 rounded-full border border-line-strong shrink-0"
                      style={{ backgroundColor: planetEcosystem.dominantPigmentHex }}
                    />
                    <span className="text-ink font-medium truncate">
                      {planetEcosystem.dominantPigment.split('(')[0].trim()}
                    </span>
                  </div>
                </div>
                <div>
                  <span className="zk-label block">Phototrophy</span>
                  <span className="text-ok font-medium block truncate mt-0.5">
                    {planetEcosystem.photosynthesisType}
                  </span>
                </div>
                <div>
                  <span className="zk-label block">
                    {planetEcosystem.isMulticellular ? 'Canopy Height' : 'Flora Profile'}
                  </span>
                  <span className="text-signal font-medium zk-num block mt-0.5">
                    {planetEcosystem.isMulticellular
                      ? `Up to ${planetEcosystem.canopyHeightRangeM.max}m`
                      : 'Soil Crust (<5cm)'}
                  </span>
                </div>
                <div>
                  <span className="zk-label block">Structure</span>
                  <span className="text-accent font-medium block truncate mt-0.5">
                    {planetEcosystem.structuralBase}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-line text-[11px]">
                <span className="text-ink-2 zk-num">
                  {planetEcosystem.isMulticellular
                    ? `Gravity-scaled morphology (${(isMoon && activeMoon ? activeMoon.gravityG : hostPlanet.gravityG).toFixed(2)}g)`
                    : 'Unicellular autotrophs forming colored biofilms'}
                </span>
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={onSwitchToSurfaceTab}
                  icon={<ArrowRight className="size-3" />}
                >
                  Inspect Ecosystem
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      )}

      {magField && (
        <section className="zk-panel p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <span className="zk-label flex items-center gap-1.5 text-signal">
              <Compass className="size-3.5" />
              Magnetosphere &amp; Dynamo
            </span>
            <Badge tone={magField.hasActiveDynamo ? 'signal' : 'neutral'}>
              {magField.hasActiveDynamo ? 'Active Dynamo' : 'Extinct / Inactive'}
            </Badge>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-surface-2 p-2.5 rounded-sm border border-line">
            <TelemetryStat
              label="Surface Field"
              value={magField.surfaceFieldGauss >= 0.01 ? `${magField.surfaceFieldGauss} G` : '< 0.01 G'}
              hint={
                magField.surfaceFieldMicroTesla >= 0.1
                  ? `${magField.surfaceFieldMicroTesla} uT`
                  : '< 0.1 uT'
              }
            />
            <TelemetryStat
              label="Magnetic Moment"
              tone="accent"
              value={
                magField.magneticMomentEarth >= 0.01
                  ? `${magField.magneticMomentEarth} M⊕`
                  : '< 0.01 M⊕'
              }
            />
            <TelemetryStat
              label="Magnetopause"
              tone="accent"
              value={
                magField.hasActiveDynamo
                  ? `${Math.round(
                      magField.magnetopauseRadiusRp *
                        (isMoon && activeMoon ? activeMoon.radiusKm : hostPlanet.radiusEarth * 6371)
                    ).toLocaleString()} km`
                  : 'None'
              }
            />
            <TelemetryStat
              label="Radiation"
              tone={
                magField.radiationLevel === 'Minimal'
                  ? 'ok'
                  : magField.radiationLevel === 'Moderate'
                    ? 'warn'
                    : 'danger'
              }
              value={magField.radiationLevel}
              hint={`${magField.shieldingEfficiencyPct}% shielded`}
            />
          </div>

          <div className="grid grid-cols-2 gap-2 text-[12px]">
            <div className="bg-surface-2 p-2 rounded-sm border border-line">
              <span className="zk-label block">Core &amp; Dynamo</span>
              <span className="text-ink font-medium">{magField.dynamoStatus}</span>
            </div>
            <div className="bg-surface-2 p-2 rounded-sm border border-line">
              <span className="zk-label block">Aurorae</span>
              <span className="text-signal font-medium">{magField.auroraDescription}</span>
            </div>
          </div>

          <p className="p-2.5 bg-surface-2 border border-line rounded-sm text-[12px] text-ink-2 leading-relaxed">
            {magField.biosphereImplication}
          </p>
        </section>
      )}
    </>
  );
};
