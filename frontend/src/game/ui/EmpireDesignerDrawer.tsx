/**
 * Zook Astro: Early Space Age — Empire Designer Floating Drawer
 *
 * Presets for real Year-2000 nations (USA, EU, RUS, CHN, JPN, IND) plus custom
 * Name, 3-letter Code, Emblem, Primary/Secondary map colors, and up to 2 compact
 * economic background traits. Pulls T_home / P_home directly from World Core.
 */

import { useState } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { cx } from '../../core/utils/cx';
import { EMPIRE_PRESETS, EMPIRE_TRAITS } from '../sim/designerCatalog';
import type { CustomEmpireSetup } from '../sim/initialState';
import type { EmpireEmblemId, EmpireTraitId, GameState } from '../sim/types';
import { EmpireEmblem } from './ResourceIcons';

const EMBLEMS: readonly EmpireEmblemId[] = [
  'eagle',
  'stars',
  'bear',
  'dragon',
  'sun',
  'chakra',
  'compass',
  'orbit',
];

const COLOR_SWATCHES = [
  '#4fa8ff',
  '#5b8cff',
  '#4fd6a2',
  '#f5b84c',
  '#fb923c',
  '#ef5350',
  '#f472b6',
  '#c084fc',
  '#38bdf8',
  '#f8fafc',
];

export interface EmpireDesignerDrawerProps {
  state: GameState;
  onApplyEmpire: (setup: Required<Omit<CustomEmpireSetup, 'presetId'>> & { presetId?: string }) => void;
  onStartNationCampaign: (setup: CustomEmpireSetup) => void;
}

