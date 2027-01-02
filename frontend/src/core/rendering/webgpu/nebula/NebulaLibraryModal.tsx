/**
 * Zook Astro — `My Nebulae` Local Browser Library Modal
 *
 * Saves validated JSON nebula recipes with `256×144` canvas thumbnails to
 * `localStorage`, supports click-to-restore and two-step Remove → Confirm.
 */

import React, { useState } from 'react';
import { Bookmark, Trash2, X } from 'lucide-react';
import type { NebulaRecipe, SavedNebulaVersion } from './volumetricNebulaRecipes';

export interface NebulaLibraryModalProps {
  open: boolean;
  items: readonly SavedNebulaVersion[];
  activeRecipe: NebulaRecipe;
  onSave: (name: string) => void;
  onRestore: (item: SavedNebulaVersion) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export const NebulaLibraryModal: React.FC<NebulaLibraryModalProps> = ({
  open,
  items,
  activeRecipe,
  onSave,
  onRestore,
  onDelete,
  onClose,
}) => {
  const [name, setName] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);

  if (!open) return null;

  const placeholder = `${activeRecipe.preset} · ${activeRecipe.seed}`;

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-md border border-white/15 bg-[#080d17]/96 shadow-2xl text-[#eaf1fb] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Bookmark className="size-4 text-[#f5b84c]" />
            <div>
              <div className="font-display text-[14px] font-semibold">My nebulae</div>
              <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-slate-400">
                On this browser
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="size-7 inline-flex items-center justify-center rounded border border-white/15 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              onSave(name || placeholder);
              setName('');
            }}
          >
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={placeholder}
              className="flex-1 h-8 px-2.5 rounded border border-white/15 bg-black/50 text-[11px] font-mono text-white outline-none focus:border-[#f5b84c]"
            />
            <button
              type="submit"
              className="h-8 px-3 rounded border border-[#f5b84c]/50 bg-[#f5b84c]/18 text-[#f5b84c] font-mono text-[10px] uppercase tracking-[0.08em] hover:bg-[#f5b84c]/28 cursor-pointer whitespace-nowrap"
            >
              Save a copy
            </button>
          </form>

          <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
            {items.length === 0 ? (
              <div className="py-8 text-center font-mono text-[10.5px] text-slate-400">
                No saved versions yet. Save the current nebula to revisit or compare it later.
              </div>
            ) : (
              items.map((item) => {
                const confirming = confirmId === item.id;
                return (
                  <div
                    key={item.id}
                    className="flex items-center gap-2.5 p-2 rounded border border-white/10 bg-black/35 hover:border-white/25 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onRestore(item);
                        onClose();
                      }}
                      className="flex-1 flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
                    >
                      {item.thumbnail ? (
                        <img
                          src={item.thumbnail}
                          alt={item.name}
                          className="w-16 h-9 object-cover rounded border border-white/10 shrink-0"
                        />
                      ) : (
                        <div className="w-16 h-9 rounded border border-white/10 bg-slate-900 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-[11.5px] font-medium text-white truncate">{item.name}</div>
                        <div className="font-mono text-[9.5px] text-slate-400 truncate">
                          {item.recipe.preset} · {item.recipe.seed} · {item.savedAt}
                        </div>
                      </div>
                    </button>
                    {confirming ? (
                      <button
                        type="button"
                        onClick={() => {
                          onDelete(item.id);
                          setConfirmId(null);
                        }}
                        className="px-2 py-1 rounded border border-rose-500/60 bg-rose-500/20 text-rose-300 font-mono text-[9.5px] uppercase cursor-pointer"
                      >
                        Confirm
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmId(item.id)}
                        title="Remove"
                        className="size-7 inline-flex items-center justify-center rounded border border-white/10 text-slate-400 hover:text-rose-400 hover:border-rose-500/40 cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
