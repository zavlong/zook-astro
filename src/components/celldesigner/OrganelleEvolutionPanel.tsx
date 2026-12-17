import React from 'react';
import { Dna, Sparkles, Lock, ArrowUpCircle } from 'lucide-react';
import { getOrganelleLevel } from '../../core/celldesigner/biochemistry';
import { ORGANELLE_LIST, getOrganelleUpgradeCost } from '../../core/celldesigner/organelles';
import { OrganelleId, OrganelleInstance, SolventType } from '../../core/celldesigner/types';

interface OrganelleEvolutionPanelProps {
  solvent: SolventType;
  evoPoints: number;
  biomass: number;
  nextMitosisBiomass: number;
  generation: number;
  organelles: OrganelleInstance[];
  onEvolveOrganelle: (id: OrganelleId) => void;
  onTriggerMitosis: () => void;
}

export const OrganelleEvolutionPanel: React.FC<OrganelleEvolutionPanelProps> = React.memo(
  ({
    solvent,
    evoPoints,
    biomass,
    nextMitosisBiomass,
    generation,
    organelles,
    onEvolveOrganelle,
    onTriggerMitosis,
  }) => {
    const isAmmonia = solvent === 'ammonia';
    const hasNucleus = getOrganelleLevel(organelles, 'nucleus') > 0;
    const canMitosis = biomass >= nextMitosisBiomass;
    const bioPct = Math.min(100, Math.round((biomass / Math.max(1, nextMitosisBiomass)) * 100));

    return (
      <aside className="w-80 max-w-full h-full flex flex-col bg-slate-950/88 backdrop-blur-xl border-l border-slate-800/80 text-slate-200 overflow-y-auto custom-scrollbar p-4 gap-3 select-none">
        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
          <div className="flex items-center gap-2">
            <Dna className="w-4 h-4 text-purple-400" />
            <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-white">
              Internal Structure
            </h2>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-purple-950/80 border border-purple-500/40 text-purple-300 font-mono text-[11px] font-bold">
            {evoPoints} EP
          </span>
        </div>

        {/* Mitosis / Cell Division Card */}
        <div className="bg-slate-900/75 p-3 rounded-xl border border-slate-800 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-mono">
            <span className="text-slate-300">Generation {generation}</span>
            <span className="text-emerald-400 font-bold">
              {Math.floor(biomass)} / {nextMitosisBiomass} Bio
            </span>
          </div>
          <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-200"
              style={{ width: `${bioPct}%` }}
            />
          </div>
          <button
            type="button"
            disabled={!canMitosis}
            onClick={onTriggerMitosis}
            className={`w-full py-2 px-3 rounded-lg font-mono text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition ${
              canMitosis
                ? 'bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white shadow-lg shadow-emerald-600/25 cursor-pointer'
                : 'bg-slate-800/70 text-slate-500 cursor-not-allowed'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{canMitosis ? 'Divide & Evolve (Mitosis)' : 'Forage Biomass to Divide'}</span>
          </button>
        </div>

        {/* Organelle Catalog */}
        <div className="space-y-2">
          {ORGANELLE_LIST.map((def) => {
            const level = getOrganelleLevel(organelles, def.id);
            const isMax = level >= def.maxLevel;
            const cost = getOrganelleUpgradeCost(def.id, level);
            const locked = Boolean(def.requiresNucleus && !hasNucleus);
            const canAfford = !locked && !isMax && evoPoints >= cost;
            const displayColor = isAmmonia ? def.ammoniaColor : def.color;
            const displayName = isAmmonia ? def.ammoniaName : def.name;

            return (
              <div
                key={def.id}
                className={`p-2.5 rounded-xl border transition ${
                  level > 0
                    ? 'bg-slate-900/80 border-slate-700/80'
                    : 'bg-slate-900/40 border-slate-800/70'
                }`}
              >
                <div className="flex items-start justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                      style={{ backgroundColor: displayColor }}
                    />
                    <div>
                      <div className="text-xs font-bold text-white leading-tight">{displayName}</div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {def.category} • Lvl {level}/{def.maxLevel}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!canAfford}
                    onClick={() => onEvolveOrganelle(def.id)}
                    className={`px-2 py-1 rounded-lg font-mono text-[10px] font-bold flex items-center gap-1 flex-shrink-0 transition ${
                      isMax
                        ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-700/50 cursor-default'
                        : locked
                        ? 'bg-slate-800/70 text-slate-500 cursor-not-allowed'
                        : canAfford
                        ? 'bg-purple-600 hover:bg-purple-500 text-white cursor-pointer shadow-sm shadow-purple-500/30'
                        : 'bg-slate-800 text-slate-400 cursor-not-allowed'
                    }`}
                    title={locked ? 'Requires Eukaryotic Nucleus / Cryo-Karyon Vault' : def.effectSummary}
                  >
                    {locked ? (
                      <>
                        <Lock className="w-3 h-3" />
                        <span>Nucleus</span>
                      </>
                    ) : isMax ? (
                      <span>MAX</span>
                    ) : (
                      <>
                        <ArrowUpCircle className="w-3 h-3" />
                        <span>{cost} EP</span>
                      </>
                    )}
                  </button>
                </div>

                <p className="text-[10px] text-slate-400 leading-snug mb-1">{def.description}</p>
                <div className="text-[10px] font-mono text-cyan-300/90">{def.effectSummary}</div>
              </div>
            );
          })}
        </div>
      </aside>
    );
  }
);
