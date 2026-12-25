import React from 'react';
import { CellWorldState } from '../../core/celldesigner/types';
import { TelemetryStat } from '../ui';

export interface CellHudOverlaysProps {
  world: CellWorldState;
  hasBiochemOpen: boolean;
  hasEvoOpen: boolean;
}

export const CellHudOverlays: React.FC<CellHudOverlaysProps> = React.memo(
  ({ world, hasBiochemOpen, hasEvoOpen }) => {
    const p = world.player;
    const hpPct = Math.round((p.hp / Math.max(1, p.maxHp)) * 100);
    const atpPct = Math.round((p.atp / Math.max(1, p.maxAtp)) * 100);
    const lightPct = Math.round(p.localLight * 100);

    const leftOffset = hasBiochemOpen ? 'calc(var(--zk-drawer-w) + 24px)' : 'var(--zk-hud-inset)';
    const rightOffset = hasEvoOpen ? 'calc(var(--zk-drawer-w) + 24px)' : 'var(--zk-hud-inset)';

    return (
      <>
        {/* Bottom-left: vital telemetry strip */}
        <div
          className="pointer-events-none absolute bottom-3 z-20 zk-overlay-panel px-3 py-2 flex items-center gap-4"
          style={{ left: leftOffset }}
        >
          <TelemetryStat
            label="HP"
            value={`${Math.round(p.hp)}/${p.maxHp}`}
            size="sm"
            tone={hpPct < 30 ? 'danger' : 'default'}
          />
          <TelemetryStat
            label="ATP"
            value={`${Math.round(p.atp)}/${p.maxAtp}`}
            size="sm"
            tone={atpPct < 20 ? 'warn' : 'accent'}
          />
          <TelemetryStat label="Depth" value={Math.round(p.z)} unit="m" size="sm" />
          <TelemetryStat label="Light" value={lightPct} unit="%" size="sm" />
          <TelemetryStat label="Temp" value={p.localTempK} unit="K" size="sm" />
          <TelemetryStat label="Clones" value={world.clones.length} size="sm" />
        </div>

        {/* Bottom-right: compact depth gauge & controls */}
        <div
          className="pointer-events-none absolute bottom-3 z-20 zk-overlay-panel px-2.5 py-1.5 hidden md:flex items-center gap-2 text-[10px] font-mono text-ink-2"
          style={{ right: rightOffset }}
        >
          <span>WASD / Click swim · R/F depth · E dash · Scroll zoom</span>
        </div>
      </>
    );
  }
);
