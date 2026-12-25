import React from 'react';
import { Plus, Sun } from 'lucide-react';
import { RealisticStarNode } from '../../../types/astrophysics';
import { Button } from '../../ui';

interface EditorSystemOverviewTabProps {
  sysName: string;
  sysCoord: string;
  sysMass: number;
  sysAge: number;
  sysFeh: number;
  archName: string;
  stars: RealisticStarNode[];
  onChangeName: (v: string) => void;
  onChangeCoord: (v: string) => void;
  onChangeMass: (v: number) => void;
  onChangeAge: (v: number) => void;
  onChangeFeh: (v: number) => void;
  onSetStarCount: (cnt: number) => void;
  onAddStar: () => void;
}

export const EditorSystemOverviewTab: React.FC<EditorSystemOverviewTabProps> = ({
  sysName,
  sysCoord,
  sysMass,
  sysAge,
  sysFeh,
  archName,
  stars,
  onChangeName,
  onChangeCoord,
  onChangeMass,
  onChangeAge,
  onChangeFeh,
  onSetStarCount,
  onAddStar,
}) => (
  <div className="flex-1 space-y-6 overflow-y-auto p-6 custom-scrollbar">
    <div className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-lg">
      <h3 className="zk-label text-accent">Global System Parameters</h3>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div>
          <label className="zk-label text-ink-dim">System Name</label>
          <input
            type="text"
            value={sysName}
            onChange={(e) => onChangeName(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm font-mono text-ink focus:border-accent focus:outline-none"
          />
        </div>
        <div>
          <label className="zk-label text-ink-dim">Sector Coordinates</label>
          <input
            type="text"
            value={sysCoord}
            onChange={(e) => onChangeCoord(e.target.value)}
            className="zk-num mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
          />
        </div>
        <div>
          <label className="zk-label text-ink-dim">System Total Mass (M☉)</label>
          <input
            type="number"
            step="0.05"
            min="0.1"
            max="100"
            value={sysMass}
            onChange={(e) => onChangeMass(parseFloat(e.target.value) || 1.0)}
            className="zk-num mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
          />
        </div>
        <div>
          <label className="zk-label text-ink-dim">Stellar Age (Gyr)</label>
          <input
            type="number"
            step="0.1"
            min="0.1"
            max="13.5"
            value={sysAge}
            onChange={(e) => onChangeAge(parseFloat(e.target.value) || 4.6)}
            className="zk-num mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
          />
        </div>
        <div>
          <label className="zk-label text-ink-dim">Metallicity [Fe/H] (dex)</label>
          <input
            type="number"
            step="0.05"
            min="-2.5"
            max="0.8"
            value={sysFeh}
            onChange={(e) => onChangeFeh(parseFloat(e.target.value) || 0)}
            className="zk-num mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
          />
        </div>
      </div>
    </div>

    <div className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-lg">
      <div className="flex items-center justify-between border-b border-line pb-3">
        <div className="flex items-center gap-2">
          <Sun className="h-4 w-4 text-warn" />
          <h4 className="zk-label text-warn">Stellar Multiplicity &amp; Architecture</h4>
        </div>
        <span className="text-xs font-mono font-semibold text-warn">{archName}</span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 rounded-lg border border-line bg-surface p-1.5">
          <span className="zk-label px-2 text-ink-dim">Star Count:</span>
          {([1, 2, 3, 4] as const).map((cnt) => (
            <Button
              key={`sys-param-star-cnt-${cnt}`}
              size="xs"
              variant={stars.length === cnt ? 'primary' : 'ghost'}
              onClick={() => onSetStarCount(cnt)}
            >
              {cnt}★ {cnt === 1 ? 'Single' : cnt === 2 ? 'Binary' : cnt === 3 ? 'Trinary' : 'Quadruple'}
            </Button>
          ))}
        </div>

        {stars.length < 4 && (
          <Button
            variant="accent"
            size="sm"
            onClick={onAddStar}
            icon={<Plus className="h-3.5 w-3.5" />}
          >
            Add Companion Star
          </Button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 pt-2 md:grid-cols-4">
        {stars.map((s, idx) => (
          <div
            key={`star-summary-${idx}`}
            className="flex items-center gap-2.5 rounded-lg border border-line bg-surface p-3"
          >
            <div
              className="flex h-7 w-7 items-center justify-center rounded-md border border-white/40 text-xs font-bold text-black"
              style={{ backgroundColor: s.colorHex || '#ffd2a1' }}
            >
              {s.label}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-mono font-bold text-ink">
                Star {s.label} ({s.spectralType})
              </div>
              <div className="zk-num text-[10px] text-ink-muted">
                {s.mass} M☉ · {s.Teff} K
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  </div>
);
