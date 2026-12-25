import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Plus, Trash2 } from 'lucide-react';
import { CELESTIAL_CLASSES, type CelestialBody } from '../../types/architect';
import { Button, Select, TextField } from '../ui';

const MOON_CLASS_OPTIONS = [
  { value: 'pc_barren_cold', label: 'Cold Barren' },
  { value: 'pc_frozen', label: 'Frozen' },
  { value: 'pc_molten', label: 'Molten' },
  { value: 'pc_continental', label: 'Continental' },
  { value: 'pc_toxic', label: 'Toxic' },
];

const BODY_CLASS_OPTIONS = CELESTIAL_CLASSES.map((c) => ({
  value: c.value,
  label: c.label,
}));

export interface ArchitectBodiesListProps {
  bodies: CelestialBody[];
  onSortByAU: () => void;
  onAddBody: (type?: string) => void;
  onUpdateBody: (index: number, patch: Partial<CelestialBody>) => void;
  onRemoveBody: (index: number) => void;
  onMoveBody: (index: number, delta: number) => void;
  onAddMoon: (bodyIndex: number) => void;
  onRemoveMoon: (bodyIndex: number, moonIndex: number) => void;
  onAddSubMoon: (bodyIndex: number, moonIndex: number) => void;
  onRemoveSubMoon: (bodyIndex: number, moonIndex: number, subMoonIndex: number) => void;
}

