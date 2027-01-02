/**
 * Zook Astro — `gaussian-splat-lite` Orbital Globe Controller
 *
 * Owns `GaussianSplatRenderer` + terrestrial 2DGS surface `SplatMesh` (`'full'`) +
 * animated 5-deck Gas Giant `SplatMesh` (`isNoSurface`, up to `450k` splats) +
 * dual-pole magnetospheric Polar Aurora `SplatMesh` (`48k` WebGPU / `12k` WebGL2).
 *
 * Orbital clouds are rendered separately via True 3D Volumetric Raymarching
 * (`tslVolumetricGlobeClouds.ts`, 0 ms startup, ~0 MB VRAM, zero sorting).
 * Render order adapts automatically so in Hybrid mode polar auroras shine above
 * volumetric clouds (`renderOrder = 3`), while in Full mode 2DGS surface renders
 * behind volumetric clouds (`renderOrder = 1`).
 */

import * as THREE from 'three';
import { GaussianSplatRenderer, ProceduralSplats, SplatMesh, type SplatModifier } from 'gaussian-splat-lite';
import type { VolumetricSplatsMode } from '../../graphicsSettings';
import type { PlanetParams } from '../planetGen/planetParams';
import type { PlanetVisualPalette } from '../planetGen/planetParamsBuilder';
import {
  createGslGlobeSurfaceModifier,
  type GslGlobeSurfaceModifier,
} from './gslGlobeModifiers';
import {
  createGslGasGiantModifier, createGslGlobeAuroraModifier,
  resolveAuroraIntensity, resolveGasGiantStyle,
  type GslGasGiantModifier, type GslGlobeAuroraModifier,
} from './gslGlobeGasAuroraModifiers';
import { GSL_AURORA_DIPOLE_TILT_RAD, type GslGlobeWorkerKind } from './gslGlobeWorker';
import {
  createGlobeWorker,
  disposeLayer,
  type GslGlobeControllerOptions,
  type GslGlobeSyncConfig,
  type ManagedSplatLayer,
} from './gslGlobeControllerTypes';

export type { GslGlobeControllerOptions, GslGlobeSyncConfig };

export class GslGlobeController {
  private readonly splatRenderer: GaussianSplatRenderer;
  private readonly scene: THREE.Scene;
  private readonly spinGroup: THREE.Group;
  private readonly isWebGpu: boolean;
  private readonly radius: number;
  private readonly onSurfaceReadyChange?: (ready: boolean) => void;
  private readonly onGasGiantReadyChange?: (ready: boolean) => void;

  private surfaceModifier: GslGlobeSurfaceModifier;
  private readonly gasGiantModifier: GslGasGiantModifier;
  private readonly auroraModifier: GslGlobeAuroraModifier;
  private atlasTexture: THREE.DataArrayTexture | null;

  private readonly surfaceLayer: ManagedSplatLayer = { mesh: null, count: 0 };
  private readonly gasGiantLayer: ManagedSplatLayer = { mesh: null, count: 0 };
  private readonly auroraLayer: ManagedSplatLayer = { mesh: null, count: 0 };
  private surfaceReady = false;
  private gasGiantReady = false;
  private disposed = false;

