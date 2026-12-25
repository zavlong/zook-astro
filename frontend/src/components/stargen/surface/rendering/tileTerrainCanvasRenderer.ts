/**
 * 2D Canvas Frame Renderer for Local Goldberg Tile Terrain (Sky, Atmospheric Dome,
 * Gas Giant Cloud Decks, Z-Buffered Hex Terrain, Procedural Trees & Neighbor Badges).
 */

import { PlanetarySurfaceModel, resolveGasGiantStormColors } from '../surfaceGenMath';
import type { GoldbergPlanetaryTile } from '../goldbergTileGrid';
import { hash2, hexToRgb } from '../terrainNoise';
import { renderSkyBackdrop } from '../skyBackdropRenderer';
import { rasterizeTileTerrain } from '../tileTerrainRasterizer';
import { renderTileTrees } from '../proceduralTrees';
import type { CloudPuff3D, TileMeshData, TileNeighborEntry } from '../generation/tileTerrainTypes';

export interface RenderTileTerrainFrameParams {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  offCanvas: HTMLCanvasElement;
  zBuffer: Float32Array;
  colorBuffer: Uint32Array;
  imgData: ImageData;
  W: number;
  H: number;
  meshData: TileMeshData;
  surfaceModel: PlanetarySurfaceModel;
  activeTile: GoldbergPlanetaryTile;
  neighborTiles: TileNeighborEntry[];
  rotYaw: number;
  rotPitch: number;
  zoom: number;
  verticalExag: number;
  showClouds3D: boolean;
  timeOfDayDeg: number;
  hasAtmosphere: boolean;
  pBarAtmo: number;
  isFullscreen: boolean;
}

