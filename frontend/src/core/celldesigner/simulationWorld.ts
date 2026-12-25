import { clamp, hash2 } from '../math/mathUtils';
import { BIOCHEMISTRY_PRESETS } from './biochemistry';
import {
  BiochemistryConfig,
  CellWorldState,
  CloneCell,
  FloatingCallout,
  MicrobeArchetype,
  MicrobeNPC,
  NutrientKind,
  NutrientParticle,
  OrganelleId,
  OrganelleInstance,
  ThermalVent,
} from './types';

export const MAX_DEPTH = 1000;
export const ACTIVE_RADIUS = 1350;
export const DESPAWN_RADIUS = 1550;
const VENT_GRID_SIZE = 950;
const TARGET_NUTRIENTS = 85;
const TARGET_MICROBES = 16;

export interface PlayerInputState {
  moveX: number;
  moveY: number;
  depthAxis: number;
  pointerActive: boolean;
  pointerWorldX: number;
  pointerWorldY: number;
  dashPressed: boolean;
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

/** Deterministic procedural light intensity across infinite 2D space & depth (0.04 .. 1.0). */
export function sampleOceanLight(x: number, y: number, z = 0): number {
  const depthAtten = clamp(1 - (z / MAX_DEPTH) * 0.92, 0.05, 1.0);
  const wave =
    Math.sin(x * 0.0014) * Math.cos(y * 0.0014) * 0.5 +
    Math.sin((x + y) * 0.0007) * 0.5;
  return clamp(depthAtten * (0.85 + wave * 0.15), 0.04, 1.0);
}

/** Stream only thermal/cryovolcanic vents near the current viewport using a spatial hash grid. */
export function getActiveVentsNear(px: number, py: number, config: BiochemistryConfig): ThermalVent[] {
  const gxCenter = Math.floor(px / VENT_GRID_SIZE);
  const gyCenter = Math.floor(py / VENT_GRID_SIZE);
  const vents: ThermalVent[] = [];

  for (let gx = gxCenter - 2; gx <= gxCenter + 2; gx++) {
    for (let gy = gyCenter - 2; gy <= gyCenter + 2; gy++) {
      const h = hash2(gx, gy, 1337);
      if (h < 0.42) continue;
      const vx = gx * VENT_GRID_SIZE + (0.2 + hash2(gx + 17, gy - 9, 1337) * 0.6) * VENT_GRID_SIZE;
      const vy = gy * VENT_GRID_SIZE + (0.2 + hash2(gx - 31, gy + 23, 1337) * 0.6) * VENT_GRID_SIZE;
      if (Math.hypot(vx - px, vy - py) <= ACTIVE_RADIUS + 200) {
        vents.push({
          id: ((gx * 73856093) ^ (gy * 19349663)) >>> 0,
          x: vx,
          y: vy,
          z: MAX_DEPTH,
          radius: 150 + hash2(gx + 5, gy + 11, 1337) * 90,
          intensity: 0.72 + hash2(gx - 7, gy + 3, 1337) * 0.28,
          kind: config.solvent === 'ammonia' ? 'cryovolcanic' : 'hydrothermal',
        });
      }
    }
  }
  return vents;
}

function spawnPosAround(px: number, py: number, minR: number, maxR: number): { x: number; y: number } {
  const angle = Math.random() * Math.PI * 2;
  const dist = randRange(minR, maxR);
  return { x: px + Math.cos(angle) * dist, y: py + Math.sin(angle) * dist };
}

export function createNutrientNear(
  id: number,
  px: number,
  py: number,
  config: BiochemistryConfig,
  minR: number,
  maxR: number,
  vents: ThermalVent[]
): NutrientParticle {
  const isAmmonia = config.solvent === 'ammonia';
  let kind: NutrientKind = 'organic';
  let { x, y } = spawnPosAround(px, py, minR, maxR);
  let z = randRange(40, MAX_DEPTH - 40);
  let vz = randRange(-6, 6);

  if (vents.length > 0 && Math.random() < 0.25) {
    const v = vents[Math.floor(Math.random() * vents.length)];
    kind = 'vent_plume';
    x = v.x + randRange(-v.radius * 0.75, v.radius * 0.75);
    y = v.y + randRange(-v.radius * 0.75, v.radius * 0.35);
    z = randRange(MAX_DEPTH - 340, MAX_DEPTH - 15);
    vz = randRange(-26, -10);
  } else {
    const roll = Math.random();
    if (roll < 0.28) {
      kind = 'photon';
      z = randRange(30, 320);
    } else if (roll < 0.76) {
      kind = 'organic';
    } else {
      kind = 'mineral';
      z = randRange(480, MAX_DEPTH - 25);
    }
  }

  const palette: Record<NutrientKind, string> = {
    organic: isAmmonia ? '#c084fc' : '#4ade80',
    mineral: isAmmonia ? '#38bdf8' : '#fbbf24',
    photon: isAmmonia ? '#e879f9' : '#fef08a',
    vent_plume: isAmmonia ? '#22d3ee' : '#fb923c',
  };

  return {
    id,
    x,
    y,
    z,
    vx: randRange(-14, 14),
    vy: kind === 'vent_plume' ? randRange(-18, 18) : randRange(-12, 12),
    vz,
    radius: kind === 'organic' ? randRange(5, 8.5) : kind === 'vent_plume' ? randRange(6, 9) : randRange(4, 6.5),
    kind,
    energy: kind === 'organic' ? 14 : kind === 'vent_plume' ? 16 : 9,
    biomass: kind === 'organic' ? 9 : kind === 'vent_plume' ? 11 : kind === 'mineral' ? 6 : 3,
    color: palette[kind],
    phase: Math.random() * Math.PI * 2,
  };
}

export function createMicrobeNear(
  id: number,
  px: number,
  py: number,
  config: BiochemistryConfig,
  playerRadius: number,
  minR: number,
  maxR: number
): MicrobeNPC {
  const isAmmonia = config.solvent === 'ammonia';
  const archetypes: MicrobeArchetype[] = ['ciliate', 'chemotroph', 'amoeba', 'flagellate'];
  const archetype = archetypes[Math.floor(Math.random() * archetypes.length)];
  const isPredator = archetype === 'flagellate' || (archetype === 'amoeba' && Math.random() < 0.42);

  const radius =
    archetype === 'ciliate'
      ? randRange(13, 19)
      : archetype === 'chemotroph'
      ? randRange(15, 22)
      : archetype === 'amoeba'
      ? randRange(18, Math.max(26, playerRadius * 1.15))
      : randRange(20, Math.max(30, playerRadius * 1.25));

  const { x, y } = spawnPosAround(px, py, minR, maxR);
  const z =
    archetype === 'chemotroph'
      ? randRange(MAX_DEPTH - 320, MAX_DEPTH - 25)
      : archetype === 'ciliate'
      ? randRange(60, 460)
      : randRange(120, MAX_DEPTH - 80);

  const names: Record<MicrobeArchetype, [string, string]> = {
    ciliate: ['Grazing Ciliate', 'Cryo-Ciliate'],
    chemotroph: ['Sulfur Chemotroph', 'Cryo-Lithotroph'],
    amoeba: ['Rival Amoeba', 'Ammonia Amoeba'],
    flagellate: ['Hunter Flagellate', 'Cryo-Predator'],
  };

  const colors: Record<MicrobeArchetype, [string, string]> = {
    ciliate: [isAmmonia ? '#818cf8' : '#34d399', '#a7f3d0'],
    chemotroph: [isAmmonia ? '#22d3ee' : '#f59e0b', '#fde68a'],
    amoeba: [isAmmonia ? '#e879f9' : '#60a5fa', '#bae6fd'],
    flagellate: ['#f43f5e', '#fda4af'],
  };

  const maxHp = Math.round(radius * 2.2);
  return {
    id,
    archetype,
    name: isAmmonia ? names[archetype][1] : names[archetype][0],
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    heading: Math.random() * Math.PI * 2,
    radius,
    hp: maxHp,
    maxHp,
    isPredator,
    color: colors[archetype][0],
    accentColor: colors[archetype][1],
    phase: Math.random() * Math.PI * 2,
    biomassValue: Math.round(radius * 1.4),
    epValue: radius > 24 ? 2 : 1,
  };
}

export function createInitialWorld(initialConfig?: BiochemistryConfig): CellWorldState {
  const config: BiochemistryConfig = initialConfig
    ? { ...initialConfig }
    : { ...BIOCHEMISTRY_PRESETS[0].config };

  let nextId = 1;
  const vents = getActiveVentsNear(0, 0, config);
  const nutrients: NutrientParticle[] = [];
  for (let i = 0; i < TARGET_NUTRIENTS; i++) {
    nutrients.push(createNutrientNear(nextId++, 0, 0, config, 80, ACTIVE_RADIUS, vents));
  }

  const microbes: MicrobeNPC[] = [];
  for (let i = 0; i < TARGET_MICROBES; i++) {
    microbes.push(createMicrobeNear(nextId++, 0, 0, config, 24, 180, ACTIVE_RADIUS));
  }

  return {
    time: 0,
    nextEntityId: nextId,
    player: {
      x: 0,
      y: 0,
      z: 360,
      vx: 0,
      vy: 0,
      vz: 0,
      heading: 0,
      radius: 24,
      hp: 100,
      maxHp: 100,
      atp: 100,
      maxAtp: 100,
      biomass: 0,
      nextMitosisBiomass: 80,
      evoPoints: 5,
      generation: 1,
      score: 0,
      pseudopodPhase: 0,
      dashCooldown: 0,
      dashTimer: 0,
      toxinPulseTimer: 0,
      damageFlash: 0,
      eatFlash: 0,
      localTempK: config.temperatureK,
      localLight: sampleOceanLight(0, 0, 360),
      localVentIntensity: 0,
      biochemistry: config,
      organelles: [
        { id: 'mitochondria', level: 1, angle: 0.6, distRatio: 0.42 },
        { id: 'phagosome', level: 1, angle: 2.8, distRatio: 0.4 },
      ],
    },
    clones: [],
    nutrients,
    microbes,
    vents,
    callouts: [],
    paused: false,
  };
}

export function addCallout(world: CellWorldState, x: number, y: number, text: string, color: string) {
  const callout: FloatingCallout = {
    id: world.nextEntityId++,
    x,
    y,
    text,
    color,
    life: 1.2,
    maxLife: 1.2,
  };
  world.callouts.push(callout);
  if (world.callouts.length > 24) world.callouts.shift();
}

export function triggerMitosis(
  world: CellWorldState,
  nextBiochemistry?: BiochemistryConfig,
  nextOrganelles?: OrganelleInstance[]
): boolean {
  const p = world.player;
  if (p.biomass < p.nextMitosisBiomass) return false;
  p.biomass -= p.nextMitosisBiomass;
  p.generation += 1;
  p.nextMitosisBiomass = Math.round(p.nextMitosisBiomass * 1.45);
  p.evoPoints += 4 + Math.min(4, p.generation);
  p.radius = clamp(p.radius + 2.2, 22, 46);

  if (nextBiochemistry) p.biochemistry = { ...nextBiochemistry };
  if (nextOrganelles) p.organelles = nextOrganelles.map((o) => ({ ...o }));

  p.hp = p.maxHp;
  p.atp = 0;
  p.score += 150 * p.generation;

  const splitAngle = p.heading + Math.PI * 0.5 + (Math.random() - 0.5) * 0.6;
  const cloneRadius = clamp(p.radius * 0.82, 18, 36);
  const clone: CloneCell = {
    id: world.nextEntityId++,
    x: p.x + Math.cos(splitAngle) * (p.radius + cloneRadius + 4),
    y: p.y + Math.sin(splitAngle) * (p.radius + cloneRadius + 4),
    z: p.z,
    vx: Math.cos(splitAngle) * 75,
    vy: Math.sin(splitAngle) * 75,
    vz: 0,
    heading: splitAngle,
    radius: cloneRadius,
    hp: Math.round(p.maxHp * 0.75),
    maxHp: Math.round(p.maxHp * 0.75),
    color: p.biochemistry.pigmentHex,
    phase: Math.random() * Math.PI * 2,
    generation: p.generation,
    organelles: p.organelles.map((o) => ({ ...o })),
  };
  world.clones.push(clone);
  if (world.clones.length > 8) world.clones.shift();

  p.vx -= Math.cos(splitAngle) * 45;
  p.vy -= Math.sin(splitAngle) * 45;

  addCallout(world, p.x, p.y - p.radius - 12, `MITOSIS GEN ${p.generation}! CLONE SPAWNED`, '#22d3ee');
  return true;
}

export function evolveOrganelleInWorld(world: CellWorldState, id: OrganelleId, cost: number): boolean {
  const p = world.player;
  if (p.evoPoints < cost) return false;
  const existing = p.organelles.find((o) => o.id === id);
  p.evoPoints -= cost;
  if (existing) {
    existing.level += 1;
  } else {
    const idx = p.organelles.length;
    p.organelles.push({
      id,
      level: 1,
      angle: (idx * 2.39996) % (Math.PI * 2),
      distRatio: id === 'nucleus' ? 0.08 : 0.35 + (idx % 3) * 0.12,
    });
  }
  p.score += 50;
  addCallout(world, p.x, p.y - p.radius - 10, `Evolved ${id.replace('_', ' ')}!`, '#a855f7');
  return true;
}

export function placeOrganelleInWorld(
  world: CellWorldState,
  id: OrganelleId,
  angle: number,
  distRatio: number,
  cost: number,
  bilateral = false
): boolean {
  const p = world.player;
  const totalCost = bilateral ? cost * 2 : cost;
  if (p.evoPoints < totalCost) return false;

  p.evoPoints -= totalCost;
  p.organelles.push({ id, level: 1, angle, distRatio: clamp(distRatio, 0.05, 0.88) });
  if (bilateral) {
    p.organelles.push({ id, level: 1, angle: -angle, distRatio: clamp(distRatio, 0.05, 0.88) });
  }
  p.score += 50;
  addCallout(world, p.x, p.y - p.radius - 10, `Placed ${id.replace('_', ' ')}!`, '#a855f7');
  return true;
}

export function moveOrganelleInWorld(
  world: CellWorldState,
  index: number,
  angle: number,
  distRatio: number
): void {
  const org = world.player.organelles[index];
  if (!org) return;
  org.angle = angle;
  org.distRatio = clamp(distRatio, 0.04, 0.88);
}

export function upgradeOrganelleAtIndex(
  world: CellWorldState,
  index: number,
  cost: number,
  maxLevel: number
): boolean {
  const p = world.player;
  const org = p.organelles[index];
  if (!org || org.level >= maxLevel || p.evoPoints < cost) return false;
  p.evoPoints -= cost;
  org.level += 1;
  p.score += 40;
  return true;
}

export function removeOrganelleAtIndex(world: CellWorldState, index: number, refundEp: number): void {
  const p = world.player;
  if (index < 0 || index >= p.organelles.length) return;
  p.organelles.splice(index, 1);
  p.evoPoints += Math.max(1, refundEp);
}
