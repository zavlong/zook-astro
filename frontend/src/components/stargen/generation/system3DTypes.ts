/**
 * Pure renderer-agnostic types for 3D Star System Orrery layouts.
 */

import type {
  RealisticBeltBody,
  RealisticPlanetBody,
} from '../../../core/data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';

export type System3DScaleMode = 'true' | 'sqrt' | 'compressed' | 'game';

export interface System3DStarSpec {
  starIdx: number;
  label: string;
  star: RealisticStarNode;
  colorHex: string;
  visualRadius: number;
  isBlackHole: boolean;
  isSMBH: boolean;
  isAccretingBH: boolean;
  isNeutron: boolean;
  isWhiteDwarf: boolean;
  isBrownDwarf: boolean;
  jetSeed: number;
  bdBeltHex?: string;
  bdDeepBeltHex?: string;
  bdCoreHex?: string;
  bdLimbHex?: string;
  bdSeed?: number;
  hasLight: boolean;
}

export interface System3DMoonSpec {
  zoneIdx: number;
  bodyIdx: number;
  moonIdx: number;
  moon: RealisticMoon;
  orbitRadiusScene: number;
  ecc: number;
  incDeg: number;
  omegaNodeDeg: number;
  argPeriDeg: number;
  initialMeanAnomaly: number;
  angularSpeedRadPerYr: number;
  visualRadius: number;
  baseColorHex: string;
  secondColorHex: string;
  oceanColorHex: string;
  iceCapColorHex: string;
  cloudColorHex: string;
  cloudOpacity: number;
  oceanCoverage: number;
  isIcyWorld: boolean;
  isSupercritical: boolean;
  hasOcean: boolean;
  hasLava: boolean;
  hasClouds: boolean;
  atmosphereColorHex: string;
  atmosphereOpacity: number;
  orbitPositions: Float32Array;
  seed: number;
}

export interface System3DPlanetSpec {
  zoneIdx: number;
  bodyIdx: number;
  planetIndexInZone: number;
  planet: RealisticPlanetBody;
  label: string;
  orbitRadiusScene: number;
  ecc: number;
  incDeg: number;
  omegaNodeDeg: number;
  argPeriDeg: number;
  initialMeanAnomaly: number;
  angularSpeedRadPerYr: number;
  axialTiltRad: number;
  rotationSpeedRadPerSec: number;
  isTidallyLocked: boolean;
  visualRadius: number;
  baseColorHex: string;
  secondColorHex: string;
  oceanColorHex: string;
  iceCapColorHex: string;
  cloudColorHex: string;
  cloudOpacity: number;
  oceanCoverage: number;
  isIcyWorld: boolean;
  isIceGiant: boolean;
  isSupercritical: boolean;
  gasFrac: number;
  iceFrac: number;
  rockFrac: number;
  hasOcean: boolean;
  hasLava: boolean;
  hasClouds: boolean;
  atmosphereColorHex: string;
  atmosphereOpacity: number;
  hasRings: boolean;
  ringInnerRadius: number;
  ringOuterRadius: number;
  ringColorHex: string;
  ringOpacity: number;
  isHabitable: boolean;
  habitableKind: 'none' | 'water' | 'ammonia';
  orbitPositions: Float32Array;
  moons: System3DMoonSpec[];
  seed: number;
}

export interface System3DBeltSpec {
  zoneIdx: number;
  bodyIdx: number;
  belt: RealisticBeltBody;
  label: string;
  positions: Float32Array;
  colors: Float32Array;
  sizes: Float32Array;
  count: number;
  angularSpeedRadPerYr: number;
  isIcy: boolean;
}

export interface System3DZoneSpec {
  zoneIdx: number;
  title: string;
  hostStarLabel: string;
  kind: 'star' | 'circumbinary';
  anchorKey: string;
  hzInnerScene: number;
  hzOuterScene: number;
  ammoniaHzInnerScene: number;
  ammoniaHzOuterScene: number;
  snowLineScene: number;
  planets: System3DPlanetSpec[];
  belts: System3DBeltSpec[];
}

export interface System3DSplitKinematic {
  pair: string;
  parentBaryKey: string | null;
  child1Key: string;
  child2Key: string;
  r1Scene: number;
  r2Scene: number;
  angularVel: number;
  initialAngle: number;
  orbit1Positions: Float32Array;
  orbit2Positions: Float32Array;
}

export interface System3DBlueprint {
  scaleMode: System3DScaleMode;
  stars: System3DStarSpec[];
  zones: System3DZoneSpec[];
  splitKinematics: System3DSplitKinematic[];
  defaultCameraDistance: number;
  maxExtentScene: number;
  linearUnitsPerAU: number;
  sqrtUnitsPerSqrtAU: number;
}
