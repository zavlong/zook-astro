/**
 * Two-pass WebGPU sky/local rendering helpers and shared frame state for SystemScene3D.
 *
 * Pass 1 (Sky Scene): background `#02040b`, deep-space starfield, planetary nebula
 * skybox, and `TSLSkyBillboard` on a fixed sky sphere around `(0, 0, 0)` (`depthWrite: false`).
 * Pass 2 (Local Focus Scene): camera-relative `f32` bodies near `(0, 0, 0)` rendered
 * with `autoClearColor = false` (preserving Pass 1 color via `GPULoadOp.Load`) and
 * `autoClearDepth = true` (fresh depth buffer via `depthLoadOp: GPULoadOp.Clear`) and
 * tight local `near/far` clip planes.
 */

import * as THREE from 'three';
import type { TSLSkyBillboardHandle } from '../../../core/rendering/webgpu';
import type { SelectedMapEntity } from '../types';
import type { BodyLODClassification, OrreryOriginStore, Vec3F64 } from './orreryFloatingOrigin';

export function createDefaultBodyLOD(): BodyLODClassification {
  return {
    tier: 'sky-sprite',
    spriteAlpha: 1,
    meshOpacity: 0,
    simplified: true,
    renderMesh: false,
    enableAtmosphere: false,
    enableRings: false,
    enableDetailTextures: false,
  };
}

export function computeUnitLightDirF64(
  bodyWorld: Readonly<Vec3F64>,
  starWorld: Readonly<Vec3F64>,
  out: THREE.Vector3
): boolean {
  const lx = starWorld.x - bodyWorld.x;
  const ly = starWorld.y - bodyWorld.y;
  const lz = starWorld.z - bodyWorld.z;
  const len = Math.hypot(lx, ly, lz);
  if (len <= 1e-9) return false;
  const inv = 1 / len;
  out.set(lx * inv, ly * inv, lz * inv);
  return true;
}

export const SKY_BACKGROUND_COLOR = new THREE.Color('#02040b');
export const SKY_CAMERA_NEAR = 0.5;
export const SKY_CAMERA_FAR = 5000;

export interface OrreryFrameBounds {
  minSurfaceDist: number;
  maxLocalDist: number;
  hasLocalBody: boolean;
}

export function createFrameBounds(): OrreryFrameBounds {
  return {
    minSurfaceDist: Infinity,
    maxLocalDist: 0,
    hasLocalBody: false,
  };
}

export function resetFrameBounds(bounds: OrreryFrameBounds): void {
  bounds.minSurfaceDist = Infinity;
  bounds.maxLocalDist = 0;
  bounds.hasLocalBody = false;
}

export function recordLocalBodyDist(
  bounds: OrreryFrameBounds,
  distance: number,
  boundingRadius: number
): void {
  if (!Number.isFinite(distance) || distance < 0) return;
  const safeRadius = Math.max(0, boundingRadius);
  const surfaceDist = Math.max(1e-4, distance - safeRadius);
  const farDist = distance + safeRadius;
  if (surfaceDist < bounds.minSurfaceDist) bounds.minSurfaceDist = surfaceDist;
  if (farDist > bounds.maxLocalDist) bounds.maxLocalDist = farDist;
  bounds.hasLocalBody = true;
}

export function getTrackedEntityKey(target: SelectedMapEntity): string {
  if (target.kind === 'star') return `s:${target.starIdx}`;
  if (target.kind === 'planet') return `p:${target.zoneIdx}:${target.bodyIdx}`;
  if (target.kind === 'moon') return `m:${target.zoneIdx}:${target.bodyIdx}:${target.moonIdx}`;
  if (target.kind === 'station') {
    return target.moonIdx !== undefined
      ? `stm:${target.zoneIdx}:${target.bodyIdx}:${target.moonIdx}`
      : `st:${target.zoneIdx}:${target.bodyIdx}`;
  }
  return '';
}

const SCRATCH_COLOR = new THREE.Color();

export function hexToRgbTuple(hex: string, brightness = 1.0): [number, number, number] {
  SCRATCH_COLOR.set(hex || '#ffffff');
  return [
    Math.min(1, SCRATCH_COLOR.r * brightness),
    Math.min(1, SCRATCH_COLOR.g * brightness),
    Math.min(1, SCRATCH_COLOR.b * brightness),
  ];
}

