/**
 * Zook Astro — `gaussian-splat-lite` Orbital Globe Controller
 *
 * Owns the lifecycle of `GaussianSplatRenderer` + surface `SplatMesh` (`'full'`
 * mode) + volumetric cloud `SplatMesh` (`'hybrid'` & `'full'` modes) inside
 * R3F's `<WebGPUCanvas>` scene without blocking the main thread.
 *
 * Architecture notes:
 *  - `GaussianSplatRenderer` attaches directly to the R3F `scene` as a
 *    `THREE.Mesh` (`renderOrder = 1`, `encodeLinear = false`, `premultipliedAlpha = true`)
 *    so Three.js invokes its `onBeforeRender()` inside every R3F frame on BOTH
 *    native WebGPU and WebGL2 fallback.
 *  - `surfaceMesh` and `cloudMesh` attach to `spinGroup` so axial tilt and
 *    planetary rotation propagate naturally via `matrixWorld`; `syncFrame()`
 *    extracts each mesh's inverse world rotation (`invMeshRot`) so cube-sphere
 *    atlas sampling stays locked to rotating continents and drifting clouds.
 *  - Switching planets, palettes, layers, or lighting updates uniforms in-place
 *    (`< 0.1 ms`) with zero worker rebuild and zero shader recompilation.
 */

import * as THREE from 'three';
import {
  GaussianSplatRenderer,
  ProceduralSplats,
  SplatMesh,
} from 'gaussian-splat-lite';
import type { WebGPURenderer } from 'three/webgpu';
import type { VolumetricSplatsMode } from '../../graphicsSettings';
import type { PlanetParams } from '../planetGen/planetParams';
import type { PlanetVisualPalette } from '../planetGen/planetParamsBuilder';
import {
  createGslGlobeCloudModifier,
  createGslGlobeSurfaceModifier,
  type GslGlobeCloudModifier,
  type GslGlobeSurfaceModifier,
} from './gslGlobeModifiers';
import type { GslGlobeWorkerParams } from './gslGlobeWorker';

export interface GslGlobeControllerOptions {
  renderer: THREE.WebGLRenderer | WebGPURenderer;
  scene: THREE.Scene;
  spinGroup: THREE.Group;
  isWebGpu: boolean;
  atlasTexture: THREE.DataArrayTexture | null;
  radius?: number;
  onSurfaceReadyChange?: (ready: boolean) => void;
}

export interface GslGlobeSyncConfig {
  splatMode: VolumetricSplatsMode;
  globeSurfaceSplats: number;
  globeCloudSplats: number;
  splatSizeScale: number;
  cloudCoverage: number;
  displayLayer: number;
  dofEnabled: boolean;
  params: PlanetParams;
  palette: PlanetVisualPalette;
  lightDir: THREE.Vector3;
  colonyIntensity?: number;
  cityColor?: THREE.Color;
}

function createGlobeWorker(): Worker {
  return new Worker(new URL('./gslGlobeWorker.ts', import.meta.url), {
    type: 'module',
  });
}

function buildProceduralSplatMesh(
  params: GslGlobeWorkerParams,
  name: string,
  onLoaded?: (mesh: SplatMesh) => void
): SplatMesh {
  const splats = new ProceduralSplats(createGlobeWorker, params);
  const mesh = new SplatMesh({
    splats,
    editable: false,
    raycastable: false,
    onLoad: onLoaded,
  });
  mesh.name = name;
  return mesh;
}

export class GslGlobeController {
  private readonly splatRenderer: GaussianSplatRenderer;
  private readonly scene: THREE.Scene;
  private readonly spinGroup: THREE.Group;
  private readonly radius: number;
  private readonly onSurfaceReadyChange?: (ready: boolean) => void;

  private surfaceModifier: GslGlobeSurfaceModifier;
  private cloudModifier: GslGlobeCloudModifier;
  private atlasTexture: THREE.DataArrayTexture | null;

  private surfaceMesh: SplatMesh | null = null;
  private cloudMesh: SplatMesh | null = null;
  private surfaceCount = 0;
  private cloudCount = 0;
  private surfaceReady = false;
  private disposed = false;

