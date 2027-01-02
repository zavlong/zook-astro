import React from 'react';
import {
  Map as MapIcon,
  Globe,
  Mountain,
  Footprints,
  Layers,
  Download,
  Hexagon,
  SlidersHorizontal,
  PanelRight,
  Grid,
  Cloud,
  Wind,
  Sparkles,
} from 'lucide-react';
import {
  updateGraphicsSettings,
  useGraphicsSettings,
  type VolumetricSplatsMode,
} from '../../../../core/rendering/graphicsSettings';
import {
  SPLAT_COUNT_STEPS,
  formatSplatCount,
  resolveSplatBudget,
  splatCountToStepIndex,
  useSplatTelemetry,
} from '../../../../core/rendering/webgpu/splats';
import { useGpuBackend } from '../../../../core/rendering/webgpu/createWebGPURenderer';
import { formatLocalWindCompact } from '../../../../core/rendering/webgpu/planetGen';
import type { SurfacePointTelemetry } from '../data/surfaceModelData';
import {
  SURFACE_DISPLAY_LAYERS,
  SURFACE_OVERLAY_FLAGS,
  hasOverlayFlag,
  type SurfaceDisplayLayer,
} from '../surfaceGenMath';
import { Button, Popover, PopoverItem } from '../../../ui';

export type SurfaceDisplayMode = 'map' | 'globe' | 'overview' | 'first-person';

export interface SurfaceTopToolbarProps {
  displayMode: SurfaceDisplayMode;
  onChangeDisplayMode: (mode: SurfaceDisplayMode) => void;
  displayLayer: SurfaceDisplayLayer;
  onChangeDisplayLayer: (layer: SurfaceDisplayLayer) => void;
  cloudCoverage: number;
  defaultCloudCoverage: number;
  canAdjustClouds: boolean;
  onChangeCloudCoverage: (value: number) => void;
  overlayFlags: number;
  onToggleOverlayFlag: (flag: number) => void;
  onDownloadMap: () => void;
  drawerOpen: boolean;
  onToggleDrawer: () => void;
  currentTelemetry?: SurfacePointTelemetry | null;
}

