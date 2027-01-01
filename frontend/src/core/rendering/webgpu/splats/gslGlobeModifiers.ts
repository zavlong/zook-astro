/**
 * Zook Astro — `gaussian-splat-lite` TSL `SplatModifier`s for Orbital Globes
 *
 * Uses strictly `three/tsl` nodes + integer `textureLoad(atlasTexture, ivec2(texelF)).depth(layerIdx)`
 * so the exact same modifiers execute identically on BOTH WebGPU compute and
 * WebGL2 fallback inside Three.js `WebGPURenderer`.
 *
 *  - Surface Modifier (`'full'` mode): super-Gaussian `shapeAmount = 0.85` solid
 *    surfels, real 3D radial relief displacement (`1.0 + altNorm * 0.024`),
 *    biome/ocean/snow/ice/lava/gas-giant/night-city shading, ocean specular
 *    glints, atmospheric Fresnel limb scattering, and live Day/Terminator/Night.
 *  - Cloud Modifier (`'hybrid'` & `'full'` modes): zonal wind drift + cyclone
 *    swirls, 3-step optical-depth (`tau`) sun-marching self-shadowing, silver-
 *    lining forward scatter (`pow(max(0, dot(ray, sun)), 12)`), terminator
 *    reddening, and crisp coverage thresholding matching `cloudCoverage`.
 */

import * as THREE from 'three';
import { SplatModifier } from 'gaussian-splat-lite';
import type { Node } from 'three/webgpu';
import {
  If, abs, clamp, cos, dot, exp, float, floor, fract, int, ivec2, length,
  max, mix, normalize, pow, sin, smoothstep, step, textureLoad, uint,
  vec2, vec3, vec4,
} from 'three/tsl';
import { TILE_ALLOC_SIZE, TILE_INTERIOR_SIZE } from '../planetGen/tileAtlasAllocator';

function hash3(p: Node<'vec3'>): Node<'float'> {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453123));
}

function noise3(p: Node<'vec3'>): Node<'float'> {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0)));
  const nx00 = mix(hash3(i), hash3(i.add(vec3(1.0, 0.0, 0.0))), u.x);
  const nx10 = mix(hash3(i.add(vec3(0.0, 1.0, 0.0))), hash3(i.add(vec3(1.0, 1.0, 0.0))), u.x);
  const nx01 = mix(hash3(i.add(vec3(0.0, 0.0, 1.0))), hash3(i.add(vec3(1.0, 0.0, 1.0))), u.x);
  const nx11 = mix(hash3(i.add(vec3(0.0, 1.0, 1.0))), hash3(i.add(vec3(1.0, 1.0, 1.0))), u.x);
  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

/**
 * Samples Zook Astro's `RGBA16F` cube-sphere `DataArrayTexture` via integer
 * `textureLoad(atlasTexture, ivec2(texelF)).depth(layerIdx)` (proven safe in
 * compute/vertex/fragment stages on both WebGPU and WebGL2).
 */
function loadCubeAtlasTexel(
  atlasTexture: THREE.DataArrayTexture,
  dir: Node<'vec3'>,
  uLayers0: Node<'vec4'>,
  uLayers1: Node<'vec4'>
): Node<'vec4'> {
  const ad = abs(dir);
  const isX = step(ad.y, ad.x).mul(step(ad.z, ad.x));
  const isY = float(1.0).sub(isX).mul(step(ad.z, ad.y));

  const fxNeg = step(dir.x, float(0.0));
  const fxMa = max(ad.x, float(1e-4));
  const fxU = mix(dir.z.negate(), dir.z, fxNeg).div(fxMa).mul(0.5).add(0.5);
  const fxV = dir.y.div(fxMa).mul(0.5).add(0.5);

  const fyNeg = step(dir.y, float(0.0));
  const fyMa = max(ad.y, float(1e-4));
  const fyU = dir.x.div(fyMa).mul(0.5).add(0.5);
  const fyV = mix(dir.z.negate(), dir.z, fyNeg).div(fyMa).mul(0.5).add(0.5);

  const fzNeg = step(dir.z, float(0.0));
  const fzMa = max(ad.z, float(1e-4));
  const fzU = mix(dir.x, dir.x.negate(), fzNeg).div(fzMa).mul(0.5).add(0.5);
  const fzV = dir.y.div(fzMa).mul(0.5).add(0.5);

  const faceF = mix(mix(float(4.0).add(fzNeg), float(2.0).add(fyNeg), isY), fxNeg, isX);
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
  return textureLoad(atlasTexture, ivec2(texelF)).depth(layerIdx) as unknown as Node<'vec4'>;
}

