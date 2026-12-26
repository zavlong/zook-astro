/**
 * Zook Astro — Stage 0/1 Minimal WebGPU Compute Verification Dispatch
 *
 * Compiles `samplePlanet.wgsl` directly on a real `GPUDevice`, echoes all 16
 * 32-bit words of the 64-byte `PlanetParams` uniform buffer back from the GPU
 * for bit-exact byte-offset verification, and probes `samplePlanet(dir3D, p)`
 * across equator, mid-latitudes, poles, and the ±180° meridian seam.
 */

import samplePlanetWgsl from './samplePlanet.wgsl?raw';
import {
  EARTH_LIKE_PLANET_PARAMS,
  PLANET_PARAMS_BYTE_LENGTH,
  PLANET_PARAMS_WORD_COUNT,
  createPlanetParamsBuffer,
  packPlanetParams,
  type PlanetParams,
} from './planetParams';

export const PLANET_VERIFY_COMPUTE_WGSL = `${samplePlanetWgsl}

@group(0) @binding(0) var<uniform> params: PlanetParams;
@group(0) @binding(1) var<storage, read> probeDirs: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> probeOut: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> echoU32: array<u32, 16>;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx == 0u) {
    echoU32[0] = bitcast<u32>(params.spinAxis.x);
    echoU32[1] = bitcast<u32>(params.spinAxis.y);
    echoU32[2] = bitcast<u32>(params.spinAxis.z);
    echoU32[3] = bitcast<u32>(params.gravity);
    echoU32[4] = bitcast<u32>(params.seaLevel);
    echoU32[5] = bitcast<u32>(params.obliquity);
    echoU32[6] = bitcast<u32>(params.rotationBands);
    echoU32[7] = bitcast<u32>(params.eqTemp);
    echoU32[8] = params.planetSeed;
    echoU32[9] = params.tectonicMode;
    echoU32[10] = bitcast<u32>(params.continentScale);
    echoU32[11] = bitcast<u32>(params.ridgeStrength);
    echoU32[12] = bitcast<u32>(params.moistureBias);
    echoU32[13] = bitcast<u32>(params.lapseRate);
    echoU32[14] = bitcast<u32>(params.craterDensity);
    echoU32[15] = bitcast<u32>(params.maxElevationMeters);
  }
  if (idx < arrayLength(&probeDirs)) {
    probeOut[idx] = samplePlanet(probeDirs[idx].xyz, params);
  }
}
`;

export interface ProbeDirectionSpec {
  readonly label: string;
  readonly dir: readonly [number, number, number];
}

