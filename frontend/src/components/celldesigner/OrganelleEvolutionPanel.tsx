import React, { useRef, useState } from 'react';
import {
  ArrowUpCircle,
  Dna,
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
      const angle = Math.atan2(y, x);
      const distRatio = clamp(Math.hypot(x, y) / CELL_RADIUS, 0.05, 0.88);
      return { angle, distRatio };
    };

    const handleDropOnCell = (e: React.DragEvent<SVGSVGElement>) => {
      e.preventDefault();
      try {
        const id = e.dataTransfer.getData('text/organelle-id') as OrganelleId;
        if (!id || !ORGANELLE_CATALOG[id]) return;
        const { angle, distRatio } = clientToPolar(e.clientX, e.clientY);
        onPlaceOrganelle(id, angle, distRatio, bilateral);
      } catch {}
    };

    const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
      if (!activeBrushId) return;
      const { angle, distRatio } = clientToPolar(e.clientX, e.clientY);
      onPlaceOrganelle(activeBrushId, angle, distRatio, bilateral);
    };

    const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
      if (draggingIdx === null) return;
      const { angle, distRatio } = clientToPolar(e.clientX, e.clientY);
      onMoveOrganelle(draggingIdx, angle, distRatio);
    };

    const selectedOrg = selectedIdx !== null ? organelles[selectedIdx] : undefined;
    const selectedDef = selectedOrg ? ORGANELLE_CATALOG[selectedOrg.id] : undefined;
    const selectedUpgradeCost = selectedOrg
      ? getOrganelleUpgradeCost(selectedOrg.id, selectedOrg.level)
      : 0;

    return (
      <aside className="w-80 max-w-full h-full flex flex-col bg-slate-950/88 backdrop-blur-xl border-l border-slate-800/80 text-slate-200 overflow-y-auto custom-scrollbar p-4 gap-3 select-none">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
          <div className="flex items-center gap-2">
            <Dna className="w-4 h-4 text-purple-400" />
            <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-white">
              Cell Editor
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setBilateral((b) => !b)}
              className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-bold border flex items-center gap-1 cursor-pointer transition ${
                bilateral
                  ? 'bg-cyan-950/80 border-cyan-400 text-cyan-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
              }`}
              title="Toggle 2x Bilateral Symmetry when placing organelles"
            >
              <FlipHorizontal2 className="w-3 h-3" />
              <span>{bilateral ? '2× Sym' : '1×'}</span>
            </button>
            <span className="px-2 py-0.5 rounded-full bg-purple-950/80 border border-purple-500/40 text-purple-300 font-mono text-[11px] font-bold">
              {evoPoints} EP
            </span>
          </div>
        </div>

        {/* Mitosis / Cell Division Card */}
        <div className="bg-slate-900/75 p-2.5 rounded-xl border border-slate-800 space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-mono">
            <span className="text-slate-300 flex items-center gap-1.5">
              <span>Gen {generation}</span>
              {hasPendingEvolution && (
                <span className="px-1.5 py-0.2 rounded bg-amber-950/80 border border-amber-500/40 text-amber-300 text-[9px]">
                  Staged
                </span>
              )}
            </span>
            <span className="text-emerald-400 font-bold">
              {Math.floor(biomass)} / {nextMitosisBiomass} Bio
            </span>
          </div>
          <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-200"
              style={{ width: `${bioPct}%` }}
            />
          </div>
          <button
            type="button"
            disabled={!canMitosis}
            onClick={onTriggerMitosis}
            className={`w-full py-1.5 px-3 rounded-lg font-mono text-[10px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition ${
              canMitosis
                ? 'bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white shadow-lg shadow-emerald-600/25 cursor-pointer'
                : 'bg-slate-800/70 text-slate-500 cursor-not-allowed'
            }`}
          >
            <Sparkles className="w-3 h-3" />
            <span>{canMitosis ? 'Divide & Spawn Clone' : 'Forage Biomass to Divide'}</span>
          </button>
        </div>

        {/* Interactive Visual Cell Blueprint */}
        <div className="bg-slate-900/65 rounded-xl border border-slate-800 p-2 flex flex-col items-center">
          <div className="w-full flex items-center justify-between text-[9px] font-mono text-slate-400 mb-1 px-1">
            <span>{activeBrushId ? `Click cell to place ${ORGANELLE_CATALOG[activeBrushId].name}` : 'Drag organelles to move • Drop parts'}</span>
            {activeBrushId && (
              <button
                type="button"
                onClick={() => setActiveBrushId(null)}
                className="text-cyan-400 hover:underline cursor-pointer"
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
            onClick={handleSvgClick}
            onPointerMove={handlePointerMove}
            onPointerUp={() => setDraggingIdx(null)}
            onPointerLeave={() => setDraggingIdx(null)}
            className="w-52 h-52 bg-slate-950/80 rounded-xl border border-slate-800/80 touch-none cursor-crosshair"
          >
            {/* Symmetry Axis & Front Heading Indicator */}
            <line
              x1={CENTER - CELL_RADIUS - 12}
              y1={CENTER}
              x2={CENTER + CELL_RADIUS + 14}
              y2={CENTER}
              stroke="rgba(56, 189, 248, 0.22)"
              strokeDasharray="3 3"
            />
            <polygon
              points={`${CENTER + CELL_RADIUS + 14},${CENTER} ${CENTER + CELL_RADIUS + 6},${CENTER - 4} ${CENTER + CELL_RADIUS + 6},${CENTER + 4}`}
              fill="#38bdf8"
              opacity="0.7"
            />

            {/* Cell Membrane & Cytoplasm */}
            <circle
              cx={CENTER}
              cy={CENTER}
              r={CELL_RADIUS}
              fill={`${pigmentHex}22`}
              stroke={pigmentHex}
              strokeWidth="2.5"
            />
            <circle
              cx={CENTER}
              cy={CENTER}
              r={CELL_RADIUS * 0.55}
              fill="none"
              stroke="rgba(148, 163, 184, 0.14)"
              strokeDasharray="2 3"
            />

            {/* Placed Organelles */}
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
                    <circle cx={ox} cy={oy} r={r + 4} fill="none" stroke="#ffffff" strokeWidth="1.5" strokeDasharray="2 2" />
                  )}
                  {org.id === 'flagellum' && (
                    <path
                      d={`M ${ox} ${oy} Q ${ox + Math.cos(org.angle) * 14} ${oy + Math.sin(org.angle) * 14 + 6} ${ox + Math.cos(org.angle) * 24} ${oy + Math.sin(org.angle) * 24}`}
                      fill="none"
                      stroke={color}
                      strokeWidth="2"
                    />
                  )}
                  <circle cx={ox} cy={oy} r={r} fill={`${color}cc`} stroke="#f8fafc" strokeWidth="1" />
                  <text
                    x={ox}
                    y={oy + 3}
                    textAnchor="middle"
                    fill="#020617"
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
        </div>

        {/* Selected Organelle Inspector */}
        {selectedOrg && selectedDef && selectedIdx !== null && (
          <div className="bg-slate-900/90 p-2.5 rounded-xl border border-cyan-500/40 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-white truncate">
                {isAmmonia ? selectedDef.ammoniaName : selectedDef.name}
              </div>
              <div className="text-[9px] font-mono text-slate-400">
                Level {selectedOrg.level}/{selectedDef.maxLevel} &bull; {selectedDef.effectSummary}
              </div>
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
              {selectedOrg.level < selectedDef.maxLevel && (
                <button
                  type="button"
                  disabled={evoPoints < selectedUpgradeCost}
                  onClick={() => onUpgradeOrganelleAt(selectedIdx)}
                  className={`px-2 py-1 rounded-lg font-mono text-[9px] font-bold flex items-center gap-1 ${
                    evoPoints >= selectedUpgradeCost
                      ? 'bg-purple-600 hover:bg-purple-500 text-white cursor-pointer'
                      : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <ArrowUpCircle className="w-3 h-3" />
                  <span>{selectedUpgradeCost} EP</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onRemoveOrganelleAt(selectedIdx);
                  setSelectedIdx(null);
                }}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950 border border-slate-700 text-rose-300 cursor-pointer"
                title="Remove organelle & refund EP"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        {/* Organelle Parts Palette (Drag onto cell or click to arm brush) */}
        <div className="space-y-1.5">
          <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
            Organelle Parts Palette (Drag onto Cell)
          </div>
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
                  className={`p-2 rounded-lg border text-left transition ${
                    isArmed
                      ? 'bg-purple-950/70 border-purple-400 cursor-pointer'
                      : canAfford
                      ? 'bg-slate-900/75 hover:bg-slate-800 border-slate-800 cursor-grab active:cursor-grabbing'
                      : 'bg-slate-900/35 border-slate-800/60 opacity-60 cursor-not-allowed'
                  }`}
                  title={`${def.description} (${def.effectSummary})`}
                >
                  <div className="flex items-center justify-between gap-1 mb-0.5">
                    <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: color }} />
                    <span className="text-[9px] font-mono font-bold text-purple-300 flex items-center gap-0.5">
                      {locked ? (
                        <>
                          <Lock className="w-2.5 h-2.5" /> Nuc
                        </>
                      ) : (
                        `${cost} EP`
                      )}
                    </span>
                  </div>
                  <div className="text-[10px] font-bold text-white truncate">{name}</div>
                  <div className="text-[9px] font-mono text-slate-400">{def.category}</div>
                </div>
              );
            })}
          </div>
        </div>
      </aside>
    );
  }
);
