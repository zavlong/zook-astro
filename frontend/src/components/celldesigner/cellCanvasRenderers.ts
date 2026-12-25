import { getOrganelleLevel } from '../../core/celldesigner/biochemistry';
import { ORGANELLE_CATALOG } from '../../core/celldesigner/organelles';
import { CellWorldState, MicrobeNPC, OrganelleInstance } from '../../core/celldesigner/types';
import { clamp } from '../../core/math/mathUtils';

export function drawSmoothClosedBlob(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  heading: number,
  phase: number,
  pseudopodStretch: number,
  pointsCount = 20
) {
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < pointsCount; i++) {
    const theta = (i / pointsCount) * Math.PI * 2;
    const angleDiff = Math.atan2(Math.sin(theta - heading), Math.cos(theta - heading));
    const frontLobe = Math.exp(-(angleDiff * angleDiff) / 0.55) * pseudopodStretch;
    const wobble =
      Math.sin(theta * 3 + phase) * 0.08 +
      Math.cos(theta * 5 - phase * 1.3) * 0.045 +
      Math.sin(theta * 2 + phase * 0.7) * 0.05;
    const r = radius * (1 + wobble + frontLobe);
    pts.push({
      x: cx + Math.cos(theta) * r,
      y: cy + Math.sin(theta) * r,
    });
  }

  ctx.beginPath();
  for (let i = 0; i < pointsCount; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % pointsCount];
    const midX = (curr.x + next.x) * 0.5;
    const midY = (curr.y + next.y) * 0.5;
    if (i === 0) {
      const prev = pts[pointsCount - 1];
      ctx.moveTo((prev.x + curr.x) * 0.5, (prev.y + curr.y) * 0.5);
    }
    ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
  }
  ctx.closePath();
}