/**
 * Evaluates advected, zonally sheared + Coriolis-swirled 3-octave cloud FBM on
 * the unit sphere for both density thresholding and multi-step sun marching.
 */
function evalAdvectedCloudField(
  localDir: Node<'vec3'>,
  seedShift: Node<'float'>,
  bandFactor: Node<'float'>,
  timeSec: Node<'float'>
): Node<'float'> {
  const zonalSpeed = float(0.014).add(cos(localDir.y.mul(3.14159)).mul(0.010)).mul(float(0.65).add(bandFactor));
  const angle = timeSec.mul(zonalSpeed);
  const ca = cos(angle);
  const sa = sin(angle);
  const adv = vec3(
    localDir.x.mul(ca).sub(localDir.z.mul(sa)),
    localDir.y,
    localDir.x.mul(sa).add(localDir.z.mul(ca))
  );

  // Subtle Coriolis cyclone swirl warp scaled by latitude.
  const swirlFreq = adv.mul(3.6).add(vec3(seedShift, seedShift.mul(-0.4), seedShift.mul(0.7)));
  const w1 = noise3(swirlFreq).sub(0.5);
  const w2 = noise3(swirlFreq.add(vec3(5.2, -3.1, 4.7))).sub(0.5);
  const coriolis = localDir.y.mul(0.28).add(0.08);
  const warped = normalize(
    adv.add(vec3(w1.mul(coriolis), w2.mul(0.11), w1.negate().mul(coriolis)))
  );

  const bandY = mix(float(3.1), float(7.8), bandFactor);
  const p = vec3(
    warped.x.mul(3.2).add(seedShift),
    warped.y.mul(bandY).sub(seedShift.mul(0.35)),
    warped.z.mul(3.2).add(seedShift.mul(0.65))
  );
  const n0 = noise3(p);
  const n1 = noise3(p.mul(2.15).add(vec3(4.3, -2.7, 1.9)));
  const n2 = noise3(p.mul(4.6).add(vec3(-3.1, 6.2, -2.4)));
  return clamp(n0.mul(0.54).add(n1.mul(0.31)).add(n2.mul(0.15)), 0.0, 1.0);
}

/**
 * Creates the Orbital Planet Surface `SplatModifier` (`'full'` 3DGS mode).
 *
 * Notice all scalar floats are packed cleanly into `vec4` uniforms (`physA`,
 * `flagsA`, `tuningA`) to stay lean under WebGPU and WebGL2 uniform limits.
 */
