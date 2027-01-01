/**
 * Zook Astro — TSL Volumetric Gaussian Cloud Splats (WebGPU + WebGL2)
 *
 * Replaces the flat single-shell cloud sphere on Hero Globes (and future Orrery
 * mini-planets) with thousands of stratified, view-aligned anisotropic 3D
 * Gaussian cloud puffs across 3 altitude shells (1.011 / 1.019 / 1.029 Rp).
 *
 * Uses strictly standard `three/tsl` nodes (zero raw WGSL strings) so the exact
 * same material compiles identically on BOTH WebGPU and WebGL2 backends:
 *   - WebGPU atlas path samples the shared `RGBA16F` cube-sphere `DataArrayTexture`
 *   - WebGL2 / fallback path evaluates seamless 3D lattice FBM density
 *   - Sub-threshold clear-sky puffs collapse in the vertex shader (zero overdraw)
 *   - Fragment shader applies Gaussian radial falloff + wispy curl modulation +
 *     analytical Henyey-Greenstein forward scattering & warm terminator glow
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn,
  If,
  attribute,
  materialReference,
  textureLoad,
  varying,
  int,
  ivec2,
  float,
  vec2,
  vec3,
  vec4,
  mix,
  clamp,
  smoothstep,
  step,
  pow,
  sin,
  cos,
  exp,
  abs,
  dot,
  max,
  fract,
  floor,
  normalize,
  positionLocal,
  modelViewMatrix,
  cameraProjectionMatrix,
  cameraViewMatrix,
} from 'three/tsl';
import { TILE_ALLOC_SIZE, TILE_INTERIOR_SIZE } from '../planetGen/tileAtlasAllocator';
import type { PlanetParams } from '../planetGen/planetParams';
import type { PlanetVisualPalette } from '../planetGen/planetParamsBuilder';
import {
  GLOBE_CLOUD_MAX_CAPACITY,
  generateGlobeCloudSplatAttributes,
} from './splatConfig';

export interface TSLCloudSplatRef<T> {
  value: T;
}

export interface TSLVolumetricCloudSplatsOptions {
  radius?: number;
  count?: number;
  capacity?: number;
  seed?: number;
  atlasTexture?: THREE.DataArrayTexture | null;
  faceLayers?: readonly [number, number, number, number, number, number];
  params?: PlanetParams;
  palette?: PlanetVisualPalette;
  cloudCoverage?: number;
  lightDir?: THREE.Vector3;
  starColorHex?: string;
  opacity?: number;
  sizeScale?: number;
  hasAtlas?: boolean;
  isWorldLight?: boolean;
}

export interface TSLVolumetricCloudSplatsHandle {
  mesh: THREE.Mesh;
  material: MeshBasicNodeMaterial;
  uniforms: {
    lightDir: TSLCloudSplatRef<THREE.Vector3>;
    starColor: TSLCloudSplatRef<THREE.Color>;
    cloudColor: TSLCloudSplatRef<THREE.Color>;
    cloudCoverage: TSLCloudSplatRef<number>;
    opacity: TSLCloudSplatRef<number>;
    sizeScale: TSLCloudSplatRef<number>;
    hasAtlas: TSLCloudSplatRef<number>;
    radius: TSLCloudSplatRef<number>;
    time: TSLCloudSplatRef<number>;
  };
  applyAtlasLayers: (
    layers: readonly [number, number, number, number, number, number],
    params: PlanetParams,
    palette: PlanetVisualPalette
  ) => void;
  applyBody: (params: PlanetParams, palette: PlanetVisualPalette) => void;
  setInstanceCount: (count: number) => void;
  dispose: () => void;
}

function makePropRef<T>(ud: Record<string, unknown>, key: string): TSLCloudSplatRef<T> {
  return {
    get value(): T {
      return ud[key] as T;
    },
    set value(v: T) {
      ud[key] = v;
    },
  };
}

function hash3(p: ReturnType<typeof vec3>) {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453123));
}

function noise3(p: ReturnType<typeof vec3>) {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0)));
  const n000 = hash3(i);
  const n100 = hash3(i.add(vec3(1.0, 0.0, 0.0)));
  const n010 = hash3(i.add(vec3(0.0, 1.0, 0.0)));
  const n110 = hash3(i.add(vec3(1.0, 1.0, 0.0)));
  const n001 = hash3(i.add(vec3(0.0, 0.0, 1.0)));
  const n101 = hash3(i.add(vec3(1.0, 0.0, 1.0)));
  const n011 = hash3(i.add(vec3(0.0, 1.0, 1.0)));
  const n111 = hash3(i.add(vec3(1.0, 1.0, 1.0)));
  const nx00 = mix(n000, n100, u.x);
  const nx10 = mix(n010, n110, u.x);
  const nx01 = mix(n001, n101, u.x);
  const nx11 = mix(n011, n111, u.x);
  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

function sampleCubeAtlasCloud(
  atlasTexture: THREE.DataArrayTexture,
  dir: ReturnType<typeof vec3>,
  uLayers0: ReturnType<typeof materialReference>,
  uLayers1: ReturnType<typeof materialReference>
) {
  const ad = abs(dir);
  const axGeY = step(ad.y, ad.x);
  const axGeZ = step(ad.z, ad.x);
  const isX = axGeY.mul(axGeZ);
  const isY = float(1.0).sub(isX).mul(step(ad.z, ad.y));

  // X faces: +X (0: sc=-z, tc=y), -X (1: sc=z, tc=y)
  const fxNeg = step(dir.x, float(0.0));
  const fxFace = fxNeg;
  const fxMa = max(ad.x, float(1e-4));
  const fxU = mix(dir.z.negate(), dir.z, fxNeg).div(fxMa).mul(0.5).add(0.5);
  const fxV = dir.y.div(fxMa).mul(0.5).add(0.5);

  // Y faces: +Y (2: sc=x, tc=-z), -Y (3: sc=x, tc=z)
  const fyNeg = step(dir.y, float(0.0));
  const fyFace = float(2.0).add(fyNeg);
  const fyMa = max(ad.y, float(1e-4));
  const fyU = dir.x.div(fyMa).mul(0.5).add(0.5);
  const fyV = mix(dir.z.negate(), dir.z, fyNeg).div(fyMa).mul(0.5).add(0.5);

  // Z faces: +Z (4: sc=x, tc=y), -Z (5: sc=-x, tc=y)
  const fzNeg = step(dir.z, float(0.0));
  const fzFace = float(4.0).add(fzNeg);
  const fzMa = max(ad.z, float(1e-4));
  const fzU = mix(dir.x, dir.x.negate(), fzNeg).div(fzMa).mul(0.5).add(0.5);
  const fzV = dir.y.div(fzMa).mul(0.5).add(0.5);

  const faceF = mix(mix(fzFace, fyFace, isY), fxFace, isX);
  const fu = clamp(mix(mix(fzU, fyU, isY), fxU, isX), float(0.0), float(1.0));
  const fv = clamp(mix(mix(fzV, fyV, isY), fxV, isX), float(0.0), float(1.0));

  const layerF = uLayers0.x.toVar();
  layerF.assign(mix(layerF, uLayers0.y, step(0.5, faceF)));
  layerF.assign(mix(layerF, uLayers0.z, step(1.5, faceF)));
  layerF.assign(mix(layerF, uLayers0.w, step(2.5, faceF)));
  layerF.assign(mix(layerF, uLayers1.x, step(3.5, faceF)));
  layerF.assign(mix(layerF, uLayers1.y, step(4.5, faceF)));
  const layerIdx = int(layerF.add(0.5));

  const texelF = clamp(
    vec2(fu, fv).mul(TILE_INTERIOR_SIZE).add(1.0),
    vec2(0.0),
    vec2(TILE_ALLOC_SIZE - 1.0)
  );
  return clamp(textureLoad(atlasTexture, ivec2(texelF)).depth(layerIdx).a, 0.0, 1.0);
}

function buildCloudSplatGeometry(capacity: number, seed: number): THREE.InstancedBufferGeometry {
  const base = new THREE.PlaneGeometry(2, 2);
  const geo = new THREE.InstancedBufferGeometry();
  const idx = base.getIndex();
  if (idx) geo.setIndex(idx.clone());
  geo.setAttribute('position', base.getAttribute('position').clone());
  base.dispose();

  const attrs = generateGlobeCloudSplatAttributes(capacity, seed);
  geo.setAttribute('aCenterDir', new THREE.InstancedBufferAttribute(attrs.centerDir, 3));
  geo.setAttribute('aAltScale', new THREE.InstancedBufferAttribute(attrs.altScale, 4));
  geo.setAttribute('aSplatSeed', new THREE.InstancedBufferAttribute(attrs.splatSeed, 4));
  geo.instanceCount = capacity;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 2.5);
  return geo;
}

const atlasMaterialCache = new WeakMap<THREE.DataArrayTexture, { vertexNode: unknown; colorNode: unknown }>();
let fallbackPipelineCache: { vertexNode: unknown; colorNode: unknown } | null = null;

function createCloudSplatNodes(atlasTexture: THREE.DataArrayTexture | null) {
  const uLayers0 = materialReference('userData.layers0', 'vec4');
  const uLayers1 = materialReference('userData.layers1', 'vec4');
  const uCloudColor = materialReference('userData.cloudColor', 'color');
  const uCloudCoverage = materialReference('userData.cloudCoverage', 'float');
  const uStarColor = materialReference('userData.starColor', 'color');
  const uLightDir = materialReference('userData.lightDir', 'vec3');
  const uOpacity = materialReference('userData.opacity', 'float');
  const uHasAtlas = materialReference('userData.hasAtlas', 'float');
  const uRadius = materialReference('userData.radius', 'float');
  const uSizeScale = materialReference('userData.sizeScale', 'float');
  const uSeedLow = materialReference('userData.seedLow', 'float');
  const uBandFactor = materialReference('userData.bandFactor', 'float');

  const aCenterDir = attribute('aCenterDir', 'vec3');
  const aAltScale = attribute('aAltScale', 'vec4');
  const aSplatSeed = attribute('aSplatSeed', 'vec4');

  const vQuad = varying(vec2(0.0), 'vCloudSplatQuad');
  const vDensity = varying(float(0.0), 'vCloudSplatDensity');
  const vDir = varying(vec3(0.0, 1.0, 0.0), 'vCloudSplatDir');
  const vSeed = varying(vec4(0.0), 'vCloudSplatSeed');
  const vShell = varying(float(0.0), 'vCloudSplatShell');
  const vViewPos = varying(vec3(0.0), 'vCloudSplatViewPos');
  const vNormalView = varying(vec3(0.0, 1.0, 0.0), 'vCloudSplatNormalView');

  const vertexNode = Fn(() => {
    const dir = normalize(aCenterDir);
    const seedShift = uSeedLow.mul(0.013);
    const bandP = vec3(
      dir.x.mul(3.1).add(seedShift),
      dir.y.mul(mix(3.1, 8.2, uBandFactor)).sub(seedShift.mul(0.4)),
      dir.z.mul(3.1).add(seedShift.mul(0.7))
    );
    const fbmA = noise3(bandP);
    const fbmB = noise3(bandP.mul(2.15).add(vec3(4.3, -2.7, 1.9)));
    const procField = fbmA.mul(0.64).add(fbmB.mul(0.36));

    const cloudVal = float(0.0).toVar();
    if (atlasTexture) {
      If(uHasAtlas.greaterThan(0.5), () => {
        cloudVal.assign(sampleCubeAtlasCloud(atlasTexture, dir, uLayers0, uLayers1));
      }).Else(() => {
        cloudVal.assign(procField);
      });
    } else {
      cloudVal.assign(procField);
    }

    const cov = clamp(uCloudCoverage, 0.0, 1.0);
    // Calibrated threshold matching the classic single-shell coverage curve so continents show through.
    const thresh = mix(float(0.88), float(0.22), cov);
    const softBand = mix(float(0.08), float(0.16), cov);
    const rawDensity = smoothstep(thresh.sub(softBand.mul(0.35)), thresh.add(softBand), cloudVal.mul(aSplatSeed.y));

    const localCenter = dir.mul(aAltScale.x.mul(uRadius));
    const mvCenter = modelViewMatrix.mul(vec4(localCenter, 1.0));
    // Cull back-hemisphere puffs in view space so far-side clouds never bloat past the limb.
    const mvOrigin = modelViewMatrix.mul(vec4(0.0, 0.0, 0.0, 1.0));
    const relFromCenterView = normalize(mvCenter.xyz.sub(mvOrigin.xyz));
    const toCamView = normalize(mvOrigin.xyz.negate());
    const facing = dot(relFromCenterView, toCamView);
    const frontMask = smoothstep(float(-0.12), float(0.14), facing);

    // Collapse empty-sky or back-hemisphere splats completely in VS -> zero fragments wasted.
    const active = rawDensity.mul(frontMask).mul(step(float(0.008), cov));
    const sizeMul = clamp(uSizeScale, 0.5, 1.8);
    const width = aAltScale.y.mul(uRadius).mul(sizeMul).mul(mix(float(0.75), float(1.32), rawDensity));
    const height = aAltScale.z.mul(uRadius).mul(sizeMul).mul(mix(float(0.72), float(1.25), rawDensity));

    // Gentle per-puff roll inside screen plane so repeated ellipses read organically.
    const ang = aSplatSeed.x;
    const ca = cos(ang);
    const sa = sin(ang);
    const q = positionLocal.xy;
    const rq = vec2(q.x.mul(ca).sub(q.y.mul(sa)), q.x.mul(sa).add(q.y.mul(ca)));

    const cullScale = step(float(0.025), active);
    const offsetXy = mvCenter.xy.add(vec2(rq.x.mul(width), rq.y.mul(height)).mul(cullScale));
    const outMv = vec4(offsetXy, mvCenter.z, mvCenter.w);

    vQuad.assign(q);
    vDensity.assign(active);
    vDir.assign(dir);
    vSeed.assign(aSplatSeed);
    vShell.assign(aAltScale.w);
    vViewPos.assign(outMv.xyz);
    vNormalView.assign(normalize(modelViewMatrix.mul(vec4(dir, 0.0)).xyz));

    return cameraProjectionMatrix.mul(outMv);
  })();

  const colorNode = Fn(() => {
    const q = vQuad;
    const r2 = dot(q, q);
    const swirl = sin(q.x.mul(4.5).add(vSeed.x)).mul(cos(q.y.mul(4.2).sub(vSeed.z))).mul(0.12);
    const gauss = exp(max(float(0.0), r2.add(swirl)).mul(-4.1));
    const edgeCut = smoothstep(float(1.0), float(0.55), r2);
    const isCirrus = vSeed.w;
    const shellAlpha = mix(float(0.22), float(0.11), isCirrus).add(vShell.mul(0.015));
    const alpha = clamp(gauss.mul(edgeCut).mul(vDensity).mul(shellAlpha).mul(uOpacity), 0.0, 0.56);

    // Real-time analytical relighting reacting to sun direction & planet spin.
    const LView = normalize(cameraViewMatrix.mul(vec4(normalize(uLightDir), 0.0)).xyz);
    const ndlGlobe = dot(normalize(vNormalView), LView);
    const dayLit = smoothstep(float(-0.22), float(0.36), ndlGlobe);
    const termBand = smoothstep(float(-0.28), float(0.02), ndlGlobe).mul(
      float(1.0).sub(smoothstep(float(0.02), float(0.32), ndlGlobe))
    );

    // Curved puff normal + Henyey-Greenstein forward scattering silver lining.
    const viewDir = normalize(vViewPos.negate());
    const cosTheta = dot(viewDir.negate(), LView);
    const g = float(0.56);
    const g2 = g.mul(g);
    const hg = float(1.0).sub(g2).div(max(float(0.12), pow(float(1.0).add(g2).sub(g.mul(2.0).mul(cosTheta)), float(1.5)))).mul(0.079577);
    const puffShade = clamp(float(0.76).add(q.y.mul(0.18)).add(vShell.mul(0.08)), 0.55, 1.18);

    const starTint = mix(vec3(1.0), vec3(uStarColor), 0.34);
    const dayCol = vec3(uCloudColor).mul(starTint).mul(puffShade);
    const sunsetCol = mix(dayCol, vec3(1.0, 0.54, 0.28).mul(starTint), float(0.72));
    const nightCol = vec3(0.04, 0.06, 0.11);
    const silverRim = vec3(uCloudColor).mul(starTint).mul(clamp(hg, 0.0, 1.8)).mul(dayLit.mul(0.45).add(termBand.mul(0.35)));
    const finalCol = mix(nightCol, mix(dayCol, sunsetCol, termBand.mul(0.65)), dayLit).add(silverRim);

    return vec4(finalCol, alpha);
  })();

  return { vertexNode, colorNode };
}

export function createTSLVolumetricCloudSplats(
  opts: TSLVolumetricCloudSplatsOptions = {}
): TSLVolumetricCloudSplatsHandle {
  const atlasTexture = opts.atlasTexture ?? null;
  let cached = atlasTexture ? atlasMaterialCache.get(atlasTexture) : fallbackPipelineCache;
  if (!cached) {
    cached = createCloudSplatNodes(atlasTexture);
    if (atlasTexture) atlasMaterialCache.set(atlasTexture, cached);
    else fallbackPipelineCache = cached;
  }

  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    toneMapped: false,
  });
  const ud = material.userData;
  const f = opts.faceLayers ?? [0, 1, 2, 3, 4, 5];
  ud.layers0 = new THREE.Vector4(f[0], f[1], f[2], f[3]);
  ud.layers1 = new THREE.Vector4(f[4], f[5], 0, 0);
  ud.cloudColor = new THREE.Color(opts.palette?.cloudHex ?? '#f1f5f9');
  ud.cloudCoverage = opts.cloudCoverage ?? opts.palette?.defaultCloudCoverage ?? 0.45;
  ud.starColor = new THREE.Color(opts.starColorHex ?? opts.palette?.starColorHex ?? '#fff4e6');
  ud.lightDir = (opts.lightDir ?? new THREE.Vector3(18, 8, 22)).clone();
  ud.opacity = opts.opacity ?? 1.0;
  ud.sizeScale = opts.sizeScale ?? 1.0;
  ud.hasAtlas = opts.hasAtlas !== undefined ? (opts.hasAtlas ? 1.0 : 0.0) : atlasTexture ? 1.0 : 0.0;
  ud.isWorldLight = opts.isWorldLight ? 1.0 : 0.0;
  ud.radius = opts.radius ?? 1.0;
  ud.seedLow = opts.params ? opts.params.planetSeed & 0xffff : 42;
  ud.bandFactor = opts.params ? Math.min(1, Math.max(0, (opts.params.rotationBands - 1) / 8)) : 0.12;
  ud.time = 0.0;

  material.vertexNode = cached.vertexNode as MeshBasicNodeMaterial['vertexNode'];
  material.colorNode = cached.colorNode as MeshBasicNodeMaterial['colorNode'];

  const capacity = Math.min(
    GLOBE_CLOUD_MAX_CAPACITY,
    Math.max(1000, Math.floor(opts.capacity ?? GLOBE_CLOUD_MAX_CAPACITY))
  );
  const geometry = buildCloudSplatGeometry(capacity, opts.seed ?? 42);
  if (opts.count !== undefined) {
    geometry.instanceCount = Math.min(capacity, Math.max(0, Math.floor(opts.count)));
  }

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'volumetric-cloud-splats';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.raycast = () => null;

  return {
    mesh,
    material,
    uniforms: {
      lightDir: makePropRef<THREE.Vector3>(ud, 'lightDir'),
      starColor: makePropRef<THREE.Color>(ud, 'starColor'),
      cloudColor: makePropRef<THREE.Color>(ud, 'cloudColor'),
      cloudCoverage: makePropRef<number>(ud, 'cloudCoverage'),
      opacity: makePropRef<number>(ud, 'opacity'),
      sizeScale: makePropRef<number>(ud, 'sizeScale'),
      hasAtlas: makePropRef<number>(ud, 'hasAtlas'),
      radius: makePropRef<number>(ud, 'radius'),
      time: makePropRef<number>(ud, 'time'),
    },
    applyAtlasLayers(layers, params, palette) {
      (ud.layers0 as THREE.Vector4).set(layers[0], layers[1], layers[2], layers[3]);
      (ud.layers1 as THREE.Vector4).set(layers[4], layers[5], 0, 0);
      (ud.cloudColor as THREE.Color).set(palette.cloudHex);
      (ud.starColor as THREE.Color).set(palette.starColorHex);
      ud.seedLow = params.planetSeed & 0xffff;
      ud.bandFactor = Math.min(1, Math.max(0, (params.rotationBands - 1) / 8));
      ud.hasAtlas = atlasTexture ? 1.0 : 0.0;
    },
    applyBody(params, palette) {
      (ud.cloudColor as THREE.Color).set(palette.cloudHex);
      (ud.starColor as THREE.Color).set(palette.starColorHex);
      ud.seedLow = params.planetSeed & 0xffff;
      ud.bandFactor = Math.min(1, Math.max(0, (params.rotationBands - 1) / 8));
    },
    setInstanceCount(count: number) {
      geometry.instanceCount = Math.min(capacity, Math.max(0, Math.floor(count)));
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