export function syncSkyCamera(
  skyCamera: THREE.PerspectiveCamera,
  localCamera: THREE.Camera
): void {
  skyCamera.position.set(0, 0, 0);
  skyCamera.quaternion.copy(localCamera.quaternion);
  if (localCamera instanceof THREE.PerspectiveCamera) {
    if (
      skyCamera.fov !== localCamera.fov ||
      skyCamera.aspect !== localCamera.aspect ||
      skyCamera.near !== SKY_CAMERA_NEAR ||
      skyCamera.far !== SKY_CAMERA_FAR
    ) {
      skyCamera.fov = localCamera.fov;
      skyCamera.aspect = localCamera.aspect;
      skyCamera.near = SKY_CAMERA_NEAR;
      skyCamera.far = SKY_CAMERA_FAR;
      skyCamera.updateProjectionMatrix();
    }
  }
  skyCamera.updateMatrixWorld();
}

export function updateLocalCameraClipPlanes(
  localCamera: THREE.Camera,
  bounds: Readonly<OrreryFrameBounds>,
  camDistToTarget: number
): void {
  if (!(localCamera instanceof THREE.PerspectiveCamera)) return;
  const safeTargetDist = Number.isFinite(camDistToTarget) && camDistToTarget > 0 ? camDistToTarget : 1;
  const minRefDist = bounds.hasLocalBody
    ? Math.min(bounds.minSurfaceDist, safeTargetDist)
    : safeTargetDist;

  const desiredNear = Math.max(1e-5, Math.min(0.5, minRefDist * 0.05));
  const desiredFar = Math.max(
    2000,
    bounds.hasLocalBody ? bounds.maxLocalDist * 2.5 : 2000,
    safeTargetDist * 12
  );

  if (
    Math.abs(localCamera.near - desiredNear) / Math.max(1e-6, localCamera.near) > 0.04 ||
    Math.abs(localCamera.far - desiredFar) / Math.max(1e-6, localCamera.far) > 0.04
  ) {
    localCamera.near = desiredNear;
    localCamera.far = desiredFar;
    localCamera.updateProjectionMatrix();
  }
}

export function flushSkyBillboards(
  originStore: OrreryOriginStore,
  billboard: TSLSkyBillboardHandle
): void {
  const count = Math.min(originStore.activeSkySlotCount, billboard.maxCount);
  const slots = originStore.skySlots;
  for (let i = 0; i < count; i++) {
    const s = slots[i];
    billboard.updateSlot(i, s.x, s.y, s.z, s.r, s.g, s.b, s.sizePx, s.alpha, s.kind);
  }
  billboard.commit(count);
}

type TwoPassRendererLike = {
  autoClear: boolean;
  autoClearColor: boolean;
  autoClearDepth: boolean;
  autoClearStencil: boolean;
  render: (scene: THREE.Scene, camera: THREE.Camera) => void;
};

/**
 * Renders Pass 1 (Sky Scene) followed by Pass 2 (Local Focus Scene) cleanly on
 * `three@0.174.0` `WebGPURenderer` (both WebGPU and WebGL2 backends).
 *
 * Keeping `localScene.background = null` and setting `autoClearColor = false`,
 * `autoClearDepth = true` on Pass 2 makes `WebGPUBackend.beginRender` emit
 * `colorAttachment.loadOp = GPULoadOp.Load` (preserving Pass 1 MSAA/HDR color)
 * and `depthStencilAttachment.depthLoadOp = GPULoadOp.Clear` (fresh depth buffer)
 * in one pass, avoiding the extra render pass + redundant `_renderOutput` blit
 * triggered by standalone `clearDepth()` in `three@0.174.0`.
 */
export function executeTwoPassOrreryRender(
  gl: TwoPassRendererLike,
  skyScene: THREE.Scene,
  skyCamera: THREE.PerspectiveCamera,
  localScene: THREE.Scene,
  localCamera: THREE.Camera
): void {
  skyScene.background = SKY_BACKGROUND_COLOR;
  gl.autoClear = true;
  gl.autoClearColor = true;
  gl.autoClearDepth = true;
  gl.autoClearStencil = true;
  gl.render(skyScene, skyCamera);

  if (localScene.background !== null) {
    localScene.background = null;
  }
  gl.autoClear = true;
  gl.autoClearColor = false;
  gl.autoClearDepth = true;
  gl.autoClearStencil = false;
  gl.render(localScene, localCamera);

  gl.autoClear = true;
  gl.autoClearColor = true;
  gl.autoClearDepth = true;
  gl.autoClearStencil = true;
}

export function restoreRendererAutoClear(gl: TwoPassRendererLike): void {
  gl.autoClear = true;
  gl.autoClearColor = true;
  gl.autoClearDepth = true;
  gl.autoClearStencil = true;
}
