import React from 'react';
import { Badge } from '../Badge';
import { useGpuBackend } from '../../../core/rendering/webgpu';
import { cx } from '../../../core/utils/cx';

export interface GpuBackendBadgeProps {
  className?: string;
}

/**
 * Compact GPU backend telemetry badge (DESIGN_SYSTEM.md §13).
 * Renders active WebGPU vs WebGL2 fallback status in the bottom-right HUD slot.
 */
export const GpuBackendBadge: React.FC<GpuBackendBadgeProps> = React.memo(({ className }) => {
  const { backend, isFallback } = useGpuBackend();

  if (backend === 'initializing') {
    return (
      <Badge tone="neutral" variant="soft" dot className={cx('zk-overlay-panel', className)}>
        GPU Init
      </Badge>
    );
  }

  if (backend === 'error') {
    return (
      <Badge tone="danger" variant="soft" dot className={cx('zk-overlay-panel', className)}>
        GPU Error
      </Badge>
    );
  }

  return (
    <Badge
      tone={backend === 'webgpu' ? 'ok' : 'warn'}
      variant="outline"
      dot
      title={
        backend === 'webgpu'
          ? 'Active renderer: WebGPU (WGSL)'
          : isFallback
            ? 'Active renderer: WebGL2 (automatic fallback)'
            : 'Active renderer: WebGL2'
      }
      className={cx('zk-overlay-panel', className)}
    >
      {backend === 'webgpu' ? 'WebGPU' : 'WebGL2'}
    </Badge>
  );
});

GpuBackendBadge.displayName = 'GpuBackendBadge';
