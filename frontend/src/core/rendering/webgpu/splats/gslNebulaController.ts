/**
 * Zook Astro — `gaussian-splat-lite` Volumetric 3DGS Nebula Controller
 *
 * Owns the lifecycle of `GaussianSplatRenderer` + `SplatMesh` inside R3F's
 * `<WebGPUCanvas>` for both:
 *  - Planetary nebulae & supernova remnants (`PlanetaryNebulaShell3D.tsx`)
 *  - Sector emission nebulae + dark Bok globule absorption dust lanes
 *    (`SectorSceneContent.tsx`)
 *
 * Architecture & lifecycle patterns adapted from Gaussian-Splat-Lite
 * (`GaussianSplatRenderer`, `ProceduralSplats`, `SplatMesh`, Apache-2.0) and
 * `gslGlobeController.ts`:
 *  - `premultipliedAlpha: true`, `encodeLinear: false`, `minSortIntervalMs`:
 *    `0` on native WebGPU / `32` on WebGL2 fallback.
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
 * Resolves adaptive nebula 3DGS splat counts from `splatCountTarget` (`100k..4M`)
 * while capping WebGL2 smoothly for responsive CPU sorting:
 *  - `'planetary'`: `60k..180k` (WebGPU), `60k..96k` (WebGL2)
 *  - `'sector'`:    `80k..220k` (WebGPU), `80k..116k` (WebGL2)
 */
export function resolveNebulaSplatBudget(
  mode: GslNebulaMode,
  splatCountTarget: number,
  isWebGpu: boolean
): number {
  const safeTarget = Math.max(100_000, Math.min(4_000_000, splatCountTarget || 500_000));
  const tLog = Math.max(0, Math.min(1, Math.log10(safeTarget / 100_000) / Math.log10(40)));
  if (mode === 'planetary') {
    const hi = isWebGpu ? 180_000 : 96_000;
    return Math.round(60_000 + tLog * (hi - 60_000));
  }
  const hi = isWebGpu ? 220_000 : 116_000;
  return Math.round(80_000 + tLog * (hi - 80_000));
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
  private lastParamsKey = '';
  private buildGen = 0;
  private ready = false;
  private enabled = true;
  private disposed = false;

  // Reusable per-frame uniform scratch objects (zero allocations in syncFrame).
  private readonly nebulaOrigin = new THREE.Vector3(0, 0, 0);
  private readonly cameraWorldPos = new THREE.Vector3(0, 0, 120);
  private readonly motionParams = new THREE.Vector4(0.0, 0.015, 0.014, 0.09);
  private readonly scaleParams = new THREE.Vector4(1.0, 1.0, 1.0, 0.02);
  private readonly fadeParams = new THREE.Vector4(10.0, 34.0, 0.09, 0.16);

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
      0.09,
      0.16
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
      preBlurAmount: 0.22,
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
   * opacity, dust opacity, and splat size uniforms with zero allocations.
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

    this.motionParams.x = timeSec;
    this.scaleParams.x = sizeScale;
    this.scaleParams.y = effEmission;
    this.scaleParams.z = effDust;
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
