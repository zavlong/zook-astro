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
  <div className="zk-glass-strong zk-corner-ticks rounded-md absolute top-[calc(var(--zk-hud-inset)+var(--zk-toolbar-h)+12px)] right-[var(--zk-hud-inset)] z-[100001] w-72 max-h-[75%] overflow-y-auto p-3 font-mono text-[11px]">
    <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-line">
      <span className="font-display font-semibold uppercase tracking-wide text-ice flex items-center gap-1.5 text-[11px]">
        <ImageIcon className="w-3.5 h-3.5" />
        Voxel Block Textures
      </span>
      <button type="button" onClick={onClose} className="text-ink-3 hover:text-ink cursor-pointer">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
    <div className="flex items-center justify-between gap-2 mb-2">
      <p className="text-[10px] text-ink-2 truncate">
        <code className="text-ice">public/assets/textures/voxels/</code>
      </p>
      <button
        type="button"
        onClick={onReloadFolder}
        className="px-2 py-0.5 rounded-sm bg-fill-2 hover:bg-fill-3 border border-rim text-ice text-[10px] cursor-pointer shrink-0 transition"
      >
        Reload
      </button>
    </div>
    <label className="flex items-center gap-2 mb-2 text-[10px] text-ink-2 cursor-pointer bg-fill-1 border border-line rounded-sm px-2 py-1.5">
      <input
        type="checkbox"
        checked={useBiomeTint}
        onChange={(e) => onToggleBiomeTint(e.target.checked)}
        className="accent-[var(--zk-solar)]"
      />
      <span>Tint textures with planet biome colors</span>
    </label>
    <div className="flex flex-col gap-1.5">
      {VOXEL_BLOCK_REGISTRY.map((b) => (
        <div
          key={b.id}
          className="flex items-center justify-between bg-fill-1 border border-line rounded-sm px-2 py-1.5"
        >
          <div>
            <div className="text-ink font-medium">{b.label}</div>
            <div className="text-[9px] text-ink-3">
              {b.isProcedural ? 'Procedural texture (upload to override)' : b.filename}
            </div>
          </div>
          <label className="px-2 py-0.5 rounded-sm bg-fill-2 hover:bg-fill-3 border border-rim text-ice text-[10px] cursor-pointer flex items-center gap-1 transition">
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
