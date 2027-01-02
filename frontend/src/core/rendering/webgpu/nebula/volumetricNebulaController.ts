/**
 * Zook Astro — WebGPU Multi-Surface Volumetric Nebula Controller
 *
 * Owns 6 acyclic `Storage3DTexture` volumes + cached 2D `streamsTex` filament chart:
 *   1. `matterTex`      (`224×144×144`, `RGBA8`)
 *   2. `surfaceTex`     (`224×144×144`, `RGBA8`)
 *   3. `coreTex`        (`160×96×96`,   `RGBA8`)
 *   4. `occupancyTex`   (`56×36×36`,    `RGBA8`)
 *   5. `directLightTex` (`128×80×80`,   `RGBA16F`)
 *   6. `illumTex`       (`128×80×80`,   `RGBA16F`)
 */

import * as THREE from 'three';
import {
  ClampToEdgeWrapping,
  HalfFloatType,
  LinearFilter,
  RGBAFormat,
  Storage3DTexture,
  UnsignedByteType,
  type WebGPURenderer,
} from 'three/webgpu';
import { getSharedNebulaNoiseTexture } from './volumetricNebulaNoise';
import { getCachedStreamsTexture, refillStreamsTexture } from './volumetricNebulaStreams';
import {
  createMatterAndSurfaceBakeKernel,
  createNebulaBakeUniforms,
  createOccupancyBakeKernel,
  type NebulaBakeUniforms,
} from './volumetricNebulaBake';
import { createCoreBakeKernel } from './volumetricNebulaCoreBake';
import {
  createDirectShadowKernel,
  createTransportBakeKernel,
} from './volumetricNebulaLighting';
import {
  createNebulaRaymarchUniforms,
  createVolumetricNebulaRaymarchMaterial,
  type NebulaRaymarchUniforms,
} from './volumetricNebulaRaymarch';
import {
  CORE_DIM,
  LIGHT_DIM,
  MATTER_DIM,
  MORPHOLOGY_ID_MAP,
  OCC_DIM,
  STAGE_ID_MAP,
  normalizeBlobAnchors,
  resolveStepBudget,
  type VolumetricNebulaParams,
  type VolumetricNebulaPhase,
  type VolumetricNebulaQuality,
  type VolumetricNebulaStatus,
} from './volumetricNebulaTypes';

function createVolume3D(
  dims: readonly [number, number, number],
  name: string,
  texType: typeof UnsignedByteType | typeof HalfFloatType
): Storage3DTexture {
  const tex = new Storage3DTexture(dims[0], dims[1], dims[2]);
  tex.name = name;
  tex.type = texType;
  tex.format = RGBAFormat;
  tex.generateMipmaps = false;
  tex.mipmapsAutoUpdate = false;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.wrapR = ClampToEdgeWrapping;
  return tex;
}

export interface VolumetricNebulaControllerOptions {
  renderer: WebGPURenderer;
  parentGroup: THREE.Group;
  onStatusChange?: (status: VolumetricNebulaStatus) => void;
}

export class VolumetricNebulaController {
  private readonly renderer: WebGPURenderer;
  private readonly parentGroup: THREE.Group;
  private readonly onStatusChange?: (status: VolumetricNebulaStatus) => void;

  private readonly matterTex: Storage3DTexture;
  private readonly surfaceTex: Storage3DTexture;
  private readonly coreTex: Storage3DTexture;
  private readonly occupancyTex: Storage3DTexture;
  private readonly directLightTex: Storage3DTexture;
  private readonly illumTex: Storage3DTexture;
  private readonly streamsTex: THREE.DataTexture;

  private readonly bakeUniforms: NebulaBakeUniforms;
  private readonly rayUniforms: NebulaRaymarchUniforms;
  private readonly matterSurfaceKernel: ReturnType<typeof createMatterAndSurfaceBakeKernel>;
  private readonly coreKernel: ReturnType<typeof createCoreBakeKernel>;
  private readonly occupancyKernel: ReturnType<typeof createOccupancyBakeKernel>;
  private readonly shadowKernel: ReturnType<typeof createDirectShadowKernel>;
  private readonly transportKernel: ReturnType<typeof createTransportBakeKernel>;

