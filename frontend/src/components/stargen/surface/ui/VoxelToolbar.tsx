/**
 * Zook Astro — Voxel Surface Toolbar UI
 *
 * Pure UI layer: zero Three.js, zero R3F, zero generation logic.
 */

import React from 'react';
import { Box, Cloud, Globe, Image as ImageIcon, Layers, Pause, Play } from 'lucide-react';
import type { VoxelSubMode } from '../data/voxelData';

export interface VoxelToolbarProps {
  isFullscreen: boolean;
  fullBleed?: boolean;
  subMode: VoxelSubMode;
  verticalBoxIdx: number;
  lodLevel: number;
  displayLatLabel: string;
  displayLonLabel: string;
  smoothPasses: number;
  autoLod: boolean;
  includeClouds: boolean;
  autoSpin: boolean;
  showTexturesModal: boolean;
  onSelectChunkMode: () => void;
  onSelectPlanetMode: () => void;
  onSetSmoothPasses: (passes: number) => void;
  onToggleAutoLod: () => void;
  onSelectManualLod: (lod: number) => void;
  onToggleClouds: () => void;
  onToggleSpin: () => void;
  onToggleTexturesModal: () => void;
}

export const VoxelToolbar: React.FC<VoxelToolbarProps> = ({
  isFullscreen,
  fullBleed = false,
  subMode,
  verticalBoxIdx,
  lodLevel,
  displayLatLabel,
  displayLonLabel,
  smoothPasses,
  autoLod,
  includeClouds,
  autoSpin,
  showTexturesModal,
  onSelectChunkMode,
  onSelectPlanetMode,
  onSetSmoothPasses,
  onToggleAutoLod,
  onSelectManualLod,
  onToggleClouds,
  onToggleSpin,
  onToggleTexturesModal,
}) => (
  <div
    className={
      fullBleed
        ? 'absolute bottom-[var(--zk-hud-inset)] left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-2 zk-overlay-panel px-3 py-1.5 text-[11px] font-mono max-w-[calc(100%-24rem)]'
        : isFullscreen
        ? 'fixed bottom-3 left-1/2 -translate-x-1/2 z-[100000] flex flex-wrap items-center justify-center gap-2 bg-[#0c121e]/85 backdrop-blur-md border border-slate-700/80 rounded-xl px-3 py-1.5 text-[11px] font-mono shadow-2xl'
        : 'flex flex-wrap items-center justify-between gap-2 bg-[#0c121e] border border-slate-800 rounded-lg px-2.5 py-1.5 text-[11px] font-mono'
    }
  >
    <div className="flex items-center gap-1.5 flex-wrap">
      <button
        type="button"
        onClick={onSelectChunkMode}
        className={`px-2.5 py-1 rounded border font-bold flex items-center gap-1.5 cursor-pointer transition ${
          subMode === 'chunk'
            ? 'bg-emerald-950/90 border-emerald-400 text-emerald-200'
            : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
        }`}
      >
        <Layers className="w-3.5 h-3.5" />
        Voxel 100²×64 (Box {verticalBoxIdx} • LOD {lodLevel} • {displayLatLabel}, {displayLonLabel})
      </button>
      <button
        type="button"
        onClick={onSelectPlanetMode}
        className={`px-2.5 py-1 rounded border font-bold flex items-center gap-1.5 cursor-pointer transition ${
          subMode === 'planet'
            ? 'bg-violet-950/90 border-violet-400 text-violet-200'
            : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
        }`}
      >
        <Globe className="w-3.5 h-3.5" />
        Globe
      </button>
    </div>

    <div className="flex items-center gap-2 flex-wrap">
      {subMode === 'chunk' && (
        <>
          <div className="flex items-center gap-1 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5">
            <span className="text-[10px] text-slate-400">MESH:</span>
            <button
              type="button"
              onClick={() => onSetSmoothPasses(3)}
              className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                smoothPasses > 0 ? 'bg-sky-600 text-white font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Smoothed
            </button>
            <button
              type="button"
              onClick={() => onSetSmoothPasses(0)}
              className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                smoothPasses === 0 ? 'bg-amber-600 text-white font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Blocky
            </button>
          </div>

          <div className="flex items-center gap-1 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5">
            <Box className="w-3 h-3 text-emerald-400" />
            <span className="text-[10px] text-slate-400">LOD:</span>
            <button
              type="button"
              onClick={onToggleAutoLod}
              className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                autoLod ? 'bg-sky-600 text-white font-bold' : 'text-slate-400 hover:text-white'
              }`}
            >
              Auto
            </button>
            {[
              { label: '1.0°', l: 0 },
              { label: '0.5°', l: 1 },
              { label: '0.2°', l: 2 },
            ].map((opt) => (
              <button
                key={opt.l}
                type="button"
                onClick={() => onSelectManualLod(opt.l)}
                className={`px-1.5 py-0.5 rounded text-[10px] cursor-pointer ${
                  lodLevel === opt.l ? 'bg-emerald-600 text-white font-bold' : 'text-slate-400 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </>
      )}

      <button
        type="button"
        onClick={onToggleClouds}
        className={`px-2 py-1 rounded border font-bold flex items-center gap-1 cursor-pointer transition ${
          includeClouds
            ? 'bg-sky-950/80 border-sky-500 text-sky-200'
            : 'bg-slate-900 border-slate-700 text-slate-400'
        }`}
      >
        <Cloud className="w-3 h-3" />
        Clouds
      </button>

      <button
        type="button"
        onClick={onToggleSpin}
        className={`px-2 py-1 rounded border font-bold flex items-center gap-1 cursor-pointer transition ${
          autoSpin
            ? 'bg-amber-950/80 border-amber-500 text-amber-200'
            : 'bg-slate-900 border-slate-700 text-slate-400'
        }`}
      >
        {autoSpin ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
        Spin
      </button>

      {subMode === 'chunk' && (
        <button
          type="button"
          onClick={onToggleTexturesModal}
          className={`px-2 py-1 rounded border font-bold flex items-center gap-1 cursor-pointer transition ${
            showTexturesModal
              ? 'bg-teal-950/80 border-teal-400 text-teal-200'
              : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
          }`}
          title="Customize or upload textures for each voxel block type (public/assets/textures/voxels/)"
        >
          <ImageIcon className="w-3 h-3" />
          Block Textures
        </button>
      )}
    </div>
  </div>
);
