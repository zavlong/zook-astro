import React, { useEffect, useRef } from 'react';
import { SOLVENT_PROPERTIES, getOrganelleLevel } from '../../core/celldesigner/biochemistry';
import { ORGANELLE_CATALOG } from '../../core/celldesigner/organelles';
import { CellWorldState, MicrobeNPC, OrganelleInstance } from '../../core/celldesigner/types';
import { PlayerInputState } from '../../core/celldesigner/simulation';
import { clamp } from '../../core/math/mathUtils';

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
  ctx.fillStyle = `${m.color}44`;
  ctx.fill();
  ctx.strokeStyle = m.color;
  ctx.lineWidth = m.isPredator ? 2.2 : 1.5;
  ctx.stroke();

  // Inner core
  ctx.fillStyle = m.accentColor;
  ctx.beginPath();
  ctx.arc(m.x + Math.cos(m.heading) * m.radius * 0.2, m.y + Math.sin(m.heading) * m.radius * 0.2, m.radius * 0.28, 0, Math.PI * 2);
  ctx.fill();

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
  const cameraRef = useRef({ x: 0, y: 0, zoom: 1.05 });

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

      // Smooth camera tracking
      cam.x += (p.x - cam.x) * clamp(dt * 6, 0, 1);
      cam.y += (p.y - cam.y) * clamp(dt * 6, 0, 1);

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewW = canvas.width / dpr;
      const viewH = canvas.height / dpr;

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. Infinite Ocean Background (reacts to local light intensity)
      const solv = SOLVENT_PROPERTIES[p.biochemistry.solvent];
      const bgGrad = ctx.createRadialGradient(viewW * 0.5, viewH * 0.35, 40, viewW * 0.5, viewH * 0.5, Math.max(viewW, viewH) * 0.85);
      bgGrad.addColorStop(0, p.localLight > 0.55 ? solv.oceanBgTop : solv.oceanBgMid);
      bgGrad.addColorStop(0.6, solv.oceanBgMid);
      bgGrad.addColorStop(1, solv.oceanBgBottom);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, viewW, viewH);

      // Visible world-space bounds for strict on-screen culling
      const halfW = (viewW * 0.5) / cam.zoom + 180;
      const halfH = (viewH * 0.5) / cam.zoom + 180;
      const isOnScreen = (wx: number, wy: number, pad = 0) =>
        Math.abs(wx - cam.x) <= halfW + pad && Math.abs(wy - cam.y) <= halfH + pad;

      // World transform
      ctx.save();
      ctx.translate(viewW * 0.5, viewH * 0.5);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-cam.x, -cam.y);

      // 2. Subtle Infinite Grid / Current Reference Lines
      const isAmmonia = p.biochemistry.solvent === 'ammonia';
      const gridStep = 320;
      const startGX = Math.floor((cam.x - halfW) / gridStep) * gridStep;
      const endGX = Math.ceil((cam.x + halfW) / gridStep) * gridStep;
      const startGY = Math.floor((cam.y - halfH) / gridStep) * gridStep;
      const endGY = Math.ceil((cam.y + halfH) / gridStep) * gridStep;
      ctx.strokeStyle = isAmmonia ? 'rgba(168, 85, 247, 0.06)' : 'rgba(56, 189, 248, 0.06)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let gx = startGX; gx <= endGX; gx += gridStep) {
        ctx.moveTo(gx, startGY);
        ctx.lineTo(gx, endGY);
      }
      for (let gy = startGY; gy <= endGY; gy += gridStep) {
        ctx.moveTo(startGX, gy);
        ctx.lineTo(endGX, gy);
      }
      ctx.stroke();

      // 3. Thermal / Cryovolcanic Vents (only on-screen)
      for (const v of world.vents) {
        if (!isOnScreen(v.x, v.y, v.radius)) continue;
        const vGrad = ctx.createRadialGradient(v.x, v.y, 8, v.x, v.y, v.radius);
        vGrad.addColorStop(0, v.kind === 'cryovolcanic' ? 'rgba(34, 211, 238, 0.36)' : 'rgba(251, 146, 60, 0.38)');
        vGrad.addColorStop(0.5, v.kind === 'cryovolcanic' ? 'rgba(56, 189, 248, 0.1)' : 'rgba(234, 88, 12, 0.1)');
        vGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = vGrad;
        ctx.beginPath();
        ctx.arc(v.x, v.y, v.radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = v.kind === 'cryovolcanic' ? '#1e293b' : '#292524';
        ctx.beginPath();
        ctx.moveTo(v.x - 24, v.y + 22);
        ctx.lineTo(v.x - 10, v.y - 10);
        ctx.lineTo(v.x + 10, v.y - 10);
        ctx.lineTo(v.x + 24, v.y + 22);
        ctx.closePath();
        ctx.fill();
      }

      // 4. Nutrients (only on-screen)
      for (const n of world.nutrients) {
        if (!isOnScreen(n.x, n.y, n.radius * 3)) continue;
        const pulse = 1 + Math.sin(n.phase) * 0.15;
        ctx.fillStyle = n.color;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius * pulse, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `${n.color}33`;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius * 2.1 * pulse, 0, Math.PI * 2);
        ctx.fill();
      }

      // 5. NPC Microbes (only on-screen)
      for (const m of world.microbes) {
        if (!isOnScreen(m.x, m.y, m.radius * 2)) continue;
        drawMicrobeNPC(ctx, m, world.time);
      }

      // 6. Daughter Clones (spawned by Mitosis)
      for (const clone of world.clones) {
        if (!isOnScreen(clone.x, clone.y, clone.radius * 2)) continue;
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
      }

      // 7. Player Amoeba
      const flagLvl = getOrganelleLevel(p.organelles, 'flagellum');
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

      // Flagellum tail
      if (flagLvl > 0) {
        ctx.strokeStyle = isAmmonia ? '#67e8f9' : '#06b6d4';
        ctx.lineWidth = 2.5 + flagLvl * 0.7;
        ctx.beginPath();
        const bx = p.x - Math.cos(p.heading) * p.radius * 0.92;
        const by = p.y - Math.sin(p.heading) * p.radius * 0.92;
        ctx.moveTo(bx, by);
        const speed = Math.hypot(p.vx, p.vy);
        for (let s = 1; s <= 7 + flagLvl * 2; s++) {
          const dist = s * 5.5;
          const sway = Math.sin(world.time * (10 + speed * 0.06) - s * 0.85) * (4 + flagLvl * 1.5);
          ctx.lineTo(
            bx - Math.cos(p.heading) * dist - Math.sin(p.heading) * sway,
            by - Math.sin(p.heading) * dist + Math.cos(p.heading) * sway
          );
        }
        ctx.stroke();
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

      // Render internal organelles
      for (const org of p.organelles) {
        drawOrganelle(ctx, org, p.x, p.y, p.radius, world.time, isAmmonia);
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
