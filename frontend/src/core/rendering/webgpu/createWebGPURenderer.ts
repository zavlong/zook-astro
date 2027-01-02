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
import {
  computeEffectivePixelRatio,
  getGraphicsSettings,
  subscribeGraphicsSettings,
} from '../graphicsSettings';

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
  return computeEffectivePixelRatio(getGraphicsSettings(), window.devicePixelRatio || 1);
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

const SAFE_OPTIONAL_FEATURES: readonly GPUFeatureName[] = [
  'depth-clip-control',
  'depth32float-stencil8',
  'texture-compression-bc',
  'texture-compression-etc2',
  'texture-compression-astc',
  'indirect-first-instance',
  'shader-f16',
  'rg11b10ufloat-renderable',
  'bgra8unorm-storage',
  'float32-filterable',
];

let sharedWebGPUDevicePromise: Promise<GPUDevice | null> | null = null;
let sharedWebGPUDeviceError: string | null = null;

/**
 * Resets the singleton shared `GPUDevice` cache (for tests or manual recovery).
 */
export function resetSharedWebGPUDevice(): void {
  sharedWebGPUDevicePromise = null;
  sharedWebGPUDeviceError = null;
}

/**
 * Acquires the single app-wide WebGPU `GPUDevice` shared across all `<WebGPUCanvas>`
 * viewports and `sharedPlanetGpu.ts` compute pipelines, avoiding `three@0.174.0`'s
 * `GPUDevice` leak on unmount. Automatically resets on `device.lost`.
 */
export function acquireSharedWebGPUDevice(
  powerPreference: GPUPowerPreference = 'high-performance'
): Promise<GPUDevice | null> {
  if (sharedWebGPUDevicePromise) return sharedWebGPUDevicePromise;
  if (!detectWebGPUSupport()) {
    sharedWebGPUDeviceError = 'navigator.gpu is unavailable';
    return Promise.resolve(null);
  }

  sharedWebGPUDevicePromise = (async (): Promise<GPUDevice | null> => {
    const gpu = navigator.gpu;
    let adapter = await gpu.requestAdapter({ powerPreference });
    if (!adapter) {
      adapter = await gpu.requestAdapter();
    }
    if (!adapter) {
      sharedWebGPUDeviceError = 'WebGPU adapter unavailable';
      console.warn('[WebGPU] Failed to acquire adapter.');
      sharedWebGPUDevicePromise = null;
      return null;
    }

    const requiredFeatures: GPUFeatureName[] = [];
    for (const feat of SAFE_OPTIONAL_FEATURES) {
      if (adapter.features.has(feat)) {
        requiredFeatures.push(feat);
      }
    }

    const requiredLimits: Record<string, number> = {
      maxStorageBufferBindingSize: Math.min(
        adapter.limits?.maxStorageBufferBindingSize ?? 134_217_728,
        1_073_741_824
      ),
      maxBufferSize: Math.min(
        adapter.limits?.maxBufferSize ?? 268_435_456,
        2_147_483_648
      ),
    };

    let device: GPUDevice;
    try {
      device = await adapter.requestDevice({ requiredFeatures, requiredLimits });
    } catch (limErr) {
      console.warn(
        '[WebGPU] requestDevice with requiredLimits/features failed; retrying without requiredLimits:',
        limErr
      );
      try {
        device =
          requiredFeatures.length > 0
            ? await adapter.requestDevice({ requiredFeatures })
            : await adapter.requestDevice();
      } catch (featErr) {
        console.warn(
          '[WebGPU] requestDevice with optional features failed; retrying with defaults:',
          featErr
        );
        device = await adapter.requestDevice();
      }
    }

    sharedWebGPUDeviceError = null;
    const thisPromise = sharedWebGPUDevicePromise;
    void device.lost?.then((info) => {
      console.warn(
        `[WebGPU] Shared GPUDevice lost (reason=${info?.reason ?? 'unknown'}): ${info?.message || 'no message'}`
      );
      if (sharedWebGPUDevicePromise === thisPromise) {
        sharedWebGPUDevicePromise = null;
      }
    });
    return device;
  })().catch((err) => {
    const msg = err instanceof Error ? err.message : String(err);
    sharedWebGPUDeviceError = msg;
    console.warn('[WebGPU] Failed to acquire shared GPUDevice:', err);
    sharedWebGPUDevicePromise = null;
    return null;
  });

  return sharedWebGPUDevicePromise;
}

function buildRendererParams(
  options: CreateWebGPURendererOptions,
  forceWebGLOverride?: boolean,
  sharedDevice?: GPUDevice | null
): WebGPURendererParameters {
  const forceWebGL = forceWebGLOverride ?? options.forceWebGL ?? false;
  const params: WebGPURendererParameters = {
    canvas: options.canvas,
    antialias: options.antialias ?? true,
    alpha: options.alpha ?? false,
    depth: options.depth ?? true,
    stencil: options.stencil ?? false,
    logarithmicDepthBuffer: options.logarithmicDepthBuffer ?? false,
    powerPreference: options.powerPreference ?? 'high-performance',
    forceWebGL,
  };
  if (!forceWebGL && sharedDevice) {
    params.device = sharedDevice;
  }
  return params;
}

