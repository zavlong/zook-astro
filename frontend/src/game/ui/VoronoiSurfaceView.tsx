import { Cloud, Lock, Orbit } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { cx } from '../../core/utils/cx';
import { AEROSTAT_MODULES, DISTRICTS, ORBITAL_MODULES, RESOURCE_META } from '../sim/catalog';
import { evaluateBodyAccess } from '../sim/habitabilityRules';
import type { GameState, WorldBody } from '../sim/types';

export interface VoronoiSurfaceViewProps {
  state: GameState;
  body: WorldBody;
  selectedCellId: string | null;
  selectedAerostatSlot: number | null;
  selectedOrbitalSlot: number | null;
  onSelectCell: (cellId: string) => void;
  onSelectAerostatSlot: (slotIndex: number) => void;
  onSelectOrbitalSlot: (slotIndex: number) => void;
}

function biomeFill(biome: string, isHomeworld: boolean): string {
  const b = biome.toLowerCase();
  if (isHomeworld) {
    if (b.includes('tundra')) return '#263847';
    if (b.includes('fertile')) return '#1f4038';
    if (b.includes('coastal')) return '#1d3948';
    if (b.includes('highland')) return '#2e3c36';
    return '#3e382b';
  }
  if (b.includes('volcanic')) return '#4a201b';
  if (b.includes('cryo') || b.includes('glacial')) return '#1e3447';
  if (b.includes('rust')) return '#4b2a1f';
  if (b.includes('dusty')) return '#3f2e26';
  return '#262d38';
}

