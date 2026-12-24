/**
 * Zook Astro — Reusable Spawn Empire Banner & Floating Active Empire Realm Bar
 *
 * Pure UI layer: shared between Sector View and Compact / Game Mode Galaxy.
 */

import React, { useRef } from 'react';
import { Crown, Download, Trash2, Upload } from 'lucide-react';
import type { SectorEmpire } from '../../../core/generation/empireGen';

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
        {/* Spawn Empire Mode Banner */}
        {isSpawnEmpireMode && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-amber-950/95 backdrop-blur-md border border-amber-500/80 text-amber-200 px-4 py-2.5 rounded-2xl shadow-2xl z-30 font-mono text-xs flex items-center gap-3 animate-fade-in pointer-events-auto">
            <Crown className="w-4 h-4 text-amber-400 animate-bounce flex-shrink-0" />
            <div>
              <strong className="text-white">Spawn Empire Mode Active:</strong> Click any system with a habitable world (<span className="text-emerald-400 font-bold">🟢</span>) to establish capital.
            </div>
            <button
              type="button"
              onClick={onCancelSpawnMode}
              className="px-2.5 py-1 bg-amber-900/80 hover:bg-amber-800 text-white rounded-lg text-[10.5px] font-bold transition cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Active Empire Floating Realm Bar */}
        {showUI && empires.length > 0 && !isSpawnEmpireMode && (
          <div className="absolute top-4 right-4 bg-slate-950/90 backdrop-blur-md border border-slate-800/90 px-3 py-2 rounded-2xl text-xs font-mono shadow-2xl z-20 flex items-center gap-3 pointer-events-auto">
            {/* Empire Color & Icon */}
            <div
              className="w-7 h-7 rounded-xl flex items-center justify-center text-base border shadow"
              style={{
                backgroundColor: `${activeEmpire?.color}25`,
                borderColor: activeEmpire?.color,
              }}
            >
              {activeEmpire?.phenotype.icon}
            </div>

            {/* Empire Selector / Info */}
            <div>
              <div className="flex items-center gap-1.5">
                {empires.length > 1 ? (
                  <select
                    value={activeEmpire?.id}
                    onChange={(e) => onSelectActiveEmpire(e.target.value)}
                    className="bg-transparent text-white font-bold text-xs focus:outline-none cursor-pointer"
                    style={{ color: activeEmpire?.color }}
                  >
                    {empires.map((emp) => (
                      <option key={emp.id} value={emp.id} className="bg-slate-950 text-white">
                        {emp.phenotype.icon} {emp.name} ({emp.claimedSystemIds.length}★)
                      </option>
                    ))}
                  </select>
                ) : (
                  <span
                    className="font-bold text-white text-xs truncate max-w-[150px]"
                    style={{ color: activeEmpire?.color }}
                  >
                    {activeEmpire?.name}
                  </span>
                )}
                <span className="text-[10px] text-slate-400">
                  &bull; {activeEmpire?.claimedSystemIds.length}{' '}
                  {activeEmpire?.claimedSystemIds.length === 1 ? 'system' : 'systems'}
                </span>
                <span className="text-[9.5px] text-emerald-400/90 bg-emerald-950/60 px-1 py-0.2 rounded border border-emerald-800/60 ml-1">
                  💾 Saved
                </span>
              </div>
              <div className="text-[9.5px] text-slate-400 flex items-center gap-1 mt-0.5">
                <span>Shift+Click star to claim</span>
                <span className="text-slate-600">&bull;</span>
                <button
                  type="button"
                  onClick={onStartSpawnEmpire}
                  className="text-cyan-400 hover:text-cyan-300 font-semibold cursor-pointer"
                >
                  + Spawn Another
                </button>
              </div>
            </div>

            {/* Persistence Actions: Export & Import Backup */}
            <div className="flex items-center gap-1 pl-1 border-l border-slate-800">
              <button
                type="button"
                onClick={onExportEmpires}
                className="p-1.5 text-slate-400 hover:text-cyan-300 hover:bg-slate-900 rounded-lg transition cursor-pointer"
                title="Export Empires Backup (.json)"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="p-1.5 text-slate-400 hover:text-emerald-300 hover:bg-slate-900 rounded-lg transition cursor-pointer"
                title="Import Empires Backup (.json)"
              >
                <Upload className="w-3.5 h-3.5" />
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                onChange={onImportEmpiresFile}
                className="hidden"
              />

              {/* Disband Active Empire */}
              {activeEmpire && (
                <button
                  type="button"
                  onClick={() => onDeleteEmpire(activeEmpire.id)}
                  className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-slate-900 rounded-lg transition cursor-pointer"
                  title={`Disband ${activeEmpire.name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}

              {/* Clear All Empires */}
              <button
                type="button"
                onClick={onClearAllEmpires}
                className="px-1.5 py-1 text-slate-500 hover:text-rose-400 hover:bg-slate-900 rounded-lg transition cursor-pointer text-[9.5px] font-mono"
                title={`Disband all empires in this ${scopeLabel}`}
              >
                Clear
              </button>
            </div>
          </div>
        )}
      </>
    );
  }
);

ActiveEmpireBar.displayName = 'ActiveEmpireBar';
