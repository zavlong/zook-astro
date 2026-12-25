import { clamp } from '../math/mathUtils';
import {
  computeBiochemistryTelemetry,
  getOrganelleLevel,
  METABOLISM_INFO,
} from './biochemistry';
import {
  ACTIVE_RADIUS,
  addCallout,
  createMicrobeNear,
  createNutrientNear,
  DESPAWN_RADIUS,
  getActiveVentsNear,
  MAX_DEPTH,
  sampleOceanLight,
  type PlayerInputState,
} from './simulationWorld';
import { CellWorldState } from './types';

export {
  MAX_DEPTH,
  sampleOceanLight,
  createInitialWorld,
  triggerMitosis,
  evolveOrganelleInWorld,
  placeOrganelleInWorld,
  moveOrganelleInWorld,
  upgradeOrganelleAtIndex,
  removeOrganelleAtIndex,
  type PlayerInputState,
} from './simulationWorld';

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

  // 6. Stream Nutrients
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
      if (n.kind === 'vent_plume') n.z = MAX_DEPTH - 20;
      else {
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

    if (clone.hp <= 0) world.clones.splice(cIdx, 1);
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
      if (canEngulf) m.hp -= 38 * telemetry.phagocytosisPower * dt * 3;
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