  // Reusable math scratch objects (zero per-frame allocations).
  private readonly planetOrigin = new THREE.Vector3();
  private readonly cameraWorldPos = new THREE.Vector3();
  private readonly surfInvRot = new THREE.Matrix3();
  private readonly cloudInvRot = new THREE.Matrix3();
  private readonly scratchRotMat4 = new THREE.Matrix4();
  private readonly layers0 = new THREE.Vector4(0, 1, 2, 3);
  private readonly layers1 = new THREE.Vector4(4, 5, 0, 0);
  private readonly lightDir = new THREE.Vector3(24, 10, 14);
  private readonly starColor = new THREE.Color('#fff4e6');
  private readonly oceanDeep = new THREE.Color('#072452');
  private readonly oceanShallow = new THREE.Color('#1d7db8');
  private readonly landLow = new THREE.Color('#8a7154');
  private readonly landHigh = new THREE.Color('#5a504d');
  private readonly flora = new THREE.Color('#2f6e3c');
  private readonly ice = new THREE.Color('#dce9f7');
  private readonly atmo = new THREE.Color('#60a5fa');
  private readonly cloudColor = new THREE.Color('#f1f5f9');
  private readonly cityColor = new THREE.Color('#ffcf75');
  private readonly physA = new THREE.Vector4(0.48, 273.15, 0.35, 1.0);
  private readonly flagsA = new THREE.Vector4(1.0, 1.0, 0.0, 0.0);
  private readonly tuningA = new THREE.Vector4(1.0, 42.0, 0.0, 0.0);
  private readonly cloudShadowA = new THREE.Vector4(0.45, 0.12, 0.0, 1.0);
  private readonly cloudParams = new THREE.Vector4(0.45, 1.0, 1.0, 0.0);
  private readonly motionParams = new THREE.Vector4(1.0, 42.0, 0.12, 0.0);

  private hasAtlas = false;
  private timeSec = 0;
  private dofEnabled = false;
  private currentMode: VolumetricSplatsMode = 'off';

  constructor(opts: GslGlobeControllerOptions) {
    this.scene = opts.scene;
    this.spinGroup = opts.spinGroup;
    this.radius = opts.radius ?? 1.0;
    this.atlasTexture = opts.atlasTexture;
    this.onSurfaceReadyChange = opts.onSurfaceReadyChange;

    this.physA.w = this.radius;
    this.motionParams.x = this.radius;

    this.surfaceModifier = createGslGlobeSurfaceModifier(this.atlasTexture);
    this.cloudModifier = createGslGlobeCloudModifier(this.atlasTexture);

    this.splatRenderer = new GaussianSplatRenderer({
      renderer: opts.renderer as unknown as ConstructorParameters<typeof GaussianSplatRenderer>[0]['renderer'],
      premultipliedAlpha: true,
      encodeLinear: false,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      sortRadial: false,
      fastSort: true,
      preBlurAmount: 0.12,
      maxStdDev: Math.sqrt(6),
      minSortIntervalMs: opts.isWebGpu ? 16 : 32,
    });
    this.splatRenderer.name = 'gsl-orbital-globe-renderer';
    this.splatRenderer.renderOrder = 1;
    this.splatRenderer.visible = false;
    this.scene.add(this.splatRenderer);
  }

  get isSurfaceReady(): boolean {
    return this.surfaceReady;
  }

  setAtlasTexture(atlasTexture: THREE.DataArrayTexture | null): void {
    if (this.disposed || this.atlasTexture === atlasTexture) return;
    this.atlasTexture = atlasTexture;
    this.surfaceModifier = createGslGlobeSurfaceModifier(atlasTexture);
    this.cloudModifier = createGslGlobeCloudModifier(atlasTexture);
    if (this.surfaceMesh) {
      this.surfaceMesh.setShaderModifiers([this.surfaceModifier]);
      this.pushSurfaceParameters();
    }
    if (this.cloudMesh) {
      this.cloudMesh.setShaderModifiers([this.cloudModifier]);
      this.pushCloudParameters();
    }
  }

