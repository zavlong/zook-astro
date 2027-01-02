/**
 * Zook Astro: Early Space Age — Analytical WebGL2 2D Map Voronoi & Rural Zone Overlay
 *
 * Renders directly over `AtlasPlanetCanvas mode="map"` using GLSL ES 3.00 (`#version 300 es`):
 *   1. Tile-scoped rural surface zones (Agriculture = 1, Mining = 2, Solar/Energy = 3)
 *      strictly inside Voronoi tiles that actually contain those districts.
 *   2. Crisp, full-DPR anti-aliased Voronoi & coastline borders when `showBorders` is enabled.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Anchor,
  CircleDollarSign,
  Cpu,
  FlaskConical,
  Hexagon,
  Landmark,
  Layers,
  Pickaxe,
  Rocket,
  Server,
  Shield,
  Sprout,
  Zap,
} from 'lucide-react';
import { getLoadedCustomHeightmap, useCustomSurfaceMapsVersion } from '../../core/rendering/webgpu/planetGen/customSurfaceMapCache';
import { evaluateAirlessTileThermal, isAirlessBody } from '../sim/habitabilityRules';
import { isAreaMeasuredPinKind } from '../sim/simCityEngine';
import {
  computeTileHabitability,
  habitabilityToHex,
  resourceModeTileHex,
} from '../sim/tileTerrainData';
import { getTileSphereLeader } from '../sim/sphereOfInfluence';
import type { DistrictType, FactionState, GameOrder, WorldBody } from '../sim/types';
import type { SurfaceResourceFilter, SurfaceTileMapMode } from './MapModeDock';

const MAX_SITES = 128;

export interface VoronoiMap2DOverlayProps {
  body: WorldBody;
  factions: readonly FactionState[];
  selectedCellId: string | null;
  hoveredCellId?: string | null;
  pendingOrders: readonly GameOrder[];
  heightmapUrl: string | null;
  seaLevel: number;
  showBorders: boolean;
  showBuildingPins?: boolean;
  overlayOpacity?: number;
  overlayContrast?: number;
  surfaceTileMode?: SurfaceTileMapMode;
  surfaceResourceFilter?: SurfaceResourceFilter;
  displayLayer: number;
  planetSeed: number;
  homeworldTempK?: number;
}

function DistrictGlyph({ district, className }: { district: DistrictType | null; className?: string }) {
  switch (district) {
    case 'spaceport':
      return <Rocket className={className} />;
    case 'extraction':
    case 'deep_mining':
      return <Pickaxe className={className} />;
    case 'energy':
      return <Zap className={className} />;
    case 'agriculture':
      return <Sprout className={className} />;
    case 'urban_research':
      return <FlaskConical className={className} />;
    case 'data_center':
      return <Server className={className} />;
    case 'alloys':
      return <Shield className={className} />;
    case 'electronics':
      return <Cpu className={className} />;
    case 'polymers':
      return <Hexagon className={className} />;
    case 'trade_exchange':
      return <CircleDollarSign className={className} />;
    case 'seaport':
      return <Anchor className={className} />;
    case 'planetary_capital':
      return <Landmark className={className} />;
    default:
      return <Layers className={className} />;
  }
}

function districtToRuralKind(d: DistrictType | null): 0 | 1 | 2 | 3 | 4 | 5 {
  if (d === 'agriculture') return 1;
  if (d === 'extraction' || d === 'deep_mining') return 2;
  if (d === 'energy') return 3;
  if (d === 'urban_research' || d === 'data_center' || d === 'planetary_capital') return 4;
  if (d === 'alloys' || d === 'electronics' || d === 'polymers' || d === 'spaceport' || d === 'seaport') return 5;
  return 0;
}

const VERT_SRC = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

uniform vec4 uSiteDir[${MAX_SITES}];
uniform vec4 uSiteCol[${MAX_SITES}];
uniform int uSiteCount;
uniform float uHasOcean;
uniform float uUseEarthRegions;
uniform float uHasHeightmap;
uniform float uSeaLevel;
uniform float uShowBorders;
uniform float uOverlayOpacity;
uniform float uOverlayContrast;
uniform float uDisplayLayer;
uniform float uPlanetSeedF;
uniform sampler2D uHeightmap;

in vec2 vUv;
out vec4 fragColor;

const float PI = 3.14159265358979323846;

float rHash31(vec3 p) {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453123);
}

float rNoise3D(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n000 = rHash31(i);
  float n100 = rHash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = rHash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = rHash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = rHash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = rHash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = rHash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = rHash31(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);
  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

float rFbm3D(vec3 p) {
  float o0 = rNoise3D(p) * 0.5;
  float o1 = rNoise3D(p * 2.03 + vec3(5.3, 1.7, 9.2)) * 0.25;
  float o2 = rNoise3D(p * 4.12 + vec3(11.1, 7.4, 3.8)) * 0.125;
  return (o0 + o1 + o2) / 0.875;
}

vec3 rVoronoi3D(vec3 p) {
  vec3 ip = floor(p);
  vec3 fp = fract(p);
  float d1 = 1e9;
  float d2 = 1e9;
  float id1 = 0.0;
  float id2 = 0.0;
  for (int dz = -1; dz <= 1; dz++) {
    for (int dy = -1; dy <= 1; dy++) {
      for (int dx = -1; dx <= 1; dx++) {
        vec3 off = vec3(float(dx), float(dy), float(dz));
        vec3 cell = ip + off;
        float jx = 0.12 + rHash31(cell + vec3(1.1, 2.3, 3.7)) * 0.76;
        float jy = 0.12 + rHash31(cell + vec3(5.9, 1.7, 4.3)) * 0.76;
        float jz = 0.12 + rHash31(cell + vec3(2.9, 7.1, 6.1)) * 0.76;
        float dist = length(off + vec3(jx, jy, jz) - fp);
        float cid = rHash31(cell + vec3(13.7, 9.2, 4.1));
        if (dist < d1) {
          d2 = d1; id2 = id1; d1 = dist; id1 = cid;
        } else if (dist < d2) {
          d2 = dist; id2 = cid;
        }
      }
    }
  }
  return vec3(id1, clamp(d2 - d1, 0.0, 1.0), id2);
}

float evalEarthRegion(float latDeg, float lonDeg, float pixelIsOcean) {
  if (pixelIsOcean > 0.5) return 1.0;
  if (latDeg < -60.0) return 13.0;
  if (latDeg >= 59.0 && lonDeg >= -74.0 && lonDeg <= -11.0) return 5.0;
  if (latDeg >= 11.2 && latDeg <= 23.6 && lonDeg >= -85.2 && lonDeg <= -59.5 && !(latDeg < 18.0 && lonDeg < -82.5)) return 4.0;
  if (lonDeg >= -83.0 && lonDeg <= -33.0 && latDeg >= -60.0 && (latDeg < 8.5 || (latDeg < 12.6 && lonDeg > -77.5))) return 3.0;
  if (lonDeg >= -168.5 && lonDeg < -30.0 && latDeg >= 6.0) return 2.0;
  if (latDeg >= 49.9 && latDeg <= 61.2 && lonDeg >= -11.0 && lonDeg <= 2.1 && (latDeg > 50.95 || lonDeg < -0.5)) return 7.0;
  float medLat = lonDeg < 3.0 ? 35.95 : lonDeg < 12.2 ? 37.35 : lonDeg < 20.0 ? 35.2 : 33.2;
  float redSeaLon = 32.55 + (30.0 - latDeg) * 0.618;
  if (latDeg >= -36.0 && latDeg <= medLat && lonDeg >= -20.0 && lonDeg <= 52.0 && (latDeg <= 12.4 || lonDeg < redSeaLon)) return 8.0;
  if (latDeg >= 24.0 && latDeg <= 45.6 && lonDeg >= 129.4 && lonDeg <= 146.5) return 9.0;
  if (latDeg >= 5.5 && latDeg <= 21.5 && lonDeg >= 117.0 && lonDeg <= 127.5) return 10.0;
  if (latDeg >= -11.5 && latDeg <= 5.5 && lonDeg >= 95.0 && lonDeg <= 141.0 && !(latDeg > 1.25 && lonDeg < 104.5)) return 11.0;
  if (latDeg >= -60.0 && latDeg < -10.5 && lonDeg >= 110.0) return 12.0;
  return 6.0;
}

void main() {
  // Match AtlasPlanetCanvas mode="map" equirectangular frame (v=0 north, v=1 south)
  float u = vUv.x;
  float v = 1.0 - vUv.y;
  float lon = (u - 0.5) * 2.0 * PI;
  float lat = (0.5 - v) * PI;
  float lonDeg = lon * (180.0 / PI);
  float latDeg = lat * (180.0 / PI);
  float cosLat = cos(lat);
  vec3 p = normalize(vec3(cosLat * sin(lon), sin(lat), cosLat * cos(lon)));

  float elev = 1.0;
  float pixelIsOcean = 0.0;
  if (uHasOcean > 0.5 && uHasHeightmap > 0.5) {
    elev = texture(uHeightmap, vec2(u, clamp(v, 0.0005, 0.9995))).r;
    pixelIsOcean = elev < uSeaLevel ? 1.0 : 0.0;
  }
  float pixelRegion = uUseEarthRegions > 0.5 ? evalEarthRegion(latDeg, lonDeg, pixelIsOcean) : pixelIsOcean;

  float bestDot = -2.0;
  float secondDot = -2.0;
  vec3 bestDir = vec3(0.0, 1.0, 0.0);
  vec3 secondDir = vec3(0.0, 1.0, 0.0);
  vec3 bestRgb = vec3(0.92, 0.95, 1.0);
  float bestPacked = 0.0;

  for (int i = 0; i < ${MAX_SITES}; i++) {
    if (i >= uSiteCount) break;
    vec4 sDir = uSiteDir[i];
    if (uHasOcean > 0.5 && abs(sDir.w - pixelRegion) > 0.5) continue;
    float d = dot(p, sDir.xyz);
    if (d > bestDot) {
      secondDot = bestDot;
      secondDir = bestDir;
      bestDot = d;
      bestDir = sDir.xyz;
      vec4 sCol = uSiteCol[i];
      bestRgb = sCol.rgb;
      bestPacked = sCol.a;
    } else if (d > secondDot) {
      secondDot = d;
      secondDir = sDir.xyz;
    }
  }

  if (bestDot < -1.5) {
    fragColor = vec4(0.0);
    return;
  }

  float ruralKind = floor((bestPacked + 0.25) / 8.0);
  float bestState = bestPacked - ruralKind * 8.0;
  float pxFoot = max(max(length(dFdx(p)), length(dFdy(p))), 0.00012);
  float edgeDist = secondDot > -1.5
    ? (bestDot - secondDot) / max(0.001, length(bestDir - secondDir))
    : 1.0;

  // Base layer: tile-scoped rural surface zones (agriculture=1, mining=2, solar/energy=3)
  vec3 outRgb = vec3(0.0);
  float outAlpha = 0.0;

  if (uDisplayLayer < 1.5 && ruralKind > 0.5 && pixelIsOcean < 0.5) {
    float landMask = (uHasOcean > 0.5 && uHasHeightmap > 0.5)
      ? smoothstep(uSeaLevel, uSeaLevel + 0.010, elev)
      : 1.0;
    float innerTile = smoothstep(0.001, 0.011, edgeDist);
    bool isBiome = uDisplayLayer > 0.5;
    float vorFade = 1.0 - smoothstep(0.004, 0.022, pxFoot);

    if (ruralKind >= 3.5) {
      bool isInd = ruralKind >= 4.5;
      vec3 upRef = abs(bestDir.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
      vec3 east0 = normalize(cross(upRef, bestDir));
      vec3 north0 = cross(bestDir, east0);
      float tileSeed = rHash31(bestDir * 17.3 + vec3(uPlanetSeedF * 0.071, 3.1, 7.9));
      float angOff = tileSeed * 6.2831853;
      float ca = cos(angOff);
      float sa = sin(angOff);
      vec3 east = east0 * ca + north0 * sa;
      vec3 north = north0 * ca - east0 * sa;

      vec3 dp = p - bestDir;
      float tx = dot(dp, east);
      float ty = dot(dp, north);
      float dC = length(vec2(tx, ty));
      float ang = atan(ty, tx);

      float sprawlN = rFbm3D(p * 19.0 + vec3(uPlanetSeedF * 0.043 + 1.9, 4.7, 2.3));
      float spokeMod = 0.78 + 0.22 * cos(ang * (isInd ? 4.0 : 6.0) + tileSeed * 4.0);
      float outerR = (isInd ? 0.072 : 0.095) * spokeMod;
      float foot = (1.0 - smoothstep(outerR * 0.42, outerR * 1.18, dC))
        * smoothstep(0.18, 0.56, sprawlN + (1.0 - dC / max(0.02, outerR)) * 0.42);
      float coreM = 1.0 - smoothstep(isInd ? 0.012 : 0.014, isInd ? 0.032 : 0.042, dC);
      float covU = clamp(max(foot, coreM), 0.0, 1.0) * landMask * innerTile;
      if (covU > 0.01) {
        if (isBiome) {
          outRgb = isInd ? vec3(0.54, 0.56, 0.62) : vec3(0.64, 0.66, 0.72);
          outAlpha = covU * 0.88;
        } else {
          float gridFreq = isInd ? 130.0 : 175.0;
          float gu = fract(tx * gridFreq);
          float gv = fract(ty * gridFreq);
          float blockId = rHash31(vec3(floor(tx * gridFreq), floor(ty * gridFreq), tileSeed * 91.0));
          float stLine = max(
            1.0 - smoothstep(0.04, 0.14, min(gu, 1.0 - gu)),
            1.0 - smoothstep(0.04, 0.14, min(gv, 1.0 - gv))
          );
          float artFreq = isInd ? 44.0 : 58.0;
          float au = fract(tx * artFreq);
          float av = fract(ty * artFreq);
          float artGrid = max(
            1.0 - smoothstep(0.02, 0.085, min(au, 1.0 - au)),
            1.0 - smoothstep(0.02, 0.085, min(av, 1.0 - av))
          );
          float radDist = abs(sin(ang * (isInd ? 3.0 : 4.0) + tileSeed * 2.0)) * dC;
          float radialRoad = (1.0 - smoothstep(0.0009, 0.0028, radDist)) * (1.0 - smoothstep(0.006, 0.115, dC));
          float ringA = 1.0 - smoothstep(0.0008, 0.0026, abs(dC - (isInd ? 0.022 : 0.028)));
          float ringB = 1.0 - smoothstep(0.0008, 0.0024, abs(dC - (isInd ? 0.044 : 0.056)));
          float roadMask = clamp(max(max(radialRoad, max(ringA, ringB)), max(artGrid * 0.85, stLine * 0.65 * vorFade)), 0.0, 1.0);
          float parkMask = isInd ? 0.0 : step(0.86, blockId) * (1.0 - coreM * 0.85);
          vec3 roofBase = isInd
            ? mix(vec3(0.32, 0.35, 0.40), vec3(0.56, 0.58, 0.62), smoothstep(0.15, 0.85, blockId))
            : mix(vec3(0.38, 0.40, 0.45), vec3(0.68, 0.70, 0.75), smoothstep(0.15, 0.85, blockId));
          vec3 coreTint = isInd ? vec3(0.60, 0.55, 0.50) : vec3(0.76, 0.80, 0.86);
          vec3 blkCol = mix(roofBase, coreTint, coreM * 0.55);
          blkCol = mix(blkCol, vec3(0.24, 0.36, 0.22), parkMask * 0.75);
          outRgb = mix(blkCol, vec3(0.13, 0.15, 0.20), roadMask * 0.80);
          outAlpha = clamp(covU * 0.90 + max(radialRoad, max(ringA, ringB)) * landMask * innerTile * 0.45, 0.0, 0.94);
        }
      }
    } else {
    float patchN = rFbm3D(p * 11.0 + vec3(uPlanetSeedF * 0.031 + 3.7, 2.3, 5.1));
    float cov = smoothstep(0.22, 0.62, patchN) * landMask * innerTile;
    if (cov > 0.01) {
      if (ruralKind < 1.5) {
        if (isBiome) {
          outRgb = vec3(0.72, 0.66, 0.29);
        } else {
          vec3 fCol = vec3(0.55, 0.52, 0.26);
          if (vorFade > 0.01) {
            vec3 vor = rVoronoi3D(p * 95.0 + vec3(uPlanetSeedF * 0.017, 0.0, 0.0));
            vec3 fb = mix(vec3(0.54, 0.53, 0.24), vec3(0.68, 0.59, 0.27), smoothstep(0.15, 0.85, vor.x));
            fb = mix(fb, vec3(0.44, 0.50, 0.24), smoothstep(0.62, 0.92, vor.z) * 0.55);
            fb = mix(fb, vec3(0.55, 0.47, 0.30), (1.0 - smoothstep(0.05, 0.26, vor.x)) * 0.55);
            fb = mix(fCol, fb, vorFade);
            float hedge = 1.0 - smoothstep(0.0, 0.14, vor.y);
            fCol = mix(fb, vec3(0.29, 0.35, 0.19), hedge * 0.28 * vorFade);
          }
          outRgb = fCol;
        }
        outAlpha = cov * 0.86;
      } else if (ruralKind < 2.5) {
        if (isBiome) {
          outRgb = vec3(0.61, 0.40, 0.27);
        } else {
          vec3 qCol = vec3(0.42, 0.31, 0.25);
          if (vorFade > 0.01) {
            vec3 vor = rVoronoi3D(p * 85.0 + vec3(uPlanetSeedF * 0.029, 1.3, 0.0));
            float terr = abs(fract(vor.y * 5.0) - 0.5) * 2.0;
            vec3 qBase = mix(vec3(0.30, 0.28, 0.27), vec3(0.54, 0.34, 0.22), smoothstep(0.18, 0.85, vor.x));
            qCol = mix(qBase, mix(vec3(0.21, 0.17, 0.15), qBase * 1.14, smoothstep(0.25, 0.78, terr)), vorFade * 0.85);
          }
          outRgb = qCol;
        }
        outAlpha = cov * 0.88;
      } else {
        if (isBiome) {
          outRgb = vec3(0.12, 0.23, 0.38);
        } else {
          vec3 sCol = vec3(0.07, 0.14, 0.25);
          if (vorFade > 0.01) {
            vec3 vor = rVoronoi3D(p * 95.0 + vec3(uPlanetSeedF * 0.037, 2.1, 0.7));
            vec3 sBase = mix(vec3(0.04, 0.07, 0.13), vec3(0.08, 0.16, 0.30), smoothstep(0.12, 0.85, vor.x));
            vec3 sSlate = mix(sBase, vec3(0.11, 0.21, 0.36), smoothstep(0.58, 0.94, vor.z) * 0.55);
            sCol = mix(sCol, sSlate, vorFade);
            float busBorder = 1.0 - smoothstep(0.0, 0.11, vor.y);
            sCol = mix(sCol, vec3(0.24, 0.30, 0.38), busBorder * 0.45 * vorFade);
          }
          outRgb = sCol;
        }
        outAlpha = cov * 0.90;
      }
    }
    }
  }

  // Optional ultra-thin hairline Voronoi borders & hover/selection-only tint
  if (uShowBorders > 0.5) {
    float distPx = edgeDist / pxFoot;
    bool isHovered = bestState > 3.5;
    bool isSelected = bestState > 2.5 && bestState <= 3.5;
    bool isQueued = bestState > 1.5 && bestState <= 2.5;
    bool isOwned = bestState > 0.5 && bestState <= 1.5;

    float op = clamp(uOverlayOpacity, 0.0, 1.0);
    float ct = clamp(uOverlayContrast, 0.2, 2.0);
    vec3 contrastedRgb = clamp((bestRgb - 0.5) * ct + 0.5, 0.0, 1.0);
    float luma = dot(contrastedRgb, vec3(0.2126, 0.7152, 0.0722));
    float satScale = clamp(ct * 0.65 + 0.35, 0.2, 2.2);
    vec3 styledRgb = clamp(mix(vec3(luma), contrastedRgb, satScale), 0.0, 1.0);

    float stripePhase = (p.x + p.y + p.z) * 48.0;
    float stripeMask = step(0.45, fract(stripePhase));
    float fillAlpha = isSelected
      ? clamp(op * 0.98 + 0.08, 0.0, 1.0)
      : isHovered
        ? clamp(op * 0.95 + 0.06, 0.0, 1.0)
        : isQueued
          ? op * mix(0.28, 0.88, stripeMask)
          : isOwned
            ? op
            : 0.0;
    float borderFade = mix(0.65, 1.0, op);
    float borderWidthPx = isSelected ? 2.6 : isHovered ? 2.2 : isOwned ? 2.0 : isQueued ? 1.7 : (pixelIsOcean > 0.5 ? 0.55 : 0.72);
    float borderMask = 1.0 - smoothstep(borderWidthPx - 0.45, borderWidthPx + 0.45, distPx);

    float baseBorderAlpha = (isSelected ? 1.0 : isHovered ? 0.94 : isOwned ? 0.88 : isQueued ? 0.80 : (pixelIsOcean > 0.5 ? 0.12 : 0.24)) * borderFade;
    vec3 ownedBorderRgb = mix(styledRgb, vec3(1.0), 0.14);
    vec3 borderRgb = isSelected
      ? mix(styledRgb, vec3(1.0, 0.94, 0.68), 0.60)
      : isHovered
        ? mix(styledRgb, vec3(1.0), 0.35)
        : (isOwned || isQueued)
          ? ownedBorderRgb
          : (pixelIsOcean > 0.5 ? vec3(0.55, 0.78, 0.96) : vec3(0.86, 0.92, 0.98));

    vec3 overlayRgb = mix(styledRgb, borderRgb, borderMask);
    float overlayAlpha = max(fillAlpha, borderMask * baseBorderAlpha);

    if (uHasOcean > 0.5 && uHasHeightmap > 0.5) {
      float coastGrad = max(abs(dFdx(elev)) + abs(dFdy(elev)), 0.0008);
      float coastDistPx = abs(elev - uSeaLevel) / coastGrad;
      float coastLine = 1.0 - smoothstep(0.3, 1.25, coastDistPx);
      vec3 coastCol = isSelected ? vec3(1.0, 0.93, 0.72) : isOwned ? ownedBorderRgb : vec3(0.76, 0.91, 1.0);
      float coastAlpha = (isSelected ? 0.96 : isOwned ? 0.88 : 0.32) * borderFade;
      overlayRgb = mix(overlayRgb, coastCol, coastLine * 0.88);
      overlayAlpha = max(overlayAlpha, coastLine * coastAlpha);
    }

    float combAlpha = overlayAlpha + outAlpha * (1.0 - overlayAlpha);
    if (combAlpha > 0.0001) {
      outRgb = (overlayRgb * overlayAlpha + outRgb * outAlpha * (1.0 - overlayAlpha)) / combAlpha;
    }
    outAlpha = combAlpha;
  }

  fragColor = vec4(outRgb * outAlpha, outAlpha);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(`VoronoiMap2DOverlay shader failed: ${log}`);
  }
  return s;
}

function hexToRgb01(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  if (h.length !== 6) return [0.35, 0.77, 1.0];
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function VoronoiMap2DOverlay({
  body,
  factions,
  selectedCellId,
  hoveredCellId = null,
  pendingOrders,
  heightmapUrl,
  seaLevel,
  showBorders,
  showBuildingPins = false,
  overlayOpacity = 0.4,
  overlayContrast = 1.0,
  surfaceTileMode = 'political',
  surfaceResourceFilter = 'dominant',
  displayLayer,
  planetSeed,
  homeworldTempK = 288,
}: VoronoiMap2DOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [compactLabels, setCompactLabels] = useState(false);
  const glStateRef = useRef<{
    gl: WebGL2RenderingContext;
    program: WebGLProgram;
    uSiteDir: WebGLUniformLocation | null;
    uSiteCol: WebGLUniformLocation | null;
    uSiteCount: WebGLUniformLocation | null;
    uHasOcean: WebGLUniformLocation | null;
    uUseEarthRegions: WebGLUniformLocation | null;
    uHasHeightmap: WebGLUniformLocation | null;
    uSeaLevel: WebGLUniformLocation | null;
    uShowBorders: WebGLUniformLocation | null;
    uOverlayOpacity: WebGLUniformLocation | null;
    uOverlayContrast: WebGLUniformLocation | null;
    uDisplayLayer: WebGLUniformLocation | null;
    uPlanetSeedF: WebGLUniformLocation | null;
    uHeightmap: WebGLUniformLocation | null;
    heightTex: WebGLTexture | null;
    uploadedUrl: string | null;
  } | null>(null);

  const customMapsVer = useCustomSurfaceMapsVersion(
    heightmapUrl ? { heightmapUrl, seaLevel } : undefined
  );

  const factionById = useMemo(
    () => Object.fromEntries(factions.map((f) => [f.id, f])),
    [factions]
  );

  const queuedCellIds = useMemo(() => {
    const s = new Set<string>();
    for (const o of pendingOrders) {
      if ((o.kind === 'claim_tile' || o.kind === 'build_district') && o.bodyId === body.id) {
        s.add(o.cellId);
      }
    }
    return s;
  }, [pendingOrders, body.id]);

  // Initialize WebGL2 program once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
    });
    if (!gl) return;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    const program = gl.createProgram()!;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error('VoronoiMap2DOverlay link failed:', gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return;
    }

    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    glStateRef.current = {
      gl,
      program,
      uSiteDir: gl.getUniformLocation(program, 'uSiteDir[0]'),
      uSiteCol: gl.getUniformLocation(program, 'uSiteCol[0]'),
      uSiteCount: gl.getUniformLocation(program, 'uSiteCount'),
      uHasOcean: gl.getUniformLocation(program, 'uHasOcean'),
      uUseEarthRegions: gl.getUniformLocation(program, 'uUseEarthRegions'),
      uHasHeightmap: gl.getUniformLocation(program, 'uHasHeightmap'),
      uSeaLevel: gl.getUniformLocation(program, 'uSeaLevel'),
      uShowBorders: gl.getUniformLocation(program, 'uShowBorders'),
      uOverlayOpacity: gl.getUniformLocation(program, 'uOverlayOpacity'),
      uOverlayContrast: gl.getUniformLocation(program, 'uOverlayContrast'),
      uDisplayLayer: gl.getUniformLocation(program, 'uDisplayLayer'),
      uPlanetSeedF: gl.getUniformLocation(program, 'uPlanetSeedF'),
      uHeightmap: gl.getUniformLocation(program, 'uHeightmap'),
      heightTex: null,
      uploadedUrl: null,
    };

    return () => {
      const st = glStateRef.current;
      if (st) {
        if (st.heightTex) st.gl.deleteTexture(st.heightTex);
        st.gl.deleteProgram(st.program);
      }
      glStateRef.current = null;
    };
  }, []);

  // Re-render whenever sites, borders, layer, heightmap, or canvas size changes
  useEffect(() => {
    const canvas = canvasRef.current;
    const st = glStateRef.current;
    if (!canvas || !st) return;
    const { gl, program } = st;

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      setCompactLabels(canvas.clientWidth > 0 && canvas.clientWidth < 560);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      const hasRural = body.voronoiCells.some((c) => districtToRuralKind(c.district) > 0);
      if (body.isGasOrIceGiant || body.voronoiCells.length === 0 || (!showBorders && !hasRural)) {
        return;
      }

      if (heightmapUrl && st.uploadedUrl !== heightmapUrl) {
        const loaded = getLoadedCustomHeightmap(heightmapUrl);
        if (loaded?.bitmap) {
          if (st.heightTex) gl.deleteTexture(st.heightTex);
          const tex = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, loaded.bitmap);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          st.heightTex = tex;
          st.uploadedUrl = heightmapUrl;
        }
      }

      const dirArr = new Float32Array(MAX_SITES * 4);
      const colArr = new Float32Array(MAX_SITES * 4);
      const count = Math.min(body.voronoiCells.length, MAX_SITES);
      const player = factions.find((f) => f.isPlayer);
      const airlessPartial =
        surfaceTileMode === 'political' &&
        isAirlessBody(body) &&
        body.voronoiCells.some(
          (vc) => !vc.isOcean && !evaluateAirlessTileThermal(vc, body, homeworldTempK, player?.unlockedTechs ?? []).unlocked
        );

      let hasOcean = false;
      for (let i = 0; i < count; i++) {
        const c = body.voronoiCells[i];
        if (c.isOcean) hasOcean = true;
        dirArr[i * 4] = c.dir[0];
        dirArr[i * 4 + 1] = c.dir[1];
        dirArr[i * 4 + 2] = c.dir[2];
        dirArr[i * 4 + 3] = c.landmassId !== undefined ? c.landmassId : c.isOcean ? 1.0 : 0.0;

        const isSelected = c.id === selectedCellId;
        const isHovered = c.id === hoveredCellId && !isSelected;
        const isQueued = queuedCellIds.has(c.id) || Boolean(c.pendingClaim);
        const owner = c.ownerFactionId ? factionById[c.ownerFactionId] : null;
        const pendingOwner = c.pendingClaim ? factionById[c.pendingClaim.factionId] : null;
        let colorHex: string;
        let state: number;

        if (surfaceTileMode === 'habitability') {
          if (c.isOcean) {
            state = isSelected ? 3.0 : isHovered ? 4.0 : 0.0;
            colorHex = isSelected ? '#f5b84c' : isHovered ? '#e2e8f0' : '#3a7cb8';
          } else {
            const hab = c.habitability ?? computeTileHabitability(c, body);
            state = isSelected ? 3.0 : isHovered ? 4.0 : 1.0;
            colorHex = habitabilityToHex(hab);
          }
        } else if (surfaceTileMode === 'sphere') {
          const sphereLeaderId = c.isUnalignedSovereign ? getTileSphereLeader(c) : null;
          const sphereOwner = sphereLeaderId ? factionById[sphereLeaderId] : null;
          const isEquatorial = !c.isOcean && Math.abs(c.lat) <= 12;
          state = isSelected
            ? 3.0
            : isHovered
              ? 4.0
              : owner
                ? 1.0
                : sphereOwner
                  ? 2.0
                  : isEquatorial
                    ? 1.0
                    : 0.0;
          colorHex = owner
            ? owner.colorHex
            : sphereOwner
              ? sphereOwner.colorHex
              : isSelected
                ? '#f5b84c'
                : isHovered
                  ? '#e2e8f0'
                  : isEquatorial
                    ? '#22d3ee'
                    : c.isOcean
                      ? '#1e3a5f'
                      : '#475569';
        } else if (surfaceTileMode === 'resources') {
          const resInfo = resourceModeTileHex(c, body, surfaceResourceFilter);
          state = isSelected ? 3.0 : isHovered ? 4.0 : resInfo.active ? 1.0 : 0.0;
          colorHex = resInfo.hex;
        } else {
          const thUnlocked =
            airlessPartial && !owner && !pendingOwner && !c.isOcean
              ? evaluateAirlessTileThermal(c, body, homeworldTempK, player?.unlockedTechs ?? []).unlocked
              : null;
          colorHex = owner
            ? owner.colorHex
            : pendingOwner
              ? pendingOwner.colorHex
              : isSelected
                ? '#f5b84c'
                : isHovered
                  ? '#e2e8f0'
                  : isQueued
                    ? player?.colorHex ?? '#58c4ff'
                    : thUnlocked === true
                      ? '#22d3ee'
                      : thUnlocked === false
                        ? '#7c2d12'
                        : c.isOcean
                          ? '#3a7cb8'
                          : '#d6e6f8';
          state = isSelected
            ? 3.0
            : isHovered
              ? 4.0
              : isQueued
                ? 2.0
                : owner || thUnlocked === true
                  ? 1.0
                  : 0.0;
        }
        const [r, g, b] = hexToRgb01(colorHex);
        const ruralKind = districtToRuralKind(c.district);
        colArr[i * 4] = r;
        colArr[i * 4 + 1] = g;
        colArr[i * 4 + 2] = b;
        colArr[i * 4 + 3] = state + ruralKind * 8;
      }

      const useEarthRegions = body.isHomeworld && body.name === 'Earth';
      gl.useProgram(program);
      gl.uniform4fv(st.uSiteDir, dirArr);
      gl.uniform4fv(st.uSiteCol, colArr);
      gl.uniform1i(st.uSiteCount, count);
      gl.uniform1f(st.uHasOcean, hasOcean ? 1.0 : 0.0);
      gl.uniform1f(st.uUseEarthRegions, useEarthRegions ? 1.0 : 0.0);
      gl.uniform1f(st.uHasHeightmap, st.heightTex && heightmapUrl ? 1.0 : 0.0);
      gl.uniform1f(st.uSeaLevel, seaLevel);
      gl.uniform1f(st.uShowBorders, showBorders ? 1.0 : 0.0);
      gl.uniform1f(st.uOverlayOpacity, Math.max(0, Math.min(1, overlayOpacity)));
      gl.uniform1f(st.uOverlayContrast, Math.max(0.2, Math.min(2, overlayContrast)));
      gl.uniform1f(st.uDisplayLayer, displayLayer);
      gl.uniform1f(st.uPlanetSeedF, planetSeed & 0xfff);

      if (st.heightTex) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, st.heightTex);
        gl.uniform1i(st.uHeightmap, 0);
      }

      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [
    showBorders,
    overlayOpacity,
    overlayContrast,
    surfaceTileMode,
    surfaceResourceFilter,
    displayLayer,
    planetSeed,
    homeworldTempK,
    body,
    factions,
    factionById,
    selectedCellId,
    hoveredCellId,
    queuedCellIds,
    heightmapUrl,
    seaLevel,
    customMapsVer,
  ]);

  const DISCRETE_HUB_DISTRICTS: ReadonlySet<string> = useMemo(
    () =>
      new Set([
        'spaceport',
        'urban_research',
        'data_center',
        'trade_exchange',
        'seaport',
        'planetary_capital',
        'alloys',
        'electronics',
        'polymers',
        'deep_mining',
      ]),
    []
  );

  const labeledCells = useMemo(() => {
    if (!showBorders || body.isGasOrIceGiant) return [];
    return body.voronoiCells.filter((c) => {
      if (c.id === selectedCellId || c.id === hoveredCellId) return true;
      if (!showBuildingPins) return false;
      const d = c.district ?? c.construction?.item ?? null;
      if (d && DISCRETE_HUB_DISTRICTS.has(d)) return true;
      return Boolean(c.surfacePins?.some((p) => !isAreaMeasuredPinKind(p.kind)));
    });
  }, [showBorders, showBuildingPins, body, selectedCellId, hoveredCellId, DISCRETE_HUB_DISTRICTS]);

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <canvas ref={canvasRef} className="w-full h-full block" />
      {labeledCells.map((c) => {
        const leftPct = ((c.lon + 180) / 360) * 100;
        const topPct = ((90 - c.lat) / 180) * 100;
        const owner = c.ownerFactionId ? factionById[c.ownerFactionId] : null;
        const isSel = c.id === selectedCellId;
        const isHov = c.id === hoveredCellId;
        const ringColor = isSel ? '#f5b84c' : owner?.colorHex ?? '#58c4ff';
        const district = c.district ?? c.construction?.item ?? null;
        const isHubBuilding = Boolean(
          (district && DISCRETE_HUB_DISTRICTS.has(district)) ||
            c.surfacePins?.some((p) => !isAreaMeasuredPinKind(p.kind))
        );
        const showPinCircle = showBuildingPins && isHubBuilding;
        const isBuilding = Boolean(c.construction);
        const isQueued = !isBuilding && queuedCellIds.has(c.id);
        return (
          <div
            key={c.id}
            style={{ left: `${leftPct}%`, top: `${topPct}%` }}
            className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5"
          >
            {showPinCircle && (
              <span
                className="relative size-7 rounded-full flex items-center justify-center bg-[#070d1a]/92 border-2 backdrop-blur-md"
                style={{
                  borderColor: ringColor,
                  color: ringColor,
                  boxShadow: isSel
                    ? '0 0 0 2px rgba(245,184,76,0.45), 0 0 14px rgba(245,184,76,0.65)'
                    : `0 2px 10px rgba(0,0,0,0.85), 0 0 10px ${ringColor}40`,
                }}
              >
                <DistrictGlyph district={district} className="size-3.5" />
                {(isBuilding || isQueued) && (
                  <span
                    aria-hidden
                    className={
                      'absolute -top-0.5 -right-0.5 size-2 rounded-full ring-2 ring-[#070d1a] ' +
                      (isBuilding ? 'bg-signal animate-pulse' : 'bg-accent')
                    }
                  />
                )}
              </span>
            )}
            {((!compactLabels && (isSel || isHov)) || isSel) && (
              <span className="px-1.5 py-0.5 rounded bg-[#050912]/88 border border-white/15 text-[9px] leading-none text-white/95 whitespace-nowrap shadow-sm">
                {c.name}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
