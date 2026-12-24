/**
 * Zook Astro — Interactive Procedural Planet Portrait UI Component
 *
 * Thin React UI shell delegating all 2D/3D canvas rendering to src/core/rendering/.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Eye, Globe, RotateCcw, Play, Pause, Layers } from 'lucide-react';
import { RealisticPlanetBody, RealisticPlanetaryZone } from '../../core/data/starSystemData';
import { RealisticMoon, RealisticStarNode } from '../../types/astrophysics';
import { formatSolventName } from '../../core/astrophysics/classifier';
import { PlanetarySurfaceModel } from './surface/surfaceGenMath';
import { hexToRgb } from '../../core/math/colorUtils';
import {
  getProceduralPlanetIconDataUrl,
  renderFastGlobePreview,
  renderInteriorComposition,
  renderPlanetGlobeToCanvas,
} from '../../core/rendering/planetPortraitRenderer';
import { renderPlanetHorizonVistaToCanvas } from '../../core/rendering/planetVistaRenderer';

export { getProceduralPlanetIconDataUrl };

interface ProceduralPlanetPortraitProps {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  zone: RealisticPlanetaryZone;
  stars: RealisticStarNode[];
  bodyIndex: number;
  moonIndex?: number;
  onOpenSurfaceGen?: () => void;
}

export const ProceduralPlanetPortrait: React.FC<ProceduralPlanetPortraitProps> = ({
  planet,
  moon,
  zone,
  stars,
  bodyIndex: _bodyIndex,
  moonIndex = 0,
  onOpenSurfaceGen,
}) => {
  const globeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const interiorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const vistaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [expandedMode, setExpandedMode] = useState<'split' | 'globe' | 'interior' | 'vista'>('split');
  const [isSurfaceReady, setIsSurfaceReady] = useState<boolean>(false);
  const [isDrawingLive, setIsDrawingLive] = useState<boolean>(true);
  const surfaceModelRef = useRef<PlanetarySurfaceModel | null>(null);
  const renderSeqRef = useRef<number>(0);
  const [rotYaw, setRotYaw] = useState<number>(0);
  const [rotPitch, setRotPitch] = useState<number>(0);
  const [isDraggingGlobe, setIsDraggingGlobe] = useState<boolean>(false);
  const [autoSpin, setAutoSpin] = useState<boolean>(false);
  const dragGlobeRef = useRef<{ startX: number; startY: number; startYaw: number; startPitch: number } | null>(null);

  const isMoon = Boolean(moon);
  const pClass = isMoon && moon ? moon.moonClass : planet.planetClass;
  const hydro = isMoon && moon ? moon.hydrosphere : planet.hydrosphere;
  const gases = isMoon && moon ? moon.gases : planet.gases;
  const pBar = isMoon && moon ? moon.pressureBar : planet.pressureBar;
  const Tsurf = isMoon && moon ? moon.surfaceTempK : planet.surfaceTempK;
  const Teq = isMoon && moon ? moon.T_eq : planet.T_eq;
  const iceF = isMoon && moon ? moon.iceFrac : planet.iceFrac;
  const gasF = isMoon && moon ? moon.gasFrac : planet.gasFrac;
  const tilt = isMoon && moon ? moon.axialTiltDeg : planet.axialTiltDeg;
  const spinState = isMoon && moon ? moon.spinState : planet.spinState;
  const rings = isMoon ? null : planet.rings;
  const sudarsky = isMoon ? null : planet.sudarskyClass;
  const isTidallyLockedPlanet = !isMoon && spinState.includes('1:1 Tidally Locked');
  const isGasOrFluidEnvelope =
    pBar === null || gasF >= 0.015 || pClass.includes('Gas Giant') || pClass.includes('Hot Jupiter') ||
    pClass.includes('Ice Giant') || pClass.includes('Neptune') || pClass.includes('Gas Dwarf') || pClass.includes('Supercritical');
  const worldSeed = Math.round(planet.a * 10000 + planet.massEarth * 137 + planet.T_eq * 19 + (isMoon && moon ? (moonIndex + 1) * 7919 + moon.a_Rp * 313 : 0));
  const primaryStar = stars.find((s) => zone.title.startsWith(`Star ${s.label} `)) || stars[0];
  const starRgb = hexToRgb(primaryStar?.colorHex || '#fff4e6');
  const solvent = hydro?.solvent || null;
  const hasBio = Boolean(hydro?.biosphere);
  const covPct = hydro?.coveragePct !== undefined ? hydro.coveragePct : hydro && hydro.liqKm > 0 && !hydro.crustKm ? 100 : 0;

  useEffect(() => {
    setRotYaw(0);
    setRotPitch(0);
    surfaceModelRef.current = null;
    setIsSurfaceReady(false);
    setIsDrawingLive(true);
  }, [worldSeed]);

  useEffect(() => {
    if (!autoSpin || isDraggingGlobe) return;
    let rafId = 0;
    const step = () => {
      setRotYaw((prev) => (prev + 0.025) % (Math.PI * 2));
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [autoSpin, isDraggingGlobe]);

  useEffect(() => {
    const gCanvas = globeCanvasRef.current;
    if (!gCanvas || expandedMode === 'vista') return;
    const starColor = primaryStar?.colorHex || '#fff4e6';
    const starT = primaryStar?.Teff || 5778;
    if (surfaceModelRef.current) {
      renderPlanetGlobeToCanvas(gCanvas, planet, moon, starColor, starT, moonIndex, false, rotYaw, rotPitch, isDraggingGlobe || autoSpin, true, surfaceModelRef.current);
      return;
    }
    renderFastGlobePreview(gCanvas, planet, moon, starColor, moonIndex);
    const curSeq = ++renderSeqRef.current;
    setIsDrawingLive(true);
    const timer = setTimeout(() => {
      if (curSeq !== renderSeqRef.current) return;
      requestAnimationFrame(() => {
        if (curSeq !== renderSeqRef.current) return;
        const targetCanvas = globeCanvasRef.current;
        if (targetCanvas) {
          surfaceModelRef.current = renderPlanetGlobeToCanvas(targetCanvas, planet, moon, starColor, starT, moonIndex, false, rotYaw, rotPitch, false, true, null);
        }
        setIsSurfaceReady(true);
        setIsDrawingLive(false);
      });
    }, 25);
    return () => clearTimeout(timer);
  }, [planet, moon, primaryStar, moonIndex, expandedMode, rotYaw, rotPitch, isDraggingGlobe, autoSpin, worldSeed]);

  useEffect(() => {
    const vCanvas = vistaCanvasRef.current;
    if (!vCanvas || (expandedMode !== 'split' && expandedMode !== 'vista')) return;
    renderPlanetHorizonVistaToCanvas(vCanvas, {
      planet, moon, isMoon, pClass, hydro, gases, pBar, Tsurf, Teq, iceF, gasF,
      tilt, spinState, rings, sudarsky, isTidallyLockedPlanet, isGasOrFluidEnvelope,
      worldSeed, primaryStar, stars, starRgb, solvent, hasBio, covPct, moonIndex,
    });
  }, [planet, moon, isMoon, pClass, hydro, gases, pBar, Tsurf, Teq, iceF, gasF, tilt, spinState, rings, sudarsky, isTidallyLockedPlanet, isGasOrFluidEnvelope, worldSeed, primaryStar, stars, starRgb, solvent, hasBio, covPct, moonIndex, expandedMode]);

  useEffect(() => {
    const iCanvas = interiorCanvasRef.current;
    if (iCanvas && (expandedMode === 'split' || expandedMode === 'interior')) {
      const rockF = isMoon && moon ? moon.rockFrac : planet.rockFrac;
      const isGG = !isMoon && (planet.planetClass.includes('Gas Giant') || planet.planetClass.includes('Hot Jupiter') || planet.planetClass.includes('Ice Giant') || planet.planetClass.includes('Neptune') || planet.planetClass.includes('Gas Dwarf'));
      const isSC = pClass.includes('Supercritical') || pClass.includes('Steam') || pClass.includes('Water Giant') || (hydro?.solvent?.toLowerCase().includes('supercritical') ?? false);
      renderInteriorComposition(iCanvas, rockF, iceF, gasF, hydro, isGG, isSC);
    }
  }, [planet, moon, isMoon, pClass, hydro, iceF, gasF, expandedMode]);

  return (
    <div className="bg-[#111826] border border-[#2a3852] rounded-xl p-3 flex flex-col gap-2.5">
      {/* Header & View Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {solvent && (
            <span className="px-2 py-0.5 rounded bg-sky-950/90 border border-sky-700/70 text-[10px] font-mono text-sky-300">
              {covPct > 0 && covPct < 100
                ? `${covPct}% ${formatSolventName(solvent)} Seas / ${100 - covPct}% Solid`
                : covPct === 100
                ? `100% Global ${formatSolventName(solvent)} Ocean`
                : formatSolventName(solvent)}
            </span>
          )}
          {hasBio && (
            <span className="px-2 py-0.5 rounded bg-emerald-950/90 border border-emerald-600/70 text-[10px] font-mono text-emerald-300 font-bold">
              ðŸ§¬ Active Biosphere
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 text-[11px] font-mono">
          <button
            type="button"
            onClick={() => setExpandedMode('split')}
            className={`px-2 py-0.5 rounded cursor-pointer transition ${
              expandedMode === 'split'
                ? 'bg-sky-600 text-white font-bold'
                : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            Split View
          </button>
          <button
            type="button"
            onClick={() => setExpandedMode('globe')}
            className={`px-2 py-0.5 rounded flex items-center gap-1 cursor-pointer transition ${
              expandedMode === 'globe'
                ? 'bg-sky-600 text-white font-bold'
                : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            <Globe className="w-3 h-3" />
            Globe
          </button>
          <button
            type="button"
            onClick={() => setExpandedMode('interior')}
            className={`px-2 py-0.5 rounded flex items-center gap-1 cursor-pointer transition ${
              expandedMode === 'interior'
                ? 'bg-sky-600 text-white font-bold'
                : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            <Layers className="w-3 h-3" />
            Interior
          </button>
          <button
            type="button"
            onClick={() => setExpandedMode('vista')}
            className={`px-2 py-0.5 rounded flex items-center gap-1 cursor-pointer transition ${
              expandedMode === 'vista'
                ? 'bg-sky-600 text-white font-bold'
                : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
            }`}
          >
            <Eye className="w-3 h-3" />
            Surface
          </button>
        </div>
      </div>

      {/* Canvases Container */}
      <div
        className={`grid gap-3 ${
          expandedMode === 'split' ? 'grid-cols-1 md:grid-cols-12' : 'grid-cols-1'
        }`}
      >
        {/* Left: Interactive 3D-Rotatable Procedural Orbital Globe */}
        {(expandedMode === 'split' || expandedMode === 'globe') && (
          <div
            onDoubleClick={(e) => {
              e.stopPropagation();
              onOpenSurfaceGen?.();
            }}
            title="Drag to rotate â€¢ Double-click to open Planetary Surface Generator"
            className={`${
              expandedMode === 'split' ? 'md:col-span-4' : 'w-full'
            } relative bg-[#050810] rounded-lg border border-slate-800/90 overflow-hidden flex items-center justify-center p-2 select-none ${
              isDraggingGlobe ? 'cursor-grabbing' : 'cursor-grab'
            }`}
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              setIsDraggingGlobe(true);
              dragGlobeRef.current = {
                startX: e.clientX,
                startY: e.clientY,
                startYaw: rotYaw,
                startPitch: rotPitch,
              };
            }}
            onMouseMove={(e) => {
              if (!isDraggingGlobe || !dragGlobeRef.current) return;
              const dx = e.clientX - dragGlobeRef.current.startX;
              const dy = e.clientY - dragGlobeRef.current.startY;
              setRotYaw(dragGlobeRef.current.startYaw - dx * 0.015);
              setRotPitch(dragGlobeRef.current.startPitch + dy * 0.014);
            }}
            onMouseUp={() => {
              setIsDraggingGlobe(false);
              dragGlobeRef.current = null;
            }}
            onMouseLeave={() => {
              if (isDraggingGlobe) {
                setIsDraggingGlobe(false);
                dragGlobeRef.current = null;
              }
            }}
            onTouchStart={(e) => {
              if (e.touches.length !== 1) return;
              const t = e.touches[0];
              setIsDraggingGlobe(true);
              dragGlobeRef.current = {
                startX: t.clientX,
                startY: t.clientY,
                startYaw: rotYaw,
                startPitch: rotPitch,
              };
            }}
            onTouchMove={(e) => {
              if (!isDraggingGlobe || !dragGlobeRef.current || e.touches.length !== 1)
                return;
              const t = e.touches[0];
              const dx = t.clientX - dragGlobeRef.current.startX;
              const dy = t.clientY - dragGlobeRef.current.startY;
              setRotYaw(dragGlobeRef.current.startYaw - dx * 0.015);
              setRotPitch(dragGlobeRef.current.startPitch + dy * 0.014);
            }}
            onTouchEnd={() => {
              setIsDraggingGlobe(false);
              dragGlobeRef.current = null;
            }}
          >
            {/* Top 3D Globe Controls Bar */}
            <div
              className="absolute top-2 left-2 right-2 z-10 flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-1 bg-black/70 backdrop-blur-xs px-1.5 py-0.5 rounded border border-slate-800">
                <button
                  type="button"
                  onClick={() => setAutoSpin((s) => !s)}
                  className={`px-1.5 py-0.5 rounded flex items-center gap-1 cursor-pointer transition ${
                    autoSpin
                      ? 'bg-sky-600 text-white font-bold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                  title="Toggle 3D Auto-Spin"
                >
                  {autoSpin ? (
                    <Pause className="w-2.5 h-2.5" />
                  ) : (
                    <Play className="w-2.5 h-2.5" />
                  )}
                  Spin
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAutoSpin(false);
                    setRotYaw(-0.52);
                    setRotPitch(-0.18);
                  }}
                  className="px-1.5 py-0.5 rounded text-amber-300 hover:bg-slate-800 cursor-pointer"
                  title="Face Substellar / Dayside Center"
                >
                  â˜€ Dayside
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAutoSpin(false);
                    setRotYaw(0);
                    setRotPitch(0);
                  }}
                  className="px-1.5 py-0.5 rounded text-sky-300 hover:bg-slate-800 cursor-pointer"
                  title="Face Terminator / Default Angle"
                >
                  â— Term
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAutoSpin(false);
                    setRotYaw(2.55);
                    setRotPitch(0.18);
                  }}
                  className="px-1.5 py-0.5 rounded text-indigo-300 hover:bg-slate-800 cursor-pointer"
                  title="Face Anti-Stellar / Nightside"
                >
                  â˜¾ Night
                </button>
                {(Math.abs(rotYaw) > 0.01 || Math.abs(rotPitch) > 0.01) && (
                  <button
                    type="button"
                    onClick={() => {
                      setAutoSpin(false);
                      setRotYaw(0);
                      setRotPitch(0);
                    }}
                    className="p-0.5 rounded text-slate-400 hover:text-white cursor-pointer"
                    title="Reset 3D Orientation"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Live Drawing Telemetry Overlay */}
            {isDrawingLive && (
              <div className="absolute inset-0 bg-[#050810]/35 backdrop-blur-[1px] flex flex-col items-center justify-center gap-1.5 pointer-events-none z-20 transition-opacity duration-300">
                <div className="relative w-8 h-8 flex items-center justify-center">
                  <div className="absolute inset-0 rounded-full border border-sky-500/30 border-t-sky-400 animate-spin" />
                  <Globe className="w-4 h-4 text-sky-400 animate-pulse" />
                </div>
                <span className="text-[9px] font-mono font-bold text-sky-300 tracking-wider uppercase animate-pulse">
                  Drawing Surface &amp; Clouds Live...
                </span>
              </div>
            )}

            {/* Live Surface Telemetry Status Badge */}
            <div className="absolute bottom-2 left-2 z-10 flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#050810]/85 border border-slate-800 text-[9px] font-mono shadow-sm backdrop-blur-xs pointer-events-none">
              <span className={`w-1.5 h-1.5 rounded-full ${isSurfaceReady ? 'bg-emerald-400' : 'bg-sky-400 animate-ping'}`} />
              <span className={isSurfaceReady ? 'text-slate-300' : 'text-sky-300 font-semibold'}>
                {isSurfaceReady ? 'Surface Live' : 'Drawing Surface...'}
              </span>
            </div>

            <canvas
              ref={globeCanvasRef}
              width={240}
              height={180}
              className={`${
                expandedMode === 'globe' ? 'h-64' : 'h-40'
              } w-auto object-contain rounded pointer-events-none transition-opacity duration-300 ${
                isDrawingLive && !isSurfaceReady ? 'opacity-85' : 'opacity-100'
              }`}
            />
          </div>
        )}

        {/* Middle: Internal Composition Cutaway (To the left of the surface vista) */}
        {(expandedMode === 'split' || expandedMode === 'interior') && (
          <div
            className={`${
              expandedMode === 'split' ? 'md:col-span-3' : 'w-full'
            } relative bg-[#050810] rounded-lg border border-slate-800/90 overflow-hidden flex flex-col items-center justify-center p-2 select-none`}
          >
            <div className="absolute top-2 left-2 z-10 flex items-center gap-1 text-[10px] font-mono bg-black/70 backdrop-blur-xs px-1.5 py-0.5 rounded border border-slate-800 text-slate-300">
              <Layers className="w-2.5 h-2.5 text-amber-400" />
              <span>Interior Cutaway</span>
            </div>
            <canvas
              ref={interiorCanvasRef}
              width={280}
              height={180}
              className={`${
                expandedMode === 'interior' ? 'h-64' : 'h-40'
              } w-auto object-contain rounded`}
            />
          </div>
        )}

        {/* Right: Panoramic Surface Horizon / Atmospheric Cloud-Top Vista */}
        {(expandedMode === 'split' || expandedMode === 'vista') && (
          <div
            onDoubleClick={(e) => {
              e.stopPropagation();
              onOpenSurfaceGen?.();
            }}
            title="Double-click to open Planetary Surface Generator"
            className={`${
              expandedMode === 'split' ? 'md:col-span-5' : 'w-full'
            } relative bg-[#050810] rounded-lg border border-slate-800/90 overflow-hidden flex items-center justify-center cursor-pointer`}
          >
            {isDrawingLive && (
              <div className="absolute inset-0 bg-[#050810]/35 backdrop-blur-[1px] flex flex-col items-center justify-center gap-1.5 pointer-events-none z-20">
                <div className="w-5 h-5 rounded-full border border-amber-500/30 border-t-amber-400 animate-spin" />
                <span className="text-[9px] font-mono font-bold text-amber-300 tracking-wider uppercase animate-pulse">
                  Drawing Horizon Vista...
                </span>
              </div>
            )}

            <div className="absolute bottom-2 left-2 z-10 flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#050810]/85 border border-slate-800 text-[9px] font-mono shadow-sm backdrop-blur-xs pointer-events-none">
              <span className={`w-1.5 h-1.5 rounded-full ${isSurfaceReady ? 'bg-emerald-400' : 'bg-amber-400 animate-ping'}`} />
              <span className={isSurfaceReady ? 'text-slate-300' : 'text-amber-300 font-semibold'}>
                {isSurfaceReady ? 'Horizon Vista Live' : 'Drawing Vista...'}
              </span>
            </div>

            <canvas
              ref={vistaCanvasRef}
              width={380}
              height={180}
              className={`${
                expandedMode === 'vista' ? 'h-64' : 'h-40'
              } w-full object-cover`}
            />
          </div>
        )}
      </div>
    </div>
  );
};
