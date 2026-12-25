/**
 * Single stellar component configuration card inside the PreProgramStar GlassDrawer.
 */

import React from 'react';
import { RefreshCw } from 'lucide-react';
import type { CustomStarInput } from '../../../core/data/starSystemData';
import type { RealisticStarNode } from '../../../types/astrophysics';
import { sectorsApi } from '../../../core/api/sectorsApi';
import { Badge, Button, Select, Tabs } from '../../ui';
import { EVOLUTIONARY_CATEGORIES, STAR_LABELS } from './preProgramTemplates';

interface PreProgramStarCardProps {
  idx: number;
  star: CustomStarInput;
  resolvedNode: RealisticStarNode | undefined;
  age: number;
  feh: number;
  onUpdate: (patch: Partial<CustomStarInput>) => void;
}

export const PreProgramStarCard: React.FC<PreProgramStarCardProps> = ({
  idx,
  star,
  resolvedNode,
  age,
  feh,
  onUpdate,
}) => {
  const isCustom = star.overrideMode === 'custom';

  const syncFromMass = async () => {
    const seedStar = {
      label: STAR_LABELS[idx],
      category: star.category || 'Main Sequence',
      mass: Math.max(0.005, Number(star.mass) || 1.0),
      lum: resolvedNode?.lumNum || 1,
      lumNum: resolvedNode?.lumNum || 1,
      radius: resolvedNode?.radius || 1,
      Teff: resolvedNode?.Teff || 5778,
      logg: 4.44,
      tau: 0.45,
      spectralType: resolvedNode?.spectralType || 'G2V',
      colorHex: resolvedNode?.colorHex || '#fff4ea',
    };
    const res = await sectorsApi
      .recomputeSystem({ mode: 'star_calc', star: seedStar, sysAge: age, sysFeh: feh })
      .catch(() => null);
    const autoStats = res?.star || resolvedNode || seedStar;
    onUpdate({
      overrideMode: 'custom',
      category: autoStats.category,
      spectralType: autoStats.spectralType,
      lumNum: +autoStats.lumNum.toPrecision(4),
      radius: autoStats.radius,
      Teff: autoStats.Teff,
      colorHex: autoStats.colorHex,
    });
  };

  const calcRadiusFromLAndT = () => {
    const L = Number(star.lumNum) || resolvedNode?.lumNum || 1.0;
    const T = Number(star.Teff) || resolvedNode?.Teff || 5778;
    const R = +(Math.sqrt(Math.max(1e-8, L)) * Math.pow(5778.0 / Math.max(300, T), 2)).toFixed(4);
    onUpdate({ radius: R });
  };

  const inputCls =
    'w-full h-8 bg-surface-2 text-ink border border-line rounded-sm px-2 text-[12px] font-mono zk-num focus:outline-none focus:border-accent';

  return (
    <div className="rounded-md bg-surface-2/60 border border-line p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-line">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="size-3 rounded-full shrink-0 border border-line-strong"
            style={{ backgroundColor: resolvedNode?.colorHex || '#fff4ea' }}
          />
          <span className="font-semibold text-ink text-[13px]">Star {STAR_LABELS[idx]}</span>
          {resolvedNode && (
            <Badge tone="neutral" variant="outline">
              <span className="zk-num">{resolvedNode.spectralType}</span>
            </Badge>
          )}
        </div>

        <Tabs
          aria-label="Star configuration mode"
          variant="segmented"
          value={isCustom ? 'custom' : 'auto'}
          onChange={(mode) => {
            if (mode === 'auto') onUpdate({ overrideMode: 'auto' });
            else if (!isCustom) void syncFromMass();
          }}
          items={[
            { id: 'auto', label: 'Auto' },
            { id: 'custom', label: 'Custom' },
          ]}
        />
      </div>

      <div className="grid grid-cols-2 gap-2 items-end">
        <div>
          <label className="zk-label block mb-1">Mass (M&#8857;)</label>
          <input
            type="number"
            min={0.005}
            max={250}
            step={0.01}
            value={star.mass}
            onChange={(e) =>
              onUpdate({ mass: Math.max(0.005, Number(e.target.value) || 0.08) })
            }
            className={inputCls}
          />
        </div>

        {isCustom ? (
          <Button
            variant="secondary"
            size="md"
            onClick={() => void syncFromMass()}
            icon={<RefreshCw className="size-3 text-signal" />}
            className="w-full"
          >
            Derive
          </Button>
        ) : (
          <div className="h-8 rounded-sm bg-surface-1 border border-line px-2 flex items-center justify-between text-[11px] zk-num text-ink-2">
            <span>L {resolvedNode?.lum}</span>
            <span>T {resolvedNode?.Teff}K</span>
            <span>R {resolvedNode?.radius}</span>
          </div>
        )}
      </div>

      {isCustom && (
        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-line">
          <div>
            <label className="zk-label block mb-1">Luminosity (L&#8857;)</label>
            <input
              type="number"
              min={0.000001}
              max={1000000}
              step="any"
              value={star.lumNum ?? resolvedNode?.lumNum ?? 1.0}
              onChange={(e) =>
                onUpdate({ lumNum: Math.max(1e-7, Number(e.target.value) || 0.0001) })
              }
              className={inputCls}
            />
          </div>
          <div>
            <label className="zk-label block mb-1">Temp (K)</label>
            <input
              type="number"
              min={300}
              max={150000}
              step={50}
              value={star.Teff ?? resolvedNode?.Teff ?? 5778}
              onChange={(e) =>
                onUpdate({ Teff: Math.max(300, Math.round(Number(e.target.value) || 3000)) })
              }
              className={inputCls}
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="zk-label">Radius (R&#8857;)</label>
              <button
                type="button"
                onClick={calcRadiusFromLAndT}
                className="text-[10px] text-accent hover:underline cursor-pointer"
              >
                Auto R(L,T)
              </button>
            </div>
            <input
              type="number"
              min={0.0001}
              max={2500}
              step="any"
              value={star.radius ?? resolvedNode?.radius ?? 1.0}
              onChange={(e) =>
                onUpdate({ radius: Math.max(0.0001, Number(e.target.value) || 0.1) })
              }
              className={inputCls}
            />
          </div>
          <div>
            <label className="zk-label block mb-1">Spectral</label>
            <input
              type="text"
              value={star.spectralType ?? resolvedNode?.spectralType ?? 'G2V'}
              onChange={(e) => onUpdate({ spectralType: e.target.value })}
              placeholder="G2V"
              className={inputCls}
            />
          </div>
          <div className="col-span-2">
            <Select
              label="Evolutionary Phase"
              value={
                EVOLUTIONARY_CATEGORIES.includes(star.category || '')
                  ? star.category!
                  : 'Main Sequence'
              }
              onChange={(v) => onUpdate({ category: v })}
              options={EVOLUTIONARY_CATEGORIES.map((c) => ({ value: c, label: c }))}
            />
          </div>
        </div>
      )}
    </div>
  );
};
