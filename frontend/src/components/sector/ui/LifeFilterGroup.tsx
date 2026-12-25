import React from 'react';
import { Filter, X } from 'lucide-react';
import {
  LIFE_FILTER_CATEGORIES,
  type LifeFilterLogic,
  type SectorFilterCategory,
} from '../../../core/generation/sectorFilters';

export const LIFE_FILTER_OPTIONS: Array<{
  id: SectorFilterCategory;
  label: string;
  color: string;
  title: string;
}> = [
  {
    id: 'water-world',
    label: 'Water',
    color: 'text-sky-400',
    title: 'Systems with liquid-water (H2O / aqueous brine) worlds or moons',
  },
  {
    id: 'ammonia-world',
    label: 'Ammonia',
    color: 'text-teal-300',
    title: 'Systems with Cryo-Ammonia (NH3-H2O) worlds or moons',
  },
  {
    id: 'multicellular',
    label: 'Multicellular',
    color: 'text-emerald-400',
    title: 'Systems harboring worlds or moons with active multicellular biospheres',
  },
  {
    id: 'terrestrial-life',
    label: 'Terrestrial',
    color: 'text-lime-400',
    title:
      'Systems harboring worlds or moons with active land-based terrestrial life and non-frozen land (majority rocky composition; excludes ocean worlds)',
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
    const activeLifeLabels = LIFE_FILTER_OPTIONS.filter((opt) =>
      activeFilterCats.has(opt.id)
    ).map((opt) => opt.label);
    const hasActiveLifeFilter = LIFE_FILTER_CATEGORIES.some((cat) =>
      activeFilterCats.has(cat)
    );
    const activeExprTooltip =
      activeLifeLabels.length > 1
        ? `Matching: ${activeLifeLabels.join(lifeFilterLogic === 'or' ? ' OR ' : ' AND ')}`
        : undefined;

    const logicToggle = (
      <div
        className="inline-flex items-center rounded border border-slate-700/80 bg-slate-900/90 p-0.5 text-[9px] font-bold leading-none"
        role="group"
        aria-label="Life filter logic"
        title={activeExprTooltip}
      >
        <button
          type="button"
          onClick={() => onChangeLifeFilterLogic('and')}
          title="Match systems satisfying ALL selected life filters"
          className={`px-1.5 py-0.5 rounded-[3px] transition cursor-pointer ${
            lifeFilterLogic === 'and'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          AND
        </button>
        <button
          type="button"
          onClick={() => onChangeLifeFilterLogic('or')}
          title="Match systems satisfying ANY selected life filter"
          className={`px-1.5 py-0.5 rounded-[3px] transition cursor-pointer ${
            lifeFilterLogic === 'or'
              ? 'bg-amber-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          OR
        </button>
      </div>
    );

    const chips = LIFE_FILTER_OPTIONS.map((f) => {
      const isSelected = activeFilterCats.has(f.id);
      const activeChipClass =
        lifeFilterLogic === 'or'
          ? 'bg-amber-600/90 text-white font-bold shadow border border-amber-400/50'
          : 'bg-emerald-600/90 text-white font-bold shadow border border-emerald-400/50';
      return (
        <button
          key={f.id}
          type="button"
          onClick={() => onToggleFilterCat(f.id)}
          title={activeExprTooltip && isSelected ? `${f.title} (${activeExprTooltip})` : f.title}
          className={`px-2 py-0.5 rounded text-[10px] transition cursor-pointer flex items-center gap-1 ${
            isSelected
              ? activeChipClass
              : 'text-slate-400 hover:text-white hover:bg-slate-800 border border-transparent'
          }`}
        >
          <span className={isSelected ? 'text-white' : f.color}>{f.label}</span>
          {isSelected && <span className="text-[9px] opacity-75 leading-none">&times;</span>}
        </button>
      );
    });

    if (standalone) {
      return (
        <div className="flex flex-wrap items-center gap-1 bg-slate-950/90 backdrop-blur-md px-2.5 py-1.5 rounded-xl border border-slate-800 shadow-xl text-xs font-mono w-fit pointer-events-auto">
          <span className="text-[10px] text-slate-400 uppercase mr-0.5 flex items-center gap-1">
            <Filter className="w-3 h-3 text-emerald-400" /> Life:
          </span>
          <button
            type="button"
            onClick={() => onToggleFilterCat('all')}
            className={`px-2 py-0.5 rounded text-[10px] transition cursor-pointer ${
              !hasActiveLifeFilter
                ? 'bg-cyan-600 text-white font-bold shadow'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
            title="Show all star systems"
          >
            All
          </button>
          {logicToggle}
          {chips}
          {hasActiveLifeFilter && (
            <div className="flex items-center gap-1.5 ml-1">
              <span
                className={`text-[9.5px] px-1.5 py-0.5 rounded font-bold border ${
                  lifeFilterLogic === 'or'
                    ? 'text-amber-300 bg-amber-950/70 border-amber-800/80'
                    : 'text-emerald-300 bg-emerald-950/70 border-emerald-800/80'
                }`}
                title={activeExprTooltip}
              >
                {matchingCount} / {totalCount}
              </span>
              {onClear && (
                <button
                  type="button"
                  onClick={onClear}
                  className="text-[9px] text-slate-400 hover:text-rose-300 bg-slate-900 hover:bg-slate-800 border border-slate-700/80 px-1.5 py-0.5 rounded transition flex items-center gap-0.5 cursor-pointer"
                  title="Clear life filters"
                >
                  <X className="w-2.5 h-2.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>
          )}
        </div>
      );
    }

    return (
      <div
        className="flex flex-wrap items-center gap-1 pl-1.5 pr-1 py-0.5 rounded-lg bg-emerald-950/25 border border-emerald-800/40"
        title={activeExprTooltip || 'Filter by life/habitability traits'}
      >
        <span className="text-[9.5px] text-emerald-400/90 uppercase font-semibold mr-0.5">
          Life
        </span>
        {logicToggle}
        {chips}
      </div>
    );
  }
);
