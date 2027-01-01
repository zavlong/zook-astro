/**
 * Zook Astro — `gaussian-splat-lite` Volumetric 3DGS Micro-Splat Nebula Controller
 *
 * Owns the lifecycle of `GaussianSplatRenderer` + `SplatMesh` inside R3F's
 * `<WebGPUCanvas>` for both:
 *  - Planetary nebulae & supernova remnants (`PlanetaryNebulaShell3D.tsx`)
 *  - Sector emission nebulae + Pillars-of-Creation dark Bok globule dust trunks
 *    (`SectorSceneContent.tsx`)
 *
 * Architecture & lifecycle patterns adapted from Gaussian-Splat-Lite
 * (`GaussianSplatRenderer`, `ProceduralSplats`, `SplatMesh`, Apache-2.0) and
 * `gslGlobeController.ts`:
 *  - `premultipliedAlpha: true`, `encodeLinear: false`, `minSortIntervalMs`:
 *    `16` on native WebGPU / `32` on WebGL2 fallback.
 *  - Adaptive WebGPU micro-splat density up to `1,200,000` (`500k` at 2M, `800k`
 *    at 4M, `1.2M` at 12M–20M) with WebGL2 capped cleanly at `80,000`.
 *  - Defensively verifies `gl.initialized` before instantiating GPU resources.
 *  - Module Web Worker (`./gslNebulaWorker.ts`) generates zero-copy transferable
 *    splats off-thread; `onReadyChange` fires cleanly once loaded so legacy
 *    shells / billboards swap seamlessly with zero pop or blank frames.
 */

import * as THREE from 'three';
import {
  GaussianSplatRenderer,
  ProceduralSplats,
  SplatMesh,
} from 'gaussian-splat-lite';
import type { WebGPURenderer } from 'three/webgpu';
import { createGslNebulaModifier, type GslNebulaModifier } from './gslNebulaModifiers';
import type { GslNebulaMode, GslNebulaWorkerParams } from './gslNebulaWorker';

export interface GslNebulaControllerOptions {
  renderer: THREE.WebGLRenderer | WebGPURenderer;
  scene: THREE.Scene;
  parentGroup: THREE.Group;
  isWebGpu: boolean;
  renderOrder?: number;
  depthTest?: boolean;
  sortRadial?: boolean;
  nearFadeStart?: number;
  nearFadeEnd?: number;
  driftAmp?: number;
  breathAmp?: number;
  shimmerAmp?: number;
  spatialFreq?: number;
  onReadyChange?: (ready: boolean) => void;
}

const WEBGPU_NEBULA_BUDGET_STOPS: readonly (readonly [number, number])[] = [
  [100_000, 140_000],
  [500_000, 260_000],
  [1_000_000, 360_000],
  [2_000_000, 500_000],
  [4_000_000, 800_000],
  [12_000_000, 1_200_000],
  [20_000_000, 1_200_000],
];

const WEBGL2_NEBULA_BUDGET_STOPS: readonly (readonly [number, number])[] = [
  [100_000, 40_000],
  [500_000, 52_000],
  [1_000_000, 62_000],
  [2_000_000, 72_000],
  [4_000_000, 80_000],
  [20_000_000, 80_000],
];

function sampleBudgetCurve(
  stops: readonly (readonly [number, number])[],
  target: number
): number {
  if (target <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [x0, y0] = stops[i - 1];
    const [x1, y1] = stops[i];
    if (target <= x1) {
      const t = x1 > x0 ? (target - x0) / (x1 - x0) : 1;
      return Math.round(y0 + t * (y1 - y0));
    }
  }
  return stops[stops.length - 1][1];
}

/**
 * Defensive check matching R3F `<WebGPUCanvas>` async renderer initialization.
 * Returns `true` for standard `THREE.WebGLRenderer` or an initialized `WebGPURenderer`.
 */
export function isNebulaRendererInitialized(
  renderer: THREE.WebGLRenderer | WebGPURenderer | null | undefined
): boolean {
  if (!renderer) return false;
  if ('initialized' in renderer) {
    return Boolean((renderer as { initialized?: boolean }).initialized);
  }
  return true;
}

/**
 * Resolves adaptive nebula 3DGS micro-splat counts from `splatCountTarget` (`100k..20M`):
 *  - WebGPU: `500k` at `2M`, `800k` at `4M`, capped cleanly at `1,200,000` at `12M–20M`
 *  - WebGL2: smoothly scaled `40k..80k`, capped cleanly at `80,000` for responsive CPU sorting
 */
