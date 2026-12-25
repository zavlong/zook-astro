import React from 'react';
import { ChevronDown, ChevronUp, CheckCircle2, Sparkles } from 'lucide-react';
import type { SpecimenSpecies } from '../../../../core/data/botanicalSpecimenData';
import type { GoldbergPlanetaryTile } from '../goldbergTileGrid';
import { BotanicalSpecimenPlate } from '../BotanicalSpecimenPlate';
import { Badge, Button } from '../../../ui';

interface EcosystemSpeciesRowProps {
  species: SpecimenSpecies;
  isFungiTab: boolean;
  activeTile?: GoldbergPlanetaryTile | null;
  isExpanded: boolean;
  compact?: boolean;
  onToggleExpand: (id: string) => void;
  onGenerateAiImage?: (species: SpecimenSpecies) => void;
}

export const EcosystemSpeciesRow: React.FC<EcosystemSpeciesRowProps> = ({
  species,
  isFungiTab,
  activeTile,
  isExpanded,
  compact = false,
  onToggleExpand,
  onGenerateAiImage,
}) => {
  const isNativeToActive = Boolean(
    activeTile &&
      (species.nativeBiomeIds.includes(activeTile.biomeId) ||
        (activeTile.secondaryBiomeId
          ? species.nativeBiomeIds.includes(activeTile.secondaryBiomeId)
          : false))
  );

  const heightLabel =
    species.averageHeightM < 0.1
      ? `${(species.averageHeightM * 100).toFixed(1)}cm crust`
      : `${species.averageHeightM}m tall`;

  if (compact) {
    return (
      <div
        className={`rounded-sm border transition-colors ${
          isNativeToActive
            ? 'border-accent/50 bg-accent-soft/30'
            : 'border-line bg-surface-2/60 hover:bg-surface-3/40'
        }`}
      >
        <button
          type="button"
          onClick={() => onToggleExpand(species.id)}
          className="w-full p-2.5 flex items-center gap-2.5 text-left cursor-pointer"
        >
          <BotanicalSpecimenPlate species={species} size="thumb" interactive={false} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-xs text-ink truncate">{species.commonName}</span>
              {isNativeToActive && <Badge tone="accent" variant="soft">Native</Badge>}
            </div>
            <div className="text-[11px] italic font-serif text-ink-2 truncate">
              {species.scientificName}
            </div>
            <div className="flex items-center gap-2 mt-1 text-[10px] text-ink-3 font-mono zk-num">
              <span
                className="size-2.5 rounded-full border border-line-strong shrink-0"
                style={{ backgroundColor: species.pigmentColorHex }}
              />
              <span>{species.growthForm}</span>
              <span>•</span>
              <span>{heightLabel}</span>
            </div>
          </div>
          {isExpanded ? (
            <ChevronUp className="size-4 text-ink-2 shrink-0" />
          ) : (
            <ChevronDown className="size-4 text-ink-3 shrink-0" />
          )}
        </button>

        {isExpanded && (
          <div className="px-2.5 pb-3 pt-2 border-t border-line flex flex-col gap-2.5 text-[11px]">
            <div className="flex gap-2.5 items-start">
              <div className="w-28 shrink-0">
                <BotanicalSpecimenPlate species={species} size="card" interactive />
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="text-ink-2 leading-relaxed">{species.description}</p>
                <div className="text-[10px] font-mono text-ink-3">
                  Polymer: <span className="text-ink">{species.structuralPolymer}</span>
                </div>
                <div className="text-[10px] font-mono text-ink-3">
                  Canopy: <span className="text-ink zk-num">{species.canopyCoveragePct}%</span>
                </div>
              </div>
            </div>

            {species.adaptations.length > 0 && (
              <ul className="space-y-1">
                {species.adaptations.map((adapt, aIdx) => (
                  <li key={aIdx} className="flex items-start gap-1.5 text-ink-2">
                    <CheckCircle2 className="size-3 text-ok shrink-0 mt-0.5" />
                    <span>{adapt}</span>
                  </li>
                ))}
              </ul>
            )}

            {onGenerateAiImage && (
              <Button
                variant="secondary"
                size="xs"
                icon={<Sparkles className="text-accent" />}
                onClick={() => onGenerateAiImage(species)}
              >
                Generate AI Specimen Art
              </Button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <tr
        onClick={() => onToggleExpand(species.id)}
        className={`cursor-pointer transition-colors ${
          isNativeToActive
            ? 'bg-accent-soft/25 hover:bg-accent-soft/40 border-l-2 border-l-accent'
            : 'hover:bg-surface-3/40'
        }`}
      >
        <td className="py-2 px-3">
          <div className="flex items-center gap-2.5">
            <BotanicalSpecimenPlate species={species} size="thumb" interactive />
            <div>
              <div className="flex items-center gap-1.5 font-semibold text-ink">
                <span>{species.commonName}</span>
                {isNativeToActive && <Badge tone="accent" variant="soft">Native</Badge>}
              </div>
              <div className="text-[10px] italic font-serif text-ink-2">{species.scientificName}</div>
              <Badge tone="neutral" variant="outline" className="mt-0.5">
                {species.growthForm}
              </Badge>
            </div>
          </div>
        </td>

        <td className="py-2.5 px-3">
          <div className="flex items-center gap-1.5">
            <span
              className="size-3.5 rounded-full border border-line-strong shrink-0"
              style={{ backgroundColor: species.pigmentColorHex }}
            />
            <div>
              <span className="font-mono font-medium text-ink block text-[10px] zk-num">
                {species.pigmentColorHex.toUpperCase()}
              </span>
              <span className="text-[10px] text-ink-3 line-clamp-1" title={species.pigmentName}>
                {species.pigmentName.split('(')[0].trim()}
              </span>
            </div>
          </div>
        </td>

        <td className="py-2.5 px-3">
          <div className="font-mono font-medium text-ink zk-num">
            {heightLabel}{' '}
            <span className="text-ink-3 font-normal">× {species.averageSpreadM}m</span>
          </div>
          <span className="text-[10px] text-ink-3 block truncate max-w-[140px]" title={species.structuralPolymer}>
            {species.structuralPolymer}
          </span>
        </td>

        <td className="py-2.5 px-3 text-ink-2 max-w-[160px]">
          <span className="line-clamp-2 text-[10px]" title={species.reproductionMethod}>
            {species.reproductionMethod}
          </span>
        </td>

        <td className="py-2.5 px-3">
          <div className="flex flex-wrap gap-1 max-w-[200px]">
            {species.nativeBiomeNames.map((bName, idx) => {
              const bId = species.nativeBiomeIds[idx];
              const isMatch = Boolean(
                activeTile &&
                  (bId === activeTile.biomeId ||
                    (activeTile.secondaryBiomeId && bId === activeTile.secondaryBiomeId))
              );
              return (
                <Badge key={bName} tone={isMatch ? (isFungiTab ? 'signal' : 'ok') : 'neutral'} variant={isMatch ? 'soft' : 'outline'}>
                  {bName}
                </Badge>
              );
            })}
          </div>
        </td>

        <td className="py-2.5 px-3 text-right">
          <Button
            variant="ghost"
            size="xs"
            iconOnly
            aria-label={isExpanded ? 'Collapse details' : 'Expand details'}
            icon={isExpanded ? <ChevronUp /> : <ChevronDown />}
          />
        </td>
      </tr>

      {isExpanded && (
        <tr className="bg-surface-1 border-b border-line">
          <td colSpan={6} className="p-4 pl-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-start">
              <div className="w-full max-w-[230px]">
                <span className="zk-label block mb-1">
                  {isFungiTab ? 'Mycological Specimen Plate' : 'Botanical Specimen Plate'}
                </span>
                <BotanicalSpecimenPlate species={species} size="card" interactive />
                {onGenerateAiImage && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full mt-2"
                    icon={<Sparkles className="text-accent" />}
                    onClick={(e) => {
                      e.stopPropagation();
                      onGenerateAiImage(species);
                    }}
                  >
                    Generate AI Image
                  </Button>
                )}
              </div>

              <div className="md:col-span-2 space-y-2.5">
                <div>
                  <span className="zk-label block mb-0.5">Field Note & Ecological Niche</span>
                  <p className="text-ink-2 text-xs leading-relaxed">{species.description}</p>
                </div>

                <div>
                  <span className="zk-label block mb-1">Key Physiological Adaptations</span>
                  <ul className="space-y-1">
                    {species.adaptations.map((adapt, aIdx) => (
                      <li key={aIdx} className="flex items-center gap-1.5 text-ink-2 text-[11px]">
                        <CheckCircle2 className="size-3 text-ok shrink-0" />
                        <span>{adapt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="bg-surface-2 p-3 rounded-sm border border-line space-y-2.5 text-[11px]">
                <div>
                  <span className="zk-label block">
                    {isFungiTab ? 'Mycelial Abundance' : 'Canopy Abundance'}
                  </span>
                  <div className="flex items-center gap-2 mt-1">
                    <div className="w-full bg-surface-3 h-1.5 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{ width: `${species.canopyCoveragePct}%` }}
                      />
                    </div>
                    <span className="font-mono font-medium text-ink shrink-0 zk-num">
                      {species.canopyCoveragePct}%
                    </span>
                  </div>
                </div>
                <div>
                  <span className="zk-label block">Structural Material</span>
                  <span className="text-ink font-medium block truncate">{species.structuralPolymer}</span>
                </div>
                <div>
                  <span className="zk-label block">
                    {isFungiTab ? 'Trophic Strategy' : 'Light Absorption'}
                  </span>
                  <span className="text-ink font-medium block truncate">{species.trophicType}</span>
                </div>
                <div>
                  <span className="zk-label block">Reproduction</span>
                  <span className="text-ink-2 text-[10px] block leading-tight">{species.reproductionMethod}</span>
                </div>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
};
