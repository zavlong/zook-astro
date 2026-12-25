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
    await renderer.init();
    return renderer as unknown as Renderer;
  };
}