export const SurfaceTopToolbar: React.FC<SurfaceTopToolbarProps> = ({
  displayMode,
  onChangeDisplayMode,
  displayLayer,
  onChangeDisplayLayer,
  cloudCoverage,
  defaultCloudCoverage,
  canAdjustClouds,
  onChangeCloudCoverage,
  overlayFlags,
  onToggleOverlayFlag,
  onDownloadMap,
  drawerOpen,
  onToggleDrawer,
  currentTelemetry,
}) => {
  const is2DOrGlobeMode = displayMode === 'map' || displayMode === 'globe';
  const cloudPct = Math.round(cloudCoverage * 100);
  const cloudsOn = cloudCoverage > 0.001;
  const hexActive = hasOverlayFlag(overlayFlags, SURFACE_OVERLAY_FLAGS.HEX_TILES);
  const gridActive = hasOverlayFlag(overlayFlags, SURFACE_OVERLAY_FLAGS.GRID);
  const climateFlowActive = hasOverlayFlag(overlayFlags, SURFACE_OVERLAY_FLAGS.CLIMATE_FLOW);
  const gfx = useGraphicsSettings();
  const gpu = useGpuBackend();
  const splatTel = useSplatTelemetry();
  const splatMode = gfx.volumetricSplats;
  const globeSplatMode = gfx.globeVolumetricSplats;
  const splatsActive = splatMode !== 'off' || globeSplatMode !== 'off';
  const splatBudget = resolveSplatBudget(gfx, gpu.backend);
  const splatStepIdx = splatCountToStepIndex(gfx.splatCountTarget);
  const gpuCapped = gpu.backend === 'webgpu' && (splatTel.deviceMaxSplats ?? 0) > 0 && gfx.splatCountTarget > (splatTel.deviceMaxSplats ?? 0);

  const handleToggleClouds = () => {
    onChangeCloudCoverage(cloudsOn ? 0 : Math.max(0.25, defaultCloudCoverage));
  };

  return (
    <div
      className="pointer-events-none absolute top-[var(--zk-hud-inset)] left-[var(--zk-hud-inset)] lg:left-[calc(var(--zk-hud-inset)+192px)] z-20 flex justify-center transition-[left,right] duration-[var(--zk-dur-3)] ease-[var(--zk-ease-out)]"
      style={{
        right: drawerOpen ? 'calc(420px + 2 * var(--zk-hud-inset))' : 'var(--zk-hud-inset)',
      }}
    >
      <div
        data-tour="surface-toolbar"
        className="pointer-events-auto zk-overlay-panel p-1 flex items-center gap-1 flex-nowrap whitespace-nowrap max-w-full overflow-visible"
      >
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={displayMode === 'map'}
          icon={<MapIcon />}
          onClick={() => onChangeDisplayMode('map')}
        >
          <span className="hidden lg:inline">Map</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={displayMode === 'globe'}
          icon={<Globe />}
          onClick={() => onChangeDisplayMode('globe')}
        >
          <span className="hidden lg:inline">Globe</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={displayMode === 'overview'}
          icon={<Mountain />}
          onClick={() => onChangeDisplayMode('overview')}
        >
          <span className="hidden lg:inline">Overview</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={displayMode === 'first-person'}
          icon={<Footprints />}
          onClick={() => onChangeDisplayMode('first-person')}
        >
          <span className="hidden lg:inline">First-Person</span>
        </Button>

        <div className="h-4 w-px bg-line mx-0.5 shrink-0" aria-hidden />
        <Popover
          label="Surface layers and overlays"
          align="end"
          width={236}
          trigger={({ toggle, triggerProps }) => (
            <Button
              variant="ghost"
              size="sm"
              icon={<SlidersHorizontal />}
              onClick={toggle}
              {...triggerProps}
            >
              <span className="hidden md:inline">Layers</span>
            </Button>
          )}
        >
          {(close) => (
            <div className="p-1 flex flex-col gap-0.5">
              <div className="px-2 py-1 zk-label">Surface Layer</div>
              {SURFACE_DISPLAY_LAYERS.map((l) => (
                <PopoverItem
                  key={l.id}
                  icon={<Layers className="size-3.5" />}
                  active={displayLayer === l.id}
                  onClick={() => {
                    onChangeDisplayLayer(l.id);
                    close();
                  }}
                >
                  {l.label}
                </PopoverItem>
              ))}

              <div className="my-1 border-t border-line" />
              <div className="px-2 py-1 zk-label">Overlays</div>

              {canAdjustClouds && (
                <div className="flex flex-col gap-1 pb-1">
                  <PopoverItem
                    icon={<Cloud className="size-3.5" />}
                    active={cloudsOn}
                    onClick={handleToggleClouds}
                  >
                    Clouds ({cloudsOn ? `${cloudPct}%` : 'Off'})
                  </PopoverItem>
                  <div className="px-2.5 flex items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={cloudPct}
                      aria-label="Cloud coverage"
                      onChange={(e) => onChangeCloudCoverage(Number(e.target.value) / 100)}
                      className="w-full h-1 accent-accent cursor-pointer"
                    />
                    <span className="font-mono text-[10px] text-ink-2 zk-num w-8 text-right">
                      {cloudPct}%
                    </span>
                  </div>
                </div>
              )}

              {is2DOrGlobeMode && (
                <>
                  <PopoverItem
                    icon={<Hexagon className="size-3.5" />}
                    active={hexActive}
                    onClick={() => onToggleOverlayFlag(SURFACE_OVERLAY_FLAGS.HEX_TILES)}
                  >
                    Hex Tiles
                  </PopoverItem>
                  <PopoverItem
                    icon={<Grid className="size-3.5" />}
                    active={gridActive}
                    onClick={() => onToggleOverlayFlag(SURFACE_OVERLAY_FLAGS.GRID)}
                  >
                    Lat / Lon Graticule
                  </PopoverItem>
                  <PopoverItem
                    icon={<Wind className="size-3.5" />}
                    active={climateFlowActive}
                    onClick={() => onToggleOverlayFlag(SURFACE_OVERLAY_FLAGS.CLIMATE_FLOW)}
                  >
                    Winds &amp; Currents
                  </PopoverItem>

                  <div className="my-1 border-t border-line" />
                  <PopoverItem
                    icon={<Download className="size-3.5" />}
                    onClick={() => {
                      onDownloadMap();
                      close();
                    }}
                  >
                    Export Map PNG
                  </PopoverItem>
                </>
              )}
            </div>
          )}
        </Popover>

        <div className="h-4 w-px bg-line mx-0.5 shrink-0" aria-hidden />

        <Popover
          label="Gaussian splatting controls"
          align="end"
          width={260}
          trigger={({ toggle, triggerProps }) => (
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={splatsActive}
              icon={<Sparkles className={splatsActive ? 'text-accent' : undefined} />}
              onClick={toggle}
              title="Configure Gaussian Splat mode, count (250k–20.0M), and size"
              {...triggerProps}
            >
              <span className="hidden md:inline">
                {!splatsActive
                  ? 'Splats'
                  : `Splats · ${formatSplatCount(gfx.splatCountTarget)}`}
              </span>
            </Button>
          )}
        >
          {() => (
            <div className="p-2 flex flex-col gap-2">
              <div className="zk-label">Ground Splats</div>
              <div className="grid grid-cols-3 gap-1">
                {([
                  { id: 'off', label: 'Classic' },
                  { id: 'hybrid', label: 'Hybrid' },
                  { id: 'full', label: 'Full' },
                ] as readonly { id: VolumetricSplatsMode; label: string }[]).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={splatMode === opt.id}
                    onClick={() => updateGraphicsSettings({ volumetricSplats: opt.id })}
                    className={`py-1 rounded-sm border font-mono text-[10px] uppercase tracking-[0.06em] cursor-pointer transition-colors ${
                      splatMode === opt.id
                        ? 'bg-accent/20 text-accent border-accent/55'
                        : 'bg-canvas/50 text-ink-2 border-line hover:text-ink hover:border-line-strong'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <div className="zk-label pt-0.5">Orbital Globe</div>
              <div className="grid grid-cols-3 gap-1">
                {([
                  { id: 'off', label: 'Classic' },
                  { id: 'hybrid', label: 'Hybrid' },
                  { id: 'full', label: 'Full' },
                ] as readonly { id: VolumetricSplatsMode; label: string }[]).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={globeSplatMode === opt.id}
                    onClick={() => updateGraphicsSettings({ globeVolumetricSplats: opt.id })}
                    className={`py-1 rounded-sm border font-mono text-[10px] uppercase tracking-[0.06em] cursor-pointer transition-colors ${
                      globeSplatMode === opt.id
                        ? 'bg-accent/20 text-accent border-accent/55'
                        : 'bg-canvas/50 text-ink-2 border-line hover:text-ink hover:border-line-strong'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-ink-3 leading-snug whitespace-normal">
                Globe defaults to Hybrid (crisp mountains + 3DGS clouds) independently of Ground.
              </p>
              <div className="border-t border-line pt-1.5 space-y-1">
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="text-ink-2">Splat Count</span>
                  <span className="font-mono text-accent zk-num">
                    {formatSplatCount(gfx.splatCountTarget)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={SPLAT_COUNT_STEPS.length - 1}
                  step={1}
                  value={splatStepIdx}
                  aria-label="Splat count"
                  onChange={(e) =>
                    updateGraphicsSettings({
                      splatCountTarget: SPLAT_COUNT_STEPS[Number(e.target.value)] ?? 500_000,
                    })
                  }
                  className="w-full h-1 accent-accent cursor-pointer"
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="text-ink-2">Splat Size</span>
                  <span className="font-mono text-ink zk-num">
                    {gfx.splatSizeScale.toFixed(2)}×
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={1.8}
                  step={0.05}
                  value={gfx.splatSizeScale}
                  aria-label="Splat size"
                  onChange={(e) => updateGraphicsSettings({ splatSizeScale: Number(e.target.value) })}
                  className="w-full h-1 accent-accent cursor-pointer"
                />
              </div>
              <div className="flex items-center justify-between text-[10.5px] py-0.5">
                <span className="text-ink-2">Local Wind (Climate)</span>
                <span className="font-mono text-ink zk-num">
                  {formatLocalWindCompact(currentTelemetry)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="text-ink-2">Depth of Field</span>
                <div className="inline-flex gap-1">
                  {([
                    { v: false, label: 'Off' },
                    { v: true, label: 'Subtle' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      aria-pressed={gfx.splatDof === opt.v}
                      onClick={() => updateGraphicsSettings({ splatDof: opt.v })}
                      className={`px-2 py-0.5 rounded-sm border font-mono text-[9.5px] uppercase tracking-[0.05em] cursor-pointer transition-colors ${
                        gfx.splatDof === opt.v
                          ? 'bg-accent/20 text-accent border-accent/55'
                          : 'bg-canvas/50 text-ink-2 border-line hover:text-ink hover:border-line-strong'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="border-t border-line pt-1.5 font-mono text-[9.5px] text-ink-3 flex flex-col gap-1">
                <div className="flex justify-between gap-1.5">
                  <span>Globe {formatSplatCount(splatBudget.globeSurfaceSplats)}</span>
                  <span>Clouds {formatSplatCount(splatBudget.globeCloudSplats)}</span>
                  <span>Sky {formatSplatCount(splatBudget.groundSkyCloudSplats)}</span>
                </div>
                {gpuCapped && (
                  <span className="text-amber-300/90 leading-tight whitespace-normal">
                    GPU cap: {formatSplatCount(splatTel.deviceMaxSplats ?? 0)} ({splatTel.deviceMaxStorageBindingMiB ?? 128} MiB buffer limit)
                  </span>
                )}
              </div>
            </div>
          )}
        </Popover>

        <Button
          variant="ghost"
          size="sm"
          aria-pressed={drawerOpen}
          icon={<PanelRight />}
          onClick={onToggleDrawer}
          title="Toggle planetary dossier drawer"
        >
          <span className="hidden md:inline">Dossier</span>
        </Button>
      </div>
    </div>
  );
};