export const ArchitectBodiesList: React.FC<ArchitectBodiesListProps> = React.memo(
  ({
    bodies,
    onSortByAU,
    onAddBody,
    onUpdateBody,
    onRemoveBody,
    onMoveBody,
    onAddMoon,
    onRemoveMoon,
    onAddSubMoon,
    onRemoveSubMoon,
  }) => {
    return (
      <section className="flex flex-col gap-3 pt-4 border-t border-line">
        <div className="flex items-center justify-between gap-2">
          <h3 className="zk-label">
            System Bodies (<span className="zk-num">{bodies.length}</span>)
          </h3>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="xs" icon={<ArrowUpDown />} onClick={onSortByAU}>
              Sort AU
            </Button>
            <Button variant="secondary" size="xs" icon={<Plus />} onClick={() => onAddBody('pc_continental')}>
              Planet
            </Button>
            <Button variant="ghost" size="xs" icon={<Plus />} onClick={() => onAddBody('belt')}>
              Belt
            </Button>
          </div>
        </div>

        <div className="divide-y divide-line">
          {bodies.map((body, bIndex) => {
            const isBelt = body.type === 'belt';
            return (
              <div key={body.id || bIndex} className="py-3 flex flex-col gap-2">
                <div className="flex items-end gap-1.5">
                  <span className="zk-num text-[11px] text-ink-3 pb-1.5 w-5">#{bIndex + 1}</span>
                  <TextField
                    label="Body name"
                    size="sm"
                    value={body.name}
                    onChange={(e) => onUpdateBody(bIndex, { name: e.target.value })}
                    className="flex-1"
                  />
                  <Button
                    variant="ghost"
                    size="xs"
                    iconOnly
                    icon={<ArrowUp />}
                    disabled={bIndex === 0}
                    onClick={() => onMoveBody(bIndex, -1)}
                    aria-label="Move body inward"
                  />
                  <Button
                    variant="ghost"
                    size="xs"
                    iconOnly
                    icon={<ArrowDown />}
                    disabled={bIndex === bodies.length - 1}
                    onClick={() => onMoveBody(bIndex, 1)}
                    aria-label="Move body outward"
                  />
                  <Button
                    variant="danger"
                    size="xs"
                    iconOnly
                    icon={<Trash2 />}
                    onClick={() => onRemoveBody(bIndex)}
                    aria-label="Delete body"
                  />
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  <TextField
                    label="SMA (AU)"
                    size="sm"
                    type="number"
                    step="0.05"
                    value={body.sma}
                    onChange={(e) => onUpdateBody(bIndex, { sma: parseFloat(e.target.value) || 0.1 })}
                  />
                  <TextField
                    label="Size"
                    size="sm"
                    type="number"
                    value={body.size}
                    onChange={(e) => onUpdateBody(bIndex, { size: parseFloat(e.target.value) || 10 })}
                  />
                  <Select
                    label="Class"
                    size="sm"
                    options={BODY_CLASS_OPTIONS}
                    value={body.type}
                    onChange={(type) => onUpdateBody(bIndex, { type })}
                    className="col-span-2"
                  />
                </div>

                {!isBelt && (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <label className="flex items-center gap-1.5 cursor-pointer text-xs text-ink-2">
                      <input
                        type="checkbox"
                        checked={!!body.ring}
                        onChange={(e) => onUpdateBody(bIndex, { ring: e.target.checked })}
                        className="accent-accent"
                      />
                      Planetary ring
                    </label>
                    <Button variant="ghost" size="xs" icon={<Plus />} onClick={() => onAddMoon(bIndex)}>
                      Moon ({body.moons?.length || 0})
                    </Button>
                  </div>
                )}

                {!isBelt && body.moons && body.moons.length > 0 && (
                  <div className="pl-3 border-l border-line-strong flex flex-col gap-2 mt-1">
                    {body.moons.map((moon, mIndex) => (
                      <div key={moon.id || mIndex} className="flex flex-col gap-1.5 pt-1">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            aria-label="Moon name"
                            value={moon.name}
                            onChange={(e) => {
                              const updatedMoons = body.moons.map((m, i) =>
                                i === mIndex ? { ...m, name: e.target.value } : m
                              );
                              onUpdateBody(bIndex, { moons: updatedMoons });
                            }}
                            className="flex-1 h-6 px-2 rounded-xs border border-line-strong bg-surface-2 text-xs text-ink"
                          />
                          <Button
                            variant="ghost"
                            size="xs"
                            icon={<Plus />}
                            onClick={() => onAddSubMoon(bIndex, mIndex)}
                          >
                            Sub ({moon.moons?.length || 0})
                          </Button>
                          <Button
                            variant="danger"
                            size="xs"
                            iconOnly
                            icon={<Trash2 />}
                            onClick={() => onRemoveMoon(bIndex, mIndex)}
                            aria-label="Remove moon"
                          />
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          <TextField
                            label="Size"
                            size="sm"
                            type="number"
                            value={moon.size}
                            onChange={(e) => {
                              const updatedMoons = body.moons.map((m, i) =>
                                i === mIndex ? { ...m, size: parseFloat(e.target.value) || 5 } : m
                              );
                              onUpdateBody(bIndex, { moons: updatedMoons });
                            }}
                          />
                          <TextField
                            label="Δr"
                            size="sm"
                            type="number"
                            step="0.5"
                            value={moon.dist}
                            onChange={(e) => {
                              const updatedMoons = body.moons.map((m, i) =>
                                i === mIndex ? { ...m, dist: parseFloat(e.target.value) || 3 } : m
                              );
                              onUpdateBody(bIndex, { moons: updatedMoons });
                            }}
                          />
                          <Select
                            label="Class"
                            size="sm"
                            options={MOON_CLASS_OPTIONS}
                            value={moon.type}
                            onChange={(type) => {
                              const updatedMoons = body.moons.map((m, i) =>
                                i === mIndex ? { ...m, type } : m
                              );
                              onUpdateBody(bIndex, { moons: updatedMoons });
                            }}
                          />
                        </div>

                        {moon.moons && moon.moons.length > 0 && (
                          <div className="pl-2.5 border-l border-line flex flex-col gap-1">
                            {moon.moons.map((subMoon, smIndex) => (
                              <div key={subMoon.id || smIndex} className="flex items-center gap-1.5 text-[11px]">
                                <input
                                  type="text"
                                  aria-label="Sub-moon name"
                                  value={subMoon.name}
                                  onChange={(e) => {
                                    const updatedMoons = body.moons.map((m, i) =>
                                      i === mIndex
                                        ? {
                                            ...m,
                                            moons: m.moons.map((sm, j) =>
                                              j === smIndex ? { ...sm, name: e.target.value } : sm
                                            ),
                                          }
                                        : m
                                    );
                                    onUpdateBody(bIndex, { moons: updatedMoons });
                                  }}
                                  className="flex-1 h-6 px-1.5 rounded-xs border border-line bg-surface-2 text-[11px] font-mono text-ink"
                                />
                                <span className="zk-num text-ink-3">Sz {subMoon.size}</span>
                                <Button
                                  variant="danger"
                                  size="xs"
                                  iconOnly
                                  icon={<Trash2 />}
                                  onClick={() => onRemoveSubMoon(bIndex, mIndex, smIndex)}
                                  aria-label="Remove sub-moon"
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  }
);
