/**
 * Zook Astro — Procedural Planetary Cityscape Panorama View
 *
 * Thin UI wrapper pairing a DPR-aware Canvas2D element with
 * colonyCityscapeRenderer and a "Random District" seed switcher.
 */

import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { ColonyStatusReport } from '../../../core/generation/colonyStatsGen';
import type { RealisticMoon, RealisticPlanetBody } from '../types';
import {
  type CityscapeScene,
  createCityscapeScene,
  drawCityscapeFrame,
} from '../rendering/colonyCityscapeRenderer';

export interface ColonyCityscapeViewProps {
  report: ColonyStatusReport;
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  starColorHex: string;
}

export const ColonyCityscapeView: React.FC<ColonyCityscapeViewProps> = React.memo(
  ({ report, planet, moon, starColorHex }) => {
    const wrapRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const sceneRef = useRef<CityscapeScene | null>(null);
    const [districtSeed, setDistrictSeed] = useState<number>(0);

    const emp = report.empire.color || '#22d3ee';

    useEffect(() => {
      const wrap = wrapRef.current;
      const canvas = canvasRef.current;
      if (!wrap || !canvas) return;

      const rebuild = () => {
        const rect = wrap.getBoundingClientRect();
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = Math.max(240, Math.round(rect.width * dpr));
        const h = Math.max(160, Math.round(rect.height * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        sceneRef.current = createCityscapeScene(
          { report, planet, moon, starColorHex, districtSeed },
          w,
          h
        );
      };

      rebuild();
      const ro = new ResizeObserver(rebuild);
      ro.observe(wrap);

      let raf = 0;
      const t0 = performance.now();
      const loop = (now: number) => {
        const c = canvas.getContext('2d');
        if (c && sceneRef.current) {
          drawCityscapeFrame(c, sceneRef.current, (now - t0) * 0.001);
        }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);

      return () => {
        cancelAnimationFrame(raf);
        ro.disconnect();
      };
    }, [report, planet, moon, starColorHex, districtSeed]);

    return (
      <div
        ref={wrapRef}
        className="relative h-56 sm:h-60 rounded-xl overflow-hidden bg-[#040812] border select-none"
        style={{ borderColor: `${emp}45` }}
      >
        <canvas ref={canvasRef} className="w-full h-full block" />

        {/* Top bar badges */}
        <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
          <span className="px-2 py-0.5 rounded-md bg-slate-950/75 backdrop-blur-sm border border-slate-700/70 text-[9.5px] font-bold uppercase tracking-wider text-slate-200">
            Planetary Cityscape
          </span>
          <button
            type="button"
            onClick={() => setDistrictSeed((s) => s + 1)}
            className="pointer-events-auto px-2 py-0.5 rounded-md bg-slate-950/80 hover:bg-slate-800/90 border border-slate-700/80 text-[9.5px] font-bold text-cyan-200 flex items-center gap-1 cursor-pointer transition"
            title="Generate another district skyline on this colony"
          >
            <RefreshCw className="w-2.5 h-2.5" />
            New District
          </button>
        </div>

        {/* Bottom caption */}
        <div className="pointer-events-none absolute bottom-2 left-2.5 right-2.5 flex items-end justify-between gap-2 text-[9.5px]">
          <span className="px-2 py-0.5 rounded bg-slate-950/75 backdrop-blur-sm border border-slate-800/80 text-slate-200 truncate">
            {report.population.habitatMode} • {report.hostClass}
          </span>
          <span className="px-1.5 py-0.5 rounded bg-slate-950/70 border border-slate-800/70 text-slate-400 shrink-0">
            District #{districtSeed + 1}
          </span>
        </div>
      </div>
    );
  }
);

ColonyCityscapeView.displayName = 'ColonyCityscapeView';