/**
 * Configures `WebGPURenderer` to compute `modelViewMatrix` and
 * `modelNormalViewMatrix` in IEEE-754 Float64 on the CPU before GPU upload,
 * eliminating Float32 cancellation jitter when zoomed tightly onto distant bodies.
 * Uses `renderer.highPrecision` on `three@0.188+` with fallback to `renderer.nodes`
 * for legacy/mock renderers.
 */
export function configureHighPrecisionModelView(
  renderer: {
    highPrecision?: boolean;
    nodes?: { modelViewMatrix?: unknown; modelNormalViewMatrix?: unknown };
  },
  enabled = true
): void {
  if ('highPrecision' in renderer) {
    renderer.highPrecision = enabled;
    return;
  }
  if (!renderer.nodes) return;
  renderer.nodes.modelViewMatrix = enabled ? highpModelViewMatrix : null;
  renderer.nodes.modelNormalViewMatrix = enabled ? highpModelNormalViewMatrix : null;
}

function applyRendererDefaults(
  renderer: WebGPURenderer,
  options: CreateWebGPURendererOptions
): void {
  configureHighPrecisionModelView(
    renderer as unknown as {
      highPrecision?: boolean;
      nodes?: { modelViewMatrix?: unknown; modelNormalViewMatrix?: unknown };
    },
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
  getBufferAttribute?: (
    attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute
  ) => unknown;
  attributeUtils?: {
    destroyAttribute?: (attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => void;
    _getBufferAttribute?: (
      attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute
    ) => unknown;
    __zookDisposePatched?: boolean;
  };
}

/**
 * Guards Three.js `WebGPUAttributeUtils.destroyAttribute`, which
 * unconditionally invokes `data.buffer.destroy()`. Prevents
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
      typeof backend.getBufferAttribute === 'function'
        ? backend.getBufferAttribute(attribute)
        : typeof attributeUtils._getBufferAttribute === 'function'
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

  const wantsWebGPU = !options.forceWebGL;
  let fallbackReason: string | undefined;
  let sharedDevice: GPUDevice | null = null;
  if (wantsWebGPU) {
    sharedDevice = await acquireSharedWebGPUDevice(options.powerPreference);
    if (!sharedDevice) {
      fallbackReason = sharedWebGPUDeviceError || 'Shared WebGPU device unavailable';
      console.warn('[WebGPU] Falling back to WebGL2:', fallbackReason);
    }
  }

  let renderer = new WebGPURenderer(
    buildRendererParams(options, wantsWebGPU && !sharedDevice ? true : undefined, sharedDevice)
  );
  applyRendererDefaults(renderer, options);

  try {
    await renderer.init();
  } catch (primaryErr) {
    const primaryMsg = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
    if (options.forceWebGL || (wantsWebGPU && !sharedDevice)) {
      setGpuBackendInfo({ backend: 'error', isFallback: true, error: primaryMsg });
      throw primaryErr;
    }

    fallbackReason = primaryMsg;
    console.warn('[WebGPU] Renderer init failed; falling back to WebGL2:', primaryErr);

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
  if (wantsWebGPU && backend !== 'webgpu' && !fallbackReason) {
    fallbackReason = 'Three.js WebGPURenderer fell back to WebGL2 backend';
    console.warn('[WebGPU] Falling back to WebGL2:', fallbackReason);
  }
  setGpuBackendInfo({
    backend,
    isFallback: wantsWebGPU && backend !== 'webgpu',
    error: wantsWebGPU && backend !== 'webgpu' ? fallbackReason : undefined,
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
  const unsubGraphics =
    typeof options.pixelRatio === 'number' || typeof window === 'undefined'
      ? null
      : subscribeGraphicsSettings(() => {
          if (disposed) return;
          try {
            renderer.setPixelRatio(getDefaultPixelRatio());
          } catch {
            // Ignore resize errors on teardown
          }
        });
  const origRendererDispose = renderer.dispose.bind(renderer);
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    unsubGraphics?.();
    try {
      renderer.setAnimationLoop(null);
    } catch {
      // Safe no-op if animation loop wasn't started
    }
    // Release WebGPU canvas swapchain textures immediately without destroying the shared GPUDevice.
    try {
      const gpuCtx = (renderer.backend as { context?: { unconfigure?: () => void } })?.context;
      gpuCtx?.unconfigure?.();
    } catch {
      // Ignore context unconfigure errors during teardown
    }
    try {
      const disposeResult = origRendererDispose() as unknown;
      if (disposeResult && typeof (disposeResult as Promise<void>).catch === 'function') {
        void (disposeResult as Promise<void>).catch((err: unknown) => {
          if (
            !(err instanceof TypeError) ||
            !/destroy|undefined|null/i.test(err.message)
          ) {
            console.warn('[WebGPU] Renderer async dispose error:', err);
          }
        });
      }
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
  renderer.dispose = () => {
    dispose();
    return Promise.resolve();
  };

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
