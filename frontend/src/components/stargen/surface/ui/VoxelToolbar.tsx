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
        ? 'absolute bottom-[var(--zk-hud-inset)] left-1/2 -translate-x-1/2 z-20 flex flex-nowrap items-center justify-center gap-1.5 zk-overlay-panel p-1 text-[11px] font-mono max-w-[calc(100%-24rem)] overflow-x-auto'
        : isFullscreen
        ? 'fixed bottom-3 left-1/2 -translate-x-1/2 z-[100000] flex flex-wrap items-center justify-center gap-1.5 zk-overlay-panel p-1 text-[11px] font-mono'
        : 'flex flex-wrap items-center justify-between gap-2 bg-surface-1 border border-line rounded-md px-2 py-1.5 text-[11px] font-mono'
    }
  >
    <div className="flex items-center gap-1 shrink-0">
      <button
        type="button"
        onClick={onSelectChunkMode}
        className={`h-7 px-2.5 rounded-sm border font-medium flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap ${
          subMode === 'chunk'
            ? 'bg-fill-3 border-ice/50 text-ice shadow-glow-ice'
            : 'bg-fill-1 border-line text-ink-2 hover:text-ink hover:bg-fill-2'
        }`}
      >
        <Layers className="w-3.5 h-3.5" />
        <span className="zk-num">
          Chunk {displayLatLabel}, {displayLonLabel} (B{verticalBoxIdx}·L{lodLevel})
        </span>
      </button>
      <button
        type="button"
        onClick={onSelectPlanetMode}
        className={`h-7 px-2.5 rounded-sm border font-medium flex items-center gap-1.5 cursor-pointer transition whitespace-nowrap ${
          subMode === 'planet'
            ? 'bg-fill-3 border-solar/50 text-solar shadow-glow-solar'
            : 'bg-fill-1 border-line text-ink-2 hover:text-ink hover:bg-fill-2'
        }`}
      >
        <Globe className="w-3.5 h-3.5" />
        Globe
      </button>
    </div>

    <div className="h-4 w-px bg-line shrink-0" aria-hidden />

    <div className="flex items-center gap-1 shrink-0">
      {subMode === 'chunk' && (
        <>
          <div className="flex items-center gap-0.5 bg-fill-1 border border-line rounded-sm p-0.5">
            <span className="zk-label px-1">Mesh</span>
            <button
              type="button"
              onClick={() => onSetSmoothPasses(3)}
              className={`px-1.5 py-0.5 rounded-xs text-[10px] cursor-pointer transition ${
                smoothPasses > 0 ? 'bg-fill-3 text-ice font-semibold' : 'text-ink-2 hover:text-ink'
              }`}
            >
              Smooth
            </button>
            <button
              type="button"
              onClick={() => onSetSmoothPasses(0)}
              className={`px-1.5 py-0.5 rounded-xs text-[10px] cursor-pointer transition ${
                smoothPasses === 0 ? 'bg-fill-3 text-solar font-semibold' : 'text-ink-2 hover:text-ink'
              }`}
            >
              Blocky
            </button>
          </div>

          <div className="flex items-center gap-0.5 bg-fill-1 border border-line rounded-sm p-0.5">
            <Box className="w-3 h-3 text-ice ml-1" />
            <button
              type="button"
              onClick={onToggleAutoLod}
              className={`px-1.5 py-0.5 rounded-xs text-[10px] cursor-pointer transition ${
                autoLod ? 'bg-fill-3 text-ice font-semibold' : 'text-ink-2 hover:text-ink'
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
                className={`px-1.5 py-0.5 rounded-xs text-[10px] zk-num cursor-pointer transition ${
                  lodLevel === opt.l ? 'bg-fill-3 text-solar font-semibold' : 'text-ink-2 hover:text-ink'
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
        className={`h-7 px-2 rounded-sm border font-medium flex items-center gap-1 cursor-pointer transition whitespace-nowrap ${
          includeClouds
            ? 'bg-fill-3 border-ice/45 text-ice'
            : 'bg-fill-1 border-line text-ink-2 hover:text-ink hover:bg-fill-2'
        }`}
      >
        <Cloud className="w-3 h-3" />
        Clouds
      </button>

      <button
        type="button"
        onClick={onToggleSpin}
        className={`h-7 px-2 rounded-sm border font-medium flex items-center gap-1 cursor-pointer transition whitespace-nowrap ${
          autoSpin
            ? 'bg-fill-3 border-solar/45 text-solar'
            : 'bg-fill-1 border-line text-ink-2 hover:text-ink hover:bg-fill-2'
        }`}
      >
        {autoSpin ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
        Spin
      </button>

      {subMode === 'chunk' && (
        <button
          type="button"
          onClick={onToggleTexturesModal}
          className={`h-7 px-2 rounded-sm border font-medium flex items-center gap-1 cursor-pointer transition whitespace-nowrap ${
            showTexturesModal
              ? 'bg-fill-3 border-ice/50 text-ice'
              : 'bg-fill-1 border-line text-ink-2 hover:text-ink hover:bg-fill-2'
          }`}
          title="Customize or upload textures for each voxel block type (public/assets/textures/voxels/)"
        >
          <ImageIcon className="w-3 h-3" />
          Textures
        </button>
      )}
    </div>
  </div>
);
