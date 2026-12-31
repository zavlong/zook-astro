import type { RealisticPlanetBody } from '../../../../core/data/starSystemData';
import type { RealisticMoon } from '../../../../types/astrophysics';
import type { ProspectedFeature, ProspectedFeatureType, CodexRarity } from '../../../../core/api/progressionApi';
import type { SurfacePose } from '../../../../core/api/galaxiesApi';
import type { PlanetarySurfaceModel, SurfacePointTelemetry } from '../surfaceGenMath';

export interface DetectedFeaturePreview {
  featureType: ProspectedFeatureType;
  label: string;
  bonusTarget: string;
  bonusPct: number;
  rarity: CodexRarity;
}

const FEATURE_META: Record<
  ProspectedFeatureType,
  { label: string; bonusTarget: string; bonusPct: number; rarity: CodexRarity }
> = {
  volcano: { label: 'Volcanic Caldera', bonusTarget: 'energy', bonusPct: 18, rarity: 'uncommon' },
  hydrothermal: { label: 'Hydrothermal Vent', bonusTarget: 'energy', bonusPct: 22, rarity: 'rare' },
  crater: { label: 'Impact Basin', bonusTarget: 'mining', bonusPct: 14, rarity: 'common' },
  ring: { label: 'Ring Debris Field', bonusTarget: 'mining', bonusPct: 16, rarity: 'uncommon' },
  reef: { label: 'Biogenic Reef', bonusTarget: 'tourism', bonusPct: 20, rarity: 'rare' },
  ice_cliff: { label: 'Cryo Ice Cliff', bonusTarget: 'research', bonusPct: 15, rarity: 'uncommon' },
};

export function buildPlanetKey(
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null,
  seed?: number
): string {
  const s = seed ?? 0;
  if (moon) {
    const clean = (moon.id || moon.name || 'moon').toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
    return `moon:${s}:${clean}`;
  }
  const clean = (planet.planetClass || 'planet').toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
  const semi = Number.isFinite(planet.a) ? planet.a.toFixed(3) : '0';
  return `planet:${s}:${clean}:${semi}`;
}

export function buildPlanetTitle(
  planet: RealisticPlanetBody,
  moon?: RealisticMoon | null
): string {
  if (moon) return moon.name;
  return planet.planetClass.replace(/\s*\([^)]*\)/g, '').trim() || 'Exoplanet';
}

export function detectProspectableFeature(
  telemetry: SurfacePointTelemetry,
  surfaceModel: PlanetarySurfaceModel | null
): DetectedFeaturePreview | null {
  const hay = `${telemetry.biome} ${telemetry.featureName}`.toLowerCase();

  let type: ProspectedFeatureType | null = null;
  if (hay.includes('hydrothermal') || hay.includes('vent') || hay.includes('black smoker') || hay.includes('geyser')) {
    type = 'hydrothermal';
  } else if (hay.includes('volcan') || hay.includes('caldera') || hay.includes('lava') || hay.includes('magma')) {
    type = 'volcano';
  } else if (hay.includes('reef') || hay.includes('coral') || hay.includes('kelp') || hay.includes('atoll')) {
    type = 'reef';
  } else if (hay.includes('ice cliff') || hay.includes('glacier') || hay.includes('cryo') || hay.includes('ice shelf')) {
    type = 'ice_cliff';
  } else if (hay.includes('crater') || hay.includes('impact') || hay.includes('ejecta')) {
    type = 'crater';
  } else if (surfaceModel?.hasRings && Math.abs(telemetry.lat) < 25) {
    type = 'ring';
  } else if (surfaceModel?.hasActiveGeology && telemetry.elevationMeters > 2200) {
    type = 'volcano';
  } else if (surfaceModel?.isIcyWorld && telemetry.elevationMeters > 1200) {
    type = 'ice_cliff';
  } else if (surfaceModel?.hasBiosphere && telemetry.isOcean) {
    type = 'reef';
  }

  if (!type) return null;
  const meta = FEATURE_META[type];
  return { featureType: type, ...meta };
}

export function toProspectedFeature(
  preview: DetectedFeaturePreview,
  coords: { lat: number; lon: number }
): ProspectedFeature {
  return {
    featureType: preview.featureType,
    lat: Math.max(-90, Math.min(90, Math.round(coords.lat * 1000) / 1000)),
    lon: Math.max(-180, Math.min(180, Math.round(coords.lon * 1000) / 1000)),
    bonusTarget: preview.bonusTarget,
    bonusPct: preview.bonusPct,
  };
}

export function parseStoredSurfacePose(
  pose: SurfacePose | undefined | null
): { lat?: number; lon?: number; headingDeg?: number; viewMode?: string } {
  if (!pose || typeof pose !== 'object') return {};
  const lat = typeof pose.lat === 'number' && Number.isFinite(pose.lat) ? pose.lat : undefined;
  const lon = typeof pose.lon === 'number' && Number.isFinite(pose.lon) ? pose.lon : undefined;
  const headingDeg =
    typeof pose.headingDeg === 'number' && Number.isFinite(pose.headingDeg)
      ? pose.headingDeg
      : typeof pose.yaw === 'number' && Number.isFinite(pose.yaw)
        ? pose.yaw
        : undefined;
  const viewMode =
    typeof pose.viewMode === 'string'
      ? pose.viewMode
      : typeof pose.view === 'string'
        ? pose.view
        : undefined;
  return { lat, lon, headingDeg, viewMode };
}

export function buildPlanetScanSummary(
  planet: RealisticPlanetBody,
  moon: RealisticMoon | null | undefined,
  surfaceModel: PlanetarySurfaceModel | null
): Record<string, unknown> {
  const solvent =
    surfaceModel?.solvent ||
    (moon ? moon.hydrosphere?.solvent : planet.hydrosphere?.solvent) ||
    'water';
  const surfaceTempK = Math.round((moon ? moon.surfaceTempK : planet.surfaceTempK) ?? 288);
  const pressureAtm = Number(((moon ? moon.pressureBar : planet.pressureBar) ?? 0).toFixed(3));
  const gravityG = Number(((moon ? moon.gravityG : planet.gravityG) ?? 1).toFixed(3));
  const radiationFlux = Number(
    ((moon ? moon.surfaceTempK : planet.T_eq) ? Math.pow(((moon ? moon.surfaceTempK : planet.T_eq) ?? 255) / 255, 4) : 1).toFixed(3)
  );
  return {
    solvent,
    surfaceTempK,
    pressureAtm,
    gravityG,
    radiationFlux,
    planetClass: moon ? moon.moonClass : planet.planetClass,
    hasBiosphere: Boolean(surfaceModel?.hasBiosphere),
    hasRings: Boolean(surfaceModel?.hasRings),
  };
}
