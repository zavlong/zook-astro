import React, { useState } from 'react';
import { Activity, Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  RealisticBinarySplit,
  RealisticStarNode,
} from '../../../types/astrophysics';
import {
  formatCleanNumber,
  StarBlankFieldFlags,
} from '../../../core/data/systemEditorData';
import { sectorsApi } from '../../../core/api/sectorsApi';
import { Badge, Button } from '../../ui';
import { EditorBinarySplitsPanel } from './EditorBinarySplitsPanel';

export const STAR_LABELS = ['A', 'B', 'C', 'D'] as const;

export const EVOLUTIONARY_CATEGORIES = [
  'Main Sequence',
  'Subgiant Branch',
  'Red Giant Branch',
  'Brown Dwarf',
  'White Dwarf',
  'Neutron Star',
  'Stellar Black Hole',
];

export interface EditorStarsTabProps {
  stars: RealisticStarNode[];
  splits: RealisticBinarySplit[];
  archName: string;
  sysAge: number;
  sysFeh: number;
  onUpdateStarField: (starIdx: number, field: keyof RealisticStarNode, value: any) => void;
  onReplaceStar: (starIdx: number, updatedStar: RealisticStarNode) => void;
  onAddStar: () => void;
  onDeleteStar: (starIdx: number) => void;
  onSetStarCount: (count: number) => void;
  onUpdateSplitField: (splitIdx: number, field: 'a_AU' | 'e', value: number) => void;
}

