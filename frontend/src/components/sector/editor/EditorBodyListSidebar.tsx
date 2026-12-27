import React from 'react';
import { ArrowUpDown, ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
} from '../../../core/data/starSystemData';
import { getPlanetVisualColor } from '../../../core/data/starSystemHelpers';
import { Button } from '../../ui';

interface EditorBodyListSidebarProps {
  zones: RealisticPlanetaryZone[];
  currentZone: RealisticPlanetaryZone | undefined;
  selectedZoneIdx: number;
  selectedBodyIdx: number;
  onSelectZone: (zIdx: number) => void;
  onSelectBody: (bIdx: number) => void;
  onAddPlanet: () => void;
  onAddBelt: () => void;
  onDeleteBody: (bIdx: number) => void;
  onMoveBody: (fromIdx: number, toIdx: number) => void;
  onSortByOrbit: () => void;
}

export const EditorBodyListSidebar: React.FC<EditorBodyListSidebarProps> = ({
  zones,
  currentZone,
  selectedZoneIdx,
  selectedBodyIdx,
  onSelectZone,
  onSelectBody,
  onAddPlanet,
  onAddBelt,
  onDeleteBody,
  onMoveBody,
  onSortByOrbit,
}) => {
  const bodies = currentZone?.bodies ?? [];
  return (
    <div className="flex w-72 flex-shrink-0 flex-col border-r border-line bg-panel">
      {zones.length > 1 && (
        <div className="flex gap-1 overflow-x-auto border-b border-line bg-surface p-2 custom-scrollbar">
          {zones.map((z, zIdx) => (
            <Button
              key={`zone-tab-${zIdx}`}
              size="xs"
              variant={selectedZoneIdx === zIdx ? 'accent' : 'ghost'}
              onClick={() => onSelectZone(zIdx)}
            >
              {z.title || `Zone ${zIdx + 1}`}
            </Button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-1 border-b border-line bg-surface px-3 py-2.5">
        <span className="zk-label text-ink-muted">Bodies</span>
        <div className="flex items-center gap-1">
          {bodies.length > 1 && (
            <Button
              size="xs"
              variant="ghost"
              onClick={onSortByOrbit}
              icon={<ArrowUpDown className="h-3 w-3" />}
              title="Sort bodies by semi-major axis (AU)"
            >
              Sort AU
            </Button>
          )}
          <Button
            size="xs"
            variant="accent"
            onClick={onAddPlanet}
            icon={<Plus className="h-3 w-3" />}
            title="Add new planet"
          >
            Planet
          </Button>
          <Button
            size="xs"
            variant="secondary"
            onClick={onAddBelt}
            icon={<Plus className="h-3 w-3" />}
            title="Add asteroid belt"
          >
            Belt
          </Button>
        </div>
      </div>

      <div className="flex-1 space-y-1.5 overflow-y-auto p-2 custom-scrollbar">
        {bodies.map((body, bIdx) => {
          const isSelected = selectedBodyIdx === bIdx;
          const isPl = body.kind === 'planet';
          const p = isPl ? (body as RealisticPlanetBody) : null;
          const hasRings = Boolean(p && (p.ringSystem || p.rings));
          const swatchColor = p ? getPlanetVisualColor(p) : '#64748b';

          return (
            <div
              key={`body-${bIdx}`}
              onClick={() => onSelectBody(bIdx)}
              className={`group flex cursor-pointer items-center justify-between gap-1 rounded-lg border p-2 transition ${
                isSelected
                  ? 'border-accent bg-accent/15 text-ink shadow-sm'
                  : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
              }`}
            >
              <div className="flex min-w-0 items-center gap-2">
                <span className="zk-num w-5 flex-shrink-0 text-[10px] text-ink-dim">
                  #{bIdx + 1}
                </span>
                <span
                  className="h-3 w-3 flex-shrink-0 rounded-full border border-white/25"
                  style={{ backgroundColor: swatchColor }}
                  title={isPl ? p?.planetClass : 'Asteroid Belt'}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1 truncate text-xs font-semibold text-ink">
                    <span className="truncate">
                      {body.role || (isPl ? `Planet ${bIdx + 1}` : 'Belt')}
                    </span>
                    {hasRings && (
                      <span
                        className="flex-shrink-0 text-[10px] text-accent"
                        title="Ringed planet"
                      >
                        ◎
                      </span>
                    )}
                  </div>
                  <div className="zk-num truncate text-[10px] text-ink-dim">
                    {body.a} AU · {isPl ? p?.planetClass : 'Asteroid Belt'}
                  </div>
                </div>
              </div>

              <div className="flex flex-shrink-0 items-center gap-0.5">
                {bodies.length > 1 && (
                  <>
                    <button
                      type="button"
                      disabled={bIdx === 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        onMoveBody(bIdx, bIdx - 1);
                      }}
                      className="rounded p-0.5 text-ink-dim transition hover:bg-panel hover:text-ink disabled:cursor-not-allowed disabled:opacity-25"
                      title="Move inward (swap orbit slot)"
                    >
                      <ChevronUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={bIdx === bodies.length - 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        onMoveBody(bIdx, bIdx + 1);
                      }}
                      className="rounded p-0.5 text-ink-dim transition hover:bg-panel hover:text-ink disabled:cursor-not-allowed disabled:opacity-25"
                      title="Move outward (swap orbit slot)"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteBody(bIdx);
                      }}
                      className="rounded p-0.5 text-danger opacity-0 transition hover:bg-danger/15 group-hover:opacity-100"
                      title="Delete body"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
