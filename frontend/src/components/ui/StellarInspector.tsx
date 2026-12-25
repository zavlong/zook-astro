import React, { useState, useEffect, useRef } from 'react';
import { Clock, Maximize2 } from 'lucide-react';
import { R_EARTH_KM } from '../../core/astrophysics/constants';
import { StarSystem } from '../../types/astrophysics';
import { HRDiagramCanvas } from '../canvas/HRDiagramCanvas';
import { CircumstellarView3D } from '../canvas/CircumstellarView3D';
import { PlanetDossier } from './PlanetDossier';
import { ExpandedSolarSystemTheater } from './inspector/ExpandedSolarSystemTheater';
import { Badge, Button, Slider, TelemetryStat, EmptyState } from './index';

interface StellarInspectorProps {
  selectedStar: StarSystem | null;
  onScrubProgress: (progressPct: number) => void;
  selectedPlanetIndex: number;
  onSelectPlanet: (index: number) => void;
}

export const StellarInspector: React.FC<StellarInspectorProps> = ({
  selectedStar,
  onScrubProgress,
  selectedPlanetIndex,
  onSelectPlanet,
}) => {
  const [isExpanded3D, setIsExpanded3D] = useState(false);

  const [dualSplit, setDualSplit] = useState(() => {
    try {
      const saved = localStorage.getItem('zook_astro_dual_split');
      if (saved) return parseFloat(saved);
    } catch {}
    return 48;
  });

  const [dualHeight, setDualHeight] = useState(() => {
    try {
      const saved = localStorage.getItem('zook_astro_dual_height');
      if (saved) return parseInt(saved, 10);
    } catch {}
    return 150;
  });

  const dualContainerRef = useRef<HTMLDivElement>(null);
  const isDraggingDualSplitRef = useRef(false);
  const isDraggingHeightRef = useRef(false);
  const startDragYRef = useRef(0);
  const startHeightRef = useRef(150);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isExpanded3D) {
        setIsExpanded3D(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isExpanded3D]);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isDraggingDualSplitRef.current && dualContainerRef.current) {
        const rect = dualContainerRef.current.getBoundingClientRect();
        if (rect.width > 0) {
          const mouseX = e.clientX - rect.left;
          const pct = Math.max(22, Math.min(78, (mouseX / rect.width) * 100));
          setDualSplit(pct);
          try {
            localStorage.setItem('zook_astro_dual_split', pct.toString());
          } catch {}
        }
      }

      if (isDraggingHeightRef.current) {
        const deltaY = e.clientY - startDragYRef.current;
        const newHeight = Math.max(110, Math.min(420, startHeightRef.current + deltaY));
        setDualHeight(newHeight);
        try {
          localStorage.setItem('zook_astro_dual_height', newHeight.toString());
        } catch {}
      }
    };

    const handleMouseUp = () => {
      if (isDraggingDualSplitRef.current || isDraggingHeightRef.current) {
        isDraggingDualSplitRef.current = false;
        isDraggingHeightRef.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  const startDragSplit = () => {
    isDraggingDualSplitRef.current = true;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const startDragHeight = (e: React.MouseEvent) => {
    isDraggingHeightRef.current = true;
    startDragYRef.current = e.clientY;
    startHeightRef.current = dualHeight;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
  };

  const resetDualPanes = () => {
    setDualSplit(48);
    setDualHeight(150);
    try {
      localStorage.setItem('zook_astro_dual_split', '48');
      localStorage.setItem('zook_astro_dual_height', '150');
    } catch {}
  };

  if (!selectedStar) {
    return (
      <aside className="zk-panel w-full h-full p-4 flex items-center justify-center">
        <EmptyState
          size="inline"
          title="No star selected"
          description="Select a star in the 3D sector viewport to inspect its evolution and exoplanets."
        />
      </aside>
    );
  }

  const state = selectedStar.starState;

  let radValue = '';
  let radUnit = '';
  if (state.radiusRsun < 0.0001) {
    radValue = state.radiusKm.toFixed(1);
    radUnit = 'km';
  } else if (state.radiusRsun < 0.1) {
    radValue = state.radiusRsun.toFixed(4);
    radUnit = `R☉ (${(state.radiusKm / R_EARTH_KM).toFixed(1)} R⊕)`;
  } else if (state.radiusAU >= 0.05) {
    radValue = state.radiusRsun.toFixed(1);
    radUnit = `R☉ (${state.radiusAU.toFixed(2)} AU)`;
  } else {
    radValue = state.radiusRsun.toFixed(3);
    radUnit = 'R☉';
  }

  return (
    <>
      <aside className="zk-panel w-full h-full p-3 flex flex-col gap-3 min-h-0 overflow-y-auto">
        {/* SEC-04: Star Header & Derived MK Classification */}
        <header
          id="section-04-stellar-telemetry"
          data-section="Stellar Inspector & MK Telemetry"
          className="pb-2.5 border-b border-line flex items-start justify-between gap-2"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-nowrap">
              <span
                className="size-2.5 rounded-full shrink-0 border border-white/20"
                style={{ backgroundColor: selectedStar.colorData.hex }}
              />
              <h2 className="text-[14px] font-semibold text-ink font-mono truncate">
                {selectedStar.name}
              </h2>
              <Badge tone="accent" variant="soft" className="shrink-0">
                {state.spectralMK}
              </Badge>
            </div>
            <p className="text-[11px] text-ink-2 font-mono mt-1 truncate">
              {state.spectralDesc} · {state.ageText}
            </p>
          </div>
          <Badge tone="signal" className="shrink-0">
            {state.phase.split('(')[0].trim()}
          </Badge>
        </header>

        {/* SEC-05: Evolution Timeline Scrubber */}
        <section
          id="section-05-timeline-scrubber"
          data-section="Evolutionary Timeline Scrubber"
          className="pb-3 border-b border-line flex flex-col gap-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="zk-label flex items-center gap-1.5 whitespace-nowrap">
              <Clock className="size-3 text-accent" aria-hidden />
              Evolutionary Scrub
            </span>
            <span className="zk-num text-[11px] text-accent whitespace-nowrap">
              {state.ageText} · {state.phase.split('(')[0].trim()}
            </span>
          </div>
          <Slider
            label="Timeline"
            min={0}
            max={100}
            step={0.05}
            unit="%"
            value={selectedStar.progressPct}
            onChange={onScrubProgress}
          />
          <div className="flex justify-between text-[9px] text-ink-3 font-mono">
            <span>ZAMS</span>
            <span>TAMS</span>
            <span>RGB/HB</span>
            <span>Unveil/SN</span>
            <span>Remnant</span>
          </div>
        </section>

        {/* Astrophysics Derived Telemetry Grid */}
        <section className="grid grid-cols-2 gap-x-3 gap-y-2.5 pb-3 border-b border-line">
          <TelemetryStat
            size="sm"
            label="Progenitor Mass"
            value={selectedStar.progenitorMass.toFixed(2)}
            unit="M☉"
          />
          <TelemetryStat
            size="sm"
            label="Current Mass"
            value={state.currentMass.toFixed(2)}
            unit="M☉"
          />
          <TelemetryStat
            size="sm"
            label="Radius (R*)"
            value={radValue}
            unit={radUnit}
            tone="accent"
          />
          <TelemetryStat
            size="sm"
            label="Luminosity"
            value={state.L >= 100 ? Math.round(state.L).toLocaleString() : state.L.toFixed(2)}
            unit="L☉"
          />
          <TelemetryStat
            size="sm"
            label="Effective Temp"
            value={state.Teff > 0 ? Math.round(state.Teff).toLocaleString() : '0'}
            unit={state.Teff > 0 ? 'K' : '(Singularity)'}
          />
          <TelemetryStat
            size="sm"
            label="Habitable Zone"
            value={state.isSupernova ? 'Sterilized' : `${state.rInHZ.toFixed(2)}–${state.rOutHZ.toFixed(2)}`}
            unit={state.isSupernova ? undefined : 'AU'}
            tone={state.isSupernova ? 'danger' : 'ok'}
          />
        </section>

        {/* Companion Stars (if Multi-Star System) */}
        {selectedStar.companionStars && selectedStar.companionStars.length > 0 && (
          <section className="pb-2.5 border-b border-line flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-mono">
            <span className="zk-label">Companions</span>
            <div className="flex flex-wrap gap-1">
              {selectedStar.companionStars.map((comp) => (
                <Badge key={comp.label} variant="outline" className="gap-1">
                  <span
                    className="size-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: comp.colorHex }}
                  />
                  {comp.label}: {comp.spectralType} ({comp.mass} M☉)
                </Badge>
              ))}
            </div>
          </section>
        )}

        {/* RESIZABLE DUAL LOWER PANES: HR TRACK & 3D CIRCUMSTELLAR ORBIT VIEW */}
        <section className="flex flex-col gap-1">
          <div
            ref={dualContainerRef}
            style={{ height: `${dualHeight}px` }}
            className="flex flex-row gap-0 w-full min-h-[110px] relative select-none"
          >
            {/* SEC-06: HR Diagram */}
            <div
              style={{ width: `${dualSplit}%` }}
              className="bg-surface-2 p-1.5 rounded-sm border border-line flex flex-col gap-1 min-w-[115px] shrink-0 h-full overflow-hidden"
            >
              <div className="flex justify-between items-center gap-1 flex-nowrap">
                <span className="zk-label whitespace-nowrap truncate">HR Track</span>
                <span className="zk-num text-[10px] text-signal whitespace-nowrap shrink-0">
                  log L {Math.log10(Math.max(1e-5, state.L)).toFixed(1)}
                </span>
              </div>
              <div className="flex-1 w-full min-h-0 overflow-hidden relative">
                <HRDiagramCanvas selectedStar={selectedStar} />
              </div>
            </div>

            <div
              onMouseDown={startDragSplit}
              onDoubleClick={resetDualPanes}
              title="Drag to resize HR Track vs 3D Orbits · Double-click to reset"
              className="w-2 h-full cursor-col-resize flex items-center justify-center group z-10 shrink-0"
            >
              <div className="w-px h-8 bg-line-strong group-hover:bg-accent group-hover:h-12 transition-all" />
            </div>

            {/* SEC-07: Circumstellar 3D Orbit View */}
            <div
              id="section-07-solar-system-3d"
              data-section="Circumstellar Solar System 3D Viewport"
              style={{ width: `${100 - dualSplit}%` }}
              className="bg-surface-2 p-1.5 rounded-sm border border-line flex flex-col gap-1 min-w-[140px] flex-1 h-full overflow-hidden relative"
            >
              <div className="flex justify-between items-center gap-1 flex-nowrap">
                <span className="zk-label whitespace-nowrap truncate">3D Orbits &amp; HZ</span>
                <Button
                  variant="ghost"
                  size="xs"
                  icon={<Maximize2 />}
                  onClick={() => setIsExpanded3D(true)}
                  className="shrink-0 whitespace-nowrap"
                  title="Expand Solar System View to Full 3D Theater"
                >
                  Expand
                </Button>
              </div>
              <div className="flex-1 w-full min-h-0 rounded-xs border border-line overflow-hidden relative">
                {!isExpanded3D && (
                  <CircumstellarView3D
                    selectedStar={selectedStar}
                    selectedPlanetIndex={selectedPlanetIndex}
                    onSelectPlanet={onSelectPlanet}
                    isExpanded={false}
                    onToggleExpand={() => setIsExpanded3D(true)}
                  />
                )}
              </div>
            </div>
          </div>

          <div
            onMouseDown={startDragHeight}
            onDoubleClick={resetDualPanes}
            title="Drag vertically to resize · Double-click to reset"
            className="w-full h-2 cursor-row-resize flex items-center justify-center group"
          >
            <div className="h-px w-14 bg-line-strong group-hover:bg-accent group-hover:w-24 transition-all" />
          </div>
        </section>

        {/* SEC-08 & SEC-09: Selected Planet Dossier & Fleet List */}
        <PlanetDossier
          selectedStar={selectedStar}
          selectedPlanetIndex={selectedPlanetIndex}
          onSelectPlanet={onSelectPlanet}
        />
      </aside>

      {isExpanded3D && (
        <ExpandedSolarSystemTheater
          selectedStar={selectedStar}
          selectedPlanetIndex={selectedPlanetIndex}
          onSelectPlanet={onSelectPlanet}
          onClose={() => setIsExpanded3D(false)}
        />
      )}
    </>
  );
};