  // Reusable math scratch objects (zero per-frame allocations).
  private readonly planetOrigin = new THREE.Vector3();
  private readonly cameraWorldPos = new THREE.Vector3();
  private readonly surfInvRot = new THREE.Matrix3();
  private readonly surfFwdRot = new THREE.Matrix3();
  private readonly gasInvRot = new THREE.Matrix3();
  private readonly gasFwdRot = new THREE.Matrix3();
  private readonly auroraInvRot = new THREE.Matrix3();
  private readonly auroraFwdRot = new THREE.Matrix3();
  private readonly scratchRotMat4 = new THREE.Matrix4();
  private readonly layers0 = new THREE.Vector4(0, 1, 2, 3);
  private readonly layers1 = new THREE.Vector4(4, 5, 0, 0);
  private readonly lightDir = new THREE.Vector3(24, 10, 14);
  private readonly lightDir2 = new THREE.Vector3(0, 1, 0);
  private readonly starColor2 = new THREE.Vector3(0, 0, 0);
  private readonly ringShadowParams = new THREE.Vector4(0, 0, 0, 0);
  private readonly ringAxis = new THREE.Vector3(0, 1, 0);
  private readonly starColor = new THREE.Color('#fff4e6');
  private readonly oceanDeep = new THREE.Color('#072452');
  private readonly oceanShallow = new THREE.Color('#1d7db8');
  private readonly landLow = new THREE.Color('#8a7154');
  private readonly landHigh = new THREE.Color('#5a504d');
  private readonly flora = new THREE.Color('#2f6e3c');
  private readonly ice = new THREE.Color('#dce9f7');
  private readonly atmo = new THREE.Color('#60a5fa');
  private readonly cityColor = new THREE.Color('#ffcf75');
  private readonly physA = new THREE.Vector4(0.48, 273.15, 0.35, 1.0);
  private readonly flagsA = new THREE.Vector4(1.0, 1.0, 0.0, 0.0);
  private readonly tuningA = new THREE.Vector4(1.0, 42.0, 0.0, 0.0);
  private readonly cloudShadowA = new THREE.Vector4(0.45, 0.12, 0.0, 1.0);
  private readonly gasParams = new THREE.Vector4(1.0, 0.0, 42.0, 0.0);
  private readonly gasStyle = new THREE.Vector4(1.0, 1.0, 0.55, 125.0);
  private readonly auroraParams = new THREE.Vector4(1.0, 0.0, 0.0, 0.0);
  private readonly auroraStyle = new THREE.Vector4(1.0, 1.0, 42.0, GSL_AURORA_DIPOLE_TILT_RAD);
  private readonly auroraGeo = new THREE.Vector4(1.2217305, GSL_AURORA_DIPOLE_TILT_RAD, 10.0, 0.0);
  private readonly auroraLowerCol = new THREE.Color(0.78, 0.18, 1.24);
  private readonly auroraCoreCol = new THREE.Color(0.14, 1.18, 0.46);
  private readonly auroraUpperCol = new THREE.Color(1.12, 0.16, 0.32);

  private hasAtlas = false;
  private isLocked = 0;
  private timeSec = 0;
  private dofEnabled = false;
  private currentMode: VolumetricSplatsMode = 'off';
  private gasGiantStyleOverride: number | undefined;
  private auroraIntensityOverride: number | undefined;

  constructor(opts: GslGlobeControllerOptions) {
    this.scene = opts.scene;
    this.spinGroup = opts.spinGroup;
    this.isWebGpu = opts.isWebGpu;
    this.radius = opts.radius ?? 1.0;
    this.atlasTexture = opts.atlasTexture;
    this.onSurfaceReadyChange = opts.onSurfaceReadyChange;
    this.onGasGiantReadyChange = opts.onGasGiantReadyChange;

    this.physA.w = this.radius;
    this.gasParams.x = this.radius;
    this.auroraParams.x = this.radius;

    this.surfaceModifier = createGslGlobeSurfaceModifier(this.atlasTexture);
    this.gasGiantModifier = createGslGasGiantModifier();
    this.auroraModifier = createGslGlobeAuroraModifier();

    this.splatRenderer = new GaussianSplatRenderer({
      renderer: opts.renderer as unknown as ConstructorParameters<typeof GaussianSplatRenderer>[0]['renderer'],
      premultipliedAlpha: true, encodeLinear: false, transparent: true,
      depthTest: true, depthWrite: false, sortRadial: false, fastSort: true,
      preBlurAmount: 0.12, maxStdDev: Math.sqrt(6),
      minSortIntervalMs: opts.isWebGpu ? 16 : 32,
    });
    this.splatRenderer.name = 'gsl-orbital-globe-renderer';
    this.splatRenderer.renderOrder = 1;
    this.splatRenderer.visible = false;
    this.scene.add(this.splatRenderer);
  }

