/**
 * Zook Astro — Stage 2 Standalone WebGPU `RGBA16F` Tile Atlas Debug View
 *
 * Loaded ONLY when `?tileAtlasDebug=1` is present in the URL — zero coupling
 * to active app renderers. Renders 4 raycast globes (Elevation, Temperature,
 * Moisture, Cloud Density) + a zoomed-out distant mini-globe inset sampling
 * the live mipmapped `RGBA16F` `texture_2d_array` with gutter-safe linear
 * filtering and continuous `dpdx(dir3D)`/`dpdy(dir3D)` isotropic LOD.
 */

import React, { useEffect, useRef, useState } from 'react';
import { EARTH_LIKE_PLANET_PARAMS } from './planetParams';
import { PlanetTileAtlas } from './planetTileAtlas';
import { runTileAtlasGpuSelfTest, type TileAtlasGpuVerificationResult } from './tileAtlasGpuTest';

const DEBUG_RENDER_WGSL = `
struct DebugUniforms {
  resolution: vec2<f32>,
  angle: f32,
  forcedMip: f32,
  layers0: vec4<u32>,
  layers1: vec4<u32>,
  seaLevel: f32,
  _pad0: f32,
  _pad1: f32,
  _pad2: f32,
};

@group(0) @binding(0) var<uniform> u: DebugUniforms;
@group(0) @binding(1) var atlasTex: texture_2d_array<f32>;
@group(0) @binding(2) var atlasSampler: sampler;

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VSOut {
  var p = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 3.0, -1.0),
    vec2<f32>(-1.0,  3.0)
  );
  var out: VSOut;
  out.pos = vec4<f32>(p[vid], 0.0, 1.0);
  out.uv = p[vid] * 0.5 + 0.5;
  return out;
}

fn getLayer(face: u32) -> i32 {
  if (face == 0u) { return i32(u.layers0.x); }
  if (face == 1u) { return i32(u.layers0.y); }
  if (face == 2u) { return i32(u.layers0.z); }
  if (face == 3u) { return i32(u.layers0.w); }
  if (face == 4u) { return i32(u.layers1.x); }
  return i32(u.layers1.y);
}

fn dirToCubeFaceUV(d: vec3<f32>) -> vec3<f32> {
  let ad = abs(d);
  var face: f32 = 4.0;
  var sc: f32 = 0.0;
  var tc: f32 = 0.0;
  var ma: f32 = 1.0;

  if (ad.x >= ad.y && ad.x >= ad.z) {
    ma = ad.x;
    if (d.x > 0.0) {
      face = 0.0;
      sc = -d.z;
      tc = d.y;
    } else {
      face = 1.0;
      sc = d.z;
      tc = d.y;
    }
  } else if (ad.y >= ad.x && ad.y >= ad.z) {
    ma = ad.y;
    if (d.y > 0.0) {
      face = 2.0;
      sc = d.x;
      tc = -d.z;
    } else {
      face = 3.0;
      sc = d.x;
      tc = d.z;
    }
  } else {
    ma = ad.z;
    if (d.z > 0.0) {
      face = 4.0;
      sc = d.x;
      tc = d.y;
    } else {
      face = 5.0;
      sc = -d.x;
      tc = d.y;
    }
  }

  let fu = (sc / ma) * 0.5 + 0.5;
  let fv = (tc / ma) * 0.5 + 0.5;
  return vec3<f32>(fu, fv, face);
}

fn rotY(p: vec3<f32>, a: f32) -> vec3<f32> {
  let c = cos(a);
  let s = sin(a);
  return vec3<f32>(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
}

fn colorizeElevation(e: f32, sea: f32) -> vec3<f32> {
  if (e <= sea) {
    let t = clamp(e / max(sea, 0.01), 0.0, 1.0);
    return mix(vec3<f32>(0.02, 0.08, 0.24), vec3<f32>(0.08, 0.48, 0.78), t);
  }
  let t = clamp((e - sea) / max(1.0 - sea, 0.01), 0.0, 1.0);
  if (t < 0.35) { return mix(vec3<f32>(0.22, 0.56, 0.28), vec3<f32>(0.68, 0.62, 0.36), t / 0.35); }
  if (t < 0.72) { return mix(vec3<f32>(0.68, 0.62, 0.36), vec3<f32>(0.44, 0.38, 0.36), (t - 0.35) / 0.37); }
  return mix(vec3<f32>(0.44, 0.38, 0.36), vec3<f32>(0.96, 0.98, 1.0), (t - 0.72) / 0.28);
}

fn colorizeTemp(tK: f32) -> vec3<f32> {
  let t = clamp((tK - 200.0) / 140.0, 0.0, 1.0);
  if (t < 0.33) { return mix(vec3<f32>(0.08, 0.14, 0.56), vec3<f32>(0.18, 0.62, 0.92), t / 0.33); }
  if (t < 0.66) { return mix(vec3<f32>(0.18, 0.62, 0.92), vec3<f32>(0.96, 0.80, 0.24), (t - 0.33) / 0.33); }
  return mix(vec3<f32>(0.96, 0.80, 0.24), vec3<f32>(0.92, 0.18, 0.12), (t - 0.66) / 0.34);
}

fn colorizeMoisture(m: f32) -> vec3<f32> {
  if (m < 0.35) { return mix(vec3<f32>(0.78, 0.58, 0.30), vec3<f32>(0.58, 0.52, 0.38), m / 0.35); }
  if (m < 0.70) { return mix(vec3<f32>(0.58, 0.52, 0.38), vec3<f32>(0.18, 0.66, 0.54), (m - 0.35) / 0.35); }
  return mix(vec3<f32>(0.18, 0.66, 0.54), vec3<f32>(0.08, 0.36, 0.78), (m - 0.70) / 0.30);
}

@fragment
fn fs_main(in: VSOut) -> @location(0) vec4<f32> {
  let px = vec2<f32>(in.uv.x, 1.0 - in.uv.y);
  let aspect = (u.resolution.x * 0.5) / (u.resolution.y * 0.5);

  var cell = vec2<f32>(0.0, 0.0);
  var local = px * 2.0;
  var channel: u32 = 0u;
  if (local.x >= 1.0) { cell.x = 1.0; local.x = local.x - 1.0; }
  if (local.y >= 1.0) { cell.y = 1.0; local.y = local.y - 1.0; }
  channel = u32(cell.y) * 2u + u32(cell.x);

  // Subtle cell divider border
  let border = min(min(local.x, 1.0 - local.x), min(local.y, 1.0 - local.y));
  var bg = vec3<f32>(0.03, 0.05, 0.09);
  if (border < 0.004) {
    bg = vec3<f32>(0.12, 0.18, 0.28);
  }

  let centered = (local - vec2<f32>(0.5, 0.5)) * vec2<f32>(aspect, 1.0) * 2.35;
  let r2 = dot(centered, centered);
  let nz = sqrt(max(0.0, 1.0 - r2));
  let camN = normalize(vec3<f32>(centered.x, -centered.y, nz));
  let dir3D = rotY(camN, u.angle);

  // Uniform top-level derivative LOD so cube-face transitions never jump mips
  let ddx = dpdx(dir3D);
  let ddy = dpdy(dir3D);
  let texelsPerPx = max(length(ddx), length(ddy)) * 192.0;
  var lod = clamp(log2(max(texelsPerPx, 1e-5)), 0.0, 8.0);
  if (u.forcedMip >= 0.0) {
    lod = clamp(u.forcedMip, 0.0, 8.0);
  }

  let faceUV = dirToCubeFaceUV(dir3D);
  let atlasUV = (faceUV.xy * 384.0 + vec2<f32>(1.0)) / 386.0;
  let layer = getLayer(u32(faceUV.z));
  let rawSample = textureSampleLevel(atlasTex, atlasSampler, atlasUV, layer, lod);

  var col = bg;
  if (r2 <= 1.0) {
    let L = normalize(vec3<f32>(0.7, 0.35, 0.65));
    let shade = 0.25 + 0.85 * max(0.0, dot(camN, L));
    if (channel == 0u) {
      col = colorizeElevation(rawSample.r, u.seaLevel) * shade;
    } else if (channel == 1u) {
      col = colorizeTemp(rawSample.g) * (0.45 + 0.55 * shade);
    } else if (channel == 2u) {
      col = colorizeMoisture(rawSample.b) * shade;
    } else {
      let c = clamp(rawSample.a, 0.0, 1.0);
      col = mix(vec3<f32>(0.06, 0.14, 0.28), vec3<f32>(0.95, 0.98, 1.0), c) * shade;
    }
  }

  // Distant zoomed-out mini-globe inset (bottom-right of viewport) to verify zero mip shimmer
  let miniCenter = vec2<f32>(0.94, 0.90);
  let miniDelta = (px - miniCenter) * vec2<f32>(u.resolution.x / u.resolution.y, 1.0) / 0.042;
  let mr2 = dot(miniDelta, miniDelta);
  let mN = normalize(vec3<f32>(miniDelta.x, -miniDelta.y, sqrt(max(0.0, 1.0 - mr2))));
  let mDir = rotY(mN, u.angle * 1.4);
  let mFaceUV = dirToCubeFaceUV(mDir);
  let mAtlasUV = (mFaceUV.xy * 384.0 + vec2<f32>(1.0)) / 386.0;
  let mLayer = getLayer(u32(mFaceUV.z));
  let mLod = select(clamp(u.forcedMip, 0.0, 8.0), 4.5, u.forcedMip < 0.0);
  let mSample = textureSampleLevel(atlasTex, atlasSampler, mAtlasUV, mLayer, mLod);
  if (mr2 <= 1.0) {
    let mShade = 0.28 + 0.82 * max(0.0, dot(mN, normalize(vec3<f32>(0.7, 0.35, 0.65))));
    col = colorizeElevation(mSample.r, u.seaLevel) * mShade;
  }

  return vec4<f32>(col, 1.0);
}
`;

