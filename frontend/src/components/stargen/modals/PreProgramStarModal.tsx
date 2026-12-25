/**
 * Zook Astro — Live Collapsible Custom Star Programming GlassDrawer
 *
 * Non-blocking right drawer allowing stellar masses, luminosities, temperatures,
 * spectral types & binary orbits to be programmed while keeping the 3D/2D scene live.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Lock,
  Orbit,
  Sliders,
  Sparkles,
  Unlock,
} from 'lucide-react';
import type {
  CustomBinarySplitInput,
  CustomStarInput,
  CustomStellarConfig,
  RealisticHierarchyResult,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import { stargenApi } from '../../../core/api/stargenApi';
import { Badge, Button, GlassDrawer, Select } from '../../ui';
import { PreProgramStarCard } from './PreProgramStarCard';
import {
  QUICK_TEMPLATES,
  STAR_LABELS,
  getTemplatePatch,
  initSplitsFromInputs,
  initStarsFromInputs,
} from './preProgramTemplates';

export interface PreProgramStarModalProps {
  open?: boolean;
  currentConfig: CustomStellarConfig | undefined;
  currentAge: number;
  currentFeh: number;
  currentSystem: RealisticStarSystemResult | null;
  onApplyAndGeneratePlanets: (
    config: CustomStellarConfig,
    age: number,
    feh: number
  ) => void;
  onDisableCustomStars: () => void;
  onClose: () => void;
}

export const PreProgramStarModal: React.FC<PreProgramStarModalProps> = ({
  open = true,
  currentConfig,
  currentAge,
  currentFeh,
  currentSystem,
  onApplyAndGeneratePlanets,
  onDisableCustomStars,
  onClose,
}) => {
  const [age, setAge] = useState<number>(currentAge);
  const [feh, setFeh] = useState<number>(currentFeh);
  const [nStars, setNStars] = useState<1 | 2 | 3 | 4>(
    currentConfig?.nStars ||
      (currentSystem
        ? (Math.min(4, Math.max(1, currentSystem.hierarchy.stars.length)) as 1 | 2 | 3 | 4)
        : 1)
  );
  const [trinaryTopology, setTrinaryTopology] = useState<'AB_C' | 'A_BC'>(
    currentConfig?.trinaryTopology ||
      (currentSystem?.hierarchy.archName.includes('A + (B+C)') ? 'A_BC' : 'AB_C')
  );
  const [stars, setStars] = useState<CustomStarInput[]>(() =>
    initStarsFromInputs(currentConfig, currentSystem)
  );
  const [splits, setSplits] = useState<CustomBinarySplitInput[]>(() =>
    initSplitsFromInputs(currentConfig, currentSystem)
  );

  const updateStar = (idx: number, patch: Partial<CustomStarInput>) => {
    setStars((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], ...patch };
      return next;
    });
  };

  const updateSplit = (idx: number, patch: Partial<CustomBinarySplitInput>) => {
    setSplits((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], ...patch };
      return next;
    });
  };

  const handleLoadFromCurrentSystem = () => {
    if (!currentSystem) return;
    setAge(currentSystem.step1.age);
    setFeh(currentSystem.step1.feh);
    setNStars(Math.min(4, Math.max(1, currentSystem.hierarchy.stars.length)) as 1 | 2 | 3 | 4);
    setTrinaryTopology(
      currentSystem.hierarchy.archName.includes('A + (B+C)') ? 'A_BC' : 'AB_C'
    );
    setStars(initStarsFromInputs(undefined, currentSystem));
    setSplits(initSplitsFromInputs(undefined, currentSystem));
  };

  const applyTemplate = (templateId: string) => {
    const patch = getTemplatePatch(templateId, stars, splits);
    if (!patch) return;
    setAge(patch.age);
    setFeh(patch.feh);
    setNStars(patch.nStars);
    if (patch.trinaryTopology) setTrinaryTopology(patch.trinaryTopology);
    setStars(patch.stars);
    setSplits(patch.splits);
  };

  const [previewHierarchy, setPreviewHierarchy] = useState<RealisticHierarchyResult>(() => ({
    archName: nStars === 1 ? 'Single Star' : `${nStars}-Star System`,
    stars: stars.slice(0, nStars).map((s, idx) => ({
      label: s.label || STAR_LABELS[idx],
      category: s.category || 'Main Sequence',
      mass: s.mass || 1,
      lum: s.lumNum || 1,
      lumNum: s.lumNum || 1,
      radius: s.radius || 1,
      Teff: s.Teff || 5778,
      logg: 4.44,
      tau: 0.45,
      spectralType: s.spectralType || 'G2V',
      colorHex: s.colorHex || '#fff4ea',
    })),
    splits: [],
    zones: [],
  }));

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const cfg: CustomStellarConfig = {
      enabled: true,
      nStars,
      trinaryTopology,
      stars: stars.slice(0, nStars),
      splits,
    };
    const totalMass = Math.max(
      0.01,
      cfg.stars.reduce((acc, s) => acc + (Number(s.mass) || 0.5), 0)
    );
    stargenApi
      .fetchSystemCached({
        sysMass: totalMass,
        age,
        feh,
        forcedMult: String(nStars) as '1' | '2' | '3' | '4',
        seed: 1337,
        customStellarConfig: cfg,
      })
      .then((res) => {
        if (!cancelled && res?.hierarchy) {
          setPreviewHierarchy(res.hierarchy);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, nStars, trinaryTopology, stars, splits, age, feh]);

  const splitDescriptions = useMemo(() => {
    if (nStars === 2) return [{ index: 0, label: 'Binary Orbit (A / B)' }];
    if (nStars === 3) {
      return trinaryTopology === 'AB_C'
        ? [
            { index: 0, label: 'Outer ((A+B) / C)' },
            { index: 1, label: 'Inner (A / B)' },
          ]
        : [
            { index: 0, label: 'Outer (A / (B+C))' },
            { index: 1, label: 'Inner (B / C)' },
          ];
    }
    if (nStars === 4) {
      return [
        { index: 0, label: 'Outer ((A+B) / (C+D))' },
        { index: 1, label: 'Pair 1 (A / B)' },
        { index: 2, label: 'Pair 2 (C / D)' },
      ];
    }
    return [];
  }, [nStars, trinaryTopology]);

  return (
    <GlassDrawer
      side="right"
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      showHandle={false}
      dismissIcon="close"
      width={420}
      offsetBottom="calc(var(--zk-hud-inset) + var(--zk-toolbar-h) + 8px)"
      eyebrow="Stage 03 · Custom Stars"
      title={
        <span className="flex items-center gap-2">
          <span>Pre-Program Stars</span>
          {currentConfig?.enabled && (
            <Badge tone="accent" dot>
              <Lock className="size-2.5" /> Locked
            </Badge>
          )}
        </span>
      }
      footer={
        <div className="w-full flex items-center justify-between gap-2">
          {currentConfig?.enabled ? (
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                onDisableCustomStars();
                onClose();
              }}
              icon={<Unlock className="size-3.5" />}
            >
              Unlock
            </Button>
          ) : (
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          )}
          <Button
            variant="primary"
            size="sm"
            className="ml-auto"
            icon={<Sparkles className="size-3.5" />}
            onClick={() => {
              onApplyAndGeneratePlanets(
                {
                  enabled: true,
                  nStars,
                  trinaryTopology,
                  stars: stars.slice(0, nStars),
                  splits,
                },
                age,
                feh
              );
              onClose();
            }}
          >
            Lock &amp; Generate Planets
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5 text-[12px]">
        {/* Templates */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="zk-label">Quick Templates</h3>
            {currentSystem && (
              <Button
                variant="ghost"
                size="xs"
                onClick={handleLoadFromCurrentSystem}
                icon={<Download className="size-3 text-ok" />}
              >
                Load Current
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_TEMPLATES.map((tpl) => (
              <Button
                key={tpl.id}
                variant="secondary"
                size="xs"
                onClick={() => applyTemplate(tpl.id)}
              >
                {tpl.label}
              </Button>
            ))}
          </div>
        </section>

        {/* Global System Parameters */}
        <section className="flex flex-col gap-3 pt-4 border-t border-line">
          <h3 className="zk-label">Global Architecture</h3>
          <Select
            label="Number of Stars"
            value={String(nStars)}
            onChange={(v) => setNStars(Number(v) as 1 | 2 | 3 | 4)}
            options={[
              { value: '1', label: '1 Star (Single)' },
              { value: '2', label: '2 Stars (Binary)' },
              { value: '3', label: '3 Stars (Trinary)' },
              { value: '4', label: '4 Stars (Quadruple 2+2)' },
            ]}
          />
          {nStars === 3 && (
            <Select
              label="Trinary Topology"
              value={trinaryTopology}
              onChange={(v) => setTrinaryTopology(v as 'AB_C' | 'A_BC')}
              options={[
                { value: 'AB_C', label: '((A + B) + C) — Inner AB, Wide C' },
                { value: 'A_BC', label: '(A + (B + C)) — Primary A, Inner BC' },
              ]}
            />
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="zk-label block mb-1">Age (Gyr)</label>
              <input
                type="number"
                min={0.01}
                max={13.8}
                step={0.1}
                value={age}
                onChange={(e) =>
                  setAge(Math.max(0.01, Math.min(13.8, Number(e.target.value) || 0.1)))
                }
                className="w-full h-8 bg-surface-2 text-ink border border-line rounded-sm px-2 text-[12px] zk-num focus:outline-none focus:border-accent"
              />
            </div>
            <div>
              <label className="zk-label block mb-1">[Fe/H] (dex)</label>
              <input
                type="number"
                min={-2.5}
                max={0.6}
                step={0.05}
                value={feh}
                onChange={(e) =>
                  setFeh(Math.max(-2.5, Math.min(0.6, Number(e.target.value) || 0)))
                }
                className="w-full h-8 bg-surface-2 text-ink border border-line rounded-sm px-2 text-[12px] zk-num focus:outline-none focus:border-accent"
              />
            </div>
          </div>
        </section>

        {/* Stellar Components */}
        <section className="flex flex-col gap-3 pt-4 border-t border-line">
          <h3 className="zk-label flex items-center gap-1.5">
            <Sliders className="size-3 text-accent" />
            Stellar Components ({nStars})
          </h3>
          <div className="space-y-3">
            {Array.from({ length: nStars }).map((_, idx) => (
              <PreProgramStarCard
                key={STAR_LABELS[idx]}
                idx={idx}
                star={stars[idx]}
                resolvedNode={previewHierarchy.stars[idx]}
                age={age}
                feh={feh}
                onUpdate={(patch) => updateStar(idx, patch)}
              />
            ))}
          </div>
        </section>

        {/* Binary Orbital Splits */}
        {nStars >= 2 && (
          <section className="flex flex-col gap-3 pt-4 border-t border-line">
            <h3 className="zk-label flex items-center gap-1.5">
              <Orbit className="size-3 text-accent" />
              Binary Orbital Splits
            </h3>
            <div className="space-y-2.5">
              {splitDescriptions.map((sd) => {
                const sp = splits[sd.index] || { a_AU: 25.0, e: 0.15 };
                const computedSplit = previewHierarchy.splits[sd.index];
                return (
                  <div
                    key={sd.index}
                    className="rounded-sm bg-surface-2/60 border border-line p-2.5 space-y-2"
                  >
                    <div className="font-medium text-ink text-[12px]">{sd.label}</div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="zk-label block mb-1">Sep a (AU)</label>
                        <input
                          type="number"
                          min={0.015}
                          max={15000}
                          step="any"
                          value={sp.a_AU}
                          onChange={(e) =>
                            updateSplit(sd.index, {
                              a_AU: Math.max(0.015, Number(e.target.value) || 1.0),
                            })
                          }
                          className="w-full h-7 bg-surface-1 text-ink border border-line rounded-sm px-2 text-[11px] zk-num focus:outline-none focus:border-accent"
                        />
                      </div>
                      <div>
                        <label className="zk-label block mb-1">Ecc e</label>
                        <input
                          type="number"
                          min={0}
                          max={0.95}
                          step={0.01}
                          value={sp.e}
                          onChange={(e) =>
                            updateSplit(sd.index, {
                              e: Math.max(0, Math.min(0.95, Number(e.target.value) || 0)),
                            })
                          }
                          className="w-full h-7 bg-surface-1 text-ink border border-line rounded-sm px-2 text-[11px] zk-num focus:outline-none focus:border-accent"
                        />
                      </div>
                    </div>
                    {computedSplit && (
                      <div className="text-[10px] zk-num text-ink-3 flex justify-between">
                        <span className="text-accent">{computedSplit.regime}</span>
                        <span>
                          S {computedSplit.sMaxA}/{computedSplit.sMaxB} &middot; P {computedSplit.pMin} AU
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Stability Zones Preview */}
        <section className="flex flex-col gap-2 pt-4 border-t border-line">
          <div className="flex items-center justify-between">
            <h3 className="zk-label flex items-center gap-1.5">
              <CheckCircle2 className="size-3 text-ok" />
              Accretion Zones ({previewHierarchy.zones.length})
            </h3>
            <span className="text-[11px] text-ink-3 zk-num">{previewHierarchy.archName}</span>
          </div>
          <div className="space-y-1.5">
            {previewHierarchy.zones.map((z, zIdx) => {
              const snowAU = +(2.7 * Math.sqrt(Math.max(1e-6, z.lum))).toFixed(3);
              const hzIn = +(0.95 * Math.sqrt(Math.max(1e-6, z.lum))).toFixed(3);
              const hzOut = +(1.67 * Math.sqrt(Math.max(1e-6, z.lum))).toFixed(3);
              return (
                <div
                  key={zIdx}
                  className="rounded-sm bg-surface-2/60 border border-line px-2.5 py-2 text-[11px] zk-num space-y-0.5"
                >
                  <div className="font-medium text-ink">{z.title}</div>
                  <div className="text-ink-2">
                    Disk {z.a_in}–{z.a_out} AU &middot; HZ{' '}
                    <span className="text-ok">{hzIn}–{hzOut}</span> &middot; Snow{' '}
                    <span className="text-signal">{snowAU}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </GlassDrawer>
  );
};