  get isSurfaceReady(): boolean { return this.surfaceReady; }
  get isGasGiantReady(): boolean { return this.gasGiantReady; }

  setAtlasTexture(atlasTexture: THREE.DataArrayTexture | null): void {
    if (this.disposed || this.atlasTexture === atlasTexture) return;
    this.atlasTexture = atlasTexture;
    this.surfaceModifier = createGslGlobeSurfaceModifier(atlasTexture);
    if (this.surfaceLayer.mesh) {
      this.surfaceLayer.mesh.setShaderModifiers([this.surfaceModifier]);
      this.pushSurfaceParameters();
    }
  }

  updateConfig(cfg: GslGlobeSyncConfig): void {
    if (this.disposed) return;

    this.currentMode = cfg.splatMode;
    this.dofEnabled = cfg.dofEnabled;
    this.gasGiantStyleOverride = cfg.gasGiantStyle;
    this.auroraIntensityOverride = cfg.auroraIntensity;

    const splatsOn = cfg.splatMode !== 'off';
    const isNoSurf = cfg.palette.isNoSurface;
    const isBase = cfg.displayLayer === 0;
    const auroraInt = cfg.auroraConfig?.intensity ?? resolveAuroraIntensity(cfg.params, cfg.palette, cfg.auroraIntensity);
    if (cfg.auroraConfig) {
      this.auroraGeo.set(cfg.auroraConfig.ovalLatRad, cfg.auroraConfig.dipoleTiltRad, cfg.auroraConfig.magnetopauseRp, 0.0);
      this.auroraLowerCol.setRGB(cfg.auroraConfig.lowerRgb[0], cfg.auroraConfig.lowerRgb[1], cfg.auroraConfig.lowerRgb[2]);
      this.auroraCoreCol.setRGB(cfg.auroraConfig.coreRgb[0], cfg.auroraConfig.coreRgb[1], cfg.auroraConfig.coreRgb[2]);
      this.auroraUpperCol.setRGB(cfg.auroraConfig.upperRgb[0], cfg.auroraConfig.upperRgb[1], cfg.auroraConfig.upperRgb[2]);
      this.auroraIntensityOverride = cfg.auroraConfig.intensity;
    }

    const wantSurface = cfg.splatMode === 'full' && !isNoSurf && cfg.globeSurfaceSplats > 0;
    this.syncLayer(
      this.surfaceLayer, wantSurface,
      Math.max(10_000, Math.floor(cfg.globeSurfaceSplats)),
      'surface', 1337, 'gsl-globe-surface-splats', this.surfaceModifier, isBase,
      (ready) => this.setSurfaceReady(ready)
    );

    // Hybrid mode renders auroras above volumetric clouds (renderOrder 2);
    // Full mode renders 2DGS surface behind volumetric clouds (renderOrder 2).
    this.splatRenderer.renderOrder = wantSurface ? 1 : 3;

    const gasBudget = cfg.globeSurfaceSplats || (this.isWebGpu ? 240_000 : 48_000);
    const gasCount = Math.min(450_000, Math.max(12_000, Math.floor(gasBudget)));
    this.syncLayer(
      this.gasGiantLayer, splatsOn && isNoSurf, gasCount,
      'gas-giant', 777, 'gsl-globe-gas-giant-splats', this.gasGiantModifier, isBase,
      (ready) => this.setGasGiantReady(ready)
    );
    this.gasStyle.y = gasCount < 70_000 ? Math.min(1.65, Math.sqrt(90_000 / Math.max(12_000, gasCount))) : 1.0;

    this.syncLayer(
      this.auroraLayer, splatsOn && auroraInt > 0.02, this.isWebGpu ? 48_000 : 12_000,
      'aurora', 901, 'gsl-globe-aurora-splats', this.auroraModifier, isBase
    );
    this.auroraStyle.y = this.isWebGpu ? 1.0 : 1.55;

    const anyVisible = Boolean(
      this.surfaceLayer.mesh?.visible ||
      this.gasGiantLayer.mesh?.visible || this.auroraLayer.mesh?.visible
    );
    this.splatRenderer.visible = anyVisible;
    if (!anyVisible) this.splatRenderer.clearSplats();

    this.tuningA.x = cfg.splatSizeScale;
    this.cloudShadowA.x = isNoSurf ? 0.0 : cfg.cloudCoverage;
    this.cloudShadowA.w = isBase && !isNoSurf && cfg.cloudCoverage > 0.005 ? 1.0 : 0.0;
    this.gasStyle.x = cfg.splatSizeScale;
    this.auroraStyle.x = cfg.splatSizeScale;
    this.lightDir.copy(cfg.lightDir);
    if (cfg.lightDir2) this.lightDir2.copy(cfg.lightDir2);
    if (cfg.starColor2) this.starColor2.copy(cfg.starColor2);
    if (cfg.ringShadowParams) this.ringShadowParams.copy(cfg.ringShadowParams);
    if (cfg.ringAxis) this.ringAxis.copy(cfg.ringAxis);
    if (cfg.colonyIntensity !== undefined) this.flagsA.w = cfg.colonyIntensity;
    if (cfg.cityColor) this.cityColor.copy(cfg.cityColor);
    this.applyBody(cfg.params, cfg.palette);
  }

