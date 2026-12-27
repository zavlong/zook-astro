import React, { useMemo } from 'react';
import { Palette, Plus, RotateCcw, Snowflake, Sparkles, Trash2 } from 'lucide-react';
import {
  PlanetCustomPalette,
  RealisticPlanetBody,
  RealisticRingSystem,
} from '../../../core/data/starSystemData';
import { derivePlanetVisualPalette } from '../../../core/rendering/webgpu/planetGen/planetParamsBuilder';
import { Badge, Button } from '../../ui';
import {
  PLANET_COLOR_PALETTE_PRESETS,
  RING_CLASS_PRESETS,
  createRingSystemForPlanet,
  updateRingSystemForPlanet,
} from './systemEditorHelpers';

interface EditorPlanetRingsAppearanceProps {
  planetBody: RealisticPlanetBody;
  onUpdatePlanetField: <K extends keyof RealisticPlanetBody>(
    field: K,
    value: RealisticPlanetBody[K]
  ) => void;
  onReplacePlanet: (updatedPlanet: RealisticPlanetBody) => void;
}

type PaletteKey = keyof PlanetCustomPalette;

const SOLID_COLOR_FIELDS: Array<{ key: PaletteKey; label: string }> = [
  { key: 'landLowHex', label: 'Main Land' },
  { key: 'landHighHex', label: 'Highlands' },
  { key: 'oceanDeepHex', label: 'Deep Ocean' },
  { key: 'oceanShallowHex', label: 'Shallow Ocean' },
  { key: 'floraHex', label: 'Flora' },
  { key: 'iceHex', label: 'Polar Ice' },
  { key: 'cloudHex', label: 'Clouds' },
  { key: 'atmoHex', label: 'Atmosphere' },
];

const GIANT_COLOR_FIELDS: Array<{ key: PaletteKey; label: string }> = [
  { key: 'landLowHex', label: 'Primary Band' },
  { key: 'landHighHex', label: 'Dark Belt' },
  { key: 'oceanDeepHex', label: 'Light Zone' },
  { key: 'oceanShallowHex', label: 'Secondary Streak' },
  { key: 'cloudHex', label: 'Clouds / Haze' },
  { key: 'atmoHex', label: 'Atmosphere Rim' },
];

const ICE_CAP_PRESETS: Array<{ label: string; value: number }> = [
  { label: 'None 0%', value: 0 },
  { label: 'Small 15%', value: 0.15 },
  { label: 'Earth 35%', value: 0.35 },
  { label: 'Glacial 65%', value: 0.65 },
  { label: 'Snowball 100%', value: 1 },
];