export function resolveNebulaSplatBudget(
  mode: GslNebulaMode,
  splatCountTarget: number,
  isWebGpu: boolean
): number {
  void mode;
  const fallbackTarget = 2_000_000;
  const raw = Number.isFinite(splatCountTarget) && splatCountTarget > 0 ? splatCountTarget : fallbackTarget;
  const safeTarget = Math.max(100_000, Math.min(20_000_000, raw));
  return sampleBudgetCurve(
    isWebGpu ? WEBGPU_NEBULA_BUDGET_STOPS : WEBGL2_NEBULA_BUDGET_STOPS,
    safeTarget
  );
}

function createNebulaWorker(): Worker {
  return new Worker(new URL('./gslNebulaWorker.ts', import.meta.url), {
    type: 'module',
  });
}

function computeParamsKey(params: GslNebulaWorkerParams): string {
  if (params.mode === 'planetary') {
    return [
      'p',
      params.morphology,
      params.count,
      params.seed,
      Math.round(params.radius),
      params.innerColorHex,
      params.outerColorHex,
      params.accentColorHex,
    ].join('|');
  }
  const blobSig = params.blobs
    ? `${params.blobs.length}:${params.blobs[0]?.coreColor ?? ''}:${Math.round(params.blobs[0]?.cx ?? 0)}`
    : '0';
  const dustSig = params.dustLanes
    ? `${params.dustLanes.length}:${Math.round(params.dustLanes[0]?.x1 ?? 0)}`
    : '0';
  return [
    's',
    params.count,
    params.seed,
    Math.round(params.worldRadius),
    params.hasDenseNebula ? '1' : '0',
    params.baseColorHex ?? '',
    Math.round((params.scale ?? 1) * 1000),
    blobSig,
    dustSig,
  ].join('|');
}

export class GslNebulaController {
  private readonly splatRenderer: GaussianSplatRenderer | null;
  private readonly parentGroup: THREE.Group;
  private readonly modifier: GslNebulaModifier;
  private readonly onReadyChange?: (ready: boolean) => void;

  private splatMesh: SplatMesh | null = null;
  private currentMode: GslNebulaMode | null = null;
  private activeCount = 800_000;
  private lastParamsKey = '';
  private buildGen = 0;
  private ready = false;
  private enabled = true;
  private disposed = false;

  // Reusable per-frame uniform scratch objects (zero allocations in syncFrame).
  private readonly nebulaOrigin = new THREE.Vector3(0, 0, 0);
  private readonly cameraWorldPos = new THREE.Vector3(0, 0, 120);
  private readonly motionParams = new THREE.Vector4(0.0, 0.015, 0.014, 0.085);
  private readonly scaleParams = new THREE.Vector4(1.0, 1.0, 1.0, 0.02);
  private readonly fadeParams = new THREE.Vector4(10.0, 34.0, 0.075, 0.24);

  constructor(opts: GslNebulaControllerOptions) {
    this.parentGroup = opts.parentGroup;
    this.onReadyChange = opts.onReadyChange;
    this.modifier = createGslNebulaModifier();

    this.motionParams.set(
      0.0,
      opts.driftAmp ?? 0.55,
      opts.breathAmp ?? 0.014,
      opts.shimmerAmp ?? 0.085
    );
    this.scaleParams.w = opts.spatialFreq ?? 0.02;
    this.fadeParams.set(
      opts.nearFadeStart ?? 10.0,
      opts.nearFadeEnd ?? 34.0,
      0.075,
      0.24
    );

    if (!isNebulaRendererInitialized(opts.renderer)) {
      this.splatRenderer = null;
      return;
    }

    const renderer = new GaussianSplatRenderer({
      renderer: opts.renderer as unknown as ConstructorParameters<typeof GaussianSplatRenderer>[0]['renderer'],
      premultipliedAlpha: true,
      encodeLinear: false,
      transparent: true,
      depthTest: opts.depthTest ?? true,
      depthWrite: false,
      sortRadial: opts.sortRadial ?? false,
      fastSort: true,
      preBlurAmount: 0.16,
      maxStdDev: Math.sqrt(6),
      minSortIntervalMs: opts.isWebGpu ? 16 : 32,
    });
    renderer.name = 'gsl-volumetric-nebula-renderer';
    renderer.renderOrder = opts.renderOrder ?? 1;
    renderer.visible = false;
    opts.scene.add(renderer);
    this.splatRenderer = renderer;
  }

  get isReady(): boolean {
    return this.ready;
  }

  get mode(): GslNebulaMode | null {
    return this.currentMode;
  }

