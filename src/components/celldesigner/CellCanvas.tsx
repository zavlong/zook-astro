import React, { useEffect, useRef } from 'react';
import { SOLVENT_PROPERTIES, getOrganelleLevel } from '../../core/celldesigner/biochemistry';
import { ORGANELLE_CATALOG } from '../../core/celldesigner/organelles';
import { CellWorldState, MicrobeNPC, OrganelleInstance } from '../../core/celldesigner/types';
import { MAX_DEPTH, PlayerInputState } from '../../core/celldesigner/simulation';
import { clamp, hash2 } from '../../core/math/mathUtils';
import { drawRealisticVent, getOceanFloorTile } from './cellTextures';

interface CellCanvasProps {
  worldRef: React.MutableRefObject<CellWorldState>;
  inputRef: React.MutableRefObject<PlayerInputState>;
  onHudTick: () => void;
}

function drawSmoothClosedBlob(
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

function drawOrganelle(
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
    // Nucleolus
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

function drawMicrobeNPC(ctx: CanvasRenderingContext2D, m: MicrobeNPC, time: number) {
  ctx.save();
  if (m.archetype === 'flagellate') {
    // Whip tail
    ctx.strokeStyle = m.accentColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const tailBaseX = m.x - Math.cos(m.heading) * m.radius * 0.9;
    const tailBaseY = m.y - Math.sin(m.heading) * m.radius * 0.9;
    ctx.moveTo(tailBaseX, tailBaseY);
    for (let s = 1; s <= 6; s++) {
      const dist = s * 5;
      const sway = Math.sin(time * 12 - s * 0.9 + m.phase) * 5;
      const px = tailBaseX - Math.cos(m.heading) * dist - Math.sin(m.heading) * sway;
      const py = tailBaseY - Math.sin(m.heading) * dist + Math.cos(m.heading) * sway;
      ctx.lineTo(px, py);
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

  // Internal nucleus & cytoplasmic granules for realistic dark-field microscope look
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

  // HP bar if damaged
  if (m.hp < m.maxHp * 0.98) {
    const bw = m.radius * 1.8;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
    ctx.fillRect(m.x - bw / 2, m.y - m.radius - 10, bw, 4);
    ctx.fillStyle = m.isPredator ? '#f43f5e' : '#4ade80';
    ctx.fillRect(m.x - bw / 2, m.y - m.radius - 10, bw * clamp(m.hp / m.maxHp, 0, 1), 4);
  }
  ctx.restore();
}

export const CellCanvas: React.FC<CellCanvasProps> = ({ worldRef, inputRef, onHudTick }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef({ x: 0, y: 0, z: 360, zoom: 1.05 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let lastTime = performance.now();
    let hudAccum = 0;

    const handleResize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = parent.clientWidth * dpr;
      canvas.height = parent.clientHeight * dpr;
      canvas.style.width = `${parent.clientWidth}px`;
      canvas.style.height = `${parent.clientHeight}px`;
    };
    handleResize();
    window.addEventListener('resize', handleResize);

    const renderFrame = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      const world = worldRef.current;
      const p = world.player;
      const cam = cameraRef.current;

      // Smooth 3D camera tracking
      cam.x += (p.x - cam.x) * clamp(dt * 6, 0, 1);
      cam.y += (p.y - cam.y) * clamp(dt * 6, 0, 1);
      cam.z += (p.z - cam.z) * clamp(dt * 6, 0, 1);

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewW = canvas.width / dpr;
      const viewH = canvas.height / dpr;

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. Infinite Ocean Depth Background (brighter near surface, deeper abyssal tone near floor)
      const solv = SOLVENT_PROPERTIES[p.biochemistry.solvent];
      const isAmmonia = p.biochemistry.solvent === 'ammonia';
      const depthRatio = clamp(cam.z / MAX_DEPTH, 0, 1);
      const bgGrad = ctx.createRadialGradient(
        viewW * 0.5,
        viewH * 0.3,
        40,
        viewW * 0.5,
        viewH * 0.5,
        Math.max(viewW, viewH) * 0.9
      );
      bgGrad.addColorStop(0, depthRatio < 0.45 ? solv.oceanBgTop : solv.oceanBgMid);
      bgGrad.addColorStop(0.55, solv.oceanBgMid);
      bgGrad.addColorStop(1, solv.oceanBgBottom);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, viewW, viewH);

      // 2. Semi-3D Textured Ocean Floor (visible through dense water, becoming clearer as you dive down)
      const floorDz = Math.max(0, MAX_DEPTH - cam.z);
      const floorScale = clamp(1 / (1 + floorDz * 0.00055), 0.62, 1.0);
      const floorClarity = clamp(1 - floorDz / MAX_DEPTH, 0.18, 0.98);

      ctx.save();
      ctx.translate(viewW * 0.5, viewH * 0.5);
      ctx.scale(cam.zoom * floorScale, cam.zoom * floorScale);
      ctx.translate(-cam.x, -cam.y);

      const floorHalfW = (viewW * 0.5) / (cam.zoom * floorScale) + 260;
      const floorHalfH = (viewH * 0.5) / (cam.zoom * floorScale) + 260;

      // Seamless multi-octave relief-shaded seafloor texture
      const floorTile = getOceanFloorTile(p.biochemistry.solvent);
      const floorPattern = ctx.createPattern(floorTile, 'repeat');
      if (floorPattern) {
        ctx.globalAlpha = floorClarity;
        ctx.fillStyle = floorPattern;
        ctx.fillRect(cam.x - floorHalfW, cam.y - floorHalfH, floorHalfW * 2, floorHalfH * 2);
      }

      // Realistic Rocky Hydrothermal / Cryovolcanic Vent Chimneys
      ctx.globalAlpha = clamp(floorClarity * 1.1, 0.22, 1);
      for (const v of world.vents) {
        if (Math.abs(v.x - cam.x) > floorHalfW + v.radius || Math.abs(v.y - cam.y) > floorHalfH + v.radius) continue;
        drawRealisticVent(ctx, v, world.time);
      }
      ctx.globalAlpha = 1;
      ctx.restore();

      // Dense water column haze over the seafloor (clears as you dive deeper)
      const waterFogAlpha = (1 - floorClarity) * 0.62;
      if (waterFogAlpha > 0.02) {
        ctx.fillStyle = isAmmonia
          ? `rgba(24, 10, 54, ${waterFogAlpha.toFixed(3)})`
          : `rgba(7, 27, 48, ${waterFogAlpha.toFixed(3)})`;
        ctx.fillRect(0, 0, viewW, viewH);
      }

      // Subtle suspended marine snow / micro-particulates in the water column
      ctx.fillStyle = isAmmonia ? 'rgba(216, 180, 254, 0.22)' : 'rgba(186, 230, 253, 0.22)';
      for (let s = 0; s < 28; s++) {
        const sx = ((hash2(s, 11, 303) * 2000 - cam.x * 0.45 + world.time * (6 + (s % 5) * 2)) % viewW + viewW) % viewW;
        const sy = ((hash2(s, 29, 303) * 2000 - cam.y * 0.45 + Math.sin(world.time * 0.6 + s) * 18) % viewH + viewH) % viewH;
        const sr = 0.8 + (s % 3) * 0.55;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }

      // Helper for semi-3D perspective projection of water-column entities
      const getDepthProj = (wz: number) => {
        const dz = wz - cam.z;
        const persp = clamp(1 / (1 + dz * 0.00065), 0.48, 1.42);
        const absDz = Math.abs(dz);
        const alpha = absDz < 75 ? 1 : clamp(1 - (absDz - 75) / 520, 0.14, 0.96);
        return { persp, alpha, dz };
      };

      const halfW = (viewW * 0.5) / cam.zoom + 240;
      const halfH = (viewH * 0.5) / cam.zoom + 240;
      const isOnScreen = (wx: number, wy: number, pad = 0) =>
        Math.abs(wx - cam.x) <= halfW + pad && Math.abs(wy - cam.y) <= halfH + pad;

      // 3. Nutrients (z-sorted & depth-scaled)
      const sortedNutrients = world.nutrients
        .filter((n) => isOnScreen(n.x, n.y, n.radius * 3))
        .sort((a, b) => b.z - a.z);

      for (const n of sortedNutrients) {
        const { persp, alpha } = getDepthProj(n.z);
        const sx = viewW * 0.5 + (n.x - cam.x) * cam.zoom * persp;
        const sy = viewH * 0.5 + (n.y - cam.y) * cam.zoom * persp;
        const r = n.radius * cam.zoom * persp * (1 + Math.sin(n.phase) * 0.15);

        ctx.save();
        ctx.globalAlpha = alpha;
        const nGrad = ctx.createRadialGradient(sx - r * 0.3, sy - r * 0.3, r * 0.1, sx, sy, r);
        nGrad.addColorStop(0, '#ffffff');
        nGrad.addColorStop(0.4, n.color);
        nGrad.addColorStop(1, `${n.color}88`);
        ctx.fillStyle = nGrad;
        ctx.beginPath();
        if (n.kind === 'mineral') {
          // Crystalline mineral shard
          for (let k = 0; k < 5; k++) {
            const a = n.phase * 0.2 + (k / 5) * Math.PI * 2;
            const kr = k % 2 === 0 ? r * 1.15 : r * 0.72;
            if (k === 0) ctx.moveTo(sx + Math.cos(a) * kr, sy + Math.sin(a) * kr);
            else ctx.lineTo(sx + Math.cos(a) * kr, sy + Math.sin(a) * kr);
          }
          ctx.closePath();
        } else {
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.restore();
      }

      // 4. NPC Microbes (z-sorted & depth-scaled)
      const sortedMicrobes = world.microbes
        .filter((m) => isOnScreen(m.x, m.y, m.radius * 2.5))
        .sort((a, b) => b.z - a.z);

      for (const m of sortedMicrobes) {
        const { persp, alpha } = getDepthProj(m.z);
        ctx.save();
        ctx.translate(viewW * 0.5, viewH * 0.5);
        ctx.scale(cam.zoom * persp, cam.zoom * persp);
        ctx.translate(-cam.x, -cam.y);
        ctx.globalAlpha = alpha;
        drawMicrobeNPC(ctx, m, world.time);
        ctx.restore();
      }

      // 5. Daughter Clones (z-sorted & depth-scaled)
      for (const clone of world.clones) {
        if (!isOnScreen(clone.x, clone.y, clone.radius * 2.5)) continue;
        const { persp, alpha } = getDepthProj(clone.z);
        ctx.save();
        ctx.translate(viewW * 0.5, viewH * 0.5);
        ctx.scale(cam.zoom * persp, cam.zoom * persp);
        ctx.translate(-cam.x, -cam.y);
        ctx.globalAlpha = alpha;
        drawSmoothClosedBlob(ctx, clone.x, clone.y, clone.radius, clone.heading, clone.phase, 0.14, 16);
        const cGrad = ctx.createRadialGradient(clone.x, clone.y, clone.radius * 0.15, clone.x, clone.y, clone.radius * 1.15);
        cGrad.addColorStop(0, `${clone.color}48`);
        cGrad.addColorStop(1, `${clone.color}20`);
        ctx.fillStyle = cGrad;
        ctx.fill();
        ctx.strokeStyle = clone.color;
        ctx.lineWidth = 2;
        ctx.stroke();
        for (const org of clone.organelles) {
          drawOrganelle(ctx, org, clone.x, clone.y, clone.radius, world.time, isAmmonia);
        }
        ctx.restore();
      }

      // 6. Player Amoeba & Callouts (at camera depth)
      ctx.save();
      ctx.translate(viewW * 0.5, viewH * 0.5);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-cam.x, -cam.y);

      // 7. Player Amoeba
      const ciliaLvl = getOrganelleLevel(p.organelles, 'cilia_fringe');
      const armorLvl = getOrganelleLevel(p.organelles, 'pellicle_armor');
      const toxinLvl = getOrganelleLevel(p.organelles, 'toxin_vesicle');
      const sensorLvl = getOrganelleLevel(p.organelles, 'chemosensor');

      // Toxin aura ring
      if (toxinLvl > 0) {
        const auraR = p.radius + 78;
        ctx.strokeStyle = `rgba(244, 63, 94, ${0.14 + Math.sin(world.time * 4) * 0.06})`;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, auraR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Flagellum tails (rendered at each placed flagellum's angle relative to cell heading)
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

      // Ciliary fringe
      if (ciliaLvl > 0) {
        const ciliaCount = 18 + ciliaLvl * 8;
        ctx.strokeStyle = isAmmonia ? 'rgba(129, 140, 248, 0.75)' : 'rgba(56, 189, 248, 0.75)';
        ctx.lineWidth = 1.3;
        for (let i = 0; i < ciliaCount; i++) {
          const a = (i / ciliaCount) * Math.PI * 2;
          const beat = Math.sin(world.time * 14 + i * 0.7) * 0.25;
          const sx = p.x + Math.cos(a) * p.radius * 1.02;
          const sy = p.y + Math.sin(a) * p.radius * 1.02;
          const ex = p.x + Math.cos(a + beat) * (p.radius + 7 + ciliaLvl * 2);
          const ey = p.y + Math.sin(a + beat) * (p.radius + 7 + ciliaLvl * 2);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, ey);
          ctx.stroke();
        }
      }

      // Cytoplasm + Membrane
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

      // Pellicle armor plates
      if (armorLvl > 0) {
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.65)';
        ctx.lineWidth = 2;
        const plates = 6 + armorLvl * 2;
        for (let i = 0; i < plates; i++) {
          const a1 = (i / plates) * Math.PI * 2 + 0.08;
          const a2 = ((i + 1) / plates) * Math.PI * 2 - 0.08;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius * 1.06, a1, a2);
          ctx.stroke();
        }
      }

      // Render internal organelles (rotated with cell heading)
      for (const org of p.organelles) {
        drawOrganelle(ctx, { ...org, angle: org.angle + p.heading }, p.x, p.y, p.radius, world.time, isAmmonia);
      }

      // Chemosensor directional arcs toward nearest vent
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

      // 8. Floating Callouts
      ctx.font = 'bold 12px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      for (const c of world.callouts) {
        ctx.globalAlpha = clamp(c.life / c.maxLife, 0, 1);
        ctx.fillStyle = c.color;
        ctx.fillText(c.text, c.x, c.y);
      }
      ctx.globalAlpha = 1;

      ctx.restore();
      ctx.restore();

      hudAccum += dt;
      if (hudAccum >= 0.1) {
        hudAccum = 0;
        onHudTick();
      }

      animId = requestAnimationFrame(renderFrame);
    };

    animId = requestAnimationFrame(renderFrame);

    const handlePointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left - rect.width * 0.5;
      const sy = e.clientY - rect.top - rect.height * 0.5;
      const cam = cameraRef.current;
      inputRef.current.pointerWorldX = cam.x + sx / cam.zoom;
      inputRef.current.pointerWorldY = cam.y + sy / cam.zoom;
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.button === 0) {
        inputRef.current.pointerActive = true;
        handlePointerMove(e);
      }
    };

    const handlePointerUp = () => {
      inputRef.current.pointerActive = false;
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 0.92 : 1.08;
      cameraRef.current.zoom = clamp(cameraRef.current.zoom * factor, 0.55, 1.85);
    };

    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('wheel', handleWheel);
    };
  }, [worldRef, inputRef, onHudTick]);

  return (
    <canvas
      ref={canvasRef}
      className="w-full h-full block cursor-crosshair select-none touch-none"
      aria-label="Cell Designer Ocean Viewport"
    />
  );
};
