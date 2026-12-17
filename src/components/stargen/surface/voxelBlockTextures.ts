/**
 * Zook Astro — Voxel Block Texture Atlas Loader
 *
 * Builds a 4x4 (512x512) Three.js CanvasTexture atlas from `public/assets/textures/voxels/*.png`
 * and allows runtime custom PNG uploads per block type.
 */

import * as THREE from 'three';
import { VOXEL_BLOCK_REGISTRY, VoxelBlockId } from './voxelBlockTypes';

const ATLAS_GRID = 4;
const TILE_PX = 128;
const ATLAS_PX = ATLAS_GRID * TILE_PX;

let sharedAtlasCanvas: HTMLCanvasElement | null = null;
let sharedAtlasTexture: THREE.CanvasTexture | null = null;
let hasLoadedFolderAssets = false;
const listeners = new Set<() => void>();

function rebuildTextureHandle() {
  if (!sharedAtlasCanvas) return;
  if (sharedAtlasTexture) {
    sharedAtlasTexture.dispose();
  }
  const tex = new THREE.CanvasTexture(sharedAtlasCanvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  sharedAtlasTexture = tex;
}

function notifyListeners() {
  rebuildTextureHandle();
  listeners.forEach((fn) => fn());
}

export function onVoxelAtlasUpdated(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function drawSlotImage(slot: number, img: HTMLImageElement | HTMLCanvasElement) {
  if (!sharedAtlasCanvas) return;
  const ctx = sharedAtlasCanvas.getContext('2d');
  if (!ctx) return;
  const col = slot % ATLAS_GRID;
  const row = Math.floor(slot / ATLAS_GRID);
  const dx = col * TILE_PX;
  const dy = row * TILE_PX;
  ctx.clearRect(dx, dy, TILE_PX, TILE_PX);
  ctx.drawImage(img, dx, dy, TILE_PX, TILE_PX);
}

function ensureAtlasInitialized() {
  if (typeof document === 'undefined') return;
  if (!sharedAtlasCanvas) {
    sharedAtlasCanvas = document.createElement('canvas');
    sharedAtlasCanvas.width = ATLAS_PX;
    sharedAtlasCanvas.height = ATLAS_PX;
    const ctx = sharedAtlasCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#e5e5e5';
      ctx.fillRect(0, 0, ATLAS_PX, ATLAS_PX);
    }
    rebuildTextureHandle();
  }

  if (!hasLoadedFolderAssets) {
    hasLoadedFolderAssets = true;
    reloadVoxelFolderTextures(false);
  }
}

export function reloadVoxelFolderTextures(bustCache = true): void {
  ensureAtlasInitialized();
  const suffix = bustCache ? `?t=${Date.now()}` : '';
  for (const meta of VOXEL_BLOCK_REGISTRY) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = `/assets/textures/voxels/${meta.filename}${suffix}`;
    img.onload = () => {
      drawSlotImage(meta.atlasSlot, img);
      notifyListeners();
    };
  }
}

export function getVoxelBlockAtlasTexture(): THREE.CanvasTexture | null {
  ensureAtlasInitialized();
  return sharedAtlasTexture;
}

/**
 * Allows the user to upload a custom image file in the UI to override a specific voxel block type live.
 */
export function uploadCustomVoxelBlockTexture(blockId: VoxelBlockId, file: File): Promise<void> {
  ensureAtlasInitialized();
  const meta = VOXEL_BLOCK_REGISTRY.find((m) => m.id === blockId);
  if (!meta) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      drawSlotImage(meta.atlasSlot, img);
      URL.revokeObjectURL(url);
      notifyListeners();
      resolve();
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}