export function EmpireDesignerDrawer({
  state,
  onApplyEmpire,
  onStartNationCampaign,
}: EmpireDesignerDrawerProps) {
  const player = state.factions.find((f) => f.isPlayer)!;
  const [presetId, setPresetId] = useState<string>(
    EMPIRE_PRESETS.some((p) => p.id === player.id) ? player.id : 'usa'
  );
  const [name, setName] = useState(player.name);
  const [shortName, setShortName] = useState(player.shortName);
  const [emblem, setEmblem] = useState<EmpireEmblemId>(player.emblem);
  const [colorHex, setColorHex] = useState(player.colorHex);
  const [secondaryColorHex, setSecondaryColorHex] = useState(player.secondaryColorHex);
  const [traits, setTraits] = useState<EmpireTraitId[]>([...player.traits]);

  const handleLoadPreset = (id: string) => {
    const preset = EMPIRE_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setPresetId(preset.id);
    setName(preset.name);
    setShortName(preset.shortName);
    setEmblem(preset.emblem);
    setColorHex(preset.colorHex);
    setSecondaryColorHex(preset.secondaryColorHex);
    setTraits([...preset.traits]);
  };

  const toggleTrait = (traitId: EmpireTraitId) => {
    setTraits((prev) => {
      if (prev.includes(traitId)) return prev.filter((t) => t !== traitId);
      if (prev.length >= 2) return [prev[1], traitId];
      return [...prev, traitId];
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Real Year-2000 Nation Presets */}
      <div className="space-y-1.5">
        <div className="zk-label">Year-2000 Nations</div>
        <div className="grid grid-cols-3 gap-1">
          {EMPIRE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handleLoadPreset(p.id)}
              className={cx(
                'flex items-center gap-1.5 px-2 h-8 rounded-sm border text-[11px] font-medium cursor-pointer transition-colors',
                presetId === p.id
                  ? 'border-accent/65 bg-accent/15 text-ink'
                  : 'border-line bg-fill-1 text-ink-2 hover:text-ink hover:bg-fill-2'
              )}
            >
              <EmpireEmblem emblem={p.emblem} color={p.colorHex} size={13} />
              <span className="font-mono text-[10px]">{p.shortName}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Live Preview Header */}
      <div
        className="flex items-center gap-2.5 p-2.5 rounded-sm border border-line"
        style={{
          background: `linear-gradient(125deg, ${colorHex}26 0%, rgb(6 10 18 / 0.9) 55%, ${secondaryColorHex}22 100%)`,
        }}
      >
        <div
          className="size-9 rounded-full flex items-center justify-center border-2 bg-[#060b16]"
          style={{ borderColor: colorHex }}
        >
          <EmpireEmblem emblem={emblem} color={colorHex} size={18} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-ink truncate">{name || 'Unnamed Nation'}</div>
          <div className="flex items-center gap-2 text-[10px] font-mono text-ink-2">
            <span>{shortName.toUpperCase().slice(0, 3) || 'NAT'}</span>
            <span className="text-ink-3">·</span>
            <span>
              T<sub>home</sub> {state.homeworldTempK} K
            </span>
            <span>
              P<sub>home</sub> {state.homeworldPressureBar.toFixed(2)} bar
            </span>
          </div>
        </div>
      </div>

      {/* Name & 3-letter Code */}
      <div className="grid grid-cols-[1fr_76px] gap-2">
        <label className="flex flex-col gap-1">
          <span className="zk-label">Nation Name</span>
          <input
            type="text"
            value={name}
            maxLength={28}
            onChange={(e) => setName(e.target.value)}
            className="h-8 px-2 rounded-sm bg-fill-1 border border-line text-[12px] text-ink focus:outline-none focus:border-signal"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="zk-label">Code</span>
          <input
            type="text"
            value={shortName}
            maxLength={3}
            onChange={(e) => setShortName(e.target.value.toUpperCase())}
            className="h-8 px-2 rounded-sm bg-fill-1 border border-line font-mono text-[12px] uppercase text-ink focus:outline-none focus:border-signal"
          />
        </label>
      </div>

      {/* Emblem Picker */}
      <div className="space-y-1">
        <div className="zk-label">Emblem</div>
        <div className="grid grid-cols-8 gap-1">
          {EMBLEMS.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setEmblem(id)}
              title={id}
              className={cx(
                'h-8 rounded-sm border flex items-center justify-center cursor-pointer transition-colors',
                emblem === id
                  ? 'border-accent bg-accent/18'
                  : 'border-line bg-fill-1 hover:bg-fill-2'
              )}
            >
              <EmpireEmblem emblem={id} color={emblem === id ? colorHex : '#94a3b8'} size={15} />
            </button>
          ))}
        </div>
      </div>

      {/* Primary & Secondary Colors */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <div className="zk-label">Primary Border</div>
          <div className="grid grid-cols-5 gap-1">
            {COLOR_SWATCHES.map((hex) => (
              <button
                key={`p-${hex}`}
                type="button"
                onClick={() => setColorHex(hex)}
                aria-label={`Primary color ${hex}`}
                style={{ backgroundColor: hex }}
                className={cx(
                  'h-5 rounded-[3px] border cursor-pointer transition-transform',
                  colorHex === hex ? 'border-white scale-110' : 'border-black/40 opacity-80 hover:opacity-100'
                )}
              />
            ))}
          </div>
        </div>
        <div className="space-y-1">
          <div className="zk-label">Secondary Bar</div>
          <div className="grid grid-cols-5 gap-1">
            {COLOR_SWATCHES.map((hex) => (
              <button
                key={`s-${hex}`}
                type="button"
                onClick={() => setSecondaryColorHex(hex)}
                aria-label={`Secondary color ${hex}`}
                style={{ backgroundColor: hex }}
                className={cx(
                  'h-5 rounded-[3px] border cursor-pointer transition-transform',
                  secondaryColorHex === hex ? 'border-white scale-110' : 'border-black/40 opacity-80 hover:opacity-100'
                )}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Compact Economic Background Traits (max 2) */}
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="zk-label">Economic Traits</span>
          <span className="font-mono text-[9.5px] text-ink-3">{traits.length}/2</span>
        </div>
        <div className="grid grid-cols-2 gap-1">
          {EMPIRE_TRAITS.map((t) => {
            const active = traits.includes(t.id);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => toggleTrait(t.id)}
                className={cx(
                  'flex flex-col items-start p-1.5 rounded-sm border text-left cursor-pointer transition-colors',
                  active
                    ? 'border-signal/60 bg-signal/15 text-ink'
                    : 'border-line bg-fill-1 text-ink-2 hover:bg-fill-2'
                )}
              >
                <span className="text-[10.5px] font-medium leading-tight">{t.label}</span>
                <span className="font-mono text-[9px] text-accent leading-tight mt-0.5">{t.statLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2 pt-2 border-t border-line">
        <Button
          size="sm"
          variant="primary"
          icon={<Check className="size-3.5" />}
          className="flex-1 justify-center"
          onClick={() =>
            onApplyEmpire({
              presetId,
              name: name.trim() || player.name,
              shortName: (shortName.trim() || player.shortName).toUpperCase().slice(0, 3),
              colorHex,
              secondaryColorHex,
              emblem,
              traits: traits.length > 0 ? traits : ['launch_heritage'],
            })
          }
        >
          Apply
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon={<RefreshCw className="size-3.5" />}
          onClick={() =>
            onStartNationCampaign({
              presetId,
              name: name.trim() || undefined,
              shortName: shortName.trim().toUpperCase().slice(0, 3) || undefined,
              colorHex,
              secondaryColorHex,
              emblem,
              traits,
            })
          }
          title="Start a new Year 2000 campaign as this nation"
        >
          New Run
        </Button>
      </div>
    </div>
  );
}
