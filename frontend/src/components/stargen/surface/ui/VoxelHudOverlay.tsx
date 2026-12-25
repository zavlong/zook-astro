/**
 * Zook Astro — Voxel Surface HUD & Streaming Telemetry Overlay UI
 *
 * Pure UI layer: zero Three.js, zero R3F, zero generation logic.
 */

import React from 'react';
import { Sparkles } from 'lucide-react';
import type { VoxelHoverInfo, VoxelSubMode } from '../data/voxelData';

export interface VoxelHudOverlayProps {
  fullBleed?: boolean;
  drawerOpen?: boolean;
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
  fullBleed = false,
  drawerOpen = false,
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
    <div
      className={`absolute ${
        fullBleed
          ? 'top-[calc(var(--zk-hud-inset)+var(--zk-toolbar-h)+12px)] left-[var(--zk-hud-inset)]'
          : 'top-2.5 left-2.5'
      } pointer-events-none zk-overlay-panel zk-corner-ticks px-2.5 py-1.5 text-[11px] font-mono`}
    >
      {hoverInfo ? (
        <div className="flex items-center gap-2">
          <span
            className="w-3 h-3 rounded-xs border border-rim shrink-0"
            style={{ backgroundColor: hoverInfo.hex }}
          />
          <div>
            <div className="text-ok font-semibold">{hoverInfo.biomeName}</div>
            <div className="text-[10px] text-ink-2 zk-num">
              {hoverInfo.latLabel}, {hoverInfo.lonLabel} · Texture: {biomeArchetype}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 text-ink-2">
          <Sparkles className="w-3.5 h-3.5 text-ice" />
          <span className="zk-num">
            {subMode === 'planet'
              ? 'Click globe to open 1°×1° chunk'
              : `WASD Move · R/F Up/Down · ALT ${altitudeInfo.aglM.toLocaleString()}m AGL (${altitudeInfo.aslM >= 0 ? '+' : ''}${altitudeInfo.aslM.toLocaleString()}m ASL)`}
          </span>
        </div>
      )}
    </div>

    <div
      className={`absolute ${
        fullBleed
          ? 'top-[calc(var(--zk-hud-inset)+var(--zk-toolbar-h)+12px)]'
          : 'bottom-2.5 right-2.5'
      } pointer-events-none flex items-center gap-2 zk-hud-pill text-[10px] text-ink-2 zk-num transition-[right] duration-[var(--zk-dur-3)] ease-[var(--zk-ease-out)]`}
      style={
        fullBleed
          ? { right: drawerOpen ? 'calc(420px + 2 * var(--zk-hud-inset))' : 'var(--zk-hud-inset)' }
          : undefined
      }
    >
      {isStreamingSector && subMode === 'chunk' && (
        <span className="inline-flex items-center gap-1 text-ok">
          <span className="w-1.5 h-1.5 rounded-full bg-ok" />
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