  updateConfig(cfg: GslGlobeSyncConfig): void {
    if (this.disposed) return;

    this.currentMode = cfg.splatMode;
    this.dofEnabled = cfg.dofEnabled;

    const wantSurface =
      cfg.splatMode === 'full' &&
      !cfg.palette.isNoSurface &&
      cfg.globeSurfaceSplats > 0;
    const wantClouds =
      cfg.splatMode !== 'off' &&
      !cfg.palette.isNoSurface &&
      cfg.globeCloudSplats > 0;

    // Ensure or dispose surface SplatMesh when budget or activation changes.
    if (wantSurface) {
      const targetCount = Math.max(10_000, Math.floor(cfg.globeSurfaceSplats));
      if (!this.surfaceMesh || this.surfaceCount !== targetCount) {
        this.destroySurfaceMesh();
        this.surfaceCount = targetCount;
        this.setSurfaceReady(false);
        const mesh = buildProceduralSplatMesh(
          { kind: 'surface', count: targetCount, seed: 1337, radius: this.radius },
          'gsl-globe-surface-splats',
          (loaded) => {
            if (!this.disposed && this.surfaceMesh === loaded) {
              this.setSurfaceReady(true);
            }
          }
        );
        mesh.setShaderModifiers([this.surfaceModifier]);
        this.surfaceMesh = mesh;
        this.spinGroup.add(mesh);
      }
      this.surfaceMesh.visible = cfg.displayLayer === 0;
    } else {
      this.destroySurfaceMesh();
    }

    // Ensure or dispose volumetric cloud SplatMesh when budget or activation changes (up to 450k puffs).
    if (wantClouds) {
      const targetCount = Math.min(450_000, Math.max(1000, Math.floor(cfg.globeCloudSplats)));
      if (!this.cloudMesh || this.cloudCount !== targetCount) {
        this.destroyCloudMesh();
        this.cloudCount = targetCount;
        const mesh = buildProceduralSplatMesh(
          { kind: 'clouds', count: targetCount, seed: 42, radius: this.radius },
          'gsl-globe-cloud-splats'
        );
        mesh.setShaderModifiers([this.cloudModifier]);
        this.cloudMesh = mesh;
        this.spinGroup.add(mesh);
      }
      this.cloudMesh.visible = cfg.displayLayer === 0 && cfg.cloudCoverage > 0.005;
      // Preserve silky 0.08..0.17 per-splat opacity on WebGPU (80k..450k); gently boost low WebGL2 counts.
      this.cloudParams.y = targetCount < 60_000
        ? Math.min(2.05, Math.sqrt(80_000 / Math.max(8_000, targetCount)))
        : 1.0;
    } else {
      this.destroyCloudMesh();
    }

    const anyVisible = Boolean(this.surfaceMesh?.visible || this.cloudMesh?.visible);
    this.splatRenderer.visible = anyVisible;
    if (!anyVisible) {
      this.splatRenderer.clearSplats();
    }

    this.tuningA.x = cfg.splatSizeScale;
    this.cloudParams.x = cfg.palette.isNoSurface ? 0.0 : cfg.cloudCoverage;
    this.cloudParams.z = cfg.splatSizeScale;
    this.cloudShadowA.x = this.cloudParams.x;
    this.cloudShadowA.w = cfg.displayLayer === 0 && !cfg.palette.isNoSurface && cfg.cloudCoverage > 0.005 ? 1.0 : 0.0;
    this.lightDir.copy(cfg.lightDir);
    if (cfg.colonyIntensity !== undefined) {
      this.flagsA.w = cfg.colonyIntensity;
    }
    if (cfg.cityColor) {
      this.cityColor.copy(cfg.cityColor);
    }
    this.applyBody(cfg.params, cfg.palette);
  }

  applyAtlasLayers(
    layers: readonly [number, number, number, number, number, number],
    params: PlanetParams,
    palette: PlanetVisualPalette
  ): void {
    if (this.disposed) return;
    this.layers0.set(layers[0], layers[1], layers[2], layers[3]);
    this.layers1.set(layers[4], layers[5], 0, 0);
    this.hasAtlas = Boolean(this.atlasTexture);
    this.applyBody(params, palette);
    this.surfaceModifier.invalidate();
    this.cloudModifier.invalidate();
  }