  setEnabled(enabled: boolean): void {
    if (this.disposed) return;
    this.enabled = enabled;
    if (this.splatMesh) {
      this.splatMesh.visible = enabled;
    }
    if (this.splatRenderer) {
      const show = enabled && this.ready;
      this.splatRenderer.visible = show;
      if (!show) {
        this.splatRenderer.clearSplats();
      }
    }
  }

  setMode(mode: GslNebulaMode, params: GslNebulaWorkerParams): void {
    if (params.mode !== mode) {
      throw new Error(`GslNebulaController.setMode mismatch: expected ${mode}, got ${params.mode}`);
    }
    this.rebuild(params);
  }

  rebuild(params: GslNebulaWorkerParams): void {
    if (this.disposed || !this.splatRenderer) return;
    const key = computeParamsKey(params);
    if (key === this.lastParamsKey && this.splatMesh) return;

    this.lastParamsKey = key;
    this.currentMode = params.mode;
    this.activeCount = Math.max(40_000, Math.floor(params.count));
    const gen = ++this.buildGen;

    this.destroyMesh();
    this.setReady(false);

    const splats = new ProceduralSplats(createNebulaWorker, params);
    const mesh = new SplatMesh({
      splats,
      editable: false,
      raycastable: false,
      onLoad: (loaded) => {
        if (this.disposed || gen !== this.buildGen || this.splatMesh !== loaded) {
          loaded.removeFromParent();
          loaded.dispose();
          return;
        }
        this.pushUniforms(loaded);
        loaded.visible = this.enabled;
        if (this.splatRenderer) {
          this.splatRenderer.visible = this.enabled;
        }
        this.setReady(true);
      },
    });
    mesh.name = `gsl-nebula-${params.mode}`;
    mesh.visible = this.enabled;
    mesh.setShaderModifiers([this.modifier]);
    this.pushUniforms(mesh);
    this.splatMesh = mesh;
    this.parentGroup.add(mesh);
  }

  /**
   * Advances nebula drift/shimmer time and pushes live camera proximity,
   * density-calibrated emission/dust opacities, and splat size uniforms
   * with zero per-frame allocations.
   */
  syncFrame(
    timeSec: number,
    camera: THREE.Camera | THREE.Vector3,
    opacityScale: number,
    sizeScale: number,
    dustOpacityScale?: number
  ): void {
    if (this.disposed || !this.splatRenderer || !this.splatMesh) return;

    const effEmission = Math.max(0, opacityScale);
    const effDust = Math.max(0, dustOpacityScale ?? opacityScale);
    const active = this.enabled && this.ready && (effEmission > 0.002 || effDust > 0.002);

    this.splatRenderer.visible = active;
    this.splatMesh.visible = active;
    if (!active) return;

    this.parentGroup.updateMatrixWorld(true);
    this.nebulaOrigin.setFromMatrixPosition(this.parentGroup.matrixWorld);
    if (camera instanceof THREE.Vector3) {
      this.cameraWorldPos.copy(camera);
    } else {
      camera.getWorldPosition(this.cameraWorldPos);
    }

    // Keep optical depth consistent across WebGL2 (40k–80k) and WebGPU (500k–1.2M).
    const countRatio = 800_000 / Math.max(40_000, this.activeCount);
    const emissionDensityComp = Math.max(0.88, Math.min(1.52, Math.pow(countRatio, 0.18)));
    const dustDensityComp = Math.max(0.92, Math.min(1.28, Math.pow(countRatio, 0.12)));

    this.motionParams.x = timeSec;
    this.scaleParams.x = sizeScale;
    this.scaleParams.y = effEmission * emissionDensityComp;
    this.scaleParams.z = effDust * dustDensityComp;
    this.pushUniforms(this.splatMesh);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.buildGen++;
    this.destroyMesh();
    this.setReady(false);
    if (this.splatRenderer) {
      this.splatRenderer.removeFromParent();
      void this.splatRenderer.dispose().catch(() => {
        // Ignore partial teardown errors on StrictMode unmount.
      });
    }
  }

  private setReady(next: boolean): void {
    if (this.ready === next) return;
    this.ready = next;
    this.onReadyChange?.(next);
  }

  private destroyMesh(): void {
    if (!this.splatMesh) return;
    this.splatMesh.removeFromParent();
    this.splatMesh.dispose();
    this.splatMesh = null;
    this.splatRenderer?.clearSplats();
  }

  private pushUniforms(mesh: SplatMesh): void {
    mesh.setParameter('nebulaOrigin', this.nebulaOrigin);
    mesh.setParameter('cameraPos', this.cameraWorldPos);
    mesh.setParameter('motionParams', this.motionParams);
    mesh.setParameter('scaleParams', this.scaleParams);
    mesh.setParameter('fadeParams', this.fadeParams);
  }
}
