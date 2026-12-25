import React from 'react';
import { Orbit } from 'lucide-react';
import { RealisticBinarySplit } from '../../../types/astrophysics';
import { Badge } from '../../ui';

interface EditorBinarySplitsPanelProps {
  splits: RealisticBinarySplit[];
  archName: string;
  onUpdateSplitField: (splitIdx: number, field: 'a_AU' | 'e', value: number) => void;
}

export const EditorBinarySplitsPanel: React.FC<EditorBinarySplitsPanelProps> = ({
  splits,
  archName,
  onUpdateSplitField,
}) => {
  if (!splits || splits.length === 0) return null;

  return (
    <div className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-lg">
      <div className="flex items-center justify-between border-b border-line pb-3">
        <div className="flex items-center gap-2">
          <Orbit className="h-4 w-4 text-accent" />
          <h4 className="zk-label text-accent">
            Binary &amp; Multiple Star Orbital Separations
          </h4>
        </div>
        <span className="text-[11px] font-mono text-ink-muted">
          Architecture: <span className="font-semibold text-warn">{archName}</span>
        </span>
      </div>

      <div className="space-y-3">
        {splits.map((split, spIdx) => (
          <div
            key={`split-${spIdx}`}
            className="flex flex-col justify-between gap-4 rounded-lg border border-line bg-surface p-4 md:flex-row md:items-center"
          >
            <div className="flex items-center gap-2.5">
              <Badge tone="accent" variant="soft">
                Pair: {split.pair}
              </Badge>
              <Badge tone="neutral" variant="outline">
                Regime: {split.regime}
              </Badge>
            </div>

            <div className="grid grid-cols-2 items-center gap-3 md:grid-cols-4">
              <div>
                <label className="zk-label text-ink-dim">Semi-Major Axis (AU)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.05"
                  max="10000"
                  value={split.a_AU}
                  onChange={(e) =>
                    onUpdateSplitField(spIdx, 'a_AU', parseFloat(e.target.value) || 1.0)
                  }
                  className="zk-num mt-1 w-full rounded-md border border-line bg-panel px-2.5 py-1 text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="zk-label text-ink-dim">Eccentricity (e)</label>
                <input
                  type="number"
                  step="0.02"
                  min="0"
                  max="0.95"
                  value={split.e}
                  onChange={(e) =>
                    onUpdateSplitField(spIdx, 'e', parseFloat(e.target.value) || 0)
                  }
                  className="zk-num mt-1 w-full rounded-md border border-line bg-panel px-2.5 py-1 text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="zk-label text-ink-dim">Stable Limit S_max (AU)</label>
                <div className="zk-num mt-1 rounded-md border border-line bg-panel px-2 py-1 text-xs text-ink-muted">
                  A: {split.sMaxA} | B: {split.sMaxB}
                </div>
              </div>
              <div>
                <label className="zk-label text-ink-dim">Circum Critical P_min (AU)</label>
                <div className="zk-num mt-1 rounded-md border border-line bg-panel px-2 py-1 text-xs text-ok">
                  {split.pMin} AU
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
