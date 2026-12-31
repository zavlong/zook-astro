/**
 * Zook Astro: Early Space Age — Floating Bottom Orbital / Aerostat Pill Strip
 *
 * Centered along the bottom edge with a thin multi-faction control-share bar
 * directly above it. Every occupied slot auto-stamps a crisp SVG role icon.
 */

import { Cloud, Lock } from 'lucide-react';
import { cx } from '../../core/utils/cx';
import { AEROSTAT_MODULES, ORBITAL_MODULES } from '../sim/catalog';
import { evaluateBodyAccess } from '../sim/habitabilityRules';
import type { GameState, WorldBody } from '../sim/types';
import { StationRoleIcon } from './ResourceIcons';

export interface BottomOrbitalStripProps {
  state: GameState;
  body: WorldBody;
  selectedOrbitalSlot: number | null;
  selectedAerostatSlot: number | null;
  onSelectOrbitalSlot: (slotIndex: number) => void;
  onSelectAerostatSlot: (slotIndex: number) => void;
}

export function BottomOrbitalStrip({
  state,
  body,
  selectedOrbitalSlot,
  selectedAerostatSlot,
  onSelectOrbitalSlot,
  onSelectAerostatSlot,
}: BottomOrbitalStripProps) {
  const player = state.factions.find((f) => f.isPlayer)!;
  const factionById = Object.fromEntries(state.factions.map((f) => [f.id, f]));
  const access = evaluateBodyAccess(
    body,
    state.homeworldTempK,
    state.homeworldPressureBar,
    player.unlockedTechs
  );
  const shareEntries = Object.entries(body.orbitalZone.controlShares)
    .filter(([, s]) => s > 0.005)
    .sort((a, b) => b[1] - a[1]);

  return (
    <div
      aria-label={`${body.name} orbital and aerostat slots`}
      className="pointer-events-auto fixed bottom-3 left-3 z-20 flex flex-col items-start gap-1 max-w-[calc(100vw-400px)] 2xl:left-1/2 2xl:-translate-x-1/2 2xl:items-center 2xl:max-w-[calc(100vw-760px)]"
    >
      {/* Thin control-share bar directly above the pill strip */}
      <div
        className="w-full min-w-[200px] h-1.5 rounded-full bg-[#060b16]/85 border border-rim/80 overflow-hidden flex"
        title={
          shareEntries.length > 0
            ? shareEntries
                .map(([fid, s]) => `${factionById[fid]?.name ?? fid}: ${Math.round(s * 100)}%`)
                .join(' · ')
            : `${body.name} Orbit: Uncontested`
        }
      >
        {shareEntries.map(([fid, s]) => {
          const f = factionById[fid];
          return (
            <div
              key={fid}
              style={{
                width: `${s * 100}%`,
                background: f?.secondaryColorHex
                  ? `linear-gradient(90deg, ${f.colorHex}, ${f.secondaryColorHex})`
                  : f?.colorHex ?? '#58c4ff',
              }}
              className="h-full transition-[width] duration-300"
            />
          );
        })}
      </div>

      {/* Sleek translucent pill strip */}
      <div className="zk-glass flex items-center gap-1 px-1.5 py-1 rounded-full border border-rim/90 bg-[rgb(6_10_18/0.8)] backdrop-blur-md shadow-zk-2 overflow-x-auto max-w-full">
        {body.orbitalZone.slots.map((slot) => {
          const owner = slot.ownerFactionId ? factionById[slot.ownerFactionId] : null;
          const isSel = selectedOrbitalSlot === slot.slotIndex;
          const modLabel = slot.module
            ? slot.designName || ORBITAL_MODULES[slot.module].label
            : slot.construction
              ? `${slot.designName || ORBITAL_MODULES[slot.construction.item].label} (${slot.construction.monthsRemaining}m)`
              : 'Empty';
          const role = slot.roleIcon ?? slot.module ?? slot.construction?.item ?? null;

          return (
            <button
              key={`orb-${slot.slotIndex}`}
              type="button"
              title={`ORB ${slot.slotIndex + 1} · ${owner ? `${owner.shortName} · ` : ''}${modLabel}`}
              onClick={() => onSelectOrbitalSlot(slot.slotIndex)}
              aria-pressed={isSel}
              style={
                owner && !isSel
                  ? { borderColor: `${owner.colorHex}80` }
                  : undefined
              }
              className={cx(
                'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border text-[10px] font-mono whitespace-nowrap cursor-pointer transition-colors',
                isSel
                  ? 'bg-accent/22 text-accent border-accent/70 shadow-[0_0_10px_rgba(245,184,76,0.28)]'
                  : owner
                    ? 'bg-fill-2/85 text-ink hover:bg-fill-3'
                    : 'bg-fill-1/60 text-ink-3 border-line/70 hover:text-ink hover:border-rim'
              )}
            >
              <span
                className="flex items-center"
                style={{ color: isSel ? '#f5b84c' : owner?.colorHex ?? '#64748b' }}
              >
                <StationRoleIcon role={role} size={12} />
              </span>
              <span>ORB {slot.slotIndex + 1}</span>
              {slot.construction && (
                <span className="text-[9px] text-accent">{slot.construction.monthsRemaining}m</span>
              )}
            </button>
          );
        })}

        {body.hasAerostatSweetSpot && body.aerostatSlots.length > 0 && (
          <>
            <div className="w-px h-4 bg-line mx-0.5 shrink-0" aria-hidden />
            {body.aerostatSlots.map((slot) => {
              const owner = slot.ownerFactionId ? factionById[slot.ownerFactionId] : null;
              const isSel = selectedAerostatSlot === slot.slotIndex;
              const modLabel = slot.module
                ? slot.designName || AEROSTAT_MODULES[slot.module].label
                : slot.construction
                  ? `${slot.designName || AEROSTAT_MODULES[slot.construction.item].label} (${slot.construction.monthsRemaining}m)`
                  : access.canAerostat
                    ? 'Empty ~1 bar'
                    : 'Locked';
              const role = slot.roleIcon ?? slot.module ?? slot.construction?.item ?? null;

              return (
                <button
                  key={`aero-${slot.slotIndex}`}
                  type="button"
                  title={`AERO ${slot.slotIndex + 1} · ${owner ? `${owner.shortName} · ` : ''}${modLabel}`}
                  onClick={() => onSelectAerostatSlot(slot.slotIndex)}
                  aria-pressed={isSel}
                  className={cx(
                    'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border text-[10px] font-mono whitespace-nowrap cursor-pointer transition-colors',
                    isSel
                      ? 'bg-signal/22 text-signal border-signal/70'
                      : owner
                        ? 'bg-fill-2/85 text-ink border-signal/45 hover:bg-fill-3'
                        : 'bg-fill-1/50 text-ink-3 border-line/60 hover:text-ink'
                  )}
                >
                  {!access.canAerostat && !owner ? (
                    <Lock className="size-3 text-ink-3" />
                  ) : (
                    <span style={{ color: owner?.colorHex ?? '#58c4ff' }}>
                      {role ? <StationRoleIcon role={role} size={12} /> : <Cloud className="size-3" />}
                    </span>
                  )}
                  <span>AERO {slot.slotIndex + 1}</span>
                </button>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}
