/**
 * Shared Pure-TS Continuous Simulation Frame Types
 *
 * Dependency-free contract shared between the headless simulation loop runner
 * (`src/game/sim/simLoop.ts`) and the WebGPU/Three.js renderers
 * (`src/components/stargen/rendering/`), enabling 60-FPS transform updates
 * with zero React state re-renders.
 */

import type { CollisionEvent } from './collision';
import type { InterceptTrajectory } from './interceptTrajectory';

export type ContinuousShipPhase = 'burn' | 'coast' | 'brake' | 'orbit';

export interface ContinuousTrailPoint {
  xAU: number;
  yAU?: number;
  zAU: number;
}

export interface ContinuousBodyState {
  id: string;
  xAU: number;
  yAU: number;
  zAU: number;
  prevXAU: number;
  prevYAU: number;
  prevZAU: number;
  radiusAU: number;
}

export interface ContinuousShipState {
  id: string;
  inTransit: boolean;
  originBodyId?: string | null;
  xAU: number;
  yAU: number;
  zAU: number;
  vxAU: number;
  vyAU?: number;
  vzAU: number;
  phase: ContinuousShipPhase;
  plumeOn: boolean;
  flipped: boolean;
  targetSpaceXAU?: number;
  targetSpaceZAU?: number;
  interceptArc?: InterceptTrajectory | null;
  interceptU?: number;
  remainingDays?: number;
  remainingDistanceAU?: number;
  trailAU?: ContinuousTrailPoint[];
}

export interface ContinuousSimFrame {
  simTimeMonths: number;
  simTimeYears: number;
  monthProgress: number;
  turnIndex: number;
  dayOfMonth: number;
  dateLabel: string;
  bodies: Map<string, ContinuousBodyState>;
  ships: Map<string, ContinuousShipState>;
  eventsThisFrame: CollisionEvent[];
  totalEvents: number;
  lastEvent: CollisionEvent | null;
}
