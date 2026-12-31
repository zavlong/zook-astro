import React from 'react';
import { Globe, Lock, Save } from 'lucide-react';
import type { PlanetEnvSeed } from '../../core/api/cellDesignerApi';
import { formatFixed, formatInt } from '../../core/utils/format';
import { cx } from '../../core/utils/cx';
import { Button } from '../ui';

export interface CellStageStatusBarProps {
  saveName: string;
  planetEnv: PlanetEnvSeed | null;
  isPublic: boolean;
  isSaving: boolean;
  onSaveNow: () => void;
  onTogglePublic: () => void;
}

/**
 * Compact header inside Biochemistry Lab showing active seed planet physics,
 * Save action, and "Publish to Codex & Gallery" toggle.
 */
export const CellStageStatusBar: React.FC<CellStageStatusBarProps> = ({
  saveName,
  planetEnv,
  isPublic,
  isSaving,
  onSaveNow,
  onTogglePublic,
}) => (
  <div className="mb-3 flex flex-col gap-2 rounded-sm border border-line bg-surface-2/60 p-2.5">
    <div className="flex items-center justify-between gap-2 min-w-0">
      <div className="min-w-0 flex-1">
        <span className="zk-label !text-[9px] block">Cell Stage Save</span>
        <p className="truncate font-display text-xs font-semibold text-ink">{saveName}</p>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <Button
          variant="ghost"
          size="xs"
          icon={<Save />}
          loading={isSaving}
          onClick={onSaveNow}
          aria-label="Save Cell Stage"
        >
          Save
        </Button>
        <button
          type="button"
          aria-pressed={isPublic}
          disabled={isSaving}
          onClick={onTogglePublic}
          title={
            isPublic
              ? 'Published to Codex & Community Showcase (click to make private)'
              : 'Publish to Codex & Gallery'
          }
          className={cx(
            'inline-flex items-center gap-1 h-6 px-2 rounded-sm border font-mono text-[10px] uppercase tracking-[0.04em] cursor-pointer transition-colors [&_svg]:size-3',
            isPublic
              ? 'border-signal/50 bg-signal/15 text-signal hover:bg-signal/20'
              : 'border-line bg-fill-1 text-ink-3 hover:text-ink hover:border-line-strong'
          )}
        >
          {isPublic ? <Globe aria-hidden /> : <Lock aria-hidden />}
          {isPublic ? 'Public' : 'Publish'}
        </button>
      </div>
    </div>

    {planetEnv && (
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-line pt-1.5 font-mono text-[10px] text-ink-2">
        <span className="capitalize text-signal">{planetEnv.solvent}</span>
        <span className="zk-num">{formatInt(Number(planetEnv.surfaceTempK) || 0)} K</span>
        <span className="zk-num">{formatFixed(Number(planetEnv.pressureAtm) || 1, 2)} atm</span>
        <span className="zk-num">{formatFixed(Number(planetEnv.gravityG) || 1, 2)} g</span>
        <span className="zk-num">
          {formatFixed(Number(planetEnv.radiationFlux ?? planetEnv.radiation) || 1, 2)} S⊕
        </span>
      </div>
    )}
  </div>
);