export const EditorPlanetRingsAppearance: React.FC<EditorPlanetRingsAppearanceProps> = ({
  planetBody,
  onUpdatePlanetField,
  onReplacePlanet,
}) => {
  const resolvedPalette = useMemo(
    () => derivePlanetVisualPalette(planetBody),
    [planetBody]
  );

  const ringSystem: RealisticRingSystem | null = planetBody.ringSystem;
  const hasRings = Boolean(ringSystem || planetBody.rings);
  const customPalette = planetBody.customPalette ?? {};
  const hasColorOverrides = Object.keys(customPalette).length > 0;
  const isNoSurface = resolvedPalette.isNoSurface;
  const iceCapOverride =
    typeof planetBody.iceCapSize === 'number' && Number.isFinite(planetBody.iceCapSize)
      ? Math.max(0, Math.min(1, planetBody.iceCapSize))
      : null;

  const colorFields = isNoSurface ? GIANT_COLOR_FIELDS : SOLID_COLOR_FIELDS;

  const handleToggleRings = () => {
    if (hasRings) {
      onReplacePlanet({ ...planetBody, rings: null, ringSystem: null });
    } else {
      const next = createRingSystemForPlanet(planetBody);
      onReplacePlanet({ ...planetBody, rings: next.ringClass, ringSystem: next });
    }
  };

  const handleApplyRingPreset = (ringClass: string) => {
    const next = createRingSystemForPlanet(planetBody, ringClass);
    onReplacePlanet({ ...planetBody, rings: next.ringClass, ringSystem: next });
  };

  const handlePatchRing = (patch: Partial<RealisticRingSystem>) => {
    const base = ringSystem ?? createRingSystemForPlanet(planetBody);
    const next = updateRingSystemForPlanet(base, patch, planetBody.radiusEarth || 1.0);
    onReplacePlanet({ ...planetBody, rings: next.ringClass, ringSystem: next });
  };

  const handleColorChange = (key: PaletteKey, value: string) => {
    onUpdatePlanetField('customPalette', { ...customPalette, [key]: value });
  };

  const handleResetColor = (key: PaletteKey) => {
    const next: PlanetCustomPalette = { ...customPalette };
    delete next[key];
    onUpdatePlanetField('customPalette', Object.keys(next).length > 0 ? next : null);
  };

  return (
    <>
      <div className="space-y-4 rounded-xl border border-line bg-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="zk-label flex items-center gap-2 text-accent">
            <Sparkles className="h-4 w-4" />
            <span>Planetary Ring System</span>
            <Badge tone={hasRings ? 'accent' : 'neutral'} variant="soft">
              {hasRings ? 'Ringed' : 'No Rings'}
            </Badge>
          </div>
          <Button
            size="xs"
            variant={hasRings ? 'danger' : 'accent'}
            onClick={handleToggleRings}
            icon={hasRings ? <Trash2 className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
          >
            {hasRings ? 'Remove Rings' : 'Add Ring System'}
          </Button>
        </div>

        {hasRings && ringSystem ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={ringSystem.ringClass}
                onChange={(e) => handleApplyRingPreset(e.target.value)}
                className="flex-1 min-w-[200px] rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-mono text-ink focus:border-accent focus:outline-none"
              >
                {RING_CLASS_PRESETS.map((p) => (
                  <option key={p.ringClass} value={p.ringClass}>
                    {p.ringClass}
                  </option>
                ))}
              </select>
              <div className="flex flex-wrap gap-1">
                {RING_CLASS_PRESETS.map((p) => (
                  <Button
                    key={p.label}
                    size="xs"
                    variant={ringSystem.ringClass === p.ringClass ? 'accent' : 'secondary'}
                    onClick={() => handleApplyRingPreset(p.ringClass)}
                  >
                    {p.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="rounded-lg border border-line bg-surface p-3">
                <div className="flex items-center justify-between">
                  <span className="zk-label text-ink-dim">Inner Radius (Rp)</span>
                  <span className="zk-num text-[10px] text-ink-muted">
                    {ringSystem.innerRadiusKm.toLocaleString()} km
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="range"
                    min="1.10"
                    max="2.40"
                    step="0.02"
                    value={ringSystem.innerRadiusRp}
                    onChange={(e) => handlePatchRing({ innerRadiusRp: parseFloat(e.target.value) })}
                    className="flex-1 accent-accent"
                  />
                  <input
                    type="number"
                    min="1.10"
                    max="2.40"
                    step="0.02"
                    value={ringSystem.innerRadiusRp}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (!Number.isNaN(v)) handlePatchRing({ innerRadiusRp: v });
                    }}
                    className="zk-num w-16 rounded border border-line bg-panel px-2 py-1 text-xs text-ink focus:border-accent focus:outline-none"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-line bg-surface p-3">
                <div className="flex items-center justify-between">
                  <span className="zk-label text-ink-dim">Outer Radius (Rp)</span>
                  <span className="zk-num text-[10px] text-ink-muted">
                    {ringSystem.outerRadiusKm.toLocaleString()} km
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="range"
                    min="1.35"
                    max="3.50"
                    step="0.02"
                    value={ringSystem.outerRadiusRp}
                    onChange={(e) => handlePatchRing({ outerRadiusRp: parseFloat(e.target.value) })}
                    className="flex-1 accent-accent"
                  />
                  <input
                    type="number"
                    min="1.35"
                    max="3.50"
                    step="0.02"
                    value={ringSystem.outerRadiusRp}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (!Number.isNaN(v)) handlePatchRing({ outerRadiusRp: v });
                    }}
                    className="zk-num w-16 rounded border border-line bg-panel px-2 py-1 text-xs text-ink focus:border-accent focus:outline-none"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-line bg-surface p-3">
                <div className="flex items-center justify-between">
                  <span className="zk-label text-ink-dim">Optical Depth (τ)</span>
                  <span className="zk-num text-[10px] text-ink-muted">
                    {ringSystem.opticalDepth.toFixed(2)}
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="range"
                    min="0.02"
                    max="2.20"
                    step="0.02"
                    value={ringSystem.opticalDepth}
                    onChange={(e) => handlePatchRing({ opticalDepth: parseFloat(e.target.value) })}
                    className="flex-1 accent-accent"
                  />
                  <span className="zk-num w-12 text-right text-xs text-ink">
                    {ringSystem.opticalDepth.toFixed(2)}
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-line bg-surface p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="zk-label text-ink-dim">Ring Composition</span>
                <Badge tone="neutral" variant="soft">
                  {ringSystem.compositionLabel}
                </Badge>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {(
                  [
                    { field: 'iceFrac', label: 'Ice' },
                    { field: 'rockFrac', label: 'Silicate' },
                    { field: 'metalFrac', label: 'Metal' },
                  ] as const
                ).map(({ field, label }) => (
                  <div key={field} className="flex items-center gap-2">
                    <span className="w-14 text-[11px] font-mono text-ink-muted">{label}</span>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="1"
                      value={Math.round(ringSystem[field] * 100)}
                      onChange={(e) =>
                        handlePatchRing({ [field]: parseFloat(e.target.value) / 100 })
                      }
                      className="flex-1 accent-accent"
                    />
                    <span className="zk-num w-10 text-right text-[11px] text-ink">
                      {Math.round(ringSystem[field] * 100)}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-line bg-surface p-3 text-center text-xs font-mono text-ink-dim">
            No planetary rings configured. Click &ldquo;Add Ring System&rdquo; to attach icy, silicate, or dusty rings.
          </div>
        )}
      </div>

      <div className="space-y-4 rounded-xl border border-line bg-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="zk-label flex items-center gap-2 text-accent">
            <Palette className="h-4 w-4" />
            <span>Visual Appearance: Color Palette &amp; Ice Caps</span>
            {hasColorOverrides && (
              <Badge tone="accent" variant="soft">
                Custom Palette
              </Badge>
            )}
          </div>
          {hasColorOverrides && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => onUpdatePlanetField('customPalette', null)}
              icon={<RotateCcw className="h-3 w-3" />}
            >
              Reset All Colors
            </Button>
          )}
        </div>

        <div className="flex h-6 overflow-hidden rounded-lg border border-line">
          {colorFields.map(({ key, label }) => (
            <div
              key={`preview-${key}`}
              className="flex-1"
              style={{ backgroundColor: resolvedPalette[key] }}
              title={`${label}: ${resolvedPalette[key]}`}
            />
          ))}
        </div>

        <div className="space-y-1.5">
          <span className="zk-label text-ink-dim">Quick Palette Presets</span>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="xs"
              variant={!hasColorOverrides ? 'accent' : 'secondary'}
              onClick={() => onUpdatePlanetField('customPalette', null)}
            >
              Auto (Physics)
            </Button>
            {PLANET_COLOR_PALETTE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onUpdatePlanetField('customPalette', { ...preset.palette })}
                className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-2 py-1 text-[11px] font-mono text-ink-muted transition hover:border-accent hover:text-ink"
              >
                <span className="flex overflow-hidden rounded-sm border border-line/60">
                  <span className="h-2.5 w-2.5" style={{ backgroundColor: preset.palette.landLowHex }} />
                  <span className="h-2.5 w-2.5" style={{ backgroundColor: preset.palette.oceanShallowHex }} />
                  <span className="h-2.5 w-2.5" style={{ backgroundColor: preset.palette.floraHex }} />
                </span>
                <span>{preset.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
          {colorFields.map(({ key, label }) => {
            const isOverridden = Boolean(customPalette[key]);
            const effectiveHex = resolvedPalette[key];
            return (
              <div
                key={key}
                className={`flex items-center gap-2 rounded-lg border p-2 ${
                  isOverridden ? 'border-accent/60 bg-accent/10' : 'border-line bg-surface'
                }`}
              >
                <input
                  type="color"
                  value={effectiveHex}
                  onChange={(e) => handleColorChange(key, e.target.value)}
                  className="h-7 w-7 flex-shrink-0 cursor-pointer rounded border border-line bg-transparent p-0"
                  title={`Set ${label} color`}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[10px] font-mono uppercase tracking-wider text-ink-dim">
                    {label}
                  </div>
                  <div className="zk-num text-[11px] text-ink">{effectiveHex}</div>
                </div>
                {isOverridden && (
                  <button
                    type="button"
                    onClick={() => handleResetColor(key)}
                    className="rounded p-1 text-ink-dim transition hover:bg-panel hover:text-ink"
                    title={`Reset ${label} to auto`}
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="space-y-2.5 rounded-lg border border-line bg-surface p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="zk-label flex items-center gap-2 text-ink">
              <Snowflake className="h-3.5 w-3.5 text-sky-400" />
              <span>Polar Ice Cap Size</span>
              <Badge tone={iceCapOverride === null ? 'neutral' : 'accent'} variant="soft">
                {isNoSurface
                  ? 'N/A (Envelope)'
                  : iceCapOverride === null
                  ? 'Auto (Climate)'
                  : `${Math.round(iceCapOverride * 100)}%`}
              </Badge>
            </div>
            {iceCapOverride !== null && !isNoSurface && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => onUpdatePlanetField('iceCapSize', null)}
                icon={<RotateCcw className="h-3 w-3" />}
              >
                Reset to Auto
              </Button>
            )}
          </div>

          {isNoSurface ? (
            <div className="text-[11px] font-mono text-ink-dim">
              Gas giants and supercritical envelopes have no solid surface for polar ice caps.
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  value={Math.round((iceCapOverride ?? 0.35) * 100)}
                  onChange={(e) =>
                    onUpdatePlanetField('iceCapSize', +(parseFloat(e.target.value) / 100).toFixed(2))
                  }
                  className="flex-1 accent-accent"
                />
                <span className="zk-num w-14 text-right text-xs text-ink">
                  {iceCapOverride === null ? 'Auto' : `${Math.round(iceCapOverride * 100)}%`}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ICE_CAP_PRESETS.map((preset) => (
                  <Button
                    key={preset.label}
                    size="xs"
                    variant={
                      iceCapOverride !== null && Math.abs(iceCapOverride - preset.value) < 0.01
                        ? 'accent'
                        : 'secondary'
                    }
                    onClick={() => onUpdatePlanetField('iceCapSize', preset.value)}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
};
