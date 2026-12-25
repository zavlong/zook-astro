import React from 'react';
import { RealisticBeltBody } from '../../../core/data/starSystemData';

interface EditorBeltInspectorProps {
  beltBody: RealisticBeltBody;
  onUpdateBeltField: <K extends keyof RealisticBeltBody>(
    field: K,
    value: RealisticBeltBody[K]
  ) => void;
}

export const EditorBeltInspector: React.FC<EditorBeltInspectorProps> = ({
  beltBody,
  onUpdateBeltField,
}) => (
  <div className="space-y-4 rounded-xl border border-line bg-panel p-4">
    <div className="flex items-center gap-3">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-line bg-surface text-2xl">
        🪨
      </div>
      <div>
        <input
          type="text"
          value={beltBody.role || 'Asteroid Belt'}
          onChange={(e) => onUpdateBeltField('role', e.target.value)}
          className="border-b border-dashed border-line-strong bg-transparent px-0.5 text-base font-mono font-bold text-ink focus:outline-none"
        />
        <div className="mt-1 text-xs font-mono text-ink-dim">Circumstellar Debris Belt</div>
      </div>
    </div>

    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <div>
        <label className="zk-label text-ink-dim">Semi-Major Axis (AU)</label>
        <input
          type="number"
          step="0.05"
          min="0.1"
          value={beltBody.a}
          onChange={(e) => onUpdateBeltField('a', parseFloat(e.target.value) || 2.5)}
          className="zk-num mt-1 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:outline-none"
        />
      </div>
      <div>
        <label className="zk-label text-ink-dim">Belt Width (AU)</label>
        <input
          type="number"
          step="0.05"
          min="0.01"
          value={beltBody.beltWidth}
          onChange={(e) => onUpdateBeltField('beltWidth', parseFloat(e.target.value) || 0.5)}
          className="zk-num mt-1 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:outline-none"
        />
      </div>
      <div>
        <label className="zk-label text-ink-dim">Total Mass (M⊕)</label>
        <input
          type="number"
          step="0.0005"
          min="0.00001"
          value={beltBody.massEarth}
          onChange={(e) => onUpdateBeltField('massEarth', parseFloat(e.target.value) || 0.001)}
          className="zk-num mt-1 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:outline-none"
        />
      </div>
      <div>
        <label className="zk-label text-ink-dim">Inclination (Deg)</label>
        <input
          type="number"
          step="0.5"
          min="0"
          max="90"
          value={beltBody.incDeg}
          onChange={(e) => onUpdateBeltField('incDeg', parseFloat(e.target.value) || 0)}
          className="zk-num mt-1 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs text-ink focus:outline-none"
        />
      </div>
    </div>
  </div>
);