  private readonly geometry: THREE.BoxGeometry;
  private readonly material: ReturnType<typeof createVolumetricNebulaRaymarchMaterial>;
  private readonly mesh: THREE.Mesh;

  private lastBakeKey = '';
  private lastStreamSeed = -1;
  private bakeGeneration = 0;
  private baking = false;
  private ready = false;
  private disposed = false;
  private lastBakeMs = 0;
  private quality: VolumetricNebulaQuality = 'quality';
  private depthTest = true;
  private isDragging = false;
  private pendingBakeTimer: number | null = null;
  private lastBakeStartMs = 0;

  private readonly prevCamPos = new THREE.Vector3(1e9, 1e9, 1e9);
  private readonly prevCamQuat = new THREE.Quaternion(0, 0, 0, 1);
  private idleSec = 0;
  private currentSteps = 180;
  private currentFine = 1.0;
  private lastReportedPhase: VolumetricNebulaPhase = 'baking';
  private lastReportedSteps = 0;

  constructor(opts: VolumetricNebulaControllerOptions) {
    this.renderer = opts.renderer;
    this.parentGroup = opts.parentGroup;
    this.onStatusChange = opts.onStatusChange;

    const noiseTex = getSharedNebulaNoiseTexture();
    // Dedicated owned streams texture (refilled in place for WebGPU bind-group safety)
    const initialStreams = getCachedStreamsTexture(50703132);
    const clonedData = new Uint8Array((initialStreams.image as { data: Uint8Array }).data);
    this.streamsTex = new THREE.DataTexture(clonedData, 1024, 512, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.streamsTex.minFilter = THREE.LinearMipmapLinearFilter;
    this.streamsTex.magFilter = THREE.LinearFilter;
    this.streamsTex.wrapS = THREE.ClampToEdgeWrapping;
    this.streamsTex.wrapT = THREE.RepeatWrapping;
    this.streamsTex.generateMipmaps = true;
    this.streamsTex.unpackAlignment = 1;
    this.streamsTex.needsUpdate = true;

    this.matterTex = createVolume3D(MATTER_DIM, 'VolNeb_Matter', UnsignedByteType);
    this.surfaceTex = createVolume3D(MATTER_DIM, 'VolNeb_Surface', UnsignedByteType);
    this.coreTex = createVolume3D(CORE_DIM, 'VolNeb_Core', UnsignedByteType);
    this.occupancyTex = createVolume3D(OCC_DIM, 'VolNeb_Occ', UnsignedByteType);
    this.directLightTex = createVolume3D(LIGHT_DIM, 'VolNeb_Direct', HalfFloatType);
    this.illumTex = createVolume3D(LIGHT_DIM, 'VolNeb_Illum', HalfFloatType);

    this.bakeUniforms = createNebulaBakeUniforms();
    this.rayUniforms = createNebulaRaymarchUniforms();

    this.matterSurfaceKernel = createMatterAndSurfaceBakeKernel(
      this.matterTex,
      this.surfaceTex,
      noiseTex,
      this.streamsTex,
      this.bakeUniforms
    );
    this.coreKernel = createCoreBakeKernel(this.coreTex, noiseTex, this.bakeUniforms);
    this.occupancyKernel = createOccupancyBakeKernel(
      this.matterTex,
      this.surfaceTex,
      this.coreTex,
      this.occupancyTex,
      this.bakeUniforms
    );
    this.shadowKernel = createDirectShadowKernel(
      this.matterTex,
      this.coreTex,
      this.directLightTex,
      this.bakeUniforms
    );
    this.transportKernel = createTransportBakeKernel(
      this.matterTex,
      this.directLightTex,
      this.illumTex,
      this.bakeUniforms
    );

    this.geometry = new THREE.BoxGeometry(2, 2, 2);
    this.material = createVolumetricNebulaRaymarchMaterial(
      this.matterTex,
      this.surfaceTex,
      this.coreTex,
      this.occupancyTex,
      this.directLightTex,
      this.illumTex,
      noiseTex,
      this.streamsTex,
      this.rayUniforms,
      this.depthTest
    );
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'VolumetricNebulaBox';
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => null;
    this.mesh.visible = false;
    this.parentGroup.add(this.mesh);
  }

  public isReady(): boolean {
    return this.ready && !this.disposed;
  }

  public setDragging(dragging: boolean): void {
    this.isDragging = dragging;
    if (!dragging && this.pendingBakeTimer !== null) {
      window.clearTimeout(this.pendingBakeTimer);
      this.pendingBakeTimer = null;
      this.scheduleBake();
    }
  }

  public setParams(params: VolumetricNebulaParams): void {
    if (this.disposed) return;

    const morphId = MORPHOLOGY_ID_MAP[params.morphology];
    const isBipolar = morphId === 0;
    const domScale: [number, number, number] = isBipolar ? [1.55, 0.88, 0.88] : [1.0, 1.0, 1.0];

    // Elongated X-aligned Chrysalis tilted gracefully diagonally
    if (isBipolar) {
      this.mesh.scale.set(
        Math.max(1, params.radiusX * 1.46),
        Math.max(1, params.radiusY * 0.84),
        Math.max(1, params.radiusZ * 0.84)
      );
      this.mesh.rotation.set(0.10, -0.14, 0.56);
    } else {
      this.mesh.scale.set(
        Math.max(1, params.radiusX),
        Math.max(1, params.radiusY),
        Math.max(1, params.radiusZ)
      );
      this.mesh.rotation.set(0, 0, 0);
    }

    this.mesh.renderOrder = params.renderOrder ?? 1;
    const wantDepthTest = params.depthTest ?? true;
    if (wantDepthTest !== this.depthTest) {
      this.depthTest = wantDepthTest;
      this.material.depthTest = wantDepthTest;
      this.material.needsUpdate = true;
    }

    const seedNorm = (Math.abs(params.seed) % 9973) / 17.0;
    const dustBake = Number((params.dustScale ?? 1.2).toFixed(2));
    const blobs = normalizeBlobAnchors(params.blobAnchors);
    const sl = params.sliders;
    const ls = params.layerSeeds;
    const gd = params.galaxyDisk;

    const geo0: [number, number, number, number] = [sl?.wind ?? 0.42, sl?.outflow ?? 0.68, sl?.flare ?? 0.50, sl?.companion ?? 0.34];
    const geo1: [number, number, number, number] = [sl?.spacing ?? 0.51, sl?.turbulence ?? 0.52, sl?.evolution ?? 0.57, sl?.thickness ?? 0.42];
    const threadSeed = (ls?.threads ?? params.seed + 23) >>> 0;
    const sVec: [number, number, number, number] = [
      ((ls?.form ?? params.seed) % 9973) / 17.0,
      ((ls?.pulses ?? params.seed + 11) % 9973) / 17.0,
      (threadSeed % 9973) / 17.0,
      ((ls?.dust ?? params.seed + 37) % 9973) / 17.0,
    ];
    const gal0: [number, number, number, number] = [gd?.morphologyId ?? 0, gd?.armCount ?? 4, gd?.armWinding ?? 1.5, gd?.armWidth ?? 1.0];
    const gal1: [number, number, number, number] = [gd?.armStrength ?? 1.0, gd?.coreRadiusFraction ?? 0.16, gd?.overallDensityScale ?? 1.0, seedNorm];

    // Update instant zero-rebake raymarch uniforms
    this.quality = params.quality ?? 'quality';
    this.rayUniforms.uStageMode.value = STAGE_ID_MAP[params.stage ?? 'fine'];
    this.rayUniforms.uMorphology.value = morphId;
    this.rayUniforms.uSeed.value = seedNorm;
    this.rayUniforms.uDomainScale.value.set(...domScale);
    this.rayUniforms.uInnerColor.value.set(params.innerColorHex || '#5ee7ff');
    this.rayUniforms.uOuterColor.value.set(params.outerColorHex || '#a864e8');
    this.rayUniforms.uAccentColor.value.set(params.accentColorHex || '#f5b84c');
    this.rayUniforms.uDustColor.value.set(params.dustColorHex || '#6b280c');
    this.rayUniforms.uEmissionScale.value = params.emissionScale ?? 1.05;
    this.rayUniforms.uDustScale.value = params.dustScale ?? 1.2;
    this.rayUniforms.uExposure.value = params.exposure ?? 1.05;
    this.rayUniforms.uExcitation.value = params.excitation ?? sl?.excitation ?? 0.63;
    this.rayUniforms.uFilaments.value = params.filaments ?? sl?.filaments ?? 0.73;
    this.rayUniforms.uEmbedStars.value = params.embedStars === false ? 0.0 : 1.0;
    this.rayUniforms.uToneMapInline.value = params.toneMapInline ? 1.0 : 0.0;
    this.rayUniforms.uNearFadeStart.value = params.nearFadeStart ?? 0.0;
    this.rayUniforms.uNearFadeEnd.value = params.nearFadeEnd ?? 0.0;

    // Refresh branching filament chart only when `threads` seed changes (bipolar)
    if (isBipolar && threadSeed !== this.lastStreamSeed) {
      this.lastStreamSeed = threadSeed;
      refillStreamsTexture(this.streamsTex, threadSeed || 50703132);
    }

    const bakeKey = `${morphId}|${seedNorm.toFixed(3)}|${dustBake.toFixed(1)}|${geo0.map((v) => v.toFixed(2)).join(',')}|${geo1.map((v) => v.toFixed(2)).join(',')}|${sVec.map((v) => v.toFixed(2)).join(',')}|${blobs.map((b) => b.map((v) => v.toFixed(2)).join(',')).join(';')}|${gal0.map((v) => v.toFixed(2)).join(',')}|${gal1.map((v) => v.toFixed(2)).join(',')}`;
    if (bakeKey !== this.lastBakeKey) {
      this.lastBakeKey = bakeKey;
      this.bakeUniforms.uMorphology.value = morphId;
      this.bakeUniforms.uSeed.value = seedNorm;
      this.bakeUniforms.uDustScale.value = Math.max(0.25, Math.min(2.6, params.dustScale ?? 1.2));
      this.bakeUniforms.uDomainScale.value.set(...domScale);
      this.bakeUniforms.uGeo0.value.set(...geo0);
      this.bakeUniforms.uGeo1.value.set(...geo1);
      this.bakeUniforms.uSeedVec.value.set(...sVec);
      this.bakeUniforms.uBlob0.value.set(...blobs[0]);
      this.bakeUniforms.uBlob1.value.set(...blobs[1]);
      this.bakeUniforms.uBlob2.value.set(...blobs[2]);
      this.bakeUniforms.uBlob3.value.set(...blobs[3]);
      this.bakeUniforms.uGalaxy0.value.set(...gal0);
      this.bakeUniforms.uGalaxy1.value.set(...gal1);

      if (this.isDragging) {
        const elapsed = performance.now() - this.lastBakeStartMs;
        if (elapsed < 65) {
          if (this.pendingBakeTimer === null) {
            this.pendingBakeTimer = window.setTimeout(() => {
              this.pendingBakeTimer = null;
              this.scheduleBake();
            }, Math.max(10, 65 - elapsed));
          }
          return;
        }
      }
      this.scheduleBake();
    }
  }

  private scheduleBake(): void {
    const gen = ++this.bakeGeneration;
    this.lastBakeStartMs = performance.now();
    this.baking = true;
    this.emitStatus('baking', this.currentSteps, false);

    void (async () => {
      const t0 = performance.now();
      try {
        await this.renderer.computeAsync(this.matterSurfaceKernel);
        if (this.disposed || gen !== this.bakeGeneration) return;
        await this.renderer.computeAsync(this.coreKernel);
        if (this.disposed || gen !== this.bakeGeneration) return;
        await this.renderer.computeAsync(this.occupancyKernel);
        if (this.disposed || gen !== this.bakeGeneration) return;
        await this.renderer.computeAsync(this.shadowKernel);
        if (this.disposed || gen !== this.bakeGeneration) return;
        await this.renderer.computeAsync(this.transportKernel);
        if (this.disposed || gen !== this.bakeGeneration) return;

        this.lastBakeMs = Math.max(0.1, performance.now() - t0);
        this.baking = false;
        this.ready = true;
        this.mesh.visible = true;
        this.idleSec = 0;
        this.emitStatus('orbit', this.currentSteps, false);
      } catch (err) {
        if (!this.disposed && gen === this.bakeGeneration) {
          this.baking = false;
          console.error('[VolumetricNebulaController] GPU bake failed:', err);
        }
      }
    })();
  }

  public syncFrame(
    timeSec: number,
    deltaSec: number,
    camera: THREE.Camera,
    overrides?: {
      emissionScale?: number;
      dustScale?: number;
      exposure?: number;
      stage?: 'source' | 'relit' | 'fine';
      quality?: VolumetricNebulaQuality;
    }
  ): void {
    if (this.disposed || !this.ready) return;

    this.rayUniforms.uTime.value = timeSec;
    if (overrides) {
      if (overrides.emissionScale !== undefined) this.rayUniforms.uEmissionScale.value = overrides.emissionScale;
      if (overrides.dustScale !== undefined) this.rayUniforms.uDustScale.value = overrides.dustScale;
      if (overrides.exposure !== undefined) this.rayUniforms.uExposure.value = overrides.exposure;
      if (overrides.stage !== undefined) this.rayUniforms.uStageMode.value = STAGE_ID_MAP[overrides.stage];
      if (overrides.quality !== undefined) this.quality = overrides.quality;
    }

    const posMoved = this.prevCamPos.distanceToSquared(camera.position) > 0.0004;
    const rotMoved = 1 - Math.abs(this.prevCamQuat.dot(camera.quaternion)) > 0.00001;
    if (posMoved || rotMoved) {
      this.prevCamPos.copy(camera.position);
      this.prevCamQuat.copy(camera.quaternion);
      this.idleSec = 0;
    } else {
      this.idleSec = Math.min(10, this.idleSec + deltaSec);
    }

    const settled = this.idleSec > 0.28;
    const desiredSteps = resolveStepBudget(this.quality, settled);
    const blend = Math.min(1, deltaSec * 6.5);
    this.currentSteps += (desiredSteps - this.currentSteps) * blend;
    if (Math.abs(desiredSteps - this.currentSteps) < 1.5) this.currentSteps = desiredSteps;
    this.currentFine += ((settled ? 1.2 : 1.0) - this.currentFine) * blend;

    const roundedSteps = Math.round(this.currentSteps);
    this.rayUniforms.uSteps.value = roundedSteps;
    this.rayUniforms.uFineDetail.value = this.currentFine;

    const phase: VolumetricNebulaPhase = this.baking ? 'baking' : settled ? 'settled' : 'orbit';
    if (phase !== this.lastReportedPhase || Math.abs(roundedSteps - this.lastReportedSteps) >= 12) {
      this.emitStatus(phase, roundedSteps, settled);
    }
  }

  private emitStatus(phase: VolumetricNebulaPhase, steps: number, settled: boolean): void {
    this.lastReportedPhase = phase;
    this.lastReportedSteps = steps;
    this.onStatusChange?.({ phase, ready: this.ready, bakeMs: this.lastBakeMs, steps, settled });
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.bakeGeneration++;
    if (this.pendingBakeTimer !== null) {
      window.clearTimeout(this.pendingBakeTimer);
      this.pendingBakeTimer = null;
    }
    this.parentGroup.remove(this.mesh);
    this.geometry.dispose();
    this.material.dispose();
    this.matterTex.dispose();
    this.surfaceTex.dispose();
    this.coreTex.dispose();
    this.occupancyTex.dispose();
    this.directLightTex.dispose();
    this.illumTex.dispose();
    this.streamsTex.dispose();
  }
}
