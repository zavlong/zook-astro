import React from 'react';
import { Compass, Minimize2, X, Globe, Sun } from 'lucide-react';
import { StarSystem } from '../../../types/astrophysics';
import { computePlanetPhysics } from '../../../core/astrophysics/planetEvolution';
import { CircumstellarView3D } from '../../canvas/CircumstellarView3D';
import { Badge, Button, TelemetryStat } from '../index';

interface ExpandedSolarSystemTheaterProps {
  selectedStar: StarSystem;
  selectedPlanetIndex: number;
  onSelectPlanet: (index: number) => void;
  onClose: () => void;
}

export const ExpandedSolarSystemTheater: React.FC<ExpandedSolarSystemTheaterProps> = ({
  selectedStar,
  selectedPlanetIndex,
  onSelectPlanet,
  onClose,
}) => {
  const state = selectedStar.starState;
  const curPlanet =
    selectedPlanetIndex >= 0 ? selectedStar.planets[selectedPlanetIndex] : null;
  const curPhys = curPlanet
    ? computePlanetPhysics(curPlanet, state, selectedStar.progenitorMass)
    : null;

  return (
    <div
      id="section-10-expanded-solar-system-theater"
      data-section="Expanded 3D Solar System Theater"
      className="zk-overlay-panel fixed inset-3 z-50 flex flex-col p-3 gap-2.5"
    >
      {/* Theater Header Bar */}
      <header className="flex items-center justify-between gap-3 pb-2.5 border-b border-line">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="size-7 rounded-sm bg-surface-2 border border-line-strong flex items-center justify-center shrink-0">
            <Compass className="size-4 text-accent" aria-hidden />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-nowrap">
              <h2 className="text-[14px] font-semibold text-ink font-mono truncate">
                {selectedStar.name} · Circumstellar 3D
              </h2>
              <Badge tone="accent" variant="soft" className="shrink-0">
                {state.spectralMK}
              </Badge>
            </div>
            <p className="zk-num text-[11px] text-ink-2 truncate">
              {state.phase} · {state.currentMass.toFixed(2)} M☉ ·{' '}
              {state.L >= 100 ? Math.round(state.L).toLocaleString() : state.L.toFixed(2)} L☉ ·
              HZ {state.rInHZ.toFixed(2)}–{state.rOutHZ.toFixed(2)} AU
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-mono text-ink-3 hidden sm:inline">
            Press <kbd className="px-1 rounded-xs border border-line text-ink">Esc</kbd> to exit
          </span>
          <Button variant="secondary" size="sm" icon={<Minimize2 />} onClick={onClose}>
            Minimize
          </Button>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            icon={<X />}
            onClick={onClose}
            aria-label="Close expanded theater"
          />
        </div>
      </header>

      {/* Main 3D Viewport */}
      <div className="flex-1 relative w-full min-h-0 rounded-sm overflow-hidden border border-line">
        <CircumstellarView3D
          selectedStar={selectedStar}
          selectedPlanetIndex={selectedPlanetIndex}
          onSelectPlanet={onSelectPlanet}
          isExpanded={true}
          onToggleExpand={onClose}
        />
      </div>

      {/* Theater Bottom Quick Planet Selector & Live Telemetry Bar */}
      <footer className="bg-surface-1 rounded-sm p-2 border border-line flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto min-w-0">
          <span className="zk-label shrink-0 mr-1">Focus</span>
          <Button
            variant="ghost"
            size="xs"
            icon={<Sun className="text-accent" />}
            aria-pressed={selectedPlanetIndex === -1}
            onClick={() => onSelectPlanet(-1)}
            title="Center on Host Star"
          >
            Host Star
          </Button>
          {selectedStar.planets.map((p, idx) => {
            const isSelected = idx === selectedPlanetIndex;
            const phys = computePlanetPhysics(p, state, selectedStar.progenitorMass);
            return (
              <Button
                key={p.id}
                variant="ghost"
                size="xs"
                aria-pressed={isSelected}
                onClick={() => onSelectPlanet(idx)}
                className="zk-num"
              >
                <span
                  className="size-2 rounded-full shrink-0"
                  style={{ backgroundColor: p.color }}
                />
                <span>{p.name}</span>
                <span className="text-ink-3">({phys.currentA.toFixed(2)} AU)</span>
              </Button>
            );
          })}
        </div>

        {curPlanet && curPhys && (
          <div className="flex items-center gap-4 shrink-0 pl-3 border-l border-line">
            <div className="flex items-center gap-1.5 text-xs font-mono">
              <Globe className="size-3.5 text-signal shrink-0" aria-hidden />
              <span className="font-semibold text-ink">{curPlanet.name}</span>
              <span className="text-ink-2 hidden md:inline">{curPlanet.type}</span>
            </div>
            <TelemetryStat
              size="sm"
              label="Surface"
              value={`${curPhys.tsurf} K`}
              unit={`(${curPhys.tsurfC}°C)`}
              className="hidden sm:block"
            />
            <Badge
              tone={
                curPhys.isEngulfed
                  ? 'danger'
                  : curPhys.status === 'Candidate Habitable'
                    ? 'ok'
                    : 'neutral'
              }
              variant="soft"
              dot
            >
              {curPhys.status}
            </Badge>
          </div>
        )}
      </footer>
    </div>
  );
};