export function drawOrganelle(
  ctx: CanvasRenderingContext2D,
  org: OrganelleInstance,
  cx: number,
  cy: number,
  cellRadius: number,
  time: number,
  isAmmonia: boolean
) {
  const def = ORGANELLE_CATALOG[org.id];
  const color = isAmmonia ? def.ammoniaColor : def.color;
  const ox = cx + Math.cos(org.angle + Math.sin(time * 0.6 + org.angle) * 0.08) * cellRadius * org.distRatio;
  const oy = cy + Math.sin(org.angle + Math.cos(time * 0.5 + org.angle) * 0.08) * cellRadius * org.distRatio;
  const scale = 1 + (org.level - 1) * 0.22;

  ctx.save();
  ctx.translate(ox, oy);

  if (org.id === 'nucleus') {
    const nr = cellRadius * 0.28 * scale;
    const grad = ctx.createRadialGradient(0, 0, nr * 0.15, 0, 0, nr);
    grad.addColorStop(0, '#f3e8ff');
    grad.addColorStop(0.45, color);
    grad.addColorStop(1, 'rgba(88, 28, 135, 0.85)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, nr, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(233, 213, 255, 0.7)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.beginPath();
    ctx.arc(nr * 0.25, -nr * 0.2, nr * 0.28, 0, Math.PI * 2);
    ctx.fill();
  } else if (org.id === 'mitochondria') {
    ctx.rotate(org.angle + 0.5);
    const w = cellRadius * 0.2 * scale;
    const h = cellRadius * 0.1 * scale;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(0, 0, w, h, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-w * 0.65, 0);
    ctx.lineTo(-w * 0.25, -h * 0.45);
    ctx.lineTo(0, h * 0.45);
    ctx.lineTo(w * 0.3, -h * 0.45);
    ctx.lineTo(w * 0.65, 0);
    ctx.stroke();
  } else if (org.id === 'chloroplast') {
    ctx.rotate(org.angle);
    const r = cellRadius * 0.15 * scale;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.25, r * 0.75, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(-r * 0.6, -r * 0.2, r * 1.2, r * 0.15);
    ctx.fillRect(-r * 0.4, r * 0.1, r * 0.8, r * 0.15);
  } else if (org.id === 'contractile_vacuole') {
    const pulse = 0.82 + Math.sin(time * 4.5) * 0.2;
    const r = cellRadius * 0.15 * scale * pulse;
    ctx.fillStyle = 'rgba(147, 197, 253, 0.45)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      const a2 = a + Math.PI / 6;
      ctx.lineTo(Math.cos(a2) * r * 0.45, Math.sin(a2) * r * 0.45);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (org.id === 'phagosome') {
    const r = cellRadius * 0.13 * scale;
    ctx.fillStyle = 'rgba(250, 204, 21, 0.35)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(r * 0.3, -r * 0.2, r * 0.25, 0, Math.PI * 2);
    ctx.arc(-r * 0.35, r * 0.25, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (org.id === 'toxin_vesicle') {
    const r = cellRadius * 0.11 * scale;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffe4e6';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.restore();
}

export function drawMicrobeNPC(ctx: CanvasRenderingContext2D, m: MicrobeNPC, time: number) {
  ctx.save();
  if (m.archetype === 'flagellate') {
    ctx.strokeStyle = m.accentColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const tailBaseX = m.x - Math.cos(m.heading) * m.radius * 0.9;
    const tailBaseY = m.y - Math.sin(m.heading) * m.radius * 0.9;
    ctx.moveTo(tailBaseX, tailBaseY);
    for (let s = 1; s <= 6; s++) {
      const dist = s * 5;
      const sway = Math.sin(time * 12 - s * 0.9 + m.phase) * 5;
      ctx.lineTo(
        tailBaseX - Math.cos(m.heading) * dist - Math.sin(m.heading) * sway,
        tailBaseY - Math.sin(m.heading) * dist + Math.cos(m.heading) * sway
      );
    }
    ctx.stroke();
  }

  drawSmoothClosedBlob(ctx, m.x, m.y, m.radius, m.heading, m.phase, m.isPredator ? 0.14 : 0.08, 14);
  const bodyGrad = ctx.createRadialGradient(
    m.x - m.radius * 0.25,
    m.y - m.radius * 0.25,
    m.radius * 0.1,
    m.x,
    m.y,
    m.radius * 1.05
  );
  bodyGrad.addColorStop(0, `${m.accentColor}88`);
  bodyGrad.addColorStop(0.65, `${m.color}44`);
  bodyGrad.addColorStop(1, `${m.color}88`);
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.strokeStyle = m.color;
  ctx.lineWidth = m.isPredator ? 2.2 : 1.5;
  ctx.stroke();

  ctx.fillStyle = `${m.accentColor}cc`;
  ctx.beginPath();
  ctx.arc(m.x + Math.cos(m.heading) * m.radius * 0.2, m.y + Math.sin(m.heading) * m.radius * 0.2, m.radius * 0.26, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
  for (let g = 0; g < 3; g++) {
    const ga = m.heading + 1.8 + g * 1.9;
    ctx.beginPath();
    ctx.arc(m.x + Math.cos(ga) * m.radius * 0.48, m.y + Math.sin(ga) * m.radius * 0.48, m.radius * 0.09, 0, Math.PI * 2);
    ctx.fill();
  }

  if (m.hp < m.maxHp * 0.98) {
    const bw = m.radius * 1.8;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
    ctx.fillRect(m.x - bw / 2, m.y - m.radius - 10, bw, 4);
    ctx.fillStyle = m.isPredator ? '#f43f5e' : '#4ade80';
    ctx.fillRect(m.x - bw / 2, m.y - m.radius - 10, bw * clamp(m.hp / m.maxHp, 0, 1), 4);
  }
  ctx.restore();
}

export function drawPlayerAmoeba(ctx: CanvasRenderingContext2D, world: CellWorldState, isAmmonia: boolean) {
  const p = world.player;
  const ciliaLvl = getOrganelleLevel(p.organelles, 'cilia_fringe');
  const armorLvl = getOrganelleLevel(p.organelles, 'pellicle_armor');
  const toxinLvl = getOrganelleLevel(p.organelles, 'toxin_vesicle');
  const sensorLvl = getOrganelleLevel(p.organelles, 'chemosensor');

  if (toxinLvl > 0) {
    ctx.strokeStyle = `rgba(244, 63, 94, ${0.14 + Math.sin(world.time * 4) * 0.06})`;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius + 78, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const flagella = p.organelles.filter((o) => o.id === 'flagellum');
  if (flagella.length > 0) {
    const speed = Math.hypot(p.vx, p.vy);
    ctx.strokeStyle = isAmmonia ? '#67e8f9' : '#06b6d4';
    for (const fOrg of flagella) {
      const outAngle = p.heading + fOrg.angle;
      ctx.lineWidth = 2.4 + fOrg.level * 0.7;
      ctx.beginPath();
      const bx = p.x + Math.cos(outAngle) * p.radius * 0.92;
      const by = p.y + Math.sin(outAngle) * p.radius * 0.92;
      ctx.moveTo(bx, by);
      for (let s = 1; s <= 7 + fOrg.level * 2; s++) {
        const dist = s * 5.5;
        const sway = Math.sin(world.time * (10 + speed * 0.06) - s * 0.85 + fOrg.angle) * (4 + fOrg.level * 1.5);
        ctx.lineTo(
          bx + Math.cos(outAngle) * dist - Math.sin(outAngle) * sway,
          by + Math.sin(outAngle) * dist + Math.cos(outAngle) * sway
        );
      }
      ctx.stroke();
    }
  }

  if (ciliaLvl > 0) {
    const ciliaCount = 18 + ciliaLvl * 8;
    ctx.strokeStyle = isAmmonia ? 'rgba(129, 140, 248, 0.75)' : 'rgba(56, 189, 248, 0.75)';
    ctx.lineWidth = 1.3;
    for (let i = 0; i < ciliaCount; i++) {
      const a = (i / ciliaCount) * Math.PI * 2;
      const beat = Math.sin(world.time * 14 + i * 0.7) * 0.25;
      ctx.beginPath();
      ctx.moveTo(p.x + Math.cos(a) * p.radius * 1.02, p.y + Math.sin(a) * p.radius * 1.02);
      ctx.lineTo(
        p.x + Math.cos(a + beat) * (p.radius + 7 + ciliaLvl * 2),
        p.y + Math.sin(a + beat) * (p.radius + 7 + ciliaLvl * 2)
      );
      ctx.stroke();
    }
  }

  const speedRatio = clamp(Math.hypot(p.vx, p.vy) / 180, 0, 1);
  drawSmoothClosedBlob(ctx, p.x, p.y, p.radius, p.heading, p.pseudopodPhase, 0.14 + speedRatio * 0.16, 20);

  const cytoGrad = ctx.createRadialGradient(p.x, p.y, p.radius * 0.15, p.x, p.y, p.radius * 1.15);
  const baseColor = p.damageFlash > 0.1 ? '#f43f5e' : p.eatFlash > 0.1 ? '#4ade80' : p.biochemistry.pigmentHex;
  cytoGrad.addColorStop(0, `${baseColor}55`);
  cytoGrad.addColorStop(0.75, `${baseColor}28`);
  cytoGrad.addColorStop(1, `${baseColor}66`);
  ctx.fillStyle = cytoGrad;
  ctx.fill();

  ctx.strokeStyle = baseColor;
  ctx.lineWidth = armorLvl > 0 ? 3 + armorLvl * 1.2 : 2.5;
  ctx.stroke();

  if (armorLvl > 0) {
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.65)';
    ctx.lineWidth = 2;
    const plates = 6 + armorLvl * 2;
    for (let i = 0; i < plates; i++) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius * 1.06, (i / plates) * Math.PI * 2 + 0.08, ((i + 1) / plates) * Math.PI * 2 - 0.08);
      ctx.stroke();
    }
  }

  for (const org of p.organelles) {
    drawOrganelle(ctx, { ...org, angle: org.angle + p.heading }, p.x, p.y, p.radius, world.time, isAmmonia);
  }

  if (sensorLvl > 0 && world.vents.length > 0) {
    let nearest = world.vents[0];
    let minD = Infinity;
    for (const v of world.vents) {
      const d = Math.hypot(v.x - p.x, v.y - p.y);
      if (d < minD) {
        minD = d;
        nearest = v;
      }
    }
    if (minD > nearest.radius) {
      const ang = Math.atan2(nearest.y - p.y, nearest.x - p.x);
      ctx.strokeStyle = isAmmonia ? 'rgba(45, 212, 191, 0.55)' : 'rgba(251, 146, 60, 0.55)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius + 18, ang - 0.35, ang + 0.35);
      ctx.stroke();
    }
  }
}
