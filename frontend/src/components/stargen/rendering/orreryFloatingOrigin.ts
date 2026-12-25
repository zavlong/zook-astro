/**
 * Pure f64 floating-origin math, Pass 1 sky-sphere projection, pixel-diameter
 * LOD classification, and reusable frame-state store for SystemScene3D.
 * Zero React, zero DOM, zero Three.js dependencies.
 */

import { degToRad, smoothstep } from '../../../core/math/mathUtils';

export interface Vec3F64 { x: number; y: number; z: number; }
export interface CameraRelativeResult { dx: number; dy: number; dz: number; distance: number; }
export type BodyLODTier = 'sky-sprite' | 'crossfade' | 'full-3d';

export interface BodyLODClassification {
  tier: BodyLODTier;
  spriteAlpha: number;
  meshOpacity: number;
  simplified: boolean;
  renderMesh: boolean;
  enableAtmosphere: boolean;
  enableRings: boolean;
  enableDetailTextures: boolean;
}

/** 0 = distant planet/moon point billboard, 1 = distant star glow billboard. */
export type SkyBillboardKind = 0 | 1;

export interface SkyBillboardSlot {
  key: string;
  x: number; y: number; z: number;
  r: number; g: number; b: number;
  sizePx: number;
  alpha: number;
  kind: SkyBillboardKind;
}

export const DEFAULT_SKY_SPHERE_RADIUS = 400;
export const LOD_CROSSFADE_MIN_PX = 4;
export const LOD_CROSSFADE_MAX_PX = 12;
export const LOD_RINGS_MIN_PX = 12;
export const LOD_ATMOSPHERE_MIN_PX = 16;
export const LOD_DETAIL_TEXTURES_MIN_PX = 44;
const MIN_SAFE_DISTANCE = 1e-12;

/** Subtracts `cameraPos` from `bodyPos` in JS f64; pass `out` for zero allocations. */
export function computeCameraRelativeF64(
  bodyPos: Readonly<Vec3F64>,
  cameraPos: Readonly<Vec3F64>,
  out?: CameraRelativeResult
): CameraRelativeResult {
  const dx = bodyPos.x - cameraPos.x;
  const dy = bodyPos.y - cameraPos.y;
  const dz = bodyPos.z - cameraPos.z;
  const distance = Math.hypot(dx, dy, dz);
  const res = out ?? { dx: 0, dy: 0, dz: 0, distance: 0 };
  res.dx = dx; res.dy = dy; res.dz = dz; res.distance = distance;
  return res;
}

/** Computes `normalize(bodyPos - cameraPos) * skyRadius` in f64 for Pass 1 billboards. */
export function projectToSkySphereF64(
  bodyPos: Readonly<Vec3F64>,
  cameraPos: Readonly<Vec3F64>,
  skyRadius = DEFAULT_SKY_SPHERE_RADIUS,
  out?: Vec3F64
): Vec3F64 {
  const dx = bodyPos.x - cameraPos.x;
  const dy = bodyPos.y - cameraPos.y;
  const dz = bodyPos.z - cameraPos.z;
  const distance = Math.hypot(dx, dy, dz);
  const target = out ?? { x: 0, y: 0, z: 0 };
  if (distance <= MIN_SAFE_DISTANCE) {
    target.x = 0; target.y = 0; target.z = 0;
    return target;
  }
  const scale = skyRadius / distance;
  target.x = dx * scale; target.y = dy * scale; target.z = dz * scale;
  return target;
}

/** Exact screen-space diameter: `(2 * radius / (distanceToCamera * tan(fov/2))) * viewportHeight`. */
export function computePixelDiameter(
  radius: number,
  distanceToCamera: number,
  fovDeg: number,
  viewportHeight: number
): number {
  if (radius <= 0 || viewportHeight <= 0 || fovDeg <= 0) return 0;
  const tanHalfFov = Math.tan(degToRad(fovDeg) / 2);
  if (tanHalfFov <= MIN_SAFE_DISTANCE) return 0;
  return ((2 * radius) / (Math.max(distanceToCamera, MIN_SAFE_DISTANCE) * tanHalfFov)) * viewportHeight;
}

/** Classifies `< 4 px` sky-sprite, `4–12 px` smoothstep crossfade, and `> 12 px` full-3d LOD. */
export function classifyBodyLOD(
  pixelDiameter: number,
  out?: BodyLODClassification
): BodyLODClassification {
  const res: BodyLODClassification = out ?? {
    tier: 'sky-sprite', spriteAlpha: 1, meshOpacity: 0, simplified: true, renderMesh: false,
    enableAtmosphere: false, enableRings: false, enableDetailTextures: false,
  };
  if (Number.isNaN(pixelDiameter) || pixelDiameter < LOD_CROSSFADE_MIN_PX) {
    res.tier = 'sky-sprite'; res.spriteAlpha = 1; res.meshOpacity = 0;
    res.simplified = true; res.renderMesh = false;
    res.enableAtmosphere = false; res.enableRings = false; res.enableDetailTextures = false;
    return res;
  }
  if (pixelDiameter <= LOD_CROSSFADE_MAX_PX) {
    const t = smoothstep(
      (pixelDiameter - LOD_CROSSFADE_MIN_PX) / (LOD_CROSSFADE_MAX_PX - LOD_CROSSFADE_MIN_PX)
    );
    res.tier = 'crossfade'; res.spriteAlpha = 1 - t; res.meshOpacity = t;
    res.simplified = true; res.renderMesh = true;
    res.enableAtmosphere = false; res.enableRings = false; res.enableDetailTextures = false;
    return res;
  }
  res.tier = 'full-3d'; res.spriteAlpha = 0; res.meshOpacity = 1;
  res.simplified = false; res.renderMesh = true;
  res.enableAtmosphere = pixelDiameter >= LOD_ATMOSPHERE_MIN_PX;
  res.enableRings = pixelDiameter >= LOD_RINGS_MIN_PX;
  res.enableDetailTextures = pixelDiameter >= LOD_DETAIL_TEXTURES_MIN_PX;
  return res;
}

