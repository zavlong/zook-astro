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
    if (!campaign || !currentTarget) return;
    const planetKey = currentTarget.moon?.name || currentTarget.planet.planetClass;
    campaign.syncResumeState({
      lastScale: 'surface',
      lastPlanetKey: planetKey,
    });
  }, [campaign?.galaxyId, campaign?.isLocalSandbox, currentTarget?.planet, currentTarget?.moon]);

  useEffect(() => {
    if (initialTarget) {
      setCurrentTarget(initialTarget);
      setIsLoadingWorld(false);
      return;
    }
    let cancelled = false;
    setIsLoadingWorld(true);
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
        const defaultZone = defaultSystem.zones[0];
        const defaultPlanet =
          (defaultZone?.bodies.find((b: RealisticPlanetOrBelt) => b.kind === 'planet') as RealisticPlanetBody) ||
          (defaultZone?.bodies[0] as RealisticPlanetBody);
        if (defaultZone && defaultPlanet) {
          setCurrentTarget({
            planet: defaultPlanet,
            moon: null,
            zone: defaultZone,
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
  }, [initialTarget]);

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