export function createGslGlobeSurfaceModifier(
  atlasTexture: THREE.DataArrayTexture | null
) {
  return new SplatModifier({
    uniforms: {
      planetOrigin: { type: 'worldPosition', value: new THREE.Vector3(0, 0, 0) },
      cameraPos: { type: 'worldPosition', value: new THREE.Vector3(0, 0, 3.25) },
      invMeshRot: { type: 'mat3', value: new THREE.Matrix3() },
      layers0: { type: 'vec4', value: new THREE.Vector4(0, 1, 2, 3) },
      layers1: { type: 'vec4', value: new THREE.Vector4(4, 5, 0, 0) },
      hasAtlas: { type: 'float', value: 0 },
      lightDir: { type: 'vec3', value: new THREE.Vector3(24, 10, 14) },
      starColor: { type: 'vec3', value: new THREE.Color('#fff4e6') },
      oceanDeep: { type: 'vec3', value: new THREE.Color('#072452') },
      oceanShallow: { type: 'vec3', value: new THREE.Color('#1d7db8') },
      landLow: { type: 'vec3', value: new THREE.Color('#8a7154') },
      landHigh: { type: 'vec3', value: new THREE.Color('#5a504d') },
      flora: { type: 'vec3', value: new THREE.Color('#2f6e3c') },
      ice: { type: 'vec3', value: new THREE.Color('#dce9f7') },
      atmo: { type: 'vec3', value: new THREE.Color('#60a5fa') },
      cityColor: { type: 'vec3', value: new THREE.Color('#ffcf75') },
      /** `(seaLevel, freezingK, atmoOpacity, radius)` */
      physA: { type: 'vec4', value: new THREE.Vector4(0.48, 273.15, 0.35, 1.0) },
      /** `(hasBiosphere, hasLiquid, isMolten, colonyIntensity)` */
      flagsA: { type: 'vec4', value: new THREE.Vector4(1.0, 1.0, 0.0, 0.0) },
      /** `(sizeScale, seedLow, isNoSurface, timeSec)` */
      tuningA: { type: 'vec4', value: new THREE.Vector4(1.0, 42.0, 0.0, 0.0) },
    },
    tsl: (splat, u) => {
      const worldRel = splat.center.sub(u.planetOrigin);
      const worldN = normalize(worldRel);
      const toCamFromOrigin = normalize(u.cameraPos.sub(u.planetOrigin));
      const facing = dot(worldN, toCamFromOrigin);

      // Cull deep back-hemisphere surfels while preserving a generous limb silhouette.
      If(facing.lessThan(float(-0.38)), () => {
        splat.scale.assign(vec3(0.0));
        splat.color.a.assign(float(0.0));
      }).Else(() => {
        const seaLevel = u.physA.x;
        const freezingK = u.physA.y;
        const atmoOpacity = u.physA.z;
        const radius = u.physA.w;

        const hasBiosphere = u.flagsA.x;
        const hasLiquid = u.flagsA.y;
        const isMolten = u.flagsA.z;
        const colonyIntensity = u.flagsA.w;

        const sizeScale = clamp(u.tuningA.x, 0.5, 1.8);
        const seedLow = u.tuningA.y;
        const isNoSurface = u.tuningA.z;
        const timeSec = u.tuningA.w;

        const localDir = normalize(u.invMeshRot.mul(worldRel));
        const seedShift = seedLow.mul(0.017);
        const np = localDir.mul(3.1).add(vec3(seedShift, seedShift.mul(-0.5), seedShift.mul(0.7)));
        const n0 = noise3(np);
        const n1 = noise3(np.mul(2.3).add(vec3(4.1, -2.3, 1.7)));
        const n2 = noise3(np.mul(6.4).add(vec3(-2.8, 5.1, 3.4)));
        const fElev = clamp(n0.mul(0.56).add(n1.mul(0.30)).add(n2.mul(0.14)), 0.0, 1.0);
        const fTemp = float(288.0).sub(abs(localDir.y).mul(54.0));
        const fMoist = clamp(noise3(np.mul(1.8).add(vec3(7.1, -3.2, 2.5))), 0.0, 1.0);

        const raw = vec4(fElev, fTemp, fMoist, 0.0).toVar();
        if (atlasTexture) {
          If(u.hasAtlas.greaterThan(0.5), () => {
            raw.assign(loadCubeAtlasTexel(atlasTexture, localDir, u.layers0, u.layers1));
          });
        }

        const elev = clamp(raw.x, 0.0, 1.0);
        const tempK = raw.y;
        const moist = clamp(raw.z, 0.0, 1.0);
        const hasOcean = hasLiquid.mul(step(0.001, seaLevel)).mul(float(1.0).sub(isNoSurface));
        const isOcean = hasOcean.mul(smoothstep(seaLevel.add(0.008), seaLevel.sub(0.008), elev));
        const depthNorm = clamp(seaLevel.sub(elev).div(max(float(0.01), seaLevel)), 0.0, 1.0);
        const altNorm = clamp(
          elev.sub(seaLevel).div(max(float(0.01), float(1.0).sub(seaLevel))).mul(hasOcean)
            .add(elev.mul(float(1.0).sub(hasOcean))),
          0.0,
          1.0
        );

        // True 3D radial relief displacement along continents, mountains & limb silhouettes!
        const reliefR = radius.mul(float(1.0).add(altNorm.mul(0.024).mul(float(1.0).sub(isNoSurface))));
        splat.center.assign(u.planetOrigin.add(worldN.mul(reliefR)));

        // Super-Gaussian flat-top solid surfel coverage (zero stipple holes).
        splat.shapeAmount.assign(float(0.85));
        splat.scale.mulAssign(vec3(sizeScale, sizeScale, sizeScale));
        splat.color.a.assign(float(1.0));

        // Biome, ocean, coastal shelf, beach, flora, snow/ice, lava & gas-giant shading.
        const hasFreeze = step(1.0, freezingK).mul(float(1.0).sub(isMolten)).mul(float(1.0).sub(isNoSurface));
        const seaIce = smoothstep(freezingK.add(2.0), freezingK.sub(12.0), tempK).mul(hasFreeze).mul(isOcean);
        const landSnow = smoothstep(freezingK.add(4.0), freezingK.sub(18.0), tempK)
          .mul(hasFreeze)
          .mul(float(1.0).sub(isOcean));
        const forest = smoothstep(0.36, 0.56, moist)
          .mul(float(1.0).sub(smoothstep(0.38, 0.74, altNorm)))
          .mul(hasBiosphere)
          .mul(float(1.0).sub(isNoSurface));

        const shallowShelf = float(1.0).sub(smoothstep(0.0, 0.24, depthNorm));
        const oceanCol = mix(
          mix(u.oceanShallow, u.oceanDeep, smoothstep(0.02, 0.78, depthNorm)),
          u.oceanShallow.mul(1.14),
          shallowShelf.mul(0.42)
        );
        const rockGrain = n2.sub(0.5).mul(0.16);
        const landCol = mix(u.landLow, u.landHigh, smoothstep(0.16, 0.76, altNorm))
          .mul(float(1.0).add(rockGrain))
          .toVar();
        landCol.assign(mix(landCol, u.flora, forest.mul(0.86)));

        const beachMask = float(1.0)
          .sub(smoothstep(0.0, 0.05, altNorm))
          .mul(hasOcean)
          .mul(float(1.0).sub(isMolten));
        landCol.assign(mix(landCol, mix(u.landLow.mul(1.15), vec3(0.78, 0.72, 0.56), 0.40), beachMask.mul(0.62)));
        landCol.assign(mix(landCol, u.ice, landSnow.mul(0.95)));

        const surfCol = mix(landCol, mix(oceanCol, u.ice, seaIce), isOcean).toVar();

        // Banded gas/ice giant fallback when `isNoSurface > 0.5`.
        const bandT = smoothstep(0.24, 0.76, sin(localDir.y.mul(16.0).add(n0.mul(3.4))).mul(0.5).add(0.5));
        const gasCol = mix(u.oceanDeep, u.landLow, bandT);
        surfCol.assign(mix(surfCol, gasCol, isNoSurface));

        // Deterministic micro-jitter from splat seed.
        const seedF = float(splat.seed.bitAnd(uint(0xffff))).div(65535.0);
        const jittered = surfCol.mul(float(0.965).add(seedF.mul(0.07)));

        // World-space Day / Terminator / Night lighting + specular + Fresnel limb scattering.
        const L = normalize(u.lightDir);
        const V = normalize(u.cameraPos.sub(splat.center));
        const rawNdl = dot(worldN, L);
        const ndl = max(float(0.0), rawNdl);
        const H = normalize(L.add(V));
        const starTint = mix(vec3(1.0), u.starColor, 0.30);

        const oceanSpec = isOcean
          .mul(float(1.0).sub(seaIce))
          .mul(float(1.0).sub(isMolten))
          .mul(pow(max(float(0.0), dot(worldN, H)), 36.0))
          .mul(0.65)
          .mul(ndl);

        const termBand = smoothstep(float(-0.18), float(0.04), rawNdl)
          .mul(float(1.0).sub(smoothstep(float(0.04), float(0.28), rawNdl)))
          .mul(clamp(atmoOpacity.mul(1.8), 0.0, 1.0));
        const termTint = mix(vec3(1.0), vec3(1.22, 0.78, 0.52), termBand.mul(0.35));

        const fresnel = pow(float(1.0).sub(max(float(0.0), dot(worldN, V))), 3.2);
        const atmoRim = u.atmo
          .mul(fresnel)
          .mul(atmoOpacity)
          .mul(0.64)
          .mul(smoothstep(float(-0.22), float(0.45), rawNdl));

        // Molten volcanic oceans & animated glowing magma fissures.
        const ridge = float(1.0).sub(abs(n1.mul(2.0).sub(1.0)));
        const lavaCrack = smoothstep(0.70, 0.92, ridge.mul(ridge)).mul(float(1.0).sub(isOcean));
        const magmaPulse = float(0.90).add(sin(timeSec.mul(1.4).add(n0.mul(6.28))).mul(0.10));
        const magmaGlow = mix(u.oceanShallow, u.oceanDeep, depthNorm)
          .mul(isOcean)
          .add(vec3(1.0, 0.42, 0.08).mul(lavaCrack).mul(0.90))
          .mul(isMolten)
          .mul(float(1.0).sub(isNoSurface))
          .mul(magmaPulse);

        // Nightside colony city lights along flat habitable coastal/lowland clusters.
        const nightMask = smoothstep(float(0.06), float(-0.18), rawNdl);
        const cityCluster = smoothstep(0.68, 0.88, noise3(localDir.mul(18.0).add(vec3(seedShift, 1.3, -2.1))));
        const citySparks = smoothstep(0.62, 0.90, noise3(localDir.mul(58.0).add(vec3(-1.7, seedShift, 3.3))));
        const cityEligible = float(1.0)
          .sub(isOcean)
          .mul(float(1.0).sub(landSnow))
          .mul(float(1.0).sub(isMolten))
          .mul(float(1.0).sub(isNoSurface))
          .mul(float(1.0).sub(smoothstep(0.32, 0.56, altNorm)));
        const cityGlow = u.cityColor
          .mul(cityCluster.mul(0.45).add(cityCluster.mul(citySparks).mul(1.35)))
          .mul(cityEligible)
          .mul(nightMask)
          .mul(colonyIntensity)
          .mul(1.45);

        const lit = jittered
          .mul(float(0.012).add(ndl.mul(1.24)))
          .mul(starTint)
          .mul(termTint)
          .add(vec3(oceanSpec))
          .add(atmoRim)
          .add(magmaGlow)
          .add(cityGlow);

        splat.color.rgb.assign(lit);
      });
    },
  });
}

