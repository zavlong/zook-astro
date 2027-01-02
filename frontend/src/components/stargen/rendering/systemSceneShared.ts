/**
 * Shared types, unit sphere geometries, and entity matching helpers for SystemScene3D.
 *
 * Stage 4: Removed legacy CPU worker texture streaming (`useLazyBodyTexture` /
 * `orreryPlanetTextures.ts`). All planets and moons render directly from the
 * shared WebGPU `RGBA16F` tile atlas via `createTSLAtlasPlanetMaterial`.
 */

import * as THREE from 'three';
import type {
  RealisticPlanetBody,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import type {
  System3DBlueprint,
  System3DPlanetSpec,
  System3DScaleMode,
} from '../generation/system3DLayoutGen';
import type { SelectedMapEntity } from '../types';
import type { PlanetClaimInfo } from './OrbitalStation3D';
import type { BlackHoleTimeDilationState } from '../math/blackHolePhysics';
import type { TransitProfile } from '../../../sim/propulsion';
import type { ContinuousSimFrame } from '../../../sim/continuousFrame';
import type { CraftAssemblyTree } from '../../../game/sim/types';
import type { InterceptTrajectory } from '../../../sim/interceptTrajectory';
import type { SynodicFrameStatus } from './synodicFrame';

export type { SynodicFrameStatus };

export type System3DCameraPreset = 'oblique' | 'top' | 'edge';

export interface System3DSpaceCoord {
  xAU: number;
  zAU: number;
}

export interface System3DWaypointRef {
  bodyKey?: string | null;
  spaceAU?: System3DSpaceCoord | null;
}

export interface System3DShipMarker {
  id: string;
  name: string;
  factionShortName: string;
  colorHex: string;
  shipClass: string;
  shipClassId: string;
  isFtl: boolean;
  originBodyKey: string | null;
  originSpaceAU?: System3DSpaceCoord | null;
  targetBodyKey: string | null;
  targetSpaceAU?: System3DSpaceCoord | null;
  /** Predicted next-turn vector step coordinate for smooth 1-turn interpolation. */
  nextStepSpaceAU?: System3DSpaceCoord | null;
  /** Pre-rotation propulsive step endpoint for continuous curved orbital-spiral interpolation. */
  nextPropSpaceAU?: System3DSpaceCoord | null;
  /** Fraction of a month covered by the active step (e.g. partial month on mid-month RTwP launch). */
  stepMonthFrac?: number;
  /** Host star mass in solar masses for Keplerian orbital spiral rotation. */
  starMassSolar?: number;
  /** Normalized progress [0..1] through the current monthly step. */
  tickProgress?: number;
  /** Current dynamic effective transit speed in AU/month. */
  effectiveSpeedAU?: number;
  slotIndex: number;
  slotCount: number;
  hullPct: number;
  isSelected?: boolean;
  isPlayer?: boolean;
  queuedTargetBodyKey?: string | null;
  queuedTargetSpaceAU?: System3DSpaceCoord | null;
  queuedInterceptSpaceAU?: System3DSpaceCoord | null;
  queuedInterceptArc?: InterceptTrajectory | null;
  queuedTargetName?: string | null;
  interceptSpaceAU?: System3DSpaceCoord | null;
  /** Chained future waypoint refs (Shift+Right-click across bodies or open space). */
  waypointRefs?: System3DWaypointRef[];
  /** Live remaining ETA + distance pill text rendered at route midpoint (e.g. "4 mo · 1.2 AU"). */
  routeEtaLabel?: string | null;
  transitTargetName?: string | null;
  /** Whole-trip progress [0..1] for continuous multi-month burn/coast/brake plume & flip. */
  tripProgressFrac?: number;
  /** True when the current leg spans > 1 month so ship cruises smoothly without per-month stop/start. */
  multiMonthTransit?: boolean;
  /** Optional Phase 3 live Snap-Tree ship assembly rendered in System & Orbit views. */
  customAssembly?: CraftAssemblyTree;
  /** Optional hard-sci-fi minimum-time transit profile driving burn -> coast (plume off) -> flip & brake. */
  transitProfile?: {
    profile: TransitProfile;
    distanceM: number;
    accelMs2: number;
    brakeAccelMs2?: number;
  } | null;
}

export interface System3DOrderPreviewResult {
  label: string;
  predictedTargetAU: System3DSpaceCoord;
  isBodyIntercept: boolean;
  arc?: InterceptTrajectory;
}

export interface System3DOrderPreview {
  /** Starting anchor of the hovered order preview leg (fleet origin or last queued waypoint). */
  fromBodyKey: string | null;
  fromSpaceAU: System3DSpaceCoord | null;
  /** Optional body key under the cursor to snap preview arc onto a planet/moon. */
  hoveredBodyKey?: string | null;
  /** Returns live formatted ETA pill string (e.g. "4 mo · 1.2 AU") for the cursor destination. */
  computeEtaLabel?: (targetAU: System3DSpaceCoord, hoveredBodyKey: string | null) => string | null;
  /** Optional dummy-planet intercept preview returning predicted rendezvous + orbit arc. */
  computePreview?: (
    targetAU: System3DSpaceCoord,
    hoveredBodyKey: string | null
  ) => System3DOrderPreviewResult | null;
}

export interface HoveredSystemBody {
  kind: 'star' | 'planet' | 'moon' | 'belt' | 'station' | 'ship';
  bodyKey?: string;
  name: string;
  sublabel: string;
  colorHex: string;
  distanceAU?: number;
  periodDays?: number;
  tempK?: number;
  massLabel?: string;
  radiusLabel?: string;
  badges?: string[];
  stationStats?: {
    population: string;
    techLabel: string;
    gdp: string;
    stability: string;
    empireName: string;
    designation: string;
  };
}

export interface SystemScene3DProps {
  systemResult: RealisticStarSystemResult;
  blueprint: System3DBlueprint;
  scaleMode: System3DScaleMode;
  isPlaying: boolean;
  /** Allows axial planet rotation & cloud drift even when orbital time is paused (e.g., WEGO mode). */
  spinWhilePaused?: boolean;
  speedDaysPerSec: number;
  showOrbits: boolean;
  showBelts: boolean;
  showHZ: boolean;
  selectedEntity: SelectedMapEntity | null;
  trackedTarget: SelectedMapEntity | null;
  cameraPreset: System3DCameraPreset;
  presetNonce: number;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
  onLockEntity?: (entity: SelectedMapEntity) => void;
  onClearTrack?: () => void;
  getPlanetClaimInfo?: (
    b: RealisticPlanetBody,
    zoneIdx: number,
    bIdx: number,
    moonIdx?: number
  ) => PlanetClaimInfo | null;
  onTimeDilationChange?: (state: BlackHoleTimeDilationState | null) => void;
  onBackendReady?: (backend: 'webgpu' | 'webgl2') => void;
  /** Optional external simulation time in years (locks orbits in WEGO & fast-forwards on turn commit). */
  externalSimTimeYears?: number;
  /** Optional mutable continuous simulation frame ref read directly inside useFrame (zero React re-renders). */
  continuousFrameRef?: React.MutableRefObject<ContinuousSimFrame>;
  /** Optional 3D fleet ship markers rendered in orbit or along transit arcs. */
  ships?: readonly System3DShipMarker[];
  onSelectShip?: (shipId: string) => void;
  onDoubleClickShip?: (shipId: string) => void;
  onRightClickEntity?: (entity: SelectedMapEntity, opts?: { shiftKey?: boolean }) => void;
  onRightClickSpace?: (coord: System3DSpaceCoord, opts?: { shiftKey?: boolean }) => void;
  orderPreview?: System3DOrderPreview | null;
  rtsControlMode?: boolean;
  onSynodicFrameChange?: (status: SynodicFrameStatus | null) => void;
}

export const UNIT_SPHERE_PLANET = new THREE.SphereGeometry(1, 64, 48);
export const UNIT_SPHERE_STAR = new THREE.SphereGeometry(1, 40, 32);
export const UNIT_SPHERE_MED = new THREE.SphereGeometry(1, 36, 28);
export const UNIT_SPHERE_SMALL = new THREE.SphereGeometry(1, 28, 22);
export const UNIT_SPHERE_PICK = new THREE.SphereGeometry(1, 12, 10);

export function entityMatches(a: SelectedMapEntity | null, b: SelectedMapEntity): boolean {
  if (!a || a.kind !== b.kind) return false;
  if (a.kind === 'star' && b.kind === 'star') return a.starIdx === b.starIdx;
  if (a.kind === 'planet' && b.kind === 'planet')
    return a.zoneIdx === b.zoneIdx && a.bodyIdx === b.bodyIdx;
  if (a.kind === 'moon' && b.kind === 'moon')
    return a.zoneIdx === b.zoneIdx && a.bodyIdx === b.bodyIdx && a.moonIdx === b.moonIdx;
  if (a.kind === 'station' && b.kind === 'station')
    return a.zoneIdx === b.zoneIdx && a.bodyIdx === b.bodyIdx && a.moonIdx === b.moonIdx;
  return false;
}

export function buildPlanetHoverPayload(
  spec: System3DPlanetSpec,
  claimInfo: PlanetClaimInfo | null
): HoveredSystemBody {
  const badges: string[] = [];
  if (claimInfo) badges.push(`${claimInfo.designation} (${claimInfo.empire.name})`);
  if (spec.habitableKind === 'water') badges.push('Habitable');
  else if (spec.habitableKind === 'ammonia') badges.push('Ammonia HZ');
  if (spec.hasRings) badges.push('Ringed');
  if (spec.moons.length > 0) {
    badges.push(`${spec.moons.length} Moon${spec.moons.length > 1 ? 's' : ''}`);
  }
  return {
    kind: 'planet',
    bodyKey: `p:${spec.zoneIdx}:${spec.bodyIdx}`,
    name: spec.label,
    sublabel: spec.planet.planetClass || 'Planet',
    colorHex: spec.baseColorHex,
    distanceAU: spec.planet.a,
    periodDays: spec.planet.orbitalPeriodDays,
    tempK: spec.planet.surfaceTempK,
    massLabel: `${spec.planet.massEarth.toFixed(2)} M⊕`,
    radiusLabel: `${spec.planet.radiusEarth.toFixed(2)} R⊕`,
    badges,
  };
}

export function buildStationHoverPayload(
  report: {
    stationName: string;
    stationArchetype: string;
    hostName: string;
    population: { totalFormatted: string; stabilityPct: number };
    tech: { tierRoman: string; techLevel: number };
    economy: { gdpFormatted: string };
  },
  claimInfo: PlanetClaimInfo
): HoveredSystemBody {
  return {
    kind: 'station',
    name: report.stationName,
    sublabel: `${report.stationArchetype} • ${report.hostName}`,
    colorHex: claimInfo.empire.color,
    stationStats: {
      population: report.population.totalFormatted,
      techLabel: `Tier ${report.tech.tierRoman} (${report.tech.techLevel.toFixed(1)})`,
      gdp: report.economy.gdpFormatted,
      stability: `${report.population.stabilityPct}%`,
      empireName: claimInfo.empire.name,
      designation: claimInfo.designation,
    },
  };
}
