import React, { useState, useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';
import { M_JUP_EARTH, R_JUP_EARTH } from '../../core/astrophysics/constants';
import { computePlanetPhysics } from '../../core/astrophysics/planetEvolution';
import { StarSystem } from '../../types/astrophysics';
import { formatSemiMajorAxisKm } from '../stargen/types';
import { Badge, Button } from './index';
import {
  CompositionBar,
  HydrosphereCard,
  MagnetosphereCard,
  RingsAndMoonsSection,
  getDossierStatusTone,
} from './PlanetDossierSections';

interface PlanetDossierProps {
  selectedStar: StarSystem;
  selectedPlanetIndex: number;
  onSelectPlanet: (index: number) => void;
}

export const PlanetDossier: React.FC<PlanetDossierProps> = ({
  selectedStar,
  selectedPlanetIndex,
  onSelectPlanet,
}) => {
  const [selectedMoonIdx, setSelectedMoonIdx] = useState<number | null>(null);

  useEffect(() => {
    setSelectedMoonIdx(null);
  }, [selectedStar.id, selectedPlanetIndex]);

  const curPlanet = selectedStar.planets[selectedPlanetIndex] || selectedStar.planets[0];
  if (!curPlanet) return null;

  const pPhys = computePlanetPhysics(
    curPlanet,
    selectedStar.starState,
    selectedStar.progenitorMass
  );

  const activeMoon =
    selectedMoonIdx !== null && curPlanet.moons ? curPlanet.moons[selectedMoonIdx] : null;

  const rockPct = (((activeMoon ? activeMoon.rockFrac : curPlanet.rockFrac) ?? 1) * 100).toFixed(1);
  const icePct = (((activeMoon ? activeMoon.iceFrac : curPlanet.iceFrac) ?? 0) * 100).toFixed(1);
  const gasPct = (((activeMoon ? activeMoon.gasFrac : curPlanet.gasFrac) ?? 0) * 100).toFixed(1);

  const activeGases = activeMoon ? activeMoon.gases : curPlanet.gases;
  const gasKeys = activeGases ? Object.keys(activeGases) : [];
  const gasBreakdown = gasKeys
    .map((k) => `${k}: ${((activeGases![k] || 0) * 100).toFixed(1)}%`)
    .join(' · ');

  const activeHydro = activeMoon ? activeMoon.hydrosphere : curPlanet.hydrosphere;
  const activeMagField = activeMoon ? activeMoon.magneticField : curPlanet.magneticField;

  return (
    <div className="flex flex-col gap-2.5">
      {/* Active Planet / Moon Dossier Card */}
      <section
        id="section-08-planet-dossier"
        data-section="Selected Exoplanet Dossier"
        className="bg-surface-2 rounded-sm border border-line-strong p-2.5 flex flex-col gap-2"
      >
        <header className="flex items-center justify-between gap-2 border-b border-line pb-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="size-2.5 rounded-full shrink-0"
              style={{ backgroundColor: curPlanet.color }}
            />
            <span className="text-xs font-semibold text-ink font-mono truncate">
              {activeMoon ? `${curPlanet.name} · ${activeMoon.name}` : curPlanet.name}
            </span>
            <span className="text-[10px] font-mono text-ink-2 truncate">
              {activeMoon ? activeMoon.moonClass : curPlanet.type}
            </span>
          </div>
          {activeMoon ? (
            <Button
              variant="ghost"
              size="xs"
              icon={<ArrowLeft />}
              onClick={() => setSelectedMoonIdx(null)}
              className="shrink-0"
            >
              Planet
            </Button>
          ) : (
            <Badge
              tone={getDossierStatusTone(pPhys.status, pPhys.isEngulfed)}
              variant="soft"
              className="shrink-0"
            >
              {pPhys.status}
            </Badge>
          )}
        </header>

        {activeMoon ? (
          <div className="grid grid-cols-3 gap-x-2 gap-y-1 text-[10px] zk-num">
            <div>
              <span className="text-ink-3">Orbit a:</span>{' '}
              <span className="text-ink font-medium">{formatSemiMajorAxisKm(activeMoon.a_km)}</span>
            </div>
            <div>
              <span className="text-ink-3">Period:</span>{' '}
              <span className="text-ink">
                {activeMoon.periodDays} d{activeMoon.retrograde ? ' (R)' : ''}
              </span>
            </div>
            <div>
              <span className="text-ink-3">e / i:</span>{' '}
              <span className="text-ink">
                {activeMoon.e} / {activeMoon.incDeg}°
              </span>
            </div>
            <div>
              <span className="text-ink-3">Mass:</span>{' '}
              <span className="text-ink">
                {(() => {
                  const mLunar =
                    activeMoon.massLunar > 0
                      ? activeMoon.massLunar
                      : +((activeMoon.massEarth / 0.0123000371).toPrecision(3));
                  return mLunar < 1 ? `${mLunar} M☾` : `${mLunar} M☾ (${activeMoon.massEarth} M⊕)`;
                })()}
              </span>
            </div>
            <div>
              <span className="text-ink-3">Radius:</span>{' '}
              <span className="text-ink">{activeMoon.radiusKm.toLocaleString()} km</span>
            </div>
            <div>
              <span className="text-ink-3">g / ρ:</span>{' '}
              <span className="text-ink">
                {activeMoon.gravityG}g ({activeMoon.densityGcm3})
              </span>
            </div>
            <div>
              <span className="text-ink-3">Tidal:</span>{' '}
              <span className="text-accent">{activeMoon.tidalW} TW</span>
            </div>
            <div>
              <span className="text-ink-3">Teq:</span>{' '}
              <span className="text-ink">{activeMoon.T_eq} K</span>
            </div>
            <div>
              <span className="text-ink-3">Tsurf:</span>{' '}
              <span className="text-accent font-semibold">{activeMoon.surfaceTempK} K</span>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-x-2 gap-y-1 text-[10px] zk-num">
            <div>
              <span className="text-ink-3">a(t):</span>{' '}
              <span className="text-ink font-medium">{pPhys.currentA.toFixed(3)} AU</span>
            </div>
            <div>
              <span className="text-ink-3">Period:</span>{' '}
              <span className="text-ink">
                {pPhys.periodDays >= 1000
                  ? `${(pPhys.periodDays / 365.25).toFixed(1)} yr`
                  : `${Math.round(pPhys.periodDays)} d`}
              </span>
            </div>
            <div>
              <span className="text-ink-3">Ecc:</span>{' '}
              <span className="text-ink">{curPlanet.ecc.toFixed(3)}</span>
            </div>
            <div>
              <span className="text-ink-3">Mass:</span>{' '}
              <span className="text-ink">
                {curPlanet.massEarth >= 15
                  ? `${(curPlanet.massEarth / M_JUP_EARTH).toFixed(2)} MJ`
                  : `${curPlanet.massEarth.toFixed(2)} M⊕`}
              </span>
            </div>
            <div>
              <span className="text-ink-3">Radius:</span>{' '}
              <span className="text-ink">
                {curPlanet.radiusEarth >= 6
                  ? `${(curPlanet.radiusEarth / R_JUP_EARTH).toFixed(2)} RJ`
                  : `${curPlanet.radiusEarth.toFixed(2)} R⊕`}
              </span>
            </div>
            <div>
              <span className="text-ink-3">Grav:</span>{' '}
              <span className="text-ink">{pPhys.gravityG}g</span>
            </div>
            <div>
              <span className="text-ink-3">Flux:</span>{' '}
              <span className="text-ink">
                {pPhys.fluxRatio >= 10 ? `${Math.round(pPhys.fluxRatio)} S☉` : `${pPhys.fluxRatio.toFixed(2)} S☉`}
              </span>
            </div>
            <div>
              <span className="text-ink-3">Teq:</span>{' '}
              <span className="text-ink">
                {pPhys.teq} K{curPlanet.greenhouse > 0 ? ` (+${Math.round(curPlanet.greenhouse)}K)` : ''}
              </span>
            </div>
            <div>
              <span className="text-ink-3">
                {curPlanet.pressureBar === null ||
                curPlanet.type.includes('Supercritical') ||
                curPlanet.type.includes('Giant') ||
                curPlanet.type.includes('Neptune') ||
                curPlanet.type.includes('Gas Dwarf')
                  ? '1-Bar:'
                  : 'Tsurf:'}
              </span>{' '}
              <span className="text-accent font-semibold">
                {pPhys.tsurf} K ({pPhys.tsurfC}°C)
              </span>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono text-ink-3 bg-surface-1 px-2 py-1 rounded-xs border border-line">
          <span>
            {activeMoon
              ? activeMoon.retrograde
                ? 'Retrograde Orbit'
                : 'Prograde Orbit'
              : `${curPlanet.migrationHistory || 'In-Situ Orbit'}${
                  curPlanet.a_birth && Math.abs(curPlanet.a_birth - curPlanet.a0) > 0.005
                    ? ` [Born ${curPlanet.a_birth.toFixed(2)} AU]`
                    : ''
                }`}
          </span>
          <span className="text-ink-2 zk-num">
            {activeMoon
              ? `${activeMoon.spinState} (${activeMoon.rotationHours}h · ${activeMoon.axialTiltDeg}°)`
              : `${curPlanet.spinState || (pPhys.isTidallyLocked ? '1:1 Tidally Locked' : 'Free Prograde')}${
                  curPlanet.rotationHours ? ` (${curPlanet.rotationHours}h · ${curPlanet.axialTiltDeg ?? 0}°)` : ''
                }`}
          </span>
        </div>

        {(activeMoon || curPlanet.rockFrac !== undefined) && (
          <CompositionBar rockPct={rockPct} icePct={icePct} gasPct={gasPct} />
        )}

        <div className="flex flex-col gap-0.5 text-[10px] font-mono bg-surface-1 px-2.5 py-1.5 rounded-xs border-l-2 border-signal border border-line">
          <div className="flex items-center justify-between gap-2">
            <span className="text-ink font-medium truncate">
              {activeMoon ? activeMoon.atmosphereType : curPlanet.atmosphereType || curPlanet.atmosphere}
            </span>
            <span className="zk-num text-ink-2 shrink-0">
              {activeMoon
                ? activeMoon.pressureBar !== null
                  ? `${activeMoon.pressureBar} bar`
                  : ''
                : curPlanet.pressureBar !== undefined && curPlanet.pressureBar !== null
                  ? `${curPlanet.pressureBar} bar`
                  : curPlanet.type.includes('Supercritical')
                    ? 'Supercritical'
                    : (curPlanet.gasFrac || 0) > 0.015
                      ? 'Gas Envelope'
                      : ''}
            </span>
          </div>
          {gasBreakdown && <div className="text-ink-3 zk-num">{gasBreakdown}</div>}
        </div>

        {activeHydro && <HydrosphereCard hydro={activeHydro} />}

        {activeMagField && (
          <MagnetosphereCard
            magField={activeMagField}
            bodyRadiusKm={activeMoon ? activeMoon.radiusKm : (curPlanet.radiusEarth || 1.0) * 6371}
          />
        )}

        <RingsAndMoonsSection
          planet={curPlanet}
          selectedMoonIdx={selectedMoonIdx}
          onSelectMoonIdx={setSelectedMoonIdx}
        />
      </section>

      {/* Planetary Fleet List */}
      <section
        id="section-09-planet-fleet"
        data-section="Planetary Fleet Selector"
        className="flex flex-col gap-1.5"
      >
        <div className="zk-label">Planetary System ({selectedStar.planets.length})</div>
        <div className="max-h-32 overflow-y-auto flex flex-col gap-1 pr-0.5">
          {selectedStar.planets.map((p, idx) => {
            const phys = computePlanetPhysics(
              p,
              selectedStar.starState,
              selectedStar.progenitorMass
            );
            const isCurrent = idx === selectedPlanetIndex;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectPlanet(idx)}
                aria-pressed={isCurrent}
                className="px-2 py-1 rounded-xs bg-surface-2 hover:bg-surface-3 border border-line aria-pressed:border-accent aria-pressed:bg-accent-soft flex items-center justify-between gap-2 text-[10.5px] font-mono transition text-left cursor-pointer"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="size-2 rounded-full shrink-0"
                    style={{ backgroundColor: p.color }}
                  />
                  <span className="text-ink font-medium shrink-0">{p.name}</span>
                  <span className="text-ink-2 truncate">{p.type.split('(')[0].trim()}</span>
                  <span className="zk-num text-ink-3 shrink-0">({phys.currentA.toFixed(2)} AU)</span>
                </div>
                <Badge
                  tone={getDossierStatusTone(phys.status, phys.isEngulfed)}
                  variant="soft"
                  className="shrink-0"
                >
                  {phys.status}
                </Badge>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
