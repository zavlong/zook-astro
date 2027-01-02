/**
 * Zook Astro — Shared Types & Pure Helpers for `GslGlobeController`
 *
 * Extracted from `gslGlobeController.ts` so controller orchestration stays well under 500 lines.
 */

import type * as THREE from 'three';
import type { SplatMesh } from 'gaussian-splat-lite';
import type { WebGPURenderer } from 'three/webgpu';
import type { VolumetricSplatsMode } from '../../graphicsSettings';
import type { PlanetParams } from '../planetGen/planetParams';
import type { PlanetVisualPalette } from '../planetGen/planetParamsBuilder';
import type { MagnetosphericAuroraParams } from './auroraPhysics';

export interface GslGlobeControllerOptions {
  renderer: THREE.WebGLRenderer | WebGPURenderer;
  scene: THREE.Scene;
  spinGroup: THREE.Group;
  isWebGpu: boolean;
  atlasTexture: THREE.DataArrayTexture | null;
  radius?: number;
  onSurfaceReadyChange?: (ready: boolean) => void;
  onCloudReadyChange?: (ready: boolean) => void;
  onGasGiantReadyChange?: (ready: boolean) => void;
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
  lightDir2?: THREE.Vector3;
  starColor2?: THREE.Vector3;
  ringShadowParams?: THREE.Vector4;
  ringAxis?: THREE.Vector3;
  colonyIntensity?: number;
  cityColor?: THREE.Color;
  auroraIntensity?: number;
  auroraConfig?: MagnetosphericAuroraParams;
  gasGiantStyle?: number;
}

export interface ManagedSplatLayer {
  mesh: SplatMesh | null;
  count: number;
}

export function createGlobeWorker(): Worker {
  return new Worker(new URL('./gslGlobeWorker.ts', import.meta.url), { type: 'module' });
}

export function disposeLayer(layer: ManagedSplatLayer): void {
  if (layer.mesh) {
    layer.mesh.removeFromParent();
    layer.mesh.dispose();
    layer.mesh = null;
  }
  layer.count = 0;
}
