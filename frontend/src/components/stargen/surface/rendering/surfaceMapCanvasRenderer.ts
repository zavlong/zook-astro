/**
 * Zook Astro — 2D Equirectangular Surface Map Canvas Renderer
 *
 * Rendering layer: rasterizes `PlanetarySurfaceModel` into a 720x360 pixel buffer and
 * draws it onto a 2D `<canvas>` with optional Goldberg hex borders, graticule, and marker.
 */

import type { PlanetarySurfaceModel, SurfaceMapLayerType } from '../data/surfaceModelData';
import { evaluateSurfaceMapBilinear } from '../surfaceGenMath';
import type { GoldbergPlanetaryTile, PlanetaryGoldbergGrid } from '../goldbergTileGrid';

export function rasterizeEquirectangularMapPixels(
  surfaceModel: PlanetarySurfaceModel,
  activeLayer: SurfaceMapLayerType,
  showCloudsOverlay: boolean,
  showTileGrid: boolean,
  isBlankSurfaceLayer: boolean,
  goldbergGrid: PlanetaryGoldbergGrid | null
): Uint8ClampedArray {
  const width = 720;
  const height = 360;
  const buf = new Uint8ClampedArray(width * height * 4);
  const topo = showTileGrid && goldbergGrid ? goldbergGrid.topology : null;

  for (let y = 0; y < height; y++) {
    const mapY = (y / height) * 180;
    for (let x = 0; x < width; x++) {
      const mapX = (x / width) * 360;
      const pIdx = (y * width + x) * 4;
      const texel = evaluateSurfaceMapBilinear(surfaceModel, mapX, mapY, activeLayer, showCloudsOverlay, true);
      let r = texel.r;
      let g = texel.g;
      let b = texel.b;

      if (topo && !isBlankSurfaceLayer) {
        const hIdx = y * width + x;
        if (topo.hiResIsBorder[hIdx] === 1) {
          const tId = topo.hiResTileId[hIdx];
          const isPent = topo.cells[tId].isPentagon;
          const alpha = isPent ? 0.42 : 0.26;
          r = Math.round(r * (1 - alpha) + (isPent ? 251 : 226) * alpha);
          g = Math.round(g * (1 - alpha) + (isPent ? 191 : 232) * alpha);
          b = Math.round(b * (1 - alpha) + (isPent ? 36 : 240) * alpha);
        }
      }

      buf[pIdx] = r;
      buf[pIdx + 1] = g;
      buf[pIdx + 2] = b;
      buf[pIdx + 3] = 255;
    }
  }
  return buf;
}

export interface DrawEquirectangularMapOptions {
  showGrid: boolean;
  showTileGrid: boolean;
  isBlankSurfaceLayer: boolean;
  goldbergGrid: PlanetaryGoldbergGrid | null;
  selectedCoords: { lat: number; lon: number };
  selectedTile: GoldbergPlanetaryTile | null;
  hoveredTile: GoldbergPlanetaryTile | null;
}

export function drawEquirectangularMapCanvas(
  canvas: HTMLCanvasElement,
  baseMapPixels: Uint8ClampedArray,
  options: DrawEquirectangularMapOptions
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const width = 720;
  const height = 360;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;

  const imgData = ctx.createImageData(width, height);
  const data = imgData.data;
  data.set(baseMapPixels);

  const {
    showGrid,
    showTileGrid,
    isBlankSurfaceLayer,
    goldbergGrid,
    selectedCoords,
    selectedTile,
    hoveredTile,
  } = options;

  if (showTileGrid && goldbergGrid && !isBlankSurfaceLayer && selectedTile) {
    const topo = goldbergGrid.topology;
    const selTileId = selectedTile.tileId;
    const hovTileId = hoveredTile?.tileId ?? -1;

    for (let y = 0; y < height; y++) {
      const yDown = Math.min(height - 1, y + 1);
      const rowOff = y * width;
      const downOff = yDown * width;
      for (let x = 0; x < width; x++) {
        const hIdx = rowOff + x;
        const tId = topo.hiResTileId[hIdx];
        const isBorder = topo.hiResIsBorder[hIdx] === 1;

        if (!isBorder && tId !== selTileId && tId !== hovTileId) continue;

        const pIdx = hIdx * 4;
        const r = data[pIdx];
        const g = data[pIdx + 1];
        const b = data[pIdx + 2];

        if (isBorder) {
          const xRight = (x + 1) % width;
          const tRight = topo.hiResTileId[rowOff + xRight];
          const tDown = topo.hiResTileId[downOff + x];
          if (tId === selTileId || tRight === selTileId || tDown === selTileId) {
            data[pIdx] = Math.round(r * 0.15 + 56 * 0.85);
            data[pIdx + 1] = Math.round(g * 0.15 + 189 * 0.85);
            data[pIdx + 2] = Math.round(b * 0.15 + 248 * 0.85);
          } else if (hovTileId >= 0 && (tId === hovTileId || tRight === hovTileId || tDown === hovTileId)) {
            data[pIdx] = Math.round(r * 0.2 + 250 * 0.8);
            data[pIdx + 1] = Math.round(g * 0.2 + 204 * 0.8);
            data[pIdx + 2] = Math.round(b * 0.2 + 21 * 0.8);
          }
        } else if (tId === selTileId) {
          data[pIdx] = Math.round(r * 0.85 + 56 * 0.15);
          data[pIdx + 1] = Math.round(g * 0.85 + 189 * 0.15);
          data[pIdx + 2] = Math.round(b * 0.85 + 248 * 0.15);
        } else if (tId === hovTileId) {
          data[pIdx] = Math.round(r * 0.9 + 250 * 0.1);
          data[pIdx + 1] = Math.round(g * 0.9 + 204 * 0.1);
          data[pIdx + 2] = Math.round(b * 0.9 + 21 * 0.1);
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  if (showGrid) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.lineWidth = 1;

    for (let lat = -60; lat <= 60; lat += 30) {
      const y = ((90 - lat) / 180) * height;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    for (let lon = -120; lon <= 120; lon += 60) {
      const x = ((lon + 180) / 360) * width;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.4)';
    ctx.beginPath();
    ctx.moveTo(0, height * 0.5);
    ctx.lineTo(width, height * 0.5);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(width * 0.5, 0);
    ctx.lineTo(width * 0.5, height);
    ctx.stroke();
  }

  const markerLon = showTileGrid && selectedTile ? selectedTile.centerLon : selectedCoords.lon;
  const markerLat = showTileGrid && selectedTile ? selectedTile.centerLat : selectedCoords.lat;
  const markerX = ((markerLon + 180) / 360) * width;
  const markerY = ((90 - markerLat) / 180) * height;

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(markerX, markerY, 7, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.arc(markerX, markerY, 2.5, 0, Math.PI * 2);
  ctx.fill();
}
