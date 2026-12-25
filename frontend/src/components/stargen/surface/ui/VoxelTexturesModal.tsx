/**
 * Zook Astro — Voxel Block Textures Customization Modal UI
 *
 * Pure UI layer: zero Three.js, zero R3F, zero generation logic.
 */

import React from 'react';
import { Image as ImageIcon, Upload, X } from 'lucide-react';
import { VOXEL_BLOCK_REGISTRY, type VoxelBlockId } from '../voxelBlockTypes';

export interface VoxelTexturesModalProps {
  useBiomeTint: boolean;
  onToggleBiomeTint: (checked: boolean) => void;
  onReloadFolder: () => void;
  onUploadBlockTexture: (blockId: VoxelBlockId, file: File) => void;
  onClose: () => void;
}

export const VoxelTexturesModal: React.FC<VoxelTexturesModalProps> = ({
  useBiomeTint,
  onToggleBiomeTint,
  onReloadFolder,
  onUploadBlockTexture,
  onClose,
}) => (
  <div className="absolute top-2.5 right-2.5 z-[100001] w-72 max-h-[75%] overflow-y-auto bg-slate-950/95 border border-teal-500/60 rounded-xl p-3 shadow-2xl font-mono text-[11px] backdrop-blur-md">
    <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-slate-800">
      <span className="font-bold text-teal-300 flex items-center gap-1.5">
        <ImageIcon className="w-3.5 h-3.5" />
        Voxel Block Textures
      </span>
      <button type="button" onClick={onClose} className="text-slate-400 hover:text-white cursor-pointer">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
    <div className="flex items-center justify-between gap-2 mb-2">
      <p className="text-[10px] text-slate-400">
        Folder: <code className="text-teal-200">public/assets/textures/voxels/</code>
      </p>
      <button
        type="button"
        onClick={onReloadFolder}
        className="px-2 py-0.5 rounded bg-sky-900/70 hover:bg-sky-800 border border-sky-600/60 text-sky-200 text-[10px] cursor-pointer shrink-0"
      >
        Reload Folder
      </button>
    </div>
    <label className="flex items-center gap-2 mb-2 text-[10px] text-slate-300 cursor-pointer bg-slate-900/70 border border-slate-800 rounded px-2 py-1">
      <input
        type="checkbox"
        checked={useBiomeTint}
        onChange={(e) => onToggleBiomeTint(e.target.checked)}
        className="accent-teal-400"
      />
      <span>Tint textures with planet biome colors</span>
    </label>
    <div className="flex flex-col gap-1.5">
      {VOXEL_BLOCK_REGISTRY.map((b) => (
        <div
          key={b.id}
          className="flex items-center justify-between bg-slate-900/90 border border-slate-800 rounded px-2 py-1"
        >
          <div>
            <div className="text-slate-200 font-bold">{b.label}</div>
            <div className="text-[9px] text-slate-500">
              {b.isProcedural ? 'Procedural texture (upload to override)' : b.filename}
            </div>
          </div>
          <label className="px-2 py-0.5 rounded bg-teal-900/70 hover:bg-teal-800 border border-teal-600/60 text-teal-200 text-[10px] cursor-pointer flex items-center gap-1">
            <Upload className="w-2.5 h-2.5" />
            Upload
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onUploadBlockTexture(b.id, f);
              }}
            />
          </label>
        </div>
      ))}
    </div>
  </div>
);