export function VoronoiSurfaceView({
  state,
  body,
  selectedCellId,
  selectedAerostatSlot,
  selectedOrbitalSlot,
  onSelectCell,
  onSelectAerostatSlot,
  onSelectOrbitalSlot,
}: VoronoiSurfaceViewProps) {
  const player = state.factions.find((f) => f.isPlayer)!;
  const factionById = Object.fromEntries(state.factions.map((f) => [f.id, f]));
  const access = evaluateBodyAccess(
    body,
    state.homeworldTempK,
    state.homeworldPressureBar,
    player.unlockedTechs
  );

  const pendingByCell = new Map<string, string>();
  for (const order of state.pendingOrders) {
    if (order.kind === 'build_district' && order.bodyId === body.id) {
      pendingByCell.set(order.cellId, DISTRICTS[order.district].shortLabel);
    }
  }

  return (
    <div className="w-full h-full flex flex-col gap-3 p-4 overflow-y-auto">
      {/* Header strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-display text-[17px] font-semibold text-ink">{body.name}</h2>
            <Badge tone={access.canGround ? 'ok' : access.canAerostat ? 'accent' : 'warn'} variant="soft">
              {access.unlockActLabel}
            </Badge>
            <span className="zk-num text-[11px] text-ink-3">
              {body.surfaceTempK} K · {body.pressureBar.toFixed(body.pressureBar < 1 ? 3 : 1)} bar · {body.gravityG.toFixed(2)} g
            </span>
          </div>
          <p className="text-[11.5px] text-ink-2">{body.planetClass} — {body.atmosphereType}</p>
        </div>
        <div className="flex items-center gap-1.5">
          {state.factions.map((f) => (
            <span key={f.id} className="inline-flex items-center gap-1 text-[10px] font-mono text-ink-2 px-1.5 py-0.5 rounded-xs bg-fill-1 border border-line">
              <span className="size-2 rounded-full" style={{ backgroundColor: f.colorHex }} />
              {f.shortName}
            </span>
          ))}
        </div>
      </div>

      {/* Grounded Voronoi Map OR Locked Surface / Aerostat Deck */}
      {!body.isGasOrIceGiant && body.voronoiCells.length > 0 ? (
        <div className="relative flex-1 min-h-[300px] rounded-md border border-rim bg-[#050912] overflow-hidden">
          <svg
            viewBox="0 0 1000 620"
            className="w-full h-full block"
            role="img"
            aria-label={`${body.name} Voronoi surface colony grid`}
          >
            {body.voronoiCells.map((cell) => {
              const pts = cell.polygon.map(([px, py]) => `${(px * 1000).toFixed(1)},${(py * 620).toFixed(1)}`).join(' ');
              const cx = cell.x * 1000;
              const cy = cell.y * 620;
              const owner = cell.ownerFactionId ? factionById[cell.ownerFactionId] : null;
              const isSelected = cell.id === selectedCellId;
              const pendingLabel = pendingByCell.get(cell.id);
              const bonusMeta = cell.bonusResource ? RESOURCE_META[cell.bonusResource] : null;

              return (
                <g
                  key={cell.id}
                  onClick={() => onSelectCell(cell.id)}
                  className="cursor-pointer group"
                >
                  <polygon
                    points={pts}
                    fill={biomeFill(cell.biome, body.isHomeworld)}
                    stroke={isSelected ? '#f5b84c' : owner ? owner.colorHex : 'rgba(148,197,255,0.28)'}
                    strokeWidth={isSelected ? 4 : owner ? 2.6 : 1.2}
                    strokeLinejoin="round"
                  />
                  {owner && (
                    <polygon
                      points={pts}
                      fill={owner.colorHex}
                      fillOpacity={0.12}
                      pointerEvents="none"
                    />
                  )}
                  {/* City / Tile Label */}
                  <text
                    x={cx}
                    y={cy - 10}
                    textAnchor="middle"
                    fill="#eaf1fb"
                    fontSize="14"
                    fontWeight="600"
                    fontFamily="Space Grotesk, sans-serif"
                    pointerEvents="none"
                  >
                    {cell.name}
                  </text>
                  {/* District or Construction or Pending Order badge */}
                  {cell.district ? (
                    <g pointerEvents="none">
                      <rect
                        x={cx - 32}
                        y={cy - 2}
                        width={64}
                        height={20}
                        rx={4}
                        fill="rgba(7,11,20,0.88)"
                        stroke={owner?.colorHex ?? '#58c4ff'}
                        strokeWidth="1.2"
                      />
                      <text
                        x={cx}
                        y={cy + 12}
                        textAnchor="middle"
                        fill={owner?.colorHex ?? '#eaf1fb'}
                        fontSize="10.5"
                        fontWeight="600"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {DISTRICTS[cell.district].shortLabel}
                      </text>
                    </g>
                  ) : cell.construction ? (
                    <g pointerEvents="none">
                      <rect
                        x={cx - 38}
                        y={cy - 2}
                        width={76}
                        height={20}
                        rx={4}
                        fill="rgba(245,184,76,0.18)"
                        stroke="#f5b84c"
                        strokeDasharray="3 2"
                      />
                      <text
                        x={cx}
                        y={cy + 12}
                        textAnchor="middle"
                        fill="#f5b84c"
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {DISTRICTS[cell.construction.item].shortLabel} {cell.construction.monthsRemaining}m
                      </text>
                    </g>
                  ) : pendingLabel ? (
                    <g pointerEvents="none">
                      <rect
                        x={cx - 34}
                        y={cy - 2}
                        width={68}
                        height={20}
                        rx={4}
                        fill="rgba(88,196,255,0.2)"
                        stroke="#58c4ff"
                        strokeDasharray="3 2"
                      />
                      <text
                        x={cx}
                        y={cy + 12}
                        textAnchor="middle"
                        fill="#58c4ff"
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        Q: {pendingLabel}
                      </text>
                    </g>
                  ) : (
                    <text
                      x={cx}
                      y={cy + 10}
                      textAnchor="middle"
                      fill="rgba(162,178,200,0.65)"
                      fontSize="10"
                      fontFamily="JetBrains Mono, monospace"
                      pointerEvents="none"
                    >
                      EMPTY TILE
                    </text>
                  )}

                  {/* Bonus deposit marker */}
                  {bonusMeta && (
                    <g pointerEvents="none">
                      <circle cx={cx - 26} cy={cy + 29} r={4} fill={bonusMeta.colorHex} />
                      <text
                        x={cx - 18}
                        y={cy + 33}
                        fill={bonusMeta.colorHex}
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        +{Math.round((cell.bonusMultiplier - 1) * 100)}% {bonusMeta.shortLabel}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </svg>

          {!access.canGround && (
            <div className="absolute inset-x-3 top-3 zk-glass px-3 py-2 flex items-center gap-2 border-warn/40 bg-[#070b14]/88">
              <Lock className="size-4 text-warn shrink-0" />
              <div className="text-[11.5px] text-ink">
                <span className="font-semibold text-warn">
                  {access.groundIsPermanentPreFtlLock ? 'Pre-FTL Surface Lock: ' : 'Tech-Gated Surface: '}
                </span>
                <span className="text-ink-2">{access.groundLockReason}</span>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-md border border-rim bg-[#050912] p-5 flex items-center gap-3">
          <Lock className="size-5 text-warn shrink-0" />
          <div>
            <div className="font-display text-[13.5px] font-semibold text-ink">
              Solid Surface Permanently Locked Pre-FTL
            </div>
            <p className="text-[12px] text-ink-2 mt-0.5">{access.groundLockReason}</p>
          </div>
        </div>
      )}

      {/* Aerostat Cloud-Deck Slots (1-3 strictly) */}
      {body.hasAerostatSweetSpot && (
        <section className="rounded-md border border-rim bg-fill-1 p-3">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-1.5 font-display text-[12px] uppercase tracking-[0.06em] text-ink">
              <Cloud className="size-3.5 text-signal" />
              <span>Aerostat ~1-Bar Cloud Deck ({body.aerostatSlotCap} slots max)</span>
            </div>
            <Badge tone={access.canAerostat ? 'ok' : 'warn'}>
              {access.canAerostat ? 'Unlocked' : 'Requires Act II Tech'}
            </Badge>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {body.aerostatSlots.map((slot) => {
              const owner = slot.ownerFactionId ? factionById[slot.ownerFactionId] : null;
              const selected = selectedAerostatSlot === slot.slotIndex;
              return (
                <button
                  key={slot.slotIndex}
                  type="button"
                  onClick={() => onSelectAerostatSlot(slot.slotIndex)}
                  className={cx(
                    'text-left p-2.5 rounded-sm border cursor-pointer transition-colors',
                    selected
                      ? 'bg-accent/12 border-accent'
                      : 'bg-surface-1 border-line hover:border-line-strong'
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px] text-ink-3">DECK #{slot.slotIndex + 1}</span>
                    {owner && (
                      <span className="font-mono text-[9.5px]" style={{ color: owner.colorHex }}>
                        {owner.shortName}
                      </span>
                    )}
                  </div>
                  <div className="text-[12px] font-medium text-ink mt-1">
                    {slot.module
                      ? AEROSTAT_MODULES[slot.module].label
                      : slot.construction
                        ? `${AEROSTAT_MODULES[slot.construction.item].shortLabel} (${slot.construction.monthsRemaining}m)`
                        : 'Empty Cloud Slot'}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Orbital Zone Slots */}
      <section className="rounded-md border border-rim bg-fill-1 p-3">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5 font-display text-[12px] uppercase tracking-[0.06em] text-ink">
            <Orbit className="size-3.5 text-accent" />
            <span>Orbital Zone ({body.orbitalSlotCap} slots)</span>
          </div>
          <span className="font-mono text-[10px] text-ink-3">Always Open · Shared Output Splits</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {body.orbitalZone.slots.map((slot) => {
            const owner = slot.ownerFactionId ? factionById[slot.ownerFactionId] : null;
            const selected = selectedOrbitalSlot === slot.slotIndex;
            return (
              <button
                key={slot.slotIndex}
                type="button"
                onClick={() => onSelectOrbitalSlot(slot.slotIndex)}
                className={cx(
                  'text-left p-2 rounded-sm border cursor-pointer transition-colors',
                  selected
                    ? 'bg-signal/12 border-signal'
                    : 'bg-surface-1 border-line hover:border-line-strong'
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[9.5px] text-ink-3">ORB #{slot.slotIndex + 1}</span>
                  {owner && (
                    <span className="font-mono text-[9px]" style={{ color: owner.colorHex }}>
                      {owner.shortName}
                    </span>
                  )}
                </div>
                <div className="text-[11.5px] font-medium text-ink mt-1 truncate">
                  {slot.module
                    ? ORBITAL_MODULES[slot.module].shortLabel
                    : slot.construction
                      ? `${ORBITAL_MODULES[slot.construction.item].shortLabel} (${slot.construction.monthsRemaining}m)`
                      : 'Empty Orbit'}
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
