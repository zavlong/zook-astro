/**
 * Zook Astro — Shared Three.js WebGPU Renderer Factory for React Three Fiber
 *
 * Uses `WebGPURenderer` from `three/webgpu`, which renders natively via WebGPU
 * when supported by the browser and automatically falls back to its WebGL2
 * backend using the exact same TSL (`three/tsl`) NodeMaterial shaders.
 */

import { WebGPURenderer } from 'three/webgpu';
import type { Renderer } from '@react-three/fiber';

export interface WebGPURendererOptions {
  antialias?: boolean;
  alpha?: boolean;
}

export function createWebGPURenderer(options: WebGPURendererOptions = {}) {
  return async (defaultProps: { canvas: HTMLCanvasElement | EventTarget }): Promise<Renderer> => {
    const renderer = new WebGPURenderer({
      canvas: defaultProps.canvas as HTMLCanvasElement,
      antialias: options.antialias ?? true,
      alpha: options.alpha ?? false,
      powerPreference: 'high-performance',
    });

    // Guard Three.js 0.174 WebGPURenderer.dispose() and _nodes.delete() against undefined
    // texture/device .destroy() and 'usedTimes' crashes when R3F unmounts a <Canvas>
    // mid-init or disposes child materials/geometries after renderer.dispose().
    const rAny = renderer as unknown as { _nodes?: { delete?: (o: unknown) => void } };
    const guardNodesDelete = () => {
      const nodes = rAny._nodes;
      if (nodes && typeof nodes.delete === 'function') {
        const origDelete = nodes.delete.bind(nodes);
        nodes.delete = (obj: unknown) => {
          try {
            origDelete(obj);
          } catch {
            // Ignore Three.js 0.174 late-dispose WeakMap 'usedTimes' crash
          }
        };
      }
    };

    const origDispose = renderer.dispose.bind(renderer);
    let isInitialized = false;
    let isDisposed = false;
    renderer.dispose = () => {
      if (isDisposed) return;
      isDisposed = true;
      guardNodesDelete();
      if (!isInitialized) return;
      try {
        origDispose();
      } catch {
        // Ignore Three.js 0.174 WebGPUBackend teardown race
      }
    };

    try {
      await renderer.init();
      isInitialized = true;
      guardNodesDelete();
    } catch (err) {
      isDisposed = true;
      throw err;
    }
    if (isDisposed) {
      try {
        origDispose();
      } catch {
        // Already torn down before init resolved
      }
    }
    return renderer as unknown as Renderer;
  };
}
