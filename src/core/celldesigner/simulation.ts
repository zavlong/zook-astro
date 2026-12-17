import { clamp, hash2 } from '../math/mathUtils';
import {
  BIOCHEMISTRY_PRESETS,
  computeBiochemistryTelemetry,
  getOrganelleLevel,
  METABOLISM_INFO,
} from './biochemistry';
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
  ThermalVent,
} from './types';

export const MAX_DEPTH = 1000;

export interface PlayerInputState {
  moveX: number;
  moveY: number;
  depthAxis: number; // -1 = ascend (shallower), +1 = dive (deeper)
  pointerActive: boolean;
  pointerWorldX: number;
  pointerWorldY: number;
  dashPressed: boolean;
}

const ACTIVE_RADIUS = 1350;
const DESPAWN_RADIUS = 1550;
const VENT_GRID_SIZE = 950;
const TARGET_NUTRIENTS = 85;
const TARGET_MICROBES = 16;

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
function getActiveVentsNear(px: number, py: number, config: BiochemistryConfig): ThermalVent[] {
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

function createNutrientNear(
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

function createMicrobeNear(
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
  const px = 0;
  const py = 0;
  const vents = getActiveVentsNear(px, py, config);

  const nutrients: NutrientParticle[] = [];
  for (let i = 0; i < TARGET_NUTRIENTS; i++) {
    nutrients.push(createNutrientNear(nextId++, px, py, config, 80, ACTIVE_RADIUS, vents));
  }

  const microbes: MicrobeNPC[] = [];
  for (let i = 0; i < TARGET_MICROBES; i++) {
    microbes.push(createMicrobeNear(nextId++, px, py, config, 24, 180, ACTIVE_RADIUS));
  }

  return {
    time: 0,
    nextEntityId: nextId,
    player: {
      x: px,
      y: py,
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
      localLight: sampleOceanLight(px, py, 360),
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

function addCallout(world: CellWorldState, x: number, y: number, text: string, color: string) {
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
  nextOrganelles?: import('./types').OrganelleInstance[]
): boolean {
  const p = world.player;
  if (p.biomass < p.nextMitosisBiomass) return false;
  p.biomass -= p.nextMitosisBiomass;
  p.generation += 1;
  p.nextMitosisBiomass = Math.round(p.nextMitosisBiomass * 1.45);
  p.evoPoints += 4 + Math.min(4, p.generation);
  p.radius = clamp(p.radius + 2.2, 22, 46);

  if (nextBiochemistry) {
    p.biochemistry = { ...nextBiochemistry };
  }
  if (nextOrganelles) {
    p.organelles = nextOrganelles.map((o) => ({ ...o }));
  }

  p.hp = p.maxHp;
  p.atp = p.maxAtp;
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
  if (world.clones.length > 8) {
    world.clones.shift();
  }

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
  p.organelles.push({
    id,
    level: 1,
    angle,
    distRatio: clamp(distRatio, 0.05, 0.88),
  });
  if (bilateral) {
    p.organelles.push({
      id,
      level: 1,
      angle: -angle,
      distRatio: clamp(distRatio, 0.05, 0.88),
    });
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

export function removeOrganelleAtIndex(
  world: CellWorldState,
  index: number,
  refundEp: number
): void {
  const p = world.player;
  if (index < 0 || index >= p.organelles.length) return;
  p.organelles.splice(index, 1);
  p.evoPoints += Math.max(1, refundEp);
}

export function stepSimulation(world: CellWorldState, dtRaw: number, input: PlayerInputState): void {
  if (world.paused) return;
  const dt = Math.min(dtRaw, 0.05);
  world.time += dt;

  const p = world.player;
  const config = p.biochemistry;

  // 1. Stream only vents near the current screen/viewport
  world.vents = getActiveVentsNear(p.x, p.y, config);

  // 2. Local environment
  p.localLight = sampleOceanLight(p.x, p.y, p.z);
  let ventHeat = 0;
  let ventIntensity = 0;
  for (const vent of world.vents) {
    const d2d = Math.hypot(p.x - vent.x, p.y - vent.y);
    const dz = Math.abs(p.z - vent.z);
    if (d2d < vent.radius * 1.6 && dz < 420) {
      const factor = clamp(1 - d2d / (vent.radius * 1.6), 0, 1) * clamp(1 - dz / 420, 0, 1);
      ventIntensity = Math.max(ventIntensity, factor * vent.intensity);
      ventHeat = Math.max(ventHeat, factor * (config.solvent === 'ammonia' ? 28 : 65));
    }
  }
  p.localVentIntensity = ventIntensity;
  p.localTempK = Math.round(config.temperatureK + (p.localLight - 0.5) * 10 + ventHeat);

  // 3. Telemetry & Caps
  const telemetry = computeBiochemistryTelemetry(
    config,
    p.organelles,
    p.localTempK,
    p.localLight,
    p.localVentIntensity
  );
  p.maxHp = 100 + (p.generation - 1) * 12 + telemetry.maxHpBonus;
  p.maxAtp = 100 + (p.generation - 1) * 10 + telemetry.maxAtpBonus;
  p.hp = clamp(p.hp, 0, p.maxHp);
  p.atp = clamp(p.atp, 0, p.maxAtp);

  // 4. Player Steering & Locomotion (unbounded infinite space)
  let dirX = input.moveX;
  let dirY = input.moveY;
  let throttle = Math.hypot(dirX, dirY);

  if (throttle < 0.05 && input.pointerActive) {
    const dx = input.pointerWorldX - p.x;
    const dy = input.pointerWorldY - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 14) {
      dirX = dx / dist;
      dirY = dy / dist;
      throttle = clamp(dist / 90, 0.25, 1);
    }
  }

  p.dashCooldown = Math.max(0, p.dashCooldown - dt);
  p.dashTimer = Math.max(0, p.dashTimer - dt);
  if (input.dashPressed && p.dashCooldown <= 0 && p.atp >= 12) {
    p.atp -= 12;
    p.dashTimer = 0.28;
    const flagLvl = getOrganelleLevel(p.organelles, 'flagellum');
    p.dashCooldown = Math.max(0.65, 1.5 - flagLvl * 0.22);
  }

  const dashMult = p.dashTimer > 0 ? 1.85 : 1.0;
  const atpSpeedMult = p.atp > 5 ? 1.0 : 0.45;
  if (throttle > 0.05) {
    const len = Math.hypot(dirX, dirY) || 1;
    const nx = dirX / len;
    const ny = dirY / len;
    const targetAngle = Math.atan2(ny, nx);
    let diff = targetAngle - p.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    p.heading += clamp(diff, -telemetry.turnRate * dt, telemetry.turnRate * dt);

    const targetSpeed = telemetry.maxSpeed * clamp(throttle, 0, 1) * dashMult * atpSpeedMult;
    p.vx += (Math.cos(p.heading) * targetSpeed - p.vx) * clamp(dt * 6, 0, 1);
    p.vy += (Math.sin(p.heading) * targetSpeed - p.vy) * clamp(dt * 6, 0, 1);
    p.pseudopodPhase += dt * (4.5 + targetSpeed * 0.025);
  } else {
    p.vx *= Math.pow(0.08, dt);
    p.vy *= Math.pow(0.08, dt);
    p.pseudopodPhase += dt * 1.8;
  }

  p.x += p.vx * dt;
  p.y += p.vy * dt;

  // Depth (Z) movement: R/Space/PgUp = up (-1), F/Shift/PgDn = down (+1)
  if (Math.abs(input.depthAxis) > 0.05) {
    const targetVz = input.depthAxis * telemetry.maxSpeed * 1.05 * dashMult * atpSpeedMult;
    p.vz += (targetVz - p.vz) * clamp(dt * 6, 0, 1);
  } else {
    p.vz *= Math.pow(0.06, dt);
  }
  p.z = clamp(p.z + p.vz * dt, 20, MAX_DEPTH - 25);

  // 5. Bioenergetics & Environmental Stress
  const moveAtpCost = (Math.hypot(p.vx, p.vy) / 150) * 0.9;
  p.atp = clamp(p.atp + (telemetry.passiveAtpGain - telemetry.basalAtpDrain - moveAtpCost) * dt, 0, p.maxAtp);

  const vacLvl = getOrganelleLevel(p.organelles, 'contractile_vacuole');
  const regen = (0.8 + vacLvl * 1.8) * (p.atp > 10 ? 1 : 0.1);
  let stressDps = 0;
  if (telemetry.membraneFluidity < 30) stressDps += (30 - telemetry.membraneFluidity) * 0.22;
  if (telemetry.osmoticStability < 35) stressDps += (35 - telemetry.osmoticStability) * 0.18;
  if (p.atp <= 0.1) stressDps += 2.5;
  p.hp = clamp(p.hp + (regen - stressDps * (1 - telemetry.armorRating * 0.5)) * dt, 0, p.maxHp);

  if (p.hp <= 0) {
    p.hp = p.maxHp * 0.75;
    p.atp = p.maxAtp * 0.75;
    p.vx = 0;
    p.vy = 0;
    addCallout(world, p.x, p.y - 30, 'CELL LYSIS — RECONSTITUTED', '#f43f5e');
  }

  p.damageFlash = Math.max(0, p.damageFlash - dt * 3);
  p.eatFlash = Math.max(0, p.eatFlash - dt * 3);

  // 6. Stream Nutrients (only keep/recycle near viewport)
  const ciliaLvl = getOrganelleLevel(p.organelles, 'cilia_fringe');
  const pullRadius = p.radius + 14 + ciliaLvl * 12;
  const metMult = METABOLISM_INFO[config.metabolism].atpMultiplier;
  const phagoLvl = getOrganelleLevel(p.organelles, 'phagosome');
  const biomassMult = 1 + phagoLvl * 0.2;

  for (let i = 0; i < world.nutrients.length; i++) {
    const n = world.nutrients[i];
    n.phase += dt * 2;
    n.x += n.vx * dt;
    n.y += n.vy * dt;
    n.z += n.vz * dt;
    if (n.z < 20 || n.z > MAX_DEPTH - 15) {
      if (n.kind === 'vent_plume') {
        n.z = MAX_DEPTH - 20;
      } else {
        n.vz *= -1;
        n.z = clamp(n.z, 20, MAX_DEPTH - 15);
      }
    }

    const dx = p.x - n.x;
    const dy = p.y - n.y;
    const dz = p.z - n.z;
    const dist = Math.hypot(dx, dy);

    if (dist > DESPAWN_RADIUS) {
      world.nutrients[i] = createNutrientNear(
        world.nextEntityId++,
        p.x,
        p.y,
        config,
        680,
        ACTIVE_RADIUS,
        world.vents
      );
      continue;
    }

    if (Math.abs(dz) < 120 && dist < pullRadius && dist > 1) {
      n.x += (dx / dist) * 140 * dt;
      n.y += (dy / dist) * 140 * dt;
      n.z += clamp(dz, -80, 80) * dt * 2.2;
    }

    if (Math.abs(dz) < 105 && dist < p.radius + n.radius) {
      const gainedAtp = n.energy * metMult * (telemetry.enzymeEfficiency / 100);
      const gainedBio = n.biomass * biomassMult;
      p.atp = clamp(p.atp + gainedAtp, 0, p.maxAtp);
      p.biomass += gainedBio;
      p.score += Math.round(gainedBio * 4);
      p.eatFlash = 0.7;

      world.nutrients[i] = createNutrientNear(
        world.nextEntityId++,
        p.x,
        p.y,
        config,
        650,
        ACTIVE_RADIUS,
        world.vents
      );
    }
  }

  // 7. Update Daughter Clones
  for (let cIdx = world.clones.length - 1; cIdx >= 0; cIdx--) {
    const clone = world.clones[cIdx];
    clone.phase += dt * 3.5;

    let tx = p.x + Math.cos(world.time * 0.4 + clone.id) * (p.radius + 75);
    let ty = p.y + Math.sin(world.time * 0.4 + clone.id) * (p.radius + 75);
    let tz = p.z;
    let bestNDist = 220;
    for (const n of world.nutrients) {
      const nd = Math.hypot(n.x - clone.x, n.y - clone.y);
      if (nd < bestNDist && Math.abs(n.z - clone.z) < 160) {
        bestNDist = nd;
        tx = n.x;
        ty = n.y;
        tz = n.z;
      }
    }

    const dxC = tx - clone.x;
    const dyC = ty - clone.y;
    const distC = Math.hypot(dxC, dyC);
    if (distC > 6) {
      const ang = Math.atan2(dyC, dxC);
      clone.heading = ang;
      const spd = telemetry.maxSpeed * 0.85;
      clone.vx += (Math.cos(ang) * spd - clone.vx) * clamp(dt * 4, 0, 1);
      clone.vy += (Math.sin(ang) * spd - clone.vy) * clamp(dt * 4, 0, 1);
    }
    clone.x += clone.vx * dt;
    clone.y += clone.vy * dt;
    clone.z = clamp(clone.z + (tz - clone.z) * clamp(dt * 2.5, 0, 1), 20, MAX_DEPTH - 25);

    for (let i = 0; i < world.nutrients.length; i++) {
      const n = world.nutrients[i];
      if (Math.abs(clone.z - n.z) < 105 && Math.hypot(clone.x - n.x, clone.y - n.y) < clone.radius + n.radius) {
        p.biomass += n.biomass * 0.6 * biomassMult;
        p.atp = clamp(p.atp + n.energy * 0.5, 0, p.maxAtp);
        world.nutrients[i] = createNutrientNear(
          world.nextEntityId++,
          p.x,
          p.y,
          config,
          650,
          ACTIVE_RADIUS,
          world.vents
        );
      }
    }

    if (clone.hp <= 0) {
      world.clones.splice(cIdx, 1);
    }
  }

  // 8. Stream & Update NPC Microbes
  p.toxinPulseTimer += dt;
  const toxinRange = p.radius + 78;

  for (let i = 0; i < world.microbes.length; i++) {
    const m = world.microbes[i];
    m.phase += dt * 3;

    const dxP = p.x - m.x;
    const dyP = p.y - m.y;
    const dzP = Math.abs(p.z - m.z);
    const distP = Math.hypot(dxP, dyP);

    if (distP > DESPAWN_RADIUS) {
      world.microbes[i] = createMicrobeNear(
        world.nextEntityId++,
        p.x,
        p.y,
        config,
        p.radius,
        700,
        ACTIVE_RADIUS
      );
      continue;
    }

    if (telemetry.toxinDps > 0 && dzP < 120 && distP < toxinRange + m.radius) {
      m.hp -= telemetry.toxinDps * dt;
    }

    let desiredAngle = m.heading + Math.sin(world.time * 0.7 + m.id) * 0.5 * dt;
    let speed = m.archetype === 'flagellate' ? 105 : 68;

    if (distP < 260 && dzP < 160) {
      if (m.isPredator && m.radius > p.radius * 0.92) {
        desiredAngle = Math.atan2(dyP, dxP);
        m.z += clamp(p.z - m.z, -65, 65) * dt;
        speed *= 1.15;
      } else if (!m.isPredator || p.radius > m.radius * 1.15) {
        desiredAngle = Math.atan2(-dyP, -dxP);
        speed *= 1.1;
      }
    }

    let diff = desiredAngle - m.heading;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    m.heading += clamp(diff, -2.6 * dt, 2.6 * dt);

    m.vx = Math.cos(m.heading) * speed;
    m.vy = Math.sin(m.heading) * speed;
    m.x += m.vx * dt;
    m.y += m.vy * dt;

    for (const clone of world.clones) {
      const dCM = Math.hypot(clone.x - m.x, clone.y - m.y);
      if (Math.abs(clone.z - m.z) < 105 && dCM < clone.radius + m.radius) {
        m.hp -= 24 * dt * 3;
        if (m.isPredator) clone.hp -= 8 * dt * 2;
      }
    }

    if (dzP < 105 && distP < p.radius + m.radius - 2) {
      const canEngulf = p.radius >= m.radius * 0.95 || m.hp < m.maxHp * 0.45;
      if (canEngulf) {
        m.hp -= 38 * telemetry.phagocytosisPower * dt * 3;
      }
      if (m.isPredator && m.radius > p.radius * 0.9) {
        const dmg = 16 * (1 - telemetry.armorRating) * dt * 2.4;
        p.hp = Math.max(0, p.hp - dmg);
        p.damageFlash = 0.85;
      }
      if (distP > 0.1) {
        const push = (p.radius + m.radius - distP) * 0.35;
        m.x -= (dxP / distP) * push;
        m.y -= (dyP / distP) * push;
      }
    }

    if (m.hp <= 0) {
      const bioGain = m.biomassValue * biomassMult;
      p.biomass += bioGain;
      p.atp = clamp(p.atp + 28 * metMult, 0, p.maxAtp);
      p.evoPoints += m.epValue;
      p.score += Math.round(bioGain * 10);
      p.eatFlash = 1.0;
      addCallout(world, m.x, m.y, `+${Math.round(bioGain)} Bio  +${m.epValue} EP`, '#4ade80');
      world.microbes[i] = createMicrobeNear(
        world.nextEntityId++,
        p.x,
        p.y,
        config,
        p.radius,
        680,
        ACTIVE_RADIUS
      );
    }
  }

  // 9. Update Callouts
  for (let i = world.callouts.length - 1; i >= 0; i--) {
    const c = world.callouts[i];
    c.y -= 26 * dt;
    c.life -= dt;
    if (c.life <= 0) world.callouts.splice(i, 1);
  }
}
