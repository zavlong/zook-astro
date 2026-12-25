import React from 'react';
import { Compass, Home, Atom, Hexagon, Disc, Globe, Dna } from 'lucide-react';
import { ActiveAppMode } from '../../types/astrophysics';

interface HeaderProps {
  activeApp: ActiveAppMode;
  onSelectApp: (app: ActiveAppMode) => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeApp,
  onSelectApp,
}) => {
  return (
    <header
      id="section-01-command-bar"
      data-section="Command Bar & Navigation"
      className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl glass-hud border-slate-800/80 relative"
    >
      {/* Title & App Branding (clickable to Home) */}
      <div
        onClick={() => onSelectApp('home')}
        className="flex items-center gap-2.5 cursor-pointer group"
        title="Return to Astro Suite Showcase Home"
      >
        <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-cyan-500 via-indigo-600 to-amber-500 flex items-center justify-center shadow-lg shadow-cyan-500/20 group-hover:scale-105 transition-transform">
          <Compass className="w-5 h-5 text-white" />
        </div>
        <div>
          <h1 className="text-sm font-bold text-white tracking-wide flex items-center gap-2 group-hover:text-cyan-300 transition-colors">
            ZOOK ASTRO
            <span className="text-[9px] font-mono text-slate-500 bg-slate-900/60 px-1.5 py-0.5 rounded border border-slate-800">
              v3.0
            </span>
          </h1>
          <p className="text-[10.5px] text-slate-400">
            Galaxy Map &bull; Sector Map &bull; StarGen Lab &bull; Planetary Surface
          </p>
        </div>
      </div>

      {/* Main Application Suite Navigation Switcher */}
      <nav className="flex items-center gap-1 bg-slate-950/90 p-1 rounded-xl border border-slate-800 shadow-inner text-xs font-mono">
        <button
          onClick={() => onSelectApp('home')}
          className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition text-[11px] cursor-pointer ${
            activeApp === 'home'
              ? 'bg-gradient-to-r from-slate-700 to-slate-800 text-white font-bold shadow-md shadow-white/10'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
          title="Return to Showcase Homepage"
        >
          <Home className="w-3.5 h-3.5" />
          <span>Home</span>
        </button>

        <button
          onClick={() => onSelectApp('galaxy-gen')}
          className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition text-[11px] cursor-pointer ${
            activeApp === 'galaxy-gen'
              ? 'bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 text-white font-bold shadow-md shadow-blue-500/20'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
          title="Galaxy Map (View Level 3 • PgUp from Sector)"
        >
          <Disc className="w-3.5 h-3.5" />
          <span>Galaxy Map</span>
        </button>

        <button
          onClick={() => onSelectApp('sector-hex')}
          className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition text-[11px] cursor-pointer ${
            activeApp === 'sector-hex'
              ? 'bg-gradient-to-r from-cyan-600 via-indigo-600 to-purple-600 text-white font-bold shadow-md shadow-cyan-500/20'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
          title="Sector Map (View Level 2 • PgUp from System, PgDn from Galaxy)"
        >
          <Hexagon className="w-3.5 h-3.5" />
          <span>Sector Map</span>
        </button>

        <button
          onClick={() => onSelectApp('stargen-lab')}
          className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition text-[11px] cursor-pointer ${
            activeApp === 'stargen-lab'
              ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold shadow-md shadow-emerald-500/20'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
          title="StarGen Lab (View Level 1 • PgDn from Sector)"
        >
          <Atom className="w-3.5 h-3.5" />
          <span>StarGen Lab</span>
        </button>

        <button
          onClick={() => onSelectApp('surface-gen')}
          className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition text-[11px] cursor-pointer ${
            activeApp === 'surface-gen'
              ? 'bg-gradient-to-r from-amber-600 via-orange-600 to-rose-600 text-white font-bold shadow-md shadow-amber-500/20'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
          title="Planetary Surface Generator (View Level 0 • Double-click planet / zoom into orrery)"
        >
          <Globe className="w-3.5 h-3.5" />
          <span>Planetary Surface</span>
        </button>

        <button
          onClick={() => onSelectApp('cell-designer')}
          className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition text-[11px] cursor-pointer ${
            activeApp === 'cell-designer'
              ? 'bg-gradient-to-r from-purple-600 to-emerald-600 text-white font-bold shadow-md shadow-purple-500/20'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
          title="Zook-Astro Spinoff 01: Cell Designer (Water & Ammonia Amoeba Sandbox)"
        >
          <Dna className="w-3.5 h-3.5" />
          <span>Cell Designer</span>
        </button>
      </nav>

      {/* Contextual Suite Label */}
      {activeApp !== 'stargen-lab' && (
        <div className="flex items-center gap-2 text-[11px] font-mono text-slate-300 bg-slate-900/80 px-3 py-1.5 rounded-lg border border-slate-700">
          <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse" />
          <span>Observatory &amp; Cartographer Suite</span>
        </div>
      )}
    </header>
  );
};

