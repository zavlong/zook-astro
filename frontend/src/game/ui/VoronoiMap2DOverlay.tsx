/**
 * Zook Astro: Early Space Age — Analytical WebGL2 2D Map Voronoi Overlay
 *
 * Renders crisp, full-DPR, resolution-independent spherical Voronoi borders
 * directly over `AtlasPlanetCanvas mode="map"` using GLSL ES 3.00 (`#version 300 es`).
 * Uses `uniform vec4 uSiteDir[128]` / `uSiteCol[128]` (zero float-texture extensions)
 * and optional heightmap `TEXTURE_2D` for exact coastline separation.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { getLoadedCustomHeightmap, useCustomSurfaceMapsVersion } from '../../core/rendering/webgpu/planetGen/customSurfaceMapCache';
import { DISTRICTS } from '../sim/catalog';
import type { FactionState, GameOrder, WorldBody } from '../sim/types';

const MAX_SITES = 128;

export interface VoronoiMap2DOverlayProps {
  body: WorldBody;
  factions: readonly FactionState[];
  selectedCellId: string | null;
  pendingOrders: readonly GameOrder[];
  heightmapUrl: string | null;
  seaLevel: number;
  visible: boolean;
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
uniform sampler2D uHeightmap;

in vec2 vUv;
out vec4 fragColor;

const float PI = 3.14159265358979323846;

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
  float bestState = 0.0;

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
      bestState = sCol.a;
    } else if (d > secondDot) {
      secondDot = d;
      secondDir = sDir.xyz;
    }
  }

  if (bestDot < -1.5) {
    fragColor = vec4(0.0);
    return;
  }

  float pxFoot = max(max(length(dFdx(p)), length(dFdy(p))), 0.00012);
  float edgeDist = secondDot > -1.5
    ? (bestDot - secondDot) / max(0.001, length(bestDir - secondDir))
    : 10.0;
  float distPx = edgeDist / pxFoot;

  bool isSelected = bestState > 2.5;
  bool isQueued = bestState > 1.5 && bestState <= 2.5;
  bool isOwned = bestState > 0.5 && bestState <= 1.5;

  float fillAlpha = isSelected
    ? 0.24
    : isOwned
      ? 0.14
      : isQueued
        ? 0.10
        : 0.0;

  float borderWidthPx = isSelected ? 2.6 : (isOwned || isQueued) ? 1.65 : (pixelIsOcean > 0.5 ? 0.95 : 1.15);
  float borderMask = 1.0 - smoothstep(borderWidthPx - 0.55, borderWidthPx + 0.55, distPx);

  float baseBorderAlpha = isSelected
    ? 0.98
    : (isOwned || isQueued)
      ? 0.88
      : (pixelIsOcean > 0.5 ? 0.22 : 0.36);

  vec3 borderRgb = isSelected
    ? mix(bestRgb, vec3(1.0, 0.96, 0.84), 0.45)
    : (isOwned || isQueued)
      ? bestRgb
      : (pixelIsOcean > 0.5 ? vec3(0.45, 0.72, 0.95) : vec3(0.86, 0.93, 1.0));

  vec3 rgb = mix(bestRgb, borderRgb, borderMask);
  float alpha = max(fillAlpha, borderMask * baseBorderAlpha);

  if (uHasOcean > 0.5 && uHasHeightmap > 0.5) {
    float coastGrad = max(abs(dFdx(elev)) + abs(dFdy(elev)), 0.0008);
    float coastDistPx = abs(elev - uSeaLevel) / coastGrad;
    float coastLine = 1.0 - smoothstep(0.4, 1.85, coastDistPx);
    vec3 coastCol = isSelected ? vec3(1.0, 0.93, 0.72) : isOwned ? bestRgb : vec3(0.76, 0.91, 1.0);
    float coastAlpha = isSelected ? 0.95 : isOwned ? 0.85 : 0.62;
    rgb = mix(rgb, coastCol, coastLine * 0.9);
    alpha = max(alpha, coastLine * coastAlpha);
  }

  fragColor = vec4(rgb * alpha, alpha);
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
  visible,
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

  // Re-render whenever sites, selection, visibility, heightmap, or canvas size changes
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

      if (!visible || body.isGasOrIceGiant || body.voronoiCells.length === 0) return;

      // Upload custom heightmap bitmap if ready and not yet uploaded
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
        colArr[i * 4] = r;
        colArr[i * 4 + 1] = g;
        colArr[i * 4 + 2] = b;
        colArr[i * 4 + 3] = state;
      }

      gl.useProgram(program);
      gl.uniform4fv(st.uSiteDir, dirArr);
      gl.uniform4fv(st.uSiteCol, colArr);
      gl.uniform1i(st.uSiteCount, count);
      gl.uniform1f(st.uHasOcean, hasOcean ? 1.0 : 0.0);
      gl.uniform1f(st.uHasHeightmap, st.heightTex && heightmapUrl ? 1.0 : 0.0);
      gl.uniform1f(st.uSeaLevel, seaLevel);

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
    visible,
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
    if (!visible || body.isGasOrIceGiant) return [];
    return body.voronoiCells.filter(
      (c) =>
        c.id === selectedCellId ||
        Boolean(c.ownerFactionId || c.district || c.construction) ||
        queuedCellIds.has(c.id)
    );
  }, [visible, body, selectedCellId, queuedCellIds]);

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
