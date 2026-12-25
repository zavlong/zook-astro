import React, { useRef, useState } from 'react';
import {
  ArrowUpCircle,
  FlipHorizontal2,
  Lock,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { getOrganelleLevel } from '../../core/celldesigner/biochemistry';
import {
  getOrganelleUpgradeCost,
  ORGANELLE_CATALOG,
  ORGANELLE_LIST,
} from '../../core/celldesigner/organelles';
import {
  OrganelleId,
  OrganelleInstance,
  SolventType,
} from '../../core/celldesigner/types';
import { clamp } from '../../core/math/mathUtils';
import { Badge, Button } from '../ui';

interface OrganelleEvolutionPanelProps {
  solvent: SolventType;
  pigmentHex: string;
  evoPoints: number;
  biomass: number;
  nextMitosisBiomass: number;
  generation: number;
  organelles: OrganelleInstance[];
  hasPendingEvolution?: boolean;
  onPlaceOrganelle: (id: OrganelleId, angle: number, distRatio: number, bilateral: boolean) => void;
  onMoveOrganelle: (index: number, angle: number, distRatio: number) => void;
  onUpgradeOrganelleAt: (index: number) => void;
  onRemoveOrganelleAt: (index: number) => void;
  onTriggerMitosis: () => void;
}

const BLUEPRINT_SIZE = 220;
const CENTER = BLUEPRINT_SIZE / 2;
const CELL_RADIUS = 84;

export const OrganelleEvolutionPanel: React.FC<OrganelleEvolutionPanelProps> = React.memo(
  ({
    solvent,
    pigmentHex,
    evoPoints,
    biomass,
    nextMitosisBiomass,
    generation,
    organelles,
    hasPendingEvolution,
    onPlaceOrganelle,
    onMoveOrganelle,
    onUpgradeOrganelleAt,
    onRemoveOrganelleAt,
    onTriggerMitosis,
  }) => {
    const svgRef = useRef<SVGSVGElement | null>(null);
    const [bilateral, setBilateral] = useState(false);
    const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
    const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
    const [activeBrushId, setActiveBrushId] = useState<OrganelleId | null>(null);

    const isAmmonia = solvent === 'ammonia';
    const hasNucleus = getOrganelleLevel(organelles, 'nucleus') > 0;
    const canMitosis = biomass >= nextMitosisBiomass;
    const bioPct = Math.min(100, Math.round((biomass / Math.max(1, nextMitosisBiomass)) * 100));

    const clientToPolar = (clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return { angle: 0, distRatio: 0.4 };
      const rect = svg.getBoundingClientRect();
      const x = ((clientX - rect.left) / rect.width) * BLUEPRINT_SIZE - CENTER;
      const y = ((clientY - rect.top) / rect.height) * BLUEPRINT_SIZE - CENTER;
      return {
        angle: Math.atan2(y, x),
        distRatio: clamp(Math.hypot(x, y) / CELL_RADIUS, 0.05, 0.88),
      };
    };

    const handleDropOnCell = (e: React.DragEvent<SVGSVGElement>) => {
      e.preventDefault();
      try {
        const id = e.dataTransfer.getData('text/organelle-id') as OrganelleId;
        if (!id || !ORGANELLE_CATALOG[id]) return;
        const { angle, distRatio } = clientToPolar(e.clientX, e.clientY);
        onPlaceOrganelle(id, angle, distRatio, bilateral);
      } catch {
        // Ignore invalid drag payload
      }
    };

    const selectedOrg = selectedIdx !== null ? organelles[selectedIdx] : undefined;
    const selectedDef = selectedOrg ? ORGANELLE_CATALOG[selectedOrg.id] : undefined;
    const selectedUpgradeCost = selectedOrg
      ? getOrganelleUpgradeCost(selectedOrg.id, selectedOrg.level)
      : 0;

    return (
      <div className="flex flex-col gap-3.5 select-none text-ink">
        {/* Symmetry & EP Header */}
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="xs"
            icon={<FlipHorizontal2 />}
            aria-pressed={bilateral}
            onClick={() => setBilateral((b) => !b)}
            title="Toggle 2× bilateral symmetry when placing organelles"
          >
            {bilateral ? '2× Sym' : '1× Sym'}
          </Button>
          <Badge tone="accent" variant="soft">
            {evoPoints} EP
          </Badge>
        </div>

        {/* Mitosis / Cell Division */}
        <section className="flex flex-col gap-2 pt-3 border-t border-line">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="flex items-center gap-1.5 text-ink-2">
              <span className="zk-num">Gen {generation}</span>
              {hasPendingEvolution && <Badge tone="warn">Staged</Badge>}
            </span>
            <span className="zk-num text-ok">
              {Math.floor(biomass)} / {nextMitosisBiomass} Bio
            </span>
          </div>
          <div className="h-1.5 w-full bg-surface-3 rounded-full overflow-hidden">
            <div className="h-full bg-accent transition-all duration-200" style={{ width: `${bioPct}%` }} />
          </div>
          <Button
            variant={canMitosis ? 'accent' : 'secondary'}
            size="sm"
            icon={<Sparkles />}
            disabled={!canMitosis}
            onClick={onTriggerMitosis}
            className="w-full"
          >
            {canMitosis ? 'Divide & Spawn Clone' : 'Forage Biomass to Divide'}
          </Button>
        </section>

        {/* Interactive Visual Cell Blueprint */}
        <section className="flex flex-col items-center gap-1.5 pt-3 border-t border-line">
          <div className="w-full flex items-center justify-between text-[11px] font-mono text-ink-3">
            <span>
              {activeBrushId
                ? `Click cell to place ${ORGANELLE_CATALOG[activeBrushId].name}`
                : 'Drag organelles or drop parts'}
            </span>
            {activeBrushId && (
              <button
                type="button"
                onClick={() => setActiveBrushId(null)}
                className="text-accent hover:underline cursor-pointer"
              >
                Done
              </button>
            )}
          </div>

          <svg
            ref={svgRef}
            viewBox={`0 0 ${BLUEPRINT_SIZE} ${BLUEPRINT_SIZE}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDropOnCell}
            onClick={(e) => {
              if (!activeBrushId) return;
              const { angle, distRatio } = clientToPolar(e.clientX, e.clientY);
              onPlaceOrganelle(activeBrushId, angle, distRatio, bilateral);
            }}
            onPointerMove={(e) => {
              if (draggingIdx === null) return;
              const { angle, distRatio } = clientToPolar(e.clientX, e.clientY);
              onMoveOrganelle(draggingIdx, angle, distRatio);
            }}
            onPointerUp={() => setDraggingIdx(null)}
            onPointerLeave={() => setDraggingIdx(null)}
            className="w-52 h-52 bg-surface-2 rounded-md border border-line touch-none cursor-crosshair"
          >
            <line
              x1={CENTER - CELL_RADIUS - 12}
              y1={CENTER}
              x2={CENTER + CELL_RADIUS + 14}
              y2={CENTER}
              stroke="rgba(141, 183, 220, 0.25)"
              strokeDasharray="3 3"
            />
            <polygon
              points={`${CENTER + CELL_RADIUS + 14},${CENTER} ${CENTER + CELL_RADIUS + 6},${CENTER - 4} ${CENTER + CELL_RADIUS + 6},${CENTER + 4}`}
              fill="#e3a849"
              opacity="0.8"
            />
            <circle cx={CENTER} cy={CENTER} r={CELL_RADIUS} fill={`${pigmentHex}22`} stroke={pigmentHex} strokeWidth="2.5" />
            <circle cx={CENTER} cy={CENTER} r={CELL_RADIUS * 0.55} fill="none" stroke="rgba(163, 166, 173, 0.16)" strokeDasharray="2 3" />

            {organelles.map((org, idx) => {
              const def = ORGANELLE_CATALOG[org.id];
              const color = isAmmonia ? def.ammoniaColor : def.color;
              const ox = CENTER + Math.cos(org.angle) * CELL_RADIUS * org.distRatio;
              const oy = CENTER + Math.sin(org.angle) * CELL_RADIUS * org.distRatio;
              const isSelected = selectedIdx === idx;
              const r = org.id === 'nucleus' ? 14 : 9 + org.level * 1.5;

              return (
                <g
                  key={`${org.id}-${idx}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setSelectedIdx(idx);
                    setDraggingIdx(idx);
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedIdx(idx);
                  }}
                  className="cursor-grab active:cursor-grabbing"
                >
                  {isSelected && (
                    <circle cx={ox} cy={oy} r={r + 4} fill="none" stroke="#ecedee" strokeWidth="1.5" strokeDasharray="2 2" />
                  )}
                  {org.id === 'flagellum' && (
                    <path
                      d={`M ${ox} ${oy} Q ${ox + Math.cos(org.angle) * 14} ${oy + Math.sin(org.angle) * 14 + 6} ${ox + Math.cos(org.angle) * 24} ${oy + Math.sin(org.angle) * 24}`}
                      fill="none"
                      stroke={color}
                      strokeWidth="2"
                    />
                  )}
                  <circle cx={ox} cy={oy} r={r} fill={`${color}cc`} stroke="#ecedee" strokeWidth="1" />
                  <text
                    x={ox}
                    y={oy + 3}
                    textAnchor="middle"
                    fill="#08090b"
                    fontSize="8"
                    fontFamily="monospace"
                    fontWeight="bold"
                    pointerEvents="none"
                  >
                    {org.level}
                  </text>
                </g>
              );
            })}
          </svg>
        </section>

        {/* Selected Organelle Inspector */}
        {selectedOrg && selectedDef && selectedIdx !== null && (
          <section className="pt-3 border-t border-line flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-medium text-ink truncate">
                {isAmmonia ? selectedDef.ammoniaName : selectedDef.name}
              </div>
              <div className="text-[11px] font-mono text-ink-3">
                Lv {selectedOrg.level}/{selectedDef.maxLevel} · {selectedDef.effectSummary}
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {selectedOrg.level < selectedDef.maxLevel && (
                <Button
                  variant="accent"
                  size="xs"
                  icon={<ArrowUpCircle />}
                  disabled={evoPoints < selectedUpgradeCost}
                  onClick={() => onUpgradeOrganelleAt(selectedIdx)}
                >
                  {selectedUpgradeCost} EP
                </Button>
              )}
              <Button
                variant="danger"
                size="xs"
                iconOnly
                icon={<Trash2 />}
                onClick={() => {
                  onRemoveOrganelleAt(selectedIdx);
                  setSelectedIdx(null);
                }}
                aria-label="Remove organelle and refund EP"
              />
            </div>
          </section>
        )}

        {/* Organelle Parts Palette */}
        <section className="flex flex-col gap-2 pt-3 border-t border-line">
          <h3 className="zk-label">Organelle Parts Palette</h3>
          <div className="grid grid-cols-2 gap-1.5">
            {ORGANELLE_LIST.map((def) => {
              const cost = def.baseEpCost * (bilateral ? 2 : 1);
              const locked = Boolean(def.requiresNucleus && !hasNucleus);
              const canAfford = !locked && evoPoints >= cost;
              const color = isAmmonia ? def.ammoniaColor : def.color;
              const name = isAmmonia ? def.ammoniaName : def.name;
              const isArmed = activeBrushId === def.id;

              return (
                <div
                  key={def.id}
                  draggable={canAfford}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/organelle-id', def.id);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  onClick={() => {
                    if (canAfford) setActiveBrushId(isArmed ? null : def.id);
                  }}
                  className={`p-2 rounded-sm border text-left transition ${
                    isArmed
                      ? 'bg-accent-soft border-accent cursor-pointer'
                      : canAfford
                      ? 'bg-surface-2 hover:bg-surface-3 border-line cursor-grab active:cursor-grabbing'
                      : 'bg-surface-2/40 border-line opacity-55 cursor-not-allowed'
                  }`}
                  title={`${def.description} (${def.effectSummary})`}
                >
                  <div className="flex items-center justify-between gap-1 mb-0.5">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: color }} />
                    <span className="zk-num text-[10px] text-accent flex items-center gap-0.5">
                      {locked ? (
                        <>
                          <Lock className="size-2.5" /> Nuc
                        </>
                      ) : (
                        `${cost} EP`
                      )}
                    </span>
                  </div>
                  <div className="text-[11px] font-medium text-ink truncate">{name}</div>
                  <div className="text-[10px] font-mono text-ink-3">{def.category}</div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    );
  }
);
