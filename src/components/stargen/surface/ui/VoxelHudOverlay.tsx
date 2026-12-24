/**
 * Zook Astro — Voxel Surface HUD & Streaming Telemetry Overlay UI
 *
 * Pure UI layer: zero Three.js, zero R3F, zero generation logic.
 */

import React from 'react';
import { Sparkles } from 'lucide-react';
import type { VoxelHoverInfo, VoxelSubMode } from '../data/voxelData';

export interface VoxelHudOverlayProps {
  subMode: VoxelSubMode;
  hoverInfo: VoxelHoverInfo | null;
  biomeArchetype: string;
  altitudeInfo: { aglM: number; aslM: number };
  isStreamingSector: boolean;
  planetBufferWidth: number;
  planetBufferHeight: number;
  seed: number;
  verticalBoxIdx: number;
  lodLevel: number;
  totalTris: number;
  cachedSectorCount: number;
  workerCount: number;
}

export const VoxelHudOverlay: React.FC<VoxelHudOverlayProps> = ({
  subMode,
  hoverInfo,
  biomeArchetype,
  altitudeInfo,
  isStreamingSector,
  planetBufferWidth,
  planetBufferHeight,
  seed,
  verticalBoxIdx,
  lodLevel,
  totalTris,
  cachedSectorCount,
  workerCount,
}) => (
  <>
    <div className="absolute top-2.5 left-2.5 pointer-events-none bg-slate-950/85 border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[11px] font-mono backdrop-blur-xs">
      {hoverInfo ? (
        <div className="flex items-center gap-2">
          <span
            className="w-3 h-3 rounded-xs border border-white/30 shrink-0"
            style={{ backgroundColor: hoverInfo.hex }}
          />
          <div>
            <div className="text-emerald-300 font-bold">{hoverInfo.biomeName}</div>
            <div className="text-[10px] text-slate-400">
              {hoverInfo.latLabel}, {hoverInfo.lonLabel} • Texture: {biomeArchetype}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 text-slate-400">
          <Sparkles className="w-3.5 h-3.5 text-violet-400" />
          <span>
            {subMode === 'planet'
              ? '2D-mapped 3D Globe • Click surface to inspect 1°×1° Voxel Chunk'
              : `WASD Move • R/F Up/Down • ALT ${altitudeInfo.aglM.toLocaleString()}m AGL (${altitudeInfo.aslM >= 0 ? '+' : ''}${altitudeInfo.aslM.toLocaleString()}m ASL)`}
          </span>
        </div>
      )}
    </div>

    <div className="absolute bottom-2.5 right-2.5 pointer-events-none flex items-center gap-2 bg-slate-950/85 border border-slate-800 rounded px-2 py-1 text-[10px] font-mono text-slate-400">
      {isStreamingSector && subMode === 'chunk' && (
        <span className="inline-flex items-center gap-1 text-emerald-300 animate-pulse">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          Streaming...
        </span>
      )}
      <span>
        {subMode === 'planet'
          ? `2D Equirectangular Sphere (${planetBufferWidth}×${planetBufferHeight}) • Seed #${seed}`
          : `100×64×100 • Box ${verticalBoxIdx} • LOD ${lodLevel} (${totalTris.toLocaleString()} tris) • ${cachedSectorCount} cached • ${workerCount > 0 ? `${workerCount}W` : 'sync'}`}
      </span>
    </div>
  </>
);
