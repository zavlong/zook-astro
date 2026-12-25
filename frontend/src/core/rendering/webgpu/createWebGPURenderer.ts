/**
 * Zook Astro — Unified WebGPU Renderer Factory & GPU Backend Telemetry Store
 *
 * Initializes Three.js `WebGPURenderer` (with automatic WebGL2 fallback when
 * `navigator.gpu` is unavailable or adapter creation fails) and exposes a
 * lightweight `useGpuBackend()` pub/sub hook for the HUD status badge
 * reserved in `docs/DESIGN_SYSTEM.md` §13.
 */

import { useEffect, useState, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { highpModelNormalViewMatrix, highpModelViewMatrix } from 'three/tsl';
import type { WebGPURendererParameters } from 'three/src/renderers/webgpu/WebGPURenderer.js';
import type { GLProps, Renderer as R3FRenderer } from '@react-three/fiber';

type R3FAsyncGLFactory = Extract<GLProps, (defaultProps: never) => Promise<R3FRenderer>>;
export type R3FDefaultGLProps = Parameters<R3FAsyncGLFactory>[0];

export type GpuBackendKind = 'webgpu' | 'webgl2' | 'initializing' | 'error';

export interface GpuBackendInfo {
  backend: GpuBackendKind;
  isFallback: boolean;
  error?: string;
}

const DEFAULT_BACKEND_INFO: GpuBackendInfo = {
  backend: 'initializing',
  isFallback: false,
};

let currentBackendInfo: GpuBackendInfo = DEFAULT_BACKEND_INFO;
const backendListeners = new Set<() => void>();

export function getGpuBackendInfo(): GpuBackendInfo {
  return currentBackendInfo;
}

export function setGpuBackendInfo(next: GpuBackendInfo): void {
  if (
    currentBackendInfo.backend === next.backend &&
    currentBackendInfo.isFallback === next.isFallback &&
    currentBackendInfo.error === next.error
  ) {
    return;
  }
  currentBackendInfo = next;
  backendListeners.forEach((listener) => listener());
}

export function resetGpuBackendInfo(): void {
  setGpuBackendInfo(DEFAULT_BACKEND_INFO);
}

export function subscribeGpuBackend(listener: () => void): () => void {
  backendListeners.add(listener);
  return () => {
    backendListeners.delete(listener);
  };
}

export interface GpuFpsSnapshot {
  fps: number;
  frameMs: number;
  samples: number;
  updatedAt: number;
}

const FPS_WINDOW = 30;
const frameDeltas = new Float64Array(FPS_WINDOW);
let fpsHead = 0;
let fpsCount = 0;
let fpsSumMs = 0;
let lastFrameTs = 0;

const fpsSnapshot: GpuFpsSnapshot = {
  fps: 0,
  frameMs: 0,
  samples: 0,
  updatedAt: 0,
};

declare global {
  interface Window {
    __zookFps?: GpuFpsSnapshot;
  }
}

/**
 * Records a completed GPU frame timestamp into the zero-allocation rolling
 * 30-frame FPS probe and updates `window.__zookFps` for live QA inspection.
 */
export function recordGpuFrame(nowMs?: number): void {
  const ts =
    typeof nowMs === 'number'
      ? nowMs
      : typeof performance !== 'undefined'
        ? performance.now()
        : Date.now();

  if (lastFrameTs > 0) {
    const dt = ts - lastFrameTs;
    // Ignore huge tab-background pauses (> 2000ms) or non-positive timestamps
    if (dt > 0 && dt < 2000) {
      if (fpsCount === FPS_WINDOW) {
        fpsSumMs -= frameDeltas[fpsHead];
      } else {
        fpsCount++;
      }
      frameDeltas[fpsHead] = dt;
      fpsSumMs += dt;
      fpsHead = (fpsHead + 1) % FPS_WINDOW;

      const avgMs = fpsSumMs / fpsCount;
      fpsSnapshot.frameMs = Math.round(avgMs * 100) / 100;
      fpsSnapshot.fps = avgMs > 0 ? Math.round((1000 / avgMs) * 10) / 10 : 0;
      fpsSnapshot.samples = fpsCount;
      fpsSnapshot.updatedAt = ts;

      if (typeof window !== 'undefined') {
        window.__zookFps = fpsSnapshot;
      }
    }
  }
  lastFrameTs = ts;
}

export function getGpuFps(): GpuFpsSnapshot {
  return { ...fpsSnapshot };
}

export function useGpuFps(pollMs = 500): GpuFpsSnapshot {
  const [snap, setSnap] = useState<GpuFpsSnapshot>(() => getGpuFps());

  useEffect(() => {
    const id = setInterval(() => {
      const next = getGpuFps();
      setSnap((prev) =>
        Math.round(prev.fps) === Math.round(next.fps) && prev.samples === next.samples
          ? prev
          : next
      );
    }, pollMs);
    return () => clearInterval(id);
  }, [pollMs]);

  return snap;
}

export function resetGpuFps(): void {
  frameDeltas.fill(0);
  fpsHead = 0;
  fpsCount = 0;
  fpsSumMs = 0;
  lastFrameTs = 0;
  fpsSnapshot.fps = 0;
  fpsSnapshot.frameMs = 0;
  fpsSnapshot.samples = 0;
  fpsSnapshot.updatedAt = 0;
  if (typeof window !== 'undefined') {
    window.__zookFps = fpsSnapshot;
  }
}

export const DEFAULT_MAX_DPR = 1.5;

export function getDefaultPixelRatio(): number {
  if (typeof window === 'undefined') return 1;
  return Math.min(window.devicePixelRatio || 1, DEFAULT_MAX_DPR);
}

/**
 * React hook subscribed to the active renderer backend (`"webgpu"` | `"webgl2"`).
 * Intended for the BOTTOM-RIGHT HUD badge slot in `docs/DESIGN_SYSTEM.md` §13.
 */
export function useGpuBackend(): GpuBackendInfo {
  return useSyncExternalStore(
    subscribeGpuBackend,
    getGpuBackendInfo,
    getGpuBackendInfo
  );
}

/**
 * Safe runtime check for WebGPU API availability (SSR / Node / jsdom safe).
 */
export function detectWebGPUSupport(): boolean {
  if (typeof navigator === 'undefined') return false;
  return 'gpu' in navigator && Boolean((navigator as Navigator & { gpu?: unknown }).gpu);
}

/**
 * Inspects an initialized `WebGPURenderer` instance to determine whether it
 * bound a native WebGPU backend or fell back to WebGL2.
 */
export function resolveRendererBackend(renderer: WebGPURenderer): 'webgpu' | 'webgl2' {
  const backend = renderer.backend as { isWebGPUBackend?: boolean } | undefined;
  return backend?.isWebGPUBackend === true ? 'webgpu' : 'webgl2';
}

export interface CreateWebGPURendererOptions {
  canvas?: HTMLCanvasElement;
  antialias?: boolean;
  alpha?: boolean;
  depth?: boolean;
  stencil?: boolean;
  logarithmicDepthBuffer?: boolean;
  powerPreference?: GPUPowerPreference;
  forceWebGL?: boolean;
  highPrecisionModelView?: boolean;
  toneMapping?: THREE.ToneMapping;
  toneMappingExposure?: number;
  pixelRatio?: number;
  width?: number;
  height?: number;
  onBackendReady?: (backend: 'webgpu' | 'webgl2') => void;
}

export interface ManagedWebGPURenderer {
  renderer: WebGPURenderer;
  backend: 'webgpu' | 'webgl2';
  resize: (width: number, height: number, camera?: THREE.PerspectiveCamera) => void;
  dispose: () => void;
}

function buildRendererParams(
  options: CreateWebGPURendererOptions,
  forceWebGLOverride?: boolean
): WebGPURendererParameters {
  return {
    canvas: options.canvas,
    antialias: options.antialias ?? true,
    alpha: options.alpha ?? false,
    depth: options.depth ?? true,
    stencil: options.stencil ?? false,
    logarithmicDepthBuffer: options.logarithmicDepthBuffer ?? false,
    powerPreference: options.powerPreference ?? 'high-performance',
    forceWebGL: forceWebGLOverride ?? options.forceWebGL ?? false,
  };
}

/**
 * Configures `WebGPURenderer.nodes` to compute `modelViewMatrix` and
 * `modelNormalViewMatrix` in IEEE-754 Float64 on the CPU before GPU upload,
 * eliminating Float32 cancellation jitter when zoomed tightly onto distant bodies.
 */
export function configureHighPrecisionModelView(
  renderer: { nodes?: { modelViewMatrix?: unknown; modelNormalViewMatrix?: unknown } },
  enabled = true
): void {
  if (!renderer.nodes) return;
  renderer.nodes.modelViewMatrix = enabled ? highpModelViewMatrix : null;
  renderer.nodes.modelNormalViewMatrix = enabled ? highpModelNormalViewMatrix : null;
}

function applyRendererDefaults(
  renderer: WebGPURenderer,
  options: CreateWebGPURendererOptions
): void {
  configureHighPrecisionModelView(
    renderer as unknown as { nodes?: { modelViewMatrix?: unknown; modelNormalViewMatrix?: unknown } },
    options.highPrecisionModelView !== false
  );
  renderer.toneMapping = options.toneMapping ?? THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = options.toneMappingExposure ?? 1.0;

  if (typeof options.pixelRatio === 'number') {
    renderer.setPixelRatio(options.pixelRatio);
  } else if (typeof window !== 'undefined') {
    renderer.setPixelRatio(getDefaultPixelRatio());
  }

  if (typeof options.width === 'number' && typeof options.height === 'number') {
    renderer.setSize(options.width, options.height, false);
  }
}

interface PatchedWebGPUBackend {
  get?: (key: unknown) => { buffer?: { destroy?: () => void } } | undefined;
  delete?: (key: unknown) => void;
  attributeUtils?: {
    destroyAttribute?: (attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => void;
    _getBufferAttribute?: (
      attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute
    ) => unknown;
    __zookDisposePatched?: boolean;
  };
}

/**
 * Guards `three@0.174.0`'s `WebGPUAttributeUtils.destroyAttribute`, which
 * unconditionally invokes `data.buffer.destroy()` and deletes `attribute`
 * instead of the underlying `InterleavedBuffer`. Prevents
 * `TypeError: Cannot read properties of undefined (reading 'destroy')` on
 * partial/already-destroyed attributes or R3F idle disposal after unmount.
 */
export function patchWebGPUAttributeDisposal(renderer: { backend?: unknown }): void {
  const backend = renderer.backend as PatchedWebGPUBackend | undefined;
  const attributeUtils = backend?.attributeUtils;
  if (
    !backend ||
    !attributeUtils ||
    typeof attributeUtils.destroyAttribute !== 'function' ||
    attributeUtils.__zookDisposePatched
  ) {
    return;
  }

  const origDestroyAttribute = attributeUtils.destroyAttribute.bind(attributeUtils);
  attributeUtils.destroyAttribute = (
    attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute
  ) => {
    const bufferKey =
      typeof attributeUtils._getBufferAttribute === 'function'
        ? attributeUtils._getBufferAttribute(attribute)
        : attribute;
    const data = backend.get?.(bufferKey);
    if (!data || !data.buffer) {
      backend.delete?.(attribute);
      if (bufferKey !== attribute) {
        backend.delete?.(bufferKey);
      }
      return;
    }

    origDestroyAttribute(attribute);
    if (bufferKey !== attribute) {
      backend.delete?.(bufferKey);
    }
  };
  attributeUtils.__zookDisposePatched = true;
}

/**
 * Creates and asynchronously initializes a `WebGPURenderer` (calling `await renderer.init()`).
 * Automatically falls back to WebGL2 if WebGPU adapter initialization fails, updates
 * the global `useGpuBackend()` store, and returns resize/dispose helpers.
 */
export async function createWebGPURenderer(
  canvasOrOptions: HTMLCanvasElement | CreateWebGPURendererOptions = {}
): Promise<ManagedWebGPURenderer> {
  const options: CreateWebGPURendererOptions =
    typeof HTMLCanvasElement !== 'undefined' && canvasOrOptions instanceof HTMLCanvasElement
      ? { canvas: canvasOrOptions }
      : (canvasOrOptions as CreateWebGPURendererOptions);

  let renderer = new WebGPURenderer(buildRendererParams(options));
  applyRendererDefaults(renderer, options);

  try {
    await renderer.init();
  } catch (primaryErr) {
    if (options.forceWebGL) {
      const msg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
      setGpuBackendInfo({ backend: 'error', isFallback: true, error: msg });
      throw primaryErr;
    }

    try {
      renderer.dispose();
    } catch {
      // Ignore cleanup errors on partially initialized renderer
    }

    renderer = new WebGPURenderer(buildRendererParams(options, true));
    applyRendererDefaults(renderer, options);
    try {
      await renderer.init();
    } catch (fallbackErr) {
      const msg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
      setGpuBackendInfo({ backend: 'error', isFallback: true, error: msg });
      throw fallbackErr;
    }
  }

  patchWebGPUAttributeDisposal(renderer);

  // Instrument renderer.render() with the lightweight rolling FPS probe
  // so both R3F `<WebGPUCanvas>` scenes and imperative WebGPU loops publish `window.__zookFps`.
  const origRender = renderer.render.bind(renderer);
  renderer.render = ((...args: Parameters<typeof renderer.render>) => {
    const res = origRender(...args);
    recordGpuFrame();
    return res;
  }) as typeof renderer.render;

  const backend = resolveRendererBackend(renderer);
  setGpuBackendInfo({
    backend,
    isFallback: backend !== 'webgpu',
  });
  options.onBackendReady?.(backend);

  const resize = (width: number, height: number, camera?: THREE.PerspectiveCamera) => {
    const safeW = Math.max(1, width);
    const safeH = Math.max(1, height);
    if (camera) {
      camera.aspect = safeW / safeH;
      camera.updateProjectionMatrix();
    }
    renderer.setSize(safeW, safeH, false);
  };

  let disposed = false;
  const origRendererDispose = renderer.dispose.bind(renderer);
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    try {
      renderer.setAnimationLoop(null);
    } catch {
      // Safe no-op if animation loop wasn't started
    }
    try {
      origRendererDispose();
    } catch (err) {
      // Guard against partial-teardown WebGPU/WebGL2 backend disposal errors
      // (e.g. StrictMode double-unmount or already-lost device) without crashing UI.
      if (
        !(err instanceof TypeError) ||
        !/destroy|undefined|null/i.test(err.message)
      ) {
        throw err;
      }
    }
  };

  // Make `renderer.dispose()` itself idempotent so R3F unmount + StrictMode
  // `isActive` cancellation cannot double-dispose the same WebGPURenderer.
  renderer.dispose = dispose;

  return { renderer, backend, resize, dispose };
}

export interface R3FWebGPUFactoryOptions {
  antialias?: boolean;
  alpha?: boolean;
  powerPreference?: GPUPowerPreference;
  forceWebGL?: boolean;
  highPrecisionModelView?: boolean;
  logarithmicDepthBuffer?: boolean;
  toneMapping?: THREE.ToneMapping;
  toneMappingExposure?: number;
  onBackendReady?: (backend: 'webgpu' | 'webgl2') => void;
  /** Optional guard returning false if the hosting React component already unmounted. */
  isActive?: () => boolean;
}

/**
 * Builds an async `gl` factory for `@react-three/fiber` `<Canvas gl={...} />`.
 * R3F v9 natively awaits `Promise<Renderer>` returned from `gl`.
 */
export function createR3FWebGPUGLFactory(
  options: R3FWebGPUFactoryOptions = {}
): (defaultProps: R3FDefaultGLProps) => Promise<R3FRenderer> {
  return async (defaultProps: R3FDefaultGLProps): Promise<R3FRenderer> => {
    const canvas = defaultProps.canvas as HTMLCanvasElement;
    const managed = await createWebGPURenderer({
      canvas,
      antialias: options.antialias ?? defaultProps.antialias ?? true,
      alpha: options.alpha ?? defaultProps.alpha ?? true,
      depth: defaultProps.depth ?? true,
      stencil: defaultProps.stencil ?? false,
      logarithmicDepthBuffer:
        options.logarithmicDepthBuffer ?? defaultProps.logarithmicDepthBuffer ?? false,
      powerPreference: options.powerPreference ?? 'high-performance',
      forceWebGL: options.forceWebGL ?? false,
      highPrecisionModelView: options.highPrecisionModelView,
      toneMapping: options.toneMapping ?? THREE.ACESFilmicToneMapping,
      toneMappingExposure: options.toneMappingExposure ?? 1.0,
      onBackendReady: (backend) => {
        if (!options.isActive || options.isActive()) {
          options.onBackendReady?.(backend);
        }
      },
    });

    if (options.isActive && !options.isActive()) {
      managed.dispose();
    }

    return managed.renderer as unknown as R3FRenderer;
  };
}
