/**
 * Zook Astro — WebGPU 3D Volumetric Nebula Controller
 *
 * Self-contained lifecycle owner for the 4 acyclic `Storage3DTexture` volumes
 * (`matterTex`, `occupancyTex`, `directLightTex`, `illumTex`), compute baker
 * kernels, bounding-box raymarch mesh, camera-motion adaptive step governor,
 * and clean StrictMode-safe disposal.
 */

import * as THREE from 'three';
import {
  ClampToEdgeWrapping,
  HalfFloatType,
  LinearFilter,
  RGBAFormat,
  Storage3DTexture,
  type WebGPURenderer,
} from 'three/webgpu';
import { getSharedNebulaNoiseTexture } from './volumetricNebulaNoise';
import {
  createMatterBakeKernel,
  createNebulaBakeUniforms,
  createOccupancyBakeKernel,
  type NebulaBakeUniforms,
} from './volumetricNebulaBake';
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

function createVolume3D(dims: readonly [number, number, number], name: string): Storage3DTexture {
  const tex = new Storage3DTexture(dims[0], dims[1], dims[2]);
  tex.name = name;
  tex.type = HalfFloatType;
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
  private readonly occupancyTex: Storage3DTexture;
  private readonly directLightTex: Storage3DTexture;
  private readonly illumTex: Storage3DTexture;
  private readonly bakeUniforms: NebulaBakeUniforms;
  private readonly rayUniforms: NebulaRaymarchUniforms;

  private readonly matterKernel: ReturnType<typeof createMatterBakeKernel>;
  private readonly occupancyKernel: ReturnType<typeof createOccupancyBakeKernel>;
  private readonly shadowKernel: ReturnType<typeof createDirectShadowKernel>;
  private readonly transportKernel: ReturnType<typeof createTransportBakeKernel>;

  private readonly geometry: THREE.BoxGeometry;
  private material: ReturnType<typeof createVolumetricNebulaRaymarchMaterial>;
  private readonly mesh: THREE.Mesh;

  private lastBakeKey = '';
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
  private currentSteps = 96;
  private currentFine = 1.0;
  private lastReportedPhase: VolumetricNebulaPhase = 'baking';
  private lastReportedSteps = 0;

  constructor(opts: VolumetricNebulaControllerOptions) {
    this.renderer = opts.renderer;
    this.parentGroup = opts.parentGroup;
    this.onStatusChange = opts.onStatusChange;

    const noiseTex = getSharedNebulaNoiseTexture();
    this.matterTex = createVolume3D(MATTER_DIM, 'VolNebula_Matter');
    this.occupancyTex = createVolume3D(OCC_DIM, 'VolNebula_Occupancy');
    this.directLightTex = createVolume3D(LIGHT_DIM, 'VolNebula_DirectLight');
    this.illumTex = createVolume3D(LIGHT_DIM, 'VolNebula_Illum');

    this.bakeUniforms = createNebulaBakeUniforms();
    this.rayUniforms = createNebulaRaymarchUniforms();

    this.matterKernel = createMatterBakeKernel(this.matterTex, noiseTex, this.bakeUniforms);
    this.occupancyKernel = createOccupancyBakeKernel(this.matterTex, this.occupancyTex);
    this.shadowKernel = createDirectShadowKernel(this.matterTex, this.directLightTex, this.bakeUniforms);
    this.transportKernel = createTransportBakeKernel(
      this.matterTex,
      this.directLightTex,
      this.illumTex,
      this.bakeUniforms
    );

    this.geometry = new THREE.BoxGeometry(2, 2, 2);
    this.material = createVolumetricNebulaRaymarchMaterial(
      this.matterTex,
      this.occupancyTex,
      this.directLightTex,
      this.illumTex,
      noiseTex,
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
    const seedNorm = (Math.abs(params.seed) % 9973) / 17.0;
    const dustBake = Number((params.dustScale ?? 1.2).toFixed(2));
    const blobs = normalizeBlobAnchors(params.blobAnchors);
    const sl = params.sliders;
    const ls = params.layerSeeds;
    const gd = params.galaxyDisk;

    const geo0: [number, number, number, number] = [sl?.wind ?? 0.42, sl?.outflow ?? 0.68, sl?.flare ?? 0.50, sl?.companion ?? 0.34];
    const geo1: [number, number, number, number] = [sl?.spacing ?? 0.51, sl?.turbulence ?? 0.52, sl?.evolution ?? 0.57, sl?.thickness ?? 0.42];
    const sVec: [number, number, number, number] = [
      ((ls?.form ?? params.seed) % 9973) / 17.0,
      ((ls?.pulses ?? params.seed + 11) % 9973) / 17.0,
      ((ls?.threads ?? params.seed + 23) % 9973) / 17.0,
      ((ls?.dust ?? params.seed + 37) % 9973) / 17.0,
    ];
    const gal0: [number, number, number, number] = [gd?.morphologyId ?? 0, gd?.armCount ?? 4, gd?.armWinding ?? 1.5, gd?.armWidth ?? 1.0];
    const gal1: [number, number, number, number] = [gd?.armStrength ?? 1.0, gd?.coreRadiusFraction ?? 0.16, gd?.overallDensityScale ?? 1.0, seedNorm];

    // Update bounding box scale & render flags immediately
    this.mesh.scale.set(
      Math.max(1, params.radiusX),
      Math.max(1, params.radiusY),
      Math.max(1, params.radiusZ)
    );
    this.mesh.renderOrder = params.renderOrder ?? 1;
    const wantDepthTest = params.depthTest ?? true;
    if (wantDepthTest !== this.depthTest) {
      this.depthTest = wantDepthTest;
      this.material.depthTest = wantDepthTest;
      this.material.needsUpdate = true;
    }

    // Update instant zero-rebake raymarch uniforms
    this.quality = params.quality ?? 'quality';
    this.rayUniforms.uStageMode.value = STAGE_ID_MAP[params.stage ?? 'fine'];
    this.rayUniforms.uMorphology.value = morphId;
    this.rayUniforms.uSeed.value = seedNorm;
    this.rayUniforms.uInnerColor.value.set(params.innerColorHex || '#7be8ff');
    this.rayUniforms.uOuterColor.value.set(params.outerColorHex || '#c084fc');
    this.rayUniforms.uAccentColor.value.set(params.accentColorHex || '#fbbf24');
    this.rayUniforms.uDustColor.value.set(params.dustColorHex || '#9a4618');
    this.rayUniforms.uEmissionScale.value = params.emissionScale ?? 1.05;
    this.rayUniforms.uDustScale.value = params.dustScale ?? 1.2;
    this.rayUniforms.uExposure.value = params.exposure ?? 1.05;
    this.rayUniforms.uExcitation.value = params.excitation ?? sl?.excitation ?? 0.63;
    this.rayUniforms.uFilaments.value = params.filaments ?? sl?.filaments ?? 0.73;
    this.rayUniforms.uEmbedStars.value = params.embedStars === false ? 0.0 : 1.0;
    this.rayUniforms.uToneMapInline.value = params.toneMapInline ? 1.0 : 0.0;
    this.rayUniforms.uNearFadeStart.value = params.nearFadeStart ?? 0.0;
    this.rayUniforms.uNearFadeEnd.value = params.nearFadeEnd ?? 0.0;

    // Only re-bake the 3D GPU volumes when geometry, seeds, anchors, or galaxy params change
    const bakeKey = `${morphId}|${seedNorm.toFixed(3)}|${dustBake.toFixed(1)}|${geo0.map((v) => v.toFixed(2)).join(',')}|${geo1.map((v) => v.toFixed(2)).join(',')}|${sVec.map((v) => v.toFixed(2)).join(',')}|${blobs.map((b) => b.map((v) => v.toFixed(2)).join(',')).join(';')}|${gal0.map((v) => v.toFixed(2)).join(',')}|${gal1.map((v) => v.toFixed(2)).join(',')}`;

    if (bakeKey !== this.lastBakeKey) {
      this.lastBakeKey = bakeKey;
      this.bakeUniforms.uMorphology.value = morphId;
      this.bakeUniforms.uSeed.value = seedNorm;
      this.bakeUniforms.uDustScale.value = Math.max(0.25, Math.min(2.6, params.dustScale ?? 1.2));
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
        await this.renderer.computeAsync(this.matterKernel);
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
      if (overrides.emissionScale !== undefined) {
        this.rayUniforms.uEmissionScale.value = overrides.emissionScale;
      }
      if (overrides.dustScale !== undefined) {
        this.rayUniforms.uDustScale.value = overrides.dustScale;
      }
      if (overrides.exposure !== undefined) {
        this.rayUniforms.uExposure.value = overrides.exposure;
      }
      if (overrides.stage !== undefined) {
        this.rayUniforms.uStageMode.value = STAGE_ID_MAP[overrides.stage];
      }
      if (overrides.quality !== undefined) {
        this.quality = overrides.quality;
      }
    }

    // Track camera motion for adaptive orbit -> settled step refinement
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
    if (Math.abs(desiredSteps - this.currentSteps) < 1.5) {
      this.currentSteps = desiredSteps;
    }
    const desiredFine = settled ? 1.22 : 1.0;
    this.currentFine += (desiredFine - this.currentFine) * blend;

    const roundedSteps = Math.round(this.currentSteps);
    this.rayUniforms.uSteps.value = roundedSteps;
    this.rayUniforms.uFineDetail.value = this.currentFine;

    const phase: VolumetricNebulaPhase = this.baking
      ? 'baking'
      : settled
        ? 'settled'
        : 'orbit';
    if (phase !== this.lastReportedPhase || Math.abs(roundedSteps - this.lastReportedSteps) >= 8) {
      this.emitStatus(phase, roundedSteps, settled);
    }
  }

  private emitStatus(phase: VolumetricNebulaPhase, steps: number, settled: boolean): void {
    this.lastReportedPhase = phase;
    this.lastReportedSteps = steps;
    this.onStatusChange?.({
      phase,
      ready: this.ready,
      bakeMs: this.lastBakeMs,
      steps,
      settled,
    });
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
    this.occupancyTex.dispose();
    this.directLightTex.dispose();
    this.illumTex.dispose();
  }
}
