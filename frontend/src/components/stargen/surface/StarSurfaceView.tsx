/**
 * Zook Astro — Stellar Surface View Coordinator
 *
 * Thin orchestration shell wiring together:
 * - `data/starSurfaceData`
 * - `generation/starSurfaceGen`
 * - `rendering/StarSurfaceScene3D`
 */

import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Flame, Globe, Layers, Maximize2, Minimize2, Pause, Play } from 'lucide-react';
import { RealisticStarNode } from '../../../types/astrophysics';
import { Badge } from '../../ui';
import { useGpuBackend } from '../../../core/rendering/webgpu';
import type { StarViewMode } from './data/starSurfaceData';
import {
  classifyStellarRegime,
  computeStarSurfaceSeed,
  generateStarPhotosphereData,
  generateStarPlasmaPatchData,
} from './generation/starSurfaceGen';
import { StarSurfaceScene3D } from './rendering/StarSurfaceScene3D';

interface StarSurfaceViewProps {
  star: RealisticStarNode;
  isBlackHole?: boolean;
}

export const StarSurfaceView: React.FC<StarSurfaceViewProps> = ({ star, isBlackHole = false }) => {
  const [mode, setMode] = useState<StarViewMode>('globe');
  const [autoSpin, setAutoSpin] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const { backend } = useGpuBackend();

  const regime = useMemo(() => classifyStellarRegime(star, isBlackHole), [star, isBlackHole]);
  const seed = useMemo(() => computeStarSurfaceSeed(star), [star]);
  const photosphereData = useMemo(
    () => generateStarPhotosphereData(star, seed, regime),
    [star, seed, regime]
  );
  const patchData = useMemo(
    () => generateStarPlasmaPatchData(star, seed, regime),
    [star, seed, regime]
  );

  const patchButtonLabel =
    regime === 'white_dwarf'
      ? (star.Teff || 12000) < 6000
        ? 'Crystallized C/O Lattice (100²)'
        : 'Degenerate Radiative Envelope (100²)'
      : regime === 'neutron_star'
      ? 'Degenerate Iron Crust (100²)'
      : regime === 'brown_dwarf'
      ? 'Sub-Stellar Cloud Deck (100²)'
      : regime === 'radiative_star'
      ? 'Radiative Photosphere (100²)'
      : 'Convective Plasma Patch (100²)';

  const content = (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-[99999] w-screen h-screen bg-[#04060c] flex flex-col'
          : 'flex flex-col gap-2'
      }
    >
      <div
        className={
          isFullscreen
            ? 'fixed top-3 left-3 right-3 z-[100000] flex flex-wrap items-center justify-between gap-2 pointer-events-none'
            : 'flex flex-wrap items-center justify-between gap-2 bg-[#0b111d] border border-slate-800 rounded-lg px-2.5 py-1.5 text-[11px] font-mono'
        }
      >
        <div className="flex items-center gap-1.5 pointer-events-auto">
          <button
            type="button"
            onClick={() => setMode('globe')}
            className={`px-2.5 py-1 rounded border font-bold flex items-center gap-1.5 cursor-pointer ${
              mode === 'globe'
                ? 'bg-amber-950/90 border-amber-400 text-amber-200'
                : 'bg-slate-900/90 border-slate-700 text-slate-400 hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            {isBlackHole ? 'Event Horizon & Accretion' : '3D Star Photosphere'}
          </button>
          {!isBlackHole && (
            <button
              type="button"
              onClick={() => setMode('photosphere')}
              className={`px-2.5 py-1 rounded border font-bold flex items-center gap-1.5 cursor-pointer ${
                mode === 'photosphere'
                  ? 'bg-orange-950/90 border-orange-400 text-orange-200'
                  : 'bg-slate-900/90 border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              {patchButtonLabel}
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 pointer-events-auto">
          <button
            type="button"
            onClick={() => setAutoSpin((s) => !s)}
            className={`px-2 py-1 rounded border font-bold flex items-center gap-1 cursor-pointer ${
              autoSpin
                ? 'bg-sky-950/80 border-sky-500 text-sky-200'
                : 'bg-slate-900/90 border-slate-700 text-slate-400'
            }`}
          >
            {autoSpin ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            Spin
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            className="px-2 py-1 rounded border border-slate-700 bg-slate-900/90 hover:bg-slate-800 text-slate-200 font-bold flex items-center gap-1 cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
            {isFullscreen ? 'Exit' : 'Fullscreen'}
          </button>
        </div>
      </div>

      <div
        className={`relative w-full bg-[#04060c] overflow-hidden ${
          isFullscreen ? 'w-screen h-screen' : 'h-[360px] rounded-xl border border-slate-800'
        }`}
      >
        <StarSurfaceScene3D
          mode={mode}
          autoSpin={autoSpin}
          isBlackHole={isBlackHole}
          starMass={star.mass}
          starTeff={star.Teff}
          starPhase={star.category}
          starSpectralType={star.spectralType}
          starColorHex={star.colorHex || '#fff4e6'}
          photosphereData={photosphereData}
          patchData={patchData}
        />

        <div className="absolute bottom-2.5 left-2.5 pointer-events-none zk-overlay-panel px-2.5 py-1 text-[10px] font-mono text-ink-2 flex items-center gap-1.5">
          <Flame className="w-3.5 h-3.5 text-accent" />
          <span className="zk-num">
            {isBlackHole
              ? `Event Horizon • ${star.mass.toLocaleString()} M☉ • Drag to orbit • WASD + R/F`
              : `Teff ${star.Teff.toLocaleString()} K • ${star.spectralType} • ${
                  mode === 'photosphere' ? `WASD + R/F • ${patchButtonLabel}` : 'Drag to orbit'
                }`}
          </span>
        </div>

        <div className="absolute bottom-2.5 right-2.5 pointer-events-none">
          <Badge tone={backend === 'webgpu' ? 'ok' : 'warn'} dot>
            {backend === 'webgpu' ? 'WebGPU' : 'WebGL2'}
          </Badge>
        </div>
      </div>
    </div>
  );

  if (isFullscreen && typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
};