export function renderTileTerrainFrame(params: RenderTileTerrainFrameParams): void {
  const {
    ctx, offCanvas, zBuffer, colorBuffer, imgData, W, H,
    meshData, surfaceModel, activeTile, neighborTiles,
    rotYaw, rotPitch, zoom, verticalExag, showClouds3D, timeOfDayDeg,
    hasAtmosphere, pBarAtmo, isFullscreen,
  } = params;

  const { radTOD, isNight, isSunset } = renderSkyBackdrop({
    ctx,
    width: W,
    height: H,
    timeOfDayDeg,
    surfaceModel,
    hasAtmosphere,
    pBarAtmo,
    rotYaw,
    activeTileBiomeColor: activeTile.biomeColor,
  });

  const cosY = Math.cos(rotYaw), sinY = Math.sin(rotYaw);
  const cosP = Math.cos(rotPitch), sinP = Math.sin(rotPitch);
  const baseScale = isFullscreen ? Math.min(W, H) * 0.44 : 312.5;
  const scale = baseScale * zoom;
  const cx = W * 0.5, cy = H * 0.57, camDist = 3.5;

  const project3D = (x: number, yElev: number, z: number) => {
    const y = yElev * verticalExag;
    const x1 = x * cosY - z * sinY;
    const z1 = x * sinY + z * cosY;
    const y2 = y * cosP - z1 * sinP;
    const zCam = y * sinP + z1 * cosP;
    const camDepth = camDist - zCam;
    const persp = camDist / Math.max(1.15, camDepth);
    return { sx: cx + x1 * scale * persp, sy: cy - y2 * scale * persp, persp, depth: camDepth };
  };

  const lxRaw = Math.cos(radTOD) * 0.82;
  const lyRaw = Math.max(0.18, Math.sin(radTOD) * 0.85 + 0.25);
  const lzRaw = 0.42;
  const lLen = Math.hypot(lxRaw, lyRaw, lzRaw) || 1;
  const lx = lxRaw / lLen, ly = lyRaw / lLen, lz = lzRaw / lLen;

  const vxWorld = -sinY * cosP, vyWorld = sinP, vzWorld = cosY * cosP;
  const hxRaw = lx + vxWorld, hyRaw = ly + vyWorld, hzRaw = lz + vzWorld;
  const hLen = Math.hypot(hxRaw, hyRaw, hzRaw) || 1;
  const halfX = hxRaw / hLen, halfY = hyRaw / hLen, halfZ = hzRaw / hLen;

  const {
    vertices, triangles, perimeterIndices, corners, sides, cloudPuffs,
    TEX_RES, texR, texG, texB, texBumpX, texBumpZ, texFlags, texCloudShadow,
    MIP_RES, mipR, mipG, mipB, mipBumpX, mipBumpZ,
  } = meshData;

  const hazeRgb = isSunset ? [212, 118, 68] : isNight ? [14, 24, 44] : hexToRgb(surfaceModel.skyHorizonHex);
  const atmoDensityFactor = hasAtmosphere
    ? Math.min(0.52, 0.10 + surfaceModel.cloudOpacity * 0.36 + Math.min(0.15, pBarAtmo * 0.03))
    : 0;

  if (hasAtmosphere) {
    const centerProj = project3D(0, 0.08, 0);
    const domeRadius = scale * 1.38;
    const domeGrad = ctx.createRadialGradient(
      centerProj.sx, centerProj.sy - scale * 0.12, domeRadius * 0.15,
      centerProj.sx, centerProj.sy - scale * 0.12, domeRadius
    );
    const domeAlpha = Math.min(0.42, 0.12 + surfaceModel.cloudOpacity * 0.28);
    domeGrad.addColorStop(0, `rgba(${hazeRgb[0]}, ${hazeRgb[1]}, ${hazeRgb[2]}, ${domeAlpha.toFixed(2)})`);
    domeGrad.addColorStop(1, `rgba(${hazeRgb[0]}, ${hazeRgb[1]}, ${hazeRgb[2]}, 0)`);
    ctx.fillStyle = domeGrad;
    ctx.beginPath();
    ctx.arc(centerProj.sx, centerProj.sy - scale * 0.12, domeRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  const pLen = perimeterIndices.length;

  if (surfaceModel.isNoSurface) {
    const pal = surfaceModel.atmospherePalette;
    const stormColors = resolveGasGiantStormColors(pal, surfaceModel.isSupercritical, surfaceModel.isIceGiant);
    const tileRgb = hexToRgb(activeTile.biomeColor || surfaceModel.skyHorizonHex);
    const nightCloudMult = isNight ? 0.36 : isSunset ? 0.86 : 1.0;

    ctx.save();
    const bandCount = 9;
    for (let bIdx = -bandCount; bIdx <= bandCount; bIdx++) {
      const zBand = (bIdx / bandCount) * 1.85;
      const pLeft = project3D(-2.2, -0.18, zBand);
      const pRight = project3D(2.2, -0.18, zBand);
      const bandPhase = Math.sin(bIdx * 1.25 + meshData.tileSeed * 0.01) * 0.5 + 0.5;
      const bR = Math.round((pal.bandDarkRgb[0] * (1 - bandPhase) + (pal.bandLightRgb[0] * 0.6 + tileRgb[0] * 0.4) * bandPhase) * nightCloudMult);
      const bG = Math.round((pal.bandDarkRgb[1] * (1 - bandPhase) + (pal.bandLightRgb[1] * 0.6 + tileRgb[1] * 0.4) * bandPhase) * nightCloudMult);
      const bB = Math.round((pal.bandDarkRgb[2] * (1 - bandPhase) + (pal.bandLightRgb[2] * 0.6 + tileRgb[2] * 0.4) * bandPhase) * nightCloudMult);

      const midX = (pLeft.sx + pRight.sx) * 0.5, midY = (pLeft.sy + pRight.sy) * 0.5;
      const bandLen = Math.hypot(pRight.sx - pLeft.sx, pRight.sy - pLeft.sy) * 0.75;
      const bandThick = (34 + (bIdx % 2 === 0 ? 18 : 8)) * zoom * ((pLeft.persp + pRight.persp) * 0.5);
      const ang = Math.atan2(pRight.sy - pLeft.sy, pRight.sx - pLeft.sx);

      ctx.save();
      ctx.translate(midX, midY);
      ctx.rotate(ang);
      const bGrad = ctx.createRadialGradient(0, 0, bandThick * 0.1, 0, 0, Math.max(bandLen, bandThick));
      bGrad.addColorStop(0, `rgba(${bR}, ${bG}, ${bB}, 0.34)`);
      bGrad.addColorStop(0.65, `rgba(${bR}, ${bG}, ${bB}, 0.16)`);
      bGrad.addColorStop(1, `rgba(${bR}, ${bG}, ${bB}, 0)`);
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, bandLen, bandThick, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    if ((activeTile.fractureIntensity || 0) > 0.16) {
      const ovalX = (hash2(activeTile.tileId, 31, meshData.tileSeed) - 0.5) * 0.36;
      const ovalZ = (hash2(activeTile.tileId, 47, meshData.tileSeed) - 0.5) * 0.30;
      const pCenter = project3D(ovalX, -0.05, ovalZ);
      const vRx = scale * (0.68 + (activeTile.fractureIntensity || 0) * 0.25) * pCenter.persp;
      const vRy = vRx * (0.48 + 0.36 * Math.sin(rotPitch));
      const stR = Math.round(stormColors.coreRgb[0] * nightCloudMult);
      const stG = Math.round(stormColors.coreRgb[1] * nightCloudMult);
      const stB = Math.round(stormColors.coreRgb[2] * nightCloudMult);
      const colR = Math.round(stormColors.collarRgb[0] * nightCloudMult);
      const colG = Math.round(stormColors.collarRgb[1] * nightCloudMult);
      const colB = Math.round(stormColors.collarRgb[2] * nightCloudMult);

      const vGrad = ctx.createRadialGradient(pCenter.sx, pCenter.sy, vRy * 0.08, pCenter.sx, pCenter.sy, Math.max(vRx, vRy));
      vGrad.addColorStop(0, `rgba(${stR}, ${stG}, ${stB}, 0.55)`);
      vGrad.addColorStop(0.55, `rgba(${colR}, ${colG}, ${colB}, 0.32)`);
      vGrad.addColorStop(1, `rgba(${stR}, ${stG}, ${stB}, 0)`);
      ctx.fillStyle = vGrad;
      ctx.beginPath();
      ctx.ellipse(pCenter.sx, pCenter.sy, vRx, vRy, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    const projectedPuffs = (showClouds3D ? cloudPuffs : [])
      .map((puff) => ({ puff, p: project3D(puff.x, puff.y, puff.z) }))
      .sort((a, b) => b.p.depth - a.p.depth);

    const drawCloudPuffItem = (puff: CloudPuff3D, p: ReturnType<typeof project3D>) => {
      const rxPx = puff.rx * scale * p.persp;
      const ryPx = puff.ry * scale * p.persp * (0.54 + 0.46 * Math.sin(rotPitch));
      const alpha = Math.min(0.92, puff.density * 0.84);
      const topR = Math.min(255, Math.round((puff.r ?? pal.cloudRgb[0]) * nightCloudMult + (isSunset ? 26 : 10)));
      const topG = Math.min(255, Math.round((puff.g ?? pal.cloudRgb[1]) * nightCloudMult - (isSunset ? 8 : 0)));
      const topB = Math.min(255, Math.round((puff.b ?? pal.cloudRgb[2]) * nightCloudMult - (isSunset ? 22 : 0)));
      const baseR = Math.max(0, Math.round((puff.baseR ?? pal.bandDarkRgb[0]) * nightCloudMult));
      const baseG = Math.max(0, Math.round((puff.baseG ?? pal.bandDarkRgb[1]) * nightCloudMult));
      const baseB = Math.max(0, Math.round((puff.baseB ?? pal.bandDarkRgb[2]) * nightCloudMult));

      const grad = ctx.createRadialGradient(p.sx - rxPx * 0.22 * lx, p.sy - ryPx * 0.30, ryPx * 0.12, p.sx, p.sy, Math.max(rxPx, ryPx));
      grad.addColorStop(0, `rgba(${topR}, ${topG}, ${topB}, ${alpha.toFixed(2)})`);
      grad.addColorStop(0.58, `rgba(${baseR}, ${baseG}, ${baseB}, ${(alpha * 0.72).toFixed(2)})`);
      grad.addColorStop(1, `rgba(${baseR}, ${baseG}, ${baseB}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(p.sx, p.sy, rxPx, ryPx, 0, 0, Math.PI * 2);
      ctx.fill();

      if (puff.hasLightning) {
        const lGrad = ctx.createRadialGradient(p.sx, p.sy, 1, p.sx, p.sy, rxPx * 0.62);
        lGrad.addColorStop(0, 'rgba(224, 242, 254, 0.55)');
        lGrad.addColorStop(0.45, 'rgba(125, 211, 252, 0.22)');
        lGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = lGrad;
        ctx.beginPath();
        ctx.ellipse(p.sx, p.sy, rxPx * 0.62, ryPx * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    ctx.save();
    for (let i = 0; i < projectedPuffs.length; i++) {
      if (projectedPuffs[i].puff.y <= 0.06) drawCloudPuffItem(projectedPuffs[i].puff, projectedPuffs[i].p);
    }
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < pLen; i++) {
      const v = vertices[perimeterIndices[i].vIdx];
      const p = project3D(v.x, 0, v.z);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    ctx.save();
    for (let i = 0; i < projectedPuffs.length; i++) {
      if (projectedPuffs[i].puff.y > 0.06) drawCloudPuffItem(projectedPuffs[i].puff, projectedPuffs[i].p);
    }
    ctx.restore();
  } else {
    zBuffer.fill(1e9);
    colorBuffer.fill(0);
    const isTholinWorldSpec =
      surfaceModel.seaPalette.solventKey === 'NH3-H2O' ||
      surfaceModel.seaPalette.solventKey === 'CH4-C2H6' ||
      surfaceModel.compositionPalette.compositionLabel.includes('Tholin');

    rasterizeTileTerrain({
      ctx, offCanvas, zBuffer, colorBuffer, imageData: imgData, width: W, height: H,
      triangles, vertices, projVerts: vertices.map((v) => project3D(v.x, v.y, v.z)),
      texData: { TEX_RES, texR, texG, texB, texBumpX, texBumpZ, texFlags, texCloudShadow, MIP_RES, mipR, mipG, mipB, mipBumpX, mipBumpZ },
      lighting: { lx, ly, lz, halfX, halfY, halfZ, isNight, verticalExag, cloudShadowStrength: showClouds3D ? Math.min(0.42, surfaceModel.cloudOpacity * 0.48) : 0 },
      camera: { cx, cy, scale, camDist, sinY, cosY, sinP, cosP },
      atmosphere: { hasAtmosphere, atmoDensityFactor, hazeRgb: hazeRgb as [number, number, number], isTholinWorldSpec },
    });

    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < pLen; i++) {
      const v = vertices[perimeterIndices[i].vIdx];
      const p = project3D(v.x, v.y, v.z);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    if (meshData.trees && meshData.trees.length > 0) {
      renderTileTrees(ctx, meshData.trees, project3D, { lx, ly, lz, isNight, isSunset, verticalExag }, rotPitch, scale);
    }

    if (showClouds3D && cloudPuffs.length > 0) {
      ctx.save();
      const cloudRgb = surfaceModel.atmospherePalette.cloudRgb;
      const nightCloudMult = isNight ? 0.42 : isSunset ? 0.88 : 1.0;
      const topR = Math.min(255, Math.round(cloudRgb[0] * nightCloudMult + (isSunset ? 28 : 12)));
      const topG = Math.min(255, Math.round(cloudRgb[1] * nightCloudMult - (isSunset ? 12 : 0)));
      const topB = Math.min(255, Math.round(cloudRgb[2] * nightCloudMult - (isSunset ? 28 : 0)));
      const baseR = Math.max(0, Math.round(topR * 0.66));
      const baseG = Math.max(0, Math.round(topG * 0.68));
      const baseB = Math.max(0, Math.round(topB * 0.74));

      const projectedPuffs = cloudPuffs
        .map((puff) => ({ puff, p: project3D(puff.x, puff.y, puff.z) }))
        .sort((a, b) => b.p.depth - a.p.depth);

      for (let i = 0; i < projectedPuffs.length; i++) {
        const { puff, p } = projectedPuffs[i];
        const rxPx = puff.rx * scale * p.persp;
        const ryPx = puff.ry * scale * p.persp * (0.58 + 0.42 * Math.sin(rotPitch));
        const alpha = Math.min(0.84, puff.density * 0.72);
        const grad = ctx.createRadialGradient(p.sx - rxPx * 0.18 * lx, p.sy - ryPx * 0.28, ryPx * 0.15, p.sx, p.sy, Math.max(rxPx, ryPx));
        grad.addColorStop(0, `rgba(${topR}, ${topG}, ${topB}, ${alpha.toFixed(2)})`);
        grad.addColorStop(0.62, `rgba(${baseR}, ${baseG}, ${baseB}, ${(alpha * 0.68).toFixed(2)})`);
        grad.addColorStop(1, `rgba(${baseR}, ${baseG}, ${baseB}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(p.sx, p.sy, rxPx, ryPx, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  ctx.save();
  ctx.font = 'bold 10px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let s = 0; s < sides; s++) {
    const cA = corners[s], cB = corners[(s + 1) % sides];
    const pLabel = project3D((cA[0] + cB[0]) * 0.5 * 1.12, 0.04, (cA[1] + cB[1]) * 0.5 * 1.12);
    const nb = neighborTiles[s];
    if (!nb) continue;
    const labelText = nb.compass;
    const bw = ctx.measureText(labelText).width + 14;
    const bh = 16;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = nb.tile.biomeColor || '#38bdf8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(pLabel.sx - bw * 0.5, pLabel.sy - bh * 0.5, bw, bh, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(labelText, pLabel.sx, pLabel.sy);
  }
  ctx.restore();
}
