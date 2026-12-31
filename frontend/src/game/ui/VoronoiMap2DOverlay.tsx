/**
 * Zook Astro: Early Space Age — Analytical WebGL2 2D Map Voronoi & Rural Zone Overlay
 *
 * Renders directly over `AtlasPlanetCanvas mode="map"` using GLSL ES 3.00 (`#version 300 es`):
 *   1. Tile-scoped rural surface zones (Agriculture = 1, Mining = 2, Solar/Energy = 3)
 *      strictly inside Voronoi tiles that actually contain those districts.
 *   2. Crisp, full-DPR anti-aliased Voronoi & coastline borders when `showBorders` is enabled.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { getLoadedCustomHeightmap, useCustomSurfaceMapsVersion } from '../../core/rendering/webgpu/planetGen/customSurfaceMapCache';
import { DISTRICTS } from '../sim/catalog';
import type { DistrictType, FactionState, GameOrder, WorldBody } from '../sim/types';

const MAX_SITES = 128;

export interface VoronoiMap2DOverlayProps {
  body: WorldBody;
  factions: readonly FactionState[];
  selectedCellId: string | null;
  pendingOrders: readonly GameOrder[];
  heightmapUrl: string | null;
  seaLevel: number;
  showBorders: boolean;
  displayLayer: number;
  planetSeed: number;
}

function districtToRuralKind(d: DistrictType | null): 0 | 1 | 2 | 3 {
  if (d === 'agriculture') return 1;
  if (d === 'extraction' || d === 'deep_mining') return 2;
  if (d === 'energy') return 3;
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
uniform float uHasHeightmap;
uniform float uSeaLevel;
uniform float uShowBorders;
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

void main() {
  // Match AtlasPlanetCanvas mode="map" equirectangular frame (v=0 north, v=1 south)
  float u = vUv.x;
  float v = 1.0 - vUv.y;
  float lon = (u - 0.5) * 2.0 * PI;
  float lat = (0.5 - v) * PI;
  float cosLat = cos(lat);
  vec3 p = normalize(vec3(cosLat * sin(lon), sin(lat), cosLat * cos(lon)));

  float elev = 1.0;
  float pixelIsOcean = 0.0;
  if (uHasOcean > 0.5 && uHasHeightmap > 0.5) {
    elev = texture(uHeightmap, vec2(u, clamp(v, 0.0005, 0.9995))).r;
    pixelIsOcean = elev < uSeaLevel ? 1.0 : 0.0;
  }

  float bestDot = -2.0;
  float secondDot = -2.0;
  vec3 bestDir = vec3(0.0, 1.0, 0.0);
  vec3 secondDir = vec3(0.0, 1.0, 0.0);
  vec3 bestRgb = vec3(0.92, 0.95, 1.0);
  float bestPacked = 0.0;

  for (int i = 0; i < ${MAX_SITES}; i++) {
    if (i >= uSiteCount) break;
    vec4 sDir = uSiteDir[i];
    if (uHasOcean > 0.5 && abs(sDir.w - pixelIsOcean) > 0.5) continue;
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

  float ruralKind = floor((bestPacked + 0.25) / 4.0);
  float bestState = bestPacked - ruralKind * 4.0;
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
    float innerTile = smoothstep(0.001, 0.012, edgeDist);
    float patchN = rFbm3D(p * 11.0 + vec3(uPlanetSeedF * 0.031 + 3.7, 2.3, 5.1));
    float cov = smoothstep(0.22, 0.62, patchN) * landMask * innerTile;
    if (cov > 0.01) {
      bool isBiome = uDisplayLayer > 0.5;
      float vorFade = 1.0 - smoothstep(0.004, 0.022, pxFoot);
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

  // Optional Voronoi borders & selection tint composited over rural zones
  if (uShowBorders > 0.5) {
    float distPx = edgeDist / pxFoot;
    bool isSelected = bestState > 2.5;
    bool isQueued = bestState > 1.5 && bestState <= 2.5;
    bool isOwned = bestState > 0.5 && bestState <= 1.5;

    float fillAlpha = isSelected ? 0.24 : isOwned ? 0.14 : isQueued ? 0.10 : 0.0;
    float borderWidthPx = isSelected ? 2.6 : (isOwned || isQueued) ? 1.65 : (pixelIsOcean > 0.5 ? 0.95 : 1.15);
    float borderMask = 1.0 - smoothstep(borderWidthPx - 0.55, borderWidthPx + 0.55, distPx);

    float baseBorderAlpha = isSelected ? 0.98 : (isOwned || isQueued) ? 0.88 : (pixelIsOcean > 0.5 ? 0.22 : 0.36);
    vec3 borderRgb = isSelected
      ? mix(bestRgb, vec3(1.0, 0.96, 0.84), 0.45)
      : (isOwned || isQueued)
        ? bestRgb
        : (pixelIsOcean > 0.5 ? vec3(0.45, 0.72, 0.95) : vec3(0.86, 0.93, 1.0));

    vec3 overlayRgb = mix(bestRgb, borderRgb, borderMask);
    float overlayAlpha = max(fillAlpha, borderMask * baseBorderAlpha);

    if (uHasOcean > 0.5 && uHasHeightmap > 0.5) {
      float coastGrad = max(abs(dFdx(elev)) + abs(dFdy(elev)), 0.0008);
      float coastDistPx = abs(elev - uSeaLevel) / coastGrad;
      float coastLine = 1.0 - smoothstep(0.4, 1.85, coastDistPx);
      vec3 coastCol = isSelected ? vec3(1.0, 0.93, 0.72) : isOwned ? bestRgb : vec3(0.76, 0.91, 1.0);
      float coastAlpha = isSelected ? 0.95 : isOwned ? 0.85 : 0.62;
      overlayRgb = mix(overlayRgb, coastCol, coastLine * 0.9);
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
  pendingOrders,
  heightmapUrl,
  seaLevel,
  showBorders,
  displayLayer,
  planetSeed,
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
    uHasHeightmap: WebGLUniformLocation | null;
    uSeaLevel: WebGLUniformLocation | null;
    uShowBorders: WebGLUniformLocation | null;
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
      if (o.kind === 'build_district' && o.bodyId === body.id) s.add(o.cellId);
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
      uHasHeightmap: gl.getUniformLocation(program, 'uHasHeightmap'),
      uSeaLevel: gl.getUniformLocation(program, 'uSeaLevel'),
      uShowBorders: gl.getUniformLocation(program, 'uShowBorders'),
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

      let hasOcean = false;
      for (let i = 0; i < count; i++) {
        const c = body.voronoiCells[i];
        if (c.isOcean) hasOcean = true;
        dirArr[i * 4] = c.dir[0];
        dirArr[i * 4 + 1] = c.dir[1];
        dirArr[i * 4 + 2] = c.dir[2];
        dirArr[i * 4 + 3] = c.isOcean ? 1.0 : 0.0;

        const isSelected = c.id === selectedCellId;
        const isQueued = queuedCellIds.has(c.id);
        const owner = c.ownerFactionId ? factionById[c.ownerFactionId] : null;
        const colorHex = isSelected
          ? '#f5b84c'
          : owner?.colorHex ?? (isQueued ? player?.colorHex ?? '#58c4ff' : c.isOcean ? '#3a7cb8' : '#d6e6f8');
        const [r, g, b] = hexToRgb01(colorHex);
        const state = isSelected ? 3.0 : isQueued ? 2.0 : owner ? 1.0 : 0.0;
        const ruralKind = districtToRuralKind(c.district);
        colArr[i * 4] = r;
        colArr[i * 4 + 1] = g;
        colArr[i * 4 + 2] = b;
        colArr[i * 4 + 3] = state + ruralKind * 4;
      }

      gl.useProgram(program);
      gl.uniform4fv(st.uSiteDir, dirArr);
      gl.uniform4fv(st.uSiteCol, colArr);
      gl.uniform1i(st.uSiteCount, count);
      gl.uniform1f(st.uHasOcean, hasOcean ? 1.0 : 0.0);
      gl.uniform1f(st.uHasHeightmap, st.heightTex && heightmapUrl ? 1.0 : 0.0);
      gl.uniform1f(st.uSeaLevel, seaLevel);
      gl.uniform1f(st.uShowBorders, showBorders ? 1.0 : 0.0);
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
    displayLayer,
    planetSeed,
    body,
    factions,
    factionById,
    selectedCellId,
    queuedCellIds,
    heightmapUrl,
    seaLevel,
    customMapsVer,
  ]);

  const labeledCells = useMemo(() => {
    if (!showBorders || body.isGasOrIceGiant) return [];
    return body.voronoiCells.filter(
      (c) =>
        c.id === selectedCellId ||
        Boolean(c.ownerFactionId || c.district || c.construction) ||
        queuedCellIds.has(c.id)
    );
  }, [showBorders, body, selectedCellId, queuedCellIds]);

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <canvas ref={canvasRef} className="w-full h-full block" />
      {labeledCells.map((c) => {
        const leftPct = ((c.lon + 180) / 360) * 100;
        const topPct = ((90 - c.lat) / 180) * 100;
        const owner = c.ownerFactionId ? factionById[c.ownerFactionId] : null;
        const tag = c.district
          ? DISTRICTS[c.district].shortLabel
          : c.construction
            ? `${DISTRICTS[c.construction.item].shortLabel}…`
            : queuedCellIds.has(c.id)
              ? 'Q'
              : '';
        return (
          <div
            key={c.id}
            style={{ left: `${leftPct}%`, top: `${topPct}%` }}
            className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5"
          >
            <span
              className="size-2 rounded-full border border-black/80 shadow-[0_0_6px_rgba(0,0,0,0.9)]"
              style={{ backgroundColor: c.id === selectedCellId ? '#f5b84c' : owner?.colorHex ?? '#58c4ff' }}
            />
            {(!compactLabels || c.id === selectedCellId) && (
              <span className="px-1 py-px rounded-[3px] bg-black/75 border border-white/15 font-mono text-[8.5px] leading-none text-white/95 whitespace-nowrap backdrop-blur-sm">
                {c.name}{tag ? ` [${tag}]` : ''}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