/**
 * Creates the Orbital Volumetric Cloud `SplatModifier` (`'hybrid'` & `'full'` modes).
 *
 * Implements zonal trade-wind advection + Coriolis cyclone swirls, 3-step
 * sun-marching optical-depth (`tau`) self-shadowing (`infinite-meadow/clouds.js`
 * style), forward silver-lining scatter (`pow(max(0, dot(ray, sun)), 12)`), and
 * terminator reddening.
 */
export function createGslGlobeCloudModifier(
  atlasTexture: THREE.DataArrayTexture | null
) {
  return new SplatModifier({
    uniforms: {
      planetOrigin: { type: 'worldPosition', value: new THREE.Vector3(0, 0, 0) },
      cameraPos: { type: 'worldPosition', value: new THREE.Vector3(0, 0, 3.25) },
      invMeshRot: { type: 'mat3', value: new THREE.Matrix3() },
      layers0: { type: 'vec4', value: new THREE.Vector4(0, 1, 2, 3) },
      layers1: { type: 'vec4', value: new THREE.Vector4(4, 5, 0, 0) },
      lightDir: { type: 'vec3', value: new THREE.Vector3(24, 10, 14) },
      starColor: { type: 'vec3', value: new THREE.Color('#fff4e6') },
      cloudColor: { type: 'vec3', value: new THREE.Color('#f1f5f9') },
      atmoColor: { type: 'vec3', value: new THREE.Color('#60a5fa') },
      /** `(cloudCoverage, opacity, sizeScale, hasAtlas)` */
      cloudParams: { type: 'vec4', value: new THREE.Vector4(0.45, 1.0, 1.0, 0.0) },
      /** `(radius, seedLow, bandFactor, timeSec)` */
      motionParams: { type: 'vec4', value: new THREE.Vector4(1.0, 42.0, 0.12, 0.0) },
    },
    tsl: (splat, u) => {
      const cov = clamp(u.cloudParams.x, 0.0, 1.0);
      const opacity = u.cloudParams.y;
      const sizeScale = clamp(u.cloudParams.z, 0.5, 1.8);
      const hasAtlas = u.cloudParams.w;

      const radius = max(float(0.01), u.motionParams.x);
      const seedShift = u.motionParams.y.mul(0.013);
      const bandFactor = u.motionParams.z;
      const timeSec = u.motionParams.w;

      const worldRel = splat.center.sub(u.planetOrigin);
      const rLen = length(worldRel);
      const worldN = worldRel.div(max(rLen, float(1e-4)));
      const toCamFromOrigin = normalize(u.cameraPos.sub(u.planetOrigin));
      const facing = dot(worldN, toCamFromOrigin);

      If(facing.lessThan(float(-0.16)).or(cov.lessThan(float(0.008))), () => {
        splat.scale.assign(vec3(0.0));
        splat.color.a.assign(float(0.0));
      }).Else(() => {
        const localDir = normalize(u.invMeshRot.mul(worldRel));
        // Recover normalized deck altitude [0=low cumulus .. 1=high cirrus] from shell radius.
        const shellT = clamp(rLen.div(radius).sub(1.008).div(0.020), 0.0, 1.0);

        const procField = evalAdvectedCloudField(localDir, seedShift, bandFactor, timeSec);
        const cloudVal = procField.toVar();

        if (atlasTexture) {
          If(hasAtlas.greaterThan(0.5), () => {
            const atlasCloud = clamp(
              loadCubeAtlasTexel(atlasTexture, localDir, u.layers0, u.layers1).a,
              0.0,
              1.0
            );
            // Anchor weather formations to planet atlas while preserving live advected swirls.
            cloudVal.assign(mix(atlasCloud, procField, float(0.28)));
          });
        }

        const seedF = float(splat.seed.bitAnd(uint(0xffff))).div(65535.0);
        const puffVar = float(0.78).add(seedF.mul(0.40));
        const thresh = mix(float(0.86), float(0.22), cov);
        const softBand = mix(float(0.08), float(0.16), cov);
        const density = smoothstep(
          thresh.sub(softBand.mul(0.35)),
          thresh.add(softBand),
          cloudVal.mul(puffVar)
        );

        If(density.lessThan(float(0.02)), () => {
          splat.scale.assign(vec3(0.0));
          splat.color.a.assign(float(0.0));
        }).Else(() => {
          const L = normalize(u.lightDir);
          const localL = normalize(u.invMeshRot.mul(L));

          // 3-step optical-depth (`tau`) sun-marching self-shadowing along local sun ray.
          const d1 = evalAdvectedCloudField(normalize(localDir.add(localL.mul(0.055))), seedShift, bandFactor, timeSec);
          const d2 = evalAdvectedCloudField(normalize(localDir.add(localL.mul(0.135))), seedShift, bandFactor, timeSec);
          const d3 = evalAdvectedCloudField(normalize(localDir.add(localL.mul(0.245))), seedShift, bandFactor, timeSec);
          const occ1 = smoothstep(thresh.sub(0.04), thresh.add(0.18), d1);
          const occ2 = smoothstep(thresh.sub(0.04), thresh.add(0.18), d2);
          const occ3 = smoothstep(thresh.sub(0.04), thresh.add(0.18), d3);
          const tau = occ1.add(occ2.mul(0.85)).add(occ3.mul(0.65)).mul(mix(float(1.32), float(0.62), shellT));

          const transmittance = exp(tau.mul(-1.55));
          const powder = float(1.0).sub(exp(tau.mul(-2.8))).mul(0.30).add(0.70);
          const selfShadow = clamp(transmittance.mul(powder).add(0.20), 0.18, 1.15);

          // Forward silver-lining scatter + Day / Terminator reddening / Night lighting.
          const rayFromCam = normalize(splat.center.sub(u.cameraPos));
          const cosScatter = max(float(0.0), dot(rayFromCam, L));
          const silverLining = pow(cosScatter, 12.0).mul(1.35).add(pow(cosScatter, 3.0).mul(0.24));

          const ndlGlobe = dot(worldN, L);
          const dayLit = smoothstep(float(-0.18), float(0.32), ndlGlobe);
          const termBand = smoothstep(float(-0.18), float(0.02), ndlGlobe)
            .mul(float(1.0).sub(smoothstep(float(0.02), float(0.24), ndlGlobe)));

          const starTint = mix(vec3(1.0), u.starColor, 0.34);
          const deckLift = float(0.86).add(shellT.mul(0.18));
          const dayCol = u.cloudColor.mul(starTint).mul(selfShadow).mul(deckLift);
          const sunsetCol = mix(dayCol, vec3(1.0, 0.56, 0.30).mul(starTint), float(0.55));
          const nightCol = vec3(0.004, 0.006, 0.012).add(u.atmoColor.mul(0.004));
          const forwardGlow = u.cloudColor
            .mul(starTint)
            .mul(silverLining)
            .mul(dayLit.mul(0.45).add(termBand.mul(0.45)))
            .mul(float(0.38).add(transmittance.mul(0.62)));

          const finalRgb = mix(nightCol, mix(dayCol, sunsetCol, termBand.mul(0.44)), dayLit).add(forwardGlow);

          // Soft fluffy Gaussian kernel + coverage-reactive scale & alpha.
          splat.shapeAmount.assign(mix(float(0.14), float(0.04), shellT));
          const puffScale = sizeScale.mul(mix(float(0.76), float(1.28), density));
          splat.scale.mulAssign(vec3(puffScale, puffScale, puffScale));

          const limbFade = smoothstep(float(-0.14), float(0.14), facing);
          const deckAlpha = mix(float(0.42), float(0.18), shellT);
          const outAlpha = clamp(density.mul(deckAlpha).mul(opacity).mul(limbFade), 0.0, 0.72);
          splat.color.rgb.assign(finalRgb);
          splat.color.a.assign(outAlpha);
        });
      });
    },
  });
}

export type GslGlobeSurfaceModifier = ReturnType<typeof createGslGlobeSurfaceModifier>;
export type GslGlobeCloudModifier = ReturnType<typeof createGslGlobeCloudModifier>;