  applyBody(params: PlanetParams, palette: PlanetVisualPalette): void {
    if (this.disposed) return;
    this.oceanDeep.set(palette.oceanDeepHex);
    this.oceanShallow.set(palette.oceanShallowHex);
    this.landLow.set(palette.landLowHex);
    this.landHigh.set(palette.landHighHex);
    this.flora.set(palette.floraHex);
    this.ice.set(palette.iceHex);
    this.atmo.set(palette.atmoHex);
    this.cloudColor.set(palette.cloudHex);
    this.starColor.set(palette.starColorHex);

    this.physA.set(params.seaLevel, palette.freezingPointK, palette.atmosphereOpacity, this.radius);
    this.flagsA.set(
      palette.hasBiosphere ? 1.0 : 0.0,
      palette.hasLiquid ? 1.0 : 0.0,
      palette.isMolten ? 1.0 : 0.0,
      this.flagsA.w
    );
    this.tuningA.y = params.planetSeed & 0xffff;
    this.tuningA.z = palette.isNoSurface ? 1.0 : 0.0;

    const bandFactor = Math.min(1, Math.max(0, (params.rotationBands - 1) / 8));
    this.cloudShadowA.y = bandFactor;
    this.cloudParams.w = this.hasAtlas && this.atlasTexture ? 1.0 : 0.0;
    this.motionParams.set(
      this.radius,
      params.planetSeed & 0xffff,
      bandFactor,
      this.timeSec
    );

    this.pushSurfaceParameters();
    this.pushCloudParameters();
  }

  applyColonyLights(intensity: number, color?: THREE.Color): void {
    if (this.disposed) return;
    this.flagsA.w = intensity;
    if (color) this.cityColor.copy(color);
    if (this.surfaceMesh) {
      this.surfaceMesh.setParameter('flagsA', this.flagsA);
      this.surfaceMesh.setParameter('cityColor', this.cityColor);
    }
  }

  setLightDir(dir: THREE.Vector3): void {
    if (this.disposed) return;
    this.lightDir.copy(dir);
    this.surfaceMesh?.setParameter('lightDir', this.lightDir);
    this.cloudMesh?.setParameter('lightDir', this.lightDir);
  }

  resetCloudDrift(): void {
    if (this.cloudMesh) this.cloudMesh.rotation.y = 0;
  }

