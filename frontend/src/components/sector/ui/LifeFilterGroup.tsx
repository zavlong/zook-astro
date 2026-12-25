import React from 'react';
import { Filter, X } from 'lucide-react';
import {
  LIFE_FILTER_CATEGORIES,
  type LifeFilterLogic,
  type SectorFilterCategory,
} from '../../../core/generation/sectorFilters';
import { Button, Badge } from '../../ui';

export const LIFE_FILTER_OPTIONS: Array<{
  id: SectorFilterCategory;
  label: string;
  title: string;
}> = [
  {
    id: 'water-world',
    label: 'Water',
    title: 'Systems with liquid-water (H2O / aqueous brine) worlds or moons',
  },
  {
    id: 'ammonia-world',
    label: 'Ammonia',
    title: 'Systems with Cryo-Ammonia (NH3-H2O) worlds or moons',
  },
  {
    id: 'multicellular',
    label: 'Multicellular',
    title: 'Systems harboring worlds or moons with active multicellular biospheres',
  },
  {
    id: 'terrestrial-life',
    label: 'Terrestrial',
    title: 'Systems harboring worlds or moons with active land-based terrestrial life',
  },
];

export interface LifeFilterGroupProps {
  activeFilterCats: Set<SectorFilterCategory>;
  lifeFilterLogic: LifeFilterLogic;
  onToggleFilterCat: (id: SectorFilterCategory) => void;
  onChangeLifeFilterLogic: (logic: LifeFilterLogic) => void;
  standalone?: boolean;
  matchingCount?: number;
  totalCount?: number;
  onClear?: () => void;
}

export const LifeFilterGroup: React.FC<LifeFilterGroupProps> = React.memo(
  ({
    activeFilterCats,
    lifeFilterLogic,
    onToggleFilterCat,
    onChangeLifeFilterLogic,
    standalone = false,
    matchingCount = 0,
    totalCount = 0,
    onClear,
  }) => {
    const hasActiveLifeFilter = LIFE_FILTER_CATEGORIES.some((cat) =>
      activeFilterCats.has(cat)
    );

    const logicToggle = (
      <div
        className="inline-flex items-center rounded-xs border border-line-strong bg-surface-2 p-0.5 text-[10px] font-mono shrink-0"
        role="group"
        aria-label="Life filter logic"
      >
        <button
          type="button"
          onClick={() => onChangeLifeFilterLogic('and')}
          aria-pressed={lifeFilterLogic === 'and'}
          className="px-1.5 py-0.5 rounded-[3px] text-ink-2 aria-pressed:bg-surface-3 aria-pressed:text-ok cursor-pointer"
        >
          AND
        </button>
        <button
          type="button"
          onClick={() => onChangeLifeFilterLogic('or')}
          aria-pressed={lifeFilterLogic === 'or'}
          className="px-1.5 py-0.5 rounded-[3px] text-ink-2 aria-pressed:bg-surface-3 aria-pressed:text-accent cursor-pointer"
        >
          OR
        </button>
      </div>
    );

    const chips = LIFE_FILTER_OPTIONS.map((f) => {
      const isSelected = activeFilterCats.has(f.id);
      return (
        <Button
          key={f.id}
          variant="ghost"
          size="xs"
          aria-pressed={isSelected}
          onClick={() => onToggleFilterCat(f.id)}
          title={f.title}
        >
          {f.label}
        </Button>
      );
    });

    if (standalone) {
      return (
        <div className="zk-overlay-panel p-1 flex items-center gap-1 flex-nowrap pointer-events-auto">
          <span className="zk-label px-1.5 inline-flex items-center gap-1 shrink-0">
            <Filter className="size-3 text-ok" aria-hidden />
            Life
          </span>
          <Button
            variant="ghost"
            size="xs"
            aria-pressed={!hasActiveLifeFilter}
            onClick={() => onToggleFilterCat('all')}
          >
            All
          </Button>
          {logicToggle}
          {chips}
          {hasActiveLifeFilter && (
            <div className="flex items-center gap-1 pl-1 border-l border-line shrink-0">
              <Badge tone="ok" variant="soft" className="zk-num">
                {matchingCount}/{totalCount}
              </Badge>
              {onClear && (
                <Button
                  variant="ghost"
                  size="xs"
                  iconOnly
                  icon={<X />}
                  onClick={onClear}
                  aria-label="Clear life filters"
                />
              )}
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="flex items-center gap-1 flex-nowrap">
        {logicToggle}
        {chips}
      </div>
    );
  }
);

LifeFilterGroup.displayName = 'LifeFilterGroup';
