import { clamp } from '../math/mathUtils';
import {
  BIOCHEMISTRY_PRESETS,
  computeBiochemistryTelemetry,
  getOrganelleLevel,
  METABOLISM_INFO,
} from './biochemistry';
import {
  BiochemistryConfig,
  CellWorldState,
  FloatingCallout,
  MicrobeArchetype,
  MicrobeNPC,
  NutrientKind,
  NutrientParticle,
  OrganelleId,
  ThermalVent,
} from './types';

export interface PlayerInputState {
  moveX: number; // -1..1 keyboard axis
  moveY: number; // -1..1 keyboard axis
  pointerActive: boolean;
  pointerWorldX: number;
  pointerWorldY: number;
  dashPressed: boolean;
}

const WORLD_WIDTH = 3000;
const WORLD_HEIGHT = 2200;

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function createNutrient(id: number, width: number, height: number, config: BiochemistryConfig, nearVent?: ThermalVent): NutrientParticle {
  const isAmmonia = config.solvent === 'ammonia';
  let kind: NutrientKind = 'organic';
  let x = randRange(80, width - 80);
  let y = randRange(80, height - 80);

  if (nearVent) {
    kind = 'vent_plume';
    x = clamp(nearVent.x + randRange(-nearVent.radius * 0.8, nearVent.radius * 0.8), 40, width - 40);
    y = clamp(nearVent.y + randRange(-nearVent.radius * 0.8, 10), 40, height - 40);
  } else {
    const roll = Math.random();
    if (y < 620 && roll < 0.35) {
      kind = 'photon';
    } else if (roll < 0.78) {
      kind = 'organic';
    } else {
      kind = 'mineral';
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
    vx: randRange(-14, 14),
    vy: kind === 'vent_plume' ? randRange(-34, -12) : randRange(-10, 10),
    radius: kind === 'organic' ? randRange(5, 8.5) : kind === 'vent_plume' ? randRange(6, 9) : randRange(4, 6.5),
    kind,
    energy: kind === 'organic' ? 14 : kind === 'vent_plume' ? 16 : 9,
    biomass: kind === 'organic' ? 9 : kind === 'vent_plume' ? 11 : kind === 'mineral' ? 6 : 3,
    color: palette[kind],
    phase: Math.random() * Math.PI * 2,
  };
}

function createMicrobe(id: number, width: number, height: number, config: BiochemistryConfig, playerRadius: number): MicrobeNPC {
  const isAmmonia = config.solvent === 'ammonia';
  const archetypes: MicrobeArchetype[] = ['ciliate', 'chemotroph', 'amoeba', 'flagellate'];
  const archetype = archetypes[Math.floor(Math.random() * archetypes.length)];
  const isPredator = archetype === 'flagellate' || (archetype === 'amoeba' && Math.random() < 0.45);

  const radius =
    archetype === 'ciliate'
      ? randRange(13, 19)
      : archetype === 'chemotroph'
      ? randRange(15, 22)
      : archetype === 'amoeba'
      ? randRange(18, Math.max(26, playerRadius * 1.15))
      : randRange(20, Math.max(30, playerRadius * 1.25));

  const y =
    archetype === 'chemotroph'
      ? randRange(height * 0.62, height - 100)
      : archetype === 'ciliate'
      ? randRange(90, height * 0.55)
      : randRange(120, height - 140);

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
    x: randRange(100, width - 100),
    y,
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
  const vents: ThermalVent[] = [];
  const ventCount = 6;
  for (let i = 0; i < ventCount; i++) {
    vents.push({
      id: nextId++,
      x: (WORLD_WIDTH / (ventCount + 1)) * (i + 1) + randRange(-120, 120),
      y: WORLD_HEIGHT - randRange(90, 220),
      radius: randRange(160, 240),
      intensity: randRange(0.75, 1.0),
      kind: config.solvent === 'ammonia' ? 'cryovolcanic' : 'hydrothermal',
    });
  }

  const nutrients: NutrientParticle[] = [];
  for (let i = 0; i < 165; i++) {
    const vent = i % 5 === 0 ? vents[i % vents.length] : undefined;
    nutrients.push(createNutrient(nextId++, WORLD_WIDTH, WORLD_HEIGHT, config, vent));
  }

  const microbes: MicrobeNPC[] = [];
  for (let i = 0; i < 24; i++) {
    microbes.push(createMicrobe(nextId++, WORLD_WIDTH, WORLD_HEIGHT, config, 24));
  }

  return {
    width: WORLD_WIDTH,
    height: WORLD_HEIGHT,
    time: 0,
    nextEntityId: nextId,
    player: {
      x: WORLD_WIDTH * 0.5,
      y: WORLD_HEIGHT * 0.38,
      vx: 0,
      vy: 0,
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
      localLight: 0.7,
      localVentIntensity: 0,
      biochemistry: config,
      organelles: [
        { id: 'mitochondria', level: 1, angle: 0.6, distRatio: 0.42 },
        { id: 'phagosome', level: 1, angle: 2.8, distRatio: 0.4 },
      ],
    },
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

export function triggerMitosis(world: CellWorldState): boolean {
  const p = world.player;
  if (p.biomass < p.nextMitosisBiomass) return false;
  p.biomass -= p.nextMitosisBiomass;
  p.generation += 1;
  p.nextMitosisBiomass = Math.round(p.nextMitosisBiomass * 1.45);
  p.evoPoints += 4 + Math.min(4, p.generation);
  p.radius = clamp(p.radius + 2.2, 22, 46);
  p.hp = p.maxHp;
  p.atp = p.maxAtp;
  p.score += 150 * p.generation;
  addCallout(world, p.x, p.y - p.radius - 12, `MITOSIS GEN ${p.generation}! +EP`, '#22d3ee');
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

export function stepSimulation(world: CellWorldState, dtRaw: number, input: PlayerInputState): void {
  if (world.paused) return;
  const dt = Math.min(dtRaw, 0.05);
  world.time += dt;

  const p = world.player;
  const config = p.biochemistry;

  // 1. Compute local environment (Light, Vent Proximity, Local Temperature)
  const depthRatio = clamp(p.y / world.height, 0, 1);
  p.localLight = clamp(1 - depthRatio * 1.35, 0.04, 1);

  let ventHeat = 0;
  let ventIntensity = 0;
  for (const vent of world.vents) {
    const dx = p.x - vent.x;
    const dy = p.y - vent.y;
    const d = Math.hypot(dx, dy);
    if (d < vent.radius * 1.6) {
      const factor = clamp(1 - d / (vent.radius * 1.6), 0, 1);
      ventIntensity = Math.max(ventIntensity, factor * vent.intensity);
      ventHeat = Math.max(ventHeat, factor * (config.solvent === 'ammonia' ? 28 : 65));
    }
  }
  p.localVentIntensity = ventIntensity;
  p.localTempK = Math.round(config.temperatureK + (0.5 - depthRatio) * 10 + ventHeat);

  // 2. Telemetry & Caps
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

  // 3. Player Steering & Locomotion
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

  p.x = clamp(p.x + p.vx * dt, p.radius + 10, world.width - p.radius - 10);
  p.y = clamp(p.y + p.vy * dt, p.radius + 10, world.height - p.radius - 10);

  // 4. Bioenergetics & Environmental Stress
  const moveAtpCost = (Math.hypot(p.vx, p.vy) / 150) * 0.9;
  p.atp = clamp(p.atp + (telemetry.passiveAtpGain - telemetry.basalAtpDrain - moveAtpCost) * dt, 0, p.maxAtp);

  const vacLvl = getOrganelleLevel(p.organelles, 'contractile_vacuole');
  const regen = (0.8 + vacLvl * 1.8) * (p.atp > 10 ? 1 : 0.1);
  let stressDps = 0;
  if (telemetry.membraneFluidity < 30) stressDps += (30 - telemetry.membraneFluidity) * 0.22;
  if (telemetry.osmoticStability < 35) stressDps += (35 - telemetry.osmoticStability) * 0.18;
  if (p.atp <= 0.1) stressDps += 2.5;
  p.hp = clamp(p.hp + (regen - stressDps * (1 - telemetry.armorRating * 0.5)) * dt, 0, p.maxHp);

  // Respawn gracefully if HP hits 0
  if (p.hp <= 0) {
    p.hp = p.maxHp * 0.75;
    p.atp = p.maxAtp * 0.75;
    p.x = world.width * 0.5;
    p.y = world.height * 0.38;
    p.vx = 0;
    p.vy = 0;
    addCallout(world, p.x, p.y - 30, 'CELL LYSIS — RECONSTITUTED', '#f43f5e');
  }

  p.damageFlash = Math.max(0, p.damageFlash - dt * 3);
  p.eatFlash = Math.max(0, p.eatFlash - dt * 3);

  // 5. Update Nutrients & Player Absorption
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

    if (n.x < 30 || n.x > world.width - 30) n.vx *= -1;
    if (n.y < 30 || n.y > world.height - 30) {
      if (n.kind === 'vent_plume') {
        const vent = world.vents[i % world.vents.length];
        world.nutrients[i] = createNutrient(world.nextEntityId++, world.width, world.height, config, vent);
        continue;
      }
      n.vy *= -1;
    }

    const dx = p.x - n.x;
    const dy = p.y - n.y;
    const dist = Math.hypot(dx, dy);

    if (dist < pullRadius && dist > 1) {
      n.x += (dx / dist) * 140 * dt;
      n.y += (dy / dist) * 140 * dt;
    }

    if (dist < p.radius + n.radius) {
      const gainedAtp = n.energy * metMult * (telemetry.enzymeEfficiency / 100);
      const gainedBio = n.biomass * biomassMult;
      p.atp = clamp(p.atp + gainedAtp, 0, p.maxAtp);
      p.biomass += gainedBio;
      p.score += Math.round(gainedBio * 4);
      p.eatFlash = 0.7;

      const respawnVent = n.kind === 'vent_plume' ? world.vents[i % world.vents.length] : undefined;
      world.nutrients[i] = createNutrient(world.nextEntityId++, world.width, world.height, config, respawnVent);
    }
  }

  // 6. Update NPC Microbes & Combat / Phagocytosis
  p.toxinPulseTimer += dt;
  const toxinRange = p.radius + 78;

  for (let i = 0; i < world.microbes.length; i++) {
    const m = world.microbes[i];
    m.phase += dt * 3;

    const dxP = p.x - m.x;
    const dyP = p.y - m.y;
    const distP = Math.hypot(dxP, dyP);

    // Toxin Vesicle Aura
    if (telemetry.toxinDps > 0 && distP < toxinRange + m.radius) {
      m.hp -= telemetry.toxinDps * dt;
    }

    // Simple AI steering
    let desiredAngle = m.heading + Math.sin(world.time * 0.7 + m.id) * 0.5 * dt;
    let speed = m.archetype === 'flagellate' ? 105 : 68;

    if (distP < 260) {
      if (m.isPredator && m.radius > p.radius * 0.92) {
        desiredAngle = Math.atan2(dyP, dxP);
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
    m.x = clamp(m.x + m.vx * dt, 40, world.width - 40);
    m.y = clamp(m.y + m.vy * dt, 40, world.height - 40);

    // Collision with Player
    if (distP < p.radius + m.radius - 2) {
      const canEngulf = p.radius >= m.radius * 0.95 || m.hp < m.maxHp * 0.45;
      if (canEngulf) {
        m.hp -= 38 * telemetry.phagocytosisPower * dt * 3;
      }
      if (m.isPredator && m.radius > p.radius * 0.9) {
        const dmg = 16 * (1 - telemetry.armorRating) * dt * 2.4;
        p.hp = Math.max(0, p.hp - dmg);
        p.damageFlash = 0.85;
      }
      // Bounce apart slightly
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
      world.microbes[i] = createMicrobe(world.nextEntityId++, world.width, world.height, config, p.radius);
    }
  }

  // 7. Update Callouts
  for (let i = world.callouts.length - 1; i >= 0; i--) {
    const c = world.callouts[i];
    c.y -= 26 * dt;
    c.life -= dt;
    if (c.life <= 0) world.callouts.splice(i, 1);
  }
}