export const EditorStarsTab: React.FC<EditorStarsTabProps> = ({
  stars,
  splits,
  archName,
  sysAge,
  sysFeh,
  onUpdateStarField,
  onReplaceStar,
  onAddStar,
  onDeleteStar,
  onSetStarCount,
  onUpdateSplitField,
}) => {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [autoRecalcOnMass, setAutoRecalcOnMass] = useState<boolean>(false);

  const getDraft = (
    sIdx: number,
    field: keyof RealisticStarNode,
    star: RealisticStarNode
  ): string => {
    const key = `${sIdx}-${String(field)}`;
    if (drafts[key] !== undefined) return drafts[key];
    const val = star[field];
    if (val === undefined || val === null) return '';
    if (field === 'spectralType') return String(val || '');
    if (field === 'Teff') return val ? String(Math.round(val as number)) : '';
    if (typeof val === 'number') {
      return val === 0 ? '' : String(formatCleanNumber(val));
    }
    return String(val);
  };

  const isBlank = (
    sIdx: number,
    field: keyof RealisticStarNode,
    star: RealisticStarNode
  ): boolean => {
    const d = getDraft(sIdx, field, star);
    if (d.trim() === '') return true;
    if (field !== 'spectralType') {
      const num = parseFloat(d);
      return Number.isNaN(num) || num <= 0;
    }
    return false;
  };

  const syncStarDrafts = (sIdx: number, updated: RealisticStarNode, massOverride?: string) => {
    setDrafts((prev) => ({
      ...prev,
      [`${sIdx}-spectralType`]: updated.spectralType || '',
      [`${sIdx}-mass`]: massOverride ?? String(formatCleanNumber(updated.mass)),
      [`${sIdx}-radius`]: String(formatCleanNumber(updated.radius)),
      [`${sIdx}-Teff`]: String(Math.round(updated.Teff)),
      [`${sIdx}-lumNum`]: String(
        formatCleanNumber(typeof updated.lumNum === 'number' ? updated.lumNum : 1)
      ),
    }));
  };

  const handleFieldChange = (
    sIdx: number,
    field: keyof RealisticStarNode,
    text: string
  ) => {
    const key = `${sIdx}-${String(field)}`;
    setDrafts((prev) => ({ ...prev, [key]: text }));

    const star = stars[sIdx];
    if (!star) return;

    if (text.trim() === '') {
      if (field === 'spectralType') {
        onUpdateStarField(sIdx, 'spectralType', '');
      } else {
        onUpdateStarField(sIdx, field, 0);
        if (field === 'lumNum') onUpdateStarField(sIdx, 'lum', 0);
      }
      return;
    }

    if (field === 'spectralType') {
      onUpdateStarField(sIdx, 'spectralType', text);
      return;
    }

    const num = parseFloat(text);
    if (!Number.isNaN(num)) {
      if (field === 'mass' && autoRecalcOnMass && num > 0) {
        onUpdateStarField(sIdx, 'mass', num);
        void sectorsApi
          .recomputeSystem({
            mode: 'star_calc',
            star: { ...star, mass: num },
            sysAge,
            sysFeh,
          })
          .then((res) => {
            if (!res.star) return;
            onReplaceStar(sIdx, res.star);
            syncStarDrafts(sIdx, res.star, text);
          })
          .catch(() => {});
      } else {
        onUpdateStarField(sIdx, field, num);
        if (field === 'lumNum') onUpdateStarField(sIdx, 'lum', num);
      }
    }
  };

  const handleAutoFillBlanks = async (sIdx: number) => {
    const star = stars[sIdx];
    if (!star) return;
    const blankFlags: StarBlankFieldFlags = {
      spectralTypeBlank: isBlank(sIdx, 'spectralType', star),
      massBlank: isBlank(sIdx, 'mass', star),
      radiusBlank: isBlank(sIdx, 'radius', star),
      teffBlank: isBlank(sIdx, 'Teff', star),
      lumBlank: isBlank(sIdx, 'lumNum', star),
    };
    try {
      const res = await sectorsApi.recomputeSystem({
        mode: 'star_autofill',
        star,
        sysAge,
        sysFeh,
        starBlankFlags: blankFlags,
      });
      if (!res.star) return;
      onReplaceStar(sIdx, res.star);
      syncStarDrafts(sIdx, res.star);
    } catch {
      // Preserve draft on error
    }
  };

  const handleAutoCalcStar = async (sIdx: number) => {
    const star = stars[sIdx];
    if (!star) return;
    const parsedMass = parseFloat(getDraft(sIdx, 'mass', star)) || star.mass || 1.0;
    try {
      const res = await sectorsApi.recomputeSystem({
        mode: 'star_calc',
        star: { ...star, mass: parsedMass },
        sysAge,
        sysFeh,
      });
      if (!res.star) return;
      onReplaceStar(sIdx, res.star);
      syncStarDrafts(sIdx, res.star);
    } catch {
      // Preserve draft on error
    }
  };

  const handleAutoCalcAllStars = async () => {
    const results = await Promise.all(
      stars.map(async (star, sIdx) => {
        const parsedMass = parseFloat(getDraft(sIdx, 'mass', star)) || star.mass || 1.0;
        const res = await sectorsApi
          .recomputeSystem({
            mode: 'star_calc',
            star: { ...star, mass: parsedMass },
            sysAge,
            sysFeh,
          })
          .catch(() => null);
        return { sIdx, recomputed: res?.star || null };
      })
    );
    const nextDrafts = { ...drafts };
    for (const { sIdx, recomputed } of results) {
      if (!recomputed) continue;
      onReplaceStar(sIdx, recomputed);
      nextDrafts[`${sIdx}-spectralType`] = recomputed.spectralType || '';
      nextDrafts[`${sIdx}-mass`] = String(formatCleanNumber(recomputed.mass));
      nextDrafts[`${sIdx}-radius`] = String(formatCleanNumber(recomputed.radius));
      nextDrafts[`${sIdx}-Teff`] = String(Math.round(recomputed.Teff));
      nextDrafts[`${sIdx}-lumNum`] = String(
        formatCleanNumber(typeof recomputed.lumNum === 'number' ? recomputed.lumNum : 1)
      );
    }
    setDrafts(nextDrafts);
  };

  const numericInputs: Array<{
    field: keyof RealisticStarNode;
    label: string;
    placeholder: string;
  }> = [
    { field: 'mass', label: 'Mass (M☉)', placeholder: '1.0' },
    { field: 'radius', label: 'Radius (R☉)', placeholder: '1.0' },
    { field: 'Teff', label: 'Teff (K)', placeholder: '5778' },
    { field: 'lumNum', label: 'Luminosity (L☉)', placeholder: '1.0' },
  ];

  return (
    <div className="flex-1 space-y-6 overflow-y-auto p-6 custom-scrollbar">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
        <div>
          <h3 className="zk-label text-warn">Host Stars &amp; Multi-Star Hierarchy</h3>
          <p className="mt-0.5 text-xs text-ink-muted">
            Add or remove stars (1-4), adjust masses, calculate stellar parameters, and edit orbital separations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 rounded-lg border border-line bg-surface p-1">
            <span className="zk-label px-2 text-ink-dim">Stars:</span>
            {([1, 2, 3, 4] as const).map((cnt) => (
              <Button
                key={`star-cnt-${cnt}`}
                size="xs"
                variant={stars.length === cnt ? 'primary' : 'ghost'}
                onClick={() => onSetStarCount(cnt)}
              >
                {cnt}★ {cnt === 1 ? 'Single' : cnt === 2 ? 'Binary' : cnt === 3 ? 'Trinary' : 'Quad'}
              </Button>
            ))}
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-mono text-ink-muted transition hover:text-ink">
            <input
              type="checkbox"
              checked={autoRecalcOnMass}
              onChange={(e) => setAutoRecalcOnMass(e.target.checked)}
              className="cursor-pointer rounded border-line bg-panel text-accent focus:ring-0"
            />
            <span className="text-[11px]">Auto-recalc on Mass change</span>
          </label>

          <Button
            variant="secondary"
            size="sm"
            onClick={handleAutoCalcAllStars}
            icon={<Activity className="h-3.5 w-3.5" />}
            title="Auto-calculate all stars from mass and age"
          >
            Auto-Calc All Stars
          </Button>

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
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {stars.map((star, sIdx) => (
          <div
            key={`star-${sIdx}`}
            className="space-y-4 rounded-xl border border-line bg-panel p-5 shadow-lg"
          >
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div className="flex items-center gap-3">
                <div
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/40 text-sm font-bold shadow"
                  style={{
                    backgroundColor: star.colorHex || '#ffd2a1',
                    color: '#000000',
                  }}
                >
                  {star.label}
                </div>
                <div>
                  <div className="flex items-center gap-2 text-sm font-mono font-bold text-ink">
                    <span>
                      Star {star.label} · {star.spectralType || 'Unclassified'}
                    </span>
                    <Badge tone={sIdx === 0 ? 'warn' : 'accent'} variant="soft">
                      {sIdx === 0 ? 'Primary Host' : 'Companion'}
                    </Badge>
                  </div>
                  <div className="zk-num text-xs text-ink-muted">
                    {star.category || 'Unknown'} · {star.Teff || 0} K
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => handleAutoFillBlanks(sIdx)}
                  icon={<Sparkles className="h-3.5 w-3.5 text-warn" />}
                  title="Fill ONLY blank/missing fields using astrophysics laws while preserving entered values"
                >
                  Auto-Fill Blanks
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => handleAutoCalcStar(sIdx)}
                  icon={<Activity className="h-3.5 w-3.5" />}
                  title="Auto-calculate radius, Teff, luminosity, logg, and spectral class from mass and age"
                >
                  Auto-Calc
                </Button>
                <input
                  type="color"
                  value={star.colorHex || '#ffd2a1'}
                  onChange={(e) => onUpdateStarField(sIdx, 'colorHex', e.target.value)}
                  className="h-7 w-7 cursor-pointer border-0 bg-transparent"
                  title="Star Color"
                />
                {sIdx > 0 && (
                  <Button
                    variant="danger"
                    size="xs"
                    onClick={() => onDeleteStar(sIdx)}
                    title={`Remove Star ${star.label}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="zk-label text-ink-dim">Spectral Class</label>
                <input
                  type="text"
                  value={getDraft(sIdx, 'spectralType', star)}
                  onChange={(e) => handleFieldChange(sIdx, 'spectralType', e.target.value)}
                  className={`mt-1 w-full rounded-md border bg-surface px-3 py-1.5 text-xs font-mono focus:border-accent focus:outline-none ${
                    isBlank(sIdx, 'spectralType', star)
                      ? 'border-warn/60 text-warn placeholder:text-warn/70'
                      : 'border-line text-ink'
                  }`}
                  placeholder={
                    isBlank(sIdx, 'spectralType', star)
                      ? 'Blank — click Auto-Fill'
                      : 'e.g. G2V, M4V, O9V'
                  }
                />
              </div>

              <div>
                <label className="zk-label text-ink-dim">Category</label>
                <select
                  value={star.category}
                  onChange={(e) => onUpdateStarField(sIdx, 'category', e.target.value)}
                  className="mt-1 w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-mono text-ink focus:border-accent focus:outline-none"
                >
                  {EVOLUTIONARY_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              {numericInputs.map(({ field, label, placeholder }) => {
                const blank = isBlank(sIdx, field, star);
                return (
                  <div key={`${sIdx}-${String(field)}`}>
                    <label className="zk-label text-ink-dim">{label}</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={getDraft(sIdx, field, star)}
                      onChange={(e) => handleFieldChange(sIdx, field, e.target.value)}
                      className={`zk-num mt-1 w-full rounded-md border bg-surface px-3 py-1.5 text-xs focus:border-accent focus:outline-none ${
                        blank
                          ? 'border-warn/60 text-warn placeholder:text-warn/70'
                          : 'border-line text-ink'
                      }`}
                      placeholder={blank ? 'Blank — click Auto-Fill' : placeholder}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <EditorBinarySplitsPanel
        splits={splits}
        archName={archName}
        onUpdateSplitField={onUpdateSplitField}
      />
    </div>
  );
};