  applyAtlasLayers(
    layers: readonly [number, number, number, number, number, number],
    params: PlanetParams, palette: PlanetVisualPalette
  ): void {
    if (this.disposed) return;
    this.layers0.set(layers[0], layers[1], layers[2], layers[3]);
    this.layers1.set(layers[4], layers[5], 0, 0);
    this.hasAtlas = Boolean(this.atlasTexture);
    this.applyBody(params, palette);
    this.surfaceModifier.invalidate();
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
    this.starColor.set(palette.starColorHex);

    const seedLow = params.planetSeed & 0xffff;
    const bandFactor = Math.min(1, Math.max(0, (params.rotationBands - 1) / 8));
    this.isLocked = params.rotationBands <= 0.25 ? 1.0 : 0.0;
    this.physA.set(params.seaLevel, palette.freezingPointK, palette.atmosphereOpacity, this.radius);
    this.flagsA.set(palette.hasBiosphere ? 1 : 0, palette.hasLiquid ? 1 : 0, palette.isMolten ? 1 : 0, this.flagsA.w);
    this.tuningA.y = seedLow;
    this.tuningA.z = palette.isNoSurface ? 1.0 : 0.0;
    this.cloudShadowA.y = bandFactor;

    const gasStyleId = resolveGasGiantStyle(params, palette, this.gasGiantStyleOverride);
    this.gasParams.set(this.radius, gasStyleId, seedLow, this.timeSec);
    this.gasStyle.z = Math.max(0.32, bandFactor);
    this.gasStyle.w = params.eqTemp;

    const auroraInt = resolveAuroraIntensity(params, palette, this.auroraIntensityOverride);
    this.auroraParams.set(this.radius, auroraInt, palette.isNoSurface ? 1.0 : 0.0, this.timeSec);
    this.auroraStyle.z = seedLow;

    this.pushSurfaceParameters();
    this.pushGasGiantParameters();
    this.pushAuroraParameters();
  }

  applyColonyLights(intensity: number, color?: THREE.Color): void {
    if (this.disposed) return;
    this.flagsA.w = intensity;
    if (color) this.cityColor.copy(color);
    this.surfaceLayer.mesh?.setParameter('flagsA', this.flagsA);
    this.surfaceLayer.mesh?.setParameter('cityColor', this.cityColor);
  }

  setLightDir(dir: THREE.Vector3): void {
    if (this.disposed) return;
    this.lightDir.copy(dir);
    this.surfaceLayer.mesh?.setParameter('lightDir', this.lightDir);
    this.gasGiantLayer.mesh?.setParameter('lightDir', this.lightDir);
    this.auroraLayer.mesh?.setParameter('lightDir', this.lightDir);
  }

