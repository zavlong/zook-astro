import React from 'react';
import type { ArchitectSystem } from '../../types/architect';
import { Select, TextField } from '../ui';

const HIERARCHY_OPTIONS = [
  { value: 'single' as const, label: 'Single Star' },
  { value: 'circumbinary' as const, label: 'Circumbinary (P-Type)' },
  { value: 's_type_binary' as const, label: 'S-Type Binary' },
];

const PRIMARY_STAR_OPTIONS = [
  { value: 'pc_g_star', label: 'G-Type Yellow' },
  { value: 'pc_m_star', label: 'M-Type Red Dwarf' },
  { value: 'pc_k_star', label: 'K-Type Orange' },
  { value: 'pc_f_star', label: 'F-Type White' },
  { value: 'pc_a_star', label: 'A-Type Luminous' },
  { value: 'pc_b_star', label: 'B-Type Blue Giant' },
  { value: 'pc_white_dwarf', label: 'White Dwarf' },
  { value: 'pc_neutron_star', label: 'Neutron Star' },
  { value: 'pc_black_hole', label: 'Black Hole' },
];

const COMPANION_STAR_OPTIONS = [
  { value: 'pc_k_star', label: 'K-Type Orange' },
  { value: 'pc_m_star', label: 'M-Type Red' },
  { value: 'pc_white_dwarf', label: 'White Dwarf' },
  { value: 'pc_g_star', label: 'G-Type Yellow' },
  { value: 'pc_a_star', label: 'A-Type White' },
];

export interface ArchitectSystemEditorProps {
  system: ArchitectSystem;
  onChange: React.Dispatch<React.SetStateAction<ArchitectSystem>>;
}

export const ArchitectSystemEditor: React.FC<ArchitectSystemEditorProps> = React.memo(
  ({ system, onChange }) => {
    return (
      <>
        <section className="flex flex-col gap-3 pt-4 border-t border-line">
          <h3 className="zk-label">System Configuration</h3>
          <div className="grid grid-cols-2 gap-2">
            <TextField
              label="Initializer ID"
              size="sm"
              value={system.id}
              onChange={(e) => onChange((prev) => ({ ...prev, id: e.target.value }))}
            />
            <Select
              label="Hierarchy"
              size="sm"
              options={HIERARCHY_OPTIONS}
              value={system.hierarchy}
              onChange={(hierarchy) => onChange((prev) => ({ ...prev, hierarchy }))}
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <TextField
              label="Primary star"
              size="sm"
              value={system.star.name}
              onChange={(e) =>
                onChange((prev) => ({ ...prev, star: { ...prev.star, name: e.target.value } }))
              }
            />
            <Select
              label="Class"
              size="sm"
              options={PRIMARY_STAR_OPTIONS}
              value={system.star.class}
              onChange={(cls) =>
                onChange((prev) => ({ ...prev, star: { ...prev.star, class: cls } }))
              }
            />
            <TextField
              label="Size"
              size="sm"
              type="number"
              value={system.star.size}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  star: { ...prev.star, size: parseFloat(e.target.value) || 20 },
                }))
              }
            />
          </div>

          {system.hierarchy !== 'single' && system.star2 && (
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-line">
              <TextField
                label="Companion"
                size="sm"
                value={system.star2.name}
                onChange={(e) =>
                  onChange((prev) => ({ ...prev, star2: { ...prev.star2!, name: e.target.value } }))
                }
              />
              <Select
                label="Class"
                size="sm"
                options={COMPANION_STAR_OPTIONS}
                value={system.star2.class}
                onChange={(cls) =>
                  onChange((prev) => ({ ...prev, star2: { ...prev.star2!, class: cls } }))
                }
              />
              <TextField
                label="Size"
                size="sm"
                type="number"
                value={system.star2.size}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    star2: { ...prev.star2!, size: parseFloat(e.target.value) || 16 },
                  }))
                }
              />
              <TextField
                label="Separation"
                size="sm"
                type="number"
                value={system.star2.dist || 14}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    star2: { ...prev.star2!, dist: parseFloat(e.target.value) || 14 },
                  }))
                }
              />
            </div>
          )}
        </section>

        <section className="flex flex-col gap-3 pt-4 border-t border-line">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="zk-label">Coordinate Scaling</h3>
            <span className="zk-num text-[10px] text-ink-3">
              r = {system.scaling.scale}·a^{system.scaling.exponent} + {system.scaling.offset}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <TextField
              label="Scale"
              size="sm"
              type="number"
              value={system.scaling.scale}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  scaling: { ...prev.scaling, scale: parseFloat(e.target.value) || 50 },
                }))
              }
            />
            <TextField
              label="Exponent"
              size="sm"
              type="number"
              step="0.05"
              value={system.scaling.exponent}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  scaling: { ...prev.scaling, exponent: parseFloat(e.target.value) || 0.667 },
                }))
              }
            />
            <TextField
              label="Offset"
              size="sm"
              type="number"
              value={system.scaling.offset}
              onChange={(e) =>
                onChange((prev) => ({
                  ...prev,
                  scaling: { ...prev.scaling, offset: parseFloat(e.target.value) || 0 },
                }))
              }
            />
          </div>
        </section>
      </>
    );
  }
);
