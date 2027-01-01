import React from 'react';
import {
  Gauge,
  Monitor,
  Mountain,
  RotateCcw,
  SlidersHorizontal,
  X,
  Footprints,
  Cloud,
} from 'lucide-react';
import {
  GRAPHICS_PRESETS,
  applyGraphicsPreset,
  resetGraphicsSettings,
  updateGraphicsSettings,
  useGraphicsSettings,
  type CloudsQualityName,
  type GraphicsPresetId,
  type TerrainDetailTierName,
  type TextureResolutionTierName,
  type VolumetricSplatsMode,
  type WaterQualityName,
} from '../../core/rendering/graphicsSettings';
import {
  SPLAT_COUNT_STEPS,
  formatSplatCount,
  resolveSplatBudget,
  splatCountToStepIndex,
  useSplatTelemetry,
} from '../../core/rendering/webgpu/splats';
import { useGpuBackend, useGpuFps } from '../../core/rendering/webgpu/createWebGPURenderer';

export interface GraphicsSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

const PRESET_LIST: readonly { id: GraphicsPresetId; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'ultra', label: 'Ultra' },
];

const TEX_OPTIONS: readonly { value: TextureResolutionTierName; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Med' },
  { value: 'high', label: 'High' },
  { value: 'ultra', label: 'Ultra' },
];

const TERRAIN_OPTIONS: readonly { value: TerrainDetailTierName; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Med' },
  { value: 'high', label: 'High' },
  { value: 'ultra', label: 'Ultra' },
];

const CLOUD_OPTIONS: readonly { value: CloudsQualityName; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'low', label: 'Low' },
  { value: 'high', label: 'High' },
];

const WATER_OPTIONS: readonly { value: WaterQualityName; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'high', label: 'High' },
];

const SPLAT_OPTIONS: readonly { value: VolumetricSplatsMode; label: string }[] = [
  { value: 'off', label: 'Classic' },
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'full', label: 'Full' },
];

function SegmentedRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-[11.5px] text-ink-2">{label}</span>
      <div className="inline-flex rounded-sm border border-line bg-canvas/55 p-0.5 gap-0.5">
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(opt.value)}
              className={`px-2 py-0.5 rounded-[3px] font-mono text-[10.5px] uppercase tracking-[0.06em] transition-colors cursor-pointer ${
                active
                  ? 'bg-accent/20 text-accent border border-accent/45'
                  : 'text-ink-3 hover:text-ink border border-transparent hover:bg-fill-2'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SliderRow({
  label,
  valueText,
  min,
  max,
  step,
  value,
  ariaLabel,
  onChange,
}: {
  label: string;
  valueText: string;
  min: number;
  max: number;
  step: number;
  value: number;
  ariaLabel: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="py-1.5 space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] text-ink-2">{label}</span>
        <span className="font-mono text-[11px] text-ink zk-num">{valueText}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={ariaLabel}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-1.5 accent-accent cursor-pointer rounded-full bg-fill-3"
      />
    </div>
  );
}

function SectionTitle({ icon, title }: { icon: React.ReactNode; title: string }) {
  return (
    <div className="flex items-center gap-1.5 pt-1 pb-1 border-b border-line/70 text-[10px] font-mono uppercase tracking-[0.16em] text-ink-3">
      <span className="text-signal">{icon}</span>
      {title}
    </div>
  );
}

function SplatBudgetHint({ settings }: { settings: ReturnType<typeof useGraphicsSettings> }) {
  const gpu = useGpuBackend();
  const tel = useSplatTelemetry();
  const budget = resolveSplatBudget(settings, gpu.backend);
  const capped = gpu.backend === 'webgpu' && (tel.deviceMaxSplats ?? 0) > 0 && settings.splatCountTarget > (tel.deviceMaxSplats ?? 0);
  return (
    <div className="text-[10.5px] font-mono text-ink-3 pb-1 leading-snug space-y-0.5">
      <p>
        {gpu.backend === 'webgl2' ? 'WebGL2 cap' : 'WebGPU'}:{' '}
        <span className="text-signal">{formatSplatCount(capped ? (tel.deviceMaxSplats ?? 0) : budget.surfaceSplatBudget)}</span> surface ·{' '}
        <span className="text-signal">{formatSplatCount(budget.groundSkyCloudSplats)}</span> sky ·{' '}
        <span className="text-signal">{formatSplatCount(budget.globeSurfaceSplats)}</span> globe ·{' '}
        <span className="text-ink-2">~{budget.vramEstimateMb} MB</span>
      </p>
      {capped && (
        <p className="text-[10px] text-amber-300/90">
          Active GPU buffer limit caps splats at {formatSplatCount(tel.deviceMaxSplats ?? 0)} ({tel.deviceMaxStorageBindingMiB ?? 128} MiB binding).
        </p>
      )}
    </div>
  );
}

/**
 * Compact live rolling FPS overlay pill rendered when `settings.showFpsCounter` is enabled.
 */
export function FpsOverlayPill() {
  const settings = useGraphicsSettings();
  const fpsSnap = useGpuFps(400);
  if (!settings.showFpsCounter) return null;
  const hasSamples = fpsSnap.samples > 0 && fpsSnap.fps > 0;
  return (
    <div
      className="zk-night pointer-events-none fixed bottom-[60px] left-3 z-40 inline-flex items-center gap-2 rounded-sm border border-line/80 bg-canvas/75 backdrop-blur-md px-2.5 py-1 font-mono text-[10.5px] zk-num text-ink shadow-sm"
      aria-live="off"
    >
      <Gauge className="size-3 text-accent" aria-hidden />
      <span className={hasSamples && fpsSnap.fps >= 45 ? 'text-emerald-400' : hasSamples && fpsSnap.fps >= 25 ? 'text-amber-300' : 'text-ink-2'}>
        {hasSamples ? `${Math.round(fpsSnap.fps)} FPS` : '-- FPS'}
      </span>
      {hasSamples && <span className="text-ink-3">{fpsSnap.frameMs.toFixed(1)} ms</span>}
    </div>
  );
}

/**
 * Interactive translucent Graphics & Display Settings dialog.
 * Opened from the top-bar Settings button or by pressing `Esc`.
 * Every slider/toggle applies live to active WebGPU & WebGL2 views behind the dialog.
 */
export function GraphicsSettingsModal({ open, onClose }: GraphicsSettingsModalProps) {
  const settings = useGraphicsSettings();
  const fpsSnap = useGpuFps(400);

  if (!open) return null;

  const deviceDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const effDpr =
    settings.resolutionScale <= 1.0
      ? settings.resolutionScale
      : Math.min(deviceDpr, settings.resolutionScale);

  return (
    <div
      className="zk-night fixed inset-0 z-50 flex items-center justify-center bg-canvas/50 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Graphics & Display Settings"
        onClick={(e) => e.stopPropagation()}
        className="zk-overlay-panel w-full max-w-[460px] max-h-[88vh] flex flex-col rounded-md border border-line-strong bg-canvas/85 backdrop-blur-xl shadow-2xl text-ink overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-line/80">
          <div className="flex items-center gap-2.5 min-w-0">
            <SlidersHorizontal className="size-4 text-accent shrink-0" aria-hidden />
            <div className="min-w-0">
              <h2 className="font-display text-[13px] font-semibold uppercase tracking-[0.14em] text-ink leading-none">
                Graphics Settings
              </h2>
              <p className="mt-1 font-mono text-[10px] text-ink-3 truncate">
                Changes apply live · Press{' '}
                <kbd className="px-1 rounded-xs border border-line-strong text-[9.5px] text-ink-2">Esc</kbd>{' '}
                to close
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1 rounded-xs border border-line bg-canvas/60 px-1.5 py-0.5 font-mono text-[10px] zk-num text-ink-2">
              <Gauge className="size-3 text-signal" aria-hidden />
              {fpsSnap.samples > 0 ? `${Math.round(fpsSnap.fps)} FPS` : '-- FPS'}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close graphics settings"
              className="size-7 inline-flex items-center justify-center rounded-sm border border-transparent hover:border-line hover:bg-fill-2 text-ink-2 hover:text-ink transition-colors cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="overflow-y-auto px-4 py-3 space-y-4">
          {/* Quality Presets */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-ink-3">
                Quality Preset
              </span>
              {settings.preset === 'custom' && (
                <span className="px-1.5 py-0.5 rounded-xs border border-accent/40 bg-accent/10 font-mono text-[9.5px] uppercase tracking-[0.1em] text-accent">
                  Custom
                </span>
              )}
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {PRESET_LIST.map((p) => {
                const active = settings.preset === p.id;
                const spec = GRAPHICS_PRESETS[p.id];
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={active}
                    title={`Scale ${Math.round(spec.resolutionScale * 100)}% · LOD ${spec.lodDistanceScale}× · Props ${Math.round(spec.propDensity * 100)}%`}
                    onClick={() => applyGraphicsPreset(p.id)}
                    className={`py-1.5 rounded-sm border font-mono text-[11px] uppercase tracking-[0.08em] transition-colors cursor-pointer ${
                      active
                        ? 'bg-accent/20 text-accent border-accent/55 shadow-glow-solar'
                        : 'bg-canvas/45 text-ink-2 border-line hover:border-line-strong hover:text-ink hover:bg-fill-2'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Display & Textures */}
          <div className="space-y-1">
            <SectionTitle icon={<Monitor className="size-3" />} title="Display & Textures" />
            <SliderRow
              label="Render Resolution Scale"
              ariaLabel="Render resolution scale"
              valueText={`${Math.round(settings.resolutionScale * 100)}% (DPR ${effDpr.toFixed(2)})`}
              min={0.5}
              max={2.0}
              step={0.05}
              value={settings.resolutionScale}
              onChange={(v) => updateGraphicsSettings({ resolutionScale: v })}
            />
            <SegmentedRow
              label="Texture Resolution"
              value={settings.textureResolution}
              options={TEX_OPTIONS}
              onChange={(v) => updateGraphicsSettings({ textureResolution: v })}
            />
          </div>

          {/* Level of Detail & World Props */}
          <div className="space-y-1">
            <SectionTitle icon={<Mountain className="size-3" />} title="Level of Detail & World Props" />
            <SliderRow
              label="LOD Distance Scale"
              ariaLabel="LOD distance scale"
              valueText={`${settings.lodDistanceScale.toFixed(2)}×`}
              min={0.4}
              max={2.0}
              step={0.05}
              value={settings.lodDistanceScale}
              onChange={(v) => updateGraphicsSettings({ lodDistanceScale: v })}
            />
            <SliderRow
              label="Prop & Foliage Density"
              ariaLabel="Prop and foliage density"
              valueText={settings.propDensity <= 0.001 ? 'Off' : `${Math.round(settings.propDensity * 100)}%`}
              min={0.0}
              max={1.5}
              step={0.05}
              value={settings.propDensity}
              onChange={(v) => updateGraphicsSettings({ propDensity: v })}
            />
            <SegmentedRow
              label="Terrain Surface Detail"
              value={settings.terrainDetail}
              options={TERRAIN_OPTIONS}
              onChange={(v) => updateGraphicsSettings({ terrainDetail: v })}
            />
          </div>

          {/* Atmosphere & Environment */}
          <div className="space-y-1">
            <SectionTitle icon={<Cloud className="size-3" />} title="Atmosphere & Environment" />
            <SegmentedRow
              label="Volumetric Clouds"
              value={settings.cloudsQuality}
              options={CLOUD_OPTIONS}
              onChange={(v) => updateGraphicsSettings({ cloudsQuality: v })}
            />
            <SegmentedRow
              label="Water Shading"
              value={settings.waterQuality}
              options={WATER_OPTIONS}
              onChange={(v) => updateGraphicsSettings({ waterQuality: v })}
            />
            <SegmentedRow
              label="Gaussian Splatting"
              value={settings.volumetricSplats}
              options={SPLAT_OPTIONS}
              onChange={(v) => updateGraphicsSettings({ volumetricSplats: v })}
            />
            {settings.volumetricSplats !== 'off' && (
              <>
                <SliderRow
                  label="Splat Count Budget"
                  ariaLabel="Splat count budget"
                  valueText={`${formatSplatCount(settings.splatCountTarget)} splats`}
                  min={0}
                  max={SPLAT_COUNT_STEPS.length - 1}
                  step={1}
                  value={splatCountToStepIndex(settings.splatCountTarget)}
                  onChange={(idx) =>
                    updateGraphicsSettings({
                      splatCountTarget: SPLAT_COUNT_STEPS[Math.round(idx)] ?? 500_000,
                    })
                  }
                />
                <SliderRow
                  label="Splat Size / Crispness"
                  ariaLabel="Splat size scale"
                  valueText={`${settings.splatSizeScale.toFixed(2)}×`}
                  min={0.5}
                  max={1.8}
                  step={0.05}
                  value={settings.splatSizeScale}
                  onChange={(v) => updateGraphicsSettings({ splatSizeScale: v })}
                />
                <SliderRow
                  label="Wind Strength"
                  ariaLabel="Wind strength"
                  valueText={`${settings.windStrength.toFixed(2)}×`}
                  min={0.0}
                  max={1.8}
                  step={0.05}
                  value={settings.windStrength}
                  onChange={(v) => updateGraphicsSettings({ windStrength: v })}
                />
                <SegmentedRow
                  label="Depth of Field"
                  value={settings.splatDof ? 'subtle' : 'off'}
                  options={[
                    { value: 'off', label: 'Off' },
                    { value: 'subtle', label: 'Subtle' },
                  ]}
                  onChange={(v) => updateGraphicsSettings({ splatDof: v === 'subtle' })}
                />
                <SplatBudgetHint settings={settings} />
              </>
            )}
            <div className="flex items-center justify-between gap-3 py-1.5">
              <span className="text-[11.5px] text-ink-2">Show Live FPS Counter</span>
              <button
                type="button"
                role="switch"
                aria-checked={settings.showFpsCounter}
                onClick={() => updateGraphicsSettings({ showFpsCounter: !settings.showFpsCounter })}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                  settings.showFpsCounter
                    ? 'bg-accent/35 border-accent/60'
                    : 'bg-fill-2 border-line'
                }`}
              >
                <span
                  className={`inline-block size-3.5 rounded-full bg-ink transition-transform ${
                    settings.showFpsCounter ? 'translate-x-4 bg-accent' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* First-Person Movement */}
          <div className="space-y-1">
            <SectionTitle icon={<Footprints className="size-3" />} title="First-Person Controls" />
            <SliderRow
              label="Walk Speed"
              ariaLabel="First-person walk speed"
              valueText={`${settings.walkSpeedScale.toFixed(2)}×`}
              min={0.5}
              max={2.0}
              step={0.05}
              value={settings.walkSpeedScale}
              onChange={(v) => updateGraphicsSettings({ walkSpeedScale: v })}
            />
            <SliderRow
              label="Mouse Look Sensitivity"
              ariaLabel="Mouse look sensitivity"
              valueText={`${settings.mouseSensitivity.toFixed(2)}×`}
              min={0.4}
              max={2.0}
              step={0.05}
              value={settings.mouseSensitivity}
              onChange={(v) => updateGraphicsSettings({ mouseSensitivity: v })}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-t border-line/80 bg-canvas/55">
          <button
            type="button"
            onClick={() => resetGraphicsSettings()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm border border-line hover:border-line-strong hover:bg-fill-2 font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-2 hover:text-ink transition-colors cursor-pointer"
          >
            <RotateCcw className="size-3" />
            Reset Defaults
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded-sm border border-accent/55 bg-accent/20 hover:bg-accent/30 font-mono text-[10.5px] uppercase tracking-[0.08em] text-accent transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