const CHANNEL_LABELS = [
  { title: 'R: Elevation (RGBA16F)', pos: 'top-3 left-3' },
  { title: 'G: Temperature K (RGBA16F)', pos: 'top-3 left-[calc(50%+12px)]' },
  { title: 'B: Moisture (RGBA16F)', pos: 'top-[calc(50%+12px)] left-3' },
  { title: 'A: Cloud Density (RGBA16F)', pos: 'top-[calc(50%+12px)] left-[calc(50%+12px)]' },
];

export const TileAtlasDebugView: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [forcedMip, setForcedMip] = useState<number>(-1);
  const [autoRotate, setAutoRotate] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<TileAtlasGpuVerificationResult | null>(null);

  const forcedMipRef = useRef(forcedMip);
  const autoRotateRef = useRef(autoRotate);
  forcedMipRef.current = forcedMip;
  autoRotateRef.current = autoRotate;

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let device: GPUDevice | null = null;
    let atlas: PlanetTileAtlas | null = null;
    let uniformBuf: GPUBuffer | null = null;

    (async () => {
      try {
        if (!navigator.gpu) throw new Error('WebGPU is unavailable in this browser.');
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) throw new Error('No WebGPU adapter found.');
        device = await adapter.requestDevice();
        if (cancelled) {
          device.destroy();
          return;
        }

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('webgpu');
        if (!ctx) throw new Error('Failed to acquire WebGPU canvas context.');

        const format = navigator.gpu.getPreferredCanvasFormat();
        ctx.configure({ device, format, alphaMode: 'opaque' });

        atlas = await PlanetTileAtlas.create(device, { capacity: 16, maxBatchSize: 16 });
        const planet = { ...EARTH_LIKE_PLANET_PARAMS, planetSeed: 0xdeadbeef };
        const root = atlas.ensurePlanetRootTiles(planet, { pin: true });

        const selfTest = await runTileAtlasGpuSelfTest(device, planet);
        if (!cancelled) setReport(selfTest);

        const module = device.createShaderModule({ label: 'tileAtlasDebugModule', code: DEBUG_RENDER_WGSL });
        const pipeline = await device.createRenderPipelineAsync({
          label: 'tileAtlasDebugPipeline',
          layout: 'auto',
          vertex: { module, entryPoint: 'vs_main' },
          fragment: { module, entryPoint: 'fs_main', targets: [{ format }] },
          primitive: { topology: 'triangle-list' },
        });

        uniformBuf = device.createBuffer({
          size: 64,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });

        const bindGroup = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: uniformBuf } },
            { binding: 1, resource: atlas.sampleView },
            { binding: 2, resource: atlas.linearSampler },
          ],
        });

        const uData = new ArrayBuffer(64);
        const uF32 = new Float32Array(uData);
        const uU32 = new Uint32Array(uData);
        for (let i = 0; i < 6; i++) uU32[4 + i] = root.layers[i] >>> 0;
        uF32[12] = planet.seaLevel;

        let angle = 0.65;
        let lastTs = performance.now();

        const render = (ts: number) => {
          if (cancelled || !device || !uniformBuf) return;
          const dt = Math.min(0.05, (ts - lastTs) / 1000);
          lastTs = ts;
          if (autoRotateRef.current) angle += dt * 0.35;

          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
          const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }

          uF32[0] = w;
          uF32[1] = h;
          uF32[2] = angle;
          uF32[3] = forcedMipRef.current;
          device.queue.writeBuffer(uniformBuf, 0, uData);

          const encoder = device.createCommandEncoder();
          const pass = encoder.beginRenderPass({
            colorAttachments: [
              {
                view: ctx.getCurrentTexture().createView(),
                loadOp: 'clear',
                storeOp: 'store',
                clearValue: { r: 0.02, g: 0.04, b: 0.08, a: 1 },
              },
            ],
          });
          pass.setPipeline(pipeline);
          pass.setBindGroup(0, bindGroup);
          pass.draw(3);
          pass.end();
          device.queue.submit([encoder.finish()]);

          rafId = requestAnimationFrame(render);
        };
        rafId = requestAnimationFrame(render);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      uniformBuf?.destroy();
      atlas?.destroy();
      device?.destroy();
    };
  }, []);

  return (
    <div className="relative w-screen h-screen bg-[#050912] text-slate-100 font-mono overflow-hidden">
      <canvas ref={canvasRef} className="w-full h-full block" />

      {CHANNEL_LABELS.map((c) => (
        <div
          key={c.title}
          className={`absolute ${c.pos} px-2 py-1 text-[11px] bg-black/60 border border-slate-700/80 rounded pointer-events-none`}
        >
          {c.title}
        </div>
      ))}

      <div className="absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-3 px-3 py-2 bg-black/75 border border-slate-700/80 rounded text-[11px]">
        <div className="flex items-center gap-2">
          <span className="text-sky-400 font-semibold">Stage 2 Tile Atlas Debug</span>
          <button
            type="button"
            onClick={() => setAutoRotate((r) => !r)}
            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600"
          >
            {autoRotate ? 'Pause' : 'Rotate'}
          </button>
          <label className="flex items-center gap-1.5">
            Mip:
            <select
              value={forcedMip}
              onChange={(e) => setForcedMip(Number(e.target.value))}
              className="bg-slate-800 border border-slate-600 rounded px-1.5 py-0.5"
            >
              <option value={-1}>Auto (dpdx/dpdy)</option>
              {[0, 1, 2, 3, 4, 5, 6, 7].map((m) => (
                <option key={m} value={m}>
                  Mip {m}
                </option>
              ))}
            </select>
          </label>
        </div>

        {error ? (
          <span className="text-rose-400">Error: {error}</span>
        ) : report ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className={report.ok ? 'text-emerald-400' : 'text-rose-400'}>
              {report.ok ? 'GPU OK' : 'GPU FAIL'} · ValErr:{report.validationErrors.length}
            </span>
            <span>
              Seam(+X/-Z): E {report.seamXPosToZNeg.maxElevDelta.toFixed(4)} T {report.seamXPosToZNeg.maxTempDelta.toFixed(2)}K
            </span>
            <span>
              Seam(+Z/+Y): E {report.seamZPosToYPos.maxElevDelta.toFixed(4)} T {report.seamZPosToYPos.maxTempDelta.toFixed(2)}K
            </span>
            <span>
              Mip5/Mip0 Var: {report.antiShimmerCheck.varianceRatio.toFixed(3)}
            </span>
          </div>
        ) : (
          <span className="text-slate-400">Running GPU validation...</span>
        )}
      </div>
    </div>
  );
};
