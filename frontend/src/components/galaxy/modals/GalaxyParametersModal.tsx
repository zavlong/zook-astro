import React from 'react';
import { Dices, RefreshCw } from 'lucide-react';
import {
  DEFAULT_GALAXY_CONFIG,
  GalaxyConfig,
  GalaxyMorphology,
} from '../../../core/data/galaxyData';
import { Button, GlassDrawer, Select, Slider, TextField } from '../../ui';

export const GALAXY_MORPHOLOGY_OPTIONS: Array<{
  value: GalaxyMorphology;
  label: string;
  desc: string;
}> = [
  { value: 'spiral', label: 'Grand Design Spiral', desc: 'Symmetric logarithmic arms & bright core' },
  { value: 'barred-spiral', label: 'Barred Spiral (SBb)', desc: 'Central stellar bar feeding spiral arms' },
  { value: 'elliptical', label: 'Elliptical (E0–E4)', desc: 'De Vaucouleurs spheroid, ancient stars' },
  { value: 'lenticular', label: 'Lenticular (S0)', desc: 'Spheroidal core with smooth gas-poor disk' },
  { value: 'ring', label: 'Collisional Ring', desc: 'Starburst outer ring around core' },
  { value: 'irregular', label: 'Irregular Clump', desc: 'Chaotic Magellanic starburst knots' },
  { value: 'empty', label: 'Empty Canvas', desc: 'Blank 50×50 grid to place sectors manually' },
];

export interface GalaxyParametersModalProps {
  showConfigModal: boolean;
  setShowConfigModal: (show: boolean) => void;
  showUI?: boolean;
  draftConfig: GalaxyConfig;
  setDraftConfig: React.Dispatch<React.SetStateAction<GalaxyConfig>>;
  onLiveCommit: (nextConfig: GalaxyConfig) => void;
  onRerollSeed: () => void;
}

/**
 * Live collapsible left GlassDrawer for galaxy astrophysics parameters.
 * Cheap updates commit immediately on release (`onCommit`) while keeping the 3D scene interactive.
 */
