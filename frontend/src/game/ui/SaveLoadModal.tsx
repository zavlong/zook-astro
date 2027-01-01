/**
 * Zook Astro: Early Space Age — Save & Load Campaign Modal
 *
 * Uses native `<dialog>.showModal()` via `<Dialog>` so it reliably renders
 * above both the main full-bleed stage and 3D SimCity view. Supports:
 *   - Named save slots (new, load, overwrite, download `.zook.json`, delete)
 *   - Quick Save (`Ctrl+S`) & monthly Autosave visibility
 *   - Importing `.json` / `.zook.json` save files
 */

import { useEffect, useRef, useState } from 'react';
import { Download, FolderOpen, Save, Trash2, Upload } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import type { SaveGameMetadata } from '../sim/saveGame';
import { formatSimDateWithDay } from '../sim/tickEngine';
import type { GameState } from '../sim/types';
import { EmpireEmblem } from './ResourceIcons';

export interface SaveLoadModalProps {
  open: boolean;
  state: GameState;
  simTimeMonths: number;
  saves: SaveGameMetadata[];
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onSaveNew: (name: string) => void;
  onQuickSave: () => void;
  onOverwriteSlot: (id: string, name: string) => void;
  onLoadSlot: (id: string) => void;
  onDeleteSlot: (id: string) => void;
  onExportCurrent: (name: string) => void;
  onExportSlot: (id: string) => void;
  onImportFile: (rawJson: string, filename: string) => void;
}

function formatSavedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function SaveLoadModal({
  open,
  state,
  simTimeMonths,
  saves,
  busy = false,
  error,
  onClose,
  onSaveNew,
  onQuickSave,
  onOverwriteSlot,
  onLoadSlot,
  onDeleteSlot,
  onExportCurrent,
  onExportSlot,
  onImportFile,
}: SaveLoadModalProps) {
  const player = state.factions.find((f) => f.isPlayer) ?? state.factions[0];
  const dateLabel = formatSimDateWithDay(state.startYear, simTimeMonths).label;
  const defaultName = `${player.shortName} · ${dateLabel}`;

  const [saveName, setSaveName] = useState(defaultName);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setSaveName(defaultName);
    }
  }, [open, defaultName]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    onImportFile(text, file.name);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      width={560}
      title={
        <span className="flex items-center gap-2 text-ink">
          <Save className="size-4 text-accent" />
          <span>Save &amp; Load Campaign</span>
        </span>
      }
      description={`${player.name} · ${state.systemName} · ${dateLabel}`}
      footer={
        <div className="w-full flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.zook.json,application/json"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <Button
              variant="secondary"
              size="sm"
              icon={<Upload className="size-3.5" />}
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              Import .json
            </Button>
          </div>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {/* Save current state */}
        <section className="rounded-md border border-rim bg-fill-1 p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9.5px] uppercase tracking-wider text-ink-3">
              Save Current Campaign
            </span>
            <span className="font-mono text-[9.5px] text-ink-3">
              Ctrl+S for Quick Save
            </span>
          </div>
          <form
            className="flex flex-wrap items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (busy) return;
              onSaveNew(saveName.trim() || defaultName);
            }}
          >
            <input
              type="text"
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              placeholder={defaultName}
              aria-label="Save name"
              className="flex-1 min-w-[180px] h-8 px-2.5 rounded-sm border border-rim bg-canvas/80 text-[12px] text-ink placeholder:text-ink-3 focus:outline-none focus:border-accent"
            />
            <Button
              type="submit"
              variant="primary"
              size="sm"
              icon={<Save className="size-3.5" />}
              disabled={busy}
            >
              Save
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={onQuickSave}
            >
              Quick Save
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              icon={<Download className="size-3.5" />}
              title="Download current campaign as .zook.json"
              disabled={busy}
              onClick={() => onExportCurrent(saveName.trim() || defaultName)}
            >
              Export
            </Button>
          </form>
        </section>

        {error && (
          <div className="rounded-sm border border-danger/60 bg-danger/15 px-3 py-2 font-mono text-[11px] text-danger">
            {error}
          </div>
        )}

        {/* Saved slots list */}
        <section className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between px-0.5">
            <span className="font-mono text-[9.5px] uppercase tracking-wider text-ink-3">
              Saved Campaigns ({saves.length})
            </span>
          </div>

          {saves.length === 0 ? (
            <div className="rounded-md border border-dashed border-line bg-fill-1/50 px-4 py-7 text-center text-[12px] text-ink-3">
              No saved campaigns yet. Save above or press <kbd className="px-1 rounded-xs border border-line text-[10px] text-ink-2">Ctrl+S</kbd> anytime to Quick Save.
            </div>
          ) : (
            <div className="max-h-[300px] overflow-y-auto flex flex-col gap-1.5 pr-0.5">
              {saves.map((s) => (
                <div
                  key={s.id}
                  data-save-slot-id={s.id}
                  className="rounded-md border border-line bg-fill-1 hover:border-rim hover:bg-fill-2/60 transition-colors px-3 py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs border text-[9.5px] font-mono shrink-0"
                        style={{
                          borderColor: `${s.empireColorHex}66`,
                          color: s.empireColorHex,
                          backgroundColor: `${s.empireColorHex}14`,
                        }}
                      >
                        <EmpireEmblem emblem={s.empireEmblem} color={s.empireColorHex} size={10} />
                        {s.empireShortName}
                      </span>
                      <span className="text-[12.5px] font-medium text-ink truncate">
                        {s.name}
                      </span>
                      {s.isAutosave && (
                        <Badge tone="signal" variant="soft">
                          Autosave
                        </Badge>
                      )}
                      {s.isQuicksave && (
                        <Badge tone="accent" variant="soft">
                          Quick Save
                        </Badge>
                      )}
                    </div>
                    <div className="mt-1 font-mono text-[10px] text-ink-3 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-ink-2">{s.simDateLabel}</span>
                      <span>ACT {s.act}</span>
                      <span>{s.colonyCount} bodies</span>
                      <span>{s.fleetCount} ships</span>
                      {formatSavedAt(s.savedAtIso) && (
                        <span className="text-ink-3/80">saved {formatSavedAt(s.savedAtIso)}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="primary"
                      size="xs"
                      icon={<FolderOpen className="size-3" />}
                      disabled={busy}
                      onClick={() => onLoadSlot(s.id)}
                    >
                      Load
                    </Button>
                    {!s.isAutosave && (
                      <Button
                        variant="ghost"
                        size="xs"
                        iconOnly
                        aria-label={`Overwrite ${s.name}`}
                        title="Overwrite slot with current campaign"
                        icon={<Save className="size-3" />}
                        disabled={busy}
                        onClick={() => onOverwriteSlot(s.id, s.name)}
                      />
                    )}
                    <Button
                      variant="ghost"
                      size="xs"
                      iconOnly
                      aria-label={`Download ${s.name}`}
                      title="Download .zook.json"
                      icon={<Download className="size-3" />}
                      disabled={busy}
                      onClick={() => onExportSlot(s.id)}
                    />
                    <Button
                      variant="ghost"
                      size="xs"
                      iconOnly
                      aria-label={`Delete ${s.name}`}
                      title="Delete save"
                      icon={<Trash2 className="size-3" />}
                      disabled={busy}
                      onClick={() => onDeleteSlot(s.id)}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </Dialog>
  );
}
