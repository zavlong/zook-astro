import { useEffect, useMemo, useRef, useState } from 'react';
import { ORBITAL_TIER_INDEX, ORBITAL_TIER_LABEL } from '../sim/catalog';
import { evaluateBodyAccess } from '../sim/habitabilityRules';
import type { GameState, OrbitalTier, WorldBody } from '../sim/types';

export interface SystemOrreryCanvasProps {
  state: GameState;
  tickProgress: number;
  selectedBodyId: string;
  onSelectBody: (bodyId: string) => void;
  onOpenBodySurface: (bodyId: string) => void;
}

const TIER_RADII_NORM: Record<OrbitalTier, number> = {
  inner: 0.2,
  home: 0.36,
  belt: 0.52,
  gas_giants: 0.72,
  kuiper: 0.9,
};

const TIER_LIST: readonly OrbitalTier[] = ['inner', 'home', 'belt', 'gas_giants', 'kuiper'];

interface ScreenNode {
  body: WorldBody;
  x: number;
  y: number;
  r: number;
}

export function SystemOrreryCanvas({
  state,
  tickProgress,
  selectedBodyId,
  onSelectBody,
  onOpenBodySurface,
}: SystemOrreryCanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nodesRef = useRef<ScreenNode[]>([]);
  const [size, setSize] = useState({ w: 800, h: 560 });
  const [hoverInfo, setHoverInfo] = useState<{ body: WorldBody; x: number; y: number } | null>(null);

  const player = useMemo(() => state.factions.find((f) => f.isPlayer)!, [state.factions]);
  const factionColorMap = useMemo(
    () => Object.fromEntries(state.factions.map((f) => [f.id, f.colorHex])),
    [state.factions]
  );

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 40 && rect.height > 40) {
        setSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = size.w * 0.5;
    const cy = size.h * 0.5;
    const maxR = Math.min(size.w, size.h) * 0.46;

    // Deep space background
    const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, maxR * 1.45);
    bg.addColorStop(0, '#0f1b30');
    bg.addColorStop(0.55, '#070c17');
    bg.addColorStop(1, '#03060d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size.w, size.h);

    // Subtle concentric orbital tier bands & labels
    const planets = state.bodies.filter((b) => !b.parentId);
    const moonsByParent = new Map<string, WorldBody[]>();
    for (const b of state.bodies) {
      if (b.parentId) {
        const list = moonsByParent.get(b.parentId) ?? [];
        list.push(b);
        moonsByParent.set(b.parentId, list);
      }
    }

    ctx.save();
    for (const tier of TIER_LIST) {
      const r = TIER_RADII_NORM[tier] * maxR;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle =
        tier === 'home'
          ? 'rgba(88, 196, 255, 0.22)'
          : tier === 'belt'
            ? 'rgba(245, 184, 76, 0.2)'
            : 'rgba(148, 197, 255, 0.1)';
      ctx.setLineDash(tier === 'belt' ? [4, 6] : []);
      ctx.lineWidth = tier === 'home' ? 1.4 : 1;
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.font = '500 9px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(162, 178, 200, 0.55)';
      ctx.textAlign = 'center';
      ctx.fillText(ORBITAL_TIER_LABEL[tier].toUpperCase(), cx, cy - r - 4);
    }
    ctx.restore();

    // Central star (Sol)
    const sunGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 28);
    sunGrad.addColorStop(0, '#fff7d6');
    sunGrad.addColorStop(0.32, '#f5b84c');
    sunGrad.addColorStop(1, 'rgba(245, 184, 76, 0)');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, 28, 0, Math.PI * 2);
    ctx.fill();

    // Compute smooth interpolated screen positions for planets & moons
    const bodyPos = new Map<string, ScreenNode>();
    const tierBuckets = new Map<OrbitalTier, WorldBody[]>();
    for (const p of planets) {
      const list = tierBuckets.get(p.orbitalTier) ?? [];
      list.push(p);
      tierBuckets.set(p.orbitalTier, list);
    }

    for (const p of planets) {
      const bucket = tierBuckets.get(p.orbitalTier) ?? [p];
      const idx = bucket.indexOf(p);
      const baseTierR = TIER_RADII_NORM[p.orbitalTier] * maxR;
      // Spread multiple planets within the same tier cleanly on distinct sub-rings
      const spread = bucket.length > 1 ? ((idx / (bucket.length - 1)) - 0.5) * (maxR * 0.1) : 0;
      const orbitR = baseTierR + spread;
      const angle = p.orbitAngleRad + p.orbitSpeedRadPerMonth * tickProgress;
      const x = cx + Math.cos(angle) * orbitR;
      const y = cy + Math.sin(angle) * orbitR;
      const r = p.isGasOrIceGiant ? (p.name === 'Jupiter' ? 14 : 11) : p.isHomeworld ? 9 : p.kind === 'belt_dwarf' ? 5.5 : 7;

      // Subtle individual ring trace
      ctx.beginPath();
      ctx.arc(cx, cy, orbitR, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(148, 197, 255, 0.05)';
      ctx.lineWidth = 1;
      ctx.stroke();

      bodyPos.set(p.id, { body: p, x, y, r });

      const moons = moonsByParent.get(p.id) ?? [];
      moons.forEach((m, mIdx) => {
        const mr = r + 15 + mIdx * 10;
        const ma = m.orbitAngleRad + m.orbitSpeedRadPerMonth * tickProgress;
        bodyPos.set(m.id, {
          body: m,
          x: x + Math.cos(ma) * mr,
          y: y + Math.sin(ma) * mr,
          r: 4.5,
        });
      });
    }

    // Draw subtle shipping-tax supply links to homeworld for colonized bodies
    const homeNode = bodyPos.get(state.homeworldId);
    if (homeNode) {
      for (const node of bodyPos.values()) {
        if (node.body.isHomeworld) continue;
        const hasPlayerPresence =
          node.body.voronoiCells.some((c) => c.ownerFactionId === player.id) ||
          node.body.aerostatSlots.some((s) => s.ownerFactionId === player.id) ||
          node.body.orbitalZone.slots.some((s) => s.ownerFactionId === player.id);
        if (!hasPlayerPresence) continue;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(homeNode.x, homeNode.y);
        ctx.lineTo(node.x, node.y);
        ctx.strokeStyle = 'rgba(88, 196, 255, 0.28)';
        ctx.setLineDash([4, 5]);
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.restore();
      }
    }

    // Draw transiting fleets with smooth interpolation
    for (const fl of state.fleets) {
      if (fl.transitMonthsRemaining <= 0 || !fl.targetBodyId) continue;
      const from = bodyPos.get(fl.bodyId);
      const to = bodyPos.get(fl.targetBodyId);
      if (!from || !to) continue;
      const total = Math.max(1, fl.transitTotalMonths);
      const frac = Math.min(1, Math.max(0, (total - fl.transitMonthsRemaining + tickProgress) / total));
      const fx = from.x + (to.x - from.x) * frac;
      const fy = from.y + (to.y - from.y) * frac;
      const fCol = factionColorMap[fl.factionId] ?? '#eaf1fb';

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.strokeStyle = fCol;
      ctx.globalAlpha = 0.35;
      ctx.setLineDash([2, 3]);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = fCol;
      ctx.beginPath();
      ctx.moveTo(fx + 5, fy);
      ctx.lineTo(fx - 3, fy - 3);
      ctx.lineTo(fx - 3, fy + 3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Render planets, moons, rings, orbital share arcs, and labels
    const allNodes = Array.from(bodyPos.values());
    nodesRef.current = allNodes;

    for (const node of allNodes) {
      const { body, x, y, r } = node;
      const isSelected = body.id === selectedBodyId;
      const access = evaluateBodyAccess(
        body,
        state.homeworldTempK,
        state.homeworldPressureBar,
        player.unlockedTechs
      );

      // Moon tether ring
      if (body.parentId) {
        const parent = bodyPos.get(body.parentId);
        if (parent) {
          const dist = Math.hypot(x - parent.x, y - parent.y);
          ctx.beginPath();
          ctx.arc(parent.x, parent.y, dist, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(148, 197, 255, 0.12)';
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }
      }

      // Planetary rings
      if (body.hasRings) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(-0.35);
        ctx.beginPath();
        ctx.ellipse(0, 0, r * 1.9, r * 0.55, 0, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(230, 204, 140, 0.55)';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.restore();
      }

      // Orbital control share segmented arc (multi-faction partition!)
      const shareEntries = Object.entries(body.orbitalZone.controlShares).filter(([, s]) => s > 0.01);
      if (shareEntries.length > 0) {
        let startA = -Math.PI / 2;
        const arcR = r + (body.parentId ? 3.5 : 5);
        for (const [fId, share] of shareEntries) {
          const endA = startA + share * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(x, y, arcR, startA, endA);
          ctx.strokeStyle = factionColorMap[fId] ?? '#eaf1fb';
          ctx.lineWidth = 2.2;
          ctx.stroke();
          startA = endA;
        }
      }

      // Body disc
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = body.colorHex;
      ctx.fill();

      // Selection reticle
      if (isSelected) {
        ctx.beginPath();
        ctx.arc(x, y, r + 9, 0, Math.PI * 2);
        ctx.strokeStyle = '#f5b84c';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Stationed fleet pip count
      const fleetCount = state.fleets.filter(
        (f) => f.bodyId === body.id && f.transitMonthsRemaining === 0
      ).length;
      if (fleetCount > 0) {
        ctx.fillStyle = '#58c4ff';
        ctx.beginPath();
        ctx.arc(x + r + 2, y - r - 2, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Label
      ctx.font = `${isSelected ? '600' : '500'} ${body.parentId ? '9.5px' : '10.5px'} "Space Grotesk", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = isSelected
        ? '#f5b84c'
        : access.canGround || access.canAerostat
          ? '#eaf1fb'
          : 'rgba(162, 178, 200, 0.72)';
      ctx.fillText(body.name, x, y + r + (body.parentId ? 10 : 14));
    }

    // Legend strip in bottom-left
    ctx.font = '500 9.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(162, 178, 200, 0.7)';
    ctx.fillText(
      `SYSTEM: ${state.systemName.toUpperCase()}  ·  CLICK SELECT · DOUBLE-CLICK SURFACE / ORBIT`,
      14,
      size.h - 14
    );
  }, [state, tickProgress, selectedBodyId, size, player.unlockedTechs, factionColorMap]);

  const hitTest = (clientX: number, clientY: number): ScreenNode | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    let best: ScreenNode | null = null;
    let bestDist = Infinity;
    for (const node of nodesRef.current) {
      const hitR = Math.max(13, node.r + 7);
      const d = Math.hypot(mx - node.x, my - node.y);
      if (d <= hitR && d < bestDist) {
        best = node;
        bestDist = d;
      }
    }
    return best;
  };

  return (
    <div ref={wrapRef} className="relative w-full h-full overflow-hidden select-none">
      <canvas
        ref={canvasRef}
        className="w-full h-full block cursor-pointer"
        onClick={(e) => {
          const hit = hitTest(e.clientX, e.clientY);
          if (hit) onSelectBody(hit.body.id);
        }}
        onDoubleClick={(e) => {
          const hit = hitTest(e.clientX, e.clientY);
          if (hit) {
            onSelectBody(hit.body.id);
            onOpenBodySurface(hit.body.id);
          }
        }}
        onMouseMove={(e) => {
          const hit = hitTest(e.clientX, e.clientY);
          if (hit) {
            const rect = canvasRef.current!.getBoundingClientRect();
            setHoverInfo({ body: hit.body, x: e.clientX - rect.left, y: e.clientY - rect.top });
          } else {
            setHoverInfo(null);
          }
        }}
        onMouseLeave={() => setHoverInfo(null)}
      />

      {hoverInfo && (
        <div
          className="pointer-events-none absolute z-10 zk-glass px-2.5 py-1.5 text-[11px] max-w-[210px]"
          style={{
            left: Math.min(size.w - 220, Math.max(10, hoverInfo.x + 14)),
            top: Math.max(10, hoverInfo.y - 12),
          }}
        >
          <div className="font-display font-semibold text-ink">{hoverInfo.body.name}</div>
          <div className="font-mono text-[9.5px] text-ink-3">
            {ORBITAL_TIER_LABEL[hoverInfo.body.orbitalTier]} · Tier {ORBITAL_TIER_INDEX[hoverInfo.body.orbitalTier]}
          </div>
          <div className="zk-num text-[10px] text-ink-2 mt-0.5">
            {hoverInfo.body.surfaceTempK} K · {hoverInfo.body.pressureBar.toFixed(hoverInfo.body.pressureBar < 1 ? 3 : 1)} bar · {hoverInfo.body.gravityG.toFixed(2)} g
          </div>
        </div>
      )}
    </div>
  );
}