export const GalaxyParametersModal: React.FC<GalaxyParametersModalProps> = React.memo(({
  showConfigModal,
  setShowConfigModal,
  showUI = true,
  draftConfig,
  setDraftConfig,
  onLiveCommit,
  onRerollSeed,
}) => {
  const isSpiral =
    draftConfig.morphology === 'spiral' || draftConfig.morphology === 'barred-spiral';

  const patchAndCommit = (patch: Partial<GalaxyConfig>) => {
    const next = { ...draftConfig, ...patch };
    setDraftConfig(next);
    onLiveCommit(next);
  };

  const patchDraft = (patch: Partial<GalaxyConfig>) => {
    setDraftConfig((d) => ({ ...d, ...patch }));
  };

  const activeDesc =
    GALAXY_MORPHOLOGY_OPTIONS.find((m) => m.value === draftConfig.morphology)?.desc ?? '';

  return (
    <GlassDrawer
      side="left"
      eyebrow="Stage 01 · Galaxy"
      title="Galaxy parameters"
      open={showUI && showConfigModal}
      onOpenChange={setShowConfigModal}
      showHandle={showUI}
      handleLabel="Parameters"
      offsetBottom="calc(var(--zk-hud-inset) + var(--zk-toolbar-h) + 8px)"
      footer={
        <>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => patchAndCommit({ ...DEFAULT_GALAXY_CONFIG, seed: draftConfig.seed })}
          >
            Reset
          </Button>
          <Button
            variant="primary"
            size="sm"
            icon={<RefreshCw />}
            className="ml-auto"
            onClick={onRerollSeed}
          >
            Reroll
          </Button>
        </>
      }
    >
      <div data-tour="galaxy-params" className="flex flex-col gap-5">
        <section className="flex flex-col gap-3">
          <h3 className="zk-label">Structure</h3>
          <Select
            label="Morphology"
            size="sm"
            value={draftConfig.morphology}
            options={GALAXY_MORPHOLOGY_OPTIONS.map((m) => ({ value: m.value, label: m.label }))}
            hint={activeDesc}
            onChange={(morphology) => patchAndCommit({ morphology })}
          />
          {draftConfig.morphology === 'empty' && (
            <p className="text-[11px] text-ink-2 bg-surface-2 border border-line rounded-sm p-2.5 leading-relaxed">
              All 2,500 sectors start empty. Select any hex on the grid to populate it from the
              Sector Inspector or place a custom sector.
            </p>
          )}
          <div className="flex items-end gap-2">
            <TextField
              label="PRNG Seed"
              size="sm"
              type="number"
              value={String(draftConfig.seed)}
              onChange={(e) => {
                const seed = parseInt(e.target.value, 10) || 1;
                patchDraft({ seed });
              }}
              onBlur={() => onLiveCommit(draftConfig)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onLiveCommit(draftConfig);
              }}
              className="flex-1 zk-num"
            />
            <Button
              variant="secondary"
              size="sm"
              icon={<Dices />}
              onClick={() =>
                patchAndCommit({ seed: Math.floor(Math.random() * 90000) + 1000 })
              }
              title="Randomize seed"
            >
              Random
            </Button>
          </div>
        </section>

        {isSpiral && (
          <section className="flex flex-col gap-3.5 pt-4 border-t border-line">
            <h3 className="zk-label">Spiral Arm Mechanics</h3>
            <Slider
              label="Arm Count"
              min={2}
              max={6}
              step={1}
              value={draftConfig.armCount}
              onChange={(armCount) => patchDraft({ armCount })}
              onCommit={(armCount) => patchAndCommit({ armCount })}
            />
            <Slider
              label="Arm Winding"
              min={0.5}
              max={5.0}
              step={0.05}
              unit="×"
              value={draftConfig.armWinding}
              onChange={(armWinding) => patchDraft({ armWinding })}
              onCommit={(armWinding) => patchAndCommit({ armWinding })}
            />
            <Slider
              label="Arm Width"
              min={0.3}
              max={2.5}
              step={0.05}
              unit="×"
              value={draftConfig.armWidth ?? 1.0}
              onChange={(armWidth) => patchDraft({ armWidth })}
              onCommit={(armWidth) => patchAndCommit({ armWidth })}
            />
            <Slider
              label="Arm Strength"
              min={0.2}
              max={3.0}
              step={0.05}
              unit="×"
              value={draftConfig.armStrength ?? 1.0}
              onChange={(armStrength) => patchDraft({ armStrength })}
              onCommit={(armStrength) => patchAndCommit({ armStrength })}
            />
          </section>
        )}

        <section className="flex flex-col gap-3.5 pt-4 border-t border-line">
          <h3 className="zk-label">Scale &amp; Density</h3>
          <Slider
            label="Physical Radius"
            min={10}
            max={50}
            step={1}
            unit="kpc"
            value={draftConfig.radiusKpc}
            hint={
              draftConfig.radiusKpc === 50
                ? 'Fills entire 50×50 sector grid'
                : `Extends ${Math.round((draftConfig.radiusKpc / 50) * 100)}% of grid`
            }
            onChange={(radiusKpc) => patchDraft({ radiusKpc })}
            onCommit={(radiusKpc) => patchAndCommit({ radiusKpc })}
          />
          <Slider
            label="Density Scale"
            min={0.5}
            max={3.0}
            step={0.05}
            unit="×"
            value={draftConfig.overallDensityScale}
            hint={
              draftConfig.overallDensityScale > 1.2
                ? 'Overdensity overflow active'
                : 'Baseline stellar density'
            }
            onChange={(overallDensityScale) => patchDraft({ overallDensityScale })}
            onCommit={(overallDensityScale) => patchAndCommit({ overallDensityScale })}
          />
        </section>
      </div>
    </GlassDrawer>
  );
});

GalaxyParametersModal.displayName = 'GalaxyParametersModal';
