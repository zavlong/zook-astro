import React, { useEffect, useRef } from 'react';
import { SOLVENT_PROPERTIES } from '../../core/celldesigner/biochemistry';
import { MAX_DEPTH, PlayerInputState } from '../../core/celldesigner/simulation';
import { CellWorldState } from '../../core/celldesigner/types';
import { clamp, hash2 } from '../../core/math/mathUtils';
import {
  drawMicrobeNPC,
  drawOrganelle,
  drawPlayerAmoeba,
  drawSmoothClosedBlob,
} from './cellCanvasRenderers';
import { drawRealisticVent, getOceanFloorTile } from './cellTextures';

interface CellCanvasProps {
  worldRef: React.MutableRefObject<CellWorldState>;
  inputRef: React.MutableRefObject<PlayerInputState>;
  onHudTick: () => void;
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

      cam.x += (p.x - cam.x) * clamp(dt * 6, 0, 1);
      cam.y += (p.y - cam.y) * clamp(dt * 6, 0, 1);
      cam.z += (p.z - cam.z) * clamp(dt * 6, 0, 1);

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewW = canvas.width / dpr;
      const viewH = canvas.height / dpr;

      ctx.save();
      ctx.scale(dpr, dpr);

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

      const floorDz = Math.max(0, MAX_DEPTH - cam.z);
      const floorScale = clamp(1 / (1 + floorDz * 0.00055), 0.62, 1.0);
      const floorClarity = clamp(1 - floorDz / MAX_DEPTH, 0.18, 0.98);

      ctx.save();
      ctx.translate(viewW * 0.5, viewH * 0.5);
      ctx.scale(cam.zoom * floorScale, cam.zoom * floorScale);
      ctx.translate(-cam.x, -cam.y);

      const floorHalfW = (viewW * 0.5) / (cam.zoom * floorScale) + 260;
      const floorHalfH = (viewH * 0.5) / (cam.zoom * floorScale) + 260;

      const floorTile = getOceanFloorTile(p.biochemistry.solvent);
      const floorPattern = ctx.createPattern(floorTile, 'repeat');
      if (floorPattern) {
        ctx.globalAlpha = floorClarity;
        ctx.fillStyle = floorPattern;
        ctx.fillRect(cam.x - floorHalfW, cam.y - floorHalfH, floorHalfW * 2, floorHalfH * 2);
      }

      ctx.globalAlpha = clamp(floorClarity * 1.1, 0.22, 1);
      for (const v of world.vents) {
        if (Math.abs(v.x - cam.x) > floorHalfW + v.radius || Math.abs(v.y - cam.y) > floorHalfH + v.radius) continue;
        drawRealisticVent(ctx, v, world.time);
      }
      ctx.globalAlpha = 1;
      ctx.restore();

      const waterFogAlpha = (1 - floorClarity) * 0.62;
      if (waterFogAlpha > 0.02) {
        ctx.fillStyle = isAmmonia
          ? `rgba(24, 10, 54, ${waterFogAlpha.toFixed(3)})`
          : `rgba(7, 27, 48, ${waterFogAlpha.toFixed(3)})`;
        ctx.fillRect(0, 0, viewW, viewH);
      }

      ctx.fillStyle = isAmmonia ? 'rgba(216, 180, 254, 0.22)' : 'rgba(186, 230, 253, 0.22)';
      for (let s = 0; s < 28; s++) {
        const sx = ((hash2(s, 11, 303) * 2000 - cam.x * 0.45 + world.time * (6 + (s % 5) * 2)) % viewW + viewW) % viewW;
        const sy = ((hash2(s, 29, 303) * 2000 - cam.y * 0.45 + Math.sin(world.time * 0.6 + s) * 18) % viewH + viewH) % viewH;
        ctx.beginPath();
        ctx.arc(sx, sy, 0.8 + (s % 3) * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }

      const getDepthProj = (wz: number) => {
        const dz = wz - cam.z;
        const persp = clamp(1 / (1 + dz * 0.00065), 0.48, 1.42);
        const absDz = Math.abs(dz);
        const alpha = absDz < 75 ? 1 : clamp(1 - (absDz - 75) / 520, 0.14, 0.96);
        return { persp, alpha };
      };

      const halfW = (viewW * 0.5) / cam.zoom + 240;
      const halfH = (viewH * 0.5) / cam.zoom + 240;
      const isOnScreen = (wx: number, wy: number, pad = 0) =>
        Math.abs(wx - cam.x) <= halfW + pad && Math.abs(wy - cam.y) <= halfH + pad;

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

      ctx.save();
      ctx.translate(viewW * 0.5, viewH * 0.5);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-cam.x, -cam.y);

      drawPlayerAmoeba(ctx, world, isAmmonia);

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