function norm3(x: number, y: number, z: number): readonly [number, number, number] {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

export const DEFAULT_PROBE_DIRECTIONS: ReadonlyArray<ProbeDirectionSpec> = [
  { label: 'equator_0', dir: norm3(1, 0, 0) },
  { label: 'equator_90', dir: norm3(0, 0, 1) },
  { label: 'lat_n30', dir: norm3(Math.cos(Math.PI / 6), Math.sin(Math.PI / 6), 0) },
  { label: 'lat_s30', dir: norm3(Math.cos(Math.PI / 6), -Math.sin(Math.PI / 6), 0) },
  { label: 'lat_n60', dir: norm3(Math.cos(Math.PI / 3), Math.sin(Math.PI / 3), 0) },
  { label: 'lat_s60', dir: norm3(Math.cos(Math.PI / 3), -Math.sin(Math.PI / 3), 0) },
  { label: 'north_pole', dir: [0, 1, 0] },
  { label: 'south_pole', dir: [0, -1, 0] },
  { label: 'seam_pos', dir: norm3(-1, 0, 1e-4) },
  { label: 'seam_neg', dir: norm3(-1, 0, -1e-4) },
  { label: 'pole_eps_pos', dir: norm3(1e-4, 1, 0) },
  { label: 'pole_eps_neg', dir: norm3(-1e-4, 1, 0) },
];

export interface ProbeSampleResult {
  label: string;
  elevation: number;
  temperature: number;
  moisture: number;
  cloudDensity: number;
}

export interface ByteOffsetCheckResult {
  passed: boolean;
  expectedU32: number[];
  actualU32: number[];
  mismatches: Array<{ wordIndex: number; byteOffset: number; expected: number; actual: number }>;
}

export interface PlanetParamsGpuVerificationResult {
  ok: boolean;
  compilationErrors: string[];
  byteOffsetCheck: ByteOffsetCheckResult;
  determinismCheck: boolean;
  seedSensitivityCheck: boolean;
  allProbesFiniteAndBounded: boolean;
  seamMaxDelta: number;
  poleMaxDelta: number;
  earthTempGradientOk: boolean;
  highObliquityInversionOk: boolean;
  exosphereLapseFloorOk: boolean;
  earthEquatorTempK: number;
  earthPoleTempK: number;
  highObliquityEquatorTempK: number;
  highObliquityPoleTempK: number;
  sampleProbes: ProbeSampleResult[];
}

function packProbeDirections(dirs: ReadonlyArray<ProbeDirectionSpec>): Float32Array {
  const arr = new Float32Array(dirs.length * 4);
  for (let i = 0; i < dirs.length; i++) {
    arr[i * 4] = dirs[i].dir[0];
    arr[i * 4 + 1] = dirs[i].dir[1];
    arr[i * 4 + 2] = dirs[i].dir[2];
    arr[i * 4 + 3] = 0;
  }
  return arr;
}

function maxVec4Delta(a: Float32Array, idxA: number, idxB: number): number {
  let maxD = 0;
  for (let c = 0; c < 4; c++) {
    const d = Math.abs(a[idxA * 4 + c] - a[idxB * 4 + c]);
    if (d > maxD) maxD = d;
  }
  return maxD;
}

function parseProbes(
  dirs: ReadonlyArray<ProbeDirectionSpec>,
  out: Float32Array
): ProbeSampleResult[] {
  return dirs.map((spec, i) => ({
    label: spec.label,
    elevation: out[i * 4],
    temperature: out[i * 4 + 1],
    moisture: out[i * 4 + 2],
    cloudDensity: out[i * 4 + 3],
  }));
}

function checkProbesBounded(out: Float32Array): boolean {
  for (let i = 0; i < out.length; i += 4) {
    const elev = out[i];
    const temp = out[i + 1];
    const moist = out[i + 2];
    const cloud = out[i + 3];
    if (
      !Number.isFinite(elev) || elev < 0 || elev > 1 ||
      !Number.isFinite(temp) || temp < 15 || temp > 5000 ||
      !Number.isFinite(moist) || moist < 0 || moist > 1 ||
      !Number.isFinite(cloud) || cloud < 0 || cloud > 1
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Runs the minimal Stage 0/1 compute verification directly on a WebGPU device.
 * Acquires a default adapter/device when none is supplied.
 */
export async function runPlanetParamsGpuSelfTest(
  externalDevice?: GPUDevice
): Promise<PlanetParamsGpuVerificationResult> {
  let device = externalDevice;
  let ownedDevice = false;

  if (!device) {
    if (typeof navigator === 'undefined' || !navigator.gpu) {
      throw new Error('WebGPU (navigator.gpu) is unavailable in this environment.');
    }
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      throw new Error('Failed to acquire a WebGPU adapter.');
    }
    device = await adapter.requestDevice();
    ownedDevice = true;
  }

  const dirs = DEFAULT_PROBE_DIRECTIONS;
  const probeInput = packProbeDirections(dirs);
  const probeByteLen = probeInput.byteLength;
  const echoByteLen = PLANET_PARAMS_WORD_COUNT * 4;
  const staging = createPlanetParamsBuffer();

  const shaderModule = device.createShaderModule({
    label: 'planetParamsVerifyModule',
    code: PLANET_VERIFY_COMPUTE_WGSL,
  });

  const info = await shaderModule.getCompilationInfo();
  const compilationErrors = info.messages
    .filter((m) => m.type === 'error')
    .map((m) => `L${m.lineNum}:${m.linePos} ${m.message}`);

  if (compilationErrors.length > 0) {
    if (ownedDevice) device.destroy();
    return {
      ok: false,
      compilationErrors,
      byteOffsetCheck: { passed: false, expectedU32: [], actualU32: [], mismatches: [] },
      determinismCheck: false,
      seedSensitivityCheck: false,
      allProbesFiniteAndBounded: false,
      seamMaxDelta: Number.POSITIVE_INFINITY,
      poleMaxDelta: Number.POSITIVE_INFINITY,
      earthTempGradientOk: false,
      highObliquityInversionOk: false,
      exosphereLapseFloorOk: false,
      earthEquatorTempK: 0,
      earthPoleTempK: 0,
      highObliquityEquatorTempK: 0,
      highObliquityPoleTempK: 0,
      sampleProbes: [],
    };
  }

  const pipeline = await device.createComputePipelineAsync({
    label: 'planetParamsVerifyPipeline',
    layout: 'auto',
    compute: { module: shaderModule, entryPoint: 'main' },
  });

  const uniformBuf = device.createBuffer({
    size: PLANET_PARAMS_BYTE_LENGTH,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const dirBuf = device.createBuffer({
    size: probeByteLen,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  const probeOutBuf = device.createBuffer({
    size: probeByteLen,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  });
  const echoOutBuf = device.createBuffer({
    size: echoByteLen,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  });
  const probeReadBuf = device.createBuffer({
    size: probeByteLen,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });
  const echoReadBuf = device.createBuffer({
    size: echoByteLen,
    usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
  });

  device.queue.writeBuffer(dirBuf, 0, probeInput.buffer, probeInput.byteOffset, probeInput.byteLength);

  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: uniformBuf } },
      { binding: 1, resource: { buffer: dirBuf } },
      { binding: 2, resource: { buffer: probeOutBuf } },
      { binding: 3, resource: { buffer: echoOutBuf } },
    ],
  });

  const runOnce = async (params: PlanetParams): Promise<{ probes: Float32Array; echo: Uint32Array }> => {
    packPlanetParams(params, staging);
    device!.queue.writeBuffer(uniformBuf, 0, staging.buffer, 0, PLANET_PARAMS_BYTE_LENGTH);

    const enc = device!.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.dispatchWorkgroups(Math.ceil(dirs.length / 64));
    pass.end();

    enc.copyBufferToBuffer(probeOutBuf, 0, probeReadBuf, 0, probeByteLen);
    enc.copyBufferToBuffer(echoOutBuf, 0, echoReadBuf, 0, echoByteLen);
    device!.queue.submit([enc.finish()]);

    await Promise.all([
      probeReadBuf.mapAsync(GPUMapMode.READ),
      echoReadBuf.mapAsync(GPUMapMode.READ),
    ]);

    const probes = new Float32Array(probeReadBuf.getMappedRange().slice(0));
    const echo = new Uint32Array(echoReadBuf.getMappedRange().slice(0));
    probeReadBuf.unmap();
    echoReadBuf.unmap();
    return { probes, echo };
  };

  try {
    const earthParams: PlanetParams = {
      ...EARTH_LIKE_PLANET_PARAMS,
      planetSeed: 0xdeadbeef,
    };
    const highObliqParams: PlanetParams = {
      ...EARTH_LIKE_PLANET_PARAMS,
      planetSeed: 0x13579bdf,
      obliquity: (75 * Math.PI) / 180,
      lapseRate: 0,
    };

    const run1 = await runOnce(earthParams);
    packPlanetParams(earthParams, staging);
    const expectedU32 = Array.from(staging.u32);
    const actualU32 = Array.from(run1.echo);
    const mismatches: ByteOffsetCheckResult['mismatches'] = [];
    for (let i = 0; i < PLANET_PARAMS_WORD_COUNT; i++) {
      if (expectedU32[i] !== actualU32[i]) {
        mismatches.push({
          wordIndex: i,
          byteOffset: i * 4,
          expected: expectedU32[i],
          actual: actualU32[i],
        });
      }
    }

    const run2 = await runOnce(earthParams);
    let determinismCheck = true;
    for (let i = 0; i < run1.probes.length; i++) {
      if (run1.probes[i] !== run2.probes[i]) {
        determinismCheck = false;
        break;
      }
    }

    const run3 = await runOnce(highObliqParams);
    let seedSensitivityCheck = false;
    for (let i = 0; i < dirs.length; i++) {
      if (Math.abs(run1.probes[i * 4] - run3.probes[i * 4]) > 1e-4) {
        seedSensitivityCheck = true;
        break;
      }
    }

    const allProbesFiniteAndBounded =
      checkProbesBounded(run1.probes) && checkProbesBounded(run3.probes);

    const seamMaxDelta = maxVec4Delta(run1.probes, 8, 9);
    const poleMaxDelta = maxVec4Delta(run1.probes, 10, 11);

    const earthEquatorTempK = run1.probes[0 * 4 + 1];
    const earthPoleTempK = run1.probes[6 * 4 + 1];
    const earthTempGradientOk = earthEquatorTempK > earthPoleTempK;

    const highObliquityEquatorTempK = run3.probes[0 * 4 + 1];
    const highObliquityPoleTempK = run3.probes[6 * 4 + 1];
    const highObliquityInversionOk = highObliquityPoleTempK > highObliquityEquatorTempK;

    // Verify exosphere lapse-rate floor on a 35 km high-relief world with lapseRate = 60
    const highReliefParams: PlanetParams = {
      ...EARTH_LIKE_PLANET_PARAMS,
      planetSeed: 0xdeadbeef,
      eqTemp: 280.0,
      seaLevel: 0.0,
      gravity: 0.38,
      lapseRate: 60.0,
      maxElevationMeters: 35000.0,
    };
    const run4 = await runOnce(highReliefParams);
    const exosphereFloor = Math.max(35.0, highReliefParams.eqTemp * 0.68);
    let exosphereLapseFloorOk = true;
    const zeroLapseHighRelief = await runOnce({ ...highReliefParams, lapseRate: 0.0 });
    for (let i = 0; i < dirs.length; i++) {
      const tZero = zeroLapseHighRelief.probes[i * 4 + 1];
      const tLapse = run4.probes[i * 4 + 1];
      if (tZero >= exosphereFloor && tLapse < exosphereFloor - 1e-2) {
        exosphereLapseFloorOk = false;
      }
      if (tLapse > tZero + 1e-2) {
        exosphereLapseFloorOk = false;
      }
    }

    const byteOffsetCheck: ByteOffsetCheckResult = {
      passed: mismatches.length === 0,
      expectedU32,
      actualU32,
      mismatches,
    };

    const ok =
      byteOffsetCheck.passed &&
      determinismCheck &&
      seedSensitivityCheck &&
      allProbesFiniteAndBounded &&
      seamMaxDelta < 0.05 &&
      poleMaxDelta < 0.05 &&
      earthTempGradientOk &&
      highObliquityInversionOk &&
      exosphereLapseFloorOk;

    return {
      ok,
      compilationErrors,
      byteOffsetCheck,
      determinismCheck,
      seedSensitivityCheck,
      allProbesFiniteAndBounded,
      seamMaxDelta,
      poleMaxDelta,
      earthTempGradientOk,
      highObliquityInversionOk,
      exosphereLapseFloorOk,
      earthEquatorTempK,
      earthPoleTempK,
      highObliquityEquatorTempK,
      highObliquityPoleTempK,
      sampleProbes: parseProbes(dirs, run1.probes),
    };
  } finally {
    uniformBuf.destroy();
    dirBuf.destroy();
    probeOutBuf.destroy();
    echoOutBuf.destroy();
    probeReadBuf.destroy();
    echoReadBuf.destroy();
    if (ownedDevice) device.destroy();
  }
}
