/**
 * Zook Astro — Shared GPU DataTexture Builders for Surface Map & 3D Globe
 *
 * Packs `PlanetarySurfaceModel` layers (720x360) and Goldberg hex topology
 * into WebGL-ready RGBA8 `THREE.DataTexture`s with consistent Three.js UVs
 * (`flipY = true`: v=1 is North Pole +90°, v=0 is South Pole -90°, u=0 is -180°, u=1 is +180°).
 */

import * as THREE from 'three';
import type { PlanetarySurfaceModel, SurfaceMapLayerType } from '../data/surfaceModelData';
import type { PlanetaryGoldbergGrid } from '../goldbergTileGrid';
import { evaluateSurfaceMapBilinear } from '../surfaceGenMath';
import { buildPlanetNormalMapTexture } from '../../../../core/rendering/planetNormalMapGen';

export const SURFACE_TEX_W = 720;
export const SURFACE_TEX_H = 360;

export function buildSurfaceNormalDataTexture(
  surfaceModel: PlanetarySurfaceModel
): THREE.DataTexture {
  return buildPlanetNormalMapTexture(surfaceModel, SURFACE_TEX_W, SURFACE_TEX_H, 3.6);
}

export function buildSurfaceColorDataTexture(
  surfaceModel: PlanetarySurfaceModel,
  activeLayer: SurfaceMapLayerType,
  showCloudsOverlay: boolean
): THREE.DataTexture {
  const buf = new Uint8Array(SURFACE_TEX_W * SURFACE_TEX_H * 4);
  const hMap = surfaceModel.hypsometry;
  const srcW = 360;
  const srcH = 180;

  for (let y = 0; y < SURFACE_TEX_H; y++) {
    const mapY = (y / SURFACE_TEX_H) * 180;
    const sy = Math.min(srcH - 1, Math.floor((y / SURFACE_TEX_H) * srcH));
    for (let x = 0; x < SURFACE_TEX_W; x++) {
      const mapX = (x / SURFACE_TEX_W) * 360;
      const sx = Math.min(srcW - 1, Math.floor((x / SURFACE_TEX_W) * srcW));
      const texel = evaluateSurfaceMapBilinear(
        surfaceModel,
        mapX,
        mapY,
        activeLayer,
        showCloudsOverlay,
        true
      );
      const rawH = hMap ? hMap[sy * srcW + sx] : 0.5;
      const hByte = Math.max(0, Math.min(255, Math.round(rawH * 255)));

      const o = (y * SURFACE_TEX_W + x) * 4;
      buf[o] = texel.r;
      buf[o + 1] = texel.g;
      buf[o + 2] = texel.b;
      buf[o + 3] = hByte;
    }
  }

  const tex = new THREE.DataTexture(buf, SURFACE_TEX_W, SURFACE_TEX_H, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.flipY = true;
  tex.needsUpdate = true;
  return tex;
}

export function buildGoldbergTileIdTexture(
  goldbergGrid: PlanetaryGoldbergGrid | null
): THREE.DataTexture | null {
  if (!goldbergGrid) return null;
  const topo = goldbergGrid.topology;
  const buf = new Uint8Array(SURFACE_TEX_W * SURFACE_TEX_H * 4);

  for (let i = 0; i < SURFACE_TEX_W * SURFACE_TEX_H; i++) {
    const tId = topo.hiResTileId[i];
    const isBorder = topo.hiResIsBorder[i] === 1;
    const isPent = topo.cells[tId]?.isPentagon ?? false;
    const o = i * 4;
    buf[o] = tId & 255;
    buf[o + 1] = (tId >> 8) & 255;
    buf[o + 2] = isBorder ? (isPent ? 255 : 140) : 0;
    buf[o + 3] = 255;
  }

  const tex = new THREE.DataTexture(buf, SURFACE_TEX_W, SURFACE_TEX_H, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.flipY = true;
  tex.needsUpdate = true;
  return tex;
}
