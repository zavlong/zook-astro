import React, { useRef } from 'react';
import { Crown, Download, Trash2, Upload, Plus } from 'lucide-react';
import type { SectorEmpire } from '../../../core/data/empireData';
import { Button, Badge } from '../../ui';

export interface ActiveEmpireBarProps {
  showUI?: boolean;
  empires: SectorEmpire[];
  activeEmpire: SectorEmpire | null;
  isSpawnEmpireMode: boolean;
  onSelectActiveEmpire: (empireId: string) => void;
  onStartSpawnEmpire: () => void;
  onCancelSpawnMode: () => void;
  onExportEmpires: () => void;
  onImportEmpiresFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onDeleteEmpire: (empireId: string) => void;
  onClearAllEmpires: () => void;
  scopeLabel?: string;
}

export const ActiveEmpireBar: React.FC<ActiveEmpireBarProps> = React.memo(
  ({
    showUI = true,
    empires,
    activeEmpire,
    isSpawnEmpireMode,
    onSelectActiveEmpire,
    onStartSpawnEmpire,
    onCancelSpawnMode,
    onExportEmpires,
    onImportEmpiresFile,
    onDeleteEmpire,
    onClearAllEmpires,
    scopeLabel = 'sector',
  }) => {
    const importInputRef = useRef<HTMLInputElement>(null);

    return (
      <>
        {isSpawnEmpireMode && (
          <div className="zk-overlay-panel zk-corner-ticks zk-corner-ticks-solar absolute top-[calc(var(--zk-hud-inset)+var(--zk-toolbar-h)+8px)] left-1/2 -translate-x-1/2 z-30 px-3 py-1.5 flex items-center gap-2.5 text-xs font-mono border-solar/40">
            <Crown className="size-3.5 text-solar shrink-0" aria-hidden />
            <span className="text-ink">
              Click any habitable star system to found an empire capital.
            </span>
            <Button variant="ghost" size="xs" onClick={onCancelSpawnMode}>
              Cancel
            </Button>
          </div>
        )}

        {showUI && empires.length > 0 && !isSpawnEmpireMode && (
          <div className="zk-overlay-panel absolute top-[calc(var(--zk-hud-inset)+var(--zk-toolbar-h)+8px)] left-1/2 -translate-x-1/2 z-20 px-2 py-1 flex items-center gap-2 text-xs font-mono pointer-events-auto flex-nowrap max-w-[calc(100%-2*var(--zk-drawer-w)-48px)]">
            <span
              className="size-2.5 rounded-full shrink-0 border border-white/30"
              style={{ backgroundColor: activeEmpire?.color }}
            />

            {empires.length > 1 ? (
              <select
                value={activeEmpire?.id}
                onChange={(e) => onSelectActiveEmpire(e.target.value)}
                className="bg-transparent text-ink font-medium text-xs focus:outline-none cursor-pointer max-w-[160px] truncate"
                style={{ color: activeEmpire?.color }}
              >
                {empires.map((emp) => (
                  <option key={emp.id} value={emp.id} className="bg-surface-1 text-ink">
                    {emp.name} ({emp.claimedSystemIds.length}★)
                  </option>
                ))}
              </select>
            ) : (
              <span
                className="font-medium text-xs truncate max-w-[150px]"
                style={{ color: activeEmpire?.color }}
              >
                {activeEmpire?.name}
              </span>
            )}

            <Badge tone="neutral" className="shrink-0 zk-num">
              {activeEmpire?.claimedSystemIds.length} sys
            </Badge>

            <span className="hidden xl:inline text-[10px] text-ink-3 whitespace-nowrap">
              Shift+Click to claim
            </span>

            <div className="h-4 w-px bg-line shrink-0" />

            <Button
              variant="ghost"
              size="xs"
              icon={<Plus />}
              onClick={onStartSpawnEmpire}
              title="Spawn another empire"
            >
              <span className="hidden lg:inline">Spawn</span>
            </Button>
            <Button
              variant="ghost"
              size="xs"
              iconOnly
              icon={<Download />}
              onClick={onExportEmpires}
              aria-label="Export empires JSON"
              title="Export Empires Backup (.json)"
            />
            <Button
              variant="ghost"
              size="xs"
              iconOnly
              icon={<Upload />}
              onClick={() => importInputRef.current?.click()}
              aria-label="Import empires JSON"
              title="Import Empires Backup (.json)"
            />
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              onChange={onImportEmpiresFile}
              className="hidden"
            />
            {activeEmpire && (
              <Button
                variant="ghost"
                size="xs"
                iconOnly
                icon={<Trash2 />}
                onClick={() => onDeleteEmpire(activeEmpire.id)}
                aria-label={`Disband ${activeEmpire.name}`}
                title={`Disband ${activeEmpire.name}`}
              />
            )}
            <Button
              variant="ghost"
              size="xs"
              onClick={onClearAllEmpires}
              title={`Disband all empires in this ${scopeLabel}`}
            >
              Clear
            </Button>
          </div>
        )}
      </>
    );
  }
);

ActiveEmpireBar.displayName = 'ActiveEmpireBar';
