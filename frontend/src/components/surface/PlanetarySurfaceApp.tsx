import React, { useState, useMemo, useEffect } from 'react';
import type {
  PlanetaryNebulaData,
  RealisticPlanetBody,
  RealisticPlanetaryZone,
  RealisticPlanetOrBelt,
} from '../../core/data/starSystemData';
import { stargenApi } from '../../core/api/stargenApi';
import type { RealisticMoon, RealisticStarNode } from '../../types/astrophysics';
import type { AlienPhenotypeId, ColonyDesignation } from '../../core/data/empireData';
import { registerHelpTour } from '../../core/help';
import { useOptionalCampaign } from '../../core/campaign';
import { PlanetarySurfaceExplorer } from '../stargen/surface/PlanetarySurfaceExplorer';
import { EmptyState, GenerationLoadingOverlay, type SelectOption } from '../ui';

const SURFACE_TARGET_STORAGE_PREFIX = 'zk:last-surface-target:';

interface StoredSurfaceTargetRef {
  systemKey?: string;
  zoneIdx: number;
  bodyIdx: number;
  moonIdx: number | null;
  planetClass: string;
  semiMajorAU?: number;
  moonName?: string;
}

function readStoredSurfaceTarget(galaxyId: string | null): StoredSurfaceTargetRef | null {
  try {
    const raw = localStorage.getItem(`${SURFACE_TARGET_STORAGE_PREFIX}${galaxyId || 'local'}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSurfaceTargetRef;
    return parsed && typeof parsed.planetClass === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredSurfaceTarget(galaxyId: string | null, ref: StoredSurfaceTargetRef): void {
  try {
    localStorage.setItem(`${SURFACE_TARGET_STORAGE_PREFIX}${galaxyId || 'local'}`, JSON.stringify(ref));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

registerHelpTour({
  id: 'surface-gen',
  title: 'Planetary surface observatory',
  steps: [
    {
      id: 'canvas',
      target: '[data-tour="surface-canvas"]',
      title: 'Inspect the world',
      body: 'Click anywhere on the map or globe to sample local elevation, climate and biome data, or double-click to descend to 3D terrain.',
    },
    {
      id: 'toolbar',
      target: '[data-tour="surface-toolbar"]',
      title: 'Switch view scales',
      body: 'Jump between Cartographic Map, 3D Globe, and First-Person Horizon views.',
    },
    {
      id: 'dossier',
      target: '[data-tour="surface-dossier"]',
      title: 'Telemetry, chemistry & ecosystem',
      body: 'Switch target worlds and inspect site telemetry, geochemistry, xenoflora and colony status in the collapsible dossier drawer.',
    },
  ],
});

export interface PlanetarySurfaceTarget {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  zone: RealisticPlanetaryZone;
  stars: RealisticStarNode[];
  colonyDesignation?: ColonyDesignation;
  empireColor?: string;
  colonyPopulation?: number;
  colonyPhenotypeId?: AlienPhenotypeId;
  colonyTechLevel?: number;
  colonyIsHivemind?: boolean;
  colonyEmpireSeed?: number;
  colonySystemOtherStations?: number;
  planetaryNebula?: PlanetaryNebulaData | null;
}

interface PlanetarySurfaceAppProps {
  initialTarget?: PlanetarySurfaceTarget | null;
  onBackToStarGen?: () => void;
  showUI?: boolean;
}

interface BodyOptionEntry {
  id: string;
  label: string;
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
}

export const PlanetarySurfaceApp: React.FC<PlanetarySurfaceAppProps> = ({
  initialTarget,
  showUI = true,
}) => {
  const campaign = useOptionalCampaign();
  const activeGalaxyId = campaign?.galaxyId ?? null;
  const [currentTarget, setCurrentTarget] = useState<PlanetarySurfaceTarget | null>(
    initialTarget ?? null
  );
  const [isLoadingWorld, setIsLoadingWorld] = useState<boolean>(!initialTarget);

  useEffect(() => {
    if (!currentTarget) return;
    const zIdx = 0;
    const bIdx = Math.max(
      0,
      currentTarget.zone.bodies.findIndex((b) => b === currentTarget.planet)
    );
    const mIdx = currentTarget.moon
      ? currentTarget.planet.moons.findIndex((m) => m === currentTarget.moon)
      : -1;
    writeStoredSurfaceTarget(activeGalaxyId, {
      zoneIdx: zIdx,
      bodyIdx: bIdx,
      moonIdx: mIdx >= 0 ? mIdx : null,
      planetClass: currentTarget.planet.planetClass,
      semiMajorAU: currentTarget.planet.a,
      moonName: currentTarget.moon?.name,
    });
  }, [activeGalaxyId, currentTarget?.planet, currentTarget?.moon, currentTarget?.zone]);

  useEffect(() => {
    if (initialTarget) {
      setCurrentTarget(initialTarget);
      setIsLoadingWorld(false);
      return;
    }
    let cancelled = false;
    setIsLoadingWorld(true);
    const stored = readStoredSurfaceTarget(activeGalaxyId);
    stargenApi
      .fetchSystemCached({
        sysMass: 1.0,
        age: 4.6,
        feh: 0.0,
        id: 'surface_default_sol',
        name: 'Sol System',
        forcedMult: 'auto',
      })
      .then((defaultSystem) => {
        if (cancelled) return;
        const zone = defaultSystem.zones[stored?.zoneIdx ?? 0] ?? defaultSystem.zones[0];
        let planet: RealisticPlanetBody | undefined;
        let moon: RealisticMoon | null = null;
        if (stored && zone) {
          const candidate = zone.bodies[stored.bodyIdx];
          if (candidate && candidate.kind === 'planet') {
            planet = candidate;
            if (stored.moonIdx !== null && candidate.moons[stored.moonIdx]) {
              moon = candidate.moons[stored.moonIdx];
            }
          }
        }
        if (!planet) {
          planet =
            (zone?.bodies.find((b: RealisticPlanetOrBelt) => b.kind === 'planet') as RealisticPlanetBody) ||
            (zone?.bodies[0] as RealisticPlanetBody);
        }
        if (zone && planet) {
          setCurrentTarget({
            planet,
            moon,
            zone,
            stars: defaultSystem.hierarchy.stars,
            planetaryNebula: defaultSystem.planetaryNebula ?? null,
          });
        }
        setIsLoadingWorld(false);
      })
      .catch(() => {
        if (!cancelled) setIsLoadingWorld(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialTarget, activeGalaxyId]);

  const availableBodies = useMemo<BodyOptionEntry[]>(() => {
    if (!currentTarget) return [];
    const list: BodyOptionEntry[] = [];

    currentTarget.zone.bodies.forEach((b: RealisticPlanetOrBelt, bIdx: number) => {
      if (b.kind === 'planet') {
        const cleanClass = b.planetClass.replace(/\s*\([^)]*\)/g, '');
        list.push({
          id: `p_${bIdx}_${cleanClass}`,
          label: `Planet #${bIdx + 1}: ${cleanClass}`,
          planet: b,
          moon: null,
        });
        b.moons.forEach((m: RealisticMoon, mIdx: number) => {
          list.push({
            id: `p_${bIdx}_m_${mIdx}_${m.name}`,
            label: `  Moon ${m.name} (${m.moonClass})`,
            planet: b,
            moon: m,
          });
        });
      }
    });

    return list;
  }, [currentTarget]);

  const selectedBodyId = useMemo(() => {
    if (!currentTarget || availableBodies.length === 0) return '';
    const match = availableBodies.find(
      (entry) =>
        entry.planet === currentTarget.planet &&
        (entry.moon ?? null) === (currentTarget.moon ?? null)
    );
    return match?.id ?? availableBodies[0].id;
  }, [currentTarget, availableBodies]);

  const worldOptions = useMemo<SelectOption<string>[]>(
    () => availableBodies.map((b) => ({ value: b.id, label: b.label })),
    [availableBodies]
  );

  const handleSelectBodyId = (id: string) => {
    const selected = availableBodies.find((b) => b.id === id);
    if (selected) {
      setCurrentTarget((prev) =>
        prev
          ? {
              ...prev,
              planet: selected.planet,
              moon: selected.moon,
            }
          : prev
      );
    }
  };

  const handleRandomExoplanet = async () => {
    const randomMass = +(0.3 + Math.random() * 1.8).toFixed(2);
    const randomAge = +(1.0 + Math.random() * 8.0).toFixed(1);
    const randomFeh = +(-0.4 + Math.random() * 0.8).toFixed(2);
    const randSeed = `exo_${Math.floor(Math.random() * 999999)}`;
    setIsLoadingWorld(true);
    try {
      const sys = await stargenApi.generateSystem({
        sysMass: randomMass,
        age: randomAge,
        feh: randomFeh,
        id: randSeed,
        name: 'Exoplanetary System',
        forcedMult: 'auto',
      });
      const z = sys.zones[0];
      const p =
        (z?.bodies.find((b: RealisticPlanetOrBelt) => b.kind === 'planet') as RealisticPlanetBody) ||
        (z?.bodies[0] as RealisticPlanetBody);
      if (z && p) {
        setCurrentTarget({
          planet: p,
          moon: null,
          zone: z,
          stars: sys.hierarchy.stars,
          planetaryNebula: sys.planetaryNebula ?? null,
        });
      }
    } finally {
      setIsLoadingWorld(false);
    }
  };

  if (!currentTarget) {
    return (
      <div className="relative w-full h-full overflow-hidden bg-canvas flex items-center justify-center">
        {isLoadingWorld ? (
          <GenerationLoadingOverlay
            title="Synthesizing Planetary World"
            subtitle="Querying Go astrophysics simulation"
            detail="Preparing planetary topography & atmospheric envelope..."
            accentColor="#e3a849"
          />
        ) : (
          <EmptyState
            size="page"
            title="No planetary target selected"
            description="Select a world from a star system or generate a random exoplanet."
          />
        )}
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden bg-canvas" data-galaxy-id={activeGalaxyId ?? undefined}>
      <PlanetarySurfaceExplorer
        planet={currentTarget.planet}
        moon={currentTarget.moon}
        zone={currentTarget.zone}
        stars={currentTarget.stars}
        colonyDesignation={currentTarget.colonyDesignation}
        empireColor={currentTarget.empireColor}
        colonyPopulation={currentTarget.colonyPopulation}
        colonyPhenotypeId={currentTarget.colonyPhenotypeId}
        colonyTechLevel={currentTarget.colonyTechLevel}
        colonyIsHivemind={currentTarget.colonyIsHivemind}
        colonyEmpireSeed={currentTarget.colonyEmpireSeed}
        colonySystemOtherStations={currentTarget.colonySystemOtherStations}
        planetaryNebula={currentTarget.planetaryNebula ?? null}
        layoutMode="full-bleed"
        showUI={showUI}
        worldOptions={worldOptions}
        selectedBodyId={selectedBodyId}
        onSelectBodyId={handleSelectBodyId}
        onRandomExoplanet={() => void handleRandomExoplanet()}
        isLoadingWorld={isLoadingWorld}
      />
    </div>
  );
};
