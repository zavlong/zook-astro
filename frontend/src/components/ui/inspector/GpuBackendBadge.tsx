import React from 'react';
import { Badge } from '../Badge';
import { useGpuBackend, useGpuFps } from '../../../core/rendering/webgpu';
import { cx } from '../../../core/utils/cx';

export interface GpuBackendBadgeProps {
  className?: string;
  /** Optional viewport-local backend override so secondary canvases cannot mask this view. */
  backendOverride?: 'webgpu' | 'webgl2' | null;
}

/**
 * Compact GPU backend telemetry badge (DESIGN_SYSTEM.md §13).
 * Renders active WebGPU vs WebGL2 fallback status and live rolling FPS in the
 * bottom-right HUD slot.
 */
export const GpuBackendBadge: React.FC<GpuBackendBadgeProps> = React.memo(({ className, backendOverride }) => {
  const globalInfo = useGpuBackend();
  const backend = backendOverride ?? globalInfo.backend;
  const isFallback = backendOverride ? backendOverride !== 'webgpu' : globalInfo.isFallback;
  const error = globalInfo.error;
  const fpsSnap = useGpuFps(500);
  const showFps = fpsSnap.samples >= 5 && fpsSnap.fps > 0;
  const roundedFps = Math.round(fpsSnap.fps);

  if (backend === 'initializing') {
    return (
      <Badge
        tone="neutral"
        variant="soft"
        dot
        data-testid="gpu-backend-badge"
        className={cx('zk-overlay-panel', className)}
      >
        GPU Init
      </Badge>
    );
  }

  if (backend === 'error') {
    return (
      <Badge
        tone="danger"
        variant="soft"
        dot
        data-testid="gpu-backend-badge"
        title={error ? `GPU Backend Error: ${error}` : 'GPU Backend Error'}
        className={cx('zk-overlay-panel', className)}
      >
        GPU Error
      </Badge>
    );
  }

  return (
    <Badge
      tone={backend === 'webgpu' ? 'ok' : 'warn'}
      variant="outline"
      dot
      data-testid="gpu-backend-badge"
      title={
        backend === 'webgpu'
          ? `Active renderer: WebGPU (WGSL)${showFps ? ` — ${fpsSnap.fps.toFixed(1)} FPS (${fpsSnap.frameMs.toFixed(1)} ms)` : ''}`
          : isFallback
            ? `Active renderer: WebGL2 (automatic fallback)${error ? ` — ${error}` : ''}${showFps ? ` — ${fpsSnap.fps.toFixed(1)} FPS` : ''}`
            : `Active renderer: WebGL2${showFps ? ` — ${fpsSnap.fps.toFixed(1)} FPS` : ''}`
      }
      className={cx('zk-overlay-panel', className)}
    >
      <span>{backend === 'webgpu' ? 'WebGPU' : 'WebGL2'}</span>
      {showFps && (
        <span className="zk-num text-ink-2"> · {roundedFps} FPS</span>
      )}
    </Badge>
  );
});

GpuBackendBadge.displayName = 'GpuBackendBadge';