  setSecondaryLighting(
    dir2: THREE.Vector3,
    color2: THREE.Vector3,
    ringParams?: THREE.Vector4,
    ringAxis?: THREE.Vector3
  ): void {
    if (this.disposed) return;
    this.lightDir2.copy(dir2);
    this.starColor2.copy(color2);
    if (ringParams) this.ringShadowParams.copy(ringParams);
    if (ringAxis) this.ringAxis.copy(ringAxis);
    const m = this.surfaceLayer.mesh;
    if (!m) return;
    m.setParameter('lightDir2', this.lightDir2);
    m.setParameter('starColor2', this.starColor2);
    m.setParameter('ringShadowParams', this.ringShadowParams);
    m.setParameter('ringAxis', this.ringAxis);
  }

  resetCloudDrift(): void {
    this.cloudShadowA.z = 0;
  }

  /** Advances time, rotation matrices, synchronized cloud shadow drift, camera anchors, and optional DOF. */
  syncFrame(
    camera: THREE.Camera, dt: number,
    options: { autoSpin: boolean; isTidallyLocked: boolean; cloudCoverage: number; cloudDriftY?: number; lightDir?: THREE.Vector3 }
  ): void {
    if (this.disposed || this.currentMode === 'off') return;
    this.timeSec += dt;
    if (options.lightDir) this.lightDir.copy(options.lightDir);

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

    const surfMesh = this.surfaceLayer.mesh;
    if (surfMesh?.visible) {
      this.tuningA.w = this.timeSec;
      this.cloudShadowA.x = options.cloudCoverage;
      this.cloudShadowA.z = options.cloudDriftY ?? 0;
      this.extractRotations(surfMesh.matrixWorld, this.surfInvRot, this.surfFwdRot);
      surfMesh.setParameter('planetOrigin', this.planetOrigin); surfMesh.setParameter('cameraPos', this.cameraWorldPos);
      surfMesh.setParameter('invMeshRot', this.surfInvRot); surfMesh.setParameter('fwdMeshRot', this.surfFwdRot);
      surfMesh.setParameter('lightDir', this.lightDir);
      surfMesh.setParameter('tuningA', this.tuningA); surfMesh.setParameter('cloudShadowA', this.cloudShadowA);
    }
    const gasMesh = this.gasGiantLayer.mesh;
    if (gasMesh?.visible) {
      this.gasParams.w = this.timeSec;
      this.extractRotations(gasMesh.matrixWorld, this.gasInvRot, this.gasFwdRot);
      gasMesh.setParameter('planetOrigin', this.planetOrigin); gasMesh.setParameter('cameraPos', this.cameraWorldPos);
      gasMesh.setParameter('invMeshRot', this.gasInvRot); gasMesh.setParameter('meshRot', this.gasFwdRot);
      gasMesh.setParameter('lightDir', this.lightDir); gasMesh.setParameter('gasParams', this.gasParams);
    }
    const aurMesh = this.auroraLayer.mesh;
    if (aurMesh?.visible) {
      this.auroraParams.w = this.timeSec;
      this.extractRotations(aurMesh.matrixWorld, this.auroraInvRot, this.auroraFwdRot);
      aurMesh.setParameter('planetOrigin', this.planetOrigin); aurMesh.setParameter('cameraPos', this.cameraWorldPos);
      aurMesh.setParameter('invMeshRot', this.auroraInvRot); aurMesh.setParameter('meshRot', this.auroraFwdRot);
      aurMesh.setParameter('lightDir', this.lightDir); aurMesh.setParameter('auroraParams', this.auroraParams);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    disposeLayer(this.surfaceLayer); this.setSurfaceReady(false);
    disposeLayer(this.gasGiantLayer); this.setGasGiantReady(false);
    disposeLayer(this.auroraLayer);
    this.splatRenderer.removeFromParent();
    void this.splatRenderer.dispose().catch(() => {});
  }

  private syncLayer(
    layer: ManagedSplatLayer, want: boolean, targetCount: number,
    kind: GslGlobeWorkerKind, seed: number, name: string,
    modifier: SplatModifier<never>, visible: boolean,
    onReadyChange?: (ready: boolean) => void
  ): void {
    if (!want) {
      disposeLayer(layer);
      onReadyChange?.(false);
      return;
    }
    if (!layer.mesh || layer.count !== targetCount) {
      disposeLayer(layer);
      layer.count = targetCount;
      onReadyChange?.(false);
      const splats = new ProceduralSplats(createGlobeWorker, { kind, count: targetCount, seed, radius: this.radius });
      const mesh = new SplatMesh({
        splats, editable: false, raycastable: false,
        onLoad: onReadyChange ? (loaded) => { if (!this.disposed && layer.mesh === loaded) onReadyChange(true); } : undefined,
      });
      mesh.name = name;
      mesh.setShaderModifiers([modifier]);
      layer.mesh = mesh;
      this.spinGroup.add(mesh);
    }
    layer.mesh.visible = visible;
  }

  private extractRotations(worldMatrix: THREE.Matrix4, invOut: THREE.Matrix3, fwdOut?: THREE.Matrix3): void {
    this.scratchRotMat4.extractRotation(worldMatrix);
    if (fwdOut) {
      fwdOut.setFromMatrix4(this.scratchRotMat4);
      invOut.copy(fwdOut).transpose();
    } else {
      invOut.setFromMatrix4(this.scratchRotMat4).transpose();
    }
  }

  private setSurfaceReady(ready: boolean): void { if (this.surfaceReady !== ready) { this.surfaceReady = ready; this.onSurfaceReadyChange?.(ready); } }
  private setGasGiantReady(ready: boolean): void { if (this.gasGiantReady !== ready) { this.gasGiantReady = ready; this.onGasGiantReadyChange?.(ready); } }

  private pushSurfaceParameters(): void {
    const m = this.surfaceLayer.mesh;
    if (!m) return;
    m.setParameter('layers0', this.layers0); m.setParameter('layers1', this.layers1);
    m.setParameter('hasAtlas', this.hasAtlas && this.atlasTexture ? 1.0 : 0.0);
    m.setParameter('isLocked', this.isLocked);
    m.setParameter('lightDir', this.lightDir); m.setParameter('starColor', this.starColor);
    m.setParameter('lightDir2', this.lightDir2); m.setParameter('starColor2', this.starColor2);
    m.setParameter('ringShadowParams', this.ringShadowParams); m.setParameter('ringAxis', this.ringAxis);
    m.setParameter('oceanDeep', this.oceanDeep); m.setParameter('oceanShallow', this.oceanShallow);
    m.setParameter('landLow', this.landLow); m.setParameter('landHigh', this.landHigh);
    m.setParameter('flora', this.flora); m.setParameter('ice', this.ice);
    m.setParameter('atmo', this.atmo); m.setParameter('cityColor', this.cityColor);
    m.setParameter('physA', this.physA); m.setParameter('flagsA', this.flagsA);
    m.setParameter('tuningA', this.tuningA); m.setParameter('cloudShadowA', this.cloudShadowA);
    m.setParameter('fwdMeshRot', this.surfFwdRot);
  }

  private pushGasGiantParameters(): void {
    const m = this.gasGiantLayer.mesh;
    if (!m) return;
    m.setParameter('lightDir', this.lightDir); m.setParameter('starColor', this.starColor);
    m.setParameter('bandPrimary', this.oceanDeep); m.setParameter('bandSecondary', this.landLow);
    m.setParameter('atmoColor', this.atmo); m.setParameter('gasParams', this.gasParams);
    m.setParameter('gasStyle', this.gasStyle);
  }

  private pushAuroraParameters(): void {
    const m = this.auroraLayer.mesh;
    if (!m) return;
    m.setParameter('lightDir', this.lightDir); m.setParameter('auroraParams', this.auroraParams);
    m.setParameter('auroraStyle', this.auroraStyle); m.setParameter('auroraGeo', this.auroraGeo);
    m.setParameter('auroraLowerCol', this.auroraLowerCol); m.setParameter('auroraCoreCol', this.auroraCoreCol);
    m.setParameter('auroraUpperCol', this.auroraUpperCol);
  }
}