  /**
   * Advances time, cloud drift rotation, inverse world-rotation matrices,
   * world camera/origin anchors, and optional Depth of Field before R3F draws.
   */
  syncFrame(
    camera: THREE.Camera,
    dt: number,
    options: {
      autoSpin: boolean;
      isTidallyLocked: boolean;
      cloudCoverage: number;
      lightDir?: THREE.Vector3;
    }
  ): void {
    if (this.disposed || this.currentMode === 'off') return;

    this.timeSec += dt;
    if (options.lightDir) {
      this.lightDir.copy(options.lightDir);
    }

    if (options.autoSpin && !options.isTidallyLocked && this.cloudMesh) {
      this.cloudMesh.rotation.y += dt * (options.cloudCoverage > 0.88 ? 0.11 : 0.045);
    }

    this.spinGroup.updateMatrixWorld(true);
    this.planetOrigin.setFromMatrixPosition(this.spinGroup.matrixWorld);
    camera.getWorldPosition(this.cameraWorldPos);

    if (this.dofEnabled) {
      const dist = this.cameraWorldPos.distanceTo(this.planetOrigin);
      this.splatRenderer.focusDistance = Math.max(0.5, dist - this.radius * 0.45);
      this.splatRenderer.apertureRadius = 0.018;
    } else if (this.splatRenderer.apertureRadius !== 0) {
      this.splatRenderer.apertureRadius = 0;
    }

    if (this.surfaceMesh && this.surfaceMesh.visible) {
      this.tuningA.w = this.timeSec;
      this.cloudShadowA.x = this.cloudParams.x;
      this.cloudShadowA.z = this.cloudMesh ? this.cloudMesh.rotation.y : 0;
      this.extractInvRotation(this.surfaceMesh.matrixWorld, this.surfInvRot);
      this.surfaceMesh.setParameter('planetOrigin', this.planetOrigin);
      this.surfaceMesh.setParameter('cameraPos', this.cameraWorldPos);
      this.surfaceMesh.setParameter('invMeshRot', this.surfInvRot);
      this.surfaceMesh.setParameter('lightDir', this.lightDir);
      this.surfaceMesh.setParameter('tuningA', this.tuningA);
      this.surfaceMesh.setParameter('cloudShadowA', this.cloudShadowA);
    }

    if (this.cloudMesh && this.cloudMesh.visible) {
      this.motionParams.w = this.timeSec;
      this.extractInvRotation(this.cloudMesh.matrixWorld, this.cloudInvRot);
      this.cloudMesh.setParameter('planetOrigin', this.planetOrigin);
      this.cloudMesh.setParameter('cameraPos', this.cameraWorldPos);
      this.cloudMesh.setParameter('invMeshRot', this.cloudInvRot);
      this.cloudMesh.setParameter('lightDir', this.lightDir);
      this.cloudMesh.setParameter('motionParams', this.motionParams);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.destroySurfaceMesh();
    this.destroyCloudMesh();
    this.splatRenderer.removeFromParent();
    void this.splatRenderer.dispose().catch(() => {
      // Ignore partial teardown errors on StrictMode unmount.
    });
  }

  private extractInvRotation(worldMatrix: THREE.Matrix4, target: THREE.Matrix3): void {
    this.scratchRotMat4.extractRotation(worldMatrix);
    target.setFromMatrix4(this.scratchRotMat4).transpose();
  }

  private setSurfaceReady(ready: boolean): void {
    if (this.surfaceReady === ready) return;
    this.surfaceReady = ready;
    this.onSurfaceReadyChange?.(ready);
  }

  private destroySurfaceMesh(): void {
    if (!this.surfaceMesh) return;
    this.surfaceMesh.removeFromParent();
    this.surfaceMesh.dispose();
    this.surfaceMesh = null;
    this.surfaceCount = 0;
    this.setSurfaceReady(false);
  }

  private destroyCloudMesh(): void {
    if (!this.cloudMesh) return;
    this.cloudMesh.removeFromParent();
    this.cloudMesh.dispose();
    this.cloudMesh = null;
    this.cloudCount = 0;
  }

  private pushSurfaceParameters(): void {
    const mesh = this.surfaceMesh;
    if (!mesh) return;
    mesh.setParameter('layers0', this.layers0);
    mesh.setParameter('layers1', this.layers1);
    mesh.setParameter('hasAtlas', this.hasAtlas && this.atlasTexture ? 1.0 : 0.0);
    mesh.setParameter('lightDir', this.lightDir);
    mesh.setParameter('starColor', this.starColor);
    mesh.setParameter('oceanDeep', this.oceanDeep);
    mesh.setParameter('oceanShallow', this.oceanShallow);
    mesh.setParameter('landLow', this.landLow);
    mesh.setParameter('landHigh', this.landHigh);
    mesh.setParameter('flora', this.flora);
    mesh.setParameter('ice', this.ice);
    mesh.setParameter('atmo', this.atmo);
    mesh.setParameter('cityColor', this.cityColor);
    mesh.setParameter('physA', this.physA);
    mesh.setParameter('flagsA', this.flagsA);
    mesh.setParameter('tuningA', this.tuningA);
    mesh.setParameter('cloudShadowA', this.cloudShadowA);
  }

  private pushCloudParameters(): void {
    const mesh = this.cloudMesh;
    if (!mesh) return;
    mesh.setParameter('layers0', this.layers0);
    mesh.setParameter('layers1', this.layers1);
    mesh.setParameter('lightDir', this.lightDir);
    mesh.setParameter('starColor', this.starColor);
    mesh.setParameter('cloudColor', this.cloudColor);
    mesh.setParameter('atmoColor', this.atmo);
    mesh.setParameter('cloudParams', this.cloudParams);
    mesh.setParameter('motionParams', this.motionParams);
  }
}
