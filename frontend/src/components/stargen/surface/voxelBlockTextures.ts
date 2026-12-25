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

function paintProceduralFallbackSlot(
  ctx: CanvasRenderingContext2D,
  slot: number,
  kind: 'water' | 'algal_mat'
) {
  const col = slot % ATLAS_GRID;
  const row = Math.floor(slot / ATLAS_GRID);
  const dx = col * TILE_PX;
  const dy = row * TILE_PX;
  const img = ctx.createImageData(TILE_PX, TILE_PX);
  const data = img.data;

  for (let y = 0; y < TILE_PX; y++) {
    const ny = (y / TILE_PX) * Math.PI * 2;
    for (let x = 0; x < TILE_PX; x++) {
      const nx = (x / TILE_PX) * Math.PI * 2;
      const i = (y * TILE_PX + x) * 4;
      if (kind === 'water') {
        const w1 = Math.sin(nx * 2 + Math.cos(ny * 2) * 1.1) * 0.5 + 0.5;
        const w2 = Math.cos(ny * 3 - Math.sin(nx * 2) * 0.9) * 0.5 + 0.5;
        const caustic = Math.pow(w1 * w2, 1.4);
        const shade = Math.round(192 + caustic * 60);
        data[i] = Math.min(255, shade - 8);
        data[i + 1] = Math.min(255, shade);
        data[i + 2] = 255;
        data[i + 3] = 255;
      } else {
        // Fibrous cellular biofilm/algal mat in bright neutral tones so vertexColors tint to any flora pigment
        const cell1 = Math.sin(nx * 5 + Math.sin(ny * 3) * 1.2) * Math.cos(ny * 4 + Math.cos(nx * 3) * 1.1);
        const cell2 = Math.sin(nx * 11 - ny * 7) * 0.35 + Math.cos(nx * 7 + ny * 13) * 0.35;
        const grain = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;
        const mat = Math.max(0, Math.min(1, 0.52 + cell1 * 0.22 + cell2 * 0.14 + (grain - 0.5) * 0.18));
        const v = Math.round(150 + mat * 95);
        data[i] = v;
        data[i + 1] = Math.min(255, v + 8);
        data[i + 2] = Math.max(0, v - 10);
        data[i + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, dx, dy);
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
      // Immediately populate procedural fallbacks for Water (slot 12) and Algal Mat (slot 13)
      paintProceduralFallbackSlot(ctx, 12, 'water');
      paintProceduralFallbackSlot(ctx, 13, 'algal_mat');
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
    if (meta.isProcedural) continue;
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
