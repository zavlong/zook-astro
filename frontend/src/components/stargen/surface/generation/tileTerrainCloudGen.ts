/**
 * 3D Volumetric Cloud Canopy & Multi-Deck Gas Giant Storm Puff Generator.
 */

import { PlanetarySurfaceModel, resolveGasGiantStormColors } from '../surfaceGenMath';
import type { GoldbergPlanetaryTile, NeighborTileDirectionEntry } from '../goldbergTileGrid';
import { fbm2D, hash2, hexToRgb } from '../terrainNoise';
import type { CloudPuff3D } from './tileTerrainTypes';

export function buildTileCloudPuffs(params: {
  surfaceModel: PlanetarySurfaceModel;
  activeTile: GoldbergPlanetaryTile;
  neighborEntries: NeighborTileDirectionEntry[];
  tileSeed: number;
  effCloudCover: number;
  sampleCloudDensityAt: (px: number, pz: number) => number;
}): CloudPuff3D[] {
  const { surfaceModel, activeTile, neighborEntries, tileSeed, effCloudCover, sampleCloudDensityAt } = params;
  const cloudPuffs: CloudPuff3D[] = [];

  if (surfaceModel.isNoSurface) {
    const pal = surfaceModel.atmospherePalette;
    const stormColors = resolveGasGiantStormColors(pal, surfaceModel.isSupercritical, surfaceModel.isIceGiant);
    const tileRgb = hexToRgb(activeTile.biomeColor || surfaceModel.skyHorizonHex);
    const nbColors = neighborEntries.map((ne) => ({
      dirX: ne.dirX,
      dirZ: ne.dirZ,
      rgb: hexToRgb(ne.tile.biomeColor || activeTile.biomeColor),
    }));

    const decks = [
      { yBase: -0.30, gridN: 11, span: 1.55, deckType: 0 },
      { yBase: -0.02, gridN: 14, span: 1.45, deckType: 1 },
      { yBase: 0.24, gridN: 13, span: 1.38, deckType: 2 },
    ];

    const globalStormInt = activeTile.fractureIntensity || 0;
    const globalStormCode = activeTile.craterIntensity || 0;
    const isMajorStormTile = globalStormInt > 0.16;
    const hasGreatOval = isMajorStormTile || hash2(activeTile.tileId, 17, tileSeed) > 0.45;
    const ovalX = (hash2(activeTile.tileId, 31, tileSeed) - 0.5) * (isMajorStormTile ? 0.36 : 0.65);
    const ovalZ = (hash2(activeTile.tileId, 47, tileSeed) - 0.5) * (isMajorStormTile ? 0.30 : 0.55);
    const ovalRadius = isMajorStormTile ? 0.62 + globalStormInt * 0.38 : 0.40;
    const spinDir = activeTile.centerLat >= 0 ? -1 : 1;

    for (let dIdx = 0; dIdx < decks.length; dIdx++) {
      const deck = decks[dIdx];
      const gN = deck.gridN;
      for (let gx = -gN; gx <= gN; gx++) {
        for (let gz = -gN; gz <= gN; gz++) {
          const jx = (hash2(gx + 50, gz + 50, tileSeed + 901 + dIdx * 131) - 0.5) * 0.13;
          const jz = (hash2(gx + 80, gz + 80, tileSeed + 947 + dIdx * 173) - 0.5) * 0.11;
          const cx = (gx / gN) * deck.span + jx;
          const cz = (gz / gN) * deck.span + jz;
          if (Math.hypot(cx * 0.82, cz) > deck.span * 1.05) continue;

          const warpX = fbm2D(cx * 2.1 + dIdx * 1.7, cz * 2.1 - dIdx * 1.3, tileSeed + 307 + dIdx * 59, 3) - 0.5;
          const warpZ = fbm2D(cx * 2.1 - 3.4, cz * 2.1 + 2.8, tileSeed + 409 + dIdx * 83, 3) - 0.5;

          const dxOval = (cx - ovalX) * 0.76;
          const dzOval = (cz - ovalZ) * 1.18;
          const dOval = hasGreatOval ? Math.hypot(dxOval, dzOval) : 99;
          const rNorm = dOval / ovalRadius;
          const inOval = rNorm < 1.25;
          const thetaOval = inOval ? Math.atan2(dzOval, dxOval) : 0;
          const spiralArms = inOval ? Math.sin(thetaOval * 2.0 + spinDir * rNorm * 8.5 + warpX * 3.2) * 0.5 + 0.5 : 0;
          const collarWeight = inOval ? Math.exp(-Math.pow((rNorm - 0.78) / 0.22, 2)) : 0;
          const coreWeight = rNorm < 0.92 ? Math.pow(1.0 - rNorm / 0.92, 1.35) : 0;
          const ovalWeight = inOval
            ? Math.min(1.0, coreWeight * (0.68 + 0.32 * spiralArms) + collarWeight * 0.65) * (isMajorStormTile ? 1.0 : 0.68)
            : 0;

          const deflectZ = inOval ? (dzOval >= 0 ? 1 : -1) * Math.exp(-rNorm * rNorm * 0.9) * 0.22 : 0;
          const bandPhase = (cz + deflectZ + warpZ * 0.28) * 7.5 + Math.sin(cx * 2.6 + warpX * 2.4) * 0.85;
          const bandWave = Math.sin(bandPhase) * 0.5 + 0.5;
          const eddy = fbm2D((cx + warpX * 0.35) * 3.4, (cz + warpZ * 0.35) * 3.4, tileSeed + 523 + dIdx * 97, 4);

          const densRaw = eddy * 0.58 + bandWave * 0.36 + ovalWeight * 0.56;
          const threshold = deck.deckType === 2 ? 0.44 : deck.deckType === 1 ? 0.33 : 0.29;
          if (densRaw <= threshold) continue;

          const dens = Math.min(1, (densRaw - threshold) / (1 - threshold));
          let locR = tileRgb[0], locG = tileRgb[1], locB = tileRgb[2];
          for (let n = 0; n < nbColors.length; n++) {
            const nb = nbColors[n];
            const proj = cx * nb.dirX + cz * nb.dirZ;
            if (proj > 0.25) {
              const nw = Math.min(0.45, ((proj - 0.25) / 1.1) * 0.42);
              locR = locR * (1 - nw) + nb.rgb[0] * nw;
              locG = locG * (1 - nw) + nb.rgb[1] * nw;
              locB = locB * (1 - nw) + nb.rgb[2] * nw;
            }
          }

          let pR = pal.cloudRgb[0], pG = pal.cloudRgb[1], pB = pal.cloudRgb[2];
          if (deck.deckType === 0) {
            const tMix = 0.35 + 0.45 * bandWave;
            pR = pal.bandDarkRgb[0] * (1 - tMix) + pal.atmoRgb[0] * tMix;
            pG = pal.bandDarkRgb[1] * (1 - tMix) + pal.atmoRgb[1] * tMix;
            pB = pal.bandDarkRgb[2] * (1 - tMix) + pal.atmoRgb[2] * tMix;
          } else if (deck.deckType === 1) {
            if (bandWave < 0.5) {
              const u = bandWave * 2.0;
              pR = pal.bandDarkRgb[0] * (1 - u) + locR * u;
              pG = pal.bandDarkRgb[1] * (1 - u) + locG * u;
              pB = pal.bandDarkRgb[2] * (1 - u) + locB * u;
            } else {
              const u = (bandWave - 0.5) * 2.0;
              pR = locR * (1 - u) + pal.bandLightRgb[0] * u;
              pG = locG * (1 - u) + pal.bandLightRgb[1] * u;
              pB = locB * (1 - u) + pal.bandLightRgb[2] * u;
            }
          } else {
            const u = 0.4 + 0.6 * bandWave;
            pR = pal.bandLightRgb[0] * (1 - u) + pal.cloudRgb[0] * u;
            pG = pal.bandLightRgb[1] * (1 - u) + pal.cloudRgb[1] * u;
            pB = pal.bandLightRgb[2] * (1 - u) + pal.cloudRgb[2] * u;
          }

          if (ovalWeight > 0.04) {
            let stormR = stormColors.coreRgb[0], stormG = stormColors.coreRgb[1], stormB = stormColors.coreRgb[2];
            if (globalStormCode >= 0.30 && globalStormCode < 0.50) {
              const scMix = 0.35 + 0.65 * spiralArms;
              stormR = stormColors.coreRgb[0] * (1 - scMix) + stormColors.supercellRgb[0] * scMix;
              stormG = stormColors.coreRgb[1] * (1 - scMix) + stormColors.supercellRgb[1] * scMix;
              stormB = stormColors.coreRgb[2] * (1 - scMix) + stormColors.supercellRgb[2] * scMix;
            } else {
              const cMix = Math.min(1, collarWeight * 0.72 + (1 - coreWeight) * 0.35 * spiralArms);
              stormR = stormColors.coreRgb[0] * (1 - cMix) + stormColors.collarRgb[0] * cMix;
              stormG = stormColors.coreRgb[1] * (1 - cMix) + stormColors.collarRgb[1] * cMix;
              stormB = stormColors.coreRgb[2] * (1 - cMix) + stormColors.collarRgb[2] * cMix;
            }
            const blendStorm = Math.min(0.92, ovalWeight * (isMajorStormTile ? 0.92 : 0.76));
            pR = pR * (1 - blendStorm) + stormR * blendStorm;
            pG = pG * (1 - blendStorm) + stormG * blendStorm;
            pB = pB * (1 - blendStorm) + stormB * blendStorm;
          }

          const yJitter = (hash2(gx, gz, tileSeed + 991 + dIdx * 43) - 0.5) * 0.07;
          const stormTowerLift = ovalWeight * (deck.deckType === 2 ? 0.13 : 0.07) + collarWeight * 0.04;
          cloudPuffs.push({
            x: cx,
            y: deck.yBase + yJitter + bandWave * 0.04 + stormTowerLift,
            z: cz,
            rx: (0.11 + dens * 0.11) * (deck.deckType === 1 ? 1.35 : 1.18),
            ry: 0.032 + dens * (deck.deckType === 2 ? 0.052 : 0.038) + ovalWeight * 0.018,
            density: Math.min(0.96, 0.38 + dens * 0.56 + ovalWeight * 0.12),
            isStormAnvil: ovalWeight > 0.22 || dens > 0.72,
            hasLightning: deck.deckType >= 1 && ovalWeight > 0.32 && hash2(gx * 3, gz * 3, tileSeed + 1409 + dIdx * 71) > 0.68,
            r: Math.max(0, Math.min(255, Math.round(pR))),
            g: Math.max(0, Math.min(255, Math.round(pG))),
            b: Math.max(0, Math.min(255, Math.round(pB))),
            baseR: Math.max(0, Math.min(255, Math.round(pR * 0.58 + pal.bandDarkRgb[0] * 0.22))),
            baseG: Math.max(0, Math.min(255, Math.round(pG * 0.58 + pal.bandDarkRgb[1] * 0.22))),
            baseB: Math.max(0, Math.min(255, Math.round(pB * 0.62 + pal.bandDarkRgb[2] * 0.22))),
          });
        }
      }
    }
  } else if (surfaceModel.cloudOpacity > 0.015 && effCloudCover > 0.04) {
    const gridN = 13;
    for (let gx = -gridN; gx <= gridN; gx++) {
      for (let gz = -gridN; gz <= gridN; gz++) {
        const jx = (hash2(gx + 50, gz + 50, tileSeed + 901) - 0.5) * 0.09;
        const jz = (hash2(gx + 80, gz + 80, tileSeed + 947) - 0.5) * 0.09;
        const cx = (gx / gridN) * 0.95 + jx;
        const cz = (gz / gridN) * 0.95 + jz;
        if (Math.hypot(cx, cz) > 1.0) continue;

        const dens = sampleCloudDensityAt(cx, cz);
        if (dens > 0.14) {
          const isStormAnvil = dens > 0.68 && activeTile.cloudCover > 0.55;
          cloudPuffs.push({
            x: cx,
            y: 0.34 + (hash2(gx, gz, tileSeed + 991) - 0.5) * 0.04 + (isStormAnvil ? 0.04 : 0),
            z: cz,
            rx: 0.078 + dens * 0.068,
            ry: 0.024 + dens * (isStormAnvil ? 0.042 : 0.026),
            density: Math.min(1, dens * (0.55 + surfaceModel.cloudOpacity * 0.65)),
            isStormAnvil,
          });
        }
      }
    }
  }

  return cloudPuffs;
}