const createEmptySkySlot = (): SkyBillboardSlot => ({
  key: '', x: 0, y: 0, z: 0, r: 1, g: 1, b: 1, sizePx: 1, alpha: 0, kind: 0,
});

/** Mutable f64 origin & reusable Pass 1 sky-billboard registry shared by Pass 1 and Pass 2. */
export class OrreryOriginStore {
  readonly cameraWorldPos: Vec3F64 = { x: 0, y: 0, z: 0 };
  readonly targetWorldPos: Vec3F64 = { x: 0, y: 0, z: 0 };
  readonly bodyWorldPos: Map<string, Vec3F64> = new Map();
  readonly skySlots: SkyBillboardSlot[];
  skyRadius: number;
  private readonly skySlotIndexByKey: Map<string, number> = new Map();
  private _activeSkySlotCount = 0;

  constructor(initialSkyCapacity = 128, skyRadius = DEFAULT_SKY_SPHERE_RADIUS) {
    this.skyRadius = skyRadius;
    this.skySlots = Array.from({ length: Math.max(0, initialSkyCapacity) }, createEmptySkySlot);
  }

  get activeSkySlotCount(): number { return this._activeSkySlotCount; }

  setCameraWorldPos(x: number, y: number, z: number): void {
    this.cameraWorldPos.x = x; this.cameraWorldPos.y = y; this.cameraWorldPos.z = z;
  }

  setTargetWorldPos(x: number, y: number, z: number): void {
    this.targetWorldPos.x = x; this.targetWorldPos.y = y; this.targetWorldPos.z = z;
  }

  setBodyWorldPos(key: string, x: number, y: number, z: number): Vec3F64 {
    let vec = this.bodyWorldPos.get(key);
    if (!vec) {
      vec = { x, y, z };
      this.bodyWorldPos.set(key, vec);
    } else {
      vec.x = x; vec.y = y; vec.z = z;
    }
    return vec;
  }

  getBodyWorldPos(key: string): Vec3F64 | undefined { return this.bodyWorldPos.get(key); }
  removeBodyWorldPos(key: string): boolean { return this.bodyWorldPos.delete(key); }

  getCameraRelative(key: string, out?: CameraRelativeResult): CameraRelativeResult | null {
    const pos = this.bodyWorldPos.get(key);
    return pos ? computeCameraRelativeF64(pos, this.cameraWorldPos, out) : null;
  }

  upsertSkySlot(
    key: string, x: number, y: number, z: number,
    r: number, g: number, b: number, sizePx: number, alpha: number, kind: SkyBillboardKind
  ): number {
    if (alpha <= 0) { this.removeSkySlot(key); return -1; }
    let idx = this.skySlotIndexByKey.get(key);
    if (idx === undefined) {
      idx = this._activeSkySlotCount;
      if (idx >= this.skySlots.length) this.skySlots.push(createEmptySkySlot());
      this._activeSkySlotCount = idx + 1;
      this.skySlotIndexByKey.set(key, idx);
    }
    const slot = this.skySlots[idx];
    slot.key = key; slot.x = x; slot.y = y; slot.z = z;
    slot.r = r; slot.g = g; slot.b = b; slot.sizePx = sizePx; slot.alpha = alpha; slot.kind = kind;
    return idx;
  }

  removeSkySlot(key: string): boolean {
    const idx = this.skySlotIndexByKey.get(key);
    if (idx === undefined) return false;
    const lastIdx = this._activeSkySlotCount - 1;
    if (idx !== lastIdx) {
      const moved = this.skySlots[lastIdx];
      this.skySlots[lastIdx] = this.skySlots[idx];
      this.skySlots[idx] = moved;
      this.skySlotIndexByKey.set(moved.key, idx);
    }
    this.skySlots[lastIdx].key = ''; this.skySlots[lastIdx].alpha = 0;
    this.skySlotIndexByKey.delete(key);
    this._activeSkySlotCount = lastIdx;
    return true;
  }

  resetSkySlots(): void {
    for (let i = 0; i < this._activeSkySlotCount; i++) {
      this.skySlots[i].key = ''; this.skySlots[i].alpha = 0;
    }
    this._activeSkySlotCount = 0;
    this.skySlotIndexByKey.clear();
  }

  clear(): void {
    this.setCameraWorldPos(0, 0, 0); this.setTargetWorldPos(0, 0, 0);
    this.bodyWorldPos.clear(); this.resetSkySlots();
  }
}
