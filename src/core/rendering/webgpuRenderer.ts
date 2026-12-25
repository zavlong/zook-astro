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

const patchedTargets = new WeakSet<object>();

function safeTry(fn: () => void): void {
  try {
    fn();
  } catch {
    // Ignore Three.js 0.174 WebGPU/WebGL2 backend teardown races
  }
}

function wrapDeleteMethod(target: unknown): void {
  if (!target || typeof target !== 'object' || patchedTargets.has(target)) return;
  const obj = target as { delete?: (item: unknown) => unknown };
  if (typeof obj.delete !== 'function') return;
  patchedTargets.add(target);
  const origDelete = obj.delete.bind(obj);
  obj.delete = (item: unknown) => {
    try {
      return origDelete(item);
    } catch {
      // Ignore Three.js 0.174 late-dispose WeakMap 'usedTimes' / undefined crashes
      return undefined;
    }
  };
}

/**
 * Patches Three.js 0.174 WebGPURenderer internals against known teardown/disposal crashes:
 * - `WebGPUAttributeUtils.destroyAttribute()` calling `data.buffer.destroy()` when `data?.buffer` is undefined
 * - `WebGPUTextureUtils.destroyTexture()` / `destroySampler()` on missing backend entries
 * - Late `_nodes.delete()`, `_attributes.delete()`, and `_textures.delete()` WeakMap races
 * Idempotent per object via WeakSet.
 */
export function patchWebGPURendererGuards(renderer: WebGPURenderer): void {
  const rAny = renderer as unknown as {
    _nodes?: object;
    _attributes?: object;
    _textures?: object;
    backend?: {
      get?: (item: unknown) => Record<string, unknown> | undefined;
      delete?: (item: unknown) => unknown;
      destroyAttribute?: (attr: unknown) => void;
      destroyTexture?: (tex: unknown) => void;
      destroySampler?: (tex: unknown) => void;
      attributeUtils?: {
        _getBufferAttribute?: (attr: unknown) => unknown;
        destroyAttribute?: (attr: unknown) => void;
      };
      textureUtils?: {
        destroyTexture?: (tex: unknown) => void;
        destroySampler?: (tex: unknown) => void;
      };
    };
  };

  wrapDeleteMethod(rAny._nodes);
  wrapDeleteMethod(rAny._attributes);
  wrapDeleteMethod(rAny._textures);

  const backend = rAny.backend;
  if (!backend || typeof backend !== 'object') return;

  const attrUtils = backend.attributeUtils;
  if (attrUtils && typeof attrUtils === 'object' && !patchedTargets.has(attrUtils)) {
    if (typeof attrUtils.destroyAttribute === 'function') {
      patchedTargets.add(attrUtils);
      const origDestroyAttribute = attrUtils.destroyAttribute.bind(attrUtils);
      attrUtils.destroyAttribute = (attr: unknown) => {
        const resolved =
          typeof attrUtils._getBufferAttribute === 'function'
            ? attrUtils._getBufferAttribute(attr)
            : attr;
        const data = backend.get?.(resolved);
        if (!data || !data.buffer) {
          safeTry(() => backend.delete?.(attr));
          return;
        }
        try {
          origDestroyAttribute(attr);
        } catch {
          safeTry(() => backend.delete?.(attr));
        }
      };
    }
  }

  const texUtils = backend.textureUtils;
  if (texUtils && typeof texUtils === 'object' && !patchedTargets.has(texUtils)) {
    patchedTargets.add(texUtils);
    if (typeof texUtils.destroyTexture === 'function') {
      const origDestroyTexture = texUtils.destroyTexture.bind(texUtils);
      texUtils.destroyTexture = (tex: unknown) => {
        const texData = backend.get?.(tex);
        if (!texData) {
          safeTry(() => backend.delete?.(tex));
          return;
        }
        try {
          origDestroyTexture(tex);
        } catch {
          safeTry(() => backend.delete?.(tex));
        }
      };
    }
    if (typeof texUtils.destroySampler === 'function') {
      const origDestroySampler = texUtils.destroySampler.bind(texUtils);
      texUtils.destroySampler = (tex: unknown) => {
        const texData = backend.get?.(tex);
        if (!texData) {
          safeTry(() => backend.delete?.(tex));
          return;
        }
        try {
          origDestroySampler(tex);
        } catch {
          safeTry(() => backend.delete?.(tex));
        }
      };
    }
  }

  if (!patchedTargets.has(backend)) {
    patchedTargets.add(backend);
    if (typeof backend.destroyAttribute === 'function') {
      const origBackendDestroyAttr = backend.destroyAttribute.bind(backend);
      backend.destroyAttribute = (attr: unknown) => {
        if (!backend.attributeUtils) return;
        safeTry(() => origBackendDestroyAttr(attr));
      };
    }
    if (typeof backend.destroyTexture === 'function') {
      const origBackendDestroyTex = backend.destroyTexture.bind(backend);
      backend.destroyTexture = (tex: unknown) => {
        if (!backend.textureUtils) return;
        safeTry(() => origBackendDestroyTex(tex));
      };
    }
    if (typeof backend.destroySampler === 'function') {
      const origBackendDestroySampler = backend.destroySampler.bind(backend);
      backend.destroySampler = (tex: unknown) => {
        if (!backend.textureUtils) return;
        safeTry(() => origBackendDestroySampler(tex));
      };
    }
  }
}

export function createWebGPURenderer(options: WebGPURendererOptions = {}) {
  return async (defaultProps: { canvas: HTMLCanvasElement | EventTarget }): Promise<Renderer> => {
    const renderer = new WebGPURenderer({
      canvas: defaultProps.canvas as HTMLCanvasElement,
      antialias: options.antialias ?? true,
      alpha: options.alpha ?? false,
      powerPreference: 'high-performance',
    });

    const origDispose = renderer.dispose.bind(renderer);
    let isInitialized = false;
    let isDisposed = false;
    renderer.dispose = () => {
      if (isDisposed) return;
      isDisposed = true;
      patchWebGPURendererGuards(renderer);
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
      patchWebGPURendererGuards(renderer);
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
