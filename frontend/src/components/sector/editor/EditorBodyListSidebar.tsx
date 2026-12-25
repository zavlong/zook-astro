import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
} from '../../../core/data/starSystemData';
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
}) => (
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

    <div className="flex items-center justify-between border-b border-line bg-surface px-3 py-2.5">
      <span className="zk-label text-ink-muted">Planetary Bodies</span>
      <div className="flex items-center gap-1">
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
      {currentZone?.bodies.map((body, bIdx) => {
        const isSelected = selectedBodyIdx === bIdx;
        const isPl = body.kind === 'planet';
        const p = isPl ? (body as RealisticPlanetBody) : null;

        return (
          <div
            key={`body-${bIdx}`}
            onClick={() => onSelectBody(bIdx)}
            className={`group flex cursor-pointer items-center justify-between rounded-lg border p-2.5 transition ${
              isSelected
                ? 'border-accent bg-accent/15 text-ink shadow-sm'
                : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex-shrink-0 text-base">{isPl ? '🪐' : '🪨'}</span>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-ink">
                  {body.role || (isPl ? `Planet ${bIdx + 1}` : 'Belt')}
                </div>
                <div className="zk-num truncate text-[10px] text-ink-dim">
                  {body.a} AU · {isPl ? p?.planetClass : 'Asteroid Belt'}
                </div>
              </div>
            </div>

            {currentZone.bodies.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteBody(bIdx);
                }}
                className="rounded p-1 text-danger opacity-0 transition hover:bg-danger/15 group-hover:opacity-100"
                title="Delete body"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  </div>
);
